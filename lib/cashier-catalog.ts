'use client'

import {
  cacheCashierProducts,
  getCashierProductCache,
  verifyCashierCatalog,
  type CashierCachedProductInput,
  type CashierCatalogContext,
  type CashierCatalogProof,
  type CashierProductCacheMeta,
} from './cashier-offline-db'
import { CASHIER_CATALOG_NAME_FORMAT, type CashierCatalogNameFormat } from './electronic-menu'

const CHECK_MS = 30_000
const MIN_CHECK_INTERVAL_MS = 10_000
const RETRY_MS = 2_000
const LEGACY_MS = 120_000
const REQUEST_MS = 8_000
const DOWNLOAD_MS = 60_000

export type CatalogProduct = CashierCachedProductInput & { code?: string | null }
type Category = { id: string; name: string; parentId: string | null }
type Scope = { storeCode: string; storeId: string; tenantId: string }
type Revision = Scope & { version: string; categoryDigest: string; nameFormat?: CashierCatalogNameFormat }
type Catalog = Scope & {
  products: CatalogProduct[]
  categories: Category[]
  context: CashierCatalogContext
  proof?: CashierCatalogProof
  version?: string
  nameFormat?: CashierCatalogNameFormat
}
type Snapshot = Catalog & { codes: Map<string, CatalogProduct[]> }
type Cached = { snapshot: Snapshot; meta: CashierProductCacheMeta }
export type CatalogState = {
  snapshot: Snapshot | null
  source: 'online' | 'cache' | 'none'
  meta: CashierProductCacheMeta | null
  checkedAt: number
  error: number | null
  cacheFailed: boolean
}
const emptyState: CatalogState = { snapshot: null, source: 'none', meta: null, checkedAt: 0, error: null, cacheFailed: false }
type Listener = (state: CatalogState) => void

class CatalogError extends Error {
  constructor(readonly status = 0) { super('CASHIER_CATALOG_UNAVAILABLE') }
}

function catalogContext(value: Partial<CashierCatalogContext>): CashierCatalogContext {
  return {
    storeName: value.storeName ?? '',
    currencyCode: value.currencyCode ?? 'USD',
    printKitchenTicket: value.printKitchenTicket === true,
    multiUnitEligible: value.multiUnitEligible === true,
  }
}

function sameScope(a: Scope, b: Scope) {
  return a.storeCode === b.storeCode && a.storeId === b.storeId && a.tenantId === b.tenantId
}

function sameVersion(a: Catalog, b: Scope & { version?: string; nameFormat?: CashierCatalogNameFormat }) {
  return !!a.version && sameScope(a, b) && a.version === b.version &&
    (!b.nameFormat || a.nameFormat === b.nameFormat)
}

function cleanCode(value: string) {
  return value.replace(/[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g, '').trim().toLowerCase()
}

function indexCatalog(catalog: Catalog): Snapshot {
  const products = [...catalog.products].sort((a, b) => a.name.localeCompare(b.name))
  const codes = new Map<string, CatalogProduct[]>()
  for (const product of products) {
    const keys = new Set([`b:${product.barcode}`])
    if (product.auxEnabled && product.auxBarcode && hasValidCatalogAuxiliaryUnit(product)) keys.add(`b:${product.auxBarcode}`)
    for (const value of [product.sku, product.code]) {
      if (value && cleanCode(value)) keys.add(`s:${cleanCode(value)}`)
    }
    for (const key of keys) {
      const existing = codes.get(key)
      if (existing) existing.push(product)
      else codes.set(key, [product])
    }
  }
  return { ...catalog, products, codes }
}

export function catalogCodeMatches(snapshot: Snapshot | null, code: string) {
  if (!snapshot) return []
  return [...new Set([
    ...(snapshot.codes.get(`b:${code}`) ?? []),
    ...(snapshot.codes.get(`s:${cleanCode(code)}`) ?? []),
  ])]
}

async function fetchCatalog(storeCode: string, params: Record<string, string>, signal: AbortSignal) {
  const query = new URLSearchParams({ storeCode, ...params, names: CASHIER_CATALOG_NAME_FORMAT })
  const result = await fetch(`/api/cashier/store?${query}`, {
    cache: 'no-store', signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_MS)]),
  })
  if (!result.ok) throw new CatalogError(result.status)
  return result.json()
}

