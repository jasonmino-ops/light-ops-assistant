import assert from 'node:assert/strict'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import DiningMealBill from '../app/desktop/dine-in/components/DiningMealBill'
import { diningText } from '../lib/dine-in/i18n'

Object.assign(globalThis, { React })

test('historical re-notification is shown inside its original batch without renumbering', () => {
  const notice = { required: true, status: 'PENDING_SUBMIT', claimedAt: null, reportedOutcome: null, canClaim: true, canRenotify: false, duplicateRisk: false, planIncomplete: true, planOmitted: { missingCopies: 2, missingLineIds: ['s1'] } }
  const order = { id: 'o1', seq: 1, kind: 'ORDER', createdAt: '2026-01-01T00:00:00Z', operatorName: null, reason: null, refSeq: null, lines: [{ saleRecordId: 's1', name: 'Rice', spec: null, preparationNote: '加辣', quantity: 1, unitPrice: '1.00', lineAmount: '1.00', status: 'PENDING_PAYMENT', kitchen: true }], notice }
  const resent = { ...order, id: 'r1', seq: 2, kind: 'RENOTIFY', refSeq: 1, lines: [], reprintLineIds: ['s1'], reason: 'paper jam', notice }
  const next = { ...order, id: 'o2', seq: 3, lines: [{ ...order.lines[0], saleRecordId: 's2', name: 'Noodle' }] }
  const voided = { ...order, id: 'v1', seq: 4, kind: 'VOID', reason: 'cancelled', lines: [{ ...order.lines[0], status: 'CANCELLED' }], notice }
  const voidResent = { ...resent, id: 'vr1', seq: 5, refSeq: 4, reason: 'void paper jam' }
  const meal = { mealId: 'm', state: 'OPEN', version: 1, table: { id: 't', name: 'A1', areaKind: 'HALL' }, guestCount: 2, note: null, billNo: 'S1', openedAt: '2026-01-01T00:00:00Z', endedAt: null, unpaidAmount: '2.00', unpaidLineCount: 2, payment: null, externalPaymentStatus: null, pendingNoticeSeqs: [], noSendEvidence: { orderSeqs: [], voidSeqs: [] }, batches: [order, resent, next, voided, voidResent] }
  const noop = () => {}
  const html = renderToStaticMarkup(React.createElement(DiningMealBill, { t: diningText('zh'), lang: 'zh', meal, currencyCode: 'USD', isOwner: true, online: true, canAdd: true, submittingNotices: new Set(), receiptMessage: null, receiptBusy: false, onBack: noop, onAdd: noop, onVoidLine: noop, onSubmitNotice: noop, onRenotify: noop, onCheckout: noop, onVoidMeal: noop, onClear: noop, onPrintReceipt: noop } as any))
  assert.match(html, /第 1 批/)
  assert.doesNotMatch(html, /第 2 批/)
  assert.match(html, /第 3 批/)
  assert.match(html, /#2/)
  assert.match(html, /#4/)
  assert.match(html, /#5/)
  assert.doesNotMatch(html, /第 4 批/)
  assert.match(html, /void paper jam/)
  assert.match(html, /paper jam/)
  assert.match(html, /补打菜品: Rice \(加辣\)/)
  assert.match(html, /未包含总单 2 份/)
  assert.match(html, /未包含单菜单: Rice \(加辣\)/)
  assert.match(html, /补发厨房通知/)
  assert.ok((html.match(/提交厨房通知/g) ?? []).length >= 3)
})

test('kitchen note is prominent and escapes user text', async () => {
  const { renderDiningKitchenNoticeHtml } = await import('../lib/dine-in/ticket-renderer')
  const html = renderDiningKitchenNoticeHtml({ kind: 'ORDER', subject: 'ORDER', seq: 1, refSeq: null, billNo: 'S1', tableName: 'A1', areaKind: 'HALL', guestCount: 2, createdAt: '2026-01-01T00:00:00Z', lines: [{ saleRecordId: 's', name: 'Rice', spec: null, quantity: 2, preparationNote: '加辣 <script>' }] }, 'Store', 'zh')
  assert.match(html, /class="item-note">加辣 &lt;script&gt;/)
  assert.doesNotMatch(html, /<script>/)
  const menu = renderDiningKitchenNoticeHtml({ kind: 'ORDER', subject: 'ORDER', ticketMode: 'MENU', seq: 1, refSeq: null, billNo: 'S1', tableName: 'A1', areaKind: 'HALL', guestCount: 2, createdAt: '2026-01-01T00:00:00Z', lines: [{ saleRecordId: 's', name: 'Rice', spec: null, quantity: 2 }] }, 'Store', 'zh')
  assert.match(menu, /菜单核对单，非新增下单/)
  assert.match(menu, /以票据时间为准/)
  const segment = renderDiningKitchenNoticeHtml({ kind: 'RENOTIFY', subject: 'ORDER', seq: 2, refSeq: 1, reason: '总单分段补打 2/2 份，第 1/1 段', billNo: 'S1', tableName: 'A1', areaKind: 'HALL', guestCount: 2, createdAt: '2026-01-01T00:00:00Z', lines: [{ saleRecordId: 's', name: 'Rice', spec: null, quantity: 2 }] }, 'Store', 'zh')
  assert.match(segment, /总单分段补打 2\/2 份，第 1\/1 段/)
})

test('fallback reprints retain their audit reason and explain the exact parts in the ticket language', async () => {
  const { renderDiningKitchenNoticeHtml } = await import('../lib/dine-in/ticket-renderer')
  const content = { kind: 'RENOTIFY' as const, subject: 'ORDER' as const, seq: 2, refSeq: 1, reason: '总单分段补打 2/3 份，第 1/4 段（计划 #7）', billNo: 'S1', tableName: 'A1', areaKind: 'HALL' as const, guestCount: 2, createdAt: '2026-01-01T00:00:00Z', lines: [{ saleRecordId: 's', name: 'Rice', spec: null, quantity: 2 }] }
  for (const lang of ['en', 'km'] as const) {
    const html = renderDiningKitchenNoticeHtml(content, 'Store', lang)
    assert.ok(html.includes(content.reason))
    const localized = diningText(lang).kitchenSegment.replace('{copy}', '2').replace('{copies}', '3').replace('{index}', '1').replace('{total}', '4')
    assert.ok(html.includes(localized))
    assert.ok(html.includes('#7'))
    const single = renderDiningKitchenNoticeHtml({ ...content, reason: '遗漏单菜单补打（计划 #7）' }, 'Store', lang)
    assert.ok(single.includes('遗漏单菜单补打（计划 #7）'))
    assert.ok(single.includes(diningText(lang).singleDishTicket))
    assert.ok(single.includes('#7'))
    const other = renderDiningKitchenNoticeHtml({ ...content, reason: 'unrelated <reason>' }, 'Store', lang)
    assert.ok(other.includes('unrelated &lt;reason&gt;'))
    const noPlan = renderDiningKitchenNoticeHtml({ ...content, reason: '总单分段补打 2/3 份，第 1/4 段' }, 'Store', lang)
    assert.ok(noPlan.includes(localized))
    const nearMatch = renderDiningKitchenNoticeHtml({ ...content, reason: `${content.reason} extra` }, 'Store', lang)
    assert.ok(!nearMatch.includes(localized))
  }
  const zh = renderDiningKitchenNoticeHtml(content, 'Store', 'zh')
  assert.equal(zh.split(content.reason).length - 1, 1)
})

test('automatic kitchen bundle produces all total tickets before one ticket per line', async () => {
  const { renderDiningTicketBundle } = await import('../lib/dine-in/ticket-bundle')
  const input = { kind: 'ORDER' as const, subject: 'ORDER' as const, seq: 1, refSeq: null, billNo: 'S1', tableName: 'A1', areaKind: 'HALL' as const, guestCount: 2, createdAt: '2026-01-01T00:00:00Z', kitchenTicketCopies: 2, kitchenSingleItemEnabled: true, lines: [{ saleRecordId: 'a', name: 'Rice', spec: null, quantity: 2 }, { saleRecordId: 'b', name: 'Noodle', spec: null, quantity: 3 }] }
  const seen: string[] = []
  const bundle = await renderDiningTicketBundle(input, 'Store', 'zh', async (html) => { seen.push(html); return Uint8Array.of(seen.length, 0x1d, 0x56, 0) })
  assert.deepEqual([...bundle.bytes], [1, 29, 86, 0, 1, 29, 86, 0, 2, 29, 86, 0, 3, 29, 86, 0])
  assert.equal(bundle.incomplete, false)
  assert.equal(seen.length, 3)
  assert.match(seen[0], /Rice/); assert.match(seen[0], /Noodle/)
  assert.match(seen[1], /Rice/); assert.doesNotMatch(seen[1], /Noodle/)
  assert.match(seen[2], /Noodle/); assert.doesNotMatch(seen[2], /Rice/)
  assert.match(seen[1], /单菜制作单/)
  const resent = await renderDiningTicketBundle({ ...input, kind: 'RENOTIFY' }, 'Store', 'zh', async () => Uint8Array.of(1))
  assert.equal(resent.bytes.length, 1)
  await assert.rejects(renderDiningTicketBundle(input, 'Store', 'zh', async () => new Uint8Array(3 * 1024 * 1024 + 1)), /DINING_TICKET_BUNDLE_TOO_LARGE/)
})
