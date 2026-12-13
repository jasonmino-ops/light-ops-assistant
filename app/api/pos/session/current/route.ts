/**
 * GET /api/pos/session/current?storeCode=XXX
 * 电脑端 /desktop 每 1.5s 轮询读 PosSession（公开 storeCode 入口，与 /api/cashier/store 同模式）。
 * 返回 null session = 当前门店无草稿（idle）。serverNow 用于客户端"完成 N 秒后回 idle"判断。
 */
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { diningDisplayFields, DINING_DISPLAY_TIMEOUT_MS } from '@/lib/dine-in/display-projection'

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

type DisplayProduct = {
  id: string
  name: string
  spec: string | null
  sellPrice: number
  imageUrl: string
  totalQty?: number
}

const IDLE_PRODUCTS_CACHE_MS = 60_000
const idleProductsCache = new Map<string, { expiresAt: number; products: DisplayProduct[] }>()

function parseItems(raw: string | null | undefined): PosItem[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is PosItem => !!x && typeof x === 'object')
  } catch { return [] }
}

function parseImageUrls(imageUrls: string | null, imageUrl: string | null): string[] {
  try {
    const parsed = imageUrls ? JSON.parse(imageUrls) : []
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, 3)
    }
  } catch {}
  return imageUrl ? [imageUrl] : []
}

function cleanDisplayImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const value = raw.trim()
  if (!value) return null
  if (value.startsWith('http://') || value.startsWith('https://')) return value
  if (value.startsWith('/')) return value
  if (value.startsWith('data:image/') && value.includes(',')) return value
  return null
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
  let displayProducts: DisplayProduct[] = []

  function toDisplayProduct(p: { id: string; name: string; spec: string | null; sellPrice: { toNumber(): number }; imageUrl: string | null; imageUrls: string | null }, totalQty?: number): DisplayProduct | null {
    const imageUrl = cleanDisplayImageUrl(p.imageUrl) ?? cleanDisplayImageUrl(parseImageUrls(p.imageUrls, p.imageUrl)[0])
    if (!imageUrl) return null
    return {
      id: p.id,
      name: p.name,
      spec: p.spec,
      sellPrice: p.sellPrice.toNumber(),
      imageUrl,
      ...(totalQty !== undefined ? { totalQty } : {}),
    }
  }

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

  if (!hasActiveItems) {
    const cacheKey = `${store.tenantId}:${store.id}`
    const cached = idleProductsCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      displayProducts = cached.products
    } else {
      const weekStart = new Date()
      weekStart.setHours(0, 0, 0, 0)
      weekStart.setDate(weekStart.getDate() - 6)
      const weeklyHotRows = await prisma.saleRecord.groupBy({
        by: ['productId'],
        where: {
          tenantId: store.tenantId,
          storeId: store.id,
          saleType: 'SALE',
          status: 'COMPLETED',
          createdAt: { gte: weekStart },
        },
        _sum: { quantity: true },
        orderBy: { _sum: { quantity: 'desc' } },
        take: 6,
      })
      const weeklyProductIds = weeklyHotRows
        .map((row) => row.productId)
        .filter((id): id is string => !!id)
      const weeklyQtyMap = new Map(weeklyHotRows.map((row) => [
        row.productId,
        row._sum.quantity?.toNumber() ?? 0,
      ]))
      const weeklyProductRows = weeklyProductIds.length > 0
        ? await prisma.product.findMany({
            where: {
              tenantId: store.tenantId,
              id: { in: weeklyProductIds },
              status: 'ACTIVE',
            },
            select: { id: true, name: true, spec: true, sellPrice: true, imageUrl: true, imageUrls: true },
          })
        : []
      const weeklyProductMap = new Map(weeklyProductRows.map((p) => [p.id, p]))

      const fallbackRows = await prisma.product.findMany({
        where: {
          tenantId: store.tenantId,
          status: 'ACTIVE',
          OR: [
            { imageUrl: { not: null } },
            { imageUrls: { not: null } },
          ],
        },
        select: { id: true, name: true, spec: true, sellPrice: true, imageUrl: true, imageUrls: true, updatedAt: true },
        orderBy: { updatedAt: 'desc' },
        take: 12,
      })

      const displayProductMap = new Map<string, DisplayProduct>()
      for (const id of weeklyProductIds) {
        const product = weeklyProductMap.get(id)
        const displayProduct = product ? toDisplayProduct(product, weeklyQtyMap.get(id) ?? 0) : null
        if (displayProduct) displayProductMap.set(displayProduct.id, displayProduct)
        if (displayProductMap.size >= 3) break
      }
      for (const product of fallbackRows) {
        if (displayProductMap.size >= 3) break
        if (displayProductMap.has(product.id)) continue
        const displayProduct = toDisplayProduct(product)
        if (displayProduct) displayProductMap.set(displayProduct.id, displayProduct)
      }
      displayProducts = Array.from(displayProductMap.values()).slice(0, 3)
      idleProductsCache.set(cacheKey, {
        expiresAt: Date.now() + IDLE_PRODUCTS_CACHE_MS,
        products: displayProducts,
      })
    }
  }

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
