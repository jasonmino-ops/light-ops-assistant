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

type Scenario = { food?: boolean; enabled?: boolean; work?: number; eligible?: boolean; recovery?: boolean; denied?: boolean; eligibilityFailure?: boolean; summaryFailure?: boolean; paginate?: boolean; catalog?: (route: Route, url: URL) => Promise<void>; business?: (route: Route, url: URL) => Promise<void> | undefined } & {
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
    const handled = scenario.business?.(r, u)
    if (handled) return handled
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

async function injectBrokenCustomerDisplay(page: Page) {
  await page.addInitScript(() => {
    const evidence = { display: [] as Record<string, unknown>[], print: [] as Record<string, unknown>[], faults: [] as string[] }
    const state = window as unknown as Record<string, unknown>
    state.displayFailureEvidence = evidence
    Object.defineProperty(window, 'eshopEmployeeCustomerDisplay', {
      get() {
        return {
          watchConfigWarning() {
            evidence.faults.push('warning')
            throw new Error('synthetic configuration UI unavailable')
          },
          publish(snapshot: Record<string, unknown>) {
            evidence.display.push(snapshot)
            if (snapshot.status === 'COMPLETED') {
              evidence.faults.push('committed-projection')
              throw new Error('synthetic customer IPC failure after settlement')
            }
          },
        }
      },
    })
    state.eshopV3Printing = {
      submit: async (intent: Record<string, unknown>) => {
        evidence.print.push(intent)
        return { admission: 'DURABLY_ACCEPTED' }
      },
    }
  })
}

function readDisplayFailureEvidence(page: Page) {
  return page.evaluate(() => (window as unknown as { displayFailureEvidence: {
    display: { status: string; paymentStatus: string; totalAmount: number }[]
    faults: string[]
    print: { orderNo: string; role: string }[]
  } }).displayFailureEvidence)
}

async function enterFixtureCheckout(page: Page) {
  await page.getByRole('textbox', { name: 'Scanner input' }).pressSequentially('12345')
  await page.getByRole('button', { name: '✓ 确认本单' }).click()
  await page.getByRole('button', { name: '确认本单，选择收款方式', exact: true }).click()
}

test('only a locally opened external order enters the customer display and payment waits for the H5 result', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.addInitScript(() => {
    const evidence: unknown[] = []
    Object.assign(window, {
      h5DisplayEvidence: evidence,
      eshopEmployeeCustomerDisplay: { publish: (snapshot: unknown) => evidence.push(snapshot), watchConfigWarning: () => () => {} },
    })
  })
  const id = 'external-order'
  const order = { id, orderNo: 'H5-TRANSFER-41', storeCode: 'SYNTHETIC', status: 'CONFIRMED', paymentStatus: 'UNPAID',
    paymentMethod: null, totalAmount: 7.5, tableNo: null, remark: null, createdAt: new Date().toISOString(),
    items: [{ productId: 'item', name: 'Ordered tea', spec: null, quantity: 2, price: 3.75, lineAmount: 7.5 }] }
  let settled = false
  let submitted = false
  let unblock!: () => void
  const confirmation = new Promise<void>(resolve => { unblock = resolve })
  const state = await open(page, {
    business(route, url) {
      if (url.pathname === '/api/customer-orders') {
        if (!url.searchParams.has('id')) return route.fulfill({ json: [order] })
        return route.fulfill({ json: settled ? { ...order, status: 'COMPLETED', paymentStatus: 'PAID', paymentMethod: 'CASH' } : order })
      }
      if (url.pathname === `/api/customer-orders/${id}`) {
        if (route.request().postDataJSON()?.paymentMethod === 'CASH') {
          submitted = true
          return confirmation.then(() => {
            settled = true
            return route.fulfill({ json: { id, businessStatus: 'SUCCEEDED', paymentStatus: 'PAID' } })
          })
        }
        return route.fulfill({ json: { id, businessStatus: 'SUCCEEDED' } })
      }
    },
  })
  const projections = () => page.evaluate(() => (window as unknown as { h5DisplayEvidence: {
    status: string; paymentStatus: string | null; totalAmount: number; localDisplay?: { orderNo: string }
  }[] }).h5DisplayEvidence.filter(snapshot => snapshot.localDisplay?.orderNo === 'H5-TRANSFER-41'))
  const take = page.getByTestId('desktop-h5-fulfillment')
  await expect(take).toBeEnabled()
  expect(await projections()).toEqual([])
  await take.click()
  await expect.poll(projections).toMatchObject([{ status: 'DRAFT', paymentStatus: null, totalAmount: 7.5 }])
  await page.getByRole('button', { name: '完成订单并收款 CASH／手工KHQR', exact: true }).click()
  await page.getByRole('button', { name: /sale\.paymentCash\s/ }).click()
  // The cashier's original settlement result is still held by the fixture.
  await expect.poll(() => submitted).toBe(true)
  expect((await projections()).some(snapshot => snapshot.paymentStatus === 'PAID')).toBe(false)
  unblock()
  await expect.poll(async () => (await projections()).at(-1)).toMatchObject({
    status: 'COMPLETED', paymentStatus: 'PAID', totalAmount: 7.5,
  })
  expect(state.writes.filter(path => path !== '/api/cashier/display-session')).toEqual([
    `/api/customer-orders/${id}`, `/api/customer-orders/${id}`,
  ])
})

