import assert from 'node:assert/strict'
import { test } from 'node:test'
import { NextRequest } from 'next/server'
import { prisma } from '../lib/prisma'
import * as menuRoute from '../app/api/public/electronic-menu/route'
import { GET as getExistingMenu } from '../app/api/public/menu/route'
import { loadPublicMenuCatalog, type PublicMenuDatabase } from '../lib/public-menu-data'
import {
  MENU_REFRESH_MS,
  electronicMenuPath,
  groupElectronicMenu,
  isElectronicMenuPath,
  isValidMenuCode,
  menuCategoryLabel,
  menuProductDescription,
  menuProductName,
  projectElectronicMenuData,
  type ElectronicMenuData,
  type MenuLang,
} from '../lib/electronic-menu'
import { shouldShowRecommendationBadge } from '../lib/product-recommendation'
import { safeTabletImage } from '../lib/tablet/catalog'
import nextConfig from '../next.config'

type StoreRow = NonNullable<Awaited<ReturnType<PublicMenuDatabase['store']['findUnique']>>>
type ProductRow = Awaited<ReturnType<PublicMenuDatabase['product']['findMany']>>[number]
type CategoryRow = Awaited<ReturnType<PublicMenuDatabase['productCategory']['findMany']>>[number]
type FixtureProduct = ProductRow & { tenantId: string; status: string; barcode: string; imageStorageKey: string }
const decimal = (value: number) => ({ toNumber: () => value })

function product(id: string, name: string, overrides: Partial<FixtureProduct> = {}): FixtureProduct {
  return {
    id, name, tenantId: 'tenant-a', status: 'ACTIVE', barcode: 'PRIVATE_BARCODE', imageStorageKey: 'PRIVATE_KEY',
    nameZh: '中文名称', nameEn: 'English name', nameKm: 'ឈ្មោះ',
    descZh: '中文描述', descEn: 'English description', descKm: 'ការពិពណ៌នា',
    spec: 'Regular', sellPrice: decimal(10), discountPrice: null,
    discountEnabled: false, isRecommended: false, categoryId: 'drinks',
    imageUrl: 'https://images.example/product.png', imageUrls: null,
    ...overrides,
  }
}

