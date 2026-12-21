import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { build } from 'esbuild'
import Module from 'node:module'
import { mkdtempSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fingerprintHandoffCredential } from '../app/desktop/pos/operator-autoselect'

// ES-DESKTOP-OPERATOR-AUTOSELECT-01 — real /desktop/pos page, real
// OperatorBoundary and the real /api/operator-boundary GET handler with the
// real lib/desktop-pos-auth, lib/context and lib/session. Only Prisma is an
// in-memory fixture (any query outside the fixture fails the test), and the
// cashier, Desktop mode page, USB bridge and owner web-session exchange are
// inert stubs; the cashier stub only echoes the headers posDeviceHeaders()
// sends. No server, no database, no production request, no FIELD claim.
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
  const session = (id: string, token: string, status: string) => ({
    id, tenantId: 'tenant1', storeId: 'store1', browserDeviceId: DEVICE_ID, tokenHash: kit.hashPosDeviceToken(token),
    status, activeSlot: 'ACTIVE', tokenExpiresAt: new Date(Date.now() + DAY),
  })
  db.browserPosDevice.push(session('session-previous', tokens.previous, 'ACTIVE'), session('session-run', tokens.run, 'ACTIVE'))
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
  const sign = (id: string) => kit.signPosDeviceToken({
    tenantId: 'tenant1', storeId: 'store1', storeCode: STORE, deviceId: DEVICE_ID, issuedBy: 'DESKTOP_DEVICE', browserPosSessionId: id,
  })
  tokens = { previous: sign('session-previous'), run: sign('session-run') }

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
      b.onResolve({ filter: /^\.\/(UsbCustomerDisplayBridge|DesktopOwnerWebSession)$/ }, () => ({ path: 'empty', namespace: 'stub' }))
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
  // How the simulated preload hands this run's credential over in the window.
  handoff: 'slow' | 'fast' | 'fast-mounted' | 'late' | 'never' | 'none'
  desktop?: boolean
  session?: Record<string, string>
  presetSelection?: 'ACCOUNT' | 'DEVICE'
  // The device has observed the previous credential before (any earlier run). Default true.
  anchor?: boolean
  failMarkerStorage?: boolean
  // Lets a test emulate an older server response shape.
  respond?: (body: Record<string, unknown>) => Record<string, unknown>
}

