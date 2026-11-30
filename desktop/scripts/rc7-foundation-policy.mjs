// One exact Desktop successor. This module never grants an Add-on rebuild or
// changes the original Phase 1 write/verify path or an earlier RC policy.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { lstatSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { candidateEnvironment } from '../../e-shop-tray/scripts/build-network-addon.mjs'
import { verifyAddonInput } from './single-installer-contract.mjs'
import { canonical, hash, directoryHashes, frozenSnapshot } from './rc6-foundation-policy.mjs'
export { canonical, hash, directoryHashes, frozenSnapshot }

export const TASK = 'ES-DESKTOP-PRINT-CANDIDATE-CONSOLIDATION-01'
export const VERSION = '0.3.0-rc.7'
export const PRODUCT = 'b3800d35fe70f3c89fdebbd63da0a9751e717a8a'
export const SOURCE_BASE = '38789247ff22f2817a3c7d8893019321d59ff58a'
export const SOURCE_TREE = '73f21e37741e56e2d4dece9da60f956794f00379'
export const MAIN_BASE = '3213c681744c4855c76b7bbbd6beb667862bf3fc'
export const BRANCH = 'codex/es-rc7-consolidated-build-admission'
export const PREFIX = 'docs/desktop/es-desktop-print-candidate-consolidation-01-rc7-foundation'
export const RECORD = `${PREFIX}.json`
export const APPROVAL = `${PREFIX}-approval.json`
export const INPUTS = `${PREFIX}-build-inputs.json`
export const CODE_PATHS = ['desktop/scripts/build-single-installer.mjs', 'desktop/scripts/release-foundation.mjs',
  'desktop/scripts/rc7-foundation-policy.mjs', 'desktop/tests/rc7-foundation-policy.test.ts'].sort()
export const EVIDENCE = 'docs/desktop/es-desktop-print-candidate-consolidation-01-rc7-admission-evidence/'
export const BUILD_SCOPE = Object.freeze({ mode: 'INTERNAL TEST ONLY', platform: 'win32', arch: 'x64',
  installationScope: 'current-user', elevated: false, published: false, releaseReady: false })
