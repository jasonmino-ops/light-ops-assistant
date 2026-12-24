import { createHash, verify, type KeyObject } from 'node:crypto'
import { cashError, prepareCashFact, type CashScope, type PreparedCashFact } from '../../shared/cashTransaction'

const MAX_ISOLATED_GRANT_MS = 7 * 24 * 60 * 60 * 1000
const HASH = /^[a-f0-9]{64}$/
const KEY_ID = /^[A-Za-z0-9_-]{1,64}$/
const SIGNED_HEADER = 'eshop-m1-retail-cash.v1'
const keys = [
  'v', 'purpose', 'id', 'tenantId', 'storeId', 'deviceId', 'tokenVersion', 'operatorId', 'shiftId',
  'notBefore', 'notAfter', 'catalogVersion', 'catalogDigest', 'ruleVersion', 'policyGeneration',
] as const

export type RetailCashGrant = Readonly<CashScope & {
  v: 1
  purpose: 'RETAIL_CASH'
  id: string
  tokenVersion: number
  operatorId: string
  shiftId: string
  notBefore: number
  notAfter: number
  catalogVersion: string
  catalogDigest: string
  ruleVersion: string
  policyGeneration: number
}>

export type RetailCashHostState = Readonly<CashScope & {
  operatorId: string
  tokenVersion: number
  policyGeneration: number
  confirmedRevoked: boolean
  trustedNow: number | null
  trustedClockFloor: number
  grantNotBeforeFloor: number
}>

export type RetailCashCatalogRow = Readonly<{
  id: string
  name: string
  spec: string | null
  mainBarcode: string
  mainUnitName: string
  mainUnitPriceMinor: number
  auxiliary: null | {
    barcode: string
    unitName: string
    unitPriceMinor: number
    conversionFactor: number
  }
}>

export type RetailCashCatalog = Readonly<{
  tenantId: string
  storeId: string
  version: string
  currency: 'USD'
  khrExchangeRate: number
  rows: readonly RetailCashCatalogRow[]
}>

function text(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200 && value.trim() === value
}

function positiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

function nonnegativeMoney(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= 999_999_999_999
}

function bytes(value: string, maxEncodedLength: number): Buffer {
  if (!value || value.length > maxEncodedLength || !/^[A-Za-z0-9_-]+$/.test(value)) throw cashError('M1_CASH_GRANT_INVALID')
  const decoded = Buffer.from(value, 'base64url')
  if (decoded.toString('base64url') !== value) throw cashError('M1_CASH_GRANT_INVALID')
  return decoded
}

function claimSet(input: unknown): RetailCashGrant {
  if (input === null || Array.isArray(input) || typeof input !== 'object') throw cashError('M1_CASH_GRANT_INVALID')
  const claims = input as Record<string, unknown>
  if (Object.keys(claims).length !== keys.length || !keys.every(key => Object.hasOwn(claims, key)) ||
    claims.v !== 1 || claims.purpose !== 'RETAIL_CASH' ||
    !['id', 'tenantId', 'storeId', 'deviceId', 'operatorId', 'shiftId', 'catalogVersion', 'ruleVersion'].every(key => text(claims[key])) ||
    typeof claims.catalogDigest !== 'string' || !HASH.test(claims.catalogDigest) ||
    !positiveInt(claims.tokenVersion) || !positiveInt(claims.policyGeneration) ||
    !positiveInt(claims.notBefore) || !positiveInt(claims.notAfter) ||
    claims.notAfter <= claims.notBefore || claims.notAfter - claims.notBefore > MAX_ISOLATED_GRANT_MS) {
    throw cashError('M1_CASH_GRANT_INVALID')
  }
  return Object.freeze(claims as RetailCashGrant)
}

export function verifyRetailCashGrant(
  envelope: string,
  trust: ReadonlyMap<string, KeyObject>,
  host: RetailCashHostState,
): RetailCashGrant {
  if (typeof envelope !== 'string' || envelope.length > 8192) throw cashError('M1_CASH_GRANT_INVALID')
  const [kid, payload, signature, ...extra] = envelope.split('.')
  const publicKey = KEY_ID.test(kid) ? trust.get(kid) : undefined
  if (!publicKey || publicKey.type !== 'public' || publicKey.asymmetricKeyType !== 'ed25519' ||
    extra.length || !payload || !signature) throw cashError('M1_CASH_GRANT_INVALID')
  const decoded = bytes(payload, 7900)
  const signed = bytes(signature, 86)
  if (signed.length !== 64 ||
    !verify(null, Buffer.from(`${SIGNED_HEADER}.${kid}.${payload}`, 'ascii'), publicKey, signed)) {
    throw cashError('M1_CASH_GRANT_INVALID')
  }

  let value: unknown
  try { value = JSON.parse(decoded.toString('utf8')) } catch { throw cashError('M1_CASH_GRANT_INVALID') }
  const claims = claimSet(value)
  if (host.confirmedRevoked || !positiveInt(host.trustedNow) || !positiveInt(host.trustedClockFloor) || !positiveInt(host.grantNotBeforeFloor) ||
    host.trustedNow < host.trustedClockFloor || host.trustedNow < claims.notBefore || host.trustedNow >= claims.notAfter ||
    claims.notBefore < host.grantNotBeforeFloor || claims.policyGeneration !== host.policyGeneration ||
    claims.tenantId !== host.tenantId || claims.storeId !== host.storeId || claims.deviceId !== host.deviceId ||
    claims.operatorId !== host.operatorId || claims.tokenVersion !== host.tokenVersion) {
    throw cashError('M1_CASH_GRANT_NOT_AUTHORIZED')
  }
  return claims
}

