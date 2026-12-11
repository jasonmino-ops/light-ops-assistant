import {
  cashError, prepareCashFact, validateCashIdentity,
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

// The private host worker must hold exclusive ownership of the database and
// witness for the store's lifetime. save must atomically replace the witness
// and make it durable before returning.
export type CashWitnessPort = {
  load(): CashWitness | null
  save(witness: CashWitness): void
}

export type CashLedgerResult =
  | { status: 'COMMITTED' | 'EXISTING'; receipt: CashReceipt }
  | { status: 'NOT_FOUND' | 'CONFLICT' | 'COMMIT_UNKNOWN' }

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
  CREATE TABLE sync_outbox(sale_id TEXT PRIMARY KEY REFERENCES sale(id), hash TEXT NOT NULL);
  CREATE TABLE print_intent(sale_id TEXT PRIMARY KEY REFERENCES sale(id), receipt_no TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL CHECK(role = 'FRONT'), hash TEXT NOT NULL);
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
    this.open()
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
      this.db.transaction(() => {
        this.db.exec(schema)
        this.db.prepare('INSERT INTO ledger_meta VALUES(?,?,?,?)').run(
          this.ledgerId, this.scope.tenantId, this.scope.storeId, this.scope.deviceId)
      }).immediate()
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
    if (initial.pending) this.recoverCommitted(initial.pending)
    else this.verifyLedger()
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
    if (typeof row.body !== 'string' || typeof row.seq !== 'number' || !Number.isSafeInteger(row.seq) || row.seq < 1) {
      throw cashError('CASH_SNAPSHOT_CORRUPT')
    }
    const { body, fingerprint, fact } = prepareCashFact(JSON.parse(row.body), this.scope)
    if (body !== row.body || fingerprint !== row.hash || fact.transactionId !== row.id || fact.receiptNo !== row.receipt_no) {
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

  private status(w: CashWitness, identity: CashIdentity): CashLedgerResult {
    this.checkAcknowledged(w)
    if (w.pending || !equalReceipt(this.head(), w.acknowledged)) return { status: 'COMMIT_UNKNOWN' }
    const row = this.db.prepare('SELECT * FROM sale WHERE id=?').get(identity.transactionId)
    if (!row) {
      if (this.uncertainAttempt) return { status: 'COMMIT_UNKNOWN' }
      this.verifyLedger()
      return { status: 'NOT_FOUND' }
    }
    const receipt = this.checkedReceipt(row)
    if (!matchesIdentity(receipt, identity)) return { status: 'CONFLICT' }
    if (this.uncertainAttempt && matchesIdentity(receipt, this.uncertainAttempt)) {
      this.verifyLedger()
      try { this.witness.save(w) }
      catch { return { status: 'COMMIT_UNKNOWN' } }
      this.uncertainAttempt = undefined
    }
    return { status: 'COMMITTED', receipt }
  }

  getStatus(identity: CashIdentity): CashLedgerResult {
    validateCashIdentity(identity)
    return this.status(this.readWitness(), identity)
  }

  commit(input: CashFact): CashLedgerResult {
    const { body, fingerprint, fact } = prepareCashFact(input, this.scope)
    const identity = { transactionId: fact.transactionId, fingerprint }
    const w = this.readWitness()
    this.checkAcknowledged(w)
    if (this.uncertainAttempt || w.pending || !equalReceipt(this.head(), w.acknowledged)) return { status: 'COMMIT_UNKNOWN' }
    const old = this.db.prepare('SELECT * FROM sale WHERE id=?').get(identity.transactionId)
    if (old) {
      const receipt = this.checkedReceipt(old)
      return matchesIdentity(receipt, identity) ? { status: 'EXISTING', receipt } : { status: 'CONFLICT' }
    }
    if (this.db.prepare('SELECT 1 FROM sale WHERE receipt_no=?').get(fact.receiptNo)) return { status: 'CONFLICT' }
    const sequence = (w.acknowledged?.sequence ?? 0) + 1
    if (!Number.isSafeInteger(sequence)) throw cashError('CASH_SEQUENCE_EXHAUSTED')
    const pending = { ...identity, sequence, receiptNo: fact.receiptNo }
    try {
      // Write the independently durable attempt before any business row.
      this.witness.save({ ...w, pending })
      this.db.transaction(() => {
        const id = identity.transactionId
        this.db.prepare('INSERT INTO sale VALUES(?,?,?,?,?)').run(id, fingerprint, sequence, body, fact.receiptNo)
        const insertLine = this.db.prepare('INSERT INTO sale_line VALUES(?,?,?)')
        const insertStock = this.db.prepare('INSERT INTO stock_delta VALUES(?,?,?,?)')
        for (const [index, line] of fact.lines.entries()) {
          insertLine.run(id, index, JSON.stringify(line))
          insertStock.run(id, index, line.productId, -line.baseQuantityHundredths)
        }
        this.db.prepare('INSERT INTO cash_payment VALUES(?,?,?)').run(id, fact.totalMinor, JSON.stringify(fact.cash))
        this.db.prepare('INSERT INTO sync_outbox VALUES(?,?)').run(id, fingerprint)
        this.db.prepare("INSERT INTO print_intent VALUES(?,?,'FRONT',?)").run(id, fact.receiptNo, fingerprint)
      }).immediate()
      this.witness.save({ ...w, acknowledged: pending, pending: null })
    } catch {
      // A storage failure does not establish whether cash or any effect occurred.
      this.uncertainAttempt = identity
      return { status: 'COMMIT_UNKNOWN' }
    }
    return { status: 'COMMITTED', receipt: pending }
  }

  recoverCommitted(identity: CashIdentity): CashLedgerResult {
    validateCashIdentity(identity)
    const w = this.readWitness()
    if (!w.pending) return this.status(w, identity)
    if (!matchesIdentity(w.pending, identity)) {
      return { status: w.pending.transactionId === identity.transactionId ? 'CONFLICT' : 'COMMIT_UNKNOWN' }
    }
    this.checkAcknowledged(w)
    const current = this.head()
    if (!equalReceipt(current, w.pending)) return { status: 'COMMIT_UNKNOWN' }
    // The exact prior acknowledged receipt, pending identity, row set and
    // sequence must all agree. Sequence advancement alone is insufficient.
    this.verifyLedger()
    try { this.witness.save({ ...w, acknowledged: w.pending, pending: null }) }
    catch { return { status: 'COMMIT_UNKNOWN' } }
    this.uncertainAttempt = undefined
    return { status: 'COMMITTED', receipt: w.pending }
  }
}
