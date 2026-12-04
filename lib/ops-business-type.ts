/**
 * lib/ops-business-type.ts — 运营后台对 Store.businessType 的设置与变更
 *
 * 规则（ES-INDUSTRY-GOVERNANCE-001，Founder 2026-12-03）：
 *   - 商户类别只由运营后台管理；商户端不可修改。
 *   - 变更只对“尚未营业”的门店开放，用来安全纠正开通时选错的类别。
 *   - 已有任何经营记录，或存在可能持有本地离线交易的已激活终端时，无法可靠确认
 *     未完成业务与离线交易状态 → 禁止变更。任何一项检查失败（UNKNOWN）同样禁止。
 *   - “一段时间没有交易”不是安全条件，这里不使用时间窗口判断。
 *   - 只更新 Store.businessType 一列，不改写任何历史经营数据。
 *
 * 并发：变更只锁目标门店自己的一行，不对任何公共业务表加锁——其他门店的交易写入
 * 不会因为一次类别变更而等待。
 *   - 已营业的门店在无锁预检阶段就被拒绝，不会被加任何锁。
 *   - 通过预检的门店：对门店行取 FOR UPDATE NOWAIT，再做一次权威复核后才更新。
 *     有 Store 外键的表（销售、离线单、堂食、平板、终端…）写入新行时外键检查需要
 *     FOR KEY SHARE，与 FOR UPDATE 互斥 → 这些记录只能在变更提交之后写入。
 *   - NOWAIT：门店行此刻被占用（例如有一笔销售正在提交）就立刻放弃并返回“请稍后重试”，
 *     变更请求永远不排队。
 *   - PaymentIntent / CustomerOrder / PosSession 没有 Store 外键，行锁挡不住它们。
 *     这里只做持锁复核，不加表锁：复核与提交之间的几毫秒内，这三张表仍可能写入该门店的
 *     第一条记录。这是有意保留的残余——消除它需要锁住所有门店共用的交易表。
 *
 * 不新增表或字段：审计复用 OperationLog。
 */
import type { Prisma } from '@prisma/client'
import { isBusinessType, type BusinessType } from '@/lib/business-type'

type Db = Prisma.TransactionClient

export type BusinessTypeChangeBlocker =
  | 'HAS_SALES'
  | 'HAS_SALE_ATTEMPTS'
  | 'HAS_OFFLINE_SALES'
  | 'HAS_PAYMENTS'
  | 'HAS_CUSTOMER_ORDERS'
  | 'HAS_DINING'
  | 'HAS_TABLET_ORDERS'
  | 'HAS_TABLET_DEVICES'
  | 'CASHIER_IN_PROGRESS'
  | 'ACTIVE_TERMINAL_OFFLINE_STATE_UNKNOWN'
  | 'CHECK_FAILED_UNKNOWN'

export type BusinessTypeChangePreflight = {
  allowed: boolean
  blockers: BusinessTypeChangeBlocker[]
  /** 检查失败（无法确认）的检查项名称；非空时一律不允许变更。 */
  unknownChecks: string[]
}

/**
 * 判断门店是否仍处于“尚未营业”状态。每项检查只读；任一项查询失败都按 UNKNOWN 处理并阻断。
 */
