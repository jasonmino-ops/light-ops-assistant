import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import * as fileSystem from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger } from '../src/main/logger'
import type { ControlPlaneProjection, ExecutionBatchProjection } from '../src/main/printing/controlPlaneClient'
import { V3ControlPlaneRuntime } from '../src/main/printing/controlPlaneRuntime'
import { createExecutionLedger } from '../src/main/printing/executionLedger'
import { ExecutionOutbox } from '../src/main/printing/executionOutbox'
import { LocalEndpointAuthority } from '../src/main/printing/localEndpointAuthority'
import { LocalFirstPrintCoordinator } from '../src/main/printing/localFirstPrintCoordinator'
import { SharedPrintingCore, type EffectBoundaryResult } from '../src/main/printing/sharedPrintingCore'
import { V3PrintingRuntime } from '../src/main/printing/v3PrintingRuntime'
import { ClaimEvidence } from '../src/main/printing/claimEvidence'

vi.mock('node:fs/promises', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return { ...actual, rename: vi.fn(actual.rename) }
})

const cleanups: Array<() => Promise<void>> = []
beforeEach(() => {
  vi.spyOn(logger, 'info').mockImplementation(() => undefined)
  vi.spyOn(logger, 'warn').mockImplementation(() => undefined)
})
afterEach(async () => {
  vi.restoreAllMocks()
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

async function harness() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'v3-claim-lifecycle-'))
  const plane: ControlPlaneProjection = {
    id: 'plane-a', tenantId: 'tenant-a', storeId: 'store-a', ownerDeviceId: 'device-a',
    ownerEpoch: 1, leaseId: 'lease-a', leaseExpiresAt: new Date(Date.now() + 120_000).toISOString(),
    mode: 'V3_ACTIVE', stateVersion: 7, updatedAt: new Date().toISOString(),
  }
  const batch: ExecutionBatchProjection = {
    id: 'batch-a', controlPlaneId: plane.id, tenantId: plane.tenantId, storeId: plane.storeId,
    ownerDeviceId: plane.ownerDeviceId!, ownerEpoch: 1, stateVersion: 7, leaseId: 'lease-a',
    mode: 'V3_ACTIVE', expiresAt: new Date(Date.now() + 60_000).toISOString(), revokedAt: null,
    createdAt: new Date().toISOString(),
  }
  const api = {
    read: vi.fn(async () => ({ ok: true as const, controlPlane: plane })),
    renew: vi.fn(async () => ({ ok: true as const, controlPlane: plane })),
    issueBatch: vi.fn(async () => ({ ok: true as const, batch })),
    release: vi.fn(async () => ({ ok: true as const, controlPlane: plane })),
  }
  const controlPlane = new V3ControlPlaneRuntime(api as any, 'device-a', 600_000)
  await controlPlane.start()
  await controlPlane.markExecutionLifecycleReady()
  const ledger = createExecutionLedger({ userDataPath: root })
  expect((await ledger.open()).ok).toBe(true)
  const outbox = new ExecutionOutbox(root)
  await outbox.open()
  const boundary = { cross: vi.fn(async (): Promise<EffectBoundaryResult> => ({
    outcome: 'CROSSED', allBytesWritten: true, flushAndFinConfirmed: true,
  })) }
  const mutex = { runExclusive: vi.fn(async (_key: string, operation: () => Promise<any>) => operation()) }
  const core = new SharedPrintingCore<Uint8Array>(ledger, boundary, mutex)
  const coordinator = new LocalFirstPrintCoordinator<Uint8Array>({
    canAdmit: (candidate) => controlPlane.validateAdmittedExecution(candidate).ok
      ? { allowed: true, mode: 'CONNECTED' }
      : { allowed: false, mode: 'FENCED', reason: 'AUTHORITATIVE_CONTROL_PLANE_MISMATCH' },
  }, core, outbox, { current: () => 'V3_ACTIVE' })
  const bytes = new Uint8Array([1, 2, 3])
  const orderNo = 'ISOLATED-CLAIM-001'
  const printJobId = `network:${createHash('sha256').update(`cashier-network-v2:${orderNo}:FRONT`).digest('hex')}`
  const identity = { printJobId, requestHash: createHash('sha256').update(bytes).digest('hex'),
    rendererVersion: 'test-renderer-1', expiresAt: '2099-01-01T00:00:00.000Z' }
  const job = { printJobId, source: 'LOCAL_DESKTOP' as const, role: 'FRONT' as const,
    rendererVersion: identity.rendererVersion, expiresAt: identity.expiresAt,
    payloadKind: 'RAW_BYTES' as const, payload: bytes }
  let delivered = false
  const cloud = {
    receive: vi.fn(async (_batch: ExecutionBatchProjection, _role: 'FRONT' | 'KITCHEN') => {
      if (delivered) return { ok: true as const, job: null }
      delivered = true
      return { ok: true as const, job }
    }),
    report: vi.fn(async () => true),
    readOperatorRecoveryProof: vi.fn(async (): Promise<string | null> => null),
  }
  const renderer = { render: vi.fn(async () => bytes), dispose: vi.fn() }
  const runtime = new (V3PrintingRuntime as any)(ledger, coordinator, controlPlane, {
    configuredForRecovery: vi.fn(async () => ({ ok: true, endpoints: [{ role: 'FRONT', endpointKey: '127.0.0.1:9100' }] })),
  }, outbox, cloud, 60_000, renderer, false, {
    check: vi.fn(async () => ({ ok: true, roles: { FRONT: true, KITCHEN: false } })),
  }) as V3PrintingRuntime
  ;(runtime as any).running = true
  ;(runtime as any).lifecycleGeneration = 1
  const evidence = new ClaimEvidence(root, { storeId: plane.storeId, deviceId: 'device-a' })
  Object.assign(runtime, { claimEvidence: evidence })
  cleanups.push(async () => {
    if ((runtime as any).running) await runtime.close()
    await controlPlane.stop()
    await rm(root, { recursive: true, force: true })
  })
  const pump = () => (runtime as any).pump() as Promise<void>
  const reconcile = () => (controlPlane as any).reconcile() as Promise<void>
  return { root, runtime, controlPlane, api, ledger, outbox, boundary, mutex, cloud, renderer,
    plane, batch, job, identity, orderNo, pump, reconcile, evidence }
}

