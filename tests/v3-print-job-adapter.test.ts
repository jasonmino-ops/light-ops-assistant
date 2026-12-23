import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { Prisma } from '@prisma/client'
import { enqueueV3ManualReprintWithDb, V3ReprintError } from '../lib/v3-print-reprint'
import { cancelPendingV3PrintIntent, cancelUnclaimedV3PrintReprints, deliverV3PrintIntent, enqueueHeldV3PrintIntent, enqueueV3PrintIntent, materializeHeldV3PrintIntents, parseV3PrintRole, reportV3Execution, type V3Intent } from '../lib/v3-print-job-adapter'
import { canonicalV3PrintEffectKey } from '../lib/v3-print-identity'
import { canonicalV3OriginalPrintJobId } from '../lib/v3-print-operator-status'
import { printStartId } from '../lib/v3-print-execution-start'
import legacyPlan from '../lib/v3-legacy-seven/admission.json'

const now = new Date('2026-09-23T00:00:00.000Z')
const expiresAt = new Date('2026-09-23T01:00:00.000Z')
const scope = { tenantId: 'tenant-a', storeId: 'store-a' }
const identity = { ...scope, deviceId: 'device-a', batchId: 'batch-a', role: 'FRONT' as const }

const conflictRequest = {
  schemaVersion: 3 as const, requestId: 'v3-reprint:kitchen:transaction-conflict', orderNo: 'H5-CONFLICT',
  role: 'KITCHEN' as const, confirmation: 'OPERATOR_CONFIRMED' as const, rendererVersion: 'reprint-raw-v1' as const,
  commandStream: { encoding: 'base64' as const, data: Buffer.from('receipt').toString('base64'), byteLength: 7, sha256: createHash('sha256').update('receipt').digest('hex') },
}
for (const code of ['P2034', '40001', '40P01']) {
  test(`A: structured transaction conflict ${code} returns the existing 409 business result`, async () => {
    const error = new Prisma.PrismaClientKnownRequestError('structured conflict', { code: code === 'P2034' ? code : 'P2010', clientVersion: '7.6.0',
      meta: code === 'P2034' ? undefined : { driverAdapterError: { cause: { originalCode: code, kind: code === '40001' ? 'TransactionWriteConflict' : 'postgres' } } } })
    let calls = 0
    const db: any = { $transaction: async (fn: any) => {
      calls += 1
      if (calls === 1) throw error
      return fn({ eshopTrayPrintJob: { findUnique: async () => null } })
    } }
    await assert.rejects(enqueueV3ManualReprintWithDb(db, scope, { kind: 'ACCOUNT', userId: 'owner', role: 'OWNER' }, conflictRequest),
      (actual: unknown) => actual instanceof V3ReprintError && actual.code === 'V3_REPRINT_CONCURRENT_STATE_CHANGE' && actual.status === 409)
    assert.equal(calls, 2, 'fresh committed-result lookup before declaring conflict')
  })
}
for (const [label, meta] of Object.entries({
  unknownSqlState: { driverAdapterError: { cause: { originalCode: '22012' } } },
  missingSqlState: { driverAdapterError: { cause: { kind: 'TransactionWriteConflict' } } },
  stringOnly: { message: '40001 serialization failure deadlock 40P01' },
  absent: undefined,
})) {
  test(`A: P2010 ${label} preserves the original database failure`, async () => {
    const error = new Prisma.PrismaClientKnownRequestError('40001 deadlock text is not evidence', { code: 'P2010', clientVersion: '7.6.0', meta })
    let calls = 0
    const db: any = { $transaction: async () => { calls += 1; throw error } }
    await assert.rejects(enqueueV3ManualReprintWithDb(db, scope, { kind: 'ACCOUNT', userId: 'owner', role: 'OWNER' }, conflictRequest), (actual) => actual === error)
    assert.equal(calls, 1)
  })
}

test('role parser fails closed for missing, unknown and non-string values', () => {
  assert.equal(parseV3PrintRole(null), null)
  assert.equal(parseV3PrintRole('OTHER'), null)
  assert.equal(parseV3PrintRole(['FRONT']), null)
  assert.equal(parseV3PrintRole('FRONT'), 'FRONT')
  assert.equal(parseV3PrintRole('KITCHEN'), 'KITCHEN')
})
function intent(overrides: Partial<Extract<V3Intent, { payloadKind: 'RAW_BYTES' }>> = {}): V3Intent {
  const bytes = Buffer.from('receipt')
  return { schemaVersion: 3, printJobId: 'job-canonical-001', source: 'CLOUD_H5', role: 'FRONT', payloadKind: 'RAW_BYTES', rendererVersion: 'renderer-v3',
    payloadBase64: bytes.toString('base64'), byteLength: bytes.length, payloadHash: createHash('sha256').update(bytes).digest('hex'), ...overrides,
    orderNo: overrides.orderNo ?? 'ORDER-001' }
}
function deliveredJob(result: Awaited<ReturnType<typeof deliverV3PrintIntent>>) {
  assert.equal(result.ok, true)
  return result.ok ? result.job : null
}
function database(options: { rejectDeviceIdInPersistenceScope?: boolean; beforeRoleJobSelect?: () => Promise<void> } = {}) {
  const jobs: any[] = []
  const controlPlane: any = { id: 'control-a', ...scope, mode: 'V3_ACTIVE', ownerDeviceId: 'device-a', ownerEpoch: 7,
    stateVersion: 4, leaseId: 'lease-a', leaseExpiresAt: expiresAt }
  const batch: any = { id: 'batch-a', controlPlaneId: 'control-a', ...scope, ownerDeviceId: 'device-a', ownerEpoch: 7,
    stateVersion: 4, leaseId: 'lease-a', mode: 'V3_ACTIVE', expiresAt, revokedAt: null, controlPlane }
  const batches = [batch]
  const matches = (job: any, where: any): boolean => {
    if (where.AND && !where.AND.every((clause: any) => matches(job, clause))) return false
    if (where.OR && !where.OR.some((clause: any) => matches(job, clause))) return false
    return Object.entries(where).filter(([key]) => key !== 'AND' && key !== 'OR').every(([key, value]: [string, any]) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      if ('path' in value) {
        const selected = value.path.reduce((current: any, segment: string) => current?.[segment], job[key])
        return selected === value.equals
      }
      if ('gt' in value && !(job[key] > value.gt)) return false
      if ('lte' in value && !(job[key] <= value.lte)) return false
      if ('not' in value && job[key] === value.not) return false
      if ('in' in value && !value.in.includes(job[key])) return false
      return true
    }
    return job[key] === value
    })
  }
  const assertActiveClaimConstraint = (job: any) => {
    if (job.status === 'CLAIMED' || job.status === 'EXECUTING') {
      assert.ok(job.claimedByComputerBindingId)
      assert.ok(job.claimTokenHash)
      assert.ok(job.claimAttempt > 0)
      assert.ok(job.leaseExpiresAt)
    }
  }
  const assertPersistenceScope = (value: Record<string, unknown>) => {
    if (options.rejectDeviceIdInPersistenceScope) assert.equal(Object.hasOwn(value, 'deviceId'), false)
  }
  let transactionTail = Promise.resolve()
  let openTransactions = 0
  const db: any = { jobs, batch, batches, controlPlane, stats: { transactions: 0, locks: 0 },
    operationLog: { findFirst: async () => null },
    $transaction: async (operation: (tx: any) => Promise<any>) => {
      const previous = transactionTail
      let release!: () => void
      transactionTail = new Promise<void>((resolve) => { release = resolve })
      await previous
      db.stats.transactions += 1
      openTransactions += 1
      try { return await operation(db) } finally { openTransactions -= 1; release() }
    },
    $queryRaw: async (_query: TemplateStringsArray, ...values: unknown[]) => {
      db.stats.locks += 1
      const [id, tenantId, storeId] = values
      return id === controlPlane.id && tenantId === controlPlane.tenantId && storeId === controlPlane.storeId
        ? [{ id: controlPlane.id }]
        : []
    },
    v3PrintControlPlane: { findUnique: async ({ where }: any) => where.storeId === controlPlane.storeId ? controlPlane : null },
    v3PrintExecutionBatch: { findUnique: async ({ where, include }: any) => {
      const selected = batches.find(value => value.id === where.id)
      return selected ? (include ? { ...selected, controlPlane } : { ...selected, controlPlane: undefined }) : null
    } },
    eshopTrayPrintJob: {
      create: async ({ data }: any) => {
        assertPersistenceScope(data)
        if (jobs.some(job => job.tenantId === data.tenantId && job.storeId === data.storeId && job.idempotencyKey === data.idempotencyKey)) {
          throw new Prisma.PrismaClientKnownRequestError('duplicate', {
            code: 'P2002',
            clientVersion: 'test',
            meta: {
              modelName: 'EshopTrayPrintJob',
              target: ['tenantId', 'storeId', 'idempotencyKey'],
            },
          })
        }
        const job = { id: `row-${jobs.length + 1}`, status: 'PENDING', claimedByComputerBindingId: null, claimTokenHash: null,
          claimAttempt: 0, attemptCount: 0, leaseExpiresAt: null, nextAttemptAt: now, completedAt: null,
          resultCode: null, resultMessage: null, effectBoundary: null, physicalCompletionKnown: false,
          ...data, createdAt: now, updatedAt: now }
        assertActiveClaimConstraint(job)
        jobs.push(job); return job
      },
      findUnique: async ({ where }: any) => {
        assertPersistenceScope(where.tenantId_storeId_idempotencyKey)
        return jobs.find(job => job.tenantId === where.tenantId_storeId_idempotencyKey.tenantId &&
        job.storeId === where.tenantId_storeId_idempotencyKey.storeId && job.idempotencyKey === where.tenantId_storeId_idempotencyKey.idempotencyKey) ?? null
      },
      findFirst: async ({ where }: any) => {
        assertPersistenceScope(where)
        // The gate models the locked claim selection; the M2-0A E3 lock-free precheck reads outside it.
        if (where.payload?.path && openTransactions > 0 && options.beforeRoleJobSelect) await options.beforeRoleJobSelect()
        return jobs.filter(job => matches(job, where)).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0] ?? null
      },
      findMany: async ({ where }: any) => {
        assertPersistenceScope(where)
        return jobs.filter(job => matches(job, where))
      },
      updateMany: async ({ where, data }: any) => {
        const selected = jobs.filter(job => matches(job, where))
        for (const job of selected) {
          const next = { ...job }
          for (const [key, value] of Object.entries(data) as [string, any][]) {
            next[key] = value && typeof value === 'object' && 'increment' in value ? next[key] + value.increment : value
          }
          assertActiveClaimConstraint(next)
          Object.assign(job, next)
        }
        return { count: selected.length }
      },
    },
  }
  return db
}

