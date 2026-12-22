import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { build } from 'esbuild'
import Module from 'node:module'
import { mkdtempSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'

// ES-DESKTOP-OPERATOR-AUTOSELECT-01 — real /desktop/pos page, real
// OperatorBoundary and the real /api/operator-boundary GET handler with the
// real lib/desktop-pos-auth, lib/context and lib/session. Only Prisma is an
// in-memory fixture (any query outside the fixture fails the test), and the
// cashier, Desktop mode page and USB bridge are inert stubs; the cashier stub
// only echoes the headers posDeviceHeaders() sends. The owner web-session
// component is real, its server is simulated: refused unless a test turns it on. No server, no database, no production request, no FIELD claim.
const origin = 'http://127.0.0.1:55491'
const STORE = 'AUTOSEL'
const DEVICE_ID = 'desktop-device-1'
const DIALOG = '选择 Desktop 操作人'
const DEVICE_LABEL = '当前操作人 · OWNER（本机授权）'
const DAY = 86_400_000
const browserModules = new Map<string, string>()
test.use({ baseURL: origin, extraHTTPHeaders: {} })

type Row = Record<string, unknown>
type Where = Record<string, unknown>
type Kit = {
  GET: (req: unknown) => Promise<Response>
  NextRequest: new (url: string, init: { headers: Record<string, string> }) => unknown
  signPosDeviceToken: (input: Record<string, string>) => string
  hashPosDeviceToken: (token: string) => string
  signSession: (data: Record<string, string>) => string
}
let kit: Kit

const db = {
  store: [] as Row[], browserPosDevice: [] as Row[], userStoreRole: [] as Row[], tenant: [] as Row[], user: [] as Row[],
  failFindMany: false, failContextAt: null as number | null, contextLookups: 0, unexpected: [] as string[],
}

function matches(row: Row, where: Where): boolean {
  return Object.entries(where).every(([key, expected]) => {
    const actual = row[key]
    if (expected && typeof expected === 'object' && !(expected instanceof Date)) {
      const condition = expected as { gt?: unknown }
      if (Object.keys(condition).length === 1 && condition.gt instanceof Date) {
        return actual instanceof Date && actual.getTime() > condition.gt.getTime()
      }
      db.unexpected.push(`where.${key}=${JSON.stringify(expected)}`)
      return false
    }
    return actual === expected
  })
}
function pick(row: Row | undefined, select?: Record<string, boolean>) {
  if (!row) return null
  if (!select) return { ...row }
  return Object.fromEntries(Object.keys(select).map((key) => [key, row[key]]))
}
type Args = { where: Where; select?: Record<string, boolean>; take?: number }
function strict(name: string, methods: Record<string, (args: Args) => Promise<unknown>>) {
  return new Proxy(methods, {
    get(target, prop) {
      if (typeof prop !== 'string') return undefined
      if (prop in target) return target[prop]
      db.unexpected.push(`${name}.${prop}`)
      return async () => { throw new Error(`unexpected prisma ${name}.${prop}`) }
    },
  })
}
const fakePrisma = new Proxy({
  store: strict('store', { findUnique: async ({ where, select }) => pick(db.store.find((row) => matches(row, where)), select) }),
  browserPosDevice: strict('browserPosDevice', {
    findFirst: async ({ where, select }) => pick(db.browserPosDevice.find((row) => matches(row, where)), select),
  }),
  userStoreRole: strict('userStoreRole', {
    findFirst: async ({ where, select }) => pick(db.userStoreRole.find((row) => matches(row, where)), select),
    findMany: async ({ where, select, take }) => {
      if (db.failFindMany) throw new Error('synthetic findMany failure')
      return db.userStoreRole.filter((row) => matches(row, where)).slice(0, take ?? Infinity).map((row) => pick(row, select))
    },
  }),
  tenant: strict('tenant', {
    findUnique: async ({ where, select }) => {
      db.contextLookups += 1
      if (db.failContextAt !== null && db.contextLookups === db.failContextAt) throw new Error('synthetic context failure')
      return pick(db.tenant.find((row) => matches(row, where)), select)
    },
  }),
  user: strict('user', { findUnique: async ({ where, select }) => pick(db.user.find((row) => matches(row, where)), select) }),
} as Record<string, unknown>, {
  get(target, prop) {
    if (typeof prop !== 'string') return undefined
    if (prop in target) return target[prop]
    db.unexpected.push(`prisma.${prop}`)
    return undefined
  },
})

let tokens: { previous: string; run: string }
/** A credential issued `ageMs` ago, with its ACTIVE server session when it is Desktop-managed. */
function issue(options: { id?: string; ageMs?: number; issuedBy?: string }) {
  const now = Date.now
  try {
    Date.now = () => now() - (options.ageMs ?? 0)
    const token = kit.signPosDeviceToken({
      tenantId: 'tenant1', storeId: 'store1', storeCode: STORE, deviceId: DEVICE_ID, issuedBy: options.issuedBy ?? 'DESKTOP_DEVICE',
      ...(options.id ? { browserPosSessionId: options.id } : {}),
    })
    if (options.id) db.browserPosDevice.push({
      id: options.id, tenantId: 'tenant1', storeId: 'store1', browserDeviceId: DEVICE_ID, tokenHash: kit.hashPosDeviceToken(token),
      status: 'ACTIVE', activeSlot: 'ACTIVE', tokenExpiresAt: new Date(now() + DAY),
    })
    return token
  } finally {
    Date.now = now
  }
}
/** What POST /api/pos-session/desktop does: replace the active session with a new one. */
function issueRunSession() {
  for (const row of db.browserPosDevice) Object.assign(row, { status: 'REVOKED', activeSlot: null })
  tokens.run = issue({ id: 'session-run' })
  return tokens.run
}
function resetFixture() {
  for (const key of ['store', 'browserPosDevice', 'userStoreRole', 'tenant', 'user'] as const) db[key].length = 0
  db.failFindMany = false
  db.failContextAt = null
  db.contextLookups = 0
  db.unexpected.length = 0
  delete process.env.DESKTOP_OPERATOR_BOUNDARY_ENABLED
  db.tenant.push({ id: 'tenant1', status: 'ACTIVE' }, { id: 'tenant2', status: 'ACTIVE' })
  db.store.push(
    { id: 'store1', tenantId: 'tenant1', code: STORE, status: 'ACTIVE' },
    { id: 'store2', tenantId: 'tenant1', code: 'AUTOSEL2', status: 'ACTIVE' },
  )
  for (const [id, tenantId] of [['owner1', 'tenant1'], ['owner2', 'tenant1'], ['staff1', 'tenant1'], ['owner9', 'tenant2']]) {
    db.user.push({ id, tenantId, status: 'ACTIVE' })
  }
  db.userStoreRole.push(
    { tenantId: 'tenant1', storeId: 'store1', userId: 'owner1', role: 'OWNER', status: 'ACTIVE' },
    { tenantId: 'tenant1', storeId: 'store1', userId: 'staff1', role: 'STAFF', status: 'ACTIVE' },
    { tenantId: 'tenant1', storeId: 'store2', userId: 'owner2', role: 'OWNER', status: 'ACTIVE' },
  )
  tokens = { previous: issue({ id: 'session-previous', ageMs: 3 * 3_600_000 }), run: '' }
}
const deviceSession = (id: 'session-previous' | 'session-run') => db.browserPosDevice.find((row) => row.id === id)!

const ownerSession = (overrides: Record<string, string> = {}) =>
  ({ tenantId: 'tenant1', userId: 'owner1', storeId: 'store1', role: 'OWNER', ...overrides })

test.beforeAll(async () => {
  process.env.AUTH_SECRET = 'operator-autoselect-spec-secret'
  process.env.ESHOP_DISABLE_DEV_HEADERS = '1'
  ;(globalThis as Record<string, unknown>).__operatorAutoselectPrisma = fakePrisma
  const root = process.cwd()
  const server = await build({
    absWorkingDir: root,
    stdin: { resolveDir: root, loader: 'ts', sourcefile: 'operator-boundary-kit.ts', contents: `
      export { GET } from './app/api/operator-boundary/route'
      export { signPosDeviceToken, hashPosDeviceToken } from './lib/desktop-pos-auth'
      export { signSession } from './lib/session'
      export { NextRequest } from 'next/server'` },
    bundle: true, platform: 'node', format: 'cjs', packages: 'external', write: false, logLevel: 'silent',
    plugins: [{ name: 'in-memory-prisma', setup(b) {
      b.onLoad({ filter: /[\\/]lib[\\/]prisma\.ts$/ }, () => ({
        loader: 'ts', contents: 'export const prisma = (globalThis as any).__operatorAutoselectPrisma',
      }))
    } }],
  })
  // Evaluated in memory; nothing is written into the checkout.
  const filename = join(root, 'tests', '.operator-boundary-kit.cjs')
  const loaded = new Module(filename) as Module & { _compile(code: string, filename: string): void; paths: string[] }
  loaded.filename = filename
  loaded.paths = (Module as unknown as { _nodeModulePaths(dir: string): string[] })._nodeModulePaths(join(root, 'tests'))
  loaded._compile(server.outputFiles[0].text, filename)
  kit = loaded.exports as Kit

  const out = mkdtempSync(join(tmpdir(), 'operator-autoselect-'))
  const built = await build({
    absWorkingDir: root, nodePaths: [resolve('node_modules')],
    stdin: { resolveDir: root, loader: 'tsx', contents: `
      import React from 'react'; import { createRoot } from 'react-dom/client';
      import DesktopPosPage from './app/desktop/pos/page';
      createRoot(document.getElementById('root')).render(<DesktopPosPage/>);` },
    plugins: [{ name: 'inert-neighbours', setup(b) {
      b.onResolve({ filter: /^@\/app\/cashier\/page$/ }, () => ({ path: 'cashier', namespace: 'stub' }))
      b.onResolve({ filter: /^@\/app\/desktop\/page$/ }, () => ({ path: 'empty', namespace: 'stub' }))
      b.onResolve({ filter: /^\.\/UsbCustomerDisplayBridge$/ }, () => ({ path: 'empty', namespace: 'stub' }))
      b.onResolve({ filter: /^(next\/navigation|@\/app\/components\/WorkModeProvider)$/ }, () => ({ path: 'app-shell', namespace: 'stub' }))
      b.onLoad({ filter: /^app-shell$/, namespace: 'stub' }, () => ({ loader: 'ts', contents: `
        const shell = { refresh() {}, refreshStoreContext() {} };
        export const useRouter = () => shell; export const useWorkMode = () => shell;` }))
      b.onLoad({ filter: /^cashier$/, namespace: 'stub' }, () => ({ resolveDir: root, loader: 'tsx', contents: `
        import { posDeviceHeaders } from './lib/desktop-pos-client';
        export default function CashierProbe() {
          const send = () => fetch('/api/probe', { headers: posDeviceHeaders(new URLSearchParams(location.search).get('storeCode')) });
          return <button type="button" onClick={send}>probe</button>;
        }` }))
      b.onLoad({ filter: /^empty$/, namespace: 'stub' }, () => ({ loader: 'tsx', contents: 'export default function Empty() { return null }' }))
    } }],
    bundle: true, splitting: true, format: 'esm', platform: 'browser', jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"', 'process.env': '{}' },
    outdir: out, entryNames: 'harness', chunkNames: 'chunks/[name]-[hash]', write: false, logLevel: 'silent',
  })
  for (const file of built.outputFiles) browserModules.set('/' + relative(out, file.path).replaceAll('\\', '/'), file.text)
})

test.beforeEach(() => resetFixture())
test.afterEach(() => {
  expect(db.unexpected, 'every query stayed inside the in-memory fixture').toEqual([])
  delete process.env.DESKTOP_OPERATOR_BOUNDARY_ENABLED
})

type Options = {
  // When the simulated preload receives this run's session, relative to the page:
  // slow: after it mounted; fast: before it mounts; fast-mounted: just as it mounts; late: after the wait; never.
  // overlap: issued (the previous one is revoked) before the page asks, delivered after; lost: issued, never delivered.
  // last-moment: delivered 8 s into the wait.
  handoff: 'slow' | 'fast' | 'fast-mounted' | 'overlap' | 'lost' | 'last-moment' | 'late' | 'never'
  // How long the document takes to arrive after the first one.
  reloadDelayMs?: number
  desktop?: boolean
  session?: Record<string, string>
  presetSelection?: 'ACCOUNT' | 'DEVICE'
  // The credential an earlier run left on the device; null for a first activation. Default: three hours old.
  stored?: string | null
  noCookies?: boolean
  // A device clock this far off (Date only; the page's monotonic clock is untouched).
  clockSkewMs?: number
  revokeRun?: boolean
  // Server processing delay for the first answer to this run's session.
  firstRunAnswerDelayMs?: number
  // Fails a boundary request: an HTTP status, or 'hang' for one that is never answered.
  fail?: () => number | 'hang' | null
  // Holds an answer back on its way to the page.
  transit?: () => Promise<void>
  // The owner web-session exchange works: it replaces whoever is signed in with the store's OWNER.
  exchange?: boolean
  // Lets a test emulate an older server response shape.
  respond?: (body: Record<string, unknown>) => Record<string, unknown>
}

type Call = { token: string; source: string; status: number; body: Record<string, unknown> }

/** One Desktop window. Windows of the same context share localStorage and the app-run cookie. */
async function openWindow(page: Page, calls: Call[], probes: Record<string, string>[], options: Options) {
  page.on('pageerror', (error) => { throw error })
  let releaseBundle = () => {}
  const bundleReady = ['fast', 'overlap', 'lost'].includes(options.handoff) ? new Promise<void>((done) => { releaseBundle = done }) : Promise.resolve()
  // Boundary answers and exchange requests in the order the server saw them.
  const order: ('answer' | 'exchange')[] = []
  let documents = 0
  let slowRunAnswer = options.firstRunAnswerDelayMs ?? 0
  await page.addInitScript(({ store, deviceId, handoff, desktop, presetSelection, dialog, stored, noCookies, clockSkewMs }) => {
    const tokenKey = 'cashier:posDeviceToken:' + store
    if (clockSkewMs) { const now = Date.now; Date.now = () => now() + clockSkewMs }
    if (desktop) (window as any).eshopDesktopRuntime = { isDesktop: true, windowRole: 'employee' }
    if (noCookies) Object.defineProperty(document, 'cookie', { get() { throw new Error('no cookies') }, set() { throw new Error('no cookies') } })
    if (!localStorage.getItem('__test_run')) {
      localStorage.setItem('cashier:deviceId', deviceId)
      if (stored) localStorage.setItem(tokenKey, stored)
      if (presetSelection) sessionStorage.setItem('cashier:desktopOperatorSelection:' + store, presetSelection)
    }
    // take() hands the session over once per app run, to the first window that asks.
    if (!localStorage.getItem('__test_run') && desktop && handoff !== 'never') {
      const take = async () => {
        const token = await (await fetch('/api/test/pos-session')).text()
        if (handoff === 'lost') return
        if (handoff === 'overlap') await new Promise((done) => setTimeout(done, 1_800))
        localStorage.setItem('cashier:deviceId', deviceId)
        localStorage.setItem(tokenKey, token)
        if (handoff === 'fast-mounted') setTimeout(() => location.reload(), 600)
        else location.reload()
      }
      if (handoff === 'slow') setTimeout(take, 1_500)
      else if (handoff === 'last-moment') setTimeout(take, 8_000)
      else if (handoff === 'late') setTimeout(take, 11_500)
      else void take()
    }
    localStorage.setItem('__test_run', '1')
    new MutationObserver(() => {
      if (document.querySelector('[aria-label="' + dialog + '"]')) sessionStorage.setItem('__test_dialog_seen', '1')
    }).observe(document, { subtree: true, childList: true })
    // Records which credential the window held when a selection was written.
    const writeItem = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (this === sessionStorage && key === 'cashier:desktopOperatorSelection:' + store) {
        writeItem.call(sessionStorage, '__test_selected_with', localStorage.getItem(tokenKey) ?? '')
      }
      return writeItem.call(this, key, value)
    }
  }, {
    store: STORE, deviceId: DEVICE_ID, handoff: options.handoff, desktop: options.desktop ?? true,
    presetSelection: options.presetSelection ?? null, dialog: DIALOG, noCookies: options.noCookies ?? false,
    stored: options.stored === undefined ? tokens.previous : options.stored, clockSkewMs: options.clockSkewMs ?? 0,
  })

  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const module = browserModules.get(url.pathname)
    if (module) {
      await bundleReady
      return route.fulfill({ contentType: 'text/javascript', body: module }).catch(() => {})
    }
    if (url.pathname === '/api/test/pos-session') {
      const token = issueRunSession()
      if (options.revokeRun) deviceSession('session-run').status = 'REVOKED'
      // fast: the page bundle arrives only after the preload has written the session and reloaded.
      setTimeout(releaseBundle, 400)
      return route.fulfill({ contentType: 'text/plain', body: token })
    }
    if (!url.pathname.startsWith('/api/')) {
      if (documents++ > 0 && options.reloadDelayMs) await new Promise((done) => setTimeout(done, options.reloadDelayMs))
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><div id="root"></div><script type="module" src="/harness.js"></script></body></html>' })
    }
    const headers = await route.request().allHeaders()
    if (url.pathname === '/api/probe') {
      probes.push(headers)
      return route.fulfill({ json: { ok: true } })
    }
    if (url.pathname === '/api/pos-session/owner-web-session') {
      order.push('exchange')
      const accepted = options.exchange && db.browserPosDevice.some((row) =>
        row.status === 'ACTIVE' && row.tokenHash === kit.hashPosDeviceToken(headers['x-pos-device-token'] ?? ''))
      if (!accepted) return route.fulfill({ status: 403, json: { error: 'SYNTHETIC' } }).catch(() => {})
      await page.context().addCookies([{ name: 'auth-session', value: kit.signSession(ownerSession()), url: origin }])
      return route.fulfill({ json: { ok: true } }).catch(() => {})
    }
    if (url.pathname === '/api/operator-boundary') {
      const token = headers['x-pos-device-token'] ?? ''
      const failure = options.fail?.() ?? null
      if (failure !== null) {
        calls.push({ token, source: headers['x-pos-operator-source'] ?? '', status: failure === 'hang' ? 0 : failure, body: {} })
        if (failure === 'hang') return
        return route.fulfill({ status: failure, json: { error: 'SYNTHETIC' } }).catch(() => {})
      }
      if (slowRunAnswer && token === tokens.run) {
        const delay = slowRunAnswer
        slowRunAnswer = 0
        await new Promise((done) => setTimeout(done, delay))
      }
      const response = await kit.GET(new kit.NextRequest(url.toString(), { headers }))
      let body = await response.json() as Record<string, unknown>
      calls.push({ token, source: headers['x-pos-operator-source'] ?? '', status: response.status, body })
      order.push('answer')
      if (options.respond) body = options.respond(body)
      await options.transit?.()
      return route.fulfill({ status: response.status, json: body }).catch(() => {})
    }
    return route.fulfill({ json: {} })
  })

  await page.goto(`/desktop/pos?mode=pos&storeCode=${STORE}&lang=zh`)
  return {
    boundaryCalls: calls,
    order,
    exchanges: () => order.filter((entry) => entry === 'exchange').length,
    selection: () => page.evaluate((store) => sessionStorage.getItem('cashier:desktopOperatorSelection:' + store), STORE),
    dialogSeen: () => page.evaluate(() => sessionStorage.getItem('__test_dialog_seen') === '1'),
    selectedWith: () => page.evaluate(() => sessionStorage.getItem('__test_selected_with')),
    // What the cashier's own "authorize this device" flow does: write a browser authorization.
    storeToken: (token: string) => page.evaluate(([store, value]) => localStorage.setItem('cashier:posDeviceToken:' + store, value), [STORE, token]),
    // Resolves once the boundary has asked with this run's credential (after the handoff reload).
    afterHandoff: () => expect.poll(() => tokens.run !== '' && calls.some((call) => call.token === tokens.run)).toBe(true),
    probe: async () => {
      const before = probes.length
      await page.getByRole('button', { name: 'probe' }).click()
      await expect.poll(() => probes.length).toBe(before + 1)
      return probes[probes.length - 1]
    },
  }
}
async function open(page: Page, context: BrowserContext, options: Options) {
  if (options.session) {
    await context.addCookies([{ name: 'auth-session', value: kit.signSession(options.session), url: origin }])
  }
  return openWindow(page, [], [], options)
}
/** The employee window closed and reopened from the tray: same app run, new window, nothing left to hand over. */
async function reopen(page: Page, context: BrowserContext, options: Omit<Options, 'handoff'> = {}) {
  await page.close()
  const next = await context.newPage()
  return { page: next, h: await openWindow(next, [], [], { ...options, handoff: 'never' }) }
}
/** The app ended and started again: the app-run cookie is gone, localStorage stays. */
async function restart(page: Page, context: BrowserContext, options: Options) {
  await page.evaluate(() => localStorage.removeItem('__test_run'))
  const stored = await page.evaluate((store) => localStorage.getItem('cashier:posDeviceToken:' + store), STORE)
  await page.close()
  await context.clearCookies({ name: 'eshop-desktop-run-session' })
  const next = await context.newPage()
  return { page: next, h: await openWindow(next, [], [], { ...options, stored }) }
}
const runRecord = async (context: BrowserContext) =>
  (await context.cookies(origin + '/desktop/pos')).find((cookie) => cookie.name === 'eshop-desktop-run-session')
