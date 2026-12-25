import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'

export const diningHistoryMeal = {
  id: true,
  tenantId: true,
  storeId: true,
  tableId: true,
  billNo: true,
  openRequestKey: true,
  state: true,
  settlementControl: true,
  createdAt: true,
  store: { select: { businessType: true } },
  paymentIntent: {
    select: { tenantId: true, storeId: true, orderNo: true, status: true, paymentMethod: true, amount: true, paidAt: true },
  },
} satisfies Prisma.DiningMealSelect

export const diningHistoryBatch = {
  select: { meal: { select: diningHistoryMeal } },
} satisfies Prisma.DiningBatchDefaultArgs

type HistoryMeal = Prisma.DiningMealGetPayload<{ select: typeof diningHistoryMeal }>

export const diningSaleSource = {
  saleType: 'SALE',
  diningBatch: { is: { meal: { is: { store: { is: { businessType: 'FOOD' } } } } } },
} satisfies Prisma.SaleRecordWhereInput

export function settledDiningWhere(
  paidAt: Prisma.DateTimeNullableFilter = { not: null },
): Prisma.SaleRecordWhereInput {
  return {
    saleType: 'SALE',
    diningBatch: { is: { meal: { is: {
      store: { is: { businessType: 'FOOD' } },
      state: { in: ['PAID', 'CLOSED'] },
      billNo: { not: null },
      paymentIntent: { is: { status: 'PAID', paidAt } },
    } } } },
  }
}

export function recordsWindow(from: Date, to: Date): Prisma.SaleRecordWhereInput {
  const window = { gte: from, lte: to }
  return { OR: [
    { ...settledDiningWhere(window), status: 'COMPLETED' },
    { NOT: settledDiningWhere(), createdAt: window },
  ] }
}

export function mealFromSaleRow(row: {
  tenantId: string
  storeId: string
  orderNo: string | null
  saleType: string
  diningBatch: { meal: HistoryMeal } | null
}) {
  const meal = row.diningBatch?.meal
  if (row.saleType !== 'SALE' || !meal || meal.store.businessType !== 'FOOD'
    || meal.tenantId !== row.tenantId || meal.storeId !== row.storeId
    || !row.orderNo || meal.billNo !== row.orderNo) return null
  return meal
}

export function mealSettlement(meal: HistoryMeal | null) {
  const payment = meal?.paymentIntent
  if (!meal || !payment || payment.status !== 'PAID' || !payment.paidAt
    || payment.tenantId !== meal.tenantId || payment.storeId !== meal.storeId
    || payment.orderNo !== meal.billNo || !['PAID', 'CLOSED'].includes(meal.state)) return null
  return { amount: payment.amount.toNumber(), paidAt: payment.paidAt, method: payment.paymentMethod }
}

export async function diningDetailProjection<R extends Parameters<typeof mealFromSaleRow>[0] & {
  status: string
}, I extends { lineAmount: number }>(
  rows: R[],
  toItem: (row: R) => I,
): Promise<{
  tableName?: string | null
  originalAmount?: number
  discountAmount?: number
  diningSettlement?: { items: I[]; totalAmount: number; createdAt?: string }
  confirmedPaymentAmount?: number
  settlementMismatch?: boolean
}> {
  const meal = rows.length > 0 ? mealFromSaleRow(rows[0]) : null
  if (!meal || rows.some(row => mealFromSaleRow(row)?.id !== meal.id)) return {}
  const tableName = (await readMealTableLabels([meal])).get(meal.id) ?? null
  const settlement = mealSettlement(meal)
  if (!settlement) return {
    tableName,
    ...((meal.state === 'PAID' || meal.state === 'CLOSED') ? { settlementMismatch: true } : {}),
  }
  const items = rows.filter(row => row.status === 'COMPLETED').map(toItem)
  const totalCents = items.reduce((sum, item) => sum + Math.round(item.lineAmount * 100), 0)
  const control = meal.settlementControl
  const paidQuote = control && typeof control === 'object' && !Array.isArray(control) ? control.paidQuote : null
  const pricing = paidQuote && typeof paidQuote === 'object' && !Array.isArray(paidQuote)
    && typeof paidQuote.grossCents === 'number' && typeof paidQuote.discountCents === 'number'
    ? { originalAmount: paidQuote.grossCents / 100, discountAmount: paidQuote.discountCents / 100 } : {}
  return {
    tableName,
    ...pricing,
    diningSettlement: { items, totalAmount: totalCents / 100,
      ...(paidQuote ? { createdAt: settlement.paidAt.toISOString() } : {}) },
    confirmedPaymentAmount: settlement.amount,
    settlementMismatch: totalCents !== Math.round(settlement.amount * 100),
  }
}