export async function preflightBusinessTypeChange(db: Db, scope: { tenantId: string; storeId: string }): Promise<BusinessTypeChangePreflight> {
  const where = { tenantId: scope.tenantId, storeId: scope.storeId }
  const checks: Array<[string, BusinessTypeChangeBlocker, () => Promise<unknown>]> = [
    ['sales', 'HAS_SALES', () => db.saleRecord.findFirst({ where, select: { id: true } })],
    ['saleAttempts', 'HAS_SALE_ATTEMPTS', () => db.cashierSaleIdempotency.findFirst({ where, select: { id: true } })],
    ['offlineSales', 'HAS_OFFLINE_SALES', () => db.offlineSaleSyncMap.findFirst({ where, select: { id: true } })],
    ['payments', 'HAS_PAYMENTS', () => db.paymentIntent.findFirst({ where, select: { id: true } })],
    ['customerOrders', 'HAS_CUSTOMER_ORDERS', () => db.customerOrder.findFirst({ where, select: { id: true } })],
    ['dining', 'HAS_DINING', () => db.diningMeal.findFirst({ where, select: { id: true } })],
    ['tabletOrders', 'HAS_TABLET_ORDERS', () => db.tabletSubmission.findFirst({ where, select: { id: true } })],
    ['tabletDevices', 'HAS_TABLET_DEVICES', () => db.tabletDevice.findFirst({ where, select: { id: true } })],
    ['cashierSession', 'CASHIER_IN_PROGRESS', () => db.posSession.findFirst({
      where: { ...where, OR: [{ status: 'AWAITING_PAYMENT' }, { status: 'DRAFT', itemCount: { gt: 0 } }] },
      select: { id: true },
    })],
    // 已激活的终端可能持有尚未上送的本地离线交易，服务端无法看到 → 不能确认安全。
    ['desktopTerminals', 'ACTIVE_TERMINAL_OFFLINE_STATE_UNKNOWN', () => db.desktopDevice.findFirst({ where: { ...where, status: 'ACTIVE' }, select: { id: true } })],
    ['browserTerminals', 'ACTIVE_TERMINAL_OFFLINE_STATE_UNKNOWN', () => db.browserPosDevice.findFirst({ where: { ...where, status: 'ACTIVE' }, select: { id: true } })],
  ]

  const blockers = new Set<BusinessTypeChangeBlocker>()
  const unknownChecks: string[] = []
  for (const [name, blocker, run] of checks) {
    // 顺序执行并各自放进 SAVEPOINT：一项失败不会使事务进入 aborted 状态，
    // 其余检查仍能给出完整的阻断清单。
    try {
      await db.$executeRawUnsafe('SAVEPOINT business_type_preflight')
      const found = await run()
      await db.$executeRawUnsafe('RELEASE SAVEPOINT business_type_preflight')
      if (found) blockers.add(blocker)
    } catch {
      await db.$executeRawUnsafe('ROLLBACK TO SAVEPOINT business_type_preflight').catch(() => undefined)
      unknownChecks.push(name)
      blockers.add('CHECK_FAILED_UNKNOWN')
    }
  }
  return { allowed: blockers.size === 0, blockers: [...blockers], unknownChecks }
}

export class BusinessTypeChangeError extends Error {
  constructor(
    public readonly code:
      | 'STORE_NOT_FOUND'
      | 'INVALID_BUSINESS_TYPE'
      | 'REASON_REQUIRED'
      | 'CONFIRMATION_MISMATCH'
      | 'NO_CHANGE'
      | 'BUSINESS_TYPE_CHANGED'
      | 'BUSINESS_TYPE_CHANGE_BLOCKED'
      | 'BUSINESS_TYPE_CHANGE_BUSY',
    public readonly status: number,
    public readonly details?: Record<string, unknown>,
  ) {
    super(code)
  }
}

/**
 * 没有 Store 外键、因此不受门店行锁保护的预检表：只做持锁复核，不加表锁（见文件头）。
 * 新增预检表时：要么它有指向 Store 的外键，要么列在这里并接受同样的残余
 * （tests/business-type-ops/db.test.ts 按数据库目录核对这一点）。
 */
export const BUSINESS_TYPE_RECHECK_ONLY_TABLES = ['PaymentIntent', 'CustomerOrder', 'PosSession'] as const

export type OpsActor = { opsAdminId: string; opsAdminName: string; opsRole: string }

type LockedStore = { id: string; tenantId: string; code: string; name: string; businessType: string }

/**
 * 锁住目标门店行（NOWAIT）。失败（行被占用、超时设置被拒…）视为“当前无法确认安全”，
 * 抛 BUSINESS_TYPE_CHANGE_BUSY，由调用方事务整体回滚。只锁这一行，不锁任何表。
 * 返回加锁后的门店行；门店不存在返回 null。
 */
