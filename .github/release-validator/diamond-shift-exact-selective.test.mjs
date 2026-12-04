import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { binding, issueOnce, readManifest, verifyCloud, verifyRefs, verifyCoreEvidence } from './diamond-shift-exact-selective.mjs'

const manifest = readFileSync(new URL('./diamond-shift-exact-selective.json', import.meta.url))
const control = 'a'.repeat(40)
const refs = { main: binding.main, release: binding.production, staging: binding.candidate, control }
const cloud = {
  id: 47342013292,
  path: '.github/workflows/cloud-ci.yml',
  event: 'pull_request',
  repository: { full_name: 'jasonmino-ops/light-ops-assistant' },
  head_sha: binding.prHead,
  head_branch: 'codex/diamond-shift-source-admission-cf714789c',
  status: 'completed',
  conclusion: 'success',
}

test('only the exact Founder record and reviewed evidence manifest are accepted', () => {
  const expected = readManifest(manifest, Date.UTC(2026, 11, 4, 13, 35))
  assert.equal(expected.releaseRecord.releaseSha, binding.candidate)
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
  verifyCloud({ ...cloud, id: 47342013271, path: '.github/workflows/scope-guard.yml' })
  for (const delta of [
    { conclusion: 'failure' }, { status: 'in_progress' }, { id: 47336684851 },
    { event: 'push' }, { head_sha: binding.candidate }, { path: '.github/workflows/scope-guard.yml' },
    { repository: { full_name: 'someone-else/light-ops-assistant' } },
  ]) assert.throws(() => verifyCloud({ ...cloud, ...delta }))
})

function issuance() {
  const issued = Date.UTC(2026, 11, 4, 13, 35)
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
  assert.match(status.description, new RegExp(binding.manifestSha256 + '$'))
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
  await assert.rejects(issueOnce({ ...f.args, sha: binding.source }))
  await assert.rejects(issueOnce({ ...f.args, runId: '120-override' }))
  await assert.rejects(issueOnce({ ...f.args, revalidate: async () => { throw new Error('changed ref') } }))
  assert.equal(f.getPosts(), 0)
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

const comparisonTime = Date.UTC(2026, 11, 4, 13, 35)
test('raw blocked baseline and candidate match exactly and exclude waiving new failures', () => {
  verifyCoreEvidence(JSON.parse(manifest), comparisonTime)
  const expired = Date.UTC(2026, 11, 4, 15, 0, 8)
  assert.throws(() => verifyCoreEvidence(JSON.parse(manifest), expired), /expired failure disposition/)
  for (const change of [
    data => { data.failureDisposition.rawStatus = 'PASS' },
    data => { data.failureDisposition.evidence += ' ' },
    data => { data.coreRuns.candidate = data.coreRuns.baseline },
    data => { data.coreEnvironment += ' ' },
    data => {
      const known = JSON.parse(data.canonicalKnownFailures)
      known.failures[0].expires_at = '2026-12-05T00:00:00Z'
      data.canonicalKnownFailures = JSON.stringify(known)
    },
  ]) {
    const data = JSON.parse(manifest)
    change(data)
    assert.throws(() => verifyCoreEvidence(data, comparisonTime))
  }
})
