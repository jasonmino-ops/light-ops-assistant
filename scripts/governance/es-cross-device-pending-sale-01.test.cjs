'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { execFileSync } = require('node:child_process')
const { validateContractRecord, readCrossDevicePendingSaleSuccessor, CONTRACT, TASK, PRODUCT_CORRECTIONS, RECORD, verifyPreparationArtifacts, parseBlobBatch, ADMITTED_BASELINE, ADMITTED_BASELINE_INPUTS, ACCEPTED_PREDECESSOR, RECONCILIATION, PREDECESSOR_MAIN, EXACT_PRODUCTION, verifyPinnedReconciliation, verifyScopeMetadataCorrection, verifyInitialFeatureGovernanceMerge, verifyDetailCurrencySuccessor } = require('./es-cross-device-pending-sale-01.cjs')
const { assertCloudDeferredAdapterContract, assertCloudDeferredServiceExclusions, assertCloudDeferredOutcomeLock, assertCloudDeferredServiceTransitions } = require('../../tests/support/cross-device-pending-sale-contract.cjs')
const root = resolve(__dirname, '../..')
const original = JSON.parse(readFileSync(resolve(root, 'docs/incidents/es-cross-device-pending-sale-01/SEALED-SOURCE-MANIFEST.json')))
const bootstrap = JSON.parse(readFileSync(resolve(root, 'docs/change-gates/ES-CROSS-DEVICE-PENDING-SALE-01-FROZEN-SUCCESSOR.json')))

// These are pure schema fixtures, never Git records or actual approvals.
// No origin ref, protected reader, grant or historical result is changed.
const fixture = () => ({
  schemaVersion: 1, taskId: TASK, status: 'ACTIVE', approvedBy: 'Founder',
  bootstrapCommitSha: '3fd1ceacde11788c0dd0bb71ec3011df479dbffd', sourceCandidateSha: '718a33074800c4c934509d3691b42cdee6fefbf8',
  sourceManifestSha256: '13d298728b4afc1b9b06b0234a47a52c4b735bb5209065c0420f9f0f5e27a8c5',
  sourcePatchSha256: '3567c2eee3e63bb6f7887c8e21af5a6c079594ec6e0c3161a1f051485d166a48',
  preparationArtifacts: { commitSha: 'a'.repeat(40), pathsSha256: { 'docs/incidents/es-cross-device-pending-sale-01/admission-successor/README.md': 'a'.repeat(64) } },
  approvalSource: { kind: 'FOUNDER_EXACT_CONTRACT_AND_PRODUCT_SUCCESSOR', taskId: TASK, statement: 'NON_AUTHORITATIVE_SCHEMA_FIXTURE_ONLY', recordedAt: '2026-11-28T00:00:00Z' },
  review: { kind: 'INDEPENDENT_READ_ONLY', result: 'PASS', reviewer: 'NON_AUTHORITATIVE_SCHEMA_FIXTURE_ONLY', evidencePath: `docs/freezes/${TASK}-CONTRACT-REVIEW.md`, evidenceSha256: 'a'.repeat(64) },
  contractPathsSha256: Object.fromEntries(CONTRACT.map(path => [path, 'a'.repeat(64)])), productCorrectionsSha256: { ...PRODUCT_CORRECTIONS },
  approvedGovernanceAdvanceSha256: {}, scopeSuccessorSha256: 'a'.repeat(64), deadlineExclusive: '2030-01-01T00:00:00Z',
  prohibitedActions: ['MAIN_MERGE', 'DEPLOY', 'PRODUCTION_DATA_WRITE', 'MIGRATION', 'DESKTOP_RELEASE', 'FIELD_CLAIM', 'TEST_WAIVER'],
})