test('schema 3 create is strict and duplicate create is idempotent', async () => {
  const db = database(), value = intent()
  assert.equal((await enqueueV3PrintIntent(db, scope, value, expiresAt)).created, true)
  assert.equal((await enqueueV3PrintIntent(db, scope, value, expiresAt)).created, false)
  await assert.rejects(enqueueV3PrintIntent(db, scope, { ...value, schemaVersion: 2 } as any, expiresAt), /V3_INTENT_INVALID/)
  assert.equal(db.jobs.length, 1); assert.equal(db.jobs[0].schemaVersion, 3); assert.equal(db.jobs[0].physicalCompletionKnown, false)
})

test('scoped H5 cancellation atomically fences an unclaimed KITCHEN job from delivery', async () => {
  const db = database()
  const kitchen = intent({ printJobId: 'network:h5-kitchen-cancel-001', role: 'KITCHEN', orderNo: 'ORDER-CANCEL-001' })
  await enqueueV3PrintIntent(db, scope, kitchen, expiresAt)
  assert.deepEqual(await cancelPendingV3PrintIntent(db as any, {
    ...scope, orderNo: 'ORDER-CANCEL-001', role: 'KITCHEN', jobId: 'row-1', idempotencyKey: kitchen.printJobId, now,
  }), { ok: true, code: 'CUSTOMER_ORDER_CANCELLED_BEFORE_CLAIM', jobId: 'row-1' })
  assert.equal(db.jobs[0].status, 'FAILED')
  assert.equal(db.jobs[0].completedAt, now)
  assert.equal(db.jobs[0].resultStatus, 'FAILED_NOT_CROSSED')
  assert.equal(db.jobs[0].resultCode, 'CUSTOMER_ORDER_CANCELLED_BEFORE_CLAIM')
  assert.equal(db.jobs[0].effectBoundary, 'NOT_CROSSED')
  assert.equal(db.jobs[0].physicalCompletionKnown, false)
  assert.deepEqual(await deliverV3PrintIntent(db, { ...identity, role: 'KITCHEN' }, now), { ok: true, job: null })
  assert.deepEqual(await cancelPendingV3PrintIntent(db as any, {
    ...scope, orderNo: 'ORDER-CANCEL-001', role: 'KITCHEN', jobId: 'row-1', idempotencyKey: kitchen.printJobId, now,
  }), { ok: true, code: 'CUSTOMER_ORDER_CANCELLED_BEFORE_CLAIM', jobId: 'row-1', alreadyCancelled: true })
})

test('cancel fences unclaimed H5 KITCHEN reprints but reports claimed/unknown rows', async () => {
  const db = database()
  const reprint = intent({ printJobId: 'v3-reprint:kitchen:11111111-2222-4333-8444-555555555555', source: 'CLOUD_REMOTE_REPRINT', role: 'KITCHEN', orderNo: 'ORDER-REPRINT-CANCEL-001' })
  await enqueueV3PrintIntent(db, scope, reprint, expiresAt)
  db.jobs.push({ ...db.jobs[0], id: 'row-claimed', idempotencyKey: 'v3-reprint:kitchen:22222222-2222-4333-8444-555555555555', payload: { ...db.jobs[0].payload, printJobId: 'v3-reprint:kitchen:22222222-2222-4333-8444-555555555555' }, claimTokenHash: 'claimed', status: 'CLAIMED' })
  const result = await cancelUnclaimedV3PrintReprints(db as any, { ...scope, orderNo: 'ORDER-REPRINT-CANCEL-001', role: 'KITCHEN', now })
  assert.deepEqual(result.cancelledJobIds, ['row-1'])
  assert.deepEqual(result.uncertainJobIds, ['row-claimed'])
  assert.equal(db.jobs[0].resultStatus, 'FAILED_NOT_CROSSED')
})

test('cancel recognizes an existing FAILED_NOT_CROSSED reprint as definitely unprinted', async () => {
  const db = database()
  const reprint = intent({ printJobId: 'v3-reprint:kitchen:33333333-2222-4333-8444-555555555555', source: 'CLOUD_REMOTE_REPRINT', role: 'KITCHEN', orderNo: 'ORDER-REPRINT-TERMINAL-001' })
  await enqueueV3PrintIntent(db, scope, reprint, expiresAt)
  Object.assign(db.jobs[0], {
    status: 'FAILED',
    claimTokenHash: null,
    completedAt: now,
    resultStatus: 'FAILED_NOT_CROSSED',
    effectBoundary: 'NOT_CROSSED',
    physicalCompletionKnown: false,
  })
  const result = await cancelUnclaimedV3PrintReprints(db as any, { ...scope, orderNo: 'ORDER-REPRINT-TERMINAL-001', role: 'KITCHEN', now })
  assert.deepEqual(result, { cancelledJobIds: ['row-1'], uncertainJobIds: [], ok: true })
  assert.equal(db.jobs[0].resultStatus, 'FAILED_NOT_CROSSED')
})

test('cancelled H5 orders cannot enter the ordinary KITCHEN reprint path', async () => {
  const bytes = Buffer.from([0x1b, 0x40, 0x0a])
  const request = {
    schemaVersion: 3 as const,
    requestId: 'v3-reprint:kitchen:11111111-2222-4333-8444-555555555555',
    orderNo: 'ORDER-CANCEL-REPRINT-001',
    role: 'KITCHEN' as const,
    confirmation: 'OPERATOR_CONFIRMED' as const,
    rendererVersion: 'reprint-raw-v1' as const,
    commandStream: {
      encoding: 'base64' as const,
      byteLength: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      data: bytes.toString('base64'),
    },
  }
  const originalId = canonicalV3OriginalPrintJobId(request.orderNo, request.role)
  const db: any = {
    $queryRaw: async () => [{ id: 'order-cancel-reprint', status: 'CANCELLED' }],
    $transaction: async (run: (tx: any) => Promise<unknown>) => run(db),
    store: { findFirst: async () => ({ printKitchenTicket: true }) },
    v3PrintControlPlane: { findUnique: async () => ({ tenantId: 'tenant-a', mode: 'V3_ACTIVE' }) },
    saleRecord: { findFirst: async () => null },
    customerOrder: { findFirst: async () => ({ id: 'order-cancel-reprint' }) },
    eshopTrayPrintJob: {
      findUnique: async () => ({
        id: 'original-kitchen', tenantId: 'tenant-a', storeId: 'store-a', idempotencyKey: originalId,
        schemaVersion: 3, status: 'SUCCEEDED', completedAt: now, resultStatus: 'CROSSED',
        resultCode: 'V3:execution:7:1:CROSSED', effectBoundary: 'CROSSED', physicalCompletionKnown: false,
      }),
      create: async () => { throw new Error('reprint create must not be reached') },
    },
  }
  await assert.rejects(
    enqueueV3ManualReprintWithDb(db, scope, { kind: 'ACCOUNT', userId: 'staff-a', role: 'STAFF' }, request, now),
    (error: unknown) => error instanceof V3ReprintError && error.code === 'V3_REPRINT_CANCELLED_H5_KITCHEN_FORBIDDEN',
  )
})

