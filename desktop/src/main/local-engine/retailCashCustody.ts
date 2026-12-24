import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import {
  closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, writeFileSync,
} from 'node:fs'
import { isAbsolute, join, parse, relative, resolve } from 'node:path'
import { cashError, readStoredCashFact, type CashScope } from '../../shared/cashTransaction'

export type RetailCustodyRecord = Readonly<{ sequence: number; body: string; fingerprint: string }>
const nameFormat = /^([0-9]{16})\.cash$/
const maxBytes = 800_000

export class RetailCashCustody {
  private readonly scopeKey: string
  private readonly directory: string
  private readonly volume: number

  constructor(private readonly root: string, private readonly key: Buffer, private readonly scope: CashScope, create = false) {
    if (key.length !== 32 || !lstatSync(root).isDirectory() || realpathSync(root) !== root) {
      throw cashError('M1_CUSTODY_UNAVAILABLE')
    }
    this.volume = lstatSync(root).dev
    this.scopeKey = createHash('sha256').update(JSON.stringify([scope.tenantId, scope.storeId, scope.deviceId])).digest('hex')
    this.directory = join(root, this.scopeKey)
    if (create) mkdirSync(this.directory, { recursive: true, mode: 0o700 })
    this.assertAvailable()
  }

  static fromConfiguredStorage(profile: string, scope: CashScope, create = false): RetailCashCustody | undefined {
    const configuredRoot = process.env.ESHOP_M1_RETAIL_CASH_CUSTODY_ROOT?.trim()
    const keyFile = process.env.ESHOP_M1_RETAIL_CASH_CUSTODY_KEY_FILE?.trim()
    if (!configuredRoot && !keyFile) return
    if (!configuredRoot || !keyFile || !isAbsolute(configuredRoot) || !isAbsolute(keyFile)) {
      throw cashError('M1_CUSTODY_CONFIGURATION_INVALID')
    }
    const root = realpathSync(configuredRoot)
    const local = realpathSync(profile)
    if (lstatSync(root).dev === lstatSync(local).dev ||
        (process.platform === 'win32' && parse(root).root.toLowerCase() === parse(local).root.toLowerCase())) {
      throw cashError('M1_CUSTODY_VOLUME_NOT_INDEPENDENT')
    }
    const keyPath = realpathSync(resolve(keyFile))
    const keyEntry = lstatSync(keyPath)
    const relativeToRoot = relative(root, keyPath)
    if (!keyEntry.isFile() || keyEntry.size > 128 || (!isAbsolute(relativeToRoot) && !relativeToRoot.startsWith('..' + (process.platform === 'win32' ? '\\' : '/')))) {
      throw cashError('M1_CUSTODY_KEY_INVALID')
    }
    const encoded = readFileSync(keyPath, 'utf8').trim()
    const key = Buffer.from(encoded, 'base64url')
    if (key.toString('base64url') !== encoded) throw cashError('M1_CUSTODY_KEY_INVALID')
    return new RetailCashCustody(root, key, scope, create)
  }

  assertAvailable() {
    const root = lstatSync(this.root)
    if (!root.isDirectory() || root.dev !== this.volume || realpathSync(this.root) !== this.root ||
        !lstatSync(this.directory).isDirectory() || realpathSync(this.directory) !== this.directory) {
      throw cashError('M1_CUSTODY_UNAVAILABLE')
    }
  }

  assertNoLaterReceipt(localSequence: number) {
    this.assertAvailable()
    if (existsSync(this.location(localSequence + 1))) throw cashError('M1_CUSTODY_ROLLBACK_DETECTED')
  }

  private aad(sequence: number) {
    return Buffer.from(`ESHOP_M1_CASH_CUSTODY_V1:${this.scopeKey}:${sequence}`)
  }

  private location(sequence: number) {
    if (!Number.isSafeInteger(sequence) || sequence < 1) throw cashError('M1_CUSTODY_SEQUENCE_INVALID')
    return join(this.directory, String(sequence).padStart(16, '0') + '.cash')
  }

  readRecord(sequence: number): RetailCustodyRecord {
    this.assertAvailable()
    const file = this.location(sequence)
    const entry = lstatSync(file)
    if (!entry.isFile() || entry.nlink !== 1 || entry.size <= 28 || entry.size > maxBytes) {
      throw cashError('M1_CUSTODY_CORRUPT')
    }
    const bytes = readFileSync(file)
    const decipher = createDecipheriv('aes-256-gcm', this.key, bytes.subarray(0, 12))
    decipher.setAAD(this.aad(sequence))
    decipher.setAuthTag(bytes.subarray(12, 28))
    const record = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString()) as RetailCustodyRecord
    if (record.sequence !== sequence) throw cashError('M1_CUSTODY_CORRUPT')
    readStoredCashFact(record.body, record.fingerprint, this.scope)
    return record
  }

  assertCurrent(lookup: (sequence: number) => { body: string; fingerprint: string } | undefined,
    trustedNow: number): number {
    this.assertAvailable()
    const entries = readdirSync(this.directory).filter(file => nameFormat.test(file)).sort()
    let expected = 1
    for (const entry of entries) {
      const seq = Number(nameFormat.exec(entry)?.[1])
      const stored = this.readRecord(seq)
      const local = lookup(seq)
      const fact = readStoredCashFact(stored.body, stored.fingerprint, this.scope)
      if (seq !== expected++ || !local || local.body !== stored.body || local.fingerprint !== stored.fingerprint ||
          Date.parse(fact.occurredAt) > trustedNow) {
        throw cashError('M1_CUSTODY_ROLLBACK_DETECTED')
      }
    }
    return expected - 1
  }

  append(record: RetailCustodyRecord): void {
    this.assertAvailable()
    readStoredCashFact(record.body, record.fingerprint, this.scope)
    const file = this.location(record.sequence)
    const nonce = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce)
    cipher.setAAD(this.aad(record.sequence))
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(record)), cipher.final()])
    const packed = Buffer.concat([nonce, cipher.getAuthTag(), ciphertext])
    if (packed.length > maxBytes) throw cashError('M1_CUSTODY_CORRUPT')
    let fd: number
    try {
      fd = openSync(file, 'wx', 0o600)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const stored = this.readRecord(record.sequence)
      if (stored.body !== record.body || stored.fingerprint !== record.fingerprint) {
        throw cashError('M1_CUSTODY_ROLLBACK_DETECTED')
      }
      const existing = openSync(file, 'r+')
      try { fsyncSync(existing) } finally { closeSync(existing) }
      this.flushDirectory()
      return
    }
    // If power fails during publication, an incomplete record holds checkout
    // for reconciliation. It must never be replaced silently.
    try { writeFileSync(fd, packed); fsyncSync(fd) } finally { closeSync(fd) }
    this.flushDirectory()
  }

  private flushDirectory() {
    if (process.platform !== 'win32') {
      const parent = openSync(this.directory, 'r')
      try { fsyncSync(parent) } finally { closeSync(parent) }
    }
  }
}
