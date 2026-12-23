import assert from 'node:assert/strict'
import {
  buildCustomerDisplayRealtimeGuard,
  cloudSessionOnDeviceClock,
  createCustomerDisplayRealtimeChannel,
  publishCustomerDisplayRealtimeMessage,
  shouldApplyCustomerDisplayRealtimeMessage,
  shouldIgnoreCloudAfterLocalHandoff,
  shouldIgnoreServerSessionAfterRealtime,
  type CustomerDisplayRealtimeMessage,
} from '../lib/customer-display-realtime-channel'

const snapshot: CustomerDisplayRealtimeMessage = {
  type: 'CART_SNAPSHOT',
  storeCode: 'STORE-A',
  desktopEpoch: 'epoch-a',
  sentAt: '2026-07-13T01:00:01.000Z',
  sequence: 2,
  items: [{
    productId: 'p1',
    name: 'Iced Coffee',
    spec: null,
    imageUrl: null,
    price: 2.5,
    qty: 2,
    lineAmount: 5,
  }],
  totalAmount: 5,
  itemCount: 2,
  currencyCode: 'USD',
  status: 'DRAFT',
  paymentMethod: null,
  paymentStatus: null,
}

let published: unknown = null
const fakeChannel = {
  postMessage(message: unknown) {
    published = message
  },
} as BroadcastChannel

assert.equal(publishCustomerDisplayRealtimeMessage(fakeChannel, snapshot), true)
assert.deepEqual(published, snapshot, 'cashier should publish the complete cart snapshot')

const guard = buildCustomerDisplayRealtimeGuard(snapshot, Date.parse('2026-07-13T01:00:01.100Z'))
assert.equal(shouldApplyCustomerDisplayRealtimeMessage(guard, { ...snapshot, storeCode: 'STORE-B', sequence: 3 }, 'STORE-A'), false)
assert.equal(shouldApplyCustomerDisplayRealtimeMessage(guard, { ...snapshot, sequence: 1 }, 'STORE-A'), false)
assert.equal(shouldApplyCustomerDisplayRealtimeMessage(guard, { ...snapshot, sequence: 2, sentAt: '2026-07-13T01:00:00.000Z' }, 'STORE-A'), false)
assert.equal(shouldApplyCustomerDisplayRealtimeMessage(guard, { ...snapshot, sequence: 3 }, 'STORE-A'), true)
assert.equal(
  shouldApplyCustomerDisplayRealtimeMessage(guard, {
    ...snapshot,
    desktopEpoch: 'epoch-b',
    sequence: 1,
    sentAt: '2026-07-13T01:00:02.000Z',
  }, 'STORE-A'),
  true,
  'customer display should accept a new Desktop page epoch even when sequence restarts',
)
const epochGuard = buildCustomerDisplayRealtimeGuard({
  ...snapshot,
  desktopEpoch: 'epoch-b',
  sequence: 1,
  sentAt: '2026-07-13T01:00:02.000Z',
})
assert.equal(
  shouldApplyCustomerDisplayRealtimeMessage(epochGuard, {
    ...snapshot,
    desktopEpoch: undefined,
    sequence: 9,
    sentAt: '2026-07-13T01:00:03.000Z',
  }, 'STORE-A'),
  false,
  'direct untagged BroadcastChannel copies must not overwrite the active Desktop epoch',
)

const currentSession = {
  status: 'DRAFT',
  items: snapshot.items,
  totalAmount: 5,
  itemCount: 2,
  updatedAt: snapshot.sentAt,
}

