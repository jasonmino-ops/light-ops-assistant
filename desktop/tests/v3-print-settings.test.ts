import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IpcMainInvokeEvent } from 'electron'
import type { WindowManager } from '../src/main/windowManager'
import type { PrintSettingsRequest } from '../src/shared/v3PrintSettings'
import { IPC_CHANNELS } from '../src/shared/ipcChannels'
import { registerIpcHandlers, setV3PrintingRuntimeProvider } from '../src/main/ipcRouter'
import { V3PrintingRuntime } from '../src/main/printing/v3PrintingRuntime'
import { LocalEndpointAuthority } from '../src/main/printing/localEndpointAuthority'
import { windowsUsbEndpointKey } from '../src/main/printing/windowsUsbEndpoint'

const ipc = vi.hoisted(() => ({ on: vi.fn(), handle: vi.fn(), showMessageBox: vi.fn() }))
vi.mock('electron', () => ({ ipcMain: ipc, app: { getPath: () => '/test' }, safeStorage: {}, dialog: { showMessageBox: ipc.showMessageBox } }))
vi.mock('../src/main/config', () => ({
  getConfig: () => ({ baseUrl: 'https://test.invalid', lang: 'en' }),
  isAllowedNavigation: (url: string) => url.startsWith('https://test.invalid/'),
}))

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')!
afterEach(() => {
  vi.useRealTimers()
  Object.defineProperty(process, 'platform', originalPlatform)
  setV3PrintingRuntimeProvider(() => null)
  ipc.handle.mockClear()
  ipc.showMessageBox.mockReset()
})

const storeCode = 'STORE-A'
const usb = { kind: 'windows-usb' as const, queueName: 'Front USB', portName: 'USB002', deviceInstanceId: 'USB\\VID_1234&PID_5678\\EXAMPLE' }
const kitchen = { host: '192.168.1.22', port: 9100 }
const batch = { id: 'batch-a', ownerDeviceId: 'device-a', storeId: 'store-a', ownerEpoch: 2, leaseId: 'lease-a' }
const read = { action: 'read', storeCode } as const
const queues = { action: 'queues', storeCode } as const
const test = { action: 'test', storeCode, revision: 4 } as const

function harness(scope = storeCode) {
  Object.defineProperty(process, 'platform', { ...originalPlatform, value: 'win32' })
  const complete = vi.fn(async (): Promise<void> => undefined)
  const validateExecution = vi.fn(() => ({ ok: true }))
  const controlPlane = {
    current: vi.fn(() => ({ controlPlane: { mode: 'V3_ACTIVE' }, batch })),
    validateExecution,
    validateAdmittedExecution: vi.fn(() => ({ ok: true })),
    beginExecutionLifecycle: vi.fn(() => ({ ok: true, guard: { complete } })),
  }
  const endpoints = {
    readSettings: vi.fn(async () => ({ ok: true, revision: 4, endpoints: { FRONT: usb, KITCHEN: kitchen } })),
    resolve: vi.fn(async () => ({ ok: true, endpointKey: windowsUsbEndpointKey(usb) })),
    provision: vi.fn(async (_input, options) => options.beforeCommit()),
  }
  const outbox = { list: vi.fn((): { outcome: string }[] => []), listReportable: vi.fn(() => []) }
  const cloud = { receive: vi.fn(), report: vi.fn(), holdLocal: vi.fn() }
  const runTest = vi.fn(async (_request, _endpoint, validate) => {
    if (!(await validate()).ok) throw new Error('test authorization')
    return { status: 'CROSSED' }
  })
  const discover = vi.fn(async () => [usb])
  const prove = vi.fn(async (endpoint: typeof kitchen) => ({
    ...endpoint, localAddress: '192.168.1.10', network: 'route', mac: '02-12-34-56-78-aa',
  }))
  const runTcp = vi.fn(async (_role, _target, _revision, validate) => {
    expect(await validate()).toEqual({ ok: true })
    return { status: 'CROSSED' }
  })
  const runtime = new (V3PrintingRuntime as any)({}, {}, controlPlane, endpoints, outbox, cloud, 60_000,
    {}, false, undefined, undefined, runTest, scope, discover, runTcp, prove) as V3PrintingRuntime
  Object.assign(runtime, { running: true, settingsReady: true, lifecycleGeneration: 1 })
  return { runtime, controlPlane, endpoints, outbox, cloud, discover, runTest, complete, validateExecution, prove, runTcp }
}