test('delivery requires a live owner-scoped batch', async () => {
  const db = database(); await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
  assert.deepEqual(await deliverV3PrintIntent(db, { ...identity, deviceId: 'stale-device' }, now), { ok: false, code: 'V3_BATCH_STALE' })
  const delivered = await deliverV3PrintIntent(db, identity, now)
  assert.equal(delivered.ok, true); assert.equal(delivered.ok && delivered.job?.printJobId, 'job-canonical-001')
  assert.equal(db.jobs[0].status, 'PENDING')
  assert.equal(db.jobs[0].claimedByComputerBindingId, null)
  assert.match(db.jobs[0].resultMessage, /^V3_CLAIM:device-a:7:batch-a$/)
  assert.equal(db.jobs[0].attemptCount, 1)
  assert.equal(db.jobs[0].claimAttempt, 1)
  assert.ok(db.jobs[0].claimTokenHash)
})

test('role-aware delivery never returns or claims the other role', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-kitchen-role-filter', role: 'KITCHEN' }), expiresAt)
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: true, job: null })
  assert.equal(db.jobs[0].claimAttempt, 0)
  assert.equal(db.jobs[0].attemptCount, 0)
  const kitchen = await deliverV3PrintIntent(db, { ...identity, role: 'KITCHEN' }, now)
  assert.equal(kitchen.ok && kitchen.job?.intent.role, 'KITCHEN')
})

test('KITCHEN delivery never returns or claims a FRONT job', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-front-reverse-filter', role: 'FRONT' }), expiresAt)
  assert.deepEqual(await deliverV3PrintIntent(db, { ...identity, role: 'KITCHEN' }, now), { ok: true, job: null })
  assert.equal(db.jobs[0].claimAttempt, 0)
  assert.equal(db.jobs[0].attemptCount, 0)
})

test('delivery rejects an unrecognized role before batch or job mutation', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
  assert.deepEqual(await deliverV3PrintIntent(db, { ...identity, role: 'OTHER' as any }, now), {
    ok: false, code: 'V3_ROLE_INVALID',
  })
  assert.equal(db.jobs[0].claimAttempt, 0)
  assert.equal(db.jobs[0].attemptCount, 0)
})

test('concurrent FRONT and KITCHEN receives atomically claim only their requested roles', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-front-concurrent', role: 'FRONT' }), expiresAt)
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-kitchen-concurrent', role: 'KITCHEN' }), expiresAt)
  const [front, kitchen] = await Promise.all([
    deliverV3PrintIntent(db, identity, now),
    deliverV3PrintIntent(db, { ...identity, role: 'KITCHEN' }, now),
  ])
  assert.equal(front.ok && front.job?.intent.role, 'FRONT')
  assert.equal(kitchen.ok && kitchen.job?.intent.role, 'KITCHEN')
  assert.deepEqual(db.jobs.map((job: any) => [job.payload.role, job.claimAttempt, job.attemptCount]), [
    ['FRONT', 1, 1],
    ['KITCHEN', 1, 1],
  ])
})

test('pre-existing incident identities stay stable across role-atomic recovery and FRONT never replays', async () => {
  const db = database()
  const frontId = 'network:2edcd4b9221aa1bc7e67fb5ab18f541ab1d325abab311efb6b25cd61c6cce8ce'
  const kitchenId = 'network:945ef7b5a547ed8d22e80c49b966dd9cc92bc97f1991b5e47138106f95ef9a26'
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: frontId, role: 'FRONT' }), expiresAt)
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: kitchenId, role: 'KITCHEN' }), expiresAt)

  const front = await deliverV3PrintIntent(db, identity, now)
  assert.equal(front.ok && front.job?.printJobId, frontId)
  assert.equal(db.jobs[1].status, 'PENDING')
  assert.equal(db.jobs[1].claimAttempt, 0)
  assert.equal(db.jobs[1].attemptCount, 0)
  assert.equal(db.jobs[1].expiresAt, expiresAt)
  await reportV3Execution(db, identity, {
    printJobId: frontId, source: 'CLOUD_H5', role: 'FRONT', executionId: 'execution-incident-front',
    ownerEpoch: 7, reportVersion: 1, outcome: 'CROSSED',
  }, now)

  const kitchen = await deliverV3PrintIntent(db, { ...identity, role: 'KITCHEN' }, now)
  assert.equal(kitchen.ok && kitchen.job?.printJobId, kitchenId)
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: true, job: null })
  assert.equal(db.jobs.length, 2)
  assert.deepEqual(db.jobs.map((job: any) => job.idempotencyKey), [frontId, kitchenId])
  assert.ok(db.jobs.every((job: any) => job.expiresAt === expiresAt))
})

test('endpoint recovery does not recreate or extend an expired role job', async () => {
  const db = database()
  const expiredAt = new Date(now.getTime() - 1)
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-kitchen-expired', role: 'KITCHEN' }), expiredAt)
  assert.deepEqual(await deliverV3PrintIntent(db, { ...identity, role: 'KITCHEN' }, now), { ok: true, job: null })
  assert.equal(db.jobs.length, 1)
  assert.equal(db.jobs[0].expiresAt, expiredAt)
  assert.equal(db.jobs[0].claimAttempt, 0)
  assert.equal(db.jobs[0].attemptCount, 0)
})

test('delivery rejects wrong scope, stale ownerEpoch/lease/stateVersion, and expired owner lease', async () => {
  const db = database(); await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
  assert.deepEqual(await deliverV3PrintIntent(db, { ...identity, tenantId: 'tenant-b' }, now), { ok: false, code: 'V3_BATCH_STALE' })
  assert.deepEqual(await deliverV3PrintIntent(db, { ...identity, storeId: 'store-b' }, now), { ok: false, code: 'V3_BATCH_STALE' })
  db.batch.controlPlane.stateVersion += 1
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: false, code: 'V3_BATCH_STALE' })
  db.batch.controlPlane.stateVersion = db.batch.stateVersion
  db.batch.controlPlane.ownerEpoch += 1
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: false, code: 'V3_BATCH_STALE' })
  db.batch.controlPlane.ownerEpoch = db.batch.ownerEpoch
  db.batch.controlPlane.leaseId = 'lease-b'
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: false, code: 'V3_BATCH_STALE' })
  db.batch.controlPlane.leaseId = db.batch.leaseId
  db.batch.controlPlane.leaseExpiresAt = now
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: false, code: 'V3_BATCH_STALE' })
  assert.equal(db.jobs[0].claimAttempt, 0)
})

for (const role of ['FRONT', 'KITCHEN'] as const) {
  test(`CLOUD_REMOTE_REPRINT ${role} is claimed once with its exact intentional identity and role`, async () => {
    const db = database()
    const printJobId = `v3-reprint:${role.toLowerCase()}:11111111-2222-4333-8444-555555555555`
    await enqueueV3PrintIntent(db, scope, intent({
      printJobId, source: 'CLOUD_REMOTE_REPRINT', role, orderNo: 'ORDER-REPRINT-001', rendererVersion: 'reprint-raw-v1',
    }), expiresAt)
    const first = await deliverV3PrintIntent(db, { ...identity, role }, now)
    const second = await deliverV3PrintIntent(db, { ...identity, role }, now)
    assert.equal(first.ok && first.job?.printJobId, printJobId)
    assert.equal(first.ok && first.job?.intent.source, 'CLOUD_REMOTE_REPRINT')
    assert.equal(first.ok && first.job?.intent.role, role)
    assert.equal(second.ok && second.job, null)
    assert.notEqual(printJobId, `network:${createHash('sha256').update(canonicalV3PrintEffectKey('ORDER-REPRINT-001', role)).digest('hex')}`)
    assert.equal(db.jobs[0].claimAttempt, 1)
    assert.equal(db.jobs[0].attemptCount, 1)
    assert.deepEqual(await reportV3Execution(db, identity, {
      printJobId, source: 'CLOUD_REMOTE_REPRINT', role, executionId: `execution-${role.toLowerCase()}`,
      ownerEpoch: 7, reportVersion: 1, outcome: 'CROSSED',
    }, now), { ok: true, acknowledged: true })
    assert.equal(db.jobs[0].status, 'SUCCEEDED')
    assert.equal(db.jobs[0].claimTokenHash, null)
  })
}

