/**
 * GET /api/cashier/sale-records/[id]/receipt?storeCode=xxx
 *
 * Desktop POS endpoint. Requires logged-in store OWNER/STAFF or signed POS device token.
 * Reconstructs a browser-printable 80mm SaleRecord receipt without changing
 * the SaleRecord write path or schema.
 */
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { authorizeDesktopPosRequest, unauthorizedPosResponse } from '@/lib/desktop-pos-auth'
import { diningDetailProjection, diningHistoryBatch, mealFromSaleRow } from '@/lib/dine-in/history'
import { formatMoney } from '@/lib/currency'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params
  const storeCode = req.nextUrl.searchParams.get('storeCode')?.trim()
  if (!storeCode) return NextResponse.json({ error: 'MISSING_STORE_CODE' }, { status: 400 })

  const store = await prisma.store.findUnique({
    where: { code: storeCode },
    select: { id: true, code: true, tenantId: true, status: true, name: true, currencyCode: true },
  })
  if (!store || store.status !== 'ACTIVE') {
    return NextResponse.json({ error: 'STORE_NOT_FOUND' }, { status: 404 })
  }
  const posAuth = await authorizeDesktopPosRequest(req, {
    tenantId: store.tenantId,
    storeId: store.id,
    storeCode: store.code,
  }, { allowStoreCodeFallback: true })
  if (!posAuth) {
    return unauthorizedPosResponse()
  }

  const anchor = await prisma.saleRecord.findFirst({
    where: {
      id,
      tenantId: store.tenantId,
      storeId: store.id,
      saleType: 'SALE',
    },
    select: { id: true, orderNo: true, recordNo: true },
  })
  if (!anchor) return NextResponse.json({ error: 'SALE_RECORD_NOT_FOUND' }, { status: 404 })

  const orderLines = await prisma.saleRecord.findMany({
    where: anchor.orderNo
      ? {
          tenantId: store.tenantId,
          storeId: store.id,
          orderNo: anchor.orderNo,
          saleType: 'SALE',
        }
      : {
          id: anchor.id,
          tenantId: store.tenantId,
          storeId: store.id,
          saleType: 'SALE',
        },
    include: {
      diningBatch: diningHistoryBatch,
      operatorUser: { select: { displayName: true } },
      member: { select: { memberCode: true, name: true, phone: true } },
    },
    orderBy: { createdAt: 'asc' },
  })
  const diningMeal = orderLines.map(mealFromSaleRow).find(Boolean)
  const adjusted = Boolean(diningMeal?.settlementControl)
  const projection = adjusted ? await diningDetailProjection(orderLines, row => ({ lineAmount: row.lineAmount.toNumber() })) : null
  if (adjusted && (!projection?.diningSettlement || projection.settlementMismatch)) {
    return NextResponse.json({ error: 'DINING_RECEIPT_UNVERIFIED' }, { status: 409 })
  }
  const lines = adjusted ? orderLines.filter(line => line.status === 'COMPLETED') : orderLines
  if (lines.length === 0) return NextResponse.json({ error: 'SALE_RECORD_NOT_FOUND' }, { status: 404 })

  const orderNo = anchor.orderNo ?? anchor.recordNo
  const paymentIntent = orderNo
    ? await prisma.paymentIntent.findUnique({
        where: { orderNo },
        select: { paymentMethod: true, status: true, amount: true, paidAt: true },
      })
    : null

  const totalAmount = lines.reduce((sum, line) => sum + line.lineAmount.toNumber(), 0)
  const memberBalanceUsed = lines.reduce((sum, line) => sum + line.memberBalanceUsed.toNumber(), 0)
  const first = lines[0]
  const member = lines.find((line) => line.member)?.member ?? null
  const offlineDeviceId = lines.find((line) => line.offlineDeviceId)?.offlineDeviceId ?? null

  const extraLines = [
    projection?.discountAmount ? { label: '优惠前应收', value: formatMoney(projection.originalAmount!, store.currencyCode) } : null,
    projection?.discountAmount ? { label: '优惠金额', value: formatMoney(-projection.discountAmount, store.currencyCode) } : null,
    paymentIntent?.status ? { label: '支付状态', value: paymentIntent.status } : null,
    offlineDeviceId ? { label: '设备', value: offlineDeviceId } : null,
    member ? { label: '会员', value: [member.name, member.memberCode, member.phone].filter(Boolean).join(' / ') } : null,
    memberBalanceUsed > 0 ? { label: '会员支付', value: formatMoney(memberBalanceUsed, store.currencyCode) } : null,
  ].filter((line): line is { label: string; value: string } => !!line && !!line.value)

  return NextResponse.json({
    receipt: {
      storeName: store.name,
      orderNo,
      createdAt: (adjusted ? paymentIntent?.paidAt ?? first.createdAt : first.createdAt).toISOString(),
      cashierName: first.operatorUser.displayName || 'Desktop POS',
      paymentMethod: paymentIntent?.paymentMethod ?? 'CASH',
      totalAmount,
      currencyCode: store.currencyCode,
      extraLines,
      items: lines.map((line) => ({
        name: line.productNameSnapshot,
        spec: [line.specSnapshot, line.sellingUnitNameSnapshot].filter(Boolean).join(' / ') || null,
        qty: line.sellingQuantity?.toNumber() ?? line.quantity.toNumber(),
        price: line.unitPrice.toNumber(),
        lineAmount: line.lineAmount.toNumber(),
      })),
    },
    source: {
      saleRecordId: anchor.id,
      orderNo,
      lineCount: lines.length,
    },
  })
}
