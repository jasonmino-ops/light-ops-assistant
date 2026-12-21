/**
 * ES-DINE-IN-FLOORPLAN-01 — the floor plan against a disposable loopback
 * PostgreSQL (same opt-in as tests/dine-in-m1-db.test.ts): saving, optimistic
 * concurrency, store and tenant isolation, the route's role gate, that saving
 * changes no business row, and the pre-migration fallback.
 */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test, { after } from 'node:test'
import { FLOOR_LAYOUT_SCHEMA, type FloorLayout } from '../lib/dine-in/floor-layout'

const sample = (): FloorLayout => ({
  schema: FLOOR_LAYOUT_SCHEMA,
  canvas: { cols: 48, rows: 30 },
  tables: [],
  elements: [{ id: 'wall-1', kind: 'WALL', x: 0, y: 0, w: 48, h: 0.5, label: '' }],
})

// ── PostgreSQL ────────────────────────────────────────────────────────────────

const databaseUrl = process.env.ES_DINE_IN_TEST_DATABASE_URL ?? ''
function disposableUrlError(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) return 'PostgreSQL URL required'
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return 'loopback only'
    if (!/^dine_in_test_[a-z0-9_]+$/.test(url.pathname.slice(1))) return 'database must be named dine_in_test_*'
    return null
  } catch { return 'explicit disposable PostgreSQL URL required' }
}
const skip = process.env.ES_DINE_IN_TEST_DATABASE !== '1'
  ? 'NOT RUN: set ES_DINE_IN_TEST_DATABASE=1 and ES_DINE_IN_TEST_DATABASE_URL'
  : process.env.ES_DINE_IN_TEST_DISPOSABLE !== '1'
    ? 'NOT RUN: ES_DINE_IN_TEST_DISPOSABLE=1 acknowledgment required'
    : process.env.VERCEL_ENV
      ? 'NOT RUN: refuses to run inside a Vercel environment'
      : disposableUrlError(databaseUrl) || false

test('database availability: a required run cannot pass by skipping', () => {
  if (process.env.ES_DINE_IN_TEST_REQUIRED === '1') assert.equal(skip, false, String(skip))
})

if (!skip) process.env.DATABASE_URL = databaseUrl

type Fx = Awaited<ReturnType<typeof fixture>>
const closers: (() => Promise<void>)[] = []
after(async () => { for (const close of closers) await close().catch(() => {}) })

async function db() {
  const [{ PrismaClient }, { PrismaPg }, pg] = await Promise.all([import('@prisma/client'), import('@prisma/adapter-pg'), import('pg')])
  const pool = new pg.default.Pool({ connectionString: databaseUrl, max: 3 })
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool), log: [] })
  closers.push(async () => { await prisma.$disconnect(); await pool.end() })
  return prisma
}

async function fixture() {
  const prisma = await db()
  const tag = randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()
  const tenant = await prisma.tenant.create({ data: { name: `floor ${tag}` } })
  const other = await prisma.tenant.create({ data: { name: `floor other ${tag}` } })
  const makeStore = async (tenantId: string, suffix: string) => {
    const store = await prisma.store.create({ data: { tenantId, code: `FL${tag}${suffix}`, name: `floor ${suffix}`, businessType: 'FOOD' } })
    await prisma.v3PrintControlPlane.create({ data: { tenantId, storeId: store.id, mode: 'V3_ACTIVE' } })
    return { id: store.id, code: store.code, scope: { tenantId, storeId: store.id } }
  }
  const a = await makeStore(tenant.id, 'A')
  const b = await makeStore(tenant.id, 'B')
  const x = await makeStore(other.id, 'X')
  const owner = await prisma.user.create({ data: { tenantId: tenant.id, username: `fo-${tag}`, displayName: 'Owner', role: 'OWNER' } })
  const staff = await prisma.user.create({ data: { tenantId: tenant.id, username: `fs-${tag}`, displayName: 'Staff', role: 'STAFF' } })
  for (const store of [a, b]) await prisma.userStoreRole.create({ data: { tenantId: tenant.id, userId: owner.id, storeId: store.id, role: 'OWNER' } })
  await prisma.userStoreRole.create({ data: { tenantId: tenant.id, userId: staff.id, storeId: a.id, role: 'STAFF' } })
  const t1 = await prisma.diningTable.create({ data: { ...a.scope, name: 'T1' } })
  const t2 = await prisma.diningTable.create({ data: { ...a.scope, name: 'R1', areaKind: 'ROOM' } })
  const bTable = await prisma.diningTable.create({ data: { ...b.scope, name: 'B1' } })
  return { prisma, a, b, x, owner: { userId: owner.id, role: 'OWNER' as const }, staff: { userId: staff.id, role: 'STAFF' as const }, t1, t2, bTable }
}

