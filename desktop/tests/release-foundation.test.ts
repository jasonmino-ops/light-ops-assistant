import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
// @ts-ignore -- release-foundation.mjs is untyped ESM; these tests exercise its exported pure gates directly.
import { assertSupportedReleaseVersion, evaluateRcAdmission, expectedUpdateMetadataName, inferReleaseChannel, validateCompatMatrix } from '../scripts/release-foundation.mjs'

const script = join(__dirname, '..', 'scripts', 'release-foundation.mjs')
const desktopRoot = join(__dirname, '..')
const repositoryRoot = join(desktopRoot, '..')
// desktop/package.json is the unique Desktop version source (asserted below); the released line is pinned exactly
// so an unreviewed bump fails closed here instead of silently re-targeting the policy expectations.
const desktopVersion: string = JSON.parse(readFileSync(join(desktopRoot, 'package.json'), 'utf8')).version
const RELEASED_DESKTOP_VERSION = '0.4.0-rc.2'
const installer = `E-Shop-Desktop-Setup-${desktopVersion}.exe`
const p2TaskId = 'ES-DESKTOP-UX-01-P2-CASHIER-MINIMAL-SIMPLIFICATION'
const p2SourceCommit = 'db56bb9035afd74c28d26df42a7f7de89843bbce'
const productionSha = 'b4ff8e1dfbc1f095811b247e63e2bdf04534f5a4'
const nonAncestorProductionSha = '3110af05a4e38b433bb4e1bd5b1bbea80dfe0ae6'

