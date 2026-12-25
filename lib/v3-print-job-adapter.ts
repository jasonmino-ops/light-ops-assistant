import { createHash } from 'node:crypto'
import { isPrintOriginAfterStart, printStartId, readPrintExecutionStart, type PrintExecutionStart } from './v3-print-execution-start'
import { cleanStartSelector, sealedEffect } from './v3-legacy-seven/clean-start'
import { Prisma, type EshopTrayPrintJob } from '@prisma/client'
import type { V3BatchRecord, V3ControlPlaneDb } from './v3-print-control-plane'
import { parseNetworkRequest, type NetworkRequest } from '../e-shop-tray/src/networkContract'
import { ES_TRAY_QUEUE_NAME, ES_TRAY_RELAY_VERSION } from './es-tray-relay/config'
import { hashPrintRequest, type EshopTrayPrintRequest } from './es-tray-relay/contract'

export const V3_PRINT_JOB_SCHEMA = 3 as const
export type V3PrintSource = 'LOCAL_DESKTOP' | 'CLOUD_H5' | 'CLOUD_THIRD_PARTY' | 'CLOUD_REMOTE_REPRINT'
export type V3PrintRole = 'FRONT' | 'KITCHEN'
export function parseV3PrintRole(value: unknown): V3PrintRole | null {
  return value === 'FRONT' || value === 'KITCHEN' ? value : null
}
type V3IntentBase = {
  schemaVersion: 3; printJobId: string; source: V3PrintSource; role: V3PrintRole
}
export type V3Intent = V3IntentBase & ({ payloadKind: 'RAW_BYTES'; orderNo: string; rendererVersion: string; payloadBase64: string; byteLength: number; payloadHash: string }
  | { payloadKind: 'NETWORK_REQUEST'; rendererVersion: 'network-1'; networkRequest: NetworkRequest; payloadHash: string })

type EnqueueV3PrintIntentOptions = {
  idempotencyConflict?: 'LOOKUP' | 'THROW'
}

type Db = V3ControlPlaneDb & {
  operationLog: Pick<Prisma.TransactionClient['operationLog'], 'findFirst'>
  eshopTrayPrintJob: {
    create(args: any): Promise<EshopTrayPrintJob>
    findUnique(args: any): Promise<EshopTrayPrintJob | null>
    findFirst(args: any): Promise<EshopTrayPrintJob | null>
    findMany(args: any): Promise<EshopTrayPrintJob[]>
    updateMany(args: any): Promise<{ count: number }>
  }
  v3PrintExecutionBatch: V3ControlPlaneDb['v3PrintExecutionBatch'] & { findUnique(args: any): Promise<any> }
}

function persistenceScope(scope: { tenantId: string; storeId: string }) {
  return { tenantId: scope.tenantId, storeId: scope.storeId }
}

function sha(value: string | Uint8Array) { return createHash('sha256').update(value).digest('hex') }
function v3DeliveryClaimToken(printJobId: string, deviceId: string, ownerEpoch: number) {
  return sha(JSON.stringify(['v3-delivery', printJobId, deviceId, ownerEpoch]))
}
function claimProvenance(input: { deviceId: string; ownerEpoch: number; batchId: string }) {
  return `V3_CLAIM:${input.deviceId}:${input.ownerEpoch}:${input.batchId}`
}
function parsedResultCode(value: string | null) {
  const match = /^V3:([^:]+):(\d+):(\d+):(CROSSED|FAILED_NOT_CROSSED|CROSSING_UNKNOWN)$/.exec(value ?? '')
  return match ? { executionId: match[1], ownerEpoch: Number(match[2]), reportVersion: Number(match[3]), outcome: match[4] } : null
}
function isTerminalLocalReconciliation(job: EshopTrayPrintJob, printJobId: string, role: V3PrintRole) {
  if (job.schemaVersion !== 3 || !job.completedAt || job.idempotencyKey !== printJobId || !job.payload ||
    typeof job.payload !== 'object' || Array.isArray(job.payload)) return false
  const payload = job.payload as Record<string, unknown>
  return payload.schemaVersion === 3 && payload.kind === 'LOCAL_RECONCILIATION' && payload.printJobId === printJobId &&
    payload.source === 'LOCAL_DESKTOP' && payload.role === role
}
function parse(value: unknown): V3Intent | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const row = value as Record<string, unknown>
  if (row.schemaVersion !== 3 || typeof row.printJobId !== 'string' || row.printJobId.length < 8 || row.printJobId.length > 128 ||
    !['LOCAL_DESKTOP', 'CLOUD_H5', 'CLOUD_THIRD_PARTY', 'CLOUD_REMOTE_REPRINT'].includes(String(row.source)) ||
    (row.role !== 'FRONT' && row.role !== 'KITCHEN') || typeof row.rendererVersion !== 'string' || !row.rendererVersion ||
    typeof row.payloadHash !== 'string' || !/^[0-9a-f]{64}$/.test(row.payloadHash)) return null
  if (row.payloadKind === 'RAW_BYTES') {
    if (Object.keys(row).sort().join(',') !== 'byteLength,orderNo,payloadBase64,payloadHash,payloadKind,printJobId,rendererVersion,role,schemaVersion,source' ||
      typeof row.orderNo !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(row.orderNo) ||
      typeof row.payloadBase64 !== 'string' || !Number.isInteger(row.byteLength) || Number(row.byteLength) < 1) return null
    const bytes = Buffer.from(row.payloadBase64, 'base64')
    return bytes.length === row.byteLength && bytes.toString('base64') === row.payloadBase64 && sha(bytes) === row.payloadHash ? row as unknown as V3Intent : null
  }
  if (row.payloadKind === 'NETWORK_REQUEST') {
    if (Object.keys(row).sort().join(',') !== 'networkRequest,payloadHash,payloadKind,printJobId,rendererVersion,role,schemaVersion,source' || row.rendererVersion !== 'network-1') return null
    try {
      const request = parseNetworkRequest(row.networkRequest)
      return request.requestId === row.printJobId && request.role === row.role && sha(JSON.stringify(request)) === row.payloadHash ? row as unknown as V3Intent : null
    } catch { return null }
  }
  return null
}

/** Parse a persisted V3 payload for scoped callers without weakening the V3 contract. */
export function parseV3PrintIntent(value: unknown): V3Intent | null {
  return parse(value)
}

const HELD_MARKER = 'V3_DURABLY_HELD'
const HELD_RELEASE_CHUNK_SIZE = 1000

