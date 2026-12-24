import { createPublicKey, verify } from 'node:crypto'
import type { CashScope } from '../../shared/cashTransaction'

export type RetailFrontPermit = Readonly<CashScope & {
  permitId: string; purpose: 'RETAIL_CASH_FRONT'; ownerEpoch: number; endpointKey: string;
  tokenVersion: number; notBefore: number; notAfter: number;
}>

export const retailFrontDomain = 'eshop-m1-retail-front.v1'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const fields = 'deviceId,endpointKey,notAfter,notBefore,ownerEpoch,permitId,purpose,storeId,tenantId,tokenVersion'

export function verifyRetailFrontPermit(envelope: unknown, scope: CashScope, tokenVersion: number, now: number,
  trustedIssuer = { issuerKeyId: process.env.ESHOP_M1_RETAIL_CASH_ISSUER_KEY_ID?.trim(),
    publicKey: process.env.ESHOP_M1_RETAIL_CASH_PUBLIC_KEY?.trim() },
): RetailFrontPermit | null {
  try {
    if (typeof envelope !== 'string' || envelope.length > 4_096 || !Number.isSafeInteger(now)) return null
    const { issuerKeyId: keyId, publicKey: key } = trustedIssuer
    const [kid, body, signature, ...extra] = envelope.split('.')
    if (!key || !keyId || kid !== keyId || !body || !signature || extra.length) return null
    const identity = createPublicKey(key)
    const packed = Buffer.from(body, 'base64url')
    const signed = Buffer.from(signature, 'base64url')
    if (packed.toString('base64url') !== body || signed.toString('base64url') !== signature ||
      signed.length !== 64 || identity.asymmetricKeyType !== 'ed25519' ||
      !verify(null, Buffer.from(retailFrontDomain + '.' + kid + '.' + body), identity, signed)) return null
    const permit = JSON.parse(packed.toString('utf8')) as RetailFrontPermit
    if (!permit || Object.keys(permit).sort().join(',') !== fields || permit.purpose !== 'RETAIL_CASH_FRONT' ||
      permit.tenantId !== scope.tenantId || permit.storeId !== scope.storeId || permit.deviceId !== scope.deviceId ||
      permit.tokenVersion !== tokenVersion || !uuid.test(permit.permitId) ||
      !Number.isSafeInteger(permit.ownerEpoch) || permit.ownerEpoch < 1 ||
      !Number.isSafeInteger(permit.notBefore) || !Number.isSafeInteger(permit.notAfter) ||
      permit.notBefore > now || permit.notAfter <= now || permit.notAfter - permit.notBefore > 60 * 60_000 ||
      typeof permit.endpointKey !== 'string' || !permit.endpointKey || permit.endpointKey.length > 256) return null
    return Object.freeze(permit)
  } catch { return null }
}
