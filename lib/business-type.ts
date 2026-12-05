/**
 * lib/business-type.ts — Store.businessType 的统一取值与校验入口
 *
 * 商户类别是门店核心业务配置，由运营后台统一管理（ES-INDUSTRY-GOVERNANCE-001）。
 * 新代码校验或比较类别时引用本文件，不要再手写字面量数组。
 * GENERAL 是合法类别，不是“未分类”。
 */

export const BUSINESS_TYPES = ['FOOD', 'RETAIL', 'SERVICE', 'GENERAL'] as const

export type BusinessType = typeof BUSINESS_TYPES[number]

/** 严格校验：只有四个已定义的取值通过，不做大小写或别名转换。 */
export function isBusinessType(value: unknown): value is BusinessType {
  return typeof value === 'string' && (BUSINESS_TYPES as readonly string[]).includes(value)
}