export async function enqueueHeldV3PrintIntent(db: Db, scope: { tenantId: string; storeId: string }, intent: V3Intent, expiresAt: Date) {
  const ownedScope = persistenceScope(scope)
  const result = await enqueueV3PrintIntent(db, ownedScope, intent, expiresAt)
  if (!result.created) return result
  const held = await db.eshopTrayPrintJob.updateMany({
    where: { id: result.job.id, schemaVersion: 3, status: 'PENDING', completedAt: null },
    data: { resultMessage: HELD_MARKER, nextAttemptAt: expiresAt },
  })
  if (held.count !== 1) throw new Error('V3_HELD_DURABILITY_RACE')
  const job = await db.eshopTrayPrintJob.findUnique({ where: { tenantId_storeId_idempotencyKey: { ...ownedScope, idempotencyKey: intent.printJobId } } })
  if (!job) throw new Error('V3_HELD_DURABILITY_MISSING')
  return { created: true, job }
}

export async function materializeHeldV3PrintIntents(
  db: Db,
  scope: { tenantId: string; storeId: string },
  target: 'V2_ACTIVE' | 'V3_ACTIVE',
  now: Date,
) {
  const ownedScope = persistenceScope(scope)
  const originDb = db as unknown as Prisma.TransactionClient
  const start = await readPrintExecutionStart(originDb, ownedScope)
  if (target === 'V2_ACTIVE' && start) throw new Error('V2_FALLBACK_REPLAY_RISK')
  const snapshot = await db.eshopTrayPrintJob.findMany({ where: {
    ...ownedScope, schemaVersion: 3, status: 'PENDING', completedAt: null, resultMessage: HELD_MARKER,
    ...(start && { createdAt: { gt: new Date(start.startedAt) } }),
  } })
  const jobs: EshopTrayPrintJob[] = []
  for (const row of snapshot) {
    if (start) {
      const intent = parse(row.payload)
      if (!intent || intent.printJobId !== row.idempotencyKey) throw new Error('V3_HELD_INTENT_CORRUPT')
      if (!(await eligibleStoredEffect(originDb, ownedScope, start, row))) continue
    }
    jobs.push(row)
  }
  if (target === 'V3_ACTIVE') {
    // Validate the entire snapshot before releasing anything. Exact ids exclude
    // later arrivals; every chunk keeps the original row CAS in the caller's
    // transaction. A short count aborts mode, audit and all preceding chunks.
    for (const job of jobs) if (!parse(job.payload)) throw new Error('V3_HELD_INTENT_CORRUPT')
    // Bound SQL parameters, not backlog size; all chunks share the same commit.
    for (let offset = 0; offset < jobs.length; offset += HELD_RELEASE_CHUNK_SIZE) {
      const ids = jobs.slice(offset, offset + HELD_RELEASE_CHUNK_SIZE).map(job => job.id)
      const updated = await db.eshopTrayPrintJob.updateMany({ where: {
        ...ownedScope, id: { in: ids }, schemaVersion: 3, status: 'PENDING', completedAt: null, resultMessage: HELD_MARKER,
      }, data: { resultMessage: null, nextAttemptAt: now } })
      if (updated.count !== ids.length) throw new Error('V3_HELD_MATERIALIZATION_RACE')
    }
    return jobs.length
  }
  for (const job of jobs) {
    const intent = parse(job.payload)
    if (!intent) throw new Error('V3_HELD_INTENT_CORRUPT')
    const payload: EshopTrayPrintRequest | NetworkRequest = intent.payloadKind === 'NETWORK_REQUEST'
      ? intent.networkRequest
      : {
          relayVersion: ES_TRAY_RELAY_VERSION,
          requestId: intent.printJobId,
          orderNo: intent.orderNo,
          documentName: `E-Shop ${intent.role}`,
          target: { transport: 'windows-queue', queueName: ES_TRAY_QUEUE_NAME },
          commandStream: { encoding: 'base64', byteLength: intent.byteLength, sha256: intent.payloadHash, data: intent.payloadBase64 },
        }
    const schemaVersion = intent.payloadKind === 'NETWORK_REQUEST' ? 2 : 1
    const requestHash = intent.payloadKind === 'NETWORK_REQUEST' ? sha(JSON.stringify(payload)) : hashPrintRequest(payload as EshopTrayPrintRequest)
    const updated = await db.eshopTrayPrintJob.updateMany({ where: {
      id: job.id, schemaVersion: 3, status: 'PENDING', completedAt: null, resultMessage: HELD_MARKER,
    }, data: { schemaVersion, payload: payload as unknown as Prisma.InputJsonValue, requestHash, resultMessage: null, nextAttemptAt: now } })
    if (updated.count !== 1) throw new Error('V3_HELD_MATERIALIZATION_RACE')
  }
  return jobs.length
}

export function v3IntentFromNetworkRequest(request: NetworkRequest, source: Exclude<V3PrintSource, 'LOCAL_DESKTOP'>): V3Intent {
  const normalized = parseNetworkRequest(request)
  return { schemaVersion: 3, printJobId: normalized.requestId, source, role: normalized.role, payloadKind: 'NETWORK_REQUEST',
    rendererVersion: 'network-1', networkRequest: normalized, payloadHash: sha(JSON.stringify(normalized)) }
}

export function isV3PrintIntentIdempotencyConflict(error: unknown) {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') return false
  const meta = error.meta && typeof error.meta === 'object' ? error.meta as Record<string, unknown> : null
  if (typeof meta?.modelName === 'string' && meta.modelName !== 'EshopTrayPrintJob') return false
  const target = Array.isArray(meta?.target) ? meta.target.map(String) : null
  if (target) return target.join(',') === 'tenantId,storeId,idempotencyKey'
  const evidence = `${error.message}\n${JSON.stringify(meta ?? {})}`
  return evidence.includes('EshopTrayPrintJob_tenantId_storeId_idempotencyKey_key')
    || (/Unique constraint failed on the fields:/.test(evidence)
      && evidence.includes('tenantId')
      && evidence.includes('storeId')
      && evidence.includes('idempotencyKey'))
}

