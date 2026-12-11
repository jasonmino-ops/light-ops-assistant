import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { PrismaClient, type Prisma } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import pg from 'pg'
import { classifyV3OperatorPrintJob, issueV3OperatorRecoveryProofWithDb } from '../lib/v3-print-operator-status'
import { hashInstallationId } from '../lib/desktop-activation/crypto'
import { deliverV3PrintIntent, reportV3Execution } from '../lib/v3-print-job-adapter'
import test from 'node:test'
import { runPrintModeFinalization } from '../app/api/ops/tenants/[tenantId]/stores/[storeId]/v3-print-control-plane/finalization'
import {
  acquireV3Authority, controlledV3OwnerHandoff, issueV3ExecutionBatch,
  recoverExpiredSelfV3Authority, releaseV3Authority, renewV3Authority, transitionV3PrintMode, type V3ControlPlaneDb,
} from '../lib/v3-print-control-plane'
import {
  parseOpsPrintModeCommand, parseOpsV3QueueRecoveryCommand, runOpsV3QueueRecovery,
  readOpsPrintModeState,
  resolveOpsPrintStoreAccess,
  runOpsPrintModeAction,
  validateOpsPrintMutationRequest,
  type OpsPrintControlDb,
} from '../app/api/ops/tenants/[tenantId]/stores/[storeId]/v3-print-control-plane/service'

const now = new Date('2026-01-01T00:00:00.000Z')
const afterV2Drain = new Date(now.getTime() + 120_001)

function fakeDb(initial: Partial<any> = {}, options: {
  failAudit?: boolean
  failAuditAction?: string
  failModeCasAfterAudit?: boolean
  failSerializableOnce?: boolean
  serializeRowLocks?: boolean
  beforeBatchCreate?: () => Promise<void>
  liveRecoveryDevice?: string | null
  recoveryTokenExpired?: boolean
  liveRecoveryTokenVersion?: number
  jobs?: any[]
} = {}) {
  let plane: any = {
    id: 'plane-a', tenantId: 'tenant-a', storeId: 'store-a', ownerDeviceId: null, ownerEpoch: 0,
    leaseId: null, leaseExpiresAt: null, mode: 'V3_ACTIVE', stateVersion: 1,
    handoffRequestedAt: null, handoffQuarantineUntil: null, lastReconciledAt: null, createdAt: now, updatedAt: now, ...initial,
  }
  const batches: any[] = []
  const audits: any[] = []
  const jobs = options.jobs ?? []
  const transactionOptions: any[] = []
  const rowLockQueries: string[] = []
  let rowLockTail = Promise.resolve()
  let serializableFailureRemaining = options.failSerializableOnce === true
  const matches = (where: any) => Object.entries(where).every(([key, expected]: any) => {
    const actual = plane[key]
    if (expected && typeof expected === 'object' && 'gt' in expected) return actual instanceof Date && actual > expected.gt
    if (expected && typeof expected === 'object' && 'lte' in expected) return actual instanceof Date && actual <= expected.lte
    return actual === expected
  })
  const matchesJob = (row: any, where: any): boolean => Object.entries(where).every(([key, expected]: any) => {
    if (key === 'OR') return expected.some((clause: any) => matchesJob(row, clause))
    if (key === 'NOT') return !matchesJob(row, expected)
    const actual = row[key]
    if (expected && typeof expected === 'object') {
      if ('in' in expected) return expected.in.includes(actual)
      if ('not' in expected) return actual !== expected.not
      if ('gt' in expected) return actual instanceof Date ? actual > expected.gt : typeof actual === 'number' && actual > expected.gt
      if ('lte' in expected) return actual instanceof Date && actual <= expected.lte
    }
    return actual === expected
  })
  const apply = (data: any) => {
    for (const [key, value] of Object.entries(data) as any) {
      plane[key] = value && typeof value === 'object' && 'increment' in value ? plane[key] + value.increment : value
    }
    plane.updatedAt = now
  }
  const tx: any = {
    v3PrintControlPlane: {
      upsert: async () => ({ ...plane }),
      findUnique: async () => ({ ...plane }),
      updateMany: async ({ where, data }: any) => {
        if (options.failModeCasAfterAudit && audits.length > 0 && data.mode !== undefined) return { count: 0 }
        if (!matches(where)) return { count: 0 }
        apply(data)
        const ownerShapeValid = (plane.ownerDeviceId === null && plane.leaseId === null && plane.leaseExpiresAt === null) ||
          (plane.ownerDeviceId !== null && plane.leaseId !== null && plane.leaseExpiresAt !== null)
        if (!ownerShapeValid) throw new Error('V3PrintControlPlane_owner_shape_check')
        return { count: 1 }
      },
    },
    v3PrintExecutionBatch: {
      create: async ({ data }: any) => {
        await options.beforeBatchCreate?.()
        const row = { id: `batch-${batches.length + 1}`, revokedAt: null, createdAt: now, ...data }
        batches.push(row)
        return row
      },
      findFirst: async ({ where }: any) => batches.filter(row => matchesJob(row, where)).sort((a, b) => b.expiresAt.getTime() - a.expiresAt.getTime())[0] ?? null,
      updateMany: async ({ data }: any) => {
        for (const row of batches) if (!row.revokedAt) Object.assign(row, data)
        return { count: batches.length }
      },
    },
    desktopDevice: {
      findFirst: async ({ where }: any) => ({ id: where.id, status: 'ACTIVE', lastSeenAt: now }),
      count: async () => 1,
    },
    operationLog: {
      create: async ({ data }: any) => {
        if (options.failAudit || options.failAuditAction === data.actionType) throw new Error('AUDIT_WRITE_FAILED')
        const row = { id: `audit-${audits.length + 1}`, ...data }; audits.push(row); return row
      },
      findFirst: async ({ where }: any) => [...audits].reverse().find(row => Object.entries(where).every(([key, value]) => row[key] === value)) ?? null,
    },
    eshopTrayPrintJob: {
      findMany: async () => [],
      findUnique: async () => null,
      count: async ({ where }: any) => jobs.filter((row) => matchesJob(row, where)).length,
      updateMany: async () => ({ count: 0 }),
      create: async () => { throw new Error('UNEXPECTED_JOB_CREATE') },
    },
  }
  const db: OpsPrintControlDb = {
    ...tx,
    $transaction: async function (this: OpsPrintControlDb, operation: any, config?: any) {
      assert.equal(this, db, 'transaction must retain its Prisma client receiver')
      transactionOptions.push(config ?? null)
      if (config?.isolationLevel === 'Serializable' && serializableFailureRemaining) {
        serializableFailureRemaining = false
        throw Object.assign(new Error('SERIALIZATION_FAILURE'), { code: 'P2034' })
      }
      const beforePlane = structuredClone(plane)
      const beforeBatches = structuredClone(batches)
      const beforeAudits = structuredClone(audits)
      const rowLockState: { release?: () => void } = {}
      const transactionTx = {
        ...tx,
        $queryRaw: async (strings: TemplateStringsArray, ...params: any[]) => {
          rowLockQueries.push(strings.join('?'))
          if (strings.join('?').includes('FROM "OperationLog"')) {
            return [{ found: audits.some(row => row.tenantId === params[0] && row.storeId === params[1] &&
              row.targetId === params[2] && row.message === 'RECOVERY_CONTINUED_SAME_FENCE' &&
              row.payloadSnapshot.ownerDeviceId === params[3] && String(row.payloadSnapshot.ownerEpoch) === params[4] &&
              row.payloadSnapshot.newLeaseId === params[5]) }]
          }
          if (strings.join('?').includes('FROM "DesktopDevice"')) {
            return options.liveRecoveryDevice && (options.liveRecoveryTokenVersion ?? 1) === params[3] ? [{
              id: options.liveRecoveryDevice, tokenIssuedAt: new Date(now.getTime() - 120_000),
              tokenExpiresAt: new Date(now.getTime() + (options.recoveryTokenExpired ? -1 : 60_000)),
            }] : []
          }
          if (options.serializeRowLocks && !rowLockState.release) {
            let release!: () => void
            const previous = rowLockTail
            rowLockTail = new Promise<void>((resolve) => { release = resolve })
            await previous
            rowLockState.release = release
          }
          return [{ id: plane.id }]
        },
      }
      try {
        return await operation(transactionTx)
      } catch (error) {
        plane = beforePlane
        batches.splice(0, batches.length, ...beforeBatches)
        audits.splice(0, audits.length, ...beforeAudits)
        throw error
      } finally {
        rowLockState.release?.()
      }
    },
  }
  return { db, plane: () => ({ ...plane }), batches, audits, jobs, transactionOptions, rowLockQueries }
}

test('common finalization preserves first activation without replacement evidence and never mutates the DB instance', async () => {
  const state = fakeDb({ mode: 'BLOCKED_UNKNOWN', stateVersion: 7, ownerEpoch: 0 })
  const transaction = state.db.$transaction
  const result = await runPrintModeFinalization(state.db, { tenantId: 'tenant-a', storeId: 'store-a' },
    { id: 'ops-generic', role: 'OPS_ADMIN' }, 7, 'FINALIZE_V3_ACTIVE')
  assert.ok(result.ok)
  assert.equal(result.legacy, false)
  assert.equal(result.controlPlane.mode, 'V3_ACTIVE')
  assert.equal(state.db.$transaction, transaction)
  assert.equal(state.audits.length, 1)
})

test('concurrent acquisition creates one owner and monotonically advances epoch', async () => {
  const state = fakeDb()
  const identity = { tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a' }
  const [first, second] = await Promise.all([
    acquireV3Authority(state.db, identity, { now }),
    acquireV3Authority(state.db, { ...identity, deviceId: 'device-b' }, { now }),
  ])
  assert.equal([first, second].filter((value) => value.ok).length, 1)
  assert.equal(state.plane().ownerEpoch, 1)
  assert.equal(state.plane().ownerDeviceId, 'device-a')
})

test('expired owner is ambiguous and timeout never promotes ownerEpoch', async () => {
  const state = fakeDb({ ownerDeviceId: 'device-old', ownerEpoch: 9, leaseId: 'lease-old', leaseExpiresAt: new Date(now.getTime() - 1) })
  const result = await acquireV3Authority(state.db, { tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-new' }, { now })
  assert.deepEqual(result, { ok: false, code: 'OWNER_LIVENESS_AMBIGUOUS' })
  assert.equal(state.plane().ownerEpoch, 9)
  assert.equal(state.plane().ownerDeviceId, 'device-old')
})

test('renewal and batch issuance require every fencing value and live lease', async () => {
  const leaseExpiresAt = new Date(now.getTime() + 120_000)
  const state = fakeDb({ ownerDeviceId: 'device-a', ownerEpoch: 3, leaseId: 'lease-a', leaseExpiresAt, stateVersion: 5 })
  const stale = await renewV3Authority(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 2, leaseId: 'lease-a', stateVersion: 5,
  }, { now })
  assert.equal(stale.ok, false)
  const renewed = await renewV3Authority(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 3, leaseId: 'lease-a', stateVersion: 5,
  }, { now })
  assert.equal(renewed.ok, true)
  const batch = await issueV3ExecutionBatch(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 3, leaseId: 'lease-a', stateVersion: 6,
  }, { now })
  assert.equal(batch.ok, true)
  assert.equal(state.batches[0].ownerEpoch, 3)
  assert.equal(state.batches[0].expiresAt.getTime() - now.getTime(), 15 * 60_000)
  assert.ok(state.batches[0].expiresAt > leaseExpiresAt, 'execution Grace remains independent of the short control-plane lease')
})

test('expired same-owner recovery rotates only lease/state, revokes stale batches, audits, and preserves pending jobs', async () => {
  const incidentJobs = [
    { id: 'front-row', idempotencyKey: 'network:front', schemaVersion: 3, status: 'PENDING', claimAttempt: 0 },
    { id: 'kitchen-row', idempotencyKey: 'network:kitchen', schemaVersion: 3, status: 'PENDING', claimAttempt: 0 },
  ]
  const state = fakeDb({
    ownerDeviceId: 'device-a', ownerEpoch: 5, leaseId: 'lease-expired',
    leaseExpiresAt: new Date(now.getTime() - 1), stateVersion: 12,
  }, { jobs: incidentJobs })
  state.batches.push({
    id: 'batch-stale', controlPlaneId: 'plane-a', tenantId: 'tenant-a', storeId: 'store-a',
    ownerDeviceId: 'device-a', ownerEpoch: 5, stateVersion: 12, leaseId: 'lease-expired', mode: 'V3_ACTIVE',
    expiresAt: new Date(now.getTime() - 1), revokedAt: null, createdAt: new Date(now.getTime() - 60_000),
  })
  const jobsBefore = structuredClone(state.jobs)
  const staleFence = {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 5,
    stateVersion: 12, leaseId: 'lease-expired',
  }

  const result = await recoverExpiredSelfV3Authority(state.db, staleFence, { now })
  assert.equal(result.ok, true)
  assert.equal(state.plane().ownerDeviceId, 'device-a')
  assert.equal(state.plane().ownerEpoch, 5)
  assert.equal(state.plane().stateVersion, 13)
  assert.notEqual(state.plane().leaseId, 'lease-expired')
  assert.ok(state.plane().leaseExpiresAt > now)
  assert.equal(state.batches[0].revokedAt?.toISOString(), now.toISOString())
  assert.deepEqual(state.jobs, jobsBefore)
  assert.deepEqual(state.audits.slice(0, 2).map((row) => row.actionType), [
    'RECOVER_EXPIRED_SELF_ATTEMPT', 'RECOVER_EXPIRED_SELF_SUCCESS',
  ])
  assert.equal(state.audits[1].payloadSnapshot.oldLeaseId, 'lease-expired')
  assert.equal(state.audits[1].payloadSnapshot.newLeaseId, state.plane().leaseId)
  assert.equal(state.audits[1].payloadSnapshot.oldStateVersion, 12)
  assert.equal(state.audits[1].payloadSnapshot.newStateVersion, 13)

  assert.deepEqual(await renewV3Authority(state.db, staleFence, { now }), {
    ok: false, code: 'AUTHORITY_STALE_OR_EXPIRED',
  })
  assert.deepEqual(await recoverExpiredSelfV3Authority(state.db, staleFence, { now }), {
    ok: false, code: 'RECOVERY_STALE_FENCE',
  })
  assert.deepEqual(await issueV3ExecutionBatch(state.db, staleFence, { now }), {
    ok: false, code: 'AUTHORITY_STALE_OR_EXPIRED',
  })
  assert.deepEqual(state.jobs, jobsBefore)
})

test('expired-self recovery rolls authority and stale-batch revocation back when success audit cannot persist', async () => {
  const state = fakeDb({
    ownerDeviceId: 'device-a', ownerEpoch: 5, leaseId: 'lease-expired',
    leaseExpiresAt: new Date(now.getTime() - 1), stateVersion: 12,
  }, { failAuditAction: 'RECOVER_EXPIRED_SELF_SUCCESS' })
  state.batches.push({
    id: 'batch-stale', controlPlaneId: 'plane-a', tenantId: 'tenant-a', storeId: 'store-a',
    ownerDeviceId: 'device-a', ownerEpoch: 5, stateVersion: 12, leaseId: 'lease-expired', mode: 'V3_ACTIVE',
    expiresAt: new Date(now.getTime() - 1), revokedAt: null, createdAt: new Date(now.getTime() - 60_000),
  })

  await assert.rejects(() => recoverExpiredSelfV3Authority(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 5,
    stateVersion: 12, leaseId: 'lease-expired',
  }, { now }), /AUDIT_WRITE_FAILED/)
  assert.equal(state.plane().leaseId, 'lease-expired')
  assert.equal(state.plane().stateVersion, 12)
  assert.equal(state.batches[0].revokedAt, null)
  assert.equal(state.audits.length, 0)
})

test('expired-self recovery rejects every unsafe eligibility state', async () => {
  const base = {
    ownerDeviceId: 'device-a', ownerEpoch: 5, leaseId: 'lease-a',
    leaseExpiresAt: new Date(now.getTime() - 1), stateVersion: 12,
  }
  const request = {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 5,
    stateVersion: 12, leaseId: 'lease-a',
  }
  const cases: Array<{ name: string; initial?: Record<string, unknown>; request?: Record<string, unknown>; code: string }> = [
    { name: 'live lease', initial: { leaseExpiresAt: new Date(now.getTime() + 1) }, code: 'RECOVERY_LEASE_NOT_EXPIRED' },
    { name: 'different owner', initial: { ownerDeviceId: 'device-b' }, code: 'RECOVERY_OWNER_MISMATCH' },
    { name: 'owner epoch mismatch', request: { ownerEpoch: 4 }, code: 'RECOVERY_STALE_FENCE' },
    { name: 'state version mismatch', request: { stateVersion: 11 }, code: 'RECOVERY_STALE_FENCE' },
    { name: 'lease mismatch', request: { leaseId: 'lease-old' }, code: 'RECOVERY_STALE_FENCE' },
    { name: 'active handoff', initial: { handoffRequestedAt: now }, code: 'RECOVERY_HANDOFF_ACTIVE' },
    { name: 'active quarantine', initial: { handoffQuarantineUntil: now }, code: 'RECOVERY_QUARANTINE_ACTIVE' },
    { name: 'wrong mode', initial: { mode: 'BLOCKED_UNKNOWN' }, code: 'MODE_NOT_V3_ACTIVE' },
  ]
  for (const value of cases) {
    const state = fakeDb({ ...base, ...value.initial })
    const result = await recoverExpiredSelfV3Authority(state.db, { ...request, ...value.request } as any, { now })
    assert.deepEqual(result, { ok: false, code: value.code }, value.name)
    assert.equal(state.plane().leaseId, (value.initial?.leaseId as string | undefined) ?? base.leaseId)
    assert.equal(state.audits.at(-1)?.actionType, 'RECOVER_EXPIRED_SELF_REJECTED')
    assert.equal(state.audits.at(-1)?.message, value.code)
  }

  const activeBatch = fakeDb(base)
  activeBatch.batches.push({
    id: 'batch-active', controlPlaneId: 'plane-a', tenantId: 'tenant-a', storeId: 'store-a',
    ownerDeviceId: 'device-a', ownerEpoch: 5, stateVersion: 12, leaseId: 'lease-a', mode: 'V3_ACTIVE',
    expiresAt: new Date(now.getTime() + 1), revokedAt: null, createdAt: now,
  })
  assert.deepEqual(await recoverExpiredSelfV3Authority(activeBatch.db, request, { now }), {
    ok: false, code: 'RECOVERY_ACTIVE_BATCH',
  })
  assert.equal(activeBatch.batches[0].revokedAt, null)
})

test('enrolled original device continues the same fence before its old batch expires', async () => {
  const state = fakeDb({
    ownerDeviceId: 'device-a', ownerEpoch: 5, leaseId: 'lease-a',
    leaseExpiresAt: new Date(now.getTime() - 1), stateVersion: 12,
  }, { liveRecoveryDevice: 'device-a' })
  const request = {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a',
    ownerEpoch: 5, stateVersion: 12, leaseId: 'lease-a',
  }
  const original = {
    id: 'batch-old', controlPlaneId: 'plane-a', tenantId: 'tenant-a', storeId: 'store-a',
    ownerDeviceId: 'device-a', ownerEpoch: 5, stateVersion: 11, leaseId: 'lease-a', mode: 'V3_ACTIVE',
    expiresAt: new Date(now.getTime() + 13 * 60_000), revokedAt: null, createdAt: new Date(now.getTime() - 90_000),
  }
  state.batches.push(structuredClone(original))
  const otherStore = await recoverExpiredSelfV3Authority(state.db, request, {
    now, sameFenceContinuation: { ...request, tokenVersion: 1, presentedVersion: 1, continuationEnabled: true, storeId: 'other-store' },
  })
  assert.deepEqual(otherStore, { ok: false, code: 'RECOVERY_ACTIVE_BATCH' })
  const pilot = { ...request, tokenVersion: 1, presentedVersion: 1, continuationEnabled: true }
  for (const inactive of [{ ...pilot, ownerEpoch: 4 }, { ...pilot, continuationEnabled: false }]) {
    assert.deepEqual(await recoverExpiredSelfV3Authority(state.db, request, { now, sameFenceContinuation: inactive }),
      { ok: false, code: 'RECOVERY_ACTIVE_BATCH' })
  }
  const jobsBefore = structuredClone(state.jobs)
  const recovery = await recoverExpiredSelfV3Authority(state.db, request, { now, sameFenceContinuation: pilot })
  assert.ok(recovery.ok)
  assert.equal(recovery.value.controlPlane.leaseId, 'lease-a')
  assert.equal(recovery.value.controlPlane.ownerEpoch, 5)
  assert.equal(recovery.value.controlPlane.stateVersion, 13)
  assert.equal(recovery.value.controlPlane.leaseExpiresAt, new Date(now.getTime() + 120_000).toISOString())
  assert.deepEqual(state.batches, [original])
  assert.deepEqual(state.jobs, jobsBefore)
  assert.equal(state.audits.at(-1)?.message, 'RECOVERY_CONTINUED_SAME_FENCE')
  const old = await issueV3ExecutionBatch(state.db, request, { now })
  assert.deepEqual(old, { ok: false, code: 'AUTHORITY_STALE_OR_EXPIRED' })
  const next = await issueV3ExecutionBatch(state.db, { ...request, stateVersion: 13 }, { now })
  assert.ok(next.ok)
  assert.equal(next.value.batch.leaseId, original.leaseId)
  assert.equal(next.value.batch.ownerEpoch, original.ownerEpoch)
  assert.equal(state.batches[0].revokedAt, null)
})