const evidenceScope = { tenantId: 'tenant-a', storeId: 'store-a', deviceId: 'device-a' }
describe('future abnormal claims have diagnostic facts, never recovery authority', () => {
  it('persists an identity-unknown attempt before receive and preserves it across reopen on response loss', async () => {
    const h = await harness()
    h.cloud.receive.mockImplementationOnce(async () => {
      expect(await h.evidence.read(evidenceScope)).toEqual([expect.objectContaining({ kind: 'RECEIVE_ATTEMPT', batchId: h.batch.id })])
      throw new Error('sensitive response content')
    })
    await h.pump()
    const reopened = new ClaimEvidence(h.root, evidenceScope)
    const facts = await reopened.read(evidenceScope)
    expect(facts.map(f => f.kind)).toEqual(['RECEIVE_ATTEMPT', 'RECEIVE_UNCONFIRMED'])
    expect(facts.every(f => f.printJobId === undefined)).toBe(true)
    expect(facts[0].attemptId).toBe(facts[1].attemptId)
    expect(JSON.stringify(facts)).not.toContain('sensitive response content')
    expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(h.cloud.report).not.toHaveBeenCalled()
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ ok: true, value: { found: false } })
  })

  it.each(['render', 'owner', 'stop'] as const)('durably identifies an unexecuted claim after %s without a fake Ledger terminal', async kind => {
    const h = await harness()
    h.cloud.receive.mockImplementationOnce(async () => {
      if (kind === 'owner') {
        h.api.read.mockResolvedValueOnce({ ok: true, controlPlane: { ...h.plane, ownerDeviceId: 'other-device' } })
        await h.reconcile()
      }
      if (kind === 'stop') (h.runtime as any).running = false
      return { ok: true, job: kind === 'render' ? { ...h.job, payloadKind: 'NETWORK_REQUEST', networkRequest: {} } : h.job } as any
    })
    if (kind === 'render') h.renderer.render.mockRejectedValueOnce(new Error('private content'))
    await h.pump()
    const facts = await h.evidence.read(evidenceScope)
    expect(facts).toContainEqual(expect.objectContaining({ kind: 'CLAIM_IDENTIFIED', printJobId: h.job.printJobId }))
    expect(facts.at(-1)).toMatchObject({ kind: 'NOT_HANDED_TO_EXECUTION', printJobId: h.job.printJobId,
      reason: kind === 'render' ? 'RENDER_FAILED' : kind === 'owner' ? 'OWNER_CHANGED' : 'RUNTIME_STOPPED' })
    expect(h.boundary.cross).not.toHaveBeenCalled(); expect(h.cloud.report).not.toHaveBeenCalled()
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ ok: true, value: { found: false } })
    if (kind === 'stop') { (h.runtime as any).running = true }
  })

  it('retains handoff and the real UNKNOWN ledger fact across restart; evidence does not resume work', async () => {
    const h = await harness()
    h.boundary.cross.mockResolvedValueOnce({ outcome: 'UNKNOWN', reason: 'SYNTHETIC_UNKNOWN' })
    await h.pump(); await h.pump()
    const before = await h.evidence.read(evidenceScope)
    expect(before).toContainEqual(expect.objectContaining({ kind: 'EXECUTION_HANDOFF', printJobId: h.job.printJobId }))
    expect(before.at(-1)).toMatchObject({ kind: 'EXECUTION_RESULT', ledgerState: 'CROSSING_UNKNOWN' })
    await h.runtime.close()
    expect(await new ClaimEvidence(h.root, evidenceScope).read(evidenceScope)).toEqual(before)
    expect(h.boundary.cross).toHaveBeenCalledOnce(); expect(h.cloud.receive).toHaveBeenCalledOnce()
    expect(h.cloud.readOperatorRecoveryProof).not.toHaveBeenCalled()
  })

  it('does not issue receive when the durable diagnostic anchor fails', async () => {
    const h = await harness()
    vi.spyOn(h.evidence, 'append').mockRejectedValue(new Error('SYNTHETIC_DISK_FAILURE'))
    await h.pump()
    expect(h.cloud.receive).not.toHaveBeenCalled(); expect(h.boundary.cross).not.toHaveBeenCalled()
    expect((h.controlPlane as any).activeExecutions).toBe(0)
  })

  it('does not start execution if persisting the received identity fails', async () => {
    const h = await harness(), append = h.evidence.append.bind(h.evidence)
    vi.spyOn(h.evidence, 'append').mockImplementation(async (batch, fact) => {
      if (fact.kind !== 'RECEIVE_ATTEMPT') throw new Error('SYNTHETIC_DISK_FAILURE')
      await append(batch, fact)
    })
    await h.pump()
    expect(h.cloud.receive).toHaveBeenCalledOnce(); expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(await h.evidence.read(evidenceScope)).toEqual([expect.objectContaining({ kind: 'RECEIVE_ATTEMPT' })])
    expect(h.cloud.report).not.toHaveBeenCalled()
  })

  it('records a handoff exception as unknown rather than as proof of zero effect', async () => {
    const h = await harness()
    vi.spyOn((h.runtime as any).coordinator, 'execute').mockRejectedValueOnce(new Error('SYNTHETIC_EXCEPTION'))
    await h.pump()
    expect((await h.evidence.read(evidenceScope)).at(-1)).toMatchObject({ kind: 'EXECUTION_INTERRUPTED', reason: 'EXECUTION_RESULT_UNKNOWN' })
    expect((h.controlPlane as any).releaseBlocked).toBe(true)
    expect(h.cloud.report).not.toHaveBeenCalled()
  })

  it('rechecks shutdown after the new handoff fsync await', async () => {
    const h = await harness(), append = h.evidence.append.bind(h.evidence)
    vi.spyOn(h.evidence, 'append').mockImplementation(async (batch, fact) => {
      await append(batch, fact)
      if (fact.kind === 'EXECUTION_HANDOFF') (h.runtime as any).running = false
    })
    await h.pump()
    expect(h.boundary.cross).not.toHaveBeenCalled(); expect(h.cloud.report).not.toHaveBeenCalled()
    expect((await h.evidence.read(evidenceScope)).at(-1)).toMatchObject({ kind: 'NOT_HANDED_TO_EXECUTION', reason: 'RUNTIME_STOPPED' })
    ;(h.runtime as any).running = true
  })
})