async function open(page: Page, context: BrowserContext, options: Options) {
  page.on('pageerror', (error) => { throw error })
  const boundaryCalls: { token: string; source: string; status: number; body: Record<string, unknown> }[] = []
  const probes: Record<string, string>[] = []
  if (options.session) {
    await context.addCookies([{ name: 'auth-session', value: kit.signSession(options.session), url: origin }])
  }
  await page.addInitScript(({ store, deviceId, handoff, desktop, presetSelection, dialog, previous, run, anchor, failMarkerStorage }) => {
    const tokenKey = 'cashier:posDeviceToken:' + store
    if (desktop) (window as any).eshopDesktopRuntime = { isDesktop: true, windowRole: 'employee' }
    if (failMarkerStorage) {
      const setItem = Storage.prototype.setItem
      Storage.prototype.setItem = function (key: string, value: string) {
        if (String(key).startsWith('cashier:desktopOperatorHandoff:')) throw new Error('synthetic storage failure')
        return setItem.call(this, key, value)
      }
    }
    if (!sessionStorage.getItem('__test_window')) {
      sessionStorage.setItem('__test_window', '1')
      localStorage.setItem('cashier:deviceId', deviceId)
      localStorage.setItem(tokenKey, previous)
      if (anchor) localStorage.setItem('cashier:desktopOperatorHandoffSeen:' + store, anchor)
      if (presetSelection) sessionStorage.setItem('cashier:desktopOperatorSelection:' + store, presetSelection)
      const handOver = () => { localStorage.setItem(tokenKey, run); location.reload() }
      if (handoff === 'fast') handOver()
      else if (handoff === 'fast-mounted') { localStorage.setItem(tokenKey, run); setTimeout(() => location.reload(), 600) }
      else if (handoff === 'slow') setTimeout(handOver, 1500)
      else if (handoff === 'late') setTimeout(handOver, 11_500)
    }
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
    presetSelection: options.presetSelection ?? null, dialog: DIALOG, previous: tokens.previous, run: tokens.run,
    anchor: options.anchor === false ? null : fingerprintHandoffCredential(DEVICE_ID, tokens.previous),
    failMarkerStorage: options.failMarkerStorage ?? false,
  })

  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const module = browserModules.get(url.pathname)
    if (module) return route.fulfill({ contentType: 'text/javascript', body: module })
    if (!url.pathname.startsWith('/api/')) {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><div id="root"></div><script type="module" src="/harness.js"></script></body></html>' })
    }
    const headers = await route.request().allHeaders()
    if (url.pathname === '/api/probe') {
      probes.push(headers)
      return route.fulfill({ json: { ok: true } })
    }
    if (url.pathname === '/api/operator-boundary') {
      const response = await kit.GET(new kit.NextRequest(url.toString(), { headers }))
      let body = await response.json() as Record<string, unknown>
      boundaryCalls.push({ token: headers['x-pos-device-token'] ?? '', source: headers['x-pos-operator-source'] ?? '', status: response.status, body })
      if (options.respond) body = options.respond(body)
      return route.fulfill({ status: response.status, json: body })
    }
    return route.fulfill({ json: {} })
  })

  await page.goto(`/desktop/pos?mode=pos&storeCode=${STORE}&lang=zh`)
  return {
    boundaryCalls,
    selection: () => page.evaluate((store) => sessionStorage.getItem('cashier:desktopOperatorSelection:' + store), STORE),
    dialogSeen: () => page.evaluate(() => sessionStorage.getItem('__test_dialog_seen') === '1'),
    selectedWith: () => page.evaluate(() => sessionStorage.getItem('__test_selected_with')),
    // Resolves once the boundary has asked with this run's credential (after the handoff reload).
    afterHandoff: () => expect.poll(() => boundaryCalls.some((call) => call.token === tokens.run)).toBe(true),
    probe: async () => {
      const before = probes.length
      await page.getByRole('button', { name: 'probe' }).click()
      await expect.poll(() => probes.length).toBe(before + 1)
      return probes[probes.length - 1]
    },
  }
}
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
    deviceSession('session-previous').status = 'REVOKED'
    const h = await open(page, context, { handoff: 'slow' })
    // During the handoff wait the boundary may ask, but nothing is shown or chosen.
    await page.waitForTimeout(800)
    expect(h.boundaryCalls.every((call) => call.token === tokens.previous)).toBe(true)
    expect(await h.selection()).toBeNull()
    expect(await h.dialogSeen()).toBe(false)
    await expectAutoDevice(page, h)
    expect(h.boundaryCalls.at(-1)?.body).toMatchObject({ account: null, accountPresent: false, sameAsDevice: false })
  })

  test('(a) handoff reload that lands before the first load mounts', async ({ page, context }) => {
    deviceSession('session-previous').status = 'REVOKED'
    const h = await open(page, context, { handoff: 'fast' })
    await expectAutoDevice(page, h)
  })

  test('(a) first load already holds this run\'s credential, then the handoff reload', async ({ page, context }) => {
    deviceSession('session-previous').status = 'REVOKED'
    const h = await open(page, context, { handoff: 'fast-mounted' })
    await expectAutoDevice(page, h)
  })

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
      deviceSession('session-previous').status = 'REVOKED'
      if ('secondOwner' in setup) db.userStoreRole.push({ tenantId: 'tenant1', storeId: 'store1', userId: 'owner2', role: 'OWNER', status: 'ACTIVE' })
      if ('revokeRun' in setup) deviceSession('session-run').status = 'REVOKED'
      const legacy = 'legacy' in setup
      const h = await open(page, context, {
        handoff: 'slow', session: setup.session,
        respond: legacy ? ({ sameAsDevice: _same, accountPresent: _present, ...rest }) => rest : undefined,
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
    deviceSession('session-previous').status = 'REVOKED'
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
    // Still waiting on the first load's clock: nothing shown or chosen.
    expect(await h.dialogSeen()).toBe(false)
    expect(await h.selection()).toBeNull()
    await expectDialog(page, ['OWNER · 本机授权'], 6_000)
    expect(await h.selection()).toBeNull()
    expect(h.boundaryCalls.every((call) => call.token === tokens.previous)).toBe(true)
  })

  test('first run without an earlier observation on this device: no auto-selection', async ({ page, context }) => {
    test.setTimeout(60_000)
    deviceSession('session-previous').status = 'REVOKED'
    const h = await open(page, context, { handoff: 'fast-mounted', anchor: false })
    await page.waitForTimeout(5_000)
    expect(await h.dialogSeen()).toBe(false)
    expect(await h.selection()).toBeNull()
    await expectDialog(page, ['OWNER · 本机授权'], 8_000)
    expect(await h.selection()).toBeNull()
    expect(h.boundaryCalls.every((call) => call.token === tokens.run)).toBe(true)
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

  test('a handoff that arrives after the timeout is confirmed by its new credential', async ({ page, context }) => {
    test.setTimeout(60_000)
    const h = await open(page, context, { handoff: 'late' })
    await expectDialog(page, ['OWNER · 本机授权'], 12_000)
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL, { timeout: 10_000 })
    expect(await h.selection()).toBe('DEVICE')
    expect(h.boundaryCalls.filter((call) => call.token === tokens.run).length).toBeGreaterThan(0)
    expect((await h.probe())['x-pos-device-token']).toBe(tokens.run)
  })

  test('a window that cannot record the handoff never auto-selects', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'never', failMarkerStorage: true })
    await expectDialog(page, ['OWNER · 本机授权'], 5_000)
    expect(await h.selection()).toBeNull()
  })

  test('an existing selection is kept and not rewritten', async ({ page, context }) => {
    const h = await open(page, context, { handoff: 'none', presetSelection: 'ACCOUNT', session: ownerSession({ userId: 'staff1', role: 'STAFF' }) })
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText('当前操作人 · STAFF')
    expect(await h.selection()).toBe('ACCOUNT')
    expect(await h.dialogSeen()).toBe(false)
    expect((await h.probe())['x-pos-operator-source']).toBe('ACCOUNT')
  })

  test('boundary disabled: nothing shown, nothing selected', async ({ page, context }) => {
    process.env.DESKTOP_OPERATOR_BOUNDARY_ENABLED = '0'
    deviceSession('session-previous').status = 'REVOKED'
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
    const h = await open(page, context, { handoff: 'none', desktop: false })
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL, { timeout: 3_000 })
    expect(await h.selection()).toBe('DEVICE')
    expect(await h.dialogSeen()).toBe(false)
  })
})

