import { test, expect, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { mkdtempSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'

// ES-DESKTOP-OPERATOR-AUTOSELECT-01 — real /desktop/pos page and real
// OperatorBoundary. The cashier, the Desktop mode page, the USB bridge and the
// owner web-session exchange are replaced by inert stubs; the cashier stub only
// echoes the request headers the real posDeviceHeaders() would send. Synthetic
// HTTP only: no server, no database, no production request, no FIELD claim.
const origin = 'http://127.0.0.1:55491'
const STORE = 'AUTOSEL'
const DIALOG = '选择 Desktop 操作人'
const DEVICE_LABEL = '当前操作人 · OWNER（本机授权）'
const browserModules = new Map<string, string>()
test.use({ baseURL: origin, extraHTTPHeaders: {} })

test.beforeAll(async () => {
  const out = mkdtempSync(join(tmpdir(), 'operator-autoselect-'))
  const built = await build({
    absWorkingDir: process.cwd(), nodePaths: [resolve('node_modules')],
    stdin: { resolveDir: process.cwd(), loader: 'tsx', contents: `
      import React from 'react'; import { createRoot } from 'react-dom/client';
      import DesktopPosPage from './app/desktop/pos/page';
      createRoot(document.getElementById('root')).render(<DesktopPosPage/>);` },
    plugins: [{ name: 'inert-neighbours', setup(b) {
      b.onResolve({ filter: /^@\/app\/cashier\/page$/ }, () => ({ path: 'cashier', namespace: 'stub' }))
      b.onResolve({ filter: /^@\/app\/desktop\/page$/ }, () => ({ path: 'empty', namespace: 'stub' }))
      b.onResolve({ filter: /^\.\/(UsbCustomerDisplayBridge|DesktopOwnerWebSession)$/ }, () => ({ path: 'empty', namespace: 'stub' }))
      b.onLoad({ filter: /^cashier$/, namespace: 'stub' }, () => ({ resolveDir: process.cwd(), loader: 'tsx', contents: `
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

type Boundary = {
  enabled?: boolean
  account?: { role: 'OWNER' | 'STAFF' } | null
  sameAsDevice?: boolean
  omitSameAsDevice?: boolean
  deviceAvailable?: boolean
}
type Options = {
  // How the simulated preload hands this run's token over on the window's first load.
  handoff: 'slow' | 'fast' | 'never' | 'none'
  desktop?: boolean
  boundary: () => Boundary
  presetSelection?: 'ACCOUNT' | 'DEVICE'
}

async function open(page: Page, options: Options) {
  page.on('pageerror', (error) => { throw error })
  const boundaryCalls: { token: string; source: string; client: string }[] = []
  const probes: Record<string, string>[] = []
  await page.addInitScript(({ store, handoff, desktop, presetSelection, dialog }) => {
    const tokenKey = 'cashier:posDeviceToken:' + store
    if (desktop) (window as any).eshopDesktopRuntime = { isDesktop: true, windowRole: 'employee' }
    if (!sessionStorage.getItem('__test_window')) {
      sessionStorage.setItem('__test_window', '1')
      localStorage.setItem('cashier:deviceId', 'desktop-device-1')
      localStorage.setItem(tokenKey, 'previous-run-token')
      if (presetSelection) sessionStorage.setItem('cashier:desktopOperatorSelection:' + store, presetSelection)
      if (handoff === 'fast') {
        localStorage.setItem(tokenKey, 'this-run-token')
        location.reload()
      } else if (handoff === 'slow') {
        setTimeout(() => { localStorage.setItem(tokenKey, 'this-run-token'); location.reload() }, 1500)
      }
    }
    new MutationObserver(() => {
      if (document.querySelector('[aria-label="' + dialog + '"]')) sessionStorage.setItem('__test_dialog_seen', '1')
    }).observe(document, { subtree: true, childList: true })
  }, { store: STORE, handoff: options.handoff, desktop: options.desktop ?? true, presetSelection: options.presetSelection ?? null, dialog: DIALOG })

  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    const module = browserModules.get(url.pathname)
    if (module) return route.fulfill({ contentType: 'text/javascript', body: module })
    if (!url.pathname.startsWith('/api/')) {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html><body><div id="root"></div><script type="module" src="/harness.js"></script></body></html>' })
    }
    const headers = route.request().headers()
    if (url.pathname === '/api/probe') {
      probes.push(headers)
      return route.fulfill({ json: { ok: true } })
    }
    if (url.pathname === '/api/operator-boundary') {
      const token = headers['x-pos-device-token'] ?? ''
      boundaryCalls.push({ token, source: headers['x-pos-operator-source'] ?? '', client: headers['x-lightops-client'] ?? '' })
      const b = options.boundary()
      if (b.enabled === false || headers['x-lightops-client'] !== 'desktop-pos') return route.fulfill({ json: { enabled: false } })
      // Like the real server: the previous run's session was revoked by this run's handoff.
      const deviceValid = (b.deviceAvailable ?? true) && (options.handoff === 'never' || options.handoff === 'none' || token === 'this-run-token')
      const source = headers['x-pos-operator-source'] === 'ACCOUNT' ? 'ACCOUNT' : 'DEVICE'
      const account = b.account ?? null
      const active = source === 'ACCOUNT'
        ? (account ? { source: 'ACCOUNT', role: account.role } : null)
        : (deviceValid ? { source: 'DEVICE', role: 'OWNER' } : null)
      return route.fulfill({ json: {
        enabled: true, selectedSource: source, deviceAvailable: deviceValid, account, active,
        ...(b.omitSameAsDevice ? {} : { sameAsDevice: Boolean(b.sameAsDevice) && deviceValid && account?.role === 'OWNER' }),
      } })
    }
    return route.fulfill({ json: {} })
  })

  await page.goto(`/desktop/pos?mode=pos&storeCode=${STORE}&lang=zh`)
  return {
    boundaryCalls,
    probes,
    selection: () => page.evaluate((store) => sessionStorage.getItem('cashier:desktopOperatorSelection:' + store), STORE),
    dialogSeen: () => page.evaluate(() => sessionStorage.getItem('__test_dialog_seen') === '1'),
    probe: async () => {
      const before = probes.length
      await page.getByRole('button', { name: 'probe' }).click()
      await expect.poll(() => probes.length).toBe(before + 1)
      return probes[probes.length - 1]
    },
  }
}

async function expectAutoDevice(page: Page, h: Awaited<ReturnType<typeof open>>) {
  await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL)
  expect(await h.selection()).toBe('DEVICE')
  expect(await h.dialogSeen()).toBe(false)
  // Nothing was asked or chosen with the previous run's token.
  expect(h.boundaryCalls.length).toBeGreaterThan(0)
  expect(h.boundaryCalls.every((call) => call.token === 'this-run-token' && call.source === 'DEVICE')).toBe(true)
  const headers = await h.probe()
  expect(headers['x-pos-operator-source']).toBe('DEVICE')
  expect(headers['x-pos-device-token']).toBe('this-run-token')
}

test.describe('Desktop startup operator auto-select', () => {
  test('(a) device only: no dialog, DEVICE after the handoff reload', async ({ page }) => {
    const h = await open(page, { handoff: 'slow', boundary: () => ({ account: null }) })
    // During the handoff wait the boundary neither asks nor selects.
    await page.waitForTimeout(800)
    expect(h.boundaryCalls).toHaveLength(0)
    expect(await h.selection()).toBeNull()
    await expectAutoDevice(page, h)
  })

  test('(a) handoff reload that lands before the first load mounts', async ({ page }) => {
    const h = await open(page, { handoff: 'fast', boundary: () => ({ account: null }) })
    await expectAutoDevice(page, h)
  })

  test('(b) same OWNER, same store: DEVICE, not ACCOUNT', async ({ page }) => {
    const h = await open(page, { handoff: 'slow', boundary: () => ({ account: { role: 'OWNER' }, sameAsDevice: true }) })
    await expectAutoDevice(page, h)
  })

  for (const [name, boundary, options] of [
    ['STAFF account', { account: { role: 'STAFF' as const }, sameAsDevice: false }, ['OWNER · 本机授权', 'STAFF · 当前登录账号']],
    ['different OWNER', { account: { role: 'OWNER' as const }, sameAsDevice: false }, ['OWNER · 本机授权', 'OWNER · 当前登录账号']],
    ['server without sameAsDevice', { account: { role: 'OWNER' as const }, omitSameAsDevice: true }, ['OWNER · 本机授权', 'OWNER · 当前登录账号']],
    ['account only', { account: { role: 'OWNER' as const }, sameAsDevice: true, deviceAvailable: false }, ['OWNER · 当前登录账号']],
  ] as const) {
    test(`conflict keeps the dialog: ${name}`, async ({ page }) => {
      const h = await open(page, { handoff: 'slow', boundary: () => boundary })
      const dialog = page.getByRole('dialog', { name: DIALOG })
      await expect(dialog).toBeVisible()
      await expect(dialog.getByRole('heading', { name: '选择本次操作人' })).toBeVisible()
      for (const label of options) await expect(dialog.getByRole('button', { name: new RegExp(label) })).toBeVisible()
      await expect(dialog.getByRole('button')).toHaveCount(options.length)
      expect(await h.selection()).toBeNull()
      expect(h.boundaryCalls.every((call) => call.token === 'this-run-token')).toBe(true)
      // The explicit choice still works exactly as before.
      await dialog.getByRole('button', { name: new RegExp(options[0]) }).click()
      await expect(dialog).toHaveCount(0)
      expect(await h.selection()).toBe(options[0].startsWith('OWNER · 本机授权') ? 'DEVICE' : 'ACCOUNT')
    })
  }

  test('auto-select runs once per window: a later re-check never auto-selects', async ({ page, context }) => {
    let current: Boundary = { account: { role: 'STAFF' }, sameAsDevice: false }
    const h = await open(page, { handoff: 'slow', boundary: () => current })
    const dialog = page.getByRole('dialog', { name: DIALOG })
    await expect(dialog).toBeVisible()
    current = { account: null }
    const calls = h.boundaryCalls.length
    await context.setOffline(true)
    await context.setOffline(false)
    await expect.poll(() => h.boundaryCalls.length).toBeGreaterThan(calls)
    await expect(dialog).toBeVisible()
    expect(await h.selection()).toBeNull()
  })

  test('handoff timeout: no automatic entry with the unconfirmed token, before or after a reload', async ({ page }) => {
    test.setTimeout(60_000)
    const h = await open(page, { handoff: 'never', boundary: () => ({ account: null }) })
    await page.waitForTimeout(8_000)
    expect(h.boundaryCalls).toHaveLength(0)
    expect(await h.dialogSeen()).toBe(false)
    const dialog = page.getByRole('dialog', { name: DIALOG })
    await expect(dialog).toBeVisible({ timeout: 6_000 })
    expect(await h.selection()).toBeNull()
    expect(h.boundaryCalls.every((call) => call.token === 'previous-run-token')).toBe(true)
    // A manual reload without a new token does not turn the timeout into an auto-selection.
    await page.reload()
    await expect(dialog).toBeVisible()
    expect(await h.selection()).toBeNull()
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveCount(0)
  })

  test('an existing selection is kept and not rewritten', async ({ page }) => {
    const h = await open(page, { handoff: 'none', presetSelection: 'ACCOUNT', boundary: () => ({ account: { role: 'STAFF' }, sameAsDevice: false }) })
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText('当前操作人 · STAFF')
    expect(await h.selection()).toBe('ACCOUNT')
    expect(await h.dialogSeen()).toBe(false)
    expect((await h.probe())['x-pos-operator-source']).toBe('ACCOUNT')
  })

  test('boundary disabled: nothing shown, nothing selected', async ({ page }) => {
    const h = await open(page, { handoff: 'slow', boundary: () => ({ enabled: false }) })
    await expect.poll(() => h.boundaryCalls.length).toBeGreaterThan(0)
    await page.waitForTimeout(500)
    await expect(page.getByRole('dialog', { name: DIALOG })).toHaveCount(0)
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveCount(0)
    expect(await h.selection()).toBeNull()
    expect((await h.probe())['x-pos-operator-source']).toBe('DEVICE')
  })

  test('outside the Desktop employee window there is no handoff wait', async ({ page }) => {
    const h = await open(page, { handoff: 'none', desktop: false, boundary: () => ({ account: null }) })
    await expect(page.getByLabel('当前 Desktop 操作人')).toHaveText(DEVICE_LABEL, { timeout: 3_000 })
    expect(await h.selection()).toBe('DEVICE')
    expect(await h.dialogSeen()).toBe(false)
  })
})
