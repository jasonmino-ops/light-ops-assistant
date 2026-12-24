import {
  cashError, prepareCashFact, readStoredCashFact, validateCashIdentity,
  type CashFact, type CashIdentity, type CashReceipt, type CashScope,
} from '../../shared/cashTransaction'

type Row = Record<string, unknown>
type SqliteValue = string | number
type Statement = {
  run(...values: SqliteValue[]): unknown
  get(...values: SqliteValue[]): Row | undefined
  all(...values: SqliteValue[]): Row[]
  iterate(...values: SqliteValue[]): Iterable<Row>
}
export type CashLedgerDatabase = {
  exec(sql: string): void
  prepare(sql: string): Statement
  transaction<T>(action: () => T): { immediate(): T }
}

export type CashWitness = Readonly<{
  scope: CashScope
  ledgerId: string
  acknowledged: CashReceipt | null
  pending: CashReceipt | null
}>

// Use one witness per local database. Writes are serialised by SQLite's
// BEGIN IMMEDIATE. save must atomically replace its record and flush it
// before returning. Platform-specific hard-power-loss guarantees need validation.
export type CashWitnessPort = {
  load(): CashWitness | null
  save(witness: CashWitness): void
}

export type CashLedgerResult =
  | { status: 'COMMITTED' | 'EXISTING'; receipt: CashReceipt }
  | { status: 'NOT_FOUND' | 'CONFLICT' | 'COMMIT_UNKNOWN' | 'RECONCILIATION_REQUIRED' | 'RECONCILED_NO_SALE' }

export type CashReconciliationProof = Readonly<{
  operatorId: string
  reference: string
  occurredAt: string
}>

const tables = ['sale', 'sale_line', 'cash_payment', 'stock_delta', 'sync_outbox', 'print_intent'] as const
const schema = `
  CREATE TABLE ledger_meta(id TEXT PRIMARY KEY, tenant TEXT NOT NULL, store TEXT NOT NULL, device TEXT NOT NULL);
  CREATE TABLE sale(id TEXT PRIMARY KEY, hash TEXT NOT NULL, seq INTEGER NOT NULL UNIQUE, body TEXT NOT NULL,
    receipt_no TEXT NOT NULL UNIQUE);
  CREATE TABLE sale_line(sale_id TEXT NOT NULL REFERENCES sale(id), line INTEGER NOT NULL,
    body TEXT NOT NULL, PRIMARY KEY (sale_id,line));
  CREATE TABLE cash_payment(sale_id TEXT PRIMARY KEY REFERENCES sale(id), amount INTEGER NOT NULL,
    body TEXT NOT NULL);
  CREATE TABLE stock_delta(sale_id TEXT NOT NULL, line INTEGER NOT NULL, product_id TEXT NOT NULL,
    quantity_hundredths INTEGER NOT NULL, PRIMARY KEY (sale_id,line),
    FOREIGN KEY (sale_id,line) REFERENCES sale_line(sale_id,line));
  CREATE TABLE sync_outbox(sale_id TEXT PRIMARY KEY REFERENCES sale(id), hash TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('PENDING','ADMITTED','QUARANTINED')));
  CREATE TABLE print_intent(sale_id TEXT PRIMARY KEY REFERENCES sale(id), receipt_no TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK(role = 'FRONT'), hash TEXT NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('PENDING','HANDED_OFF')));
  CREATE TABLE cash_attempt_disposition(id TEXT PRIMARY KEY, hash TEXT NOT NULL, receipt_no TEXT NOT NULL,
    operator_id TEXT NOT NULL, reference TEXT NOT NULL, occurred_at TEXT NOT NULL);
  PRAGMA user_version=1;
`

function matchesIdentity(a: CashIdentity, b: CashIdentity): boolean {
  return a.transactionId === b.transactionId && a.fingerprint === b.fingerprint
}

function equalReceipt(a: CashReceipt | null, b: CashReceipt | null): boolean {
  if (!a || !b) return a === b
  return matchesIdentity(a, b) && a.sequence === b.sequence && a.receiptNo === b.receiptNo
}

