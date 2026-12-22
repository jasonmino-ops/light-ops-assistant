import { test, expect, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'

// ES-DESKTOP-POS-SESSION-CLEAR-01: a refused request may clear only the POS session it used.
// The real cashier component with synthetic HTTP: no server, database, store or hardware.
const origin = 'http://127.0.0.1:55474', KEY = 'cashier:posDeviceToken:SYNTHETIC'
const OLD = 'old-session', NEW = 'new-session'
const modules = new Map<string, string>()
test.use({ baseURL: origin, extraHTTPHeaders: {}, viewport: { width: 1440, height: 900 } })
test.beforeAll(async () => {
  const out = mkdtempSync(join(tmpdir(), 'session-clear-'))
  const built = await build({ absWorkingDir: process.cwd(), nodePaths: [resolve('node_modules')],
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `import React from 'react'; import {createRoot} from 'react-dom/client';
      import Cashier from './app/cashier/page'; createRoot(document.getElementById('root')).render(<Cashier/>);` },
    plugins: [{ name: 'navigation', setup(b) {
      b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: 'navigation', namespace: 'synthetic' }))
      b.onLoad({ filter: /.*/, namespace: 'synthetic' }, () => ({ contents: `const router={push(){},replace(){},refresh(){}};export const useRouter=()=>router;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);` }))
    } }], bundle: true, splitting: true, format: 'esm', platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' }, outdir: out, entryNames: 'harness', chunkNames: 'chunks/[name]-[hash]', write: false, logLevel: 'silent' })
  for (const f of built.outputFiles) modules.set('/' + relative(out, f.path).replaceAll('\\', '/'), f.text)
})

type Request = { path: string; token: string; operator: string; status: number }
type Options = {
  food?: boolean
  session?: string | null
  selection?: 'ACCOUNT' | 'DEVICE'
  /** Status for a request to one of the guarded endpoints, given the session it carried. */
  answer: (token: string, path: string) => number
  /** Runs while the matching request is in flight, before it is answered. */
  during?: (page: Page, request: { path: string; token: string }) => Promise<void> | void
}
const GUARDED = ['/api/cashier/access', '/api/records', '/api/cashier/sales']
async function open(page: Page, o: Options) {
  const seen: Request[] = []
  let documents = 0
  await page.addInitScript(({ key, session, selection }) => {
    ;(window as any).eshopDesktopRuntime = { isDesktop: true, windowRole: 'employee' }
    if (sessionStorage.getItem('seeded')) return
    sessionStorage.setItem('seeded', '1')
    if (session) localStorage.setItem(key, session)
    if (selection) sessionStorage.setItem('cashier:desktopOperatorSelection:SYNTHETIC', selection)
    localStorage.setItem('cashier:shiftStart:SYNTHETIC', new Date(Date.now() - 3600000).toISOString())
    localStorage.setItem('cashier:shiftOperator:SYNTHETIC', 'Test operator')
  }, { key: KEY, session: o.session === undefined ? OLD : o.session, selection: o.selection })
  await page.route('**/*', async (r) => {
    const u = new URL(r.request().url())
    if (u.origin !== origin) return r.abort()
    const m = modules.get(u.pathname)
    if (m) return r.fulfill({ contentType: 'text/javascript', body: m })
    if (!u.pathname.startsWith('/api/')) {
      // The next document is still on its way when the old page's request is answered.
      if (++documents > 1) await new Promise((done) => setTimeout(done, 400))
      return r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body style="margin:0"><div id="root"></div><script type="module" src="/harness.js"></script></body></html>' })
    }
    if (GUARDED.includes(u.pathname)) {
      const headers = r.request().headers(), token = headers['x-pos-device-token'] ?? ''
      await o.during?.(page, { path: u.pathname, token })
      const status = o.answer(token, u.pathname)
      seen.push({ path: u.pathname, token, operator: headers['x-pos-operator-source'] ?? '', status })
      if (status !== 200) return r.fulfill({ status, json: { error: status === 403 ? 'POS_DEVICE_UNAUTHORIZED' : 'UNAVAILABLE' } }).catch(() => {})
      return r.fulfill({ json: u.pathname === '/api/records' ? { items: [], total: 0 } : { ok: true } }).catch(() => {})
    }
    if (u.pathname === '/api/cashier/store') return r.fulfill({ json: { tenantId: 't', storeId: 's', storeCode: 'SYNTHETIC', storeName: 'Synthetic', currencyCode: 'USD', businessType: o.food ? 'FOOD' : 'RETAIL',
      products: [{ id: 'p', name: 'Test item', barcode: '12345', sku: 'SKU', sellPrice: '10', status: 'ACTIVE', categoryId: 'c', updatedAt: new Date().toISOString() }], categories: [{ id: 'c', name: 'Cat', parentId: null, sortOrder: 0 }] } })
    if (u.pathname === '/api/dine-in/eligibility') return r.fulfill({ json: { eligible: !!o.food, reasons: o.food ? [] : ['BUSINESS_TYPE_NOT_FOOD'], recoveryAvailable: true, hasActiveMeals: false, store: { code: 'SYNTHETIC', currencyCode: 'USD' } } })
    if (u.pathname === '/api/cashier/device-authorization/start') return r.fulfill({ json: { requestId: 'r', authorizeUrl: origin + '/x', storeName: 'Synthetic', deviceName: 'd' } })
    if (u.pathname === '/api/cashier/device-authorization/status') return r.fulfill({ json: { status: 'PENDING' } })
    if (/orders|pending/.test(u.pathname)) return r.fulfill({ json: [] })
    return r.fulfill({ json: {} })
  })
  await page.goto('/desktop/pos?mode=pos&storeCode=SYNTHETIC&lang=zh')
  return { seen, documents: () => documents, sent: (path: string) => seen.filter((s) => s.path === path) }
}
const saved = (page: Page) => page.evaluate((key) => localStorage.getItem(key), KEY)
/** Another window saves a session; this page is not reloaded. */
const save = (page: Page, token: string | null) => page.evaluate(([key, value]) => { if (value === null) localStorage.removeItem(key!); else localStorage.setItem(key!, value) }, [KEY, token] as const)
/** The Desktop shell saves this start's session and asks for a reload (desktop/src/preload/employeePreload.ts). */
const handOff = (page: Page) => page.evaluate(([key, value]) => { localStorage.setItem(key, value); location.reload() }, [KEY, NEW] as const)
const once = (run: (page: Page) => Promise<unknown>, path: string) => { let done = false; return async (page: Page, r: { path: string; token: string }) => { if (done || r.path !== path || r.token !== OLD) return; done = true; await run(page) } }
const onlyNew = (token: string) => (token === NEW ? 200 : 403)
const item = (page: Page) => page.getByText('Test item').first()
const needsAuthorization = (page: Page) => page.getByText('本机尚未授权为收银机')
const settled = (page: Page) => page.waitForTimeout(900)
const report = (page: Page) => page.getByRole('button', { name: '查看交班报表', exact: true })
async function payCash(page: Page) {
  await page.getByRole('textbox', { name: 'Scanner input' }).pressSequentially('12345')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: '✓ 确认本单', exact: true }).click()
  await page.getByRole('button', { name: '确认本单，选择收款方式' }).click()
  await page.getByRole('button', { name: /现金|CASH/ }).first().click()
  for (const digit of ['1', '0']) await page.getByRole('button', { name: digit, exact: true }).click()
  await page.getByRole('button', { name: '确认现金已收款，完成销售' }).click()
}

