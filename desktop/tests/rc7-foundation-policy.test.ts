import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

const actual = resolve(__dirname, '../..')
const source = '38789247ff22f2817a3c7d8893019321d59ff58a'
const mainBase = '3213c681744c4855c76b7bbbd6beb667862bf3fc'
const branch = 'codex/es-rc7-consolidated-build-admission'
const prefix = 'docs/desktop/es-desktop-print-candidate-consolidation-01-rc7-foundation'
const recordPath = `${prefix}.json`, approvalPath = `${prefix}-approval.json`, inputsPath = `${prefix}-build-inputs.json`
const code = ['desktop/scripts/build-single-installer.mjs', 'desktop/scripts/release-foundation.mjs',
  'desktop/scripts/rc7-foundation-policy.mjs', 'desktop/tests/rc7-foundation-policy.test.ts'].sort()
// Small synthetic components; no private release archive, Provider checkout,
// network service or real signature is needed by this test suite. Production
// constants are changed only in its disposable clone, never in the Candidate.
let addon: string, addonManifest: string, providerCommit: string
const providerSources = { '.gitignore': '/artifacts\n', 'package.json': '{"name":"synthetic-provider"}\n', 'src/provider.ts': 'export const fixture = true\n' }
const providerArtifacts = { 'dist/provider.js': 'exports.fixture = true\n', 'package.json': '{"name":"synthetic-provider-artifact"}\n' }
const dataPins = ['PROVIDER', 'ADDON_INSTALLER_SHA256', 'ADDON_MANIFEST_SHA256', 'PROVIDER_SOURCE', 'PROVIDER_ARTIFACT']
function normalizePins(s: string) { for (const name of dataPins) s = s.replace(new RegExp(`(const ${name} = )'[^']+'`), "$1'<SYNTHETIC_DATA_PIN>'"); return s }
const sha = (x: string | Buffer) => createHash('sha256').update(x).digest('hex')
function canonical(v: any): string { return Array.isArray(v) ? `[${v.map(canonical).join(',')}]` :
  v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v) }