type Harness = Awaited<ReturnType<typeof open>>

async function expectAutoDevice(page: Page, h: Harness) {
  await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL)
  expect(await h.selection()).toBe('DEVICE')
  expect(await h.dialogSeen()).toBe(false)
  // Chosen only with this run's credential in place, never with the previous run's.
  expect(await h.selectedWith()).toBe(tokens.run)
  expect(h.boundaryCalls.at(-1)?.token).toBe(tokens.run)
  expect(h.boundaryCalls.every((call) => call.source === 'DEVICE')).toBe(true)
  const headers = await h.probe()
  expect(headers['x-pos-operator-source']).toBe('DEVICE')
  expect(headers['x-pos-device-token']).toBe(tokens.run)
}

async function expectDialog(page: Page, options: readonly string[], timeout?: number) {
  const dialog = page.getByRole('dialog', { name: DIALOG })
  await expect(dialog).toBeVisible(timeout ? { timeout } : undefined)
  await expect(dialog.getByRole('heading', { name: '选择本次操作人' })).toBeVisible()
  for (const label of options) await expect(dialog.getByRole('button', { name: new RegExp(label) })).toBeVisible()
  await expect(dialog.getByRole('button')).toHaveCount(options.length)
  return dialog
}

test.describe('Desktop startup operator auto-select', () => {
  test('(a) no signed-in identity: DEVICE after the handoff reload, no dialog', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'slow' })
    // During the handoff wait the boundary may ask, but nothing is shown or chosen.
    await page.waitForTimeout(800)
    expect(h.boundaryCalls.every((call) => call.token === tokens.previous)).toBe(true)
    expect(await h.selection()).toBeNull()
    expect(await h.dialogSeen()).toBe(false)
    await expectAutoDevice(page, h)
    expect(h.boundaryCalls.at(-1)?.body).toMatchObject({ account: null, accountPresent: false, sameAsDevice: false })
    // Recorded for this app run only: no expiry, and nothing of the token itself.
    const record = (await runRecord(context))!
    expect(record).toMatchObject({ expires: -1, path: '/desktop/pos', sameSite: 'Strict' })
    expect(record.value.length).toBeLessThan(16)
  })

  test('(a) handoff reload that lands before the first load mounts', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'fast' })
    await expectAutoDevice(page, h)
    expect(h.boundaryCalls.every((call) => call.token === tokens.run)).toBe(true)
  })

  test('(a) first load already holds this run\'s credential, then the handoff reload', async ({ page, context }) => {
    await expectAutoDevice(page, await open(page, context, { handoff: 'fast-mounted' }))
  })

  for (const handoff of ['slow', 'fast', 'fast-mounted'] as const) {
    test(`first activation on this device, ${handoff} handoff: DEVICE, no dialog`, async ({ page, context }) => {
      await expectAutoDevice(page, await open(page, context, { handoff, stored: null }))
    })
  }

  test('(b) same OWNER, same store: DEVICE, not ACCOUNT', async ({ page, context }) => {
    // The previous run's session still works until this run's handoff lands.
    const h = await open(page, context, { handoff: 'slow', session: ownerSession() })
    await page.waitForTimeout(800)
    // The same answer from the previous credential is held back, not acted on.
    expect(h.boundaryCalls.length).toBeGreaterThan(0)
    expect(h.boundaryCalls.every((call) => call.token === tokens.previous && call.body.sameAsDevice === true)).toBe(true)
    expect(await h.selection()).toBeNull()
    await expectAutoDevice(page, h)
    expect(h.boundaryCalls.at(-1)?.body).toMatchObject({ account: { role: 'OWNER' }, accountPresent: true, sameAsDevice: true })
  })

  for (const [name, setup, options] of [
    ['STAFF of this store', { session: ownerSession({ userId: 'staff1', role: 'STAFF' }) }, ['OWNER · 本机授权', 'STAFF · 当前登录账号']],
    ['OWNER of another store in the tenant', { session: ownerSession({ userId: 'owner2', storeId: 'store2' }) }, ['OWNER · 本机授权', 'OWNER · 当前登录账号']],
    ['same OWNER, session scoped to another store', { session: ownerSession({ storeId: 'store2' }) }, ['OWNER · 本机授权', 'OWNER · 当前登录账号']],
    ['same OWNER, two ACTIVE OWNERs in the store', { session: ownerSession(), secondOwner: true }, ['OWNER · 本机授权', 'OWNER · 当前登录账号']],
    ['identity that cannot act in this store', { session: ownerSession({ tenantId: 'tenant2', userId: 'owner9', storeId: 'elsewhere' }) }, ['OWNER · 本机授权']],
    ['Ops session', { session: { tenantId: '_ops', userId: 'ops1', storeId: '_ops', role: 'OWNER', opsRole: 'ADMIN' } }, ['OWNER · 本机授权']],
    ['account only (device session revoked)', { session: ownerSession(), revokeRun: true }, ['OWNER · 当前登录账号']],
    ['older server without the new fields', { session: ownerSession(), legacy: true }, ['OWNER · 本机授权', 'OWNER · 当前登录账号']],
  ] as const) {
    test(`conflict keeps the dialog: ${name}`, async ({ page, context }) => {
      if ('secondOwner' in setup) db.userStoreRole.push({ tenantId: 'tenant1', storeId: 'store1', userId: 'owner2', role: 'OWNER', status: 'ACTIVE' })
      const legacy = 'legacy' in setup
      const h = await open(page, context, {
        handoff: 'slow', session: setup.session, revokeRun: 'revokeRun' in setup,
        respond: legacy ? ({ sameAsDevice: _same, accountPresent: _present, desktopSessionAgeMs: _age, ...rest }) => rest : undefined,
      })
      await h.afterHandoff()
      const dialog = await expectDialog(page, options)
      expect(await h.selection()).toBeNull()
      expect(h.boundaryCalls.at(-1)?.token).toBe(tokens.run)
      // For the older response shape the real server did say "same": the client's strictness keeps the dialog.
      expect(h.boundaryCalls.at(-1)?.body.sameAsDevice).toBe(legacy)
      // The explicit choice still works exactly as before.
      const expected = options[0].startsWith('OWNER · 本机授权') ? 'DEVICE' : 'ACCOUNT'
      await dialog.getByRole('button', { name: new RegExp(options[0]) }).click()
      await expect(dialog).toHaveCount(0)
      expect(await h.selection()).toBe(expected)
      expect((await h.probe())['x-pos-operator-source']).toBe(expected)
    })
  }

  test('auto-select runs once per window: a later re-check never auto-selects', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'slow', session: ownerSession({ userId: 'staff1', role: 'STAFF' }) })
    await h.afterHandoff()
    const dialog = await expectDialog(page, ['OWNER · 本机授权', 'STAFF · 当前登录账号'])
    // The identity goes away; the next re-check alone would now qualify for (a).
    await context.clearCookies()
    const calls = h.boundaryCalls.length
    await context.setOffline(true)
    await context.setOffline(false)
    await expect.poll(() => h.boundaryCalls.length).toBeGreaterThan(calls)
    expect(h.boundaryCalls.at(-1)?.body).toMatchObject({ account: null, accountPresent: false })
    await expect(dialog).toBeVisible()
    expect(await h.selection()).toBeNull()
  })

  test('handoff timeout: no automatic entry with the unconfirmed credential, before or after a reload', async ({ page, context }) => {
    test.setTimeout(60_000)
    const h = await open(page, context, { handoff: 'never' })
    await page.waitForTimeout(8_000)
    // The previous credential would qualify for (a): that answer is held, nothing shown or chosen.
    expect(h.boundaryCalls.length).toBeGreaterThan(0)
    expect(await h.dialogSeen()).toBe(false)
    expect(await h.selection()).toBeNull()
    const dialog = await expectDialog(page, ['OWNER · 本机授权'], 6_000)
    expect(await h.selection()).toBeNull()
    expect(h.boundaryCalls.every((call) => call.token === tokens.previous)).toBe(true)
    // A manual reload without a new credential does not turn the timeout into an auto-selection.
    await page.reload()
    await expect(dialog).toBeVisible()
    expect(await h.selection()).toBeNull()
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveCount(0)
  })

  test('a manual reload during the wait is not mistaken for the handoff', async ({ page, context }) => {
    test.setTimeout(60_000)
    const h = await open(page, context, { handoff: 'never' })
    await page.waitForTimeout(3_000)
    await page.reload()
    await page.waitForTimeout(4_000)
    expect(await h.dialogSeen()).toBe(false)
    expect(await h.selection()).toBeNull()
    await expectDialog(page, ['OWNER · 本机授权'], 8_000)
    expect(await h.selection()).toBeNull()
    expect(h.boundaryCalls.every((call) => call.token === tokens.previous)).toBe(true)
  })

  // Second review P2-A: a credential this device has not seen before is still not this run's session.
  for (const [name, stored] of [
    ['a Desktop session issued by an earlier run a minute ago', () => issue({ id: 'session-earlier', ageMs: 60_000 })],
    ['a browser authorization written before a power loss', () => issue({ issuedBy: 'owner1', ageMs: 60_000 })],
    ['a browser authorization written just now', () => issue({ issuedBy: 'owner1' })],
  ] as const) {
    test(`stale credential plus a manual reload is never confirmed: ${name}`, async ({ page, context }) => {
      test.setTimeout(60_000)
      const h = await open(page, context, { handoff: 'never', stored: stored() })
      await page.waitForTimeout(1_000)
      await page.reload()
      await page.waitForTimeout(5_000)
      expect(h.boundaryCalls.at(-1)?.body).toMatchObject({ deviceAvailable: true, account: null, accountPresent: false })
      expect(await h.selection()).toBeNull()
      expect(await h.dialogSeen()).toBe(false)
      await expectDialog(page, ['OWNER · 本机授权'], 8_000)
      expect(await h.selection()).toBeNull()
    })
  }

  test('a browser authorization written after the wait, then a reload, still asks', async ({ page, context }) => {
    test.setTimeout(60_000)
    const h = await open(page, context, { handoff: 'never' })
    const dialog = await expectDialog(page, ['OWNER · 本机授权'], 13_000)
    expect((await runRecord(context))?.value).toMatch(/^waited\../)
    await h.storeToken(issue({ issuedBy: 'owner1' }))
    await page.reload()
    await expect(dialog).toBeVisible({ timeout: 3_000 })
    expect(await h.selection()).toBeNull()
  })

  test('tray reopen: the session this run confirmed is used at once, no wait and no dialog', async ({ page, context }) => {
    await expectAutoDevice(page, await open(page, context, { handoff: 'slow', session: ownerSession() }))
    const again = await reopen(page, context)
    await expect(again.page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL, { timeout: 3_000 })
    await expectAutoDevice(again.page, again.h)
  })

  test('tray reopen: a conflict still asks at once', async ({ page, context }) => {
    await expectAutoDevice(page, await open(page, context, { handoff: 'fast', session: ownerSession() }))
    await context.addCookies([{ name: 'auth-session', value: kit.signSession(ownerSession({ userId: 'staff1', role: 'STAFF' })), url: origin }])
    const again = await reopen(page, context)
    await expectDialog(again.page, ['OWNER · 本机授权', 'STAFF · 当前登录账号'], 3_000)
    expect(await again.h.selection()).toBeNull()
  })

  test('tray reopen after a run whose handoff never came: asks at once, no second wait', async ({ page, context }) => {
    test.setTimeout(60_000)
    await open(page, context, { handoff: 'never' })
    await expectDialog(page, ['OWNER · 本机授权'], 13_000)
    const again = await reopen(page, context)
    await expectDialog(again.page, ['OWNER · 本机授权'], 3_000)
    expect(await again.h.selection()).toBeNull()
  })

  test('tray reopen after the credential changed in this run: asks at once', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'fast' })
    await expectAutoDevice(page, h)
    await h.storeToken(issue({ issuedBy: 'owner1' }))
    const again = await reopen(page, context)
    await expectDialog(again.page, ['OWNER · 本机授权'], 3_000)
    expect(await again.h.selection()).toBeNull()
  })

  test('app restart: the last run\'s confirmation does not carry over', async ({ page, context }) => {
    test.setTimeout(60_000)
    await expectAutoDevice(page, await open(page, context, { handoff: 'fast' }))
    const next = await restart(page, context, { handoff: 'never' })
    await next.page.waitForTimeout(5_000)
    expect(next.h.boundaryCalls.length).toBeGreaterThan(0)
    expect(await next.h.dialogSeen()).toBe(false)
    expect(await next.h.selection()).toBeNull()
    await expectDialog(next.page, ['OWNER · 本机授权'], 8_000)
    expect(await next.h.selection()).toBeNull()
  })

  // Found with the real Desktop shell: the last run's session is only seconds old when the app restarts.
  test('app restarted within seconds, failed handoff and a manual reload: the last session is not this run\'s', async ({ page, context }) => {
    test.setTimeout(60_000)
    await expectAutoDevice(page, await open(page, context, { handoff: 'fast' }))
    await page.waitForTimeout(700)
    const next = await restart(page, context, { handoff: 'never' })
    await expect.poll(() => next.h.boundaryCalls.length).toBeGreaterThan(0)
    await expect.poll(async () => (await runRecord(context))?.value ?? '').toMatch(/^earlier\./)
    expect(next.h.boundaryCalls.at(-1)?.body.desktopSessionAgeMs).toBeLessThan(4_000)
    await next.page.reload()
    await next.page.waitForTimeout(3_000)
    expect(await next.h.selection()).toBeNull()
    expect(await next.h.dialogSeen()).toBe(false)
    const dialog = await expectDialog(next.page, ['OWNER · 本机授权'], 9_000)
    // Asked again after a reconnect: still not this run's session.
    await next.page.waitForTimeout(2_500)
    const calls = next.h.boundaryCalls.length
    await context.setOffline(true)
    await context.setOffline(false)
    await expect.poll(() => next.h.boundaryCalls.length).toBeGreaterThan(calls)
    await next.page.waitForTimeout(500)
    await expect(dialog).toBeVisible()
    expect(await next.h.selection()).toBeNull()
  })

  test('app restart with a working handoff: the new session is confirmed, no dialog', async ({ page, context }) => {
    await expectAutoDevice(page, await open(page, context, { handoff: 'fast' }))
    const next = await restart(page, context, { handoff: 'slow' })
    await expectAutoDevice(next.page, next.h)
  })

  for (const [name, clockSkewMs] of [['a year fast', 365 * DAY], ['a year slow', -365 * DAY]] as const) {
    test(`device clock ${name}: a real handoff is confirmed, an old session is not`, async ({ page, context }) => {
      test.setTimeout(60_000)
      await expectAutoDevice(page, await open(page, context, { handoff: 'slow', clockSkewMs }))
      const next = await restart(page, context, { handoff: 'never', clockSkewMs })
      deviceSession('session-run').status = 'REVOKED'
      await next.h.storeToken(issue({ id: 'session-old', ageMs: 60_000 }))
      await next.page.reload()
      await next.page.waitForTimeout(3_000)
      expect(await next.h.selection()).toBeNull()
      await expectDialog(next.page, ['OWNER · 本机授权'], 9_000)
    })
  }

  test('a very slow answer is not proof: held, asked again, then confirmed without a dialog', async ({ page, context }) => {
    test.setTimeout(60_000)
    const h = await open(page, context, { handoff: 'fast', firstRunAnswerDelayMs: 6_000 })
    await page.waitForTimeout(7_500)
    expect(await h.selection()).toBeNull()
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL, { timeout: 6_000 })
    await expectAutoDevice(page, h)
  })

  test('without cookies the handoff is still confirmed; a reopened window falls back to the dialog', async ({ page, context }) => {
    test.setTimeout(60_000)
    await expectAutoDevice(page, await open(page, context, { handoff: 'slow', noCookies: true }))
    const again = await reopen(page, context, { noCookies: true })
    await expectDialog(again.page, ['OWNER · 本机授权'], 13_000)
    expect(await again.h.selection()).toBeNull()
  })

  test('a conflict during the handoff wait opens the dialog at once, as before', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'never', session: ownerSession({ userId: 'staff1', role: 'STAFF' }) })
    // Well inside the 10 s wait: an answer that would not auto-select is never held back.
    const dialog = await expectDialog(page, ['OWNER · 本机授权', 'STAFF · 当前登录账号'], 3_000)
    expect(await h.selection()).toBeNull()
    expect(h.boundaryCalls.every((call) => call.token === tokens.previous)).toBe(true)
    await dialog.getByRole('button', { name: /OWNER · 本机授权/ }).click()
    await expect(dialog).toHaveCount(0)
    expect(await h.selection()).toBe('DEVICE')
    expect((await h.probe())['x-pos-operator-source']).toBe('DEVICE')
  })

  test('(b) same OWNER with no handoff: held back, then the dialog after the timeout, nothing auto-selected', async ({ page, context }) => {
    test.setTimeout(60_000)
    const h = await open(page, context, { handoff: 'never', session: ownerSession() })
    await page.waitForTimeout(6_000)
    expect(h.boundaryCalls.length).toBeGreaterThan(0)
    expect(h.boundaryCalls.every((call) => call.token === tokens.previous && call.body.sameAsDevice === true)).toBe(true)
    expect(await h.dialogSeen()).toBe(false)
    expect(await h.selection()).toBeNull()
    await expectDialog(page, ['OWNER · 本机授权', 'OWNER · 当前登录账号'], 8_000)
    expect(await h.selection()).toBeNull()
  })

  // Third review P1-1: the end of the wait must not depend on another request succeeding.
  for (const [name, failure] of [['fails with 503', 503], ['fails with 404', 404], ['is never answered', 'hang']] as const) {
    test(`failed handoff, then every later check ${name}: the dialog still opens when the wait ends`, async ({ page, context }) => {
      test.setTimeout(60_000)
      let calls = 0
      const h = await open(page, context, { handoff: 'never', session: ownerSession(), fail: () => (calls += 1) > 1 ? failure : null })
      await expect.poll(() => h.boundaryCalls.some((call) => call.status !== 200), { timeout: 6_000 }).toBe(true)
      expect(await h.dialogSeen()).toBe(false)
      const dialog = await expectDialog(page, ['OWNER · 本机授权', 'OWNER · 当前登录账号'], 11_000)
      expect(await h.selection()).toBeNull()
      expect((await runRecord(context))?.value).toMatch(/^waited\../)
      await dialog.getByRole('button', { name: /OWNER · 本机授权/ }).click()
      await expect(dialog).toHaveCount(0)
      expect(await h.selection()).toBe('DEVICE')
    })
  }

  test('no usable answer until after the wait: asked again, then the dialog, never an automatic entry', async ({ page, context }) => {
    test.setTimeout(60_000)
    let failing = true
    const h = await open(page, context, { handoff: 'never', fail: () => failing ? 503 : null })
    await page.waitForTimeout(10_500)
    expect(h.boundaryCalls.length).toBeGreaterThan(3)
    failing = false
    await expectDialog(page, ['OWNER · 本机授权'], 4_000)
    expect(await h.selection()).toBeNull()
  })

  test('a store the server does not know is not asked about again', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'never', fail: () => 404 })
    await page.waitForTimeout(5_000)
    expect(h.boundaryCalls.length).toBe(1)
    expect(await h.dialogSeen()).toBe(false)
  })

  // Third review P2-1: issuing this run's session revokes the previous one before the page has the new one.
  test('restart while still signed in: the credential being replaced does not flash an ACCOUNT dialog', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'overlap', session: ownerSession() })
    await expectAutoDevice(page, h)
    expect(h.boundaryCalls[0]).toMatchObject({ token: tokens.previous, body: { deviceAvailable: false, account: { role: 'OWNER' }, accountIsSoleOwner: true } })
  })

  test('credential replaced but never delivered: the dialog opens when the wait ends', async ({ page, context }) => {
    test.setTimeout(60_000)
    const h = await open(page, context, { handoff: 'lost', session: ownerSession() })
    await page.waitForTimeout(6_000)
    expect(await h.dialogSeen()).toBe(false)
    await expectDialog(page, ['OWNER · 当前登录账号'], 6_000)
    expect(await h.selection()).toBeNull()
  })

  for (const [name, session, secondOwner, button] of [
    ['a STAFF account', { userId: 'staff1', role: 'STAFF' }, false, 'STAFF · 当前登录账号'],
    ['a store with two OWNERs', {}, true, 'OWNER · 当前登录账号'],
  ] as const) {
    test(`credential being replaced, ${name}: the dialog opens at once`, async ({ page, context }) => {
      if (secondOwner) db.userStoreRole.push({ tenantId: 'tenant1', storeId: 'store1', userId: 'owner2', role: 'OWNER', status: 'ACTIVE' })
      const h = await open(page, context, { handoff: 'lost', session: ownerSession(session) })
      await expectDialog(page, [button], 3_000)
      expect(await h.selection()).toBeNull()
    })
  }

  // Third review P2-2: the handoff goes to the run's first window only.
  test('tray reopen after a conflict was answered: asks at once, no second wait', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'never', session: ownerSession({ userId: 'staff1', role: 'STAFF' }) })
    const dialog = await expectDialog(page, ['OWNER · 本机授权', 'STAFF · 当前登录账号'], 3_000)
    await dialog.getByRole('button', { name: /OWNER · 本机授权/ }).click()
    expect(await h.selection()).toBe('DEVICE')
    await context.addCookies([{ name: 'auth-session', value: kit.signSession(ownerSession()), url: origin }])
    const again = await reopen(page, context)
    await expectDialog(again.page, ['OWNER · 本机授权', 'OWNER · 当前登录账号'], 3_000)
    expect(await again.h.selection()).toBeNull()
  })

  test('window closed during the wait and reopened: asks at once, and a reload there confirms nothing', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'never', stored: issue({ id: 'session-recent', ageMs: 500 }) })
    await expect.poll(() => h.boundaryCalls.length).toBeGreaterThan(0)
    const again = await reopen(page, context)
    await expectDialog(again.page, ['OWNER · 本机授权'], 3_000)
    await again.page.reload()
    await expectDialog(again.page, ['OWNER · 本机授权'], 3_000)
    expect(await again.h.selection()).toBeNull()
  })

  test('an open dialog follows the current identity even while the answer is held', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'never', session: ownerSession({ userId: 'staff1', role: 'STAFF' }) })
    await expectDialog(page, ['OWNER · 本机授权', 'STAFF · 当前登录账号'], 3_000)
    await context.addCookies([{ name: 'auth-session', value: kit.signSession(ownerSession()), url: origin }])
    await context.setOffline(true)
    await context.setOffline(false)
    await expectDialog(page, ['OWNER · 本机授权', 'OWNER · 当前登录账号'], 3_000)
    expect(await h.selection()).toBeNull()
  })

  test('a choice made while a check is on its way is kept', async ({ page, context }) => {
    let release: (() => void) | null = null
    let hold = false
    const h = await open(page, context, {
      handoff: 'never', session: ownerSession({ userId: 'staff1', role: 'STAFF' }),
      transit: () => hold ? new Promise((done) => { release = done }) : Promise.resolve(),
    })
    const dialog = await expectDialog(page, ['OWNER · 本机授权', 'STAFF · 当前登录账号'], 3_000)
    hold = true
    await context.setOffline(true)
    await context.setOffline(false)
    await expect.poll(() => release !== null).toBe(true)
    await dialog.getByRole('button', { name: /STAFF · 当前登录账号/ }).click()
    release!()
    await page.waitForTimeout(800)
    await expect(dialog).toHaveCount(0)
    expect(await h.selection()).toBe('ACCOUNT')
    expect((await h.probe())['x-pos-operator-source']).toBe('ACCOUNT')
  })

  test('a handoff that arrives after the timeout is confirmed by its new credential', async ({ page, context }) => {
    test.setTimeout(60_000)
    const h = await open(page, context, { handoff: 'late' })
    await expectDialog(page, ['OWNER · 本机授权'], 12_000)
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL, { timeout: 10_000 })
    expect(await h.selection()).toBe('DEVICE')
    expect(h.boundaryCalls.filter((call) => call.token === tokens.run).length).toBeGreaterThan(0)
    expect((await h.probe())['x-pos-device-token']).toBe(tokens.run)
  })

  test('a handoff in the last moments of the wait with a slow reload is still confirmed, also from the tray', async ({ page, context }) => {
    test.setTimeout(60_000)
    const h = await open(page, context, { handoff: 'last-moment', reloadDelayMs: 3_500, session: ownerSession() })
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL, { timeout: 18_000 })
    // The first page was still there when the wait ended, by then asking with this run's session.
    expect(await h.dialogSeen()).toBe(true)
    expect(h.boundaryCalls.filter((call) => call.token === tokens.run).length).toBeGreaterThan(1)
    expect(await h.selectedWith()).toBe(tokens.run)
    const again = await reopen(page, context)
    await expect(again.page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL, { timeout: 3_000 })
    expect(await again.h.dialogSeen()).toBe(false)
  })

  test('an existing selection is kept and not rewritten', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'never', presetSelection: 'ACCOUNT', session: ownerSession({ userId: 'staff1', role: 'STAFF' }) })
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText('当前操作人 · STAFF')
    expect(await h.selection()).toBe('ACCOUNT')
    expect(await h.dialogSeen()).toBe(false)
    expect((await h.probe())['x-pos-operator-source']).toBe('ACCOUNT')
  })

  test('boundary disabled: nothing shown, nothing selected', async ({ page, context }) => {
    process.env.DESKTOP_OPERATOR_BOUNDARY_ENABLED = '0'
    const h = await open(page, context, { handoff: 'slow' })
    await expect.poll(() => h.boundaryCalls.length).toBeGreaterThan(0)
    expect(h.boundaryCalls.at(-1)?.body).toEqual({ enabled: false })
    await page.waitForTimeout(500)
    await expect(page.getByRole('dialog', { name: DIALOG })).toHaveCount(0)
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveCount(0)
    expect(await h.selection()).toBeNull()
    expect((await h.probe())['x-pos-operator-source']).toBe('DEVICE')
  })

  test('outside the Desktop employee window there is no handoff wait', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'never', desktop: false })
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL, { timeout: 3_000 })
    expect(await h.selection()).toBe('DEVICE')
    expect(await h.dialogSeen()).toBe(false)
  })
})

