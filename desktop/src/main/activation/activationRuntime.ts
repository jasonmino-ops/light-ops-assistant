import { randomUUID } from 'node:crypto'
import type { ActivationApiClient } from './activationApiClient'
import type { CredentialStore } from './credentialStore'
import { logger } from '../logger'
import type {
  ActivationInput,
  ActivationMetadataV1,
  ActivationPublicState,
  AuthorizedDesktopContext,
  CloudApiFailure,
  PublicDeviceIdentity,
  PublicReactivationReason,
  PublicSubscriptionState,
} from './activationTypes'
import { ACTIVATION_PUBLIC_INITIAL_STATE, isPublicStateSecretFree } from './activationTypes'

type Listener = (state: ActivationPublicState) => void

export type AuthorizedRuntimeStartupStage =
  | 'hardware'
  | 'ipc'
  | 'employee-window'
  | 'customer-window'
  | 'display-watch'
  | 'v3-runtime'
  | 'tray'

type AuthorizedRuntimeStartupStatus = 'BEGIN' | 'PASS' | 'FAILED'

export type AuthorizedRuntimeStartupDiagnostic = {
  correlationId: string
  stage: AuthorizedRuntimeStartupStage
  status: AuthorizedRuntimeStartupStatus
  reused?: boolean
  failedStage?: AuthorizedRuntimeStartupStage
  exceptionType?: string
  errorMessage?: string
  stack?: string
}

