import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { binding, issueOnce, verifyBuild, verifyCloudRun, verifyCore, verifyRefs, verifyRules,
  verifyRunner, verifyTrees } from './fnb-exact-selective.mjs'

const control = '1'.repeat(40)
const runner = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'push', GITHUB_RUN_ATTEMPT: '1',
  GITHUB_REPOSITORY: binding.repository, GITHUB_REF: binding.controlRef, GITHUB_SHA: control, GITHUB_RUN_ID: '9' }
const refs = { main: '2'.repeat(40), release: binding.base, staging: binding.release,
  product: binding.product, control }
const shape = {
  mainTree: binding.mainTree, releaseTree: binding.releaseTree, releaseParents: [binding.base],
  controlParents: [binding.controlBase], recordHash: binding.recordHash,
  paths: ['.github/release-validator/fnb-exact-selective.mjs',
    '.github/release-validator/fnb-exact-selective.test.mjs', '.github/workflows/fnb-exact-selective-release.yml'],
}
const cloud = { head_sha: binding.product, head_branch: binding.productRef.slice(11),
  path: '.github/workflows/cloud-ci.yml', repository: { full_name: binding.repository },
  event: 'pull_request', status: 'completed', conclusion: 'success', id: 46970416377 }
const context = 'eshop/selective-release-validator'
const rules = () => [
  { id: 26426184, enforcement: 'active', updated_at: '2026-11-03T07:59:36.789Z',
    conditions: { ref_name: { include: ['refs/heads/release'], exclude: [] } }, bypass_actors: [] },
  { id: 27201182, enforcement: 'active', updated_at: '2026-11-13T12:53:32.928Z',
    conditions: { ref_name: { include: [binding.controlRef], exclude: [] } },
    bypass_actors: [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }] },
  [{ type: 'required_status_checks', ruleset_id: 26426184,
    parameters: { required_status_checks: [{ context, integration_id: 5590705 }] } },
  ...['deletion', 'non_fast_forward'].map(type => ({ type, ruleset_id: 26426184 }))],
  ['creation', 'update', 'deletion', 'non_fast_forward'].map(type => ({ type, ruleset_id: 27201182 })),
]

