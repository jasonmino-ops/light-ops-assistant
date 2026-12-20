/**
 * ES-DINE-IN-FLOORPLAN-01 — the real dine-in page (React, bundled with esbuild)
 * against synthetic HTTP. Covers: stores without a plan keep the card view, the
 * owner editor with mouse and real touch input, saving with version guards,
 * conflict recovery, and that a table tap on the plan runs the existing actions.
 */
import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test, type Page, type Route } from '@playwright/test'
import { build } from 'esbuild'

const origin = 'http://127.0.0.1:55474'
let bundle = ''
let styles = ''
test.use({ baseURL: origin, extraHTTPHeaders: {} })

test.beforeAll(async () => {
  // CSS modules (the tablet panel) need an output file, as in tests/tablet-order-ui.spec.ts.
  const outfile = join(mkdtempSync(join(tmpdir(), 'floor-plan-')), 'harness.js')
  await build({
    stdin: { contents: `
      import {createRoot} from 'react-dom/client';
      import DineInPage from './app/desktop/dine-in/page';
      createRoot(document.getElementById('root')).render(<DineInPage/>);
    `, resolveDir: process.cwd(), loader: 'tsx' },
    plugins: [{ name: 'synthetic-navigation', setup(builder) {
      builder.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'synthetic' }))
      builder.onLoad({ filter: /.*/, namespace: 'synthetic' }, () => ({ contents: 'const router={push(){},replace(){}};export const useRouter=()=>router;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);' }))
    } }],
    platform: 'browser', jsx: 'automatic', bundle: true, outfile, logLevel: 'silent',
    define: { 'process.env.NEXT_PUBLIC_PUBLIC_SITE_URL': JSON.stringify(origin),
      'process.env.PUBLIC_SITE_URL': 'undefined', 'process.env.NEXT_PUBLIC_APP_URL': 'undefined' },
  })
  bundle = readFileSync(outfile, 'utf8')
  try { styles = readFileSync(outfile.replace(/\.js$/, '.css'), 'utf8') } catch { styles = '' }
})

const openedAt = new Date(Date.now() - 25 * 60_000).toISOString()
const TABLES = [
  { id: 't1', name: '1号桌', areaKind: 'HALL', isActive: true, sortOrder: 1, meal: null },
  { id: 't2', name: '2号桌', areaKind: 'HALL', isActive: true, sortOrder: 2, meal: null },
  { id: 't3', name: '3号桌', areaKind: 'HALL', isActive: true, sortOrder: 3, meal: { mealId: 'meal-3', state: 'OPEN', guestCount: 4, openedAt, billNo: null, unpaidAmount: '36.50', batchCount: 2, pendingNoticeCount: 0 } },
  { id: 'r1', name: '101包厢', areaKind: 'ROOM', isActive: true, sortOrder: 1, meal: { mealId: 'meal-r1', state: 'PAID', guestCount: 8, openedAt, billNo: 'S-1', unpaidAmount: '0.00', batchCount: 3, pendingNoticeCount: 0 } },
  { id: 't9', name: '9号桌', areaKind: 'HALL', isActive: false, sortOrder: 9, meal: null },
]

type Layout = { schema: 1; canvas: { cols: number; rows: number }; tables: { tableId: string; x: number; y: number; w: number; h: number; shape: string }[]; elements: { id: string; kind: string; x: number; y: number; w: number; h: number; label: string }[] }
const SAVED: Layout = {
  schema: 1,
  canvas: { cols: 48, rows: 30 },
  tables: [
    { tableId: 't1', x: 4, y: 4, w: 6, h: 6, shape: 'SQUARE' },
    { tableId: 't2', x: 14, y: 4, w: 6, h: 6, shape: 'SQUARE' },
    { tableId: 't3', x: 24, y: 4, w: 6, h: 6, shape: 'ROUND' },
    { tableId: 'r1', x: 34, y: 4, w: 10, h: 6, shape: 'RECT' },
  ],
  elements: [{ id: 'wall-1', kind: 'WALL', x: 0, y: 0, w: 48, h: 0.5, label: '' }],
}

