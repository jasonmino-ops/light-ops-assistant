import { test, expect, type Page, type Route } from '@playwright/test'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'

// Actual cashier + report + reminder components, synthetic HTTP and Desktop bridge only.
// No production requests, transactions, hardware output or FIELD claim.
const origin = 'http://127.0.0.1:55473'
const browserModules = new Map<string, string>()
test.use({ baseURL: origin, extraHTTPHeaders: {} })
test.beforeAll(async () => {
  const out = mkdtempSync(join(tmpdir(), 'cashier-regression-'))
  const built = await build({ absWorkingDir: process.cwd(), nodePaths: [resolve('node_modules')],
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import React from 'react'; import {createRoot} from 'react-dom/client';
      import Cashier from './app/cashier/page';
      import DiningProductPicker from './app/desktop/dine-in/components/DiningProductPicker';
      import { diningText } from './lib/dine-in/i18n';
      const root = createRoot(document.getElementById('root'));
      if (location.pathname === '/dining-name-fixture') {
        window.diningSelections = [];
        const product = { barcode: 'fixture-barcode', name: '原商品主名称', nameZh: '中文展示名称',
          sellPrice: 36, categoryId: null, imageUrl: null, spec: null };
        function Fixture() {
          const [currentProduct, setProduct] = React.useState(product);
          window.refreshDiningCatalog = sellPrice => setProduct({ ...product, sellPrice });
          const [cart, setCart] = React.useState([{ id: 'existing-line', barcode: product.barcode, quantity: 2, displayName: '原有菜品快照' }]);
          return <DiningProductPicker t={diningText('zh')}
          meal={{ table: { name: 'Fixture table' }, guestCount: 1, unpaidAmount: 0 }}
          products={[currentProduct]} categories={[]} currencyCode="USD"
          cart={cart}
          frozen={false} submitting={false} canSubmit={true} canOverridePrice={location.search !== '?staff'}
          onChange={(...values) => window.diningSelections.push(values)}
          onEdit={(id, edits) => setCart(cart => cart.map(line => line.id === id ? { ...line, ...edits } : line))}
          onSubmit={() => {}} onBack={() => {}}/>;
        }
        root.render(<Fixture/>);
      } else {
        root.render(<Cashier/>);
      }` },
    plugins: [{ name: 'synthetic-navigation', setup(b) {
      b.onResolve({ filter: /^@\/app\/desktop\/dine-in\/page$/ }, () => ({ path: 'tablet-notice', namespace: 'notice-fixture' }))
      b.onLoad({ filter: /.*/, namespace: 'notice-fixture' }, () => ({ resolveDir: process.cwd(), loader: 'tsx', contents: `
        import DiningPage from './app/desktop/dine-in/page';
        export default function Notice() {
          if (window.tabletNoticeRenderFault) throw new Error('SYNTHETIC_TABLET_NOTICE_RENDER_FAILURE');
          return <DiningPage/>;
        }` }))
      b.onResolve({ filter: /^@\/app\/desktop\/pos\/TabletPendingReminder$/ }, () => ({ path: 'tablet-badge', namespace: 'badge-fixture' }))
      b.onLoad({ filter: /.*/, namespace: 'badge-fixture' }, () => ({ resolveDir: process.cwd(), loader: 'tsx', contents: `
        import Reminder from './app/desktop/pos/TabletPendingReminder';
        export default function Badge(props) {
          if (window.tabletReminderRenderFault) throw new Error('SYNTHETIC_TABLET_BADGE_RENDER_FAILURE');
          return <Reminder {...props}/>;
        }` }))
      b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'synthetic' }))
      b.onLoad({ filter: /.*/, namespace: 'synthetic' }, () => ({ contents: `const router={push(){},replace(){},refresh(){}};export const useRouter=()=>router;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);` }))
    } }], bundle: true, splitting: true, format: 'esm', platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
    outdir: out, entryNames: 'harness', chunkNames: 'chunks/[name]-[hash]', write: false, logLevel: 'silent' })
  for (const file of built.outputFiles) browserModules.set('/' + relative(out, file.path).replaceAll('\\', '/'), file.text)
})

type Scenario = { food?: boolean; enabled?: boolean; work?: number; eligible?: boolean; recovery?: boolean; denied?: boolean; eligibilityFailure?: boolean; summaryFailure?: boolean; paginate?: boolean; catalog?: (route: Route, url: URL) => Promise<void> } & {
  noticeSummary?: () => { revision: string; oldestReceivedAt: string | null }
  noticeChunk?: (route: Route) => Promise<void>
  noticeRenderFault?: boolean
}
async function open(page: Page, scenario: Scenario = {}) {
  page.on('pageerror', error => { throw error })
  let summaryReads = 0, recordsReads = 0
  const writes: string[] = []
  const start = new Date(Date.now() - 3600000).toISOString()
  await page.addInitScript(({ start, noticeRenderFault }) => {
    localStorage.setItem('cashier:shiftStart:SYNTHETIC', start)
    localStorage.setItem('cashier:shiftOperator:SYNTHETIC', 'Test operator')
    localStorage.setItem('cashier:posDeviceToken:SYNTHETIC', 'synthetic-test-token')
    ;(window as any).tabletNoticeRenderFault = noticeRenderFault
    ;(window as any).printCalls = []
    ;(window as any).eshopDesktopRuntime = { isDesktop: true, windowRole: 'employee' }
    ;(window as any).eshopDesktopShiftReport = { print: async (payload: unknown) => {
      ;(window as any).printCalls.push(payload); return 'PRINTED'
    } }
  }, { start, noticeRenderFault: scenario.noticeRenderFault ?? false })
  await page.route('**/*', async r => {
    const u = new URL(r.request().url())
    if (u.origin !== origin) return r.abort()
    if (scenario.noticeChunk && u.pathname.startsWith('/chunks/tablet-notice-')) return scenario.noticeChunk(r)
    const module = browserModules.get(u.pathname)
    if (module) return r.fulfill({ contentType: 'text/javascript', body: module })
    if (!u.pathname.startsWith('/api/')) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body style="margin:0"><div id="root"></div><script type="module" src="/harness.js"></script></body></html>' })
    if (r.request().method() !== 'GET') writes.push(u.pathname)
    if (u.pathname === '/api/cashier/access') return r.fulfill({ json: { ok: true } })
    if (u.pathname === '/api/cashier/store' && scenario.catalog) return scenario.catalog(r, u)
    if (u.pathname === '/api/cashier/store') return r.fulfill({ json: {
      tenantId: 'tenant', storeId: 'store', storeCode: 'SYNTHETIC', storeName: 'Synthetic retail', currencyCode: 'USD',
      products: [{ id: 'product', name: 'Test item', barcode: '12345', sku: 'SKU', sellPrice: '10', status: 'ACTIVE', categoryId: 'cat0', updatedAt: start }],
      categories: Array.from({ length: 80 }, (_, i) => ({ id: `cat${i}`, name: `Category ${i}`, parentId: null, sortOrder: i })),
    } })
    if (u.pathname === '/api/dine-in/eligibility' && scenario.eligibilityFailure) return r.fulfill({ status: 503, json: {} })
    if (u.pathname === '/api/dine-in/eligibility') return r.fulfill({ json: {
      eligible: scenario.food && scenario.eligible !== false, reasons: scenario.food ? [] : ['BUSINESS_TYPE_NOT_FOOD'],
      recoveryAvailable: true, hasActiveMeals: scenario.recovery ?? false, store: { code: 'SYNTHETIC', currencyCode: 'USD' },
    } })
    if (u.pathname === '/api/tablet-staff/submissions') {
      summaryReads++
      if (scenario.summaryFailure) return r.abort('failed')
      return r.fulfill({ json: { protocol: 1, outcome: 'OK', data: {
        tabletOrderingEnabled: scenario.enabled ?? false, configured: !!scenario.enabled,
        pendingCount: scenario.work ?? 0, overdueCount: 0, noticeUnsentCount: 0, noticeAttentionCount: 0,
        revision: 'test', csrfToken: 'test', operatorContext: 'test', serverNow: new Date().toISOString(), oldestReceivedAt: null,
        ...scenario.noticeSummary?.(),
      } } })
    }
    if (u.pathname === '/api/records') {
      recordsReads++
      if (scenario.denied) return r.fulfill({ status: 403, json: { error: 'POS_DEVICE_UNAUTHORIZED' } })
      const record = (id: string, amount: string, method: string, orderNo: string, extra = {}) => ({
        id, recordNo: id, orderNo, lineAmount: amount, paymentMethod: method, source: 'SALE_RECORD', saleType: 'SALE',
        status: 'COMPLETED', paymentStatus: 'PAID', createdAt: new Date(Date.now() - 1000).toISOString(), ...extra,
      })
      const items = [record('1', '12.50', 'CASH', 'A'), record('2', '2.50', 'CASH', 'A'),
        record('3', '20.00', 'KHQR', 'B'), record('4', '3.00', 'OTHER', 'C'),
        record('old', '999', 'CASH', 'OLD', { createdAt: new Date(Date.parse(start) - 1000).toISOString() }),
        record('hold', '888', 'CASH', 'HOLD', { source: 'CUSTOMER_ORDER' })]
      const page = Number(u.searchParams.get('page') ?? 1)
      return r.fulfill({ json: { total: 6, items: scenario.paginate ? items.slice((page - 1) * 3, page * 3) : items } })
    }
    if (u.pathname === '/api/cashier/orders') return r.fulfill({ json: { orders: [] } })
    if (u.pathname === '/api/cashier/pending-orders') return r.fulfill({ json: { orders: [] } })
    return r.fulfill({ json: { items: [], orders: [], enabled: false } })
  })
  await page.goto('/desktop/pos?mode=pos&storeCode=SYNTHETIC&lang=zh')
  await expect(page.getByRole('button', { name: '查看交班报表', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Category 79' })).toHaveCount(1)
  return { summaryReads: () => summaryReads, recordsReads: () => recordsReads, writes }
}

for (const viewport of [{ width: 1024, height: 600 }, { width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`80 categories: shift visible, statistics and Desktop print handoff ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const state = await open(page)
    const button = page.getByRole('button', { name: '查看交班报表', exact: true })
    await page.getByRole('button', { name: 'Category 79' }).scrollIntoViewIfNeeded()
    const box = await button.boundingBox()
    expect(box!.y).toBeGreaterThanOrEqual(0)
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height)
    await button.click()
    await expect(page.getByText('$38.00', { exact: true }).first()).toBeVisible()
    await page.getByRole('button', { name: '打印交班单', exact: true }).click()
    await expect.poll(() => page.evaluate(() => (window as any).printCalls.length)).toBe(1)
    const payload = await page.evaluate(() => (window as any).printCalls[0])
    expect(payload.hero.value).toBe('$38.00')
    expect(payload.rows.some((r: any) => r.value.includes('$15.00'))).toBe(true)
    expect(payload.rows.some((r: any) => r.value.includes('$20.00'))).toBe(true)
    expect(payload.rows.some((r: any) => r.value.includes('$3.00'))).toBe(true)
    expect(payload.rows.some((r: any) => r.label.includes('单数') && r.value.includes('3'))).toBe(true)
    expect(payload.storeCode).toBe('SYNTHETIC')
    expect(state.recordsReads()).toBe(1)
    expect(state.summaryReads()).toBe(0)
    expect(state.writes).toEqual([])
    await page.screenshot({ path: test.info().outputPath('shift-report.png') })
  })
}
for (const scenario of [
  { name: 'retail', food: false, reads: 0 },
  { name: 'food disabled', food: true, enabled: false, reads: 1 },
  { name: 'food enabled', food: true, enabled: true, work: 2, reads: 3 },
  { name: 'disabled food with pending recovery', food: true, enabled: false, work: 1, recovery: true, reads: 3 },
  { name: 'food not admitted', food: true, enabled: true, eligible: false, reads: 1 },
  { name: 'not admitted food with pending recovery', food: true, enabled: false, eligible: false, work: 1, recovery: false, reads: 3 },
]) test(`${scenario.name}: reminder and request isolation`, async ({ page }) => {
  await page.clock.install()
  const state = await open(page, scenario)
  await page.clock.runFor(16000)
  if (scenario.reads > 1) expect(state.summaryReads()).toBeGreaterThanOrEqual(scenario.reads)
  else expect(state.summaryReads()).toBe(scenario.reads)
  await expect(page.getByText(/平板点餐 ·/)).toHaveCount((scenario.work ?? 0) > 0 ? 1 : 0)
})