test('record schema is exact and cannot become another task or a general allowance', () => {
  assert.equal(validateContractRecord(fixture(), original, bootstrap), true)
  const exactAdvance = fixture()
  exactAdvance.approvedGovernanceAdvanceSha256['docs/change-gates/exceptions/ES-LOCAL-FIRST-TRANSACTION-01-M1-F.json'] = 'feef51deb632d53db79cc24fc1ca3b4bb56fea9deff6fde73a87ec3341b7eb9f'
  assert.equal(validateContractRecord(exactAdvance, original, bootstrap), true)
  const mutations = [
    record => { record.taskId = 'OTHER_TASK' }, record => { record.status = 'DRAFT_NOT_ACTIVE' },
    record => { record.approvedBy = 'agent' }, record => { record.bootstrapCommitSha = '0'.repeat(40) },
    record => { record.sourceCandidateSha = '0'.repeat(40) }, record => { record.sourceManifestSha256 = '0'.repeat(64) },
    record => { record.sourcePatchSha256 = '0'.repeat(64) }, record => { record.contractPathsSha256.extra = 'a'.repeat(64) },
    record => { delete record.contractPathsSha256[CONTRACT[0]] }, record => { record.contractPathsSha256[CONTRACT[0]] = '*' },
    record => { record.productCorrectionsSha256['lib/session.ts'] = 'a'.repeat(64) },
    record => { record.approvedGovernanceAdvanceSha256['docs/anything.md'] = 'a'.repeat(64) },
    record => { record.approvedGovernanceAdvanceSha256['docs/change-gates/exceptions/ES-LOCAL-FIRST-TRANSACTION-01-M1-F.json'] = '0'.repeat(64) },
    record => { record.approvalSource.kind = 'COPIED_PAST_APPROVAL' }, record => { record.approvalSource.statement = '' },
    record => { record.approvalSource.taskId = 'OTHER_TASK' }, record => { record.review.result = 'UNKNOWN' },
    record => { record.review.kind = 'AUTHOR_SELF_REVIEW' }, record => { record.review.evidenceSha256 = '' },
    record => { record.scopeSuccessorSha256 = '*' }, record => { record.deadlineExclusive = '2000-01-01T00:00:00Z' },
    record => { record.prohibitedActions.pop() }, record => { record.extraAuthority = true },
    record => { record.preparationArtifacts.commitSha = '*' },
    record => { record.preparationArtifacts.pathsSha256['lib/runtime.ts'] = 'a'.repeat(64) },
    record => { record.preparationArtifacts.pathsSha256['docs/incidents/es-cross-device-pending-sale-01/admission-successor/../runtime.md'] = 'a'.repeat(64) },
    record => { record.preparationArtifacts.pathsSha256['docs/incidents/es-cross-device-pending-sale-01/admission-successor/runtime.ts'] = 'a'.repeat(64) },
  ]
  for (const mutate of mutations) { const record = fixture(); mutate(record); assert.equal(validateContractRecord(record, original, bootstrap), false) }
})

test('absent new trusted-main record never activates the existing bootstrap alone', () => {
  // Positive end-to-end authority replay remains pending until the new exact
  // record is reviewed, approved and really merged; no fake ref fixture.
  const current = readCrossDevicePendingSaleSuccessor(root)
  const registered = execFileSync('git', ['--no-replace-objects', 'ls-tree', 'refs/remotes/origin/main', '--', RECORD], { cwd: root, encoding: 'utf8' }).trim()
  if (!registered) assert.equal(current, null, 'bootstrap alone must never activate the new contract reader')
  else if (current) { assert.equal(current.status, 'EXACT_TEST_INPUT_SUCCESSOR_ONLY'); assert.equal(current.releaseAuthority, false) }
})

test('shared HTTP adapter preserves delegation, no-op, authorization and UNKNOWN boundaries', () => assertCloudDeferredAdapterContract(root))
test('shared service refuses dining, H5, local, refund and other creator/store before money effects', () => assertCloudDeferredServiceExclusions(root))
test('legacy sheet mutation lock persists UNKNOWN and reconciles read-only', () => assertCloudDeferredOutcomeLock(root))

test('real settlement and confirm service report only a genuine pending transition and preserve replay effects', () => assertCloudDeferredServiceTransitions(root))