test('a phone hold is projected only during local checkout and after its authoritative read', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.addInitScript(() => {
    const evidence: unknown[] = []
    Object.assign(window, {
      deferredDisplayEvidence: evidence,
      eshopEmployeeCustomerDisplay: { publish: (snapshot: unknown) => evidence.push(snapshot), watchConfigWarning: () => () => {} },
    })
  })
  const held = { orderNo: 'PHONE-HOLD-1', createdAt: new Date().toISOString(), totalAmount: 6, itemCount: 1,
    items: [{ productId: 'blue', barcode: '98765', name: 'Blue tea', spec: null, unitPrice: 6, quantity: 1, lineAmount: 6 }] }
  let paid = false
  let submitted = false
  let finish!: () => void
  const result = new Promise<void>(resolve => { finish = resolve })
  const state = await open(page, {
    business(route, url) {
      if (url.pathname === '/api/cashier/pending-orders') return route.fulfill({ json: [held] })
      if (url.pathname === '/api/cloud-deferred-sales') {
        if (route.request().method() === 'POST') {
          submitted = true
          return result.then(() => { paid = true; return route.fulfill({ json: { status: 'PAID' } }) })
        }
        return route.fulfill({ json: { ...held, state: paid ? 'PAID' : 'UNPAID', currencyCode: 'USD', currencyReview: false,
          paymentMethod: paid ? 'CASH' : null, paymentIntentId: null, print: { state: 'PRINTED', jobId: 'fixture-print' } } })
      }
    },
  })
  const snapshots = () => page.evaluate(() => (window as unknown as { deferredDisplayEvidence: {
    status: string; paymentStatus: string | null; totalAmount: number; localDisplay?: { orderNo: string }
  }[] }).deferredDisplayEvidence.filter(snapshot => snapshot.localDisplay?.orderNo === 'PHONE-HOLD-1'))
  const openHold = page.getByRole('button', { name: '查看明细', exact: true })
  await expect(openHold).toBeEnabled()
  expect(await snapshots()).toEqual([])
  await openHold.click()
  await expect.poll(snapshots).toMatchObject([{ status: 'DRAFT', paymentStatus: null, totalAmount: 6 }])
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'sale.paymentCash', exact: true }).click()
  await expect.poll(() => submitted).toBe(true)
  expect((await snapshots()).some(snapshot => snapshot.paymentStatus === 'PAID')).toBe(false)
  finish()
  await expect.poll(async () => (await snapshots()).at(-1)).toMatchObject({
    status: 'COMPLETED', paymentStatus: 'PAID', totalAmount: 6,
  })
  expect(state.writes.filter(path => path !== '/api/cashier/display-session')).toEqual(['/api/cloud-deferred-sales'])
})

test('customer display failure does not interrupt committed KHQR sale or its existing V3 print handoff', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await injectBrokenCustomerDisplay(page)
  let unblock!: () => void
  const approval = new Promise<void>(resolve => { unblock = resolve })
  const submitted: unknown[] = []
  const mirrors: unknown[] = []
  await open(page, {
    business(route, url) {
      if (url.pathname === '/api/cashier/sales') {
        submitted.push(route.request().postDataJSON())
        return approval.then(() => route.fulfill({ status: 201, json: {
          orderNo: 'DISPLAY-INJECTION-1', totalAmount: 10, createdAt: new Date().toISOString(),
        } }))
      }
      if (url.pathname === '/api/cashier/display-session') {
        mirrors.push(route.request().postDataJSON())
        return route.abort('failed')
      }
    },
  })
  await enterFixtureCheckout(page)
  const khqr = page.getByRole('button', { name: /KHQR/ }).filter({ hasNotText: '确认' }).first()
  await khqr.click()
  const confirm = page.getByRole('button', { name: '确认 KHQR 已收款，完成销售', exact: true })
  await expect(confirm).toBeEnabled()
  await confirm.click()
  await expect.poll(() => submitted.length).toBe(1)
  const before = await readDisplayFailureEvidence(page)
  expect(before.display.some(snapshot => snapshot.paymentStatus === 'PENDING')).toBe(true)
  expect(before.display.some(snapshot => snapshot.paymentStatus === 'PAID' || snapshot.status === 'COMPLETED')).toBe(false)
  expect(before.print).toHaveLength(0)
  unblock()

  await expect(page.getByText('单号：DISPLAY-INJECTION-1', { exact: true })).toBeVisible()
  await expect(page.getByText('打印任务已安全接收，可继续收银', { exact: true })).toBeVisible()
  const after = await readDisplayFailureEvidence(page)
  expect(after.faults).toEqual(['warning', 'committed-projection'])
  expect(after.print.map(print => [print.orderNo, print.role])).toEqual([['DISPLAY-INJECTION-1', 'FRONT']])
  expect(after.display.filter(snapshot => snapshot.status === 'COMPLETED')).toMatchObject([{ paymentStatus: 'PAID', totalAmount: 10 }])
  expect(submitted).toEqual([{
    storeCode: 'SYNTHETIC', items: [{ barcode: '12345', quantity: 1 }],
    paymentMethod: 'KHQR', displayedCurrency: 'USD', manualPaymentConfirmed: true,
  }])
  expect(mirrors.filter(body => (body as { status?: string }).status === 'COMPLETED')).toHaveLength(1)
  await expect(page.getByText('提交失败，请重试', { exact: true })).toHaveCount(0)
})

const offlineIdentities = { tenantId: 'tenant', storeId: 'store', storeCode: 'SYNTHETIC' }
// A catalog the cashier can prove complete and therefore keep selling from while offline.
function offlineCatalog(route: Route, url: URL) {
  const categories = [{ id: 'cat79', name: 'Category 79', parentId: null }]
  const product = { id: 'product', name: 'Test item', barcode: '12345', sellPrice: 10, status: 'ACTIVE', spec: null, imageUrl: null,
    categoryId: 'cat79', updatedAt: '2026-01-01T00:00:00.000Z' }
  const digest = (values: unknown[]) => createHash('sha256').update(JSON.stringify(values)).digest('hex')
  if (url.searchParams.get('catalog') === 'revision') return route.fulfill({ json: { ...offlineIdentities,
    version: 'a'.repeat(64), categoryDigest: digest(['cat79', 'Category 79', null]) } })
  return route.fulfill({ json: { ...offlineIdentities, products: [product], categories, nextCursor: null,
    proof: { totalCount: 1, digest: digest([product.id, product.updatedAt]), verifiedAt: Date.now() } } })
}

function setOnline(page: Page, online: boolean) {
  return page.evaluate(online => {
    Object.defineProperty(navigator, 'onLine', { get: () => online, configurable: true })
    window.dispatchEvent(new Event(online ? 'online' : 'offline'))
  }, online)
}

