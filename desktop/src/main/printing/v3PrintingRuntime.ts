import { createHash, randomUUID } from 'node:crypto'
import { promises as fs } from 'node:fs'
import path from 'node:path'
import type { PrintIntentSource } from './localFirstPrintCoordinator'
import { LocalFirstPrintCoordinator } from './localFirstPrintCoordinator'
import { createExecutionLedger, type ExecutionLedger } from './executionLedger'
import { ExecutionOutbox } from './executionOutbox'
import { ClaimEvidence, type ClaimObservation } from './claimEvidence'
import { EndpointMutex } from './endpointMutex'
import { RawTcpEffectBoundary } from './rawTcpEffectBoundary'
import { WindowsUsbPrintBoundary } from './windowsUsbPrintBoundary'
import { discoverWindowsUsbQueues } from './windowsUsbQueueDiscovery'
import { isWindowsUsbEndpointKey, windowsUsbEndpointKey, type WindowsUsbEndpoint } from './windowsUsbEndpoint'
import { executeUsbFrontTest, readUsbFrontTestRequest, usbFrontTestLedgerPath, type UsbFrontTestRequest } from './windowsUsbFrontTest'
import { SharedPrintingCore, type ExecutionSafetyCheck, type SharedExecutionResult, type SharedPrintIdentity } from './sharedPrintingCore'
import type { V3ControlPlaneRuntime, V3ExecutionLifecycleGuard } from './controlPlaneRuntime'
import type { ExecutionBatchProjection } from './controlPlaneClient'
import { proveProcessDead } from './processLiveness'
import { LocalEndpointAuthority, type PrinterRole } from './localEndpointAuthority'
import type { LocalEndpoint } from './localEndpointAuthority'
import { V3PrintJobClient } from './v3PrintJobClient'
import { V3NetworkRenderer } from './v3NetworkRenderer'
import { NoPayloadEndpointReadiness, type RoleReadinessMask } from './endpointReadiness'
import { proveTcpDiagnosticTarget, type ProveTcpDiagnosticTarget, type TcpDiagnosticTarget } from './tcpDiagnosticTarget'
import { createTcpDiagnosticBoundary, executeTcpPrinterTest, makeTcpTestIdentity } from './tcpPrinterTest'
import { logger } from '../logger'
import type { PrintSettingsEndpoint, PrintSettingsReply, PrintSettingsRequest, PrintRoleTestRequest } from '../../shared/v3PrintSettings'

import type { RetailFrontPermit } from '../local-engine/retailFrontPermit'
import type { CashFact } from '../../shared/cashTransaction'
import { canonicalV3PrintEffectKey } from '../../shared/v3PrintEffectKey'
import { retailFrontReportKey } from './retailFrontReportKey'

const PRINT_ROLES: readonly PrinterRole[] = ['FRONT', 'KITCHEN']
const SETTINGS_DRAIN_TIMEOUT_MS = 30_000
type RunUsbFrontTest = (request: UsbFrontTestRequest, endpointKey: string, validate: ExecutionSafetyCheck) => Promise<SharedExecutionResult>

type RunTcpTest = (role: PrinterRole, target: TcpDiagnosticTarget, revision: number,
  validate: ExecutionSafetyCheck) => Promise<SharedExecutionResult>
type PreparedPrintTest = {
  request: PrintRoleTestRequest
  display: string
  endpointKey: string
  tcpTarget: TcpDiagnosticTarget | null
  generation: number
  ownerEpoch: number
  leaseId: string
  expiresAt: number
}

function matchesConfirmedEndpoint(endpoint: LocalEndpoint | undefined, test: PreparedPrintTest): boolean {
  if (!endpoint) return false
  const key = 'kind' in endpoint ? windowsUsbEndpointKey(endpoint) : `${endpoint.host}:${endpoint.port}`
  return key === test.endpointKey
}

const NO_ROLES_READY: RoleReadinessMask = Object.freeze({ FRONT: false, KITCHEN: false })

function admittedAuthority(batch: ExecutionBatchProjection) {
  return { batchId: batch.id, storeId: batch.storeId, deviceId: batch.ownerDeviceId,
    ownerEpoch: batch.ownerEpoch, leaseId: batch.leaseId, batchExpiresAt: batch.expiresAt }
}

function rejectSettings(code: string): Extract<PrintSettingsReply, { ok: false }> {
  return { ok: false, code }
}

function usbQueueChoice(endpoint: WindowsUsbEndpoint) {
  return { queueName: endpoint.queueName, portName: endpoint.portName,
    key: createHash('sha256').update(windowsUsbEndpointKey(endpoint)).digest('hex') }
}

function settingsEndpoint(endpoint?: LocalEndpoint): PrintSettingsEndpoint | null {
  if (!endpoint) return null
  return 'kind' in endpoint
    ? { kind: 'USB', queueName: endpoint.queueName, portName: endpoint.portName }
    : { kind: 'TCP', ...endpoint }
}

const SAFE_SETTINGS_ERRORS = new Set([
  'ENDPOINT_CONFIG_CORRUPT', 'ENDPOINT_CONFIG_INVALID', 'ENDPOINT_CONFIG_REVISION_STALE',
  'ENDPOINT_CONFIG_UNAVAILABLE', 'ENDPOINT_IDENTITY_MISMATCH', 'ENDPOINT_SECURE_STORAGE_UNAVAILABLE',
  'PRINT_SETTINGS_AUTHORITY_REQUIRED', 'PRINT_SETTINGS_PENDING_REPORTS', 'LOCAL_EFFECT_AMBIGUITY',
  'PRINT_SETTINGS_ACCESS_DENIED',
])

function releaseSafeExecutionResult(result: { status: string; record?: { state?: string } }): boolean {
  if (result.status === 'NOT_EXECUTED') return result.record?.state !== 'CROSSING_UNKNOWN'
  return result.status === 'CROSSED' || result.status === 'FAILED_NOT_CROSSED' || result.status === 'V2_FALLBACK_REQUIRED' ||
    result.status === 'MODE_BLOCKED' || result.status === 'AUTHORITY_REJECTED'
}

export async function hasDurableCrossingUnknown(userDataPath: string): Promise<boolean> {
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(userDataPath, '.execution-ledger.json'), 'utf8')) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return true
    const records = (parsed as { records?: unknown }).records
    if (!records || typeof records !== 'object' || Array.isArray(records)) return true
    return Object.values(records).some((record) =>
      Boolean(record && typeof record === 'object' && !Array.isArray(record) && (record as { state?: unknown }).state === 'CROSSING_UNKNOWN'))
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ENOENT'
  }
}

