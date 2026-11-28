import { Prisma, type PaymentIntent, type SaleRecord } from '@prisma/client'
import { lockOrderSettlement } from './order-settlement-lock'
import type { MerchantKhqrConfig } from './merchant-config'
import { generateKhqrPayload } from './khqr'
import { isKhqrSupportedCurrency } from './currency'
import { recordInventoryOrderCurrency } from './native-inventory/order-currency'
import { enqueueCashierNetworkJobs } from './es-tray-relay/cashier-network-producer'
import { canonicalV3OriginalPrintJobId } from './v3-print-operator-status'
import { isPrintOriginAfterStart, readPrintExecutionStart } from './v3-print-execution-start'
import { createHash } from 'node:crypto'
import { parseV3PrintIntent } from './v3-print-job-adapter'
import { enqueueV3ManualReprintWithDb } from './v3-print-reprint'
import { V3_PRINT_INTENT_TTL_MS } from './v3-print-identity'

function sealedRawDigest(intent: NonNullable<ReturnType<typeof parseV3PrintIntent>>) {
  if (intent.payloadKind !== 'RAW_BYTES') return null
  // jsonb does not preserve insertion order. Reconstruct the existing
  // producer's canonical envelope order before checking its request digest.
  return createHash('sha256').update(JSON.stringify({ schemaVersion: intent.schemaVersion,
    printJobId: intent.printJobId, source: intent.source, role: intent.role, payloadKind: intent.payloadKind,
    orderNo: intent.orderNo, rendererVersion: intent.rendererVersion, payloadBase64: intent.payloadBase64,
    byteLength: intent.byteLength, payloadHash: intent.payloadHash })).digest('hex')
}

/** Inert until the separately sealed HTTP/UI wiring is formally admitted. */
export type DeferredActor = {
  tenantId: string; storeId: string; userId: string; role: 'OWNER' | 'STAFF'
}
export class DeferredSaleError extends Error {
  constructor(public readonly code: string, public readonly status = 409) { super(code) }
}
type Tx = Prisma.TransactionClient
type Database = { $transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> }
export type DeferredPrintState = {
  state: 'NOT_PAID' | 'QUEUED' | 'PRINTED' | 'NOT_CROSSED' | 'UNKNOWN' | 'REVIEW_REQUIRED'
  jobId: string | null; reason?: string
}

export async function validateDeferredActor(tx: Tx, actor: DeferredActor) {
  const store = await tx.store.findFirst({
    where: { id: actor.storeId, tenantId: actor.tenantId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } },
    select: { code: true, name: true, currencyCode: true },
  })
  const membership = await tx.userStoreRole.findFirst({ where: {
    tenantId: actor.tenantId, storeId: actor.storeId, userId: actor.userId, status: 'ACTIVE',
    user: { tenantId: actor.tenantId, status: 'ACTIVE' },
    ...(actor.role === 'OWNER' ? { role: 'OWNER' as const } : {}),
  } })
  if (!store || !membership) throw new DeferredSaleError('NOT_FOUND', 404)
  return store
}