test('CLOUD_REMOTE_REPRINT UNKNOWN is terminally reconciled and never redelivered as a physical retry', async () => {
  const db = database()
  const printJobId = 'v3-reprint:kitchen:aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
  await enqueueV3PrintIntent(db, scope, intent({
    printJobId, source: 'CLOUD_REMOTE_REPRINT', role: 'KITCHEN', orderNo: 'ORDER-REPRINT-UNKNOWN', rendererVersion: 'reprint-raw-v1',
  }), expiresAt)
  assert.equal(deliveredJob(await deliverV3PrintIntent(db, { ...identity, role: 'KITCHEN' }, now))?.printJobId, printJobId)
  assert.deepEqual(await reportV3Execution(db, identity, {
    printJobId, source: 'CLOUD_REMOTE_REPRINT', role: 'KITCHEN', executionId: 'execution-unknown',
    ownerEpoch: 7, reportVersion: 1, outcome: 'CROSSING_UNKNOWN',
  }, now), { ok: true, acknowledged: true })
  assert.equal(db.jobs[0].resultStatus, 'CROSSING_UNKNOWN')
  assert.equal(db.jobs[0].attemptCount, 1)
  assert.equal(deliveredJob(await deliverV3PrintIntent(db, { ...identity, role: 'KITCHEN' }, now)), null)
})

test('transition admission is durably HELD across restart and materializes only for final V3 mode', async () => {
  const db = database()
  await enqueueHeldV3PrintIntent(db, scope, intent(), expiresAt)
  assert.equal(db.jobs[0].resultMessage, 'V3_DURABLY_HELD')
  assert.equal(deliveredJob(await deliverV3PrintIntent(db, identity, now)), null)
  const restartedDb = { ...db, eshopTrayPrintJob: db.eshopTrayPrintJob }
  assert.equal(await materializeHeldV3PrintIntents(restartedDb as any, scope, 'V3_ACTIVE', now), 1)
  assert.equal(db.jobs[0].resultMessage, null)
  assert.equal(deliveredJob(await deliverV3PrintIntent(db, identity, now))?.printJobId, 'job-canonical-001')
})

test('no-batch local HOLD projects rich Desktop auth context to schema-3 persistence scope', async () => {
  const db = database({ rejectDeviceIdInPersistenceScope: true })
  const desktopContext = { ...scope, deviceId: 'device-a' }
  for (const role of ['FRONT', 'KITCHEN'] as const) {
    const printJobId = `network:held-${role.toLowerCase()}-001`
    const held = await enqueueHeldV3PrintIntent(db, desktopContext, intent({
      printJobId, source: 'LOCAL_DESKTOP', role,
    }), expiresAt)
    assert.equal(held.created, true)
    assert.equal(held.job.idempotencyKey, printJobId)
    assert.equal(held.job.schemaVersion, 3)
    assert.equal(held.job.resultMessage, 'V3_DURABLY_HELD')
    assert.equal(held.job.attemptCount, 0)
    assert.equal(held.job.claimAttempt, 0)
  }
  assert.equal(await materializeHeldV3PrintIntents(db, desktopContext, 'V3_ACTIVE', now), 2)
  assert.deepEqual(db.jobs.map((job: any) => job.idempotencyKey), [
    'network:held-front-001', 'network:held-kitchen-001',
  ])
  assert.ok(db.jobs.every((job: any) => !Object.hasOwn(job, 'deviceId')))
})

test('final V2 mode materializes held local bytes into the existing schema-1 path', async () => {
  const db = database()
  await enqueueHeldV3PrintIntent(db, scope, intent({ source: 'LOCAL_DESKTOP', role: 'KITCHEN' }), expiresAt)
  assert.equal(await materializeHeldV3PrintIntents(db, scope, 'V2_ACTIVE', now), 1)
  assert.equal(db.jobs[0].schemaVersion, 1)
  assert.equal(db.jobs[0].idempotencyKey, 'job-canonical-001')
  assert.equal(db.jobs[0].payload.orderNo, 'ORDER-001')
  assert.equal(db.jobs[0].payload.commandStream.data, Buffer.from('receipt').toString('base64'))
  assert.equal(db.jobs[0].resultMessage, null)
})

test('batch renewal preserves the original durable claim and report without redelivery', async () => {
  const db = database(); await enqueueV3PrintIntent(db, scope, intent(), expiresAt); await deliverV3PrintIntent(db, identity, now)
  db.controlPlane.stateVersion = 5
  db.batches.push({ ...db.batch, id: 'batch-b', stateVersion: 5, controlPlane: db.controlPlane })
  assert.deepEqual(await deliverV3PrintIntent(db, { ...identity, batchId: 'batch-b' }, now), { ok: true, job: null })
  assert.equal(db.jobs[0].resultMessage, 'V3_CLAIM:device-a:7:batch-a')
  assert.equal(db.jobs[0].claimAttempt, 1)
  assert.equal(db.jobs[0].attemptCount, 1)
  assert.deepEqual(await reportV3Execution(db, identity, {
    printJobId: 'job-canonical-001', source: 'CLOUD_H5', role: 'FRONT', executionId: 'execution-a',
    ownerEpoch: 7, reportVersion: 1, outcome: 'CROSSED',
  }, now), { ok: true, acknowledged: true })
})

test('concurrent callers receive a schema-3 job at most once', async () => {
  const db = database(); await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
  const results = await Promise.all([deliverV3PrintIntent(db, identity, now), deliverV3PrintIntent(db, identity, now)])
  assert.equal(results.filter(result => result.ok && result.job).length, 1)
  assert.equal(results.filter(result => result.ok && result.job === null).length +
    results.filter(result => !result.ok && result.code === 'V3_DELIVERY_RACE').length, 1)
  assert.equal(db.jobs[0].claimAttempt, 1)
  assert.equal(db.jobs[0].attemptCount, 1)
})

test('authority rotation cannot interleave between batch validation and role claim', async () => {
  let enterSelection!: () => void
  let releaseSelection!: () => void
  const selectionEntered = new Promise<void>((resolve) => { enterSelection = resolve })
  const selectionGate = new Promise<void>((resolve) => { releaseSelection = resolve })
  const db = database({ beforeRoleJobSelect: async () => { enterSelection(); await selectionGate } })
  await enqueueV3PrintIntent(db, scope, intent(), expiresAt)

  const delivery = deliverV3PrintIntent(db, identity, now)
  await selectionEntered
  let rotationCompleted = false
  const rotation = db.$transaction(async () => {
    db.controlPlane.ownerEpoch = 8
    db.controlPlane.stateVersion = 5
    db.controlPlane.leaseId = 'lease-b'
    db.batch.revokedAt = now
    rotationCompleted = true
  })
  await Promise.resolve()
  assert.equal(rotationCompleted, false)

  releaseSelection()
  const delivered = await delivery
  assert.equal(delivered.ok && delivered.job?.printJobId, 'job-canonical-001')
  await rotation
  assert.equal(rotationCompleted, true)
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: false, code: 'V3_BATCH_STALE' })
})

test('E3: an empty poll answers from the lock-free precheck without a transaction or control-plane lock', async () => {
  const db = database()
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: true, job: null })
  assert.deepEqual(db.stats, { transactions: 0, locks: 0 })
  await enqueueV3PrintIntent(db, scope, intent({ role: 'KITCHEN', printJobId: 'job-kitchen-only' }), expiresAt)
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: true, job: null }, 'another role is not a candidate')
  assert.deepEqual(db.stats, { transactions: 0, locks: 0 })
  await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
  const delivered = await deliverV3PrintIntent(db, identity, now)
  assert.equal(delivered.ok && delivered.job?.printJobId, 'job-canonical-001')
  assert.equal(db.stats.transactions, 1, 'a candidate is still claimed only inside the locked transaction')
  assert.equal(db.stats.locks, 1)
})