test('known auxiliary barcode keeps the base transaction name despite a localized catalog label', async ({ page }) => {
  const identities = { tenantId: 'tenant', storeId: 'store', storeCode: 'SYNTHETIC' }
  const category = (id: string, name: string) => ({ id, name, parentId: null })
  const categories = [category('cat0', 'Fixture'), category('cat79', 'Category 79')]
  const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
  const categoryDigest = sha256(categories.map(c => JSON.stringify([c.id, c.name, c.parentId])).join('\n'))
  const barcode = '6934502301867'
  const product = { id: 'product', name: 'Test item', nameZh: '已更新的中文商品名', barcode: '12345', spec: null, imageUrl: null,
    sellPrice: 2, status: 'ACTIVE', categoryId: 'cat0', updatedAt: '2026-01-01T00:00:00.000Z',
    mainUnitName: null, auxEnabled: true, auxBarcode: barcode, auxUnitName: 'case', auxSellPrice: 17, auxConversionFactor: 24 }
  const incoming = { ...product, id: 'incoming', name: 'New shipment', nameZh: null, barcode: 'NEW00001', auxEnabled: false, sellPrice: 23 }
  const invalidUnit = { ...incoming, auxEnabled: true, auxBarcode: 'AUX00001', auxConversionFactor: 0 }
  let weakNetwork = false
  let updated = false
  let lookups = 0
  const routeState = await open(page, { catalog(route, url) {
    if (url.searchParams.has('lookup')) {
      lookups++
      return weakNetwork ? route.fulfill({ status: 503, json: {} })
        : route.fulfill({ json: { storeCode: identities.storeCode,
          products: [url.searchParams.get('lookup') === invalidUnit.auxBarcode ? invalidUnit : incoming] } })
    }
    if (url.searchParams.get('catalog') === 'revision') return weakNetwork
      ? route.fulfill({ status: 503, json: {} })
      : route.fulfill({ json: { ...identities, version: (updated ? 'b' : 'a').repeat(64), categoryDigest } })
    const products = updated ? [incoming, { ...product, auxSellPrice: 19 }] : [product]
    return route.fulfill({ json: { ...identities, products, categories, nextCursor: null,
      proof: { totalCount: products.length, digest: sha256(products.map(p => JSON.stringify([p.id, p.updatedAt])).sort().join('\n')), verifiedAt: Date.now() } } })
  } })
  const failedProbe = page.waitForResponse(res => res.url().includes('catalog=revision') && res.status() === 503)
  weakNetwork = true
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await failedProbe
  expect(await page.evaluate(() => navigator.onLine)).toBe(true)
  const scanner = page.getByRole('textbox', { name: 'Scanner input' })
  await expect(page.getByText(product.nameZh, { exact: true })).toBeVisible()
  await scanner.pressSequentially(barcode)
  await expect(page.getByText(product.name, { exact: true })).toBeVisible()
  await expect(page.getByText('$17.00', { exact: true }).first()).toBeVisible()
  expect(lookups).toBe(0)
  weakNetwork = false
  await scanner.pressSequentially(incoming.barcode)
  await expect(page.getByText('商品目录更新暂时失败，恢复后请重扫')).toBeVisible()
  expect(lookups).toBe(1)
  await expect(page.getByText(incoming.name, { exact: true })).toHaveCount(0)
  updated = true
  await expect(page.getByText(incoming.name, { exact: true })).toHaveCount(1)
  await expect(page.getByText('$17.00', { exact: true }).first()).toBeVisible()
  await scanner.pressSequentially(invalidUnit.auxBarcode)
  await expect(page.getByText('该辅单位信息不完整，暂不能销售')).toBeVisible()
  expect(lookups).toBe(2)
  expect(routeState.writes.filter(path => path !== '/api/cashier/display-session')).toEqual([])
})