function labelFromOpening(payload: Prisma.JsonValue | undefined, tableId: string) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const { tableId: savedTableId, tableName } = payload
  if (savedTableId !== tableId || typeof tableName !== 'string') return null
  const label = tableName.trim()
  return label && label.length <= 40 ? label : null
}

/** Same value as DINE_IN_TABLE_TRANSFER_ACTION in lib/dine-in/commands.ts (checked by the contract test). */
const TABLE_TRANSFER_ACTION = 'DINE_IN_TABLE_TRANSFER'

function labelFromTransfer(payload: Prisma.JsonValue | undefined, tableId: string) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null
  const to = payload.to
  if (!to || typeof to !== 'object' || Array.isArray(to)) return null
  return labelFromOpening({ tableId: to.tableId ?? null, tableName: to.tableName ?? null }, tableId)
}

// The table directory is current configuration. Only the meal's own committed
// opening log supplies a historical label. Missing or ambiguous logs stay blank.
// A meal that was moved (ES-DINE-IN-TABLE-TRANSFER-01) takes the label of its
// latest committed transfer, the table it was settled at; if that log does not
// name the meal's table, the label stays blank rather than guessing.
export async function readMealTableLabels(meals: HistoryMeal[]) {
  const byId = new Map(meals.map(meal => [meal.id, meal]))
  if (byId.size === 0) return new Map<string, string>()
  const logScopes = new Map<string, { tenantId: string; storeId: string; targetIds: string[] }>()
  for (const meal of byId.values()) {
    const key = JSON.stringify([meal.tenantId, meal.storeId])
    const scope = logScopes.get(key)
    if (scope) scope.targetIds.push(meal.id)
    else logScopes.set(key, { tenantId: meal.tenantId, storeId: meal.storeId, targetIds: [meal.id] })
  }

  const logs = await prisma.operationLog.findMany({
    where: {
      OR: [...logScopes.values()].map(({ targetIds, ...scope }) => ({
        ...scope, targetId: { in: targetIds },
      })),
      actionType: { in: ['DINE_IN_OPEN', TABLE_TRANSFER_ACTION] },
      targetType: 'DiningMeal',
      status: 'SUCCESS',
    },
    select: { id: true, tenantId: true, storeId: true, targetId: true, requestId: true, actionType: true, createdAt: true, payloadSnapshot: true },
  })

  const labels = new Map<string, string>()
  const seen = new Set<string>()
  const latestTransfer = new Map<string, (typeof logs)[number]>()
  for (const log of logs) {
    const meal = log.targetId ? byId.get(log.targetId) : undefined
    if (log.actionType === TABLE_TRANSFER_ACTION) {
      if (!meal || meal.tenantId !== log.tenantId || meal.storeId !== log.storeId || !log.requestId) continue
      const previous = latestTransfer.get(meal.id)
      if (!previous || log.createdAt > previous.createdAt || (log.createdAt.getTime() === previous.createdAt.getTime() && log.id > previous.id)) {
        latestTransfer.set(meal.id, log)
      }
      continue
    }
    if (!meal || meal.tenantId !== log.tenantId || meal.storeId !== log.storeId
      || meal.openRequestKey !== log.requestId) continue
    const label = labelFromOpening(log.payloadSnapshot, meal.tableId)
    if (seen.has(meal.id)) labels.delete(meal.id)
    else if (label) labels.set(meal.id, label)
    seen.add(meal.id)
  }
  for (const [mealId, log] of latestTransfer) {
    const label = labelFromTransfer(log.payloadSnapshot, byId.get(mealId)!.tableId)
    if (label) labels.set(mealId, label)
    else labels.delete(mealId)
  }
  return labels
}

