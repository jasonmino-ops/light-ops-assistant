import { cloudDeferredRequest } from '@/lib/cloud-deferred-http'
import { after, NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { lockOrderSettlement, orderRecordStore } from '@/lib/order-settlement-lock'
import { getContext } from '@/lib/context'
import { notifyCashierGateway } from '@/lib/cashier-realtime-notify'

/**
 * POST /api/payments/:paymentId/cancel
 * 操作员取消 KHQR 收款 — 将 PaymentIntent 设为 CANCELLED，
 * 并将关联 orderNo 下的所有 SaleRecord 状态改为 CANCELLED。
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ paymentId: string }> },
) {
  const ctx = await getContext(req)
  if (!ctx) return NextResponse.json({ error: 'MISSING_CONTEXT', mutationApplied: false }, { status: 401 })

  const { paymentId } = await params

  const pi = await prisma.paymentIntent.findFirst({
    where: { id: paymentId, tenantId: ctx.tenantId },
  })

  if (!pi) {
    return NextResponse.json({ error: 'NOT_FOUND', mutationApplied: false }, { status: 404 })
  }

  const deferRows = await prisma.saleRecord.findMany({ where: { tenantId: pi.tenantId, orderNo: pi.orderNo },
    select: { status: true, source: true, diningBatchId: true, offlineOrderId: true } })
  const deferProof = await prisma.operationLog.findFirst({ where: { tenantId: pi.tenantId,
    actionType: { in: ['CLOUD_DEFER_CREATED', 'CLOUD_DEFER_SETTLEMENT_STARTED'] }, targetType: 'SaleOrder', targetId: pi.orderNo, status: 'SUCCESS' } })
  const ordinaryRow = (row: (typeof deferRows)[number]) =>
    row.source === null && row.diningBatchId === null && row.offlineOrderId === null
  // One potential ordinary-DEFER line requires validation of the WHOLE order;
  // a mixed source, state or store must never fall through to legacy mutation.
  if (deferProof || (deferRows.some(ordinaryRow) &&
    (deferRows.some(row => row.status !== 'COMPLETED') || deferRows.some(row => !ordinaryRow(row))))) {
    return cloudDeferredRequest(req, { action: 'cancel', orderNo: pi.orderNo, paymentId })
  }

  const result = await prisma.$transaction(async (tx) => {
    await lockOrderSettlement(tx, pi.tenantId, pi.orderNo)
    const current = await tx.paymentIntent.findUniqueOrThrow({ where: { id: paymentId }, select: { status: true } })
    const storeId = await orderRecordStore(tx, pi)
    if (!storeId || (ctx.role === 'STAFF' && ctx.storeId !== storeId)) return { scopeDenied: true }
    if (current.status !== 'PENDING') return { status: current.status }
    const scope = { tenantId: pi.tenantId, storeId, orderNo: pi.orderNo }
    const pendingRecordCount = await tx.saleRecord.count({ where: { ...scope, status: 'PENDING_PAYMENT' } })
    await tx.paymentIntent.update({ where: { id: paymentId }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
    await tx.saleRecord.updateMany({ where: scope, data: { status: 'CANCELLED' } })
    return { pendingRecordCount, storeId }
  })
  if ('scopeDenied' in result) return ctx.role === 'STAFF'
    ? NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 })
    : NextResponse.json({ error: 'ORDER_SCOPE_MISMATCH' }, { status: 409 })
  if ('status' in result) return NextResponse.json({ error: 'INVALID_STATE', status: result.status }, { status: 422 })

  if (result.pendingRecordCount > 0) {
    after(() => notifyCashierGateway({
      tenantId: pi.tenantId,
      storeId: result.storeId,
      type: 'pending_orders_changed',
    }))
  }

  return NextResponse.json({ id: paymentId, status: 'CANCELLED' })
}
