export type V3PrintEffectRole = 'FRONT' | 'KITCHEN'

export function canonicalV3PrintEffectKey(orderNo: string, role: V3PrintEffectRole): string {
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(orderNo)) throw new Error('V3_PRINT_ORDER_ID_INVALID')
  return `cashier-network-v2:${orderNo}:${role}`
}