export class V3PrintingRuntime {
  private timer: ReturnType<typeof setInterval> | null = null
  private pumpPromise: Promise<void> | null = null
  private usbTestPromise: Promise<PrintSettingsReply> | null = null
  private readonly preparedPrintTests = new WeakSet<PreparedPrintTest>()
  private settingsReady = false
  private settingsPromise: Promise<PrintSettingsReply> | null = null
  private localExecutions = 0
  private readonly localExecutionIdle = new Set<() => void>()
  private cancelSettingsDrain: (() => void) | null = null
  private queueDiscoveryPromise: Promise<WindowsUsbEndpoint[]> | null = null
  private running = false
  private started = false
  private lifecycleGeneration = 0
  private roleReadiness: RoleReadinessMask = NO_ROLES_READY
  private roleReadinessRefreshAt = 0
  private roleReadinessPromise: Promise<void> | null = null
  private constructor(
    private readonly ledger: ExecutionLedger,
    private readonly coordinator: LocalFirstPrintCoordinator<Uint8Array>,
    private readonly controlPlane: V3ControlPlaneRuntime,
    private readonly endpoints: LocalEndpointAuthority,
    private readonly outbox: ExecutionOutbox,
    private readonly cloud: V3PrintJobClient | null,
    private readonly pollIntervalMs: number,
    private readonly networkRenderer: V3NetworkRenderer,
    private releaseBlocked = false,
    private readonly endpointReadiness = new NoPayloadEndpointReadiness(),
    private readonly roleReadinessIntervalMs = 30_000,
    private readonly usbFrontTest?: RunUsbFrontTest,
    private readonly settingsStoreCode?: string,
    private readonly listUsbQueues = discoverWindowsUsbQueues,
    private readonly tcpTest?: RunTcpTest,
    private readonly proveTcpTarget: ProveTcpDiagnosticTarget = proveTcpDiagnosticTarget,
    private readonly claimEvidence?: ClaimEvidence,
    private readonly retailFront?: { core: SharedPrintingCore<Uint8Array>; storeId: string; deviceId: string },

  ) {}

  public static async open(options: {
    userDataPath: string
    controlPlane: V3ControlPlaneRuntime
    storeId: string
    deviceId: string
    storeCode?: string
    tcpTimeoutMs?: number
    cloud?: V3PrintJobClient
    cloudPollIntervalMs?: number
  }): Promise<V3PrintingRuntime> {
    const recovery = { hasExclusiveRecoveryAuthority: () => true, proveProcessDead }
    const ledger = createExecutionLedger({ userDataPath: options.userDataPath, staleLockRecovery: recovery })
    const opened = await ledger.open()
    if (!opened.ok) throw new Error(opened.error.code)
    const outbox = new ExecutionOutbox(options.userDataPath)
    await outbox.open()
    const testLedgerPath = usbFrontTestLedgerPath(options.userDataPath)
    const releaseBlocked = await hasDurableCrossingUnknown(options.userDataPath) ||
      await hasDurableCrossingUnknown(testLedgerPath) ||
      outbox.list().some(({ outcome }) => outcome === 'CROSSING_UNKNOWN')
    const tcp = new RawTcpEffectBoundary(options.tcpTimeoutMs ?? 10_000)
    const usb = new WindowsUsbPrintBoundary()
    const mutex = new EndpointMutex({ root: options.userDataPath, staleRecovery: recovery })
    const shared = new SharedPrintingCore<Uint8Array>(
      ledger,
      { cross: (input) => isWindowsUsbEndpointKey(input.endpointKey) ? usb.cross(input) : tcp.cross(input) },
      mutex,
    )
    const withTestLedger = async (execute: (ledger: ExecutionLedger) => Promise<SharedExecutionResult>): Promise<SharedExecutionResult> => {
      await fs.mkdir(testLedgerPath, { recursive: true, mode: 0o700 })
      const testLedger = createExecutionLedger({ userDataPath: testLedgerPath, staleLockRecovery: recovery })
      const opened = await testLedger.open()
      try {
        if (!opened.ok) return { status: 'REJECTED', error: opened.error }
        return await execute(testLedger)
      } finally {
        const closed = await testLedger.close()
        if (!closed.ok) throw new Error(closed.error.code)
      }
    }
    const usbFrontTest: RunUsbFrontTest = (request, endpointKey, validate) =>
      withTestLedger((testLedger) => executeUsbFrontTest(new SharedPrintingCore(testLedger, usb, mutex), request, endpointKey, validate))
    const tcpTest: RunTcpTest = (role, target, revision, validate) => {
      const boundary = createTcpDiagnosticBoundary(target, proveTcpDiagnosticTarget, options.tcpTimeoutMs ?? 10_000)
      return withTestLedger((testLedger) => executeTcpPrinterTest(new SharedPrintingCore(testLedger, boundary, mutex),
        role, target, revision, makeTcpTestIdentity(role), validate))
    }
    const authority = {
      canAdmit: (candidate: { batchId: string; storeId: string; deviceId: string; ownerEpoch: number; leaseId: string; batchExpiresAt: string }) => {
        const validation = options.controlPlane.validateAdmittedExecution(candidate)
        if (!validation.ok) {
          return { allowed: false as const, mode: 'FENCED' as const, reason: 'AUTHORITATIVE_CONTROL_PLANE_MISMATCH' }
        }
        return { allowed: true as const, mode: 'CONNECTED' as const }
      },
    }
    const mode = { current: () => {
      const value = options.controlPlane.current().controlPlane?.mode
      if (value === 'V2_ACTIVE') return 'V2_ACTIVE' as const
      if (value === 'V3_ACTIVE') return 'V3_ACTIVE' as const
      if (value === 'V2_DRAINING') return 'V2_DRAINING' as const
      if (value === 'V3_DRAINING') return 'V3_DRAINING' as const
      return 'BLOCKED_UNKNOWN' as const
    } }
    const runtime = new V3PrintingRuntime(ledger, new LocalFirstPrintCoordinator(authority, shared, outbox, mode), options.controlPlane,
      new LocalEndpointAuthority(options.userDataPath, { storeId: options.storeId, deviceId: options.deviceId }), outbox,
      options.cloud ?? null, options.cloudPollIntervalMs ?? 2_000, new V3NetworkRenderer(), releaseBlocked,
      new NoPayloadEndpointReadiness(undefined, undefined, (key) => usb.isReady(key)), undefined,
      usbFrontTest, options.storeCode, undefined, tcpTest, undefined,
      new ClaimEvidence(options.userDataPath, { storeId: options.storeId, deviceId: options.deviceId }),
      { core: shared, storeId: options.storeId, deviceId: options.deviceId })
    return runtime
  }