type Server = { floorGets: number; posts: { baseVersion: number; layout: Layout }[]; businessWrites: string[]; mealReads: string[] }
type Options = { role?: 'OWNER' | 'STAFF'; layout?: Layout | null; version?: number; floor?: 'ok' | 'abort' | 'unavailable'; getDelayMs?: number; onPost?: (body: { baseVersion: number; layout: Layout }, stored: { layout: Layout | null; version: number }) => { status: number; json: unknown } | undefined }

async function serve(page: Page, options: Options = {}): Promise<Server> {
  const server: Server = { floorGets: 0, posts: [], businessWrites: [], mealReads: [] }
  let stored = { layout: options.layout ?? null, version: options.version ?? (options.layout ? 1 : 0) }
  await page.route('**/*', async (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/harness.js') return route.fulfill({ contentType: 'text/javascript', body: bundle })
    if (url.pathname === '/harness.css') return route.fulfill({ contentType: 'text/css', body: styles })
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<html><head><link rel="stylesheet" href="/harness.css"/></head><body style="margin:0"><div id="root"></div><script src="/harness.js"></script></body></html>' })
    if (url.pathname === '/api/dine-in/eligibility') return route.fulfill({ json: {
      eligible: true, reasons: [], recoveryAvailable: true, hasActiveMeals: true, role: options.role ?? 'OWNER', operatorSource: 'ACCOUNT',
      store: { code: 'FIXTURE', name: 'Fixture store', currencyCode: 'USD', printKitchenTicket: true },
    } })
    if (url.pathname === '/api/dine-in/tables' && request.method() === 'GET') return route.fulfill({ json: { tables: TABLES, recoverable: { items: [], hasMore: false, nextCursor: null } } })
    if (url.pathname === '/api/dine-in/floor-layout') {
      if (options.floor === 'abort') return route.abort()
      if (options.floor === 'unavailable') return route.fulfill({ json: { layout: null, version: 0, updatedAt: null, storage: 'UNAVAILABLE' } })
      if (request.method() === 'GET') {
        server.floorGets += 1
        if (options.getDelayMs) await new Promise((resolve) => setTimeout(resolve, options.getDelayMs))
        return route.fulfill({ json: { ...stored, updatedAt: null, storage: 'READY' } })
      }
      const body = request.postDataJSON() as { baseVersion: number; layout: Layout }
      server.posts.push(body)
      const answer = options.onPost?.(body, stored)
      if (answer) return route.fulfill({ status: answer.status, json: answer.json })
      stored = { layout: body.layout, version: stored.version + 1 }
      return route.fulfill({ json: { ...stored, updatedAt: new Date().toISOString(), storage: 'READY' } })
    }
    if (url.pathname.startsWith('/api/dine-in/sessions/') && request.method() === 'GET') {
      server.mealReads.push(url.pathname)
      return route.fulfill({ status: 404, json: { error: 'MEAL_NOT_FOUND' } })
    }
    if (url.pathname.startsWith('/api/') && request.method() !== 'GET') server.businessWrites.push(url.pathname)
    return route.abort()
  })
  return server
}

async function cellOf(page: Page) {
  const canvas = page.locator('[data-floor-canvas]')
  const box = (await canvas.boundingBox())!
  const cols = await page.evaluate(() => Number(document.querySelector('[data-stepper="canvas-cols"] span:nth-of-type(1)')?.textContent) || 48)
  return { box, cell: box.width / cols }
}

test('a store without a saved plan keeps exactly the card view; staff see no new controls', async ({ page }) => {
  const server = await serve(page, { role: 'STAFF', layout: null })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/?storeCode=FIXTURE')
  await expect(page.getByRole('button', { name: /1号桌/ })).toBeVisible()
  await expect(page.locator('[data-floor-canvas]')).toHaveCount(0)
  await expect(page.getByRole('button', { name: '平面图', exact: true })).toHaveCount(0)
  await expect(page.locator('[data-floor-edit]')).toHaveCount(0)
  await page.waitForTimeout(1500)
  // Read once when the overview opens: no polling of the plan.
  expect(server.floorGets).toBe(1)
})

