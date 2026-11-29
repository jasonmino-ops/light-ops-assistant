import { after, type NextRequest, NextResponse } from 'next/server'
import { prisma } from './prisma'
import { getContext } from './context'
import { authorizeDesktopPosRequest } from './desktop-pos-auth'
import { notifyCashierGateway } from './cashier-realtime-notify'
import { cancelCloudDeferredSale, confirmCloudDeferredSale, DeferredSaleError,
  readCloudDeferredSale, recoverCloudDeferredFront, settleCloudDeferredSale, validateDeferredActor, type DeferredActor } from './cloud-deferred-sale'
import { V3ReprintError } from './v3-print-reprint'
import type { Prisma } from '@prisma/client'

export async function deferredActor(req: NextRequest): Promise<DeferredActor> {
  const code = req.nextUrl.searchParams.get('storeCode')?.trim()
  if (code) {
    const store = await prisma.store.findUnique({ where: { code }, select: { id: true, tenantId: true, status: true } })
    if (!store || store.status !== 'ACTIVE') throw new DeferredSaleError('NOT_FOUND', 404)
    const auth = await authorizeDesktopPosRequest(req, { tenantId: store.tenantId, storeId: store.id, storeCode: code }, { allowStoreCodeFallback: false })
    if (!auth) throw new DeferredSaleError('POS_DEVICE_UNAUTHORIZED', 401)
    return { tenantId: auth.tenantId, storeId: auth.storeId, userId: auth.operatorUserId, role: auth.role }
  }
  const ctx = await getContext(req)
  if (!ctx) throw new DeferredSaleError('MISSING_CONTEXT', 401)
  return ctx
}

export async function cloudDeferredRequest(req: NextRequest, fixed?: { orderNo: string; action: 'checkout' | 'confirm' | 'cancel'; paymentId?: string }) {
  try {
    const actor = await deferredActor(req)
    if (req.method === 'GET') {
      const orderNo = req.nextUrl.searchParams.get('orderNo')
      if (orderNo) return NextResponse.json(await readCloudDeferredSale(prisma, actor, orderNo), { headers: { 'Cache-Control': 'private, no-store' } })
      const raw = Number(req.nextUrl.searchParams.get('page') ?? '1')
      await prisma.$transaction(tx => validateDeferredActor(tx, actor))
      const page = Number.isSafeInteger(raw) && raw > 0 ? Math.min(raw, 10000) : 1
      const where: Prisma.SaleRecordWhereInput = {
        tenantId: actor.tenantId, storeId: actor.storeId, saleType: 'SALE', status: 'PENDING_PAYMENT',
        orderNo: { not: null }, diningBatchId: null, offlineOrderId: null, source: null,
        ...(actor.role === 'STAFF' ? { operatorUserId: actor.userId } : {}),
      }
      // Page complete orders, not individual sale rows (multi-line totals).
      const groups = await prisma.saleRecord.groupBy({ by: ['orderNo'], where,
        _max: { createdAt: true }, orderBy: [{ _max: { createdAt: 'desc' } }, { orderNo: 'desc' }], skip: (page - 1) * 20, take: 21 })
      const items = []
      for (const group of groups.slice(0, 20)) {
        if (!group.orderNo) continue
        try { items.push(await readCloudDeferredSale(prisma, actor, group.orderNo)) }
        catch (error) { if (!(error instanceof DeferredSaleError)) throw error }
      }
      return NextResponse.json({ items, page, hasMore: groups.length > 20 }, { headers: { 'Cache-Control': 'private, no-store' } })
    }
    const origin = req.headers.get('origin')
    if (origin) {
      let sameOrigin = false
      try {
        // Next's internal URL can use localhost while the incoming Host is
        // 127.0.0.1 (or an actual public alias). Bind to the incoming host,
        // never to a client-supplied storeCode or forwarded host override.
        const expected = new URL(`${req.nextUrl.protocol}//${req.headers.get('host') ?? req.nextUrl.host}`)
        const actual = new URL(origin)
        sameOrigin = actual.origin === origin && actual.origin === expected.origin
      } catch { /* malformed origins fail closed */ }
      if (!sameOrigin) throw new DeferredSaleError('FORBIDDEN', 403)
    }
    const rawBody = await req.text()
    const body = rawBody ? (() => { try { return JSON.parse(rawBody) } catch { return null } })()
      : fixed && fixed.action !== 'checkout' ? {} : null
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new DeferredSaleError('INVALID_BODY', 400)
    const orderNo = fixed?.orderNo ?? body.orderNo
    if (typeof orderNo !== 'string') throw new DeferredSaleError('INVALID_ORDER', 400)
    const action = fixed?.action ?? body.action
    const lang = body.lang === 'en' || body.lang === 'km' ? body.lang : 'zh'
    let result
    if (action === 'checkout') result = await settleCloudDeferredSale(prisma, actor, orderNo,
      fixed && body.paymentMethod === undefined ? 'CASH' : body.paymentMethod, lang, body.displayedCurrency, Boolean(fixed))
    else if (action === 'confirm') {
      const paymentId = fixed?.paymentId ?? body.paymentId
      if (typeof paymentId !== 'string') throw new DeferredSaleError('INVALID_PAYMENT', 400)
      result = await confirmCloudDeferredSale(prisma, actor, orderNo, paymentId, lang)
    } else if (action === 'cancel') result = await cancelCloudDeferredSale(prisma, actor, orderNo)
    else if (action === 'recover') {
      // The existing reprint audit records ACCOUNT identity. Device-only
      // callers must use their existing device recovery, never impersonate it.
      const ctx = await getContext(req)
      if (!ctx || ctx.tenantId !== actor.tenantId || ctx.userId !== actor.userId ||
        req.headers.get('x-pos-operator-source') === 'DEVICE') throw new DeferredSaleError('ACCOUNT_REQUIRED', 403)
      if (body.confirmation !== 'OPERATOR_CONFIRMED') throw new DeferredSaleError('OPERATOR_CONFIRMATION_REQUIRED', 400)
      result = await recoverCloudDeferredFront(prisma, actor, orderNo)
    } else throw new DeferredSaleError('INVALID_ACTION', 400)
    const { pendingTransition, ...response } = { pendingTransition: false, ...result }
    // Wake the pending list only after a real committed line transition.
    // KHQR intent creation/replay and print recovery do not change that list.
    if (pendingTransition) after(() => notifyCashierGateway({ tenantId: actor.tenantId, storeId: actor.storeId, type: 'pending_orders_changed' }))
    if (fixed?.action === 'checkout' && 'replayed' in response && response.replayed && 'paymentIntentId' in response) {
      return NextResponse.json({ error: 'ALREADY_CHECKED_OUT', mutationApplied: false, paymentIntentId: response.paymentIntentId,
        status: response.status }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } })
    }
    return NextResponse.json(response, { status: fixed?.action === 'checkout' ? 201 : 200,
      headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) {
    if (error instanceof DeferredSaleError || error instanceof V3ReprintError) return NextResponse.json({ error: error.code, mutationApplied: false }, { status: error.status })
    console.error('[cloud-deferred-sale] outcome requires reconciliation')
    return NextResponse.json({ error: 'OUTCOME_UNKNOWN', reconcileRequired: true }, { status: 500 })
  }
}