  public async start(argv: readonly string[] = process.argv): Promise<void> {
    if (this.started) return
    this.started = true
    this.running = true
    const generation = ++this.lifecycleGeneration
    try {
      await this.controlPlane.markExecutionLifecycleReady({
        releaseBlocked: this.releaseBlocked,
        expiredSelfRecoveryReadiness: () => this.checkExpiredSelfRecoveryReadiness(generation),
      })
      if (!this.running || generation !== this.lifecycleGeneration) return
      let testRequest: UsbFrontTestRequest | null = null
      try {
        testRequest = readUsbFrontTestRequest(argv)
      } catch (error) {
        logger.warn('v3-print-usb.test-rejected', { code: (error as Error).message })
      }
      if (testRequest) {
        this.usbTestPromise = this.runUsbTest(testRequest, generation)
        try { await this.usbTestPromise } finally { this.usbTestPromise = null }
      }
      if (!this.releaseBlocked) await this.refreshRoleReadiness(generation, true)
      if (this.running && generation === this.lifecycleGeneration) {
        this.settingsReady = true
        this.startCloudPump()
      }
    } catch (error) {
      this.running = false
      this.started = false
      throw error
    }
  }

  private async runUsbTest(request: UsbFrontTestRequest, generation: number, confirmed?: PreparedPrintTest): Promise<PrintSettingsReply> {
    const reject = (code: string) => {
      logger.warn('v3-print-usb.test-rejected', { requestId: request.printJobId, code })
      return rejectSettings(code)
    }
    if (!this.usbFrontTest) return reject('USB_TEST_UNAVAILABLE')
    if (this.releaseBlocked) return reject('LOCAL_EFFECT_AMBIGUITY')
    const endpoint = await this.endpoints.resolve('FRONT')
    if (!endpoint.ok || !isWindowsUsbEndpointKey(endpoint.endpointKey)) return reject('USB_FRONT_NOT_CONFIGURED')
    if (confirmed && endpoint.endpointKey !== confirmed.endpointKey) return reject('PRINT_TEST_TARGET_CHANGED')
    if (!this.running || generation !== this.lifecycleGeneration) return reject('RUNTIME_STOPPED')
    const batch = this.controlPlane.current().batch
    if (!batch) return reject('NO_OWNER_SCOPED_BATCH')
    const lifecycle = this.controlPlane.beginExecutionLifecycle(batch)
    if (!lifecycle.ok) return reject(lifecycle.error.code)

    let releaseSafe = false
    try {
      const validate: ExecutionSafetyCheck = () => {
        if (!this.running || generation !== this.lifecycleGeneration) {
          return { ok: false, error: { code: 'RUNTIME_STOPPED', message: 'Printing runtime stopped.' } }
        }
        return this.controlPlane.validateAdmittedExecution({
          batchId: batch.id, storeId: batch.storeId, deviceId: batch.ownerDeviceId,
          ownerEpoch: batch.ownerEpoch, leaseId: batch.leaseId, batchExpiresAt: batch.expiresAt,
        })
      }
      const result = await this.usbFrontTest(request, endpoint.endpointKey,
        confirmed ? this.confirmedTestCheck(confirmed, batch) : validate)
      releaseSafe = releaseSafeExecutionResult(result)
      logger.info('v3-print-usb.test-result', {
        requestId: request.printJobId,
        status: result.status,
        code: result.status === 'REJECTED' ? result.error.code : undefined,
        reason: 'reason' in result ? result.reason : undefined,
      })
      if (!releaseSafe) return rejectSettings('LOCAL_EFFECT_AMBIGUITY')
      return result.status === 'CROSSED' ? { ok: true, code: 'USB_TEST_SPOOLED' } : rejectSettings(`USB_TEST_${result.status}`)
    } catch {
      return reject('USB_TEST_EXECUTION_UNVERIFIABLE')
    } finally {
      if (!releaseSafe) this.releaseBlocked = true
      await lifecycle.guard.complete({ releaseSafe })
    }
  }

  public async preparePrintTest(request: PrintRoleTestRequest): Promise<
    { ok: true; test: PreparedPrintTest } | { ok: false; code: string }
  > {
    if (!this.settingsReady || process.platform !== 'win32') return rejectSettings('PRINT_SETTINGS_UNAVAILABLE')
    if (request.storeCode !== this.settingsStoreCode) return rejectSettings('PRINT_SETTINGS_STORE_MISMATCH')
    const generation = this.lifecycleGeneration
    const batch = this.controlPlane.current().batch
    const blocked = this.settingsBlockedCode()
    if (blocked) return rejectSettings(blocked)
    if (!batch || this.controlPlane.current().controlPlane?.mode !== 'V3_ACTIVE') return rejectSettings('PRINT_SETTINGS_AUTHORITY_REQUIRED')
    const config = await this.endpoints.readSettings()
    if (!config.ok) return config
    if (config.revision !== request.revision) return rejectSettings('ENDPOINT_CONFIG_REVISION_STALE')
    const endpoint = config.endpoints[request.role]
    if (!endpoint || ('kind' in endpoint ? 'USB' : 'TCP') !== request.transport) return rejectSettings('PRINT_TEST_TARGET_CHANGED')
    let target: Pick<PreparedPrintTest, 'display' | 'endpointKey' | 'tcpTarget'>
    if ('kind' in endpoint) {
      if (!this.usbFrontTest || request.role !== 'FRONT') return rejectSettings('USB_TEST_UNAVAILABLE')
      target = { display: `${endpoint.queueName} (${endpoint.portName})`, endpointKey: windowsUsbEndpointKey(endpoint), tcpTarget: null }
    } else {
      if (!this.tcpTest) return rejectSettings('TCP_TEST_UNAVAILABLE')
      const proof = await this.proveTcpTarget(endpoint)
      if (!proof) return rejectSettings('TCP_TEST_TARGET_UNVERIFIED')
      const endpointKey = `${endpoint.host}:${endpoint.port}`
      target = { display: endpointKey, endpointKey, tcpTarget: proof }
    }
    const test = {
      ...target, request, generation, ownerEpoch: batch.ownerEpoch, leaseId: batch.leaseId,
      expiresAt: performance.now() + 5 * 60_000,
    }
    const code = await this.confirmedTestError(test) ?? this.settingsBlockedCode()
    if (code) return rejectSettings(code)
    this.preparedPrintTests.add(test)
    return { ok: true, test }
  }

  private async confirmedTestError(test: PreparedPrintTest): Promise<string | null> {
    const config = await this.endpoints.readSettings()
    if (!config.ok) return config.code
    if (config.revision !== test.request.revision) return 'ENDPOINT_CONFIG_REVISION_STALE'
    if (!matchesConfirmedEndpoint(config.endpoints[test.request.role], test)) return 'PRINT_TEST_TARGET_CHANGED'
    if (performance.now() >= test.expiresAt) return 'PRINT_TEST_CONFIRMATION_EXPIRED'
    const snapshot = this.controlPlane.current()
    if (!this.running || test.generation !== this.lifecycleGeneration || snapshot.controlPlane?.mode !== 'V3_ACTIVE' ||
        snapshot.batch?.ownerEpoch !== test.ownerEpoch || snapshot.batch?.leaseId !== test.leaseId) return 'PRINT_SETTINGS_AUTHORITY_REQUIRED'
    return this.releaseBlocked ? 'LOCAL_EFFECT_AMBIGUITY' : null
  }