test('only first protected control push can run', () => {
  verifyRunner(runner)
  for (const [key, value] of Object.entries({ GITHUB_RUN_ATTEMPT: '2', GITHUB_ACTIONS: 'false',
    GITHUB_EVENT_NAME: 'workflow_dispatch', GITHUB_REPOSITORY: 'fake/fork', GITHUB_REF: 'refs/heads/main',
    GITHUB_SHA: '', GITHUB_RUN_ID: '0' })) assert.throws(() => verifyRunner({ ...runner, [key]: value }))
})
test('reject changed live release, candidate refs, control and missing main', () => {
  verifyRefs(refs, control)
  for (const key of Object.keys(refs)) assert.throws(() => verifyRefs({ ...refs, [key]: '' }, control))
})
test('reject V727 or any extra tree content, extra controller path, changed approval or parent', () => {
  verifyTrees(shape)
  for (const [key, value] of Object.entries({ mainTree: '3'.repeat(40), releaseTree: '4'.repeat(40),
    releaseParents: [binding.base, binding.source], controlParents: [binding.source],
    paths: [...shape.paths, 'scripts/unapproved.mjs'], recordHash: '5'.repeat(64) })) {
    assert.throws(() => verifyTrees({ ...shape, [key]: value }))
  }
})
test('reject missing exact candidate Cloud CI receipt', () => {
  verifyCloudRun(cloud)
  for (const [key, value] of Object.entries({ head_sha: binding.release, head_branch: 'release',
    path: '.github/workflows/unrelated.yml', event: 'workflow_dispatch', conclusion: 'failure',
    repository: { full_name: 'fake/fork' } })) assert.throws(() => verifyCloudRun({ ...cloud, [key]: value }))
})
test('require successful release build from the exact staged SHA', () => {
  const log = 'RELEASE_SHA=' + binding.release + '\nCompiled successfully\nRELEASE_BUILD_EXIT=0\n'
  verifyBuild(log)
  assert.throws(() => verifyBuild(log.replace(binding.release, binding.product)))
  assert.throws(() => verifyBuild(log.replace('successfully', 'with errors')))
  assert.throws(() => verifyBuild(log.replace('EXIT=0', 'EXIT=1')))
})
test('reject missing or weakened live rules and status emitter substitution', () => {
  verifyRules(...rules())
  for (const mutate of [
    r => { r[0].bypass_actors.push({ actor_id: 1 }) },
    r => { r[0].conditions.ref_name.exclude.push('refs/heads/release') },
    r => { r[1].updated_at = '2026-12-01T00:00:00Z' },
    r => { r[2][0].parameters.required_status_checks[0].integration_id = 1 },
    r => { r[2].pop() }, r => { r[3].pop() },
  ]) {
    const fixture = rules()
    mutate(fixture)
    assert.throws(() => verifyRules(...fixture))
  }
})
test('require actual exact main CORE with 114 executed, no failures, skips or environment errors', () => {
  const sha = value => createHash('sha256').update(value).digest('hex')
  const main = refs.main
  const raw = Buffer.from('SUITE_START\troot-core\tlane=CORE\tfiles=114\texpected=114\thead=' + main + '\n')
  const manifest = Buffer.from('fixture')
  const summary = { metadata: { headSha: main, manifestSha256: sha(manifest), rawLogSha256: sha(raw) },
    counts: { expected: 114, collected: 114, executed: 114, passed: 114, failed: 0, skipped: 0,
      uncollected: 0, environmentFailures: 0 }, exitCode: 0, overallStatus: 'PASS' }
  assert.match(verifyCore(summary, raw, main, manifest), /^[a-f0-9]{64}$/)
  assert.throws(() => verifyCore(summary, raw, binding.product, manifest))
  assert.throws(() => verifyCore(summary, raw, main, Buffer.from('tampered')))
  assert.throws(() => verifyCore(summary, Buffer.from('tampered'), main, manifest))
  for (const key of ['failed', 'skipped', 'uncollected', 'environmentFailures']) {
    assert.throws(() => verifyCore({ ...summary, counts: { ...summary.counts, [key]: 1 } }, raw, main, manifest))
  }
})

function issuance() {
  const now = Date.UTC(2026, 11, 3)
  let entry
  let posts = 0
  const args = {
    candidate: binding.release, main: refs.main, core: '6'.repeat(64), runId: '9',
    now: () => now, wait: async () => {}, log: () => {},
    revalidate: async () => {},
    readStatuses: async () => entry ? [entry] : [],
    postStatus: async body => {
      posts++
      entry = { ...body, id: 7, created_at: new Date(now).toISOString(),
        creator: { id: 351820557, login: 'e-shop-release-validator[bot]' } }
      return { id: entry.id }
    },
  }
  return { args, posts: () => posts, entry: () => entry }
}

test('status must be read back from the same App POST and a second invocation cannot publish', async () => {
  const f = issuance()
  assert.equal(await issueOnce(f.args), 7)
  await assert.rejects(issueOnce(f.args), /existing status/)
  assert.equal(f.posts(), 1)
})
test('ref drift before signing or V727 candidate prevents POST', async () => {
  const f = issuance()
  await assert.rejects(issueOnce({ ...f.args, candidate: binding.product }))
  await assert.rejects(issueOnce({ ...f.args, revalidate: async () => { throw Error('drift') } }), /drift/)
  assert.equal(f.posts(), 0)
})
test('lost POST response and wrong, missing or duplicate readback never reissue', async () => {
  for (const change of [
    f => { const post = f.args.postStatus; f.args.postStatus = async body => { await post(body); throw Error('lost') } },
    f => { f.args.readStatuses = async () => f.entry() ? [{ ...f.entry(), id: 8 }] : [] },
    f => { f.args.readStatuses = async () => [] },
    f => { f.args.readStatuses = async () => f.entry() ? [f.entry(), f.entry()] : [] },
    f => { f.args.readStatuses = async () => f.entry() ? [{ ...f.entry(), creator: { id: 8 } }] : [] },
  ]) {
    const f = issuance()
    change(f)
    await assert.rejects(issueOnce(f.args))
    assert.equal(f.posts(), 1)
  }
})