async function loadOrder(tx: Tx, actor: DeferredActor, orderNo: string) {
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(orderNo)) throw new DeferredSaleError('NOT_FOUND', 404)
  const store = await validateDeferredActor(tx, actor)
  const rows = await tx.saleRecord.findMany({
    where: { tenantId: actor.tenantId, orderNo }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  })
  // Full-order checks, never a subset that could settle part of an order.
  if (!rows.length || rows.some(r => r.storeId !== actor.storeId ||
    (actor.role === 'STAFF' && r.operatorUserId !== actor.userId))) throw new DeferredSaleError('NOT_FOUND', 404)
  if (rows.some(r => r.saleType !== 'SALE' || r.diningBatchId !== null || r.offlineOrderId !== null ||
    r.source !== null || r.remark?.startsWith('电脑收银台'))) throw new DeferredSaleError('NOT_CLOUD_DEFERRED')
  if (await tx.customerOrder.findFirst({ where: { tenantId: actor.tenantId, orderNo }, select: { id: true } })) {
    throw new DeferredSaleError('NOT_CLOUD_DEFERRED')
  }
  const payment = await tx.paymentIntent.findUnique({ where: { orderNo } })
  if (payment && (payment.tenantId !== actor.tenantId || payment.storeId !== actor.storeId)) {
    throw new DeferredSaleError('ORDER_SCOPE_MISMATCH')
  }
  const total = rows.reduce((sum, row) => sum.add(row.lineAmount), new Prisma.Decimal(0))
  if (total.lte(0) || (payment && !payment.amount.equals(total))) throw new DeferredSaleError('ORDER_AMOUNT_MISMATCH')
  const proof = await tx.cashierSaleIdempotency.findFirst({ where: {
    tenantId: actor.tenantId, storeId: actor.storeId, operation: 'TELEGRAM_DEFER', status: 'SUCCEEDED',
    resultSnapshot: { path: ['orderNo'], equals: orderNo },
  }, select: { id: true } })
  const settlement = await tx.operationLog.findFirst({ where: {
    tenantId: actor.tenantId, storeId: actor.storeId, actionType: 'CLOUD_DEFER_SETTLEMENT_STARTED',
    targetType: 'SaleOrder', targetId: orderNo, status: 'SUCCESS',
  }, select: { id: true } })
  if (!proof && !settlement && !rows.every(r => r.status === 'PENDING_PAYMENT')) {
    throw new DeferredSaleError('DEFER_ORIGIN_UNPROVEN')
  }
  return { rows, store, payment, total }
}

function requireConsistentState(rows: SaleRecord[], payment: PaymentIntent | null) {
  const state = rows[0].status
  if (rows.some(r => r.status !== state)) throw new DeferredSaleError('ORDER_STATE_REVIEW_REQUIRED')
  if (payment?.status === 'PAID') {
    if (state !== 'COMPLETED' || !payment.paidAt) throw new DeferredSaleError('ORDER_STATE_REVIEW_REQUIRED')
    return 'PAID' as const
  }
  if (state === 'CANCELLED' || payment?.status === 'CANCELLED') return 'CANCELLED' as const
  if (state !== 'PENDING_PAYMENT') throw new DeferredSaleError('ORDER_STATE_REVIEW_REQUIRED')
  if (!payment) return 'UNPAID' as const
  if (payment.status === 'PENDING' && payment.paymentMethod === 'KHQR') return 'PAYMENT_PENDING' as const
  throw new DeferredSaleError('PAYMENT_REVIEW_REQUIRED')
}

export async function readDeferredPrint(tx: Tx, actor: DeferredActor, orderNo: string): Promise<DeferredPrintState> {
  const job = await tx.eshopTrayPrintJob.findUnique({ where: { tenantId_storeId_idempotencyKey: {
    tenantId: actor.tenantId, storeId: actor.storeId, idempotencyKey: canonicalV3OriginalPrintJobId(orderNo, 'FRONT'),
  } } })
  if (!job) return { state: 'REVIEW_REQUIRED', jobId: null, reason: 'ORIGINAL_ABSENT' }
  const recoveries = await tx.eshopTrayPrintJob.findMany({ where: { tenantId: actor.tenantId, storeId: actor.storeId,
    schemaVersion: 3, AND: [{ payload: { path: ['orderNo'], equals: orderNo } }, { payload: { path: ['role'], equals: 'FRONT' } }],
    idempotencyKey: { not: job.idempotencyKey } } })
  if (recoveries.length) {
    if (recoveries.some(r => r.status === 'SUCCEEDED' && r.completedAt && r.resultCode && r.resultStatus === 'CROSSED' && r.effectBoundary === 'CROSSED')) {
      return { state: 'PRINTED', jobId: job.id }
    }
    if (recoveries.every(r => r.status === 'FAILED' && r.completedAt && r.resultCode &&
      r.resultStatus === 'FAILED_NOT_CROSSED' && r.effectBoundary === 'NOT_CROSSED')) {
      return { state: 'REVIEW_REQUIRED', jobId: job.id, reason: 'RECOVERY_FAILED_NOT_CROSSED' }
    }
    return { state: 'UNKNOWN', jobId: job.id, reason: 'RECOVERY_ALREADY_REQUESTED' }
  }
  if (job.schemaVersion !== 3) return { state: 'REVIEW_REQUIRED', jobId: job.id, reason: 'ORIGINAL_NOT_V3' }
  if (job.completedAt && job.resultCode && job.status === 'SUCCEEDED' &&
    job.resultStatus === 'CROSSED' && job.effectBoundary === 'CROSSED') return { state: 'PRINTED', jobId: job.id }
  if (job.completedAt && job.resultCode && job.status === 'FAILED' &&
    job.resultStatus === 'FAILED_NOT_CROSSED' && job.effectBoundary === 'NOT_CROSSED') {
    const sealed = parseV3PrintIntent(job.payload)
    if (!sealed || sealed.payloadKind !== 'RAW_BYTES' || sealed.role !== 'FRONT' || sealed.orderNo !== orderNo ||
      sealed.printJobId !== job.idempotencyKey || sealedRawDigest(sealed) !== job.requestHash) {
      return { state: 'REVIEW_REQUIRED', jobId: job.id, reason: 'SEALED_PRINT_BYTES_REQUIRED' }
    }
    return { state: 'NOT_CROSSED', jobId: job.id }
  }
  if (job.status === 'PENDING' && !job.completedAt && !job.claimTokenHash && !job.effectBoundary && job.expiresAt > new Date()) {
    return { state: 'QUEUED', jobId: job.id }
  }
  return { state: 'UNKNOWN', jobId: job.id }
}

