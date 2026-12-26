/**
 * lib/merchant-config.ts
 *
 * 商户支付配置查找工具，供多处 API 路由复用。
 */
import { prisma } from './prisma'
import type { KhqrProviderConfig } from './khqr'

export type MerchantKhqrConfig = KhqrProviderConfig & {
  id: string
  khqrImageUrl: string | null
  updatedAt?: Date
}

/**
 * 按优先级查找门店的 KHQR 支付配置：
 *  1. 当前 storeId 的专属启用配置
 *  2. 租户级默认配置（storeId = null, isDefault = true）
 *  3. 两者都没有 → 返回 null（调用方应拒绝 KHQR 并提示）
 */
export async function findKhqrConfig(
  tenantId: string,
  storeId: string,
): Promise<MerchantKhqrConfig | null> {
  const storeConfig = await prisma.merchantPaymentConfig.findFirst({
    where: { tenantId, storeId, khqrEnabled: true, isActive: true },
  })
  if (storeConfig) return storeConfig

  return prisma.merchantPaymentConfig.findFirst({
    where: { tenantId, storeId: null, khqrEnabled: true, isActive: true, isDefault: true },
  })
}

/** 静态 KHQR 版本号：配置行 id + updatedAt（所有写入均经 Prisma @updatedAt）。 */
export function khqrConfigVersion(config: { id: string; updatedAt?: Date | null }): string | null {
  return config.updatedAt ? `${config.id}:${config.updatedAt.getTime()}` : null
}

/**
 * ES-RESOURCE-EFFICIENCY-01：与 findKhqrConfig 相同的查找条件与优先级，
 * 但只读取 id / updatedAt，不读取内联图片大字段。用于高频轮询判断静态码是否变化。
 */
export async function findKhqrConfigVersion(
  tenantId: string,
  storeId: string,
): Promise<string | null> {
  const select = { id: true, updatedAt: true } as const
  const storeConfig = await prisma.merchantPaymentConfig.findFirst({
    where: { tenantId, storeId, khqrEnabled: true, isActive: true },
    select,
  })
  if (storeConfig) return khqrConfigVersion(storeConfig)

  const tenantConfig = await prisma.merchantPaymentConfig.findFirst({
    where: { tenantId, storeId: null, khqrEnabled: true, isActive: true, isDefault: true },
    select,
  })
  return tenantConfig ? khqrConfigVersion(tenantConfig) : null
}

/**
 * Same-terminal customer display (B+): effective static KHQR version and image,
 * built only on the two helpers above so the lookup order and version format
 * (`${id}:${updatedAt.getTime()}`) stay identical to /api/pos/session/current.
 * With a known version, a match is answered from the lightweight version query
 * without reading the inline image column.
 */
export async function readStaticKhqrDisplay(
  tenantId: string,
  storeId: string,
  knownVersion?: string,
): Promise<{ version: string | null; image: string | null; unchanged: boolean }> {
  if (knownVersion !== undefined) {
    const version = await findKhqrConfigVersion(tenantId, storeId)
    if (version === null) return { version: null, image: null, unchanged: false }
    if (version === knownVersion) return { version, image: null, unchanged: true }
  }
  const config = await findKhqrConfig(tenantId, storeId)
  return { version: config ? khqrConfigVersion(config) : null, image: config?.khqrImageUrl ?? null, unchanged: false }
}