function plan(fx: Fx, tableIds: string[] = [fx.t1.id, fx.t2.id]): FloorLayout {
  return { ...sample(), tables: tableIds.map((tableId, i) => ({ tableId, x: 2 + i * 6, y: 2, w: 4, h: 4, shape: 'SQUARE' as const })) }
}

test('store: first save, versioned update, conflict, idempotent resend and audit row', { skip }, async () => {
  const { readFloorLayout, saveFloorLayout, FLOOR_LAYOUT_SAVED_ACTION } = await import('../lib/dine-in/floor-layout-store')
  const fx = await fixture()
  assert.deepEqual(await readFloorLayout(fx.prisma, fx.a.scope), { layout: null, version: 0, updatedAt: null, storage: 'READY' })
  const first = await saveFloorLayout(fx.prisma, fx.a.scope, fx.owner, { baseVersion: 0, layout: plan(fx) })
  assert.equal(first.version, 1)
  assert.deepEqual(first.layout, plan(fx))
  // Another terminal still holding version 0 cannot overwrite it with a different plan.
  await assert.rejects(saveFloorLayout(fx.prisma, fx.a.scope, fx.owner, { baseVersion: 0, layout: plan(fx, [fx.t1.id]) }), { code: 'LAYOUT_VERSION_CONFLICT' })
  // Re-sending the stored plan after an unknown outcome is a success, not a new version.
  const resent = await saveFloorLayout(fx.prisma, fx.a.scope, fx.owner, { baseVersion: 0, layout: plan(fx) })
  assert.equal(resent.version, 1)
  const second = await saveFloorLayout(fx.prisma, fx.a.scope, fx.owner, { baseVersion: 1, layout: plan(fx, [fx.t2.id]) })
  assert.equal(second.version, 2)
  const read = await readFloorLayout(fx.prisma, fx.a.scope)
  assert.equal(read.version, 2)
  assert.deepEqual(read.layout?.tables.map((p) => p.tableId), [fx.t2.id])
  const logs = await fx.prisma.operationLog.findMany({ where: { storeId: fx.a.id, actionType: FLOOR_LAYOUT_SAVED_ACTION } })
  assert.equal(logs.length, 2)
  await assert.rejects(saveFloorLayout(fx.prisma, fx.a.scope, fx.owner, { baseVersion: '2', layout: plan(fx) }), { code: 'LAYOUT_VERSION_REQUIRED' })
})

test('store: concurrent first saves from two terminals leave exactly one winner', { skip }, async () => {
  const { saveFloorLayout } = await import('../lib/dine-in/floor-layout-store')
  const fx = await fixture()
  const other = await db()
  const results = await Promise.allSettled([
    saveFloorLayout(fx.prisma, fx.a.scope, fx.owner, { baseVersion: 0, layout: plan(fx, [fx.t1.id]) }),
    saveFloorLayout(other, fx.a.scope, fx.owner, { baseVersion: 0, layout: plan(fx, [fx.t2.id]) }),
  ])
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1)
  const refused = results.find((r) => r.status === 'rejected') as PromiseRejectedResult
  assert.equal(refused.reason.code, 'LAYOUT_VERSION_CONFLICT')
  assert.equal(await fx.prisma.diningFloorLayout.count({ where: { storeId: fx.a.id } }), 1)
})

