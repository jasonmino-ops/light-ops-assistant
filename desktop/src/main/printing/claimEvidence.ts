import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { ExecutionBatchProjection } from './controlPlaneClient'

const KINDS = ['RECEIVE_ATTEMPT', 'RECEIVE_UNCONFIRMED', 'RECEIVE_EMPTY', 'CLAIM_IDENTIFIED',
  'NOT_HANDED_TO_EXECUTION', 'EXECUTION_HANDOFF', 'EXECUTION_RESULT', 'EXECUTION_INTERRUPTED'] as const
export type ClaimObservation = {
  kind: typeof KINDS[number]
  attemptId: string
  role: 'FRONT' | 'KITCHEN'
  printJobId?: string
  reason?: string
  result?: string
  executionId?: string
  ledgerState?: string
}
type Scope = { tenantId: string; storeId: string; deviceId: string }
export type ClaimEvidenceFact = ClaimObservation & Scope & {
  schemaVersion: 1
  at: string
  batchId: string
  ownerEpoch: number
  leaseId: string
  batchExpiresAt: string
}
const ID = /^[A-Za-z0-9:._-]{1,256}$/
const ATTEMPT = /^[A-Za-z0-9_-]{1,80}$/
const CODE = /^[A-Z0-9_]{1,96}$/
const MAX_ATTEMPT_BYTES = 64 * 1024
const KEYS = new Set(['schemaVersion', 'at', 'tenantId', 'storeId', 'deviceId', 'batchId', 'ownerEpoch',
  'leaseId', 'batchExpiresAt', 'kind', 'attemptId', 'role', 'printJobId', 'reason', 'result', 'executionId', 'ledgerState'])

function valid(fact: ClaimEvidenceFact, scope: Scope): boolean {
  return Boolean(fact && typeof fact === 'object' && !Array.isArray(fact)
    && Object.keys(fact).every(key => KEYS.has(key)) && fact.schemaVersion === 1
    && fact.tenantId === scope.tenantId && fact.storeId === scope.storeId && fact.deviceId === scope.deviceId
    && [fact.tenantId, fact.storeId, fact.deviceId, fact.batchId, fact.leaseId, fact.attemptId].every(v => typeof v === 'string' && ID.test(v))
    && ATTEMPT.test(fact.attemptId)
    && Number.isSafeInteger(fact.ownerEpoch) && fact.ownerEpoch > 0
    && typeof fact.at === 'string' && Number.isFinite(Date.parse(fact.at))
    && typeof fact.batchExpiresAt === 'string' && Number.isFinite(Date.parse(fact.batchExpiresAt))
    && KINDS.includes(fact.kind) && (fact.role === 'FRONT' || fact.role === 'KITCHEN')
    && [fact.printJobId, fact.executionId].every(v => v === undefined || (typeof v === 'string' && ID.test(v)))
    && (fact.ledgerState === undefined || ['NOT_CROSSED', 'CROSSING_UNKNOWN', 'CROSSED', 'FAILED_NOT_CROSSED', 'CANCELLED'].includes(fact.ledgerState))
    && [fact.reason, fact.result].every(v => v === undefined || (typeof v === 'string' && CODE.test(v))))
}

/** Local diagnostic facts only. Never an execution permit, terminal, recovery proof or replay queue. */
export class ClaimEvidence {
  private queue: Promise<void> = Promise.resolve()
  private unavailable = false

  constructor(private readonly root: string, private readonly binding: { storeId: string; deviceId: string }) {}

  private directory(scope: Scope): string {
    const identity = createHash('sha256').update(JSON.stringify([scope.tenantId, scope.storeId, scope.deviceId])).digest('hex')
    return path.join(this.root, 'v3-claim-evidence', identity)
  }

  public file(scope: Scope, attemptId: string): string {
    if (!ATTEMPT.test(attemptId)) throw new Error('CLAIM_EVIDENCE_INVALID_ATTEMPT')
    return path.join(this.directory(scope), `attempt-${attemptId}.jsonl`)
  }

