/**
 * lib/payment-breakdown.ts
 *
 * 计算销售记录中的收款方式拆分：现金 vs KHQR（已支付）。
 *
 * 口径规则：
 *  - 无 PaymentIntent（历史单）→ 全归入现金已付
 *  - PaymentIntent.status = PAID, paymentMethod = CASH  → 现金已付
 *  - PaymentIntent.status = PAID, paymentMethod = KHQR  → KHQR 已付
 *  - PaymentIntent.status = PENDING / CANCELLED / FAILED / EXPIRED → 不计入任何拆分
 *  - SaleRecord.status = CANCELLED         → 已被 status 过滤掉，不参与
 *  - SaleRecord.status = PENDING_PAYMENT   → 已被 status 过滤掉，不参与（待收款单不计收入）
 */
import { prisma } from './prisma'
import type { Prisma } from '@prisma/client'
import { diningHistoryBatch, diningSaleSource, mealFromSaleRow, mealSettlement } from './dine-in/history'

export type PaymentBreakdown = {
  cashSaleAmount: number
  khqrSaleAmount: number
  settledDiningAdjustment?: number
}

export async function getPaymentBreakdown(params: {
  tenantId: string
  from: Date
  to: Date
  storeId?: string
  operatorUserId?: string
  recordsWhere?: Prisma.SaleRecordWhereInput
}): Promise<PaymentBreakdown> {
  const { tenantId, from, to, storeId, operatorUserId } = params

  const saleWhere: Prisma.SaleRecordWhereInput = {
    ...params.recordsWhere,
    tenantId,
    saleType: 'SALE',
    status: 'COMPLETED',
    ...(!params.recordsWhere ? { createdAt: { gte: from, lte: to } } : {}),
  }
  if (storeId) saleWhere.storeId = storeId
  if (operatorUserId) saleWhere.operatorUserId = operatorUserId

  // Step 1: distinct orderNos for COMPLETED SALE records in range
  const orderRows = await prisma.saleRecord.findMany({
    where: saleWhere,
    select: { orderNo: true },
    distinct: ['orderNo'],
  })

  const orderNos = orderRows.map((r) => r.orderNo).filter(Boolean) as string[]
  if (orderNos.length === 0) return { cashSaleAmount: 0, khqrSaleAmount: 0 }

  // Step 2: look up PaymentIntents for those orderNos
  const [pis, diningRows] = await Promise.all([
    prisma.paymentIntent.findMany({
      where: { tenantId, ...(storeId ? { storeId } : {}), orderNo: { in: orderNos } },
      select: { orderNo: true, paymentMethod: true, status: true },
    }),
    params.recordsWhere ? prisma.saleRecord.findMany({
      where: { AND: [saleWhere, diningSaleSource, { orderNo: { not: null } }] },
      distinct: ['storeId', 'orderNo'],
      select: { tenantId: true, storeId: true, orderNo: true, saleType: true, diningBatch: diningHistoryBatch },
    }) : [],
  ])
  const piMap = new Map(pis.map((pi) => [pi.orderNo, pi]))
  const diningPayments = new Map(diningRows.flatMap(row => {
    const settlement = mealSettlement(mealFromSaleRow(row))
    return row.orderNo && settlement && !operatorUserId ? [[row.orderNo, Math.round(settlement.amount * 100)] as const] : []
  }))
  const unsettledDiningOrders = diningRows.filter(row => !mealSettlement(mealFromSaleRow(row)))
  const diningWithoutPayment = new Set(unsettledDiningOrders.map(row => row.orderNo))

  const cashOrderNos: string[] = []
  const khqrOrderNos: string[] = []
  let diningCashCents = 0
  let diningKhqrCents = 0

  for (const orderNo of orderNos) {
    if (diningWithoutPayment.has(orderNo)) continue
    const pi = piMap.get(orderNo)
    const diningAmount = diningPayments.get(orderNo)
    if (diningAmount !== undefined) {
      if (pi?.paymentMethod === 'CASH') diningCashCents += diningAmount
      if (pi?.paymentMethod === 'KHQR') diningKhqrCents += diningAmount
      continue
    }
    if (!pi) {
      // 无 PI = 历史单，视为现金已付
      cashOrderNos.push(orderNo)
    } else if (pi.status === 'PAID' && pi.paymentMethod === 'CASH') {
      cashOrderNos.push(orderNo)
    } else if (pi.status === 'PAID' && pi.paymentMethod === 'KHQR') {
      khqrOrderNos.push(orderNo)
    }
    // PENDING / CANCELLED / FAILED → 不计入
  }

  // Step 3: aggregate
  const [cashAgg, khqrAgg, diningAgg] = await Promise.all([
    cashOrderNos.length > 0
      ? prisma.saleRecord.aggregate({
          where: { ...saleWhere, orderNo: { in: cashOrderNos } },
          _sum: { lineAmount: true },
        })
      : null,
    khqrOrderNos.length > 0
      ? prisma.saleRecord.aggregate({
          where: { ...saleWhere, orderNo: { in: khqrOrderNos } },
          _sum: { lineAmount: true },
        })
      : null,
    diningPayments.size > 0 || unsettledDiningOrders.length > 0
      ? prisma.saleRecord.aggregate({
          where: { AND: [
            saleWhere, diningSaleSource,
            { orderNo: { in: [...diningPayments.keys(), ...unsettledDiningOrders.flatMap(row => row.orderNo ? [row.orderNo] : [])] } },
          ] },
          _sum: { lineAmount: true },
        })
      : null,
  ])
  const paidDiningCents = [...diningPayments.values()].reduce((total, amount) => total + amount, 0)
  const completedDiningCents = Math.round((diningAgg?._sum.lineAmount?.toNumber() ?? 0) * 100)

  return {
    cashSaleAmount: parseFloat(((cashAgg?._sum.lineAmount?.toNumber() ?? 0) + diningCashCents / 100).toFixed(2)),
    khqrSaleAmount: parseFloat(((khqrAgg?._sum.lineAmount?.toNumber() ?? 0) + diningKhqrCents / 100).toFixed(2)),
    ...(diningAgg ? { settledDiningAdjustment: (paidDiningCents - completedDiningCents) / 100 } : {}),
  }
}

/**
 * 为一批 orderNo 批量查询 PaymentIntent 信息（用于记录列表逐条展示）。
 * 返回 Map<orderNo, { paymentMethod, paymentStatus }>。
 */
export async function getOrderPaymentMap(
  tenantId: string,
  orderNos: string[],
): Promise<Map<string, { paymentMethod: 'CASH' | 'KHQR' | 'MEMBER_BALANCE'; paymentStatus: string; storeId: string }>> {
  if (orderNos.length === 0) return new Map()

  const pis = await prisma.paymentIntent.findMany({
    where: { tenantId, orderNo: { in: orderNos } },
    select: { orderNo: true, paymentMethod: true, status: true, storeId: true },
  })

  return new Map(
    pis.map((pi) => [
      pi.orderNo,
      {
        paymentMethod: pi.paymentMethod as 'CASH' | 'KHQR' | 'MEMBER_BALANCE',
        paymentStatus: pi.status,
        storeId: pi.storeId,
      },
    ]),
  )
}