const DIAGNOSTIC_SECRET_PATTERNS = [
  /bearer\s+[^\s,;]+/gi,
  /(?:device[-_ ]?token|authorization|token|pin|secret|password|cookie|khqr)\s*[:=]\s*["']?[^,\s"']+/gi,
  /\b(?:pin|password|secret|token)\s+[^\s,;]+/gi,
]

export function redactAuthorizedRuntimeDiagnosticText(value: unknown): string {
  const raw = value instanceof Error ? value.message : String(value ?? 'unknown error')
  return DIAGNOSTIC_SECRET_PATTERNS.reduce((text, pattern) => text.replace(pattern, '[redacted]'), raw)
    .replace(/[\r\n]+/g, ' ')
    .slice(0, 1000)
}

function diagnosticStack(error: unknown): string | undefined {
  if (!(error instanceof Error) || !error.stack) return undefined
  return DIAGNOSTIC_SECRET_PATTERNS.reduce((text, pattern) => text.replace(pattern, '[redacted]'), error.stack)
    .slice(0, 4000)
}

function diagnosticExceptionType(error: unknown): string {
  if (error instanceof Error && error.name) return error.name
  return Object.prototype.toString.call(error).slice(8, -1) || 'UnknownError'
}

export function createAuthorizedRuntimeStartupDiagnostics() {
  return (diagnostic: AuthorizedRuntimeStartupDiagnostic) => {
    const level = diagnostic.status === 'FAILED' ? 'error' : 'info'
    logger[level]('authorized-runtime.startup', diagnostic)
  }
}

/**
 * Executes each Authorized Runtime startup stage at most once after success.
 * A failed stage may be retried, while completed stages are explicitly reused.
 * This is deliberately independent of resource ownership: operations decide
 * whether a resource is still present and can be reused.
 */
export class AuthorizedRuntimeStartupStageRunner {
  private readonly completed = new Set<AuthorizedRuntimeStartupStage>()
  private readonly inFlight = new Map<AuthorizedRuntimeStartupStage, Promise<void>>()

  constructor(private readonly report: (diagnostic: AuthorizedRuntimeStartupDiagnostic) => void) {}

  async run(
    stage: AuthorizedRuntimeStartupStage,
    correlationId: string,
    operation: () => void | Promise<void>,
  ): Promise<void> {
    if (this.completed.has(stage)) {
      this.emit({ correlationId, stage, status: 'BEGIN', reused: true })
      this.emit({ correlationId, stage, status: 'PASS', reused: true })
      return
    }
    const existing = this.inFlight.get(stage)
    if (existing) return existing

    const promise = (async () => {
      this.emit({ correlationId, stage, status: 'BEGIN' })
      try {
        await operation()
        this.completed.add(stage)
        this.emit({ correlationId, stage, status: 'PASS' })
      } catch (error) {
        this.emit({
          correlationId,
          stage,
          status: 'FAILED',
          failedStage: stage,
          exceptionType: diagnosticExceptionType(error),
          errorMessage: redactAuthorizedRuntimeDiagnosticText(error),
          stack: diagnosticStack(error),
        })
        throw error
      }
    })()
    this.inFlight.set(stage, promise)
    try {
      await promise
    } finally {
      this.inFlight.delete(stage)
    }
  }

  private emit(diagnostic: AuthorizedRuntimeStartupDiagnostic) {
    try {
      this.report(diagnostic)
    } catch {
      // Diagnostics must not change startup decisions.
    }
  }
}

export type ActivationRuntimeOptions = {
  credentialStore: CredentialStore
  apiClient: ActivationApiClient
  startAuthorizedRuntime: (context: AuthorizedDesktopContext) => Promise<void>
  initialStoreCodeHint?: string
  startupId?: string
  restartForStorage?: () => void
  protectOfflineGrant?: boolean
}

function normalizeStoreCode(value: string): string {
  return value.trim().toUpperCase()
}

function normalizePin(value: string): string {
  return value.trim()
}

function state(
  kind: ActivationPublicState['kind'],
  extra: Partial<ActivationPublicState> = {},
): ActivationPublicState {
  const isBusy = kind === 'BOOTING' || kind === 'ACTIVATING' || kind === 'VERIFYING' || kind === 'AUTHORIZED_STARTING'
  const next: ActivationPublicState = {
    kind,
    isBusy,
    canActivate: ['UNACTIVATED', 'INVALID_PIN', 'PIN_EXPIRED', 'PIN_ALREADY_USED', 'STORE_NOT_FOUND', 'REACTIVATION_REQUIRED', 'DEVICE_REVOKED', 'TOKEN_EXPIRED'].includes(kind),
    canRetryVerify: kind === 'LOCAL_STORAGE_UNAVAILABLE' || kind === 'SAFE_STORAGE_UNAVAILABLE' || kind === 'NETWORK_ERROR' || kind === 'SERVER_ERROR' || kind === 'SUBSCRIPTION_BLOCKED' || kind === 'TENANT_INACTIVE' || kind === 'STORE_INACTIVE',
    canResetLocal: ['CREDENTIAL_CORRUPTED', 'INSTALLATION_BOUND_TO_OTHER_STORE', 'REACTIVATION_REQUIRED', 'DEVICE_REVOKED', 'TOKEN_EXPIRED'].includes(kind),
    canQuit: true,
    ...extra,
  }
  if (!isPublicStateSecretFree(next)) {
    return {
      kind: 'SERVER_ERROR',
      isBusy: false,
      canActivate: false,
      canRetryVerify: false,
      canResetLocal: false,
      canQuit: true,
      errorCode: 'PUBLIC_STATE_REDACTION_FAILED',
    }
  }
  return next
}

function reactivationReason(errorCode: string): PublicReactivationReason | null {
  if (
    errorCode === 'DESKTOP_DEVICE_REVOKED' ||
    errorCode === 'DESKTOP_TOKEN_EXPIRED' ||
    errorCode === 'DESKTOP_DEVICE_UNAUTHORIZED'
  ) {
    return errorCode
  }
  return null
}

function activationFailureToState(failure: CloudApiFailure, storeCodeHint?: string): ActivationPublicState {
  if (failure.kind === 'NETWORK' || failure.kind === 'TIMEOUT') {
    return state('NETWORK_ERROR', { errorCode: failure.errorCode, storeCodeHint, canRetryVerify: false })
  }
  switch (failure.errorCode) {
    case 'INVALID_PIN':
      return state('INVALID_PIN', { errorCode: failure.errorCode, storeCodeHint })
    case 'PIN_LOCKED':
      return state('PIN_LOCKED', {
        errorCode: failure.errorCode,
        retryAfterSeconds: failure.retryAfterSeconds,
        storeCodeHint,
        canActivate: false,
      })
    case 'PIN_EXPIRED':
      return state('PIN_EXPIRED', { errorCode: failure.errorCode, storeCodeHint })
    case 'PIN_ALREADY_USED':
      return state('PIN_ALREADY_USED', { errorCode: failure.errorCode, storeCodeHint })
    case 'STORE_NOT_FOUND':
      return state('STORE_NOT_FOUND', { errorCode: failure.errorCode, storeCodeHint })
    case 'TENANT_INACTIVE':
      return state('TENANT_INACTIVE', { errorCode: failure.errorCode, storeCodeHint })
    case 'STORE_INACTIVE':
      return state('STORE_INACTIVE', { errorCode: failure.errorCode, storeCodeHint })
    case 'SUBSCRIPTION_BLOCKED':
      return state('SUBSCRIPTION_BLOCKED', {
        errorCode: failure.errorCode,
        subscription: failure.subscription,
        storeCodeHint,
      })
    case 'INSTALLATION_BOUND_TO_OTHER_STORE':
      return state('INSTALLATION_BOUND_TO_OTHER_STORE', { errorCode: failure.errorCode, storeCodeHint })
    default:
      return state('SERVER_ERROR', { errorCode: failure.errorCode, storeCodeHint })
  }
}

function verifyFailureToState(failure: CloudApiFailure, storeCodeHint?: string): ActivationPublicState {
  if (failure.kind === 'NETWORK' || failure.kind === 'TIMEOUT') {
    return state('NETWORK_ERROR', { errorCode: failure.errorCode, storeCodeHint, canRetryVerify: true })
  }
  const reason = reactivationReason(failure.errorCode)
  if (reason) {
    return state(reason === 'DESKTOP_TOKEN_EXPIRED' ? 'TOKEN_EXPIRED' : reason === 'DESKTOP_DEVICE_REVOKED' ? 'DEVICE_REVOKED' : 'REACTIVATION_REQUIRED', {
      errorCode: failure.errorCode,
      reactivationReason: reason,
      storeCodeHint,
    })
  }
  switch (failure.errorCode) {
    case 'TENANT_INACTIVE':
      return state('TENANT_INACTIVE', { errorCode: failure.errorCode, storeCodeHint })
    case 'STORE_INACTIVE':
      return state('STORE_INACTIVE', { errorCode: failure.errorCode, storeCodeHint })
    case 'SUBSCRIPTION_BLOCKED':
      return state('SUBSCRIPTION_BLOCKED', {
        errorCode: failure.errorCode,
        subscription: failure.subscription,
        storeCodeHint,
      })
    default:
      return state('SERVER_ERROR', { errorCode: failure.errorCode, storeCodeHint, canRetryVerify: true })
  }
}

export class ActivationRuntime {
  private currentState: ActivationPublicState
  private readonly listeners = new Set<Listener>()
  private installationId: string | null = null
  private operation: Promise<ActivationPublicState> | null = null
  private startPromise: Promise<void> | null = null
  private authorizedContext: AuthorizedDesktopContext | null = null
  private quitting = false

  constructor(private readonly options: ActivationRuntimeOptions) {
    this.currentState = {
      ...ACTIVATION_PUBLIC_INITIAL_STATE,
      storeCodeHint: options.initialStoreCodeHint || undefined,
    }
  }

  onStateChanged(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getPublicState(): ActivationPublicState {
    return { ...this.currentState }
  }

  isAuthorized(): boolean {
    return this.currentState.kind === 'AUTHORIZED_RUNNING' || this.currentState.kind === 'AUTHORIZED_STARTING'
  }

  markQuitting() {
    this.quitting = true
    this.setState(state('QUITTING'))
  }

  private runExclusive(action: () => Promise<ActivationPublicState>): Promise<ActivationPublicState> {
    if (this.operation) return this.operation
    this.operation = Promise.resolve().then(action).finally(() => { this.operation = null })
    return this.operation
  }

  initialize(): Promise<ActivationPublicState> {
    return this.runExclusive(() => this.restore('BOOTING'))
  }

  retryVerification(): Promise<ActivationPublicState> {
    return this.runExclusive(() => this.restore('VERIFYING'))
  }

  private localStorageUnavailable(stage: string, error?: unknown) {
    const code = (error as NodeJS.ErrnoException | undefined)?.code
    const reason = ['EACCES', 'EPERM', 'EBUSY', 'EIO', 'ENOSPC', 'EROFS'].includes(code ?? '') ? code : 'UNAVAILABLE'
    logger.warn('activation.local-storage-unavailable', { startupId: this.options.startupId, stage, reason })

    this.setState(state('LOCAL_STORAGE_UNAVAILABLE', {
      storeCodeHint: this.currentState.storeCodeHint,
      errorCode: 'LOCAL_ACTIVATION_IO',
    }))
    return this.getPublicState()
  }

  private async prepareEnrollment(installationId: string, storeCodeHint?: string) {
    if (await this.options.credentialStore.checkEnrollmentStorage(installationId) === 'restart') {
      this.setState(state('SAFE_STORAGE_UNAVAILABLE', { storeCodeHint, errorCode: 'STORAGE_RESTART_REQUIRED' }))
      if (!this.quitting) this.options.restartForStorage?.()
    } else {
      this.setState(state('UNACTIVATED', { storeCodeHint }))
    }
  }

  private async restore(stage: 'BOOTING' | 'VERIFYING') {
    if (this.quitting) return this.getPublicState()
    const store = this.options.credentialStore
    this.setState(state(stage, { storeCodeHint: this.currentState.storeCodeHint }))
    let stageName = 'installation'
    try {
      this.installationId = (await store.ensureInstallation()).installationId
      stageName = 'metadata'
      const metadata = await store.readMetadata()
      const storeCodeHint = metadata?.storeCodeHint ?? this.currentState.storeCodeHint
      if (!store.isEncryptionAvailable()) {
        this.setState(state('SAFE_STORAGE_UNAVAILABLE', { storeCodeHint, errorCode: 'SAFE_STORAGE_UNAVAILABLE' }))
        return this.getPublicState()
      }
      stageName = 'credential'
      const result = await store.readCredential(this.installationId)
      if (!result.ok) {
        const reason = result.reason
        if (reason === 'safe-storage-unavailable' || reason === 'decrypt-failed') {
          this.setState(state('SAFE_STORAGE_UNAVAILABLE', {
            storeCodeHint,
            errorCode: reason,
            // Once the key that wrote it is lost, the confirmed reset is the only way back to a working cashier.
            // It costs a new PIN, so it is offered only after the user has retried.
            canResetLocal: reason === 'decrypt-failed' && stage === 'VERIFYING',
          }))
        } else if (reason === 'missing') {
          stageName = 'prepare-first-enrollment'
          await this.prepareEnrollment(this.installationId, storeCodeHint)
        } else {
          this.setState(state('CREDENTIAL_CORRUPTED', { storeCodeHint, errorCode: reason }))
        }
        return this.getPublicState()
      }
      // A committed credential can outlive its companion metadata after an interrupted write.
      // Only successful server verification may supply replacement device metadata.
      return this.verifyCredential(result.credential.deviceToken, storeCodeHint, result.pending)
    } catch (error) {
      return this.localStorageUnavailable(stageName, error)
    }
  }

  activate(input: ActivationInput): Promise<ActivationPublicState> {
    return this.runExclusive(() => this.currentState.canActivate
      ? this.activateInternal(input)
      : Promise.resolve(this.getPublicState()))
  }

  resetLocalActivation(confirm: () => Promise<boolean>): Promise<ActivationPublicState> {
    const store = this.options.credentialStore
    const requestId = randomUUID()
    const priorState = this.currentState.kind
    const audit = (phase: Parameters<CredentialStore['auditReset']>[1]) =>
      store.auditReset(requestId, phase, priorState)
    if (this.operation) {
      return audit('requested').then(() => audit('denied')).then(() => this.getPublicState())
    }
    return this.runExclusive(async () => {
      await audit('requested')
      if (this.quitting || !this.currentState.canResetLocal) {
        await audit('denied')
        return this.getPublicState()
      }
      try {
        if (!await confirm() || this.quitting) {
          await audit('cancelled')
          return this.getPublicState()
        }
        // Persist consent before deleting either active file.
        await audit('confirmed')
        await store.resetLocalActivation()
      } catch (error) {
        await audit('failed')
        throw error
      }
      this.authorizedContext = null
      await audit('completed')
      try {
        await this.prepareEnrollment((await store.ensureInstallation()).installationId, this.currentState.storeCodeHint)
      } catch (error) { return this.localStorageUnavailable('prepare-after-reset', error) }
      return this.getPublicState()
    })
  }

  private async activateInternal(input: ActivationInput): Promise<ActivationPublicState> {
    if (this.quitting) return this.getPublicState()
    if (!this.installationId) {
      try {
        this.installationId = (await this.options.credentialStore.ensureInstallation()).installationId
      } catch (error) {
        return this.localStorageUnavailable('installation', error)
      }
    }
    if (!this.options.credentialStore.isEncryptionAvailable()) {
      this.setState(state('SAFE_STORAGE_UNAVAILABLE', { errorCode: 'SAFE_STORAGE_UNAVAILABLE' }))
      return this.getPublicState()
    }
    const storeCode = normalizeStoreCode(input.storeCode)
    const pin = normalizePin(input.pin)
    if (!storeCode || !/^\d{6}$/.test(pin)) {
      this.setState(state('SERVER_ERROR', { storeCodeHint: storeCode, errorCode: 'INVALID_LOCAL_PAYLOAD' }))
      return this.getPublicState()
    }

    let slot: Awaited<ReturnType<CredentialStore['prepareCredentialWrite']>>
    try {
      slot = await this.options.credentialStore.prepareCredentialWrite(this.installationId)
    } catch (error) {
      return this.localStorageUnavailable('prepare-activation-write', error)
    }
    if (this.quitting) return this.getPublicState()
    this.setState(state('ACTIVATING', { storeCodeHint: storeCode }))
    const activated = await this.options.apiClient.activate({
      storeCode,
      pin,
      installationId: this.installationId,
    })
    if (!activated.ok) {
      this.setState(activationFailureToState(activated, storeCode))
      return this.getPublicState()
    }

    const metadata: ActivationMetadataV1 = {
      schemaVersion: 1,
      storeCodeHint: activated.device.storeCode,
      deviceId: activated.device.deviceId,
      credentialVersion: activated.device.credentialVersion,
      tokenExpiresAt: activated.tokenExpiresAt,
    }
    try {
      const written = await this.options.credentialStore.writeCredential(
        { schemaVersion: 1, deviceToken: activated.deviceToken }, metadata, slot,
      )
      if (!written.ok) {
        if (written.reason === 'write-failed') return this.localStorageUnavailable('write-activation')
        this.setState(state('SAFE_STORAGE_UNAVAILABLE', { storeCodeHint: activated.device.storeCode, errorCode: written.reason }))
        return this.getPublicState()
      }
    } catch (error) {
      return this.localStorageUnavailable('write-activation', error)
    }
    return this.verifyCredential(activated.deviceToken, activated.device.storeCode)
  }

  private async verifyCredential(deviceToken: string, storeCodeHint?: string, pending?: Parameters<CredentialStore['commitVerifiedPending']>[0]): Promise<ActivationPublicState> {
    if (this.quitting) return this.getPublicState()
    this.setState(state('VERIFYING', { storeCodeHint }))
    const store = this.options.credentialStore
    let armed = false
    if (this.options.protectOfflineGrant) {
      try {
        const metadata = await store.readMetadata()
        if (metadata && !metadata.offlineBlocked) {
          // Record uncertainty before sending a request which may establish a refusal.
          // A transport-only failure may restore only a fence acquired by this attempt.
          await store.setOfflineBlocked(true)
          armed = true
        }
      } catch (error) { return this.localStorageUnavailable('prepare-offline-verification', error) }
    }
    const verified = await this.options.apiClient.verify({ deviceToken })
    if (!verified.ok) {
      const failure = verifyFailureToState(verified, storeCodeHint)
      const refused = verified.status === 401 || verified.status === 403 || failure.reactivationReason ||
        ['SUBSCRIPTION_BLOCKED', 'TENANT_INACTIVE', 'STORE_INACTIVE'].includes(failure.kind)
      try {
        if (refused && !armed) await store.setOfflineBlocked(true)
        else if (armed && !refused) await store.setOfflineBlocked(false)
      } catch (error) {
        // Without offline cash this mark guards nothing, so it must not hide the refusal and its PIN form.
        if (this.options.protectOfflineGrant) return this.localStorageUnavailable('record-verification-result', error)
        logger.warn('activation.refusal-not-recorded', { startupId: this.options.startupId })
      }
      this.setState(failure)
      return this.getPublicState()
    }
    try {
      if (pending) await this.options.credentialStore.commitVerifiedPending(pending)
      await this.options.credentialStore.updateVerifiedMetadata(verified.device)
    } catch (error) {
      return this.localStorageUnavailable('update-verified-metadata', error)
    }
    await this.startAuthorized(verified.device, verified.subscription)
    return this.getPublicState()
  }

  private async startAuthorized(device: PublicDeviceIdentity, subscription: PublicSubscriptionState) {
    if (this.quitting) return
    this.authorizedContext = { device, subscription }
    if (this.startPromise) {
      await this.startPromise
      if (!this.quitting) {
        this.setState(state('AUTHORIZED_RUNNING', { device, subscription, storeCodeHint: device.storeCode }))
      }
      return
    }
    if (!this.startPromise) {
      this.setState(state('AUTHORIZED_STARTING', { device, subscription, storeCodeHint: device.storeCode }))
      this.startPromise = this.options.startAuthorizedRuntime({ device, subscription }).then(() => {
        if (!this.quitting) {
          this.setState(state('AUTHORIZED_RUNNING', { device, subscription, storeCodeHint: device.storeCode }))
        }
      }).catch((error) => {
        this.startPromise = null
        this.authorizedContext = null
        const message = redactAuthorizedRuntimeDiagnosticText(error)
        this.setState(state('SERVER_ERROR', { errorCode: 'AUTHORIZED_RUNTIME_START_FAILED', message }))
      })
    }
    await this.startPromise
  }

  private setState(next: ActivationPublicState) {
    if (this.quitting && next.kind !== 'QUITTING') return
    this.currentState = next
    for (const listener of this.listeners) {
      try {
        listener(this.getPublicState())
      } catch {
        // Listener failures must not change activation decisions.
      }
    }
  }
}