async function firstFront(tx: Tx, actor: DeferredActor, order: Awaited<ReturnType<typeof loadOrder>>,
  payment: PaymentIntent, lang: 'zh' | 'en' | 'km', fresh: boolean): Promise<DeferredPrintState> {
  const prior = await readDeferredPrint(tx, actor, payment.orderNo)
  if (prior.jobId) return prior
  // Historical absence is not evidence of no physical effect. Automatic
  // first production is restricted to this transaction's new paid transition.
  if (!fresh) return { ...prior, reason: 'HISTORICAL_PRINT_EVIDENCE_REQUIRED' }
  if (payment.createdAt.getTime() + V3_PRINT_INTENT_TTL_MS <= Date.now()) {
    return { state: 'REVIEW_REQUIRED', jobId: null, reason: 'PRINT_ORIGIN_EXPIRED' }
  }
  const control = await tx.v3PrintControlPlane.findUnique({ where: { storeId: actor.storeId }, select: { tenantId: true, mode: true } })
  if (control?.tenantId !== actor.tenantId || control.mode !== 'V3_ACTIVE') {
    return { state: 'REVIEW_REQUIRED', jobId: null, reason: 'V3_NOT_ACTIVE' }
  }
  const start = await readPrintExecutionStart(tx, actor)
  const id = canonicalV3OriginalPrintJobId(payment.orderNo, 'FRONT')
  if (start && !await isPrintOriginAfterStart(tx, actor, start, { orderNo: payment.orderNo, role: 'FRONT', printJobId: id })) {
    return { state: 'REVIEW_REQUIRED', jobId: null, reason: 'PRINT_ORIGIN_BEFORE_START' }
  }
  const owner = await tx.user.findUniqueOrThrow({ where: { id: order.rows[0].operatorUserId }, select: { displayName: true } })
  const result = await enqueueCashierNetworkJobs(tx, actor, {
    storeCode: order.store.code, storeName: order.store.name, orderNo: payment.orderNo,
    // A DEFER receipt belongs to its committed payment event. Do not mint a
    // fresh timestamp for a historical replay or copy current catalog prices.
    createdAt: payment.createdAt.toISOString(), cashierName: owner.displayName || 'POS',
    paymentMethod: payment.paymentMethod as 'CASH' | 'KHQR', currencyCode: order.store.currencyCode,
    totalAmount: order.total.toNumber(), lang,
    items: order.rows.map(r => ({ name: r.productNameSnapshot,
      spec: [r.specSnapshot, r.sellingUnitNameSnapshot].filter(Boolean).join(' / ') || null,
      qty: (r.sellingQuantity ?? r.quantity).toNumber(), price: r.unitPrice.toNumber(), lineAmount: r.lineAmount.toNumber() })),
  }, 'FRONT_ONLY', [])
  return { state: 'QUEUED', jobId: result.jobs[0].jobId }
}