test('same-fence continuation fails closed for revoked devices and all conflicting unexpired projections', async () => {
  const base = {
    ownerDeviceId: 'device-a', ownerEpoch: 5, leaseId: 'lease-a',
    leaseExpiresAt: new Date(now.getTime() - 1), stateVersion: 12,
  }
  const request = {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a',
    ownerEpoch: 5, stateVersion: 12, leaseId: 'lease-a',
  }
  const sameFenceContinuation = { ...request, tokenVersion: 1, presentedVersion: 1, continuationEnabled: true }
  const revoked = fakeDb(base, { liveRecoveryDevice: null })
  assert.deepEqual(await recoverExpiredSelfV3Authority(revoked.db, request, { now, sameFenceContinuation }), {
    ok: false, code: 'RECOVERY_DEVICE_NOT_ACTIVE',
  })
  const expiredToken = fakeDb(base, { liveRecoveryDevice: 'device-a', recoveryTokenExpired: true })
  assert.deepEqual(await recoverExpiredSelfV3Authority(expiredToken.db, request, { now, sameFenceContinuation }), {
    ok: false, code: 'RECOVERY_DEVICE_NOT_ACTIVE',
  })
  const matching = {
    id: 'batch-old', controlPlaneId: 'plane-a', tenantId: 'tenant-a', storeId: 'store-a',
    ownerDeviceId: 'device-a', ownerEpoch: 5, stateVersion: 11, leaseId: 'lease-a', mode: 'V3_ACTIVE',
    expiresAt: new Date(now.getTime() + 60_000), revokedAt: null, createdAt: new Date(now.getTime() - 90_000),
  }
  const conflicts = [
    { ownerDeviceId: 'device-b' }, { ownerEpoch: 4 }, { leaseId: 'lease-b' }, { mode: 'V3_DRAINING' },
    { stateVersion: 14 }, { tenantId: 'tenant-other' }, { storeId: 'store-other' },
    { createdAt: new Date(now.getTime() - 150_000) },
    { revokedAt: new Date(now.getTime() - 1), ownerDeviceId: 'device-b' }, { revokedAt: new Date(now.getTime() - 1) },
  ]
  for (const conflict of conflicts) {
    const state = fakeDb(base, { liveRecoveryDevice: 'device-a' })
    state.batches.push(matching, { ...matching, id: 'older-conflict', expiresAt: new Date(now.getTime() + 1), ...conflict })
    const before = structuredClone(state.batches)
    assert.deepEqual(await recoverExpiredSelfV3Authority(state.db, request, { now, sameFenceContinuation }), {
      ok: false, code: 'RECOVERY_ACTIVE_BATCH',
    })
    assert.equal(state.plane().stateVersion, 12)
    assert.deepEqual(state.batches, before)
  }
})

test('a rotated credential cannot renew or replenish a lease continued under the enrolled credential', async () => {
  const device = { liveRecoveryDevice: 'device-a', liveRecoveryTokenVersion: 1 }
  const state = fakeDb({
    ownerDeviceId: 'device-a', ownerEpoch: 5, leaseId: 'lease-a',
    leaseExpiresAt: new Date(now.getTime() - 1), stateVersion: 12,
  }, device)
  const request = {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a',
    ownerEpoch: 5, stateVersion: 12, leaseId: 'lease-a',
  }
  const enrolled = { ...request, tokenVersion: 1, presentedVersion: 1, continuationEnabled: true }
  state.batches.push({
    id: 'batch-old', controlPlaneId: 'plane-a', ...request, ownerDeviceId: request.deviceId,
    stateVersion: 11, mode: 'V3_ACTIVE', expiresAt: new Date(now.getTime() + 60_000),
    revokedAt: null, createdAt: new Date(now.getTime() - 90_000),
  })
  const recovered = await recoverExpiredSelfV3Authority(state.db, request, { now, sameFenceContinuation: enrolled })
  assert.ok(recovered.ok)
  const fence = { ...request, stateVersion: recovered.value.controlPlane.stateVersion }
  const denied = { ok: false, code: 'AUTHORITY_STALE_OR_EXPIRED' }
  const disabled = { ...enrolled, continuationEnabled: false }
  assert.deepEqual(await issueV3ExecutionBatch(state.db, fence, { now, pilotCredential: disabled }), denied)
  assert.deepEqual(await renewV3Authority(state.db, fence, { now, pilotCredential: disabled }), denied)
  device.liveRecoveryTokenVersion = 2
  const rotated = { ...enrolled, presentedVersion: 2 }
  assert.deepEqual(await issueV3ExecutionBatch(state.db, fence, { now, pilotCredential: enrolled }), denied)
  assert.deepEqual(await issueV3ExecutionBatch(state.db, fence, { now, pilotCredential: rotated }), denied)
  assert.deepEqual(await renewV3Authority(state.db, fence, { now, pilotCredential: rotated }), denied)
  const rolledBack = { ...rotated, continuationEnabled: false }
  assert.deepEqual(await issueV3ExecutionBatch(state.db, fence, { now, pilotCredential: rolledBack }), denied)
  assert.deepEqual(await renewV3Authority(state.db, fence, { now, pilotCredential: rolledBack }), denied)
  assert.equal(state.batches.length, 1)
  assert.equal(state.plane().stateVersion, 13)
})

test('two concurrent expired-self recoveries allow exactly one winner', async () => {
  const state = fakeDb({
    ownerDeviceId: 'device-a', ownerEpoch: 5, leaseId: 'lease-expired',
    leaseExpiresAt: new Date(now.getTime() - 1), stateVersion: 12,
  })
  const request = {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 5,
    stateVersion: 12, leaseId: 'lease-expired',
  }
  const results = await Promise.all([
    recoverExpiredSelfV3Authority(state.db, request, { now }),
    recoverExpiredSelfV3Authority(state.db, request, { now }),
  ])
  assert.equal(results.filter(({ ok }) => ok).length, 1)
  assert.deepEqual(results.filter(({ ok }) => !ok), [{ ok: false, code: 'RECOVERY_STALE_FENCE' }])
  assert.equal(state.plane().ownerEpoch, 5)
  assert.equal(state.plane().stateVersion, 13)
  assert.equal(state.audits.filter((row) => row.actionType === 'RECOVER_EXPIRED_SELF_SUCCESS').length, 1)
  assert.equal(state.audits.filter((row) => row.actionType === 'RECOVER_EXPIRED_SELF_REJECTED').length, 1)
})

test('row lock makes a late old-fence batch visible before expired-self recovery can succeed', async () => {
  let enteredCreate!: () => void
  let releaseCreate!: () => void
  const createEntered = new Promise<void>((resolve) => { enteredCreate = resolve })
  const createBlocked = new Promise<void>((resolve) => { releaseCreate = resolve })
  const state = fakeDb({
    ownerDeviceId: 'device-a', ownerEpoch: 5, leaseId: 'lease-expiring',
    leaseExpiresAt: new Date(now.getTime() - 1), stateVersion: 12,
  }, {
    serializeRowLocks: true,
    beforeBatchCreate: async () => { enteredCreate(); await createBlocked },
  })
  const request = {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 5,
    stateVersion: 12, leaseId: 'lease-expiring',
  }

  const issue = issueV3ExecutionBatch(state.db, request, { now: new Date(now.getTime() - 2) })
  await createEntered
  const recover = recoverExpiredSelfV3Authority(state.db, request, { now })
  await new Promise((resolve) => setImmediate(resolve))
  releaseCreate()

  assert.equal((await issue).ok, true)
  assert.deepEqual(await recover, { ok: false, code: 'RECOVERY_ACTIVE_BATCH' })
  assert.equal(state.plane().leaseId, 'lease-expiring')
  assert.equal(state.plane().stateVersion, 12)
  assert.equal(state.batches.length, 1)
  assert.equal(state.batches[0].revokedAt, null)
  assert.equal(state.rowLockQueries.length, 2)
  assert.ok(state.rowLockQueries.every((query) => query.includes('V3PrintControlPlane') && query.includes('FOR UPDATE')))
})

test('mode transitions require BLOCKED_UNKNOWN and controlled handoff quarantines before epoch advance', async () => {
  const state = fakeDb({ mode: 'V2_ACTIVE' })
  const illegal = await transitionV3PrintMode(state.db, { tenantId: 'tenant-a', storeId: 'store-a', expectedStateVersion: 1, nextMode: 'V3_ACTIVE' }, now)
  assert.deepEqual(illegal, { ok: false, code: 'ILLEGAL_MODE_TRANSITION' })
  assert.equal((await transitionV3PrintMode(state.db, { tenantId: 'tenant-a', storeId: 'store-a', expectedStateVersion: 1, nextMode: 'V2_DRAINING' }, now)).ok, true)
  assert.equal((await transitionV3PrintMode(state.db, { tenantId: 'tenant-a', storeId: 'store-a', expectedStateVersion: 2, nextMode: 'BLOCKED_UNKNOWN' }, now)).ok, true)
  assert.equal((await transitionV3PrintMode(state.db, { tenantId: 'tenant-a', storeId: 'store-a', expectedStateVersion: 3, nextMode: 'V3_ACTIVE' }, now)).ok, true)
  const before = state.plane().ownerEpoch
  const handoff = { tenantId: 'tenant-a', storeId: 'store-a', actorUserId: 'user-owner', intendedOwnerDeviceId: 'device-new', confirmationId: 'confirm-0001' }
  assert.equal((await controlledV3OwnerHandoff(state.db, { ...handoff, expectedStateVersion: 4 }, now)).ok, true)
  assert.equal(state.plane().ownerEpoch, before)
  assert.equal(state.plane().mode, 'BLOCKED_UNKNOWN')
  assert.equal(state.plane().ownerDeviceId, 'device-new')
  assert.match(state.plane().leaseId, /^handoff:[0-9a-f]{64}$/)
  assert.equal((await controlledV3OwnerHandoff(state.db, { ...handoff, expectedStateVersion: 5 }, new Date(now.getTime() + 1))).ok, true)
  assert.equal(state.plane().ownerEpoch, before + 1)
  assert.equal(state.plane().ownerDeviceId, 'device-new')
  assert.equal(state.audits.length, 2)
  assert.deepEqual(state.audits.map(row => row.payloadSnapshot.action), ['QUARANTINE_STARTED', 'HANDOFF_CONFIRMED'])
  assert.equal(state.audits[1].userId, 'user-owner')
  assert.equal(state.audits[1].payloadSnapshot.previousOwnerDeviceId, null)
  assert.equal(state.audits[1].payloadSnapshot.intendedOwnerDeviceId, 'device-new')
})

test('owner release enters BLOCKED_UNKNOWN and revokes the active execution batch', async () => {
  const leaseExpiresAt = new Date(now.getTime() + 120_000)
  const state = fakeDb({ ownerDeviceId: 'device-a', ownerEpoch: 3, leaseId: 'lease-a', leaseExpiresAt, stateVersion: 5 })
  await issueV3ExecutionBatch(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 3, leaseId: 'lease-a', stateVersion: 5,
  }, { now })
  const released = await releaseV3Authority(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 3, leaseId: 'lease-a', stateVersion: 5,
  }, now)
  assert.equal(released.ok, true)
  assert.equal(state.plane().mode, 'BLOCKED_UNKNOWN')
  assert.equal(state.plane().ownerDeviceId, null)
  assert.equal(state.batches[0].revokedAt?.toISOString(), now.toISOString())
})

test('finalized handoff prebinds only the intended owner and does not advance epoch again on acquisition', async () => {
  const state = fakeDb({ ownerDeviceId: 'device-old', ownerEpoch: 4, leaseId: 'lease-old', leaseExpiresAt: new Date(now.getTime() + 120_000) })
  const request = { tenantId: 'tenant-a', storeId: 'store-a', actorUserId: 'user-owner', intendedOwnerDeviceId: 'device-new', confirmationId: 'confirm-0001' }
  await controlledV3OwnerHandoff(state.db, { ...request, expectedStateVersion: 1 }, now)
  await controlledV3OwnerHandoff(state.db, { ...request, expectedStateVersion: 2 }, new Date(now.getTime() + 120_001))
  assert.equal(state.plane().ownerDeviceId, 'device-new')
  assert.equal(state.plane().ownerEpoch, 5)
  assert.equal((await transitionV3PrintMode(state.db, { tenantId: 'tenant-a', storeId: 'store-a', expectedStateVersion: 3, nextMode: 'V3_ACTIVE' }, new Date(now.getTime() + 120_002))).ok, true)
  assert.deepEqual(await acquireV3Authority(state.db, { tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-other' }, { now: new Date(now.getTime() + 120_003) }),
    { ok: false, code: 'OWNER_ALREADY_ACTIVE' })
  assert.equal((await acquireV3Authority(state.db, { tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-new' }, { now: new Date(now.getTime() + 120_003) })).ok, true)
  assert.equal(state.plane().ownerEpoch, 5)
  assert.ok(state.plane().leaseId)
})

test('Ops finalization preserves a completed controlled handoff but rejects unaudited prebinding', async () => {
  const state = fakeDb({ ownerDeviceId: 'device-old', ownerEpoch: 4, leaseId: 'lease-old', leaseExpiresAt: new Date(now.getTime() + 120_000) })
  const handoff = { tenantId: 'tenant-a', storeId: 'store-a', actorUserId: 'user-owner', intendedOwnerDeviceId: 'device-new', confirmationId: 'confirm-0001' }
  await controlledV3OwnerHandoff(state.db, { ...handoff, expectedStateVersion: 1 }, now)
  const finalizedAt = new Date(now.getTime() + 120_001)
  await controlledV3OwnerHandoff(state.db, { ...handoff, expectedStateVersion: 2 }, finalizedAt)
  assert.equal(state.audits.at(-1)?.message, 'HANDOFF_CONFIRMED')
  assert.equal(state.audits.at(-1)?.payloadSnapshot.intendedOwnerDeviceId, state.plane().ownerDeviceId)
  assert.equal(state.audits.at(-1)?.payloadSnapshot.ownerEpoch, state.plane().ownerEpoch)
  assert.equal(state.audits.at(-1)?.payloadSnapshot.stateVersion, state.plane().stateVersion)

  const readable = await readOpsPrintModeState(state.db, { tenantId: 'tenant-a', storeId: 'store-a' }, finalizedAt)
  assert.equal(readable.actions.finalizeV3Active, true)
  const result = await runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 3, action: 'FINALIZE_V3_ACTIVE',
  }, finalizedAt)
  assert.equal(result.ok, true)
  assert.equal(state.plane().mode, 'V3_ACTIVE')
  assert.equal(state.plane().ownerDeviceId, 'device-new')
  assert.equal(state.plane().ownerEpoch, 5)

  const unaudited = fakeDb({
    mode: 'BLOCKED_UNKNOWN', ownerDeviceId: 'device-new', ownerEpoch: 5, leaseId: 'lease-new',
    leaseExpiresAt: new Date(finalizedAt.getTime() + 60_000), stateVersion: 3,
  })
  const denied = await runOpsPrintModeAction(unaudited.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 3, action: 'FINALIZE_V3_ACTIVE',
  }, finalizedAt)
  assert.equal(denied.ok, false)
  if (!denied.ok) assert.equal(denied.code, 'OWNER_RELEASE_REQUIRED')
  assert.equal(unaudited.plane().mode, 'BLOCKED_UNKNOWN')
})

test('handoff confirmation is bound to the intended owner and confirmation identity', async () => {
  const state = fakeDb({ ownerDeviceId: 'device-old', ownerEpoch: 4, leaseId: 'lease-old', leaseExpiresAt: new Date(now.getTime() + 120_000) })
  const request = { tenantId: 'tenant-a', storeId: 'store-a', actorUserId: 'user-owner', intendedOwnerDeviceId: 'device-new', confirmationId: 'confirm-0001' }
  await controlledV3OwnerHandoff(state.db, { ...request, expectedStateVersion: 1 }, now)
  const afterStart = state.plane()
  assert.deepEqual(await controlledV3OwnerHandoff(state.db, {
    ...request, intendedOwnerDeviceId: 'device-other', expectedStateVersion: 2,
  }, new Date(now.getTime() + 120_001)), { ok: false, code: 'CONCURRENT_STATE_CHANGE' })
  assert.deepEqual(await controlledV3OwnerHandoff(state.db, {
    ...request, confirmationId: 'confirm-other', expectedStateVersion: 2,
  }, new Date(now.getTime() + 120_001)), { ok: false, code: 'CONCURRENT_STATE_CHANGE' })
  assert.deepEqual(state.plane(), afterStart)
})

test('handoff state and authority roll back when durable audit insertion fails', async () => {
  const initial = { ownerDeviceId: 'device-old', ownerEpoch: 4, leaseId: 'lease-old', leaseExpiresAt: new Date(now.getTime() + 120_000) }
  const state = fakeDb(initial, { failAudit: true })
  const before = state.plane()
  await assert.rejects(controlledV3OwnerHandoff(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', expectedStateVersion: 1, actorUserId: 'user-owner',
    intendedOwnerDeviceId: 'device-new', confirmationId: 'confirm-0001',
  }, now), /AUDIT_WRITE_FAILED/)
  assert.deepEqual(state.plane(), before)
  assert.equal(state.audits.length, 0)
})

test('Ops route access helpers reject unauthenticated, mismatched and client-overridden scope', async () => {
  let lookupScope: { tenantId: string; storeId: string } | null = null
  const unauthorized = await resolveOpsPrintStoreAccess({}, { tenantId: 'tenant-a', storeId: 'store-a' }, {
    authenticate: async () => false,
    findActiveStore: async (scope) => { lookupScope = scope; return null },
  })
  assert.deepEqual(unauthorized, { ok: false, code: 'FORBIDDEN' })
  assert.equal(lookupScope, null)

  const mismatched = await resolveOpsPrintStoreAccess({}, { tenantId: 'tenant-a', storeId: 'store-a' }, {
    authenticate: async () => ({ id: 'ops-a', role: 'OPS_ADMIN' }),
    findActiveStore: async (scope) => { lookupScope = scope; return { id: 'store-a', tenantId: 'tenant-b', code: 'B' } },
  })
  assert.deepEqual(mismatched, { ok: false, code: 'STORE_NOT_FOUND' })
  assert.deepEqual(lookupScope, { tenantId: 'tenant-a', storeId: 'store-a' })

  const authorized = await resolveOpsPrintStoreAccess({}, { tenantId: 'tenant-a', storeId: 'store-a' }, {
    authenticate: async () => ({ id: 'ops-a', role: 'OPS_ADMIN' }),
    findActiveStore: async () => ({ id: 'store-a', tenantId: 'tenant-a', code: 'STORE-A' }),
  })
  assert.equal(authorized.ok, true)
  assert.deepEqual(parseOpsPrintModeCommand({
    action: 'START_ACTIVATION', confirmed: true, expectedStateVersion: 1,
  }), { ok: true, value: { action: 'START_ACTIVATION', confirmed: true, expectedStateVersion: 1 } })
  for (const override of ['tenantId', 'storeId', 'ownerDeviceId']) {
    assert.deepEqual(parseOpsPrintModeCommand({
      action: 'START_ACTIVATION', confirmed: true, expectedStateVersion: 1, [override]: 'attacker-value',
    }), { ok: false, code: 'INVALID_SCOPE_INPUT' })
  }
})

test('Ops mutation metadata requires same-origin browser JSON requests', () => {
  const request = (headers: Record<string, string>) => ({
    url: 'https://ops.example.test/api/ops/tenants/tenant-a/stores/store-a/v3-print-control-plane',
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
  })
  assert.deepEqual(validateOpsPrintMutationRequest(request({
    'content-type': 'application/json', origin: 'https://ops.example.test', 'sec-fetch-site': 'same-origin',
  })), { ok: true })
  assert.deepEqual(validateOpsPrintMutationRequest(request({
    'content-type': 'text/plain', origin: 'https://ops.example.test', 'sec-fetch-site': 'same-origin',
  })), { ok: false, code: 'INVALID_CONTENT_TYPE' })
  assert.deepEqual(validateOpsPrintMutationRequest(request({
    'content-type': 'application/json', origin: 'https://attacker.invalid', 'sec-fetch-site': 'cross-site',
  })), { ok: false, code: 'INVALID_REQUEST_ORIGIN' })
  assert.deepEqual(validateOpsPrintMutationRequest(request({
    'content-type': 'application/json', origin: 'https://ops.example.test',
  })), { ok: false, code: 'INVALID_REQUEST_ORIGIN' })
})

test('Ops activation persists every legal gate and never auto-exits BLOCKED_UNKNOWN', async () => {
  const state = fakeDb({ mode: 'V2_ACTIVE' })
  const start = await runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 1, action: 'START_ACTIVATION',
  }, now)
  assert.equal(start.ok, true)
  assert.equal(state.plane().mode, 'V2_DRAINING')

  const tooEarly = await runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 2, action: 'ENTER_MANUAL_REVIEW',
  }, now)
  assert.equal(tooEarly.ok, false)
  if (!tooEarly.ok) assert.equal(tooEarly.code, 'V2_DRAIN_WINDOW_ACTIVE')
  assert.equal(state.plane().mode, 'V2_DRAINING')

  const review = await runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 2, action: 'ENTER_MANUAL_REVIEW',
  }, afterV2Drain)
  assert.equal(review.ok, true)
  assert.equal(state.plane().mode, 'BLOCKED_UNKNOWN')
  assert.equal(state.plane().stateVersion, 3)

  const finish = await runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 3, action: 'FINALIZE_V3_ACTIVE',
  }, afterV2Drain)
  assert.equal(finish.ok, true)
  assert.equal(state.plane().mode, 'V3_ACTIVE')
  assert.equal(state.plane().stateVersion, 4)
  assert.equal(state.audits.length, 3)
  assert.equal(state.audits[0].actionType, 'V3_PRINT_MODE_OPERATOR_CONFIRMATION')
  assert.equal(state.audits[0].payloadSnapshot.operatorAdminId, 'ops-admin-a')
  assert.deepEqual(state.audits.map((row) => row.payloadSnapshot.requestedTransition), [
    { fromMode: 'V2_ACTIVE', toMode: 'V2_DRAINING' },
    { fromMode: 'V2_DRAINING', toMode: 'BLOCKED_UNKNOWN' },
    { fromMode: 'BLOCKED_UNKNOWN', toMode: 'V3_ACTIVE' },
  ])
  assert.equal(state.transactionOptions.filter((value) => value?.isolationLevel === 'Serializable').length, 4)
})