test('customer display failure preserves a single durable offline cash sale', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  await injectBrokenCustomerDisplay(page)
  const state = await open(page, { catalog: offlineCatalog })
  await setOnline(page, false)
  await expect(page.getByText(/离线收银模式：仅支持 CASH/)).toBeVisible()
  await enterFixtureCheckout(page)
  await page.getByRole('button', { name: /现金收款 CASH/ }).click()
  await page.getByRole('textbox', { name: '实收现金 (USD)', exact: true }).fill('10')
  await page.getByRole('button', { name: '确认现金已收款，完成销售', exact: true }).click()
  await expect(page.getByText('离线订单已保存，网络恢复后请同步', { exact: true })).toBeVisible()
  const orders = await page.evaluate(() => new Promise<unknown[]>((resolve, reject) => {
    const open = indexedDB.open('light_ops_cashier_offline')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const request = db.transaction('cashier_offline_orders').objectStore('cashier_offline_orders').getAll()
      request.onerror = () => { db.close(); reject(request.error) }
      request.onsuccess = () => { db.close(); resolve(request.result) }
    }
  }))
  expect(orders).toHaveLength(1)
  expect(orders[0]).toMatchObject({ ...offlineIdentities, paymentStatus: 'PAID_OFFLINE', syncStatus: 'PENDING',
    totalAmount: 10, paymentMethod: 'CASH', items: [{ productId: 'product', quantity: 1, lineTotal: 10 }] })
  const after = await readDisplayFailureEvidence(page)
  expect(after.faults).toEqual(['warning', 'committed-projection'])
  expect(after.display.filter(snapshot => snapshot.status === 'COMPLETED')).toMatchObject([{ paymentStatus: 'PAID', totalAmount: 10 }])
  expect(after.print).toHaveLength(0)
  expect(state.writes.filter(path => path !== '/api/cashier/display-session')).toEqual([])
})

// M2-0A WP-B dormancy: without window.eshopEmployeeCustomerDisplay the browser cashier keeps
// main's BroadcastChannel contract and re-runs its publication only on main's inputs.
async function recordBrowserDisplayChannel(page: Page) {
  await page.addInitScript(() => {
    const seen: Record<string, unknown>[] = []
    Object.assign(window, { browserDisplayEvidence: seen })
    new BroadcastChannel('light-ops:customer-display:realtime:v1').onmessage = event => { seen.push(event.data) }
  })
  return () => page.evaluate(() => (window as unknown as { browserDisplayEvidence: Record<string, unknown>[] }).browserDisplayEvidence)
}

test('without the Desktop bridge the browser display publication keeps the main message contract', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const messages = await recordBrowserDisplayChannel(page)
  await open(page)
  expect(await page.evaluate(() => 'eshopEmployeeCustomerDisplay' in window)).toBe(false)
  await page.getByRole('textbox', { name: 'Scanner input' }).pressSequentially('12345')
  await expect.poll(async () => (await messages()).at(-1)).toMatchObject({
    type: 'CART_SNAPSHOT', storeCode: 'SYNTHETIC', totalAmount: 10, itemCount: 1, status: 'DRAFT', paymentMethod: null,
  })
  for (const message of await messages()) {
    expect(Object.keys(message).sort()).toEqual(['currencyCode', 'itemCount', 'items', 'paymentMethod', 'paymentStatus',
      'sentAt', 'sequence', 'status', 'storeCode', 'totalAmount', 'type'])
  }
  const published = (await messages()).length
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { get: () => false, configurable: true })
    window.dispatchEvent(new Event('offline'))
  })
  const offline = page.getByText('当前无商品缓存，无法离线收银。', { exact: true })
  await expect(offline).toBeVisible()
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'onLine', { get: () => true, configurable: true })
    window.dispatchEvent(new Event('online'))
  })
  await expect(offline).toHaveCount(0)
  await page.waitForTimeout(500)
  expect((await messages()).length).toBe(published)
})

