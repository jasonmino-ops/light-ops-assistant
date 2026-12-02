import assert from 'node:assert/strict'
import test from 'node:test'
import { renderDiningTicketBundle } from '../lib/dine-in/ticket-bundle'
import { encodeRgbaToEscPosEscStar24 } from '../lib/qzEscPosBitImage'

// A legal large order keeps its total tickets and explicitly reports omitted
// singles within the existing V3 payload limit.
test('valid 100-line order keeps total tickets and exposes omitted singles', async () => {
  const bitmap = { width: 576, height: 480, rgba: new Uint8ClampedArray(576 * 480 * 4).fill(255) }
  const oneTicket = encodeRgbaToEscPosEscStar24(bitmap)
  const lines = Array.from({ length: 100 }, (_, i) => ({ saleRecordId: `sale-${i}`, name: `Dish ${i}`, spec: null, quantity: 1, preparationNote: 'note'.repeat(30) }))
  const content = { kind: 'ORDER' as const, subject: 'ORDER' as const, seq: 1, refSeq: null, billNo: 'S1', tableName: 'A', areaKind: 'HALL' as const, guestCount: 2, createdAt: '2026-01-01T00:00:00Z', kitchenTicketCopies: 5, kitchenSingleItemEnabled: true, lines }
  const rendered = await renderDiningTicketBundle(content, 'Store', 'zh', async () => oneTicket)
  assert.ok(rendered.bytes.length <= 3 * 1024 * 1024)
  assert.equal(rendered.incomplete, true)
  assert.ok(rendered.omitted > 0)
  assert.equal(rendered.missingCopies, 0)
  assert.equal(rendered.missingLineIds.length, rendered.omitted)
  assert.equal(rendered.bytes.length, oneTicket.length * (105 - rendered.omitted))
  for (let i = 0; i < 5; i += 1) assert.deepEqual(rendered.bytes.subarray(i * oneTicket.length, (i + 1) * oneTicket.length), oneTicket)
})

test('a total ticket larger than the transport limit fails before any bytes can be submitted', async () => {
  const lines = Array.from({ length: 100 }, (_, i) => ({ saleRecordId: `sale-${i}`, name: `Dish ${i}`, spec: null, quantity: 1, preparationNote: '辣'.repeat(200) }))
  const content = { kind: 'ORDER' as const, subject: 'ORDER' as const, seq: 1, refSeq: null, billNo: 'S1', tableName: 'A', areaKind: 'HALL' as const, guestCount: 2, createdAt: '2026-01-01T00:00:00Z', kitchenTicketCopies: 5, kitchenSingleItemEnabled: true, lines }
  await assert.rejects(renderDiningTicketBundle(content, 'Store', 'zh', async () => new Uint8Array(3 * 1024 * 1024 + 1)), /DINING_TICKET_BUNDLE_TOO_LARGE/)
})

test('tablet notice retains per-dish coverage and UNKNOWN risk', async () => {
  const { noticeDisposition } = await import('../lib/tablet/queries')
  const { canonicalV3OriginalPrintJobId } = await import('../lib/v3-print-operator-status')
  const now = new Date(), at = now.toISOString(), stale = new Date(now.getTime() - 61 * 60 * 1000).toISOString()
  const batch = (seq: number, kitchenLineIds: string[], outcome = 'RENDER_FAILED') => ({ id: `b${seq}`, seq, createdAt: at, noticeRequired: true, noticeClaimedAt: at as string | null, noticeWithdrawnAt: null, noticeReportedOutcome: outcome, kitchenLineIds })
  const sent = (seq: number) => ({ schemaVersion: 3, idempotencyKey: canonicalV3OriginalPrintJobId(`BILL.${seq}`, 'KITCHEN'), status: 'SUCCEEDED', resultStatus: 'CROSSED', effectBoundary: 'CROSSED', resultCode: 'SYNTHETIC', completedAt: now })
  const entry = (seq: number, ids: string[], job: unknown = null, outcome = 'RENDER_FAILED') => ({ batch: batch(seq, ids, outcome), job })
  const row = (activeLineIds: string[] | undefined, chain: unknown[], hasMissingLine = false) => ({ submissionId: 's', mealId: 'm', batchId: 'b1', billNo: 'BILL', tableName: 'A', createdAt: now, activeLineIds, hasMissingLine, chain }) as any
  const partial = [entry(1, ['a', 'b']), entry(2, ['a'], sent(2), 'CROSSED')]
  assert.equal(noticeDisposition(row(['a', 'b'], partial), now)?.kind, 'ATTENTION')
  assert.equal(noticeDisposition(row(['a', 'b'], [...partial, entry(3, ['b'], sent(3), 'CROSSED')]), now), null)
  assert.equal(noticeDisposition(row(['a'], partial), now), null)
  assert.equal(noticeDisposition(row([], partial), now), null)
  assert.equal(noticeDisposition(row(undefined, partial), now), null)
  const unknown = entry(1, ['a', 'b'], null, 'CROSSING_UNKNOWN')
  assert.deepEqual([noticeDisposition(row(['a', 'b'], [unknown, partial[1]]), now)?.kind, noticeDisposition(row(['a', 'b'], [unknown, partial[1]]), now)?.needsRenotify], ['ATTENTION', false])
  assert.equal(noticeDisposition(row([], [unknown]), now)?.kind, 'ATTENTION')
  const pending = entry(3, ['b']); pending.batch.noticeClaimedAt = null
  assert.deepEqual([noticeDisposition(row(['a', 'b'], [...partial, pending]), now)?.kind, noticeDisposition(row(['a', 'b'], [...partial, pending]), now)?.needsRenotify], ['ATTENTION', false])
  pending.batch.createdAt = stale
  assert.deepEqual([noticeDisposition(row(['a', 'b'], [...partial, pending]), now)?.kind, noticeDisposition(row(['a', 'b'], [...partial, pending]), now)?.needsRenotify], ['ATTENTION', true])
  assert.equal(noticeDisposition(row([], [entry(1, [])], true), now)?.kind, 'ATTENTION')
  const original = entry(1, ['a', 'b']); original.batch.noticeClaimedAt = null; original.batch.createdAt = stale
  const activeChild = entry(4, ['b']); activeChild.batch.noticeClaimedAt = null
  assert.deepEqual([noticeDisposition(row(['a', 'b'], [original, activeChild]), now)?.kind, noticeDisposition(row(['a', 'b'], [original, activeChild]), now)?.needsRenotify], ['ATTENTION', false])
  activeChild.batch.createdAt = stale
  assert.deepEqual([noticeDisposition(row(['a', 'b'], [original, activeChild]), now)?.kind, noticeDisposition(row(['a', 'b'], [original, activeChild]), now)?.needsRenotify], ['UNSENT', true])
})