assert.equal(
  shouldIgnoreServerSessionAfterRealtime(currentSession, null, guard, Date.parse('2026-07-13T01:00:02.000Z')),
  true,
  'null session should not clear a recent non-empty realtime cart',
)
assert.equal(
  shouldIgnoreServerSessionAfterRealtime(currentSession, {
    status: 'DRAFT',
    items: [],
    totalAmount: 0,
    itemCount: 0,
    updatedAt: '2026-07-13T01:00:00.000Z',
  }, guard, Date.parse('2026-07-13T01:00:02.000Z')),
  true,
  'old DRAFT should not clear a recent non-empty realtime cart',
)
assert.equal(
  shouldIgnoreServerSessionAfterRealtime(currentSession, {
    status: 'AWAITING_PAYMENT',
    items: snapshot.items,
    totalAmount: 5,
    itemCount: 2,
    updatedAt: '2026-07-13T01:00:03.000Z',
  }, guard, Date.parse('2026-07-13T01:00:04.000Z')),
  false,
  'newer server fallback should still recover and update the display',
)

const clearMessage: CustomerDisplayRealtimeMessage = {
  ...snapshot,
  type: 'CLEAR',
  sequence: 4,
  sentAt: '2026-07-13T01:00:04.000Z',
  items: [],
  totalAmount: 0,
  itemCount: 0,
  status: 'DRAFT',
}
const clearGuard = buildCustomerDisplayRealtimeGuard(clearMessage, Date.parse('2026-07-13T01:00:04.100Z'))
assert.equal(
  shouldIgnoreServerSessionAfterRealtime(null, currentSession, clearGuard, Date.parse('2026-07-13T01:00:05.000Z')),
  true,
  'explicit CLEAR should not be immediately overwritten by an older active DRAFT poll',
)

assert.equal(createCustomerDisplayRealtimeChannel(), null, 'BroadcastChannel fallback should be inert without a browser window')

const paidLocal = { ...snapshot, status: 'COMPLETED' as const, paymentStatus: 'PAID' as const }
const paidAt = Date.parse(paidLocal.sentAt)
const staleCloud = { status: 'AWAITING_PAYMENT', updatedAt: new Date(paidAt - 1).toISOString() }
const lateMirror = { status: 'DRAFT', updatedAt: new Date(paidAt + 300).toISOString() }
const nextOrder = { status: 'DRAFT', updatedAt: new Date(paidAt + 6000).toISOString() }
assert.equal(shouldIgnoreCloudAfterLocalHandoff(paidLocal, staleCloud, paidAt + 10_000), true)
assert.equal(shouldIgnoreCloudAfterLocalHandoff(paidLocal, lateMirror, paidAt + 10_000), true)
assert.equal(shouldIgnoreCloudAfterLocalHandoff(paidLocal, null, paidAt + 2500), true)
assert.equal(shouldIgnoreCloudAfterLocalHandoff(paidLocal, nextOrder, paidAt + 2500), true)
assert.equal(shouldIgnoreCloudAfterLocalHandoff(paidLocal, nextOrder, paidAt + 6500), false)
assert.equal(shouldIgnoreCloudAfterLocalHandoff(null, staleCloud, paidAt + 6500), false)

// Server and computer clocks differ: only a row's age at the time of the request can be compared.
for (const deviceAheadMs of [0, 300_000, -300_000]) {
  const serverNow = paidAt - deviceAheadMs + 10_000
  const row = (ageMs: number) => ({ status: 'DRAFT', updatedAt: new Date(serverNow - ageMs).toISOString() })
  const restated = (ageMs: number) => cloudSessionOnDeviceClock(row(ageMs), new Date(serverNow).toISOString(), paidAt + 10_000)
  assert.equal(restated(0)?.updatedAt, new Date(paidAt + 10_000).toISOString())
  assert.equal(shouldIgnoreCloudAfterLocalHandoff(snapshot, restated(9_000), paidAt + 10_000), false, 'a row written after the local cart replaces it')
  assert.equal(shouldIgnoreCloudAfterLocalHandoff(snapshot, restated(11_000), paidAt + 10_000), true, 'a row written before the local cart does not')
}
assert.equal(cloudSessionOnDeviceClock(null, snapshot.sentAt, paidAt), null)
assert.deepEqual(cloudSessionOnDeviceClock(staleCloud, 'unreadable', paidAt), staleCloud, 'without a server time the row stays as it is')

console.log('customer display realtime channel tests passed')