/** Uses the LF-02 atomic row set and durable acknowledgement watermark. */
export class CashTransactionStore {
  private readonly scope: CashScope
  private uncertainAttempt?: CashIdentity

  constructor(
    private readonly db: CashLedgerDatabase,
    private readonly witness: CashWitnessPort,
    scope: CashScope,
    private readonly ledgerId: string,
  ) {
    this.scope = { tenantId: scope.tenantId, storeId: scope.storeId, deviceId: scope.deviceId }
    if (typeof ledgerId !== 'string' || !/^[A-Za-z0-9-]{1,128}$/.test(ledgerId) ||
        Object.values(this.scope).some(part => typeof part !== 'string' || part.trim() === '' || part.length > 160)) {
      throw cashError('CASH_LEDGER_IDENTITY_INVALID')
    }
    this.db.exec('PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;')
    if (this.pragma('journal_mode') !== 'wal' || this.pragma('synchronous') !== 2 || this.pragma('foreign_keys') !== 1) {
      throw cashError('CASH_DURABILITY_UNAVAILABLE')
    }
    this.db.transaction(() => this.open()).immediate()
  }

  private pragma(name: string): unknown {
    return this.db.prepare('PRAGMA ' + name).get()?.[name]
  }

  private open(): void {
    const version = this.pragma('user_version')
    const existing = this.witness.load()
    if (version === 0) {
      if (this.db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get()) throw cashError('CASH_SCHEMA_UNKNOWN')
      if (existing?.acknowledged || existing?.pending) throw cashError('CASH_ACKNOWLEDGED_ROLLBACK')
      if (existing) this.checkWitness(existing)
      else this.witness.save({ scope: this.scope, ledgerId: this.ledgerId, acknowledged: null, pending: null })
      this.db.exec(schema)
      this.db.prepare('INSERT INTO ledger_meta VALUES(?,?,?,?)').run(
        this.ledgerId, this.scope.tenantId, this.scope.storeId, this.scope.deviceId)
    } else if (version !== 1) throw cashError('CASH_SCHEMA_UNSUPPORTED')
    const meta = this.db.prepare('SELECT id,tenant,store,device FROM ledger_meta').all()
    if (meta.length !== 1 || meta[0].id !== this.ledgerId || meta[0].tenant !== this.scope.tenantId ||
        meta[0].store !== this.scope.storeId || meta[0].device !== this.scope.deviceId) {
      throw cashError('CASH_LEDGER_SCOPE_MISMATCH')
    }
    const initial = this.readWitness()
    this.checkAcknowledged(initial)
    if (!initial.pending && !equalReceipt(this.head(), initial.acknowledged)) {
      throw cashError('CASH_COMMIT_AMBIGUOUS')
    }
    if (initial.pending) this.settlePending(initial, initial.pending)
  }

  private checkWitness(w: CashWitness): void {
    if (!w.scope || w.ledgerId !== this.ledgerId || w.scope.tenantId !== this.scope.tenantId ||
        w.scope.storeId !== this.scope.storeId || w.scope.deviceId !== this.scope.deviceId) {
      throw cashError('CASH_WITNESS_SCOPE_MISMATCH')
    }
    for (const entry of [w.acknowledged, w.pending]) {
      if (entry === null) continue
      if (!entry || !Number.isSafeInteger(entry.sequence) || entry.sequence < 1 ||
          typeof entry.receiptNo !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(entry.receiptNo)) {
        throw cashError('CASH_WITNESS_INVALID')
      }
      validateCashIdentity(entry)
    }
    if (w.pending && (w.pending.sequence !== (w.acknowledged?.sequence ?? 0) + 1 ||
        w.pending.transactionId === w.acknowledged?.transactionId || w.pending.receiptNo === w.acknowledged?.receiptNo)) {
      throw cashError('CASH_WITNESS_INVALID')
    }
  }

  private readWitness(): CashWitness {
    const w = this.witness.load()
    if (!w) throw cashError('CASH_WITNESS_MISSING')
    this.checkWitness(w)
    return w
  }

