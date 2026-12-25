import { expect, test, type Page } from '@playwright/test'
import { build } from 'esbuild'

// ES-DINE-IN-TABLE-TRANSFER-01: the Desktop dine-in page moves an open meal to a free table.
// Synthetic page and synthetic server only; no database, printer or payment is involved.
const origin = 'http://127.0.0.1:55474'
let bundle = ''
test.use({ baseURL: origin, extraHTTPHeaders: {} })

test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import {createRoot} from 'react-dom/client';
      import DineInPage from './app/desktop/dine-in/page';
      createRoot(document.getElementById('root')).render(<DineInPage/>);
    `, resolveDir: process.cwd(), loader: 'tsx' },
    plugins: [{ name: 'synthetic-navigation', setup(builder) {
      builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'synthetic' }))
      builder.onLoad({ filter: /.*/, namespace: 'synthetic' }, () => ({ contents: 'const router={push(){},replace(){}};export const useRouter=()=>router;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);' }))
    } }],
    platform: 'browser', jsx: 'automatic', bundle: true, write: false, outdir: 'harness-output',
    define: { 'process.env.NEXT_PUBLIC_PUBLIC_SITE_URL': JSON.stringify(origin),
      'process.env.PUBLIC_SITE_URL': 'undefined', 'process.env.NEXT_PUBLIC_APP_URL': 'undefined' },
  })
  const css = result.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? ''
  const js = result.outputFiles.find(file => file.path.endsWith('.js'))!.text
  bundle = `document.head.append(Object.assign(document.createElement('style'), {textContent: ${JSON.stringify(css)}}));\n${js}`
})

type Area = 'HALL' | 'ROOM'
type Table = { id: string; name: string; areaKind: Area; isActive: boolean; sortOrder: number }
type NoticeStatus = 'NOT_REQUIRED' | 'SENT' | 'UNKNOWN'
type Transfer = { toTableId: string; expectedVersion: number; requestKey: string; kitchenAcknowledged?: boolean }

const openedAt = '2026-12-25T11:00:00.000Z'
const mealId = 'meal-transfer'
const billNo = 'S-20261225-MAIN-0042'

function server(page: Page) {
  const tables: Table[] = [
    { id: 'hall-a01', name: 'A01', areaKind: 'HALL', isActive: true, sortOrder: 1 },
    { id: 'hall-a02', name: 'A02', areaKind: 'HALL', isActive: true, sortOrder: 2 },
    { id: 'hall-a03', name: 'A03', areaKind: 'HALL', isActive: true, sortOrder: 3 },
    { id: 'hall-a04', name: 'A04', areaKind: 'HALL', isActive: false, sortOrder: 4 },
    { id: 'room-v01', name: '牡丹厅', areaKind: 'ROOM', isActive: true, sortOrder: 5 },
  ]
  const state = {
    tableId: 'hall-a01', version: 3, locked: false, notice: 'NOT_REQUIRED' as NoticeStatus,
    // Another meal sits at A03; refuseNext makes the server refuse one transfer with that code.
    occupied: new Set(['hall-a03']), refuseNext: null as string | null, dropNext: false,
    writes: [] as Transfer[], committed: new Map<string, { from: Table; to: Table; sent: number[] }>(),
  }
  const table = (id: string) => tables.find((entry) => entry.id === id)!
  const ref = (entry: Table) => ({ tableId: entry.id, tableName: entry.name, areaKind: entry.areaKind })
  const meal = () => ({
    mealId, billNo, table: table(state.tableId), state: 'OPEN', version: state.version, guestCount: 4, openedAt,
    batches: [{ id: 'batch-one', seq: 1, kind: 'ORDER', createdAt: openedAt, refSeq: null,
      notice: { status: state.notice, required: state.notice !== 'NOT_REQUIRED' },
      lines: [{ saleRecordId: 'line-one', name: '锅包肉', quantity: 1, unitPrice: '12.00', lineAmount: '12.00', status: 'PENDING_PAYMENT', kitchen: true }] }],
    pendingNoticeSeqs: [], unpaidAmount: '12.00', unpaidLineCount: 1,
    noSendEvidence: { orderSeqs: [], voidSeqs: [] }, externalPaymentStatus: null, payment: null,
    settlement: { quote: { grossCents: 1200, dueCents: 1200, discountCents: 0 }, offer: null, locked: state.locked,
      method: state.locked ? 'CASH' : null, attemptRef: state.locked ? 'other-device' : null, holderProof: null },
  })
  const tableRows = () => tables.map((entry) => ({
    ...entry,
    meal: entry.id === state.tableId
      ? { mealId, billNo, state: 'OPEN', openedAt, guestCount: 4, batchCount: 1, pendingNoticeCount: 0, unpaidAmount: '12.00' }
      : state.occupied.has(entry.id)
        ? { mealId: 'meal-other', billNo: 'S-OTHER', state: 'OPEN', openedAt, guestCount: 2, batchCount: 0, pendingNoticeCount: 0, unpaidAmount: '0.00' }
        : null,
  }))

  const ready = page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<html><body><div id="root"></div><script src="/harness.js"></script></body></html>' })
    if (url.pathname === '/harness.js') return route.fulfill({ contentType: 'text/javascript', body: bundle })
    if (url.pathname === '/api/dine-in/eligibility') return route.fulfill({ json: {
      eligible: true, reasons: [], recoveryAvailable: true, hasActiveMeals: true, role: 'STAFF', operatorSource: 'ACCOUNT',
      store: { code: 'FIXTURE', name: 'Fixture store', currencyCode: 'USD', printKitchenTicket: false },
    } })
    if (url.pathname === '/api/dine-in/tables') return route.fulfill({ json: { tables: tableRows(), recoverable: { items: [], hasMore: false, nextCursor: null } } })
    if (url.pathname === `/api/dine-in/sessions/${mealId}`) return route.fulfill({ json: { meal: meal() } })
    if (url.pathname === `/api/dine-in/sessions/${mealId}/transfer`) {
      const body = route.request().postDataJSON() as Transfer
      state.writes.push(body)
      const earlier = state.committed.get(body.requestKey)
      if (earlier) return route.fulfill({ json: { replayed: true, from: ref(earlier.from), to: ref(earlier.to), sentNoticeSeqs: earlier.sent, meal: meal() } })
      if (state.refuseNext) {
        const error = state.refuseNext
        state.refuseNext = null
        return route.fulfill({ status: 409, json: { error } })
      }
      if (state.locked) return route.fulfill({ status: 409, json: { error: 'CHECKOUT_LOCKED' } })
      if (body.expectedVersion !== state.version) return route.fulfill({ status: 409, json: { error: 'BILL_CHANGED' } })
      if (state.notice === 'UNKNOWN' && !body.kitchenAcknowledged) return route.fulfill({ status: 409, json: { error: 'TRANSFER_KITCHEN_CONFIRM_REQUIRED' } })
      const from = table(state.tableId), to = table(body.toTableId)
      const sent = state.notice === 'SENT' ? [1] : []
      state.tableId = to.id
      state.version += 1
      state.committed.set(body.requestKey, { from, to, sent })
      // The commit happened, but the response is lost on the way back.
      if (state.dropNext) { state.dropNext = false; return route.abort('connectionreset') }
      return route.fulfill({ json: { replayed: false, from: ref(from), to: ref(to), sentNoticeSeqs: sent, meal: meal() } })
    }
    return route.abort()
  })
  return { state, ready }
}

const dialogOf = (page: Page) => page.getByRole('dialog', { name: '转台' })

test('moves hall to hall, hall to room and room to hall; a lost response is retried with the same request', async ({ page }) => {
  const { state, ready } = server(page)
  await ready
  await page.goto('/?storeCode=FIXTURE')
  await page.getByRole('button', { name: /A01/ }).first().click()
  await expect(page.getByText('锅包肉')).toBeVisible()

  // The dialog offers free active tables only, grouped by area; cancelling writes nothing.
  await page.getByRole('button', { name: '转台', exact: true }).click()
  let dialog = dialogOf(page)
  await expect(dialog).toContainText('原桌 · 大厅')
  await expect(dialog.getByRole('button', { name: 'A02', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '牡丹厅', exact: true })).toBeVisible()
  for (const name of ['A01', 'A03', 'A04']) await expect(dialog.getByRole('button', { name, exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('button', { name: '确认转台' })).toBeDisabled()
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  expect(state.writes).toHaveLength(0)

  // Hall → hall.
  await page.getByRole('button', { name: '转台', exact: true }).click()
  dialog = dialogOf(page)
  await dialog.getByRole('button', { name: 'A02', exact: true }).click()
  await expect(dialog.getByRole('button', { name: 'A02', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await dialog.getByRole('button', { name: '确认转台' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('已从“A01”转到“A02”。')).toBeVisible()
  expect(state.writes.at(-1)).toMatchObject({ toTableId: 'hall-a02', expectedVersion: 3 })
  expect(state.writes.at(-1)).not.toHaveProperty('kitchenAcknowledged')

  // Hall → room. The server commits but the response is lost: the operator retries the same request.
  state.dropNext = true
  await page.getByRole('button', { name: '转台', exact: true }).click()
  dialog = dialogOf(page)
  await expect(dialog).toContainText('A02')
  await dialog.getByRole('button', { name: '牡丹厅', exact: true }).click()
  await expect(dialog).toContainText('转到 · 包厢')
  await dialog.getByRole('button', { name: '确认转台' }).click()
  await expect(dialog.getByText('网络异常，结果未知。可以用同一请求重试，不会重复提交。')).toBeVisible()
  await expect(dialog.getByRole('button', { name: '牡丹厅', exact: true })).toBeDisabled()
  await dialog.getByRole('button', { name: '重试（同一请求）' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('已从“A02”转到“牡丹厅”。')).toBeVisible()
  const [lost, retried] = state.writes.slice(-2)
  expect(retried).toEqual(lost)
  expect(state.committed.size).toBe(2)

  // Room → hall after a kitchen ticket was sent: the dialog and the result both say to tell the kitchen.
  state.notice = 'SENT'
  await page.reload()
  await page.getByRole('button', { name: /牡丹厅/ }).first().click()
  await page.getByRole('button', { name: '转台', exact: true }).click()
  dialog = dialogOf(page)
  await expect(dialog).toContainText('原桌 · 包厢')
  await expect(dialog).toContainText('已有 1 张厨房单按原桌“牡丹厅”出单')
  await dialog.getByRole('button', { name: 'A01', exact: true }).click()
  await dialog.getByRole('button', { name: '确认转台' }).click()
  await expect(page.getByText('已从“牡丹厅”转到“A01”。 已出的厨房单仍印原桌名“牡丹厅”，请提醒传菜按新桌“A01”上菜。')).toBeVisible()
  expect(state.tableId).toBe('hall-a01')
  expect(new Set(state.writes.map((write) => write.requestKey)).size).toBe(3)
})

test('an unknown kitchen ticket needs the acknowledgement; occupied and checkout-locked refusals change nothing', async ({ page }) => {
  const { state, ready } = server(page)
  state.notice = 'UNKNOWN'
  await ready
  await page.goto('/?storeCode=FIXTURE')
  await page.getByRole('button', { name: /A01/ }).first().click()

  // Another device opened A02 after the list was read: the server refuses, the meal stays at A01.
  state.refuseNext = 'TABLE_OCCUPIED'
  await page.getByRole('button', { name: '转台', exact: true }).click()
  let dialog = dialogOf(page)
  await expect(dialog).toContainText('有 1 张厨房单无法确认是否已送到打印机（单号 1）')
  await dialog.getByRole('button', { name: 'A02', exact: true }).click()
  const confirm = dialog.getByRole('button', { name: '确认转台' })
  await expect(confirm).toBeDisabled()
  await dialog.getByRole('checkbox').check()
  await expect(dialog).toContainText('我已通知后厨和传菜：这桌客人改到“A02”。')
  await confirm.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.getByText('这张桌已经开桌了。')).toBeVisible()
  expect(state.tableId).toBe('hall-a01')
  expect(state.writes.at(-1)).toMatchObject({ toTableId: 'hall-a02', kitchenAcknowledged: true })

  // A fresh attempt is a fresh request; the acknowledgement starts unticked again.
  state.occupied.add('hall-a02')
  await page.getByRole('button', { name: '转台', exact: true }).click()
  dialog = dialogOf(page)
  await expect(dialog.getByRole('button', { name: 'A02', exact: true })).toHaveCount(0)
  await expect(dialog.getByRole('checkbox')).not.toBeChecked()
  await dialog.getByRole('button', { name: '牡丹厅', exact: true }).click()
  await dialog.getByRole('checkbox').check()

  // Checkout started on another device while the dialog was open.
  state.locked = true
  await dialog.getByRole('button', { name: '确认转台' }).click()
  await expect(page.getByText('账单正在结算，请核实原付款。')).toBeVisible()
  expect(state.tableId).toBe('hall-a01')
  expect(state.writes.at(-1)!.requestKey).not.toBe(state.writes.at(-2)!.requestKey)

  // Once the refreshed bill shows the lock, the transfer button is unavailable.
  await expect(page.getByRole('button', { name: '转台', exact: true })).toBeDisabled()
  expect(state.committed.size).toBe(0)
})
