export const V3_PRINT_INTENT_TTL_MS = 24 * 60 * 60 * 1000
export { canonicalV3PrintEffectKey, type V3PrintEffectRole } from '../desktop/src/shared/v3PrintEffectKey'

export function v3PrintIntentExpiresAt(createdAt: string): string {
  const timestamp = Date.parse(createdAt)
  if (!Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== createdAt) throw new Error('V3_PRINT_CREATED_AT_INVALID')
  return new Date(timestamp + V3_PRINT_INTENT_TTL_MS).toISOString()
}