const env = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^GIT_/i.test(k)))
let sandbox: string, repo: string, provider: string, good: string, trustedMain: string
function git(...args: string[]) { return execFileSync('git', args, { cwd: repo, env: env(), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }
const json = (p: string) => JSON.parse(readFileSync(join(repo, p), 'utf8'))
const write = (p: string, value: any) => { mkdirSync(resolve(repo, p, '..'), { recursive: true }); writeFileSync(join(repo, p), JSON.stringify(value, null, 2) + '\n') }
function commit() { git('add', '-A'); git('-c', 'user.name=RC7 Fixture', '-c', 'user.email=fixture@invalid', 'commit', '--allow-empty', '-m', 'SYNTHETIC TEST FIXTURE ONLY'); return git('rev-parse', 'HEAD') }
function trust() { const h = git('-c', 'user.name=RC7 Fixture', '-c', 'user.email=fixture@invalid', 'commit-tree', git('rev-parse', 'HEAD^{tree}'), '-p', mainBase, '-m', 'SYNTHETIC TRUST ONLY'); git('update-ref', 'refs/remotes/origin/main', h) }
function reseal() {
  const r = json(recordPath); r.buildInputManifestSha256 = sha(readFileSync(join(repo, inputsPath))); write(recordPath, r)
  const a = json(approvalPath); a.payloadSha256 = sha(canonical(r)); a.frozenSnapshotSha256 = sha(canonical(r.frozenSnapshot)); write(approvalPath, a)
  commit(); trust()
}
function run(args: string[] = [], extraEnv: Record<string, string> = {}, root = repo) {
  return spawnSync(process.execPath, ['desktop/scripts/release-foundation.mjs', 'policy', '--addon-installer', addon,
    '--addon-manifest', addonManifest, ...args], { cwd: root, env: { ...env(), ...extraEnv }, encoding: 'utf8', timeout: 30000 })
}
const reject = (r: ReturnType<typeof run>, pattern: RegExp) => { expect(r.status).toBe(1); expect(r.stderr).toMatch(pattern) }
const test = (name: string, fn: () => void | Promise<void>) => it(name, fn, 30000)
beforeAll(() => {
  sandbox = mkdtempSync(join(realpathSync(tmpdir()), 'es-rc7-policy-tests-')); repo = join(sandbox, 'repository'); provider = join(sandbox, 'eshop-windows-provider')
  execFileSync('git', ['clone', '--shared', '--no-checkout', actual, repo], { stdio: 'pipe' }); git('checkout', '-B', branch, source)
  for (const p of code) { mkdirSync(resolve(repo, p, '..'), { recursive: true }); cpSync(join(actual, p), join(repo, p)) }
  writeFileSync(join(repo, '.git/info/exclude'), '/desktop/node_modules\n'); symlinkSync(join(actual, 'desktop/node_modules'), join(repo, 'desktop/node_modules'), 'dir')
  const input = json('docs/desktop/es-print-device-takeover-rc6-foundation-build-inputs.json')
  const old = json('docs/desktop/es-print-device-takeover-rc6-foundation.json')
  const build = { mode: 'INTERNAL TEST ONLY', platform: 'win32', arch: 'x64', installationScope: 'current-user', elevated: false, published: false, releaseReady: false }
  input.taskId = 'ES-DESKTOP-PRINT-CANDIDATE-CONSOLIDATION-01'; input.version = '0.3.0-rc.7'; input.productCommit = 'b3800d35fe70f3c89fdebbd63da0a9751e717a8a'; input.sourceBase = source; input.build = build
  mkdirSync(provider, { recursive: true })
  execFileSync('git', ['init', '--quiet', provider], { stdio: 'pipe' })
  for (const [p, bytes] of Object.entries(providerSources)) { mkdirSync(resolve(provider, p, '..'), { recursive: true }); writeFileSync(join(provider, p), bytes) }
  execFileSync('git', ['add', '-A'], { cwd: provider, stdio: 'pipe' })
  execFileSync('git', ['-c', 'user.name=Synthetic Provider', '-c', 'user.email=fixture@invalid', 'commit', '-m', 'SYNTHETIC PROVIDER ONLY'], { cwd: provider, stdio: 'pipe' })
  providerCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: provider, encoding: 'utf8' }).trim()
  const sourceHashes = Object.fromEntries(Object.entries(providerSources).map(([p, bytes]) => [p, sha(bytes)]))
  const artifactHashes = Object.fromEntries(Object.entries(providerArtifacts).map(([p, bytes]) => [p, sha(bytes)]))
  input.provider = { sourceCommit: providerCommit, sourceFileSha256: sourceHashes, artifactFileSha256: artifactHashes }
  addon = join(sandbox, 'SYNTHETIC-addon-NOT-EXECUTABLE.exe'); addonManifest = join(sandbox, 'SYNTHETIC-addon-manifest.json')
  const addonBytes = 'SYNTHETIC ASCII DATA: NOT AN INSTALLER'; writeFileSync(addon, addonBytes)
  const manifest = { schemaVersion: 1, product: 'E-Shop Network Print Add-on (TEST ONLY)', version: '0.1.0-commercial-rc.15',
    sourceCommit: 'e4563bbf0dd0e61606dcd6bcb37cc83862abdb30', implementationCommit: 'b5883ae8e0acccd26e0d7b27f3ac2c7518b4d643',
    testOnly: true, releaseReady: false, published: false, buildClass: 'unsigned-test-candidate', installer: true, runtimeIncluded: true,
    installerFile: 'E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.15-x64.exe',
    artifactsSha256: { 'E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.15-x64.exe': sha(addonBytes) },
    candidateAuthorization: { authorizationId: 'PRINT-DEVICE-TAKEOVER-RC6-TEST-BUILD' } }
  const manifestBytes = JSON.stringify(manifest, null, 2) + '\n'; writeFileSync(addonManifest, manifestBytes)
  input.addon.installerSha256 = sha(addonBytes); input.addon.manifestSha256 = sha(manifestBytes)
  const pins: Record<string, string> = { PROVIDER: providerCommit, ADDON_INSTALLER_SHA256: sha(addonBytes), ADDON_MANIFEST_SHA256: sha(manifestBytes),
    PROVIDER_SOURCE: sha(canonical(sourceHashes)), PROVIDER_ARTIFACT: sha(canonical(artifactHashes)) }
  const policy = join(repo, 'desktop/scripts/rc7-foundation-policy.mjs'); let policyText = readFileSync(policy, 'utf8')
  for (const [name, value] of Object.entries(pins)) { const re = new RegExp(`(const ${name} = )'[^']+'`); if (!re.test(policyText)) throw new Error('synthetic data pin boundary'); policyText = policyText.replace(re, `$1'${value}'`) }
  expect(normalizePins(policyText)).toBe(normalizePins(readFileSync(join(actual, 'desktop/scripts/rc7-foundation-policy.mjs'), 'utf8')))
  writeFileSync(policy, policyText)
  input.dependencyLocks = Object.fromEntries(['package-lock.json', 'desktop/package-lock.json', 'e-shop-tray/package-lock.json'].map(p => [p, sha(readFileSync(join(repo, p)))]))
  write(inputsPath, input)
  const r = { schemaVersion: 1, taskId: input.taskId, version: input.version, productCommit: input.productCommit, sourceBase: source,
    sourceTree: '73f21e37741e56e2d4dece9da60f956794f00379', mainBase, branch, build, frozenSnapshot: old.frozenSnapshot,
    candidateSourceSha256: Object.fromEntries(code.map(p => [p, sha(readFileSync(join(repo, p)))])), buildInputManifestSha256: sha(readFileSync(join(repo, inputsPath))) }
  write(recordPath, r); const candidate = commit()
  write(approvalPath, { schemaVersion: 1, taskId: input.taskId, version: input.version, status: 'ACTIVE', payloadSha256: sha(canonical(r)),
    frozenSnapshotSha256: sha(canonical(r.frozenSnapshot)), formalApproval: { approvedBy: 'Founder', signedAt: '2026-11-29',
      candidateCommit: candidate, sourceReference: 'SYNTHETIC_TEST_FIXTURE_NOT_REAL_APPROVAL' } })
  commit(); trust(); good = git('rev-parse', 'HEAD'); trustedMain = git('rev-parse', 'origin/main')
}, 60000)
beforeEach(() => {
  if (!repo.startsWith(sandbox) || !sandbox.includes('es-rc7-policy-tests-')) throw new Error('fixture boundary')
  git('checkout', '--force', '-B', branch, good); git('reset', '--hard', good); git('clean', '-fd'); git('update-ref', 'refs/remotes/origin/main', trustedMain)
  writeFileSync(join(repo, '.git/info/exclude'), '/desktop/node_modules\n')
  execFileSync('git', ['reset', '--hard', providerCommit], { cwd: provider, stdio: 'pipe' })
  rmSync(join(provider, 'artifacts'), { recursive: true, force: true })
  for (const [p, bytes] of Object.entries(providerArtifacts)) { const file = join(provider, 'artifacts/eshop-windows-provider', p); mkdirSync(resolve(file, '..'), { recursive: true }); writeFileSync(file, bytes) }
})
afterAll(() => { if (sandbox?.includes('es-rc7-policy-tests-')) rmSync(sandbox, { recursive: true, force: true }) })

