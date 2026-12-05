import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { binding, issueOnce, readManifest, verifyCloud, verifyDisposition, verifyRefs }
  from './es-resource-efficiency-02-ack-exact-selective.mjs'

const manifest = readFileSync(new URL('./es-resource-efficiency-02-ack-exact-selective.json', import.meta.url))
const control = 'a'.repeat(40)
const refs = { main: binding.main, release: binding.production, staging: binding.candidate, control }
const scopeRun = {
  id: 47483764008, path: '.github/workflows/scope-guard.yml', event: 'pull_request',
  repository: { full_name: 'jasonmino-ops/light-ops-assistant' }, head_sha: binding.prHead,
  head_branch: 'codex/es-resource-efficiency-02-ack-admission', status: 'completed', conclusion: 'success',
}

test('accepts the unchanged exact founder receipt and preserves the blocked raw dispositions', () => {
  const value = readManifest(manifest)
  assert.equal(value.founderReceipt.id, 7432775745)
  assert.equal(value.releaseRecord.releaseSha, binding.candidate)
  assert.equal(value.limitedDisposition.candidates['release-candidate'].canonicalCore.state, 'BLOCKED')
  assert.equal(value.limitedDisposition.candidates['release-candidate'].typeCheck.state, 'FAIL')
})
test('rejects replacement receipt bytes', () => {
  assert.throws(() => readManifest(Buffer.from(manifest.toString().replace('APPROVED', 'PENDING'))))
})
test('rejects marking the historic failures as passed or expanding the exception', () => {
  const original = JSON.parse(manifest).limitedDisposition
  for (const change of [
    value => { value.candidates['release-candidate'].canonicalCore.state = 'PASS' },
    value => { value.candidates['release-candidate'].canonicalCore.executed = 1 },
    value => { value.candidates['release-candidate'].typeCheck.state = 'PASS' },
    value => { value.supplementalFailureSet['tests/another.test.ts'] = { exit: 1 } },
    value => { value.candidates['production-base'].head = 'c'.repeat(40) },
  ]) {
    const copy = structuredClone(original)
    change(copy)
    assert.throws(() => verifyDisposition(copy))
  }
})
test('rejects drift in any live ref', () => {
  verifyRefs(refs, control)
  for (const key of Object.keys(refs)) {
    assert.throws(() => verifyRefs({ ...refs, [key]: 'b'.repeat(40) }, control))
  }
})
test('accepts only successful native PR checks on the exact approved head', () => {
  verifyCloud(scopeRun)
  verifyCloud({ ...scopeRun, id: 47483764101, path: '.github/workflows/cloud-ci.yml' })
  for (const changed of [
    { event: 'push' }, { conclusion: 'failure' }, { head_sha: binding.candidate },
    { id: 47483764101 }, { path: '.github/workflows/changed.yml' }, { status: 'in_progress' },
  ]) {
    assert.throws(() => verifyCloud({ ...scopeRun, ...changed }))
  }
})
function issuance() {
  const states = []
  const now = Date.parse('2026-12-05T06:00:00Z')
  const calls = { posts: 0, checks: 0 }
  const args = {
    sha: binding.candidate,
    runId: '4242',
    now: () => now,
    wait: async () => {},
    log: () => {},
    readStatuses: async () => states,
    revalidate: async () => { calls.checks++ },
    postStatus: async body => {
      calls.posts++
      states.push({ ...body, id: 42, creator: { id: 351820557, login: 'e-shop-release-validator[bot]' },
        created_at: new Date(now).toISOString() })
      return { id: 42 }
    },
  }
  return { args, calls, now, states }
}
test('publishes one status on the candidate and records a 45 minute deadline', async () => {
  const { args, calls, now, states } = issuance()
  assert.equal(await issueOnce(args), 42)
  assert.deepEqual(calls, { posts: 1, checks: 1 })
  const expiry = new URLSearchParams(new URL(states[0].target_url).hash.slice(1)).get('expires')
  assert.equal(Date.parse(expiry), now + 45 * 60 * 1000)
})
test('does not POST on an existing status, a different candidate, or failed live revalidation', async () => {
  const existing = issuance()
  existing.states.push({ context: 'eshop/selective-release-validator' })
  await assert.rejects(issueOnce(existing.args), /existing status/)
  assert.equal(existing.calls.posts, 0)
  const drift = issuance()
  await assert.rejects(issueOnce({ ...drift.args, sha: binding.source }))
  await assert.rejects(issueOnce({ ...drift.args, revalidate: async () => { throw Error('changed live refs') } }), /changed live refs/)
  assert.equal(drift.calls.posts, 0)
  await assert.rejects(issueOnce({ ...drift.args, validUntil: drift.now }), /expired/)
  assert.equal(drift.calls.posts, 0)
})
test('does not repeat the write when the original response cannot be read back', async () => {
  const { args, calls } = issuance()
  await assert.rejects(issueOnce({ ...args, readStatuses: async () => [] }), /Original status absent/)
  assert.equal(calls.posts, 1)
})