export async function readCloudDeferredSale(db: Database, actor: DeferredActor, orderNo: string) {
  return db.$transaction(async tx => {
    await lockOrderSettlement(tx, actor.tenantId, orderNo)
    const order = await loadOrder(tx, actor, orderNo)
    const state = requireConsistentState(order.rows, order.payment)
    return { orderNo, state, totalAmount: order.total.toNumber(),
      currencyCode: order.store.currencyCode, createdAt: order.rows[0].createdAt.toISOString(),
      items: order.rows.map(r => ({ name: r.productNameSnapshot, quantity: (r.sellingQuantity ?? r.quantity).toNumber(),
        unitName: r.sellingUnitNameSnapshot, unitPrice: r.unitPrice.toNumber(), lineAmount: r.lineAmount.toNumber() })),
      paymentIntentId: order.payment?.id ?? null, paymentMethod: order.payment?.paymentMethod ?? null,
      print: state === 'PAID' ? await readDeferredPrint(tx, actor, orderNo) : { state: 'NOT_PAID' as const, jobId: null } }
  })
}

/** Explicit, single-order recovery of the first physical output. Missing
 * originals and opaque/unproven bytes are never converted into permission. */
export async function recoverCloudDeferredFront(db: Database, actor: DeferredActor, orderNo: string) {
  return db.$transaction(async tx => {
    await lockOrderSettlement(tx, actor.tenantId, orderNo)
    const order = await loadOrder(tx, actor, orderNo)
    if (requireConsistentState(order.rows, order.payment) !== 'PAID') throw new DeferredSaleError('PAYMENT_REQUIRED')
    const originalId = canonicalV3OriginalPrintJobId(orderNo, 'FRONT')
    const original = await tx.eshopTrayPrintJob.findUnique({ where: { tenantId_storeId_idempotencyKey: {
      tenantId: actor.tenantId, storeId: actor.storeId, idempotencyKey: originalId,
    } } })
    if (!original || original.schemaVersion !== 3 || original.status !== 'FAILED' || !original.completedAt ||
      !original.resultCode || original.resultStatus !== 'FAILED_NOT_CROSSED' || original.effectBoundary !== 'NOT_CROSSED') {
      throw new DeferredSaleError('FIRST_PRINT_EVIDENCE_REQUIRED')
    }
    const intent = parseV3PrintIntent(original.payload)
    if (!intent || sealedRawDigest(intent) !== original.requestHash ||
      intent.role !== 'FRONT' || intent.printJobId !== originalId ||
      intent.payloadKind !== 'RAW_BYTES' || intent.orderNo !== orderNo) throw new DeferredSaleError('SEALED_PRINT_BYTES_REQUIRED')
    const digest = createHash('sha256').update(JSON.stringify([actor.tenantId, actor.storeId, orderNo, original.id, original.requestHash])).digest('hex')
    const uuid = `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-8${digest.slice(17, 20)}-${digest.slice(20, 32)}`
    const requestId = `v3-reprint:front:${uuid}`
    const others = await tx.eshopTrayPrintJob.findMany({ where: { tenantId: actor.tenantId, storeId: actor.storeId,
      schemaVersion: 3, payload: { path: ['orderNo'], equals: orderNo }, idempotencyKey: { not: originalId } },
      select: { id: true, idempotencyKey: true, payload: true } })
    if (others.some(job => job.idempotencyKey !== requestId)) throw new DeferredSaleError('PRINT_HISTORY_REVIEW_REQUIRED')
    const previous = others.find(job => job.idempotencyKey === requestId)
    if (previous) {
      const sealed = parseV3PrintIntent(previous.payload)
      const audit = await tx.operationLog.findFirst({ where: { tenantId: actor.tenantId, storeId: actor.storeId,
        actionType: 'V3_PRINT_MANUAL_REPRINT_REQUESTED', targetId: orderNo, requestId, status: 'SUCCESS' } })
      if (!audit || !sealed || sealed.payloadKind !== 'RAW_BYTES' || sealed.orderNo !== orderNo ||
        sealed.payloadHash !== intent.payloadHash || sealed.payloadBase64 !== intent.payloadBase64) {
        throw new DeferredSaleError('PRINT_HISTORY_REVIEW_REQUIRED')
      }
      return { created: false, jobId: previous.id, requestId, orderNo, role: 'FRONT' as const }
    }
    // Pass through the SAME transaction/lock; never nest a global-client
    // transaction while holding a two-connection-pool order lock.
    const nested = { $transaction: <T,>(fn: (inner: Tx) => Promise<T>) => fn(tx) }
    return enqueueV3ManualReprintWithDb(nested as unknown as Parameters<typeof enqueueV3ManualReprintWithDb>[0],
      actor, { kind: 'ACCOUNT', userId: actor.userId, role: actor.role }, {
        schemaVersion: 3, requestId, orderNo, role: 'FRONT', confirmation: 'OPERATOR_CONFIRMED', rendererVersion: 'reprint-raw-v1',
        commandStream: { encoding: 'base64', byteLength: intent.byteLength, sha256: intent.payloadHash, data: intent.payloadBase64 },
      })
  })
}

