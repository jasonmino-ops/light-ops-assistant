import { createHash } from 'node:crypto'

export type CashScope = Readonly<{ tenantId: string; storeId: string; deviceId: string }>

// Sale amounts use SaleRecord’s two decimal places. Tender amounts use
// the existing cashier quote units (whole riel for KHR, cents for USD).
// Pricing and the tender quote come from the trusted host.
export type CashLine = Readonly<{
  productId: string
  barcode: string
  name: string
  spec: string | null
  unit: 'MAIN' | 'AUX'
  unitName: string
  quantityHundredths: number
  conversionFactor: number
  baseQuantityHundredths: number
  unitPriceMinor: number
  lineTotalMinor: number
}>

export type CashFact = Readonly<CashScope & {
  contractVersion: 1
  transactionId: string
  receiptNo: string
  operatorId: string
  grantId: string
  catalogVersion: string
  ruleVersion: string
  shiftId: string
  occurredAt: string
  currency: string
  lines: readonly CashLine[]
  totalMinor: number
  cash: Readonly<{
    method: 'CASH'
    tenderCurrency: string
    dueTenderMinor: number
    tenderedMinor: number
    changeMinor: number
    settledMinor: number
    exchangeRate: number | null
  }>
}>

export type CashIdentity = Readonly<{ transactionId: string; fingerprint: string }>
export type CashReceipt = Readonly<CashIdentity & { sequence: number; receiptNo: string }>
export type PreparedCashFact = Readonly<{ body: string; fingerprint: string; fact: CashFact }>

const DECIMAL_12_2_MAX = 999_999_999_999
const scopeKeys = ['tenantId', 'storeId', 'deviceId'] as const
const sha256 = /^[a-f0-9]{64}$/
const transactionIdFormat = /^[A-Za-z0-9._:-]{1,128}$/

export function cashError(code: string): Error & { code: string } {
  return Object.assign(new Error(code), { code })
}

export function cashFingerprint(body: string): string {
  return createHash('sha256').update(body).digest('hex')
}

function object(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(value)) ||
      Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) {
    throw cashError('CASH_FACT_SHAPE_INVALID')
  }
  return value as Record<string, unknown>
}

function requiredText(value: unknown, max: number): asserts value is string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max || value.includes('\0')) {
    throw cashError('CASH_FACT_TEXT_INVALID')
  }
}

function units(value: unknown, minimum = 0, maximum = DECIMAL_12_2_MAX): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw cashError('CASH_FACT_AMOUNT_INVALID')
  }
  return value
}

export function validateCashIdentity(identity: CashIdentity): void {
  if (typeof identity.transactionId !== 'string' || !transactionIdFormat.test(identity.transactionId) ||
      typeof identity.fingerprint !== 'string' || !sha256.test(identity.fingerprint)) {
    throw cashError('CASH_IDENTITY_INVALID')
  }
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']'
  if (value !== null && typeof value === 'object') {
    const fields = value as Record<string, unknown>
    return '{' + Object.keys(fields).sort().map(key => JSON.stringify(key) + ':' + canonical(fields[key])).join(',') + '}'
  }
  return JSON.stringify(value)
}

function lineTotal(input: unknown): bigint {
  const line = object(input, ['productId', 'barcode', 'name', 'spec', 'unit', 'unitName',
    'quantityHundredths', 'conversionFactor', 'baseQuantityHundredths', 'unitPriceMinor', 'lineTotalMinor'])
  for (const key of ['productId', 'barcode', 'name', 'unitName']) requiredText(line[key], 300)
  if (line.spec !== null) requiredText(line.spec, 300)
  const quantity = units(line.quantityHundredths, 1)
  const factor = units(line.conversionFactor, 1, 2_147_483_647)
  const base = units(line.baseQuantityHundredths, 1)
  const price = units(line.unitPriceMinor)
  const total = units(line.lineTotalMinor)
  const main = line.unit === 'MAIN' && factor === 1
  const auxiliary = line.unit === 'AUX' && factor >= 2 && quantity % 100 === 0
  if ((!main && !auxiliary) || BigInt(quantity) * BigInt(factor) !== BigInt(base) ||
      (BigInt(quantity) * BigInt(price) + BigInt(50)) / BigInt(100) !== BigInt(total)) {
    throw cashError('CASH_FACT_LINE_MISMATCH')
  }
  return BigInt(total)
}

