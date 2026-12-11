import { randomUUID } from 'node:crypto'
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { cashError } from '../../shared/cashTransaction'
import type { CashWitness, CashWitnessPort } from './cashTransactionStore'

const MAX_WITNESS_BYTES = 16_384

/** Private journal metadata for the same exclusive writer that owns the database. */
export class CashWitnessFile implements CashWitnessPort {
  private readonly directory: string
  private readonly path: string

  constructor(directory: string) {
    if (!isAbsolute(directory) || !lstatSync(directory).isDirectory()) throw cashError('CASH_WITNESS_DIRECTORY_INVALID')
    this.directory = realpathSync(directory)
    this.path = join(this.directory, 'cash-witness.json')
  }

  private assertDirectory(): void {
    if (!lstatSync(this.directory).isDirectory() || realpathSync(this.directory) !== this.directory) {
      throw cashError('CASH_WITNESS_DIRECTORY_INVALID')
    }
  }

  load(): CashWitness | null {
    this.assertDirectory()
    try {
      const file = lstatSync(this.path)
      if (!file.isFile() || file.nlink !== 1 || file.size === 0 || file.size > MAX_WITNESS_BYTES) {
        throw cashError('CASH_WITNESS_INVALID')
      }
      const bytes = readFileSync(this.path, 'utf8')
      let value: unknown
      try { value = JSON.parse(bytes) } catch { throw cashError('CASH_WITNESS_INVALID') }
      if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 4 ||
          !['scope', 'ledgerId', 'acknowledged', 'pending'].every(field => Object.hasOwn(value, field))) {
        throw cashError('CASH_WITNESS_INVALID')
      }
      return value as CashWitness
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
      throw error
    }
  }

  save(witness: CashWitness): void {
    this.load()
    const bytes = Buffer.from(JSON.stringify(witness))
    if (bytes.length > MAX_WITNESS_BYTES) throw cashError('CASH_WITNESS_INVALID')
    const temporary = join(this.directory, 'cash-witness.next-' + randomUUID())
    const fd = openSync(temporary, 'wx', 0o600)
    try { writeFileSync(fd, bytes); fsyncSync(fd) }
    finally { closeSync(fd) }

    this.assertDirectory()
    renameSync(temporary, this.path)
    const file = openSync(this.path, 'r+')
    try { fsyncSync(file) }
    finally { closeSync(file) }
    if (process.platform !== 'win32') {
      const parent = openSync(this.directory, 'r')
      try { fsyncSync(parent) }
      finally { closeSync(parent) }
    }
  }
}