test.describe('operator-boundary route (real handler, in-memory data)', () => {
  async function call(options: { session?: Record<string, string>; desktop?: boolean; source?: string } = {}) {
    const headers: Record<string, string> = {
      'x-pos-device-token': tokens.run, 'x-pos-device-id': DEVICE_ID,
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
      active: { source: 'DEVICE', role: 'OWNER' }, sameAsDevice: true, accountPresent: true,
    })
    expect(JSON.stringify(body)).not.toMatch(/owner1|tenant1|store1/)
  })

  test('no signed-in identity: account null, accountPresent false', async () => {
    expect((await call()).body).toEqual({
      enabled: true, selectedSource: 'DEVICE', deviceAvailable: true, account: null,
      active: { source: 'DEVICE', role: 'OWNER' }, sameAsDevice: false, accountPresent: false,
    })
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
      expect(body.sameAsDevice).toBe(false)
      expect(body.accountPresent).toBe(true)
    })
  }

  test('two ACTIVE OWNERs in the store: the device principal is ambiguous', async () => {
    db.userStoreRole.push({ tenantId: 'tenant1', storeId: 'store1', userId: 'owner2', role: 'OWNER', status: 'ACTIVE' })
    expect((await call({ session: ownerSession() })).body.sameAsDevice).toBe(false)
  })

  test('the store has no ACTIVE OWNER', async () => {
    db.userStoreRole[0].status = 'INACTIVE'
    expect((await call({ session: ownerSession() })).body.sameAsDevice).toBe(false)
  })

  test('revoked device session: no device authority, not the same operator', async () => {
    deviceSession('session-run').status = 'REVOKED'
    const { body } = await call({ session: ownerSession() })
    expect(body).toMatchObject({ deviceAvailable: false, account: { role: 'OWNER' }, sameAsDevice: false, accountPresent: true })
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
    expect(body).toMatchObject({ sameAsDevice: false, deviceAvailable: true })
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