describe('native device printing settings', () => {
  it('prepares a different bound target only on explicit request with a clean local outbox', async () => {
    const h = harness()
    const prepare = vi.fn(async () => ({ deviceId: 'device-a', confirmationId: 'receipt' }))
    Object.assign(h.cloud, { prepareReplacement: prepare })
    Object.assign(h.controlPlane, { isOtherPrintOwner: (other: string) => other !== 'device-a' })
    const request = { action: 'prepare-replacement', storeCode } as const
    expect((await h.runtime.printSettings(request)).ok).toBe(false)
    h.controlPlane.current.mockReturnValue({ status: 'FENCED', controlPlane: { mode: 'V3_ACTIVE', ownerDeviceId: 'old-device' } } as any)
    expect(await h.runtime.printSettings(read)).toMatchObject({ ok: true, state: { replacementAvailable: true } })
    expect(prepare).not.toHaveBeenCalled()
    h.outbox.list.mockReturnValueOnce([{ outcome: 'UNKNOWN' }])
    expect((await h.runtime.printSettings(request)).ok).toBe(false)
    expect(prepare).not.toHaveBeenCalled()
    expect(await h.runtime.printSettings(request)).toEqual({ ok: true, replacementTarget: { deviceId: 'device-a', confirmationId: 'receipt' } })
    expect(prepare).toHaveBeenCalledTimes(1)
    expect(h.cloud.receive).not.toHaveBeenCalled()
    expect(h.runTest).not.toHaveBeenCalled()
  })

  it('reads the current roles without provisioning, discovery, claims or execution', async () => {
    const h = harness()
    expect(await h.runtime.printSettings(read)).toMatchObject({
      ok: true, state: { mode: 'V3', revision: 4, front: { kind: 'USB', queueName: 'Front USB' }, kitchen },
    })
    expect(h.controlPlane.beginExecutionLifecycle).not.toHaveBeenCalled()
    expect(h.discover).not.toHaveBeenCalled()
    expect(h.endpoints.provision).not.toHaveBeenCalled()
    expect(h.cloud.receive).not.toHaveBeenCalled()
    expect(h.runTest).not.toHaveBeenCalled()
    expect(h.prove).not.toHaveBeenCalled()
    expect(await h.runtime.printSettings({ ...read, storeCode: 'OTHER' })).toEqual({
      ok: false, code: 'PRINT_SETTINGS_STORE_MISMATCH',
    })
    expect(h.endpoints.readSettings).toHaveBeenCalledTimes(1)
  })

  it('rechecks discovered device identity and preserves the other role at the next revision', async () => {
    const h = harness()
    const result = await h.runtime.printSettings(queues)
    if (!result.ok || !('queues' in result)) throw new Error('expected USB queue')
    expect(result.queues).toEqual([{ queueName: 'Front USB', portName: 'USB002', key: expect.stringMatching(/^[a-f0-9]{64}$/) }])
    const save: PrintSettingsRequest = {
      action: 'save', storeCode, revision: 4, role: 'FRONT', target: { kind: 'USB', ...result.queues[0]! },
    }
    expect(await h.runtime.printSettings({ ...save, revision: 3 })).toEqual({ ok: false, code: 'ENDPOINT_CONFIG_REVISION_STALE' })
    h.discover.mockResolvedValueOnce([{ ...usb, deviceInstanceId: usb.deviceInstanceId + '2' }])
    expect(await h.runtime.printSettings(save)).toEqual({ ok: false, code: 'USB_QUEUE_NOT_READY' })
    expect(h.endpoints.provision).not.toHaveBeenCalled()
    expect(await h.runtime.printSettings(save)).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
    expect(h.endpoints.provision).toHaveBeenCalledWith({ revision: 5, endpoints: { FRONT: usb, KITCHEN: kitchen } },
      { expectedRevision: 4, beforeCommit: expect.any(Function) })
  })

  it('blocks concurrent changes, a fence drift at commit, and unreported executions', async () => {
    const h = harness()
    const save = { action: 'save', storeCode, revision: 4, role: 'KITCHEN',
      target: { kind: 'TCP', host: '192.168.1.23', port: 9100 } } as const
    h.endpoints.provision.mockImplementationOnce(async (_input, options) => {
      expect(await h.runtime.printSettings(test)).toEqual({ ok: false, code: 'PRINT_SETTINGS_BUSY' })
      await (h.runtime as any).pump()
      h.validateExecution.mockReturnValueOnce({ ok: false })
      options.beforeCommit()
    })
    expect(await h.runtime.printSettings(save)).toEqual({ ok: false, code: 'PRINT_SETTINGS_AUTHORITY_REQUIRED' })
    expect(h.cloud.receive).not.toHaveBeenCalled()
    h.outbox.list.mockReturnValue([{ outcome: 'CROSSED' }])
    expect(await h.runtime.printSettings(save)).toEqual({ ok: false, code: 'PRINT_SETTINGS_PENDING_REPORTS' })
  })

  it('reuses the fenced diagnostic path and refuses to repeat UNKNOWN', async () => {
    const h = harness()
    h.runTest.mockResolvedValueOnce({ status: 'CROSSING_UNKNOWN' })
    expect(await h.runtime.printSettings(test)).toEqual({ ok: false, code: 'LOCAL_EFFECT_AMBIGUITY' })
    expect(h.controlPlane.beginExecutionLifecycle).toHaveBeenCalledWith(batch)
    expect(h.complete).toHaveBeenCalledWith({ releaseSafe: false })
    expect(await h.runtime.printSettings(test)).toEqual({ ok: false, code: 'LOCAL_EFFECT_AMBIGUITY' })
    expect(h.runTest).toHaveBeenCalledTimes(1)
    expect(h.cloud.receive).not.toHaveBeenCalled()
    expect(h.cloud.report).not.toHaveBeenCalled()
  })

  it('keeps V2 explicitly on the legacy source', async () => {
    const h = harness()
    h.controlPlane.current.mockReturnValue({ controlPlane: { mode: 'V2_ACTIVE' }, batch })
    expect(await h.runtime.printSettings(read)).toMatchObject({ ok: true, state: { mode: 'LEGACY', usbSupported: false } })
    expect(await h.runtime.printSettings(test)).toEqual({ ok: false, code: 'PRINT_SETTINGS_AUTHORITY_REQUIRED' })
    expect(h.endpoints.readSettings).not.toHaveBeenCalled()
  })
})