// The owner web session replaces whoever is signed in. Sent at the same moment
// as the identity check, it could arrive first and hide another identity.
test.describe('another signed-in identity is not replaced before the operator has chosen', () => {
  const staff = ownerSession({ userId: 'staff1', role: 'STAFF' })
  const STAFF_CHOICES = ['OWNER · 本机授权', 'STAFF · 当前登录账号'] as const
  const signedIn = async (context: BrowserContext) => (await context.cookies(origin)).find((cookie) => cookie.name === 'auth-session')?.value

  for (const [name, session] of [['nobody signed in', undefined], ['the same OWNER', ownerSession()]] as const) {
    test(`normal start, ${name}: the owner signs in right after the first answer, no dialog`, async ({ page, context }) => {
      const h = await open(page, context, { handoff: 'slow', exchange: true, session })
      await expect.poll(h.exchanges, { timeout: 1_200 }).toBe(1)
      expect(h.order.slice(0, 2)).toEqual(['answer', 'exchange'])
      await expectAutoDevice(page, h)
      expect(h.boundaryCalls.at(-1)?.body).toMatchObject({ account: { role: 'OWNER' }, sameAsDevice: true })
      expect(h.exchanges(), 'once per app run').toBe(1)
      const again = await reopen(page, context, { exchange: true })
      await expectAutoDevice(again.page, again.h)
      await expect.poll(again.h.exchanges).toBe(1)
    })
  }

  for (const [name, session, options] of [
    ['STAFF of this store', staff, STAFF_CHOICES],
    ['OWNER of another store in the tenant', ownerSession({ userId: 'owner2', storeId: 'store2' }), ['OWNER · 本机授权', 'OWNER · 当前登录账号']],
    ['same OWNER, session scoped to another store', ownerSession({ storeId: 'store2' }), ['OWNER · 本机授权', 'OWNER · 当前登录账号']],
    ['identity that cannot act in this store', ownerSession({ tenantId: 'tenant2', userId: 'owner9', storeId: 'elsewhere' }), ['OWNER · 本机授权']],
  ] as const) {
    test(`${name}: still signed in after the handoff reload, replaced only by the choice`, async ({ page, context }) => {
      const h = await open(page, context, { handoff: 'slow', exchange: true, session })
      const before = await signedIn(context)
      await h.afterHandoff()
      const dialog = await expectDialog(page, options)
      await page.waitForTimeout(500)
      expect(h.exchanges()).toBe(0)
      expect(await signedIn(context)).toBe(before)
      expect(await h.selection()).toBeNull()
      await dialog.getByRole('button', { name: /OWNER · 本机授权/ }).click()
      await expect.poll(h.exchanges).toBe(1)
      expect(await h.selection()).toBe('DEVICE')
    })
  }

  test('the first check fails: the identity is still there for the next one', async ({ page, context }) => {
    let failures = 1
    const h = await open(page, context, { handoff: 'fast', exchange: true, session: staff, fail: () => failures-- > 0 ? 503 : null })
    await expectDialog(page, STAFF_CHOICES)
    expect(h.boundaryCalls[0].status).toBe(503)
    expect(h.exchanges()).toBe(0)
    expect(await h.selection()).toBeNull()
  })

  for (const failure of [503, 404, 'hang'] as const) {
    test(`no identity check succeeds (${failure}): the identity is left alone and nothing is chosen`, async ({ page, context }) => {
      const h = await open(page, context, { handoff: 'fast', exchange: true, session: staff, fail: () => failure })
      const before = await signedIn(context)
      await expect.poll(() => h.boundaryCalls.length).toBeGreaterThan(0)
      await page.waitForTimeout(2_500)
      expect(h.exchanges()).toBe(0)
      expect(await signedIn(context)).toBe(before)
      expect(await h.selection()).toBeNull()
    })
  }

  test('a dialog nobody answered: the window reopened from the tray, then a restart, still ask', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'slow', exchange: true, session: staff })
    await h.afterHandoff()
    await expectDialog(page, STAFF_CHOICES)
    const again = await reopen(page, context, { exchange: true })
    await expectDialog(again.page, STAFF_CHOICES, 3_000)
    expect(again.h.exchanges()).toBe(0)
    const next = await restart(again.page, context, { handoff: 'slow', exchange: true })
    await next.h.afterHandoff()
    await expectDialog(next.page, STAFF_CHOICES)
    expect(next.h.exchanges()).toBe(0)
    expect(await next.h.selection()).toBeNull()
  })

  test('tray reopen with STAFF signed in meanwhile: asks', async ({ page, context }) => {
    await expectAutoDevice(page, await open(page, context, { handoff: 'fast', exchange: true }))
    await context.addCookies([{ name: 'auth-session', value: kit.signSession(staff), url: origin }])
    const again = await reopen(page, context, { exchange: true, transit: () => new Promise((done) => setTimeout(done, 400)) })
    await expectDialog(again.page, STAFF_CHOICES, 3_000)
    expect(again.h.exchanges()).toBe(0)
  })

  test('a choice kept from before a reload: the owner signs in although the check fails', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'never', exchange: true, presetSelection: 'DEVICE', fail: () => 503 })
    await expect.poll(h.exchanges).toBe(1)
    expect(await h.selection()).toBe('DEVICE')
  })

  test('boundary disabled: the owner still signs in', async ({ page, context }) => {
    process.env.DESKTOP_OPERATOR_BOUNDARY_ENABLED = '0'
    const h = await open(page, context, { handoff: 'fast', exchange: true, session: staff })
    await expect.poll(h.exchanges).toBe(1)
    expect(h.boundaryCalls.at(-1)?.body).toEqual({ enabled: false })
  })

  test('outside the Desktop employee window nobody is replaced', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'never', exchange: true, desktop: false })
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL, { timeout: 3_000 })
    await page.waitForTimeout(500)
    expect(h.exchanges()).toBe(0)
  })
})