function parseRevision(value: unknown, storeCode: string): Revision | null {
  const row = value as Partial<Revision> & { products?: unknown }
  if (row && row.version === undefined && Array.isArray(row.products)) return null
  if (!row || row.storeCode !== storeCode || typeof row.tenantId !== 'string' || !row.tenantId ||
      typeof row.storeId !== 'string' || !row.storeId ||
      typeof row.version !== 'string' || !/^[a-f0-9]{64}$/.test(row.version) ||
      (row.nameFormat !== undefined && row.nameFormat !== CASHIER_CATALOG_NAME_FORMAT) ||
      typeof row.categoryDigest !== 'string' || !/^[a-f0-9]{64}$/.test(row.categoryDigest)) throw new CatalogError()
  return row as Revision
}

function isCatalogProduct(value: unknown): value is CatalogProduct {
  const p = value as CatalogProduct | null
  return !!p && typeof p.id === 'string' && typeof p.name === 'string' &&
    [p.nameZh, p.nameEn, p.nameKm].every(name => name == null || typeof name === 'string') &&
    typeof p.barcode === 'string' && Number.isFinite(p.sellPrice) &&
    typeof p.updatedAt === 'string' && Number.isFinite(Date.parse(p.updatedAt)) &&
    (p.status === undefined || p.status === 'ACTIVE') &&
    (p.categoryId === null || typeof p.categoryId === 'string') &&
    (p.spec === null || typeof p.spec === 'string') &&
    (p.imageUrl === null || typeof p.imageUrl === 'string') &&
    (p.imageUrls === undefined || (Array.isArray(p.imageUrls) && p.imageUrls.every(url => typeof url === 'string'))) &&
    (p.auxEnabled === undefined || typeof p.auxEnabled === 'boolean')
}

function categoryIds(categories: Category[]) {
  const ids = new Set<string>()
  for (const item of categories) {
    if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id) ||
        typeof item.name !== 'string' || (item.parentId !== null && typeof item.parentId !== 'string')) throw new CatalogError()
    ids.add(item.id)
  }
  return ids
}

async function categoryDigest(categories: Category[]) {
  // PostgreSQL's C collation compares UTF-8 in code-point order.
  const ordered = [...categories].sort((a, b) => {
    const left = Array.from(a.id)
    const right = Array.from(b.id)
    const different = left.findIndex((value, index) => value !== right[index])
    if (different === -1 || different === right.length) return left.length - right.length
    return left[different].codePointAt(0)! - right[different].codePointAt(0)!
  })
  const json = ordered.map(c => JSON.stringify([c.id, c.name, c.parentId])).join('\n')
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json))
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('')
}

export function hasValidCatalogAuxiliaryUnit(p: CatalogProduct) {
  return typeof p.auxUnitName === 'string' && !!p.auxUnitName.trim() &&
    typeof p.auxBarcode === 'string' && !!p.auxBarcode.trim() &&
    typeof p.auxConversionFactor === 'number' && Number.isInteger(p.auxConversionFactor) && p.auxConversionFactor >= 2 &&
    typeof p.auxSellPrice === 'number' && Number.isFinite(p.auxSellPrice) && p.auxSellPrice > 0
}

