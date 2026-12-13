import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { build } from 'esbuild'

const origin = 'http://127.0.0.1:55473'
let bundle = ''
test.use({ baseURL: origin, extraHTTPHeaders: {} })

test.beforeAll(async () => {
  const result = await build({
    stdin: { contents: `
      import {createRoot} from 'react-dom/client';
      import DineInPage from './app/desktop/dine-in/page';
      import DisplayPage from './app/desktop/display/page';
      createRoot(document.getElementById('root')).render(location.pathname === '/display-fixture' ? <DisplayPage/> : <DineInPage/>);
    `, resolveDir: process.cwd(), loader: 'tsx' },
    plugins: [{ name: 'synthetic-navigation', setup(builder) {
      builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'synthetic' }))
      builder.onLoad({ filter: /.*/, namespace: 'synthetic' }, () => ({ contents: 'const router={push(){},replace(){}};export const useRouter=()=>router;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);' }))
    } }],
    platform: 'browser', jsx: 'automatic', bundle: true, write: false,
    define: { 'process.env.NEXT_PUBLIC_PUBLIC_SITE_URL': JSON.stringify(origin),
      'process.env.PUBLIC_SITE_URL': 'undefined', 'process.env.NEXT_PUBLIC_APP_URL': 'undefined' },
  })
  bundle = result.outputFiles[0].text
})

test('an account confirms one historical void and can reopen the audit without print controls', async ({ page }) => {
  const endedAt = '2026-12-06T18:00:00.000Z'
  const billNo = 'S-TEST-0001'
  const mealId = 'meal-a'
  const batchId = 'void-six'
  const target = { mealId, billNo, tableName: 'Fixture table', state: 'CLOSED', endedAt, voidNoticeSeqs: [6], voidNoticeBatchIds: { 6: batchId } }
  const other = { ...target, mealId: 'meal-b', billNo: 'S-TEST-0002', tableName: 'Other table', voidNoticeBatchIds: { 6: 'other-six' } }
  const line = { saleRecordId: 'line-a', name: 'Fixture dish', quantity: 1, unitPrice: '4.00', lineAmount: '4.00', status: 'CANCELLED', kitchen: true }
  const notice = { required: true, status: 'UNKNOWN', reportedOutcome: 'AUTHORITY_REJECTED', canRenotify: true }
  let handled = false
  const writes: { path: string; body: unknown }[] = []
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/harness.js') return route.fulfill({ contentType: 'text/javascript', body: bundle })
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<html><body><div id="root"></div><script src="/harness.js"></script></body></html>' })
    if (url.pathname === '/api/dine-in/eligibility') return route.fulfill({ json: {
      eligible: true, reasons: [], recoveryAvailable: true, hasActiveMeals: true, role: 'STAFF', operatorSource: 'ACCOUNT',
      store: { code: 'FIXTURE', name: 'Fixture store', currencyCode: 'USD', printKitchenTicket: true },
    } })
    if (url.pathname === '/api/dine-in/tables') return route.fulfill({ json: {
      tables: [], recoverable: { items: handled ? [other] : [target, other], hasMore: false, nextCursor: null },
    } })
    if (url.pathname === '/api/dine-in/sessions/' + mealId + '/void-notice-resolution') {
      writes.push({ path: url.pathname, body: route.request().postDataJSON() })
      handled = true
      return route.fulfill({ json: { batchId, seq: 6 } })
    }
    if (url.pathname === '/api/dine-in/sessions' && url.searchParams.get('billNo') === billNo) {
      return route.fulfill({ json: { mealId } })
    }
    if (url.pathname === '/api/dine-in/sessions/' + mealId) return route.fulfill({ json: { meal: {
      mealId, billNo, state: 'CLOSED', version: 1, table: { name: 'Fixture table' }, guestCount: 2, openedAt: endedAt, endedAt,
      batches: [
        { id: 'order-one', kind: 'ORDER', seq: 1, createdAt: endedAt, refSeq: null, lines: [line], notice },
        { id: batchId, kind: 'VOID', seq: 6, createdAt: endedAt, refSeq: null, lines: [line], notice,
          ...(handled ? { manualVoidResolution: { resolvedAt: endedAt, operatorName: 'Fixture clerk' } } : {}) },
      ],
      noSendEvidence: { orderSeqs: [], voidSeqs: [6] }, pendingNoticeSeqs: [],
      payment: { billNo, amount: '12.00', paymentMethod: 'KHQR', receiptPrint: {} },
      externalPaymentStatus: null,
    } } })
    return route.abort()
  })
  await page.goto('/?storeCode=FIXTURE')
  const batchRow = page.locator('[data-recoverable-meals]').getByText('Fixture table', { exact: true }).locator('..')
  await expect(batchRow.getByRole('button', { name: '查看', exact: true })).toBeVisible()
  await batchRow.getByRole('button', { name: /已人工处理/ }).click()
  let dialog = page.getByRole('dialog', { name: '已人工处理' })
  await expect(dialog).toContainText(billNo)
  await dialog.getByRole('button', { name: '取消', exact: true }).click()
  expect(writes).toHaveLength(0)

  await batchRow.getByRole('button', { name: /已人工处理/ }).click()
  await dialog.getByRole('button', { name: '已人工处理', exact: true }).click()
  await expect(batchRow).toHaveCount(0)
  await expect(page.getByText('Other table', { exact: true })).toBeVisible()
  expect(writes).toEqual([{ path: '/api/dine-in/sessions/meal-a/void-notice-resolution', body: { batchId, confirmed: true } }])

  await page.reload()
  await expect(page.getByText('Other table', { exact: true })).toBeVisible()
  await expect(batchRow).toHaveCount(0)
  await page.getByRole('button', { name: '查找历史账单' }).click()
  dialog = page.getByRole('dialog', { name: '查找历史账单' })
  await dialog.getByLabel('账单号').fill(billNo)
  await dialog.getByRole('button', { name: '查找', exact: true }).click()
  await expect(page.locator('[data-manual-void-resolution]')).toContainText('Fixture clerk')
  await expect(page.getByText('未知，请向厨房当面核对').last()).toBeVisible()
  await expect(page.locator('[data-void-notice-pending]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /补发|补打|打印/ })).toHaveCount(0)
  expect(writes).toHaveLength(1)
})