test.describe('startup check', () => {
  for (const food of [false, true]) test(`${food ? 'FOOD' : 'RETAIL'}: the previous session is refused after the shell saved a new one`, async ({ page }) => {
    const s = await open(page, { food, answer: onlyNew, during: once(handOff, '/api/cashier/access') })
    await expect(item(page)).toBeVisible()
    expect(await saved(page)).toBe(NEW)
    await expect(needsAuthorization(page)).toHaveCount(0)
    expect(s.sent('/api/cashier/access').at(-1)).toMatchObject({ token: NEW, status: 200 })
    await settled(page)
    expect(s.documents()).toBeLessThanOrEqual(3)
  })

  test('a new session saved without a reload is checked next, never left loading', async ({ page }) => {
    const s = await open(page, { answer: onlyNew, during: once((p) => save(p, NEW), '/api/cashier/access') })
    await expect(item(page)).toBeVisible()
    expect(await saved(page)).toBe(NEW)
    await settled(page)
    expect(s.documents()).toBe(2)
    expect(s.sent('/api/cashier/access').map((r) => r.token)).toEqual([OLD, NEW])
  })

  test('a new session that is refused too is cleared after one more check', async ({ page }) => {
    const s = await open(page, { answer: () => 403, during: once((p) => save(p, NEW), '/api/cashier/access') })
    await expect(needsAuthorization(page)).toBeVisible()
    await settled(page)
    expect(await saved(page)).toBeNull()
    expect(s.documents()).toBe(2)
    expect(s.sent('/api/cashier/access').map((r) => r.token)).toEqual([OLD, NEW])
  })

  test('each further check needs another saved session, so refusals end', async ({ page }) => {
    const next: Record<string, string> = { [OLD]: 'session-2', 'session-2': 'session-3', 'session-3': 'session-4' }
    const s = await open(page, { answer: () => 403, during: async (p, r) => { if (next[r.token]) await save(p, next[r.token]) } })
    await expect(needsAuthorization(page)).toBeVisible()
    await settled(page)
    expect(await saved(page)).toBeNull()
    expect(s.sent('/api/cashier/access').map((r) => r.token)).toEqual([OLD, 'session-2', 'session-3', 'session-4'])
    expect(s.documents()).toBe(4)
  })

  test('a page that started without a session neither clears nor reloads for one saved meanwhile', async ({ page }) => {
    let saving = false
    const s = await open(page, { session: null, answer: onlyNew, during: async (p, r) => { if (r.path === '/api/cashier/access' && !saving) { saving = true; await save(p, NEW) } } })
    await expect.poll(() => s.sent('/api/cashier/access').length).toBe(1)
    await settled(page)
    expect(await saved(page)).toBe(NEW)
    expect(s.documents()).toBe(1)
  })

  test('a session removed meanwhile leads to authorization, never left loading', async ({ page }) => {
    const s = await open(page, { answer: onlyNew, during: once((p) => save(p, null), '/api/cashier/access') })
    await expect(needsAuthorization(page)).toBeVisible()
    expect(await saved(page)).toBeNull()
    expect(s.documents()).toBe(1)
  })

  for (const status of [401, 403]) test(`a session that is really invalid (${status}) is still cleared at once`, async ({ page }) => {
    const s = await open(page, { answer: () => status })
    await expect(needsAuthorization(page)).toBeVisible()
    await settled(page)
    expect(await saved(page)).toBeNull()
    expect(s.documents()).toBe(1)
    expect(s.sent('/api/cashier/access')).toHaveLength(1)
    await expect(item(page)).toHaveCount(0)
  })

  test('a valid session opens normally', async ({ page }) => {
    const s = await open(page, { answer: () => 200 })
    await expect(item(page)).toBeVisible()
    expect(await saved(page)).toBe(OLD)
    expect(s.documents()).toBe(1)
  })

  test('a server failure is no refusal: nothing is cleared or reloaded', async ({ page }) => {
    const s = await open(page, { answer: () => 503, during: once((p) => save(p, NEW), '/api/cashier/access') })
    await expect(item(page)).toBeVisible()
    await settled(page)
    expect(await saved(page)).toBe(NEW)
    expect(s.documents()).toBe(1)
  })
})