export async function downloadCashierCatalog(storeCode: string, revision: Revision | null, signal: AbortSignal): Promise<Catalog> {
  const products: CatalogProduct[] = []
  const productIds = new Set<string>()
  let previous: Catalog | undefined
  let after: string | null = null
  do {
    const body = await fetchCatalog(storeCode, { catalog: '1', ...(after ? { after } : {}) }, signal)
    const legacy = body.nextCursor === undefined
    if (!Array.isArray(body.products) || !Array.isArray(body.categories) ||
        typeof body.tenantId !== 'string' || !body.tenantId ||
        typeof body.storeId !== 'string' || !body.storeId ||
        (body.storeCode !== storeCode && (!legacy || body.storeCode !== undefined)) ||
        (legacy && (after !== null || revision !== null)) ||
        (!legacy && (body.products.length > 200 || (body.nextCursor !== null && body.products.length !== 200)))) {
      throw new CatalogError()
    }
    const context = catalogContext(body)
    const current: Catalog = {
      storeCode, storeId: body.storeId, tenantId: body.tenantId, products, categories: body.categories,
      context, proof: body.proof, version: revision?.version, nameFormat: revision?.nameFormat,
    }
    if ((revision && !sameScope(revision, current)) ||
        (previous && (!sameScope(previous, current) || JSON.stringify(previous.context) !== JSON.stringify(context)))) throw new CatalogError()
    if (!legacy) {
      for (const product of body.products as unknown[]) {
        if (!isCatalogProduct(product) || !product.id || productIds.has(product.id)) throw new CatalogError()
        if (revision?.nameFormat && [product.nameZh, product.nameEn, product.nameKm].includes(undefined)) {
          throw new CatalogError()
        }
        productIds.add(product.id)
      }
      if (body.nextCursor !== null && (body.nextCursor !== body.products.at(-1)?.id ||
          body.categories.length !== 0 || body.proof !== undefined)) throw new CatalogError()
    }
    products.push(...body.products)
    if (legacy) return { ...current, proof: undefined }
    if (body.nextCursor === null) {
      const ids = categoryIds(current.categories)
      if (!current.proof || !await verifyCashierCatalog(products, current.proof)) throw new CatalogError()
      const missingCategory = (id: string | null) => id !== null && !ids.has(id)
      if (revision) {
        if (await categoryDigest(current.categories) !== revision.categoryDigest) throw new CatalogError()
        const confirmed = parseRevision(await fetchCatalog(storeCode, { catalog: 'revision', verify: '1' }, signal), storeCode)
        if (!confirmed || !sameVersion(current, confirmed) || current.nameFormat !== confirmed.nameFormat ||
            confirmed.categoryDigest !== revision.categoryDigest) throw new CatalogError()
      } else if (products.some(p => missingCategory(p.categoryId)) || current.categories.some(c => missingCategory(c.parentId))) {
        throw new CatalogError()
      }
      // The cloud digest distinguishes a missing page dependency from legacy
      // references outside this scope. Preserve eligible main-unit sales.
      return { ...current,
        products: products.map(p => ({ ...p,
          ...(missingCategory(p.categoryId) ? { categoryId: null } : {}),
          ...(p.auxEnabled && !hasValidCatalogAuxiliaryUnit(p) ? { auxEnabled: false } : {}),
        })),
        categories: current.categories.map(c => missingCategory(c.parentId) ? { ...c, parentId: null } : c),
      }
    }
    previous = current
    after = body.nextCursor
  } while (after)
  throw new CatalogError()
}

async function restoreCatalog(storeCode: string): Promise<Cached | null> {
  const cached = await getCashierProductCache(storeCode)
  if (!cached) return null
  const { meta, products } = cached
  return {
    meta,
    snapshot: indexCatalog({
      storeCode, storeId: meta.storeId, tenantId: meta.tenantId, categories: meta.categories ?? [],
      context: meta.catalogContext ?? catalogContext({}), proof: meta.catalogProof,
      version: meta.catalogVersion, nameFormat: meta.nameFormat,
      products: products.map(p => ({
        id: p.productId, name: p.name, spec: p.spec, barcode: p.barcode, sku: p.sku,
        nameZh: p.nameZh, nameEn: p.nameEn, nameKm: p.nameKm,
        sellPrice: p.price, categoryId: p.categoryId, imageUrl: p.imageUrl, imageUrls: p.imageUrls,
        status: p.status, updatedAt: p.updatedAt, mainUnitName: p.mainUnitName,
        auxUnitName: p.auxUnitName, auxBarcode: p.auxBarcode, auxSellPrice: p.auxSellPrice,
        auxConversionFactor: p.auxConversionFactor, auxEnabled: p.auxEnabled,
      })),
    }),
  }
}