export async function enqueueV3PrintIntent(
  db: Db,
  scope: { tenantId: string; storeId: string },
  intent: V3Intent,
  expiresAt: Date,
  options: EnqueueV3PrintIntentOptions = {},
) {
  const ownedScope = persistenceScope(scope)
  const normalized = parse(intent)
  if (!normalized) throw new Error('V3_INTENT_INVALID')
  const requestHash = sha(JSON.stringify(normalized))
  const sealed = sealedEffect(ownedScope, normalized)
  if (sealed) {
    const original = await db.eshopTrayPrintJob.findUnique({ where: { tenantId_storeId_idempotencyKey: {
      ...ownedScope, idempotencyKey: normalized.printJobId,
    } } })
    if (!original || original.id !== sealed.id || requestHash !== sealed.requestHash ||
      original.requestHash !== requestHash || options.idempotencyConflict === 'THROW') {
      throw new Error('V3_LEGACY_EFFECT_QUARANTINED')
    }
    return { created: false, job: original }
  }
  try {
    const job = await db.eshopTrayPrintJob.create({ data: { ...ownedScope, idempotencyKey: normalized.printJobId, requestHash,
      schemaVersion: 3, payload: normalized as unknown as Prisma.InputJsonValue, maxAttempts: 1, expiresAt,
      physicalCompletionKnown: false } })
    return { created: true, job }
  } catch (error) {
    if (!isV3PrintIntentIdempotencyConflict(error)) throw error
    // PostgreSQL marks an explicit transaction as aborted after a statement
    // error. Transactional callers must let the P2002 escape and perform any
    // idempotency lookup only after that transaction has rolled back.
    if (options.idempotencyConflict === 'THROW') throw error
    const job = await db.eshopTrayPrintJob.findUnique({ where: { tenantId_storeId_idempotencyKey: { ...ownedScope, idempotencyKey: normalized.printJobId } } })
    if (!job || (job.requestHash !== requestHash && !isTerminalLocalReconciliation(job, normalized.printJobId, normalized.role))) {
      throw new Error('V3_INTENT_IDEMPOTENCY_CONFLICT')
    }
    return { created: false, job }
  }
}

export const CUSTOMER_ORDER_CANCELLED_BEFORE_CLAIM = 'CUSTOMER_ORDER_CANCELLED_BEFORE_CLAIM'

/**
 * Cancel only a scoped H5 job that is still definitely not printed. The
 * FAILED/FAILED_NOT_CROSSED terminal state is intentionally understood by
 * operator status and relay recovery as a terminal, non-retryable result.
 */
export async function cancelPendingV3PrintIntent(db: Db, input: {
  tenantId: string
  storeId: string
  orderNo: string
  role: V3PrintRole
  /** Database row id. Kept separate from the canonical idempotency key. */
  jobId?: string
  /** Canonical network:<sha256> identity used by the V3 ledger. */
  idempotencyKey?: string
  /** Legacy call-site name is accepted only as the canonical key. */
  printJobId?: string
  schemaVersion?: number
  now?: Date
  /** Set by callers already inside the order/intent transaction. */
  inTransaction?: boolean
}) {
  const schemaVersion = input.schemaVersion ?? V3_PRINT_JOB_SCHEMA
  const now = input.now ?? new Date()
  const idempotencyKey = input.idempotencyKey ?? input.printJobId
  if (!idempotencyKey) return { ok: false as const, code: 'V3_CANCEL_IDENTITY_MISSING' as const }
  const run = async (tx: Db) => {
    const job = await tx.eshopTrayPrintJob.findUnique({
      where: { tenantId_storeId_idempotencyKey: { tenantId: input.tenantId, storeId: input.storeId, idempotencyKey } },
    })
    if (!job) return { ok: false as const, code: 'V3_JOB_NOT_FOUND' as const }
    const parsed = parse(job.payload)
    if (input.jobId && job.id !== input.jobId) return { ok: false as const, code: 'V3_CANCEL_IDENTITY_MISMATCH' as const }
    if (!parsed || parsed.payloadKind !== 'RAW_BYTES' || parsed.printJobId !== idempotencyKey || parsed.orderNo !== input.orderNo || parsed.role !== input.role || job.schemaVersion !== schemaVersion) {
      return { ok: false as const, code: 'V3_CANCEL_IDENTITY_MISMATCH' as const }
    }
    const updated = await tx.eshopTrayPrintJob.updateMany({
      where: {
        id: job.id,
        tenantId: input.tenantId,
        storeId: input.storeId,
        schemaVersion,
        status: 'PENDING',
        claimTokenHash: null,
        completedAt: null,
        leaseExpiresAt: null,
        effectBoundary: null,
        physicalCompletionKnown: false,
      },
      data: {
        status: 'FAILED',
        completedAt: now,
        resultStatus: 'FAILED_NOT_CROSSED',
        resultCode: CUSTOMER_ORDER_CANCELLED_BEFORE_CLAIM,
        resultMessage: 'CustomerOrder cancelled before V3 claim',
        effectBoundary: 'NOT_CROSSED',
        physicalCompletionKnown: false,
        nextAttemptAt: now,
      },
    })
    if (updated.count === 1) return { ok: true as const, code: CUSTOMER_ORDER_CANCELLED_BEFORE_CLAIM, jobId: job.id }
    const current = await tx.eshopTrayPrintJob.findUnique({
      where: { tenantId_storeId_idempotencyKey: { tenantId: input.tenantId, storeId: input.storeId, idempotencyKey } },
    })
    if (current?.completedAt && current.resultStatus === 'FAILED_NOT_CROSSED' && current.effectBoundary === 'NOT_CROSSED') {
      return { ok: true as const, code: CUSTOMER_ORDER_CANCELLED_BEFORE_CLAIM, jobId: current.id, alreadyCancelled: true as const }
    }
    return { ok: false as const, code: 'V3_CANCEL_MANUAL_REVIEW' as const }
  }
  if (db.$transaction && !input.inTransaction) return db.$transaction((tx) => run(tx as Db))
  return run(db)
}

/**
 * Fence unclaimed H5 KITCHEN reprints for the same scoped order. A claimed,
 * executing, completed, or otherwise ambiguous row is returned as manual
 * review evidence and is never force-written.
 */
