import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  ADDON_MANIFEST_RESOURCE_PATH,
  DESKTOP_VERSION_HEADER_NAMES,
  buildDesktopVersionHeaders,
  collectDesktopVersionHeaders,
  normalizeReportableVersion,
  readPackagedAddonVersion,
  resolvePackagedComponentVersions,
} from '../src/main/desktopVersionHeaders'
import { readPackagedProviderVersion, resolveWindowsProviderEntry } from '../src/main/provider/providerProcess'
import { getHealthSnapshot, updateHealth } from '../src/main/runtimeHealth'

function tempResources(input: { providerVersion?: unknown; addonVersion?: unknown; providerPackageJson?: string }) {
  const resourcesPath = mkdtempSync(join(tmpdir(), 'eshop-p2-resources-'))
  const providerDir = join(resourcesPath, 'eshop-windows-provider')
  mkdirSync(join(providerDir, 'dist'), { recursive: true })
  writeFileSync(join(providerDir, 'dist', 'index.js'), '// provider entry\n')
  if (input.providerPackageJson !== undefined) {
    writeFileSync(join(providerDir, 'package.json'), input.providerPackageJson)
  } else if (input.providerVersion !== undefined) {
    writeFileSync(join(providerDir, 'package.json'), JSON.stringify({ name: 'eshop-windows-provider', version: input.providerVersion }))
  }
  if (input.addonVersion !== undefined) {
    const manifestPath = join(resourcesPath, ...ADDON_MANIFEST_RESOURCE_PATH)
    mkdirSync(join(resourcesPath, ADDON_MANIFEST_RESOURCE_PATH[0]), { recursive: true })
    writeFileSync(manifestPath, JSON.stringify({ schemaVersion: 1, version: input.addonVersion }))
  }
  return resourcesPath
}

describe('ES-RELEASE-MANAGEMENT-01 P2 ⑤ desktop version headers', () => {
  it('normalizes reportable versions and rejects placeholders and malformed values', () => {
    expect(normalizeReportableVersion('0.4.0-rc.1')).toBe('0.4.0-rc.1')
    expect(normalizeReportableVersion('  1.2.3+build.7 ')).toBe('1.2.3+build.7')
    expect(normalizeReportableVersion('0.0.0')).toBeNull()
    expect(normalizeReportableVersion('')).toBeNull()
    expect(normalizeReportableVersion(null)).toBeNull()
    expect(normalizeReportableVersion('bad value')).toBeNull()
    expect(normalizeReportableVersion('-leading-dash')).toBeNull()
    expect(normalizeReportableVersion('v'.repeat(65))).toBeNull()
    expect(normalizeReportableVersion('v'.repeat(64))).toBe('v'.repeat(64))
  })

  it('builds only the headers that have a reportable value', () => {
    expect(buildDesktopVersionHeaders({ desktopVersion: '0.4.0-rc.1', providerVersion: null, addonVersion: undefined })).toEqual({
      [DESKTOP_VERSION_HEADER_NAMES.desktop]: '0.4.0-rc.1',
    })
    expect(buildDesktopVersionHeaders({ desktopVersion: '0.0.0', providerVersion: '1.2.3', addonVersion: '0.1.0-commercial-rc.10' })).toEqual({
      [DESKTOP_VERSION_HEADER_NAMES.provider]: '1.2.3',
      [DESKTOP_VERSION_HEADER_NAMES.addon]: '0.1.0-commercial-rc.10',
    })
    expect(buildDesktopVersionHeaders({ desktopVersion: null, providerVersion: null, addonVersion: null })).toEqual({})
  })

  it('reads the packaged Provider version from the package.json next to dist/index.js', () => {
    const resourcesPath = tempResources({ providerVersion: '2.0.0-pilot.3' })
    expect(readPackagedProviderVersion(join(resourcesPath, 'eshop-windows-provider', 'dist', 'index.js'))).toBe('2.0.0-pilot.3')
    expect(readPackagedProviderVersion(null)).toBeNull()
    expect(readPackagedProviderVersion(join(resourcesPath, 'missing', 'dist', 'index.js'))).toBeNull()
    expect(readPackagedProviderVersion(join(tempResources({ providerVersion: 42 }), 'eshop-windows-provider', 'dist', 'index.js'))).toBeNull()
    expect(readPackagedProviderVersion(join(tempResources({ providerPackageJson: '{not json' }), 'eshop-windows-provider', 'dist', 'index.js'))).toBeNull()
  })

  it('reads the packaged Add-on manifest version and tolerates its absence', () => {
    expect(readPackagedAddonVersion(tempResources({ addonVersion: '0.1.0-commercial-rc.10' }))).toBe('0.1.0-commercial-rc.10')
    expect(readPackagedAddonVersion(tempResources({}))).toBeNull()
    expect(readPackagedAddonVersion(tempResources({ addonVersion: 'bad value' }))).toBeNull()
    expect(readPackagedAddonVersion(null)).toBeNull()
  })

  it('resolves component versions once into runtime health and the collector reports them', () => {
    const resourcesPath = tempResources({ providerVersion: '1.2.3', addonVersion: '0.1.0-commercial-rc.10' })
    expect(getHealthSnapshot().componentVersions).toEqual({ provider: null, addon: null })
    resolvePackagedComponentVersions({ resourcesPath, env: {} })
    expect(getHealthSnapshot().componentVersions).toEqual({ provider: '1.2.3', addon: '0.1.0-commercial-rc.10' })

    // Before app.ready the desktop version placeholder must not be reported.
    expect(collectDesktopVersionHeaders()).toEqual({
      [DESKTOP_VERSION_HEADER_NAMES.provider]: '1.2.3',
      [DESKTOP_VERSION_HEADER_NAMES.addon]: '0.1.0-commercial-rc.10',
    })
    updateHealth({ version: '0.4.0-rc.1' }, 'test.version')
    expect(collectDesktopVersionHeaders()).toEqual({
      [DESKTOP_VERSION_HEADER_NAMES.desktop]: '0.4.0-rc.1',
      [DESKTOP_VERSION_HEADER_NAMES.provider]: '1.2.3',
      [DESKTOP_VERSION_HEADER_NAMES.addon]: '0.1.0-commercial-rc.10',
    })

    // Once both are known a later attempt is a no-op (resources are static for an installation).
    resolvePackagedComponentVersions({ resourcesPath: tempResources({ providerVersion: '9.9.9' }), env: {} })
    expect(getHealthSnapshot().componentVersions.provider).toBe('1.2.3')
  })

  it('does not report a Provider version from an explicit dev entry override', () => {
    const resourcesPath = tempResources({ providerVersion: '1.2.3' })
    const entryPath = join(resourcesPath, 'eshop-windows-provider', 'dist', 'index.js')
    expect(buildDesktopVersionHeaders({
      desktopVersion: null,
      providerVersion: null,
      addonVersion: null,
    })).toEqual({})
    // resolveWindowsProviderEntry classifies ESHOP_WINDOWS_PROVIDER_ENTRY as 'env-entry'; that source is skipped by the resolver.
    expect(resolveWindowsProviderEntry({ env: { ESHOP_WINDOWS_PROVIDER_ENTRY: entryPath }, resourcesPath }).source).toBe('env-entry')
    expect(resolveWindowsProviderEntry({ env: {}, resourcesPath }).source).toBe('resources')
  })
})