test('immutable preparation proof accepts only exact passive blobs on the actual bootstrap ancestry', () => {
  const { mkdtempSync, rmSync } = require('node:fs')
  const { tmpdir } = require('node:os')
  const { join } = require('node:path')
  const { createHash } = require('node:crypto')
  const directory = mkdtempSync(join(tmpdir(), 'cross-device-passive-proof-'))
  const fixtureRoot = join(directory, 'fixture')
  const bootstrapSha = '3fd1ceacde11788c0dd0bb71ec3011df479dbffd'
  const path = 'docs/incidents/es-cross-device-pending-sale-01/admission-successor/FIXTURE.md'
  try {
    execFileSync('git', ['clone', '--shared', '--quiet', '--no-checkout', root, fixtureRoot], { stdio: 'pipe' })
    // No ref is rewritten, and none of these unreferenced object fixtures can
    // become an origin/main record or an actual admission grant.
    const env = { ...process.env, GIT_INDEX_FILE: join(directory, 'index'),
      GIT_AUTHOR_NAME: 'Non-authoritative preparation fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
      GIT_COMMITTER_NAME: 'Non-authoritative preparation fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid' }
    const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], { cwd: fixtureRoot, env, stdio: ['pipe', 'pipe', 'pipe'] })
    const text = (...args) => git(...args).toString('utf8').trim()
    const content = Buffer.from('Non-authoritative passive preparation test fixture.\n')
    const objectId = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: fixtureRoot, env, input: content }).toString().trim()
    const digest = createHash('sha256').update(content).digest('hex')
    const create = ({ mode = '100644', extra = false, parent = bootstrapSha } = {}) => {
      git('read-tree', parent)
      git('update-index', '--add', '--cacheinfo', `${mode},${objectId},${path}`)
      if (extra) git('update-index', '--add', '--cacheinfo', `100644,${objectId},lib/unapproved-runtime.ts`)
      const tree = text('write-tree')
      return text('commit-tree', tree, '-p', parent, '-m', 'NON_AUTHORITATIVE_UNREFERENCED_PREPARATION_FIXTURE')
    }
    const commitSha = create()
    const preparation = { commitSha, pathsSha256: { [path]: digest } }
    const prove = candidate => verifyPreparationArtifacts({ git, text,
      blob: (ref, file) => git('show', `${ref}:${file}`),
      paths: (base, tip) => git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', base, tip).toString().split('\0').filter(Boolean),
      preparation: candidate })
    assert.equal(prove(preparation)?.commitSha, commitSha)
    assert.equal(prove({ ...preparation, pathsSha256: { [path]: '0'.repeat(64) } }), null, 'altered archive bytes/hash')
    assert.equal(prove({ ...preparation, pathsSha256: { [path.replace('FIXTURE.md', '../escape.md')]: digest } }), null, 'traversal')
    assert.equal(prove({ ...preparation, pathsSha256: { [path.replace('.md', '.ts')]: digest } }), null, 'active extension')
    assert.equal(prove({ ...preparation, commitSha: create({ mode: '100755' }) }), null, 'executable mode')
    assert.equal(prove({ ...preparation, commitSha: create({ mode: '120000' }) }), null, 'symlink')
    assert.equal(prove({ ...preparation, commitSha: create({ extra: true }) }), null, 'extra outside the sealed archive')
    assert.equal(prove({ ...preparation, commitSha: create({ parent: '239594acaf9a8236b74b4c5c6ce9e472cc3e1cb5' }) }), null, 'rebased to a different baseline')
  } finally { rmSync(directory, { recursive: true, force: true }) }
})


test('batch blob hashing preserves raw binary bytes and fails closed on malformed Git output', () => {
  const { createHash } = require('node:crypto')
  const first = Buffer.from([0, 10, 255, 13, 65]), second = Buffer.from('second\nblob')
  const ids = ['a'.repeat(40), 'b'.repeat(40)]
  const batch = Buffer.concat([Buffer.from(`${ids[0]} blob ${first.length}\n`), first, Buffer.from('\n'), Buffer.from(`${ids[1]} blob ${second.length}\n`), second, Buffer.from('\n')])
  const result = parseBlobBatch(batch, ids)
  assert.equal(result.get(ids[0]), createHash('sha256').update(first).digest('hex'))
  assert.equal(result.get(ids[1]), createHash('sha256').update(second).digest('hex'))
  assert.throws(() => parseBlobBatch(batch.subarray(0, -1), ids))
  assert.throws(() => parseBlobBatch(Buffer.concat([batch, Buffer.from('extra')]), ids))
  assert.throws(() => parseBlobBatch(batch, ids.slice().reverse()))
  assert.throws(() => parseBlobBatch(Buffer.from(`${ids[0]} tree 0\n\n`), [ids[0]]))
})


