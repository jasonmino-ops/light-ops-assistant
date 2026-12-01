import { test, expect, type Page, type Route } from '@playwright/test'
import { build } from 'esbuild'
import { mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'

// Actual customer React components + unchanged global CSS, isolated from every
// backend and external network. Synthetic fixtures are not Production or FIELD.
const origin = 'http://127.0.0.1:55981'
const baseline = process.env.H5_BASELINE_SHA || '4588836628b5a30f509da6fae9564549a3845649'
const artifactDir = process.env.H5_SCREENSHOT_DIR || join(tmpdir(), 'ES-H5-RESPONSIVE-01-screenshots')
const code = 'H5QA01'
const store = { code, name: '晨间茶铺 · Morning Tea', status: 'ACTIVE', isOpen: true, bannerUrl: null, announcement: '新鲜现制 · Freshly prepared', promoText: '欢迎光临 · Welcome', businessType: 'FOOD', currencyCode: 'USD', contactPhone: '+85500000000', storeAddress: 'Synthetic QA address' }
const categories = [
  { id: 'tea', name: '茶饮 / Tea', parentId: null, sortOrder: 0 },
  { id: 'coffee', name: '咖啡 / Coffee', parentId: null, sortOrder: 1 },
  { id: 'food', name: '轻食 / Snacks', parentId: null, sortOrder: 2 },
]
const names = ['House Tea', 'Jasmine Tea', 'Lemon Tea', 'Peach Tea', 'Iced Latte', 'Americano', 'Toast', 'Croissant']
const zhNames = ['招牌清茶', '茉莉花茶', '鲜柠檬茶', '蜜桃乌龙', '冰拿铁', '美式咖啡', '香烤吐司', '黄油可颂']
const products = names.map((name, i) => ({ id: `p${i}`, name, nameZh: zhNames[i], nameEn: name, nameKm: `តែ និងកាហ្វេ ${i + 1}`, descZh: '精选原料，每日新鲜制作', descEn: 'Fresh ingredients, prepared daily', descKm: 'គ្រឿងផ្សំស្រស់រៀងរាល់ថ្ងៃ', spec: i === 4 ? 'No sugar / 50% / 100%' : null, price: i === 0 ? 3.25 : 2.5 + i * 0.25, originalPrice: i === 0 ? 3.75 : 2.5 + i * 0.25, discountEnabled: i === 0, isRecommended: i === 0, categoryId: i < 4 ? 'tea' : i < 6 ? 'coffee' : 'food', imageUrl: null, imageUrls: [] }))
const coupon = { id: 'qa-coupon', name: 'Welcome $1', type: 'AMOUNT_OFF', amountOff: 1, percentOff: null, minSpend: 2, expiresAt: '2030-12-01T00:00:00Z', usedAt: null, status: 'AVAILABLE', storeScope: 'STORE' }
const orders = [0, 1, 2, 3].map(i => ({ id: `order-${i}`, orderNo: `QA-20261201-${i + 1}`, items: [{ productId: 'p0', name: 'House Tea', spec: null, price: 3.25, quantity: 2, lineAmount: 6.5 }], totalAmount: 6.5, subtotal: 6.5, discountAmount: 0, payableAmount: 6.5, status: i === 0 ? 'PENDING' : 'COMPLETED', paymentStatus: i === 0 ? 'UNPAID' : 'PAID', paymentMethod: 'PAY_LATER', paidAt: null, createdAt: '2026-12-01T04:00:00Z' }))
let bundles: Record<string, { js: string; css: string }> = {}

test.use({ baseURL: origin, extraHTTPHeaders: {}, locale: 'en-US' })
test.beforeAll(async () => {
  mkdirSync(artifactDir, { recursive: true })
  const root = process.cwd()
  for (const variant of ['baseline', 'candidate']) {
    const result = await build({
      absWorkingDir: root, nodePaths: [join(root, 'node_modules')], bundle: true, write: false,
      platform: 'browser', jsx: 'automatic', outfile: join(artifactDir, `${variant}.js`),
      tsconfig: join(root, 'tsconfig.json'), logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_CUSTOMER_BOT_USERNAME': '"H5FixtureBot"' },
      stdin: { resolveDir: root, loader: 'tsx', contents: `
        import React from 'react'; import {createRoot} from 'react-dom/client';
        import Menu from './app/menu/page'; import Landing from './app/m/[storeCode]/PrivateLandingShell';
        import Orders from './app/menu/orders/page'; import Me from './app/me/page'; import Coupons from './app/me/coupons/page';
        import './app/globals.css';
        const q=new URLSearchParams(location.search), lang=q.get('lang')||'en';
        const store=${JSON.stringify(store)};
        const content=location.pathname.startsWith('/m/')?<Landing storeCode=${JSON.stringify(code)} store={store} initialLang={lang} errorKind={q.has('error')?'inactive':null} initialSource="qr" initialCampaign="h5-qa"/>:location.pathname==='/menu/orders'?<Orders/>:location.pathname==='/me/coupons'?<Coupons/>:location.pathname==='/me'?<Me/>:<Menu/>;
        createRoot(document.getElementById('root')).render(content);
      ` },
      plugins: [{ name: 'isolated-customer-platform', setup(b) {
        b.onResolve({ filter: /^next\/(link|navigation)$/ }, args => ({ path: args.path, namespace: 'platform' }))
        b.onLoad({ filter: /.*/, namespace: 'platform' }, args => ({ loader: 'tsx', resolveDir: root, contents: args.path === 'next/link'
          ? `import React from 'react';export default React.forwardRef(function Link({href,children,...props},ref){return <a ref={ref} href={typeof href==='string'?href:href.pathname} {...props}>{children}</a>})`
          : `export function usePathname(){return location.pathname}` }))
        if (variant === 'baseline') b.onLoad({ filter: /\.(tsx|ts|css)$/ }, args => {
          if (args.path.includes('/node_modules/')) return
          const relative = args.path.slice(root.length + 1)
          if (!relative.startsWith('app/') && !relative.startsWith('lib/')) return
          const contents = execFileSync('git', ['show', `${baseline}:${relative}`], { encoding: 'utf8' })
          return { contents, loader: relative.endsWith('.module.css') ? 'local-css' : relative.endsWith('.css') ? 'css' : relative.endsWith('.tsx') ? 'tsx' : 'ts', resolveDir: resolve(args.path, '..') }
        })
      } }],
    })
    bundles[variant] = { js: result.outputFiles!.find(f => f.path.endsWith('.js'))!.text, css: result.outputFiles!.find(f => f.path.endsWith('.css'))!.text }
  }
})

type Call = { method: string; path: string; body: string | null; key: string | undefined }
type Options = { variant?: string; lang?: string; telegram?: boolean; noCategories?: boolean; empty?: boolean; menuError?: boolean; cart?: boolean; pending?: boolean; allowSubmit?: boolean; longName?: boolean; images?: boolean; businessType?: 'FOOD' | 'RETAIL'; manyCategories?: boolean }
async function open(page: Page, pathname = '/menu', options: Options = {}) {
  const calls: Call[] = []
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(({ code, lang, telegram, cart, pending }) => {
    localStorage.clear(); sessionStorage.clear(); localStorage.setItem('menu_lang', lang)
    localStorage.setItem(`menu_orders_${code}`, JSON.stringify(['QA-20261201-1']))
    if (cart) localStorage.setItem(`cart_${code}`, JSON.stringify([{ id: 'p0', quantity: 2 }]))
    localStorage.setItem(`menu_delivery_${code}`, JSON.stringify({ customerName: 'QA Guest', customerPhone: '00000000', deliveryAddress: 'Synthetic QA address', deliveryNote: 'Door 1', deliveryLat: null, deliveryLng: null, deliveryAddressPhotoUrl: null }))
    if (pending) localStorage.setItem(`menu_submission_v1_${code}`, JSON.stringify({ version: 1, key: '12345678-1234-4234-8234-123456789abc', paymentMethod: 'PAY_LATER', payload: JSON.stringify({ storeCode: code, items: [{ productId: 'p0', quantity: 2 }], tableNo: 'QA-8', remark: 'Preserve original' }) }))
    if (telegram) (window as any).Telegram = { WebApp: { initData: new URLSearchParams({ user: JSON.stringify({ id: '10001', first_name: 'QA', language_code: lang }) }).toString(), expand() {}, ready() {}, BackButton: { show() {}, hide() {}, onClick() {}, offClick() {} } } }
  }, { code, lang: options.lang || 'en', telegram: !!options.telegram, cart: options.cart !== false, pending: !!options.pending })
  await page.route('**/*', async (route: Route) => {
    const request = route.request(), url = new URL(request.url())
    if (url.origin !== origin) return route.abort()
    const variant = options.variant || 'candidate'
    if (url.pathname === '/harness.js') return route.fulfill({ contentType: 'text/javascript', body: bundles[variant].js })
    if (url.pathname === '/harness.css') return route.fulfill({ contentType: 'text/css', body: bundles[variant].css })
    if (!url.pathname.startsWith('/api/')) return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><link rel="stylesheet" href="/harness.css"></head><body><div id="root"></div><script src="/harness.js"></script></body></html>' })
    calls.push({ method: request.method(), path: url.pathname, body: request.postData(), key: request.headers()['idempotency-key'] })
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) })
    if (url.pathname === '/api/public/menu') {
      const image = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400"><rect width="600" height="400" fill="#e8c496"/><circle cx="300" cy="200" r="150" fill="#548d57"/><text x="300" y="210" text-anchor="middle" font-size="34" fill="white">Original 3:2</text></svg>')
      const fixtureCategories = options.manyCategories ? Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, name: `Category ${i}`, parentId: null, sortOrder: i })) : categories
      const fixtureProducts = options.manyCategories ? Array.from({ length: 120 }, (_, i) => ({ ...products[0], id: `many${i}`, name: `Item ${i}`, nameEn: `Item ${i}`, categoryId: `c${Math.floor(i / 6)}` })) : products
      return json(options.menuError ? { error: 'STORE_NOT_FOUND' } : { store: { ...store, businessType: options.businessType || 'FOOD' }, categories: options.noCategories ? [] : fixtureCategories, products: options.empty ? [] : fixtureProducts.map(p => ({ ...(options.longName ? { ...p, nameEn: `${p.name} ${'Extra-long product description '.repeat(5)}`, descEn: 'Long description '.repeat(20) } : p), ...(options.images ? { imageUrl: image, imageUrls: [image] } : {}) })), customerBound: true })
    }
    if (url.pathname === '/api/public/payments/shinhan/config') return json({ enabled: false, frozen: false })
    if (url.pathname === '/api/public/my-orders') return json({ storeName: store.name, orders })
    if (url.pathname === '/api/customer/coupons') return json({ available: [coupon, { ...coupon, id: 'qa-coupon-2', name: 'Tea time' }], used: [], expired: [], counts: { available: 2 } })
    if (url.pathname === '/api/public/coupons/available') {
      const body = request.postDataJSON()
      return json({ available: [coupon], unavailable: [], selectedCoupon: body.couponId ? coupon : null, discountAmount: body.couponId ? 1 : 0, payableAmount: body.subtotal - (body.couponId ? 1 : 0) })
    }
    if (url.pathname === '/api/public/landing-events' || url.pathname === '/api/e-life/recent-stores/visit') return json({ ok: true })
    if (url.pathname === '/api/public/orders' && options.allowSubmit) return json({ orderNo: 'QA-NEW-001', totalAmount: 6.5, paymentMethod: 'PAY_LATER', paymentStatus: 'UNPAID' })
    return route.abort()
  })
  const qs = new URLSearchParams({ code, lang: options.lang || 'en', table: 'QA-8', from: 'landing', source: 'nfc', campaign: 'h5-qa', visitorId: 'qa-visitor', ref: 'QA-REF', intent: 'order' })
  await page.goto(`${pathname}?${qs}`)
  if (pathname === '/menu' && !options.menuError) await expect(page.getByText(store.name, { exact: true }).first()).toBeVisible()
  else if (options.menuError) await expect(page.getByText('Store not found or unavailable')).toBeVisible()
  else await expect(page.locator('main')).toBeVisible()
  await page.evaluate(() => document.fonts.ready)
  await page.waitForTimeout(80)
  return { calls, errors }
}
function checkout(page: Page) { return page.getByRole('button', { name: 'Checkout', exact: true }) }
async function noHorizontalOverflow(page: Page) {
  const measurement = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth, offenders: [...document.querySelectorAll('button,input,span')].map(n => ({ tag: n.tagName, text: (n.textContent || '').slice(0, 40), right: n.getBoundingClientRect().right })).filter(n => n.right > innerWidth + 1).slice(0, 8) }))
  expect(measurement.scrollWidth, JSON.stringify(measurement)).toBeLessThanOrEqual(measurement.width + 1)
}
async function capture(page: Page, name: string, browser: string) {
  await page.screenshot({ path: join(artifactDir, `${browser}-${name}.png`), fullPage: false, animations: 'disabled' })
}

