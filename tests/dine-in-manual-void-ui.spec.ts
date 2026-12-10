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
      createRoot(document.getElementById('root')).render(<DineInPage/>);
    `, resolveDir: process.cwd(), loader: 'tsx' },
    plugins: [{ name: 'synthetic-navigation', setup(builder) {
      builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'synthetic' }))
      builder.onLoad({ filter: /.*/, namespace: 'synthetic' }, () => ({ contents: 'const router={push(){},replace(){}};export const useRouter=()=>router;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);' }))
    } }],
    platform: 'browser', jsx: 'automatic', bundle: true, write: false,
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
