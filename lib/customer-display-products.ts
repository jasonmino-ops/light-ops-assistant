import { prisma } from '@/lib/prisma'

export type DisplayProduct = {
  id: string
  name: string
  spec: string | null
  sellPrice: number
  imageUrl: string
  totalQty?: number
}

const IDLE_PRODUCTS_CACHE_MS = 60_000
const idleProductsCache = new Map<string, { expiresAt: number; products: DisplayProduct[] }>()

export function parseImageUrls(imageUrls: string | null, imageUrl: string | null): string[] {
  try {
    const parsed = imageUrls ? JSON.parse(imageUrls) : []
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((x): x is string => typeof x === 'string' && !!x.trim()).slice(0, 3)
    }
  } catch {}
  return imageUrl ? [imageUrl] : []
}

export function cleanDisplayImageUrl(raw: string | null | undefined): string | null {
  if (!raw) return null
  const value = raw.trim()
  if (!value) return null
  if (value.startsWith('http://') || value.startsWith('https://')) return value
  if (value.startsWith('/')) return value
  if (value.startsWith('data:image/') && value.includes(',')) return value
  return null
}

export async function getIdleDisplayProducts(store: { tenantId: string; id: string }) {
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
  return displayProducts
}