  private confirmedTestCheck(test: PreparedPrintTest, batch: ExecutionBatchProjection): ExecutionSafetyCheck {
    return async () => {
      const code = await this.confirmedTestError(test)
      if (code) return { ok: false, error: { code, message: 'Confirmed print target or authority changed.' } }
      return this.controlPlane.validateAdmittedExecution({
        batchId: batch.id, storeId: batch.storeId, deviceId: batch.ownerDeviceId,
        ownerEpoch: batch.ownerEpoch, leaseId: batch.leaseId, batchExpiresAt: batch.expiresAt,
      })
    }
  }

  private async runTcpTest(test: PreparedPrintTest): Promise<PrintSettingsReply> {
    if (!this.tcpTest || !test.tcpTarget) return rejectSettings('TCP_TEST_UNAVAILABLE')
    const batch = this.controlPlane.current().batch
    if (!batch) return rejectSettings('NO_OWNER_SCOPED_BATCH')
    const validate = this.confirmedTestCheck(test, batch)
    const lifecycle = this.controlPlane.beginExecutionLifecycle(batch)
    if (!lifecycle.ok) return rejectSettings(lifecycle.error.code)

    let releaseSafe = false
    try {
      const result = await this.tcpTest(test.request.role, test.tcpTarget, test.request.revision, validate)
      releaseSafe = releaseSafeExecutionResult(result)
      logger.info('v3-print-tcp.test-result', { role: test.request.role, status: result.status,
        code: result.status === 'REJECTED' ? result.error.code : undefined,
        reason: 'reason' in result ? result.reason : undefined })
      if (!releaseSafe) return rejectSettings('LOCAL_EFFECT_AMBIGUITY')
      return result.status === 'CROSSED' ? { ok: true, code: 'TCP_TEST_SENT' } : rejectSettings('TCP_TEST_FAILED_NOT_CROSSED')
    } catch {
      return rejectSettings('LOCAL_EFFECT_AMBIGUITY')
    } finally {
      if (!releaseSafe) this.releaseBlocked = true
      await lifecycle.guard.complete({ releaseSafe })
    }
  }

  public async printSettings(request: PrintSettingsRequest, prepared?: PreparedPrintTest,
    callerStillAuthorized: () => boolean = () => true): Promise<PrintSettingsReply> {
    if (!this.settingsReady || process.platform !== 'win32') return rejectSettings('PRINT_SETTINGS_UNAVAILABLE')
    if (!this.settingsStoreCode || request.storeCode !== this.settingsStoreCode) return rejectSettings('PRINT_SETTINGS_STORE_MISMATCH')
    // This mainline variant does not implement the native replacement flow.
    if (request.action === 'prepare-replacement') return rejectSettings('PRINT_SETTINGS_INPUT_INVALID')
    const mode = this.controlPlane.current().controlPlane?.mode
    if (request.action === 'read') {
      if (mode !== 'V3_ACTIVE') return { ok: true, state: {
        mode: mode === 'V2_ACTIVE' ? 'LEGACY' : 'BLOCKED', revision: 0, front: null, kitchen: null,
        usbSupported: false, blockedCode: mode === 'V2_ACTIVE' ? null : 'PRINT_SETTINGS_AUTHORITY_REQUIRED',
      } }
      const config = await this.endpoints.readSettings()
      if (!config.ok) return config
      const kitchen = settingsEndpoint(config.endpoints.KITCHEN)
      return { ok: true, state: { mode: 'V3', revision: config.revision,
        front: settingsEndpoint(config.endpoints.FRONT), kitchen: kitchen?.kind === 'TCP' ? kitchen : null,
        usbSupported: !!this.usbFrontTest, blockedCode: this.settingsBlockedCode(),
        ...(this.tcpTest && { roleTests: { tcpReady: this.roleReadiness } }),
      } }
    }
    if (mode !== 'V3_ACTIVE') return rejectSettings('PRINT_SETTINGS_AUTHORITY_REQUIRED')
    if (request.action === 'queues') {
      if (this.settingsPromise) return rejectSettings('PRINT_SETTINGS_BUSY')
      this.queueDiscoveryPromise ??= this.listUsbQueues().finally(() => { this.queueDiscoveryPromise = null })
      try { return { ok: true, queues: (await this.queueDiscoveryPromise).map(usbQueueChoice) } }
      catch { return rejectSettings('USB_QUEUE_DISCOVERY_FAILED') }
    }
    if (this.settingsPromise || (request.action !== 'save' &&
        (this.usbTestPromise || this.queueDiscoveryPromise || this.localExecutions || this.pumpPromise))) {
      return rejectSettings('PRINT_SETTINGS_BUSY')
    }
    const generation = this.lifecycleGeneration
    // Publish the reservation before draining. Existing work may finish, but
    // the next pump/local admission must not steal the configuration window.
    this.settingsPromise = Promise.resolve().then(async () => {
      if (!this.running || generation !== this.lifecycleGeneration) return rejectSettings('PRINT_SETTINGS_AUTHORITY_REQUIRED')
      if (request.action === 'save') {
        const drained = await this.drainForSettings()
        if (drained) return rejectSettings(drained)
      }
      if (!this.running || generation !== this.lifecycleGeneration) return rejectSettings('PRINT_SETTINGS_AUTHORITY_REQUIRED')
      if (!callerStillAuthorized()) return rejectSettings('PRINT_SETTINGS_ACCESS_DENIED')
      const blocked = this.settingsBlockedCode()
      if (blocked) return rejectSettings(blocked)
      return this.changePrintSettings(request, generation, prepared, callerStillAuthorized)
    })
    try { return await this.settingsPromise } finally { this.settingsPromise = null }
  }

  private async drainForSettings(): Promise<'PRINT_SETTINGS_BUSY' | 'PRINT_SETTINGS_AUTHORITY_REQUIRED' | null> {
    let localIdle: (() => void) | undefined
    const local = this.localExecutions ? new Promise<void>((resolve) => {
      localIdle = resolve
      this.localExecutionIdle.add(resolve)
    }) : Promise.resolve()
    let timer: ReturnType<typeof setTimeout> | undefined
    const cancelled = new Promise<'PRINT_SETTINGS_BUSY' | 'PRINT_SETTINGS_AUTHORITY_REQUIRED'>((resolve) => {
      timer = setTimeout(() => resolve('PRINT_SETTINGS_BUSY'), SETTINGS_DRAIN_TIMEOUT_MS)
      this.cancelSettingsDrain = () => resolve('PRINT_SETTINGS_AUTHORITY_REQUIRED')
    })
    try {
      return await Promise.race([
        Promise.allSettled([this.pumpPromise, this.usbTestPromise, this.queueDiscoveryPromise,
          this.roleReadinessPromise, local]).then(() => null),
        cancelled,
      ])
    } finally {
      clearTimeout(timer)
      this.cancelSettingsDrain = null
      if (localIdle) this.localExecutionIdle.delete(localIdle)
    }
    // Only draining is timed out. A started fsync/rename is never abandoned:
    // its real completion owns the reservation until printSettings's finally.
  }