test('when the plan cannot be read, or storage is not migrated yet, the owner keeps the card view', async ({ page }) => {
  for (const floor of ['abort', 'unavailable'] as const) {
    await page.unrouteAll()
    await serve(page, { floor })
    await page.goto('/?storeCode=FIXTURE')
    await expect(page.getByRole('button', { name: /2号桌/ })).toBeVisible()
    await expect(page.locator('[data-floor-edit]')).toHaveCount(0)
    await expect(page.locator('[data-floor-canvas]')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '编辑桌台' })).toBeVisible()
  }
})

test('owner sets up a plan with the mouse, saves version 1, and plan taps run the existing table actions', async ({ page }) => {
  const server = await serve(page, { layout: null })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/?storeCode=FIXTURE')
  await page.locator('[data-floor-edit]').click()
  await expect(page.getByText('布局编辑中')).toBeVisible()
  // The default plan places every active table; the disabled one stays out.
  for (const name of ['1号桌', '2号桌', '3号桌', '101包厢']) await expect(page.locator(`[data-floor-canvas="edit"] [data-floor-table="${name}"]`)).toBeVisible()
  await expect(page.locator('[data-floor-table="9号桌"]')).toHaveCount(0)

  const { cell } = await cellOf(page)
  const table = page.locator('[data-floor-canvas="edit"] [data-floor-table="1号桌"]')
  const start = (await table.boundingBox())!
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
  await page.mouse.down()
  await page.mouse.move(start.x + start.width / 2 + cell * 1.5, start.y + start.height / 2 + cell * 1.5, { steps: 6 })
  await page.mouse.move(start.x + start.width / 2 + cell * 3, start.y + start.height / 2 + cell * 2, { steps: 6 })
  await page.mouse.up()
  // Selected: the inspector offers shape and size; the arrow key nudges by one cell.
  await page.getByRole('button', { name: '圆桌', exact: true }).click()
  await page.getByRole('button', { name: '宽 +', exact: true }).click()
  // Arrow keys act on the canvas only: tap the table again to give the canvas focus.
  await table.click()
  await page.keyboard.press('ArrowDown')
  await page.locator('[data-add-element="CASHIER"]').click()

  await page.locator('[data-floor-save]').click()
  await expect(page.locator('[data-floor-canvas="business"]')).toBeVisible()
  expect(server.posts).toHaveLength(1)
  const [{ baseVersion, layout }] = server.posts
  expect(baseVersion).toBe(0)
  const t1 = layout.tables.find((p) => p.tableId === 't1')!
  // Default spot (2,2) + 3 right, 2 down by drag, 1 down by key; grid snap keeps whole cells.
  expect(t1).toEqual({ tableId: 't1', x: 5, y: 5, w: 5, h: 4, shape: 'ROUND' })
  expect(layout.elements.filter((e) => e.kind === 'CASHIER')).toHaveLength(2)
  expect(layout.tables.map((p) => p.tableId).sort()).toEqual(['r1', 't1', 't2', 't3'])

  // Business mode: status counts and the view switch appear only now that a plan exists.
  await expect(page.locator('[data-floor-stats]')).toContainText('空闲 2')
  await expect(page.locator('[data-floor-stats]')).toContainText('用餐中 1')
  await expect(page.locator('[data-floor-stats]')).toContainText('待清台 1')
  await page.locator('[data-floor-canvas="business"] [data-floor-table="2号桌"]').click()
  await expect(page.getByRole('dialog', { name: '开桌' })).toContainText('2号桌')
  await page.getByRole('dialog', { name: '开桌' }).getByRole('button', { name: '取消' }).click()
  await page.locator('[data-floor-canvas="business"] [data-floor-table="3号桌"]').click()
  await expect.poll(() => server.mealReads).toContain('/api/dine-in/sessions/meal-3')
  expect(server.businessWrites).toEqual([])
})