export async function settleCloudDeferredSale(db: Database, actor: DeferredActor, orderNo: string,
  method: 'CASH' | 'KHQR', lang: 'zh' | 'en' | 'km' = 'zh') {
  if (method !== 'CASH' && method !== 'KHQR') throw new DeferredSaleError('INVALID_PAYMENT_METHOD', 400)
  return db.$transaction(async tx => {
    await lockOrderSettlement(tx, actor.tenantId, orderNo)
    const order = await loadOrder(tx, actor, orderNo)
    const state = requireConsistentState(order.rows, order.payment)
    if (state === 'CANCELLED') throw new DeferredSaleError('ORDER_CANCELLED')
    let payment = order.payment
    const replayed = payment !== null
    if (payment && payment.paymentMethod !== method) throw new DeferredSaleError('PAYMENT_METHOD_CONFLICT')
    let config: MerchantKhqrConfig | null = null
    if (!payment) {
      if (method === 'KHQR') {
        if (!isKhqrSupportedCurrency(order.store.currencyCode)) throw new DeferredSaleError('KHQR_UNSUPPORTED_CURRENCY', 422)
        // Use the locked transaction connection: a global-client lookup can
        // deadlock a two-connection pool while the other caller waits on us.
        config = await tx.merchantPaymentConfig.findFirst({ where: {
          tenantId: actor.tenantId, storeId: actor.storeId, khqrEnabled: true, isActive: true,
        } }) ?? await tx.merchantPaymentConfig.findFirst({ where: {
          tenantId: actor.tenantId, storeId: null, khqrEnabled: true, isActive: true, isDefault: true,
        } })
        if (!config) throw new DeferredSaleError('KHQR_NOT_CONFIGURED', 422)
      }
      await tx.operationLog.create({ data: { tenantId: actor.tenantId, storeId: actor.storeId, userId: actor.userId,
        actionType: 'CLOUD_DEFER_SETTLEMENT_STARTED', targetType: 'SaleOrder', targetId: orderNo, status: 'SUCCESS',
        saleRecordId: order.rows[0].id, payloadSnapshot: { amount: order.total.toString(), method,
          saleRecordIds: order.rows.map(r => r.id), creatorUserId: order.rows[0].operatorUserId } } })
      await recordInventoryOrderCurrency(tx, { tenantId: actor.tenantId, storeId: actor.storeId,
        kind: 'POS_PAYMENT', currencyCode: config?.currency ?? order.store.currencyCode })
      payment = await tx.paymentIntent.create({ data: { tenantId: actor.tenantId, storeId: actor.storeId,
        operatorUserId: actor.userId, orderNo, paymentMethod: method, amount: order.total,
        status: method === 'CASH' ? 'PAID' : 'PENDING', paidAt: method === 'CASH' ? new Date() : null,
        khqrPayload: config ? generateKhqrPayload({ amount: order.total.toNumber(), orderNo, config }) : null,
        provider: config?.provider ?? null, merchantConfigId: config?.id ?? null } })
      if (method === 'CASH') {
        const changed = await tx.saleRecord.updateMany({ where: { tenantId: actor.tenantId, storeId: actor.storeId,
          orderNo, status: 'PENDING_PAYMENT' }, data: { status: 'COMPLETED' } })
        if (changed.count !== order.rows.length) throw new DeferredSaleError('ORDER_STATE_CHANGED')
      }
    }
    if (!config && payment.merchantConfigId) config = await tx.merchantPaymentConfig.findUnique({ where: { id: payment.merchantConfigId } })
    const print = payment.status === 'PAID'
      ? await firstFront(tx, actor, order, payment, lang, !replayed)
      : { state: 'NOT_PAID' as const, jobId: null }
    return { orderNo, totalAmount: order.total.toNumber(), paymentIntentId: payment.id,
      status: payment.status, paymentMethod: payment.paymentMethod, replayed,
      khqrPayload: payment.khqrPayload, khqrImageUrl: config?.khqrImageUrl ?? null, print }
  })
}