function deferred<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

const saveKitchen = { action: 'save', storeCode, revision: 4, role: 'KITCHEN',
  target: { kind: 'TCP', host: '10.20.30.40', port: 9100 } } as const

describe('shared product settings admission', () => {
  it('waits existing USB discovery and rejects new discovery while a save owns admission', async () => {
    const h = harness(), discovery = deferred<typeof usb[]>()
    h.discover.mockReturnValueOnce(discovery.promise)
    const finding = h.runtime.printSettings(queues)
    const save = h.runtime.printSettings(saveKitchen)
    expect(await h.runtime.printSettings(queues)).toEqual({ ok: false, code: 'PRINT_SETTINGS_BUSY' })
    expect(h.endpoints.provision).not.toHaveBeenCalled()
    discovery.resolve([usb])
    await finding
    expect(await save).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
    expect(h.discover).toHaveBeenCalledOnce()
  })

  it.each(['FRONT_TCP', 'FRONT_USB', 'KITCHEN_TCP'] as const)('serializes %s saves and preserves the other role', async (kind) => {
    const h = harness(), poll = deferred()
    Object.assign(h.runtime, { pumpPromise: poll.promise })
    const role = kind.startsWith('FRONT') ? 'FRONT' : 'KITCHEN'
    const target = kind === 'FRONT_USB' ? { kind: 'USB' as const, queueName: usb.queueName, portName: usb.portName,
      key: createHash('sha256').update(windowsUsbEndpointKey(usb)).digest('hex') } : saveKitchen.target
    const save = h.runtime.printSettings({ ...saveKitchen, role, target })
    expect(h.endpoints.provision).not.toHaveBeenCalled()
    poll.resolve()
    expect(await save).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
    expect(h.endpoints.provision).toHaveBeenCalledWith({ revision: 5, endpoints: role === 'FRONT'
      ? { FRONT: kind === 'FRONT_USB' ? usb : { host: target.kind === 'TCP' ? target.host : '', port: 9100 }, KITCHEN: kitchen }
      : { FRONT: usb, KITCHEN: { host: saveKitchen.target.host, port: 9100 } } },
    expect.objectContaining({ expectedRevision: 4, beforeCommit: expect.any(Function) }))
  })

  it('reserves before an empty pump drains, prevents new polls, and resumes polling after save', async () => {
    const h = harness()
    const receive = deferred<{ ok: true; job: null }>()
    h.cloud.receive.mockReturnValue(receive.promise)
    Object.assign(h.runtime, { roleReadiness: { FRONT: true, KITCHEN: false },
      roleReadinessRefreshAt: Date.now() + 60_000,
      proveRoleReadiness: vi.fn(async () => ({ endpointKey: '10.0.0.2:9100' })) })
    const pump = (h.runtime as any).pump()
    await vi.waitFor(() => expect(h.cloud.receive).toHaveBeenCalledOnce())
    const save = h.runtime.printSettings(saveKitchen)
    await (h.runtime as any).pump()
    expect(h.cloud.receive).toHaveBeenCalledOnce()
    expect(h.endpoints.provision).not.toHaveBeenCalled()
    receive.resolve({ ok: true, job: null })
    await pump
    expect(await save).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
    expect((h.runtime as any).settingsPromise).toBeNull()
    Object.assign(h.runtime, { roleReadiness: { FRONT: true, KITCHEN: false }, roleReadinessRefreshAt: Date.now() + 60_000 })
    h.cloud.receive.mockResolvedValue({ ok: true, job: null })
    await (h.runtime as any).pump()
    expect(h.cloud.receive).toHaveBeenCalledTimes(2)
  })

  it.each(['FRONT', 'KITCHEN'] as const)('waits for an already-started %s execution through lifecycle completion', async (role) => {
    const h = harness()
    const crossing = deferred<{ status: 'CROSSED' }>()
    const completion = deferred()
    const coordinator = { execute: vi.fn(() => crossing.promise) }
    h.complete.mockReturnValue(completion.promise)
    h.cloud.holdLocal.mockResolvedValue('DURABLY_HELD')
    Object.assign(h.runtime, { coordinator, proveRoleReadiness: vi.fn(async () => ({ endpointKey: '10.0.0.2:9100' })) })
    const input = { source: 'LOCAL_DESKTOP' as const, role, orderNo: 'SYNTHETIC-ORDER',
      identity: { printJobId: `synthetic-${role}`, requestHash: 'a'.repeat(64), rendererVersion: 'test', expiresAt: '2099-01-01T00:00:00Z' }, payload: new Uint8Array([1]) }
    const executing = h.runtime.execute(input)
    await vi.waitFor(() => expect(coordinator.execute).toHaveBeenCalledOnce())
    const save = h.runtime.printSettings(saveKitchen)
    const held = await h.runtime.execute({ ...input, identity: { ...input.identity, printJobId: 'next-job' } })
    expect(held).toMatchObject({ status: 'HELD' })
    expect(h.cloud.holdLocal).toHaveBeenCalledWith(expect.objectContaining({ printJobId: 'next-job', role }))
    crossing.resolve({ status: 'CROSSED' })
    await vi.waitFor(() => expect(h.complete).toHaveBeenCalledOnce())
    expect(h.endpoints.provision).not.toHaveBeenCalled()
    completion.resolve()
    await executing
    expect(await save).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
    expect(coordinator.execute).toHaveBeenCalledOnce()
  })

  it('rejects simultaneous saves without changing the first request or another merchant', async () => {
    const a = harness('SHOP-A'), b = harness('SHOP-B')
    const poll = deferred()
    Object.assign(a.runtime, { pumpPromise: poll.promise })
    const requestA = { ...saveKitchen, storeCode: 'SHOP-A' }
    const first = a.runtime.printSettings(requestA)
    expect(await a.runtime.printSettings({ ...requestA, role: 'FRONT' })).toEqual({ ok: false, code: 'PRINT_SETTINGS_BUSY' })
    expect(await b.runtime.printSettings(requestA)).toEqual({ ok: false, code: 'PRINT_SETTINGS_STORE_MISMATCH' })
    expect(await b.runtime.printSettings({ ...saveKitchen, storeCode: 'SHOP-B' })).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
    poll.resolve()
    expect(await first).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
    expect(a.endpoints.provision).toHaveBeenCalledOnce()
    expect(b.endpoints.provision).toHaveBeenCalledOnce()
    expect(await a.runtime.printSettings(requestA)).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
  })

  it.each(['owner', 'revision', 'caller'] as const)('rechecks %s after draining without writing stale configuration', async (changed) => {
    const h = harness(), poll = deferred()
    Object.assign(h.runtime, { pumpPromise: poll.promise })
    let authorized = true
    const save = h.runtime.printSettings(saveKitchen, undefined, () => authorized)
    if (changed === 'owner') h.validateExecution.mockReturnValue({ ok: false })
    if (changed === 'revision') h.endpoints.readSettings.mockResolvedValue({ ok: true, revision: 5, endpoints: { FRONT: usb, KITCHEN: kitchen } })
    if (changed === 'caller') authorized = false
    poll.resolve()
    expect(await save).toEqual({ ok: false, code: changed === 'owner' ? 'PRINT_SETTINGS_AUTHORITY_REQUIRED' :
      changed === 'revision' ? 'ENDPOINT_CONFIG_REVISION_STALE' : 'PRINT_SETTINGS_ACCESS_DENIED' })
    expect(h.endpoints.provision).not.toHaveBeenCalled()
    expect((h.runtime as any).settingsPromise).toBeNull()
  })

  it('times out waiting without interrupting an old operation or allowing a late save', async () => {
    vi.useFakeTimers()
    const h = harness(), poll = deferred()
    Object.assign(h.runtime, { pumpPromise: poll.promise })
    const save = h.runtime.printSettings(saveKitchen)
    await vi.advanceTimersByTimeAsync(30_001)
    expect(await save).toEqual({ ok: false, code: 'PRINT_SETTINGS_BUSY' })
    expect((h.runtime as any).settingsPromise).toBeNull()
    expect((h.runtime as any).pumpPromise).toBe(poll.promise)
    poll.resolve()
    await vi.advanceTimersByTimeAsync(1)
    expect(h.endpoints.provision).not.toHaveBeenCalled()
    Object.assign(h.runtime, { pumpPromise: null })
    expect(await h.runtime.printSettings(saveKitchen)).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
  })

  it('keeps a begun commit serialized until its actual completion, then releases after failure', async () => {
    vi.useFakeTimers()
    const h = harness(), disk = deferred()
    h.endpoints.provision.mockImplementationOnce(async (_input, options) => { options.beforeCommit(); await disk.promise; throw new Error('DISK') })
    const save = h.runtime.printSettings(saveKitchen)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.endpoints.provision).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(31_000)
    expect(await h.runtime.printSettings(saveKitchen)).toEqual({ ok: false, code: 'PRINT_SETTINGS_BUSY' })
    disk.resolve()
    expect(await save).toEqual({ ok: false, code: 'PRINT_SETTINGS_CHANGE_FAILED' })
    expect((h.runtime as any).settingsPromise).toBeNull()
    expect(await h.runtime.printSettings(saveKitchen)).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
  })

  it('cancels a queued save on stop, waits started local work, and starts a new instance without a stale reservation', async () => {
    const h = harness(), local = deferred()
    const closed = vi.fn(async () => ({ ok: true }))
    Object.assign(h.runtime, { ledger: { close: closed }, networkRenderer: { dispose: vi.fn() },
      executeWithCurrentEndpoints: vi.fn(() => local.promise) })
    const input = { source: 'LOCAL_DESKTOP' as const, role: 'FRONT' as const,
      identity: { printJobId: 'synthetic-stop', requestHash: 'a'.repeat(64), rendererVersion: 'test', expiresAt: '2099-01-01T00:00:00Z' }, payload: new Uint8Array([1]) }
    const execution = h.runtime.execute(input)
    const save = h.runtime.printSettings(saveKitchen)
    await Promise.resolve()
    const stopping = h.runtime.close()
    expect(await save).toEqual({ ok: false, code: 'PRINT_SETTINGS_AUTHORITY_REQUIRED' })
    expect(closed).not.toHaveBeenCalled()
    local.resolve()
    await execution
    await stopping
    expect(closed).toHaveBeenCalledOnce()
    expect(h.endpoints.provision).not.toHaveBeenCalled()
    expect(await harness().runtime.printSettings(saveKitchen)).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
  })

  it('rechecks sender authorization immediately before filesystem commit', async () => {
    const h = harness()
    let authorized = true
    h.endpoints.provision.mockImplementationOnce(async (_input, options) => { authorized = false; options.beforeCommit() })
    expect(await h.runtime.printSettings(saveKitchen, undefined, () => authorized)).toEqual({ ok: false, code: 'PRINT_SETTINGS_ACCESS_DENIED' })
    expect((h.runtime as any).settingsPromise).toBeNull()
  })
})