test('E3: every refusal still comes from the locked transaction with the original error code', async () => {
  const stale = database(); stale.batch.revokedAt = now
  assert.deepEqual(await deliverV3PrintIntent(stale, identity, now), { ok: false, code: 'V3_BATCH_STALE' })
  assert.equal(stale.stats.transactions, 1, 'a stale device gets no precheck answer')
  const otherDevice = database()
  assert.deepEqual(await deliverV3PrintIntent(otherDevice, { ...identity, deviceId: 'device-b' }, now), { ok: false, code: 'V3_BATCH_STALE' })
  assert.equal(otherDevice.stats.transactions, 1)
  const noFence = database(); delete noFence.$queryRaw
  assert.deepEqual(await deliverV3PrintIntent(noFence, identity, now), { ok: false, code: 'V3_CLAIM_FENCE_UNAVAILABLE' })
  const badRole = database()
  assert.deepEqual(await deliverV3PrintIntent(badRole, { ...identity, role: 'BAR' as any }, now), { ok: false, code: 'V3_ROLE_INVALID' })
  assert.deepEqual(badRole.stats, { transactions: 0, locks: 0 })
})

test('E3: a rotation after the precheck saw a candidate is refused by the locked revalidation', async () => {
  let rotate!: () => void
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
  const original = db.eshopTrayPrintJob.findFirst
  rotate = () => {
    db.controlPlane.ownerEpoch = 8
    db.controlPlane.stateVersion = 5
    db.controlPlane.leaseId = 'lease-b'
    db.batch.revokedAt = now
  }
  let rotated = false
  db.eshopTrayPrintJob.findFirst = async (args: any) => {
    const found = await original(args)
    if (!rotated && args.select?.id) { rotated = true; rotate() }
    return found
  }
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: false, code: 'V3_BATCH_STALE' })
  assert.equal(db.jobs[0].claimTokenHash, null)
  assert.equal(db.jobs[0].claimAttempt, 0)
})

test('E3: ES_V3_DELIVERY_PRECHECK=off restores the locked transaction on every poll', async () => {
  process.env.ES_V3_DELIVERY_PRECHECK = 'off'
  try {
    const db = database()
    assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: true, job: null })
    assert.deepEqual(db.stats, { transactions: 1, locks: 1 })
  } finally {
    delete process.env.ES_V3_DELIVERY_PRECHECK
  }
})

test('E3: bounds the later locked clock could flip are evaluated ahead, so they fall through', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
  db.jobs[0].nextAttemptAt = new Date(now.getTime() + 60_000)
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: true, job: null })
  assert.deepEqual(db.stats, { transactions: 0, locks: 0 }, 'a job due well after the margin is answered by the precheck')
  db.jobs[0].nextAttemptAt = new Date(now.getTime() + 2_000)
  assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: true, job: null })
  assert.deepEqual(db.stats, { transactions: 1, locks: 1 }, 'a job due within the margin is judged by the locked path')
  assert.equal(db.jobs[0].status, 'PENDING')
  assert.equal(db.jobs[0].claimTokenHash, null, 'the locked path does not claim a job before it is due')
  for (const expire of [(d: any) => { d.batch.expiresAt = new Date(now.getTime() + 2_000) },
    (d: any) => { d.controlPlane.leaseExpiresAt = new Date(now.getTime() + 2_000) }]) {
    const empty = database()
    expire(empty)
    assert.deepEqual(await deliverV3PrintIntent(empty, identity, now), { ok: true, job: null })
    assert.deepEqual(empty.stats, { transactions: 1, locks: 1 }, 'a batch or lease expiring within the margin is judged by the locked path')
  }
})

for (const precheck of ['on', 'off']) {
  test(`E3: claim boundaries are those of the locked selector with the precheck ${precheck}`, async () => {
    if (precheck === 'off') process.env.ES_V3_DELIVERY_PRECHECK = 'off'
    try {
      const at = (ms: number) => new Date(now.getTime() + ms)
      for (const [dueMs, expiresMs, claimed] of [
        [0, 2_000, true], [0, 1, true], [-60_000, 1, true], [0, 0, false], [0, -1, false], [1, 60_000, false],
      ] as const) {
        const db = database()
        await enqueueV3PrintIntent(db, scope, intent(), at(expiresMs))
        db.jobs[0].nextAttemptAt = at(dueMs)
        assert.equal(deliveredJob(await deliverV3PrintIntent(db, identity, now))?.printJobId ?? null,
          claimed ? 'job-canonical-001' : null, `due ${dueMs} ms, expires ${expiresMs} ms`)
        assert.equal(db.jobs[0].claimAttempt, claimed ? 1 : 0)
      }
      // A job that is not due yet is only deferred: the first poll at its due time claims it, once.
      for (const dueMs of [1, 5_000, 5_001, 60_000]) {
        const db = database()
        await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
        db.jobs[0].nextAttemptAt = at(dueMs)
        assert.equal(deliveredJob(await deliverV3PrintIntent(db, identity, at(dueMs - 1))), null)
        assert.equal(deliveredJob(await deliverV3PrintIntent(db, identity, at(dueMs)))?.printJobId, 'job-canonical-001')
        assert.equal(deliveredJob(await deliverV3PrintIntent(db, identity, at(dueMs))), null)
        assert.equal(db.jobs[0].claimAttempt, 1)
      }
    } finally {
      delete process.env.ES_V3_DELIVERY_PRECHECK
    }
  })
}

test('E3: a device the store was handed over from is refused by the locked transaction, never told the queue is empty', async () => {
  const start = (deviceId: string, ownerEpoch: number) => ({ id: printStartId(scope, ownerEpoch), actionType: 'V3_PRINT_CONTROLLED_HANDOFF',
    targetType: 'V3PrintControlPlane', message: 'HANDOFF_CONFIRMED', status: 'SUCCESS',
    payloadSnapshot: { replacement: true, ownerEpoch, intendedOwnerDeviceId: deviceId, occurredAt: now.toISOString() } })
  for (const row of [start('device-b', 7), start('device-a', 8)]) {
    const db = database()
    db.operationLog.findFirst = async () => row
    assert.deepEqual(await deliverV3PrintIntent(db, identity, now), { ok: false, code: 'V3_PRINT_START_DEVICE_MISMATCH' })
    assert.deepEqual(db.stats, { transactions: 1, locks: 1 })
  }
  const current = database()
  current.operationLog.findFirst = async () => start('device-a', 7)
  assert.deepEqual(await deliverV3PrintIntent(current, identity, now), { ok: true, job: null })
  assert.deepEqual(current.stats, { transactions: 0, locks: 0 })
})

for (const precheck of ['on', 'off']) {
  test(`E3: after a device replacement only work from after the start is delivered, once, with the precheck ${precheck}`, async () => {
    if (precheck === 'off') process.env.ES_V3_DELIVERY_PRECHECK = 'off'
    try {
      const startedAt = new Date(now.getTime() - 600_000), afterStart = (ms: number) => new Date(startedAt.getTime() + ms)
      const replaced = async (rows: Array<{ id: string; rowMs: number; requestMs: number }>) => {
        const db = database()
        const start = { id: printStartId(scope, 7), actionType: 'V3_PRINT_CONTROLLED_HANDOFF', targetType: 'V3PrintControlPlane',
          message: 'HANDOFF_CONFIRMED', status: 'SUCCESS',
          payloadSnapshot: { replacement: true, ownerEpoch: 7, intendedOwnerDeviceId: 'device-a', occurredAt: startedAt.toISOString() } }
        db.operationLog.findFirst = async ({ where }: any) => {
          if (where.actionType !== 'V3_PRINT_MANUAL_REPRINT_REQUESTED') return start
          const row = rows.find(value => `v3-reprint:front:${value.id}` === where.requestId && `ORDER-${value.id}` === where.targetId)
          return row && afterStart(row.requestMs) > where.createdAt.gt ? { id: `audit-${row.id}` } : null
        }
        for (const [index, row] of rows.entries()) {
          await enqueueV3PrintIntent(db, scope, intent({ printJobId: `v3-reprint:front:${row.id}`, source: 'CLOUD_REMOTE_REPRINT', orderNo: `ORDER-${row.id}` }), expiresAt)
          db.jobs[index].createdAt = afterStart(row.rowMs)
        }
        return db
      }
      const poll = async (db: any) => deliveredJob(await deliverV3PrintIntent(db, identity, now))?.printJobId ?? null
      const earlier = [{ id: 'before-start', rowMs: -60_000, requestMs: 1_000 }, { id: 'at-start', rowMs: 0, requestMs: 1_000 }]
      const later = { id: 'after-start', rowMs: 1, requestMs: 1 }

      const onlyLater = await replaced([later])
      assert.equal(await poll(onlyLater), 'v3-reprint:front:after-start', 'a job from after the start is never reported as an empty queue')
      assert.equal(await poll(onlyLater), null)
      assert.equal(onlyLater.jobs[0].claimAttempt, 1)

      const onlyEarlier = await replaced(earlier)
      assert.equal(await poll(onlyEarlier), null)
      assert.deepEqual(onlyEarlier.jobs.map((job: any) => job.claimAttempt), [0, 0])
      if (precheck === 'on') assert.deepEqual(onlyEarlier.stats, { transactions: 0, locks: 0 }, 'work from before the start is not a candidate')

      // 'late-row' was queued after the start for a request made before it; only the locked path can tell.
      const mixed = await replaced([...earlier, { id: 'late-row', rowMs: 1, requestMs: -1 }, later])
      assert.deepEqual([await poll(mixed), await poll(mixed), await poll(mixed)], ['v3-reprint:front:after-start', null, null])
      assert.deepEqual(mixed.jobs.map((job: any) => job.claimAttempt), [0, 0, 0, 1])
    } finally {
      delete process.env.ES_V3_DELIVERY_PRECHECK
    }
  })
}