test('inherited runtime baseline is pinned to the exact reviewed commit and complete changed inputs', () => {
  const { createHash } = require('node:crypto')
  const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], { cwd: root, maxBuffer: 256 * 1024 * 1024 })
  assert.equal(ADMITTED_BASELINE, 'c331047ef1a8686bdfeb96152168f67a97386e45')
  const changed = git('diff', '--name-only', '3fd1ceacde11788c0dd0bb71ec3011df479dbffd', ADMITTED_BASELINE).toString().trim().split('\n').sort()
  assert.deepEqual(Object.keys(ADMITTED_BASELINE_INPUTS).sort(), changed)
  for (const [path, wanted] of Object.entries(ADMITTED_BASELINE_INPUTS)) {
    assert.ok(git('ls-tree', ADMITTED_BASELINE, '--', path).toString().startsWith(wanted.mode + ' blob '))
    assert.equal(createHash('sha256').update(git('show', `${ADMITTED_BASELINE}:${path}`)).digest('hex'), wanted.hash)
  }
  for (const path of changed.filter(path => !Object.hasOwn(PRODUCT_CORRECTIONS, path))) {
    const candidate = fixture()
    candidate.approvedGovernanceAdvanceSha256[path] = ADMITTED_BASELINE_INPUTS[path].hash
    if (path !== 'docs/change-gates/exceptions/ES-LOCAL-FIRST-TRANSACTION-01-M1-F.json') assert.equal(validateContractRecord(candidate, original, bootstrap), false, 'baseline input cannot become documentary authority')
  }
})


test('exact reconciliation shape and accepted predecessor are pinned, without claiming trusted-main adoption', () => {
  const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], { cwd: root, maxBuffer: 256 * 1024 * 1024 }).toString().trim()
  const proof = {
    text: git,
    parents: ref => git('rev-list', '--parents', '-1', ref).split(' ').slice(1),
    paths: (from, to) => git('diff', '--name-only', from, to).split('\n').filter(Boolean),
  }
  assert.equal(ACCEPTED_PREDECESSOR, 'eb093decba549b53464cfd253b7e7d205ce2084f')
  assert.equal(verifyPinnedReconciliation(proof), true, 'object-shape proof only; not actual main adoption')
  assert.equal(verifyPinnedReconciliation({ ...proof, parents: () => [EXACT_PRODUCTION, PREDECESSOR_MAIN] }), false)
  assert.equal(verifyPinnedReconciliation({ ...proof, paths: () => ['lib/unapproved.ts'] }), false)
  assert.equal(verifyPinnedReconciliation({ ...proof, text: (...args) => args[0] === 'rev-list' ? EXACT_PRODUCTION + '\n' + 'a'.repeat(40) : git(...args) }), false)
  assert.equal(verifyPinnedReconciliation({ ...proof, text: (...args) => args[1] === `${RECONCILIATION}^{tree}` ? 'a'.repeat(40) : git(...args) }), false)
  assert.equal(verifyPinnedReconciliation({ ...proof, text: (...args) => {
    if (args.some(arg => arg.includes(ACCEPTED_PREDECESSOR))) throw new Error('product object unavailable in pure main clone')
    return git(...args)
  } }), true, 'main reconciliation proof cannot depend on a product-only object')
  const readerSource = readFileSync(resolve(root, 'scripts/governance/es-cross-device-pending-sale-01.cjs'), 'utf8')
  assert.match(readerSource, /const ACCEPTED_PREDECESSOR_TREE = '6727ed0c4b7e9652295d590da501edf69d121942'/)
  assert.ok(readerSource.indexOf("git('merge-base', '--is-ancestor', ACCEPTED_PREDECESSOR, head)") < readerSource.indexOf("if (text('rev-parse', `${ACCEPTED_PREDECESSOR}^{tree}`) !== ACCEPTED_PREDECESSOR_TREE) return null"))
  const mainBefore = git('rev-parse', 'refs/remotes/origin/main')
  const current = readCrossDevicePendingSaleSuccessor(root)
  if (current) { assert.equal(current.status, 'EXACT_TEST_INPUT_SUCCESSOR_ONLY'); assert.equal(current.releaseAuthority, false); assert.equal(current.productAccepted, false) }
  // Actual draft NULL is recorded separately; future genuine admission is valid.
  assert.equal(git('rev-parse', 'refs/remotes/origin/main'), mainBefore, 'no ref fabrication')
})