for (const size of [
  { name: 'phone-360', width: 360, height: 800, columns: 0, cart: false },
  { name: 'phone-390', width: 390, height: 844, columns: 0, cart: false },
  { name: 'phone-430', width: 430, height: 932, columns: 0, cart: false },
  { name: 'phone-landscape', width: 844, height: 390, columns: 0, cart: false },
  { name: 'tablet-portrait-768', width: 768, height: 1024, columns: 2, cart: false },
  { name: 'tablet-portrait-820', width: 820, height: 1180, columns: 2, cart: false },
  { name: 'tablet-portrait-1024', width: 1024, height: 1366, columns: 3, cart: false },
  { name: 'tablet-landscape-1024', width: 1024, height: 768, columns: 3, cart: true },
  { name: 'tablet-landscape-1180', width: 1180, height: 820, columns: 3, cart: true },
  { name: 'tablet-landscape-1366', width: 1366, height: 1024, columns: 4, cart: true },
  { name: 'desktop-1280', width: 1280, height: 800, columns: 4, cart: true },
  { name: 'desktop-1440', width: 1440, height: 900, columns: 5, cart: true },
  { name: 'desktop-1920', width: 1920, height: 1080, columns: 6, cart: true },
  { name: 'low-height', width: 1280, height: 540, columns: 4, cart: true },
  { name: 'split-view', width: 600, height: 900, columns: 0, cart: false },
]) test(`menu layout ${size.name}`, async ({ page, browserName }) => {
  await page.setViewportSize({ width: size.width, height: size.height })
  const { calls, errors } = await open(page)
  await noHorizontalOverflow(page)
  if (size.columns) {
    const teaGrid = page.locator('[class$="_productGrid"]').filter({ has: page.getByText('Jasmine Tea', { exact: true }) })
    const boxes = await teaGrid.locator('[class$="_productCard"]').evaluateAll(nodes => nodes.slice(0, 3).map(n => { const b = n.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width } }))
    expect(await teaGrid.evaluate(el => getComputedStyle(el).gridTemplateColumns.split(/\s+/).length)).toBe(size.columns)
    expect(boxes[1].y).toBeCloseTo(boxes[0].y, 0)
    expect(boxes[1].x).toBeGreaterThan(boxes[0].x)
    if (size.columns >= 3) expect(boxes[2].y).toBeCloseTo(boxes[0].y, 0)
  }
  const panel = page.locator('[class$="_cartPanel"]')
  if (size.cart) await expect(panel).toBeVisible()
  else await expect(panel).toBeHidden()
  const nav = await page.locator('nav[data-customer-bottom-nav]').boundingBox(), button = await checkout(page).boundingBox()
  expect(button!.y).toBeGreaterThanOrEqual(0)
  expect(button!.y + button!.height).toBeLessThanOrEqual(nav!.y + 1)
  expect(calls.filter(c => c.path === '/api/public/orders')).toHaveLength(0)
  expect(errors).toEqual([])
  await capture(page, size.name, browserName)
  if (size.cart) {
    await page.evaluate(() => window.scrollTo(0, 650))
    const after = await checkout(page).boundingBox()
    expect(after!.y + after!.height).toBeLessThanOrEqual(nav!.y + 1)
    await expect(checkout(page)).toBeInViewport()
  }
})