test('store: the unique-key refusal is recognised, and a retry racing its own first save succeeds', { skip }, async () => {
  const { saveFloorLayout } = await import('../lib/dine-in/floor-layout-store')
  const { isUniqueViolation } = await import('../lib/dine-in/types')
  const fx = await fixture()
  await fx.prisma.diningFloorLayout.create({ data: { ...fx.a.scope, layout: {} } })
  const duplicate = await fx.prisma.diningFloorLayout.create({ data: { ...fx.a.scope, layout: {} } }).then(() => null, (error: unknown) => error)
  assert.equal(isUniqueViolation(duplicate, 'DiningFloorLayout'), true)
  await fx.prisma.diningFloorLayout.deleteMany({ where: { storeId: fx.a.id } })
  const other = await db()
  const same = plan(fx)
  const results = await Promise.allSettled([
    saveFloorLayout(fx.prisma, fx.a.scope, fx.owner, { baseVersion: 0, layout: same }),
    saveFloorLayout(other, fx.a.scope, fx.owner, { baseVersion: 0, layout: same }),
  ])
  assert.deepEqual(results.map((r) => r.status), ['fulfilled', 'fulfilled'])
  assert.deepEqual(results.map((r) => (r as PromiseFulfilledResult<{ version: number }>).value.version), [1, 1])
})

test('store: plans are isolated per store and tenant; foreign tables are refused', { skip }, async () => {
  const { readFloorLayout, saveFloorLayout } = await import('../lib/dine-in/floor-layout-store')
  const fx = await fixture()
  await saveFloorLayout(fx.prisma, fx.a.scope, fx.owner, { baseVersion: 0, layout: plan(fx) })
  assert.equal((await readFloorLayout(fx.prisma, fx.b.scope)).layout, null)
  assert.equal((await readFloorLayout(fx.prisma, fx.x.scope)).layout, null)
  // Store B cannot place store A's tables, nor A store B's.
  await assert.rejects(saveFloorLayout(fx.prisma, fx.b.scope, fx.owner, { baseVersion: 0, layout: plan(fx) }), { code: 'LAYOUT_TABLE_UNKNOWN' })
  await assert.rejects(saveFloorLayout(fx.prisma, fx.a.scope, fx.owner, { baseVersion: 1, layout: plan(fx, [fx.bTable.id]) }), { code: 'LAYOUT_TABLE_UNKNOWN' })
  // A cross-tenant scope pointing at store A's id is refused by the composite key.
  await assert.rejects(saveFloorLayout(fx.prisma, { tenantId: fx.x.scope.tenantId, storeId: fx.a.id }, fx.owner, { baseVersion: 0, layout: { ...plan(fx), tables: [] } }))
  assert.equal(await fx.prisma.diningFloorLayout.count({ where: { storeId: fx.a.id } }), 1)
})

test('store: saving changes no table, meal, sale or payment row', { skip }, async () => {
  const { saveFloorLayout } = await import('../lib/dine-in/floor-layout-store')
  const fx = await fixture()
  const snapshot = async () => ({
    tables: await fx.prisma.diningTable.findMany({ where: { storeId: fx.a.id }, orderBy: { id: 'asc' } }),
    meals: await fx.prisma.diningMeal.count({ where: { storeId: fx.a.id } }),
    sales: await fx.prisma.saleRecord.count({ where: { storeId: fx.a.id } }),
    payments: await fx.prisma.paymentIntent.count({ where: { storeId: fx.a.id } }),
  })
  const before = await snapshot()
  await saveFloorLayout(fx.prisma, fx.a.scope, fx.owner, { baseVersion: 0, layout: plan(fx) })
  assert.deepEqual(await snapshot(), before)
})