test('Scope approval metadata correction preserves every source binding and safety policy', () => {
  const before = fixture(), oldScope = { taskId: TASK, authorizedPaths: ['exact'], approvedBy: 'Founder' }
  const after = structuredClone(before); after.scopeSuccessorSha256 = 'b'.repeat(64)
  after.contractPathsSha256['scripts/governance/es-cross-device-pending-sale-01.cjs'] = 'b'.repeat(64)
  after.contractPathsSha256['scripts/governance/es-cross-device-pending-sale-01.test.cjs'] = 'b'.repeat(64)
  after.review.evidenceSha256 = 'b'.repeat(64)
  const scope = { ...oldScope, approvedAt: '2026-11-29T05:43:18Z' }
  assert.equal(verifyScopeMetadataCorrection(before, after, oldScope, scope), true)
  for (const mutate of [r => { r.productCorrectionsSha256.extra = 'b'.repeat(64) }, r => { r.prohibitedActions.pop() },
    r => { r.approvalSource.statement = 'changed' }, r => { r.contractPathsSha256[CONTRACT[2]] = 'b'.repeat(64) },
    r => { r.review.reviewer = 'self' }]) {
    const bad = structuredClone(after); mutate(bad)
    assert.equal(verifyScopeMetadataCorrection(before, bad, oldScope, scope), false)
  }
  assert.equal(verifyScopeMetadataCorrection(before, after, oldScope, { ...scope, approvedAt: '2026-11-30T00:00:00Z' }), false)
  assert.equal(verifyScopeMetadataCorrection(before, after, oldScope, { ...scope, authorizedPaths: ['*'] }), false)
})


test('initial feature governance inheritance proves exact parents, six paths and bytes', () => {
  const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], { cwd: root })
  const prove = { parents: ref => git('rev-list', '--parents', '-n', '1', ref).toString().trim().split(' ').slice(1),
    paths: (base, tip) => git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', base, tip).toString().split('\0').filter(Boolean),
    blob: (ref, path) => git('show', `${ref}:${path}`) }
  assert.equal(verifyInitialFeatureGovernanceMerge(prove), true)
  assert.equal(verifyInitialFeatureGovernanceMerge({ ...prove, parents: () => [ACCEPTED_PREDECESSOR, '0'.repeat(40)] }), false)
  assert.equal(verifyInitialFeatureGovernanceMerge({ ...prove, paths: (...args) => [...prove.paths(...args), 'lib/unauthorized.ts'] }), false)
  assert.equal(verifyInitialFeatureGovernanceMerge({ ...prove, blob: (ref, path) => ref.startsWith('13ed7a') ? Buffer.from('tampered') : prove.blob(ref, path) }), false)
})


test('detail checkout currency successor cannot change scope, payment policy or other source bindings', () => {
  const before = fixture(), after = structuredClone(before)
  before.productCorrectionsSha256['app/components/CheckoutSheet.tsx'] = 'a'.repeat(64)
  before.productCorrectionsSha256['tests/cloud-deferred-sale/browser.mjs'] = 'a'.repeat(64)
  after.contractPathsSha256['scripts/governance/es-cross-device-pending-sale-01.cjs'] = 'b'.repeat(64)
  after.review.evidenceSha256 = 'b'.repeat(64)
  assert.equal(verifyDetailCurrencySuccessor(before, after), true)
  for (const mutate of [r => { r.scopeSuccessorSha256 = 'b'.repeat(64) }, r => { r.productCorrectionsSha256['lib/cloud-deferred-sale.ts'] = 'b'.repeat(64) },
    r => { r.productCorrectionsSha256['app/components/CheckoutSheet.tsx'] = 'b'.repeat(64) },
    r => { r.prohibitedActions.pop() }, r => { r.review.reviewer = 'self' }, r => { r.contractPathsSha256[CONTRACT[2]] = 'b'.repeat(64) }]) {
    const bad = structuredClone(after); mutate(bad); assert.equal(verifyDetailCurrencySuccessor(before, bad), false)
  }
})