for (const size of [{ width: 360, height: 800 }, { width: 390, height: 844 }, { width: 430, height: 932 }, { width: 844, height: 390 }]) test(`phone baseline comparison ${size.width}x${size.height}`, async ({ browser }) => {
  const context = await browser.newContext({ viewport: size, locale: 'en-US' })
  const old = await context.newPage(), next = await context.newPage()
  await open(old, '/menu', { variant: 'baseline' }); await open(next)
  await noHorizontalOverflow(next)
  const oldWidth = await old.evaluate(() => document.documentElement.scrollWidth)
  if (size.width === 360 && oldWidth > size.width) {
    expect(oldWidth).toBe(({ webkit: 370, firefox: 391 } as Record<string, number>)[browser.browserType().name()])
    expect(await old.getByRole('button').allTextContents()).toEqual(await next.getByRole('button').allTextContents())
    await old.screenshot({path:join(artifactDir, `${browser.browserType().name()}-phone-360-existing-overflow.png`),animations:'disabled'})
  } else {
    await noHorizontalOverflow(old)
    expect((await old.screenshot({ animations: 'disabled' })).equals(await next.screenshot({ animations: 'disabled' }))).toBeTruthy()
  }
  await checkout(old).locator('..').locator('div').first().click(); await checkout(next).locator('..').locator('div').first().click()
  const oldCart = old.locator('[class$="_cartPanel"]'), newCart = next.locator('[class$="_cartPanel"]')
  expect((await oldCart.screenshot({ animations: 'disabled' })).equals(await newCart.screenshot({ animations: 'disabled' }))).toBeTruthy()
  if (oldWidth <= size.width) expect((await old.screenshot({ animations: 'disabled' })).equals(await next.screenshot({ animations: 'disabled' }))).toBeTruthy()
  await context.close()
})

