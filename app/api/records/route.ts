import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getContext } from '@/lib/context'
import { getPaymentBreakdown, getOrderPaymentMap } from '@/lib/payment-breakdown'
import { authorizeDesktopPosRequest, unauthorizedPosResponse, type DesktopPosAuthorization } from '@/lib/desktop-pos-auth'
import type { Prisma } from '@prisma/client'
import {
  diningHistoryBatch, findMealIdsByTable, mealFromSaleRow, mealSettlement, readHistoryPageKeys, readMealTableLabels, recordsWindow, settledDiningWhere,
} from '@/lib/dine-in/history'

/**
 * GET /api/records?dateFrom=yyyy-MM-dd&dateTo=yyyy-MM-dd[&saleType=SALE|REFUND][&storeId=][&operatorUserId=][&page=1][&pageSize=20]
 *
 * Permission rules (enforced server-side, ignores body):
 *   from=desktop&storeCode=xxx → read-only scoped to URL storeCode, ignoring session store
 *   STAFF  → always scoped to own userId + storeId from session headers
 *   OWNER  → accepts optional storeId / operatorUserId query params; no filter = global view
 *
 * Dates are interpreted as UTC day boundaries.
 * summary reflects the current filtered result set, not the full day.
 */
export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams
  const ctx = await getContext(req)
  const isDesktopRequest = p.get('from') === 'desktop'
  const desktopStoreCode = isDesktopRequest ? p.get('storeCode')?.trim() : null
  const desktopStore = desktopStoreCode
      ? await prisma.store.findUnique({
        where: { code: desktopStoreCode },
        select: { id: true, tenantId: true, status: true, name: true, currencyCode: true, businessType: true },
      })
    : null

  if (isDesktopRequest && !desktopStoreCode) {
    return NextResponse.json({ error: 'MISSING_STORE_CODE' }, { status: 400 })
  }
  if (isDesktopRequest && !desktopStore) {
    return NextResponse.json({ error: 'STORE_NOT_FOUND' }, { status: 404 })
  }
  if (!ctx && !desktopStore) {
    return NextResponse.json({ error: 'MISSING_CONTEXT' }, { status: 401 })
  }
  if (desktopStore && desktopStore.status !== 'ACTIVE') {
    return NextResponse.json({ error: 'STORE_NOT_FOUND' }, { status: 404 })
  }
  let posAuth: DesktopPosAuthorization | null = null
  if (isDesktopRequest && desktopStore) {
    posAuth = await authorizeDesktopPosRequest(req, {
      tenantId: desktopStore.tenantId,
      storeId: desktopStore.id,
      storeCode: desktopStoreCode!,
    }, { allowStoreCodeFallback: true })
    if (!posAuth) return unauthorizedPosResponse()
  }

  const tenantId = desktopStore?.tenantId ?? ctx!.tenantId
  const isDesktopScoped = isDesktopRequest && !!desktopStore
  const canReadDiningHistory = !isDesktopScoped || (
    desktopStore.businessType === 'FOOD' && posAuth?.source !== 'STORE_CODE'
  )
  const dateFrom = p.get('dateFrom')
  const dateTo = p.get('dateTo')

  if (!dateFrom || !dateTo) {
    return NextResponse.json(
      { error: 'MISSING_DATE_RANGE', message: 'dateFrom and dateTo are required (yyyy-MM-dd)' },
      { status: 400 },
    )
  }

  const from = new Date(dateFrom + 'T00:00:00.000Z')
  const to = new Date(dateTo + 'T23:59:59.999Z')

  if (isNaN(from.getTime()) || isNaN(to.getTime())) {
    return NextResponse.json(
      { error: 'INVALID_DATE', message: 'Dates must be in yyyy-MM-dd format' },
      { status: 400 },
    )
  }

  const saleTypeParam = p.get('saleType')
  const orderView = canReadDiningHistory && p.get('view') === 'orders'
  const tableSearch = p.get('tableSearch')?.trim() ?? ''
  if (tableSearch.length > 40) return NextResponse.json({ error: 'INVALID_TABLE_SEARCH' }, { status: 400 })
  if (tableSearch && !canReadDiningHistory) return NextResponse.json({ error: 'FORBIDDEN' }, { status: 403 })
  const page = Math.max(1, parseInt(p.get('page') ?? '1', 10))
  const pageSize = Math.min(50, Math.max(1, parseInt(p.get('pageSize') ?? '20', 10)))

  const useSettlementDates = canReadDiningHistory && (orderView || p.get('view') === 'ledger' || Boolean(tableSearch))
  const where: Prisma.SaleRecordWhereInput = {
    tenantId,
    ...(useSettlementDates ? recordsWindow(from, to) : { createdAt: { gte: from, lte: to } }),
  }

  if (isDesktopScoped) {
    where.storeId = desktopStore!.id
    if (canReadDiningHistory && posAuth?.source === 'ACCOUNT' && posAuth.role === 'STAFF') {
      where.operatorUserId = posAuth.operatorUserId
    }
  } else if (ctx!.role === 'STAFF') {
    // Hard-scope to own identity — query params for storeId/operatorUserId are ignored
    where.storeId = ctx!.storeId
    where.operatorUserId = ctx!.userId
  } else {
    // OWNER: optional narrowing
    const storeId = p.get('storeId')
    const operatorUserId = p.get('operatorUserId')
    if (storeId) where.storeId = storeId
    if (operatorUserId) where.operatorUserId = operatorUserId
  }

  if (saleTypeParam === 'SALE' || saleTypeParam === 'REFUND') {
    where.saleType = saleTypeParam
  }

  const searchMealIds = tableSearch
    ? saleTypeParam === 'REFUND' ? [] : await findMealIdsByTable(tenantId, tableSearch, { ...where, saleType: 'SALE' })
    : null
  if (searchMealIds) {
    where.saleType = 'SALE'
    where.diningBatch = { is: { mealId: { in: searchMealIds } } }
  }
  const searchPage = searchMealIds?.slice((page - 1) * pageSize, page * pageSize)
  const amountWhere = canReadDiningHistory && !useSettlementDates
    ? { ...where, createdAt: undefined, ...recordsWindow(from, to) }
    : where

  // Zero-value placeholder for skipped aggregation branches
  const ZERO_AGG = { _sum: { lineAmount: null }, _count: 0 } as const

  // ── 顾客 H5 订单合并条件 ─────────────────────────────────────────────────
  // 与 /api/summary 口径完全一致：status='COMPLETED' && paymentStatus='PAID'
  // 仅首页合并（避免分页重复）；STAFF / REFUND filter / 按员工筛选时不合并
  const operatorUserIdQ = p.get('operatorUserId')
  const shouldIncludeCO =
    (isDesktopScoped || ctx!.role !== 'STAFF') &&
    saleTypeParam !== 'REFUND' &&
    !tableSearch &&
    !where.operatorUserId &&
    !operatorUserIdQ &&
    page === 1
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const coWhere: any = shouldIncludeCO
    ? {
        tenantId,
        status: 'COMPLETED',
        paymentStatus: 'PAID',
        paidAt: { gte: from, lte: to },
        ...(where.storeId ? { storeId: where.storeId } : {}),
      }
    : null

  const recordInclude = {
    store: { select: { name: true } },
    operatorUser: { select: { displayName: true } },
    diningBatch: diningHistoryBatch,
  } satisfies Prisma.SaleRecordInclude
  const selectedPage = orderView && !searchPage && (saleTypeParam !== 'REFUND') ? readHistoryPageKeys({
    tenantId, from, to, offset: (page - 1) * pageSize, size: pageSize,
    storeId: typeof where.storeId === 'string' ? where.storeId : undefined,
    operatorUserId: typeof where.operatorUserId === 'string' ? where.operatorUserId : undefined,
    saleType: saleTypeParam === 'SALE' ? saleTypeParam : undefined,
  }) : null
  const legacyPage = (selectedPage || searchPage) ? null : prisma.saleRecord.findMany({
    where,
    include: recordInclude,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    skip: (page - 1) * pageSize,
    take: pageSize,
  })
  const [total, pageRows, saleAgg, refundAgg, customerOrders, diningBills] = await Promise.all([
    searchMealIds?.length ?? (selectedPage ? selectedPage.then(rows => rows[0]?.total ?? 0) : prisma.saleRecord.count({ where })),
    selectedPage ? selectedPage.then(async keys => {
      if (keys.length === 0) return []
      const rows = await prisma.saleRecord.findMany({
        where: {
          id: { in: keys.map(key => key.id) },
          tenantId,
          storeId: where.storeId,
          operatorUserId: where.operatorUserId,
        },
        include: recordInclude,
      })
      const byId = new Map(rows.map(row => [row.id, row]))
      return keys.flatMap(key => {
        const row = byId.get(key.id)
        return row ? [row] : []
      })
    }) : legacyPage ?? prisma.saleRecord.findMany({
      where: { ...where, diningBatch: { is: { mealId: { in: searchPage ?? [] } } } },
      include: recordInclude,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    }),
    saleTypeParam !== 'REFUND'
      ? prisma.saleRecord.aggregate({
          where: { ...amountWhere, saleType: 'SALE', status: 'COMPLETED' },
          _sum: { lineAmount: true },
          _count: true,
        })
      : Promise.resolve(ZERO_AGG),
    saleTypeParam !== 'SALE'
      ? prisma.saleRecord.aggregate({
          where: { ...amountWhere, saleType: 'REFUND', status: 'COMPLETED' },
          _sum: { lineAmount: true },
          _count: true,
        })
      : Promise.resolve(ZERO_AGG),
    coWhere
      ? prisma.customerOrder.findMany({
          where: coWhere,
          orderBy: { paidAt: 'desc' },
          take: 500,
        })
      : Promise.resolve([]),
    saleTypeParam !== 'REFUND' && canReadDiningHistory
      ? prisma.saleRecord.groupBy({
          by: ['storeId', 'orderNo'],
          where: { AND: [amountWhere, settledDiningWhere(), { status: 'COMPLETED', orderNo: { not: null } }] },
          _count: true,
        })
      : [],
  ])

  const searchRows = new Map<string, (typeof pageRows)[number]>()
  if (searchPage) {
    for (const row of pageRows) {
      const meal = mealFromSaleRow(row)
      if (meal && !searchRows.has(meal.id)) searchRows.set(meal.id, row)
    }
  }
  const items = searchPage ? searchPage.flatMap(id => {
    const row = searchRows.get(id)
    return row ? [row] : []
  }) : pageRows
  const pageMeals = items.flatMap(row => {
    const meal = mealFromSaleRow(row)
    return meal ? [meal] : []
  })
  const expandMeals = orderView ? [...new Set(pageMeals.filter(meal => mealSettlement(meal)).map(meal => meal.id))] : []
  const [tableLabels, completeRows] = await Promise.all([
    orderView || tableSearch ? readMealTableLabels(pageMeals) : new Map<string, string>(),
    searchPage ? pageRows : expandMeals.length > 0 ? prisma.saleRecord.findMany({
      where: { AND: [where, { saleType: 'SALE', status: 'COMPLETED', diningBatch: { is: { mealId: { in: expandMeals } } } }] },
      include: recordInclude,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    }) : [],
  ])

  // CO 门店名映射（CustomerOrder 无 store relation，按需单独查）
  const coStoreIds = Array.from(new Set(customerOrders.map((o) => o.storeId)))
  const coStores = coStoreIds.length > 0
    ? await prisma.store.findMany({
        where: { id: { in: coStoreIds } },
        select: { id: true, name: true },
      })
    : []
  const coStoreMap = new Map(coStores.map((s) => [s.id, s.name]))

  const totalSaleAmount = saleAgg._sum.lineAmount?.toNumber() ?? 0
  const totalRefundAmount = refundAgg._sum.lineAmount?.toNumber() ?? 0

  // Payment breakdown (CASH vs KHQR paid) + per-order PI info
  const storeId = isDesktopScoped ? desktopStore!.id : ctx!.role === 'STAFF' ? ctx!.storeId : (where.storeId as string | undefined)
  const operatorUserId = typeof where.operatorUserId === 'string' ? where.operatorUserId : undefined

  const [breakdown, paymentMap] = await Promise.all([
    saleTypeParam !== 'REFUND'
      ? getPaymentBreakdown({ tenantId, from, to, storeId, operatorUserId, ...(canReadDiningHistory ? { recordsWhere: amountWhere } : {}) })
      : { cashSaleAmount: 0, khqrSaleAmount: 0 },
    (() => {
      const saleOrderNos = items
        .filter((r) => r.saleType === 'SALE' && r.orderNo)
        .map((r) => r.orderNo as string)
      return getOrderPaymentMap(tenantId, [...new Set(saleOrderNos)])
    })(),
  ])

  // 映射 SR 行（透传 source）
  const toRecordRow = (r: (typeof items)[number]) => {
    const payment = r.saleType === 'SALE' && r.orderNo ? paymentMap.get(r.orderNo) : undefined
    const pi = payment?.storeId === r.storeId ? payment : undefined
    const meal = canReadDiningHistory ? mealFromSaleRow(r) : null
    const settlement = r.status === 'COMPLETED' ? mealSettlement(meal) : null
    const requiresVerifiedPayment = canReadDiningHistory && r.diningBatch?.meal.store.businessType === 'FOOD'
      && r.status === 'COMPLETED'
    return {
      id: r.id,
      recordNo: r.recordNo,
      orderNo: r.orderNo,
      createdAt: (useSettlementDates ? settlement?.paidAt ?? r.createdAt : r.createdAt).toISOString(),
      storeName: r.store.name,
      operatorDisplayName: r.operatorUser.displayName,
      productNameSnapshot: r.productNameSnapshot,
      specSnapshot: r.specSnapshot,
      quantity: r.sellingQuantity?.toNumber() ?? r.quantity.toNumber(),
      baseQuantity: r.quantity.toNumber(),
      unitPrice: r.unitPrice.toNumber(),
      lineAmount: r.lineAmount.toNumber(),
      sellingUnitType: r.sellingUnitType ?? 'MAIN',
      sellingUnitName: r.sellingUnitNameSnapshot,
      sellingConversionFactor: r.sellingConversionFactor ?? 1,
      saleType: r.saleType,
      status: r.status,
      refundReason: r.refundReason,
      remark: r.remark,
      paymentMethod: requiresVerifiedPayment && !settlement ? null
        : settlement?.method ?? pi?.paymentMethod ?? (r.saleType === 'SALE' && r.status === 'COMPLETED' ? 'CASH' : null),
      paymentStatus: requiresVerifiedPayment && !settlement ? 'UNKNOWN'
        : settlement ? 'PAID' : pi?.paymentStatus ?? (r.saleType === 'SALE' && r.status === 'COMPLETED' ? 'PAID' : null),
      source: 'SALE_RECORD' as const,
      saleRecordSource: r.source,
      offlineOrderId: r.offlineOrderId,
      offlineCreatedAtClientTimestamp: r.offlineCreatedAtClientTimestamp?.toISOString() ?? null,
      offlineSyncedAt: r.offlineSyncedAt?.toISOString() ?? null,
      offlineSyncStatus: r.offlineSyncStatus,
      inventoryException: r.inventoryException,
      ...(useSettlementDates && meal ? { diningMealId: meal.id, tableName: tableLabels.get(meal.id) ?? null, diningStaffScope: Boolean(where.operatorUserId) } : {}),
      ...(useSettlementDates && settlement && !where.operatorUserId ? { confirmedDiningPayment: settlement.amount } : {}),
    }
  }
  const srItems = items.map(toRecordRow)
  const diningOrderRows = new Map<string, ReturnType<typeof toRecordRow>[]>()
  for (const row of completeRows) {
    const meal = mealFromSaleRow(row)
    if (!meal) continue
    const bucket = diningOrderRows.get(meal.id)
    const record = toRecordRow(row)
    if (bucket) bucket.push(record)
    else diningOrderRows.set(meal.id, [record])
  }

  // 映射 CO 行（单行聚合：itemsJson 解析后取首项 + 计数说明）
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type CoItem = { name?: string; spec?: string | null; quantity?: number; price?: number; lineAmount?: number }
  const coRows = customerOrders.map((o) => {
    let parsedItems: CoItem[] = []
    try { parsedItems = JSON.parse(o.itemsJson) } catch { /* keep [] */ }
    const first = parsedItems[0] ?? {}
    const totalQty = parsedItems.reduce((acc, it) => acc + (Number(it.quantity) || 0), 0) || 1
    const totalAmt = o.totalAmount.toNumber()
    const nameLabel = parsedItems.length > 1
      ? `${first.name ?? '商品'} 等${parsedItems.length}项`
      : (first.name ?? '商品')
    const pm = o.paymentMethod === 'QR' ? 'KHQR' : (o.paymentMethod === 'CASH' ? 'CASH' : 'CASH')
    return {
      id: o.id,
      recordNo: o.orderNo,
      orderNo: o.orderNo,
      createdAt: (o.paidAt ?? o.createdAt).toISOString(),
      storeName: coStoreMap.get(o.storeId) ?? '—',
      operatorDisplayName: 'H5 顾客',
      productNameSnapshot: nameLabel,
      specSnapshot: first.spec ?? null,
      quantity: totalQty,
      unitPrice: totalAmt / totalQty,
      lineAmount: totalAmt,
      saleType: 'SALE' as const,
      status: 'COMPLETED' as const,
      refundReason: null,
      paymentMethod: pm as 'CASH' | 'KHQR',
      paymentStatus: 'PAID' as const,
      source: 'CUSTOMER_ORDER' as const,
      // 配送/上门信息（按 deliveryAddress 是否非空判定 isDelivery）
      isDelivery:      !!o.deliveryAddress,
      customerName:    o.customerName ?? null,
      customerPhone:   o.customerPhone ?? null,
      deliveryAddress: o.deliveryAddress ?? null,
      deliveryLat:     o.deliveryLat ?? null,
      deliveryLng:     o.deliveryLng ?? null,
      mapUrl: (o.deliveryLat != null && o.deliveryLng != null)
        ? `https://maps.google.com/?q=${o.deliveryLat},${o.deliveryLng}` : null,
    }
  })

  // 合并并按时间倒序（仅首页有 coRows；后续页 coRows 为空，自然不重复）
  const merged = coRows.length > 0
    ? [...srItems, ...coRows].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    : srItems

  // 汇总数字与 /api/summary 对齐：含 CO 已确认+已付的金额与笔数
  const coCount = customerOrders.length
  const coSum = customerOrders.reduce((s, o) => s + o.totalAmount.toNumber(), 0)
  const coCash = customerOrders
    .filter((o) => o.paymentMethod === 'CASH')
    .reduce((s, o) => s + o.totalAmount.toNumber(), 0)
  const coKhqr = customerOrders
    .filter((o) => o.paymentMethod === 'QR')
    .reduce((s, o) => s + o.totalAmount.toNumber(), 0)
  // 送货/上门统计：仅 CO 行参与（SR 是线下到店）
  const deliveryOrders = customerOrders.filter((o) => !!o.deliveryAddress)
  const deliveryCount  = deliveryOrders.length
  const deliveryAmount = deliveryOrders.reduce((s, o) => s + o.totalAmount.toNumber(), 0)

  return NextResponse.json({
    total: total + coCount,
    ...(orderView ? { paginationTotal: total } : {}),
    page,
    pageSize,
    items: merged,
    ...(diningOrderRows.size > 0 ? { diningOrderRows: Object.fromEntries(diningOrderRows) } : {}),
    desktopStore: isDesktopScoped
      ? {
          storeCode: desktopStoreCode, storeName: desktopStore!.name, currencyCode: desktopStore!.currencyCode,
          ...(canReadDiningHistory ? { businessType: desktopStore!.businessType } : {}),
        }
      : null,
    summary: {
      saleCount: saleAgg._count + coCount - diningBills.reduce((duplicates, bill) => duplicates + bill._count - 1, 0),
      refundCount: refundAgg._count,
      netAmount: totalSaleAmount + totalRefundAmount + coSum + ('settledDiningAdjustment' in breakdown ? breakdown.settledDiningAdjustment ?? 0 : 0),
      cashSaleAmount: breakdown.cashSaleAmount + coCash,
      khqrSaleAmount: breakdown.khqrSaleAmount + coKhqr,
      deliveryCount,
      deliveryAmount,
    },
  })
}