it('keeps successive settings revisions and encrypted documents isolated for two merchant/device bindings', async () => {
  const root = await mkdtemp(join(tmpdir(), 'eshop-settings-merchants-'))
  const protector = { isEncryptionAvailable: () => true, encryptString: (value: string) => Buffer.from(value),
    decryptString: (value: Buffer) => value.toString() }
  const a = harness('SHOP-A'), b = harness('SHOP-B')
  const endpointA = new LocalEndpointAuthority(join(root, 'A'), { storeId: 'store-A', deviceId: 'device-A' }, protector)
  const endpointB = new LocalEndpointAuthority(join(root, 'B'), { storeId: 'store-B', deviceId: 'device-B' }, protector)
  try {
    await endpointA.provision({ revision: 1, endpoints: { FRONT: usb, KITCHEN: kitchen } })
    await endpointB.provision({ revision: 1, endpoints: { FRONT: { host: '10.8.0.9', port: 9200 }, KITCHEN: kitchen } })
    Object.assign(a.runtime, { endpoints: endpointA })
    Object.assign(b.runtime, { endpoints: endpointB })
    const originalB = await readFile(join(root, 'B/v3-printing/endpoints.json'))
    for (const revision of [1, 2, 3]) {
      expect(await a.runtime.printSettings({ ...saveKitchen, storeCode: 'SHOP-A', revision })).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
      expect(await endpointA.readSettings()).toMatchObject({ revision: revision + 1,
        endpoints: { FRONT: usb, KITCHEN: { host: saveKitchen.target.host, port: saveKitchen.target.port } } })
      expect(await readFile(join(root, 'B/v3-printing/endpoints.json'))).toEqual(originalB)
    }
    expect(await a.runtime.printSettings({ ...saveKitchen, storeCode: 'SHOP-B', revision: 4 })).toEqual({ ok: false, code: 'PRINT_SETTINGS_STORE_MISMATCH' })
    expect(await b.runtime.printSettings({ ...saveKitchen, storeCode: 'SHOP-B', revision: 1 })).toEqual({ ok: true, code: 'SETTINGS_SAVED' })
    expect(await endpointB.readSettings()).toMatchObject({ revision: 2, endpoints: { FRONT: { host: '10.8.0.9', port: 9200 } } })
    expect(a.cloud.receive).not.toHaveBeenCalled()
    expect(b.cloud.receive).not.toHaveBeenCalled()
  } finally { await rm(root, { recursive: true, force: true }) }
})