test('rotation, split view and low height preserve cart/checkout and original submission payload', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1180 })
  const { calls, errors } = await open(page, '/menu', { telegram: true, allowSubmit: true })
  const cartBefore = await page.evaluate(code => localStorage.getItem(`cart_${code}`), code)
  await checkout(page).click(); await page.locator('textarea').fill('Keep this original remark')
  for (const size of [{ width: 1180, height: 820 }, { width: 600, height: 900 }, { width: 1280, height: 540 }, { width: 390, height: 844 }, { width: 820, height: 1180 }]) {
    await page.setViewportSize({ width: size.width, height: size.height })
    await expect(page.locator('textarea')).toHaveValue('Keep this original remark')
    expect(await page.evaluate(code => localStorage.getItem(`cart_${code}`), code)).toBe(cartBefore)
    await noHorizontalOverflow(page)
  }
  expect(calls.filter(c => c.path === '/api/public/orders')).toHaveLength(0)
  await page.getByRole('button', { name: 'Place Order', exact: true }).click()
  await expect(page.getByText('QA-NEW-001')).toBeVisible()
  const submissions = calls.filter(c => c.path === '/api/public/orders')
  expect(submissions).toHaveLength(1)
  const payload = JSON.parse(submissions[0].body!)
  expect(payload).toMatchObject({ storeCode: code, items: [{ productId: 'p0', quantity: 2 }], displayedCurrency: 'USD', tableNo: 'QA-8', customerTelegramId: '10001', pickupMethod: 'dineIn', orderSource: 'landing', source: 'nfc', campaign: 'h5-qa', visitorId: 'qa-visitor', campaignCode: 'QA-REF', campaignIntent: 'order', lang: 'en' })
  expect(payload.remark).toContain('Keep this original remark')
  expect(submissions[0].key).toMatch(/^[0-9a-f-]{36}$/)
  expect(calls.some(c => /\/payments\/.+\/create|\/print/.test(c.path))).toBeFalsy()
  expect(errors).toEqual([])
})