test('dining product picker displays and searches the localized name without changing the order draft', async ({ page }) => {
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const module = browserModules.get(url.pathname)
    if (module) return route.fulfill({ body: module, contentType: 'text/javascript' })
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div><script type="module" src="/harness.js"></script>' })
  })
  await page.goto('/dining-name-fixture')
  const product = page.getByRole('button', { name: /中文展示名称/ })
  await expect(product).toContainText('$36.00')
  const search = page.getByRole('textbox')
  await search.fill('中文展示')
  await expect(product).toBeVisible()
  await search.fill('原商品主名称')
  await expect(product).toBeVisible()
  await product.click()
  expect(await page.evaluate(() => (window as any).diningSelections)).toEqual([['fixture-barcode', 1]])
  await expect(page.getByRole('button', { name: '原有菜品快照' })).toBeVisible()
})

test('records authorization failure never prints or changes the shift', async ({ page }) => {
  await open(page, { denied: true })
  const before = await page.evaluate(() => localStorage.getItem('cashier:shiftStart:SYNTHETIC'))
  await page.getByRole('button', { name: '查看交班报表', exact: true }).click()
  await expect(page.getByRole('button', { name: '打印交班单', exact: true })).toBeDisabled()
  expect(await page.evaluate(() => (window as any).printCalls)).toEqual([])
  expect(await page.evaluate(() => localStorage.getItem('cashier:shiftStart:SYNTHETIC'))).toBe(before)
})