test('without the Desktop bridge opening an external order does not re-run the browser display publication', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const messages = await recordBrowserDisplayChannel(page)
  const id = 'external-order'
  const order = { id, orderNo: 'H5-DORMANT-1', storeCode: 'SYNTHETIC', status: 'CONFIRMED', paymentStatus: 'UNPAID',
    paymentMethod: null, totalAmount: 7.5, tableNo: null, remark: null, createdAt: new Date().toISOString(),
    items: [{ productId: 'item', name: 'Ordered tea', spec: null, quantity: 2, price: 3.75, lineAmount: 7.5 }] }
  await open(page, {
    business(route, url) {
      if (url.pathname === '/api/customer-orders') return route.fulfill({ json: url.searchParams.has('id') ? order : [order] })
      if (url.pathname === `/api/customer-orders/${id}`) return route.fulfill({ json: { id, businessStatus: 'SUCCEEDED' } })
    },
  })
  const take = page.getByTestId('desktop-h5-fulfillment')
  await expect(take).toBeEnabled()
  await page.waitForTimeout(500)
  const published = (await messages()).length
  await take.click()
  await expect(page.getByRole('button', { name: '完成订单并收款 CASH／手工KHQR', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  expect((await messages()).length).toBe(published)
})

// The customer display page alone, on a controlled clock with a synthetic session route.
const displayTime = Date.parse('2026-12-23T03:00:00.000Z')
let displayScript: Promise<string> | undefined
function displayBundle() {
  return displayScript ??= build({ absWorkingDir: process.cwd(), nodePaths: [resolve('node_modules')],
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import {createRoot} from 'react-dom/client'; import Display from './app/desktop/display/page';
      createRoot(document.getElementById('root')).render(<Display/>);` },
    bundle: true, format: 'esm', platform: 'browser', jsx: 'automatic', write: false, outdir: 'display-dormancy', logLevel: 'silent',
    define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_PUBLIC_SITE_URL': JSON.stringify(origin),
      'process.env.PUBLIC_SITE_URL': 'undefined', 'process.env.NEXT_PUBLIC_APP_URL': 'undefined' },
  }).then(built => built.outputFiles.find(file => file.path.endsWith('.js'))!.text)
}

// serverAheadMs: the server's clock relative to this computer's. session() is the cloud row.
async function openDisplay(page: Page, options: { serverAheadMs?: number; session?: () => Record<string, unknown> | null; answer?: () => Promise<void> } = {}) {
  const script = await displayBundle()
  const polls: string[] = []
  page.on('pageerror', error => { throw error })
  await page.clock.install({ time: displayTime })
  await page.addInitScript(() => {
    const native = window.fetch.bind(window)
    const state = Object.assign(window, { displayPollTimes: [] as number[], displayPollsOpen: 0 })
    window.fetch = async (input, init) => {
      state.displayPollTimes.push(Date.now())
      state.displayPollsOpen++
      const response = await native(input, { ...init, headers: { 'x-fixture-now': String(Date.now()) } })
      const body = await response.arrayBuffer()
      state.displayPollsOpen--
      return new Response(body, { status: response.status, headers: response.headers })
    }
  })
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/display-dormancy.js') return route.fulfill({ contentType: 'text/javascript', body: script })
    if (url.pathname === '/api/pos/session/current') {
      polls.push(url.search)
      const now = Number(route.request().headers()['x-fixture-now'])
      const session = options.session?.() ?? null
      await options.answer?.()
      return route.fulfill({ json: { storeCode: 'SYNTHETIC', storeName: 'Synthetic retail', storeBannerUrl: null,
        storeKhqrVersion: 'cfg:1', ...(url.searchParams.get('khqrV') === 'cfg:1'
          ? { storeKhqrImageUnchanged: true } : { storeKhqrImageUrl: null }),
        displayProducts: [], serverNow: new Date(now + (options.serverAheadMs ?? 0)).toISOString(), session } })
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 404, json: {} })
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="root"></div><script type="module" src="/display-dormancy.js"></script>' })
  })
  await page.goto('/desktop/display?storeCode=SYNTHETIC&lang=zh')
  const polled = () => expect.poll(() => page.evaluate(() => (window as unknown as { displayPollsOpen: number }).displayPollsOpen)).toBe(0)
  return { polls, polled }
}

test('without the Desktop bridge /desktop/display polls every 800 ms with the hosted KHQR version and follows the browser channel', async ({ page }) => {
  const { polls, polled } = await openDisplay(page)
  expect(await page.evaluate(() => 'eshopLocalCustomerDisplay' in window)).toBe(false)
  await expect(page.getByText('● 已连接 · 0.8 秒同步', { exact: true })).toBeVisible()
  await expect.poll(() => polls.length).toBeGreaterThanOrEqual(1)
  // Stop the clock so that only the interval itself can cause a poll, then look at both sides of it.
  await page.clock.pauseAt(displayTime + 10_000)
  await polled()
  await page.clock.runFor(800)
  await polled()
  const [last, now] = await page.evaluate(() => [(window as unknown as { displayPollTimes: number[] }).displayPollTimes.at(-1)!, Date.now()])
  await page.clock.runFor(last + 799 - now)
  const pollCount = () => page.evaluate(() => (window as unknown as { displayPollTimes: number[] }).displayPollTimes.length)
  for (let round = 0; round < 4; round++) {
    const before = await pollCount()
    await page.clock.runFor(1)
    expect(await pollCount()).toBe(before + 1)
    await polled()
    await page.clock.runFor(799)
    expect(await pollCount()).toBe(before + 1)
  }
  await expect.poll(() => polls.length).toBeGreaterThanOrEqual(4)
  expect(polls[0]).toBe('?storeCode=SYNTHETIC')
  expect(polls.slice(1)).toEqual(polls.slice(1).map(() => '?storeCode=SYNTHETIC&khqrV=cfg%3A1'))
  await page.evaluate(() => {
    const channel = new BroadcastChannel('light-ops:customer-display:realtime:v1')
    channel.postMessage({ type: 'CART_SNAPSHOT', storeCode: 'SYNTHETIC', sentAt: new Date().toISOString(), sequence: 1,
      items: [{ productId: 'product', name: 'Channel item', spec: null, imageUrl: null, price: 10, qty: 1, lineAmount: 10 }],
      totalAmount: 10, itemCount: 1, currencyCode: 'USD', status: 'DRAFT', paymentMethod: null, paymentStatus: null })
    channel.close()
  })
  await expect(page.getByText('Channel item').first()).toBeVisible()
})

// A held order with its own server state, for the cloud held-order window.
function heldOrder(orderNo = 'PHONE-HOLD-1') {
  const held = { orderNo, createdAt: new Date().toISOString(), totalAmount: 6, itemCount: 1,
    items: [{ productId: 'blue', barcode: '98765', name: 'Blue tea', spec: null, unitPrice: 6, quantity: 1, lineAmount: 6 }] }
  let state = 'UNPAID', reads = 0
  return {
    reads: () => reads,
    payElsewhere: () => { state = 'PAID' },
    business(route: Route, url: URL) {
      if (url.pathname === '/api/cashier/pending-orders') return route.fulfill({ json: [held] })
      if (url.pathname !== '/api/cloud-deferred-sales') return
      if (route.request().method() === 'POST') {
        const khqr = route.request().postDataJSON().paymentMethod === 'KHQR'
        state = khqr ? 'PAYMENT_PENDING' : 'PAID'
        return route.fulfill({ json: khqr ? { status: 'PENDING', khqrPayload: 'synthetic', khqrImageUrl: null, paymentIntentId: 'intent' } : { status: 'PAID' } })
      }
      reads++
      return route.fulfill({ json: { ...held, state, currencyCode: 'USD', currencyReview: false,
        paymentMethod: state === 'PAID' ? 'CASH' : state === 'PAYMENT_PENDING' ? 'KHQR' : null,
        paymentIntentId: state === 'PAYMENT_PENDING' ? 'intent' : null, print: { state: 'PRINTED', jobId: 'fixture-print' } } })
    },
  }
}

type LocalDisplayMessage = { type: string; status: string; paymentMethod: string | null; paymentStatus: string | null
  totalAmount: number; sequence: number; localDisplay?: { orderNo: string | null; completedAt: string | null } }

// Records what the cashier hands to the Desktop interface, which may fail at once or later.
async function injectLocalDisplay(page: Page, mode: 'works' | 'throws' | 'rejects' | 'fails late' = 'works') {
  await page.addInitScript(mode => {
    const messages: unknown[] = [], unhandled: string[] = [], waiting: (() => void)[] = []
    // Fails the first deliveries: all of them, or all but the newest with -1.
    const failCustomerDisplay = (count: number) => { waiting.splice(0, count < 0 ? waiting.length + count : count).forEach(fail => fail()) }
    Object.assign(window, { localDisplayMessages: messages, unhandledRejections: unhandled, failCustomerDisplay,
      eshopEmployeeCustomerDisplay: { watchConfigWarning: () => () => {}, publish: (message: unknown) => {
        messages.push(message)
        if (mode === 'throws') throw new Error('synthetic customer IPC failure')
        if (mode === 'rejects') return Promise.reject(new Error('synthetic late customer IPC failure'))
        if (mode === 'fails late') return new Promise((_, reject) => { waiting.push(() => reject(new Error('synthetic late customer IPC failure'))) })
      } } })
    window.addEventListener('unhandledrejection', event => { unhandled.push(String(event.reason)) })
  }, mode)
  return () => page.evaluate(() => (window as unknown as { localDisplayMessages: LocalDisplayMessage[] }).localDisplayMessages)
}
const shown = (message?: LocalDisplayMessage) => message && [message.type === 'CLEAR' ? 'CLEAR' : message.status,
  message.paymentMethod, message.paymentStatus, message.localDisplay?.orderNo ?? null]
const heldWindowButton = (page: Page) => page.getByRole('button', { name: '查看明细', exact: true })

async function finishFixtureCashSale(page: Page) {
  await page.getByRole('button', { name: /现金收款 CASH/ }).click()
  await page.getByRole('textbox', { name: '实收现金 (USD)', exact: true }).fill('10')
  await page.getByRole('button', { name: '确认现金已收款，完成销售', exact: true }).click()
}

for (const bridge of [false, true]) test(`${bridge ? 'with' : 'without'} the Desktop bridge a stray Enter, Space or scan leaves the open held order alone`, async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const messages = bridge ? await injectLocalDisplay(page) : await recordBrowserDisplayChannel(page)
  const held = heldOrder()
  await open(page, { business: held.business })
  const view = heldWindowButton(page)
  await view.click()
  const panel = page.locator('section').filter({ hasText: 'PHONE-HOLD-1' })
  await expect(panel).toBeVisible()
  expect(held.reads()).toBe(1)
  await panel.evaluate(node => { node.setAttribute('data-first-render', '') })
  await expect(view).toBeFocused()
  // The cashier takes the focus back to its scanner input a moment later. Until then a key belongs to the button.
  const strayKeys = async () => {
    await page.waitForTimeout(300)
    const published = (await messages()).length
    await view.press('Enter')
    await view.press('Space')
    await page.waitForTimeout(300)
    expect((await messages()).length).toBe(published)
    await view.focus()
    await page.keyboard.type('12345')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(500)
    await expect(page.locator('section[data-first-render]')).toHaveCount(1)
    expect(held.reads()).toBe(1)
    // The scan may reach the cart behind the window, as it always could. A Desktop display stays on the held order.
    if (bridge) expect(shown((await messages() as LocalDisplayMessage[]).at(-1))).toEqual(['DRAFT', null, null, 'PHONE-HOLD-1'])
  }
  await strayKeys()
  // A payment QR on screen survives the same keys.
  await panel.getByRole('button', { name: 'KHQR', exact: true }).click()
  await expect(panel.locator('svg')).toBeVisible()
  await strayKeys()
  await expect(panel.locator('svg')).toBeVisible()
})

test('without the Desktop bridge a held order, its payment and the KHR rate publish nothing, and its label follows the payment', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const messages = await recordBrowserDisplayChannel(page)
  const held = heldOrder()
  await open(page, { business: held.business })
  await expect(heldWindowButton(page)).toBeEnabled()
  await page.waitForTimeout(500)
  const published = (await messages()).length
  await heldWindowButton(page).click()
  await expect.poll(held.reads).toBe(1)
  await expect(page.getByText('待收款', { exact: true })).toBeVisible()
  page.once('dialog', dialog => dialog.accept())
  await page.getByRole('button', { name: 'sale.paymentCash', exact: true }).click()
  await expect(page.getByText('cloudDeferred.PAID', { exact: true })).toBeVisible()
  await expect(page.getByText('待收款', { exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByText('营业工具', { exact: true }).click()
  page.once('dialog', dialog => dialog.accept('4000'))
  await page.getByRole('button', { name: '修改', exact: true }).click()
  await expect(page.getByText(/^\$1 = 4,000/)).toBeVisible()
  await page.waitForTimeout(500)
  expect((await messages()).length).toBe(published)
})

test('without the Desktop bridge KHQR is still announced while offline and a finished sale adds no message of its own', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const messages = await recordBrowserDisplayChannel(page)
  await open(page, { catalog: offlineCatalog })
  await setOnline(page, false)
  await expect(page.getByText(/离线收银模式：仅支持 CASH/)).toBeVisible()
  await page.waitForTimeout(500)
  const published = (await messages()).length
  await enterFixtureCheckout(page)
  const added = async () => (await messages()).slice(published).map(message => [message.type, message.status, message.paymentMethod, message.paymentStatus])
  const cart = ['CART_SNAPSHOT', 'DRAFT', null, null], khqr = ['CART_SNAPSHOT', 'AWAITING_PAYMENT', 'KHQR', 'PENDING']
  await expect.poll(added).toEqual([cart, cart, khqr, khqr])
  await finishFixtureCashSale(page)
  await expect(page.getByText('离线订单已保存，网络恢复后请同步', { exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  expect(await added()).toEqual([cart, cart, khqr, khqr, ['CART_SNAPSHOT', 'DRAFT', 'CASH', null], ['CLEAR', 'DRAFT', null, null]])
})

for (const payment of ['CASH', 'KHQR', 'MEMBER_BALANCE'] as const) {
  test(`the customer display reports a ${payment} sale as paid only after the server accepted it`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    const messages = await injectLocalDisplay(page)
    let accept = false, requests = 0
    await open(page, {
      business(route, url) {
        if (url.pathname === '/api/cashier/member-lookup') return route.fulfill({ json: { member: { id: 'member', name: 'Test member', phone: '012', memberCode: 'M1', balance: '50' } } })
        if (url.pathname !== '/api/cashier/sales' && url.pathname !== '/api/cashier/member-balance-pay') return
        requests++
        return accept
          ? route.fulfill({ status: 201, json: { orderNo: 'ACCEPTED-1', totalAmount: 10, createdAt: new Date().toISOString() } })
          : route.fulfill({ status: 409, json: { error: 'REFUSED', message: 'synthetic refusal' } })
      },
    })
    await enterFixtureCheckout(page)
    let submit = page.getByRole('button', { name: '确认 KHQR 已收款，完成销售', exact: true })
    if (payment === 'CASH') {
      await page.getByRole('button', { name: /现金收款 CASH/ }).click()
      await page.getByRole('textbox', { name: '实收现金 (USD)', exact: true }).fill('10')
      submit = page.getByRole('button', { name: '确认现金已收款，完成销售', exact: true })
    }
    if (payment === 'MEMBER_BALANCE') {
      await page.getByRole('button', { name: /会员余额/ }).first().click()
      await page.getByRole('button', { name: /会员余额支付/ }).last().click()
      await page.getByPlaceholder('输入会员手机号').fill('012')
      await page.getByRole('button', { name: '查询', exact: true }).click()
      submit = page.getByRole('button', { name: '确认余额支付', exact: true })
    }
    const paid = async () => (await messages()).filter(message => message.paymentStatus === 'PAID' || message.status === 'COMPLETED').map(shown)
    await submit.click()
    await expect(page.getByText('synthetic refusal', { exact: true })).toBeVisible()
    await page.waitForTimeout(300)
    expect(requests).toBe(1)
    expect(await paid()).toEqual([])
    accept = true
    await submit.click()
    await expect.poll(paid).toEqual([['COMPLETED', payment === 'MEMBER_BALANCE' ? null : payment, 'PAID', 'ACCEPTED-1']])
  })
}

test('a held KHQR order stops asking the customer to pay while the cashier is offline', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const messages = await injectLocalDisplay(page)
  await open(page, { business: heldOrder().business })
  const last = async () => shown((await messages()).at(-1))
  const awaiting = ['AWAITING_PAYMENT', 'KHQR', 'PENDING', 'PHONE-HOLD-1'], unpaid = ['DRAFT', null, null, 'PHONE-HOLD-1']
  await heldWindowButton(page).click()
  await expect.poll(last).toEqual(unpaid)
  const panel = page.locator('section').filter({ hasText: 'PHONE-HOLD-1' })
  await panel.getByRole('button', { name: 'KHQR', exact: true }).click()
  await panel.getByRole('button', { name: 'cloudDeferred.reconcile', exact: true }).click()
  await expect.poll(last).toEqual(awaiting)
  await setOnline(page, false)
  await expect.poll(last).toEqual(unpaid)
  await setOnline(page, true)
  await expect.poll(last).toEqual(awaiting)
})

for (const source of ['held', 'H5'] as const) {
  test(`after a sale an unpaid ${source} order closes without a cancellation and its payment is announced once`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    const messages = await injectLocalDisplay(page)
    await page.addInitScript(() => { Object.assign(window, { eshopV3Printing: { submit: async () => ({ admission: 'DURABLY_ACCEPTED' }) } }) })
    const held = heldOrder()
    let order: Record<string, unknown> = { id: 'h5', orderNo: 'H5-1', storeCode: 'SYNTHETIC', status: 'CONFIRMED', paymentStatus: 'UNPAID',
      paymentMethod: null, totalAmount: 7.5, tableNo: null, remark: null, createdAt: new Date().toISOString(),
      items: [{ productId: 'item', name: 'Ordered tea', spec: null, quantity: 2, price: 3.75, lineAmount: 7.5 }] }
    await open(page, {
      business(route, url) {
        if (url.pathname === '/api/cashier/sales') return route.fulfill({ status: 201, json: { orderNo: 'SALE-1', totalAmount: 10, createdAt: new Date().toISOString() } })
        if (source === 'held') return held.business(route, url)
        if (url.pathname === '/api/customer-orders') return route.fulfill({ json: url.searchParams.has('id') ? order : [order] })
        if (url.pathname === '/api/customer-orders/h5') {
          const { paymentMethod, status } = route.request().postDataJSON()
          order = { ...order, ...(status ? { status } : {}), ...(paymentMethod ? { paymentMethod, paymentStatus: 'PAID' } : {}) }
          return route.fulfill({ json: { id: 'h5', businessStatus: 'SUCCEEDED' } })
        }
      },
    })
    await enterFixtureCheckout(page)
    await finishFixtureCashSale(page)
    await expect(page.getByText('单号：SALE-1', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: /继续收银|下一单/ }).first().click()
    const sold = (await messages()).length
    const since = async () => (await messages()).slice(sold).map(shown)
    const orderNo = source === 'held' ? 'PHONE-HOLD-1' : 'H5-1'
    const unpaid = ['DRAFT', null, null, orderNo], cleared = ['CLEAR', null, null, null], paid = ['COMPLETED', 'CASH', 'PAID', orderNo]
    const openOrder = source === 'held' ? heldWindowButton(page) : page.getByTestId('desktop-h5-fulfillment')
    const close = page.getByRole('button', { name: '关闭', exact: true })
    await openOrder.click()
    await expect.poll(since).toEqual([unpaid])
    await close.click()
    await expect.poll(since).toEqual([unpaid, cleared])

    await openOrder.click()
    await expect.poll(async () => (await since()).at(-1)).toEqual(unpaid)
    if (source === 'held') {
      page.once('dialog', dialog => dialog.accept())
      await page.getByRole('button', { name: 'sale.paymentCash', exact: true }).click()
    } else {
      await page.getByRole('button', { name: '完成订单并收款 CASH／手工KHQR', exact: true }).click()
      await page.getByRole('button', { name: /sale\.paymentCash\s/ }).click()
    }
    const announced = async () => (await since()).filter(message => message?.[0] === 'COMPLETED' || message?.[0] === 'CANCELLED')
    await expect.poll(announced).toEqual([paid])
    // Nothing that re-runs the publication or reopens the paid order repeats the result.
    await setOnline(page, false)
    await page.waitForTimeout(200)
    await setOnline(page, true)
    await close.click()
    await openOrder.click()
    await expect(page.getByText(source === 'held' ? 'cloudDeferred.PAID' : /FRONT PAID/).first()).toBeVisible()
    await page.waitForTimeout(500)
    await close.click()
    await page.waitForTimeout(300)
    expect(await announced()).toEqual([paid])
  })
}

test('a held order that was paid elsewhere while its window was closed is not announced as paid here', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const messages = await injectLocalDisplay(page)
  const held = heldOrder()
  await open(page, { business: held.business })
  const last = async () => shown((await messages()).at(-1))
  await heldWindowButton(page).click()
  await expect.poll(last).toEqual(['DRAFT', null, null, 'PHONE-HOLD-1'])
  await page.getByRole('button', { name: '关闭', exact: true }).click()
  await expect.poll(last).toEqual(['CLEAR', null, null, null])
  held.payElsewhere()
  await heldWindowButton(page).click()
  await expect(page.getByText('cloudDeferred.PAID', { exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  expect((await messages()).filter(message => message.status !== 'DRAFT')).toEqual([])
})

test('a late failure of the Desktop interface does not replace a newer message', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const local = await injectLocalDisplay(page, 'fails late')
  const channel = await recordBrowserDisplayChannel(page)
  await open(page)
  await page.getByRole('textbox', { name: 'Scanner input' }).pressSequentially('12345')
  await expect.poll(async () => shown((await local()).at(-1))).toEqual(['DRAFT', null, null, null])
  await page.evaluate(() => (window as unknown as { failCustomerDisplay: (count: number) => void }).failCustomerDisplay(-1))
  await page.waitForTimeout(300)
  expect(await channel()).toEqual([])
  await page.evaluate(() => (window as unknown as { failCustomerDisplay: (count: number) => void }).failCustomerDisplay(Infinity))
  await expect.poll(async () => (await channel()).length).toBe(1)
  expect(shown((await channel() as LocalDisplayMessage[])[0])).toEqual(['DRAFT', null, null, null])
})

for (const mode of ['throws', 'rejects'] as const) {
  test(`when the Desktop interface ${mode}, the browser channel carries the cart, the cancellation and the completed sale`, async ({ page }) => {
    await page.setViewportSize({ width: 1366, height: 768 })
    const local = await injectLocalDisplay(page, mode)
    const channel = await recordBrowserDisplayChannel(page)
    const sales: unknown[] = []
    await open(page, {
      business(route, url) {
        if (url.pathname !== '/api/cashier/sales') return
        sales.push(route.request().postDataJSON())
        return route.fulfill({ status: 201, json: { orderNo: 'SALE-1', totalAmount: 10, createdAt: new Date().toISOString() } })
      },
    })
    const received = async () => (await channel() as LocalDisplayMessage[]).map(shown)
    await page.getByRole('textbox', { name: 'Scanner input' }).pressSequentially('12345')
    await expect.poll(async () => (await received()).at(-1)).toEqual(['DRAFT', null, null, null])
    await page.getByRole('button', { name: '清空', exact: true }).click()
    await expect.poll(async () => (await received()).at(-1)).toEqual(['CANCELLED', null, null, null])
    await enterFixtureCheckout(page)
    await finishFixtureCashSale(page)
    await expect(page.getByText('单号：SALE-1', { exact: true })).toBeVisible()
    await expect.poll(async () => (await received()).at(-1)).toEqual(['COMPLETED', 'CASH', 'PAID', 'SALE-1'])
    expect((await channel() as LocalDisplayMessage[]).at(-1)!.localDisplay!.completedAt).toBeTruthy()
    const sequences = (await channel() as LocalDisplayMessage[]).map(message => message.sequence)
    expect(sequences).toEqual([...new Set(sequences)].sort((a, b) => a - b))
    expect((await local()).at(-1)!.sequence).toBe(sequences.at(-1))
    expect(await page.evaluate(() => (window as unknown as { unhandledRejections: string[] }).unhandledRejections)).toEqual([])
    expect(sales).toHaveLength(1)
  })
}

for (const fault of ['without subscribe', 'with a failing subscribe', 'that cannot be read'] as const) {
  test(`a Desktop interface ${fault} leaves /desktop/display on the cloud`, async ({ page }) => {
    await page.addInitScript(fault => {
      const fail = () => { throw new Error('synthetic customer IPC failure') }
      if (fault === 'that cannot be read') Object.defineProperty(window, 'eshopLocalCustomerDisplay', { get: fail })
      else Object.assign(window, { eshopLocalCustomerDisplay: fault === 'without subscribe' ? {} : { subscribe: fail } })
    }, fault)
    const { polls } = await openDisplay(page, { session: () => cloudCart('Cloud item', displayTime) })
    await expect(page.getByText('Cloud item').first()).toBeVisible()
    await expect(page.getByText('● 已连接 · 0.8 秒同步', { exact: true })).toBeVisible()
    expect(polls.length).toBeGreaterThanOrEqual(1)
  })
}

const cloudCart = (name: string, updatedAt: number, status = 'DRAFT') => ({ status, displayStatus: status, paymentMethod: null, paymentStatus: null,
  items: status === 'CANCELLED' ? [] : [{ productId: name, name, spec: null, imageUrl: null, price: 7, qty: 1, lineAmount: 7 }],
  totalAmount: status === 'CANCELLED' ? 0 : 7, itemCount: status === 'CANCELLED' ? 0 : 1, khqrPayload: null, khqrImageUrl: null,
  orderNo: null, message: null, completedAt: null, updatedAt: new Date(updatedAt).toISOString() })

// Drives the display page through the local interface of a Desktop version that does not exist yet.
async function openLocalDisplay(page: Page, options: Parameters<typeof openDisplay>[1] = {}) {
  await page.addInitScript(() => {
    Object.assign(window, { eshopLocalCustomerDisplay: { subscribe: (cart: unknown, profile: unknown) => { Object.assign(window, { feed: { cart, profile } }); return () => {} } } })
  })
  const display = await openDisplay(page, options)
  await page.clock.pauseAt(displayTime + 60_000)
  const feed = (kind: 'cart' | 'profile', value: unknown) => page.evaluate(([kind, value]) =>
    (window as unknown as { feed: Record<string, (value: unknown) => void> }).feed[kind as string](value), [kind, value] as const)
  return {
    ...display,
    profile: (localProjection: boolean) => feed('profile', { storeCode: 'SYNTHETIC', authorized: true, localProjection,
      waitingForLocalProjection: false, cloudStaticKhqr: false, staticKhqrImage: null, presentation: null }),
    cart: (sequence: number, sentAt: number) => feed('cart', { type: 'CART_SNAPSHOT', storeCode: 'SYNTHETIC', sentAt: new Date(sentAt).toISOString(), sequence,
      items: [{ productId: 'local', name: 'Local item', spec: null, imageUrl: null, price: 10, qty: 1, lineAmount: 10 }], totalAmount: 10, itemCount: 1,
      currencyCode: 'USD', status: 'DRAFT', paymentMethod: null, paymentStatus: null, localDisplay: { orderNo: null, completedAt: null, message: null } }),
    run: async (ms: number) => { for (let left = ms; left > 0; left -= 800) { await page.clock.runFor(800); await display.polled() } },
  }
}

for (const minutes of [5, -5]) {
  test(`with this computer's clock ${Math.abs(minutes)} minutes ${minutes > 0 ? 'fast' : 'slow'} the display keeps the local cart until newer cloud data arrives`, async ({ page }) => {
    const serverAheadMs = -minutes * 60_000
    let session: ReturnType<typeof cloudCart> | null = null
    const { profile, cart, run } = await openLocalDisplay(page, { serverAheadMs, session: () => session })
    let now = displayTime + 60_000
    for (const [round, next] of ['Next customer', 'CANCELLED'].entries()) {
      await profile(true)
      await cart(round + 1, now)
      await expect(page.getByText('Local item').first()).toBeVisible()
      // The last mirror write is a second older than the local cart.
      session = cloudCart('Older item', now + serverAheadMs - 1000)
      await profile(false)
      await run(4000)
      now += 4000
      await expect(page.getByText('Local item').first()).toBeVisible()
      await expect(page.getByText('Older item')).toHaveCount(0)
      session = next === 'CANCELLED' ? cloudCart(next, now + serverAheadMs, next) : cloudCart(next, now + serverAheadMs)
      await run(1600)
      now += 1600
      await expect(page.getByText('Local item')).toHaveCount(0)
      if (next === 'CANCELLED') await expect(page.getByText('等待店员录入商品').first()).toBeVisible()
      else await expect(page.getByText(next).first()).toBeVisible()
    }
  })
}

test('a slow cloud answer does not make an older row look newer than the local cart', async ({ page }) => {
  let answer = Promise.resolve(), release = () => {}
  const now = displayTime + 60_000
  const { profile, cart, run, polls } = await openLocalDisplay(page, { session: () => cloudCart('Older item', now - 1000), answer: () => answer })
  await profile(true)
  await cart(1, now)
  await expect(page.getByText('Local item').first()).toBeVisible()
  answer = new Promise(resolve => { release = resolve })
  const before = polls.length
  await profile(false)
  await expect.poll(() => polls.length).toBe(before + 1)
  await page.clock.runFor(4000)
  release()
  await run(800)
  await expect(page.getByText('Local item').first()).toBeVisible()
  await expect(page.getByText('Older item')).toHaveCount(0)
})

test('a refused device stays without cloud data when its Desktop interface then fails', async ({ page }) => {
  await page.addInitScript(() => {
    Object.assign(window, { eshopLocalCustomerDisplay: { subscribe: (_cart: unknown, profile: (value: unknown) => void) => {
      profile({ storeCode: 'SYNTHETIC', authorized: false })
      throw new Error('synthetic customer IPC failure')
    } } })
  })
  const { polls } = await openDisplay(page, { session: () => cloudCart('Cloud item', displayTime) })
  await expect(page.getByText('⚠ 门店暂未配置 KHQR 收款码', { exact: true })).toBeVisible()
  await page.clock.runFor(5000)
  expect(polls).toEqual([])
})

test('/desktop/display shows a completed sale that reaches it through the browser channel, then returns to idle', async ({ page }) => {
  await openDisplay(page)
  await expect(page.getByText('● 已连接 · 0.8 秒同步', { exact: true })).toBeVisible()
  await page.clock.pauseAt(displayTime + 10_000)
  await page.evaluate(() => {
    const sentAt = new Date().toISOString()
    const channel = new BroadcastChannel('light-ops:customer-display:realtime:v1')
    channel.postMessage({ type: 'CART_SNAPSHOT', storeCode: 'SYNTHETIC', sentAt, sequence: 1,
      items: [{ productId: 'product', name: 'Sold item', spec: null, imageUrl: null, price: 10, qty: 1, lineAmount: 10 }],
      totalAmount: 10, itemCount: 1, currencyCode: 'USD', status: 'COMPLETED', paymentMethod: 'CASH', paymentStatus: 'PAID',
      localDisplay: { orderNo: 'SALE-1', completedAt: sentAt, message: null } })
    channel.close()
  })
  await expect(page.getByText('交易完成').first()).toBeVisible()
  await page.clock.runFor(6000)
  await expect(page.getByText('交易完成')).toHaveCount(0)
})
