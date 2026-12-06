import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const desktopRoot = join(__dirname, '..')
const installerInclude = readFileSync(join(desktopRoot, 'build', 'installer.nsh'), 'utf8')
const verifierPath = join(desktopRoot, 'scripts', 'verify-nsis-installer.mjs')
const verifierSource = readFileSync(verifierPath, 'utf8')
const builderTemplateRoot = join(desktopRoot, 'node_modules', 'app-builder-lib', 'templates', 'nsis')
const installerTemplate = readFileSync(join(builderTemplateRoot, 'installer.nsi'), 'utf8')
const installSection = readFileSync(join(builderTemplateRoot, 'installSection.nsh'), 'utf8')
const uninstallerTemplate = readFileSync(join(builderTemplateRoot, 'uninstaller.nsh'), 'utf8')
const processTemplate = readFileSync(
  join(builderTemplateRoot, 'include', 'allowOnlyOneInstallerInstance.nsh'),
  'utf8',
)

type NsisVerifier = {
  crc32(bytes: Buffer): number
  inspectNsisInstaller(bytes: Buffer): {
    installer: { crc32: string; flags: number }
    uninstaller: { crc32: string; flags: number }
  }
}

function macroBody(name: string): string {
  const match = installerInclude.match(new RegExp(`!macro ${name}\\b([\\s\\S]*?)!macroend`))
  if (!match) throw new Error(`missing macro ${name}`)
  return match[1]
}

function instructionsOnly(source: string): string {
  return source
    .split('\n')
    .filter((line) => !line.trimStart().startsWith(';'))
    .join('\n')
}

function minimalPeStub(): Buffer {
  const stub = Buffer.alloc(1024)
  const pe = 0x80
  const optional = pe + 24
  const table = optional + 224
  stub.writeUInt16LE(0x5a4d, 0)
  stub.writeUInt32LE(pe, 60)
  stub.writeUInt32LE(0x4550, pe)
  stub.writeUInt16LE(0x14c, pe + 4)
  stub.writeUInt16LE(1, pe + 6)
  stub.writeUInt16LE(224, pe + 20)
  stub.writeUInt16LE(0x102, pe + 22)
  stub.writeUInt16LE(0x10b, optional)
  stub.writeUInt32LE(512, optional + 60)
  stub.writeUInt32LE(512, table + 16)
  stub.writeUInt32LE(512, table + 20)
  return stub
}

function createNsisBinary(
  crc32: (bytes: Buffer) => number,
  flags: 0 | 1,
  extraBlocks: Buffer[] = [],
): Buffer {
  const header = Buffer.alloc(68, flags === 1 ? 0x41 : 0x42)
  const blocks = [header, ...extraBlocks]
  const blockBytes = blocks.flatMap((block) => {
    const length = Buffer.alloc(4)
    length.writeUInt32LE(block.length)
    return [length, block]
  })
  const overlayLength = 28 + blockBytes.reduce((total, block) => total + block.length, 0) + 4
  const overlay = Buffer.alloc(28)
  overlay.writeUInt32LE(flags, 0)
  Buffer.from('efbeadde4e756c6c736f6674496e7374', 'hex').copy(overlay, 4)
  overlay.writeUInt32LE(header.length, 20)
  overlay.writeUInt32LE(overlayLength, 24)

  const withoutCrc = Buffer.concat([minimalPeStub(), overlay, ...blockBytes])
  const crc = Buffer.alloc(4)
  crc.writeUInt32LE(crc32(withoutCrc.subarray(512)))
  return Buffer.concat([withoutCrc, crc])
}