test('policy changes stop idle polling; failed explicit refresh retries and recovers pending work', async ({ page }) => {
  await page.clock.install()
  const scenario: Scenario = { food: true, enabled: true }
  const state = await open(page, scenario)
  await expect.poll(state.summaryReads).toBeGreaterThanOrEqual(1)
  scenario.enabled = false
  await page.clock.runFor(5000)
  const paused = state.summaryReads()
  await page.clock.runFor(60000)
  expect(state.summaryReads()).toBe(paused)
  scenario.summaryFailure = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await expect.poll(state.summaryReads).toBeGreaterThan(paused)
  scenario.summaryFailure = false
  scenario.work = 1
  await page.clock.runFor(10000)
  await expect(page.getByText('平板点餐 · 1', { exact: true })).toBeVisible()
  scenario.work = 0
  await page.clock.runFor(5000)
  await expect(page.getByText(/平板点餐 ·/)).toHaveCount(0)
  const drained = state.summaryReads()
  await page.clock.runFor(60000)
  expect(state.summaryReads()).toBe(drained)
})

test('transient eligibility recheck preserves pending reminder and sound state', async ({ page }) => {
  const scenario: Scenario = { food: true, enabled: true, work: 1 }
  await open(page, scenario)
  await page.getByText('平板点餐 · 1', { exact: true }).click()
  await page.getByRole('button', { name: '启用提示音', exact: true }).click()
  await expect(page.getByRole('button', { name: '提示音已启用', exact: true })).toBeDisabled()
  scenario.eligibilityFailure = true
  const failedRead = page.waitForResponse(r => r.url().includes('/api/dine-in/eligibility') && r.status() === 503)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await failedRead
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => resolve())))
  await expect(page.getByText('平板点餐 · 1', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '提示音已启用', exact: true })).toBeDisabled()
})

