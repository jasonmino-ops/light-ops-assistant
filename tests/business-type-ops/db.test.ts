/**
 * ES-INDUSTRY-GOVERNANCE-001 P1 — 商户类别由运营管理：数据库行为与保护测试。
 *
 * 真实 PostgreSQL、真实 Prisma、真实路由处理函数；只模拟调用方身份（dev 头 / 签名 cookie）。
 * 不创建、不重置、不删除数据库，也没有 DATABASE_URL 回退：由运行者提供一个专用的
 * 一次性 loopback 数据库（名称 business_type_test_*，已 `prisma db push`）。
 *
 * 风险登记 R1（FOOD 门店被改类别导致堂食/平板业务悬空）与 R4（RETAIL 门店存在
 * 服务端不可见的离线交易）在这里各有专门的保护用例。
 */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test, { after } from 'node:test'
import pg from 'pg'
import { Prisma, PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { NextRequest } from 'next/server'
import { signSession } from '../../lib/session'
import { lockStoreRowForBusinessTypeChange, changeStoreBusinessType, preflightBusinessTypeChange, BusinessTypeChangeError, BUSINESS_TYPE_RECHECK_ONLY_TABLES } from '../../lib/ops-business-type'

const databaseUrl = process.env.ES_BUSINESS_TYPE_TEST_DATABASE_URL ?? ''
function disposableUrlError(raw: string): string | null {
  try {
    const url = new URL(raw)
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) return 'PostgreSQL URL required'
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return 'loopback only'
    if (!/^business_type_test_[a-z0-9_]+$/.test(url.pathname.slice(1))) return 'database must be named business_type_test_*'
    if ([...url.searchParams.keys()].some((key) => !['sslmode', 'application_name'].includes(key))) return 'connection override parameters are forbidden'
    return null
  } catch { return 'explicit disposable PostgreSQL URL required' }
}
const skip = process.env.ES_BUSINESS_TYPE_TEST_DATABASE !== '1'
  ? 'NOT RUN: set ES_BUSINESS_TYPE_TEST_DATABASE=1 and ES_BUSINESS_TYPE_TEST_DATABASE_URL'
  : process.env.ES_BUSINESS_TYPE_TEST_DISPOSABLE !== '1'
    ? 'NOT RUN: ES_BUSINESS_TYPE_TEST_DISPOSABLE=1 acknowledgment required'
    : process.env.VERCEL_ENV
      ? 'NOT RUN: refuses to run inside a Vercel environment'
      : disposableUrlError(databaseUrl) || false

// 证据运行设置 ES_BUSINESS_TYPE_TEST_REQUIRED=1：数据库缺失或被拒绝即失败，不允许静默跳过。
test('database availability: a required run cannot pass by skipping', () => {
  if (process.env.ES_BUSINESS_TYPE_TEST_REQUIRED === '1') assert.equal(skip, false, String(skip))
})

// 路由处理函数使用 lib/prisma 的共享 client（读取 DATABASE_URL）。
if (!skip) {
  process.env.DATABASE_URL = databaseUrl
  delete process.env.TELEGRAM_BOT_TOKEN // 审批后的通知不得发出真实网络请求
  delete process.env.OPS_USER_IDS
}

let pool: pg.Pool | undefined
let dbClient: PrismaClient | undefined
function db(): PrismaClient {
  if (!dbClient) {
    pool = new pg.Pool({ connectionString: databaseUrl, max: 3 })
    dbClient = new PrismaClient({ adapter: new PrismaPg(pool), log: [] })
  }
  return dbClient
}
// 第二个独立连接池：扮演“正在写入业务数据的其他请求”。
let otherPool: pg.Pool | undefined
let otherClient: PrismaClient | undefined
function other(): PrismaClient {
  if (!otherClient) {
    otherPool = new pg.Pool({ connectionString: databaseUrl, max: 3 })
    otherClient = new PrismaClient({ adapter: new PrismaPg(otherPool), log: [] })
  }
  return otherClient
}
/** 在独立连接上开启事务、执行写入，然后保持未提交，直到调用 commit()。 */
async function inFlight(work: (tx: Prisma.TransactionClient) => Promise<unknown>) {
  let started!: () => void, failed!: (error: unknown) => void, release!: () => void
  const ready = new Promise<void>((resolve, reject) => { started = resolve; failed = reject })
  const gate = new Promise<void>((resolve) => { release = resolve })
  const done = other().$transaction(async (tx) => { await work(tx); started(); await gate }, { timeout: 20_000, maxWait: 5_000 })
  done.catch(failed)
  await ready
  return { commit: async () => { release(); await done } }
}
after(async () => {
  await otherClient?.$disconnect().catch(() => {})
  await otherPool?.end().catch(() => {})
  await dbClient?.$disconnect().catch(() => {})
  await pool?.end().catch(() => {})
  const shared = (globalThis as { _prisma?: PrismaClient })._prisma
  await shared?.$disconnect().catch(() => {})
})

const tag = () => randomUUID().replaceAll('-', '').slice(0, 8).toUpperCase()