test('UNKNOWN original submission is never replayed by rotation or resize', async ({ page }) => {
  const { calls } = await open(page, '/menu', { pending: true })
  await expect(page.getByTestId('submission-recovery')).toBeVisible()
  const before = await page.evaluate(code => localStorage.getItem(`menu_submission_v1_${code}`), code)
  for (const size of [{ width: 820, height: 1180 }, { width: 1180, height: 820 }, { width: 600, height: 900 }, { width: 1280, height: 540 }]) await page.setViewportSize({ width: size.width, height: size.height })
  expect(await page.evaluate(code => localStorage.getItem(`menu_submission_v1_${code}`), code)).toBe(before)
  expect(calls.filter(c => c.path === '/api/public/orders')).toHaveLength(0)
})

test('touch tablet preserves sugar, coupon, address and remarks through rotation', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, locale: 'en-US' })
  const page = await context.newPage()
  const { calls, errors } = await open(page, '/menu', { telegram: true, cart: false })
  const coffee = page.getByText('Iced Latte', { exact: true }).locator('..')
  await coffee.getByRole('button', { name: '+', exact: true }).tap()
  await page.getByRole('button', { name: '25% sugar', exact: true }).tap()
  await page.setViewportSize({ width: 1180, height: 820 })
  await page.getByRole('button', { name: 'Add to cart', exact: true }).tap()
  await expect.poll(() => page.evaluate(code => JSON.parse(localStorage.getItem(`cart_${code}`) || '[]'), code)).toEqual([{ id: 'p4', quantity: 1, sugar: '25' }])
  await checkout(page).tap()
  await page.locator('textarea').fill('Touch tablet remark')
  await page.getByRole('button', { name: /Delivery$/ }).tap()
  await expect(page.getByRole('button', { name: /Synthetic QA address/ })).toBeVisible()
  await page.getByText('🎟️ Coupon', { exact: true }).tap()
  await page.getByText('Welcome $1', { exact: true }).tap()
  await page.getByRole('button', { name: 'Done', exact: true }).tap()
  const savedCart = await page.evaluate(code => localStorage.getItem(`cart_${code}`), code)
  const savedAddress = await page.evaluate(code => localStorage.getItem(`menu_delivery_${code}`), code)
  for (const size of [{ width: 820, height: 1180 }, { width: 600, height: 900 }, { width: 1180, height: 820 }]) {
    await page.setViewportSize(size)
    await expect(page.locator('textarea')).toHaveValue('Touch tablet remark')
    await expect(page.getByText('Welcome $1', { exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /Synthetic QA address/ })).toBeVisible()
    expect(await page.evaluate(code => localStorage.getItem(`cart_${code}`), code)).toBe(savedCart)
    expect(await page.evaluate(code => localStorage.getItem(`menu_delivery_${code}`), code)).toBe(savedAddress)
    await noHorizontalOverflow(page)
  }
  expect(calls.filter(c => c.path === '/api/public/orders')).toHaveLength(0)
  expect(errors).toEqual([])
  await context.close()
})