test('the view choice is remembered per terminal and the hall / room filter dims the other area', async ({ page }) => {
  await serve(page, { layout: SAVED })
  await page.goto('/?storeCode=FIXTURE')
  await expect(page.locator('[data-floor-canvas="business"]')).toBeVisible()
  await page.getByRole('button', { name: '包厢', exact: true }).click()
  await expect(page.locator('[data-floor-table="1号桌"]')).toHaveCSS('opacity', '0.25')
  await expect(page.locator('[data-floor-table="101包厢"]')).toHaveCSS('opacity', '1')
  await page.getByRole('button', { name: '卡片视图', exact: true }).click()
  await expect(page.locator('[data-floor-canvas]')).toHaveCount(0)
  await page.reload()
  await expect(page.getByRole('button', { name: /101包厢/ })).toBeVisible()
  await expect(page.locator('[data-floor-canvas]')).toHaveCount(0)
  await page.getByRole('button', { name: '平面图', exact: true }).click()
  await expect(page.locator('[data-floor-canvas="business"]')).toBeVisible()
})

test('tables added after the plan was saved stay reachable below the plan', async ({ page }) => {
  await serve(page, { layout: { ...SAVED, tables: SAVED.tables.filter((p) => p.tableId !== 't2') } })
  await page.goto('/?storeCode=FIXTURE')
  const tray = page.locator('[data-floor-unplaced]')
  await expect(tray).toContainText('2号桌')
  await tray.getByRole('button', { name: /2号桌/ }).click()
  await expect(page.getByRole('dialog', { name: '开桌' })).toContainText('2号桌')
})

test.describe('touch screen', () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 600 } })

  test('a finger drags and resizes a table; a conflicting save keeps the draft and offers the latest plan', async ({ page }) => {
    let conflictOnce = true
    const server = await serve(page, {
      layout: SAVED, version: 3,
      onPost: (body, stored) => {
        // Another terminal saved version 4 just before this one.
        if (conflictOnce && body.baseVersion === 3) { conflictOnce = false; stored.version = 4; return { status: 409, json: { error: 'LAYOUT_VERSION_CONFLICT', details: { version: 4 } } } }
        return undefined
      },
    })
    await page.goto('/?storeCode=FIXTURE')
    await page.locator('[data-floor-edit]').tap()
    await expect(page.locator('[data-floor-canvas="edit"]')).toBeVisible()
    const cdp = await page.context().newCDPSession(page)
    const { cell } = await cellOf(page)
    const touchDrag = async (from: { x: number; y: number }, by: { x: number; y: number }) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] })
      for (let i = 1; i <= 8; i += 1) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + (by.x * i) / 8, y: from.y + (by.y * i) / 8 }] })
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    }
    const table = page.locator('[data-floor-canvas="edit"] [data-floor-table="2号桌"]')
    const box = (await table.boundingBox())!
    await touchDrag({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, { x: 0, y: cell * 10 })
    const handle = table.locator('[data-resize-handle]')
    await expect(handle).toBeVisible()
    const h = (await handle.boundingBox())!
    await touchDrag({ x: h.x + h.width / 2, y: h.y + h.height / 2 }, { x: cell * 2, y: cell * 2 })

    const canvas = page.locator('[data-floor-canvas="edit"]')
    const offset = async () => { const a = (await table.boundingBox())!; const c = (await canvas.boundingBox())!; return { x: Math.round(a.x - c.x), y: Math.round(a.y - c.y), w: Math.round(a.width), h: Math.round(a.height) } }
    const moved = await offset()
    await page.locator('[data-floor-save]').tap()
    await expect(page.getByRole('alert')).toContainText('其他终端')
    expect(server.posts[0].layout.tables.find((p) => p.tableId === 't2')).toEqual({ tableId: 't2', x: 14, y: 14, w: 8, h: 8, shape: 'SQUARE' })
    // The refused draft is still on screen, where the finger left it.
    expect(await offset()).toEqual(moved)
    await page.getByRole('button', { name: '加载最新布局' }).tap()
    await expect(page.getByRole('alert')).toHaveCount(0)
    await page.locator('[data-floor-save]').tap()
    await expect(page.locator('[data-floor-canvas="business"]')).toBeVisible()
    expect(server.posts).toHaveLength(2)
    expect(server.posts[1].baseVersion).toBe(4)
    expect(server.businessWrites).toEqual([])
  })
})

