import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { binding, checkedPulls, issueOnce, readManifest, verifyCloud, verifyPushEvent, verifyRefs } from './es-a4-cloud-release-exact-selective.mjs'

const manifest = readFileSync(new URL('./es-a4-cloud-release-exact-selective.json', import.meta.url))
const receipt = readFileSync(new URL('./es-a4-cloud-release-founder-authorization.txt', import.meta.url))
const control = 'a'.repeat(40)
const refs = { main: binding.main, release: binding.production, staging: binding.candidate, source: binding.source, control }
const cloud = {
  id: checkedPulls[0].cloudRun,
  path: '.github/workflows/cloud-ci.yml',
  event: 'pull_request',
  repository: { full_name: 'jasonmino-ops/light-ops-assistant' },
  head_sha: checkedPulls[0].head,
  head_branch: checkedPulls[0].branch,
  status: 'completed',
  conclusion: 'success',
}

test('only the exact Founder release record and reviewed manifest are accepted', () => {
  const expected = readManifest(manifest)
  assert.equal(expected.releaseRecord.releaseSha, binding.candidate)
  assert.equal(expected.releaseRecord.releaseId, 'ES-A4-CLOUD-RELEASE-01')
  assert.equal(expected.releaseRecord.founderAuthorization.authorizationId, 'FA-ES-A4-CLOUD-RELEASE-01-20261226')
  assert.equal(expected.releaseRecord.founderAuthorization.textSha256, binding.receiptSha256)
  assert.equal(expected.evidenceSha256['founder-authorization.txt'], binding.receiptSha256)
  assert.throws(() => readManifest(Buffer.concat([manifest, Buffer.from(' ')])))
  expected.releaseRecord.founderAuthorization.status = 'PENDING'
  assert.throws(() => readManifest(Buffer.from(JSON.stringify(expected))))
})

test('the committed receipt is the re-issued Founder authorization text', () => {
  assert.equal(createHash('sha256').update(receipt).digest('hex'), binding.receiptSha256)
  const text = receipt.toString('utf8')
  assert.match(text, /FA-ES-A4-CLOUD-RELEASE-01-20261226/)
  assert.match(text, new RegExp(binding.candidate))
  assert.match(text, new RegExp(binding.production))
  assert.match(text, new RegExp(binding.source))
  assert.match(text, /批准重签/)
})

test('all five live refs are pinned and required', () => {
  verifyRefs(refs, control)
  for (const key of Object.keys(refs)) {
    assert.throws(() => verifyRefs({ ...refs, [key]: null }, control))
    assert.throws(() => verifyRefs({ ...refs, [key]: 'b'.repeat(40) }, control))
  }
  assert.throws(() => verifyRefs({ ...refs, staging: binding.source }, control))
})

test('only the exact successful PR check runs qualify', () => {
  verifyCloud(cloud)
  verifyCloud({ ...cloud, id: checkedPulls[0].scopeGuardRun, path: '.github/workflows/scope-guard.yml' })
  for (const delta of [
    { conclusion: 'failure' }, { status: 'in_progress' }, { id: 1 }, { id: checkedPulls[0].scopeGuardRun },
    { event: 'push' }, { head_sha: binding.candidate }, { head_sha: binding.connect }, { path: '.github/workflows/scope-guard.yml' },
    { head_branch: 'main' }, { repository: { full_name: 'someone-else/light-ops-assistant' } },
  ]) assert.throws(() => verifyCloud({ ...cloud, ...delta }))
})

test('only an owner fast-forward push from the exact control base is accepted', () => {
  const event = { ref: 'refs/heads/codex/release-validator-control', before: binding.controlBase, after: control, forced: false,
    sender: { id: 268623006 }, repository: { full_name: 'jasonmino-ops/light-ops-assistant' } }
  verifyPushEvent(event, control)
  for (const delta of [{ forced: true }, { before: 'b'.repeat(40) }, { sender: { id: 1 } }, { ref: 'refs/heads/main' },
    { repository: { full_name: 'someone-else/light-ops-assistant' } }]) assert.throws(() => verifyPushEvent({ ...event, ...delta }, control))
})

function issuance() {
  const issued = Date.UTC(2026, 11, 26)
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

test('one original App status is read back with the manifest hash and time limit', async () => {
  const f = issuance()
  assert.equal(await issueOnce(f.args), 17)
  const status = f.getLatest()
  assert.equal(status.context, 'eshop/selective-release-validator')
  assert.equal(status.description, 'ES-A4-CLOUD-RELEASE-01 ' + binding.manifestSha256)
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
  await assert.rejects(issueOnce({ ...f.args, sha: binding.connect }))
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