function createStoreSync(storeCode: string) {
  const listeners = new Set<Listener>()
  const lifetime = new AbortController()
  const { signal } = lifetime
  // Use the same store lock for writes, and share versions only with matching clients.
  const channel = typeof BroadcastChannel === 'function'
    ? new BroadcastChannel(`lf01-catalog:${storeCode}:${CASHIER_CATALOG_NAME_FORMAT}`)
    : null
  let state = emptyState
  let cached: Cached | null = null
  let pending: Snapshot | null = null
  let timer: number | undefined
  let inFlight = false
  let retry = RETRY_MS
  let nextCheckAt = 0
  let networkAttempt: AbortController | null = null

  function publish(next: CatalogState) {
    if (signal.aborted) return
    state = next
    for (const notify of listeners) notify(state)
  }

  function fallback(error: number | null) {
    publish({
      ...emptyState, error, snapshot: cached?.snapshot ?? null,
      source: cached ? 'cache' : 'none', meta: cached?.meta ?? null,
    })
  }

  function schedule(delay: number) {
    window.clearTimeout(timer)
    if (!signal.aborted && !document.hidden && navigator.onLine) timer = window.setTimeout(wake, delay)
  }

  function checked(snapshot: Snapshot, at: number) {
    pending = null
    nextCheckAt = at + (snapshot.version ? CHECK_MS : LEGACY_MS)
    retry = RETRY_MS
    publish({ snapshot, source: 'online', meta: cached?.meta ?? null, checkedAt: at, error: null, cacheFailed: false })
  }

  async function refresh() {
    if (signal.aborted || !navigator.onLine) return
    const attempt = new AbortController()
    networkAttempt = attempt
    const deadline = AbortSignal.any([signal, attempt.signal, AbortSignal.timeout(DOWNLOAD_MS)])
    const revision = parseRevision(await fetchCatalog(storeCode, { catalog: 'revision' }, deadline), storeCode)
    deadline.throwIfAborted()
    const snapshot = state.snapshot
    if (snapshot && revision && sameVersion(snapshot, revision) && !state.cacheFailed) {
      checked(snapshot, Date.now())
      channel?.postMessage({ revision, checkedAt: state.checkedAt })
      return
    }
    if (revision && cached && !sameScope(revision, cached.snapshot)) {
      cached = null
      fallback(null)
    }
    const staged = revision && pending && sameVersion(pending, revision) ? pending : null
    const next = staged ?? indexCatalog(await downloadCashierCatalog(storeCode, revision, deadline))
    deadline.throwIfAborted()
    if (next.proof) {
      try {
        const names = new Map(next.categories.map(category => [category.id, category.name]))
        const meta = await cacheCashierProducts({
          tenantId: next.tenantId, storeId: next.storeId, storeCode: next.storeCode, version: next.version,
          nameFormat: next.nameFormat,
          context: next.context, categories: next.categories, proof: next.proof, signal: deadline,
          products: next.products.map(p => ({ ...p, categoryName: names.get(p.categoryId ?? '') ?? null })),
        })
        if (meta.catalogProof === next.proof) cached = { snapshot: next, meta }
        else {
          cached = await restoreCatalog(storeCode)
          if (!cached || !sameVersion(cached.snapshot, next)) throw new CatalogError()
          checked(cached.snapshot, Date.now())
          if (revision) channel?.postMessage({ revision, checkedAt: state.checkedAt })
          return
        }
      } catch (error) {
        if (error instanceof CatalogError) throw error
        deadline.throwIfAborted()
        pending = next
        // Keep a committed generation visible when a replacement write fails.
        // An online terminal without a cache can still sell from verified memory.
        nextCheckAt = Date.now() + retry
        retry = Math.min(CHECK_MS, retry * 2)
        publish({
          snapshot: cached?.snapshot ?? next, source: cached ? 'cache' : 'online',
          meta: cached?.meta ?? null, checkedAt: 0, error: 0, cacheFailed: true,
        })
        return
      }
    }
    deadline.throwIfAborted()
    checked(next, Date.now())
    if (revision) channel?.postMessage({ revision, checkedAt: state.checkedAt })
  }

  function wake() {
    if (signal.aborted || document.hidden || !navigator.onLine || inFlight) return
    const wait = nextCheckAt - Date.now()
    if (wait > 0) return schedule(wait)
    inFlight = true
    const request = navigator.locks
      ? navigator.locks.request(`lf01-catalog:${storeCode}`, { ifAvailable: true }, async lock => {
          if (lock && !signal.aborted) await refresh()
          else nextCheckAt = Date.now() + RETRY_MS
        })
      : refresh()
    void request.catch(error => {
      if (signal.aborted || networkAttempt?.signal.aborted) return
      const status = error instanceof CatalogError ? error.status : 0
      if (status === 401 || status === 403 || status === 404) {
        cached = null
        pending = null
        fallback(status)
      } else if (state.snapshot && state.source === 'online') {
        publish({ ...state, checkedAt: 0, error: status })
      } else fallback(status)
      nextCheckAt = Date.now() + retry
      retry = Math.min(CHECK_MS, retry * 2)
    }).finally(() => {
      networkAttempt = null
      inFlight = false
      schedule(Math.max(0, nextCheckAt - Date.now()))
    })
  }

  if (channel) channel.onmessage = ({ data }) => {
    if (signal.aborted || !navigator.onLine || inFlight || !data ||
        typeof data.checkedAt !== 'number' || data.checkedAt <= state.checkedAt ||
        Date.now() - data.checkedAt < 0 || Date.now() - data.checkedAt > CHECK_MS) return
    let revision: Revision | null
    try { revision = parseRevision(data.revision, storeCode) } catch { return }
    if (!revision) return
    const current = state.snapshot
    if (current && cached && sameVersion(current, revision) && sameVersion(cached.snapshot, revision)) {
      checked(current, data.checkedAt)
      return schedule(Math.max(0, nextCheckAt - Date.now()))
    }
    const at = data.checkedAt as number
    void restoreCatalog(storeCode).then(stored => {
      if (signal.aborted || !navigator.onLine || inFlight || at <= state.checkedAt ||
          !stored || !sameVersion(stored.snapshot, revision)) return
      cached = stored
      checked(stored.snapshot, at)
      schedule(Math.max(0, nextCheckAt - Date.now()))
    }).catch(() => {})
  }

  function offline() {
    networkAttempt?.abort()
    window.clearTimeout(timer)
    nextCheckAt = 0
    fallback(cached ? null : 0)
  }
  function online() {
    nextCheckAt = 0
    wake()
  }
  function visibility() {
    if (document.hidden) window.clearTimeout(timer)
    else wake()
  }

  window.addEventListener('online', online, { signal })
  window.addEventListener('offline', offline, { signal })
  document.addEventListener('visibilitychange', visibility, { signal })
  void restoreCatalog(storeCode).then(stored => {
    if (signal.aborted || inFlight || state.snapshot) return
    cached = stored
    fallback(cached || navigator.onLine ? null : 0)
  }).catch(() => {}).finally(wake)

  return {
    listeners,
    state: () => state,
    checkSoon() {
      if (inFlight || state.error !== null) return
      nextCheckAt = Math.min(nextCheckAt, Math.max(Date.now(), state.checkedAt + MIN_CHECK_INTERVAL_MS))
      wake()
    },
    stop() {
      lifetime.abort()
      channel?.close()
      window.clearTimeout(timer)
    },
  }
}

const activeStores = new Map<string, ReturnType<typeof createStoreSync>>()

export function requestCashierCatalogCheck(storeCode: string) {
  activeStores.get(storeCode)?.checkSoon()
}

export function subscribeCashierCatalog(storeCode: string, notify: Listener) {
  let store = activeStores.get(storeCode)
  if (!store) {
    store = createStoreSync(storeCode)
    activeStores.set(storeCode, store)
  }
  const current = store
  current.listeners.add(notify)
  notify(current.state())
  return () => {
    current.listeners.delete(notify)
    if (current.listeners.size === 0) {
      current.stop()
      activeStores.delete(storeCode)
    }
  }
}
