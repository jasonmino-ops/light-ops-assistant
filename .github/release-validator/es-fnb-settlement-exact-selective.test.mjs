import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import test from 'node:test'
import { binding, issueOnce, verifyExactRefs, verifyPushEvent, verifyTrustedRecords } from './es-fnb-settlement-exact-selective.mjs'

const control = '1'.repeat(40)
const repository = 'jasonmino-ops/light-ops-assistant'
const authorizedPush = {
  ref: 'refs/heads/codex/release-validator-control', before: binding.controlBase, after: control,
  sender: { id: 268623006 }, repository: { full_name: repository }, forced: false,
}

test('only the exact protected non-forced owner push can enter', () => {
  verifyPushEvent(authorizedPush, control)
  for (const attempt of [{ forced: true }, { sender: { id: 1 } }, { ref: 'refs/heads/main' }, { before: control }]) {
    assert.throws(() => verifyPushEvent({ ...authorizedPush, ...attempt }, control))
  }
})

test('production, main and control drift fail closed', () => {
  const refs = { main: binding.main, release: binding.production, control }
  verifyExactRefs(refs, control)
  for (const name of Object.keys(refs)) assert.throws(() => verifyExactRefs({ ...refs, [name]: '2'.repeat(40) }, control))
})

test('trusted receipt rejects byte changes and standby substitution', () => {
  const show = path => execFileSync('git', ['show', binding.main + ':' + path])
  const receipt = show('docs/releases/ES-FNB-SETTLEMENT-01.json')
  const registry = show('docs/change-gates/ES-FNB-SETTLEMENT-01-FINAL-ADMISSION.json')
  verifyTrustedRecords(receipt, registry)
  assert.throws(() => verifyTrustedRecords(Buffer.concat([receipt, Buffer.from(' ')]), registry))
  const tampered = JSON.parse(receipt)
  tampered.releaseSha = binding.standby
  assert.throws(() => verifyTrustedRecords(Buffer.from(JSON.stringify(tampered)), registry))
})

test('authorization state is written only once and revalidated before issue', async () => {
  const entries = []
  let revalidated = false
  const issued = Date.parse('2026-12-14T03:00:00Z')
  const readStatuses = async () => entries
  const postStatus = async body => {
    assert(revalidated)
    const entry = { ...body, id: 1, creator: { id: 351820557, login: 'e-shop-release-validator[bot]' },
      created_at: new Date(issued).toISOString() }
    entries.push(entry)
    return entry
  }
  const args = { runId: '1', readStatuses, postStatus, revalidate: async () => { revalidated = true },
    now: () => issued, log: () => {} }
  assert.equal(await issueOnce(args), 1)
  assert.equal(entries[0].state, 'success')
  assert.match(entries[0].target_url, /record=55eb9e84/)
  await assert.rejects(issueOnce(args), /existing status requires reconciliation/)
  assert.equal(entries.length, 1)
})