  private settingsBlockedCode(): string | null {
    if (this.releaseBlocked) return 'LOCAL_EFFECT_AMBIGUITY'
    const pending = this.outbox.list()
    if (pending.some(({ outcome }) => outcome === 'CROSSING_UNKNOWN')) return 'LOCAL_EFFECT_AMBIGUITY'
    if (!this.controlPlane.validateExecution().ok) return 'PRINT_SETTINGS_AUTHORITY_REQUIRED'
    return pending.length ? 'PRINT_SETTINGS_PENDING_REPORTS' : null
  }

  private async changePrintSettings(
    request: Extract<PrintSettingsRequest, { action: 'save' | 'test' | 'test-role' }>, generation: number, prepared?: PreparedPrintTest,
    callerStillAuthorized: () => boolean = () => true,
  ): Promise<PrintSettingsReply> {
    const validate = () => {
      if (!this.running || generation !== this.lifecycleGeneration) throw new Error('PRINT_SETTINGS_AUTHORITY_REQUIRED')
      if (!callerStillAuthorized()) throw new Error('PRINT_SETTINGS_ACCESS_DENIED')
      const blocked = this.settingsBlockedCode()
      if (blocked) throw new Error(blocked)
    }
    try {
      const config = await this.endpoints.readSettings()
      if (!config.ok) return config
      if (config.revision !== request.revision) return rejectSettings('ENDPOINT_CONFIG_REVISION_STALE')
      if (request.action === 'test-role') {
        if (!prepared || prepared.request !== request || !this.preparedPrintTests.delete(prepared)) {
          return rejectSettings('PRINT_TEST_CONFIRMATION_REQUIRED')
        }
        const code = await this.confirmedTestError(prepared)
        if (code) return rejectSettings(code)
        validate()
        if (request.transport === 'TCP') return await this.runTcpTest(prepared)
        const test = readUsbFrontTestRequest([`--v3-usb-front-test=${Date.now()}:${randomUUID()}`])
        return await this.runUsbTest(test!, generation, prepared)
      }
      if (request.action === 'test') {
        validate()
        const test = readUsbFrontTestRequest([`--v3-usb-front-test=${Date.now()}:${randomUUID()}`])
        return await this.runUsbTest(test!, generation)
      }
      let endpoint: LocalEndpoint
      if (request.target.kind === 'USB') {
        const target = request.target
        const queues = await this.listUsbQueues().catch(() => null)
        if (!queues) return rejectSettings('USB_QUEUE_DISCOVERY_FAILED')
        const selected = queues.find((queue) => queue.queueName === target.queueName && queue.portName === target.portName &&
          usbQueueChoice(queue).key === target.key)
        if (!selected) return rejectSettings('USB_QUEUE_NOT_READY')
        endpoint = selected
      } else {
        endpoint = { host: request.target.host, port: request.target.port }
      }
      validate()
      await this.endpoints.provision({
        revision: config.revision + 1, endpoints: { ...config.endpoints, [request.role]: endpoint },
      }, { expectedRevision: config.revision, beforeCommit: validate })
      this.roleReadiness = NO_ROLES_READY
      this.roleReadinessRefreshAt = 0
      return { ok: true, code: 'SETTINGS_SAVED' }
    } catch (error) {
      const code = error instanceof Error ? error.message : ''
      return rejectSettings(SAFE_SETTINGS_ERRORS.has(code) ? code : 'PRINT_SETTINGS_CHANGE_FAILED')
    }
  }

  public async onlineRetailFrontEndpoint(): Promise<string | undefined> {
    const plane = this.controlPlane.current()
    if (!this.running || this.releaseBlocked || this.settingsPromise ||
      plane.controlPlane?.mode !== 'V3_ACTIVE' || plane.batch?.ownerDeviceId !== this.retailFront?.deviceId) return
    const endpoint = await this.proveRoleReadiness('FRONT', this.lifecycleGeneration)
    return endpoint?.endpointKey
  }

  public async retailFrontStatus(orderNo: string): Promise<string | undefined> {
    const printJobId = 'network:' + createHash('sha256').update(canonicalV3PrintEffectKey(orderNo, 'FRONT')).digest('hex')
    const known = await this.ledger.get(printJobId)
    if (!known.ok) return 'CROSSING_UNKNOWN'
    return known.value.found ? known.value.record.state : undefined
  }

  /** Only the Main checkout may call this, with a committed fact and a freshly
   * verified, dedicated permit. The shared ledger/mutex own the paper effect. */
  public async executeRetailFront(
    fact: CashFact, storeCode: string, readPermit: () => RetailFrontPermit | null,
    recordLocalHandoff: () => void,
  ): Promise<string> {
    const authority = this.retailFront
    const permit = readPermit()
    if (!authority || !permit || this.releaseBlocked || this.settingsPromise ||
      authority.storeId !== fact.storeId || authority.deviceId !== fact.deviceId ||
      permit.storeId !== fact.storeId || permit.deviceId !== fact.deviceId ||
      !/^m1-[a-f0-9-]{36}$/.test(fact.receiptNo)) return 'PENDING'

    const printJobId = 'network:' + createHash('sha256')
      .update(canonicalV3PrintEffectKey(fact.receiptNo, 'FRONT')).digest('hex')
    const request = {
      profile: 'network-v2', requestId: printJobId, role: 'FRONT', mode: 'FRONT_ONLY', rendererVersion: 1,
      order: { storeCode, storeName: storeCode, orderNo: fact.receiptNo, createdAt: fact.occurredAt,
        cashierName: fact.operatorId, paymentMethod: 'CASH', currencyCode: fact.currency,
        totalAmount: fact.totalMinor / 100, lang: 'zh',
        items: fact.lines.map(line => ({ name: line.name, spec: line.spec, qty: line.quantityHundredths / 100,
          price: line.unitPriceMinor / 100, lineAmount: line.lineTotalMinor / 100 })),
      },
    }
    const identity: SharedPrintIdentity = {
      printJobId, requestHash: createHash('sha256').update(JSON.stringify(request)).digest('hex'),
      rendererVersion: 'network-1', expiresAt: new Date(permit.notAfter).toISOString(),
    }
    const reportReference = retailFrontReportKey(permit.permitId, fact.receiptNo)
    this.localExecutions++
    try {
      const payload = await this.networkRenderer.render(request)
      const result = await authority.core.execute({
        identity, payload, endpointKey: permit.endpointKey,
        validateExecution: async () => {
          const current = readPermit()
          const endpoint = await this.endpoints.resolve('FRONT')
          if (!current || current.permitId !== permit.permitId || current.ownerEpoch !== permit.ownerEpoch ||
            this.releaseBlocked || this.settingsPromise || !endpoint.ok || endpoint.endpointKey !== permit.endpointKey) {
            return { ok: false, error: { code: 'M1_FRONT_FENCED', message: 'Retail FRONT permit unavailable' } }
          }
          return { ok: true, value: undefined }
        },
        onDurableBarrier: async record => {
          try {
            recordLocalHandoff()
            // The persisted reference is tagged as an M1 permit, never accepted
            // by the normal V3 batch reporting route.
            await this.outbox.enqueue({ batchId: reportReference, executionId: record.executionId, printJobId,
              ownerEpoch: permit.ownerEpoch, role: 'FRONT', source: 'LOCAL_DESKTOP',
              outcome: 'CROSSING_UNKNOWN', reportable: true })
            return { ok: true, value: undefined }
          } catch {
            return { ok: false, error: { code: 'M1_FRONT_HANDOFF_NOT_DURABLE', message: 'Local handoff could not be preserved' } }
          }
        },
      })
      if (result.status === 'CROSSED' || result.status === 'FAILED_NOT_CROSSED' || result.status === 'CROSSING_UNKNOWN') {
        if (result.status === 'CROSSING_UNKNOWN') this.releaseBlocked = true
        const entry = this.outbox.list().find(item => item.executionId === result.record.executionId)
        if (entry) {
          await this.outbox.enqueue({ batchId: reportReference, executionId: result.record.executionId, printJobId,
            ownerEpoch: permit.ownerEpoch, role: 'FRONT', source: 'LOCAL_DESKTOP',
            outcome: result.status, reportable: true })
        }
      }
      return result.status
    } finally {
      if (--this.localExecutions === 0) for (const idle of this.localExecutionIdle) idle()
    }
  }

