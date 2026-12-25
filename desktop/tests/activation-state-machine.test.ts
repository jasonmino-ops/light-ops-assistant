import { describe, expect, it, vi } from 'vitest'
import { ActivationRuntime } from '../src/main/activation/activationRuntime'
import { isPublicStateSecretFree } from '../src/main/activation/activationTypes'
import type {
  ActivationCredentialV1,
  ActivationMetadataV1,
  CloudActivateResult,
  CloudVerifyResult,
  PublicDeviceIdentity,
  PublicSubscriptionState,
} from '../src/main/activation/activationTypes'

const device: PublicDeviceIdentity = {
  deviceId: 'device-001',
  tenantId: 'tenant-001',
  storeId: 'store-001',
  storeCode: 'ST169E7000',
  status: 'ACTIVE',
  tokenExpiresAt: '2027-01-01T00:00:00.000Z',
  credentialVersion: 1,
}

const subscription: PublicSubscriptionState = {
  accessState: 'ACTIVE',
  status: 'ACTIVE',
  warning: null,
}

function credential(value = 'test-device-token-value-000000000000'): ActivationCredentialV1 {
  return { schemaVersion: 1, deviceToken: value }
}

function makeRuntime(options: {
  restartForStorage?: () => void
  protectOfflineGrant?: boolean
  storedCredential?: ActivationCredentialV1 | null
  verifyResult?: CloudVerifyResult
  activateResult?: CloudActivateResult
  encryptionAvailable?: boolean
  startAuthorizedRuntime?: (context: { device: PublicDeviceIdentity; subscription: PublicSubscriptionState }) => Promise<void>
} = {}) {
  let storedCredential = options.storedCredential
  const store = {
    checkEnrollmentStorage: vi.fn(async (): Promise<'ready' | 'restart'> => 'ready'),
    prepareCredentialWrite: vi.fn(async () => ({ installationId: 'fixture', predecessor: 'new' })),
    commitVerifiedPending: vi.fn(async () => undefined),
    ensureInstallation: vi.fn(async () => ({
      schemaVersion: 1 as const,
      installationId: '11111111-1111-4111-8111-111111111111',
      createdAt: '2026-01-01T00:00:00.000Z',
    })),
    readMetadata: vi.fn(async (): Promise<ActivationMetadataV1 | null> => ({
      schemaVersion: 1,
      storeCodeHint: 'STALE-CONFIG',
    })),
    isEncryptionAvailable: vi.fn(() => options.encryptionAvailable ?? true),
    readCredential: vi.fn(async () => storedCredential
      ? { ok: true as const, credential: storedCredential }
      : { ok: false as const, reason: 'missing' as const }),
    writeCredential: vi.fn(async (next: ActivationCredentialV1) => {
      storedCredential = next
      return { ok: true as const }
    }),
    setOfflineBlocked: vi.fn(async (_blocked: boolean) => undefined),
    updateVerifiedMetadata: vi.fn(async () => undefined),
    auditReset: vi.fn(async () => {}),
    resetLocalActivation: vi.fn(async () => {
      storedCredential = null
    }),
  }
  const api = {
    verify: vi.fn(async () => options.verifyResult ?? { ok: true as const, device, subscription }),
    activate: vi.fn(async () => options.activateResult ?? {
      ok: true as const,
      deviceToken: 'test-device-token-value-111111111111',
      tokenExpiresAt: device.tokenExpiresAt,
      device,
      subscription,
    }),
  }
  const startAuthorizedRuntime = vi.fn(options.startAuthorizedRuntime ?? (async () => undefined))
  const runtime = new ActivationRuntime({
    credentialStore: store as never,
    protectOfflineGrant: options.protectOfflineGrant,
    restartForStorage: options.restartForStorage,
    apiClient: api as never,
    startAuthorizedRuntime,
    initialStoreCodeHint: 'STALE-CONFIG',
  })
  return { runtime, store, api, startAuthorizedRuntime }
}