export async function findMealIdsByTable(
  tenantId: string,
  term: string,
  saleWhere: Prisma.SaleRecordWhereInput,
) {
  const meals = await prisma.diningMeal.findMany({
    where: {
      tenantId,
      store: { is: { businessType: 'FOOD' } },
      billNo: { not: null },
      batches: { some: { saleRecords: { some: saleWhere } } },
    },
    select: diningHistoryMeal,
  })
  const labels = await readMealTableLabels(meals)
  const searchedName = term.toLocaleLowerCase()
  return meals
    .filter(meal => labels.get(meal.id)?.toLocaleLowerCase().includes(searchedName))
    .sort((left, right) => {
      const leftTime = mealSettlement(left)?.paidAt ?? left.createdAt
      const rightTime = mealSettlement(right)?.paidAt ?? right.createdAt
      return rightTime.getTime() - leftTime.getTime() || left.id.localeCompare(right.id)
    })
    .map(meal => meal.id)
}

type HistoryPageInput = {
  tenantId: string
  storeId?: string
  operatorUserId?: string
  saleType?: 'SALE' | 'REFUND'
  from: Date
  to: Date
  offset: number
  size: number
}

// Select one representative per confirmed dining meal before pagination.
// Legacy rows keep their own identity, while checkout time orders dining bills.
export async function readHistoryPageKeys(input: HistoryPageInput) {
  const { tenantId, storeId, operatorUserId, saleType, from, to, offset, size } = input
  const fromUtc = from.toISOString().slice(0, -1)
  const toUtc = to.toISOString().slice(0, -1)
  return prisma.$queryRaw<{ id: string; total: number }[]>`
    WITH scoped AS (
      SELECT sr."id", sr."createdAt", pi."paidAt", CASE WHEN pi."id" IS NOT NULL THEN m."id" END AS meal_id
      FROM "SaleRecord" sr
      LEFT JOIN "DiningBatch" b
        ON b."id" = sr."diningBatchId" AND b."tenantId" = sr."tenantId" AND b."storeId" = sr."storeId"
      LEFT JOIN "DiningMeal" m
        ON m."id" = b."mealId" AND m."tenantId" = sr."tenantId" AND m."storeId" = sr."storeId"
        AND m."billNo" = sr."orderNo" AND m."state" IN ('PAID', 'CLOSED') AND sr."saleType" = 'SALE'
      LEFT JOIN "Store" s ON s."id" = m."storeId" AND s."tenantId" = m."tenantId" AND s."businessType" = 'FOOD'
      LEFT JOIN "PaymentIntent" pi
        ON pi."id" = m."paymentIntentId" AND pi."orderNo" = m."billNo"
        AND pi."storeId" = s."id" AND pi."tenantId" = s."tenantId" AND pi."status" = 'PAID' AND pi."paidAt" IS NOT NULL
      WHERE sr."tenantId" = ${tenantId}
        ${storeId ? Prisma.sql`AND sr."storeId" = ${storeId}` : Prisma.empty}
        ${operatorUserId ? Prisma.sql`AND sr."operatorUserId" = ${operatorUserId}` : Prisma.empty}
        ${saleType ? Prisma.sql`AND sr."saleType" = ${saleType}::"SaleType"` : Prisma.empty}
        AND (
          (pi."id" IS NOT NULL AND sr."status" = 'COMPLETED' AND pi."paidAt" BETWEEN ${fromUtc}::timestamp AND ${toUtc}::timestamp)
          OR (pi."id" IS NULL AND sr."createdAt" BETWEEN ${fromUtc}::timestamp AND ${toUtc}::timestamp)
        )
    ),
    representatives AS (
      SELECT DISTINCT ON (COALESCE('meal:' || meal_id, 'row:' || "id"))
        "id", COALESCE("paidAt", "createdAt") AS "transactionAt"
      FROM scoped
      ORDER BY COALESCE('meal:' || meal_id, 'row:' || "id"), "createdAt", "id"
    )
    SELECT "id", COUNT(*) OVER ()::int AS total
    FROM representatives
    ORDER BY "transactionAt" DESC, "id" DESC
    LIMIT ${size} OFFSET ${offset}
  `
}
