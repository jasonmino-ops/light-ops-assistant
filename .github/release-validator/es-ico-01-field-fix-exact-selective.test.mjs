import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { binding, issueOnce, readManifest, verifyCloud, verifyRefs } from './es-ico-01-field-fix-exact-selective.mjs'

const manifest = readFileSync(new URL('./es-ico-01-field-fix-exact-selective.json', import.meta.url))
const control = 'a'.repeat(40)
const refs = { main: binding.main, release: binding.production, staging: binding.candidate, control }
const cloud = {
  id: 47469114916,
  path: '.github/workflows/cloud-ci.yml',
  event: 'pull_request',
  repository: { full_name: 'jasonmino-ops/light-ops-assistant' },
  head_sha: binding.prHead,
  head_branch: 'codex/es-industry-category-ops-01-field-fix',
  status: 'completed',
  conclusion: 'success',
}

test('only the exact Founder record and reviewed evidence manifest are accepted', () => {
  const expected = readManifest(manifest)
  assert.equal(expected.releaseRecord.releaseSha, binding.candidate)
  assert.equal(expected.releaseRecord.releaseId, 'ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX')
  assert.deepEqual(expected.releaseRecord.includedSourceCommits, binding.sources)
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

test('only the exact successful PR check runs qualify', () => {
  verifyCloud(cloud)
  verifyCloud({ ...cloud, id: 47469115074, path: '.github/workflows/scope-guard.yml' })
  for (const delta of [
    { conclusion: 'failure' }, { status: 'in_progress' }, { id: 47463025241 },
    { event: 'push' }, { head_sha: binding.candidate }, { path: '.github/workflows/scope-guard.yml' },
    { head_branch: 'claude/es-industry-category-ops-01-ops-visibility' },
    { repository: { full_name: 'someone-else/light-ops-assistant' } },
  ]) assert.throws(() => verifyCloud({ ...cloud, ...delta }))
})

function issuance() {
  const issued = Date.UTC(2026, 11, 5)
  let latest
  let posts = 0
  const args = {
    sha: binding.candidate,
    runId: '120',
    now: () => issued,
    wait: async () => {},
    log: () => {},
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

test('one original App status is read back with the candidate approval hash and time limit', async () => {
  const f = issuance()
  assert.equal(await issueOnce(f.args), 17)
  const status = f.getLatest()
  assert.equal(status.context, 'eshop/selective-release-validator')
  assert.match(status.description, new RegExp('^ES-ICO-01 FIELD-FIX ' + binding.manifestSha256 + '$'))
  const target = new URL(status.target_url)
  const params = new URLSearchParams(target.hash.slice(1))
  assert.equal(params.get('record'), binding.manifestSha256)
  assert.equal(params.get('main'), binding.main)
  assert.equal(Date.parse(params.get('expires')), f.issued + 45 * 60 * 1000)
  await assert.rejects(issueOnce(f.args), /existing status/)
  assert.equal(f.getPosts(), 1)
})

test('wrong candidate, bad run ID or changed refs fail before POST', async () => {
  const f = issuance()
  await assert.rejects(issueOnce({ ...f.args, sha: binding.sources[1] }))
  await assert.rejects(issueOnce({ ...f.args, sha: binding.releaseCommits[0] }))
  await assert.rejects(issueOnce({ ...f.args, runId: '120-override' }))
  await assert.rejects(issueOnce({ ...f.args, revalidate: async () => { throw new Error('changed ref') } }))
  assert.equal(f.getPosts(), 0)
})

test('status respects the prior bounded issuance window and expired authority prevents POST', async () => {
  const remaining = issuance()
  const cutoff = remaining.issued + 25000
  await issueOnce({ ...remaining.args, validUntil: cutoff })
  const target = new URL(remaining.getLatest().target_url)
  assert.equal(Date.parse(new URLSearchParams(target.hash.slice(1)).get('expires')), cutoff)
  const expired = issuance()
  await assert.rejects(issueOnce({ ...expired.args, validUntil: expired.issued }), /expired exact failure disposition/)
  assert.equal(expired.getPosts(), 0)
})

test('uncertain POST, wrong App, duplicate, missing and expired readback fail closed', async () => {
  for (const mutate of [
    (args) => {
      const post = args.postStatus
      args.postStatus = async body => { await post(body); throw new Error('response lost') }
    },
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