  private async readAttempt(scope: Scope, attemptId: string): Promise<ClaimEvidenceFact[]> {
    if (scope.storeId !== this.binding.storeId || scope.deviceId !== this.binding.deviceId) throw new Error('CLAIM_EVIDENCE_IDENTITY_MISMATCH')
    let text: string
    try {
      const file = this.file(scope, attemptId)
      if ((await fs.stat(file)).size > MAX_ATTEMPT_BYTES) throw new Error('CLAIM_EVIDENCE_CORRUPT')
      text = await fs.readFile(file, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw new Error('CLAIM_EVIDENCE_UNAVAILABLE')
    }
    // Preserve truncated/corrupt evidence. Do not discard a tail, reset, or infer no claim.
    if (!text.endsWith('\n')) throw new Error('CLAIM_EVIDENCE_CORRUPT')
    try {
      return text.slice(0, -1).split('\n').map(line => {
        const fact = JSON.parse(line) as ClaimEvidenceFact
        if (!valid(fact, scope) || fact.attemptId !== attemptId) throw new Error()
        return fact
      })
    } catch { throw new Error('CLAIM_EVIDENCE_CORRUPT') }
  }

  /** Explicit offline diagnostics only; the Runtime never scans historical attempts. */
  public async read(scope: Scope): Promise<ClaimEvidenceFact[]> {
    if (scope.storeId !== this.binding.storeId || scope.deviceId !== this.binding.deviceId) throw new Error('CLAIM_EVIDENCE_IDENTITY_MISMATCH')
    let files: string[]
    try { files = await fs.readdir(this.directory(scope)) } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
      throw new Error('CLAIM_EVIDENCE_UNAVAILABLE')
    }
    const facts: ClaimEvidenceFact[] = []
    for (const file of files.sort()) if (file.startsWith('attempt-') && file.endsWith('.jsonl')) {
      facts.push(...await this.readAttempt(scope, file.slice(8, -6)))
    }
    return facts.sort((a, b) => a.at.localeCompare(b.at))
  }

  private async syncDirectories(scope: Scope): Promise<void> {
    if (process.platform === 'win32') return
    for (const target of [this.directory(scope), path.dirname(this.directory(scope)), this.root]) {
      const handle = await fs.open(target, 'r')
      try { await handle.sync() } finally { await handle.close() }
    }
  }

  public append(batch: ExecutionBatchProjection, observation: ClaimObservation): Promise<void> {
    const operation = this.queue.then(async () => {
      if (this.unavailable) throw new Error('CLAIM_EVIDENCE_UNAVAILABLE')
      const scope = { tenantId: batch.tenantId, storeId: batch.storeId, deviceId: batch.ownerDeviceId }
      const fact: ClaimEvidenceFact = { ...observation, ...scope, schemaVersion: 1, at: new Date().toISOString(),
        batchId: batch.id, ownerEpoch: batch.ownerEpoch, leaseId: batch.leaseId, batchExpiresAt: batch.expiresAt }
      if (!valid(fact, scope) || scope.storeId !== this.binding.storeId || scope.deviceId !== this.binding.deviceId) {
        throw new Error('CLAIM_EVIDENCE_IDENTITY_MISMATCH')
      }
      const file = this.file(scope, observation.attemptId)
      const previous = await this.readAttempt(scope, observation.attemptId)
      const fixed = ['tenantId', 'storeId', 'deviceId', 'batchId', 'ownerEpoch', 'leaseId', 'batchExpiresAt', 'role'] as const
      if (previous.some(old => fixed.some(key => old[key] !== fact[key]))) throw new Error('CLAIM_EVIDENCE_IDENTITY_MISMATCH')
      if (Buffer.byteLength(JSON.stringify(fact)) + 1 + (previous.length ? (await fs.stat(file)).size : 0) > MAX_ATTEMPT_BYTES) {
        throw new Error('CLAIM_EVIDENCE_CAPACITY')
      }
      const directory = path.dirname(file)
      await fs.mkdir(directory, { recursive: true, mode: 0o700 })
      const handle = await fs.open(file, 'a', 0o600)
      try { await handle.writeFile(`${JSON.stringify(fact)}\n`); await handle.sync() } finally { await handle.close() }
      await this.syncDirectories(scope)
    })
    this.queue = operation.catch(() => { this.unavailable = true })
    return operation.catch(() => { throw new Error('CLAIM_EVIDENCE_UNAVAILABLE') })
  }

  /** Only discard a proven empty poll's diagnostic file, never a known/uncertain remote claim. */
  public discardEmpty(batch: ExecutionBatchProjection, attemptId: string, role: 'FRONT' | 'KITCHEN'): Promise<void> {
    const operation = this.queue.then(async () => {
      if (this.unavailable) throw new Error('CLAIM_EVIDENCE_UNAVAILABLE')
      const scope = { tenantId: batch.tenantId, storeId: batch.storeId, deviceId: batch.ownerDeviceId }
      const facts = await this.readAttempt(scope, attemptId)
      if (facts.length !== 2 || facts[0].kind !== 'RECEIVE_ATTEMPT' || facts[1].kind !== 'RECEIVE_EMPTY'
        || facts.some(f => f.printJobId !== undefined || f.executionId !== undefined || f.ledgerState !== undefined
          || f.result !== undefined || f.reason !== undefined || f.role !== role || f.batchId !== batch.id
          || f.ownerEpoch !== batch.ownerEpoch || f.leaseId !== batch.leaseId || f.batchExpiresAt !== batch.expiresAt)) {
        throw new Error('CLAIM_EVIDENCE_NOT_EMPTY')
      }
      await fs.unlink(this.file(scope, attemptId))
      await this.syncDirectories(scope)
    })
    this.queue = operation.catch(() => { this.unavailable = true })
    return operation.catch(() => { throw new Error('CLAIM_EVIDENCE_UNAVAILABLE') })
  }

  public drain(): Promise<void> { return this.queue }
}