test('route: staff can read, only the owner can save, unknown stores and bad bodies are refused', { skip }, async () => {
  const fx = await fixture()
  const { NextRequest } = await import('next/server')
  const { signSession } = await import('../lib/session')
  const route = await import('../app/api/dine-in/floor-layout/route')
  const headers = (actor: { userId: string; role: 'OWNER' | 'STAFF' }) => ({
    'x-lightops-client': 'desktop-pos',
    'x-pos-operator-source': 'ACCOUNT',
    'content-type': 'application/json',
    origin: 'https://isolated.test',
    'sec-fetch-site': 'same-origin',
    cookie: 'auth-session=' + signSession({ ...fx.a.scope, userId: actor.userId, role: actor.role }),
  })
  const call = async (method: 'GET' | 'POST', actor: { userId: string; role: 'OWNER' | 'STAFF' } | null, body?: unknown, storeCode = fx.a.code) => {
    const req = new NextRequest(`https://isolated.test/api/dine-in/floor-layout?storeCode=${encodeURIComponent(storeCode)}`, {
      method, headers: actor ? headers(actor) : {}, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    })
    const response = method === 'GET' ? await route.GET(req) : await route.POST(req)
    return { status: response.status, body: await response.json() as Record<string, unknown> }
  }
  assert.equal((await call('GET', null)).status, 403)
  assert.equal((await call('GET', fx.staff)).body.version, 0)
  assert.equal((await call('POST', fx.staff, { baseVersion: 0, layout: plan(fx) })).body.error, 'OWNER_REQUIRED')
  assert.equal((await call('POST', fx.owner, 'not json')).body.error, 'INVALID_JSON')
  assert.equal((await call('POST', fx.owner, { baseVersion: 0, layout: { schema: 9 } })).body.error, 'LAYOUT_INVALID')
  const saved = await call('POST', fx.owner, { baseVersion: 0, layout: plan(fx) })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.version, 1)
  assert.equal((await call('POST', fx.owner, { baseVersion: 0, layout: plan(fx, [fx.t1.id]) })).status, 409)
  assert.equal((await call('GET', fx.staff)).body.version, 1)
  assert.equal((await call('GET', fx.staff, undefined, 'NO-SUCH-STORE')).status, 404)
})

// Code can reach Production before the migration runs. Against a database built
// from the previous schema the plan must read as "not available" and saving must
// refuse clearly, so the card view keeps working.
const legacyUrl = process.env.ES_DINE_IN_TEST_LEGACY_DATABASE_URL ?? ''
const legacySkip = skip || (!legacyUrl ? 'NOT RUN: set ES_DINE_IN_TEST_LEGACY_DATABASE_URL (database built from the pre-floor-plan schema)' : disposableUrlError(legacyUrl) || false)

test('store: before the migration the plan is unavailable and saving refuses', { skip: legacySkip }, async () => {
  const { readFloorLayout, saveFloorLayout } = await import('../lib/dine-in/floor-layout-store')
  const [{ PrismaClient }, { PrismaPg }, pg] = await Promise.all([import('@prisma/client'), import('@prisma/adapter-pg'), import('pg')])
  const pool = new pg.default.Pool({ connectionString: legacyUrl, max: 2 })
  const legacy = new PrismaClient({ adapter: new PrismaPg(pool), log: [] })
  closers.push(async () => { await legacy.$disconnect(); await pool.end() })
  const scope = { tenantId: 'legacy-tenant', storeId: 'legacy-store' }
  assert.deepEqual(await readFloorLayout(legacy, scope), { layout: null, version: 0, updatedAt: null, storage: 'UNAVAILABLE' })
  await assert.rejects(saveFloorLayout(legacy, scope, { userId: 'u', role: 'OWNER' }, { baseVersion: 0, layout: { ...sample(), tables: [] } }), { code: 'FLOOR_LAYOUT_STORAGE_UNAVAILABLE' })
})