describe('settings IPC', () => {
  it('accepts only the employee management main frame and exact payload', async () => {
    const h = harness()
    setV3PrintingRuntimeProvider(() => h.runtime)
    const getRole = vi.fn(() => 'employee')
    registerIpcHandlers({ getRole, getEmployeeWindow: () => ({
      isDestroyed: () => false, webContents: { id: 1 },
    }) } as unknown as WindowManager)
    const handler = ipc.handle.mock.calls.find(([channel]) => channel === IPC_CHANNELS.V3_PRINT_SETTINGS)![1]
    const invoke = (url: string, payload: unknown, subframe = false) => {
      const mainFrame = { url }
      return handler({ sender: { id: 1, mainFrame }, senderFrame: subframe ? { url } : mainFrame } as IpcMainInvokeEvent, payload)
    }
    const management = 'https://test.invalid/management'
    for (const url of ['https://other.invalid/management', 'https://test.invalid/cashier']) {
      expect(await invoke(url, read)).toEqual({ ok: false, code: 'PRINT_SETTINGS_ACCESS_DENIED' })
    }
    expect(await invoke(management, read, true)).toEqual({ ok: false, code: 'PRINT_SETTINGS_ACCESS_DENIED' })
    getRole.mockReturnValueOnce('customer')
    expect(await invoke(management, read)).toEqual({ ok: false, code: 'PRINT_SETTINGS_ACCESS_DENIED' })
    expect(await invoke(management, { ...test, payload: 'raw bytes' })).toEqual({ ok: false, code: 'PRINT_SETTINGS_INPUT_INVALID' })
    expect(await invoke(management, { action: 'save', storeCode, revision: 4, role: 'FRONT',
      target: { kind: 'TCP', host: '8.8.8.8', port: 9100 } })).toEqual({ ok: false, code: 'PRINT_SETTINGS_INPUT_INVALID' })
    expect(h.endpoints.readSettings).not.toHaveBeenCalled()
    expect(await invoke(management, read)).toMatchObject({ ok: true, state: { mode: 'V3' } })
    expect(ipc.showMessageBox).not.toHaveBeenCalled()
    expect(await invoke(management, { ...test, storeCode: 'OTHER' })).toEqual({ ok: false, code: 'PRINT_SETTINGS_STORE_MISMATCH' })
    expect(ipc.showMessageBox).not.toHaveBeenCalled()
    ipc.showMessageBox.mockResolvedValueOnce({ response: 0 })
    expect(await invoke(management, test)).toEqual({ ok: false, code: 'PRINT_SETTINGS_CANCELLED' })
    expect(h.runTest).not.toHaveBeenCalled()
    ipc.showMessageBox.mockResolvedValueOnce({ response: 1 })
    expect(await invoke(management, test)).toEqual({ ok: true, code: 'USB_TEST_SPOOLED' })
    expect(ipc.showMessageBox).toHaveBeenCalledWith(expect.any(Object), expect.objectContaining({ defaultId: 0, cancelId: 0 }))
    expect(h.runTest).toHaveBeenCalledTimes(1)
    expect(ipc.showMessageBox).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      detail: expect.stringContaining('FRONT · USB · Front USB (USB002)'),
    }))
  })

  it.each(['FRONT', 'KITCHEN'] as const)('confirms the exact saved TCP %s target and uses the existing execution lifecycle', async (role) => {
    const h = harness()
    const front = { host: '192.168.1.15', port: 9200 }
    h.endpoints.readSettings.mockResolvedValue({ ok: true, revision: 4, endpoints: { FRONT: front, KITCHEN: kitchen } } as never)
    const selected = role === 'FRONT' ? front : kitchen
    setV3PrintingRuntimeProvider(() => h.runtime)
    registerIpcHandlers({ getRole: () => 'employee', getEmployeeWindow: () => ({
      isDestroyed: () => false, webContents: { id: 1 },
    }) } as unknown as WindowManager)
    const handler = ipc.handle.mock.calls.find(([channel]) => channel === IPC_CHANNELS.V3_PRINT_SETTINGS)![1]
    const mainFrame = { url: 'https://test.invalid/management' }
    const event = { sender: { id: 1, mainFrame }, senderFrame: mainFrame } as IpcMainInvokeEvent
    const input = { action: 'test-role', storeCode, revision: 4, role, transport: 'TCP' } as const
    for (const invalid of [{ ...input, host: selected.host }, { ...input, role: 'KITCHEN', transport: 'USB' }]) {
      expect(await handler(event, invalid)).toEqual({ ok: false, code: 'PRINT_SETTINGS_INPUT_INVALID' })
    }
    expect(await h.runtime.printSettings(input)).toEqual({ ok: false, code: 'PRINT_TEST_CONFIRMATION_REQUIRED' })
    ipc.showMessageBox.mockResolvedValueOnce({ response: 0 })
    expect(await handler(event, input)).toEqual({ ok: false, code: 'PRINT_SETTINGS_CANCELLED' })
    expect(h.controlPlane.beginExecutionLifecycle).not.toHaveBeenCalled()
    expect(h.runTcp).not.toHaveBeenCalled()
    ipc.showMessageBox.mockResolvedValueOnce({ response: 1 })
    h.controlPlane.validateAdmittedExecution.mockImplementation(() => {
      expect(h.controlPlane.beginExecutionLifecycle).toHaveBeenCalledWith(batch)
      return { ok: true }
    })
    expect(await handler(event, input)).toEqual({ ok: true, code: 'TCP_TEST_SENT' })
    expect(ipc.showMessageBox).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({
      defaultId: 0, cancelId: 0, detail: expect.stringContaining(`${role} · TCP · ${selected.host}:${selected.port}`),
    }))
    expect(h.runTcp).toHaveBeenCalledWith(role, expect.objectContaining(selected), 4, expect.any(Function))
    expect(h.complete).toHaveBeenCalledWith({ releaseSafe: true })
    expect(h.runTest).not.toHaveBeenCalled()
    expect(h.endpoints.provision).not.toHaveBeenCalled()
    expect(h.cloud.receive).not.toHaveBeenCalled()
    expect(h.cloud.report).not.toHaveBeenCalled()
  })

  it('rejects a changed TCP revision or endpoint and blocks both roles after UNKNOWN', async () => {
    const h = harness()
    const request = { action: 'test-role', storeCode, revision: 4, role: 'KITCHEN', transport: 'TCP' } as const
    const prepared = await h.runtime.preparePrintTest(request)
    if (!prepared.ok) throw Error(prepared.code)
    h.endpoints.readSettings.mockResolvedValue({ ok: true, revision: 5, endpoints: { FRONT: usb, KITCHEN: kitchen } })
    expect(await h.runtime.printSettings(request, prepared.test)).toEqual({ ok: false, code: 'ENDPOINT_CONFIG_REVISION_STALE' })
    h.endpoints.readSettings.mockResolvedValue({ ok: true, revision: 4, endpoints: { FRONT: usb, KITCHEN: { ...kitchen, port: 9101 } } })
    expect(await h.runtime.printSettings(request, prepared.test)).toEqual({ ok: false, code: 'PRINT_TEST_TARGET_CHANGED' })
    expect(h.runTcp).not.toHaveBeenCalled()
    h.endpoints.readSettings.mockResolvedValue({ ok: true, revision: 4, endpoints: { FRONT: usb, KITCHEN: kitchen } })
    const next = await h.runtime.preparePrintTest(request)
    if (!next.ok) throw Error(next.code)
    h.runTcp.mockResolvedValueOnce({ status: 'CROSSING_UNKNOWN' })
    expect(await h.runtime.printSettings(request, next.test)).toEqual({ ok: false, code: 'LOCAL_EFFECT_AMBIGUITY' })
    expect(h.complete).toHaveBeenCalledWith({ releaseSafe: false })
    expect(await h.runtime.printSettings(test)).toEqual({ ok: false, code: 'LOCAL_EFFECT_AMBIGUITY' })
    expect(await h.runtime.preparePrintTest(request)).toEqual({ ok: false, code: 'LOCAL_EFFECT_AMBIGUITY' })
    expect(h.runTcp).toHaveBeenCalledOnce()
  })

  it('rejects an expired confirmation, changed lease and cross-transport request before execution', async () => {
    const h = harness()
    const request = { action: 'test-role', storeCode, revision: 4, role: 'KITCHEN', transport: 'TCP' } as const
    const old = vi.spyOn(performance, 'now').mockReturnValue(1000)
    try {
      const prepared = await h.runtime.preparePrintTest(request)
      if (!prepared.ok) throw Error(prepared.code)
      old.mockReturnValue(301000)
      expect(await h.runtime.printSettings(request, prepared.test)).toEqual({ ok: false, code: 'PRINT_TEST_CONFIRMATION_EXPIRED' })
    } finally {
      old.mockRestore()
    }
    const next = await h.runtime.preparePrintTest(request)
    if (!next.ok) throw Error(next.code)
    h.controlPlane.current.mockReturnValue({ controlPlane: { mode: 'V3_ACTIVE' }, batch: { ...batch, leaseId: 'rotated' } })
    expect(await h.runtime.printSettings(request, next.test)).toEqual({ ok: false, code: 'PRINT_SETTINGS_AUTHORITY_REQUIRED' })
    expect(await h.runtime.preparePrintTest({ ...request, role: 'FRONT' })).toEqual({ ok: false, code: 'PRINT_TEST_TARGET_CHANGED' })
    expect(h.runTcp).not.toHaveBeenCalled()
    expect(h.controlPlane.beginExecutionLifecycle).not.toHaveBeenCalled()
  })
})

