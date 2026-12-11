import { randomBytes } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { RetailCashCustody } from '../src/main/local-engine/retailCashCustody'
import { prepareCashFact } from '../src/shared/cashTransaction'

const scope = { tenantId: 'test-tenant', storeId: 'test-store', deviceId: 'test-device' }
const occurredAt = '2026-12-10T16:59:59.000Z'
const now = Date.parse(occurredAt)
const key = randomBytes(32)
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function factRecord(sequence: number, tenderedMinor = 700) {
  const { body, fingerprint } = prepareCashFact({
    ...scope, contractVersion: 1, transactionId: 'test-sale-' + sequence, receiptNo: 'test-slip-' + sequence,
    operatorId: 'test-operator', catalogVersion: 'catalog', ruleVersion: 'rule', grantId: 'grant', shiftId: 'shift',
    occurredAt, currency: 'USD', totalMinor: 652,
    lines: [{ productId: 'test-product', barcode: 'test-barcode', name: 'test item', spec: null, unit: 'MAIN', unitName: 'piece',
      quantityHundredths: 100, conversionFactor: 1, baseQuantityHundredths: 100, unitPriceMinor: 652, lineTotalMinor: 652 }],
    cash: { method: 'CASH', tenderCurrency: 'USD', dueTenderMinor: 652, tenderedMinor,
      changeMinor: tenderedMinor - 652, settledMinor: 652, exchangeRate: null },
  }, scope)
  return { sequence, body, fingerprint }
}

function archive() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'eshop-m1-custody-'))
  roots.push(root)
  return { root, custody: new RetailCashCustody(root, key, scope, true) }
}

it('holds checkout when an entire local snapshot lacks a backed-up cash fact; preserves its exact export bytes', () => {
  const { root, custody } = archive()
  const first = factRecord(1)
  const second = factRecord(2)
  custody.append(first)
  custody.append(second)
  custody.append(second)
  const reloaded = new RetailCashCustody(root, key, scope)
  expect(reloaded.assertCurrent(sequence => sequence === 1 ? first : second, now)).toBe(2)
  expect(() => reloaded.assertCurrent(sequence => sequence === 1 ? first : undefined, now))
    .toThrow('M1_CUSTODY_ROLLBACK_DETECTED')
  expect(() => reloaded.assertCurrent(sequence => sequence === 1 ? first : factRecord(2, 800), now))
    .toThrow('M1_CUSTODY_ROLLBACK_DETECTED')
  expect(() => reloaded.assertCurrent(sequence => sequence === 1 ? first : second, now - 1))
    .toThrow('M1_CUSTODY_ROLLBACK_DETECTED')
  expect(() => reloaded.assertNoLaterReceipt(1)).toThrow('M1_CUSTODY_ROLLBACK_DETECTED')
  expect(() => reloaded.assertNoLaterReceipt(2)).not.toThrow()
  expect(reloaded.readRecord(2)).toEqual(second)
  expect(() => custody.append(factRecord(2, 800))).toThrow('M1_CUSTODY_ROLLBACK_DETECTED')
})

it('fails closed on missing earlier sequence, media removal, incomplete records, or the wrong decryption key', () => {
  const { root, custody } = archive()
  const second = factRecord(2)
  custody.append(second)
  expect(() => custody.assertCurrent(() => second, now)).toThrow('M1_CUSTODY_ROLLBACK_DETECTED')
  expect(() => new RetailCashCustody(root, randomBytes(32), scope).readRecord(2)).toThrow()
  expect(() => new RetailCashCustody(root, key, { ...scope, storeId: 'another-store' })).toThrow()
  const path = join(root, readdirSync(root)[0], '0000000000000002.cash')
  const encrypted = readFileSync(path)
  expect(encrypted.includes(Buffer.from('test-product'))).toBe(false)
  writeFileSync(path, encrypted.subarray(0, 12))
  expect(() => custody.append(second)).toThrow('M1_CUSTODY_CORRUPT')
  rmSync(root, { recursive: true })
  expect(() => custody.assertAvailable()).toThrow()
})