  public async execute(input: { source: PrintIntentSource; orderNo?: string; identity: SharedPrintIdentity; role: PrinterRole; payload: Uint8Array }) {
    if (this.settingsPromise && this.controlPlane.current().controlPlane?.mode !== 'V2_ACTIVE') {
      if (input.source === 'LOCAL_DESKTOP') return this.holdLocal(input, 'PRINT_SETTINGS_BUSY')
      return { status: 'AUTHORITY_REJECTED' as const, mode: 'ADMISSION_CLOSED' as const, reason: 'PRINT_SETTINGS_BUSY' }
    }
    this.localExecutions++
    try { return await this.executeWithCurrentEndpoints(input) } finally {
      if (--this.localExecutions === 0) for (const idle of this.localExecutionIdle) idle()
    }
  }

  private async executeWithCurrentEndpoints(input: Parameters<V3PrintingRuntime['execute']>[0]) {
    const mode = this.controlPlane.current().controlPlane?.mode ?? 'BLOCKED_UNKNOWN'
    if (input.source === 'LOCAL_DESKTOP' && mode === 'V2_ACTIVE') return { status: 'V2_FALLBACK_REQUIRED' as const }
    const batch = this.controlPlane.current().batch
    if (input.source === 'LOCAL_DESKTOP' && (mode !== 'V3_ACTIVE' || !batch)) {
      return this.holdLocal(input, mode !== 'V3_ACTIVE' ? 'MODE_NOT_V3_ACTIVE' : 'NO_OWNER_SCOPED_BATCH')
    }
    if (!batch) return { status: 'AUTHORITY_REJECTED' as const, mode: 'ADMISSION_CLOSED' as const, reason: 'NO_OWNER_SCOPED_BATCH' }
    const readiness = await this.proveRoleReadiness(input.role, this.lifecycleGeneration)
    if (!readiness) {
      if (input.source === 'LOCAL_DESKTOP') return this.holdLocal(input, `ENDPOINT_${input.role}_UNAVAILABLE`)
      return { status: 'AUTHORITY_REJECTED' as const, mode: 'ADMISSION_CLOSED' as const, reason: `ENDPOINT_${input.role}_UNAVAILABLE` }
    }
    return this.executeAtReadyEndpoint(input, batch, readiness.endpointKey)
  }

  private async executeAtReadyEndpoint(
    input: { source: PrintIntentSource; orderNo?: string; identity: SharedPrintIdentity; role: PrinterRole; payload: Uint8Array },
    batch: ExecutionBatchProjection,
    endpointKey: string,
  ) {
    const lifecycle = this.controlPlane.beginExecutionLifecycle(batch)
    if (!lifecycle.ok) {
      if (input.source === 'LOCAL_DESKTOP' && lifecycle.error.durablyHoldLocal) return this.holdLocal(input, lifecycle.error.code)
      return { status: 'AUTHORITY_REJECTED' as const, mode: 'FENCED' as const, reason: lifecycle.error.code }
    }
    return this.executeAdmitted(input, batch, endpointKey, lifecycle.guard)
  }

  private async executeAdmitted(
    input: { source: PrintIntentSource; orderNo?: string; identity: SharedPrintIdentity; role: PrinterRole; payload: Uint8Array },
    batch: ExecutionBatchProjection,
    endpointKey: string,
    guard: V3ExecutionLifecycleGuard,
  ) {
    let releaseSafe = false
    try {
      const result = await this.coordinator.execute({
        mode: 'V3_ACTIVE', source: input.source, role: input.role,
        authority: admittedAuthority(batch),
        identity: input.identity, endpointKey, payload: input.payload,
      })
      releaseSafe = releaseSafeExecutionResult(result)
      return result.status === 'V2_FALLBACK_REQUIRED' || result.status === 'MODE_BLOCKED' || result.status === 'AUTHORITY_REJECTED' || result.status === 'REJECTED'
        ? result
        : { ...result, admission: 'DURABLY_ACCEPTED' as const }
    } finally {
      await guard.complete({ releaseSafe })
    }
  }

  private async holdLocal(input: { source: PrintIntentSource; orderNo?: string; identity: SharedPrintIdentity; role: PrinterRole; payload: Uint8Array }, reason = 'ADMISSION_CLOSED') {
    if (input.source === 'LOCAL_DESKTOP') {
      // This is a durable admission, not an execution retry. The original
      // print identity remains the only identity the cloud may later deliver.
      logger.info('v3-print-local-held', { printJobId: input.identity.printJobId, role: input.role, reason })
    }
    if (!this.cloud || !input.orderNo) return { status: 'REJECTED' as const, reason: 'V3_DURABLE_ADMISSION_UNAVAILABLE' }
    const status = await this.cloud.holdLocal({ orderNo: input.orderNo, printJobId: input.identity.printJobId, role: input.role,
      rendererVersion: input.identity.rendererVersion, expiresAt: input.identity.expiresAt, payload: input.payload })
    return status
      ? { status: 'HELD' as const, admission: 'DURABLY_ACCEPTED' as const, durability: status }
      : { status: 'REJECTED' as const, reason: 'V3_DURABLE_ADMISSION_REJECTED' }
  }