test('Ops activation cannot leave V2_DRAINING while old V2 work remains', async () => {
  const state = fakeDb({ mode: 'V2_DRAINING', stateVersion: 2 }, { jobs: [{
    id: 'v2-job', tenantId: 'tenant-a', storeId: 'store-a', schemaVersion: 2,
    status: 'EXECUTING', effectBoundary: 'CROSSING_UNKNOWN',
  }] })
  const result = await runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 2, action: 'ENTER_MANUAL_REVIEW',
  }, afterV2Drain)
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.code, 'V2_DRAIN_NOT_COMPLETE')
  assert.equal(state.plane().mode, 'V2_DRAINING')
  assert.equal(state.audits.length, 0)
})

test('Ops V2 drain proof covers schema 1/2 pending, claimed, executing and unknown facts', async () => {
  const blockers = [
    { schemaVersion: 1, status: 'PENDING', effectBoundary: null },
    { schemaVersion: 2, status: 'CLAIMED', effectBoundary: 'NOT_CROSSED' },
    { schemaVersion: 1, status: 'EXECUTING', effectBoundary: 'NOT_CROSSED' },
    { schemaVersion: 2, status: 'SUCCEEDED', effectBoundary: 'CROSSING_UNKNOWN' },
  ]
  for (const [index, blocker] of blockers.entries()) {
    const state = fakeDb({ mode: 'V2_DRAINING', stateVersion: 2 }, { jobs: [{
      id: `v2-job-${index}`, tenantId: 'tenant-a', storeId: 'store-a', ...blocker,
    }] })
    const result = await runOpsPrintModeAction(state.db, {
      tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
      expectedStateVersion: 2, action: 'ENTER_MANUAL_REVIEW',
    }, afterV2Drain)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.code, 'V2_DRAIN_NOT_COMPLETE')
    assert.equal(state.plane().mode, 'V2_DRAINING')
  }
})

test('Ops final actions re-check durable execution facts inside the serializable command', async () => {
  const activation = fakeDb({ mode: 'BLOCKED_UNKNOWN', stateVersion: 3 }, { jobs: [{
    id: 'late-v2-pending', tenantId: 'tenant-a', storeId: 'store-a', schemaVersion: 1,
    status: 'PENDING', effectBoundary: null,
  }] })
  const activate = await runOpsPrintModeAction(activation.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 3, action: 'FINALIZE_V3_ACTIVE',
  }, afterV2Drain)
  assert.equal(activate.ok, false)
  if (!activate.ok) assert.equal(activate.code, 'V2_DRAIN_NOT_COMPLETE')
  assert.equal(activation.plane().mode, 'BLOCKED_UNKNOWN')

  const deactivation = fakeDb({ mode: 'BLOCKED_UNKNOWN', stateVersion: 3 }, { jobs: [{
    id: 'late-v2-unknown', tenantId: 'tenant-a', storeId: 'store-a', schemaVersion: 2,
    status: 'FAILED', effectBoundary: 'CROSSING_UNKNOWN',
  }] })
  const deactivate = await runOpsPrintModeAction(deactivation.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 3, action: 'FINALIZE_V2_ACTIVE',
  }, afterV2Drain)
  assert.equal(deactivate.ok, false)
  if (!deactivate.ok) assert.equal(deactivate.code, 'V2_EXECUTION_AMBIGUOUS')
  assert.equal(deactivation.plane().mode, 'BLOCKED_UNKNOWN')
})

test('Ops V3 drain proof blocks executable schema-3 facts but excludes durably HELD intents', async () => {
  const blockers = [
    { status: 'PENDING', completedAt: null, resultMessage: null, effectBoundary: 'NOT_CROSSED' },
    { status: 'CLAIMED', completedAt: null, resultMessage: 'V3_CLAIM:device-a:1:batch-a', effectBoundary: 'NOT_CROSSED' },
    { status: 'EXECUTING', completedAt: null, resultMessage: null, effectBoundary: 'NOT_CROSSED' },
    { status: 'FAILED', completedAt: now, resultMessage: null, effectBoundary: 'CROSSING_UNKNOWN' },
  ]
  for (const [index, blocker] of blockers.entries()) {
    const active = fakeDb({ mode: 'V3_ACTIVE', stateVersion: 2 }, { jobs: [{
      id: `active-v3-job-${index}`, tenantId: 'tenant-a', storeId: 'store-a', schemaVersion: 3, ...blocker,
    }] })
    const start = await runOpsPrintModeAction(active.db, {
      tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
      expectedStateVersion: 2, action: 'START_DEACTIVATION',
    }, afterV2Drain)
    assert.equal(start.ok, false)
    if (!start.ok) assert.equal(start.code, 'V3_DRAIN_NOT_COMPLETE')
    assert.equal(active.plane().mode, 'V3_ACTIVE')
    assert.equal(active.audits.length, 0)

    const blocked = fakeDb({ mode: 'BLOCKED_UNKNOWN', stateVersion: 3 }, { jobs: [{
      id: `blocked-v3-job-${index}`, tenantId: 'tenant-a', storeId: 'store-a', schemaVersion: 3, ...blocker,
    }] })
    const reactivate = await runOpsPrintModeAction(blocked.db, {
      tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
      expectedStateVersion: 3, action: 'FINALIZE_V3_ACTIVE',
    }, afterV2Drain)
    assert.equal(reactivate.ok, false)
    if (!reactivate.ok) assert.equal(reactivate.code, 'V3_EXECUTION_AMBIGUOUS')
    assert.equal(blocked.plane().mode, 'BLOCKED_UNKNOWN')
    assert.equal(blocked.audits.length, 0)

    const state = fakeDb({ mode: 'BLOCKED_UNKNOWN', stateVersion: 3 }, { jobs: [{
      id: `v3-job-${index}`, tenantId: 'tenant-a', storeId: 'store-a', schemaVersion: 3, ...blocker,
    }] })
    const result = await runOpsPrintModeAction(state.db, {
      tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
      expectedStateVersion: 3, action: 'FINALIZE_V2_ACTIVE',
    }, afterV2Drain)
    assert.equal(result.ok, false)
    if (!result.ok) assert.equal(result.code, 'V3_DRAIN_NOT_COMPLETE')
    assert.equal(state.plane().mode, 'BLOCKED_UNKNOWN')
    assert.equal(state.audits.length, 0)
  }

  const held = fakeDb({ mode: 'BLOCKED_UNKNOWN', stateVersion: 3 }, { jobs: [{
    id: 'v3-held', tenantId: 'tenant-a', storeId: 'store-a', schemaVersion: 3,
    status: 'PENDING', completedAt: null, resultMessage: 'V3_DURABLY_HELD', effectBoundary: 'NOT_CROSSED',
  }] })
  const state = await readOpsPrintModeState(held.db, { tenantId: 'tenant-a', storeId: 'store-a' }, afterV2Drain)
  assert.deepEqual(state.v3Queue, { pending: 0, claimed: 0, executing: 0, crossingUnknown: 0 })
  assert.equal(state.actions.finalizeV2Active, true)
  assert.equal(state.actions.finalizeV3Active, true)

  const activeHeld = fakeDb({ mode: 'V3_ACTIVE', stateVersion: 2 }, { jobs: held.jobs })
  const activeState = await readOpsPrintModeState(activeHeld.db, { tenantId: 'tenant-a', storeId: 'store-a' }, afterV2Drain)
  assert.equal(activeState.actions.startDeactivation, true)
})

test('Ops mode action rejects stale CAS and unsafe authority state', async () => {
  const stale = fakeDb({ mode: 'V2_ACTIVE', stateVersion: 3 })
  const staleResult = await runOpsPrintModeAction(stale.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 2, action: 'START_ACTIVATION',
  }, now)
  assert.equal(staleResult.ok, false)
  if (!staleResult.ok) assert.equal(staleResult.code, 'CONCURRENT_STATE_CHANGE')
  assert.equal(staleResult.controlPlane.mode, 'V2_ACTIVE')
  assert.equal(staleResult.controlPlane.stateVersion, 3)
  assert.equal(stale.audits.length, 0)

  const owned = fakeDb({
    mode: 'V2_ACTIVE', ownerDeviceId: 'device-a', leaseId: 'lease-a', leaseExpiresAt: new Date(now.getTime() + 60_000),
  })
  const ownedResult = await runOpsPrintModeAction(owned.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 1, action: 'START_ACTIVATION',
  }, now)
  assert.equal(ownedResult.ok, false)
  if (!ownedResult.ok) assert.equal(ownedResult.code, 'OWNER_RELEASE_REQUIRED')
  assert.equal(owned.plane().mode, 'V2_ACTIVE')

  const batched = fakeDb({ mode: 'BLOCKED_UNKNOWN' })
  batched.batches.push({
    id: 'batch-active', controlPlaneId: 'plane-a', tenantId: 'tenant-a', storeId: 'store-a',
    ownerDeviceId: 'device-a', ownerEpoch: 1, stateVersion: 1, leaseId: 'lease-a', mode: 'V3_ACTIVE',
    expiresAt: new Date(now.getTime() + 60_000), revokedAt: null, createdAt: now,
  })
  const batchResult = await runOpsPrintModeAction(batched.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 1, action: 'FINALIZE_V2_ACTIVE',
  }, now)
  assert.equal(batchResult.ok, false)
  if (!batchResult.ok) assert.equal(batchResult.code, 'ACTIVE_EXECUTION_BATCH')
  assert.equal(batched.plane().mode, 'BLOCKED_UNKNOWN')
})

test('Ops deactivation enters draining before Desktop safely releases authority and preserves every manual gate', async () => {
  const leaseExpiresAt = new Date(now.getTime() + 120_000)
  const state = fakeDb({ mode: 'V3_ACTIVE', ownerDeviceId: 'device-a', ownerEpoch: 3, leaseId: 'lease-a', leaseExpiresAt })
  await issueV3ExecutionBatch(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 3, leaseId: 'lease-a', stateVersion: 1,
  }, { now })
  const start = await runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'SUPER_ADMIN',
    expectedStateVersion: 1, action: 'START_DEACTIVATION',
  }, now)
  assert.equal(start.ok, true)
  assert.equal(state.plane().mode, 'V3_DRAINING')
  assert.equal(state.plane().stateVersion, 2)
  assert.equal(state.plane().ownerDeviceId, 'device-a')
  assert.equal(state.batches[0].revokedAt, null)

  const released = await releaseV3Authority(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a', ownerEpoch: 3, leaseId: 'lease-a', stateVersion: 2,
  }, now)
  assert.equal(released.ok, true)
  assert.equal(state.plane().mode, 'BLOCKED_UNKNOWN')
  assert.equal(state.plane().ownerDeviceId, null)
  assert.equal(state.batches[0].revokedAt?.toISOString(), now.toISOString())

  const finish = await runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'SUPER_ADMIN',
    expectedStateVersion: 3, action: 'FINALIZE_V2_ACTIVE',
  }, now)
  assert.equal(finish.ok, true)
  assert.equal(state.plane().mode, 'V2_ACTIVE')
  assert.equal(state.plane().stateVersion, 4)
  assert.deepEqual(state.audits.map((row) => row.payloadSnapshot.requestedTransition), [
    { fromMode: 'V3_ACTIVE', toMode: 'V3_DRAINING' },
    { fromMode: 'BLOCKED_UNKNOWN', toMode: 'V2_ACTIVE' },
  ])

  const releasedState = fakeDb({ mode: 'V3_ACTIVE', stateVersion: 1 })
  const drain = await runOpsPrintModeAction(releasedState.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'SUPER_ADMIN',
    expectedStateVersion: 1, action: 'START_DEACTIVATION',
  }, now)
  assert.equal(drain.ok, true)
  assert.equal(releasedState.plane().mode, 'V3_DRAINING')
  const review = await runOpsPrintModeAction(releasedState.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'SUPER_ADMIN',
    expectedStateVersion: 2, action: 'ENTER_MANUAL_REVIEW',
  }, now)
  assert.equal(review.ok, true)
  assert.equal(releasedState.plane().mode, 'BLOCKED_UNKNOWN')
})

test('Ops transition never starts when durable operator confirmation cannot be recorded', async () => {
  const state = fakeDb({ mode: 'V2_ACTIVE' }, { failAudit: true })
  await assert.rejects(runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 1, action: 'START_ACTIVATION',
  }, now), /AUDIT_WRITE_FAILED/)
  assert.equal(state.plane().mode, 'V2_ACTIVE')
  assert.equal(state.plane().stateVersion, 1)
})

test('Ops transition CAS failure rolls back the SUCCESS confirmation audit', async () => {
  const state = fakeDb({ mode: 'V2_ACTIVE' }, { failModeCasAfterAudit: true })
  const result = await runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 1, action: 'START_ACTIVATION',
  }, now)
  assert.equal(result.ok, false)
  if (!result.ok) assert.equal(result.code, 'CONCURRENT_STATE_CHANGE')
  assert.equal(state.plane().mode, 'V2_ACTIVE')
  assert.equal(state.plane().stateVersion, 1)
  assert.equal(state.audits.length, 0)
})

test('Ops serializable conflict fails closed and reports current authoritative state', async () => {
  const state = fakeDb({ mode: 'V2_ACTIVE', stateVersion: 7 }, { failSerializableOnce: true })
  const result = await runOpsPrintModeAction(state.db, {
    tenantId: 'tenant-a', storeId: 'store-a', operatorAdminId: 'ops-admin-a', operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 7, action: 'START_ACTIVATION',
  }, now)
  assert.equal(result.ok, false)
  if (!result.ok) {
    assert.equal(result.code, 'CONCURRENT_STATE_CHANGE')
    assert.equal(result.controlPlane.mode, 'V2_ACTIVE')
    assert.equal(result.controlPlane.stateVersion, 7)
  }
  assert.equal(state.audits.length, 0)
})

const recoveryBase = {
  confirmed: true,
  requestId: 'request-review-01',
  expectedStateVersion: 9,
  reason: 'EXPIRED_UNEXECUTED_FRONT_RECOVERY',
  jobIds: ['test-job-002', 'test-job-001'],
}
const testInstallationId = 'test-diamond-installation'
const fixtureJobIds = ['test-job-001', 'test-job-002']
const keyForFixture = (id: string) => 'network:' + createHash('sha256')
  .update('cashier-network-v2:order-' + id + ':FRONT').digest('hex')
const recoveryCapture = {
  captureId: 'windows-capture-001',
  deviceId: 'test-device-01',
  ownerEpoch: 4,
  releasedAt: '2026-01-02T23:59:00.000Z',
  releasedBatchId: 'test-old-batch',
  jobs: fixtureJobIds.map(id => ({
    id, key: keyForFixture(id), requestHash: 'f'.repeat(64), updatedAt: '2026-01-01T00:00:00.000Z',
  })),
  capturedAt: '2026-01-03T00:00:00.000Z',
  deviceObservedAt: '2026-01-03T00:00:00.000Z',
  historyVerifiedFrom: '2026-01-01T00:00:00.000Z',
  ledgerSha256: 'a'.repeat(64),
  outboxSha256: 'b'.repeat(64),
  verifiedNoLocalExecution: true,
}

function recoveryCommand(body: unknown) {
  const parsed = parseOpsV3QueueRecoveryCommand(body)
  assert.ok(parsed?.ok)
  return parsed.value
}

test('queue recovery envelope rejects duplicates, untrusted scope/actor overrides and missing evidence', () => {
  const request = { ...recoveryBase, action: 'REVIEW_EXPIRED_V3_FRONT_EVIDENCE', installationId: testInstallationId, capture: recoveryCapture }
  assert.deepEqual(recoveryCommand(request).jobIds, ['test-job-001', 'test-job-002'])
  for (const input of [
    { ...request, jobIds: ['test-job-001', 'test-job-001'] },
    { ...request, jobIds: [] },
    { ...request, confirmed: false },
    { ...request, installationId: undefined },
    { ...request, storeId: 'other-store' },
    { ...request, reviewerId: 'other-admin' },
    { ...request, capture: { ...recoveryCapture, verifiedNoLocalExecution: false } },
    { ...request, capture: { ...recoveryCapture, ledgerSha256: 'invalid' } },
    { ...recoveryBase, action: 'EXPIRE_UNEXECUTED_V3_FRONT' },
  ]) {
    assert.deepEqual(parseOpsV3QueueRecoveryCommand(input), { ok: false, code: 'INVALID_QUEUE_RECOVERY_COMMAND' })
  }
  assert.equal(parseOpsV3QueueRecoveryCommand({ action: 'FINALIZE_V3_ACTIVE' }), null)
})

test('Founder emergency commands remain distinct from the two-Ops commands', () => {
  const review = { ...recoveryBase, action: 'FOUNDER_REVIEW_DIAMOND_EXPIRED_FRONT',
    installationId: testInstallationId, capture: recoveryCapture }
  assert.equal(recoveryCommand(review).action, review.action)
  assert.equal(recoveryCommand({ ...recoveryBase, action: 'FOUNDER_EXPIRE_DIAMOND_UNEXECUTED_FRONT',
    evidenceId: 'review-evidence-01' }).action, 'FOUNDER_EXPIRE_DIAMOND_UNEXECUTED_FRONT')
  for (const body of [
    { ...review, founderOverride: true },
    { ...review, confirmed: false },
    { ...review, capture: { ...recoveryCapture, verifiedNoLocalExecution: false } },
    { ...recoveryBase, action: 'FOUNDER_EXPIRE_DIAMOND_UNEXECUTED_FRONT' },
  ]) assert.deepEqual(parseOpsV3QueueRecoveryCommand(body), { ok: false, code: 'INVALID_QUEUE_RECOVERY_COMMAND' })
})

const recoverySocket = process.env.DIAMOND_QUEUE_TEST_SOCKET

test('only FINALIZE_V3_ACTIVE gets the mode transaction budget; other mode actions keep default policy', async () => {
  for (const action of ['START_ACTIVATION', 'ENTER_MANUAL_REVIEW', 'FINALIZE_V3_ACTIVE', 'START_DEACTIVATION', 'FINALIZE_V2_ACTIVE'] as const) {
    const marker = new Error('CAPTURE_MODE_TRANSACTION_POLICY')
    const observed: unknown[] = []
    const db = { $transaction: async (_work: unknown, options: unknown) => { observed.push(options); throw marker } } as unknown as OpsPrintControlDb
    await assert.rejects(runOpsPrintModeAction(db, { tenantId: 'test-tenant', storeId: 'test-store',
      operatorAdminId: 'test-ops', operatorRole: 'OPS_ADMIN', expectedStateVersion: 1, action }), error => error === marker)
    assert.deepEqual(observed, [action === 'FINALIZE_V3_ACTIVE'
      ? { isolationLevel: 'Serializable', timeout: 10_000 } : { isolationLevel: 'Serializable' }])
  }
})

test('only formal EXPIRE gets a bounded transaction budget; REVIEW keeps its existing policy', async () => {
  const marker = new Error('TRANSACTION_OPTIONS_CAPTURED')
  const observed: unknown[] = []
  const db = { $transaction: async (_work: unknown, options: unknown) => {
    observed.push(options)
    throw marker
  } } as unknown as Pick<PrismaClient, '$transaction'>
  for (const [action, role] of [
    ['REVIEW_EXPIRED_V3_FRONT_EVIDENCE', 'OPS_ADMIN'],
    ['EXPIRE_UNEXECUTED_V3_FRONT', 'OPS_ADMIN'],
    ['FOUNDER_REVIEW_DIAMOND_EXPIRED_FRONT', 'SUPER_ADMIN'],
    ['FOUNDER_EXPIRE_DIAMOND_UNEXECUTED_FRONT', 'SUPER_ADMIN'],
    ['FOUNDER_REVIEW_DIAMOND_TIMEOUT_COMPENSATION', 'SUPER_ADMIN'],
    ['FOUNDER_EXPIRE_DIAMOND_TIMEOUT_COMPENSATION', 'SUPER_ADMIN'],
  ] as const) {
    const compensation = action.endsWith('TIMEOUT_COMPENSATION')
    const command = recoveryCommand({ ...recoveryBase, action,
      ...(compensation ? { expectedStateVersion: 696 } : {}),
      ...(action.includes('REVIEW') ? { installationId: testInstallationId, capture: recoveryCapture } : { evidenceId: 'test-evidence-01' }),
    })
    await assert.rejects(runOpsV3QueueRecovery(db, { tenantId: compensation ? 'cmvulpn2e000006jvsqrt3y2n' : 'test-tenant', storeId: 'test-store' },
      { id: compensation ? 'cmnko00l2000004juew5h2djr' : 'test-operator', role }, command), error => error === marker)
  }
  assert.deepEqual(observed, [
    { isolationLevel: 'Serializable' }, { isolationLevel: 'Serializable', timeout: 10_000 },
    { isolationLevel: 'Serializable' }, { isolationLevel: 'Serializable', timeout: 10_000 },
    { isolationLevel: 'Serializable' }, { isolationLevel: 'Serializable', timeout: 10_000 },
  ])
})