test('returning to the table list draws the last plan at once, before the network answers', async ({ page }) => {
  const server = await serve(page, { layout: SAVED, getDelayMs: 2500 })
  await page.goto('/?storeCode=FIXTURE')
  await expect(page.locator('[data-floor-canvas="business"]')).toBeVisible({ timeout: 6000 })
  await page.reload()
  // The cached plan is on screen well before the delayed read returns: no card flash under a finger.
  await expect(page.locator('[data-floor-canvas="business"]')).toBeVisible({ timeout: 1000 })
  await expect(page.locator('[data-floor-canvas="business"] [data-floor-table="2号桌"]')).toBeVisible()
  expect(server.floorGets).toBe(2)
})

test('a table covered by another stays reachable from the list below the plan', async ({ page }) => {
  // 3号桌 (open meal) sits exactly under 1号桌.
  const covered = { ...SAVED, tables: SAVED.tables.map((p) => (p.tableId === 't1' ? { ...p, x: 24, y: 4, w: 6, h: 6 } : p)) }
  const server = await serve(page, { layout: covered })
  await page.goto('/?storeCode=FIXTURE')
  const tray = page.locator('[data-floor-unplaced]')
  await expect(tray).toContainText('3号桌')
  await expect(tray).toContainText('1号桌')
  await tray.getByRole('button', { name: /3号桌/ }).click()
  await expect.poll(() => server.mealReads).toContain('/api/dine-in/sessions/meal-3')
})

test('editor: Delete from a toolbar button keeps the table, Delete on the canvas removes it; cancel asks once more', async ({ page }) => {
  await serve(page, { layout: SAVED })
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.goto('/?storeCode=FIXTURE')
  await page.locator('[data-floor-edit]').click()
  const t1 = page.locator('[data-floor-canvas="edit"] [data-floor-table="1号桌"]')
  await t1.click()
  await page.getByRole('button', { name: '宽 +', exact: true }).click()
  await page.keyboard.press('Delete')
  await page.keyboard.press('Backspace')
  await expect(t1).toBeVisible()
  await t1.click()
  await page.keyboard.press('Delete')
  await expect(t1).toHaveCount(0)
  await expect(page.locator('[data-floor-unplaced-edit]')).toContainText('1号桌')
  await page.locator('[data-floor-cancel]').click()
  await expect(page.locator('[data-floor-cancel]')).toHaveText('放弃修改？')
  await expect(page.locator('[data-floor-canvas="edit"]')).toBeVisible()
  await page.locator('[data-floor-cancel]').click()
  await expect(page.locator('[data-floor-canvas="business"]')).toBeVisible()
  await expect(page.locator('[data-floor-canvas="business"] [data-floor-table="1号桌"]')).toBeVisible()
})