export async function lockStoreRowForBusinessTypeChange(db: Db, storeId: string): Promise<LockedStore | null> {
  try {
    // 兜底：即使调用进程在持锁期间卡死，行锁也会在几秒内随事务终止而释放。
    await db.$queryRaw`SELECT set_config('statement_timeout', '3000', true), set_config('idle_in_transaction_session_timeout', '5000', true)`
    const rows = await db.$queryRaw<LockedStore[]>`
      SELECT id, "tenantId", code, name, "businessType" FROM "Store" WHERE id = ${storeId} FOR UPDATE NOWAIT`
    return rows[0] ?? null
  } catch {
    throw new BusinessTypeChangeError('BUSINESS_TYPE_CHANGE_BUSY', 409)
  }
}

/**
 * 持锁后的权威复核：一条语句、一个快照，覆盖预检的全部条件。
 * 查询本身失败时向上抛出，由事务回滚（等同于禁止变更）。
 */
export async function recheckBusinessActivityUnderLock(db: Db, scope: { tenantId: string; storeId: string }): Promise<BusinessTypeChangeBlocker[]> {
  const { tenantId: t, storeId: s } = scope
  const rows = await db.$queryRaw<Array<Record<BusinessTypeChangeBlocker, boolean>>>`
    SELECT
      EXISTS (SELECT 1 FROM "SaleRecord"             WHERE "tenantId" = ${t} AND "storeId" = ${s}) AS "HAS_SALES",
      EXISTS (SELECT 1 FROM "CashierSaleIdempotency" WHERE "tenantId" = ${t} AND "storeId" = ${s}) AS "HAS_SALE_ATTEMPTS",
      EXISTS (SELECT 1 FROM "OfflineSaleSyncMap"     WHERE "tenantId" = ${t} AND "storeId" = ${s}) AS "HAS_OFFLINE_SALES",
      EXISTS (SELECT 1 FROM "PaymentIntent"          WHERE "tenantId" = ${t} AND "storeId" = ${s}) AS "HAS_PAYMENTS",
      EXISTS (SELECT 1 FROM "CustomerOrder"          WHERE "tenantId" = ${t} AND "storeId" = ${s}) AS "HAS_CUSTOMER_ORDERS",
      EXISTS (SELECT 1 FROM "DiningMeal"             WHERE "tenantId" = ${t} AND "storeId" = ${s}) AS "HAS_DINING",
      EXISTS (SELECT 1 FROM "TabletSubmission"       WHERE "tenantId" = ${t} AND "storeId" = ${s}) AS "HAS_TABLET_ORDERS",
      EXISTS (SELECT 1 FROM "TabletDevice"           WHERE "tenantId" = ${t} AND "storeId" = ${s}) AS "HAS_TABLET_DEVICES",
      EXISTS (SELECT 1 FROM "PosSession"             WHERE "tenantId" = ${t} AND "storeId" = ${s}
                AND ("status" = 'AWAITING_PAYMENT' OR ("status" = 'DRAFT' AND "itemCount" > 0))) AS "CASHIER_IN_PROGRESS",
      (EXISTS (SELECT 1 FROM "DesktopDevice"    WHERE "tenantId" = ${t} AND "storeId" = ${s} AND "status"::text = 'ACTIVE')
       OR EXISTS (SELECT 1 FROM "BrowserPosDevice" WHERE "tenantId" = ${t} AND "storeId" = ${s} AND "status"::text = 'ACTIVE')) AS "ACTIVE_TERMINAL_OFFLINE_STATE_UNKNOWN"`
  const row = rows[0]
  if (!row) throw new Error('recheck returned no row')
  return (Object.keys(row) as BusinessTypeChangeBlocker[]).filter((key) => row[key] === true)
}

/**
 * 在调用方提供的事务内完成：
 *   无锁阶段  输入校验 → 二次确认 → 并发校验 → 预检（已营业门店在这里被拒，不加任何锁）
 *   持锁阶段  门店行 NOWAIT 加锁 → 并发校验 → 权威复核 → 更新 → 审计
 * 任何一步抛错都会由事务整体回滚，包括审计写入失败。
 */
