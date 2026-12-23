/**
 * GET /api/pos/session/current?storeCode=XXX
 * 电脑端 /desktop 每 1.5s 轮询读 PosSession（公开 storeCode 入口，与 /api/cashier/store 同模式）。
 * 返回 null session = 当前门店无草稿（idle）。serverNow 用于客户端"完成 N 秒后回 idle"判断。
 */
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { diningDisplayFields, DINING_DISPLAY_TIMEOUT_MS } from '@/lib/dine-in/display-projection'
import { cleanDisplayImageUrl, getIdleDisplayProducts, parseImageUrls } from '@/lib/customer-display-products'

type PosItem = {
  productId: string
  name: string
  spec: string | null
  price: number
  qty: number
  lineAmount: number
  imageUrl?: string | null
}

const DRAFT_TIMEOUT_MS = 5 * 60 * 1000
const CHECKOUT_TIMEOUT_MS = 10 * 60 * 1000
const NO_STORE_HEADERS = { 'Cache-Control': 'no-store, max-age=0' }

function json(data: object, init?: ResponseInit) {
  return NextResponse.json(data, {
    ...init,
    headers: { ...NO_STORE_HEADERS, ...(init?.headers ?? {}) },
  })
}

function parseItems(raw: string | null | undefined): PosItem[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is PosItem => !!x && typeof x === 'object')
  } catch { return [] }
}