describe('V3 claimed job lifecycle', () => {
  it('admits before receive and executes the exact admitted batch while normal renewal is in flight', async () => {
    const h = await harness()
    const renewal = deferred<{ ok: true; controlPlane: ControlPlaneProjection }>()
    h.api.renew.mockImplementationOnce(() => renewal.promise)
    let rotating!: Promise<void>
    h.cloud.receive.mockImplementationOnce(async () => {
      expect((h.controlPlane as any).activeExecutions).toBe(1)
      rotating = h.reconcile()
      await vi.waitFor(() => expect(h.api.renew).toHaveBeenCalledTimes(2))
      expect(h.controlPlane.validateExecution().ok).toBe(false)
      return { ok: true, job: h.job }
    })
    await h.pump()
    expect(h.boundary.cross).toHaveBeenCalledTimes(1)
    expect(h.cloud.receive).toHaveBeenCalledTimes(1)
    expect(h.cloud.report).toHaveBeenCalledWith(expect.objectContaining({ batchId: h.batch.id, ownerEpoch: h.batch.ownerEpoch }))
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ ok: true, value: { found: true, record: { state: 'CROSSED' } } })
    renewal.resolve({ ok: true, controlPlane: h.plane })
    await rotating
    expect((h.controlPlane as any).activeExecutions).toBe(0)
  })

  it('keeps the admitted batch when renewal finishes before receive returns, then adopts the next batch', async () => {
    const h = await harness()
    const next = { ...h.plane, stateVersion: 8 }
    h.api.renew.mockResolvedValueOnce({ ok: true, controlPlane: next })
    h.api.issueBatch.mockResolvedValueOnce({ ok: true, batch: { ...h.batch, id: 'batch-next', stateVersion: 8 } })
    h.cloud.receive.mockImplementationOnce(async () => { await h.reconcile(); return { ok: true, job: h.job } })
    await h.pump()
    expect(h.boundary.cross).toHaveBeenCalledTimes(1)
    expect(h.cloud.report).toHaveBeenCalledWith(expect.objectContaining({ batchId: 'batch-a' }))
    expect(h.controlPlane.current().batch?.id).toBe('batch-next')
  })

  it.each(['empty', 'rejected', 'throw'] as const)('releases a preclaim guard for %s receive without inventing local evidence', async (kind) => {
    const h = await harness()
    h.cloud.receive.mockImplementationOnce(async () => {
      if (kind === 'throw') throw new Error('sensitive transport failure')
      return (kind === 'empty' ? { ok: true, job: null } : { ok: false, error: { code: 'V3_BATCH_STALE' } }) as any
    })
    await h.pump()
    expect((h.controlPlane as any).activeExecutions).toBe(0)
    expect((h.controlPlane as any).releaseBlocked).toBe(false)
    expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ ok: true, value: { found: false } })
    expect(JSON.stringify((logger.warn as any).mock.calls)).not.toContain('sensitive transport failure')
  })

  it('records a claimed render failure without retrying the claim or faking a Ledger terminal', async () => {
    const h = await harness()
    h.renderer.render.mockRejectedValueOnce(new Error('private payload detail'))
    h.cloud.receive.mockResolvedValueOnce({ ok: true, job: { ...h.job, payloadKind: 'NETWORK_REQUEST', networkRequest: {} } } as any)
    await h.pump()
    expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ ok: true, value: { found: false } })
    expect(logger.warn).toHaveBeenCalledWith('v3-print-pump.claim-interrupted', expect.objectContaining({
      printJobId: h.job.printJobId, stage: 'RENDER', reason: 'RENDER_FAILED', effectMayHaveStarted: false,
    }))
    expect(h.cloud.report).not.toHaveBeenCalled()
    expect((h.controlPlane as any).activeExecutions).toBe(0)
    expect(JSON.stringify((logger.warn as any).mock.calls)).not.toContain('private payload detail')
  })

  it.each(['owner', 'epoch', 'lease', 'mode'] as const)('rejects a real %s Fence after claim, remains traceable and never uses a newer identity', async (kind) => {
    const h = await harness()
    const changed = { ...h.plane, ...(kind === 'owner' ? { ownerDeviceId: 'other-device' }
      : kind === 'epoch' ? { ownerEpoch: 2 } : kind === 'lease' ? { leaseId: 'other-lease' }
      : { mode: 'V3_DRAINING' as const }) }
    h.cloud.receive.mockImplementationOnce(async () => {
      h.api.read.mockResolvedValueOnce({ ok: true, controlPlane: changed })
      await h.reconcile()
      return { ok: true, job: h.job }
    })
    await h.pump()
    expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ ok: true, value: { found: false } })
    expect(logger.warn).toHaveBeenCalledWith('v3-print-pump.claim-unexecuted', expect.objectContaining({
      printJobId: h.job.printJobId, reason: kind === 'owner' ? 'OWNER_CHANGED' : kind === 'epoch' ? 'OWNER_EPOCH_CHANGED'
        : kind === 'lease' ? 'LEASE_CHANGED' : 'MODE_NOT_V3_ACTIVE', stage: 'PRE_EXECUTION',
    }))
    expect(h.cloud.report).not.toHaveBeenCalled()
    expect(h.cloud.receive).toHaveBeenCalledTimes(1)
  })

  it('rejects expiry reached during receive without extending the batch deadline', async () => {
    const h = await harness()
    h.cloud.receive.mockImplementationOnce(async () => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.parse(h.batch.expiresAt) + 1)
      return { ok: true, job: h.job }
    })
    await h.pump()
    expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledWith('v3-print-pump.claim-unexecuted', expect.objectContaining({ printJobId: h.job.printJobId }))
  })

  it('does not execute after shutdown begins while receive is pending', async () => {
    const h = await harness()
    const received = deferred<{ ok: true; job: typeof h.job }>()
    h.cloud.receive.mockImplementationOnce(() => received.promise)
    const pumping = h.pump()
    await vi.waitFor(() => expect(h.cloud.receive).toHaveBeenCalledTimes(1))
    const closing = h.runtime.close()
    received.resolve({ ok: true, job: h.job })
    await pumping
    await closing
    expect(h.boundary.cross).not.toHaveBeenCalled()
    const stored = JSON.parse(await readFile(path.join(h.root, '.execution-ledger.json'), 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return '{"records":{}}'
      throw error
    }))
    expect(stored.records[h.job.printJobId]).toBeUndefined()
    expect(logger.warn).toHaveBeenCalledWith('v3-print-pump.claim-unexecuted', expect.objectContaining({ reason: 'RUNTIME_STOPPED' }))
  })

  it('rechecks real authority after endpoint mutex wait and logs the rejection without executing', async () => {
    const h = await harness()
    h.mutex.runExclusive.mockImplementationOnce(async (_key, operation) => {
      h.api.read.mockResolvedValueOnce({ ok: true, controlPlane: { ...h.plane, ownerDeviceId: 'other-device' } })
      await h.reconcile()
      return operation()
    })
    await h.pump()
    expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ ok: true, value: { found: false } })
    expect(logger.info).toHaveBeenCalledWith('v3-print-pump.execution-result', expect.objectContaining({ printJobId: h.job.printJobId, status: 'REJECTED' }))
  })

  it('executes one delivered identity at most once without invoking operator recovery', async () => {
    const h = await harness()
    h.cloud.receive.mockResolvedValueOnce({ ok: true, job: h.job }).mockResolvedValueOnce({ ok: true, job: h.job })
    await h.pump()
    await h.pump()
    expect(h.boundary.cross).toHaveBeenCalledTimes(1)
    expect(h.cloud.readOperatorRecoveryProof).not.toHaveBeenCalled()
    expect(h.cloud.receive.mock.calls.every((args) => args.length === 2)).toBe(true)
  })

  it('keeps UNKNOWN durable and blocks subsequent claims or automatic proof/replay', async () => {
    const h = await harness()
    h.boundary.cross.mockResolvedValueOnce({ outcome: 'UNKNOWN', reason: 'ISOLATED_EFFECT_UNKNOWN' })
    await h.pump()
    await h.pump()
    expect(h.boundary.cross).toHaveBeenCalledTimes(1)
    expect(h.cloud.receive).toHaveBeenCalledTimes(1)
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ ok: true, value: { found: true, record: { state: 'CROSSING_UNKNOWN' } } })
    expect((h.controlPlane as any).releaseBlocked).toBe(true)
    expect(h.cloud.readOperatorRecoveryProof).not.toHaveBeenCalled()
  })

  it('records an outbox durability failure as UNKNOWN before any transport effect', async () => {
    const h = await harness()
    vi.spyOn(h.outbox, 'enqueue').mockRejectedValueOnce(new Error('isolated disk failure'))
    await h.pump()
    expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ ok: true, value: { found: true, record: { state: 'CROSSING_UNKNOWN' } } })
    expect((h.controlPlane as any).releaseBlocked).toBe(true)
  })

  it('diagnoses PUMP_ACTIVE while preserving the exact AMBIGUOUS response and no proof request', async () => {
    const h = await harness()
    ;(h.runtime as any).pumpPromise = Promise.resolve()
    await expect(h.runtime.readOperatorRecoveryProof({ orderNo: h.orderNo, originalJobId: h.job.printJobId, role: 'FRONT' })).resolves.toEqual({ state: 'AMBIGUOUS' })
    expect(logger.info).toHaveBeenCalledWith('v3-print-recovery-proof.checked', expect.objectContaining({ reason: 'PUMP_ACTIVE' }))
    expect(h.cloud.readOperatorRecoveryProof).not.toHaveBeenCalled()
    ;(h.runtime as any).pumpPromise = null
  })

  it('only reads formal recovery evidence for an absent historical canonical job and never executes it', async () => {
    const h = await harness()
    const orderNo = 'ISOLATED-HISTORICAL-0017'
    const originalJobId = `network:${createHash('sha256').update(`cashier-network-v2:${orderNo}:FRONT`).digest('hex')}`
    await expect(h.runtime.readOperatorRecoveryProof({ orderNo, originalJobId, role: 'FRONT' })).resolves.toEqual({ state: 'AMBIGUOUS' })
    expect(h.cloud.readOperatorRecoveryProof).toHaveBeenCalledWith({ orderNo, originalJobId, role: 'FRONT' })
    expect(h.cloud.receive).not.toHaveBeenCalled()
    expect(h.cloud.report).not.toHaveBeenCalled()
    expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(await h.ledger.get(originalJobId)).toMatchObject({ ok: true, value: { found: false } })
    expect(logger.info).toHaveBeenCalledWith('v3-print-recovery-proof.checked', expect.objectContaining({ reason: 'REMOTE_PROOF_UNAVAILABLE' }))
  })
})

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
afterEach(() => { Object.defineProperty(process, 'platform', originalPlatform); vi.useRealTimers() })
function enableSettings(h: Awaited<ReturnType<typeof harness>>) {
  Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'win32' })
  const provision = vi.fn(async (_input: any, options: any) => { options.beforeCommit() })
  Object.assign((h.runtime as any).endpoints, {
    readSettings: vi.fn(async () => ({ ok: true, revision: 1, endpoints: { FRONT: { host: '127.0.0.1', port: 9100 } } })),
    provision,
  })
  Object.assign(h.runtime, { settingsReady: true, settingsStoreCode: 'ISOLATED' })
  const save = () => h.runtime.printSettings({ action: 'save', storeCode: 'ISOLATED', revision: 1,
    role: 'KITCHEN', target: { kind: 'TCP', host: '127.0.0.2', port: 9100 } })
  return { provision, save }
}