export function retailKhrDue(usdMinor: number, rate: number) {
  if (!nonnegativeMoney(usdMinor) || !Number.isSafeInteger(rate) || rate < 1000 || rate > 10000) {
    throw cashError('M1_CASH_CURRENCY_QUOTE')
  }
  return Number((BigInt(usdMinor) * BigInt(rate) + BigInt(50)) / BigInt(100))
}

export function retailCashCatalogDigest(catalog: RetailCashCatalog): string {
  if (!text(catalog.tenantId) || !text(catalog.storeId) || !text(catalog.version) || catalog.currency !== 'USD' ||
    !positiveInt(catalog.khrExchangeRate) || !Array.isArray(catalog.rows) || catalog.rows.length === 0 ||
    catalog.rows.length > 100_000) throw cashError('M1_CASH_CATALOG_INVALID')
  const rows = [...catalog.rows].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const rowIds = new Set<string>()
  const barcodes = new Set<string>()
  const canonical = rows.map(({ id, name, spec, mainBarcode, mainUnitName, mainUnitPriceMinor, auxiliary }) => {
    if (!text(id) || !text(name) || (spec !== null && (typeof spec !== 'string' || spec.length > 200)) || !text(mainBarcode) || !text(mainUnitName) ||
      !nonnegativeMoney(mainUnitPriceMinor) || rowIds.has(id) || barcodes.has(mainBarcode)) throw cashError('M1_CASH_CATALOG_INVALID')
    rowIds.add(id)
    barcodes.add(mainBarcode)
    if (auxiliary !== null) {
      if (!text(auxiliary.barcode) || !text(auxiliary.unitName) || !nonnegativeMoney(auxiliary.unitPriceMinor) ||
        !positiveInt(auxiliary.conversionFactor) || auxiliary.conversionFactor < 2 ||
        barcodes.has(auxiliary.barcode)) throw cashError('M1_CASH_CATALOG_INVALID')
      barcodes.add(auxiliary.barcode)
    }
    return [
      id, name, spec, mainBarcode, mainUnitName, mainUnitPriceMinor,
      auxiliary && [auxiliary.barcode, auxiliary.unitName, auxiliary.unitPriceMinor, auxiliary.conversionFactor],
    ]
  })
  return createHash('sha256').update(JSON.stringify([
    1, catalog.tenantId, catalog.storeId, catalog.version, catalog.currency, catalog.khrExchangeRate, canonical,
  ])).digest('hex')
}

/** Verify and snapshot one generation so a checkout does not re-hash the catalog. */
export function bindVerifiedRetailCashCatalog(
  catalog: RetailCashCatalog,
  grant: RetailCashGrant,
): (fact: unknown, trustedCutoff: number) => PreparedCashFact {
  if (catalog.tenantId !== grant.tenantId || catalog.storeId !== grant.storeId ||
    catalog.version !== grant.catalogVersion || retailCashCatalogDigest(catalog) !== grant.catalogDigest) {
    throw cashError('M1_CASH_CATALOG_MISMATCH')
  }
  const currency = catalog.currency
  const khrExchangeRate = catalog.khrExchangeRate
  const products = new Map(catalog.rows.map(row => [row.id, {
    ...row,
    auxiliary: row.auxiliary === null ? null : { ...row.auxiliary },
  }]))
  const scope = { tenantId: grant.tenantId, storeId: grant.storeId, deviceId: grant.deviceId }
  const authorizeTime = { notBefore: grant.notBefore, notAfter: grant.notAfter }
  const authority = { id: grant.id, operatorId: grant.operatorId, shiftId: grant.shiftId, catalogVersion: grant.catalogVersion, ruleVersion: grant.ruleVersion }
  return (fact, trustedCutoff) => {
    const verified = prepareCashFact(fact, scope)
    const receipt = verified.fact
    const occurred = Date.parse(receipt.occurredAt)
    if (!positiveInt(trustedCutoff) || occurred > trustedCutoff ||
      receipt.operatorId !== authority.operatorId || receipt.shiftId !== authority.shiftId || receipt.grantId !== authority.id ||
      receipt.catalogVersion !== authority.catalogVersion || receipt.ruleVersion !== authority.ruleVersion ||
      occurred < authorizeTime.notBefore || occurred >= authorizeTime.notAfter || receipt.currency !== currency ||
      (receipt.cash.tenderCurrency === 'KHR' && (receipt.cash.exchangeRate !== khrExchangeRate ||
        receipt.cash.dueTenderMinor !== retailKhrDue(receipt.totalMinor, khrExchangeRate)))) {
      throw cashError('M1_CASH_FACT_GRANT_MISMATCH')
    }
    for (const line of receipt.lines) {
      const product = products.get(line.productId)
      if (!product || product.name !== line.name || product.spec !== line.spec) throw cashError('M1_CASH_LINE_MISMATCH')
      const unit = line.unit === 'AUX' ? product.auxiliary : {
        barcode: product.mainBarcode, unitName: product.mainUnitName,
        unitPriceMinor: product.mainUnitPriceMinor, conversionFactor: 1,
      }
      if (unit === null || unit.barcode !== line.barcode || unit.unitName !== line.unitName ||
        unit.unitPriceMinor !== line.unitPriceMinor || unit.conversionFactor !== line.conversionFactor) {
        throw cashError('M1_CASH_LINE_MISMATCH')
      }
    }
    return verified
  }
}