test.describe('dining product search', () => {
  test.use({ hasTouch: true })

  for (const width of [1024, 390]) test(`catalog errors and offline recovery keep the click target at ${width}px`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 600 })
    const server = await serve(page)
    await page.addInitScript(() => {
      Object.assign(window, { eshopDesktopRuntime: { isDesktop: true }, eshopV3Printing: {} })
    })
    await page.route('**/api/dine-in/sessions?*', route => route.fulfill({ json: { mealId: 'm1' } }))
    await page.route('**/api/dine-in/sessions/m1?*', route => route.fulfill({ json: { meal: {
      mealId: 'm1', table: TABLES[0], version: 1, state: 'OPEN', guestCount: 2, openedAt, unpaidAmount: '0.00',
      unpaidLineCount: 0, batches: [], externalPaymentStatus: null, noSendEvidence: { orderSeqs: [], voidSeqs: [] },
    } } }))
    await page.route('**/api/tablet-staff/submissions?*', route => route.fulfill({ json: { protocol: 1, outcome: 'OK', data: {
      tabletOrderingEnabled: true, configured: true, pendingCount: 0, overdueCount: 0, noticeUnsentCount: 0,
      noticeAttentionCount: 0, revision: 'test', csrfToken: 'test', operatorContext: 'test', serverNow: openedAt, oldestReceivedAt: null,
    } } }))
    let failCatalog!: () => void
    const delayed = new Promise<void>(resolve => { failCatalog = resolve })
    await page.route('**/api/cashier/store?*', route => route.fulfill({ json: {
      tenantId: 'tenant', storeId: 'store', storeCode: 'FIXTURE',
      products: ['牛肉', '鱼肉', '果汁'].map((name, i) => ({
        id: String(i), name, barcode: String(12345 + i), sellPrice: 3, status: 'ACTIVE', categoryId: ['food', 'child', 'bev'][i], updatedAt: openedAt,
      })),
      categories: [{ id: 'food', name: '热菜', parentId: null }, { id: 'child', name: '鱼类', parentId: 'food' }, { id: 'bev', name: '饮品', parentId: null }],
    } }))
    await page.route('**/api/cashier/store?*', async route => {
      await delayed
      await route.fulfill({ status: 503, json: {} })
    }, { times: 1 })
    await page.goto('/?storeCode=FIXTURE')
    await page.getByRole('button', { name: /1号桌/ }).click()
    await page.getByRole('button', { name: '确认开桌' }).click()
    const search = page.getByRole('textbox', { name: '搜索菜名或条码' })
    const clear = page.locator('.dining-picker-clear')
    const cards = page.locator('.dining-picker-card')
    const tablet = page.getByRole('button', { name: '平板待确认', exact: true })
    await expect(tablet).toBeVisible()
    await expect(clear).toHaveCount(0)
    const box = (await search.boundingBox())!
    // Use the original pointer coordinates. Locator clicks would retarget a displaced input.
    const x = box.x + box.width / 2, y = box.y + box.height / 2
    await page.mouse.move(x, y)
    failCatalog()
    await expect(page.getByRole('alert')).toContainText('菜单没有加载出来')
    await page.mouse.click(x, y)
    await expect(search).toBeFocused()
    await page.keyboard.insertText('牛')
    await context.setOffline(true)
    await expect(page.getByText(/网络已断开/)).toBeVisible()
    await expect(tablet).toBeHidden()
    expect(await search.boundingBox()).toEqual(box)
    await expect(search).toBeFocused()
    await context.setOffline(false)
    await expect(cards).toHaveCount(1)
    await expect(search).toHaveValue('牛')
    await expect(search).toBeFocused()
    await page.getByRole('alert').getByRole('button').click()
    expect(await search.boundingBox()).toEqual(box)
    // Even with a query, the label padding beside the clear button still focuses the input.
    for (const edge of [box.y - 1, box.y + box.height + 1]) {
      await page.mouse.click(box.x + box.width - 20, edge)
      await expect(search).toBeFocused()
      await expect(search).toHaveValue('牛')
    }
    await page.getByRole('button', { name: '热菜' }).tap()
    await clear.tap()
    await expect(search).toBeFocused()
    await expect(clear).toHaveCount(0)
    await expect(cards).toHaveCount(2)
    await page.keyboard.type('12346')
    await expect(cards).toHaveText([/鱼肉/])
    await clear.click()
    await expect(search).toBeFocused()
    await expect(search).toHaveValue('')
    await expect(cards).toHaveCount(2)
    await expect(page.getByRole('button', { name: '热菜' })).toHaveAttribute('aria-pressed', 'true')
    expect(server.businessWrites).toEqual([])
  })
})
