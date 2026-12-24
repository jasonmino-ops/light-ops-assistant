import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CashTransactionStore,
  type CashLedgerDatabase, type CashWitnessPort,
} from '../src/main/local-engine/cashTransactionStore'
import { CashWitnessFile } from '../src/main/local-engine/cashWitnessFile'
import { prepareCashFact, type CashFact } from '../src/shared/cashTransaction'

const { DatabaseSync: OpenDatabase } = createRequire(join(process.cwd(), 'package.json'))('node:sqlite') as typeof import('node:sqlite')

const scope = { tenantId: 'lab-tenant', storeId: 'lab-store', deviceId: 'lab-device' }
const firstSale: CashFact = {
  ...scope,
  contractVersion: 1,
  transactionId: 'lab-001',
  receiptNo: 'LAB-0001',
  operatorId: 'lab-operator',
  catalogVersion: 'catalog-01',
  ruleVersion: 'cashier-01',
  grantId: 'lab-grant',
  shiftId: 'shift-20261210',
  occurredAt: '2026-12-10T16:59:59.000Z',
  currency: 'USD',
  lines: [
    {
      productId: 'bulk', barcode: '10101', name: 'Bulk', spec: null, unit: 'MAIN', unitName: 'kg',
      quantityHundredths: 150, conversionFactor: 1, baseQuantityHundredths: 150,
      unitPriceMinor: 101, lineTotalMinor: 152,
    },
    {
      productId: 'tea', barcode: '20202', name: 'Tea', spec: null, unit: 'AUX', unitName: 'box',
      quantityHundredths: 100, conversionFactor: 24, baseQuantityHundredths: 2400,
      unitPriceMinor: 500, lineTotalMinor: 500,
    },
  ],
  totalMinor: 652,
  cash: { method: 'CASH', tenderCurrency: 'USD', dueTenderMinor: 652, tenderedMinor: 700, changeMinor: 48, settledMinor: 652, exchangeRate: null },
}
const secondSale = { ...firstSale, transactionId: 'lab-002', receiptNo: 'LAB-0002' }
const identify = (fact: CashFact) => ({ transactionId: fact.transactionId, fingerprint: prepareCashFact(fact, scope).fingerprint })
const roots: string[] = []
const openDatabases = new Set<DatabaseSync>()
afterEach(() => {
  for (const db of openDatabases) db.close()
  openDatabases.clear()
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

function lab() {
  const root = mkdtempSync(join(tmpdir(), 'eshop-m1-cash-'))
  roots.push(root)
  const dbFile = join(root, 'cash.sqlite')
  const persisted = new CashWitnessFile(root)
  let failAcknowledgement = false
  const witness: CashWitnessPort = {
    load: () => persisted.load(),
    save(value) {
      if (failAcknowledgement && value.acknowledged && !value.pending) throw new Error('simulated interrupted acknowledgement')
      persisted.save(value)
    },
  }
  function open(storeScope = scope, ledgerId = 'test-ledger') {
    const db = new OpenDatabase(dbFile)
    openDatabases.add(db)
    db.exec('PRAGMA journal_mode=WAL')
    const port: CashLedgerDatabase = {
      exec: sql => db.exec(sql),
      prepare: sql => db.prepare(sql),
      transaction: action => ({
        immediate() {
          db.exec('BEGIN IMMEDIATE')
          try {
            const value = action()
            db.exec('COMMIT')
            return value
          } catch (error) {
            db.exec('ROLLBACK')
            throw error
          }
        },
      }),
    }
    const store = new CashTransactionStore(port, witness, storeScope, ledgerId)
    return { db, store, close() { db.close(); openDatabases.delete(db) } }
  }
  return { open, root, witness, inhibitAcknowledgement(value: boolean) { failAcknowledgement = value } }
}

describe('M1 CASH fact and LF-02 ledger', () => {
  it('preserves occurrence and shift, both selling units and the existing minor-unit rounding', () => {
    const { body, fact, fingerprint } = prepareCashFact(firstSale, scope)
    expect(fact.occurredAt).toBe(firstSale.occurredAt)
    expect(fact.shiftId).toBe(firstSale.shiftId)
    expect(fact.lines.map(line => [line.lineTotalMinor, line.baseQuantityHundredths])).toEqual([[152, 150], [500, 2400]])
    expect(prepareCashFact(JSON.parse(body), scope).fingerprint).toBe(fingerprint)
    expect(() => prepareCashFact({ ...firstSale, lines: [{ ...firstSale.lines[1], quantityHundredths: 101 }] }, scope))
      .toThrow('CASH_FACT_LINE_MISMATCH')
  })

  it('retains a KHR tender quote and rejects cash totals that do not settle the fact', () => {
    const payment = { ...firstSale.cash, tenderCurrency: 'KHR', dueTenderMinor: 26_732, tenderedMinor: 30_000, changeMinor: 3268, exchangeRate: 4100 }
    expect(prepareCashFact({ ...firstSale, cash: payment }, scope).fact.cash).toEqual(payment)
    expect(() => prepareCashFact({ ...firstSale, cash: { ...payment, settledMinor: 650 } }, scope))
      .toThrow('CASH_FACT_PAYMENT_MISMATCH')
  })

  it('persists sale, cash, stock, sync and print intent once and rejects a changed fact with the same identity', () => {
    const fixture = lab()
    const first = fixture.open()
    const committed = first.store.commit(firstSale)
    expect(committed.status).toBe('COMMITTED')
    expect(first.store.commit(firstSale).status).toBe('EXISTING')
    expect(first.store.commit({ ...firstSale, shiftId: 'other-shift' })).toEqual({ status: 'CONFLICT' })
    expect(first.store.commit({ ...secondSale, receiptNo: firstSale.receiptNo })).toEqual({ status: 'CONFLICT' })
    for (const [table, expected] of [
      ['sale', 1], ['sale_line', 2], ['cash_payment', 1], ['stock_delta', 2], ['sync_outbox', 1], ['print_intent', 1],
    ]) expect(first.db.prepare('SELECT count(*) n FROM ' + table).get()?.n).toBe(expected)
    expect(first.db.prepare('SELECT quantity_hundredths FROM stock_delta ORDER BY line').all().map(row => row.quantity_hundredths))
      .toEqual([-150, -2400])
    first.close()
    const second = fixture.open()
    expect(second.store.getStatus(identify(firstSale))).toEqual(committed)
    expect(second.store.getStatus(identify(secondSale))).toEqual({ status: 'NOT_FOUND' })
  })

  it('restores a committed row set after the last durable acknowledgement was interrupted', () => {
    const fixture = lab()
    const first = fixture.open()
    expect(first.store.commit(firstSale).status).toBe('COMMITTED')
    fixture.inhibitAcknowledgement(true)
    expect(first.store.commit(secondSale)).toEqual({ status: 'COMMIT_UNKNOWN' })
    expect(first.store.getStatus(identify(secondSale))).toEqual({ status: 'COMMIT_UNKNOWN' })
    expect(fixture.witness.load()?.acknowledged?.transactionId).toBe(firstSale.transactionId)
    first.close()
    fixture.inhibitAcknowledgement(false)
    const reopened = fixture.open()
    expect(reopened.store.getStatus(identify(secondSale))).toMatchObject({ status: 'COMMITTED', receipt: { sequence: 2 } })
    expect(reopened.store.commit(secondSale).status).toBe('EXISTING')
    expect(fixture.witness.load()?.pending).toBeNull()
  })

  it.each(['stock_delta', 'sync_outbox', 'print_intent'])('refuses to recover if an associated %s row is missing', table => {
    const fixture = lab()
    const first = fixture.open()
    fixture.inhibitAcknowledgement(true)
    expect(first.store.commit(firstSale)).toEqual({ status: 'COMMIT_UNKNOWN' })
    first.db.exec('DELETE FROM ' + table)
    first.close()
    fixture.inhibitAcknowledgement(false)
    expect(() => fixture.open()).toThrow('CASH_ATOMIC_SET_CORRUPT')
    expect(fixture.witness.load()?.acknowledged).toBeNull()
  })

  it('does not promote a pending commit whose effect was already handed off', () => {
    const fixture = lab()
    const first = fixture.open()
    fixture.inhibitAcknowledgement(true)
    expect(first.store.commit(firstSale)).toEqual({ status: 'COMMIT_UNKNOWN' })
    first.db.exec("UPDATE print_intent SET state='HANDED_OFF'")
    first.close()
    fixture.inhibitAcknowledgement(false)
    expect(() => fixture.open()).toThrow('CASH_COMMIT_AMBIGUOUS')
    expect(fixture.witness.load()?.pending?.transactionId).toBe(firstSale.transactionId)
  })

  it('blocks new writes after failed SQLite commit until an authorised resolution is recorded', () => {
    const fixture = lab()
    const first = fixture.open()
    first.db.exec("CREATE TEMP TRIGGER fail_cash_insert BEFORE INSERT ON cash_payment BEGIN SELECT RAISE(ABORT,'lab failure'); END")
    expect(first.store.commit(firstSale)).toEqual({ status: 'COMMIT_UNKNOWN' })
    for (const table of ['sale', 'sale_line', 'cash_payment', 'stock_delta', 'sync_outbox', 'print_intent']) {
      expect(first.db.prepare('SELECT count(*) n FROM ' + table).get()?.n).toBe(0)
    }
    first.close()
    const reopened = fixture.open()
    expect(reopened.store.recoverCommitted(identify(firstSale))).toEqual({ status: 'RECONCILIATION_REQUIRED' })
    expect(reopened.store.commit(secondSale)).toEqual({ status: 'COMMIT_UNKNOWN' })
    expect(reopened.store.reconcileUncommitted(identify(firstSale), {
      operatorId: 'operator', reference: 'cash-checked', occurredAt: '2026-12-11T00:00:00.000Z',
    })).toEqual({ status: 'RECONCILED_NO_SALE' })
    expect(reopened.db.prepare('SELECT operator_id,reference FROM cash_attempt_disposition').get())
      .toEqual({ operator_id: 'operator', reference: 'cash-checked' })
    expect(reopened.store.commit(firstSale)).toEqual({ status: 'RECONCILED_NO_SALE' })
    expect(reopened.store.commit(secondSale)).toMatchObject({ status: 'COMMITTED', receipt: { sequence: 1 } })
  })

  it('preserves acknowledged readbacks and never deadlocks another writer on lock acquisition failure', () => {
    const fixture = lab()
    const first = fixture.open()
    const competing = fixture.open()
    expect(first.store.commit(firstSale).status).toBe('COMMITTED')
    first.db.exec('BEGIN IMMEDIATE')
    try {
      expect(() => competing.store.commit(secondSale)).toThrow(/locked/)
      expect(fixture.witness.load()?.pending).toBeNull()
    } finally { first.db.exec('ROLLBACK') }
    fixture.inhibitAcknowledgement(true)
    expect(competing.store.commit(secondSale)).toEqual({ status: 'COMMIT_UNKNOWN' })
    expect(first.store.getStatus(identify(firstSale))).toMatchObject({ status: 'COMMITTED', receipt: { sequence: 1 } })
  })

  it('retains immutable delivery provenance when later stages update queue state', () => {
    const fixture = lab()
    const first = fixture.open()
    expect(first.store.commit(firstSale).status).toBe('COMMITTED')
    first.db.exec("UPDATE sync_outbox SET state='ADMITTED'; UPDATE print_intent SET state='HANDED_OFF'")
    first.close()
    const reopened = fixture.open()
    expect(reopened.store.getStatus(identify(firstSale)).status).toBe('COMMITTED')
    expect(() => reopened.store.auditIntegrity()).not.toThrow()
  })

  it('fails closed rather than replacing malformed witness metadata for an existing ledger', () => {
    const fixture = lab()
    const first = fixture.open()
    expect(first.store.commit(firstSale).status).toBe('COMMITTED')
    first.close()
    const witness = join(fixture.root, 'cash-witness.json')
    writeFileSync(witness, '{"incomplete":')
    expect(() => fixture.open()).toThrow()
    expect(() => fixture.witness.save({ scope, ledgerId: 'test-ledger', acknowledged: null, pending: null })).toThrow()
  })

  it('rejects another store scope and an acknowledged head missing from disk', () => {
    const fixture = lab()
    const first = fixture.open()
    expect(() => first.store.commit({ ...firstSale, deviceId: 'another-device' })).toThrow('CASH_SCOPE_MISMATCH')
    expect(first.store.commit(firstSale).status).toBe('COMMITTED')
    first.close()
    expect(() => fixture.open({ ...scope, storeId: 'other-store' })).toThrow('CASH_LEDGER_SCOPE_MISMATCH')
    const reopened = fixture.open()
    reopened.db.exec('PRAGMA foreign_keys=OFF; DELETE FROM sale')
    reopened.close()
    expect(() => fixture.open()).toThrow('CASH_ACKNOWLEDGED_ROLLBACK')
  })
})