test('E3: an unverified clean start is refused by the locked transaction, never answered as an empty queue', async () => {
  const legacyScope = { tenantId: legacyPlan.scope.tenantId, storeId: legacyPlan.scope.storeId }
  const legacyIdentity = { ...legacyScope, deviceId: 'device-not-registered', batchId: 'batch-a', role: 'FRONT' as const }
  for (const queued of [false, true]) {
    const db = database()
    Object.assign(db.controlPlane, legacyScope, { ownerDeviceId: legacyIdentity.deviceId })
    Object.assign(db.batch, legacyScope, { ownerDeviceId: legacyIdentity.deviceId })
    db.operationLog = { findUnique: async () => null, findFirst: async ({ where }: any) => where.OR ? { id: 'legacy-disposition' } : null }
    if (queued) await enqueueV3PrintIntent(db, legacyScope, intent(), expiresAt)
    assert.deepEqual(await deliverV3PrintIntent(db, legacyIdentity, now), { ok: false, code: 'V3_CLEAN_START_UNVERIFIED' })
    assert.deepEqual(db.stats, { transactions: 1, locks: 1 })
    assert.ok(db.jobs.every((job: any) => job.claimAttempt === 0))
  }
})

test('E3: a failing precheck read is never an answer: the locked transaction still claims', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
  const original = db.eshopTrayPrintJob.findFirst
  let failures = 0
  db.eshopTrayPrintJob.findFirst = async (args: any) => {
    if (args.select?.id) { failures += 1; throw new Error('synthetic read failure') }
    return original(args)
  }
  assert.equal(deliveredJob(await deliverV3PrintIntent(db, identity, now))?.printJobId, 'job-canonical-001')
  assert.equal(failures, 1)
  assert.deepEqual(db.stats, { transactions: 1, locks: 1 })
  assert.equal(db.jobs[0].claimAttempt, 1)
})

test('a new owner epoch does not inherit or redeliver an outstanding V3 reservation', async () => {
  const db = database(); await enqueueV3PrintIntent(db, scope, intent(), expiresAt); await deliverV3PrintIntent(db, identity, now)
  db.controlPlane.ownerEpoch = 8
  db.controlPlane.stateVersion = 5
  db.controlPlane.leaseId = 'lease-b'
  db.batches.push({ ...db.batch, id: 'batch-b', ownerEpoch: 8, stateVersion: 5, leaseId: 'lease-b', controlPlane: db.controlPlane })
  assert.deepEqual(await deliverV3PrintIntent(db, { ...identity, batchId: 'batch-b' }, now), { ok: true, job: null })
  assert.equal(db.jobs[0].claimAttempt, 1)
  assert.equal(db.jobs[0].resultStatus ?? null, null)
})

test('a stale cross-role reservation does not fence an independent role job', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-kitchen-old-owner', role: 'KITCHEN' }), expiresAt)
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-front-new-owner', role: 'FRONT' }), expiresAt)
  await deliverV3PrintIntent(db, { ...identity, role: 'KITCHEN' }, now)
  db.controlPlane.ownerEpoch = 8
  db.controlPlane.stateVersion = 5
  db.controlPlane.leaseId = 'lease-b'
  db.batches.push({ ...db.batch, id: 'batch-b', ownerEpoch: 8, stateVersion: 5, leaseId: 'lease-b', controlPlane: db.controlPlane })
  const delivered = await deliverV3PrintIntent(db, { ...identity, batchId: 'batch-b' }, now)
  assert.equal(delivered.ok && delivered.job?.printJobId, 'job-front-new-owner')
  assert.equal(db.jobs[1].claimAttempt, 1)
})

test('an unsettled FRONT_UNPAID claim does not block an independent FRONT_PAID job', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-front-unpaid', orderNo: 'ORDER-H5-001' }), expiresAt)
  const unpaid = await deliverV3PrintIntent(db, identity, now)
  assert.equal(unpaid.ok && unpaid.job?.printJobId, 'job-front-unpaid')
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-front-paid', orderNo: 'ORDER-H5-001' }), expiresAt)
  const paid = await deliverV3PrintIntent(db, identity, now)
  assert.equal(paid.ok && paid.job?.printJobId, 'job-front-paid')
  assert.equal(db.jobs[0].claimAttempt, 1)
  assert.equal(db.jobs[1].claimAttempt, 1)
})

for (const outcome of ['CROSSED', 'CROSSING_UNKNOWN', 'FAILED_NOT_CROSSED'] as const) {
  test(`terminal ${outcome} on FRONT_UNPAID does not block independent FRONT_PAID delivery`, async () => {
    const db = database()
    await enqueueV3PrintIntent(db, scope, intent({ printJobId: `job-front-unpaid-${outcome}`, orderNo: 'ORDER-H5-002' }), expiresAt)
    await deliverV3PrintIntent(db, identity, now)
    assert.deepEqual(await reportV3Execution(db, identity, {
      printJobId: `job-front-unpaid-${outcome}`, source: 'CLOUD_H5', role: 'FRONT', executionId: `execution-${outcome}`,
      ownerEpoch: 7, reportVersion: 1, outcome,
    }, now), { ok: true, acknowledged: true })
    await enqueueV3PrintIntent(db, scope, intent({ printJobId: `job-front-paid-${outcome}`, orderNo: 'ORDER-H5-002' }), expiresAt)
    const paid = await deliverV3PrintIntent(db, identity, now)
    assert.equal(paid.ok && paid.job?.printJobId, `job-front-paid-${outcome}`)
    assert.equal(db.jobs[0].claimAttempt, 1)
    assert.equal(db.jobs[1].claimAttempt, 1)
  })
}

test('a stale FRONT claim does not block another order FRONT or KITCHEN', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-front-stale', orderNo: 'ORDER-H5-003' }), expiresAt)
  await deliverV3PrintIntent(db, identity, now)
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-front-other', orderNo: 'ORDER-H5-004' }), expiresAt)
  await enqueueV3PrintIntent(db, scope, intent({ printJobId: 'job-kitchen-other', role: 'KITCHEN', orderNo: 'ORDER-H5-004' }), expiresAt)
  const front = await deliverV3PrintIntent(db, identity, now)
  const kitchen = await deliverV3PrintIntent(db, { ...identity, role: 'KITCHEN' }, now)
  assert.equal(front.ok && front.job?.printJobId, 'job-front-other')
  assert.equal(kitchen.ok && kitchen.job?.printJobId, 'job-kitchen-other')
})

test('report ACK is idempotent and never claims physical completion', async () => {
  const db = database(); await enqueueV3PrintIntent(db, scope, intent(), expiresAt); await deliverV3PrintIntent(db, identity, now)
  const report = { printJobId: 'job-canonical-001', source: 'CLOUD_H5' as const, role: 'FRONT' as const,
    executionId: 'execution-a', ownerEpoch: 7, reportVersion: 1, outcome: 'CROSSED' as const }
  assert.deepEqual(await reportV3Execution(db, identity, report, now), { ok: true, acknowledged: true })
  assert.deepEqual(await reportV3Execution(db, identity, report, now), { ok: true, acknowledged: true })
  assert.equal(db.jobs[0].physicalCompletionKnown, false); assert.equal(db.jobs[0].claimTokenHash, null)
})