describe('consolidated claim and settings admission', () => {
  it.each(['FRONT', 'KITCHEN'] as const)('uses the committed endpoint and revision for the next %s job while preserving the other role', async (role) => {
    const h = await harness()
    enableSettings(h)
    const protector = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value),
      decryptString: (value: Buffer) => value.toString() }
    const endpoints = new LocalEndpointAuthority(h.root, { storeId: 'store-a', deviceId: 'device-a' }, protector)
    const initial = { FRONT: { host: '10.0.0.11', port: 9100 }, KITCHEN: { host: '10.0.0.12', port: 9100 } }
    await endpoints.provision({ revision: 1, endpoints: initial })
    Object.assign(h.runtime, { endpoints, endpointReadiness: {
      check: vi.fn(async () => ({ ok: true, roles: { FRONT: true, KITCHEN: true } })),
    } })
    const target = { host: '10.0.0.21', port: 9200 }
    expect(await h.runtime.printSettings({ action: 'save', storeCode: 'ISOLATED', revision: 1, role,
      target: { kind: 'TCP', ...target } })).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
    expect(await endpoints.readSettings()).toEqual({ ok: true, revision: 2, endpoints: { ...initial, [role]: target } })
    await h.runtime.execute({ source: 'LOCAL_DESKTOP', role, identity: h.identity, payload: h.job.payload })
    expect(h.boundary.cross).toHaveBeenCalledOnce()
    expect(h.boundary.cross).toHaveBeenCalledWith(expect.objectContaining({ endpointKey: '10.0.0.21:9200' }))
    expect(h.cloud.receive).not.toHaveBeenCalled()
    expect(h.cloud.readOperatorRecoveryProof).not.toHaveBeenCalled()
  })

  it('retains the old document on an injected rename failure and persists a later successful save across reopen', async () => {
    const h = await harness()
    enableSettings(h)
    const protector = { isEncryptionAvailable: () => true,
      encryptString: (value: string) => Buffer.from(value),
      decryptString: (value: Buffer) => value.toString() }
    const binding = { storeId: 'store-a', deviceId: 'device-a' }
    const endpoints = new LocalEndpointAuthority(h.root, binding, protector)
    const initial = { FRONT: { host: '10.0.0.11', port: 9100 }, KITCHEN: { host: '10.0.0.12', port: 9100 } }
    await endpoints.provision({ revision: 1, endpoints: initial })
    Object.assign(h.runtime, { endpoints })
    const file = path.join(h.root, 'v3-printing/endpoints.json')
    const before = await readFile(file)
    const request = { action: 'save', storeCode: 'ISOLATED', revision: 1, role: 'FRONT',
      target: { kind: 'TCP', host: '10.0.0.21', port: 9200 } } as const
    vi.spyOn(fileSystem, 'rename').mockRejectedValueOnce(Object.assign(new Error('SYNTHETIC_DISK_FAILURE'), { code: 'EIO' }))
    expect(await h.runtime.printSettings(request)).toEqual({ ok: false, code: 'PRINT_SETTINGS_CHANGE_FAILED' })
    expect(await readFile(file)).toEqual(before)
    expect((h.runtime as any).settingsPromise).toBeNull()
    expect(await h.runtime.printSettings(request)).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
    await h.runtime.close()
    const reopened = new LocalEndpointAuthority(h.root, binding, protector)
    expect(await reopened.readSettings()).toEqual({ ok: true, revision: 2,
      endpoints: { ...initial, FRONT: { host: '10.0.0.21', port: 9200 } } })
    expect(await new LocalEndpointAuthority(h.root, { ...binding, storeId: 'other-store' }, protector).readSettings())
      .toEqual({ ok: false, code: 'ENDPOINT_IDENTITY_MISMATCH' })
    expect(h.boundary.cross).not.toHaveBeenCalled()
  })

  it('drains an admitted claim through renewal and terminal report before saving; no second poll', async () => {
    const h = await harness(), s = enableSettings(h)
    const receiving = deferred<{ok:true;job:typeof h.job}>()
    h.cloud.receive.mockImplementationOnce(() => receiving.promise)
    const pumping = h.pump()
    await vi.waitFor(() => expect(h.cloud.receive).toHaveBeenCalledOnce())
    expect((h.controlPlane as any).activeExecutions).toBe(1)
    const saving = s.save()
    await h.pump()
    expect(h.cloud.receive).toHaveBeenCalledOnce()
    expect(s.provision).not.toHaveBeenCalled()
    for (const source of ['CLOUD_H5', 'CLOUD_THIRD_PARTY', 'CLOUD_REMOTE_REPRINT'] as const) {
      expect(await h.runtime.execute({ source, role: 'FRONT', identity: h.identity, payload: h.job.payload }))
        .toEqual({ status: 'AUTHORITY_REJECTED', mode: 'ADMISSION_CLOSED', reason: 'PRINT_SETTINGS_BUSY' })
    }
    expect(h.boundary.cross).not.toHaveBeenCalled()
    const next = { ...h.plane, stateVersion: 8 }
    h.api.renew.mockResolvedValueOnce({ok:true,controlPlane:next})
    h.api.issueBatch.mockResolvedValueOnce({ok:true,batch:{...h.batch,id:'batch-next',stateVersion:8}})
    await h.reconcile()
    receiving.resolve({ok:true,job:h.job})
    await pumping
    expect(await saving).toEqual({ok:true,code:'SETTINGS_SAVED'})
    expect(h.boundary.cross).toHaveBeenCalledOnce()
    expect(h.cloud.report).toHaveBeenCalledWith(expect.objectContaining({batchId:'batch-a'}))
    expect(h.controlPlane.current().batch?.id).toBe('batch-next')
    expect(s.provision).toHaveBeenCalledOnce()
    expect((h.controlPlane as any).activeExecutions).toBe(0)
    expect((h.runtime as any).pumpPromise).toBeNull()
    expect((h.runtime as any).settingsPromise).toBeNull()
  })
  it('does not save or clear UNKNOWN after a claimed job reaches ambiguous output', async () => {
    const h = await harness(), s = enableSettings(h)
    const receiving = deferred<{ok:true;job:typeof h.job}>()
    h.cloud.receive.mockImplementationOnce(() => receiving.promise)
    h.boundary.cross.mockResolvedValueOnce({outcome:'UNKNOWN',reason:'synthetic-ambiguity'})
    const pumping = h.pump()
    await vi.waitFor(() => expect(h.cloud.receive).toHaveBeenCalledOnce())
    const saving = s.save()
    receiving.resolve({ok:true,job:h.job})
    await pumping
    expect(await saving).toEqual({ok:false,code:'LOCAL_EFFECT_AMBIGUITY'})
    expect(s.provision).not.toHaveBeenCalled()
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ok:true,value:{found:true,record:{state:'CROSSING_UNKNOWN'}}})
    expect((h.controlPlane as any).releaseBlocked).toBe(true)
  })
  it.each(['owner', 'lease', 'epoch'] as const)('rejects claimed output and queued save on a real %s fence', async (kind) => {
    const h = await harness(), s = enableSettings(h)
    const receiving = deferred<{ok:true;job:typeof h.job}>()
    h.cloud.receive.mockImplementationOnce(() => receiving.promise)
    const pumping = h.pump()
    await vi.waitFor(() => expect(h.cloud.receive).toHaveBeenCalledOnce())
    const saving = s.save()
    h.api.read.mockResolvedValueOnce({ok:true,controlPlane:{...h.plane,...(kind === 'owner' ? {ownerDeviceId:'device-b'} : kind === 'lease' ? {leaseId:'lease-b'} : {ownerEpoch:2})}})
    await h.reconcile()
    receiving.resolve({ok:true,job:h.job})
    await pumping
    expect(await saving).toEqual({ok:false,code:'PRINT_SETTINGS_AUTHORITY_REQUIRED'})
    expect(s.provision).not.toHaveBeenCalled()
    expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(await h.ledger.get(h.job.printJobId)).toMatchObject({ok:true,value:{found:false}})
  })
  it('times out only the save while preserving the admitted claim, with no late configuration commit', async () => {
    const h = await harness(), s = enableSettings(h)
    const receiving = deferred<{ok:true;job:typeof h.job}>()
    h.cloud.receive.mockImplementationOnce(() => receiving.promise)
    const pumping = h.pump()
    await vi.waitFor(() => expect(h.cloud.receive).toHaveBeenCalledOnce())
    vi.useFakeTimers()
    const saving = s.save()
    await vi.advanceTimersByTimeAsync(30_001)
    expect(await saving).toEqual({ok:false,code:'PRINT_SETTINGS_BUSY'})
    expect((h.controlPlane as any).activeExecutions).toBe(1)
    expect((h.runtime as any).pumpPromise).not.toBeNull()
    receiving.resolve({ok:true,job:h.job})
    await pumping
    vi.useRealTimers()
    expect(h.boundary.cross).toHaveBeenCalledOnce()
    expect(s.provision).not.toHaveBeenCalled()
    expect((h.controlPlane as any).activeExecutions).toBe(0)
  })
  it('cancels the queued save on shutdown and does not execute a late receive', async () => {
    const h = await harness(), s = enableSettings(h)
    const receiving = deferred<{ok:true;job:typeof h.job}>()
    h.cloud.receive.mockImplementationOnce(() => receiving.promise)
    const pumping = h.pump()
    await vi.waitFor(() => expect(h.cloud.receive).toHaveBeenCalledOnce())
    const saving = s.save()
    await Promise.resolve()
    const closing = h.runtime.close()
    expect(await saving).toEqual({ok:false,code:'PRINT_SETTINGS_AUTHORITY_REQUIRED'})
    receiving.resolve({ok:true,job:h.job})
    await pumping
    await closing
    expect(h.boundary.cross).not.toHaveBeenCalled()
    expect(s.provision).not.toHaveBeenCalled()
    expect((h.controlPlane as any).activeExecutions).toBe(0)
  })
})