function gitObjectAvailable(commit: string) {
  try {
    execFileSync('git', ['cat-file', '-e', `${commit}^{commit}`], { cwd: repositoryRoot, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function trustedRiskRegisterAvailable() {
  try {
    execFileSync('git', ['show', `origin/main:docs/governance/ES-ENGINEERING-RISK-BASED-DELIVERY-01-register.json`], {
      cwd: repositoryRoot,
      stdio: 'ignore',
    })
    return true
  } catch {
    return false
  }
}

function trustedRiskRegisterMatchesWorkingTree() {
  try {
    const trusted = execFileSync('git', ['show', 'origin/main:docs/governance/ES-ENGINEERING-RISK-BASED-DELIVERY-01-register.json'], {
      cwd: repositoryRoot,
      encoding: 'utf8',
    })
    const working = readFileSync(join(repositoryRoot, 'docs/governance/ES-ENGINEERING-RISK-BASED-DELIVERY-01-register.json'), 'utf8')
    return trusted === working
  } catch {
    return false
  }
}

function runReleaseFoundation(args: string[], options: { cwd?: string } = {}) {
  return execFileSync(process.execPath, [script, ...args], {
    cwd: options.cwd ?? desktopRoot,
    encoding: 'utf8',
    env: {
      ...process.env,
      GITHUB_SHA: '0123456789abcdef0123456789abcdef01234567',
      GITHUB_WORKFLOW: 'test-workflow',
      GITHUB_RUN_ID: '12345',
      BUILD_TIMESTAMP: '2026-07-18T00:00:00.000Z',
    },
  })
}

function makeReleaseDir(metadataName = 'latest.yml') {
  const dir = mkdtempSync(join(tmpdir(), 'ep-mb3-07a-release-'))
  writeFileSync(join(dir, installer), 'installer-bytes')
  writeFileSync(join(dir, `${installer}.blockmap`), 'blockmap-bytes')
  writeFileSync(
    join(dir, metadataName),
    [
      `version: ${desktopVersion}`,
      'files:',
      `  - url: ${installer}`,
      '    sha512: test-sha512',
      `path: ${installer}`,
      'sha512: test-sha512',
      '',
    ].join('\n'),
  )
  return dir
}

describe('EP-MB3-07A release foundation policy', () => {
  it('keeps desktop/package.json as the unique Desktop version source', () => {
    const output = runReleaseFoundation(['policy'])
    const result = JSON.parse(output)
    expect(result.versionSource).toBe('desktop/package.json')
    expect(desktopVersion).toBe(RELEASED_DESKTOP_VERSION)
    expect(result.desktopVersion).toBe(desktopVersion)
    expect(result.releaseLine).toBe('ES-RELEASE-MANAGEMENT-01-P2-RC')
    expect(result.releaseChannel).toBe('rc')
    expect(result.rcAdmission).toEqual({
      status: 'ADMITTED',
      groups: [
        'ActivationRuntime', 'CredentialStore', 'Payment', 'Prisma', 'Scanner', 'WindowManager',
        'cashier/customer/mobile business', 'main startup gate',
      ],
    })
    expect(result.defaultRuntimeChannel).toBe('stable')
    expect(result.distributionClass).toBe('unsigned-internal')
    expect(result.tag).toBe(`desktop-v${desktopVersion}`)
    expect(result.installerName).toBe(installer)
    expect(result.updateMetadataName).toBe('latest.yml')
    expect(result.frozenBoundary.every((group: { status: string }) => group.status === 'PASS')).toBe(true)
  })

  it('accepts only the exact authorized frozen-boundary successor bytes', () => {
    const output = runReleaseFoundation(['policy'])
    const result = JSON.parse(output)
    const authorized: { label: string; snapshot: string }[] = result.frozenBoundary
      .filter((group: { authorizedSuccessorSnapshot?: string }) => group.authorizedSuccessorSnapshot)
      .map((group: { label: string; authorizedSuccessorSnapshot: string }) => ({
        label: group.label,
        snapshot: group.authorizedSuccessorSnapshot,
      }))

    const cashierDigest = createHash('sha256')
      .update(readFileSync(join(repositoryRoot, 'app/cashier/page.tsx'))).digest('hex')
    const expectedCashierSnapshotByDigest = new Map([
      ['8cdf50c3ce9db38e0b160a367ab1e12b632ae4e86a0cbdb9e55b0fbeb24623e6', '5211e38dd2d3c1636f76673ab3dd2816a9657b12'],
      ['5698c31fb723a498ba3b4775aca4d547ff6d80cb201e2d9a6124e3f70d9e251f', '332137496dd3578a0a8eb3fcc83e5e835f52aae1'],
      // ES-RELEASE-MANAGEMENT-01 P2 G1 ADMITTED: exact cashier bytes of the admitted rc snapshot 59d4ea20b (PR #125).
      ['a2a73545f853e43aeb271534859685c80fc115cdd39d62c5da940fdd4bea7f7a', '59d4ea20b0a8c2161cff419086a088d34834a78d'],
      // Re-issued admission of 2026-12-25: exact cashier bytes of the admitted snapshot 4c740f1ed (PR #245, M2-0A WP-B).
      ['1a94dfaf7fede8e506b849674e1abdf3c745e761b4f7d1583d02961daeba4989', '4c740f1ed196d8e8965974dc110d8498bb6003f4'],
    ])
    if (cashierDigest === '5c00b6d10ee6deb79b9574cf0d0bcfe9d18c6d7456fcd2adbca3af8265b9320c') {
      const exactProduct = execFileSync('git', ['log', '-1', '--format=%H', '--', 'app/cashier/page.tsx'], {
        cwd: repositoryRoot, encoding: 'utf8',
      }).trim()
      expectedCashierSnapshotByDigest.set(cashierDigest, exactProduct)
    }
    expect(expectedCashierSnapshotByDigest.has(cashierDigest)).toBe(true)
    // P2 G1 ADMITTED, re-issued 2026-12-25 (docs/releases/ES-RELEASE-MANAGEMENT-01/p2-rc-frozen-boundary-admission.json):
    // the eight rc groups are admitted at exactly the recorded commits.
    const rcAdmissionRecord = JSON.parse(readFileSync(
      join(repositoryRoot, 'docs/releases/ES-RELEASE-MANAGEMENT-01/p2-rc-frozen-boundary-admission.json'), 'utf8'))
    expect(rcAdmissionRecord.status).toBe('ADMITTED')
    expect(rcAdmissionRecord.groups).toEqual({
      'main startup gate': '93081d87b5c18fb49bfd09c74c5ef4ac0743788a',
      Prisma: '482be82d1efafc1939573ecf681b55998af3217f',
      Payment: 'e5c9210c5e297817196ac5fd2f4f4a21e1975b40',
      Scanner: 'eb093decba549b53464cfd253b7e7d205ce2084f',
      'cashier/customer/mobile business': '4c740f1ed196d8e8965974dc110d8498bb6003f4',
      ActivationRuntime: '81421b8e896a5dd937c68bd37ee73923619fc355',
      CredentialStore: '81421b8e896a5dd937c68bd37ee73923619fc355',
      WindowManager: '93081d87b5c18fb49bfd09c74c5ef4ac0743788a',
    })
    expect(authorized.filter(({ label }) => label !== 'main startup gate')).toEqual([
      { label: 'ActivationRuntime', snapshot: '81421b8e896a5dd937c68bd37ee73923619fc355' },
      { label: 'CredentialStore', snapshot: '81421b8e896a5dd937c68bd37ee73923619fc355' },
      { label: 'WindowManager', snapshot: '93081d87b5c18fb49bfd09c74c5ef4ac0743788a' },
      { label: 'Prisma', snapshot: '482be82d1efafc1939573ecf681b55998af3217f' },
      { label: 'Payment', snapshot: 'e5c9210c5e297817196ac5fd2f4f4a21e1975b40' },
      { label: 'Scanner', snapshot: 'eb093decba549b53464cfd253b7e7d205ce2084f' },
      { label: 'cashier/customer/mobile business', snapshot: expectedCashierSnapshotByDigest.get(cashierDigest) },
    ])
    expect(expectedCashierSnapshotByDigest.get(cashierDigest)).toBe(rcAdmissionRecord.groups['cashier/customer/mobile business'])
    for (const label of [
      'main startup gate', 'Prisma', 'Payment', 'Scanner', 'cashier/customer/mobile business',
      'ActivationRuntime', 'CredentialStore', 'WindowManager',
    ]) {
      const group = result.frozenBoundary.find((entry: { label: string }) => entry.label === label)
      expect(group.status).toBe('PASS')
      expect(group.rcAdmissionSnapshot).toBe(rcAdmissionRecord.groups[label])
      expect(group.authorizedSuccessorSnapshot).toBe(rcAdmissionRecord.groups[label])
      expect(group.changed.length).toBeGreaterThan(0)
    }
    const startupPath = 'desktop/src/main/main.ts'
    const startupDigest = createHash('sha256').update(readFileSync(join(repositoryRoot, startupPath))).digest('hex')
    const expectedStartupByDigest = new Map([
      // Startup snapshot 227146b9.
      ['ae6dc84429ccb32e79586c7d92dda451465af6bfac86ae4dd6e9f8e5cd4ea2a9', {
        label: 'main startup gate',
        status: 'PASS',
        changed: [startupPath],
        authorizedSuccessorSnapshot: '227146b9e215e1441082c04e8941de8611592226',
      }],
      // Exact unified product a8c13b2d bytes; under P2 G1 ADMITTED the rc snapshot 2f981274e is the exact successor
      // (the unified-print EXACT_STARTUP_GATE marker no longer applies once the rc admission names this group).
      ['d107112f589beb9a08c426e5aeff48bb659670f604e93960ce24d50022d92664', {
        label: 'main startup gate',
        status: 'PASS',
        changed: [startupPath],
        authorizedSuccessorSnapshot: '2f981274eaec49c9ccd4db8a74b3ff287a4ee92d',
        rcAdmissionSnapshot: '2f981274eaec49c9ccd4db8a74b3ff287a4ee92d',
      }],
      // Exact M1 Desktop line bytes (93081d87b, PR #247); the re-issued admission of 2026-12-25 names this snapshot.
      ['dcbe793c9347ce0c211367e09315ead94502802beaa1c0e1d2aa7482a555f3c1', {
        label: 'main startup gate',
        status: 'PASS',
        changed: [startupPath],
        authorizedSuccessorSnapshot: '93081d87b5c18fb49bfd09c74c5ef4ac0743788a',
        rcAdmissionSnapshot: '93081d87b5c18fb49bfd09c74c5ef4ac0743788a',
      }],
    ])
    expect(expectedStartupByDigest.has(startupDigest)).toBe(true)
    expect(result.frozenBoundary.filter((group: { label: string }) => group.label === 'main startup gate'))
      .toEqual([expectedStartupByDigest.get(startupDigest)])
    expect(() => runReleaseFoundation([
      'policy',
      '--baseline',
      '439dcac561734d07b9e022c8d99e693c99d26794',
    ])).toThrow(/frozen boundary changed: ActivationRuntime, CredentialStore, main startup gate, WindowManager/)
  })

  it('writes and verifies release provenance plus SHA manifest without secrets', () => {
    const releaseDir = makeReleaseDir()
    const output = runReleaseFoundation(['write', '--release-dir', releaseDir])
    const result = JSON.parse(output)
    expect(result.result).toBe('PASS')
    expect(result.shaEntries).toBe(5)
    expect(readdirSync(releaseDir).sort()).toEqual([
      'SHA256SUMS.txt',
      `${installer}.blockmap`,
      installer,
      'latest.yml',
      `release-notes-${desktopVersion}.md`,
      `release-provenance-${desktopVersion}.json`,
    ].sort())

    const provenance = JSON.parse(readFileSync(join(releaseDir, result.provenance), 'utf8'))
    expect(provenance.schemaVersion).toBe('ep-mb3-07a.release-provenance.v1')
    expect(provenance.distributionClass).toBe('unsigned-internal')
    expect(provenance.signingStatus).toBe('unsigned-internal')
    expect(JSON.stringify(provenance)).not.toMatch(/TOKEN|SECRET|PASSWORD|Authorization|Bearer/)

    const verifyOutput = runReleaseFoundation(['verify', '--release-dir', releaseDir])
    expect(JSON.parse(verifyOutput).result).toBe('PASS')
  })

  it('rejects signed-commercial claims during Phase 1', () => {
    const releaseDir = makeReleaseDir()
    expect(() =>
      runReleaseFoundation(['write', '--release-dir', releaseDir, '--distribution-class', 'signed-commercial']),
    ).toThrow(/unsigned-internal/)
  })

  it('rejects tampered assets when SHA manifest no longer matches', () => {
    const releaseDir = makeReleaseDir()
    runReleaseFoundation(['write', '--release-dir', releaseDir])
    writeFileSync(join(releaseDir, 'latest.yml'), 'tampered')
    expect(() => runReleaseFoundation(['verify', '--release-dir', releaseDir])).toThrow(/SHA mismatch/)
  })

  it('rejects builder-debug.yml as an unexpected published asset', () => {
    const releaseDir = makeReleaseDir()
    runReleaseFoundation(['write', '--release-dir', releaseDir])
    writeFileSync(join(releaseDir, 'builder-debug.yml'), 'diagnostic output')
    expect(() => runReleaseFoundation(['verify', '--release-dir', releaseDir])).toThrow(
      /release asset allowlist mismatch.*builder-debug\.yml/,
    )
  })

  it('removes only electron-builder diagnostic metadata before release verification', () => {
    const workflow = readFileSync(join(repositoryRoot, '.github/workflows/desktop-windows-build.yml'), 'utf8')
    const cleanupStep = workflow.indexOf('Remove electron-builder diagnostic metadata')
    const diagnosticPath = workflow.indexOf('$diagnostic = ".\\release\\builder-debug.yml"')
    const exactRemoval = workflow.indexOf('Remove-Item -LiteralPath $diagnostic -Force')
    const manifestStep = workflow.indexOf('Generate release foundation manifests')

    expect(cleanupStep).toBeGreaterThan(-1)
    expect(diagnosticPath).toBeGreaterThan(cleanupStep)
    expect(exactRemoval).toBeGreaterThan(diagnosticPath)
    expect(manifestStep).toBeGreaterThan(exactRemoval)
  })

  it('rejects arbitrary extra files as unexpected published assets', () => {
    const releaseDir = makeReleaseDir()
    runReleaseFoundation(['write', '--release-dir', releaseDir])
    writeFileSync(join(releaseDir, 'operator-note.txt'), 'not a formal release asset')
    expect(() => runReleaseFoundation(['verify', '--release-dir', releaseDir])).toThrow(
      /release asset allowlist mismatch.*operator-note\.txt/,
    )
  })

  it('rejects missing allowlisted published assets', () => {
    const releaseDir = makeReleaseDir()
    runReleaseFoundation(['write', '--release-dir', releaseDir])
    unlinkSync(join(releaseDir, 'latest.yml'))
    expect(() => runReleaseFoundation(['verify', '--release-dir', releaseDir])).toThrow(
      /release asset allowlist mismatch.*latest\.yml/,
    )
  })

  it('rejects duplicate asset filenames in release directories', () => {
    const releaseDir = makeReleaseDir()
    mkdirSync(join(releaseDir, 'nested'))
    writeFileSync(join(releaseDir, 'nested', 'ignored.txt'), 'not a release asset')
    runReleaseFoundation(['write', '--release-dir', releaseDir])
    const shaManifest = readFileSync(join(releaseDir, 'SHA256SUMS.txt'), 'utf8')
    writeFileSync(join(releaseDir, 'SHA256SUMS.txt'), `${shaManifest}${shaManifest.split('\n')[0]}\n`)
    expect(() => runReleaseFoundation(['verify', '--release-dir', releaseDir])).toThrow(/duplicate release asset filename/)
  })
})

describe('risk-based source acceptance policy', () => {
  it.skipIf(!gitObjectAvailable(p2SourceCommit) || !trustedRiskRegisterAvailable() || !trustedRiskRegisterMatchesWorkingTree())('rejects a historical P2 source pilot after its exact authorization is closed', () => {
    expect(() => runReleaseFoundation([
      'source-policy',
      '--task-id',
      p2TaskId,
      '--source-commit',
      p2SourceCommit,
      '--production-sha',
      productionSha,
    ])).toThrow(/scope exception is not the exact active authorization/)
  })

  it('fails closed for an unregistered source task', () => {
    expect(() => runReleaseFoundation([
      'source-policy',
      '--task-id',
      'ES-UNREGISTERED-SOURCE-TASK',
      '--source-commit',
      p2SourceCommit,
      '--production-sha',
      productionSha,
    ])).toThrow(/unregistered source acceptance task/)
  })

  it('fails closed when the registered source commit is substituted', () => {
    expect(() => runReleaseFoundation([
      'source-policy',
      '--task-id',
      p2TaskId,
      '--source-commit',
      '150524da711bbb886afed086064ad1965b6d80d7',
      '--production-sha',
      productionSha,
    ])).toThrow(/source commit does not match registered task/)
  })

  it.skipIf(!trustedRiskRegisterAvailable() || !trustedRiskRegisterMatchesWorkingTree())('fails closed when the declared Production SHA is outside current main lineage', () => {
    expect(() => runReleaseFoundation([
      'source-policy',
      '--task-id',
      p2TaskId,
      '--source-commit',
      p2SourceCommit,
      '--production-sha',
      nonAncestorProductionSha,
    ])).toThrow(/Production SHA is not an ancestor/)
  })

  it.skipIf(!trustedRiskRegisterAvailable() || trustedRiskRegisterMatchesWorkingTree())('fails closed before integration when the working register differs from trusted origin/main', () => {
    expect(() => runReleaseFoundation([
      'source-policy',
      '--task-id',
      p2TaskId,
      '--source-commit',
      p2SourceCommit,
      '--production-sha',
      productionSha,
    ])).toThrow(/working-tree risk-based delivery register differs from trusted origin\/main/)
  })
})

describe('ES-RELEASE-MANAGEMENT-01 P2 ⑨⑩ rc channel, compat matrix and rc admission', () => {
  const repoMatrix = JSON.parse(readFileSync(join(repositoryRoot, 'desktop/compat-matrix.json'), 'utf8'))
  const repoAdmission = JSON.parse(readFileSync(join(repositoryRoot, 'docs/releases/ES-RELEASE-MANAGEMENT-01/p2-rc-frozen-boundary-admission.json'), 'utf8'))
  const hrtContractVersion = JSON.parse(readFileSync(join(repositoryRoot, 'packages/hrt-contract/package.json'), 'utf8')).version
  const providerCommit = '7785be145d5259991038d17839d322e2694e338c'
  const facts = (desktopVersion: string) => ({ desktopVersion, hrtContractVersion, providerCommit, addonVersion: '0.1.0-commercial-rc.10' })

  it('infers pilot / rc / stable from the version string and keeps latest.yml for every channel', () => {
    expect(inferReleaseChannel('0.2.0-pilot.2')).toBe('pilot')
    expect(inferReleaseChannel('0.4.0-rc.1')).toBe('rc')
    expect(inferReleaseChannel('0.4.0')).toBe('stable')
    expect(() => inferReleaseChannel('0.4.0-beta.1')).toThrow(/unsupported prerelease channel/)
    expect(expectedUpdateMetadataName('rc')).toBe('latest.yml')
    expect(expectedUpdateMetadataName('pilot')).toBe('latest.yml')
  })

  it('admits only the Phase 1 pilot version and the P2 0.4.0-rc.N line; stable fails closed', () => {
    expect(assertSupportedReleaseVersion({ channel: 'pilot', version: '0.2.0-pilot.2' })).toBe('EP-MB3-07A-PHASE1-PILOT')
    expect(() => assertSupportedReleaseVersion({ channel: 'pilot', version: '0.2.0-pilot.3' })).toThrow(/Phase 1 must use 0\.2\.0-pilot\.2/)
    expect(assertSupportedReleaseVersion({ channel: 'rc', version: '0.4.0-rc.1' })).toBe('ES-RELEASE-MANAGEMENT-01-P2-RC')
    expect(assertSupportedReleaseVersion({ channel: 'rc', version: '0.4.0-rc.12' })).toBe('ES-RELEASE-MANAGEMENT-01-P2-RC')
    expect(() => assertSupportedReleaseVersion({ channel: 'rc', version: '0.3.0-rc.7' })).toThrow(/0\.4\.0-rc\.N/)
    expect(() => assertSupportedReleaseVersion({ channel: 'rc', version: '0.5.0-rc.1' })).toThrow(/0\.4\.0-rc\.N/)
    expect(() => assertSupportedReleaseVersion({ channel: 'stable', version: '0.4.0' })).toThrow(/Signed Distribution Gate/)
  })

  it('validates the committed compat matrix against repository facts for pilot and the first rc', () => {
    expect(validateCompatMatrix(repoMatrix, facts('0.2.0-pilot.2'))).toMatchObject({ result: 'PASS', channel: 'pilot', updater: 'none' })
    expect(validateCompatMatrix(repoMatrix, facts('0.4.0-rc.1'))).toMatchObject({ result: 'PASS', channel: 'rc', updater: 'discover-download-only', cloudApiSchema: 1 })
    expect(validateCompatMatrix(repoMatrix, facts('0.4.0-rc.2'))).toMatchObject({ result: 'PASS', channel: 'rc', updater: 'discover-download-only', cloudApiSchema: 1 })
    expect(() => validateCompatMatrix(repoMatrix, facts('0.4.0-rc.3'))).toThrow(/no entry for Desktop 0\.4\.0-rc\.3/)
    expect(() => validateCompatMatrix(repoMatrix, { ...facts('0.4.0-rc.1'), hrtContractVersion: '9.9.9' })).toThrow(/hrtContract/)
    expect(() => validateCompatMatrix(repoMatrix, { ...facts('0.4.0-rc.1'), providerCommit: 'a'.repeat(40) })).toThrow(/providerCommit/)
    expect(() => validateCompatMatrix(repoMatrix, { ...facts('0.4.0-rc.1'), addonVersion: '0.2.0' })).toThrow(/addonVersion/)
    const wrongChannel = structuredClone(repoMatrix)
    wrongChannel.entries['0.4.0-rc.1'].channel = 'pilot'
    expect(() => validateCompatMatrix(wrongChannel, facts('0.4.0-rc.1'))).toThrow(/channel must be rc/)
    const badSchema = structuredClone(repoMatrix)
    badSchema.entries['0.4.0-rc.1'].cloudApiSchema = 2
    expect(() => validateCompatMatrix(badSchema, facts('0.4.0-rc.1'))).toThrow(/cloudApiSchema must be 1/)
    expect(() => validateCompatMatrix({ schemaVersion: 1, entries: {} }, facts('0.4.0-rc.1'))).toThrow(/no entries/)
  })

  it('compat CLI passes for the committed Desktop version and rejects a foreign Provider commit', () => {
    const result = JSON.parse(runReleaseFoundation(['compat']))
    expect(result.result).toBe('PASS')
    expect(result.version).toBe(desktopVersion)
    expect(() => runReleaseFoundation(['compat', '--provider-commit', 'b'.repeat(40)])).toThrow(/providerCommit/)
  })

  it('rc admission record is ADMITTED by the Founder with admittedBy/admittedAt and ADMITTED needs Founder fields', () => {
    expect(evaluateRcAdmission(repoAdmission)).toMatchObject({ status: 'ADMITTED' })
    expect(repoAdmission.admittedBy).toBe('Founder')
    expect(Number.isNaN(Date.parse(repoAdmission.admittedAt))).toBe(false)
    expect(() => evaluateRcAdmission({ ...repoAdmission, status: 'PENDING_FOUNDER_ADMISSION' })).not.toThrow()
    expect(Object.keys(evaluateRcAdmission(repoAdmission).groups).sort()).toEqual([
      'ActivationRuntime', 'CredentialStore', 'Payment', 'Prisma', 'Scanner', 'WindowManager',
      'cashier/customer/mobile business', 'main startup gate',
    ])
    const { admittedBy: _by, admittedAt: _at, ...withoutFounderFields } = repoAdmission
    expect(() => evaluateRcAdmission({ ...withoutFounderFields, status: 'ADMITTED' })).toThrow(/admittedBy and admittedAt/)
    expect(() => evaluateRcAdmission({ ...repoAdmission, admittedBy: '' })).toThrow(/admittedBy and admittedAt/)
    expect(() => evaluateRcAdmission({ ...repoAdmission, admittedAt: 'not-a-date' })).toThrow(/admittedBy and admittedAt/)
    expect(evaluateRcAdmission({ ...repoAdmission, status: 'ADMITTED', admittedBy: 'Founder', admittedAt: '2026-12-06T00:00:00Z' })).toMatchObject({ status: 'ADMITTED' })
    expect(() => evaluateRcAdmission({ ...repoAdmission, groups: { ...repoAdmission.groups, Printer: 'c'.repeat(40) } })).not.toThrow()
    expect(() => evaluateRcAdmission({ ...repoAdmission, groups: { ...repoAdmission.groups, 'Not A Group': 'c'.repeat(40) } })).toThrow(/unknown frozen group/)
    expect(() => evaluateRcAdmission({ ...repoAdmission, releaseLine: '0.5.0-rc' })).toThrow(/0\.4\.0-rc record/)
  })

  it('controlled release workflow accepts pilot|rc only, keeps --publish never and validates the compat matrix', () => {
    const workflow = readFileSync(join(repositoryRoot, '.github/workflows/desktop-release-pilot.yml'), 'utf8')
    expect(workflow).toContain("-notmatch '-(pilot|rc)\\.'")
    expect(workflow).toContain('electron-builder --win --x64 --publish never')
    expect(workflow).toContain('release-foundation.mjs compat --provider-commit $env:PROVIDER_COMMIT')
    expect(workflow).toContain('Stage allowlisted pilot release assets')
    expect(workflow).toContain('environment: pilot-release')
    expect(workflow).not.toMatch(/ref: 7785be145d5259991038d17839d322e2694e338c/)
    expect(workflow).toContain('ref: ${{ env.PROVIDER_COMMIT }}')
  })
})