// Persisted v1 data always uses this v1 contract. Future admission policies
// belong at ingress, above the decoder, and cannot invalidate existing rows.
function encodeV1CashFact(input: unknown, scope: CashScope): PreparedCashFact {
  const fact = object(input, [...scopeKeys, 'contractVersion', 'transactionId', 'receiptNo', 'operatorId',
    'grantId', 'catalogVersion', 'ruleVersion', 'shiftId', 'occurredAt', 'currency', 'lines', 'totalMinor', 'cash'])
  for (const key of scopeKeys) {
    requiredText(scope[key], 160)
    if (fact[key] !== scope[key]) throw cashError('CASH_SCOPE_MISMATCH')
  }
  for (const key of ['operatorId', 'grantId', 'catalogVersion', 'ruleVersion', 'shiftId']) requiredText(fact[key], 200)
  if (fact.contractVersion !== 1 || typeof fact.transactionId !== 'string' || !transactionIdFormat.test(fact.transactionId) ||
      typeof fact.receiptNo !== 'string' || !transactionIdFormat.test(fact.receiptNo)) {
    throw cashError('CASH_IDENTITY_INVALID')
  }
  requiredText(fact.occurredAt, 40)
  const time = new Date(fact.occurredAt)
  if (!Number.isFinite(time.getTime()) || time.toISOString() !== fact.occurredAt) throw cashError('CASH_TIME_INVALID')
  if (typeof fact.currency !== 'string' || !/^[A-Z]{3}$/.test(fact.currency)) throw cashError('CASH_CURRENCY_INVALID')
  if (!Array.isArray(fact.lines) || fact.lines.length === 0 || fact.lines.length > 1000) throw cashError('CASH_FACT_ITEM_LIMIT')
  const total = units(fact.totalMinor)
  const sum = fact.lines.reduce((amount, line) => amount + lineTotal(line), BigInt(0))
  const cash = object(fact.cash, ['method', 'tenderCurrency', 'dueTenderMinor', 'tenderedMinor', 'changeMinor', 'settledMinor', 'exchangeRate'])
  const dueTender = units(cash.dueTenderMinor)
  const tendered = units(cash.tenderedMinor)
  const change = units(cash.changeMinor)
  const settled = units(cash.settledMinor)
  if (cash.method !== 'CASH' || typeof cash.tenderCurrency !== 'string' || !/^[A-Z]{3}$/.test(cash.tenderCurrency) ||
      sum !== BigInt(total) || tendered - change !== dueTender || settled !== total) throw cashError('CASH_FACT_PAYMENT_MISMATCH')
  if (cash.tenderCurrency === fact.currency) {
    if (cash.exchangeRate !== null || dueTender !== total) throw cashError('CASH_FACT_PAYMENT_MISMATCH')
  } else if (fact.currency !== 'USD' || cash.tenderCurrency !== 'KHR' ||
      typeof cash.exchangeRate !== 'number' || !Number.isInteger(cash.exchangeRate) ||
      cash.exchangeRate < 1000 || cash.exchangeRate > 10000 || (total > 0 && dueTender === 0)) {
    throw cashError('CASH_FACT_QUOTE_INVALID')
  }
  const body = canonical(fact)
  if (Buffer.byteLength(body) > 512_000) throw cashError('CASH_FACT_TOO_LARGE')
  return { body, fingerprint: cashFingerprint(body), fact: JSON.parse(body) as CashFact }
}

/** Validates a new immutable fact supplied by the host. Does not grant authority or select prices. */
export function prepareCashFact(input: unknown, scope: CashScope): PreparedCashFact {
  return encodeV1CashFact(input, scope)
}

export function readStoredCashFact(body: string, fingerprint: string, scope: CashScope): CashFact {
  try {
    if (!sha256.test(fingerprint) || cashFingerprint(body) !== fingerprint) throw cashError('CASH_SNAPSHOT_CORRUPT')
    const stored = encodeV1CashFact(JSON.parse(body), scope)
    if (stored.body !== body) throw cashError('CASH_SNAPSHOT_CORRUPT')
    return stored.fact
  } catch {
    throw cashError('CASH_SNAPSHOT_CORRUPT')
  }
}