test('paginated records retain shift totals; UNKNOWN print never falls back or resets the shift', async ({ page }) => {
  const state = await open(page, { paginate: true })
  await page.evaluate(() => {
    ;(window as any).eshopDesktopShiftReport.print = async (payload: unknown) => { (window as any).printCalls.push(payload); return 'UNKNOWN' }
    ;(window as any).fallbackPrintCalls = 0
    window.print = () => { (window as any).fallbackPrintCalls++ }
  })
  const before = await page.evaluate(() => localStorage.getItem('cashier:shiftStart:SYNTHETIC'))
  await page.getByRole('button', { name: '查看交班报表', exact: true }).click()
  await expect(page.getByText('$38.00', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: '打印交班单', exact: true }).click()
  await expect.poll(() => page.evaluate(() => (window as any).printCalls.length)).toBe(1)
  expect(state.recordsReads()).toBe(2)
  expect(await page.evaluate(() => (window as any).fallbackPrintCalls)).toBe(0)
  expect(await page.evaluate(() => localStorage.getItem('cashier:shiftStart:SYNTHETIC'))).toBe(before)
})

test('unknown eligibility during focus does not suppress later work for an admitted enabled store', async ({ page }) => {
  await page.clock.install()
  const scenario: Scenario = { food: true, enabled: true, work: 0 }
  const state = await open(page, scenario)
  await expect.poll(state.summaryReads).toBeGreaterThanOrEqual(1)
  scenario.eligibilityFailure = true
  const before = state.summaryReads()
  const failedRead = page.waitForResponse(r => r.url().includes('/api/dine-in/eligibility') && r.status() === 503)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await failedRead
  await expect.poll(state.summaryReads).toBeGreaterThan(before)
  await page.clock.runFor(100)
  await expect(page.getByText(/平板点餐 ·/)).toHaveCount(0)
  scenario.work = 1
  await page.clock.runFor(10000)
  await expect(page.getByText('平板点餐 · 1', { exact: true })).toBeVisible()
})

