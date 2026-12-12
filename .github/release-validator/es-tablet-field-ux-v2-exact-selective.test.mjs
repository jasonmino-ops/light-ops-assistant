import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { binding, issueOnce, readManifest, verifyExactRefs, verifyPushEvent, verifyWindow, verifyCoreDisposition } from './es-tablet-field-ux-v2-exact-selective.mjs'

const manifest = readFileSync(new URL('./es-tablet-field-ux-v2-exact-selective.json', import.meta.url))
const control = 'a'.repeat(40)
const exact = { main: binding.main, release: binding.production, staging: binding.candidate, control }
const event = {
  ref: 'refs/heads/codex/release-validator-control', before: binding.controlBase, after: control,
  sender: { id: 268623006 }, repository: { full_name: 'jasonmino-ops/light-ops-assistant' }, forced: false,
}
const context = 'eshop/selective-release-validator'
const now = Date.parse(binding.windowStart) + 60000

test('canonical receipt and exact source commits are bound to the exact candidate', () => {
  assert.equal(readManifest(manifest).releaseRecord.releaseSha, binding.candidate)
  const edited = Buffer.from(manifest.toString().replace(binding.candidate, binding.sources[0]))
  assert.throws(() => readManifest(edited))
})

test('any changed production, source, staged candidate or controller ref blocks', () => {
  verifyExactRefs(exact, control)
  for (const ref of Object.keys(exact)) assert.throws(() => verifyExactRefs({ ...exact, [ref]: 'b'.repeat(40) }, control))
})

test('another push identity, parent or nonstandard push does not authorize signing', () => {
  verifyPushEvent(event, control)
  for (const patch of [{ sender: { id: 1 } }, { before: binding.main }, { forced: true }, { ref: 'refs/heads/main' }]) {
    assert.throws(() => verifyPushEvent({ ...event, ...patch }, control))
  }
})

test('issue only once, after revalidation, and read back the original status from the existing App', async () => {
  const calls = []
  let posted
  const statusId = await issueOnce({
    runId: '123', now: () => now, wait: async () => {}, log: () => {},
    readStatuses: async () => posted ? [{ ...posted, id: 51, created_at: new Date(now).toISOString(),
      creator: { id: 351820557, login: 'e-shop-release-validator[bot]' } }] : [],
    revalidate: async () => { calls.push('check') },
    postStatus: async body => { calls.push('post'); posted = body; return { id: 51 } },
  })
  assert.equal(statusId, 51)
  assert.deepEqual(calls, ['check', 'post'])
  assert.equal(posted.context, context)
  assert(posted.target_url.includes(binding.manifestSha256))
})

test('prior status blocks before trying preflight', async () => {
  await assert.rejects(issueOnce({
    runId: '123', readStatuses: async () => [{ context, state: 'pending' }],
    revalidate: () => assert.fail('preflight not allowed'),
    postStatus: () => assert.fail('POST not allowed'),
  }), /existing status requires reconciliation/)
})

test('failed preflight prevents issuance', async () => {
  await assert.rejects(issueOnce({
    runId: '123', readStatuses: async () => [],
    revalidate: async () => { throw new Error('refs changed') },
    postStatus: () => assert.fail('POST not allowed'),
  }), /refs changed/)
})

test('a status with a different identity is never accepted and is not reissued', async () => {
  let posts = 0
  await assert.rejects(issueOnce({
    runId: '123', now: () => now, log: () => {},
    readStatuses: async () => posts ? [{ context, id: 51, state: 'success', creator: { id: 1 } }] : [],
    revalidate: async () => {}, postStatus: async () => { posts++; return { id: 51 } },
  }))
  assert.equal(posts, 1)
})

test('the exact retained failure stays raw and no additional failure can pass', () => {
  const scope = {
    task_id: 'ES-TABLET-ORDER-01-FIELD-UX-V2', baseline: { sha: binding.production },
    candidate: { sha: binding.candidate, tree: binding.candidateTree, source: binding.sources.at(-1) },
    actual_scope_closed_main: binding.closedMain, raw_status: 'BLOCKED', production_deployment_authorized: false,
    expires_at: binding.windowEnd, candidate_triggered_failures: [],
    failures: [{ test_id: binding.proposalFailure, raw_status: 'FAIL', attribution: 'baseline_reproduced',
      fingerprint: binding.failureFingerprint, expires_at: binding.windowEnd }],
    core_counts: {
      baseline: { expected: 111, collected: 111, executed: 111, passed: 108, failed: 3, skipped: 0, uncollected: 0, environmentFailures: 0 },
      candidate: { expected: 111, collected: 111, executed: 111, passed: 110, failed: 1, skipped: 0, uncollected: 0, environmentFailures: 0 },
    },
  }
  const verify = record => {
    const bytes = Buffer.from(JSON.stringify(record))
    return verifyCoreDisposition(bytes, createHash('sha256').update(bytes).digest('hex'), now)
  }
  verify(scope)
  assert.throws(() => verify({ ...scope, raw_status: 'PASS' }))
  assert.throws(() => verify({ ...scope, candidate_triggered_failures: ['another failure'] }))
  assert.throws(() => verify({ ...scope, failures: [...scope.failures, scope.failures[0]] }))
})

test('the App receipt window cannot be extended or used before it starts', () => {
  verifyWindow(now)
  assert.throws(() => verifyWindow(Date.parse(binding.windowStart) - 1))
  assert.throws(() => verifyWindow(Date.parse(binding.windowEnd)))
})