  private head(): CashReceipt | null {
    const row = this.db.prepare('SELECT * FROM sale ORDER BY seq DESC LIMIT 1').get()
    return row ? this.checkedReceipt(row) : null
  }

  private checkAcknowledged(w: CashWitness): void {
    if (!w.acknowledged) return
    const row = this.db.prepare('SELECT * FROM sale WHERE seq=?').get(w.acknowledged.sequence)
    if (!row || !equalReceipt(this.checkedReceipt(row), w.acknowledged)) {
      throw cashError('CASH_ACKNOWLEDGED_ROLLBACK')
    }
  }

  private checkedReceipt(row: Row): CashReceipt {
    if (typeof row.body !== 'string' || typeof row.hash !== 'string' ||
        typeof row.seq !== 'number' || !Number.isSafeInteger(row.seq) || row.seq < 1) {
      throw cashError('CASH_SNAPSHOT_CORRUPT')
    }
    const fingerprint = row.hash
    const fact = readStoredCashFact(row.body, fingerprint, this.scope)
    if (fact.transactionId !== row.id || fact.receiptNo !== row.receipt_no) {
      throw cashError('CASH_SNAPSHOT_CORRUPT')
    }
    const lines = this.db.prepare('SELECT line,body FROM sale_line WHERE sale_id=? ORDER BY line').all(fact.transactionId)
    const stock = this.db.prepare('SELECT line,product_id,quantity_hundredths FROM stock_delta WHERE sale_id=? ORDER BY line').all(fact.transactionId)
    const cash = this.db.prepare('SELECT amount,body FROM cash_payment WHERE sale_id=?').get(fact.transactionId)
    const sync = this.db.prepare('SELECT hash FROM sync_outbox WHERE sale_id=?').get(fact.transactionId)
    const print = this.db.prepare('SELECT hash,receipt_no,role FROM print_intent WHERE sale_id=?').get(fact.transactionId)
    if (lines.length !== fact.lines.length || stock.length !== fact.lines.length ||
        cash?.amount !== fact.totalMinor || cash.body !== JSON.stringify(fact.cash) || sync?.hash !== fingerprint ||
        print?.hash !== fingerprint || print.receipt_no !== fact.receiptNo || print.role !== 'FRONT') {
      throw cashError('CASH_ATOMIC_SET_CORRUPT')
    }
    for (const [index, line] of fact.lines.entries()) {
      if (lines[index].line !== index || lines[index].body !== JSON.stringify(line) || stock[index].line !== index ||
          stock[index].product_id !== line.productId || stock[index].quantity_hundredths !== -line.baseQuantityHundredths) {
        throw cashError('CASH_ATOMIC_SET_CORRUPT')
      }
    }
    return { transactionId: fact.transactionId, fingerprint, sequence: row.seq, receiptNo: fact.receiptNo }
  }

  private verifyLedger(): void {
    if (Object.values(this.db.prepare('PRAGMA integrity_check').get() ?? {})[0] !== 'ok' ||
        this.db.prepare('PRAGMA foreign_key_check').get()) throw cashError('CASH_INTEGRITY_FAILED')
    let saleCount = 0
    let lineCount = 0
    for (const row of this.db.prepare('SELECT * FROM sale ORDER BY seq').iterate()) {
      const receipt = this.checkedReceipt(row)
      if (receipt.sequence !== ++saleCount) throw cashError('CASH_SEQUENCE_CORRUPT')
      lineCount += Number(this.db.prepare('SELECT count(*) n FROM sale_line WHERE sale_id=?').get(receipt.transactionId)?.n)
    }
    for (const table of tables) {
      const expected = table === 'sale_line' || table === 'stock_delta' ? lineCount : saleCount
      if (this.db.prepare('SELECT count(*) n FROM ' + table).get()?.n !== expected) {
        throw cashError('CASH_ORPHAN_ROWS')
      }
    }
  }

  auditIntegrity(): void {
    this.db.transaction(() => {
      this.checkAcknowledged(this.readWitness())
      this.verifyLedger()
    }).immediate()
  }