/** Only the bounded DEFER branch uses this; ordinary KHQR/H5 stay unchanged. */
export async function confirmCloudDeferredSale(db: Database, actor: DeferredActor, orderNo: string,
  paymentId: string, lang: 'zh' | 'en' | 'km' = 'zh') {
  return db.$transaction(async tx => {
    await lockOrderSettlement(tx, actor.tenantId, orderNo)
    const order = await loadOrder(tx, actor, orderNo)
    const payment = order.payment
    if (!payment || payment.id !== paymentId || payment.paymentMethod !== 'KHQR') throw new DeferredSaleError('NOT_FOUND', 404)
    const state = requireConsistentState(order.rows, payment)
    if (state === 'CANCELLED') throw new DeferredSaleError('ORDER_CANCELLED')
    if (state !== 'PAID' && state !== 'PAYMENT_PENDING') throw new DeferredSaleError('PAYMENT_REVIEW_REQUIRED')
    const replayed = state === 'PAID'
    if (!replayed) await tx.operationLog.create({ data: { tenantId: actor.tenantId, storeId: actor.storeId, userId: actor.userId,
      actionType: 'CLOUD_DEFER_SETTLEMENT_STARTED', targetType: 'SaleOrder', targetId: orderNo, status: 'SUCCESS',
      saleRecordId: order.rows[0].id, payloadSnapshot: { operation: 'CONFIRM', paymentIntentId: paymentId,
        amount: order.total.toString(), currencyCode: order.store.currencyCode, saleRecordIds: order.rows.map(r => r.id) } } })
    const paid = replayed ? payment : await tx.paymentIntent.update({ where: { id: paymentId }, data: { status: 'PAID', paidAt: new Date() } })
    if (!replayed) {
      const changed = await tx.saleRecord.updateMany({ where: { tenantId: actor.tenantId, storeId: actor.storeId,
        orderNo, status: 'PENDING_PAYMENT' }, data: { status: 'COMPLETED' } })
      if (changed.count !== order.rows.length) throw new DeferredSaleError('ORDER_STATE_CHANGED')
    }
    return { orderNo, paymentIntentId: paymentId, status: 'PAID' as const, paidAt: paid.paidAt, replayed,
      print: await firstFront(tx, actor, order, paid, lang, !replayed) }
  })
}

export async function cancelCloudDeferredSale(db: Database, actor: DeferredActor, orderNo: string) {
  return db.$transaction(async tx => {
    await lockOrderSettlement(tx, actor.tenantId, orderNo)
    const order = await loadOrder(tx, actor, orderNo)
    const state = requireConsistentState(order.rows, order.payment)
    if (state === 'PAID') throw new DeferredSaleError('ALREADY_PAID')
    if (state === 'CANCELLED') return { orderNo, status: 'CANCELLED' as const, replayed: true }
    await tx.saleRecord.updateMany({ where: { tenantId: actor.tenantId, storeId: actor.storeId,
      orderNo, status: 'PENDING_PAYMENT' }, data: { status: 'CANCELLED' } })
    if (order.payment) await tx.paymentIntent.updateMany({ where: { id: order.payment.id, status: 'PENDING' },
      data: { status: 'CANCELLED', cancelledAt: new Date() } })
    // Proves a legacy DEFER origin even after its no-PI rows become CANCELLED.
    await tx.operationLog.create({ data: { tenantId: actor.tenantId, storeId: actor.storeId, userId: actor.userId,
      actionType: 'CLOUD_DEFER_SETTLEMENT_STARTED', targetType: 'SaleOrder', targetId: orderNo,
      status: 'SUCCESS', message: 'Cancelled without payment', payloadSnapshot: { operation: 'CANCEL' } } })
    return { orderNo, status: 'CANCELLED' as const, replayed: false }
  })
}