test.describe('an action refused while the cashier is open', () => {
  test('shift report: the session the shell saved meanwhile survives', async ({ page }) => {
    await open(page, { answer: (t, path) => (path === '/api/records' && t === OLD ? 403 : 200), during: once(handOff, '/api/records') })
    await report(page).click()
    await expect.poll(() => saved(page).catch(() => null)).toBe(NEW)
    await settled(page)
    await expect(item(page)).toBeVisible()
    expect(await saved(page)).toBe(NEW)
  })

  for (const selection of ['DEVICE', 'ACCOUNT'] as const) test(`cash sale as ${selection}: refused once, not resent by itself, and the operator stays the same on retry`, async ({ page }) => {
    const s = await open(page, { selection, answer: (t, path) => (path === '/api/cashier/sales' && t === OLD ? 403 : 200), during: once((p) => save(p, NEW), '/api/cashier/sales') })
    await payCash(page)
    await expect.poll(() => s.sent('/api/cashier/sales').length).toBe(1)
    await settled(page)
    expect(s.sent('/api/cashier/sales')).toEqual([{ path: '/api/cashier/sales', token: OLD, operator: selection, status: 403 }])
    expect(await saved(page)).toBe(NEW)
    expect(s.documents()).toBe(1)
    await page.getByRole('button', { name: '确认现金已收款，完成销售' }).click()
    await expect.poll(() => s.sent('/api/cashier/sales').length).toBe(2)
    expect(s.sent('/api/cashier/sales')[1]).toEqual({ path: '/api/cashier/sales', token: NEW, operator: selection, status: 200 })
  })

  test('two requests of the previous session refused one after the other: the new one survives both', async ({ page }) => {
    const s = await open(page, { answer: (t, path) => (path !== '/api/cashier/access' && t === OLD ? 403 : 200), during: async (p, r) => {
      if (r.path === '/api/records') return save(p, NEW)
      if (r.path !== '/api/cashier/sales') return
      await report(p).evaluate((button) => (button as HTMLElement).click())
      await expect.poll(() => s.sent('/api/records').length).toBe(1)
      await p.waitForTimeout(300)
    } })
    await payCash(page)
    await expect.poll(() => s.sent('/api/cashier/sales').length).toBe(1)
    await settled(page)
    expect(s.seen.filter((r) => r.status === 403).map((r) => [r.path, r.token])).toEqual([['/api/records', OLD], ['/api/cashier/sales', OLD]])
    expect(await saved(page)).toBe(NEW)
    expect(s.documents()).toBe(1)
  })

  test('the session in use is really refused: cleared at once', async ({ page }) => {
    const s = await open(page, { answer: (_, path) => (path === '/api/records' ? 403 : 200) })
    await report(page).click()
    await expect.poll(() => s.sent('/api/records').length).toBe(1)
    await expect.poll(() => saved(page)).toBeNull()
    expect(s.documents()).toBe(1)
  })

  for (const session of [OLD, null]) test(`a session saved by another window is itself refused (page had ${session ? 'another' : 'none'}): cleared by the second refusal`, async ({ page }) => {
    const s = await open(page, { session, answer: (_, path) => (path === '/api/records' ? 403 : 200) })
    await expect(report(page)).toBeVisible()
    await save(page, NEW)
    const after: (string | null)[] = []
    for (let i = 1; i <= 2; i += 1) {
      await report(page).click()
      await expect.poll(() => s.sent('/api/records').length).toBe(i)
      await page.waitForTimeout(300)
      after.push(await saved(page))
      await page.getByRole('button', { name: '关闭', exact: true }).first().click()
    }
    expect(after).toEqual([NEW, null])
  })
})
