import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { binding, verifyCandidate, issueOnce, readManifest, verifyExactRefs, verifyPushEvent } from './es-fnb-product-search-focus-02-exact-selective.mjs'

const manifest = readFileSync(new URL('./es-fnb-product-search-focus-02-exact-selective.json', import.meta.url))
const control = 'a'.repeat(40)
const exact = { main: binding.main, release: binding.production, staging: binding.candidate, control }
const event = {
  ref: 'refs/heads/codex/release-validator-control', before: binding.controlBase, after: control,
  sender: { id: 268623006 }, repository: { full_name: 'jasonmino-ops/light-ops-assistant' }, forced: false,
}
const context = 'eshop/selective-release-validator'
const now = Date.parse('2026-12-08T09:00:00Z')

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

test('real trusted objects and exact Web file set', () => {
  const data = readManifest(manifest)
  verifyCandidate(data)
  assert.throws(() => verifyCandidate({ ...data, patchDigest: '0'.repeat(64) }))
  assert.throws(() => verifyCandidate({ ...data, scope: {} }))
  assert.throws(() => verifyCandidate({ ...data, mainOnlyTests: {} }))
  assert.throws(() => verifyCandidate({ ...data, scopeRetirement: { sha256: '0'.repeat(64) } }))
})