test('dining cart: current price, cancel, confirmation, and staff rename reuse the existing dialog', async ({ page }) => {
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const module = browserModules.get(url.pathname)
    if (module) return route.fulfill({ body: module, contentType: 'text/javascript' })
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div><script type="module" src="/harness.js"></script>' })
  })
  await page.goto('/dining-name-fixture')
  await page.getByRole('button', { name: '原有菜品快照' }).click()
  const dialog = page.getByRole('dialog')
  const name = dialog.getByRole('textbox', { name: '菜品名称' })
  const price = dialog.getByRole('textbox', { name: '临时改单价' })
  await expect(price).toHaveValue('36.00')
  await price.fill('24.50')
  await dialog.getByRole('button', { name: '取消' }).click()
  await page.getByRole('button', { name: '原有菜品快照' }).click()
  await expect(price).toHaveValue('36.00')
  await page.evaluate(() => (window as any).refreshDiningCatalog(40))
  await name.fill('仅改名')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('complementary').getByText('$80.00', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '仅改名' }).click()
  await expect(price).toHaveValue('40.00')
  await price.fill('-1')
  await expect(dialog.getByRole('button', { name: '保存' })).toBeDisabled()
  await price.fill('24.50')
  await name.fill('临时改名菜品')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('button', { name: '临时改名菜品' })).toBeVisible()
  await expect(page.getByRole('complementary').getByText('$24.50', { exact: true })).toBeVisible()
  await expect(page.getByText('小计 $49.00', { exact: true })).toBeVisible()
  await expect(page.getByRole('complementary').getByText('$49.00', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: /中文展示名称/ })).toContainText('$40.00')
  await page.getByRole('button', { name: '临时改名菜品' }).click()
  await expect(price).toHaveValue('24.50')

  await page.goto('/dining-name-fixture?staff')
  await page.getByRole('button', { name: '原有菜品快照' }).click()
  await expect(price).toHaveCount(0)
  await name.fill('店员改名')
  await dialog.getByRole('button', { name: '保存' }).click()
  await expect(page.getByRole('button', { name: '店员改名' })).toBeVisible()
})