test('queue recovery serializable guards and claim race in isolated PostgreSQL', {
  skip: !recoverySocket && 'requires the dedicated DIAMOND_QUEUE_TEST_SOCKET fixture',
}, async t => {
  assert.match(recoverySocket!, /^\/private\/tmp\/diamond-v3-queue-pg\.[A-Za-z0-9]+$/)
  const previousSecret = process.env.DESKTOP_DEVICE_TOKEN_SECRET
  process.env.DESKTOP_DEVICE_TOKEN_SECRET = 'isolated-postgres-fixture-secret-never-production'
  t.after(() => {
    if (previousSecret === undefined) delete process.env.DESKTOP_DEVICE_TOKEN_SECRET
    else process.env.DESKTOP_DEVICE_TOKEN_SECRET = previousSecret
  })
  const fixtureSchema = 'queue_test_' + randomUUID().replaceAll('-', '')
  const pool = new pg.Pool({
    host: recoverySocket, port: 55483, database: 'es_diamond_v3_queue_test',
    max: 5, application_name: 'diamond-queue-recovery-test', options: '-c search_path=' + fixtureSchema,
  })
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool, { schema: fixtureSchema }) })
  t.after(async () => { await prisma.$disconnect(); await pool.end() })
  const scope = { tenantId: 'test-tenant', storeId: 'test-store' }
  const reviewer = { id: 'test-ops-reviewer', role: 'OPS_ADMIN' }
  const executor = { id: 'test-ops-executor', role: 'OPS_ADMIN' }
  const startedAt = new Date('2026-01-03T00:00:05.000Z')
  const receiptTime = new Date(recoveryCapture.historyVerifiedFrom)
  const originalExpiry = new Date('2026-01-02T00:00:00.000Z')
  const releaseTime = new Date('2026-01-02T23:59:00.000Z')
  const raw = { payloadBase64: 'AQ==', byteLength: 1, payloadHash: createHash('sha256').update(Buffer.from([1])).digest('hex') }
  const originalKeys = new Map<string, string>()
  const jobIds = fixtureJobIds
  const reviewCommand = recoveryCommand({
    ...recoveryBase, action: 'REVIEW_EXPIRED_V3_FRONT_EVIDENCE', installationId: testInstallationId, capture: recoveryCapture,
  })
  const run = (command: ReturnType<typeof recoveryCommand>, actor = executor, at = startedAt, useScope = scope) =>
    runOpsV3QueueRecovery(prisma, useScope, actor, command, () => at)

  // Disposable fixture schema only, never a migration or an existing database.
  const identity = await pool.query('SELECT current_database() AS name, inet_server_addr() AS addr')
  assert.deepEqual(identity.rows, [{ name: 'es_diamond_v3_queue_test', addr: null }])
  await pool.query(`CREATE SCHEMA "${fixtureSchema}"`)
  await pool.query(`
    CREATE TYPE "DesktopDeviceStatus" AS ENUM ('ACTIVE', 'REVOKED');
    CREATE TYPE "StoreStatus" AS ENUM ('ACTIVE', 'DISABLED');
    CREATE TYPE "RecordStatus" AS ENUM ('PENDING_PAYMENT', 'COMPLETED', 'CANCELLED');
    CREATE TYPE "SaleType" AS ENUM ('SALE', 'REFUND');
    CREATE TYPE "LogStatus" AS ENUM ('SUCCESS', 'FAILED');
    CREATE TYPE "EshopTrayPrintJobStatus" AS ENUM ('PENDING', 'CLAIMED', 'EXECUTING', 'SUCCEEDED', 'FAILED', 'EXPIRED');
    CREATE TABLE "Store" ("id" text PRIMARY KEY, "tenantId" text NOT NULL, "code" text NOT NULL, "status" "StoreStatus" NOT NULL);
    CREATE TABLE "OpsAdmin" ("id" text PRIMARY KEY, "status" text NOT NULL, "role" text NOT NULL);
    CREATE TABLE "DesktopDevice" ("id" text PRIMARY KEY, "tenantId" text NOT NULL, "storeId" text NOT NULL, "status" "DesktopDeviceStatus" NOT NULL, "installationIdHash" char(64) NOT NULL);
    CREATE TABLE "SaleRecord" ("id" text PRIMARY KEY, "tenantId" text NOT NULL, "storeId" text NOT NULL, "orderNo" text NOT NULL, "recordNo" text NOT NULL, "status" "RecordStatus" NOT NULL, "saleType" "SaleType" NOT NULL, "createdAt" timestamp(3) NOT NULL);
    CREATE TABLE "V3PrintControlPlane" (
      "id" text PRIMARY KEY, "tenantId" text NOT NULL, "storeId" text UNIQUE NOT NULL, "ownerDeviceId" text,
      "ownerEpoch" integer NOT NULL, "leaseId" text, "leaseExpiresAt" timestamp(3), "mode" text NOT NULL,
      "stateVersion" integer NOT NULL, "handoffRequestedAt" timestamp(3), "handoffQuarantineUntil" timestamp(3),
      "lastReconciledAt" timestamp(3), "createdAt" timestamp(3) NOT NULL, "updatedAt" timestamp(3) NOT NULL
    );
    CREATE TABLE "V3PrintExecutionBatch" (
      "id" text PRIMARY KEY, "controlPlaneId" text NOT NULL, "tenantId" text NOT NULL, "storeId" text NOT NULL,
      "ownerDeviceId" text NOT NULL, "ownerEpoch" integer NOT NULL, "stateVersion" integer NOT NULL,
      "leaseId" text NOT NULL, "mode" text NOT NULL, "expiresAt" timestamp(3) NOT NULL,
      "revokedAt" timestamp(3), "createdAt" timestamp(3) NOT NULL
    );
    CREATE TABLE "EshopTrayPrintJob" (
      "id" text PRIMARY KEY, "tenantId" text NOT NULL, "storeId" text NOT NULL,
      "idempotencyKey" text NOT NULL, "requestHash" char(64) NOT NULL, "schemaVersion" integer NOT NULL,
      "payload" jsonb NOT NULL, "kitchenJobSuppressed" boolean DEFAULT false NOT NULL,
      "status" "EshopTrayPrintJobStatus" NOT NULL, "claimedByComputerBindingId" text, "claimTokenHash" char(64),
      "claimAttempt" integer DEFAULT 0 NOT NULL, "leaseExpiresAt" timestamp(3), "attemptCount" integer DEFAULT 0 NOT NULL,
      "maxAttempts" integer DEFAULT 1 NOT NULL, "nextAttemptAt" timestamp(3) NOT NULL, "expiresAt" timestamp(3) NOT NULL,
      "executingAt" timestamp(3), "completedAt" timestamp(3), "resultStatus" text, "resultCode" text, "resultMessage" text,
      "effectBoundary" text, "physicalCompletionKnown" boolean DEFAULT false NOT NULL,
      "createdAt" timestamp(3) NOT NULL, "updatedAt" timestamp(3) NOT NULL, UNIQUE ("tenantId", "storeId", "idempotencyKey")
    );
    CREATE TYPE "ComputerBindingIdentityKind" AS ENUM ('LEGACY_AGENT', 'DESKTOP_PRINT_CHILD');
    CREATE TYPE "ComputerBindingStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED');
    CREATE TYPE "ComputerCredentialStatus" AS ENUM ('PENDING', 'ACTIVE', 'VOID');
    CREATE TABLE "ComputerBinding" (
      id text PRIMARY KEY, "tenantId" text NOT NULL, "storeId" text NOT NULL, "parentDesktopDeviceId" text NOT NULL,
      "identityKind" "ComputerBindingIdentityKind" DEFAULT 'DESKTOP_PRINT_CHILD', "childActiveSlot" text DEFAULT 'ACTIVE',
      status "ComputerBindingStatus" DEFAULT 'APPROVED', "boundAt" timestamp DEFAULT now(), "disabledAt" timestamp,
      "credentialActivatedAt" timestamp DEFAULT (now() AT TIME ZONE 'UTC'), "credentialStatus" "ComputerCredentialStatus" DEFAULT 'ACTIVE', "credentialExpiresAt" timestamp DEFAULT ((now() AT TIME ZONE 'UTC') + interval '1 day'),
      "deviceSecretVersion" integer DEFAULT 1
    );
    CREATE TABLE "OperationLog" (
      "id" text PRIMARY KEY, "tenantId" text NOT NULL, "storeId" text, "userId" text, "actionType" text NOT NULL,
      "targetType" text NOT NULL, "targetId" text, "requestId" text, "status" "LogStatus" NOT NULL,
      "message" text, "payloadSnapshot" jsonb, "createdAt" timestamp(3) DEFAULT now() NOT NULL, "saleRecordId" text
    );
  `)

  async function reset() {
    await pool.query(`
      TRUNCATE "ComputerBinding", "Store", "OpsAdmin", "DesktopDevice", "SaleRecord", "V3PrintControlPlane", "V3PrintExecutionBatch", "EshopTrayPrintJob", "OperationLog";
      INSERT INTO "Store" VALUES ('test-store','test-tenant','TEST','ACTIVE');
      INSERT INTO "OpsAdmin" VALUES ('test-ops-reviewer','ACTIVE','OPS_ADMIN'), ('test-ops-executor','ACTIVE','OPS_ADMIN');
    `)
    await pool.query(`INSERT INTO "DesktopDevice" VALUES ('test-device-01','test-tenant','test-store','ACTIVE',$1)`,
      [hashInstallationId(testInstallationId)])
    await prisma.v3PrintControlPlane.create({ data: {
      ...scope, id: 'test-plane-01', mode: 'BLOCKED_UNKNOWN', ownerEpoch: 4, stateVersion: 9,
      handoffRequestedAt: releaseTime, createdAt: receiptTime, updatedAt: releaseTime,
    } })
    await prisma.v3PrintExecutionBatch.create({ data: {
      ...scope, id: 'test-old-batch', controlPlaneId: 'test-plane-01', ownerDeviceId: recoveryCapture.deviceId,
      ownerEpoch: 4, stateVersion: 8, leaseId: 'test-lease-01', mode: 'V3_ACTIVE',
      expiresAt: startedAt, revokedAt: releaseTime, createdAt: receiptTime,
    } })
    for (const id of jobIds) {
      const orderNo = 'order-' + id
      const key = keyForFixture(id)
      originalKeys.set(id, key)
      await pool.query('INSERT INTO "SaleRecord" VALUES ($1,$2,$3,$4,$4,\'COMPLETED\',\'SALE\',$5)', [
        id, scope.tenantId, scope.storeId, orderNo, receiptTime.toISOString().slice(0, -1),
      ])
      await prisma.eshopTrayPrintJob.create({ data: {
        ...scope, id, idempotencyKey: key, requestHash: 'f'.repeat(64), schemaVersion: 3, maxAttempts: 1,
        payload: { schemaVersion: 3, source: 'LOCAL_DESKTOP', role: 'FRONT', payloadKind: 'RAW_BYTES',
          orderNo, printJobId: key, rendererVersion: 'network-1', ...raw },
        expiresAt: originalExpiry, nextAttemptAt: receiptTime, createdAt: receiptTime, updatedAt: receiptTime,
      } })
    }
  }

  async function register() {
    const result = await run(reviewCommand, reviewer)
    assert.ok(result.ok, JSON.stringify(result))
    return recoveryCommand({ ...recoveryBase, action: 'EXPIRE_UNEXECUTED_V3_FRONT',
      evidenceId: result.evidenceId, requestId: 'request-expire-01' })
  }

  async function assertNoExpiry() {
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { status: 'EXPIRED' } }), 0)
    assert.equal(await prisma.operationLog.count({ where: { actionType: 'EXPIRE_UNEXECUTED_V3_FRONT' } }), 0)
  }

  // FINALIZE uses this same socket-only disposable schema, never Production.
  // Preserve three already-terminal historical rows alongside 21 held intents.
  const finalizeInput = { ...scope, operatorAdminId: executor.id, operatorRole: 'OPS_ADMIN',
    expectedStateVersion: 9, action: 'FINALIZE_V3_ACTIVE' as const }
  const heldIds = Array.from({ length: 21 }, (_, i) => `held-front-${String(i).padStart(2, '0')}`)
  async function resetFinalize() {
    await reset()
    const original = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: jobIds[0] } })
    await prisma.eshopTrayPrintJob.create({ data: { ...original, payload: original.payload as Prisma.InputJsonObject,
      id: 'historical-third', idempotencyKey: 'historical-third' } })
    await prisma.eshopTrayPrintJob.updateMany({ data: {
      status: 'EXPIRED', effectBoundary: 'NOT_CROSSED', completedAt: startedAt,
    } })
    for (const [i, id] of heldIds.entries()) {
      await prisma.eshopTrayPrintJob.create({ data: {
        ...scope, id, idempotencyKey: id, requestHash: 'a'.repeat(64), schemaVersion: 3,
        payload: { schemaVersion: 3, source: 'CLOUD_H5', role: 'FRONT', payloadKind: 'RAW_BYTES',
          orderNo: id, printJobId: id, rendererVersion: 'network-1', ...raw },
        resultMessage: 'V3_DURABLY_HELD',
        expiresAt: new Date(startedAt.getTime() + (i < 18 ? 60_000 : -60_000)),
        nextAttemptAt: new Date(startedAt.getTime() + 60_000),
      } })
    }
    // A terminal ACK and another store's held KITCHEN intent cannot be touched.
    await prisma.eshopTrayPrintJob.create({ data: { ...original, payload: original.payload as Prisma.InputJsonObject,
      id: 'already-acked', idempotencyKey: 'already-acked',
      status: 'SUCCEEDED', completedAt: startedAt, effectBoundary: 'CROSSED' } })
    const front = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: heldIds[0] } })
    await prisma.eshopTrayPrintJob.create({ data: { ...front, id: 'other-store-kitchen', storeId: 'other-store',
      idempotencyKey: 'other-store-kitchen', payload: { ...(front.payload as object), role: 'KITCHEN', printJobId: 'other-store-kitchen' } } })
  }
  async function finalizeSnapshot() {
    return {
      plane: await prisma.v3PrintControlPlane.findMany({ orderBy: { id: 'asc' } }),
      jobs: await prisma.eshopTrayPrintJob.findMany({ orderBy: { id: 'asc' } }),
      batches: await prisma.v3PrintExecutionBatch.findMany({ orderBy: { id: 'asc' } }),
      audits: await prisma.operationLog.findMany({ orderBy: { id: 'asc' } }),
    }
  }
  function finalizeDb(options: { delayMs?: number; legacyBudget?: boolean; failAudit?: boolean;
    failHeldCas?: boolean; failModeCas?: boolean } = {}) {
    const budgets: unknown[] = []
    let heldWrites = 0
    const db = new Proxy(prisma, { get(target, key) {
      if (key !== '$transaction') return Reflect.get(target, key)
      return <T>(work: (tx: Prisma.TransactionClient) => Promise<T>, config: {
        isolationLevel?: Prisma.TransactionIsolationLevel; timeout?: number
      }) => {
        budgets.push(config)
        return target.$transaction(async tx => work(new Proxy(tx, { get(inner, name) {
          if (name === 'operationLog' && options.failAudit) return {
            ...inner.operationLog, create: async () => { throw new Error('INJECTED_FINALIZE_AUDIT_FAILURE') },
          }
          if (name === 'v3PrintControlPlane' && options.failModeCas) return {
            ...inner.v3PrintControlPlane, updateMany: async () => ({ count: 0 }),
          }
          if (name === 'eshopTrayPrintJob') return { ...inner.eshopTrayPrintJob,
            updateMany: async (args: Prisma.EshopTrayPrintJobUpdateManyArgs) => {
              heldWrites++
              // The mode CAS and audit precede the bulk held write; every
              // failure must still roll back the entire transaction.
              if (heldWrites === 1) {
                if (options.delayMs) await new Promise(resolve => setTimeout(resolve, options.delayMs))
                if (options.failHeldCas) return { count: 0 }
              }
              return inner.eshopTrayPrintJob.updateMany(args)
            },
          }
          return Reflect.get(inner, name)
        } })), { ...config, ...(options.legacyBudget ? { timeout: 5_000 } : {}) })
      }
    } }) as unknown as OpsPrintControlDb
    return { db, budgets, heldWrites: () => heldWrites }
  }
  const finalizeWith = (db: OpsPrintControlDb) => runOpsPrintModeAction(db, finalizeInput, startedAt)
  const expiredTransaction = (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'P2028'

  await t.test('FINALIZE reproduces default 5s expiry before bulk held write and rolls back audit and mode', async () => {
    await resetFinalize()
    const before = await finalizeSnapshot()
    const delayed = finalizeDb({ delayMs: 5_700, legacyBudget: true })
    await assert.rejects(finalizeWith(delayed.db), expiredTransaction)
    assert.equal(delayed.heldWrites(), 1)
    assert.deepEqual(await finalizeSnapshot(), before)
  })
  await t.test('FINALIZE commits a slow 21-held transition atomically and duplicate requests have no side effects', async () => {
    await resetFinalize()
    const before = await finalizeSnapshot()
    const delayed = finalizeDb({ delayMs: 5_700 })
    const result = await finalizeWith(delayed.db)
    assert.ok(result.ok, JSON.stringify(result))
    assert.deepEqual(delayed.budgets, [{ isolationLevel: 'Serializable', timeout: 10_000 }])
    assert.equal(delayed.heldWrites(), 1)
    const after = await finalizeSnapshot()
    assert.equal(after.plane[0].mode, 'V3_ACTIVE')
    assert.equal(after.plane[0].stateVersion, 10)
    assert.equal(after.plane[0].ownerDeviceId, null)
    assert.equal(after.plane[0].leaseId, null)
    assert.equal(after.plane[0].ownerEpoch, before.plane[0].ownerEpoch)
    assert.deepEqual(after.batches, before.batches)
    assert.equal(after.audits.length, 1)
    assert.equal(after.audits[0].message, 'FINALIZE_V3_ACTIVE')
    for (const job of after.jobs) {
      const old = before.jobs.find(row => row.id === job.id)!
      if (!heldIds.includes(job.id)) assert.deepEqual(job, old)
      else {
        const { resultMessage, nextAttemptAt, updatedAt, ...stable } = job
        const { resultMessage: _oldMarker, nextAttemptAt: _oldAttempt, updatedAt: _oldUpdate, ...oldStable } = old
        assert.deepEqual(stable, oldStable, 'TTL, payload/role, identity, attempts and effect boundary cannot change')
        assert.equal(resultMessage, null)
        assert.deepEqual(nextAttemptAt, startedAt)
      }
    }
    const duplicate = await finalizeWith(delayed.db)
    assert.equal(duplicate.ok, false)
    if (!duplicate.ok) assert.equal(duplicate.code, 'CONCURRENT_STATE_CHANGE')
    const newVersionDuplicate = await runOpsPrintModeAction(delayed.db, { ...finalizeInput, expectedStateVersion: 10 }, startedAt)
    assert.equal(newVersionDuplicate.ok, false)
    if (!newVersionDuplicate.ok) assert.equal(newVersionDuplicate.code, 'ACTION_NOT_AVAILABLE')
    assert.equal(delayed.heldWrites(), 1)
    assert.deepEqual(await finalizeSnapshot(), after)
  })
  await t.test('FINALIZE remains bounded at 10s and rolls back all partial materialization', async () => {
    await resetFinalize()
    const before = await finalizeSnapshot()
    await assert.rejects(finalizeWith(finalizeDb({ delayMs: 10_300 }).db), expiredTransaction)
    assert.deepEqual(await finalizeSnapshot(), before)
  })
  await t.test('FINALIZE audit failure, mode CAS failure and bulk held CAS failure preserve every row', async () => {
    for (const options of [{ failAudit: true }, { failModeCas: true }, { failHeldCas: true }]) {
      await resetFinalize()
      const before = await finalizeSnapshot()
      if (options.failModeCas) {
        const result = await finalizeWith(finalizeDb(options).db)
        assert.equal(result.ok, false)
        if (!result.ok) assert.equal(result.code, 'CONCURRENT_STATE_CHANGE')
      } else await assert.rejects(finalizeWith(finalizeDb(options).db),
        options.failAudit ? /INJECTED_FINALIZE_AUDIT_FAILURE/ : /V3_HELD_MATERIALIZATION_RACE/)
      assert.deepEqual(await finalizeSnapshot(), before)
    }
  })
  await t.test('concurrent FINALIZE commits at most one mode change, one audit and one held materialization', async () => {
    await resetFinalize()
    const db = finalizeDb()
    const results = await Promise.all([finalizeWith(db.db), finalizeWith(db.db)])
    assert.equal(results.filter(result => result.ok).length, 1)
    const rejected = results.find(result => !result.ok)!
    assert.equal(rejected.ok, false)
    if (!rejected.ok) assert.equal(rejected.code, 'CONCURRENT_STATE_CHANGE')
    const after = await finalizeSnapshot()
    assert.equal(after.plane[0].stateVersion, 10)
    assert.equal(after.audits.length, 1)
    assert.equal(after.jobs.filter(job => heldIds.includes(job.id) && job.resultMessage === null).length, 21)
    assert.equal(after.jobs.filter(job => job.status === 'EXPIRED' && job.effectBoundary === 'NOT_CROSSED').length, 3)
  })

  // Bulk boundaries must preserve the same atomicity as the former per-row loop.
  async function addSecondHeldChunk() {
    const template = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: heldIds[0] } })
    const rows = Array.from({ length: 980 }, (_, i) => {
      const id = `held-extra-${String(i).padStart(4, '0')}`
      return { ...template, id, idempotencyKey: id,
        payload: { ...(template.payload as Prisma.InputJsonObject), printJobId: id } }
    })
    await prisma.eshopTrayPrintJob.createMany({ data: rows })
  }
  function secondChunkDb(failure: 'count' | 'throw' | 'disconnect' | 'timeout' | 'none') {
    let calls = 0
    const db = new Proxy(prisma, { get(target, key) {
      if (key !== '$transaction') return Reflect.get(target, key)
      return (work: (tx: Prisma.TransactionClient) => Promise<unknown>, config: any) =>
        target.$transaction(async tx => work(new Proxy(tx, { get(inner, name) {
          if (name !== 'eshopTrayPrintJob') return Reflect.get(inner, name)
          return { ...inner.eshopTrayPrintJob, updateMany: async (args: Prisma.EshopTrayPrintJobUpdateManyArgs) => {
            calls++
            if (calls === 2) {
              if (failure === 'throw') throw new Error('INJECTED_INTERRUPTION_AFTER_FIRST_CHUNK')
              if (failure === 'disconnect') {
                const [backend] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`
                await pool.query('SELECT pg_terminate_backend($1)', [backend.pid])
              }
              if (failure === 'timeout') await new Promise(resolve => setTimeout(resolve, 10_300))
              if (failure === 'count') {
                // Real partial UPDATE, not just a forged count: omit one validated id.
                const ids = (args.where!.id as { in: string[] }).in
                return inner.eshopTrayPrintJob.updateMany({ ...args, where: { ...args.where, id: { in: ids.slice(1) } } })
              }
            }
            return inner.eshopTrayPrintJob.updateMany(args)
          } }
        } })), config)
    } }) as unknown as OpsPrintControlDb
    return { db, calls: () => calls }
  }
  for (const failure of ['count', 'throw', 'disconnect', 'timeout'] as const) {
    await t.test(`FINALIZE second held chunk ${failure} rolls back earlier chunks, mode, audit and permits safe retry`, async () => {
      await resetFinalize(); await addSecondHeldChunk()
      const before = await finalizeSnapshot()
      const failing = secondChunkDb(failure)
      await assert.rejects(finalizeWith(failing.db), failure === 'count' ? /V3_HELD_MATERIALIZATION_RACE/
        : failure === 'throw' ? /INJECTED_INTERRUPTION_AFTER_FIRST_CHUNK/ : () => true)
      assert.equal(failing.calls(), 2)
      assert.deepEqual(await finalizeSnapshot(), before)
      // A fresh request after known rollback sees the original snapshot, never partial release.
      const recovered = secondChunkDb('none')
      assert.ok((await finalizeWith(recovered.db)).ok)
      assert.equal(recovered.calls(), 2)
      const after = await finalizeSnapshot()
      assert.equal(after.audits.length, 1)
      assert.equal(after.plane[0].mode, 'V3_ACTIVE')
      assert.equal(after.jobs.filter(j => j.resultMessage === null && j.status === 'PENDING').length, 1001)
      assert.equal(after.jobs.filter(j => j.status === 'EXPIRED' && j.effectBoundary === 'NOT_CROSSED').length, 3)
    })
  }

  // Real isolated PostgreSQL transactions. Delay is injected at the same
  // boundary as the Production failure: after job writes, before SUCCESS audit.
  function delayedExpiryDb(options: { delayMs: number; legacyBudget?: boolean; failAudit?: boolean; mismatchLastRow?: boolean; auditAction?: string }) {
    const budgets: unknown[] = []
    let updateCalls = 0
    let auditAttempts = 0
    const db = {
      $transaction: (<T>(work: (tx: Prisma.TransactionClient) => Promise<T>, config?: {
        isolationLevel?: Prisma.TransactionIsolationLevel; timeout?: number
      }) => {
        budgets.push(config)
        return prisma.$transaction(async tx => {
          const wrapped = new Proxy(tx, {
            get(target, key) {
              if (key === 'eshopTrayPrintJob') return {
                ...target.eshopTrayPrintJob,
                updateMany: async (args: Prisma.EshopTrayPrintJobUpdateManyArgs) => {
                  updateCalls++
                  if (options.mismatchLastRow) {
                    // A CAS mismatch after validation must undo every row,
                    // including any rows that did match the single statement.
                    await target.eshopTrayPrintJob.update({ where: { id: jobIds[1] },
                      data: { updatedAt: new Date(receiptTime.getTime() + 1) } })
                  }
                  return target.eshopTrayPrintJob.updateMany(args)
                },
              }
              if (key === 'operationLog') return {
                ...target.operationLog,
                create: async (args: Prisma.OperationLogCreateArgs) => {
                  if (args.data.actionType === (options.auditAction ?? 'EXPIRE_UNEXECUTED_V3_FRONT')) {
                    auditAttempts++
                    if (options.delayMs) await new Promise(resolve => setTimeout(resolve, options.delayMs))
                    if (options.failAudit) throw new Error('INJECTED_EXPIRE_AUDIT_FAILURE')
                  }
                  return target.operationLog.create(args)
                },
              }
              return Reflect.get(target, key)
            },
          })
          return work(wrapped)
        }, { ...config, ...(options.legacyBudget ? { timeout: 5_000 } : {}) })
      }) as PrismaClient['$transaction'],
    }
    return { db, budgets, updateCalls: () => updateCalls, auditAttempts: () => auditAttempts }
  }

  await t.test('slow EXPIRE reproduces the 5000ms audit-boundary timeout and rolls back all writes', async () => {
    await reset()
    const action = await register()
    const delayed = delayedExpiryDb({ delayMs: 5_700, legacyBudget: true })
    await assert.rejects(runOpsV3QueueRecovery(delayed.db, scope, executor, action, () => startedAt),
      (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'P2028')
    assert.equal(delayed.updateCalls(), 1)
    assert.equal(delayed.auditAttempts(), 1)
    await assertNoExpiry()
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { status: 'PENDING', attemptCount: 0, claimAttempt: 0 } }), 2)
  })

  await t.test('slow EXPIRE commits job batch plus audit within the new budget and exact replay does not write again', async () => {
    await reset()
    const action = await register()
    const delayed = delayedExpiryDb({ delayMs: 5_700 })
    const completed = await runOpsV3QueueRecovery(delayed.db, scope, executor, action, () => startedAt)
    assert.ok(completed.ok, JSON.stringify(completed))
    assert.deepEqual(delayed.budgets, [{ isolationLevel: 'Serializable', timeout: 10_000 }])
    assert.equal(delayed.updateCalls(), 1)
    assert.equal(delayed.auditAttempts(), 1)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { status: 'EXPIRED', effectBoundary: 'NOT_CROSSED' } }), 2)
    assert.equal(await prisma.operationLog.count({ where: { actionType: 'EXPIRE_UNEXECUTED_V3_FRONT' } }), 1)
    assert.deepEqual(await runOpsV3QueueRecovery(delayed.db, scope, executor, action, () => startedAt), completed)
    assert.equal(delayed.updateCalls(), 1)
    assert.equal(delayed.auditAttempts(), 1)
  })

  await t.test('EXPIRE still times out and rolls back beyond the bounded 10000ms budget', async () => {
    await reset()
    const action = await register()
    const delayed = delayedExpiryDb({ delayMs: 10_300 })
    await assert.rejects(runOpsV3QueueRecovery(delayed.db, scope, executor, action, () => startedAt),
      (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'P2028')
    assert.equal(delayed.updateCalls(), 1)
    await assertNoExpiry()
  })

  await t.test('partial CAS and audit failure each roll back the entire EXPIRE batch without consuming evidence', async () => {
    await reset()
    let action = await register()
    let delayed = delayedExpiryDb({ delayMs: 0, mismatchLastRow: true })
    assert.deepEqual(await runOpsV3QueueRecovery(delayed.db, scope, executor, action, () => startedAt),
      { ok: false, code: 'QUEUE_JOB_CONCURRENT_CHANGE' })
    await assertNoExpiry()
    await reset()
    action = await register()
    delayed = delayedExpiryDb({ delayMs: 0, failAudit: true })
    await assert.rejects(runOpsV3QueueRecovery(delayed.db, scope, executor, action, () => startedAt),
      /INJECTED_EXPIRE_AUDIT_FAILURE/)
    await assertNoExpiry()
    assert.equal((await run(action)).ok, true)
  })

  await t.test('expiry and authenticated scoped fresh independent evidence are required', async () => {
    await reset()
    await prisma.v3PrintControlPlane.updateMany({ data: { handoffRequestedAt: receiptTime } })
    const earlyTime = new Date(originalExpiry.getTime() - 5000)
    const early = recoveryCommand({ ...recoveryBase, action: 'REVIEW_EXPIRED_V3_FRONT_EVIDENCE', installationId: testInstallationId, capture: {
      ...recoveryCapture, releasedAt: receiptTime.toISOString(), capturedAt: earlyTime.toISOString(), deviceObservedAt: earlyTime.toISOString(),
    } })
    assert.deepEqual(await run(early, reviewer, earlyTime), { ok: false, code: 'QUEUE_JOB_NOT_EXPIRED' })
    await reset()
    assert.deepEqual(await run(reviewCommand, { ...reviewer, role: 'SUPER_ADMIN' }), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    assert.deepEqual(await run(recoveryCommand({ ...reviewCommand, installationId: 'wrong-installation', confirmed: true }), reviewer),
      { ok: false, code: 'EVIDENCE_DEVICE_INVALID' })
    const missing = recoveryCommand({ ...recoveryBase, action: 'EXPIRE_UNEXECUTED_V3_FRONT',
      requestId: 'request-missing-01', evidenceId: 'fake-evidence-id' })
    assert.deepEqual(await run(missing), { ok: false, code: 'QUEUE_EVIDENCE_REQUIRED' })
    const action = await register()
    assert.deepEqual(await run(action, reviewer), { ok: false, code: 'QUEUE_EVIDENCE_INDEPENDENCE_REQUIRED' })
    assert.deepEqual(await run(action, executor, new Date(startedAt.getTime() + 301_000)), { ok: false, code: 'QUEUE_EVIDENCE_STALE' })
    assert.deepEqual(await run(action, executor, startedAt, { ...scope, storeId: 'wrong-store' }), { ok: false, code: 'QUEUE_CONTROL_PLANE_UNAVAILABLE' })
    assert.deepEqual(await run({ ...action, expectedStateVersion: 8 }), { ok: false, code: 'CONCURRENT_STATE_CHANGE' })
    assert.deepEqual(await run({ ...action, jobIds: ['test-wrong-id'] }), { ok: false, code: 'QUEUE_JOB_SCOPE_MISMATCH' })
    assert.deepEqual(await run({ ...action, jobIds: ['test-job-001'] }), { ok: false, code: 'QUEUE_EVIDENCE_JOB_MISMATCH' })
    assert.deepEqual(await run({ ...reviewCommand, requestId: 'request-reused-capture' }, reviewer), { ok: false, code: 'QUEUE_EVIDENCE_CAPTURE_REUSED' })
    assert.deepEqual(await run(recoveryCommand({
      ...recoveryBase, requestId: 'request-redated-capture', action: 'REVIEW_EXPIRED_V3_FRONT_EVIDENCE',
      installationId: testInstallationId, capture: {
        ...recoveryCapture, capturedAt: startedAt.toISOString(), deviceObservedAt: startedAt.toISOString(),
      },
    }), reviewer), { ok: false, code: 'QUEUE_EVIDENCE_CAPTURE_REUSED' })
    await assertNoExpiry()
  })

  await t.test('any claim, execution, ACK or crossing rejects the entire batch', async () => {
    for (const flags of [
      { claimAttempt: 1 }, { attemptCount: 1 }, { claimTokenHash: 'f'.repeat(64) },
      { executingAt: startedAt }, { resultStatus: 'CROSSED' }, { effectBoundary: 'CROSSING_UNKNOWN' },
      { completedAt: startedAt }, { resultMessage: 'V3_DURABLY_HELD' }, { physicalCompletionKnown: true },
    ]) {
      await reset()
      const action = await register()
      await prisma.eshopTrayPrintJob.update({ where: { id: jobIds[1] }, data: flags })
      assert.deepEqual(await run(action), { ok: false, code: 'QUEUE_JOB_NOT_UNEXECUTED' })
      await assertNoExpiry()
    }
  })

  await t.test('original receipt and full host history bind evidence and no live batch is allowed', async () => {
    await reset()
    await prisma.eshopTrayPrintJob.update({ where: { id: jobIds[1] }, data: { expiresAt: receiptTime, updatedAt: receiptTime } })
    assert.deepEqual(await run(reviewCommand, reviewer), { ok: false, code: 'QUEUE_RECEIPT_TTL_UNPROVEN' })
    await reset()
    assert.deepEqual(await run(recoveryCommand({
      ...recoveryBase, action: 'REVIEW_EXPIRED_V3_FRONT_EVIDENCE', installationId: testInstallationId,
      capture: { ...recoveryCapture, historyVerifiedFrom: originalExpiry.toISOString() },
    }), reviewer), { ok: false, code: 'EVIDENCE_HISTORY_INCOMPLETE' })
    await prisma.v3PrintExecutionBatch.update({ where: { id: 'test-old-batch' }, data: {
      revokedAt: null, expiresAt: new Date(startedAt.getTime() + 10_000),
    } })
    assert.deepEqual(await run(reviewCommand, reviewer), { ok: false, code: 'ACTIVE_EXECUTION_BATCH' })
    await assertNoExpiry()
  })

  await t.test('attestation rejects changed captured facts or another device with a cached batch', async () => {
    await reset()
    const review = (capture: typeof recoveryCapture) => run(recoveryCommand({
      ...recoveryBase, action: 'REVIEW_EXPIRED_V3_FRONT_EVIDENCE', installationId: testInstallationId, capture,
    }), reviewer)
    assert.deepEqual(await review({ ...recoveryCapture, ownerEpoch: 3 }), { ok: false, code: 'QUEUE_EVIDENCE_FENCE_MISMATCH' })
    assert.deepEqual(await review({ ...recoveryCapture, releasedBatchId: 'unknown-old-batch' }),
      { ok: false, code: 'QUEUE_RELEASE_EVIDENCE_MISSING' })
    assert.deepEqual(await review({
      ...recoveryCapture, jobs: recoveryCapture.jobs.map(job => ({ ...job, requestHash: '0'.repeat(64) })),
    }), { ok: false, code: 'QUEUE_EVIDENCE_JOB_MISMATCH' })
    await prisma.v3PrintExecutionBatch.create({ data: {
      ...scope, id: 'test-other-batch', controlPlaneId: 'test-plane-01', ownerDeviceId: 'test-old-device',
      ownerEpoch: 3, stateVersion: 6, leaseId: 'test-other-lease', mode: 'V3_ACTIVE',
      createdAt: new Date(receiptTime.getTime() - 120_000),
      revokedAt: new Date(receiptTime.getTime() - 60_000), expiresAt: originalExpiry,
    } })
    assert.deepEqual(await review(recoveryCapture), { ok: false, code: 'EVIDENCE_OTHER_EXECUTOR' })
    await assertNoExpiry()
  })

  await t.test('expiry of evidence during job updates rolls back the batch', async () => {
    await reset()
    const action = await register()
    let reads = 0
    const result = await runOpsV3QueueRecovery(prisma, scope, executor, action, () =>
      ++reads <= 2 ? startedAt : new Date(startedAt.getTime() + 301_000))
    assert.deepEqual(result, { ok: false, code: 'QUEUE_EVIDENCE_STALE' })
    await assertNoExpiry()
  })

  await t.test('concurrent durable claim wins and a preceding job update rolls back', async () => {
    await reset()
    const action = await register()
    const claimant = await pool.connect()
    try {
      await claimant.query('BEGIN')
      await claimant.query('UPDATE "EshopTrayPrintJob" SET "claimAttempt"=1, "attemptCount"=1, "claimTokenHash"=$1 WHERE id=$2', ['d'.repeat(64), jobIds[1]])
      const terminalize = run(action)
      let waiting = false
      for (let i = 0; i < 80 && !waiting; i++) {
        const activity = await pool.query(`
          SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name='diamond-queue-recovery-test'
            AND wait_event_type='Lock' AND query LIKE 'UPDATE %"EshopTrayPrintJob"%'
        `)
        waiting = activity.rows[0].n > 0
        if (!waiting) await new Promise(resolve => setTimeout(resolve, 15))
      }
      await claimant.query('COMMIT')
      const result = await terminalize
      assert.equal(waiting, true, 'terminalization must contend on the actual PostgreSQL job lock')
      assert.deepEqual(result, { ok: false, code: 'CONCURRENT_STATE_CHANGE' })
    } finally {
      await claimant.query('ROLLBACK')
      claimant.release()
    }
    await assertNoExpiry()
    assert.equal((await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: jobIds[1] } })).claimAttempt, 1)
  })

  await t.test('a real delayed REPORT and terminalization cannot overwrite each other', async () => {
    const report = (db: Parameters<typeof reportV3Execution>[0]) => reportV3Execution(db, {
      ...scope, batchId: 'test-old-batch', deviceId: recoveryCapture.deviceId,
    }, {
      printJobId: keyForFixture(jobIds[1]), role: 'FRONT', source: 'LOCAL_DESKTOP',
      executionId: 'test-late-execution', ownerEpoch: 4, reportVersion: 1, outcome: 'CROSSED',
    }, startedAt)

    for (const winner of ['report', 'expiry'] as const) {
      await reset()
      const action = await register()
      let ready!: () => void
      let release!: () => void
      const readyToCommit = new Promise<void>(resolve => { ready = resolve })
      const unblock = new Promise<void>(resolve => { release = resolve })
      const holdCommit = async <T>(work: (tx: Prisma.TransactionClient) => Promise<T>, isolationLevel?: Prisma.TransactionIsolationLevel) =>
        prisma.$transaction(async tx => {
          const result = await work(tx)
          ready()
          await unblock
          return result
        }, { isolationLevel, timeout: 10_000 })
      const expiryDb = {
        $transaction: (<T>(work: (tx: Prisma.TransactionClient) => Promise<T>, options?: { isolationLevel?: Prisma.TransactionIsolationLevel }) =>
          holdCommit(work, options?.isolationLevel)) as PrismaClient['$transaction'],
      }
      const first = winner === 'report'
        ? holdCommit(tx => report(tx as unknown as Parameters<typeof reportV3Execution>[0]))
        : runOpsV3QueueRecovery(expiryDb, scope, executor, action, () => startedAt)
      let second: Promise<unknown> | undefined
      try {
        await Promise.race([readyToCommit, first.then(() => { throw new Error('winner exited before taking the job lock') })])
        second = winner === 'report' ? run(action) : report(prisma as unknown as Parameters<typeof reportV3Execution>[0])
        let waiting = false
        for (let i = 0; i < 80 && !waiting; i++) {
          const activity = await pool.query(`
            SELECT count(*)::int AS n FROM pg_stat_activity WHERE application_name='diamond-queue-recovery-test'
              AND wait_event_type='Lock' AND query LIKE 'UPDATE %"EshopTrayPrintJob"%'
          `)
          waiting = activity.rows[0].n > 0
          if (!waiting) await new Promise(resolve => setTimeout(resolve, 15))
        }
        assert.equal(waiting, true)
      } finally {
        release()
      }
      assert.equal((await first).ok, true)
      assert.deepEqual(await second, {
        ok: false, code: winner === 'report' ? 'CONCURRENT_STATE_CHANGE' : 'V3_REPORT_RACE',
      })
      if (winner === 'report') {
        await assertNoExpiry()
        assert.equal((await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: jobIds[1] } })).effectBoundary, 'CROSSED')
      } else {
        assert.equal(await prisma.eshopTrayPrintJob.count({ where: { status: 'EXPIRED' } }), 2)
      }
    }
  })

  await t.test('audit failure rolls back both updates and preserves the one-use evidence', async () => {
    await reset()
    const action = await register()
    await pool.query(`ALTER TABLE "OperationLog" ADD CONSTRAINT test_no_expiry_audit CHECK ("actionType" <> 'EXPIRE_UNEXECUTED_V3_FRONT')`)
    try {
      await assert.rejects(run(action))
      await assertNoExpiry()
    } finally {
      await pool.query('ALTER TABLE "OperationLog" DROP CONSTRAINT test_no_expiry_audit')
    }
    assert.equal((await run(action)).ok, true)
  })

  await t.test('terminalization preserves immutable identities, fences late reports and cannot redeliver', async () => {
    await reset()
    const before = await prisma.eshopTrayPrintJob.findMany({ orderBy: { id: 'asc' } })
    const action = await register()
    const result = await run(action)
    assert.ok(result.ok, JSON.stringify(result))
    assert.deepEqual(await run(action, executor, new Date(startedAt.getTime() + 301_000)), result)
    const jobs = await prisma.eshopTrayPrintJob.findMany({ orderBy: { id: 'asc' } })
    for (const [i, job] of jobs.entries()) {
      assert.equal(job.status, 'EXPIRED')
      assert.equal(job.effectBoundary, 'NOT_CROSSED')
      assert.equal(job.idempotencyKey, originalKeys.get(job.id))
      assert.deepEqual(job.payload, before[i].payload)
      assert.equal(job.requestHash, before[i].requestHash)
      assert.equal(job.claimAttempt, 0)
      assert.equal(job.attemptCount, 0)
      assert.equal(job.physicalCompletionKnown, false)
      assert.deepEqual(classifyV3OperatorPrintJob(job, job.idempotencyKey, recoveryCapture.deviceId), {
        originalJobId: job.idempotencyKey, state: 'AMBIGUOUS', localProofEligible: false,
      })
      assert.equal(await issueV3OperatorRecoveryProofWithDb(prisma, {
        ...scope, desktopDeviceId: recoveryCapture.deviceId,
      }, {
        orderNo: 'order-' + job.id, role: 'FRONT', originalJobId: job.idempotencyKey, localEvidence: 'LEDGER_ABSENT',
      }, startedAt), null)
      assert.deepEqual(await reportV3Execution(prisma as unknown as Parameters<typeof reportV3Execution>[0], {
        ...scope, batchId: 'test-old-batch', deviceId: recoveryCapture.deviceId,
      }, {
        printJobId: job.idempotencyKey, role: 'FRONT', source: 'LOCAL_DESKTOP', executionId: 'late-execution',
        ownerEpoch: 4, reportVersion: 1, outcome: 'CROSSED',
      }, startedAt), { ok: false, code: 'V3_REPORT_CONFLICT' })
    }
    assert.equal((await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { storeId: scope.storeId } })).mode, 'BLOCKED_UNKNOWN')
    assert.equal(await prisma.operationLog.count({ where: { actionType: 'EXPIRE_UNEXECUTED_V3_FRONT' } }), 1)
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM "SaleRecord"')).rows[0].n, 2)

    // Move only the isolated synthetic fixture into the state a later Ops finalize/acquire would produce.
    const expiresAt = new Date(startedAt.getTime() + 60_000)
    await prisma.v3PrintControlPlane.updateMany({ data: {
      mode: 'V3_ACTIVE', ownerDeviceId: recoveryCapture.deviceId, ownerEpoch: 5,
      stateVersion: 11, leaseId: 'test-new-lease', leaseExpiresAt: expiresAt,
    } })
    await prisma.v3PrintExecutionBatch.create({ data: {
      ...scope, id: 'test-new-batch', controlPlaneId: 'test-plane-01', ownerDeviceId: recoveryCapture.deviceId,
      ownerEpoch: 5, stateVersion: 11, leaseId: 'test-new-lease', mode: 'V3_ACTIVE', expiresAt, createdAt: startedAt,
    } })
    assert.deepEqual(await deliverV3PrintIntent(prisma as unknown as Parameters<typeof deliverV3PrintIntent>[0], {
      ...scope, batchId: 'test-new-batch', deviceId: recoveryCapture.deviceId, role: 'FRONT',
    }, startedAt), { ok: true, job: null })
  })

  await t.test('exact Diamond Founder authority is single-use, scoped, audited and preserves the two-Ops path', async () => {
    await reset()
    const founderScope = { tenantId: scope.tenantId, storeId: 'cmvulpn8r000106jvpo58kye4' }
    const founderDeviceId = 'cmvyx1jes000208l14t5vf9ur'
    const founderIds = [
      'cmw0jlsme000v08kzgyiybcqg', 'cmw0k7dgw001c08kz5xirfxzv', 'cmw0kwwta001v08jv6q6rl2f4',
    ]
    const founder = { id: 'real-founder-admin', role: 'SUPER_ADMIN' }
    await pool.query(`INSERT INTO "OpsAdmin" VALUES ($1,'ACTIVE','SUPER_ADMIN')`, [founder.id])
    await pool.query('UPDATE "Store" SET "id"=$1, "code"=$2', [founderScope.storeId, 'ST883DC00C'])
    await prisma.v3PrintControlPlane.updateMany({ data: { storeId: founderScope.storeId } })
    await pool.query('UPDATE "DesktopDevice" SET "id"=$1, "storeId"=$2', [founderDeviceId, founderScope.storeId])
    await prisma.v3PrintExecutionBatch.updateMany({ data: { storeId: founderScope.storeId, ownerDeviceId: founderDeviceId } })
    await prisma.eshopTrayPrintJob.deleteMany()
    await pool.query('DELETE FROM "SaleRecord"')
    for (const id of founderIds) {
      const orderNo = 'order-' + id
      const key = keyForFixture(id)
      await pool.query('INSERT INTO "SaleRecord" VALUES ($1,$2,$3,$4,$4,\'COMPLETED\',\'SALE\',$5)', [
        id, founderScope.tenantId, founderScope.storeId, orderNo, receiptTime.toISOString().slice(0, -1),
      ])
      await prisma.eshopTrayPrintJob.create({ data: {
        ...founderScope, id, idempotencyKey: key, requestHash: 'f'.repeat(64), schemaVersion: 3, maxAttempts: 1,
        payload: { schemaVersion: 3, source: 'LOCAL_DESKTOP', role: 'FRONT', payloadKind: 'RAW_BYTES',
          orderNo, printJobId: key, rendererVersion: 'network-1', ...raw },
        expiresAt: originalExpiry, nextAttemptAt: receiptTime, createdAt: receiptTime, updatedAt: receiptTime,
      } })
    }
    const capture = { ...recoveryCapture, verifiedNoLocalExecution: true as const, deviceId: founderDeviceId,
      jobs: founderIds.map(id => ({ id, key: keyForFixture(id), requestHash: 'f'.repeat(64),
        updatedAt: receiptTime.toISOString() })) }
    const review = recoveryCommand({ ...recoveryBase, action: 'FOUNDER_REVIEW_DIAMOND_EXPIRED_FRONT',
      jobIds: founderIds, capture, installationId: testInstallationId, requestId: 'founder-review-01' })
    const founderRun = (command: ReturnType<typeof recoveryCommand>, actor = founder, at = startedAt, useScope = founderScope) =>
      runOpsV3QueueRecovery(prisma, useScope, actor, command, () => at)
    assert.deepEqual(await founderRun(review, reviewer), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    assert.deepEqual(await founderRun(review, founder, startedAt, scope), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    await pool.query('UPDATE "Store" SET "code"=$1', ['OTHER-STORE'])
    assert.deepEqual(await founderRun(review), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    await pool.query('UPDATE "Store" SET "code"=$1', ['ST883DC00C'])
    await pool.query('UPDATE "OpsAdmin" SET "status"=$1 WHERE "id"=$2', ['DISABLED', founder.id])
    assert.deepEqual(await founderRun(review), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    await pool.query('UPDATE "OpsAdmin" SET "status"=$1 WHERE "id"=$2', ['ACTIVE', founder.id])
    assert.deepEqual(await founderRun({ ...review, jobIds: founderIds.slice(0, 2) }),
      { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    assert.deepEqual(await founderRun(recoveryCommand({ ...recoveryBase,
      action: 'FOUNDER_REVIEW_DIAMOND_EXPIRED_FRONT', jobIds: founderIds,
      requestId: 'founder-wrong-device', installationId: testInstallationId,
      capture: { ...capture, deviceId: 'test-device-01' },
    })),
      { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    const approved = await founderRun(review)
    assert.ok(approved.ok, JSON.stringify(approved))
    assert.deepEqual(await founderRun({ ...review, requestId: 'founder-second-review' }),
      { ok: false, code: 'FOUNDER_RECOVERY_ALREADY_AUTHORIZED' })
    const expiry = recoveryCommand({ ...recoveryBase, action: 'FOUNDER_EXPIRE_DIAMOND_UNEXECUTED_FRONT',
      jobIds: founderIds, evidenceId: approved.evidenceId, requestId: 'founder-expire-01' })
    assert.deepEqual(await founderRun(expiry, executor), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    assert.deepEqual(await founderRun(expiry, founder, new Date(startedAt.getTime() + 301_000)),
      { ok: false, code: 'QUEUE_EVIDENCE_STALE' })
    const completed = await founderRun(expiry)
    assert.ok(completed.ok, JSON.stringify(completed))
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { status: 'EXPIRED', effectBoundary: 'NOT_CROSSED' } }), 3)
    const audit = await prisma.operationLog.findFirstOrThrow({ where: { actionType: 'FOUNDER_EXPIRE_DIAMOND_UNEXECUTED_FRONT' } })
    assert.equal((audit.payloadSnapshot as Record<string, unknown>).founderEmergency, true)
    assert.equal((audit.payloadSnapshot as Record<string, unknown>).executorId, founder.id)
    assert.deepEqual(await founderRun(expiry), completed)
    assert.deepEqual(await founderRun({ ...expiry, requestId: 'founder-expire-again' }),
      { ok: false, code: 'QUEUE_EVIDENCE_CONSUMED' })
    assert.equal(await prisma.operationLog.count({ where: { actionType: 'FOUNDER_EXPIRE_DIAMOND_UNEXECUTED_FRONT' } }), 1)
    const nextBatchExpiry = new Date(startedAt.getTime() + 60_000)
    await prisma.v3PrintControlPlane.updateMany({ data: {
      mode: 'V3_ACTIVE', ownerDeviceId: founderDeviceId, ownerEpoch: 5,
      stateVersion: 11, leaseId: 'founder-new-lease', leaseExpiresAt: nextBatchExpiry,
    } })
    await prisma.v3PrintExecutionBatch.create({ data: {
      ...founderScope, id: 'founder-new-batch', controlPlaneId: 'test-plane-01', ownerDeviceId: founderDeviceId,
      ownerEpoch: 5, stateVersion: 11, leaseId: 'founder-new-lease', mode: 'V3_ACTIVE',
      expiresAt: nextBatchExpiry, createdAt: startedAt,
    } })
    assert.deepEqual(await deliverV3PrintIntent(prisma as unknown as Parameters<typeof deliverV3PrintIntent>[0], {
      ...founderScope, batchId: 'founder-new-batch', deviceId: founderDeviceId, role: 'FRONT',
    }, startedAt), { ok: true, job: null })
  })

  // Synthetic database fixtures use only the original audit's public binding.
  // No Production installation HMAC, ledger/outbox digest, secret or receipt
  // bytes are copied. Windows identity and bytes below are test-only fixtures.
  const compensationOriginal = {
  "id": "cmw53mwgf000108i4xv786pi5",
  "requestId": "5937c41d-ccdb-487c-82bd-645d07f38d9f",
  "createdAt": "2026-11-06T14:58:00.428Z",
  "actionType": "FOUNDER_REVIEW_DIAMOND_EXPIRED_FRONT",
  "status": "SUCCESS",
  "binding": {
    "jobs": [
      {
        "id": "cmw0jlsme000v08kzgyiybcqg",
        "key": "network:09077219d26a53e9146a7f3accbda41397206292bf7c91b981c2610f2768a855",
        "expiresAt": "2026-11-04T10:26:07.310Z",
        "updatedAt": "2026-11-03T10:26:16.325Z",
        "requestHash": "f9c97bc48de154b301008553fa7356c066f56762e99e279c6d4bfd7f11ce96f7",
        "receiptCreatedAt": "2026-11-03T10:26:07.310Z"
      },
      {
        "id": "cmw0k7dgw001c08kz5xirfxzv",
        "key": "network:0cb47cc27b1c5c969da9f7b3c742c1d4bbf43a0eb80afdba8b79ba5979d11d5e",
        "expiresAt": "2026-11-04T10:42:54.520Z",
        "updatedAt": "2026-11-03T10:43:02.606Z",
        "requestHash": "4f95efe92016bc563b09c6232073eb7336731250207321c75fc86661505d4f35",
        "receiptCreatedAt": "2026-11-03T10:42:54.520Z"
      },
      {
        "id": "cmw0kwwta001v08jv6q6rl2f4",
        "key": "network:1278898eee83ae82edfa72d866018fdf5c4b4935f3031e03b83015dea4732971",
        "expiresAt": "2026-11-04T11:02:45.845Z",
        "updatedAt": "2026-11-03T11:02:54.524Z",
        "requestHash": "e69d36b521e7b52b24534bbf42e54329958528d9e95af7466a1d8e3089e328ad",
        "receiptCreatedAt": "2026-11-03T11:02:45.845Z"
      }
    ],
    "fence": {
      "ownerEpoch": 1,
      "releasedAt": "2026-11-03T11:42:48.649Z",
      "stateVersion": 696
    },
    "reason": "EXPIRED_UNEXECUTED_FRONT_RECOVERY",
    "capture": {
      "deviceId": "cmvyx1jes000208l14t5vf9ur",
      "captureId": "451a3438-1031-4e39-be5d-6e762d39e08d",
      "capturedAt": "2026-11-06T14:57:41.747Z",
      "ownerEpoch": 1,
      "releasedAt": "2026-11-03T11:42:48.649Z",
      "releasedBatchId": "cmw0mbrad001h07l61ak5u0yy"
    },
    "reviewerId": "cmnko00l2000004juew5h2djr",
    "founderEmergency": true
  }
}
  const compScope = { tenantId: 'cmvulpn2e000006jvsqrt3y2n', storeId: 'cmvulpn8r000106jvpo58kye4' }
  const compFounder = { id: 'cmnko00l2000004juew5h2djr', role: 'SUPER_ADMIN' }
  const compAt = new Date('2026-11-06T16:00:01.000Z')
  const compReviewAction = 'FOUNDER_REVIEW_DIAMOND_TIMEOUT_COMPENSATION'
  const compExpireAction = 'FOUNDER_EXPIRE_DIAMOND_TIMEOUT_COMPENSATION'
  const compJobIds = compensationOriginal.binding.jobs.map(job => job.id)
  const compOriginalCapture = {
    ...recoveryCapture, ...compensationOriginal.binding.capture, verifiedNoLocalExecution: true as const,
    deviceObservedAt: compensationOriginal.binding.capture.capturedAt,
    historyVerifiedFrom: compensationOriginal.binding.jobs[0].receiptCreatedAt,
    jobs: compensationOriginal.binding.jobs.map(({ id, key, requestHash, updatedAt }) => ({ id, key, requestHash, updatedAt })),
  }

  async function resetCompensation(at = compAt) {
    await reset()
    await pool.query('UPDATE "Store" SET "id"=$1,"tenantId"=$2,"code"=$3', [compScope.storeId, compScope.tenantId, 'ST883DC00C'])
    await pool.query(`INSERT INTO "OpsAdmin" VALUES ($1,'ACTIVE','SUPER_ADMIN')`, [compFounder.id])
    await pool.query('UPDATE "DesktopDevice" SET "id"=$1,"tenantId"=$2,"storeId"=$3', [compOriginalCapture.deviceId, compScope.tenantId, compScope.storeId])
    await prisma.v3PrintControlPlane.updateMany({ data: {
      ...compScope, stateVersion: 696, ownerEpoch: 1, handoffRequestedAt: new Date(compOriginalCapture.releasedAt),
    } })
    await prisma.v3PrintExecutionBatch.updateMany({ data: {
      ...compScope, id: compOriginalCapture.releasedBatchId, ownerDeviceId: compOriginalCapture.deviceId,
      ownerEpoch: 1, stateVersion: 695, revokedAt: new Date(compOriginalCapture.releasedAt),
      expiresAt: new Date('2026-11-03T11:43:48.649Z'),
    } })
    await prisma.eshopTrayPrintJob.deleteMany()
    await pool.query('DELETE FROM "SaleRecord"')
    for (const [index, job] of compensationOriginal.binding.jobs.entries()) {
      const orderNo = ['S-20261103-ST883DC00C-0001', 'S-20261103-ST883DC00C-0003', 'S-20261103-ST883DC00C-0004'][index]
      await pool.query(`INSERT INTO "SaleRecord" VALUES ($1,$2,$3,$4,$4,'COMPLETED','SALE',$5)`, [
        job.id, compScope.tenantId, compScope.storeId, orderNo, job.receiptCreatedAt.slice(0, -1),
      ])
      await prisma.eshopTrayPrintJob.create({ data: {
        ...compScope, id: job.id, idempotencyKey: job.key, requestHash: job.requestHash,
        schemaVersion: 3, maxAttempts: 1, status: 'PENDING',
        payload: { schemaVersion: 3, source: 'LOCAL_DESKTOP', role: 'FRONT', payloadKind: 'RAW_BYTES',
          orderNo, printJobId: job.key, rendererVersion: 'network-1', ...raw },
        expiresAt: new Date(job.expiresAt), nextAttemptAt: new Date(job.receiptCreatedAt),
        createdAt: new Date(job.updatedAt), updatedAt: new Date(job.updatedAt),
      } })
    }
    await prisma.eshopTrayPrintJob.create({ data: {
      ...compScope, id: 'held-front-sentinel', idempotencyKey: keyForFixture('held-front-sentinel'),
      requestHash: 'a'.repeat(64), schemaVersion: 3, payload: {}, maxAttempts: 1,
      resultMessage: 'V3_DURABLY_HELD', expiresAt: new Date(at.getTime() + 86_400_000),
    } })
    const captureKey = createHash('sha256').update(JSON.stringify([
      compOriginalCapture.deviceId, compOriginalCapture.capturedAt, compOriginalCapture.ledgerSha256, compOriginalCapture.outboxSha256,
    ])).digest('hex')
    await prisma.operationLog.create({ data: {
      ...compScope, id: compensationOriginal.id, requestId: compensationOriginal.requestId,
      createdAt: new Date('2026-11-06T14:58:00.428Z'), targetType: 'V3PrintControlPlane', targetId: 'test-plane-01',
      actionType: 'FOUNDER_REVIEW_DIAMOND_EXPIRED_FRONT', status: 'SUCCESS',
      payloadSnapshot: { ...compensationOriginal.binding, capture: compOriginalCapture, captureKey,
        commandDigest: 'test-only-original-command-not-production', installationIdHash: hashInstallationId(testInstallationId) },
    } })
    const parsed = recoveryCommand({ ...recoveryBase, action: compReviewAction, expectedStateVersion: 696,
      jobIds: compJobIds, requestId: 'compensation-review-01', installationId: testInstallationId,
      capture: { ...compOriginalCapture, captureId: 'new-compensation-capture-01',
        capturedAt: new Date(at.getTime() - 1000).toISOString(), deviceObservedAt: new Date(at.getTime() - 1000).toISOString() },
    })
    if (!('capture' in parsed)) throw new Error('expected compensation review')
    return parsed
  }
  const compRun = (command: ReturnType<typeof recoveryCommand>, actor = compFounder, at = compAt,
    db: Pick<PrismaClient, '$transaction'> = prisma, useScope = compScope) =>
    runOpsV3QueueRecovery(db, useScope, actor, command, () => at)
  async function compRegister(review: ReturnType<typeof recoveryCommand>) {
    const approved = await compRun(review)
    assert.ok(approved.ok, JSON.stringify(approved))
    const expiry = recoveryCommand({ ...recoveryBase, action: compExpireAction, expectedStateVersion: 696,
      jobIds: compJobIds, evidenceId: approved.evidenceId, requestId: 'compensation-expire-01' })
    if (!('evidenceId' in expiry)) throw new Error('expected compensation expire')
    return expiry
  }
  async function assertCompensationUnchanged(grants = 0) {
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: {
      id: { in: compJobIds }, status: 'PENDING', attemptCount: 0, claimAttempt: 0, completedAt: null,
    } }), 3)
    assert.equal(await prisma.operationLog.count({ where: { actionType: compReviewAction } }), grants)
    assert.equal(await prisma.operationLog.count({ where: { actionType: compExpireAction } }), 0)
    assert.equal(await prisma.operationLog.count({ where: { id: compensationOriginal.id } }), 1)
    const plane = await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { storeId: compScope.storeId } })
    assert.equal(plane.mode, 'BLOCKED_UNKNOWN'); assert.equal(plane.stateVersion, 696)
    assert.equal(plane.ownerDeviceId, null); assert.equal(plane.leaseId, null)
    const held = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: 'held-front-sentinel' } })
    assert.equal(held.status, 'PENDING'); assert.equal(held.resultMessage, 'V3_DURABLY_HELD')
  }

  await t.test('compensation parser uses distinct exact commands and rejects caller-provided grants', async () => {
    const review = await resetCompensation()
    assert.equal(review.action, compReviewAction)
    for (const extra of [{ admissionId: 'caller-grant' }, { originalReviewId: compensationOriginal.id },
      { compensation: { approved: true } }, { expiresAt: '2099-01-01T00:00:00.000Z' }]) {
      assert.deepEqual(parseOpsV3QueueRecoveryCommand({ ...review, confirmed: true, ...extra }),
        { ok: false, code: 'INVALID_QUEUE_RECOVERY_COMMAND' })
    }
    assert.deepEqual(parseOpsV3QueueRecoveryCommand({ ...review, confirmed: false }), { ok: false, code: 'INVALID_QUEUE_RECOVERY_COMMAND' })
    assert.deepEqual(parseOpsV3QueueRecoveryCommand({ ...review, confirmed: true, installationId: undefined }), { ok: false, code: 'INVALID_QUEUE_RECOVERY_COMMAND' })
    await assertCompensationUnchanged()
  })

  await t.test('compensation REVIEW is append-only single-use; exact replay cannot create another grant', async () => {
    const review = await resetCompensation()
    const original = await prisma.operationLog.findUniqueOrThrow({ where: { id: compensationOriginal.id } })
    const approved = await compRun(review)
    assert.ok(approved.ok, JSON.stringify(approved))
    await assertCompensationUnchanged(1)
    assert.deepEqual(await compRun(review, compFounder, new Date('2026-11-09T00:00:00.000Z')), approved)
    assert.deepEqual(await compRun({ ...review, requestId: 'compensation-review-02' }), { ok: false, code: 'DIAMOND_COMPENSATION_ALREADY_AUTHORIZED' })
    assert.deepEqual(await compRun(recoveryCommand({ ...review, confirmed: true, action: 'FOUNDER_REVIEW_DIAMOND_EXPIRED_FRONT', requestId: 'original-founder-still-spent' })),
      { ok: false, code: 'FOUNDER_RECOVERY_ALREADY_AUTHORIZED' })
    assert.deepEqual(await prisma.operationLog.findUniqueOrThrow({ where: { id: compensationOriginal.id } }), original)
    const grant = await prisma.operationLog.findUniqueOrThrow({ where: { id: approved.evidenceId } })
    const payload = grant.payloadSnapshot as any
    assert.equal(payload.compensation.originalReviewId, original.id)
    assert.equal(payload.compensation.failedRequestId, 'a890b5c7-ee21-4458-99cc-8abdc978fd80')
    assert.equal(payload.compensation.failureLogSha256, '10e59f70b711a885a538f55332b4c12f964ff39d950c81a02de9737eb837c54f')
    assert.equal('installationId' in payload, false)
    assert.deepEqual(await compRun({ ...review, capture: { ...review.capture!, captureId: 'conflicting-capture-01' } } as typeof review),
      { ok: false, code: 'QUEUE_REQUEST_CONFLICT' })
    await assertCompensationUnchanged(1)
  })

  await t.test('compensation pins the actual Founder, tenant, store, device and complete job set', async () => {
    const review = await resetCompensation()
    for (const actor of [{ ...compFounder, role: 'OPS_ADMIN' }, { id: 'other-super-admin', role: 'SUPER_ADMIN' }]) {
      assert.deepEqual(await compRun(review, actor), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    }
    for (const useScope of [{ ...compScope, tenantId: 'other-tenant' }, { ...compScope, storeId: 'other-store' }]) {
      assert.deepEqual(await compRun(review, compFounder, compAt, prisma, useScope), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    }
    assert.deepEqual(await compRun({ ...review, jobIds: compJobIds.slice(0, 2) }), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    assert.deepEqual(await compRun({ ...review, expectedStateVersion: 697 }), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    const wrongDevice = recoveryCommand({ ...review, confirmed: true, capture: { ...compOriginalCapture, deviceId: 'another-device-01' } })
    assert.deepEqual(await compRun(wrongDevice), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    await pool.query('UPDATE "OpsAdmin" SET "status"=\'DISABLED\' WHERE "id"=$1', [compFounder.id])
    assert.deepEqual(await compRun(review), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    await assertCompensationUnchanged()
  })

  await t.test('compensation requires the exact original successful audit and unchanged original job identities', async () => {
    for (const mutation of ['missing', 'request', 'createdAt', 'reviewer', 'fence', 'jobs']) {
      const review = await resetCompensation()
      const original = await prisma.operationLog.findUniqueOrThrow({ where: { id: compensationOriginal.id } })
      const payload = original.payloadSnapshot as any
      if (mutation === 'missing') await prisma.operationLog.delete({ where: { id: original.id } })
      else if (mutation === 'request') await prisma.operationLog.update({ where: { id: original.id }, data: { requestId: 'wrong-original-request' } })
      else if (mutation === 'createdAt') await prisma.operationLog.update({ where: { id: original.id }, data: { createdAt: new Date(original.createdAt.getTime() + 1) } })
      else {
        if (mutation === 'reviewer') payload.reviewerId = 'other-original-founder'
        if (mutation === 'fence') payload.fence.ownerEpoch = 2
        if (mutation === 'jobs') payload.jobs[0].requestHash = 'a'.repeat(64)
        await prisma.operationLog.update({ where: { id: original.id }, data: { payloadSnapshot: payload } })
      }
      assert.deepEqual(await compRun(review), { ok: false, code: ['missing', 'request'].includes(mutation)
        ? 'DIAMOND_COMPENSATION_ORIGINAL_REQUIRED' : 'DIAMOND_COMPENSATION_ORIGINAL_MISMATCH' })
      assert.equal(await prisma.operationLog.count({ where: { actionType: compReviewAction } }), 0)
    }
    let review = await resetCompensation()
    await prisma.eshopTrayPrintJob.update({ where: { id: compJobIds[0] }, data: { requestHash: 'a'.repeat(64) } })
    if (!('capture' in review)) throw new Error('expected evidence command')
    review.capture.jobs[0].requestHash = 'a'.repeat(64)
    assert.deepEqual(await compRun(review), { ok: false, code: 'QUEUE_EVIDENCE_JOB_MISMATCH' })
    review = await resetCompensation()
    await prisma.operationLog.create({ data: { ...compScope, targetType: 'V3PrintControlPlane', targetId: 'test-plane-01',
      actionType: 'FOUNDER_EXPIRE_DIAMOND_UNEXECUTED_FRONT', status: 'SUCCESS', payloadSnapshot: { evidenceId: compensationOriginal.id } } })
    assert.deepEqual(await compRun(review), { ok: false, code: 'DIAMOND_COMPENSATION_ALREADY_COMPLETED' })
  })

  await t.test('compensation rechecks installation identity and refuses active or ambiguous execution fences', async () => {
    for (const mutation of ['installation', 'original-installation', 'device-revoked', 'version', 'owner', 'epoch', 'release', 'batch', 'claim', 'unknown']) {
      const review = await resetCompensation()
      let code = 'EVIDENCE_DEVICE_INVALID'
      if (mutation === 'installation') await pool.query('UPDATE "DesktopDevice" SET "installationIdHash"=$1', ['a'.repeat(64)])
      if (mutation === 'original-installation') {
        const old = await prisma.operationLog.findUniqueOrThrow({ where: { id: compensationOriginal.id } })
        await prisma.operationLog.update({ where: { id: old.id }, data: { payloadSnapshot: { ...(old.payloadSnapshot as any), installationIdHash: 'b'.repeat(64) } } })
      }
      if (mutation === 'device-revoked') await pool.query('UPDATE "DesktopDevice" SET "status"=\'REVOKED\'')
      if (mutation === 'version') { await prisma.v3PrintControlPlane.updateMany({ data: { stateVersion: 697 } }); code = 'CONCURRENT_STATE_CHANGE' }
      if (mutation === 'owner') { await prisma.v3PrintControlPlane.updateMany({ data: { ownerDeviceId: compOriginalCapture.deviceId } }); code = 'QUEUE_FENCE_NOT_RELEASED' }
      if (mutation === 'epoch') { await prisma.v3PrintControlPlane.updateMany({ data: { ownerEpoch: 2 } }); code = 'QUEUE_EVIDENCE_FENCE_MISMATCH' }
      if (mutation === 'release') { await prisma.v3PrintControlPlane.updateMany({ data: { handoffRequestedAt: new Date('2026-11-03T11:42:48.650Z') } }); code = 'QUEUE_EVIDENCE_FENCE_MISMATCH' }
      if (mutation === 'batch') { await prisma.v3PrintExecutionBatch.updateMany({ data: { revokedAt: null, expiresAt: new Date(compAt.getTime() + 60_000) } }); code = 'ACTIVE_EXECUTION_BATCH' }
      if (mutation === 'claim') { await prisma.eshopTrayPrintJob.update({ where: { id: compJobIds[0] }, data: { claimAttempt: 1 } }); code = 'QUEUE_JOB_NOT_UNEXECUTED' }
      if (mutation === 'unknown') { await prisma.eshopTrayPrintJob.update({ where: { id: compJobIds[0] }, data: { effectBoundary: 'CROSSING_UNKNOWN' } }); code = 'QUEUE_JOB_NOT_UNEXECUTED' }
      assert.deepEqual(await compRun(review), { ok: false, code }, mutation)
      assert.equal(await prisma.operationLog.count({ where: { actionType: compReviewAction } }), 0)
    }
  })

  await t.test('compensation rejects stale/reused capture, enforces finite window and rechecks expiry after audit', async () => {
    let review = await resetCompensation()
    assert.deepEqual(await compRun(review, compFounder, new Date(compAt.getTime() + 30_001)), { ok: false, code: 'QUEUE_EVIDENCE_STALE' })
    if (!('capture' in review)) throw new Error('expected evidence command')
    assert.deepEqual(await compRun({ ...review, capture: compOriginalCapture }), { ok: false, code: 'QUEUE_EVIDENCE_STALE' })
    assert.deepEqual(await compRun({ ...review, capture: { ...review.capture, captureId: compOriginalCapture.captureId } }), { ok: false, code: 'QUEUE_EVIDENCE_CAPTURE_REUSED' })
    assert.deepEqual(await compRun(review, compFounder, new Date('2026-11-06T15:02:50.680Z')), { ok: false, code: 'DIAMOND_COMPENSATION_EXPIRED' })
    assert.deepEqual(await compRun(review, compFounder, new Date('2026-11-08T00:00:00.000Z')), { ok: false, code: 'DIAMOND_COMPENSATION_EXPIRED' })
    const boundary = new Date('2026-11-07T23:59:59.999Z')
    review = await resetCompensation(boundary)
    let reads = 0
    assert.deepEqual(await runOpsV3QueueRecovery(prisma, compScope, compFounder, review,
      () => ++reads === 1 ? boundary : new Date(boundary.getTime() + 1)), { ok: false, code: 'DIAMOND_COMPENSATION_EXPIRED' })
    await assertCompensationUnchanged()
  })

  await t.test('concurrent compensation requests create one grant; losing request cannot renew it', async () => {
    const review = await resetCompensation()
    const results = await Promise.all([compRun(review), compRun({ ...review, requestId: 'concurrent-comp-review-02' })])
    assert.equal(results.filter(result => result.ok).length, 1)
    for (const result of results) if (!result.ok) assert.ok(['CONCURRENT_STATE_CHANGE', 'DIAMOND_COMPENSATION_ALREADY_AUTHORIZED'].includes(result.code), JSON.stringify(result))
    await assertCompensationUnchanged(1)
    assert.deepEqual(await compRun({ ...review, requestId: 'third-comp-review-03' }), { ok: false, code: 'DIAMOND_COMPENSATION_ALREADY_AUTHORIZED' })
  })

  await t.test('compensation REVIEW audit failure and 5000ms timeout roll back the grant without touching jobs', async () => {
    let review = await resetCompensation()
    await pool.query(`ALTER TABLE "OperationLog" ADD CONSTRAINT test_no_comp_review CHECK ("actionType" <> '${compReviewAction}')`)
    try { await assert.rejects(compRun(review)); await assertCompensationUnchanged() }
    finally { await pool.query('ALTER TABLE "OperationLog" DROP CONSTRAINT test_no_comp_review') }
    assert.equal((await compRun(review)).ok, true)
    review = await resetCompensation()
    const delayed = delayedExpiryDb({ delayMs: 5_300, auditAction: compReviewAction })
    await assert.rejects(compRun(review, compFounder, compAt, delayed.db),
      (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'P2028')
    assert.equal(delayed.updateCalls(), 0); await assertCompensationUnchanged()
    assert.equal((await compRun(review)).ok, true)
  })

  await t.test('compensation EXPIRE requires its own fresh linked grant and exact actor; old actions stay separate', async () => {
    const review = await resetCompensation()
    const expiry = await compRegister(review)
    assert.deepEqual(await compRun({ ...expiry, evidenceId: compensationOriginal.id }), { ok: false, code: 'QUEUE_EVIDENCE_REQUIRED' })
    assert.deepEqual(await compRun(recoveryCommand({ ...expiry, confirmed: true, action: 'FOUNDER_EXPIRE_DIAMOND_UNEXECUTED_FRONT' })), { ok: false, code: 'QUEUE_EVIDENCE_REQUIRED' })
    assert.deepEqual(await compRun(expiry, { id: 'another-founder', role: 'SUPER_ADMIN' }), { ok: false, code: 'QUEUE_RECOVERY_FORBIDDEN' })
    assert.deepEqual(await compRun(expiry, compFounder, new Date(compAt.getTime() + 300_001)), { ok: false, code: 'QUEUE_EVIDENCE_STALE' })
    assert.deepEqual(await compRun({ ...review, requestId: 'comp-review-after-expiry' }, compFounder, new Date(compAt.getTime() + 300_001)),
      { ok: false, code: 'DIAMOND_COMPENSATION_ALREADY_AUTHORIZED' })
    const grant = await prisma.operationLog.findUniqueOrThrow({ where: { id: expiry.evidenceId } })
    const payload = grant.payloadSnapshot as any
    payload.compensation.originalReviewId = 'different-original-evidence'
    await prisma.operationLog.update({ where: { id: grant.id }, data: { payloadSnapshot: payload } })
    assert.deepEqual(await compRun(expiry), { ok: false, code: 'DIAMOND_COMPENSATION_ORIGINAL_MISMATCH' })
    await assertCompensationUnchanged(1)
  })

  await t.test('compensation EXPIRE preserves 10s audit atomicity, rolls back failures and never releases held jobs', async () => {
    let review = await resetCompensation()
    let expiry = await compRegister(review)
    await pool.query(`ALTER TABLE "OperationLog" ADD CONSTRAINT test_no_comp_expire CHECK ("actionType" <> '${compExpireAction}')`)
    try { await assert.rejects(compRun(expiry)); await assertCompensationUnchanged(1) }
    finally { await pool.query('ALTER TABLE "OperationLog" DROP CONSTRAINT test_no_comp_expire') }
    let delayed = delayedExpiryDb({ delayMs: 10_300, auditAction: compExpireAction })
    await assert.rejects(compRun(expiry, compFounder, compAt, delayed.db),
      (error: unknown) => !!error && typeof error === 'object' && 'code' in error && error.code === 'P2028')
    await assertCompensationUnchanged(1)
    assert.deepEqual(await compRun({ ...review, requestId: 'no-renew-after-timeout' }), { ok: false, code: 'DIAMOND_COMPENSATION_ALREADY_AUTHORIZED' })
    delayed = delayedExpiryDb({ delayMs: 5_700, auditAction: compExpireAction })
    const original = await prisma.operationLog.findUniqueOrThrow({ where: { id: compensationOriginal.id } })
    const before = await prisma.eshopTrayPrintJob.findMany({ where: { id: { in: compJobIds } }, orderBy: { id: 'asc' } })
    const completed = await compRun(expiry, compFounder, compAt, delayed.db)
    assert.ok(completed.ok, JSON.stringify(completed)); assert.equal(delayed.updateCalls(), 1)
    assert.deepEqual(delayed.budgets, [{ isolationLevel: 'Serializable', timeout: 10_000 }])
    assert.deepEqual(await compRun(expiry, compFounder, new Date('2026-11-09T00:00:00.000Z')), completed)
    assert.equal(await prisma.operationLog.count({ where: { actionType: compExpireAction } }), 1)
    assert.deepEqual(await compRun({ ...expiry, requestId: 'new-expire-after-success' }), { ok: false, code: 'DIAMOND_COMPENSATION_ALREADY_COMPLETED' })
    assert.deepEqual(await prisma.operationLog.findUniqueOrThrow({ where: { id: compensationOriginal.id } }), original)
    const after = await prisma.eshopTrayPrintJob.findMany({ where: { id: { in: compJobIds } }, orderBy: { id: 'asc' } })
    for (const [index, job] of after.entries()) {
      assert.equal(job.status, 'EXPIRED'); assert.equal(job.effectBoundary, 'NOT_CROSSED')
      assert.equal(job.idempotencyKey, before[index].idempotencyKey); assert.equal(job.requestHash, before[index].requestHash)
      assert.deepEqual(job.payload, before[index].payload); assert.equal(job.attemptCount, 0); assert.equal(job.claimAttempt, 0)
    }
    const plane = await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { storeId: compScope.storeId } })
    assert.equal(plane.mode, 'BLOCKED_UNKNOWN'); assert.equal(plane.stateVersion, 696); assert.equal(plane.ownerDeviceId, null)
    const held = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: 'held-front-sentinel' } })
    assert.equal(held.status, 'PENDING'); assert.equal(held.resultMessage, 'V3_DURABLY_HELD')
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM "SaleRecord"')).rows[0].n, 3)
  })

  await t.test('same-request concurrent compensation is idempotent without another grant', async () => {
    const review = await resetCompensation()
    const results = await Promise.all([compRun(review), compRun(review)])
    const committed = results.find(result => result.ok)
    assert.ok(committed)
    for (const result of results) if (result.ok) assert.deepEqual(result, committed)
    else assert.equal(result.code, 'CONCURRENT_STATE_CHANGE')
    assert.deepEqual(await compRun(review), committed)
    await assertCompensationUnchanged(1)
  })

  await t.test('compensation EXPIRE crossing policy deadline rolls back all rows and its audit', async () => {
    const boundary = new Date('2026-11-07T23:59:59.999Z')
    const review = await resetCompensation(boundary)
    const approved = await compRun(review, compFounder, boundary)
    assert.ok(approved.ok, JSON.stringify(approved))
    const expiry = recoveryCommand({ ...recoveryBase, action: compExpireAction, expectedStateVersion: 696,
      jobIds: compJobIds, evidenceId: approved.evidenceId, requestId: 'comp-expire-policy-boundary' })
    let reads = 0
    assert.deepEqual(await runOpsV3QueueRecovery(prisma, compScope, compFounder, expiry,
      () => ++reads === 1 ? boundary : new Date(boundary.getTime() + 1)), { ok: false, code: 'DIAMOND_COMPENSATION_EXPIRED' })
    await assertCompensationUnchanged(1)
  })

  await t.test('explicit replacement alone creates one start under concurrent confirmation and leaves all old jobs intact', async () => {
    await reset()
    await pool.query(`ALTER TABLE "DesktopDevice" ADD COLUMN "activeSlot" text DEFAULT 'ACTIVE', ADD COLUMN "tokenExpiresAt" timestamp(3) DEFAULT ((now() AT TIME ZONE 'UTC') + interval '1 day'), ADD COLUMN "tokenVersion" integer DEFAULT 1`)
    const target = 'takeover-target'
    await pool.query('INSERT INTO "DesktopDevice" VALUES ($1,$2,$3,\'ACTIVE\',$4)', [target, scope.tenantId, scope.storeId, 'a'.repeat(64)])
    const old = await prisma.v3PrintControlPlane.update({ where: { storeId: scope.storeId },
      data: { mode: 'V3_ACTIVE', ownerDeviceId: 'test-device-01' } })
    const jobs = await prisma.eshopTrayPrintJob.findMany({ orderBy: { id: 'asc' } })
    const ops = { ...scope, actorUserId: 'store-owner-fixture', intendedOwnerDeviceId: target, confirmationId: 'confirm-fixture-replacement' }
    const previous = { previousDeviceId: old.ownerDeviceId!, previousEpoch: old.ownerEpoch, previousDeviceStopped: true as const }
    await pool.query(`UPDATE "DesktopDevice" SET "tokenExpiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 minute' WHERE id = $1`, [target])
    const expiry = await prisma.desktopDevice.findUniqueOrThrow({ where: { id: target }, select: { tokenExpiresAt: true } })
    assert.ok(expiry.tokenExpiresAt && expiry.tokenExpiresAt.getTime() < Date.now() - 50_000)
    const beginRequest = { ...ops, expectedStateVersion: old.stateVersion, replacement: { phase: 'BEGIN' as const, ...previous } }
    assert.deepEqual(await controlledV3OwnerHandoff(prisma as any, beginRequest), { ok: false, code: 'HANDOFF_INTENDED_OWNER_INVALID' })
    await pool.query(`UPDATE "DesktopDevice" SET "tokenExpiresAt" = (now() AT TIME ZONE 'UTC') + interval '1 day' WHERE id = $1`, [target])
    assert.deepEqual(await controlledV3OwnerHandoff(prisma as any, { ...beginRequest, replacement: { ...beginRequest.replacement, previousDeviceStopped: false as any } }),
      { ok: false, code: 'HANDOFF_OLD_DEVICE_STOP_REQUIRED' })
    const before = await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } })
    assert.deepEqual(await controlledV3OwnerHandoff(prisma as any, beginRequest), { ok: false, code: 'HANDOFF_TARGET_NOT_READY' })
    assert.deepEqual(await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } }), before)
    const { preparePrintReplacementTarget, listPrintReplacementTargets } = await import('../lib/v3-print-replacement-target')
    await pool.query('INSERT INTO "ComputerBinding" (id,"tenantId","storeId","parentDesktopDeviceId") VALUES ($1,$2,$3,$4)',
      ['fixture-child', scope.tenantId, scope.storeId, target])
    const targetProof = await preparePrintReplacementTarget(prisma, { ...scope, deviceId: target, tokenVersion: 1 })
    assert.ok(targetProof)
    ops.confirmationId = targetProof.confirmationId
    assert.deepEqual(await listPrintReplacementTargets(prisma, { ...scope, tenantId: 'other-tenant' }), [])
    assert.deepEqual((await listPrintReplacementTargets(prisma, scope)).map(row => row.deviceId), [target])
    const { confirmPrintReplacement } = await import('../lib/v3-print-control-plane')
    const atomic = () => confirmPrintReplacement(prisma as any, { ...ops, expectedStateVersion: old.stateVersion }, previous)
    await pool.query(`UPDATE "V3PrintExecutionBatch" SET "revokedAt"=NULL, "expiresAt" = (now() AT TIME ZONE 'UTC') + interval '10 minutes'`)
    assert.deepEqual(await atomic(), { ok: false, code: 'HANDOFF_QUARANTINE_ACTIVE' })
    assert.deepEqual(await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } }), before)
    assert.equal(await prisma.operationLog.count({ where: { actionType: 'V3_PRINT_CONTROLLED_HANDOFF' } }), 0)
    await pool.query('UPDATE "V3PrintExecutionBatch" SET "revokedAt"=now()')
    await pool.query(`ALTER TABLE "OperationLog" ADD CONSTRAINT reject_atomic CHECK ("message" IS DISTINCT FROM 'HANDOFF_CONFIRMED')`)
    try { await assert.rejects(atomic()) } finally { await pool.query('ALTER TABLE "OperationLog" DROP CONSTRAINT reject_atomic') }
    assert.deepEqual(await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } }), before)
    assert.equal(await prisma.operationLog.count({ where: { actionType: 'V3_PRINT_CONTROLLED_HANDOFF' } }), 0)
    const begin = await controlledV3OwnerHandoff(prisma as any, { ...ops, expectedStateVersion: old.stateVersion, replacement: { phase: 'BEGIN', ...previous } })
    assert.ok(begin.ok, JSON.stringify(begin))
    const { readPrintExecutionStart } = await import('../lib/v3-print-execution-start')
    assert.equal(await readPrintExecutionStart(prisma, scope), null)
    const confirm = { ...ops, expectedStateVersion: old.stateVersion + 1, replacement: { phase: 'CONFIRM' as const, ...previous } }
    await pool.query('UPDATE "DesktopDevice" SET "tokenVersion"=2 WHERE id=$1', [target])
    assert.deepEqual(await controlledV3OwnerHandoff(prisma as any, confirm), { ok: false, code: 'HANDOFF_TARGET_NOT_READY' })
    await pool.query('UPDATE "DesktopDevice" SET "tokenVersion"=1 WHERE id=$1', [target])
    const mismatch = await controlledV3OwnerHandoff(prisma as any, { ...confirm, actorUserId: 'other-owner' })
    assert.deepEqual(mismatch, { ok: false, code: 'REPLACEMENT_CONFIRMATION_MISMATCH' })
    // Fail the final append-only audit. The epoch and activation must roll back with it.
    await pool.query(`ALTER TABLE "OperationLog" ADD CONSTRAINT reject_replacement CHECK ("message" IS DISTINCT FROM 'HANDOFF_CONFIRMED')`)
    try { await assert.rejects(controlledV3OwnerHandoff(prisma as any, confirm)) }
    finally { await pool.query('ALTER TABLE "OperationLog" DROP CONSTRAINT reject_replacement') }
    assert.equal((await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } })).ownerEpoch, old.ownerEpoch)
    assert.equal(await readPrintExecutionStart(prisma, scope), null)
    const results = await Promise.all([controlledV3OwnerHandoff(prisma as any, confirm), controlledV3OwnerHandoff(prisma as any, confirm)])
    assert.equal(results.filter(result => result.ok).length, 1, JSON.stringify(results))
    const boundary = await readPrintExecutionStart(prisma, scope)
    assert.equal(boundary?.deviceId, target)
    assert.equal(boundary?.ownerEpoch, old.ownerEpoch + 1)
    const plane = await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } })
    const acquiring = { ...scope, deviceId: target, ownerEpoch: plane.ownerEpoch, stateVersion: plane.stateVersion, leaseId: plane.leaseId! }
    assert.equal((await issueV3ExecutionBatch(prisma as any, acquiring)).ok, false)
    const allowed = await issueV3ExecutionBatch(prisma as any, acquiring, { printStartVersion: 1 })
    assert.ok(allowed.ok, JSON.stringify(allowed))
    assert.equal(allowed.value.batch.executionStartAt, boundary!.startedAt)
    assert.deepEqual(await readPrintExecutionStart(prisma, scope), boundary)
    assert.deepEqual(await prisma.eshopTrayPrintJob.findMany({ orderBy: { id: 'asc' } }), jobs)


    // A reset store fixture exercises exactly the one-click route's atomic wrapper with competing requests.
    await reset()
    await pool.query('INSERT INTO "DesktopDevice" VALUES ($1,$2,$3,\'ACTIVE\',$4)', [target, scope.tenantId, scope.storeId, 'b'.repeat(64)])
    await prisma.v3PrintControlPlane.update({ where: { id: old.id }, data: { mode: 'V3_ACTIVE', ownerDeviceId: 'test-device-01' } })
    await pool.query('INSERT INTO "ComputerBinding" (id,"tenantId","storeId","parentDesktopDeviceId") VALUES ($1,$2,$3,$4)',
      ['fixture-child', scope.tenantId, scope.storeId, target])
    const second = await preparePrintReplacementTarget(prisma, { ...scope, deviceId: target, tokenVersion: 1 })
    assert.ok(second)
    ops.confirmationId = second.confirmationId
    const rotation = await pool.connect()
    try {
      await rotation.query('BEGIN')
      await rotation.query('UPDATE "DesktopDevice" SET "tokenVersion"=2 WHERE id=$1', [target])
      const attempt = atomic()
      try {
        const deadline = Date.now() + 2500
        let waiting = false
        do {
          const state = await pool.query(`SELECT 1 FROM pg_stat_activity WHERE datname=current_database()
            AND pid<>pg_backend_pid() AND wait_event_type='Lock' AND query LIKE '%"DesktopDevice"%FOR SHARE%'`)
          waiting = state.rowCount === 1
          if (!waiting) await new Promise(resolve => setTimeout(resolve, 20))
        } while (!waiting && Date.now() < deadline)
        assert.ok(waiting, 'handoff must serialize with a concurrent credential rotation')
        await rotation.query('COMMIT')
      } finally { await rotation.query('ROLLBACK') }
      assert.deepEqual(await attempt, { ok: false, code: 'HANDOFF_TARGET_NOT_READY' })
    } finally { rotation.release() }
    assert.equal((await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } })).ownerDeviceId, old.ownerDeviceId)
    await pool.query('UPDATE "DesktopDevice" SET "tokenVersion"=1 WHERE id=$1', [target])
    const atomicResults = await Promise.all([atomic(), atomic()])
    assert.equal(atomicResults.filter(result => result.ok).length, 1, JSON.stringify(atomicResults))
    assert.equal((await readPrintExecutionStart(prisma, scope))?.ownerEpoch, old.ownerEpoch + 1)
    assert.equal(await prisma.operationLog.count({ where: { actionType: 'V3_PRINT_CONTROLLED_HANDOFF' } }), 2)
    // The same ordinary recovery path works in this unrelated merchant fixture,
    // with a device and state version that have no relationship to a historical case.
    const recoveryOwner = await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } })
    const released = await releaseV3Authority(prisma as any, { ...scope, deviceId: target,
      ownerEpoch: recoveryOwner.ownerEpoch, stateVersion: recoveryOwner.stateVersion, leaseId: recoveryOwner.leaseId! })
    assert.ok(released.ok)
    const blocked = await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } })
    const finish = (action: 'FINALIZE_V3_ACTIVE' | 'FINALIZE_V2_ACTIVE' = 'FINALIZE_V3_ACTIVE') =>
      runPrintModeFinalization(prisma as unknown as OpsPrintControlDb, scope, executor, blocked.stateVersion, action)
    const beforeRecoveryAudits = await prisma.operationLog.count()
    const wrongMode = await finish('FINALIZE_V2_ACTIVE')
    assert.ok(!wrongMode.ok)
    assert.equal(wrongMode.code, 'V2_FALLBACK_REPLAY_RISK')
    const active = await finish()
    assert.ok(!active.ok, 'live batch or unsettled historical queue must block recovery')
    assert.deepEqual(await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } }), blocked)
    assert.equal(await prisma.operationLog.count(), beforeRecoveryAudits)
    await prisma.v3PrintExecutionBatch.updateMany({ where: scope, data: { expiresAt: new Date(0) } })
    await prisma.eshopTrayPrintJob.updateMany({ where: scope, data: { status: 'EXPIRED', effectBoundary: 'NOT_CROSSED', completedAt: new Date() } })
    const settledHistory = await prisma.eshopTrayPrintJob.findMany({ orderBy: { id: 'asc' } })
    const readyRow = await prisma.operationLog.findUniqueOrThrow({ where: { id: ops.confirmationId } })
    await prisma.operationLog.update({ where: { id: readyRow.id }, data: { tenantId: 'different-tenant' } })
    const invalidScope = await finish()
    assert.ok(!invalidScope.ok)
    assert.equal(invalidScope.code, 'HANDOFF_NOT_FINALIZED')
    assert.deepEqual(await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } }), blocked)
    assert.equal(await prisma.operationLog.count(), beforeRecoveryAudits)
    await prisma.operationLog.update({ where: { id: readyRow.id }, data: { tenantId: scope.tenantId } })
    const restored = await finish()
    assert.ok(restored.ok, JSON.stringify(restored))
    assert.equal(restored.legacy, false)
    assert.equal(restored.controlPlane.mode, 'V3_ACTIVE')
    assert.equal(restored.controlPlane.ownerEpoch, blocked.ownerEpoch)
    const owner = await acquireV3Authority(prisma as any, { ...scope, deviceId: target })
    assert.ok(owner.ok)
    assert.equal(owner.value.controlPlane.ownerDeviceId, target)
    assert.equal(owner.value.controlPlane.ownerEpoch, blocked.ownerEpoch + 1)
    const liveOwner = owner.value.controlPlane
    const liveIdentity = { ...scope, deviceId: target, ownerEpoch: liveOwner.ownerEpoch,
      stateVersion: liveOwner.stateVersion, leaseId: liveOwner.leaseId! }
    assert.ok((await renewV3Authority(prisma as any, liveIdentity)).ok)
    assert.deepEqual(await prisma.eshopTrayPrintJob.findMany({ orderBy: { id: 'asc' } }), settledHistory)

    const beforeHandoff = await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } })
    assert.deepEqual(await controlledV3OwnerHandoff(prisma as any, { ...scope, actorUserId: 'fixture-owner',
      intendedOwnerDeviceId: old.ownerDeviceId!, expectedStateVersion: beforeHandoff.stateVersion,
      confirmationId: 'later-legacy-handoff' }), { ok: false, code: 'PRINT_REPLACEMENT_CONFIRMATION_REQUIRED' })
    assert.deepEqual(await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } }), beforeHandoff)
    assert.equal(await prisma.operationLog.count({ where: { actionType: 'V3_PRINT_CONTROLLED_HANDOFF' } }), 2)
    const vacant = await prisma.v3PrintControlPlane.update({ where: { id: old.id }, data: { ownerDeviceId: null } })
    assert.deepEqual(await acquireV3Authority(prisma as any, { ...scope, deviceId: old.ownerDeviceId! }),
      { ok: false, code: 'PRINT_REPLACEMENT_CONFIRMATION_REQUIRED' })
    assert.deepEqual(await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: old.id } }), vacant)

  })

  await t.test('fenced normal exit preserves proof, waits for original batch expiry and permits one explicit replacement', async () => {
    await reset()
    const { preparePrintReplacementTarget, listPrintReplacementTargets } = await import('../lib/v3-print-replacement-target')
    const { confirmPrintReplacement, releaseV3Authority } = await import('../lib/v3-print-control-plane')
    const target = 'test-release-successor'
    await pool.query(`INSERT INTO "DesktopDevice" VALUES ($1,$2,$3,'ACTIVE',$4)`, [target, scope.tenantId, scope.storeId, 'b'.repeat(64)])
    await pool.query('INSERT INTO "ComputerBinding" (id,"tenantId","storeId","parentDesktopDeviceId") VALUES ($1,$2,$3,$4)',
      ['fixture-child', scope.tenantId, scope.storeId, target])
    const device = { ...scope, deviceId: target, tokenVersion: 1 }
    assert.equal(await preparePrintReplacementTarget(prisma, device), null)
    const old = await prisma.v3PrintControlPlane.update({ where: { storeId: scope.storeId }, data: { mode: 'V3_ACTIVE',
      ownerDeviceId: 'test-device-01', leaseId: 'release-test-lease', leaseExpiresAt: new Date(Date.now()+60000), handoffRequestedAt: null } })
    const until = new Date(Date.now()+3000)
    await prisma.v3PrintExecutionBatch.updateMany({ where: { controlPlaneId: old.id }, data: { revokedAt: null, expiresAt: until } })
    const fenced = { ...scope, deviceId: old.ownerDeviceId!, ownerEpoch: old.ownerEpoch, stateVersion: old.stateVersion, leaseId: old.leaseId! }
    await pool.query(`ALTER TABLE "OperationLog" ADD CONSTRAINT reject_receipt CHECK ("actionType" <> 'V3_PRINT_OWNER_FENCED_RELEASE')`)
    try { await assert.rejects(releaseV3Authority(prisma as any, fenced)) }
    finally { await pool.query('ALTER TABLE "OperationLog" DROP CONSTRAINT reject_receipt') }
    assert.deepEqual(await prisma.v3PrintControlPlane.findUniqueOrThrow({where:{id:old.id}}),old)
    assert.equal(await prisma.v3PrintExecutionBatch.count({where:{controlPlaneId:old.id,revokedAt:null}}),1)
    const beforeExit = await preparePrintReplacementTarget(prisma,device)
    assert.ok(beforeExit)
    assert.ok((await releaseV3Authority(prisma as any,fenced)).ok)
    assert.equal((await releaseV3Authority(prisma as any,fenced)).ok,false)
    assert.equal(await prisma.operationLog.count({where:{actionType:'V3_PRINT_OWNER_FENCED_RELEASE'}}),1)
    const released = await prisma.v3PrintControlPlane.findUniqueOrThrow({where:{id:old.id}})
    assert.equal(released.mode,'BLOCKED_UNKNOWN')
    assert.equal(released.ownerDeviceId,null)
    const preparedBeforeExit = await listPrintReplacementTargets(prisma, scope)
    assert.deepEqual(preparedBeforeExit.map(row => row.confirmationId), [beforeExit.confirmationId])
    assert.equal(preparedBeforeExit[0].expectedStateVersion, released.stateVersion)
    assert.deepEqual(await listPrintReplacementTargets(prisma,{...scope,tenantId:'other'}),[])
    const [listed] = preparedBeforeExit
    const previous = {
      previousEpoch: listed.previousEpoch, previousDeviceId: listed.previousDeviceId, previousDeviceStopped: true as const,
    }
    const confirm = () => confirmPrintReplacement(prisma as any, {
      ...scope, actorUserId: 'fixture-real-owner', intendedOwnerDeviceId: listed.deviceId,
      confirmationId: listed.confirmationId, expectedStateVersion: listed.expectedStateVersion,
    }, previous)
    assert.deepEqual(await confirm(),{ok:false,code:'HANDOFF_QUARANTINE_ACTIVE'})
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,until.getTime()-Date.now())+30))
    const job=await prisma.eshopTrayPrintJob.findFirstOrThrow({where:scope})
    await prisma.eshopTrayPrintJob.update({where:{id:job.id},data:{claimTokenHash:'d'.repeat(64),leaseExpiresAt:new Date(0)}})
    assert.deepEqual(await confirm(),{ok:false,code:'V3_EXECUTION_IN_PROGRESS'})
    assert.deepEqual(await prisma.v3PrintControlPlane.findUniqueOrThrow({where:{id:old.id}}),released)
    await prisma.eshopTrayPrintJob.update({where:{id:job.id},data:{claimTokenHash:null,leaseExpiresAt:job.leaseExpiresAt}})
    const history=await prisma.eshopTrayPrintJob.findMany({where:scope,orderBy:{id:'asc'}})
    const result=await Promise.all([confirm(),confirm()])
    assert.equal(result.filter(r=>r.ok).length,1,JSON.stringify(result))
    const current=await prisma.v3PrintControlPlane.findUniqueOrThrow({where:{id:old.id}})
    assert.equal(current.ownerEpoch,old.ownerEpoch+1)
    assert.equal(current.ownerDeviceId,target)
    assert.equal(current.mode,'V3_ACTIVE')
    assert.deepEqual(await prisma.eshopTrayPrintJob.findMany({where:scope,orderBy:{id:'asc'}}),history)
  })

  await t.test('replacement blocks both V2 rollback phases and HELD conversion only in the marked store', async () => {
    await reset()
    const { printStartId } = await import('../lib/v3-print-execution-start')
    const { materializeHeldV3PrintIntents } = await import('../lib/v3-print-job-adapter')
    const plane = await prisma.v3PrintControlPlane.update({ where: { storeId: scope.storeId }, data: { mode: 'V3_ACTIVE' } })
    const history = await prisma.eshopTrayPrintJob.findMany({ orderBy: { id: 'asc' } })
    await prisma.operationLog.create({ data: { ...scope, id: printStartId(scope, plane.ownerEpoch),
      actionType: 'V3_PRINT_CONTROLLED_HANDOFF', targetType: 'V3PrintControlPlane', targetId: plane.id,
      status: 'SUCCESS', message: 'HANDOFF_CONFIRMED', payloadSnapshot: { replacement: true, intendedOwnerDeviceId: 'test-device-01',
        ownerEpoch: plane.ownerEpoch, occurredAt: new Date().toISOString() } } })
    for (const [mode, action, nextMode] of [
      ['V3_ACTIVE', 'START_DEACTIVATION', 'V3_DRAINING'], ['BLOCKED_UNKNOWN', 'FINALIZE_V2_ACTIVE', 'V2_ACTIVE']
    ] as const) {
      const initial = await prisma.v3PrintControlPlane.update({ where: { id: plane.id }, data: { mode } })
      const state = await readOpsPrintModeState(prisma as any, scope)
      assert.equal(state.blocking.v2FallbackReplayRisk, true)
      assert.equal(state.actions.startDeactivation, false)
      assert.equal(state.actions.finalizeV2Active, false)
      const ops = await runOpsPrintModeAction(prisma as any, { ...scope, expectedStateVersion: initial.stateVersion, action,
        operatorAdminId: 'ops-fixture', operatorRole: 'OPS_ADMIN' })
      assert.equal(ops.ok ? 'allowed' : ops.code, 'V2_FALLBACK_REPLAY_RISK')
      assert.deepEqual(await transitionV3PrintMode(prisma as any, { ...scope, expectedStateVersion: initial.stateVersion, nextMode }),
        { ok: false, code: 'V2_FALLBACK_REPLAY_RISK' })
      assert.deepEqual(await prisma.v3PrintControlPlane.findUniqueOrThrow({ where: { id: plane.id } }), initial)
    }
    await assert.rejects(materializeHeldV3PrintIntents(prisma as any, scope, 'V2_ACTIVE', new Date()), /V2_FALLBACK_REPLAY_RISK/)
    assert.deepEqual(await prisma.eshopTrayPrintJob.findMany({ orderBy: { id: 'asc' } }), history)
    assert.equal(await prisma.operationLog.count({ where: { actionType: 'V3_PRINT_MODE_OPERATOR_CONFIRMATION' } }), 0)
    const other = { tenantId: scope.tenantId, storeId: 'separate-test-store' }
    const unmarked = await prisma.v3PrintControlPlane.create({ data: { ...other, id: 'other-plane', mode: 'V3_ACTIVE', ownerEpoch: 2,
      stateVersion: 2, createdAt: now, updatedAt: now } })
    const ordinary = await runOpsPrintModeAction(prisma as any, { ...other, expectedStateVersion: unmarked.stateVersion,
      operatorAdminId: 'ops-fixture', operatorRole: 'OPS_ADMIN', action: 'START_DEACTIVATION' })
    assert.ok(ordinary.ok, JSON.stringify(ordinary))
    assert.equal(ordinary.controlPlane.mode, 'V3_DRAINING')
  })

  await t.test('compensation concurrent EXPIRE cannot consume one grant twice', async () => {
    const expiry = await compRegister(await resetCompensation())
    const results = await Promise.all([compRun(expiry), compRun({ ...expiry, requestId: 'concurrent-comp-expire-02' })])
    assert.equal(results.filter(result => result.ok).length, 1)
    for (const result of results) if (!result.ok) assert.ok(['CONCURRENT_STATE_CHANGE', 'DIAMOND_COMPENSATION_ALREADY_COMPLETED'].includes(result.code), JSON.stringify(result))
    assert.equal(await prisma.operationLog.count({ where: { actionType: compReviewAction } }), 1)
    assert.equal(await prisma.operationLog.count({ where: { actionType: compExpireAction } }), 1)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { status: 'EXPIRED', id: { in: compJobIds } } }), 3)
  })
})