export const PROVIDER = '7785be145d5259991038d17839d322e2694e338c'
export const ADDON_INSTALLER_SHA256 = 'a202125706ecf99b90e9b6921db77d0dba6c6ef1d47db30dc04f489517cdc5b7'
export const ADDON_MANIFEST_SHA256 = '354405d2852a12ee29e42ba02262f67deba35c5f4ae66c8aa99b9a238c39cbe9'
const SNAPSHOT = '80a5000bbd6d229d6d878404615ecd241cfc09ad6b63d2202087f19b02eedb4a'
const PROVIDER_SOURCE = 'e77615c531bcec49f2de7642fa0c9f3e6cd4b8d1643ace8467a38ed7a9f6a5ca'
const PROVIDER_ARTIFACT = '8a408f69e62a811ea4e8349148f46968c6519120e08e3f50bbd265ae00d1e3e1'
const ADDON_BUILD = 'b5883ae8e0acccd26e0d7b27f3ac2c7518b4d643'
const LEGACY_GRANT = 'PRINT-DEVICE-TAKEOVER-RC6-TEST-BUILD'
const LEGACY_REGISTRY = 'docs/change-gates/exceptions/ES-PRINT-NETWORK-FIRST-01.json'
const LOCKS = ['package-lock.json', 'desktop/package-lock.json', 'e-shop-tray/package-lock.json'].sort()
const fail = code => { throw new Error(`RC7_${code}`) }
const equal = (a, b, code) => { if (canonical(a) !== canonical(b)) fail(code) }
function git(root, args, bytes = false) {
  return execFileSync('git', ['--no-replace-objects', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args],
    { cwd: root, encoding: bytes ? undefined : 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
}
const text = (root, args) => git(root, args).trim()
function ancestor(root, a, b) { try { git(root, ['merge-base', '--is-ancestor', a, b]) } catch { fail('LINEAGE_MISMATCH') } }
function regular(file) {
  let current = path.parse(path.resolve(file)).root
  for (const part of path.resolve(file).slice(current.length).split(path.sep)) {
    current = path.join(current, part)
    if (lstatSync(current).isSymbolicLink()) fail('SYMLINK_INPUT')
  }
  if (!lstatSync(file).isFile()) fail('NON_REGULAR_INPUT')
  return readFileSync(file)
}
const json = file => JSON.parse(regular(file).toString('utf8'))
function trusted(root, file) {
  let bytes
  try { bytes = git(root, ['show', `origin/main:${file}`], true) } catch { fail('TRUSTED_RECORD_NOT_REGISTERED') }
  if (!regular(path.join(root, file)).equals(bytes)) fail('TRUSTED_RECORD_MISMATCH')
  return JSON.parse(bytes.toString('utf8'))
}
function admissionPath(file) {
  return CODE_PATHS.includes(file) || [RECORD, APPROVAL, INPUTS].includes(file) ||
    (file.startsWith(EVIDENCE) && /\.(md|json|log|txt|patch)$/.test(file))
}
function exactProduct(root) {
  const entries = git(root, ['ls-tree', '-r', '-z', SOURCE_BASE]).split('\0').filter(Boolean)
  for (const entry of entries) {
    const match = /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry)
    if (!match) fail('UNSUPPORTED_SOURCE_ENTRY')
    const [, mode, object, file] = match
    if (admissionPath(file)) continue
    const bytes = regular(path.join(root, file))
    const digest = createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
    // Git HEAD/index modes remain exact on every platform. Windows filesystems
    // do not represent Git's POSIX executable bit in lstat().mode.
    if (digest !== object || (process.platform !== 'win32' &&
      Boolean(lstatSync(path.join(root, file)).mode & 0o111) !== (mode === '100755'))) fail('PRODUCT_SOURCE_MISMATCH')
  }
  for (const ref of ['HEAD', '--cached']) {
    const changed = (ref === '--cached'
      ? git(root, ['diff', '--cached', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', SOURCE_BASE])
      : git(root, ['diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', SOURCE_BASE, ref])).split('\0').filter(Boolean)
    if (changed.some(file => !admissionPath(file))) fail('UNKNOWN_SOURCE_CHANGE')
  }
  // Ignored files can still be compiler/renderer inputs. They are not authority.
  const extra = git(root, ['ls-files', '--others', '-z', '--', 'desktop/src', 'desktop/build', 'desktop/scripts',
    'e-shop-tray/src', 'e-shop-tray/network-addon', 'app/components', 'lib']).split('\0').filter(Boolean)
  if (extra.some(file => !admissionPath(file))) fail('UNTRACKED_BUILD_INPUT')
}

export async function runRc7FoundationPolicy(root, options) {
  try { candidateEnvironment() } catch { fail('UNSAFE_BUILD_ENVIRONMENT') }
  equal(Object.keys(options).sort(), ['addon-installer', 'addon-manifest'], 'INPUT_ARGUMENTS_REQUIRED')
  if (Object.values(options).some(v => typeof v !== 'string' || !v)) fail('INPUT_ARGUMENTS_REQUIRED')
  const record = trusted(root, RECORD), approval = trusted(root, APPROVAL), inputs = trusted(root, INPUTS)
  if ([record, approval, inputs].some(v => v.schemaVersion !== 1)) fail('SCHEMA')
  equal({ taskId: record.taskId, version: record.version, productCommit: record.productCommit, sourceBase: record.sourceBase,
    sourceTree: record.sourceTree, mainBase: record.mainBase, branch: record.branch },
  { taskId: TASK, version: VERSION, productCommit: PRODUCT, sourceBase: SOURCE_BASE, sourceTree: SOURCE_TREE,
    mainBase: MAIN_BASE, branch: BRANCH }, 'EXACT_CANDIDATE_REQUIRED')
  equal(record.build, BUILD_SCOPE, 'BUILD_SCOPE')
  if (approval.taskId !== TASK || approval.version !== VERSION || approval.status !== 'ACTIVE' ||
    approval.payloadSha256 !== hash(canonical(record)) || approval.frozenSnapshotSha256 !== SNAPSHOT ||
    approval.frozenSnapshotSha256 !== hash(canonical(record.frozenSnapshot))) fail('FORMAL_APPROVAL_REQUIRED')
  const signature = approval.formalApproval
  if (signature?.approvedBy !== 'Founder' || typeof signature.signedAt !== 'string' || !Number.isFinite(Date.parse(signature.signedAt)) ||
    typeof signature.sourceReference !== 'string' || !signature.sourceReference.trim() || !/^[a-f0-9]{40}$/.test(signature.candidateCommit ?? '')) fail('FORMAL_APPROVAL_REQUIRED')
  ancestor(root, MAIN_BASE, 'origin/main'); ancestor(root, PRODUCT, SOURCE_BASE)
  ancestor(root, SOURCE_BASE, signature.candidateCommit); ancestor(root, signature.candidateCommit, 'HEAD')
  if (text(root, ['rev-parse', `${SOURCE_BASE}^{tree}`]) !== SOURCE_TREE) fail('PRODUCT_TREE_MISMATCH')
  if (text(root, ['branch', '--show-current']) !== BRANCH) fail('WRONG_BRANCH')
  if (text(root, ['status', '--porcelain=v1', '--untracked-files=all']) || /^[a-zS] /m.test(text(root, ['ls-files', '-v']))) fail('CLEAN_SOURCE_REQUIRED')
  equal(Object.keys(record.candidateSourceSha256 ?? {}).sort(), CODE_PATHS, 'SOURCE_SCOPE')
  for (const file of CODE_PATHS) {
    const current = regular(path.join(root, file))
    if (hash(current) !== record.candidateSourceSha256[file] ||
      hash(git(root, ['show', `${signature.candidateCommit}:${file}`], true)) !== record.candidateSourceSha256[file]) fail('SOURCE_HASH_MISMATCH')
  }
  exactProduct(root)
  const pkg = json(path.join(root, 'desktop/package.json')), lock = json(path.join(root, 'desktop/package-lock.json'))
  equal([pkg.version, lock.version, lock.packages[''].version], [VERSION, VERSION, VERSION], 'VERSION_MISMATCH')
  equal(frozenSnapshot(root), record.frozenSnapshot, 'FROZEN_SNAPSHOT_MISMATCH')
  if (hash(canonical(record.frozenSnapshot)) !== SNAPSHOT) fail('FROZEN_SNAPSHOT_MISMATCH')
  if (hash(regular(path.join(root, INPUTS))) !== record.buildInputManifestSha256) fail('BUILD_INPUT_MANIFEST_MISMATCH')
  equal({ taskId: inputs.taskId, purpose: inputs.purpose, version: inputs.version, productCommit: inputs.productCommit, sourceBase: inputs.sourceBase,
    installerGenerated: inputs.installerGenerated, build: inputs.build },
  { taskId: TASK, purpose: 'pre-build-input-manifest', version: VERSION, productCommit: PRODUCT, sourceBase: SOURCE_BASE, installerGenerated: false,
    build: BUILD_SCOPE }, 'BUILD_INPUT_MANIFEST_MISMATCH')
  equal(Object.keys(inputs.dependencyLocks ?? {}).sort(), LOCKS, 'DEPENDENCY_LOCK_SCOPE')
  for (const file of LOCKS) {
    const bytes = regular(path.join(root, file))
    if (hash(bytes) !== inputs.dependencyLocks[file] || !bytes.equals(git(root, ['show', `${SOURCE_BASE}:${file}`], true))) fail('DEPENDENCY_LOCK_MISMATCH')
  }
  // The old grant is only immutable provenance for already-built a202 bytes.
  // It is never evaluated as permission on BRANCH, never extended or rewritten.
  const registry = JSON.parse(git(root, ['show', `${SOURCE_BASE}:${LEGACY_REGISTRY}`]))
  const legacy = registry.additionalAuthorizations?.filter(a => a.authorizationId === LEGACY_GRANT)
  if (legacy?.length !== 1 || legacy[0].featureBranch !== 'codex/es-print-device-takeover-rc6' || legacy[0].approvedBy !== 'Founder' ||
    legacy[0].status !== 'ACTIVE') fail('ADDON_ORIGIN_PROOF_MISMATCH')
  const manifestBytes = regular(options['addon-manifest']), addonBytes = regular(options['addon-installer'])
  const manifest = JSON.parse(manifestBytes.toString('utf8'))
  if (hash(manifestBytes) !== ADDON_MANIFEST_SHA256 || hash(addonBytes) !== ADDON_INSTALLER_SHA256 ||
    inputs.addon?.manifestSha256 !== ADDON_MANIFEST_SHA256 || inputs.addon?.installerSha256 !== ADDON_INSTALLER_SHA256 ||
    inputs.addon?.implementationCommit !== ADDON_BUILD || manifest.implementationCommit !== ADDON_BUILD ||
    manifest.candidateAuthorization?.authorizationId !== LEGACY_GRANT ||
    inputs.addon?.approvedContentMappingSha256 !== legacy[0].approvedContentMappingSha256) fail('ADDON_INPUT_MISMATCH')
  const addon = await verifyAddonInput(options['addon-installer'], options['addon-manifest'])
  if (addon.installerSha256 !== ADDON_INSTALLER_SHA256) fail('ADDON_INPUT_MISMATCH')
  if (inputs.provider?.sourceCommit !== PROVIDER || hash(canonical(inputs.provider.sourceFileSha256)) !== PROVIDER_SOURCE ||
    hash(canonical(inputs.provider.artifactFileSha256)) !== PROVIDER_ARTIFACT) fail('PROVIDER_SOURCE_MISMATCH')
  const provider = path.resolve(root, '../eshop-windows-provider')
  if (text(provider, ['rev-parse', 'HEAD']) !== PROVIDER || text(provider, ['status', '--porcelain'])) fail('PROVIDER_SOURCE_MISMATCH')
  for (const [file, expected] of Object.entries(inputs.provider.sourceFileSha256)) {
    if (hash(regular(path.join(provider, file))) !== expected || hash(git(provider, ['show', `${PROVIDER}:${file}`], true)) !== expected) fail('PROVIDER_SOURCE_MISMATCH')
  }
  equal(directoryHashes(path.join(provider, 'artifacts/eshop-windows-provider')), inputs.provider.artifactFileSha256, 'PROVIDER_ARTIFACT_MISMATCH')
  return { result: 'PASS', mode: 'INTERNAL TEST ONLY', taskId: TASK, version: VERSION, productCommit: PRODUCT,
    productSourceCommit: SOURCE_BASE, sourceCommit: text(root, ['rev-parse', 'HEAD']), trustedMain: text(root, ['rev-parse', 'origin/main']),
    approvalPayloadSha256: approval.payloadSha256, signingStatus: 'unsigned-test-only', published: false, releaseReady: false,
    installerGenerated: false, addonRebuilt: false, addonInstallerSha256: addon.installerSha256,
    frozenBoundary: record.frozenSnapshot.map(g => ({ label: g.label, status: 'PASS', admission: 'EXACT_RC7_FROZEN_SUCCESSOR' })) }
}
