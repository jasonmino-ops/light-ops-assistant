import { createHash } from 'node:crypto'
import {
  closeSync, copyFileSync, existsSync, fsyncSync, lstatSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'

const require = createRequire(import.meta.url)
const usage = 'usage: export-m1-cash-custody <archive-root> <key-file> <tenant> <store> <device> <sequence> <new-output>\n' +
  '       export-m1-cash-custody --ledger-copy <sealed-ledger-directory> <tenant> <store> <device> <sequence> <new-output>'

function readSealedLedger(source, scope, sequence) {
  // Support must secure the old device, then provide a consistent, stopped-device copy including its WAL.
  const { DatabaseSync } = require('node:sqlite')
  const { CashTransactionStore } = require('../dist/main/local-engine/cashTransactionStore.js')
  const { CashWitnessFile } = require('../dist/main/local-engine/cashWitnessFile.js')
  const scratch = mkdtempSync(join(tmpdir(), 'eshop-m1-recovery-'))
  try {
    for (const name of ['cash.sqlite', 'cash.sqlite-wal', 'cash-witness.json']) {
      const path = join(source, name)
      if (name === 'cash.sqlite-wal' && !existsSync(path)) continue
      if (!lstatSync(path).isFile()) throw new Error('Invalid sealed ledger input')
      copyFileSync(path, join(scratch, name))
    }
    const db = new DatabaseSync(join(scratch, 'cash.sqlite'))
    try {
      const ledgerId = createHash('sha256').update(JSON.stringify(scope)).digest('hex')
      if (db.prepare('PRAGMA user_version').get().user_version !== 1) throw new Error('Unsupported ledger')
      const port = {
        exec: sql => db.exec(sql),
        prepare: sql => db.prepare(sql),
        transaction: action => ({
          immediate() {
            db.exec('BEGIN IMMEDIATE')
            try {
              const result = action()
              db.exec('COMMIT')
              return result
            } catch (error) {
              db.exec('ROLLBACK')
              throw error
            }
          },
        }),
      }
      const ledger = new CashTransactionStore(port, new CashWitnessFile(scratch), scope, ledgerId)
      ledger.auditIntegrity()
      const fact = db.prepare('SELECT id, body, hash FROM sale WHERE seq=?').get(sequence)
      if (!fact || ledger.getStatus({ transactionId: fact.id, fingerprint: fact.hash }).status !== 'COMMITTED') {
        throw new Error('Unverified ledger record')
      }
      return { body: fact.body, fingerprint: fact.hash }
    } finally { db.close() }
  } finally { rmSync(scratch, { recursive: true, force: true }) }
}

try {
  const [sourceOrMode, keyOrCopy, tenantId, storeId, deviceId, sequence, output, ...extra] = process.argv.slice(2)
  const fromLedger = sourceOrMode === '--ledger-copy'
  const inputPaths = fromLedger ? [keyOrCopy, output] : [sourceOrMode, keyOrCopy, output]
  if (extra.length || !inputPaths.every(path => path && isAbsolute(path)) ||
      ![tenantId, storeId, deviceId].every(id => id && /^[A-Za-z0-9_-]{1,160}$/.test(id)) ||
      !/^[1-9][0-9]{0,15}$/.test(sequence ?? '') || !Number.isSafeInteger(Number(sequence))) {
    throw new Error(usage)
  }
  const scope = { tenantId, storeId, deviceId }
  let fact
  if (fromLedger) {
    const source = realpathSync(keyOrCopy)
    const relativeOutput = relative(source, realpathSync(dirname(output)))
    if (relativeOutput === '' || (!isAbsolute(relativeOutput) && relativeOutput !== '..' && !relativeOutput.startsWith('..' + sep))) {
      throw new Error('Output must be outside the sealed evidence directory')
    }
    fact = readSealedLedger(source, scope, Number(sequence))
  } else {
    const { RetailCashCustody } = require('../dist/main/local-engine/retailCashCustody.js')
    const key = Buffer.from(readFileSync(keyOrCopy, 'utf8').trim(), 'base64url')
    const custody = new RetailCashCustody(realpathSync(sourceOrMode), key, scope)
    fact = custody.readRecord(Number(sequence))
  }
  const fd = openSync(output, 'wx', 0o600)
  try {
    writeFileSync(fd, JSON.stringify({ deviceId, body: fact.body, hash: fact.fingerprint }) + '\n')
    fsyncSync(fd)
  } finally { closeSync(fd) }
  console.log('Exported one unapproved cash recovery draft.')
} catch (error) {
  console.error(error.message.startsWith('usage:') ? error.message : 'Export failed. Check source evidence, scope, sequence and output path.')
  process.exitCode = 1
}