for (const pathname of ['/m/H5QA01', '/menu/orders', '/me', '/me/coupons']) for (const size of [{ width: 390, height: 844 }, { width: 820, height: 1180 }, { width: 1440, height: 900 }]) test(`associated ${pathname} ${size.width}`, async ({ page, browserName }) => {
  await page.setViewportSize({ width: size.width, height: size.height })
  const { errors } = await open(page, pathname, { telegram: true })
  if (pathname === '/menu/orders') await expect(page.getByText('QA-20261201-1', { exact: false })).toBeVisible()
  if (pathname === '/me/coupons') await expect(page.getByText('Welcome $1', { exact: true })).toBeVisible()
  await noHorizontalOverflow(page)
  const main = await page.locator('main').boundingBox()
  if (size.width >= 768) expect(main!.width).toBeGreaterThan(480)
  expect(errors).toEqual([])
  await capture(page, `${pathname.replace(/\W/g, '-')}-${size.width}`, browserName)
})

for (const lang of ['zh', 'en', 'km']) test(`language and long content ${lang}`, async ({ page, browserName }) => {
  await page.setViewportSize({ width: 1024, height: 768 })
  const { errors } = await open(page, '/menu', { lang, longName: true })
  await expect(page.locator('html')).toHaveAttribute('data-lang', lang)
  await noHorizontalOverflow(page)
  await capture(page, `language-${lang}`, browserName)
  expect(errors).toEqual([])
})

for (const options of [{ empty: true }, { noCategories: true }, { menuError: true }]) test(`empty/error/no-category ${JSON.stringify(options)}`, async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const { calls, errors } = await open(page, '/menu', options)
  await noHorizontalOverflow(page)
  if (options.empty) await expect(page.locator('[class$="_cartBar"] > button')).toBeDisabled()
  expect(calls.filter(c => c.path === '/api/public/orders')).toHaveLength(0)
  expect(errors).toEqual([])
})