test('FOOD checkout edits the offer and returns only after the operator confirms no collection', async ({ page }) => {
  const openedAt = '2026-12-06T18:00:00.000Z'
  const mealId = 'meal-current'
  const billNo = 'S-TEST-OPEN'
  const table = { id: 'table-current', name: 'Checkout fixture', areaKind: 'HALL', isActive: true, sortOrder: 0 }
  let version = 2
  let locked = false
  let method: 'CASH' | 'KHQR' = 'CASH'
  let holderProof: string | null = null
  let due = 1200
  let externalPaymentStatus: string | null = null
  let offer: { mode: 'AMOUNT'; value: string; grossCents: number; discountCents: number; dueCents: number } | null = null
  const actions: { mode: string; confirmedNoCollection?: boolean; offer?: { mode: 'AMOUNT'; value: string } | null }[] = []
  const meal = () => ({
    mealId, billNo, table, state: 'OPEN', version, guestCount: 2, openedAt,
    batches: [], pendingNoticeSeqs: [], unpaidAmount: (due / 100).toFixed(2), unpaidLineCount: 1,
    noSendEvidence: { orderSeqs: [], voidSeqs: [] }, externalPaymentStatus, payment: null,
    settlement: { quote: { grossCents: 1200, dueCents: due, discountCents: 1200 - due }, offer, locked,
      method: locked ? method : null, attemptRef: locked ? 'original-checkout-ref' : null, holderProof },
  })
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<html><body><div id="root"></div><script src="/harness.js"></script></body></html>' })
    if (url.pathname === '/harness.js') return route.fulfill({ contentType: 'text/javascript', body: bundle })
    if (url.pathname === '/api/dine-in/eligibility') return route.fulfill({ json: {
      eligible: true, reasons: [], recoveryAvailable: true, hasActiveMeals: true, role: 'OWNER', operatorSource: 'ACCOUNT',
      store: { code: 'FIXTURE', name: 'Fixture store', currencyCode: 'USD', printKitchenTicket: false },
    } })
    if (url.pathname === '/api/dine-in/tables') return route.fulfill({ json: {
      tables: [{ ...table, meal: { mealId, billNo, state: 'OPEN', openedAt, guestCount: 2, batchCount: 1, pendingNoticeCount: 0, unpaidAmount: '12.00' } }],
      recoverable: { items: [], hasMore: false, nextCursor: null },
    } })
    if (url.pathname === '/api/dine-in/sessions/' + mealId) return route.fulfill({ json: { meal: meal() } })
    if (url.pathname === '/api/dine-in/sessions/' + mealId + '/settle') {
      const body = route.request().postDataJSON()
      actions.push(body)
      expect(body.checkoutHandle).toMatch(/^[0-9a-f-]{36}$/)
      expect(body.expectedVersion).toBe(version)
      version += 1
      if (body.mode === 'PREPARE') {
        locked = true
        holderProof = createHash('sha256').update(JSON.stringify(body.checkoutHandle)).digest('hex')
      }
      if (body.mode === 'OFFER') {
        due = body.offer ? 1150 : 1200
        offer = body.offer ? { ...body.offer, grossCents: 1200, dueCents: due, discountCents: 1200 - due } : null
      }
      if (body.mode === 'METHOD') method = body.paymentMethod
      if (body.mode === 'RELEASE') locked = false
      return route.fulfill({ json: { meal: meal() } })
    }
    return route.abort()
  })
  await page.goto('/?storeCode=FIXTURE')
  await page.getByRole('button', { name: /Checkout fixture/ }).click()
  await page.getByRole('button', { name: '结账', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: '结账' })
  await dialog.getByRole('button', { name: '优惠', exact: true }).click()
  await dialog.getByRole('button', { name: '指定金额', exact: true }).click()
  await dialog.getByLabel('优惠后应收').fill('11.50')
  await dialog.getByRole('button', { name: '确认未收款 · 确认优惠', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '修改优惠', exact: true })).toBeVisible()
  await expect(dialog).toContainText('11.50')
  const switchMethod = dialog.getByRole('button', { name: '确认未收款 · KHQR', exact: true })
  await expect(switchMethod).toHaveText('确认未收款 · KHQR')
  await switchMethod.click()
  await expect(dialog.getByText(/请顾客扫码付款/)).toBeVisible()
  expect(actions.at(-1)?.confirmedNoCollection).toBe(true)
  const tender = dialog.getByRole('button', { name: /确认已收到/ })
  await expect(tender).toBeVisible()
  await page.context().setOffline(true)
  await expect(tender).toHaveCount(0)
  await page.context().setOffline(false)
  await expect(tender).toHaveCount(0)
  externalPaymentStatus = 'PENDING'
  await dialog.getByRole('button', { name: '再次确认', exact: true }).click()
  await expect(dialog.getByRole('button', { name: '再次确认', exact: true })).toBeVisible()
  await expect(dialog.getByRole('button', { name: '确认未收款，返回账单', exact: true })).toHaveCount(0)
  externalPaymentStatus = null
  await dialog.getByRole('button', { name: '再次确认', exact: true }).click()
  await dialog.getByRole('button', { name: '确认未收款，返回账单', exact: true }).click()
  await expect(dialog).toHaveCount(0)
  expect(actions.map(action => action.mode)).toEqual(['PREPARE', 'OFFER', 'METHOD', 'RELEASE'])
  expect(actions.at(-1)?.confirmedNoCollection).toBe(true)
  await expect(page.getByText(/11\.50/)).toBeVisible()
})