describe('activation runtime state machine', () => {
  it('withholds PIN and remote activation while Windows storage needs a fresh main process', async () => {
    const restart = vi.fn()
    const { runtime, store, api } = makeRuntime({ restartForStorage: restart })
    store.checkEnrollmentStorage.mockResolvedValue('restart')
    await runtime.initialize()
    expect(runtime.getPublicState()).toMatchObject({ kind: 'SAFE_STORAGE_UNAVAILABLE', canActivate: false, canResetLocal: false })
    await runtime.activate({ storeCode: 'QA', pin: '123456' })
    expect(api.activate).not.toHaveBeenCalled()
    expect(restart).toHaveBeenCalledTimes(1)
    store.checkEnrollmentStorage.mockResolvedValue('ready')
    expect(await runtime.retryVerification()).toMatchObject({ kind: 'UNACTIVATED', canActivate: true })
  })

  it.each([
    ['INVALID_PIN', { canActivate: true }],
    ['PIN_LOCKED', { canActivate: false, retryAfterSeconds: 90 }],
    ['PIN_EXPIRED', { canActivate: true }],
    ['PIN_ALREADY_USED', { canActivate: true }],
  ] as const)('shows the %s screen instead of a redaction failure', async (errorCode, expected) => {
    const { runtime } = makeRuntime({ activateResult:
      { ok: false, kind: 'HTTP', status: 401, errorCode, retryAfterSeconds: 90 } })
    await runtime.initialize()
    const result = await runtime.activate({ storeCode: 'STORE-A', pin: '123456' })
    expect(result).toMatchObject({ kind: errorCode, errorCode, ...expected })
    expect(result.errorCode).not.toBe('PUBLIC_STATE_REDACTION_FAILED')
  })

  it('still refuses a public state that carries a secret field or a bearer value', () => {
    const base = { kind: 'UNACTIVATED' as const, isBusy: false, canActivate: true, canRetryVerify: false, canResetLocal: false, canQuit: true }
    expect(isPublicStateSecretFree({ ...base, kind: 'PIN_LOCKED', errorCode: 'PIN_LOCKED', device })).toBe(true)
    expect(isPublicStateSecretFree({ ...base, deviceToken: 'x' } as never)).toBe(false)
    expect(isPublicStateSecretFree({ ...base, device: { ...device, pin: '123456' } } as never)).toBe(false)
    expect(isPublicStateSecretFree({ ...base, subscription: { ...subscription, warning: 'Bearer abc.def' } })).toBe(false)
    expect(isPublicStateSecretFree({ ...base, message: 'Authorization: Bearer abc' } as never)).toBe(false)
  })

  it('shows activation state when no credential exists', async () => {
    const { runtime, startAuthorizedRuntime } = makeRuntime({ storedCredential: null })
    await runtime.initialize()
    expect(runtime.getPublicState()).toMatchObject({ kind: 'UNACTIVATED', canActivate: true })
    expect(startAuthorizedRuntime).not.toHaveBeenCalled()
  })

  it('restores a valid credential with the verified device store context', async () => {
    const { runtime, api, startAuthorizedRuntime } = makeRuntime({ storedCredential: credential() })
    await runtime.initialize()
    await runtime.retryVerification()
    expect(api.verify).toHaveBeenCalledTimes(2)
    expect(startAuthorizedRuntime).toHaveBeenCalledTimes(1)
    expect(startAuthorizedRuntime).toHaveBeenCalledWith({ device, subscription })
    expect(runtime.getPublicState()).toMatchObject({
      kind: 'AUTHORIZED_RUNNING',
      storeCodeHint: 'ST169E7000',
    })
  })

  it('restores missing metadata only from the verified device after a split write', async () => {
    const { runtime, store, api, startAuthorizedRuntime } = makeRuntime({ storedCredential: credential() })
    store.readMetadata.mockResolvedValue(null)
    api.verify.mockResolvedValueOnce({ ok: false, kind: 'NETWORK', errorCode: 'NETWORK_ERROR' })
    await expect(runtime.initialize()).resolves.toMatchObject({ kind: 'NETWORK_ERROR', canResetLocal: false })
    expect(store.updateVerifiedMetadata).not.toHaveBeenCalled()
    expect(startAuthorizedRuntime).not.toHaveBeenCalled()
    await expect(runtime.retryVerification()).resolves.toMatchObject({ kind: 'AUTHORIZED_RUNNING' })
    expect(store.updateVerifiedMetadata).toHaveBeenCalledTimes(1)
    expect(store.updateVerifiedMetadata).toHaveBeenCalledWith(device)
    expect(api.activate).not.toHaveBeenCalled()
    expect(store.writeCredential).not.toHaveBeenCalled()
  })

  it('honors revocation when the credential has no companion metadata', async () => {
    const { runtime, store, startAuthorizedRuntime } = makeRuntime({ storedCredential: credential(),
      verifyResult: { ok: false, kind: 'HTTP', status: 403, errorCode: 'DESKTOP_DEVICE_REVOKED' } })
    store.readMetadata.mockResolvedValue(null)
    await expect(runtime.initialize()).resolves.toMatchObject({ kind: 'DEVICE_REVOKED' })
    expect(store.updateVerifiedMetadata).not.toHaveBeenCalled()
    expect(startAuthorizedRuntime).not.toHaveBeenCalled()
  })

  it('keeps token local and enters blocked state when subscription is blocked', async () => {
    const { runtime, startAuthorizedRuntime } = makeRuntime({
      storedCredential: credential(),
      verifyResult: {
        ok: false,
        kind: 'HTTP',
        status: 403,
        errorCode: 'SUBSCRIPTION_BLOCKED',
        subscription: { accessState: 'BLOCKED', status: 'EXPIRED', warning: null },
      },
    })
    await runtime.initialize()
    expect(runtime.getPublicState()).toMatchObject({ kind: 'SUBSCRIPTION_BLOCKED', canRetryVerify: true })
    expect(startAuthorizedRuntime).not.toHaveBeenCalled()
  })

  it('returns revoked credentials to reactivation flow', async () => {
    const { runtime, startAuthorizedRuntime } = makeRuntime({
      storedCredential: credential(),
      verifyResult: {
        ok: false,
        kind: 'HTTP',
        status: 403,
        errorCode: 'DESKTOP_DEVICE_REVOKED',
      },
    })
    await runtime.initialize()
    expect(runtime.getPublicState()).toMatchObject({
      kind: 'DEVICE_REVOKED',
      canActivate: true,
      reactivationReason: 'DESKTOP_DEVICE_REVOKED',
    })
    expect(startAuthorizedRuntime).not.toHaveBeenCalled()
  })

  it('stores activation token before verify and does not start on verify network failure', async () => {
    const { runtime, store, startAuthorizedRuntime } = makeRuntime({
      storedCredential: null,
      verifyResult: { ok: false, kind: 'NETWORK', errorCode: 'NETWORK_ERROR' },
    })
    await runtime.initialize()
    const result = await runtime.activate({ storeCode: 'store-a', pin: '123456' })
    expect(store.writeCredential).toHaveBeenCalledTimes(1)
    expect(result.kind).toBe('NETWORK_ERROR')
    expect(result.canRetryVerify).toBe(true)
    expect(startAuthorizedRuntime).not.toHaveBeenCalled()
  })

  it('does not call cloud activate when safeStorage is unavailable', async () => {
    const { runtime, api } = makeRuntime({ encryptionAvailable: false })
    await runtime.initialize()
    await runtime.activate({ storeCode: 'STORE-A', pin: '123456' })
    expect(runtime.getPublicState()).toMatchObject({ kind: 'SAFE_STORAGE_UNAVAILABLE' })
    expect(api.activate).not.toHaveBeenCalled()
  })

  it('serializes repeated activation clicks through one in-flight operation', async () => {
    const { runtime, api, startAuthorizedRuntime } = makeRuntime({ storedCredential: null })
    await runtime.initialize()
    await Promise.all([
      runtime.activate({ storeCode: 'STORE-A', pin: '123456' }),
      runtime.activate({ storeCode: 'STORE-A', pin: '123456' }),
    ])
    expect(api.activate).toHaveBeenCalledTimes(1)
    expect(startAuthorizedRuntime).toHaveBeenCalledTimes(1)
  })

  it('starts first Activation with the verified device store context', async () => {
    const { runtime, startAuthorizedRuntime } = makeRuntime({ storedCredential: null })
    await runtime.initialize()
    await runtime.activate({ storeCode: 'st169e7000', pin: '123456' })
    expect(startAuthorizedRuntime).toHaveBeenCalledTimes(1)
    expect(startAuthorizedRuntime).toHaveBeenCalledWith({ device, subscription })
    expect(runtime.getPublicState()).toMatchObject({
      kind: 'AUTHORIZED_RUNNING',
      storeCodeHint: 'ST169E7000',
    })
  })

  it('audits consent before a permitted reset, and preserves state when cancelled', async () => {
    const { runtime, store } = makeRuntime({ storedCredential: credential(), verifyResult:
      { ok: false, kind: 'HTTP', status: 403, errorCode: 'DESKTOP_DEVICE_REVOKED' } })
    await runtime.initialize()
    await runtime.resetLocalActivation(async () => false)
    expect(store.resetLocalActivation).not.toHaveBeenCalled()
    await runtime.resetLocalActivation(async () => true)
    expect(store.resetLocalActivation).toHaveBeenCalledTimes(1)
    expect(store.auditReset.mock.calls.map(args => (args as unknown[])[1]))
      .toEqual(['requested', 'cancelled', 'requested', 'confirmed', 'completed'])
    expect(runtime.getPublicState().kind).toBe('UNACTIVATED')
  })

  it('preserves credentials and retries after a temporarily unreadable metadata file', async () => {
    const { runtime, store, api } = makeRuntime({storedCredential: credential()})
    store.readMetadata.mockRejectedValueOnce(Object.assign(new Error('unavailable'), {code: 'EACCES'}))
    await expect(runtime.initialize()).resolves.toMatchObject({kind: 'LOCAL_STORAGE_UNAVAILABLE', canResetLocal: false})
    const confirm = vi.fn(async () => true)
    await runtime.resetLocalActivation(confirm)
    expect(confirm).not.toHaveBeenCalled()
    expect(store.resetLocalActivation).not.toHaveBeenCalled()
    expect(api.verify).not.toHaveBeenCalled()
    await expect(runtime.retryVerification()).resolves.toMatchObject({kind: 'AUTHORIZED_RUNNING'})
  })

  it('requires a durable confirmation record before removing either local file', async () => {
    const { runtime, store } = makeRuntime({ storedCredential: credential(), verifyResult:
      { ok: false, kind: 'HTTP', status: 401, errorCode: 'DESKTOP_DEVICE_REVOKED' } })
    await runtime.initialize()
    store.auditReset.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('audit unavailable'))
    await expect(runtime.resetLocalActivation(async () => true)).rejects.toThrow('audit unavailable')
    expect(store.resetLocalActivation).not.toHaveBeenCalled()
    expect(runtime.getPublicState().kind).toBe('DEVICE_REVOKED')
  })

  it('returns a retryable state when saving newly issued credentials encounters a filesystem error', async () => {
    const { runtime, store, startAuthorizedRuntime } = makeRuntime({ storedCredential: null })
    await runtime.initialize()
    store.writeCredential.mockRejectedValueOnce(Object.assign(new Error('sharing conflict'), {code: 'EBUSY'}))
    await expect(runtime.activate({storeCode: 'STORE-A', pin: '123456'}))
      .resolves.toMatchObject({kind: 'LOCAL_STORAGE_UNAVAILABLE', canResetLocal: false, canRetryVerify: true})
    expect(startAuthorizedRuntime).not.toHaveBeenCalled()
  })

  it('requires a writable reserved slot before the activation call', async () => {
    const { runtime, store, api } = makeRuntime({ storedCredential: null })
    await runtime.initialize()
    store.prepareCredentialWrite.mockRejectedValueOnce(new Error('storage unavailable'))
    await expect(runtime.activate({ storeCode: 'STORE-A', pin: '123456' })).resolves.toMatchObject({
      kind: 'LOCAL_STORAGE_UNAVAILABLE', canResetLocal: false,
    })
    expect(api.activate).not.toHaveBeenCalled()
  })

  it('only promotes a recovered candidate after the server verifies it', async () => {
    const { runtime, store, api, startAuthorizedRuntime } = makeRuntime({ storedCredential: credential() })
    const pending = { installationId: 'fixture', predecessor: 'new', contents: 'fixture-digest' }
    store.readCredential.mockResolvedValue({ ok: true, credential: credential(), pending } as Awaited<ReturnType<typeof store.readCredential>>)
    api.verify.mockResolvedValueOnce({ ok: false, kind: 'HTTP', status: 403, errorCode: 'DESKTOP_DEVICE_REVOKED' })
    await expect(runtime.initialize()).resolves.toMatchObject({ kind: 'DEVICE_REVOKED' })
    expect(store.commitVerifiedPending).not.toHaveBeenCalled()
    expect(startAuthorizedRuntime).not.toHaveBeenCalled()
    await expect(runtime.retryVerification()).resolves.toMatchObject({ kind: 'AUTHORIZED_RUNNING' })
    expect(store.commitVerifiedPending).toHaveBeenCalledWith(pending)
    expect(api.activate).not.toHaveBeenCalled()
  })

  it('records a confirmed refusal before exposing it and preserves offline grants through timeouts', async () => {
    const { runtime, store, api, startAuthorizedRuntime } = makeRuntime({ storedCredential: credential() })
    api.verify.mockResolvedValueOnce({ ok: false, kind: 'TIMEOUT', errorCode: 'TIMEOUT' })
    expect((await runtime.initialize()).kind).toBe('NETWORK_ERROR')
    expect(store.setOfflineBlocked).not.toHaveBeenCalled()
    api.verify.mockResolvedValueOnce({ ok: false, kind: 'HTTP', status: 401, errorCode: 'DESKTOP_DEVICE_REVOKED' })
    expect((await runtime.retryVerification()).kind).toBe('DEVICE_REVOKED')
    expect(store.setOfflineBlocked).toHaveBeenCalledOnce()
    expect(startAuthorizedRuntime).not.toHaveBeenCalled()
  })

  it('shows the refusal and its PIN form when offline cash is off and the refusal could not be remembered', async () => {
    const { runtime, store } = makeRuntime({ storedCredential: credential(), verifyResult:
      { ok: false, kind: 'HTTP', status: 401, errorCode: 'DESKTOP_DEVICE_REVOKED' } })
    store.setOfflineBlocked.mockRejectedValue(new Error('helper blocked'))
    expect(await runtime.initialize()).toMatchObject({ kind: 'DEVICE_REVOKED', canActivate: true, canResetLocal: true })
  })

  it.each([
    ['refusal', true, { ok: false, kind: 'HTTP', status: 401, errorCode: 'DESKTOP_DEVICE_REVOKED' }],
    ['release after a timeout', undefined, { ok: false, kind: 'TIMEOUT', errorCode: 'TIMEOUT' }],
  ] as const)('stops with offline cash on when the %s could not be written', async (_name, offlineBlocked, verifyResult) => {
    const { runtime, store } = makeRuntime({ storedCredential: credential(), protectOfflineGrant: true, verifyResult })
    store.readMetadata.mockResolvedValue({ schemaVersion: 1, offlineBlocked })
    if (!offlineBlocked) store.setOfflineBlocked.mockResolvedValueOnce(undefined)
    store.setOfflineBlocked.mockRejectedValueOnce(new Error('read-only fixture'))
    expect((await runtime.initialize()).kind).toBe('LOCAL_STORAGE_UNAVAILABLE')
  })

  it('offers the confirmed reset for a lost key only after a retry, then accepts a new PIN', async () => {
    const { runtime, store, api, startAuthorizedRuntime } = makeRuntime({ storedCredential: credential() })
    const lost = { ok: false as const, reason: 'decrypt-failed' as const }
    store.readCredential.mockResolvedValueOnce(lost as never).mockResolvedValueOnce(lost as never)
    expect(await runtime.initialize()).toMatchObject({ kind: 'SAFE_STORAGE_UNAVAILABLE', canRetryVerify: true, canResetLocal: false })
    const confirm = vi.fn(async () => true)
    await runtime.resetLocalActivation(confirm)
    expect(confirm).not.toHaveBeenCalled()
    expect(await runtime.retryVerification()).toMatchObject({ kind: 'SAFE_STORAGE_UNAVAILABLE', canActivate: false, canResetLocal: true })
    expect(store.resetLocalActivation).not.toHaveBeenCalled()
    expect(await runtime.resetLocalActivation(confirm)).toMatchObject({ kind: 'UNACTIVATED', canActivate: true })
    expect(store.auditReset.mock.calls.map(args => (args as unknown[])[1])).toEqual(['requested', 'denied', 'requested', 'confirmed', 'completed'])
    await runtime.activate({ storeCode: 'STORE-A', pin: '123456' })
    expect(api.activate).toHaveBeenCalledOnce()
    expect(startAuthorizedRuntime).toHaveBeenCalledOnce()
  })

  it('never offers the reset while Windows secure storage itself is unavailable', async () => {
    const { runtime } = makeRuntime({ storedCredential: credential(), encryptionAvailable: false })
    await runtime.initialize()
    expect(await runtime.retryVerification()).toMatchObject({ kind: 'SAFE_STORAGE_UNAVAILABLE', canResetLocal: false })
  })

  it('fences before a credentialed request and stops if refusal could not be remembered', async () => {
    const { runtime, store, api } = makeRuntime({ storedCredential: credential(), protectOfflineGrant: true })
    store.setOfflineBlocked.mockRejectedValueOnce(new Error('read-only fixture'))
    expect((await runtime.retryVerification()).kind).toBe('LOCAL_STORAGE_UNAVAILABLE')
    expect(api.verify).not.toHaveBeenCalled()
    api.verify.mockResolvedValueOnce({ ok: false, kind: 'HTTP', status: 403, errorCode: 'AUTH_RESPONSE_UNREADABLE' })
    await runtime.retryVerification()
    expect(store.setOfflineBlocked.mock.calls).toEqual([[true], [true]])
    expect(store.setOfflineBlocked.mock.invocationCallOrder.at(-1)).toBeLessThan(api.verify.mock.invocationCallOrder[0])
    expect(store.updateVerifiedMetadata).not.toHaveBeenCalled()
  })

  it('releases only the current online attempt after a transport failure', async () => {
    const { runtime, store, api } = makeRuntime({ storedCredential: credential(), protectOfflineGrant: true })
    api.verify.mockResolvedValue({ ok: false, kind: 'TIMEOUT', errorCode: 'TIMEOUT' })
    expect((await runtime.initialize()).kind).toBe('NETWORK_ERROR')
    expect(store.setOfflineBlocked.mock.calls).toEqual([[true], [false]])
    store.setOfflineBlocked.mockClear()
    store.readMetadata.mockResolvedValue({ schemaVersion: 1, offlineBlocked: true })
    expect((await runtime.retryVerification()).kind).toBe('NETWORK_ERROR')
    expect(store.setOfflineBlocked).not.toHaveBeenCalled()
  })

  it('keeps shutdown terminal when a pending verification returns an error', async () => {
    const { runtime, api, startAuthorizedRuntime } = makeRuntime({ storedCredential: credential() })
    api.verify.mockImplementationOnce(async () => {
      runtime.markQuitting()
      return { ok: false, kind: 'NETWORK', errorCode: 'NETWORK_ERROR' }
    })
    await expect(runtime.initialize()).resolves.toMatchObject({ kind: 'QUITTING' })
    expect(startAuthorizedRuntime).not.toHaveBeenCalled()
  })

  it('allows verification retry after an authorized runtime startup failure', async () => {
    let attempts = 0
    const { runtime, startAuthorizedRuntime } = makeRuntime({
      storedCredential: credential(),
      startAuthorizedRuntime: async () => {
        attempts += 1
        if (attempts === 1) throw new Error('employee window failed')
      },
    })

    await runtime.initialize()
    expect(runtime.getPublicState()).toMatchObject({
      kind: 'SERVER_ERROR',
      errorCode: 'AUTHORIZED_RUNTIME_START_FAILED',
    })
    await runtime.retryVerification()
    expect(startAuthorizedRuntime).toHaveBeenCalledTimes(2)
    expect(runtime.getPublicState()).toMatchObject({ kind: 'AUTHORIZED_RUNNING' })
  })
})