type Fx = { tenantId: string; storeId: string; code: string; ownerId: string }
async function makeStore(businessType: string): Promise<Fx> {
  const t = tag()
  const tenant = await db().tenant.create({ data: { name: `bt ${t}` } })
  const store = await db().store.create({ data: { tenantId: tenant.id, code: `BT${t}`, name: `BT ${t}`, businessType } })
  const owner = await db().user.create({ data: { tenantId: tenant.id, username: `owner-${t}`, displayName: 'Owner', role: 'OWNER' } })
  await db().userStoreRole.create({ data: { tenantId: tenant.id, userId: owner.id, storeId: store.id, role: 'OWNER' } })
  return { tenantId: tenant.id, storeId: store.id, code: store.code, ownerId: owner.id }
}
async function makeOpsAdmin(role: 'SUPER_ADMIN' | 'OPS_ADMIN' | 'BD', status = 'ACTIVE') {
  const t = tag()
  return db().opsAdmin.create({ data: { name: `Ops ${t}`, username: `ops-${t}`, role, status } })
}
function opsCookie(admin: { id: string; role: string; sessionVersion: number }) {
  return `auth-session=${signSession({ tenantId: '_ops', userId: admin.id, storeId: '_ops', role: 'OWNER', opsRole: admin.role, opsSessionVersion: admin.sessionVersion })}`
}
function request(url: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  return new NextRequest(`http://localhost${url}`, {
    method: init.method ?? 'GET',
    headers: { 'content-type': 'application/json', ...(init.headers ?? {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
}
const ownerHeaders = (fx: Fx) => ({ 'x-tenant-id': fx.tenantId, 'x-user-id': fx.ownerId, 'x-store-id': fx.storeId, 'x-role': 'OWNER' })
const legacyOpsHeaders = { 'x-role': 'OWNER', 'x-user-id': '_ops_admin' }
const currentType = async (storeId: string) => (await db().store.findUniqueOrThrow({ where: { id: storeId } })).businessType
const auditRows = (storeId: string, actionType: string) => db().operationLog.findMany({ where: { storeId, actionType } })

async function changeRoute(fx: Fx, cookie: string | null, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const { POST } = await import('../../app/api/ops/stores/[storeId]/business-type/route')
  const res = await POST(request(`/api/ops/stores/${fx.storeId}/business-type`, {
    method: 'POST', headers: { ...(cookie ? { cookie } : {}), ...headers }, body,
  }), { params: Promise.resolve({ storeId: fx.storeId }) })
  return { status: res.status, body: await res.json() as Record<string, unknown> }
}
async function preflightRoute(fx: Fx, cookie: string) {
  const { GET } = await import('../../app/api/ops/stores/[storeId]/business-type/route')
  const res = await GET(request(`/api/ops/stores/${fx.storeId}/business-type`, { headers: { cookie } }), { params: Promise.resolve({ storeId: fx.storeId }) })
  return { status: res.status, body: await res.json() as { allowed: boolean; blockers: string[]; businessType: string } }
}
const validChange = (fx: Fx, from: string, to: string) => ({ to, expectedFrom: from, reason: '开通时选错类别', confirmStoreCode: fx.code })

// ─── 商户端：类别不可修改，其他资料照常可编辑 ─────────────────────────────────────

test('merchant settings: owner cannot change businessType; other fields stay editable', { skip }, async () => {
  const { PATCH, GET } = await import('../../app/api/store/settings/route')
  const fx = await makeStore('GENERAL')
  const patch = async (body: unknown) => {
    const res = await PATCH(request('/api/store/settings', { method: 'PATCH', headers: ownerHeaders(fx), body }))
    return { status: res.status, body: await res.json() as Record<string, unknown> }
  }

  const denied = await patch({ businessType: 'RETAIL' })
  assert.equal(denied.status, 403)
  assert.equal(denied.body.error, 'BUSINESS_TYPE_OPS_MANAGED')
  assert.equal(await currentType(fx.storeId), 'GENERAL')

  // 同一请求里夹带类别变更时，整笔请求被拒绝，其他字段也不落库。
  const mixed = await patch({ name: 'Should not be saved', businessType: 'FOOD', contactPhone: '012345678' })
  assert.equal(mixed.status, 403)
  const untouched = await db().store.findUniqueOrThrow({ where: { id: fx.storeId } })
  assert.notEqual(untouched.name, 'Should not be saved')
  assert.equal(untouched.businessType, 'GENERAL')

  const invalid = await patch({ businessType: 'HOTEL' })
  assert.equal(invalid.status, 400)
  assert.equal(invalid.body.error, 'INVALID_BUSINESS_TYPE')

  // 旧客户端回传当前值：不视为修改，其他字段正常保存。
  const renamed = await patch({ name: 'Renamed store', businessType: 'GENERAL' })
  assert.equal(renamed.status, 200)
  const plain = await patch({ name: 'Renamed again' })
  assert.equal(plain.status, 200)
  const after = await db().store.findUniqueOrThrow({ where: { id: fx.storeId } })
  assert.equal(after.name, 'Renamed again')
  assert.equal(after.businessType, 'GENERAL')

  const read = await GET(request('/api/store/settings', { headers: ownerHeaders(fx) }))
  assert.equal(((await read.json()) as { businessType: string }).businessType, 'GENERAL')
  assert.equal((await auditRows(fx.storeId, 'OPS_STORE_BUSINESS_TYPE_CHANGE')).length, 0)
})

for (const type of ['FOOD', 'RETAIL', 'SERVICE', 'GENERAL']) {
  test(`merchant settings: a ${type} store keeps its category and can still edit its name`, { skip }, async () => {
    const { PATCH } = await import('../../app/api/store/settings/route')
    const fx = await makeStore(type)
    const other = type === 'FOOD' ? 'RETAIL' : 'FOOD'
    const denied = await PATCH(request('/api/store/settings', { method: 'PATCH', headers: ownerHeaders(fx), body: { businessType: other } }))
    assert.equal(denied.status, 403)
    const ok = await PATCH(request('/api/store/settings', { method: 'PATCH', headers: ownerHeaders(fx), body: { name: `${type} renamed` } }))
    assert.equal(ok.status, 200)
    const row = await db().store.findUniqueOrThrow({ where: { id: fx.storeId } })
    assert.equal(row.businessType, type)
    assert.equal(row.name, `${type} renamed`)
  })
}

// ─── 运营开通：必须明确选择类别 ──────────────────────────────────────────────────

test('ops tenant create: category is required, stored, and audited', { skip }, async () => {
  const { POST } = await import('../../app/api/ops/tenants/route')
  const admin = await makeOpsAdmin('OPS_ADMIN')
  const name = `create ${tag()}`
  const post = (body: unknown, headers: Record<string, string> = { cookie: opsCookie(admin) }) =>
    POST(request('/api/ops/tenants', { method: 'POST', headers, body }))

  for (const bad of [undefined, '', 'general', 'HOTEL', 1, null]) {
    const res = await post({ tenantName: name, storeName: name, businessType: bad })
    assert.equal(res.status, 400, `businessType=${String(bad)}`)
    assert.equal(((await res.json()) as { error: string }).error, 'MISSING_BUSINESS_TYPE')
  }
  assert.equal(await db().tenant.count({ where: { name } }), 0, 'nothing may be created without a category')

  const bd = await makeOpsAdmin('BD')
  assert.equal((await post({ tenantName: name, storeName: name, businessType: 'FOOD' }, { cookie: opsCookie(bd) })).status, 403)
  assert.equal(await db().tenant.count({ where: { name } }), 0)

  const created = await post({ tenantName: name, storeName: name, businessType: 'RETAIL' })
  assert.equal(created.status, 201)
  const { storeId } = await created.json() as { storeId: string }
  assert.equal(await currentType(storeId), 'RETAIL')
  const audit = await auditRows(storeId, 'OPS_STORE_BUSINESS_TYPE_SET')
  assert.equal(audit.length, 1)
  assert.deepEqual(audit[0].payloadSnapshot, { after: { businessType: 'RETAIL' }, opsUserId: admin.id, opsRole: 'OPS_ADMIN', source: 'OPS_TENANT_CREATE' })

  // GENERAL 是合法类别，明确选择时可以开通。
  const general = await post({ tenantName: `${name} g`, storeName: `${name} g`, businessType: 'GENERAL' })
  assert.equal(general.status, 201)
  assert.equal(await currentType(((await general.json()) as { storeId: string }).storeId), 'GENERAL')
})

test('ops application approve: category is required before anything is created', { skip }, async () => {
  const { POST } = await import('../../app/api/ops/applications/[id]/approve/route')
  const admin = await makeOpsAdmin('OPS_ADMIN')
  const t = tag()
  const app = await db().storeApplication.create({ data: { storeName: `apply ${t}`, ownerName: 'Applicant', telegramId: `tg-${t}` } })
  const approve = (body: unknown) => POST(
    request(`/api/ops/applications/${app.id}/approve`, { method: 'POST', headers: { cookie: opsCookie(admin) }, body }),
    { params: Promise.resolve({ id: app.id }) },
  )

  const missing = await approve(undefined)
  assert.equal(missing.status, 400)
  assert.equal(((await missing.json()) as { error: string }).error, 'MISSING_BUSINESS_TYPE')
  assert.equal((await approve({ businessType: 'UNKNOWN' })).status, 400)
  assert.equal((await db().storeApplication.findUniqueOrThrow({ where: { id: app.id } })).status, 'PENDING')
  assert.equal(await db().tenant.count({ where: { name: `apply ${t}` } }), 0)

  const ok = await approve({ businessType: 'FOOD' })
  assert.equal(ok.status, 201)
  const approved = await db().storeApplication.findUniqueOrThrow({ where: { id: app.id } })
  assert.equal(approved.status, 'APPROVED')
  assert.equal(await currentType(approved.createdStoreId!), 'FOOD')
  const audit = await auditRows(approved.createdStoreId!, 'OPS_STORE_BUSINESS_TYPE_SET')
  assert.equal(audit.length, 1)
  assert.equal((audit[0].payloadSnapshot as { source: string }).source, 'OPS_APPLICATION_APPROVE')
})

// ─── 运营变更：权限 ─────────────────────────────────────────────────────────────

test('ops change: only a real active OPS_ADMIN/SUPER_ADMIN row may change a category', { skip }, async () => {
  const fx = await makeStore('GENERAL')
  const body = validChange(fx, 'GENERAL', 'FOOD')
  const bd = await makeOpsAdmin('BD')
  const disabled = await makeOpsAdmin('OPS_ADMIN', 'DISABLED')
  const stale = await makeOpsAdmin('OPS_ADMIN')

  assert.equal((await changeRoute(fx, null, body)).status, 403, 'anonymous')
  assert.equal((await changeRoute(fx, null, body, ownerHeaders(fx))).status, 403, 'merchant owner')
  assert.equal((await changeRoute(fx, null, body, legacyOpsHeaders)).status, 403, 'legacy ops identity has no audit-able person')
  assert.equal((await changeRoute(fx, null, body, { 'x-role': 'OWNER', 'x-user-id': stale.id, 'x-ops-role': 'OPS_ADMIN' })).status, 403, 'unsigned ops headers')
  assert.equal((await changeRoute(fx, opsCookie(bd), body)).status, 403, 'BD')
  assert.equal((await changeRoute(fx, opsCookie(disabled), body)).status, 403, 'disabled admin')
  assert.equal((await changeRoute(fx, opsCookie({ ...stale, sessionVersion: stale.sessionVersion + 1 }), body)).status, 403, 'stale session version')
  assert.equal((await changeRoute(fx, opsCookie({ ...bd, role: 'SUPER_ADMIN' }), body)).status, 403, 'forged role in cookie')
  assert.equal(await currentType(fx.storeId), 'GENERAL')
  assert.equal((await auditRows(fx.storeId, 'OPS_STORE_BUSINESS_TYPE_CHANGE')).length, 0)

  assert.equal((await preflightRoute(fx, opsCookie(bd))).status, 403, 'BD cannot read the preflight either')
})

// ─── 运营变更：尚未营业的门店可以安全纠正 ────────────────────────────────────────

test('ops change: a never-traded store can be corrected, with confirmation, concurrency guard and audit', { skip }, async () => {
  const fx = await makeStore('GENERAL')
  const admin = await makeOpsAdmin('OPS_ADMIN')
  const cookie = opsCookie(admin)

  const pre = await preflightRoute(fx, cookie)
  assert.equal(pre.status, 200)
  assert.deepEqual({ allowed: pre.body.allowed, blockers: pre.body.blockers, businessType: pre.body.businessType }, { allowed: true, blockers: [], businessType: 'GENERAL' })

  const base = validChange(fx, 'GENERAL', 'FOOD')
  const expectations: Array<[Record<string, unknown>, number, string]> = [
    [{ ...base, to: 'HOTEL' }, 400, 'INVALID_BUSINESS_TYPE'],
    [{ ...base, reason: '   ' }, 400, 'REASON_REQUIRED'],
    [{ ...base, reason: 'x'.repeat(501) }, 400, 'REASON_REQUIRED'],
    [{ ...base, confirmStoreCode: 'WRONG' }, 400, 'CONFIRMATION_MISMATCH'],
    [{ ...base, confirmStoreCode: undefined }, 400, 'CONFIRMATION_MISMATCH'],
    [{ ...base, expectedFrom: 'RETAIL' }, 409, 'BUSINESS_TYPE_CHANGED'],
    [{ ...base, expectedFrom: undefined }, 409, 'BUSINESS_TYPE_CHANGED'],
    [{ ...base, to: 'GENERAL' }, 400, 'NO_CHANGE'],
  ]
  for (const [body, status, error] of expectations) {
    const res = await changeRoute(fx, cookie, body)
    assert.deepEqual([res.status, res.body.error], [status, error])
  }
  assert.equal(await currentType(fx.storeId), 'GENERAL')
  assert.equal((await auditRows(fx.storeId, 'OPS_STORE_BUSINESS_TYPE_CHANGE')).length, 0)

  const before = await db().store.findUniqueOrThrow({ where: { id: fx.storeId } })
  const ok = await changeRoute(fx, cookie, base)
  assert.equal(ok.status, 200)
  assert.deepEqual({ from: ok.body.from, to: ok.body.to }, { from: 'GENERAL', to: 'FOOD' })
  const afterRow = await db().store.findUniqueOrThrow({ where: { id: fx.storeId } })
  // 只改 businessType 一列。
  const strip = ({ businessType: _b, updatedAt: _u, ...rest }: typeof before) => rest
  assert.deepEqual(strip(afterRow), strip(before))
  assert.equal(afterRow.businessType, 'FOOD')

  const audit = await auditRows(fx.storeId, 'OPS_STORE_BUSINESS_TYPE_CHANGE')
  assert.equal(audit.length, 1)
  assert.equal(audit[0].targetType, 'Store')
  assert.equal(audit[0].targetId, fx.storeId)
  assert.equal(audit[0].status, 'SUCCESS')
  assert.equal(audit[0].message, '开通时选错类别')
  assert.equal(audit[0].userId, null)
  const snapshot = audit[0].payloadSnapshot as Record<string, unknown>
  assert.deepEqual(snapshot.before, { businessType: 'GENERAL' })
  assert.deepEqual(snapshot.after, { businessType: 'FOOD' })
  assert.equal(snapshot.opsAdminId, admin.id)
  assert.equal(snapshot.opsRole, 'OPS_ADMIN')
  assert.equal(snapshot.storeCode, fx.code)
  assert.deepEqual(snapshot.preflight, { allowed: true, blockers: [], unknownChecks: [] })

  // 旧页面重放：expectedFrom 已过期。
  const replay = await changeRoute(fx, cookie, base)
  assert.deepEqual([replay.status, replay.body.error, replay.body.current], [409, 'BUSINESS_TYPE_CHANGED', 'FOOD'])
})

test('ops change: two concurrent changes — exactly one wins, the other sees the new value', { skip }, async () => {
  const fx = await makeStore('GENERAL')
  const a = await makeOpsAdmin('OPS_ADMIN')
  const b = await makeOpsAdmin('SUPER_ADMIN')
  const [r1, r2] = await Promise.all([
    changeRoute(fx, opsCookie(a), validChange(fx, 'GENERAL', 'FOOD')),
    changeRoute(fx, opsCookie(b), validChange(fx, 'GENERAL', 'RETAIL')),
  ])
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409])
  const loser = r1.status === 409 ? r1 : r2
  const winner = r1.status === 200 ? r1 : r2
  // 落败的一方要么没抢到锁（BUSY），要么抢到锁后发现旧值已变（CHANGED）；两种都不改数据。
  assert.ok(['BUSINESS_TYPE_CHANGE_BUSY', 'BUSINESS_TYPE_CHANGED'].includes(String(loser.body.error)), String(loser.body.error))
  assert.equal(await currentType(fx.storeId), winner.body.to)
  assert.equal((await auditRows(fx.storeId, 'OPS_STORE_BUSINESS_TYPE_CHANGE')).length, 1)
})

test('ops change: if the audit row cannot be written, the category change is rolled back', { skip }, async () => {
  const fx = await makeStore('GENERAL')
  await assert.rejects(db().$transaction(async (tx) => {
    const failingAudit = new Proxy(tx, {
      get(target, prop, receiver) {
        if (prop === 'operationLog') return { create: async () => { throw new Error('audit unavailable') } }
        return Reflect.get(target, prop, receiver)
      },
    }) as Prisma.TransactionClient
    await changeStoreBusinessType(failingAudit, { ...validChange(fx, 'GENERAL', 'FOOD'), storeId: fx.storeId, actor: { opsAdminId: 'a', opsAdminName: 'a', opsRole: 'OPS_ADMIN' } })
  }), /audit unavailable/)
  assert.equal(await currentType(fx.storeId), 'GENERAL')
})

// ─── 运营变更：预检阻断 ─────────────────────────────────────────────────────────

type Seed = (fx: Fx) => Promise<unknown>
const future = () => new Date(Date.now() + 86_400_000)
const sale: Seed = (fx) => db().saleRecord.create({ data: {
  tenantId: fx.tenantId, storeId: fx.storeId, operatorUserId: fx.ownerId, recordNo: `R-${tag()}`, saleType: 'SALE',
  barcode: 'B1', productNameSnapshot: 'Item', unitPrice: '1.00', quantity: '1', lineAmount: '1.00',
} })
const offlineMap: Seed = (fx) => db().offlineSaleSyncMap.create({ data: { tenantId: fx.tenantId, storeId: fx.storeId, deviceId: `d-${tag()}`, offlineOrderId: `o-${tag()}` } })
const desktop = (status: 'ACTIVE' | 'REVOKED'): Seed => (fx) => db().desktopDevice.create({ data: {
  tenantId: fx.tenantId, storeId: fx.storeId, installationIdHash: tag(), tokenHash: `t-${randomUUID()}`, tokenIssuedAt: new Date(), tokenExpiresAt: future(), status,
} })
const diningMeal: Seed = async (fx) => {
  const table = await db().diningTable.create({ data: { tenantId: fx.tenantId, storeId: fx.storeId, name: 'T1' } })
  return db().diningMeal.create({ data: {
    tenantId: fx.tenantId, storeId: fx.storeId, tableId: table.id, guestCount: 2, openedByUserId: fx.ownerId,
    openRequestKey: `k-${randomUUID()}`, openRequestDigest: 'a'.repeat(64),
  } })
}
const tabletDevice: Seed = async (fx) => {
  await db().tabletStorePolicy.create({ data: { id: randomUUID(), tenantId: fx.tenantId, storeId: fx.storeId, entryEnabled: true } })
  return db().tabletDevice.create({ data: {
    id: randomUUID(), tenantId: fx.tenantId, storeId: fx.storeId, name: 'Tablet 1', status: 'ACTIVE', currentSessionId: randomUUID(),
  } })
}

const blockerCases: Array<[string, string, string, Seed]> = [
  ['a sale record', 'RETAIL', 'HAS_SALES', sale],
  ['a cashier sale attempt', 'GENERAL', 'HAS_SALE_ATTEMPTS', (fx) => db().cashierSaleIdempotency.create({ data: {
    tenantId: fx.tenantId, storeId: fx.storeId, actorType: 'USER', actorId: fx.ownerId, operation: 'SALE', idempotencyKey: randomUUID(), payloadFingerprint: 'f', expiresAt: future(),
  } })],
  ['an uploaded offline sale', 'RETAIL', 'HAS_OFFLINE_SALES', offlineMap],
  ['a payment intent', 'SERVICE', 'HAS_PAYMENTS', (fx) => db().paymentIntent.create({ data: {
    tenantId: fx.tenantId, storeId: fx.storeId, operatorUserId: fx.ownerId, orderNo: `O-${tag()}`, paymentMethod: 'CASH', amount: '1.00',
  } })],
  ['a customer order', 'GENERAL', 'HAS_CUSTOMER_ORDERS', (fx) => db().customerOrder.create({ data: {
    tenantId: fx.tenantId, storeId: fx.storeId, storeCode: fx.code, orderNo: `C-${tag()}`, itemsJson: '[]', totalAmount: '1.00',
  } })],
  ['a dining meal', 'FOOD', 'HAS_DINING', diningMeal],
  ['a paired tablet', 'FOOD', 'HAS_TABLET_DEVICES', tabletDevice],
  ['a cashier order awaiting payment', 'RETAIL', 'CASHIER_IN_PROGRESS', (fx) => db().posSession.create({ data: { tenantId: fx.tenantId, storeId: fx.storeId, storeCode: fx.code, status: 'AWAITING_PAYMENT' } })],
  ['a cashier draft with items', 'RETAIL', 'CASHIER_IN_PROGRESS', (fx) => db().posSession.create({ data: { tenantId: fx.tenantId, storeId: fx.storeId, storeCode: fx.code, status: 'DRAFT', itemCount: 2 } })],
  ['an activated Desktop terminal', 'RETAIL', 'ACTIVE_TERMINAL_OFFLINE_STATE_UNKNOWN', desktop('ACTIVE')],
  ['an activated Browser POS terminal', 'GENERAL', 'ACTIVE_TERMINAL_OFFLINE_STATE_UNKNOWN', (fx) => db().browserPosDevice.create({ data: {
    tenantId: fx.tenantId, storeId: fx.storeId, browserDeviceId: tag(), tokenHash: `t-${randomUUID()}`, tokenIssuedAt: new Date(), tokenExpiresAt: future(), scopes: [],
  } })],
]

for (const [label, from, blocker, seed] of blockerCases) {
  test(`ops change is blocked by ${label} (${blocker})`, { skip }, async () => {
    const fx = await makeStore(from)
    const admin = await makeOpsAdmin('OPS_ADMIN')
    await seed(fx)
    const to = from === 'GENERAL' ? 'SERVICE' : 'GENERAL'

    const pre = await preflightRoute(fx, opsCookie(admin))
    assert.equal(pre.body.allowed, false)
    assert.deepEqual(pre.body.blockers, [blocker])

    const res = await changeRoute(fx, opsCookie(admin), validChange(fx, from, to))
    assert.deepEqual([res.status, res.body.error], [409, 'BUSINESS_TYPE_CHANGE_BLOCKED'])
    assert.deepEqual(res.body.blockers, [blocker])
    assert.equal(await currentType(fx.storeId), from)
    assert.equal((await auditRows(fx.storeId, 'OPS_STORE_BUSINESS_TYPE_CHANGE')).length, 0)
  })
}

test('ops change: an empty cashier draft and a revoked terminal do not block a never-traded store', { skip }, async () => {
  const fx = await makeStore('GENERAL')
  const admin = await makeOpsAdmin('SUPER_ADMIN')
  await db().posSession.create({ data: { tenantId: fx.tenantId, storeId: fx.storeId, storeCode: fx.code, status: 'DRAFT', itemCount: 0 } })
  await desktop('REVOKED')(fx)
  const res = await changeRoute(fx, opsCookie(admin), validChange(fx, 'GENERAL', 'RETAIL'))
  assert.equal(res.status, 200)
  assert.equal(await currentType(fx.storeId), 'RETAIL')
})

test('ops change: another store’s activity never blocks or unblocks this store', { skip }, async () => {
  const busy = await makeStore('RETAIL')
  const fresh = await makeStore('RETAIL')
  const admin = await makeOpsAdmin('OPS_ADMIN')
  await sale(busy)
  assert.equal((await preflightRoute(fresh, opsCookie(admin))).body.allowed, true)
  assert.equal((await preflightRoute(busy, opsCookie(admin))).body.allowed, false)
})

test('R1 protection: a FOOD store with dine-in and tablet activity cannot be switched away', { skip }, async () => {
  const fx = await makeStore('FOOD')
  const admin = await makeOpsAdmin('SUPER_ADMIN')
  await diningMeal(fx)
  await tabletDevice(fx)
  for (const to of ['RETAIL', 'SERVICE', 'GENERAL']) {
    const res = await changeRoute(fx, opsCookie(admin), validChange(fx, 'FOOD', to))
    assert.deepEqual([res.status, res.body.error], [409, 'BUSINESS_TYPE_CHANGE_BLOCKED'])
    assert.deepEqual([...(res.body.blockers as string[])].sort(), ['HAS_DINING', 'HAS_TABLET_DEVICES'])
  }
  assert.equal(await currentType(fx.storeId), 'FOOD')
  assert.equal(await db().diningMeal.count({ where: { storeId: fx.storeId } }), 1, 'dine-in data is untouched')
})

test('R4 protection: a RETAIL store with an activated terminal is blocked even with zero server-side sales', { skip }, async () => {
  const fx = await makeStore('RETAIL')
  const admin = await makeOpsAdmin('SUPER_ADMIN')
  // 服务端没有任何销售记录：终端本地可能仍有未上送的离线单，无法确认 → 禁止。
  // 不存在“最近 N 分钟无交易即可变更”的通道。
  await desktop('ACTIVE')(fx)
  await db().desktopDevice.updateMany({ where: { storeId: fx.storeId }, data: { lastSeenAt: new Date(Date.now() - 30 * 86_400_000) } })
  const res = await changeRoute(fx, opsCookie(admin), validChange(fx, 'RETAIL', 'FOOD'))
  assert.deepEqual([res.status, res.body.error], [409, 'BUSINESS_TYPE_CHANGE_BLOCKED'])
  assert.deepEqual(res.body.blockers, ['ACTIVE_TERMINAL_OFFLINE_STATE_UNKNOWN'])

  await offlineMap(fx)
  await sale(fx)
  const again = await changeRoute(fx, opsCookie(admin), { ...validChange(fx, 'RETAIL', 'FOOD'), force: true, acknowledgeWarnings: true })
  assert.equal(again.status, 409, 'there is no override flag')
  assert.equal(await currentType(fx.storeId), 'RETAIL')
})

// ─── UNKNOWN：检查无法完成时一律禁止 ─────────────────────────────────────────────

test('UNKNOWN: a failed check blocks the change and the remaining checks still run', { skip }, async () => {
  const fx = await makeStore('RETAIL')
  await sale(fx)
  const result = await db().$transaction(async (tx) => {
    const broken = new Proxy(tx, {
      get(target, prop, receiver) {
        // 真实的数据库错误：没有 SAVEPOINT 的话事务会进入 aborted 状态，后续检查全部失败。
        if (prop === 'offlineSaleSyncMap') return { findFirst: () => target.$queryRawUnsafe('SELECT 1 FROM "no_such_table_for_business_type_test"') }
        if (prop === 'tabletDevice') return { findFirst: async () => { throw new Error('boom') } }
        return Reflect.get(target, prop, receiver)
      },
    }) as Prisma.TransactionClient
    const preflight = await preflightBusinessTypeChange(broken, { tenantId: fx.tenantId, storeId: fx.storeId })
    // 事务仍可用。
    assert.equal((await tx.store.findUniqueOrThrow({ where: { id: fx.storeId } })).businessType, 'RETAIL')
    return preflight
  })
  assert.equal(result.allowed, false)
  assert.deepEqual(result.unknownChecks, ['offlineSales', 'tabletDevices'])
  assert.deepEqual([...result.blockers].sort(), ['CHECK_FAILED_UNKNOWN', 'HAS_SALES'])
})

test('UNKNOWN: a never-traded store is still blocked when any check cannot be completed', { skip }, async () => {
  const fx = await makeStore('GENERAL')
  await assert.rejects(db().$transaction(async (tx) => {
    const broken = new Proxy(tx, {
      get(target, prop, receiver) {
        if (prop === 'desktopDevice') return { findFirst: async () => { throw new Error('timeout') } }
        return Reflect.get(target, prop, receiver)
      },
    }) as Prisma.TransactionClient
    await changeStoreBusinessType(broken, { ...validChange(fx, 'GENERAL', 'FOOD'), storeId: fx.storeId, actor: { opsAdminId: 'a', opsAdminName: 'a', opsRole: 'OPS_ADMIN' } })
  }), (error: unknown) => error instanceof BusinessTypeChangeError
    && error.code === 'BUSINESS_TYPE_CHANGE_BLOCKED'
    && JSON.stringify(error.details) === JSON.stringify({ blockers: ['CHECK_FAILED_UNKNOWN'], unknownChecks: ['desktopTerminals'] }))
  assert.equal(await currentType(fx.storeId), 'GENERAL')
})

// ─── 并发：预检通过与提交之间不能出现新的经营记录 ─────────────────────────────────

const saleData = (fx: Fx) => ({
  tenantId: fx.tenantId, storeId: fx.storeId, operatorUserId: fx.ownerId, recordNo: `R-${tag()}`, saleType: 'SALE' as const,
  barcode: 'B1', productNameSnapshot: 'Item', unitPrice: '1.00', quantity: '1', lineAmount: '1.00',
})
const customerOrderData = (fx: Fx) => ({ tenantId: fx.tenantId, storeId: fx.storeId, storeCode: fx.code, orderNo: `C-${tag()}`, itemsJson: '[]', totalAmount: '1.00' })
/** 另一个请求尝试写入；被锁挡住时在 300ms 后放弃并返回 'BLOCKED'。 */
async function tryWrite(work: (tx: Prisma.TransactionClient) => Promise<unknown>): Promise<'WRITTEN' | 'BLOCKED'> {
  try {
    await other().$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL lock_timeout = '300ms'`)
      await work(tx)
    })
    return 'WRITTEN'
  } catch { return 'BLOCKED' }
}

test('lock coverage: every preflight table is serialised by the Store row lock or is a declared recheck-only table', { skip }, async () => {
  const rows = await db().$queryRaw<Array<{ child: string; parent: string }>>`
    SELECT c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent
    FROM pg_constraint c WHERE c.contype = 'f'`
  const unquote = (name: string) => name.replaceAll('"', '')
  const parentsOf = (table: string) => rows.filter((row) => unquote(row.child) === table).map((row) => unquote(row.parent))
  const preflightTables = ['SaleRecord', 'CashierSaleIdempotency', 'OfflineSaleSyncMap', 'PaymentIntent', 'CustomerOrder', 'DiningMeal', 'TabletSubmission', 'TabletDevice', 'PosSession', 'DesktopDevice', 'BrowserPosDevice']
  const recheckOnly: readonly string[] = BUSINESS_TYPE_RECHECK_ONLY_TABLES
  for (const table of preflightTables) {
    const viaStoreRow = parentsOf(table).includes('Store')
    // TabletSubmission 必须引用一台平板；平板本身引用 Store，且“存在平板”已是阻断项。
    const viaBlockerParent = table === 'TabletSubmission' && parentsOf(table).includes('TabletDevice') && parentsOf('TabletDevice').includes('Store')
    assert.ok(viaStoreRow || viaBlockerParent || recheckOnly.includes(table), `${table} is neither serialised by the Store row lock nor declared recheck-only`)
  }
  // 声明为“只复核”的表必须确实没有 Store 外键；一旦补上外键，就应从名单中移除。
  for (const table of recheckOnly) assert.equal(parentsOf(table).includes('Store'), false, `${table} has a Store FK now; it is no longer recheck-only`)
})

test('concurrency: an uncommitted first sale makes the change back off, and blocks it once committed', { skip }, async () => {
  const fx = await makeStore('GENERAL')
  const admin = await makeOpsAdmin('OPS_ADMIN')
  const pending = await inFlight((tx) => tx.saleRecord.create({ data: saleData(fx) }))
  // 预检看不到未提交的销售；没有行锁的话变更会在这里成功。
  assert.equal((await preflightRoute(fx, opsCookie(admin))).body.allowed, true)
  const during = await changeRoute(fx, opsCookie(admin), validChange(fx, 'GENERAL', 'FOOD'))
  assert.deepEqual([during.status, during.body.error], [409, 'BUSINESS_TYPE_CHANGE_BUSY'])
  assert.equal(await currentType(fx.storeId), 'GENERAL')
  await pending.commit()
  const afterCommit = await changeRoute(fx, opsCookie(admin), validChange(fx, 'GENERAL', 'FOOD'))
  assert.deepEqual([afterCommit.status, afterCommit.body.error, afterCommit.body.blockers], [409, 'BUSINESS_TYPE_CHANGE_BLOCKED', ['HAS_SALES']])
  assert.equal(await currentType(fx.storeId), 'GENERAL')
  assert.equal((await auditRows(fx.storeId, 'OPS_STORE_BUSINESS_TYPE_CHANGE')).length, 0)
})

for (const [label, blocker, write] of [
  ['customer order', 'HAS_CUSTOMER_ORDERS', (fx: Fx) => (tx: Prisma.TransactionClient) => tx.customerOrder.create({ data: customerOrderData(fx) })],
  ['payment intent', 'HAS_PAYMENTS', (fx: Fx) => (tx: Prisma.TransactionClient) => tx.paymentIntent.create({ data: { tenantId: fx.tenantId, storeId: fx.storeId, operatorUserId: fx.ownerId, orderNo: `O-${tag()}`, paymentMethod: 'CASH', amount: '1.00' } })],
  ['cashier order awaiting payment', 'CASHIER_IN_PROGRESS', (fx: Fx) => (tx: Prisma.TransactionClient) => tx.posSession.create({ data: { tenantId: fx.tenantId, storeId: fx.storeId, storeCode: fx.code, status: 'AWAITING_PAYMENT' } })],
] as const) {
  test(`concurrency: a committed ${label} blocks the change even when it lands just before the lock`, { skip }, async () => {
    const fx = await makeStore('GENERAL')
    const admin = await makeOpsAdmin('OPS_ADMIN')
    const pending = await inFlight(write(fx))
    await pending.commit()
    const res = await changeRoute(fx, opsCookie(admin), validChange(fx, 'GENERAL', 'RETAIL'))
    assert.deepEqual([res.status, res.body.error, res.body.blockers], [409, 'BUSINESS_TYPE_CHANGE_BLOCKED', [blocker]])
    assert.equal(await currentType(fx.storeId), 'GENERAL')
  })

  // 有意保留的残余：这三张表没有 Store 外键，变更也不对公共表加锁，
  // 因此“尚未提交”的写入既看不见、也挡不住。这里把该行为钉住，防止它被悄悄改成表锁。
  test(`documented residual: an uncommitted ${label} (no Store FK) neither delays nor blocks the change, and is itself never delayed`, { skip }, async () => {
    const fx = await makeStore('GENERAL')
    const admin = await makeOpsAdmin('OPS_ADMIN')
    const pending = await inFlight(write(fx))
    const res = await changeRoute(fx, opsCookie(admin), validChange(fx, 'GENERAL', 'RETAIL'))
    assert.equal(res.status, 200)
    await pending.commit()
    assert.equal(await currentType(fx.storeId), 'RETAIL')
    assert.equal((await preflightRoute(fx, opsCookie(admin))).body.blockers[0], blocker, 'the record exists and blocks any further change')
  })
}

test('concurrency: while the change holds its lock, FK-backed records cannot be written for that store; nothing is locked for anyone else', { skip }, async () => {
  const fx = await makeStore('GENERAL')
  const neighbour = await makeStore('RETAIL')
  const sentinel = new Error('release locks')
  await assert.rejects(db().$transaction(async (tx) => {
    const locked = await lockStoreRowForBusinessTypeChange(tx, fx.storeId)
    assert.equal(locked?.id, fx.storeId)
    assert.equal(await tryWrite((o) => o.saleRecord.create({ data: saleData(fx) })), 'BLOCKED', 'sale for the locked store')
    assert.equal(await tryWrite((o) => o.offlineSaleSyncMap.create({ data: { tenantId: fx.tenantId, storeId: fx.storeId, deviceId: 'd', offlineOrderId: tag() } })), 'BLOCKED', 'offline sale for the locked store')
    assert.equal(await tryWrite((o) => o.desktopDevice.create({ data: { tenantId: fx.tenantId, storeId: fx.storeId, installationIdHash: tag(), tokenHash: `t-${randomUUID()}`, tokenIssuedAt: new Date(), tokenExpiresAt: future() } })), 'BLOCKED', 'terminal activation for the locked store')
    // 其他门店：销售、收款、顾客订单、收银会话全部照常写入，没有任何等待。
    assert.equal(await tryWrite((o) => o.saleRecord.create({ data: saleData(neighbour) })), 'WRITTEN', 'sale for another store')
    assert.equal(await tryWrite((o) => o.paymentIntent.create({ data: { tenantId: neighbour.tenantId, storeId: neighbour.storeId, operatorUserId: neighbour.ownerId, orderNo: `O-${tag()}`, paymentMethod: 'CASH', amount: '1.00' } })), 'WRITTEN', 'payment for another store')
    assert.equal(await tryWrite((o) => o.customerOrder.create({ data: customerOrderData(neighbour) })), 'WRITTEN', 'customer order for another store')
    assert.equal(await tryWrite((o) => o.posSession.create({ data: { tenantId: neighbour.tenantId, storeId: neighbour.storeId, storeCode: neighbour.code, status: 'AWAITING_PAYMENT' } })), 'WRITTEN', 'cashier session for another store')
    assert.equal(await tryWrite((o) => o.store.update({ where: { id: neighbour.storeId }, data: { name: 'neighbour renamed' } })), 'WRITTEN', 'settings save for another store')
    throw sentinel
  }, { timeout: 20_000 }), (error: unknown) => error === sentinel)
  // 锁释放后一切照常。
  assert.equal(await tryWrite((o) => o.saleRecord.create({ data: saleData(fx) })), 'WRITTEN')
})

test('no shared table is ever locked: the change takes exactly one row lock and no table lock above row level', { skip }, async () => {
  const fx = await makeStore('GENERAL')
  const sentinel = new Error('release locks')
  let locks: Array<{ relation: string | null; locktype: string; mode: string }> = []
  await assert.rejects(db().$transaction(async (tx) => {
    await lockStoreRowForBusinessTypeChange(tx, fx.storeId)
    locks = await tx.$queryRaw`
      SELECT c.relname AS relation, l.locktype, l.mode FROM pg_locks l LEFT JOIN pg_class c ON c.oid = l.relation
      WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation' AND c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace`
    throw sentinel
  }), (error: unknown) => error === sentinel)
  assert.deepEqual(locks.map((lock) => `${lock.relation}:${lock.mode}`), ['Store:RowShareLock'], 'only a row-level lock mode on Store may be held')
})