test('a dining display pairs the current amount with a neutral instruction and expires without a reachable server', async ({ page }) => {
  let offline = false
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/display-fixture') return route.fulfill({ contentType: 'text/html',
      body: '<html><body><div id="root"></div><script src="/harness.js"></script></body></html>' })
    if (url.pathname === '/harness.js') return route.fulfill({ contentType: 'text/javascript', body: bundle })
    if (url.pathname !== '/api/pos/session/current' || offline) return route.abort()
    const now = Date.now()
    return route.fulfill({ json: {
      storeCode: 'FIXTURE', storeName: 'Fixture store', storeKhqrImageUrl: 'data:image/png;base64,iVBORw0KGgo=',
      storeKhqrVersion: 'one', serverNow: new Date(now).toISOString(), displayProducts: [],
      session: { diningBillNo: 'bill-original', diningVersion: 3, status: 'AWAITING_PAYMENT',
        displayStatus: 'AWAITING_PAYMENT', totalAmount: 8.12, itemCount: 1, paymentMethod: null, paymentStatus: null,
        updatedAt: new Date(now - 598_500).toISOString(), orderNo: 'bill-original',
        items: [{ productId: 'dish', name: 'Fixture dish', spec: null, price: 8.12, lineAmount: 8.12, qty: 1 }],
      },
    } })
  })
  await page.goto('/display-fixture?storeCode=FIXTURE')
  await expect(page.getByText('请向收银员核对账单。', { exact: true })).toBeVisible()
  await expect(page.getByText('Fixture dish', { exact: true })).toBeVisible()
  await expect(page.getByAltText('KHQR')).toHaveCount(0)
  offline = true
  await expect(page.getByText('Fixture dish', { exact: true })).toHaveCount(0)
  await expect(page.getByAltText('KHQR')).toHaveCount(0)
})