  private findDisposition(identity: CashIdentity): CashLedgerResult | undefined {
    const row = this.db.prepare('SELECT hash FROM cash_attempt_disposition WHERE id=?').get(identity.transactionId)
    if (row) return { status: row.hash === identity.fingerprint ? 'RECONCILED_NO_SALE' : 'CONFLICT' }
  }

  private status(w: CashWitness, identity: CashIdentity): CashLedgerResult {
    this.checkAcknowledged(w)
    const row = this.db.prepare('SELECT * FROM sale WHERE id=?').get(identity.transactionId)
    if (row && typeof row.seq === 'number' && row.seq <= (w.acknowledged?.sequence ?? 0)) {
      const receipt = this.checkedReceipt(row)
      if (!matchesIdentity(receipt, identity)) return { status: 'CONFLICT' }
      if (this.uncertainAttempt && matchesIdentity(receipt, this.uncertainAttempt)) {
        // Re-establish the final flush when an earlier acknowledgement write returned an error.
        this.witness.save(w)
        this.uncertainAttempt = undefined
      }
      return { status: 'COMMITTED', receipt }
    }
    const disposition = this.findDisposition(identity)
    if (disposition && w.pending?.transactionId !== identity.transactionId) return disposition
    const head = this.head()
    if (w.pending) {
      if (w.pending.transactionId !== identity.transactionId) return { status: 'COMMIT_UNKNOWN' }
      if (!matchesIdentity(w.pending, identity)) return { status: 'CONFLICT' }
      if (!row && equalReceipt(head, w.acknowledged)) return { status: 'RECONCILIATION_REQUIRED' }
      return { status: 'COMMIT_UNKNOWN' }
    }
    if (row || this.uncertainAttempt || !equalReceipt(head, w.acknowledged)) return { status: 'COMMIT_UNKNOWN' }
    return { status: 'NOT_FOUND' }
  }

  getStatus(identity: CashIdentity): CashLedgerResult {
    validateCashIdentity(identity)
    return this.db.transaction(() => this.status(this.readWitness(), identity)).immediate()
  }

  commit(input: CashFact): CashLedgerResult {
    const { body, fingerprint, fact } = prepareCashFact(input, this.scope)
    const identity = { transactionId: fact.transactionId, fingerprint }
    let attempted = false
    try {
      const result = this.db.transaction((): CashLedgerResult | null => {
        const w = this.readWitness()
        this.checkAcknowledged(w)
        if (this.uncertainAttempt || w.pending || !equalReceipt(this.head(), w.acknowledged)) return { status: 'COMMIT_UNKNOWN' }
        const previous = this.db.prepare('SELECT * FROM sale WHERE id=?').get(identity.transactionId)
        if (previous) {
          const receipt = this.checkedReceipt(previous)
          return matchesIdentity(receipt, identity) ? { status: 'EXISTING', receipt } : { status: 'CONFLICT' }
        }
        const disposition = this.findDisposition(identity)
        if (disposition) return disposition
        if (this.db.prepare('SELECT 1 FROM sale WHERE receipt_no=?').get(fact.receiptNo) ||
            this.db.prepare('SELECT 1 FROM cash_attempt_disposition WHERE receipt_no=?').get(fact.receiptNo)) {
          return { status: 'CONFLICT' }
        }
        const sequence = (w.acknowledged?.sequence ?? 0) + 1
        if (!Number.isSafeInteger(sequence)) throw cashError('CASH_SEQUENCE_EXHAUSTED')
        attempted = true
        this.witness.save({ ...w, pending: { ...identity, sequence, receiptNo: fact.receiptNo } })
        this.insertFact(fact, sequence, fingerprint, body)
        return null
      }).immediate()
      if (result) return result
      return this.recoverCommitted(identity)
    } catch (error) {
      if (!attempted) throw error
      this.uncertainAttempt = identity
      return { status: 'COMMIT_UNKNOWN' }
    }
  }