for (const businessType of ['FOOD', 'RETAIL'] as const) test(`FIELD01 image proportions, full original preview and all dismissal methods ${businessType}`, async ({ page, browserName }) => {
  await page.setViewportSize({ width: 1180, height: 820 })
  const { calls, errors } = await open(page, '/menu', { images: true, businessType })
  const tile = page.locator('[class$="_productImage"]').first()
  const image = tile.locator('img')
  await expect.poll(() => image.evaluate(i => (i as HTMLImageElement).naturalWidth)).toBe(600)
  const bounds = await tile.boundingBox()
  expect(bounds!.width / bounds!.height).toBeCloseTo(businessType === 'FOOD' ? 4 / 3 : 1, 2)
  expect(await image.evaluate(i => getComputedStyle(i).objectFit)).toBe(businessType === 'FOOD' ? 'cover' : 'contain')
  await tile.scrollIntoViewIfNeeded()
  const position = await page.evaluate(() => scrollY), cart = await page.evaluate(code => localStorage.getItem(`cart_${code}`), code)
  for (const close of ['image', 'background', 'button', 'Escape']) {
    await tile.click()
    const dialog = page.getByRole('dialog')
    await expect(dialog).toBeVisible()
    const original = dialog.locator('img').first()
    await expect.poll(() => original.evaluate(i => (i as HTMLImageElement).naturalWidth)).toBe(600)
    expect(await original.evaluate(i => getComputedStyle(i).objectFit)).toBe('contain')
    const originalBounds = await original.boundingBox()
    expect(originalBounds!.width / originalBounds!.height).toBeCloseTo(3 / 2, 2)
    await page.mouse.wheel(0, 500)
    await page.waitForTimeout(80)
    if (close === 'image') await original.click()
    else if (close === 'background') await dialog.click({ position: { x: 4, y: 4 } })
    else if (close === 'button') await page.getByRole('button', { name: 'close', exact: true }).click()
    else await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(await page.evaluate(() => scrollY)).toBeCloseTo(position, 0)
    expect(await page.evaluate(code => localStorage.getItem(`cart_${code}`), code)).toBe(cart)
  }
  expect(calls.filter(c => c.path === '/api/public/orders')).toHaveLength(0)
  expect(errors).toEqual([])
  await capture(page, `FIELD01-${businessType}-proportions`, browserName)
})

test('FIELD01 sticky categories independently scroll, track sections and reveal current category', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 })
  const { calls, errors } = await open(page, '/menu', { manyCategories: true, cart: false })
  const section = page.locator('[data-menu-category="c18"]'), current = page.locator('button[data-category-id="c18"]')
  await section.evaluate(el => el.scrollIntoView({ block: 'start' }))
  await expect(current).toHaveAttribute('aria-pressed', 'true')
  const rail = page.locator('[class$="_categories"]'), rb = await rail.boundingBox(), cb = await current.boundingBox()
  expect(rb!.y).toBeGreaterThanOrEqual(56); expect(rb!.y).toBeLessThanOrEqual(72)
  expect(cb!.y).toBeGreaterThanOrEqual(rb!.y); expect(cb!.y + cb!.height).toBeLessThanOrEqual(rb!.y + rb!.height + 1)
  expect(await rail.evaluate(el => el.scrollHeight)).toBeGreaterThan(await rail.evaluate(el => el.clientHeight))
  await rail.evaluate(el => { el.scrollTop = 0 })
  await page.locator('button[data-category-id="c1"]').click()
  await expect(page.locator('button[data-category-id="c1"]')).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(() => page.locator('[data-menu-category="c1"]').evaluate(el => el.getBoundingClientRect().top)).toBeLessThan(90)
  expect(await page.locator('[class$="_productCard"]').count()).toBe(120)
  expect(calls.filter(c => c.path === '/api/public/orders')).toHaveLength(0); expect(errors).toEqual([])
})

test('FIELD01 phone category filtering survives wide scroll navigation and rotation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await open(page)
  await page.locator('button[data-category-id="coffee"]').click()
  await expect(page.locator('[class$="_productCard"]')).toHaveCount(2)
  await page.setViewportSize({ width: 1180, height: 820 })
  await expect(page.locator('[class$="_productCard"]')).toHaveCount(8)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('[class$="_productCard"]')).toHaveCount(2)
  await expect(page.locator('button[data-category-id="coffee"]')).toHaveAttribute('aria-pressed', 'true')
})