export async function GET(req: NextRequest) {
  const storeCode = req.nextUrl.searchParams.get('storeCode')?.trim()
  if (!storeCode) {
    return json({ error: 'MISSING_STORE_CODE' }, { status: 400 })
  }

  const store = await prisma.store.findUnique({
    where: { code: storeCode },
    select: { id: true, code: true, tenantId: true, name: true, status: true, bannerUrl: true },
  })
  if (!store || store.status !== 'ACTIVE') {
    return json({ error: 'STORE_NOT_FOUND' }, { status: 404 })
  }

  const row = await prisma.posSession.findUnique({
    where: { tenantId_storeId: { tenantId: store.tenantId, storeId: store.id } },
    select: {
      status: true, paymentMethod: true, paymentStatus: true,
      itemsJson: true, totalAmount: true, itemCount: true,
      khqrPayload: true, khqrImageUrl: true,
      orderNo: true, message: true,
      completedAt: true, updatedAt: true, diningProjection: true,
    },
  })

  const diningSource = diningDisplayFields(row?.diningProjection ?? null)
  const now = new Date()
  const diningExpired = Boolean(diningSource.diningBillNo && row?.status === 'AWAITING_PAYMENT'
    && now.getTime() - row.updatedAt.getTime() >= DINING_DISPLAY_TIMEOUT_MS)
  const items = diningExpired ? [] : parseItems(row?.itemsJson)
  const rowTotalAmount = diningExpired ? 0 : row?.totalAmount.toNumber() ?? 0
  const hasActiveItems = Boolean(row
    && !diningExpired
    && row.status !== 'CANCELLED'
    && (items.length > 0 || row.itemCount > 0 || rowTotalAmount > 0))
  const ageMs = row ? now.getTime() - row.updatedAt.getTime() : 0
  const displayStatus = row?.status === 'DRAFT' && hasActiveItems && ageMs > DRAFT_TIMEOUT_MS
    ? 'EXPIRED_DRAFT'
    : row?.status === 'AWAITING_PAYMENT' && hasActiveItems && ageMs > CHECKOUT_TIMEOUT_MS
      ? 'EXPIRED_CHECKOUT'
      : row?.status ?? null
  // 门店静态 KHQR 与订单级二维码严格分离。顾客屏无论在空闲、现金或
  // KHQR 收款状态下都需要同一门店收款码，因此必须在活跃订单的早期返回前读取。
  // ES-RESOURCE-EFFICIENCY-01：客户端带回 khqrV 且与当前版本一致时不再重复返回大图；
  // 不带参数的旧客户端行为不变。
  const knownKhqrVersion = req.nextUrl.searchParams.get('khqrV')?.trim() || null
  // 非活跃会话的 KHQR 图片回退（原有合同）需要完整静态码，此时不走版本省略。
  const needsStoreImageForSession = Boolean(row
    && !hasActiveItems
    && row.paymentMethod === 'KHQR'
    && !cleanDisplayImageUrl(row.khqrImageUrl))
  const merchantConfig = await import('@/lib/merchant-config')
  let staticKhqrFields: Record<string, string | boolean | null>
  let storeKhqrImageUrl: string | null = null
  const currentKhqrVersion = knownKhqrVersion && !needsStoreImageForSession
    ? await merchantConfig.findKhqrConfigVersion(store.tenantId, store.id)
    : undefined
  if (currentKhqrVersion !== undefined && currentKhqrVersion === knownKhqrVersion) {
    staticKhqrFields = { storeKhqrVersion: currentKhqrVersion, storeKhqrImageUnchanged: true }
  } else if (currentKhqrVersion === null) {
    // 版本查询已确认当前无启用配置：直接返回空静态码，不再重复执行完整查询。
    staticKhqrFields = { storeKhqrImageUrl: null, storeKhqrVersion: null }
  } else {
    const khqrConfig = await merchantConfig.findKhqrConfig(store.tenantId, store.id)
    storeKhqrImageUrl = cleanDisplayImageUrl(khqrConfig?.khqrImageUrl)
    staticKhqrFields = {
      storeKhqrImageUrl,
      storeKhqrVersion: khqrConfig ? merchantConfig.khqrConfigVersion(khqrConfig) : null,
    }
  }

  if (row && hasActiveItems) {
    const sessionKhqrImageUrl = cleanDisplayImageUrl(row.khqrImageUrl)
    const khqrImageUrl = row.paymentMethod === 'KHQR' ? sessionKhqrImageUrl : null
    return json({
      storeCode: store.code,
      storeName: store.name,
      storeBannerUrl: cleanDisplayImageUrl(store.bannerUrl),
      ...staticKhqrFields,
      displayProducts: [],
      serverNow: now.toISOString(),
      session: {
        ...diningSource,
        status: row.status,
        displayStatus,
        paymentMethod: row.paymentMethod,
        paymentStatus: row.paymentStatus,
        items: items.map((item) => ({ ...item, imageUrl: cleanDisplayImageUrl(item.imageUrl) })),
        totalAmount: rowTotalAmount,
        itemCount: row.itemCount,
        khqrPayload: row.khqrPayload,
        khqrImageUrl,
        orderNo: row.orderNo,
        message: row.message,
        completedAt: row.completedAt?.toISOString() ?? null,
        updatedAt: row.updatedAt.toISOString(),
      },
    })
  }

  // Pure extraction (M2-0A WP-B): same query, ranking, 60 s per-store cache and
  // result as the former inline block; shared with /api/desktop/display-config.
  const displayProducts = hasActiveItems ? [] : await getIdleDisplayProducts(store)

  const missingImageProductIds = items
    .filter((item) => !cleanDisplayImageUrl(item.imageUrl))
    .map((item) => item.productId)
  const productImageRows = missingImageProductIds.length > 0
    ? await prisma.product.findMany({
        where: {
          tenantId: store.tenantId,
          id: { in: [...new Set(missingImageProductIds)] },
          status: 'ACTIVE',
        },
        select: { id: true, imageUrl: true, imageUrls: true },
      })
    : []
  const productImageMap = new Map(productImageRows.map((p) => [
    p.id,
    cleanDisplayImageUrl(p.imageUrl) ?? cleanDisplayImageUrl(parseImageUrls(p.imageUrls, p.imageUrl)[0]),
  ]))
  const displayItems = items.map((item) => ({
    ...item,
    imageUrl: cleanDisplayImageUrl(item.imageUrl) ?? productImageMap.get(item.productId) ?? null,
  }))
  const sessionKhqrImageUrl = cleanDisplayImageUrl(row?.khqrImageUrl)
  const khqrImageUrl = sessionKhqrImageUrl ?? (row?.paymentMethod === 'KHQR' ? storeKhqrImageUrl : null)

  return json({
    storeCode: store.code,
    storeName: store.name,
    storeBannerUrl: cleanDisplayImageUrl(store.bannerUrl),
    ...staticKhqrFields,
    displayProducts,
    serverNow: now.toISOString(),
    session: row ? {
      ...diningSource,
      status: diningExpired ? 'CANCELLED' : row.status,
      displayStatus: diningExpired ? 'EXPIRED_CHECKOUT' : displayStatus,
      paymentMethod: diningExpired ? null : row.paymentMethod,
      paymentStatus: row.paymentStatus,
      items: displayItems,
      totalAmount: rowTotalAmount,
      itemCount: diningExpired ? 0 : row.itemCount,
      khqrPayload: row.khqrPayload,
      khqrImageUrl,
      orderNo: row.orderNo,
      message: row.message,
      completedAt: row.completedAt?.toISOString() ?? null,
      updatedAt: row.updatedAt.toISOString(),
    } : null,
  })
}