for (const failure of ['render', 'load', 'timeout', 'cancel'] as const) {
  test(`tablet popup ${failure} preserves the cashier, scanner and pending recovery`, async ({ page }) => {
    await page.clock.install()
    let revision = 0, noticeImports = 0
    let rejectDelayedChunk!: () => void
    const delayedChunk = new Promise<void>(resolve => { rejectDelayedChunk = resolve })
    const state = await open(page, {
      food: true, enabled: true, work: 1,
      noticeSummary: () => ({ revision: String(revision), oldestReceivedAt: revision ? new Date(Date.now() - 1000).toISOString() : null }),
      noticeRenderFault: failure === 'render',
      noticeChunk: failure === 'render' ? undefined : async route => {
        noticeImports++
        if (failure !== 'load') await delayedChunk
        await route.abort('failed')
      },
    })
    const scanner = page.getByRole('textbox', { name: 'Scanner input' })
    await expect(scanner).toBeFocused()
    await scanner.evaluate(element => element.setAttribute('data-b4-original', 'true'))
    const receipt = { id: 'b4-original', target: 'synthetic-request', scope: 'SYNTHETIC', phase: 'UNKNOWN' }
    async function readRecovery(value?: typeof receipt) {
      return page.evaluate(({ value, key }) => new Promise<unknown>((resolve, reject) => {
        const request = indexedDB.open('eshop-tablet-staff-v1', 1)
        request.onupgradeneeded = () => request.result.createObjectStore('intent', { keyPath: 'id' })
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const db = request.result
          const transaction = db.transaction('intent', value ? 'readwrite' : 'readonly')
          const intents = transaction.objectStore('intent')
          const operation = value ? intents.put(value) : intents.get(key)
          transaction.oncomplete = () => { resolve(operation.result); db.close() }
          transaction.onerror = () => { reject(transaction.error); db.close() }
        }
      }), { value, key: receipt.id })
    }
    if (failure === 'render') await readRecovery(receipt)

    try {
      revision = 1
      const reminder = page.getByRole('group', { name: '平板点餐' })
      await reminder.getByText('平板点餐 · 1', { exact: true }).click()
      await reminder.getByRole('button', { name: '刷新', exact: true }).click()
      const loading = page.getByRole('dialog', { name: '正在加载平板待确认区' })
      if (failure === 'cancel' || failure === 'timeout') {
        await expect(loading).toBeVisible()
        if (failure === 'cancel') await loading.getByRole('button', { name: '关闭' }).click()
        else await page.clock.runFor(5000)
        rejectDelayedChunk()
      }
      if (failure !== 'cancel') await expect(page.getByText(/平板提醒暂时无法弹出/)).toBeVisible()
      await expect(loading).toHaveCount(0)
      await expect(page.getByRole('button', { name: '查看交班报表', exact: true })).toBeVisible()
      await expect(scanner).toHaveAttribute('data-b4-original', 'true')
      await expect(scanner).toBeFocused()
      if (failure === 'render') await expect.poll(() => readRecovery()).toEqual(receipt)
      expect(state.writes).toEqual([])
      expect(await page.evaluate(() => (window as any).printCalls)).toEqual([])

      revision = 2
      await page.clock.runFor(16000)
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await expect(scanner).toBeFocused()
      if (failure !== 'render') expect(noticeImports).toBe(1)
      const manualEntry = reminder.getByRole('button', { name: '打开待确认区' })
      if (!await manualEntry.isVisible()) await reminder.getByText('平板点餐 · 1', { exact: true }).click()
      await expect(manualEntry).toBeVisible()
    } finally {
      rejectDelayedChunk()
    }
  })
}

test('new or failed tablet reminders leave an open cash payment and its focus intact', async ({ page }) => {
  await page.clock.install()
  let pending = false, noticeImports = 0
  const state = await open(page, {
    food: true, enabled: true, work: 1,
    noticeSummary: () => ({ revision: pending ? 'new-request' : 'no-auto-open',
      oldestReceivedAt: pending ? new Date(Date.now() - 1000).toISOString() : null }),
    noticeChunk: async route => { noticeImports++; await route.abort('failed') },
  })
  await page.getByText('Test item', { exact: true }).click()
  await page.getByRole('button', { name: '✓ 确认本单', exact: true }).click()
  await page.getByRole('button', { name: '确认本单，选择收款方式' }).click()
  await page.getByRole('button', { name: /现金收款 CASH/ }).click()
  const amount = page.getByRole('textbox', { name: '实收现金 (USD)', exact: true })
  await amount.fill('12')
  const reads = state.summaryReads()
  pending = true
  await page.clock.runFor(16000)
  await expect.poll(() => state.summaryReads()).toBeGreaterThan(reads)
  await expect(amount).toBeFocused()
  await expect(amount).toHaveValue('12')
  expect(noticeImports).toBe(0)

  await page.evaluate(() => { (window as any).tabletReminderRenderFault = true })
  await amount.fill('13')
  await expect(page.getByText(/平板提醒暂时无法弹出/)).toBeVisible()
  await expect(page.getByRole('button', { name: '打开待确认区' })).toBeVisible()
  await expect(amount).toHaveValue('13')
  await expect(amount).toBeFocused()
  expect(state.writes.filter(path => path !== '/api/cashier/display-session')).toEqual([])
})