test('concurrency: a trading store is rejected before any lock is requested', { skip }, async () => {
  const traded = await makeStore('RETAIL')
  const bystander = await makeStore('FOOD')
  const admin = await makeOpsAdmin('SUPER_ADMIN')
  await sale(traded)
  // 此刻该门店有一笔销售正在提交，另一家门店有顾客订单正在提交。
  const saleInFlight = await inFlight((tx) => tx.saleRecord.create({ data: saleData(traded) }))
  const orderInFlight = await inFlight((tx) => tx.customerOrder.create({ data: customerOrderData(bystander) }))
  const started = Date.now()
  const res = await changeRoute(traded, opsCookie(admin), validChange(traded, 'RETAIL', 'FOOD'))
  // 如果它去抢过锁，这里得到的会是 BUSY。
  assert.deepEqual([res.status, res.body.error, res.body.blockers], [409, 'BUSINESS_TYPE_CHANGE_BLOCKED', ['HAS_SALES']])
  assert.ok(Date.now() - started < 2_000)
  await saleInFlight.commit()
  await orderInFlight.commit()
  assert.equal(await db().saleRecord.count({ where: { storeId: traded.storeId } }), 2, 'the in-flight sale was not disturbed')
  assert.equal(await currentType(traded.storeId), 'RETAIL')
})

test('concurrency: the change never waits — a held Store row makes it fail fast instead of queueing', { skip }, async () => {
  const fx = await makeStore('GENERAL')
  const admin = await makeOpsAdmin('OPS_ADMIN')
  const holder = await inFlight((tx) => tx.store.update({ where: { id: fx.storeId }, data: { name: 'being renamed' } }))
  const started = Date.now()
  const res = await changeRoute(fx, opsCookie(admin), validChange(fx, 'GENERAL', 'FOOD'))
  assert.deepEqual([res.status, res.body.error], [409, 'BUSINESS_TYPE_CHANGE_BUSY'])
  assert.ok(Date.now() - started < 2_000, 'must not wait for the other transaction')
  await holder.commit()
  const retry = await changeRoute(fx, opsCookie(admin), validChange(fx, 'GENERAL', 'FOOD'))
  assert.equal(retry.status, 200)
  const row = await db().store.findUniqueOrThrow({ where: { id: fx.storeId } })
  assert.deepEqual([row.name, row.businessType], ['being renamed', 'FOOD'])
})