describe('exact rc7 pre-build admission, isolated synthetic authority only', () => {
  test('real unregistered candidate policy rejects before component reads', () => reject(run([], {}, actual), /RC7_TRUSTED_RECORD_NOT_REGISTERED/))
  test('rejects a missing rc7 handler without importing another policy', () => {
    rmSync(join(repo, 'desktop/scripts/rc7-foundation-policy.mjs'))
    reject(run(), /unsupported prerelease channel for Desktop version 0\.3\.0-rc\.7/)
  })
  test('does not mask a present handler internal import error as an unsupported version', () => {
    writeFileSync(join(repo, 'desktop/scripts/rc7-foundation-policy.mjs'), "import './missing-rc7-internal-dependency.mjs'\n")
    const r = run(); expect(r.status).toBe(1); expect(r.stderr).toMatch(/missing-rc7-internal-dependency/)
    expect(r.stderr).not.toMatch(/unsupported prerelease channel/)
  })
  test('real builder preserves rejection before staging or compile without trusted admission', () => {
    const script = `import {buildSingleInstaller} from './desktop/scripts/build-single-installer.mjs'; await buildSingleInstaller({installerPath:'/nonexistent/addon.exe',manifestPath:'/nonexistent/manifest.json'})`
    const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: actual, env: env(), encoding: 'utf8' })
    expect(r.status).toBe(1); expect(r.stderr).toMatch(/SINGLE_INSTALLER_UNADMITTED_RC_VERSION/)
    const s = readFileSync(join(actual, 'desktop/scripts/build-single-installer.mjs'), 'utf8')
    expect(s.indexOf("'scripts/release-foundation.mjs', 'policy'")).toBeLessThan(s.indexOf('const staged = await stageSingleInstallerInputs(options)'))
  })
  test('accepts only the exact synthetic sealed source and original component bytes without building', () => {
    const r = run(); expect(r.stderr).toBe(''); expect(r.status).toBe(0); expect(JSON.parse(r.stdout)).toMatchObject({
      result: 'PASS', version: '0.3.0-rc.7', productSourceCommit: source, addonRebuilt: false, installerGenerated: false, releaseReady: false, published: false })
  })
  test('rejects records absent from trusted main even when present locally', () => { git('update-ref', 'refs/remotes/origin/main', mainBase); reject(run(), /TRUSTED_RECORD_NOT_REGISTERED/) })
  test('keeps Git executable modes exact without requiring POSIX bits on Windows', () => {
    const executables = git('ls-files', '--stage').split('\n').filter(s => s.startsWith('100755 ')).map(s => s.split('\t')[1])
    git('config', 'core.filemode', 'false')
    try {
      for (const p of executables) chmodSync(join(repo, p), 0o644)
      const script = `Object.defineProperty(process,'platform',{value:'win32'}); const {runRc7FoundationPolicy}=await import('./desktop/scripts/rc7-foundation-policy.mjs'); console.log(JSON.stringify(await runRc7FoundationPolicy(process.cwd(),{'addon-installer':${JSON.stringify(addon)},'addon-manifest':${JSON.stringify(addonManifest)}})))`
      const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { cwd: repo, env: env(), encoding: 'utf8', timeout: 30000 })
      expect(r.stderr).toBe(''); expect(r.status).toBe(0); expect(JSON.parse(r.stdout).result).toBe('PASS')
      git('update-index', '--chmod=-x', '--', executables[0]); reject(run(), /CLEAN_SOURCE_REQUIRED|UNKNOWN_SOURCE_CHANGE/)
    } finally { for (const p of executables) chmodSync(join(repo, p), 0o755); git('config', 'core.filemode', 'true') }
  })
  test('rejects an unsigned or pending approval', () => { const a = json(approvalPath); a.status = 'PENDING'; a.formalApproval = null; write(approvalPath, a); commit(); trust(); reject(run(), /FORMAL_APPROVAL_REQUIRED/) })
  test('rejects approval payload drift', () => { const a = json(approvalPath); a.payloadSha256 = '0'.repeat(64); write(approvalPath, a); commit(); trust(); reject(run(), /FORMAL_APPROVAL_REQUIRED/) })
  test('rejects a signature without a real source reference', () => { const a = json(approvalPath); a.formalApproval.sourceReference = ''; write(approvalPath, a); commit(); trust(); reject(run(), /FORMAL_APPROVAL_REQUIRED/) })
  test('rejects an unrelated signed candidate lineage', () => { const a = json(approvalPath); a.formalApproval.candidateCommit = mainBase; write(approvalPath, a); commit(); trust(); reject(run(), /LINEAGE_MISMATCH/) })
  test('rejects an unauthorized branch', () => { git('checkout', '-B', 'codex/unapproved-rc7'); reject(run(), /WRONG_BRANCH/) })
  test('rejects runtime changes despite rebinding trusted records', () => { const p = 'desktop/src/main/printing/v3PrintingRuntime.ts'; writeFileSync(join(repo, p), readFileSync(join(repo, p), 'utf8') + '\n// drift\n'); commit(); trust(); reject(run(), /PRODUCT_SOURCE_MISMATCH/) })
  test('rejects committed admission code drift', () => { const p = code[0]; writeFileSync(join(repo, p), readFileSync(join(repo, p), 'utf8') + '\n// drift\n'); commit(); trust(); reject(run(), /SOURCE_HASH_MISMATCH/) })
  test('rejects unknown added source', () => { writeFileSync(join(repo, 'unexpected-source.ts'), 'export {}\n'); commit(); trust(); reject(run(), /UNKNOWN_SOURCE_CHANGE/) })
  test('rejects ignored compiler input even with clean git status', () => { writeFileSync(join(repo, '.git/info/exclude'), '/desktop/node_modules\n/desktop/src/ignored-rc7.ts\n'); writeFileSync(join(repo, 'desktop/src/ignored-rc7.ts'), 'export {}\n'); expect(git('status', '--porcelain')).toBe(''); reject(run(), /UNTRACKED_BUILD_INPUT/); rmSync(join(repo, 'desktop/src/ignored-rc7.ts')) })
  test('rejects a changed dependency lock instead of treating it as governance', () => { const p = 'desktop/package-lock.json'; writeFileSync(join(repo, p), readFileSync(join(repo, p), 'utf8') + '\n'); commit(); trust(); reject(run(), /PRODUCT_SOURCE_MISMATCH/) })
  test('rejects signed-commercial or published build scope even when resealed', () => { const r = json(recordPath); r.build.published = true; write(recordPath, r); reseal(); reject(run(), /BUILD_SCOPE/) })
  test('rejects frozen snapshot drift even after a synthetic reseal', () => { const r = json(recordPath); r.frozenSnapshot[0].label = 'invented'; write(recordPath, r); reseal(); reject(run(), /FORMAL_APPROVAL_REQUIRED|FROZEN_SNAPSHOT_MISMATCH/) })
  test('rejects missing or expanded source-hash scope', () => { const r = json(recordPath); delete r.candidateSourceSha256[code[0]]; write(recordPath, r); reseal(); reject(run(), /SOURCE_SCOPE/) })
  test('rejects an input sourceBase substitution even after resealing', () => { const x = json(inputsPath); x.sourceBase = mainBase; write(inputsPath, x); reseal(); reject(run(), /BUILD_INPUT_MANIFEST_MISMATCH/) })
  test('rejects false provider provenance even if all records are resealed', () => { const x = json(inputsPath); x.provider.sourceCommit = '0'.repeat(40); write(inputsPath, x); reseal(); reject(run(), /PROVIDER_SOURCE_MISMATCH/) })
  test('rejects Provider artifact drift', () => { writeFileSync(join(provider, 'artifacts/eshop-windows-provider/dist/provider.js'), 'drift'); reject(run(), /PROVIDER_ARTIFACT_MISMATCH/) })
  test('rejects an altered Add-on manifest or artifact rather than rebuilding it', () => { const p = join(sandbox, 'different-manifest.json'); writeFileSync(p, '{}'); const r = run(['--addon-manifest', p]); reject(r, /ADDON_INPUT_MISMATCH/) })
  test('rejects loader and signing environment overrides before trust', () => { reject(run([], { NODE_OPTIONS: '--no-warnings' }), /UNSAFE_BUILD_ENVIRONMENT/); reject(run([], { CSC_LINK: 'synthetic-not-a-key' }), /UNSAFE_BUILD_ENVIRONMENT/) })
})