export async function cancelUnclaimedV3PrintReprints(db: Db, input: {
  tenantId: string
  storeId: string
  orderNo: string
  role: V3PrintRole
  schemaVersion?: number
  now?: Date
  inTransaction?: boolean
}) {
  const schemaVersion = input.schemaVersion ?? V3_PRINT_JOB_SCHEMA
  const now = input.now ?? new Date()
  const run = async (tx: Db) => {
    const rows = await tx.eshopTrayPrintJob.findMany({ where: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      schemaVersion,
      // Filter the JSON identity in PostgreSQL. Do not load or inspect every
      // historical store job/payload just to cancel one H5 order's reprints.
      AND: [
        { payload: { path: ['source'], equals: 'CLOUD_REMOTE_REPRINT' } },
        { payload: { path: ['orderNo'], equals: input.orderNo } },
        { payload: { path: ['role'], equals: input.role } },
      ],
    }, select: {
      id: true, status: true, claimTokenHash: true, completedAt: true,
      leaseExpiresAt: true, effectBoundary: true, physicalCompletionKnown: true,
      resultStatus: true, resultCode: true,
    } })
    const cancelledJobIds: string[] = []
    const uncertainJobIds: string[] = []
    for (const job of rows) {
      const definitelyNotCrossed = job.status === 'FAILED' && job.resultStatus === 'FAILED_NOT_CROSSED' &&
        job.effectBoundary === 'NOT_CROSSED' && job.physicalCompletionKnown === false
      if (definitelyNotCrossed) {
        // This is an existing durable terminal proof that no physical effect
        // crossed. Treat it as an idempotent cancellation result rather than
        // reopening it as an unknown execution.
        cancelledJobIds.push(job.id)
        continue
      }
      const definitelyUnclaimed = job.status === 'PENDING' && !job.claimTokenHash && !job.completedAt &&
        !job.leaseExpiresAt && !job.effectBoundary && !job.physicalCompletionKnown
      if (!definitelyUnclaimed) {
        uncertainJobIds.push(job.id)
        continue
      }
      const updated = await tx.eshopTrayPrintJob.updateMany({
        where: { id: job.id, tenantId: input.tenantId, storeId: input.storeId, schemaVersion,
          status: 'PENDING', claimTokenHash: null, completedAt: null, leaseExpiresAt: null,
          effectBoundary: null, physicalCompletionKnown: false },
        data: { status: 'FAILED', completedAt: now, resultStatus: 'FAILED_NOT_CROSSED',
          resultCode: CUSTOMER_ORDER_CANCELLED_BEFORE_CLAIM, resultMessage: 'CustomerOrder cancelled before V3 reprint claim',
          effectBoundary: 'NOT_CROSSED', physicalCompletionKnown: false, nextAttemptAt: now },
      })
      if (updated.count === 1) cancelledJobIds.push(job.id)
      else uncertainJobIds.push(job.id)
    }
    return { cancelledJobIds, uncertainJobIds, ok: uncertainJobIds.length === 0 }
  }
  if (db.$transaction && !input.inTransaction) return db.$transaction((tx) => run(tx as Db))
  return run(db)
}

async function validBatch(db: Db, identity: { tenantId: string; storeId: string; deviceId: string; batchId: string }, now: Date) {
  const batch = await db.v3PrintExecutionBatch.findUnique({ where: { id: identity.batchId }, include: { controlPlane: true } })
  return batch && batch.tenantId === identity.tenantId && batch.storeId === identity.storeId && batch.ownerDeviceId === identity.deviceId &&
    batch.mode === 'V3_ACTIVE' && !batch.revokedAt && batch.expiresAt > now && batch.controlPlane.mode === 'V3_ACTIVE' &&
    batch.controlPlane.ownerDeviceId === identity.deviceId && batch.controlPlane.ownerEpoch === batch.ownerEpoch &&
    batch.controlPlane.stateVersion === batch.stateVersion && batch.controlPlane.leaseId === batch.leaseId &&
    batch.controlPlane.leaseExpiresAt > now ? batch : null
}

async function lockDeliveryControlPlane(db: Db, identity: { tenantId: string; storeId: string }): Promise<
  { ok: true } | { ok: false; code: 'V3_BATCH_STALE' | 'V3_CLAIM_FENCE_UNAVAILABLE' }