  private insertFact(fact: CashFact, sequence: number, fingerprint: string, body: string): void {
    const id = fact.transactionId
    this.db.prepare('INSERT INTO sale VALUES(?,?,?,?,?)').run(id, fingerprint, sequence, body, fact.receiptNo)
    const insertLine = this.db.prepare('INSERT INTO sale_line VALUES(?,?,?)')
    const insertStock = this.db.prepare('INSERT INTO stock_delta VALUES(?,?,?,?)')
    for (const [index, line] of fact.lines.entries()) {
      insertLine.run(id, index, JSON.stringify(line))
      insertStock.run(id, index, line.productId, -line.baseQuantityHundredths)
    }
    this.db.prepare('INSERT INTO cash_payment VALUES(?,?,?)').run(id, fact.totalMinor, JSON.stringify(fact.cash))
    this.db.prepare("INSERT INTO sync_outbox VALUES(?,?,'PENDING')").run(id, fingerprint)
    this.db.prepare("INSERT INTO print_intent VALUES(?,?,'FRONT',?,'PENDING')").run(id, fact.receiptNo, fingerprint)
  }

  recoverCommitted(identity: CashIdentity): CashLedgerResult {
    validateCashIdentity(identity)
    return this.db.transaction(() => this.settlePending(this.readWitness(), identity)).immediate()
  }

  private settlePending(w: CashWitness, identity: CashIdentity): CashLedgerResult {
    if (!w.pending || !matchesIdentity(w.pending, identity)) return this.status(w, identity)
    this.checkAcknowledged(w)
    const head = this.head()
    const disposition = this.findDisposition(identity)
    if (equalReceipt(head, w.pending) && !disposition) {
      const sync = this.db.prepare('SELECT state FROM sync_outbox WHERE sale_id=?').get(identity.transactionId)
      const print = this.db.prepare('SELECT state FROM print_intent WHERE sale_id=?').get(identity.transactionId)
      if (sync?.state !== 'PENDING' || print?.state !== 'PENDING') throw cashError('CASH_COMMIT_AMBIGUOUS')
      this.witness.save({ ...w, acknowledged: w.pending, pending: null })
      this.uncertainAttempt = undefined
      return { status: 'COMMITTED', receipt: w.pending }
    }
    if (equalReceipt(head, w.acknowledged)) {
      if (this.db.prepare('SELECT 1 FROM sale WHERE id=?').get(identity.transactionId)) throw cashError('CASH_COMMIT_AMBIGUOUS')
      if (!disposition) return { status: 'RECONCILIATION_REQUIRED' }
      if (disposition.status !== 'RECONCILED_NO_SALE') throw cashError('CASH_COMMIT_AMBIGUOUS')
      this.witness.save({ ...w, pending: null })
      this.uncertainAttempt = undefined
      return disposition
    }
    throw cashError('CASH_COMMIT_AMBIGUOUS')
  }

  /** The trusted host calls this only after an authorised operator has reconciled physical cash. */
  reconcileUncommitted(identity: CashIdentity, proof: CashReconciliationProof): CashLedgerResult {
    validateCashIdentity(identity)
    const timestamp = new Date(proof.occurredAt)
    if (!proof.operatorId?.trim() || proof.operatorId.length > 200 || !proof.reference?.trim() ||
        proof.reference.length > 200 || !Number.isFinite(timestamp.getTime()) ||
        timestamp.toISOString() !== proof.occurredAt) throw cashError('CASH_RECONCILIATION_PROOF_INVALID')
    const resolved = this.db.transaction(() => {
      const w = this.readWitness()
      const status = this.status(w, identity)
      if (!w.pending || !matchesIdentity(w.pending, identity) || status.status !== 'RECONCILIATION_REQUIRED') return status
      this.verifyLedger()
      const existing = this.findDisposition(identity)
      if (existing?.status === 'CONFLICT') throw cashError('CASH_COMMIT_AMBIGUOUS')
      if (!existing) {
        this.db.prepare('INSERT INTO cash_attempt_disposition VALUES(?,?,?,?,?,?)').run(identity.transactionId,
          identity.fingerprint, w.pending.receiptNo, proof.operatorId, proof.reference, proof.occurredAt)
      }
      return null
    }).immediate()
    return resolved ?? this.recoverCommitted(identity)
  }
}