test('Local-first report creates an endpoint-free reconciliation destination', async () => {
  const db = database()
  const report = { printJobId: 'job-local-001', source: 'LOCAL_DESKTOP' as const, role: 'KITCHEN' as const,
    executionId: 'execution-local', ownerEpoch: 7, reportVersion: 1, outcome: 'CROSSING_UNKNOWN' as const }
  assert.deepEqual(await reportV3Execution(db, identity, report, now), { ok: true, acknowledged: true })
  assert.equal(db.jobs[0].schemaVersion, 3); assert.equal(db.jobs[0].resultStatus, 'CROSSING_UNKNOWN')
  assert.equal(/host|port|endpoint/i.test(JSON.stringify(db.jobs[0].payload)), false)
})

test('a higher-version terminal fact safely reconciles an earlier UNKNOWN report without retrying print', async () => {
  const db = database()
  const unknown = { printJobId: 'job-local-001', source: 'LOCAL_DESKTOP' as const, role: 'FRONT' as const,
    executionId: 'execution-local', ownerEpoch: 7, reportVersion: 1, outcome: 'CROSSING_UNKNOWN' as const }
  assert.deepEqual(await reportV3Execution(db, identity, unknown, now), { ok: true, acknowledged: true })
  assert.deepEqual(await reportV3Execution(db, identity, { ...unknown, reportVersion: 2, outcome: 'CROSSED' }, now),
    { ok: true, acknowledged: true })
  assert.equal(db.jobs[0].resultStatus, 'CROSSED')
  assert.equal(db.jobs[0].status, 'SUCCEEDED')
})

async function terminalLocalReport(role: 'FRONT' | 'KITCHEN' = 'FRONT') {
  const db = database()
  const report = { printJobId: 'job-historical-001', source: 'LOCAL_DESKTOP' as const, role,
    executionId: 'execution-historical', ownerEpoch: 7, reportVersion: 1, outcome: 'CROSSED' as const }
  assert.deepEqual(await reportV3Execution(db, identity, { ...report, reportVersion: 2 }, now), { ok: true, acknowledged: true })
  const before = structuredClone(db.jobs)
  db.eshopTrayPrintJob.create = async () => assert.fail('a historical receipt must not create a job')
  db.eshopTrayPrintJob.updateMany = async () => assert.fail('a historical receipt must not update a job')
  return { db, report, before }
}

for (const role of ['FRONT', 'KITCHEN'] as const) {
  test(`historical ${role} report uses one scoped proof and leaves the terminal job untouched`, async () => {
    const { db, report, before } = await terminalLocalReport(role)
    const row = before[0]
    let reads = 0
    db.$queryRaw = async (query: TemplateStringsArray, ...values: unknown[]) => {
      reads++
      assert.match(query.join('?'), /SELECT EXISTS \(/)
      assert.deepEqual(values, [scope.tenantId, scope.storeId, identity.batchId, identity.deviceId, report.ownerEpoch,
        report.printJobId, report.executionId, role, JSON.stringify(row.payload), row.requestHash, printStartId(scope, report.ownerEpoch)])
      return [{ eligible: true }]
    }
    assert.deepEqual(await reportV3Execution(db, identity, report, now), { ok: true, acknowledged: true })
    assert.equal(reads, 1)
    assert.deepEqual(db.jobs, before)
  })
}

test('historical report still conflicts when continuity is absent or cannot be proven', async () => {
  const { db, report, before } = await terminalLocalReport()
  for (const result of [[{ eligible: false }], [], [{ eligible: 'true' }]]) {
    db.$queryRaw = async () => result
    assert.deepEqual(await reportV3Execution(db, identity, report, now), { ok: false, code: 'V3_REPORT_CONFLICT' })
  }
  db.$queryRaw = undefined
  assert.deepEqual(await reportV3Execution(db, identity, report, now), { ok: false, code: 'V3_REPORT_CONFLICT' })
  assert.deepEqual(db.jobs, before)
})

test('exact and controlled-replacement receipts precede the same-owner proof', async () => {
  const { db, report, before } = await terminalLocalReport()
  db.$queryRaw = async () => assert.fail('existing receipts must skip the new proof')
  db.operationLog.findFirst = async () => assert.fail('an exact receipt must skip both proofs')
  assert.deepEqual(await reportV3Execution(db, identity, { ...report, reportVersion: 2 }, now), { ok: true, acknowledged: true })
  const audit = { userId: 'operator-a', requestId: 'handoff-a', createdAt: now,
    payloadSnapshot: { action: 'HANDOFF_CONFIRMED', confirmationId: 'handoff-a', replacement: true, previousDeviceStopped: true,
      ownerEpoch: report.ownerEpoch, intendedOwnerDeviceId: identity.deviceId, previousOwnerDeviceId: 'device-previous',
      stateVersion: db.batch.stateVersion, occurredAt: now.toISOString() } }
  let reads = 0
  db.operationLog.findFirst = async ({ where }: { where: { id: string } }) => {
    assert.equal(where.id, printStartId(scope, report.ownerEpoch))
    return ++reads === 1 ? audit : { id: where.id }
  }
  assert.deepEqual(await reportV3Execution(db, identity, report, now), { ok: true, acknowledged: true })
  assert.equal(reads, 2)
  assert.deepEqual(db.jobs, before)
})

test('unrelated reports never enter the historical terminal proof', async () => {
  const { db, report, before } = await terminalLocalReport()
  db.$queryRaw = async () => assert.fail('unrelated reports must never run the new proof')
  db.operationLog.findFirst = async () => assert.fail('unrelated reports must never run the replacement proof')
  for (const mismatch of [{ executionId: 'execution-other' }, { source: 'CLOUD_H5' },
    { reportVersion: 3 }, { outcome: 'FAILED_NOT_CROSSED' }, { outcome: 'CROSSING_UNKNOWN' }] as const) {
    assert.deepEqual(await reportV3Execution(db, identity, { ...report, ...mismatch }, now),
      { ok: false, code: 'V3_REPORT_CONFLICT' })
  }
  assert.deepEqual(await reportV3Execution(db, { ...identity, deviceId: 'device-other' }, report, now),
    { ok: false, code: 'V3_REPORT_PROVENANCE_STALE' })
  assert.deepEqual(await reportV3Execution(db, identity, { ...report, ownerEpoch: 8 }, now),
    { ok: false, code: 'V3_REPORT_PROVENANCE_STALE' })
  assert.deepEqual(db.jobs, before)
})

test('delayed Cloud intent recognizes the terminal Local reconciliation without creating a second job', async () => {
  const db = database()
  const report = { printJobId: 'job-canonical-001', source: 'LOCAL_DESKTOP' as const, role: 'FRONT' as const,
    executionId: 'execution-local', ownerEpoch: 7, reportVersion: 2, outcome: 'CROSSED' as const }
  await reportV3Execution(db, identity, report, now)
  assert.equal((await enqueueV3PrintIntent(db, scope, intent(), expiresAt)).created, false)
  assert.equal(db.jobs.length, 1)
  assert.equal(deliveredJob(await deliverV3PrintIntent(db, identity, now)), null)
})

test('Local terminal atomically consumes an already pending Cloud intent for the same canonical effect', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
  const report = { printJobId: 'job-canonical-001', source: 'LOCAL_DESKTOP' as const, role: 'FRONT' as const,
    executionId: 'execution-local', ownerEpoch: 7, reportVersion: 2, outcome: 'CROSSED' as const }
  assert.deepEqual(await reportV3Execution(db, identity, report, now), { ok: true, acknowledged: true })
  assert.equal(db.jobs[0].status, 'SUCCEEDED')
  assert.equal(db.jobs[0].payload.kind, 'LOCAL_RECONCILIATION')
  assert.equal(deliveredJob(await deliverV3PrintIntent(db, identity, now)), null)
})

test('Local terminal can reconcile a concurrently claimed Cloud intent only under the same batch fence', async () => {
  const db = database()
  await enqueueV3PrintIntent(db, scope, intent(), expiresAt)
  await deliverV3PrintIntent(db, identity, now)
  const report = { printJobId: 'job-canonical-001', source: 'LOCAL_DESKTOP' as const, role: 'FRONT' as const,
    executionId: 'execution-local', ownerEpoch: 7, reportVersion: 2, outcome: 'CROSSED' as const }
  assert.deepEqual(await reportV3Execution(db, identity, report, now), { ok: true, acknowledged: true })
  assert.equal(db.jobs[0].status, 'SUCCEEDED')
})