> {
  const observed = await db.v3PrintControlPlane.findUnique({ where: { storeId: identity.storeId } })
  if (!observed || observed.tenantId !== identity.tenantId) return { ok: false, code: 'V3_BATCH_STALE' }
  if (!db.$queryRaw) return { ok: false, code: 'V3_CLAIM_FENCE_UNAVAILABLE' }
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "V3PrintControlPlane"
    WHERE "id" = ${observed.id} AND "tenantId" = ${identity.tenantId} AND "storeId" = ${identity.storeId}
    FOR UPDATE
  `
  return Array.isArray(rows) && rows.length === 1 && rows[0]?.id === observed.id
    ? { ok: true }
    : { ok: false, code: 'V3_CLAIM_FENCE_UNAVAILABLE' }
}

async function eligibleStoredEffect(db: Prisma.TransactionClient, scope: { tenantId: string; storeId: string }, start: PrintExecutionStart, job: EshopTrayPrintJob) {
  const intent = parse(job.payload)
  if (!intent || intent.printJobId !== job.idempotencyKey) return false
  const orderNo = intent.payloadKind === 'RAW_BYTES' ? intent.orderNo : intent.networkRequest.order.orderNo
  return isPrintOriginAfterStart(db, scope, start, { orderNo, role: intent.role, printJobId: intent.printJobId })
}

export async function verifyLocalPrintOrigin(db: Db, identity: { tenantId: string; storeId: string; deviceId: string; batchId: string },
  effect: { orderNo: string; role: V3PrintRole; printJobId: string }) {
  return db.$transaction(async transaction => {
    const tx = transaction as Db
    if (!(await lockDeliveryControlPlane(tx, identity)).ok) return null
    const batch = await validBatch(tx, identity, new Date())
    if (!batch || !/^network:[0-9a-f]{64}$/.test(effect.printJobId)) return null
    const originDb = tx as unknown as Prisma.TransactionClient
    const start = await readPrintExecutionStart(originDb, identity)
    if (!start || start.deviceId !== identity.deviceId || start.ownerEpoch > batch.ownerEpoch) return null
    return isPrintOriginAfterStart(originDb, persistenceScope(identity), start, effect)
  })
}

/**
 * ES-LOCAL-FIRST-M2-0A E3: an empty delivery poll does not take the control-plane row lock.
 * The precheck reads without a lock and answers "no job" only when the live batch, clean-start
 * selector and execution start would all let the locked claim proceed and no row matches a
 * superset of the claim predicate (the business-origin check is the omitted conjunct). Any
 * other outcome, including every error code and every claim, still comes from the original
 * locked transaction, which revalidates everything. A stale device therefore learns nothing
 * new. Because the locked claim reads its clock later, the batch/lease validity and the job
 * due-time are evaluated DELIVERY_PRECHECK_DUE_MARGIN_MS ahead (job expiry at the earlier
 * clock), so within that margin the precheck is a strict superset; a lock wait beyond it can only
 * defer an answer by one poll and never skips a job permanently. ES_V3_DELIVERY_PRECHECK=off
 * restores the locked transaction on every poll.
 */
const DELIVERY_PRECHECK_DUE_MARGIN_MS = 5_000
function deliveryPrecheckEnabled() {
  return process.env.ES_V3_DELIVERY_PRECHECK?.trim().toLowerCase() !== 'off'
}

async function deliveryQueueProvablyEmpty(db: Db, identity: {
  tenantId: string; storeId: string; deviceId: string; batchId: string; role: V3PrintRole
}, now: Date): Promise<boolean> {
  if (!db.$queryRaw) return false
  try {
    // The locked path reads its clock later, so every bound that can flip toward "refuse" or
    // "claimable" is evaluated at a later horizon here; each only causes more fall-throughs.
    const horizon = new Date(now.getTime() + DELIVERY_PRECHECK_DUE_MARGIN_MS)
    const batch = await validBatch(db, identity, horizon)
    if (!batch) return false
    const cutover = await cleanStartSelector(db.operationLog, identity, batch.ownerEpoch)
    if (!cutover) return false
    const scope = persistenceScope(identity)
    const start = await readPrintExecutionStart(db as unknown as Prisma.TransactionClient, scope)
    if (start && (start.deviceId !== identity.deviceId || start.ownerEpoch > batch.ownerEpoch)) return false
    const where: Prisma.EshopTrayPrintJobWhereInput = { ...scope, ...cutover, schemaVersion: 3, status: 'PENDING', claimTokenHash: null,
      nextAttemptAt: { lte: horizon }, expiresAt: { gt: now },
      payload: { path: ['role'], equals: identity.role } }
    const candidate = await db.eshopTrayPrintJob.findFirst({
      where: start ? { AND: [where, { createdAt: { gt: new Date(start.startedAt) } }] } : where,
      select: { id: true },
    })
    return !candidate
  } catch {
    return false
  }
}

export async function deliverV3PrintIntent(db: Db, identity: {
  tenantId: string; storeId: string; deviceId: string; batchId: string; role: V3PrintRole
}, now?: Date) {
  if (!parseV3PrintRole(identity.role)) return { ok: false as const, code: 'V3_ROLE_INVALID' }
  if (deliveryPrecheckEnabled() && await deliveryQueueProvablyEmpty(db, identity, now ?? new Date())) {
    return { ok: true as const, job: null }
  }
  const scope = persistenceScope(identity)
  type Search = { where: Prisma.EshopTrayPrintJobWhereInput; start: PrintExecutionStart }
  let search: Search | undefined
  const claim = (selected?: EshopTrayPrintJob) => db.$transaction(async (transaction) => {
    const tx = transaction as Db
    const locked = await lockDeliveryControlPlane(tx, identity)
    if (!locked.ok) return { ok: false as const, code: locked.code }
    const claimNow = now ?? new Date()
    const batch = await validBatch(tx, identity, claimNow)
    if (!batch) return { ok: false as const, code: 'V3_BATCH_STALE' }
    const cutover = await cleanStartSelector(tx.operationLog, identity, batch.ownerEpoch)
    if (!cutover) return { ok: false as const, code: 'V3_CLEAN_START_UNVERIFIED' }
    // A claim is fenced by its own printJobId, token and execution batch. Do not
    // scan unrelated claims here: an unsettled FRONT_UNPAID (or another order's
    // FRONT/KITCHEN job) must not become a store-wide delivery barrier for an
    // independent effect. The claimed row remains fail-closed and is never picked
    // by the selector below; its lease/intent TTL and operator recovery path bound
    // its lifetime without treating expiry as proof that printing did not cross.
    const originDb = tx as unknown as Prisma.TransactionClient
    const start = await readPrintExecutionStart(originDb, scope)
    if (start && (start.deviceId !== identity.deviceId || start.ownerEpoch > batch.ownerEpoch)) return { ok: false as const, code: 'V3_PRINT_START_DEVICE_MISMATCH' }
    const where: Prisma.EshopTrayPrintJobWhereInput = { ...scope, ...cutover, schemaVersion: 3, status: 'PENDING', claimTokenHash: null,
      nextAttemptAt: { lte: claimNow }, expiresAt: { gt: claimNow }, payload: { path: ['role'], equals: identity.role } }
    let job: EshopTrayPrintJob | null = null
    if (start) {
      const afterStart = { AND: [where, { createdAt: { gt: new Date(start.startedAt) } }] }
      if (!selected) {
        search = { where: afterStart, start }
        return { ok: true as const, job: null }
      }
      job = await tx.eshopTrayPrintJob.findFirst({ where: { ...afterStart, id: selected.id, requestHash: selected.requestHash } })
      if (job && !(await eligibleStoredEffect(originDb, scope, start, job))) return { ok: true as const, job: null }
    } else {
      if (selected) return { ok: true as const, job: null }
      job = await tx.eshopTrayPrintJob.findFirst({ where, orderBy: { createdAt: 'asc' } })
    }
    if (!job) return { ok: true as const, job: null }
    const intent = parse(job.payload)
    if (!intent || intent.role !== identity.role) return { ok: false as const, code: 'V3_ROLE_JOB_MISMATCH' }
    if ('createdAt' in cutover && sealedEffect(identity,intent)) return { ok: false as const, code: 'V3_LEGACY_EFFECT_QUARANTINED' }
    const tokenHash = v3DeliveryClaimToken(job.idempotencyKey, identity.deviceId, batch.ownerEpoch)
    // Schema 1/2 use claimedByComputerBindingId with CLAIMED/EXECUTING. V3 authority is a
    // DesktopDevice plus a fenced execution batch, so keep the shared row PENDING while
    // the V3-only claim provenance/token durably reserves delivery. This satisfies the
    // existing V2 active-claim constraint without inventing a ComputerBinding identity.
    const updated = await tx.eshopTrayPrintJob.updateMany({ where: {
      ...cutover, ...(start && { AND: [{ createdAt: { gt: new Date(start.startedAt) } }, { requestHash: job.requestHash }] }),
      id: job.id, schemaVersion: 3, status: 'PENDING', completedAt: null, claimTokenHash: null,
      payload: { path: ['role'], equals: identity.role },
    }, data: {
      claimTokenHash: tokenHash, resultMessage: claimProvenance({ deviceId: identity.deviceId, ownerEpoch: batch.ownerEpoch, batchId: batch.id }),
      claimAttempt: { increment: 1 }, attemptCount: { increment: 1 }, leaseExpiresAt: batch.expiresAt,
    } })
    return updated.count === 1 ? { ok: true as const, job: { id: job.id, printJobId: job.idempotencyKey, expiresAt: job.expiresAt, intent } }
      : { ok: false as const, code: 'V3_DELIVERY_RACE' }
  })
  const first = await claim()
  if (!search) return first
  // A previous business event can enter the queue after the replacement. Scan without holding
  // the authority lock, then revalidate the live batch, exact row and business origin at claim.
  let cursor: string | undefined
  do {
    const page: EshopTrayPrintJob[] = await db.eshopTrayPrintJob.findMany({ where: search.where,
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 64, ...(cursor && { cursor: { id: cursor }, skip: 1 }) })
    for (const row of page) {
      if (await eligibleStoredEffect(db as unknown as Prisma.TransactionClient, scope, search.start, row)) return claim(row)
    }
    cursor = page.length === 64 ? page[63].id : undefined
  } while (cursor)
  return first
}

// Authentication already bound the retry batch. It can be newer than the
// terminal fact, so it cannot by itself identify the original reporter.
async function confirmsEarlierLocalReport(db: Db, batch: V3BatchRecord, job: EshopTrayPrintJob,
  evidence: Prisma.InputJsonObject & { printJobId: string }) {
  if (!job.completedAt) return false
  const scope = persistenceScope(batch)
  const epoch = { ...scope, ownerEpoch: batch.ownerEpoch }
  const auditWhere = {
    ...scope, id: printStartId(scope, batch.ownerEpoch), targetId: batch.controlPlaneId, userId: { not: null },
    targetType: 'V3PrintControlPlane', actionType: 'V3_PRINT_CONTROLLED_HANDOFF', message: 'HANDOFF_CONFIRMED', status: 'SUCCESS' as const,
  }
  const audit = await db.operationLog.findFirst({ where: auditWhere,
    select: { userId: true, requestId: true, createdAt: true, payloadSnapshot: true } })
  const fact = audit?.payloadSnapshot as Record<string, unknown> | null | undefined
  if (!audit?.userId || !audit.requestId || fact?.action !== 'HANDOFF_CONFIRMED' || fact.confirmationId !== audit.requestId ||
    fact.replacement !== true || fact.previousDeviceStopped !== true || fact.ownerEpoch !== batch.ownerEpoch ||
    fact.intendedOwnerDeviceId !== batch.ownerDeviceId || typeof fact.previousOwnerDeviceId !== 'string' ||
    !fact.previousOwnerDeviceId || fact.previousOwnerDeviceId === batch.ownerDeviceId ||
    typeof fact.stateVersion !== 'number' || !Number.isSafeInteger(fact.stateVersion) || fact.stateVersion < 1 ||
    fact.stateVersion > batch.stateVersion || typeof fact.occurredAt !== 'string') return false
  const started = new Date(fact.occurredAt)
  if (!Number.isFinite(started.getTime()) || started.toISOString() !== fact.occurredAt) return false

  // Recheck the audit, exclusive epoch, causally eligible batch and exact
  // immutable terminal row in one SELECT. Claimed/cloud jobs keep their rules.
  const proof = await db.operationLog.findFirst({
    where: { ...auditWhere, userId: audit.userId, requestId: audit.requestId, createdAt: audit.createdAt,
      payloadSnapshot: { equals: audit.payloadSnapshot as Prisma.InputJsonObject },
      store: {
        v3PrintExecutionBatches: {
          some: { ...epoch, controlPlaneId: batch.controlPlaneId, ownerDeviceId: batch.ownerDeviceId, mode: 'V3_ACTIVE',
            createdAt: { gte: new Date(Math.max(started.getTime(), audit.createdAt.getTime())), lte: job.completedAt },
            stateVersion: { gte: fact.stateVersion } },
          none: { ...epoch, ownerDeviceId: { not: batch.ownerDeviceId } },
        },
        eshopTrayPrintJobs: { some: {
          ...scope, id: job.id, schemaVersion: 3, idempotencyKey: evidence.printJobId, completedAt: job.completedAt,
          status: 'SUCCEEDED', resultCode: job.resultCode, resultStatus: 'CROSSED', effectBoundary: 'CROSSED',
          claimAttempt: 0, attemptCount: 0, claimedByComputerBindingId: null, executingAt: null, resultMessage: null,
          claimTokenHash: null, leaseExpiresAt: null, payload: { equals: evidence }, requestHash: sha(JSON.stringify(evidence)),
        } },
      },
    }, select: { id: true },
  })
  return proof !== null
}

// Prove that the existing terminal fact belongs to the same uninterrupted
// owner epoch. A retired batch is evidence of the original effect only.
async function confirmsSameOwnerTerminalReport(db: Db, batch: V3BatchRecord,
  evidence: { printJobId: string; role: V3PrintRole; executionId: string }) {
  if (!db.$queryRaw) return false
  const payload = JSON.stringify(evidence)
  const [proof] = await db.$queryRaw<Array<{ eligible: boolean }>>`
    WITH evidence AS (
      SELECT ${batch.tenantId}::text AS tenant_id, ${batch.storeId}::text AS store_id,
        ${batch.id}::text AS batch_id, ${batch.ownerDeviceId}::text AS device_id, ${batch.ownerEpoch}::int AS epoch,
        ${evidence.printJobId}::text AS job_key, ${evidence.executionId}::text AS exec_id, ${evidence.role}::text AS role,
        ${payload}::jsonb AS expected_payload, ${sha(payload)}::text AS expected_hash,
        ${printStartId(persistenceScope(batch), batch.ownerEpoch)}::text AS handoff_id,
        (statement_timestamp() AT TIME ZONE 'UTC') AS as_of
    )
    SELECT EXISTS (
      SELECT 1
      FROM evidence AS receipt
      JOIN "V3PrintExecutionBatch" AS submitted ON submitted.id = receipt.batch_id
      JOIN "V3PrintControlPlane" AS plane ON plane.id = submitted."controlPlaneId"
      JOIN "EshopTrayPrintJob" AS job
        ON job."tenantId" = receipt.tenant_id AND job."storeId" = receipt.store_id AND job."idempotencyKey" = receipt.job_key
      WHERE receipt.role IN ('FRONT','KITCHEN') AND receipt.epoch > 0
        AND submitted."tenantId" = receipt.tenant_id AND submitted."storeId" = receipt.store_id
        AND submitted."ownerDeviceId" = receipt.device_id AND submitted."ownerEpoch" = receipt.epoch AND submitted.mode = 'V3_ACTIVE'
        AND submitted."createdAt" <= receipt.as_of AND submitted."expiresAt" > submitted."createdAt"
        AND plane."tenantId" = receipt.tenant_id AND plane."storeId" = receipt.store_id AND plane."ownerDeviceId" = receipt.device_id
        AND plane."ownerEpoch" = receipt.epoch AND plane.mode = 'V3_ACTIVE'
        AND plane."leaseId" IS NOT NULL AND plane."leaseExpiresAt" > receipt.as_of
        AND plane."handoffRequestedAt" IS NULL AND plane."handoffQuarantineUntil" IS NULL
        AND submitted."stateVersion" BETWEEN 1 AND plane."stateVersion"
        AND job."schemaVersion" = 3 AND job.status = 'SUCCEEDED'
        AND job."completedAt" IS NOT NULL AND job."completedAt" <= receipt.as_of
        AND job."resultCode" = 'V3:'||receipt.exec_id||':'||receipt.epoch||':2:CROSSED'
        AND job."resultStatus" = 'CROSSED' AND job."effectBoundary" = 'CROSSED'
        AND job."physicalCompletionKnown" = false
        AND job."claimAttempt" = 0 AND job."attemptCount" = 0
        AND job."claimedByComputerBindingId" IS NULL AND job."executingAt" IS NULL
        AND job."resultMessage" IS NULL AND job."claimTokenHash" IS NULL AND job."leaseExpiresAt" IS NULL
        AND job.payload = receipt.expected_payload AND job."requestHash" = receipt.expected_hash
        AND EXISTS (
          SELECT 1 FROM "V3PrintExecutionBatch" AS witness
          WHERE witness."controlPlaneId" = plane.id AND witness."tenantId" = receipt.tenant_id AND witness."storeId" = receipt.store_id
            AND witness."ownerDeviceId" = receipt.device_id AND witness."ownerEpoch" = receipt.epoch AND witness.mode = 'V3_ACTIVE'
            AND witness."leaseId" = submitted."leaseId"
            AND witness."createdAt" <= job."completedAt" AND witness."expiresAt" > job."completedAt"
            AND (witness."revokedAt" IS NULL OR witness."revokedAt" > job."completedAt")
            AND witness."revokedAt" IS NOT DISTINCT FROM submitted."revokedAt"
            AND witness."stateVersion" BETWEEN 1 AND plane."stateVersion"
            AND (
              (submitted."leaseId" = plane."leaseId" AND submitted."revokedAt" IS NULL)
              OR (
                submitted."leaseId" <> plane."leaseId"
                AND submitted."revokedAt" > job."completedAt"
                AND submitted."revokedAt" >= submitted."expiresAt"
                AND submitted."revokedAt" <= receipt.as_of
                AND EXISTS (
                  SELECT 1 FROM "OperationLog" AS recovery
                  WHERE recovery."tenantId" = receipt.tenant_id AND recovery."storeId" = receipt.store_id
                    AND recovery."targetType" = 'V3PrintControlPlane' AND recovery."targetId" = plane.id
                    AND recovery."actionType" = 'RECOVER_EXPIRED_SELF_SUCCESS'
                    AND recovery.status = 'SUCCESS' AND recovery.message = 'RECOVERY_SUCCEEDED'
                    AND recovery."userId" IS NULL AND NULLIF(recovery."requestId",'') IS NOT NULL
                    AND recovery."payloadSnapshot"->>'reason' = 'RECOVERY_SUCCEEDED'
                    AND recovery."payloadSnapshot"->>'ownerDeviceId' = receipt.device_id
                    AND jsonb_typeof(recovery."payloadSnapshot"->'ownerEpoch') = 'number'
                    AND recovery."payloadSnapshot"->>'ownerEpoch' = receipt.epoch::text
                    AND recovery."payloadSnapshot"->>'oldLeaseId' = submitted."leaseId"
                    AND jsonb_typeof(recovery."payloadSnapshot"->'newLeaseId') = 'string'
                    AND COALESCE(recovery."payloadSnapshot"->>'newLeaseId','') NOT IN ('',submitted."leaseId")
                    AND recovery."payloadSnapshot"->>'occurredAt' = to_char(submitted."revokedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
                    AND CASE
                      WHEN jsonb_typeof(recovery."payloadSnapshot"->'oldStateVersion') = 'number'
                        AND jsonb_typeof(recovery."payloadSnapshot"->'newStateVersion') = 'number'
                        AND recovery."payloadSnapshot"->>'oldStateVersion' ~ '^[1-9][0-9]{0,15}$'
                        AND recovery."payloadSnapshot"->>'newStateVersion' ~ '^[1-9][0-9]{0,15}$'
                      THEN (recovery."payloadSnapshot"->>'oldStateVersion')::numeric >= greatest(submitted."stateVersion",witness."stateVersion")
                        AND (recovery."payloadSnapshot"->>'newStateVersion')::numeric = (recovery."payloadSnapshot"->>'oldStateVersion')::numeric+1
                        AND (recovery."payloadSnapshot"->>'newStateVersion')::numeric <= plane."stateVersion"
                      ELSE false
                    END
                )
              )
            )
        )
        AND NOT EXISTS (
          SELECT 1 FROM "V3PrintExecutionBatch" AS competitor
          WHERE competitor."controlPlaneId" = plane.id AND competitor."tenantId" = receipt.tenant_id AND competitor."storeId" = receipt.store_id
            AND competitor."ownerEpoch" = receipt.epoch AND competitor."ownerDeviceId" <> receipt.device_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM "OperationLog" AS exact_marker WHERE exact_marker.id = receipt.handoff_id
        )
        AND NOT EXISTS (
          SELECT 1 FROM "OperationLog" AS handoff
          WHERE handoff."tenantId" = receipt.tenant_id AND handoff."storeId" = receipt.store_id
            AND handoff."actionType" = 'V3_PRINT_CONTROLLED_HANDOFF'
            AND CASE
              WHEN jsonb_typeof(handoff."payloadSnapshot"->'ownerEpoch') = 'number'
                AND handoff."payloadSnapshot"->>'ownerEpoch' ~ '^[1-9][0-9]{0,15}$'
              THEN (handoff."payloadSnapshot"->>'ownerEpoch')::numeric = receipt.epoch
                OR (handoff."payloadSnapshot"->>'ownerEpoch')::numeric > 9007199254740991
              ELSE true
            END
        )
    ) AS eligible
  `
  return proof?.eligible === true
}

export async function reportV3Execution(db: Db, identity: { tenantId: string; storeId: string; deviceId: string; batchId: string }, report: {
  printJobId: string; source: V3PrintSource; role: V3PrintRole; executionId: string; ownerEpoch: number; reportVersion: number; outcome: 'CROSSED' | 'FAILED_NOT_CROSSED' | 'CROSSING_UNKNOWN'
}, now = new Date()) {
  const batch = await db.v3PrintExecutionBatch.findUnique({ where: { id: identity.batchId } })
  if (!batch || batch.tenantId !== identity.tenantId || batch.storeId !== identity.storeId || batch.ownerDeviceId !== identity.deviceId ||
    batch.ownerEpoch !== report.ownerEpoch) return { ok: false as const, code: 'V3_REPORT_PROVENANCE_STALE' }
  const resultCode = `V3:${report.executionId}:${report.ownerEpoch}:${report.reportVersion}:${report.outcome}`
  let job = await db.eshopTrayPrintJob.findUnique({ where: { tenantId_storeId_idempotencyKey: { tenantId: identity.tenantId, storeId: identity.storeId, idempotencyKey: report.printJobId } } })
  const localReconciliation = report.source === 'LOCAL_DESKTOP'
    ? { schemaVersion: 3, kind: 'LOCAL_RECONCILIATION', printJobId: report.printJobId, source: report.source, role: report.role,
      executionId: report.executionId, ownerEpoch: report.ownerEpoch }
    : null
  if (!job && localReconciliation) {
    try {
      job = await db.eshopTrayPrintJob.create({ data: { tenantId: identity.tenantId, storeId: identity.storeId,
        idempotencyKey: report.printJobId, requestHash: sha(JSON.stringify(localReconciliation)), schemaVersion: 3,
        payload: localReconciliation, status: report.outcome === 'CROSSED' ? 'SUCCEEDED' : 'FAILED', maxAttempts: 1,
        expiresAt: batch.expiresAt, completedAt: now, resultStatus: report.outcome, resultCode,
        effectBoundary: report.outcome === 'FAILED_NOT_CROSSED' ? 'NOT_CROSSED' : report.outcome, physicalCompletionKnown: false } })
      return { ok: true as const, acknowledged: true as const }
    } catch (error) {
      if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') throw error
      job = await db.eshopTrayPrintJob.findUnique({ where: { tenantId_storeId_idempotencyKey: { tenantId: identity.tenantId, storeId: identity.storeId, idempotencyKey: report.printJobId } } })
    }
  }
  if (!job || job.schemaVersion !== 3) return { ok: false as const, code: 'V3_JOB_NOT_FOUND' }
  if (job.completedAt) {
    if (job.resultCode === resultCode) return { ok: true as const, acknowledged: true as const }
    const previous = parsedResultCode(job.resultCode)
    if (previous?.executionId === report.executionId && previous.ownerEpoch === report.ownerEpoch &&
      previous.outcome === 'CROSSING_UNKNOWN' && report.outcome !== 'CROSSING_UNKNOWN' && previous.reportVersion < report.reportVersion) {
      const reconciled = await db.eshopTrayPrintJob.updateMany({ where: { id: job.id, schemaVersion: 3, resultCode: job.resultCode }, data: {
        status: report.outcome === 'CROSSED' ? 'SUCCEEDED' : 'FAILED', completedAt: now, resultStatus: report.outcome,
        resultCode, effectBoundary: report.outcome === 'FAILED_NOT_CROSSED' ? 'NOT_CROSSED' : report.outcome,
      } })
      return reconciled.count === 1 ? { ok: true as const, acknowledged: true as const } : { ok: false as const, code: 'V3_REPORT_RACE' }
    }
    if (localReconciliation && report.reportVersion === 1 && report.outcome === 'CROSSED' &&
      job.resultCode === `V3:${report.executionId}:${report.ownerEpoch}:2:CROSSED` &&
      (await confirmsEarlierLocalReport(db, batch, job, localReconciliation) ||
        await confirmsSameOwnerTerminalReport(db, batch, localReconciliation))) {
      return { ok: true as const, acknowledged: true as const }
    }
    return { ok: false as const, code: 'V3_REPORT_CONFLICT' }
  }
  const intent = parse(job.payload)
  if (!intent || intent.role !== report.role) return { ok: false as const, code: 'V3_REPORT_IDENTITY_MISMATCH' }
  if (!localReconciliation && intent.source !== report.source) return { ok: false as const, code: 'V3_REPORT_IDENTITY_MISMATCH' }
  const claimTokenHash = v3DeliveryClaimToken(job.idempotencyKey, identity.deviceId, batch.ownerEpoch)
  const hasV3DeliveryClaim = job.claimTokenHash !== null
  if ((job.status === 'CLAIMED' || hasV3DeliveryClaim) && job.claimTokenHash !== claimTokenHash) {
    return { ok: false as const, code: 'V3_JOB_NOT_FOUND' }
  }
  if (job.status !== 'PENDING' && job.status !== 'CLAIMED') return { ok: false as const, code: 'V3_REPORT_CONFLICT' }
  const updated = await db.eshopTrayPrintJob.updateMany({ where: {
    id: job.id, schemaVersion: 3, completedAt: null, status: job.status,
    ...(hasV3DeliveryClaim || job.status === 'CLAIMED' ? { claimTokenHash } : {}),
  }, data: {
    status: report.outcome === 'CROSSED' ? 'SUCCEEDED' : 'FAILED', completedAt: now, resultStatus: report.outcome,
    resultCode, effectBoundary: report.outcome === 'FAILED_NOT_CROSSED' ? 'NOT_CROSSED' : report.outcome,
    physicalCompletionKnown: false, leaseExpiresAt: null, claimTokenHash: null,
    ...(localReconciliation ? {
      payload: localReconciliation as unknown as Prisma.InputJsonValue,
      requestHash: sha(JSON.stringify(localReconciliation)),
    } : {}),
  } })
  return updated.count === 1 ? { ok: true as const, acknowledged: true as const } : { ok: false as const, code: 'V3_REPORT_RACE' }
}