function fixture() {
  const stores: Array<StoreRow & { id: string; contactPhone: string; storeAddress: string }> = [
    { id: 'private-store-a', code: 'STORE-A', name: 'Store A', status: 'ACTIVE', tenantId: 'tenant-a', businessType: 'CAFE', currencyCode: 'USD', announcement: 'Announcement A', promoText: 'Promo A', bannerUrl: '/banner-a.png', contactPhone: 'PRIVATE_PHONE', storeAddress: 'PRIVATE_ADDRESS' },
    { id: 'private-store-a2', code: 'STORE-A2', name: 'Store A2', status: 'ACTIVE', tenantId: 'tenant-a', businessType: null, currencyCode: 'XAF', announcement: 'Announcement A2', promoText: null, bannerUrl: '/banner-a2.png', contactPhone: 'PRIVATE_PHONE', storeAddress: 'PRIVATE_ADDRESS' },
    { id: 'private-store-b', code: 'STORE-B', name: 'Store B', status: 'ACTIVE', tenantId: 'tenant-b', businessType: null, currencyCode: 'USD', announcement: null, promoText: null, bannerUrl: null, contactPhone: 'PRIVATE_PHONE', storeAddress: 'PRIVATE_ADDRESS' },
    { id: 'private-store-empty', code: 'EMPTY', name: 'Empty', status: 'ACTIVE', tenantId: 'tenant-empty', businessType: null, currencyCode: 'USD', announcement: null, promoText: null, bannerUrl: null, contactPhone: 'PRIVATE_PHONE', storeAddress: 'PRIVATE_ADDRESS' },
    { id: 'private-store-disabled', code: 'DISABLED', name: 'Disabled', status: 'DISABLED', tenantId: 'tenant-a', businessType: null, currencyCode: 'USD', announcement: null, promoText: null, bannerUrl: null, contactPhone: 'PRIVATE_PHONE', storeAddress: 'PRIVATE_ADDRESS' },
  ]
  const products = [
    product('z-last', 'Zulu', { isRecommended: true, discountEnabled: true, discountPrice: decimal(8) }),
    product('a-first', 'Alpha'),
    product('disabled-product', 'Hidden', { status: 'DISABLED' }),
    product('foreign-product', 'Foreign', { tenantId: 'tenant-b', categoryId: 'foreign-category' }),
  ]
  const categories: Array<CategoryRow & { tenantId: string }> = [
    { id: 'snacks', name: 'Snacks', parentId: null, sortOrder: 2, tenantId: 'tenant-a' },
    { id: 'drinks', name: '饮料', parentId: null, sortOrder: 1, tenantId: 'tenant-a' },
    { id: 'foreign-category', name: 'Foreign category', parentId: null, sortOrder: 0, tenantId: 'tenant-b' },
  ]
  const calls: Array<{ model: string; args: unknown }> = []
  const db: PublicMenuDatabase = {
    store: {
      async findUnique(args) {
        calls.push({ model: 'store', args })
        return stores.find((row) => row.code === args.where.code) ?? null
      },
    },
    product: {
      async findMany(args) {
        calls.push({ model: 'product', args })
        const after = args.where.OR?.[1]
        return products.filter((row) => row.tenantId === args.where.tenantId && row.status === args.where.status)
          .filter((row) => !after || row.name > after.name || (row.name === after.name && row.id > after.id.gt))
          .sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
          .slice(0, args.take)
      },
    },
    productCategory: {
      async findMany(args) {
        calls.push({ model: 'category', args })
        return categories.filter((row) => row.tenantId === args.where.tenantId)
          .sort((a, b) => a.sortOrder - b.sortOrder || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      },
    },
  }
  return { stores, products, categories, calls, db }
}

async function displayData(code: string, db?: PublicMenuDatabase) {
  const catalog = await loadPublicMenuCatalog(code, db)
  return catalog ? projectElectronicMenuData(catalog) : null
}

test('tablet preserves the H5 catalog image with the server Storage configuration', async (t) => {
  const serverUrl = process.env.SUPABASE_URL
  const legacyUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  t.after(() => {
    if (serverUrl === undefined) delete process.env.SUPABASE_URL
    else process.env.SUPABASE_URL = serverUrl
    if (legacyUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
    else process.env.NEXT_PUBLIC_SUPABASE_URL = legacyUrl
  })

  const storage = 'https://storage.example'
  const path = '/storage/v1/object/public/product-images/tenant-a/dish.webp?v=2'
  process.env.SUPABASE_URL = `${storage}/`
  delete process.env.NEXT_PUBLIC_SUPABASE_URL
  const f = fixture()
  f.products[0].imageUrl = storage + path
  const menu = await displayData('STORE-A', f.db)
  const h5Image = menu?.products.find(p => p.id === 'z-last')?.imageUrl
  assert.equal(h5Image, storage + path)
  assert.equal(safeTabletImage(h5Image), h5Image)
  async function tabletImageSources() {
    const rules = await nextConfig.headers?.()
    assert.ok(rules)
    const csp = rules.find(rule => rule.source === '/tablet/:path*')?.headers
      .find(header => header.key === 'Content-Security-Policy')?.value
    assert.ok(csp)
    return csp.split(';').find(directive => directive.trimStart().startsWith('img-src '))?.trim().split(/\s+/)
  }
  assert.deepEqual(await tabletImageSources(), ['img-src', "'self'", 'https://elifekh.com', storage])

  for (const rejected of [
    `${storage}/storage/v1/object/sign/private/dish.webp?token=example`,
    `${storage}/storage/v1/object/public/another-bucket/dish.webp`,
    `${storage}/storage/v1/object/public/product-images-other/dish.webp`,
    `${storage}/storage/v1/object/public/product-images/`,
    `https://outside.example${path}`,
    `http://storage.example${path}`,
    `https://username:password@storage.example${path}`,
    'data:image/png;base64,example',
    null,
  ]) assert.equal(safeTabletImage(rejected), null)
  assert.equal(safeTabletImage('https://elifekh.com/media/dish.webp'), 'https://elifekh.com/media/dish.webp')

  process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://legacy.example'
  assert.equal(safeTabletImage(`https://legacy.example${path}`), null)
  assert.deepEqual(await tabletImageSources(), ['img-src', "'self'", 'https://elifekh.com', storage])
  delete process.env.SUPABASE_URL
  assert.equal(safeTabletImage(`https://legacy.example${path}`), `https://legacy.example${path}`)
  assert.deepEqual(await tabletImageSources(), ['img-src', "'self'", 'https://elifekh.com', 'https://legacy.example'])
})

type QueryCall = { model: string; args: unknown }

async function withPrismaMock(db: PublicMenuDatabase, run: () => Promise<void>, allowLegacy = false, legacyCalls: QueryCall[] = []) {
  const restore: Array<() => void> = []
  function replace(target: object, key: string, value: unknown) {
    const previous = Reflect.get(target, key)
    Reflect.set(target, key, value)
    restore.push(() => { Reflect.set(target, key, previous) })
  }
  const forbidden = () => { throw new Error('UNEXPECTED_PRIVATE_QUERY_OR_WRITE') }
  for (const delegate of [prisma.store, prisma.product, prisma.productCategory]) {
    for (const method of ['create', 'createMany', 'update', 'updateMany', 'upsert', 'delete', 'deleteMany']) {
      replace(delegate, method, forbidden)
    }
  }
  replace(prisma.store, 'findUnique', db.store.findUnique)
  replace(prisma.store, 'findFirst', async (args: { where: { code: string; tenantId: string; status: string }; select: unknown }) => {
    assert.equal(args.where.status, 'ACTIVE')
    assert.ok(args.where.code && args.where.tenantId)
    assert.deepEqual(args.select, { electronicMenuMediaUrl: true })
    return { electronicMenuMediaUrl: null }
  })
  replace(prisma.product, 'findMany', db.product.findMany)
  replace(prisma.productCategory, 'findMany', db.productCategory.findMany)
  replace(prisma.storeCustomerContact, 'findUnique', allowLegacy ? async (args: unknown) => {
    legacyCalls.push({ model: 'customer', args })
    return { id: 'PRIVATE_CUSTOMER_CONTACT', status: 'active' }
  } : forbidden)
  replace(prisma.marketingProductPage, 'findMany', allowLegacy ? async (args: unknown) => {
    legacyCalls.push({ model: 'marketing', args })
    return [
      { productId: 'a-first', detailImage1: ' https://images.example/legacy-marketing.png ', detailImage2: 'https://images.example/legacy-marketing.png', heroImageUrl: 'https://images.example/hero.png' },
      { productId: 'a-first', detailImage1: 'https://images.example/older-marketing.png' },
    ]
  } : forbidden)
  replace(prisma, '$queryRaw', allowLegacy ? async (args: unknown) => {
    legacyCalls.push({ model: 'store-metadata', args })
    return [{ id: 'private-store-a', contactPhone: 'PRIVATE_PHONE', contactTelegram: 'PRIVATE_TELEGRAM', contactWhatsApp: 'PRIVATE_WHATSAPP', storeAddress: 'PRIVATE_ADDRESS', storeLat: 11.56, storeLng: 104.92 }]
  } : forbidden)
  replace(prisma, '$executeRaw', forbidden)
  try {
    await run()
  } finally {
    restore.reverse().forEach((reset) => reset())
  }
}

function request(query: string, headers?: Record<string, string>) {
  return new NextRequest(`http://localhost/api/public/electronic-menu${query}`, { headers })
}

test('public URL/code validation is exact, bounded and independent of merchant identity', () => {
  assert.equal(MENU_REFRESH_MS, 30_000)
  for (const code of ['A', 'a-1_B', '1'.repeat(64)]) {
    assert.equal(isValidMenuCode(code), true)
    assert.equal(electronicMenuPath(code, 'km'), `/electronic-menu?code=${code}&lang=km`)
  }
  for (const code of ['', ' A', 'A ', 'A\n', 'A\r', 'A\t', '-A', '_A', 'a/b', 'a?b', 'a#b', 'a&b', 'a.b', '中文', 'Ａ', 'A'.repeat(65), null, undefined, 1]) {
    assert.equal(isValidMenuCode(code), false, String(code))
  }
  assert.equal(electronicMenuPath('A ', 'zh'), null)
  assert.equal(electronicMenuPath('A', 'fr' as MenuLang), null)
  assert.equal(isElectronicMenuPath('/electronic-menu'), true)
  assert.equal(isElectronicMenuPath('/electronic-menu/preview'), true)
  for (const path of ['/', '/menu', '/electronic-menu-evil', '/electronic-menus', '/foo/electronic-menu']) {
    assert.equal(isElectronicMenuPath(path), false)
  }
})

test('unknown and inactive stores fail before catalog reads; active empty store remains valid', async () => {
  const f = fixture()
  assert.equal(await displayData('UNKNOWN', f.db), null)
  assert.equal(await displayData('DISABLED', f.db), null)
  assert.deepEqual(f.calls.map((call) => call.model), ['store', 'store'])
  const empty = await displayData('EMPTY', f.db)
  assert.ok(empty)
  assert.deepEqual(empty.products, [])
  assert.deepEqual(empty.categories, [])
  assert.deepEqual(groupElectronicMenu(empty, 'en'), [])
})

test('store selection isolates tenant catalog and preserves same-tenant sharing with store-specific presentation', async () => {
  const f = fixture()
  const a = await displayData('STORE-A', f.db)
  const a2 = await displayData('STORE-A2', f.db)
  const b = await displayData('STORE-B', f.db)
  assert.ok(a && a2 && b)
  assert.deepEqual(a.products.map((row) => row.id), ['a-first', 'z-last'])
  assert.deepEqual(a.products, a2.products)
  assert.deepEqual(a.categories, a2.categories)
  assert.equal(a.store.name, 'Store A')
  assert.equal(a2.store.name, 'Store A2')
  assert.equal(a2.store.currencyCode, 'XAF')
  assert.equal(a2.store.announcement, 'Announcement A2')
  assert.equal(a2.store.bannerUrl, '/banner-a2.png')
  assert.deepEqual(b.products.map((row) => row.id), ['foreign-product'])
  assert.deepEqual(b.categories.map((row) => row.id), ['foreign-category'])
  assert.equal(await displayData('store-a', f.db), null, 'Store code is not silently case-folded')
  assert.deepEqual(a.categories.map((row) => row.id), ['drinks', 'snacks'])
})

test('shared catalog selects existing columns and completes every query batch without changing the public projection', async () => {
  const f = fixture()
  for (let i = 0; i < 205; i++) f.products.push(product(`many-${i}`, `Item ${String(i).padStart(3, '0')}`))
  const data = await displayData('STORE-A', f.db)
  assert.ok(data)
  assert.equal(data.products.length, 207)
  assert.equal(data.products[0].name, 'Alpha')
  assert.equal(data.products[199].name, 'Item 198')
  assert.equal(data.products[206].name, 'Zulu')
  assert.deepEqual(f.calls, [
    { model: 'store', args: { where: { code: 'STORE-A' }, select: { code: true, name: true, status: true, tenantId: true, currencyCode: true, announcement: true, promoText: true, bannerUrl: true, businessType: true } } },
    { model: 'product', args: { where: { tenantId: 'tenant-a', status: 'ACTIVE' }, select: { id: true, name: true, nameZh: true, nameEn: true, nameKm: true, descZh: true, descEn: true, descKm: true, spec: true, sellPrice: true, discountPrice: true, discountEnabled: true, isRecommended: true, categoryId: true, imageUrl: true, imageUrls: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 200 } },
    { model: 'category', args: { where: { tenantId: 'tenant-a' }, select: { id: true, name: true, parentId: true, sortOrder: true }, orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] } },
    { model: 'product', args: { where: { tenantId: 'tenant-a', status: 'ACTIVE', OR: [{ name: { gt: 'Item 198' } }, { name: 'Item 198', id: { gt: 'many-198' } }] }, select: { id: true, name: true, nameZh: true, nameEn: true, nameKm: true, descZh: true, descEn: true, descKm: true, spec: true, sellPrice: true, discountPrice: true, discountEnabled: true, isRecommended: true, categoryId: true, imageUrl: true, imageUrls: true }, orderBy: [{ name: 'asc' }, { id: 'asc' }], take: 200 } },
  ])
  assert.deepEqual(Object.keys(data).sort(), ['categories', 'products', 'store'])
  assert.deepEqual(Object.keys(data.store).sort(), ['announcement', 'bannerUrl', 'code', 'currencyCode', 'electronicMenuMediaUrl', 'name', 'promoText'])
  assert.deepEqual(Object.keys(data.products[0]).sort(), ['categoryId', 'descEn', 'descKm', 'descZh', 'discountEnabled', 'id', 'imageUrl', 'imageUrls', 'isRecommended', 'name', 'nameEn', 'nameKm', 'nameZh', 'originalPrice', 'price', 'spec'])
  assert.deepEqual(Object.keys(data.categories[0]).sort(), ['id', 'name', 'parentId', 'sortOrder'])
  assert.doesNotMatch(JSON.stringify(data), /PRIVATE_|tenantId|storeId|customerBound|marketingImageUrls|contactPhone|storeAddress|barcode|imageStorageKey/)
})

test('actual legacy GET and shared display projection have identical catalog, discount and stored-media projections', async () => {
  const f = fixture()
  f.products.push(
    product('discount-off', 'Beta', { discountPrice: decimal(4), discountEnabled: false }),
    product('discount-missing', 'Gamma', { discountEnabled: true }),
    product('discount-zero', 'Omega', { discountPrice: decimal(0), discountEnabled: true }),
    product('images-list', 'Image A', { imageUrls: JSON.stringify(['', 2, 'https://images.example/animated.gif', 'https://images.example/2.png', 'https://images.example/3.webp', 'https://images.example/4.png']) }),
    product('images-malformed', 'Image B', { imageUrls: '{bad json' }),
    product('images-empty', 'Image C', { imageUrls: '[]' }),
    product('images-invalid', 'Image D', { imageUrls: '[false, " "]' }),
    product('no-image', 'Image E', { imageUrl: null, imageUrls: null }),
  )
  await withPrismaMock(f.db, async () => {
    const current = await displayData('STORE-A')
    assert.ok(current)
    const legacyResponse = await getExistingMenu(new NextRequest('http://localhost/api/public/menu?code=STORE-A'))
    const legacy = await legacyResponse.json()
    assert.equal(legacyResponse.status, 200)
    assert.deepEqual(current.categories, legacy.categories)
    assert.deepEqual(current.products, legacy.products.map((row: Record<string, unknown>) => {
      const { marketingImageUrls: _marketingImages, ...catalogProduct } = row
      return catalogProduct
    }))
    assert.ok(legacy.products.find((row: { id: string }) => row.id === 'a-first').marketingImageUrls.length > 0)
    assert.equal(current.products.find((row) => row.id === 'z-last')?.price, 8)
    assert.equal(current.products.find((row) => row.id === 'discount-off')?.price, 10)
    assert.equal(current.products.find((row) => row.id === 'discount-missing')?.discountEnabled, false)
    assert.equal(current.products.find((row) => row.id === 'discount-zero')?.price, 0, 'Existing Decimal-object semantics are preserved')
    assert.deepEqual(current.products.find((row) => row.id === 'images-list')?.imageUrls, ['https://images.example/animated.gif', 'https://images.example/2.png', 'https://images.example/3.webp'])
    assert.deepEqual(current.products.find((row) => row.id === 'images-invalid')?.imageUrls, [])
  }, true)
})

test('complete catalogs cross exact batch boundaries and grow past the audited 2096 products without a total cap', async () => {
  for (const count of [0, 1, 199, 200, 201, 400, 2096, 20_001]) {
    const f = fixture()
    f.products.length = 0
    const expected = Array.from({ length: count }, (_, i) => product(`id-${String(i).padStart(6, '0')}`, `Name ${String(Math.floor(i / 307)).padStart(5, '0')}`))
    // Every 307 products deliberately share a name across multiple batches.
    f.products.push(...expected.slice().reverse(),
      product('foreign-first', 'A Foreign', { tenantId: 'tenant-b' }),
      product('disabled-first', 'A Disabled', { status: 'DISABLED' }),
    )
    const result = await loadPublicMenuCatalog('STORE-A', f.db)
    assert.ok(result)
    assert.deepEqual(result.products.map((p) => p.id), expected.map((p) => p.id), `complete ordered ID set at ${count}`)
    assert.equal(new Set(result.products.map((p) => p.id)).size, count)
    const queries = f.calls.filter((c) => c.model === 'product')
    assert.equal(queries.length, Math.floor(count / 200) + 1)
    for (const call of queries) {
      const args = call.args as Parameters<PublicMenuDatabase['product']['findMany']>[0]
      assert.equal(args.where.tenantId, 'tenant-a')
      assert.equal(args.where.status, 'ACTIVE')
      assert.equal(args.take, 200, 'only individual database reads are bounded')
    }
  }
})

test('a failure after the first catalog batch rejects both public endpoints rather than succeeding with missing products', async () => {
  const f = fixture()
  f.products.push(...Array.from({ length: 205 }, (_, i) => product(`batch-${i}`, `Batch ${String(i).padStart(3, '0')}`)))
  const findMany = f.db.product.findMany
  f.db.product.findMany = async (args) => {
    if (args.where.OR) throw new Error('NEXT_BATCH_FAILED')
    return findMany(args)
  }
  await assert.rejects(loadPublicMenuCatalog('STORE-A', f.db), /NEXT_BATCH_FAILED/)
  await withPrismaMock(f.db, async () => {
    await assert.rejects(getExistingMenu(new NextRequest('http://localhost/api/public/menu?code=STORE-A')), /NEXT_BATCH_FAILED/)
    const display = await menuRoute.GET(request('?code=STORE-A'))
    assert.equal(display.status, 503)
    assert.deepEqual(await display.json(), { error: 'MENU_UNAVAILABLE' })
  }, true)
})

test('large catalogs complete independently for different tenants while same-tenant stores still share the catalog', async () => {
  const f = fixture()
  f.products.length = 0
  for (const [tenantId, count] of [['tenant-a', 2096], ['tenant-b', 1234]] as const) {
    for (let i = 0; i < count; i++) f.products.push(product(`${tenantId}-${i}`, `Product ${String(i).padStart(5, '0')}`, { tenantId }))
  }
  const [a, a2, b] = await Promise.all(['STORE-A', 'STORE-A2', 'STORE-B'].map((code) => loadPublicMenuCatalog(code, f.db)))
  assert.ok(a && a2 && b)
  assert.equal(a.products.length, 2096)
  assert.deepEqual(a.products, a2.products)
  assert.equal(b.products.length, 1234)
  assert.ok(a.products.every((p) => p.id.startsWith('tenant-a-')))
  assert.ok(b.products.every((p) => p.id.startsWith('tenant-b-')))
})

test('both actual public routes return all 2096 eligible IDs with unchanged prices, details, categories and privacy', async () => {
  const f = fixture()
  f.products.length = 0
  for (let i = 0; i < 2096; i++) {
    f.products.push(product(`catalog-${String(i).padStart(4, '0')}`, `Product ${String(i).padStart(4, '0')}`, {
      nameZh: `商品 ${i}`, categoryId: i === 2095 ? null : i % 2 ? 'snacks' : 'drinks',
      isRecommended: i === 2095, discountEnabled: i === 2095, discountPrice: i === 2095 ? decimal(8) : null,
    }))
  }
  f.products.push(product('foreign-last', 'ZZZ foreign', { tenantId: 'tenant-b' }), product('disabled-last', 'ZZZ disabled', { status: 'DISABLED' }))
  await withPrismaMock(f.db, async () => {
    const legacy = await getExistingMenu(new NextRequest('http://localhost/api/public/menu?code=STORE-A'))
    const display = await menuRoute.GET(request('?code=STORE-A'))
    assert.equal(legacy.status, 200)
    assert.equal(display.status, 200)
    const body = await legacy.json()
    const screen = await display.json()
    assert.equal(body.products.length, 2096)
    assert.deepEqual(body.products.map((p: { id: string }) => p.id), f.products.slice(0, 2096).map((p) => p.id))
    assert.deepEqual(screen.products, body.products.map(({ marketingImageUrls: _images, ...p }: Record<string, unknown>) => p))
    assert.equal(body.products[2095].price, 8)
    assert.equal(body.products[2095].originalPrice, 10)
    assert.equal(body.products[2095].spec, 'Regular')
    assert.equal(body.products[2095].descZh, '中文描述')
    assert.equal(body.products[2095].categoryId, null)
    assert.equal(body.products[2095].isRecommended, true)
    assert.deepEqual(body.categories, screen.categories)
    assert.equal(groupElectronicMenu(screen, 'zh').flatMap((g) => g.items).length, 2096)
    assert.doesNotMatch(JSON.stringify(screen), /PRIVATE_|tenantId|storeId|customerBound|marketingImageUrls|contactPhone|storeAddress|barcode|imageStorageKey/)
  }, true)
})

test('legacy GET preserves its complete store, binding, marketing and catalog response', async () => {
  const f = fixture()
  const legacyCalls: QueryCall[] = []
  await withPrismaMock(f.db, async () => {
    const response = await getExistingMenu(new NextRequest('http://localhost/api/public/menu?code=STORE-A&tgId=%20customer-1%20'))
    assert.equal(response.status, 200)
    const sharedProductFields = {
      nameZh: '中文名称', nameEn: 'English name', nameKm: 'ឈ្មោះ',
      descZh: '中文描述', descEn: 'English description', descKm: 'ការពិពណ៌នា',
      spec: 'Regular', originalPrice: 10, categoryId: 'drinks',
      imageUrl: 'https://images.example/product.png', imageUrls: ['https://images.example/product.png'],
    }
    assert.deepEqual(await response.json(), {
      store: {
        name: 'Store A', isOpen: true, bannerUrl: '/banner-a.png', announcement: 'Announcement A', promoText: 'Promo A', businessType: 'CAFE', currencyCode: 'USD',
        contactPhone: 'PRIVATE_PHONE', contactTelegram: 'PRIVATE_TELEGRAM', contactWhatsApp: 'PRIVATE_WHATSAPP',
        storeAddress: 'PRIVATE_ADDRESS', storeLat: 11.56, storeLng: 104.92, mapUrl: 'https://maps.google.com/?q=11.56,104.92',
      },
      customerBound: true,
      categories: [
        { id: 'drinks', name: '饮料', parentId: null, sortOrder: 1 },
        { id: 'snacks', name: 'Snacks', parentId: null, sortOrder: 2 },
      ],
      products: [
        { ...sharedProductFields, id: 'a-first', name: 'Alpha', price: 10, discountEnabled: false, isRecommended: false, marketingImageUrls: ['https://images.example/legacy-marketing.png', 'https://images.example/hero.png'] },
        { ...sharedProductFields, id: 'z-last', name: 'Zulu', price: 8, discountEnabled: true, isRecommended: true, marketingImageUrls: [] },
      ],
    })
    assert.deepEqual(legacyCalls.find((call) => call.model === 'customer')?.args, {
      where: { storeCode_telegramId: { storeCode: 'STORE-A', telegramId: 'customer-1' } },
      select: { id: true, status: true },
    })
    assert.deepEqual(legacyCalls.find((call) => call.model === 'marketing')?.args, {
      where: { tenantId: 'tenant-a', productId: { in: ['a-first', 'z-last'] }, status: { not: 'DISABLED' } },
      select: { productId: true, heroImageUrl: true, detailImage1: true, detailImage2: true, detailImage3: true, reviewImage1: true, reviewImage2: true, reviewImage3: true },
      orderBy: { updatedAt: 'desc' }, take: 6,
    })
    const metadataCalls = legacyCalls.filter((call) => call.model === 'store-metadata')
    assert.equal(metadataCalls.length, 2)
    for (const call of metadataCalls) assert.deepEqual((call.args as { values: unknown[] }).values, ['private-store-a'])

    legacyCalls.length = 0
    f.stores[0].businessType = null
    f.stores[0].currencyCode = null
    const anonymous = await getExistingMenu(new NextRequest('http://localhost/api/public/menu?code=STORE-A'))
    const anonymousData = await anonymous.json()
    assert.equal(anonymousData.customerBound, false)
    assert.equal(anonymousData.store.businessType, 'GENERAL')
    assert.equal(anonymousData.store.currencyCode, 'USD')
    assert.equal(legacyCalls.some((call) => call.model === 'customer'), false)
  }, true, legacyCalls)
})

test('both endpoints use identical public catalog queries while the display excludes legacy-only reads and fields', async () => {
  const f = fixture()
  let display: ElectronicMenuData | undefined
  await withPrismaMock(f.db, async () => {
    const response = await menuRoute.GET(request('?code=STORE-A'))
    assert.equal(response.status, 200)
    display = await response.json()
  })
  const displayCalls = [...f.calls]
  assert.deepEqual(displayCalls.map((call) => call.model), ['store', 'product', 'category'])
  f.calls.length = 0
  const legacyCalls: QueryCall[] = []
  await withPrismaMock(f.db, async () => {
    const response = await getExistingMenu(new NextRequest('http://localhost/api/public/menu?code=STORE-A'))
    assert.equal(response.status, 200)
    const legacy = await response.json()
    const coreQueries = f.calls.filter((call) => call.model !== 'store'
      || 'tenantId' in (call.args as { select: Record<string, boolean> }).select)
    assert.deepEqual(coreQueries, displayCalls)
    assert.ok(display)
    assert.deepEqual(display.categories, legacy.categories)
    assert.deepEqual(display.products, legacy.products.map((row: Record<string, unknown>) => {
      const { marketingImageUrls: _marketingImages, ...catalogProduct } = row
      return catalogProduct
    }))
    assert.doesNotMatch(JSON.stringify(display), /PRIVATE_|tenantId|storeId|customerBound|businessType|marketingImageUrls|contactPhone|storeAddress/)
    assert.match(JSON.stringify(legacy), /PRIVATE_PHONE/)
    assert.equal(legacyCalls.filter((call) => call.model === 'marketing').length, 1)
  }, true, legacyCalls)
})

test('legacy GET keeps its existing missing-code, lookup, selector and failure behavior', async () => {
  const f = fixture()
  await withPrismaMock(f.db, async () => {
    for (const query of ['', '?code=']) {
      const response = await getExistingMenu(new NextRequest(`http://localhost/api/public/menu${query}`))
      assert.equal(response.status, 400)
      assert.deepEqual(await response.json(), { error: 'MISSING_CODE' })
    }
    assert.equal(f.calls.length, 0)
    for (const code of ['UNKNOWN', 'DISABLED']) {
      const response = await getExistingMenu(new NextRequest(`http://localhost/api/public/menu?code=${code}`))
      assert.equal(response.status, 404)
      assert.deepEqual(await response.json(), { error: 'STORE_NOT_FOUND' })
    }
    assert.deepEqual(f.calls.map((call) => call.model), ['store', 'store'])
    const duplicate = await getExistingMenu(new NextRequest('http://localhost/api/public/menu?code=STORE-A&code=STORE-B&unknown=1'))
    assert.equal(duplicate.status, 200)
    assert.equal((await duplicate.json()).store.name, 'Store A')
    f.stores[0].code = 'OLD.CODE'
    const historical = await getExistingMenu(new NextRequest('http://localhost/api/public/menu?code=OLD.CODE'))
    assert.equal(historical.status, 200, 'The shared loader must not impose the display-only code grammar on legacy callers')
  }, true)

  const failed = fixture()
  failed.db.store.findUnique = async () => { throw new Error('LEGACY_QUERY_FAILURE') }
  await withPrismaMock(failed.db, async () => {
    await assert.rejects(getExistingMenu(new NextRequest('http://localhost/api/public/menu?code=STORE-A')), /LEGACY_QUERY_FAILURE/)
  })
})

test('grouping retains product/category order, iced-coffee priority and every orphan product', async () => {
  const f = fixture()
  const base = await displayData('STORE-A', f.db)
  assert.ok(base)
  const data: ElectronicMenuData = {
    ...base,
    categories: [
      { id: 'drinks', name: '饮料', parentId: null, sortOrder: 0 },
      { id: 'child', name: '果汁', parentId: 'drinks', sortOrder: 1 },
      { id: 'iced', name: 'Iced Coffee', parentId: null, sortOrder: 2 },
      { id: 'snacks', name: '小吃', parentId: null, sortOrder: 3 },
      { id: 'orphan', name: 'Orphan', parentId: 'missing-parent', sortOrder: 4 },
    ],
    products: ['drinks', 'child', 'iced', 'orphan', 'missing-category', null].map((categoryId, index) => ({
      ...base.products[0], id: `p${index}`, name: `Product ${index}`, categoryId, isRecommended: index === 1,
    })),
  }
  const original = JSON.stringify(data)
  const groups = groupElectronicMenu(data, 'en')
  assert.deepEqual(groups.map((group) => [group.id, group.title, group.items.map((item) => item.id)]), [
    ['iced', 'Iced Coffee', ['p2']], ['drinks', 'Drinks', ['p0', 'p1']], ['__other', 'Others', ['p3', 'p4', 'p5']],
  ])
  assert.equal(JSON.stringify(data), original, 'Grouping must not mutate the input snapshot')
  assert.deepEqual(groupElectronicMenu({ ...data, categories: [] }, 'km')[0].items, data.products)
  assert.equal(groupElectronicMenu({ ...data, categories: [] }, 'km')[0].title, 'ទំនិញទាំងអស់')
  assert.equal(shouldShowRecommendationBadge(groups[1].items[0]), false)
  assert.equal(shouldShowRecommendationBadge(groups[1].items[1]), true)
})

test('three-language display falls back exactly to Chinese and original catalog values', async () => {
  const data = await displayData('STORE-A', fixture().db)
  assert.ok(data)
  const p = data.products[0]
  assert.deepEqual(['zh', 'en', 'km'].map((lang) => menuProductName(p, lang as MenuLang)), ['中文名称', 'English name', 'ឈ្មោះ'])
  assert.equal(menuProductName({ ...p, nameEn: '' }, 'en'), '中文名称')
  assert.equal(menuProductName({ ...p, nameKm: null, nameZh: null }, 'km'), 'Alpha')
  assert.equal(menuProductName({ ...p, nameZh: null }, 'zh'), 'Alpha')
  assert.equal(menuProductName({ ...p, nameEn: ' ' }, 'en'), ' ')
  assert.equal(menuProductDescription(p, 'km'), 'ការពិពណ៌នា')
  assert.equal(menuProductDescription({ ...p, descEn: null }, 'en'), '中文描述')
  assert.equal(menuProductDescription({ ...p, descKm: null, descZh: null }, 'km'), null)
  assert.equal(menuCategoryLabel(' 饮料 ', 'en'), 'Drinks')
  assert.equal(menuCategoryLabel('Custom category ', 'km'), 'Custom category ')
})

test('GET rejects ambiguous selectors and malformed codes before any query, with no-store errors', async () => {
  const f = fixture()
  const invalidQueries = ['', '?code=', '?code=A&code=B', '?code=A&code=A', '?code=STORE-A&storeId=private-store-b', '?code=STORE-A&tenantId=tenant-b', '?code=STORE-A&storeCode=STORE-B', '?code=STORE-A&tgId=1', '?code=STORE-A&token=secret', '?code=STORE-A&lang=en', '?code=STORE-A&unknown=1', '?code=%20STORE-A', '?code=STORE-A%20', '?code=STORE-A%0A', '?code=%2FSTORE-A', '?code=%FF', `?code=${'A'.repeat(65)}`]
  await withPrismaMock(f.db, async () => {
    for (const query of invalidQueries) {
      const response = await menuRoute.GET(request(query))
      assert.equal(response.status, 400, query)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await response.json(), { error: 'INVALID_REQUEST' })
    }
  })
  assert.equal(f.calls.length, 0)
})

test('anonymous repeat GET refreshes data without writes or identity-based selection', async () => {
  const f = fixture()
  await withPrismaMock(f.db, async () => {
    const spoofedIdentity = { authorization: 'Bearer other-tenant', cookie: 'auth-session=other-store', 'x-tenant-id': 'tenant-b', 'x-store-id': 'private-store-b', 'x-role': 'OWNER' }
    const first = await menuRoute.GET(request('?code=STORE-A', spoofedIdentity))
    assert.equal(first.status, 200)
    assert.equal(first.headers.get('cache-control'), 'no-store')
    const firstData = await first.json()
    assert.equal(firstData.store.code, 'STORE-A')
    assert.deepEqual(firstData.products.map((row: { id: string }) => row.id), ['a-first', 'z-last'])
    f.products.find((row) => row.id === 'a-first')!.sellPrice = decimal(12)
    f.products.find((row) => row.id === 'z-last')!.status = 'DISABLED'
    const second = await menuRoute.GET(request('?code=STORE-A'))
    const updated = await second.json()
    assert.equal(updated.products[0].price, 12)
    assert.deepEqual(updated.products.map((row: { id: string }) => row.id), ['a-first'])
    f.stores[0].status = 'DISABLED'
    const disabled = await menuRoute.GET(request('?code=STORE-A'))
    assert.equal(disabled.status, 404)
    assert.deepEqual(await disabled.json(), { error: 'STORE_NOT_FOUND' })
    const unknown = await menuRoute.GET(request('?code=UNKNOWN'))
    assert.equal(unknown.status, 404)
    assert.equal(unknown.headers.get('cache-control'), 'no-store')
  })
  assert.deepEqual(f.calls.map((call) => call.model), ['store', 'product', 'category', 'store', 'product', 'category', 'store', 'store'])
  assert.deepEqual(Object.keys(menuRoute), ['GET'], 'Only GET is implemented; Next handles unsupported methods')
})

test('database failures produce generic retryable errors without leaking internal details', async () => {
  for (const failingModel of ['store', 'product', 'productCategory'] as const) {
    const f = fixture()
    const fail = async () => { throw new Error('INTERNAL_DATABASE_URL tenant-secret raw SQL') }
    if (failingModel === 'store') f.db.store.findUnique = fail
    else f.db[failingModel].findMany = fail
    await withPrismaMock(f.db, async () => {
      const response = await menuRoute.GET(request('?code=STORE-A'))
      assert.equal(response.status, 503)
      assert.equal(response.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await response.json(), { error: 'MENU_UNAVAILABLE' })
    })
  }
})
