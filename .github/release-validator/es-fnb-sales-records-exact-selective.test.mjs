import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { binding, issueOnce, readManifest, verifyAdmission, verifyExactRefs, verifyPushEvent } from './es-fnb-sales-records-exact-selective.mjs'

const manifest = readFileSync(new URL('./es-fnb-sales-records-exact-selective.json', import.meta.url))
const control = 'a'.repeat(40)
const exact = { main: binding.main, release: binding.production, staging: binding.candidate, control }
const event = {
  ref: 'refs/heads/codex/release-validator-control', before: binding.controlBase, after: control,
  sender: { id: 268623006 }, repository: { full_name: 'jasonmino-ops/light-ops-assistant' }, forced: false,
}
const context = 'eshop/selective-release-validator'
const now = Date.parse('2026-12-08T09:00:00Z')

test('canonical receipt and one source commit are bound to the exact candidate', () => {
  assert.equal(readManifest(manifest).releaseRecord.releaseSha, binding.candidate)
  const edited = Buffer.from(manifest.toString().replace(binding.candidate, binding.source))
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

test('prior status or failed preflight forbids a second POST', async () => {
  for (const prior of [[], [{ context, state: 'pending' }]]) {
    await assert.rejects(issueOnce({
      runId: '123', readStatuses: async () => prior,
      revalidate: async () => { throw new Error('refs changed') },
      postStatus: () => assert.fail('POST not allowed'),
    }))
  }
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


test('scoped admission rejects new names, skipped tests, expiry and machine PASS relabeling', () => {
  const names = ['tests/cashier-realtime-integration.test.ts', 'tests/dine-in-m1-contract.test.ts', 'tests/tablet-order-document.test.ts'];
  const baseline = { expected: 111, executed: 111, passed: 106, failed: 5, skipped: 0, uncollected: 0, environmentFailures: 0 };
  const expires_at = new Date(now + 1000).toISOString();
  const admission = {
    baseline: { sha: binding.production },
    candidate: { sha: binding.candidate, tree: binding.candidateTree, source: binding.source },
    raw_status: 'BLOCKED',
    production_deployment_authorized: false,
    candidate_triggered_failures: [],
    failures: names.map(test_id => ({ test_id, expires_at, attribution: 'baseline_reproduced', fingerprint: '0'.repeat(64) })),
    expires_at,
    core_counts: { baseline, candidate: { ...baseline, passed: 108, failed: 3 } },
  };
  const verify = (value, at = now) => {
    const bytes = Buffer.from(JSON.stringify(value));
    return verifyAdmission(bytes, createHash('sha256').update(bytes).digest('hex'), at);
  };
  verify(admission);
  assert.throws(() => verify(admission, now + 1000));
  assert.throws(() => verify({ ...admission, raw_status: 'PASS' }));
  assert.throws(() => verify({ ...admission, candidate_triggered_failures: ['test'] }));
  assert.throws(() => verify({ ...admission, failures: admission.failures.slice(1) }));
  assert.throws(() => verify({ ...admission, core_counts: { ...admission.core_counts, candidate: { ...admission.core_counts.candidate, skipped: 1 } } }));
});