it('leaves the encrypted revision untouched on stale, wrong-binding, and fenced commits', async () => {
  const root = await mkdtemp(join(tmpdir(), 'eshop-v3-settings-test-'))
  const protector = {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value),
    decryptString: (value: Buffer) => value.toString(),
  }
  const bound = new LocalEndpointAuthority(root, { deviceId: 'A', storeId: 'store-A' }, protector)
  const wrong = new LocalEndpointAuthority(root, { deviceId: 'B', storeId: 'store-A' }, protector)
  const change = { revision: 3, endpoints: { FRONT: usb, KITCHEN: kitchen } }
  try {
    expect(await bound.readSettings()).toEqual({ ok: true, revision: 0, endpoints: {} })
    await bound.provision({ revision: 2, endpoints: { KITCHEN: kitchen } })
    const file = join(root, 'v3-printing', 'endpoints.json')
    const original = await readFile(file)
    await expect(wrong.provision(change, { expectedRevision: 0, beforeCommit() {} })).rejects.toThrow('ENDPOINT_IDENTITY_MISMATCH')
    await expect(bound.provision(change, { expectedRevision: 1, beforeCommit() {} })).rejects.toThrow('ENDPOINT_CONFIG_REVISION_STALE')
    await expect(bound.provision(change, { expectedRevision: 2, beforeCommit() { throw new Error('FENCED') } })).rejects.toThrow('FENCED')
    expect(await readFile(file)).toEqual(original)
    await bound.provision(change, { expectedRevision: 2, beforeCommit() {} })
    expect(await bound.readSettings()).toEqual({ ok: true, ...change })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
