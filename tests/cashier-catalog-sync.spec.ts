import { createHash } from 'node:crypto'
import { build } from 'esbuild'
import { expect, test, type Page } from '@playwright/test'
import type { CatalogProduct } from '../lib/cashier-catalog'

const origin = 'http://127.0.0.1:55489'
const scope = { storeCode: 'LF01', storeId: 'fixture-store', tenantId: 'fixture-tenant' }
const category = { id: 'group', name: '冷饮 / ភេសជ្ជៈ 🍋 "冷" \\货架\t\u0001', parentId: null }
const categoryDigest = createHash('sha256').update(JSON.stringify([category.id, category.name, category.parentId])).digest('hex')
const updatedAt = '2026-12-04T08:00:00.000Z'
const auxBarcode = '6934502301867'
let harness: string

type Harness = {
  version: string | null
  source: string
  error: number | null
  cacheFailed: boolean
  count: number
  aux: CatalogProduct[]
  uncategorized: number
  committed: number
  aborted: number
}
declare global {
  interface Window {
    lf01a: Harness
    lf01AbortWrite: boolean
  }
}

test.use({ baseURL: origin, extraHTTPHeaders: {} })

test.beforeAll(async () => {
  const result = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { catalogCodeMatches, subscribeCashierCatalog } from './lib/cashier-catalog'
        window.lf01a = { version: null, source: 'none', error: null, cacheFailed: false, count: 0, aux: [], committed: 0, aborted: 0 }
        const transaction = IDBDatabase.prototype.transaction
        IDBDatabase.prototype.transaction = function(names, mode, ...options) {
          const tx = transaction.call(this, names, mode, ...options)
          if (mode === 'readwrite' && tx.objectStoreNames.contains('cashier_products')) {
            tx.addEventListener('complete', () => window.lf01a.committed++)
            tx.addEventListener('abort', () => window.lf01a.aborted++)
          }
          return tx
        }
        const put = IDBObjectStore.prototype.put
        IDBObjectStore.prototype.put = function(value) {
          const req = put.call(this, value)
          if (window.lf01AbortWrite && this.name === 'cashier_products') {
            window.lf01AbortWrite = false
            const tx = this.transaction
            queueMicrotask(() => tx.abort())
          }
          return req
        }
        const receive = state => {
          Object.assign(window.lf01a, {
            version: state.snapshot?.version ?? null, source: state.source, error: state.error,
            cacheFailed: state.cacheFailed, count: state.snapshot?.products.length ?? 0,
            aux: catalogCodeMatches(state.snapshot, '6934502301867'),
            uncategorized: state.snapshot?.products.filter(product => product.categoryId === null).length ?? 0,
          })
        }
        Object.defineProperty(document, 'hidden', { value: false })
        subscribeCashierCatalog('LF01', receive)
        subscribeCashierCatalog('LF01', () => {})
      `,
    },
    bundle: true, platform: 'browser', write: false,
  })
  harness = result.outputFiles[0].text
})

function products(count = 602): CatalogProduct[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `p${String(index).padStart(5, '0')}`, barcode: `B${index}`, name: `Product ${index}`,
    categoryId: category.id, spec: null, sellPrice: 2, imageUrl: null, status: 'ACTIVE', updatedAt,
    ...(index === 520 ? { mainUnitName: null, auxUnitName: 'case', auxBarcode,
      auxEnabled: true, auxConversionFactor: 24, auxSellPrice: 17 } : {}),
  }))
}

function digest(rows: CatalogProduct[]) {
  return createHash('sha256').update(rows.map(p => JSON.stringify([p.id, p.updatedAt])).sort().join('\n')).digest('hex')
}

test('catalog recovers automatically and commits one complete snapshot across windows', async ({ page, context }) => {
  let rows = products()
  let version = 'a'.repeat(64)
  let fail = false
  let missingCategory = false
  let outOfDateProof = false
  let delayProbe = true
  let pages = 0
  let probes = 0
  let confirmations = 0
  let bytes = 0
  const fixture = async (tab: Page) => {
    await tab.route('**/*', async route => {
      const url = new URL(route.request().url())
      if (url.origin !== origin) return route.abort()
      if (url.pathname === '/client.js') return route.fulfill({ body: harness, contentType: 'text/javascript' })
      if (url.pathname !== '/api/cashier/store') return route.fulfill({
        contentType: 'text/html', body: '<!doctype html><script src="/client.js"></script>',
      })
      const mode = url.searchParams.get('catalog')
      if (mode === 'revision') {
        if (url.searchParams.has('verify')) confirmations += 1
        else probes += 1
        if (delayProbe) await new Promise(resolve => setTimeout(resolve, 350))
        if (fail) return route.fulfill({ status: 503, json: {} })
        const checkedVersion = outOfDateProof && url.searchParams.has('verify') ? 'd'.repeat(64) : version
        const payload = JSON.stringify({ ...scope, version: checkedVersion, categoryDigest })
        bytes += Buffer.byteLength(payload)
        return route.fulfill({ contentType: 'application/json', body: payload })
      }
      pages += 1
      const after = url.searchParams.get('after') ?? ''
      const rest = rows.filter(p => p.id > after)
      const items = rest.slice(0, 200)
      const more = rest.length > 200
      return route.fulfill({ json: {
        ...scope, products: items, multiUnitEligible: true, currencyCode: 'USD',
        categories: more || missingCategory ? [] : [category],
        nextCursor: more ? items.at(-1)?.id : null,
        ...(more ? {} : { proof: { digest: digest(rows), totalCount: rows.length, verifiedAt: Date.now() } }),
      } })
    })
  }

  const other = await context.newPage()
  await Promise.all([fixture(page), fixture(other)])
  await Promise.all([page.goto(origin), other.goto(origin)])
  const state = (tab = page) => tab.evaluate(() => window.lf01a)
  const wake = (tab = page) => tab.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(async () => [await state(), await state(other)].map(value => value.count)).toEqual([602, 602])
  expect(probes).toBe(1)
  expect(pages).toBe(4)
  expect(confirmations).toBe(1)
  expect((await state()).committed + (await state(other)).committed).toBe(1)
  expect((await state()).aux[0]).toMatchObject({ mainUnitName: null, auxConversionFactor: 24, auxSellPrice: 17 })
  delayProbe = false

  await Promise.all([wake(), wake(other)])
  await expect.poll(() => probes).toBe(2)
  expect(pages).toBe(4)
  expect((await state()).committed + (await state(other)).committed).toBe(1)

  fail = true
  await wake()
  await expect.poll(async () => (await state()).error).toBe(503)
  expect((await state()).count).toBe(602)
  const recoveryStart = Date.now()
  fail = false
  rows = products(603)
  rows[520] = { ...rows[520], auxSellPrice: 19, imageUrl: '/new-image', imageUrls: ['/new-image', '/second'] }
  version = 'b'.repeat(64)
  await expect.poll(async () => [await state(), await state(other)].map(value => value.aux[0]?.auxSellPrice)).toEqual([19, 19])
  const retryRecoveryMs = Date.now() - recoveryStart
  expect((await state()).aux[0].imageUrls).toEqual(['/new-image', '/second'])
  expect(pages).toBe(8)
  expect((await state()).committed + (await state(other)).committed).toBe(2)

  await other.close()
  version = 'c'.repeat(64)
  missingCategory = true
  await wake()
  await expect.poll(async () => (await state()).error).toBe(0)
  expect((await state()).version).toBe('b'.repeat(64))
  expect((await state()).committed + (await state()).aborted).toBeLessThanOrEqual(2)

  missingCategory = false
  outOfDateProof = true
  await wake()
  await expect.poll(() => confirmations).toBe(3)
  await expect.poll(async () => (await state()).version).toBe('b'.repeat(64))
  outOfDateProof = false
  rows = rows.filter(product => product.auxBarcode !== auxBarcode)
  await page.evaluate(() => { window.lf01AbortWrite = true })
  await wake()
  await expect.poll(async () => (await state()).cacheFailed).toBe(true)
  expect((await state()).aborted).toBe(1)
  expect((await state()).version).toBe('b'.repeat(64))
  await context.setOffline(true)
  await expect.poll(async () => (await state()).source).toBe('cache')
  expect((await state()).version).toBe('b'.repeat(64))
  expect((await state()).aux[0].auxSellPrice).toBe(19)

  await context.setOffline(false)
  await expect.poll(async () => (await state()).version).toBe('c'.repeat(64))
  expect((await state()).aux).toEqual([])
  console.log(JSON.stringify({ multiWindowColdProbes: 1, unchangedCatalogPages: 0,
    unchangedLocalWrites: 0, revisionResponseBytes: bytes / (probes + confirmations - 1),
    retryRecoveryMs, interruptedWriteRollbacks: 1 }))
})

test('open foreground catalog learns a change on its normal timer', async ({ page }) => {
  test.setTimeout(40_000)
  const initial = products(1)
  let rows = initial
  let version = 'a'.repeat(64)
  let probes = 0
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/client.js') return route.fulfill({ body: harness, contentType: 'text/javascript' })
    if (url.pathname !== '/api/cashier/store') return route.fulfill({
      contentType: 'text/html', body: '<!doctype html><script src="/client.js"></script>',
    })
    if (url.searchParams.get('catalog') === 'revision') {
      if (!url.searchParams.has('verify')) probes += 1
      return route.fulfill({ json: { ...scope, version, categoryDigest } })
    }
    return route.fulfill({ json: { ...scope, products: rows, categories: [category], nextCursor: null,
      proof: { digest: digest(rows), totalCount: rows.length, verifiedAt: Date.now() } } })
  })
  await page.goto(origin)
  await expect.poll(() => page.evaluate(() => window.lf01a.count)).toBe(1)
  const changedAt = performance.now()
  rows = products(2)
  rows[1] = { ...rows[1], categoryId: 'outside-this-tenant', auxEnabled: true, auxBarcode, auxConversionFactor: 0 }
  version = 'b'.repeat(64)
  await expect.poll(() => page.evaluate(() => window.lf01a.count), {
    intervals: [100, 250, 500], timeout: 34_000,
  }).toBe(2)
  expect(probes).toBe(2)
  expect(await page.evaluate(() => window.lf01a.committed)).toBe(2)
  expect(await page.evaluate(() => window.lf01a.uncategorized)).toBe(1)
  expect(await page.evaluate(() => window.lf01a.aux)).toEqual([])
  console.log(JSON.stringify({ foregroundTimerUpdateMs: Math.round(performance.now() - changedAt) }))
})

test('a window whose first write failed adopts the committed copy from another window', async ({ page, context }) => {
  const rows = products(1)
  const version = 'a'.repeat(64)
  await context.route('**/*', async route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/client.js') return route.fulfill({ body: harness, contentType: 'text/javascript' })
    if (url.pathname !== '/api/cashier/store') return route.fulfill({
      contentType: 'text/html', body: '<!doctype html><script src="/client.js"></script>',
    })
    if (url.searchParams.get('catalog') === 'revision') return route.fulfill({ json: { ...scope, version, categoryDigest } })
    return route.fulfill({ json: { ...scope, products: rows, categories: [category], nextCursor: null,
      proof: { digest: digest(rows), totalCount: rows.length, verifiedAt: Date.now() } } })
  })
  await page.addInitScript(() => { window.lf01AbortWrite = true })
  await page.goto(origin)
  await expect.poll(() => page.evaluate(() => window.lf01a.cacheFailed)).toBe(true)
  expect(await page.evaluate(() => window.lf01a.aborted)).toBe(1)
  const other = await context.newPage()
  await other.goto(origin)
  await expect.poll(() => other.evaluate(() => window.lf01a.committed)).toBe(1)
  await expect.poll(() => page.evaluate(() => window.lf01a.cacheFailed)).toBe(false)
  await context.setOffline(true)
  await expect.poll(() => page.evaluate(() => window.lf01a.source)).toBe('cache')
  expect(await page.evaluate(() => window.lf01a.count)).toBe(1)
})