test.describe('operator-boundary route (real handler, in-memory data)', () => {
  test.beforeEach(() => { issueRunSession() })

  async function call(options: { session?: Record<string, string>; desktop?: boolean; source?: string; token?: string } = {}) {
    const headers: Record<string, string> = {
      'x-pos-device-token': options.token ?? tokens.run, 'x-pos-device-id': DEVICE_ID,
      'x-pos-operator-source': options.source ?? 'DEVICE',
    }
    if (options.desktop !== false) headers['x-lightops-client'] = 'desktop-pos'
    if (options.session) headers.cookie = `auth-session=${kit.signSession(options.session)}`
    db.contextLookups = 0
    const response = await kit.GET(new kit.NextRequest(`https://elifekh.test/api/operator-boundary?storeCode=${STORE}`, { headers }))
    return { status: response.status, body: await response.json() as Record<string, unknown> }
  }

  test('same OWNER, same store: sameAsDevice, identity present, no user ids in the response', async () => {
    const { status, body } = await call({ session: ownerSession() })
    expect(status).toBe(200)
    expect(body).toEqual({
      enabled: true, selectedSource: 'DEVICE', deviceAvailable: true, account: { role: 'OWNER' },
      active: { source: 'DEVICE', role: 'OWNER' }, sameAsDevice: true, accountPresent: true, accountIsSoleOwner: true,
      desktopSessionAgeMs: expect.any(Number),
    })
    expect(JSON.stringify(body)).not.toMatch(/owner1|tenant1|store1/)
  })

  test('no signed-in identity: account null, accountPresent false', async () => {
    expect((await call()).body).toEqual({
      enabled: true, selectedSource: 'DEVICE', deviceAvailable: true, account: null,
      active: { source: 'DEVICE', role: 'OWNER' }, sameAsDevice: false, accountPresent: false, accountIsSoleOwner: false,
      desktopSessionAgeMs: expect.any(Number),
    })
  })

  test('session age: measured from the signed issue time, only for a verified Desktop-issued session', async () => {
    expect((await call()).body.desktopSessionAgeMs).toBeLessThan(5_000)
    const old = issue({ id: 'session-old', ageMs: 60_000 })
    const age = (await call({ token: old })).body.desktopSessionAgeMs as number
    expect(age).toBeGreaterThanOrEqual(60_000)
    expect(age).toBeLessThan(65_000)
    // Issued by a server whose clock is slightly ahead: never negative.
    expect((await call({ token: issue({ id: 'session-ahead', ageMs: -2_000 }) })).body.desktopSessionAgeMs).toBe(0)
    // A browser authorization works as a device credential but is not a Desktop session.
    expect((await call({ token: issue({ issuedBy: 'owner1' }) })).body).toMatchObject({ deviceAvailable: true, desktopSessionAgeMs: null })
    // Issuer alone, without a managed session, or a managed session of another issuer.
    expect((await call({ token: issue({}) })).body.desktopSessionAgeMs).toBeNull()
    expect((await call({ token: issue({ id: 'session-browser', issuedBy: 'owner1' }) })).body.desktopSessionAgeMs).toBeNull()
    // The previous session was revoked when this run's was issued; a forged one never verifies.
    expect((await call({ token: tokens.previous })).body).toMatchObject({ deviceAvailable: false, desktopSessionAgeMs: null })
    expect((await call({ token: tokens.run + 'x' })).body).toMatchObject({ deviceAvailable: false, desktopSessionAgeMs: null })
  })

  for (const [name, session, account] of [
    ['STAFF of this store', ownerSession({ userId: 'staff1', role: 'STAFF' }), { role: 'STAFF' }],
    ['different OWNER of the tenant, scoped to another store', ownerSession({ userId: 'owner2', storeId: 'store2' }), { role: 'OWNER' }],
    ['same OWNER, session scoped to another store', ownerSession({ storeId: 'store2' }), { role: 'OWNER' }],
    ['OWNER of another tenant', ownerSession({ tenantId: 'tenant2', userId: 'owner9', storeId: 'elsewhere' }), null],
    ['Ops session', { tenantId: '_ops', userId: 'ops1', storeId: '_ops', role: 'OWNER', opsRole: 'ADMIN' }, null],
  ] as const) {
    test(`${name}: not the same operator, identity present`, async () => {
      const { body } = await call({ session })
      expect(body.account).toEqual(account)
      expect(body).toMatchObject({ sameAsDevice: false, accountIsSoleOwner: false, accountPresent: true })
    })
  }

  test('two ACTIVE OWNERs in the store: the device principal is ambiguous', async () => {
    db.userStoreRole.push({ tenantId: 'tenant1', storeId: 'store1', userId: 'owner2', role: 'OWNER', status: 'ACTIVE' })
    expect((await call({ session: ownerSession() })).body).toMatchObject({ sameAsDevice: false, accountIsSoleOwner: false })
  })

  test('the store has no ACTIVE OWNER', async () => {
    db.userStoreRole[0].status = 'INACTIVE'
    expect((await call({ session: ownerSession() })).body.sameAsDevice).toBe(false)
  })

  test('revoked device session: no device authority, not the same operator', async () => {
    deviceSession('session-run').status = 'REVOKED'
    const { body } = await call({ session: ownerSession() })
    expect(body).toMatchObject({ deviceAvailable: false, account: { role: 'OWNER' }, sameAsDevice: false, accountPresent: true, accountIsSoleOwner: true, desktopSessionAgeMs: null })
  })

  test('inactive account user: no usable identity', async () => {
    db.user.find((row) => row.id === 'owner1')!.status = 'DISABLED'
    const { body } = await call({ session: ownerSession() })
    expect(body).toMatchObject({ account: null, sameAsDevice: false, accountPresent: false })
  })

  test('identity lookup failure in the existing account check still fails the request (unchanged)', async () => {
    db.failContextAt = 1
    await expect(call({ session: ownerSession() })).rejects.toThrow('synthetic context failure')
  })

  test('identity lookup failure in the presence check counts as present', async () => {
    await call({ session: ownerSession() })
    const lookups = db.contextLookups
    expect(lookups).toBeGreaterThan(1)
    // Fail only the last lookup of the request: the new presence check.
    db.failContextAt = lookups
    const { status, body } = await call({ session: ownerSession() })
    expect(status).toBe(200)
    expect(body).toMatchObject({ account: { role: 'OWNER' }, sameAsDevice: false, accountPresent: true })
  })

  test('same-person lookup failure answers false, still 200', async () => {
    db.failFindMany = true
    const { status, body } = await call({ session: ownerSession() })
    expect(status).toBe(200)
    expect(body).toMatchObject({ sameAsDevice: false, accountIsSoleOwner: false, deviceAvailable: true })
  })

  test('the ACCOUNT header does not change the same-person answer', async () => {
    const { body } = await call({ session: ownerSession(), source: 'ACCOUNT' })
    expect(body).toMatchObject({ selectedSource: 'ACCOUNT', active: { source: 'ACCOUNT', role: 'OWNER' }, sameAsDevice: true })
  })

  test('kill switch off or no Desktop marker: { enabled: false } only', async () => {
    expect((await call({ session: ownerSession(), desktop: false })).body).toEqual({ enabled: false })
    process.env.DESKTOP_OPERATOR_BOUNDARY_ENABLED = '0'
    expect((await call({ session: ownerSession() })).body).toEqual({ enabled: false })
  })
})