export async function changeStoreBusinessType(db: Db, input: {
  storeId: string
  to: unknown
  expectedFrom: unknown
  reason: unknown
  confirmStoreCode: unknown
  actor: OpsActor
}) {
  if (!isBusinessType(input.to)) throw new BusinessTypeChangeError('INVALID_BUSINESS_TYPE', 400)
  const reason = typeof input.reason === 'string' ? input.reason.trim() : ''
  if (!reason || reason.length > 500) throw new BusinessTypeChangeError('REASON_REQUIRED', 400)

  const seen = await db.store.findUnique({
    where: { id: input.storeId },
    select: { id: true, tenantId: true, code: true, businessType: true },
  })
  if (!seen) throw new BusinessTypeChangeError('STORE_NOT_FOUND', 404)
  // 二次确认：运营必须输入该门店的 storeCode，防止点错门店。
  if (typeof input.confirmStoreCode !== 'string' || input.confirmStoreCode.trim() !== seen.code) {
    throw new BusinessTypeChangeError('CONFIRMATION_MISMATCH', 400)
  }
  // 并发保护：页面上看到的旧值必须仍是数据库里的当前值。
  if (input.expectedFrom !== seen.businessType) {
    throw new BusinessTypeChangeError('BUSINESS_TYPE_CHANGED', 409, { current: seen.businessType })
  }
  if (input.to === seen.businessType) throw new BusinessTypeChangeError('NO_CHANGE', 400)

  const preflight = await preflightBusinessTypeChange(db, { tenantId: seen.tenantId, storeId: seen.id })
  if (!preflight.allowed) {
    throw new BusinessTypeChangeError('BUSINESS_TYPE_CHANGE_BLOCKED', 409, {
      blockers: preflight.blockers, unknownChecks: preflight.unknownChecks,
    })
  }

  // ── 持锁阶段：只持有目标门店自己的行锁 ──
  const store = await lockStoreRowForBusinessTypeChange(db, seen.id)
  if (!store) throw new BusinessTypeChangeError('STORE_NOT_FOUND', 404)
  if (store.businessType !== input.expectedFrom) {
    throw new BusinessTypeChangeError('BUSINESS_TYPE_CHANGED', 409, { current: store.businessType })
  }
  const lateBlockers = await recheckBusinessActivityUnderLock(db, { tenantId: store.tenantId, storeId: store.id })
  if (lateBlockers.length > 0) {
    throw new BusinessTypeChangeError('BUSINESS_TYPE_CHANGE_BLOCKED', 409, { blockers: lateBlockers, unknownChecks: [] })
  }

  const to: BusinessType = input.to
  await db.store.update({ where: { id: store.id }, data: { businessType: to } })
  await db.operationLog.create({
    data: {
      tenantId: store.tenantId,
      storeId: store.id,
      userId: null,
      actionType: 'OPS_STORE_BUSINESS_TYPE_CHANGE',
      targetType: 'Store',
      targetId: store.id,
      status: 'SUCCESS',
      message: reason,
      payloadSnapshot: {
        storeCode: store.code,
        before: { businessType: store.businessType },
        after: { businessType: to },
        opsAdminId: input.actor.opsAdminId,
        opsAdminName: input.actor.opsAdminName,
        opsRole: input.actor.opsRole,
        preflight,
        recheckedUnderLock: true,
      },
    },
  })
  return { storeId: store.id, storeCode: store.code, from: store.businessType, to }
}

/** 开通门店时首次设置类别的审计记录（与建店在同一事务内写入）。 */
export function businessTypeSetAudit(input: {
  tenantId: string
  storeId: string
  businessType: BusinessType
  opsUserId: string
  opsRole: string
  source: 'OPS_TENANT_CREATE' | 'OPS_APPLICATION_APPROVE'
}): Prisma.OperationLogUncheckedCreateInput {
  return {
    tenantId: input.tenantId,
    storeId: input.storeId,
    userId: null,
    actionType: 'OPS_STORE_BUSINESS_TYPE_SET',
    targetType: 'Store',
    targetId: input.storeId,
    status: 'SUCCESS',
    message: input.source,
    payloadSnapshot: {
      after: { businessType: input.businessType },
      opsUserId: input.opsUserId,
      opsRole: input.opsRole,
      source: input.source,
    },
  }
}