for (const mode of ['unsupported', 'denied']) test(`FIELD01 fullscreen page fallback ${mode} preserves cart and pending UNKNOWN`, async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 })
  await page.addInitScript(mode => {
    Object.defineProperty(document, 'fullscreenEnabled', { configurable: true, value: mode !== 'unsupported' })
    Element.prototype.requestFullscreen = async () => { throw new Error('Denied by browser policy') }
  }, mode)
  const { calls, errors } = await open(page, '/menu', { pending: true })
  const before = await page.evaluate(code => ({ cart: localStorage.getItem(`cart_${code}`), pending: localStorage.getItem(`menu_submission_v1_${code}`) }), code)
  await page.getByRole('button', { name: 'Enter fullscreen', exact: true }).click()
  await expect(page.locator('main')).toHaveAttribute('data-immersive', 'true')
  expect(await page.evaluate(() => document.fullscreenElement)).toBeNull()
  for (const size of [{ width: 600, height: 900 }, { width: 844, height: 390 }, { width: 1180, height: 820 }]) {
    await page.setViewportSize(size)
    const exit = page.getByRole('button', { name: 'Exit fullscreen', exact: true })
    await expect(exit).toBeVisible()
    const bounds = await exit.boundingBox()
    expect(bounds!.width).toBeGreaterThanOrEqual(44); expect(bounds!.height).toBeGreaterThanOrEqual(44)
    expect(await page.evaluate(code => ({ cart: localStorage.getItem(`cart_${code}`), pending: localStorage.getItem(`menu_submission_v1_${code}`) }), code)).toEqual(before)
    await noHorizontalOverflow(page)
  }
  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click()
  await expect(page.locator('main')).toHaveAttribute('data-immersive', 'false')
  await page.getByRole('button', { name: 'Enter fullscreen', exact: true }).click(); await page.keyboard.press('Escape')
  await expect(page.locator('main')).toHaveAttribute('data-immersive', 'false')
  expect(await page.evaluate(code => ({ cart: localStorage.getItem(`cart_${code}`), pending: localStorage.getItem(`menu_submission_v1_${code}`) }), code)).toEqual(before)
  expect(calls.filter(c => c.path === '/api/public/orders')).toHaveLength(0); expect(errors).toEqual([])
})

test('FIELD01 native fullscreen attempt and browser exit retain mounted business state', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1180, height: 820 }); const { calls, errors } = await open(page)
  const before = await page.evaluate(code => localStorage.getItem(`cart_${code}`), code)
  const enabled = await page.evaluate(() => document.fullscreenEnabled)
  await page.getByRole('button', { name: 'Enter fullscreen', exact: true }).click()
  await expect(page.locator('main')).toHaveAttribute('data-immersive', 'true')
  const native = await page.evaluate(() => Boolean(document.fullscreenElement))
  await testInfo.attach('native-fullscreen-observation', { body: JSON.stringify({ enabled, native, browser: testInfo.project.name, realDevice: false }), contentType: 'application/json' })
  if (native) await page.evaluate(() => document.exitFullscreen())
  else await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click()
  await expect(page.locator('main')).toHaveAttribute('data-immersive', 'false')
  expect(await page.evaluate(code => localStorage.getItem(`cart_${code}`), code)).toBe(before)
  expect(calls.filter(c => c.path === '/api/public/orders')).toHaveLength(0); expect(errors).toEqual([])
})

for (const size of [{width:820,height:1180},{width:1180,height:820},{width:1920,height:1080}]) test(`FIELD01 before-after actual component comparison ${size.width}`, async ({ browser, browserName }) => {
  const context = await browser.newContext({viewport:size,locale:'en-US'})
  const before = await context.newPage(), after = await context.newPage()
  await open(before, '/menu', {variant:'baseline',images:true}); await open(after, '/menu', {images:true})
  for (const [page, label] of [[before,'before'],[after,'after']] as const) {
    await page.locator('[class$="_catalog"]').evaluate(el => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 72))
    await expect.poll(() => page.locator('[class$="_productImage"] img').first().evaluate(i => (i as HTMLImageElement).naturalWidth)).toBe(600)
    await capture(page, `FIELD01-${label}-${size.width}`, browserName)
  }
  const bounds = await after.locator('[class$="_productImage"]').first().boundingBox()
  expect(bounds!.width / bounds!.height).toBeCloseTo(4/3,2)
  if(size.width===1920) expect((await after.locator('main').boundingBox())!.width).toBeGreaterThan((await before.locator('main').boundingBox())!.width)
  await context.close()
})