describe('ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01', () => {
  it('uses the existing safe-exit lifecycle instead of tasklist/taskkill replacement', () => {
    const body = macroBody('customCheckAppRunning')

    expect(processTemplate).toMatch(/!ifmacrodef customCheckAppRunning\s+!insertmacro customCheckAppRunning/)
    expect(body).toContain('!insertmacro eshopCheckNetworkAddonInstallState')
    expect(installerInclude).toContain('!macro eshopRequestManagedAddonExit id')
    expect(installerInclude).toContain('--installer-upgrade')
    expect(installerInclude).toContain('Sleep 250')
    expect(installerInclude).toContain('eshopNetworkAddonExitTimeout')
    expect(instructionsOnly(installerInclude)).not.toMatch(/tasklist|find\.exe|taskkill|_KillProcess/i)
  })

  it('fails closed on failed or timed-out Add-on exit and never force terminates it', () => {
    const body = macroBody('customCheckAppRunning')

    expect(body).toContain('Exit E-Shop Desktop from its tray menu')
    expect(body).toContain('SetErrorLevel 2')
    expect(body).toContain('SetErrorLevel 3')
    expect(body.match(/\bQuit\b/g)).toHaveLength(2)
    expect(installerInclude).toContain('The managed Network Print Add-on did not exit safely before timeout. Stopping.')
    expect(instructionsOnly(installerInclude)).not.toMatch(
      /nsExec|ExecShell|taskkill|_KillProcess|CloseWindow|SendMessage/i,
    )
  })

  it('runs the exact check before install and uninstaller lifecycle work', () => {
    expect(installerTemplate).toMatch(/!ifmacrodef customInit\s+!insertmacro customInit/)
    expect(uninstallerTemplate).toMatch(/!ifmacrodef customUnInit\s+!insertmacro customUnInit/)
    expect(installSection.indexOf('!insertmacro CHECK_APP_RUNNING')).toBeLessThan(
      installSection.indexOf('!insertmacro uninstallOldVersion'),
    )
    expect(macroBody('customInit')).toContain('!insertmacro customCheckAppRunning')
    expect(macroBody('customUnInit')).toContain('!insertmacro customCheckAppRunning')
  })

  it('uses the CRC-verified successor uninstaller for the first predecessor handoff', () => {
    const body = macroBody('eshopUninstallPriorVersion')
    const checkBody = macroBody('customCheckAppRunning')

    expect(body).toContain('File /oname=eshop-current-uninstaller.exe "${UNINSTALLER_OUT_FILE}"')
    expect(body).toContain(
      'ExecWait \'"$PLUGINSDIR\\eshop-current-uninstaller.exe" /S /KEEP_APP_DATA /currentuser --keep-shortcuts --updated _?=$R1\'',
    )
    expect(body).not.toMatch(/ExecWait[^\n]*\$R2/)
    expect(body.indexOf('SetOutPath "$TEMP"')).toBeLessThan(body.indexOf('ExecWait'))
    expect(checkBody).toContain('!insertmacro eshopUninstallPriorVersion')
    expect(checkBody).toContain('$eshopDesktopInstallerPhase == "install"')
    expect(macroBody('customInit').indexOf('"init"')).toBeLessThan(
      macroBody('customInit').indexOf('!insertmacro customCheckAppRunning'),
    )
    expect(macroBody('customInit').indexOf('!insertmacro customCheckAppRunning')).toBeLessThan(
      macroBody('customInit').indexOf('"install"'),
    )
  })

  it('fails closed instead of executing an unverifiable prior installation', () => {
    const body = macroBody('eshopUninstallPriorVersion')

    expect(body).toContain('ReadRegStr $R1 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation')
    expect(body).toContain('ReadRegStr $R2 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString')
    expect(installerInclude).toContain('Function eshopGetQuotedPath')
    expect(body).toContain('!insertmacro eshopGetQuotedPath $R3 "$R2"')
    expect(body).toContain('$R3 != "$R1\\${UNINSTALL_FILENAME}"')
    expect(body).toContain('${OrIfNot} ${FileExists} "$R1\\${APP_EXECUTABLE_FILENAME}"')
    expect(body).toContain('${OrIfNot} ${FileExists} "$R3"')
    expect(body).toContain('SetErrorLevel 4')
    expect(body).toContain('SetErrorLevel 5')
    expect(body).toContain('ReadRegStr $R4 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation')
    expect(body).not.toMatch(/\bReturn\b/)
  })

  it('never returns from a macro that electron-builder expands into the install Section (0.4.0-rc.1 regression)', () => {
    // NSIS `Return` inside a Section ends the whole Section. 0.4.0-rc.1 shipped a
    // `Return` on the verified-absent Add-on path of eshopRequestManagedAddonExit,
    // which customCheckAppRunning expands into Section "install" before any file
    // is extracted, so the installer exited 0 without installing anything.
    const outsideFunctions = instructionsOnly(
      installerInclude.replace(/^Function\b[\s\S]*?^FunctionEnd\b/gm, ''),
    )
    expect(outsideFunctions).not.toMatch(/^\s*Return\b/m)

    const exitBody = macroBody('eshopRequestManagedAddonExit')
    const doneLabel = 'eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}'
    expect(exitBody.match(/\$R0 == 603\s+Goto eshopNetworkAddonExitDone_\$\{ESHOP_MANAGED_ADDON_EXIT_ID\}/g)).toHaveLength(2)
    expect(exitBody).toContain(`${doneLabel}:`)
    expect(exitBody.indexOf(`${doneLabel}:`)).toBeGreaterThan(exitBody.lastIndexOf('SetErrorLevel'))

    // The Section-reachable chain this guards.
    expect(macroBody('customCheckAppRunning')).toContain('!insertmacro eshopCheckNetworkAddonInstallState')
    expect(macroBody('eshopCheckNetworkAddonInstallState')).toContain('!insertmacro eshopCheckNetworkAddonProcess')
    expect(macroBody('eshopCheckNetworkAddonProcess')).toContain('!insertmacro eshopRequestManagedAddonExit')
    expect(macroBody('customInstall')).toContain('!insertmacro eshopCheckNetworkAddonProcess')
  })

  it('installs Desktop only when the optional Add-on payload is not bundled, without faking or touching an Add-on', () => {
    // The Add-on is an optional TEST ONLY component; the CI-built P2 rc line
    // carries no payload. Presence is decided at compile time from the build
    // input, because the preflight runs before any file is extracted.
    expect(installerInclude).toContain(
      '!if /FileExists "${BUILD_RESOURCES_DIR}/network-print-addon/E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"',
    )
    expect(installerInclude).toMatch(/!if \/FileExists [^\n]*network-print-addon[^\n]*\n\s*!define ESHOP_NETWORK_ADDON_PAYLOAD_PRESENT\n!endif/)

    const running = macroBody('customCheckAppRunning')
    expect(running).toMatch(/!ifdef ESHOP_NETWORK_ADDON_PAYLOAD_PRESENT\s+!insertmacro eshopCheckNetworkAddonInstallState\s+!else/)

    const install = macroBody('customInstall')
    const requiredCheck = install.indexOf('${IfNot} ${FileExists} "$INSTDIR\\resources\\app.asar"')
    const gate = install.indexOf('!ifdef ESHOP_NETWORK_ADDON_PAYLOAD_PRESENT')
    const elseBranch = install.indexOf('!else')
    expect(requiredCheck).toBeGreaterThan(-1)
    expect(install).toContain('${OrIfNot} ${FileExists} "$INSTDIR\\resources\\eshop-windows-provider\\dist\\index.js"')
    expect(install).toContain('SetErrorLevel 36')
    expect(requiredCheck).toBeLessThan(gate)
    expect(gate).toBeLessThan(elseBranch)

    // Payload-present branch keeps the full managed Add-on lifecycle.
    const bundled = install.slice(gate, elseBranch)
    expect(bundled).toContain('ExecWait \'"${ESHOP_NETWORK_ADDON_INSTALLER}" /S\' $R0')
    expect(bundled).toContain('!insertmacro eshopVerifyManagedAddonLifecycle')
    expect(bundled).toContain('WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed" "true"')
    expect(bundled).toContain('SetErrorLevel 21')

    // Desktop-only branch: no Add-on process, file, registry or marker activity;
    // the single HKCU Run write follows the branch for both package types.
    const endif = install.indexOf('!endif', elseBranch)
    const desktopOnly = instructionsOnly(install.slice(elseBranch, endif))
    expect(desktopOnly).not.toMatch(/ExecWait|nsProcess|ESHOP_NETWORK_ADDON_MARKER_KEY|ESHOP_NETWORK_ADDON_INSTALLER|ReadRegStr|WriteRegStr|DeleteRegKey|Delete |RMDir/)
    expect(desktopOnly).toContain('not marked as installed')
    const autostart = 'WriteRegStr HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}" \'"$INSTDIR\\${APP_EXECUTABLE_FILENAME}"\''
    expect(install.indexOf(autostart)).toBeGreaterThan(endif)
    expect(install.match(/WriteRegStr HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/g)).toHaveLength(1)
  })

  it('runs a real silent install smoke on every built installer before manifests or release assets exist', () => {
    const workflowRoot = resolve(desktopRoot, '..', '.github', 'workflows')
    const smokeScript = readFileSync(join(desktopRoot, 'scripts', 'windows-installer-smoke.ps1'), 'utf8')
    expect(smokeScript).toContain("-ArgumentList '/S'")
    expect(smokeScript).toContain('installer exited 0 but did not install')
    expect(smokeScript).toContain("'/currentuser', '/S', \"_?=$installDir\"")
    for (const workflow of ['desktop-windows-build.yml', 'desktop-release-pilot.yml']) {
      const text = readFileSync(join(workflowRoot, workflow), 'utf8')
      const build = text.indexOf('name: Build Windows installer (NSIS, unsigned)')
      const smoke = text.indexOf('windows-installer-smoke.ps1')
      const manifests = text.indexOf('name: Generate release foundation manifests')
      expect(build).toBeGreaterThan(-1)
      expect(smoke).toBeGreaterThan(build)
      expect(manifests).toBeGreaterThan(smoke)
    }
  })

  it('moves the prior uninstaller working directory to TEMP without changing AppData semantics', () => {
    const body = macroBody('customUnInit')

    expect(body.indexOf('!insertmacro customCheckAppRunning')).toBeLessThan(body.indexOf('SetOutPath "$TEMP"'))
    expect(installerInclude).not.toMatch(/RMDir\s+\/r\s+"?\$APPDATA|--delete-app-data/i)
    expect(readFileSync(join(desktopRoot, 'electron-builder.yml'), 'utf8')).toMatch(
      /^\s*deleteAppDataOnUninstall:\s*false\s*$/m,
    )
  })

  it('protects embedded-uninstaller CRC and preserves the one HKCU Run lifecycle', () => {
    expect(installerInclude).toContain('!define /ifndef MUI_UNICON "${MUI_ICON}"')
    expect(installerInclude).toContain('!if "${MUI_ICON}" != "${MUI_UNICON}"')
    expect(installerInclude.match(/^\s*WriteRegStr HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/gm)).toHaveLength(1)
    expect(installerInclude.match(/^\s*DeleteRegValue HKCU /gm)).toHaveLength(1)
    expect(installerInclude).toContain('"${ESHOP_DESKTOP_AUTOSTART_VALUE}"')
  })

  it('verifies outer and embedded NSIS CRCs and rejects mutations', async () => {
    const verifier = await import(pathToFileURL(resolve(verifierPath)).href) as NsisVerifier
    expect(verifier.crc32(Buffer.from('123456789'))).toBe(0xcbf43926)

    const uninstaller = createNsisBinary(verifier.crc32, 1)
    const installer = createNsisBinary(verifier.crc32, 0, [uninstaller])
    const inspected = verifier.inspectNsisInstaller(installer)
    expect(inspected.installer.flags).toBe(0)
    expect(inspected.uninstaller.flags).toBe(1)

    const corruptedOuter = Buffer.from(installer)
    corruptedOuter[corruptedOuter.length - 1] ^= 0xff
    expect(() => verifier.inspectNsisInstaller(corruptedOuter)).toThrow('DESKTOP_INSTALLER_NSIS_CRC_MISMATCH')

    const corruptedInner = Buffer.from(uninstaller)
    corruptedInner[corruptedInner.length - 1] ^= 0xff
    const installerWithCorruptedInner = createNsisBinary(verifier.crc32, 0, [corruptedInner])
    expect(() => verifier.inspectNsisInstaller(installerWithCorruptedInner)).toThrow(
      'DESKTOP_INSTALLER_NSIS_CRC_MISMATCH',
    )
  })

  it('keeps the integrity verifier read-only and specific to one embedded uninstaller', () => {
    expect(verifierSource).toMatch(/uninstallers\.length !== 1/)
    expect(verifierSource).toMatch(/DESKTOP_INSTALLER_NSIS_CRC_MISMATCH/)
    expect(verifierSource).not.toMatch(/writeFile|chmod|rename|unlink|rmSync|spawn|execFile|taskkill/i)
  })
})