  public async readOperatorRecoveryProof(input: {
    orderNo: string
    originalJobId: string
    role: PrinterRole
  }): Promise<{ state: 'DEFINITELY_NOT_PRINTED'; recoveryProof: string } | { state: 'AMBIGUOUS' }> {
    const ambiguous = (reason: string) => {
      logger.info('v3-print-recovery-proof.checked', { originalJobId: input.originalJobId, role: input.role, reason })
      return { state: 'AMBIGUOUS' as const }
    }
    if (!this.running) return ambiguous('RUNTIME_STOPPED')
    if (!this.cloud) return ambiguous('CLOUD_UNAVAILABLE')
    if (this.pumpPromise) return ambiguous('PUMP_ACTIVE')
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(input.orderNo)) return ambiguous('ORDER_ID_INVALID')
    const canonicalKey = `cashier-network-v2:${input.orderNo}:${input.role}`
    const expectedJobId = `network:${createHash('sha256').update(canonicalKey).digest('hex')}`
    if (input.originalJobId !== expectedJobId) return ambiguous('CANONICAL_ID_MISMATCH')

    // Ledger absence is checked while no cloud pump is active. Once a V3 job is
    // durably reserved the server will not redeliver it, so an absent ledger here
    // proves that this runtime never admitted the transport effect.
    const local = await this.ledger.get(input.originalJobId)
    if (!local.ok) return ambiguous('LEDGER_READ_FAILED')
    if (local.value.found) return ambiguous('LEDGER_PRESENT')
    if (this.pumpPromise) return ambiguous('PUMP_STARTED_DURING_READ')
    const recoveryProof = await this.cloud.readOperatorRecoveryProof(input)
    if (!recoveryProof) return ambiguous('REMOTE_PROOF_UNAVAILABLE')
    logger.info('v3-print-recovery-proof.checked', { originalJobId: input.originalJobId, role: input.role, reason: 'FORMAL_PROOF_AVAILABLE' })
    return { state: 'DEFINITELY_NOT_PRINTED', recoveryProof }
  }

  public provisionEndpoints(input: { revision: number; endpoints: Partial<Record<PrinterRole, LocalEndpoint>> }): Promise<void> {
    return this.endpoints.provision(input)
  }

  public async close(): Promise<void> {
    this.settingsReady = false
    this.running = false
    this.started = false
    this.lifecycleGeneration += 1
    this.cancelSettingsDrain?.()
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    await this.usbTestPromise
    await this.settingsPromise
    await this.pumpPromise
    await this.claimEvidence?.drain()
    await this.roleReadinessPromise
    if (this.localExecutions) await new Promise<void>((resolve) => {
      this.localExecutionIdle.add(resolve)
    }).finally(() => { this.localExecutionIdle.clear() })
    this.networkRenderer.dispose()
    const closed = await this.ledger.close()
    if (!closed.ok) throw new Error(closed.error.code)
  }

  private startCloudPump(): void {
    if (!this.cloud) return
    void this.pump()
    this.timer = setInterval(() => { void this.pump() }, this.pollIntervalMs)
  }

  private async checkExpiredSelfRecoveryReadiness(generation: number): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (!this.running || generation !== this.lifecycleGeneration) return { ok: false, reason: 'RUNTIME_STOPPED' }
    if (this.releaseBlocked) return { ok: false, reason: 'LOCAL_EFFECT_AMBIGUITY' }
    return { ok: true }
  }

  private async refreshRoleReadiness(generation: number, force = false): Promise<void> {
    if (!this.running || generation !== this.lifecycleGeneration) return
    if (!force && Date.now() < this.roleReadinessRefreshAt) return
    if (this.roleReadinessPromise) return this.roleReadinessPromise
    this.roleReadiness = NO_ROLES_READY
    this.roleReadinessRefreshAt = Date.now() + this.roleReadinessIntervalMs
    this.roleReadinessPromise = (async () => {
      const configured = await this.endpoints.configuredForRecovery()
      if (!this.running || generation !== this.lifecycleGeneration || !configured.ok) return
      const ready = await this.endpointReadiness.check(configured.endpoints)
      if (!this.running || generation !== this.lifecycleGeneration || !ready.ok) return
      this.roleReadiness = Object.freeze({ ...ready.roles })
    })().finally(() => { this.roleReadinessPromise = null })
    await this.roleReadinessPromise
  }

  private async proveRoleReadiness(role: PrinterRole, generation: number): Promise<{ endpointKey: string } | null> {
    if (!this.running || generation !== this.lifecycleGeneration) return null
    const configured = await this.endpoints.configuredForRecovery()
    if (!this.running || generation !== this.lifecycleGeneration) return null
    if (!configured.ok) {
      logger.info('v3-print-readiness.rejected', { role, reason: configured.code })
      this.roleReadiness = Object.freeze({ ...this.roleReadiness, [role]: false })
      return null
    }
    const endpoint = configured.endpoints.find((candidate) => candidate.role === role)
    if (!endpoint) {
      logger.info('v3-print-readiness.rejected', { role, reason: 'ENDPOINT_MISSING' })
      this.roleReadiness = Object.freeze({ ...this.roleReadiness, [role]: false })
      return null
    }
    const ready = await this.endpointReadiness.check([endpoint])
    if (!this.running || generation !== this.lifecycleGeneration) return null
    const available = ready.ok && ready.roles[role]
    if (!available) logger.info('v3-print-readiness.rejected', { role, reason: ready.ok ? 'ENDPOINT_NOT_READY' : ready.code })
    this.roleReadiness = Object.freeze({ ...this.roleReadiness, [role]: available })
    return available ? { endpointKey: endpoint.endpointKey } : null
  }

  private async pump(): Promise<void> {
    if (!this.running || !this.cloud || this.pumpPromise || this.settingsPromise) return
    this.pumpPromise = (async () => {
      const generation = this.lifecycleGeneration
      await this.flushReports()
      await this.refreshRoleReadiness(generation)
      for (const role of PRINT_ROLES) {
        if (!this.running || !this.roleReadiness[role]) continue
        const readiness = await this.proveRoleReadiness(role, generation)
        if (!readiness) continue
        const batch = this.controlPlane.current().batch
        if (!batch || !this.controlPlane.validateExecution().ok) {
          logger.info('v3-print-pump.admission-closed', { role, generation,
            reason: !batch ? 'NO_OWNER_SCOPED_BATCH' : 'CONTROL_PLANE_FENCED' })
          return
        }
        // Reserve the existing lifecycle before receive can claim a job. Normal
        // renewal may then rotate the *next* batch, while this exact admitted
        // batch keeps all existing lineage/expiry/effect checks. Never re-receive
        // a claimed job or substitute a newer batch after an await.
        const lifecycle = this.controlPlane.beginExecutionLifecycle(batch)
        if (!lifecycle.ok) {
          logger.info('v3-print-pump.admission-closed', { role, batchId: batch.id, reason: lifecycle.error.code })
          continue
        }
        let handedToExecution = false
        let printJobId: string | undefined
        const attemptId = randomUUID()
        const observe = (fact: Omit<ClaimObservation, 'attemptId' | 'role' | 'printJobId'>) =>
          this.claimEvidence?.append(batch, { ...fact, attemptId, role, ...(printJobId ? { printJobId } : {}) })
        let stage = 'RECEIVE'
        try {
          // Persist a local correlation anchor before a request can reserve a remote claim.
          // An incomplete attempt NEVER proves absence of a remote claim or a local effect.
          await observe({ kind: 'RECEIVE_ATTEMPT' })
          if (!this.running || generation !== this.lifecycleGeneration ||
            !this.controlPlane.validateAdmittedExecution(admittedAuthority(batch)).ok) {
            await observe({ kind: 'NOT_HANDED_TO_EXECUTION', reason: 'ADMISSION_CHANGED_BEFORE_RECEIVE' })
            continue
          }
          const delivered = await this.cloud!.receive(batch, role)
          if (!delivered.ok) {
            await observe({ kind: 'RECEIVE_UNCONFIRMED', reason: 'RECEIVE_REJECTED' })
            logger.warn('v3-print-pump.receive-unconfirmed', { role, batchId: batch.id, reason: 'RECEIVE_REJECTED',
              code: delivered.error.code, claimState: 'UNCONFIRMED' })
            continue
          }
          if (!delivered.job) {
            await observe({ kind: 'RECEIVE_EMPTY' })
            await this.claimEvidence?.discardEmpty(batch, attemptId, role)
            logger.debug('v3-print-pump.receive-empty', { role, batchId: batch.id, reason: 'RECEIVE_NO_JOB' })
            continue
          }
          const job = delivered.job
          printJobId = job.printJobId
          await observe({ kind: 'CLAIM_IDENTIFIED' })
          logger.info('v3-print-pump.claimed', { printJobId, role, batchId: batch.id, generation })
          stage = 'RENDER'
          const payload = job.payloadKind === 'RAW_BYTES' ? job.payload : await this.networkRenderer.render(job.networkRequest)
          stage = 'PRE_EXECUTION'
          const validation = this.controlPlane.validateAdmittedExecution(admittedAuthority(batch))
          if (!this.running || generation !== this.lifecycleGeneration || !validation.ok) {
            await observe({ kind: 'NOT_HANDED_TO_EXECUTION',
              reason: !this.running || generation !== this.lifecycleGeneration ? 'RUNTIME_STOPPED' : this.claimedAuthorityRejection(batch) })
            logger.warn('v3-print-pump.claim-unexecuted', { printJobId, role, batchId: batch.id, stage,
              reason: !this.running || generation !== this.lifecycleGeneration ? 'RUNTIME_STOPPED' : this.claimedAuthorityRejection(batch),
              runtimeStatus: this.controlPlane.current().status, batchExpiresAt: batch.expiresAt })
            continue
          }
          stage = 'EXECUTION'
          // This is a handoff observation, not proof that the physical boundary was crossed.
          // A crash after this fact must be reconciled with the existing Ledger/Outbox.
          await observe({ kind: 'EXECUTION_HANDOFF' })
          // Evidence fsync is another await; stop/Fence can change while it is pending.
          if (!this.running || generation !== this.lifecycleGeneration ||
            !this.controlPlane.validateAdmittedExecution(admittedAuthority(batch)).ok) {
            await observe({ kind: 'NOT_HANDED_TO_EXECUTION',
              reason: !this.running || generation !== this.lifecycleGeneration ? 'RUNTIME_STOPPED' : this.claimedAuthorityRejection(batch) })
            continue
          }
          handedToExecution = true
          const result = await this.executeAdmitted({
            source: job.source, role: job.role,
            identity: { printJobId, requestHash: createHash('sha256').update(payload).digest('hex'),
              rendererVersion: job.rendererVersion, expiresAt: job.expiresAt },
            payload,
          }, batch, readiness.endpointKey, lifecycle.guard)
          const execution = 'execution' in result ? result.execution : result
          const record = 'record' in execution ? execution.record : undefined
          await observe({ kind: 'EXECUTION_RESULT', result: result.status,
            ...(record ? { executionId: record.executionId, ledgerState: record.state } : {}) })
          logger.info('v3-print-pump.execution-result', { printJobId, role, batchId: batch.id, status: result.status,
            ...('reason' in result ? { reason: result.reason } : {}),
            ...('error' in result ? { reason: result.error.code } : {}) })
          stage = 'REPORT'
          await this.flushReports()
        } catch {
          // Diagnostic failure cannot create a terminal, ACK, Ledger entry or recovery proof.
          try {
            await observe({ kind: handedToExecution ? 'EXECUTION_INTERRUPTED'
              : printJobId ? 'NOT_HANDED_TO_EXECUTION' : 'RECEIVE_UNCONFIRMED',
            reason: handedToExecution ? 'EXECUTION_RESULT_UNKNOWN' : `${stage}_FAILED` })
          } catch { logger.error('v3-print-claim-evidence.unavailable', { attemptId, role, batchId: batch.id, printJobId }) }
          logger.warn('v3-print-pump.claim-interrupted', { printJobId, role, batchId: batch.id, stage,
            reason: stage === 'EXECUTION' ? 'EXECUTION_RESULT_UNKNOWN' : `${stage}_FAILED`,
            ...(stage === 'RECEIVE' ? { claimState: 'UNCONFIRMED' } : {}),
            effectMayHaveStarted: handedToExecution })
        } finally {
          // Before executeAdmitted there is no local effect. Once transferred,
          // only its guarded result may decide whether release is safe.
          if (!handedToExecution) await lifecycle.guard.complete({ releaseSafe: true })
        }
      }
    })().catch(() => {
      logger.warn('v3-print-pump.failed', { reason: 'PUMP_OPERATION_FAILED' })
    }).finally(() => { this.pumpPromise = null })
    await this.pumpPromise
  }

  private claimedAuthorityRejection(batch: ExecutionBatchProjection): string {
    if (Date.parse(batch.expiresAt) <= Date.now()) return 'ADMITTED_BATCH_EXPIRED'
    const current = this.controlPlane.current().controlPlane
    if (!current) return 'CONTROL_PLANE_UNAVAILABLE'
    if (current.mode !== 'V3_ACTIVE') return 'MODE_NOT_V3_ACTIVE'
    if (current.ownerDeviceId !== batch.ownerDeviceId) return 'OWNER_CHANGED'
    if (current.ownerEpoch !== batch.ownerEpoch) return 'OWNER_EPOCH_CHANGED'
    if (current.leaseId !== batch.leaseId) return 'LEASE_CHANGED'
    return 'ADMITTED_AUTHORITY_REJECTED'
  }

  private async flushReports(): Promise<void> {
    if (!this.cloud) return
    for (const entry of this.outbox.listReportable()) {
      await this.outbox.recordAttempt(entry.executionId)
      if (await this.cloud.report(entry)) await this.outbox.acknowledge(entry.executionId, entry.factVersion)
    }
  }
}
