import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { binding, checkedPulls, issueOnce, readManifest, verifyPull, verifyRefs, verifyRun } from './es-dine-in-table-transfer-exact-selective.mjs'

const manifest = readFileSync(new URL('./es-dine-in-table-transfer-exact-selective.json', import.meta.url))
const control = 'a'.repeat(40)
const refs = { main: binding.main, release: binding.production, staging: binding.candidate, control }
const fix = checkedPulls[1]
const run = kind => ({
  id: kind === 'scope' ? fix.scopeRun : fix.cloudRun,
  path: kind === 'scope' ? '.github/workflows/scope-guard.yml' : '.github/workflows/cloud-ci.yml',
  event: 'pull_request', repository: { full_name: 'jasonmino-ops/light-ops-assistant' },
  head_sha: fix.head, head_branch: fix.branch, status: 'completed', conclusion: 'success',
})
const pull = { number: fix.number, merged: true, merge_commit_sha: fix.merge, head: { sha: fix.head, ref: fix.branch,
  repo: { full_name: 'jasonmino-ops/light-ops-assistant' } }, base: { ref: 'main' }, user: { login: 'eshop-engineer' } }

test('only the exact Founder record and reviewed evidence manifest are accepted', () => {
  const expected = readManifest(manifest)
  assert.equal(expected.releaseRecord.releaseSha, binding.candidate)
  assert.equal(expected.releaseRecord.releaseId, 'ES-DINE-IN-TABLE-TRANSFER-01')
  assert.deepEqual(expected.releaseRecord.includedSourceCommits, [binding.source])
  assert.throws(() => readManifest(Buffer.concat([manifest, Buffer.from(' ')])))
  expected.releaseRecord.founderAuthorization.status = 'PENDING'
  assert.throws(() => readManifest(Buffer.from(JSON.stringify(expected))))
})

test('all four live refs are pinned and required', () => {
  verifyRefs(refs, control)
  for (const key of Object.keys(refs)) {
    assert.throws(() => verifyRefs({ ...refs, [key]: null }, control))
    assert.throws(() => verifyRefs({ ...refs, [key]: 'b'.repeat(40) }, control))
  }
})

test('only the exact merged protected PRs and their successful check runs qualify', () => {
  verifyPull(pull, fix)
  verifyRun(run('scope'), fix, 'scope')
  verifyRun(run('cloud'), fix, 'cloud')
  for (const delta of [{ merged: false }, { merge_commit_sha: binding.candidate }, { head: { ...pull.head, sha: binding.source } },
    { base: { ref: 'release' } }, { user: { login: 'someone-else' } }]) assert.throws(() => verifyPull({ ...pull, ...delta }, fix))
  for (const delta of [{ conclusion: 'failure' }, { status: 'in_progress' }, { id: 1 }, { event: 'push' },
    { head_sha: binding.candidate }, { path: '.github/workflows/scope-guard.yml' }, { head_branch: 'main' },
    { repository: { full_name: 'someone-else/light-ops-assistant' } }]) assert.throws(() => verifyRun({ ...run('cloud'), ...delta }, fix, 'cloud'))
  assert.throws(() => verifyRun(run('cloud'), fix, 'scope'))
})

function issuance() {
  const issued = Date.UTC(2026, 11, 26)
  let latest
  let posts = 0
  const args = {
    sha: binding.candidate, runId: '120', now: () => issued, wait: async () => {}, log: () => {},
    readStatuses: async () => latest ? [latest] : [],
    revalidate: async () => {},
    postStatus: async body => {
      posts++
      latest = { ...body, id: 17, created_at: new Date(issued).toISOString(),
        creator: { id: 351820557, login: 'e-shop-release-validator[bot]' } }
      return { id: 17 }
    },
  }
  return { args, getLatest: () => latest, getPosts: () => posts, issued }
}

test('one original App status is read back with the manifest hash and time limit', async () => {
  const f = issuance()
  assert.equal(await issueOnce(f.args), 17)
  const status = f.getLatest()
  assert.equal(status.context, 'eshop/selective-release-validator')
  assert.equal(status.description, 'ES-DINE-IN-TABLE-TRANSFER-01 ' + binding.manifestSha256)
  const params = new URLSearchParams(new URL(status.target_url).hash.slice(1))
  assert.equal(params.get('record'), binding.manifestSha256)
  assert.equal(params.get('main'), binding.main)
  assert.equal(Date.parse(params.get('expires')), f.issued + 45 * 60 * 1000)
  await assert.rejects(issueOnce(f.args), /existing status/)
  assert.equal(f.getPosts(), 1)
})

test('wrong candidate, bad run ID or changed refs fail before POST', async () => {
  const f = issuance()
  await assert.rejects(issueOnce({ ...f.args, sha: binding.source }))
  await assert.rejects(issueOnce({ ...f.args, sha: binding.production }))
  await assert.rejects(issueOnce({ ...f.args, runId: '120-override' }))
  await assert.rejects(issueOnce({ ...f.args, revalidate: async () => { throw new Error('changed ref') } }))
  assert.equal(f.getPosts(), 0)
})

test('uncertain POST, wrong App, duplicate, missing and expired readback fail closed', async () => {
  for (const mutate of [
    (args) => { const post = args.postStatus; args.postStatus = async body => { await post(body); throw new Error('response lost') } },
    (args, f) => { args.readStatuses = async () => f.getLatest() ? [{ ...f.getLatest(), id: 18 }] : [] },
    (args, f) => { args.readStatuses = async () => f.getLatest() ? [{ ...f.getLatest(), creator: { id: 18 } }] : [] },
    (args, f) => { args.readStatuses = async () => f.getLatest() ? [f.getLatest(), f.getLatest()] : [] },
    (args) => { args.readStatuses = async () => [] },
    (args, f) => { args.now = () => f.getLatest() ? f.issued + 46 * 60 * 1000 : f.issued },
  ]) {
    const f = issuance()
    mutate(f.args, f)
    await assert.rejects(issueOnce(f.args))
    assert.equal(f.getPosts(), 1)
  }
})
