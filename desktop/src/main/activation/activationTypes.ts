export type PublicDeviceIdentity = {
  deviceId: string
  tenantId: string
  storeId: string
  storeCode: string
  status: string
  tokenExpiresAt: string
  credentialVersion: number
}

export type PublicSubscriptionState = {
  accessState: string
  status: string
  warning: string | null
}

export type PublicReactivationReason =
  | 'DESKTOP_DEVICE_REVOKED'
  | 'DESKTOP_TOKEN_EXPIRED'
  | 'DESKTOP_DEVICE_UNAUTHORIZED'

export type ActivationPublicStateKind =
  | 'BOOTING'
  | 'UNACTIVATED'
  | 'ACTIVATING'
  | 'VERIFYING'
  | 'AUTHORIZED_STARTING'
  | 'AUTHORIZED_RUNNING'
  | 'NETWORK_ERROR'
  | 'INVALID_PIN'
  | 'PIN_LOCKED'
  | 'PIN_EXPIRED'
  | 'PIN_ALREADY_USED'
  | 'STORE_NOT_FOUND'
  | 'TENANT_INACTIVE'
  | 'STORE_INACTIVE'
  | 'SUBSCRIPTION_BLOCKED'
  | 'INSTALLATION_BOUND_TO_OTHER_STORE'
  | 'LOCAL_STORAGE_UNAVAILABLE'
  | 'SAFE_STORAGE_UNAVAILABLE'
  | 'CREDENTIAL_CORRUPTED'
  | 'DEVICE_REVOKED'
  | 'TOKEN_EXPIRED'
  | 'REACTIVATION_REQUIRED'
  | 'SERVER_ERROR'
  | 'QUITTING'

export type ActivationPublicState = {
  kind: ActivationPublicStateKind
  storeCodeHint?: string
  device?: PublicDeviceIdentity
  subscription?: PublicSubscriptionState
  reactivationReason?: PublicReactivationReason
  errorCode?: string
  retryAfterSeconds?: number
  message?: string
  isBusy: boolean
  canActivate: boolean
  canRetryVerify: boolean
  canResetLocal: boolean
  canQuit: boolean
}

export type AuthorizedDesktopContext = {
  device: PublicDeviceIdentity
  subscription: PublicSubscriptionState
}

export type ActivationInput = {
  storeCode: string
  pin: string
}

export type ActivationIpcResult =
  | { ok: true; state: ActivationPublicState }
  | { ok: false; error: string; state?: ActivationPublicState }

export type InstallationRecordV1 = {
  schemaVersion: 1
  installationId: string
  createdAt: string
}

export type ActivationMetadataV1 = {
  schemaVersion: 1
  storeCodeHint?: string
  deviceId?: string
  credentialVersion?: number
  tokenExpiresAt?: string
  offlineBlocked?: boolean
  lastVerifiedAt?: string
}

export type EncryptedCredentialFileV1 = {
  schemaVersion: 1
  encryption: 'electron.safeStorage'
  ciphertextBase64: string
  updatedAt: string
}

export type ActivationCredentialV1 = {
  schemaVersion: 1
  deviceToken: string
}

export type ActivationSecretSafeStorage = {
  isEncryptionAvailable(): boolean
  encryptString(value: string): Buffer
  decryptString(encrypted: Buffer): string
}

export type CloudApiFailureKind =
  | 'NETWORK'
  | 'TIMEOUT'
  | 'HTTP'
  | 'MALFORMED_JSON'
  | 'SCHEMA'

export type CloudApiFailure = {
  ok: false
  kind: CloudApiFailureKind
  status?: number
  errorCode: string
  retryAfterSeconds?: number
  subscription?: PublicSubscriptionState
}

export type CloudActivateSuccess = {
  ok: true
  deviceToken: string
  tokenExpiresAt: string
  device: PublicDeviceIdentity
  subscription: PublicSubscriptionState
}

export type CloudVerifySuccess = {
  ok: true
  device: PublicDeviceIdentity
  subscription: PublicSubscriptionState
}

export type CloudActivateResult = CloudActivateSuccess | CloudApiFailure
export type CloudVerifyResult = CloudVerifySuccess | CloudApiFailure

export const ACTIVATION_PUBLIC_INITIAL_STATE: ActivationPublicState = {
  kind: 'BOOTING',
  isBusy: true,
  canActivate: false,
  canRetryVerify: false,
  canResetLocal: false,
  canQuit: true,
}

// A public state kind or error code such as INVALID_PIN or PIN_LOCKED is not a secret. The check therefore
// looks at the names of the fields the state carries, at any depth, and at values that look like a bearer
// credential, instead of searching the serialized state for the word "pin".
export function isPublicStateSecretFree(state: ActivationPublicState): boolean {
  const secretField = /^(deviceToken|authorization|bearer|pin|installationId|ciphertext)$/i
  const pending: unknown[] = [state]
  while (pending.length) {
    const value = pending.pop()
    if (typeof value === 'string') {
      if (/bearer\s+\S/i.test(value)) return false
      continue
    }
    if (value === null || typeof value !== 'object') continue
    for (const [key, child] of Object.entries(value)) {
      if (secretField.test(key)) return false
      pending.push(child)
    }
  }
  return true
}