test('delayed Cloud intent cannot collide with a Local reconciliation for another role', async () => {
  const db = database()
  await reportV3Execution(db, identity, { printJobId: 'job-canonical-001', source: 'LOCAL_DESKTOP', role: 'KITCHEN',
    executionId: 'execution-local', ownerEpoch: 7, reportVersion: 2, outcome: 'CROSSED' }, now)
  await assert.rejects(enqueueV3PrintIntent(db, scope, intent(), expiresAt), /V3_INTENT_IDEMPOTENCY_CONFLICT/)
})

test('canonical cashier identity is stable, role-specific, and rejects synthetic identity inputs', () => {
  assert.equal(canonicalV3PrintEffectKey('ORDER-123', 'FRONT'), 'cashier-network-v2:ORDER-123:FRONT')
  assert.equal(canonicalV3PrintEffectKey('ORDER-123', 'KITCHEN'), 'cashier-network-v2:ORDER-123:KITCHEN')
  assert.throws(() => canonicalV3PrintEffectKey('', 'FRONT'), /V3_PRINT_ORDER_ID_INVALID/)
  assert.throws(() => canonicalV3PrintEffectKey(' ', 'FRONT'), /V3_PRINT_ORDER_ID_INVALID/)
})

test('Cashier keeps the original path before V3 IPC when canonical order identity is unavailable', () => {
  const cashier = readFileSync(new URL('../app/cashier/page.tsx', import.meta.url), 'utf8')
  assert.match(cashier, /const orderNo = receipt\.orderNo\s+if \(!window\.eshopDesktopRuntime\?\.isDesktop \|\| !orderNo\) \{\s*return \{ route: 'V2_LEGACY', acceptedRoles: \[\], rejectedRoles: \[\] \}\s*\}/)
  assert.match(cashier, /if \(!bridge\) return \{ route: 'V3', acceptedRoles: \[\], rejectedRoles: \[\.\.\.roles\] \}/)
  assert.match(cashier, /canonicalV3PrintEffectKey\(orderNo, role\)/)
  assert.match(cashier, /bridge\.submit\(\{\s*orderNo,/)
  assert.doesNotMatch(cashier, /canonicalV3PrintEffectKey\((?:Date\.now|crypto\.randomUUID|Math\.random)/)
  assert.match(cashier, /if \(admission\.route === 'V3'\) \{\s*if \(admission\.rejectedRoles\.length === 0\) return\s*throw new Error\('V3_DURABLE_ADMISSION_NOT_ACCEPTED'\)/)
  assert.match(cashier, /result\?\.admission === 'DURABLY_ACCEPTED'/)
  assert.match(cashier, /try \{[\s\S]*?await bridge\.submit[\s\S]*?\} catch \{\s*rejectedRoles\.push\(role\)/)
  assert.doesNotMatch(cashier, /result\?\.status === '(?:HELD|CROSSED|FAILED_NOT_CROSSED|CROSSING_UNKNOWN|NOT_EXECUTED)'/)
  assert.match(cashier, /result\?\.status === 'V2_FALLBACK_REQUIRED' && result\.reason == null && acceptedRoles\.length === 0/)
  assert.doesNotMatch(cashier, /result\?\.status === 'V2_FALLBACK_REQUIRED' && acceptedRoles\.length === 0/)
})


// ES-DIAMOND-V3-FINALIZE-HELD-UPDATE-OPTIMIZATION-01: exact snapshot bulk CAS.
async function heldFixture(count: number) {
  const db = database()
  await enqueueHeldV3PrintIntent(db as any, scope, intent(), expiresAt)
  const template = structuredClone(db.jobs[0])
  db.jobs.length = 0
  for (let i = 0; i < count; i++) db.jobs.push({ ...structuredClone(template), id: `held-${i}`,
    idempotencyKey: `held-key-${i}`, payload: intent({ printJobId: `held-key-${i}`, role: i % 2 ? 'KITCHEN' : 'FRONT' }),
    expiresAt: i % 2 ? new Date(now.getTime()-1) : expiresAt })
  return db
}

test('held V3 bulk release uses exact scoped snapshot CAS and bounded SQL chunks without a backlog cap', async () => {
  const db = await heldFixture(2001)
  const before = structuredClone(db.jobs)
  const updates: any[] = []
  const original = db.eshopTrayPrintJob.updateMany
  db.eshopTrayPrintJob.updateMany = async (args: any) => { updates.push(args); return original(args) }
  assert.equal(await materializeHeldV3PrintIntents(db as any, scope, 'V3_ACTIVE', now), 2001)
  assert.deepEqual(updates.map(x => x.where.id.in.length), [1000, 1000, 1])
  assert.deepEqual(updates.flatMap(x => x.where.id.in), before.map((x: any) => x.id))
  for (const call of updates) {
    assert.deepEqual(call.where, { ...scope, id: call.where.id, schemaVersion: 3,
      status: 'PENDING', completedAt: null, resultMessage: 'V3_DURABLY_HELD' })
    assert.deepEqual(call.data, { resultMessage: null, nextAttemptAt: now })
  }
  for (const [i, job] of db.jobs.entries()) assert.deepEqual(job, { ...before[i], resultMessage: null, nextAttemptAt: now })
  assert.equal(await materializeHeldV3PrintIntents(db as any, scope, 'V3_ACTIVE', now), 0)
  assert.equal(updates.length, 3, 'repeat/recovery scan never releases a job twice')
})

test('held V3 validates the complete snapshot before any chunk write', async () => {
  const db = await heldFixture(1001)
  db.jobs[1000].payload.payloadHash = '0'.repeat(64)
  const before = structuredClone(db.jobs)
  let writes = 0
  db.eshopTrayPrintJob.updateMany = async () => { writes++; return { count: 1000 } }
  await assert.rejects(materializeHeldV3PrintIntents(db as any, scope, 'V3_ACTIVE', now), /V3_HELD_INTENT_CORRUPT/)
  assert.equal(writes, 0)
  assert.deepEqual(db.jobs, before)
})

test('held V3 excludes late unvalidated arrivals and a later existing recovery scan releases only those arrivals', async () => {
  const db = await heldFixture(2)
  const findMany = db.eshopTrayPrintJob.findMany
  let inserted = false
  db.eshopTrayPrintJob.findMany = async (args: any) => {
    const snapshot = await findMany(args)
    if (!inserted) {
      inserted = true
      db.jobs.push({ ...structuredClone(db.jobs[0]), id: 'late-held', idempotencyKey: 'late-held-key',
        payload: intent({ printJobId: 'late-held-key' }) })
    }
    return snapshot
  }
  assert.equal(await materializeHeldV3PrintIntents(db as any, scope, 'V3_ACTIVE', now), 2)
  assert.equal(db.jobs[2].resultMessage, 'V3_DURABLY_HELD')
  const firstReleased = structuredClone(db.jobs.slice(0,2))
  assert.equal(await materializeHeldV3PrintIntents(db as any, scope, 'V3_ACTIVE', now), 1)
  assert.deepEqual(db.jobs.slice(0,2), firstReleased)
  assert.equal(db.jobs[2].resultMessage, null)
  assert.equal(await materializeHeldV3PrintIntents(db as any, scope, 'V3_ACTIVE', now), 0)
})

for (const count of [0, 1, 3]) test(`held V3 rejects mismatched affected count ${count} for two validated ids`, async () => {
  const db = await heldFixture(2)
  db.eshopTrayPrintJob.updateMany = async () => ({ count })
  await assert.rejects(materializeHeldV3PrintIntents(db as any, scope, 'V3_ACTIVE', now), /V3_HELD_MATERIALIZATION_RACE/)
})

test('held V3 empty, ACK, expired-terminal, unknown execution and other-scope rows are never selected', async () => {
  const db = await heldFixture(1)
  const template = structuredClone(db.jobs[0])
  db.jobs.length = 0
  for (const change of [{ status: 'SUCCEEDED', completedAt: now, effectBoundary: 'CROSSED' },
    { status: 'EXPIRED', completedAt: now }, { status: 'EXECUTING', effectBoundary: 'CROSSING_UNKNOWN' },
    { tenantId: 'other-tenant' }, { storeId: 'other-store' }]) db.jobs.push({ ...structuredClone(template), ...change })
  const before = structuredClone(db.jobs)
  let calls = 0
  db.eshopTrayPrintJob.updateMany = async () => { calls++; return { count: 0 } }
  assert.equal(await materializeHeldV3PrintIntents(db as any, scope, 'V3_ACTIVE', now), 0)
  assert.equal(calls, 0)
  assert.deepEqual(db.jobs, before)
})
