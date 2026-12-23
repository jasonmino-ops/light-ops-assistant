import assert from 'node:assert/strict'
import fs from 'node:fs'

const route = fs.readFileSync('app/api/pos/session/current/route.ts', 'utf8')
const activeStart = route.indexOf('if (row && hasActiveItems)')
const idleStart = route.indexOf('const displayProducts = hasActiveItems ? []')
assert.ok(activeStart > 0 && idleStart > activeStart, 'route should retain distinct active and idle paths')

const preActive = route.slice(0, activeStart)
const activePath = route.slice(activeStart, idleStart)
const remainingPath = route.slice(idleStart)

// 门店静态 KHQR 仍在活跃订单早期返回前解析，并经过现有安全图片地址清洗后作为顶层字段返回。
assert.match(preActive, /storeKhqrImageUrl = cleanDisplayImageUrl\(khqrConfig\?\.khqrImageUrl\)/)
assert.match(preActive, /staticKhqrFields = \{\s*storeKhqrImageUrl,/)
assert.match(remainingPath, /\.\.\.staticKhqrFields,/)

// ES-RESOURCE-EFFICIENCY-01：只有客户端带回且与当前版本一致时才省略大图；不带 khqrV 的旧客户端始终拿到完整字段。
assert.match(preActive, /searchParams\.get\('khqrV'\)/)
assert.match(preActive, /if \(currentKhqrVersion !== undefined && currentKhqrVersion === knownKhqrVersion\) \{\s*staticKhqrFields = \{ storeKhqrVersion: currentKhqrVersion, storeKhqrImageUnchanged: true \}/)
// 版本判断只读轻量列；版本查询已确认无配置时不再重复完整查询。
assert.match(preActive, /const currentKhqrVersion = knownKhqrVersion && !needsStoreImageForSession\s*\? await merchantConfig\.findKhqrConfigVersion/)
assert.match(preActive, /\} else if \(currentKhqrVersion === null\) \{\s*[^\n]*\n\s*staticKhqrFields = \{ storeKhqrImageUrl: null, storeKhqrVersion: null \}/)
// 非活跃 KHQR 会话的原有图片回退需要完整静态码。
assert.match(preActive, /const needsStoreImageForSession = Boolean\(row\s*&& !hasActiveItems\s*&& row\.paymentMethod === 'KHQR'/)

// 活跃现金订单：早期返回不得清空门店静态 KHQR。
assert.match(activePath, /\.\.\.staticKhqrFields,/)
assert.doesNotMatch(activePath, /storeKhqrImageUrl:\s*null/)

// 活跃 KHQR 订单：订单级图片和 payload 仍按原有字段返回，不能与门店静态码混用。
assert.match(activePath, /const sessionKhqrImageUrl = cleanDisplayImageUrl\(row\.khqrImageUrl\)/)
assert.match(activePath, /const khqrImageUrl = row\.paymentMethod === 'KHQR' \? sessionKhqrImageUrl : null/)
assert.match(activePath, /khqrPayload: row\.khqrPayload/)
assert.match(activePath, /khqrImageUrl,/)

// 未配置门店：现有清洗函数仍会将空值映射为 null，而不引入后备订单二维码。
assert.match(fs.readFileSync('lib/customer-display-products.ts', 'utf8'), /function cleanDisplayImageUrl\(raw: string \| null \| undefined\): string \| null \{[\s\S]*if \(!raw\) return null/)
assert.match(remainingPath, /const khqrImageUrl = sessionKhqrImageUrl \?\? \(row\?\.paymentMethod === 'KHQR' \? storeKhqrImageUrl : null\)/)

// M2-0A WP-B：空闲商品与图片清洗为纯抽取，路由不再内联实现，也不得引入第二套 KHQR 查找。
assert.match(route, /import \{ cleanDisplayImageUrl, getIdleDisplayProducts, parseImageUrls \} from '@\/lib\/customer-display-products'/)
assert.match(remainingPath, /const displayProducts = hasActiveItems \? \[\] : await getIdleDisplayProducts\(store\)/)
assert.doesNotMatch(route, /function cleanDisplayImageUrl|idleProductsCache|readStaticKhqrDisplay/)

// 版本查询与完整查询必须使用相同的查找条件与优先级。
const merchantConfig = fs.readFileSync('lib/merchant-config.ts', 'utf8')
const storeWhere = "where: { tenantId, storeId, khqrEnabled: true, isActive: true }"
const tenantWhere = "where: { tenantId, storeId: null, khqrEnabled: true, isActive: true, isDefault: true }"
assert.equal(merchantConfig.split(storeWhere).length - 1, 2, 'store-level lookup must be identical in both helpers')
assert.equal(merchantConfig.split(tenantWhere).length - 1, 2, 'tenant default lookup must be identical in both helpers')
assert.match(merchantConfig, /const select = \{ id: true, updatedAt: true \} as const/)

// P3 已撤回：PosSession 写入保持原样保存客户端回传的 KHQR 图片。
const update = fs.readFileSync('app/api/pos/session/update/route.ts', 'utf8')
assert.doesNotMatch(update, /merchant-config|findKhqrConfig/)
assert.match(update, /const khqrImageUrl = typeof body\.khqrImageUrl === 'string' && body\.khqrImageUrl \? body\.khqrImageUrl\.slice\(0, 300000\) : null/)

// 顾客屏：仅在缓存版本有效期内带 khqrV；版本未变时保留已显示静态码，否则按响应更新。
const display = fs.readFileSync('app/desktop/display/page.tsx', 'utf8')
assert.match(display, /const STATIC_KHQR_FULL_REFRESH_MS = 10 \* 60_000/)
assert.match(display, /body\.storeKhqrImageUnchanged === true && khqrParam && body\.storeKhqrVersion === cachedKhqr\?\.version/)
assert.match(display, /setStoreKhqrImageUrl\(body\.storeKhqrImageUrl \?\? null\)/)
assert.match(display, /setStoreKhqrImageUrl\(null\)\s*staticKhqrCacheRef\.current = null/)

console.log('customer display session/current static KHQR tests passed')
