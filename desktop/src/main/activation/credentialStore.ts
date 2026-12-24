import { safeStorage } from 'electron'
import { createHash, randomUUID } from 'node:crypto'
import {
  chmod,
  mkdir,
  open,
  readFile,
  rm,
  readdir,
  stat,
} from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { durableMove, renameWithRetry, syncDirectory } from './durableMove'
import type {
  ActivationCredentialV1,
  ActivationMetadataV1,
  ActivationSecretSafeStorage,
  EncryptedCredentialFileV1,
  InstallationRecordV1,
  PublicDeviceIdentity,
} from './activationTypes'

const ACTIVATION_DIR = 'activation'
const INSTALLATION_FILE = 'installation.json'
const METADATA_FILE = 'metadata.json'
const CREDENTIAL_FILE = 'credential.json'
const TEMP_MAX_AGE_MS = 24 * 60 * 60 * 1000

const windowsProcess = process.platform === 'win32' ? randomUUID() : null
const PROBE_FILE = 'storage-readiness.json'

const PENDING_PREFIX = 'credential.next-'
const pendingName = /^credential\.next-[0-9a-f-]{36}-(?:new|[0-9a-f]{64})$/i

function fingerprint(raw: string | null) {
  return raw === null ? 'new' : createHash('sha256').update(raw, 'utf8').digest('hex')
}

type WriteSlot = { installationId: string; predecessor: string }
type PendingCredential = WriteSlot & { contents: string; disposition: 'promote' | 'retire' }

export type CredentialReadResult =
  | { ok: true; credential: ActivationCredentialV1; pending?: PendingCredential }
  | { ok: false; reason: 'missing' | 'safe-storage-unavailable' | 'corrupt' | 'decrypt-failed' | 'schema-mismatch' }

export type CredentialWriteResult =
  | { ok: true }
  | { ok: false; reason: 'safe-storage-unavailable' | 'encrypt-failed' | 'write-failed' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

function parseJsonRecord(raw: string): Record<string, unknown> | null {
  if (!raw.trim()) return null
  try {
    const parsed = JSON.parse(raw)
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

function parseInstallation(raw: string): InstallationRecordV1 | null {
  const parsed = parseJsonRecord(raw)
  if (
    parsed?.schemaVersion === 1 &&
    typeof parsed.installationId === 'string' &&
    isUuid(parsed.installationId) &&
    typeof parsed.createdAt === 'string'
  ) {
    return {
      schemaVersion: 1,
      installationId: parsed.installationId,
      createdAt: parsed.createdAt,
    }
  }
  return null
}

function parseMetadata(raw: string): ActivationMetadataV1 | null {
  const parsed = parseJsonRecord(raw)
  if (parsed?.schemaVersion !== 1) return null
  if ('offlineBlocked' in parsed && typeof parsed.offlineBlocked !== 'boolean') return null
  const out: ActivationMetadataV1 = { schemaVersion: 1 }
  if (parsed.offlineBlocked === true) out.offlineBlocked = true
  if (typeof parsed.storeCodeHint === 'string') out.storeCodeHint = parsed.storeCodeHint
  if (typeof parsed.deviceId === 'string') out.deviceId = parsed.deviceId
  if (typeof parsed.credentialVersion === 'number') out.credentialVersion = parsed.credentialVersion
  if (typeof parsed.tokenExpiresAt === 'string') out.tokenExpiresAt = parsed.tokenExpiresAt
  if (typeof parsed.lastVerifiedAt === 'string') out.lastVerifiedAt = parsed.lastVerifiedAt
  return out
}

function parseCredentialFile(raw: string): EncryptedCredentialFileV1 | null {
  const parsed = parseJsonRecord(raw)
  if (
    parsed?.schemaVersion === 1 &&
    parsed.encryption === 'electron.safeStorage' &&
    typeof parsed.ciphertextBase64 === 'string' &&
    parsed.ciphertextBase64.length > 0 &&
    Buffer.from(parsed.ciphertextBase64, 'base64').toString('base64') === parsed.ciphertextBase64 &&
    typeof parsed.updatedAt === 'string'
  ) {
    return {
      schemaVersion: 1,
      encryption: 'electron.safeStorage',
      ciphertextBase64: parsed.ciphertextBase64,
      updatedAt: parsed.updatedAt,
    }
  }
  return null
}

function parseCredential(raw: string): ActivationCredentialV1 | null {
  const parsed = parseJsonRecord(raw)
  if (
    parsed?.schemaVersion === 1 &&
    typeof parsed.deviceToken === 'string' &&
    parsed.deviceToken.length >= 24
  ) {
    return { schemaVersion: 1, deviceToken: parsed.deviceToken }
  }
  return null
}

async function readIfPresent(path: string): Promise<string | null> {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function bestEffortChmod(path: string, mode: number) {
  try {
    await chmod(path, mode)
  } catch {
    // Windows uses profile/DPAPI protection here; POSIX chmod is best effort only.
  }
}

async function atomicWriteJson(path: string, value: unknown, durable: boolean | 'strict' = false) {
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`
  const serialized = `${JSON.stringify(value, null, 2)}\n`
  const handle = await open(tmp, 'w', 0o600)
  try {
    await handle.writeFile(serialized, 'utf8')
    await handle.sync()
  } finally {
    await handle.close()
  }
  await bestEffortChmod(tmp, 0o600)
  if (durable) await durableMove(tmp, path, true, durable === 'strict')
  else await renameWithRetry(tmp, path)
}

export class CredentialStore {
  private recoveredCredential = false
  private profileSettingFingerprint?: string
  readonly dir: string
  private readonly installationPath: string
  private readonly metadataPath: string
  private readonly credentialPath: string

  constructor(
    userDataDir: string,
    private readonly secretStorage: ActivationSecretSafeStorage = safeStorage,
    private readonly windowsSession: string | null = windowsProcess,
  ) {
    this.dir = join(userDataDir, ACTIVATION_DIR)
    this.installationPath = join(this.dir, INSTALLATION_FILE)
    this.metadataPath = join(this.dir, METADATA_FILE)
    this.credentialPath = join(this.dir, CREDENTIAL_FILE)
  }

  isEncryptionAvailable(): boolean {
    try {
      return this.secretStorage.isEncryptionAvailable()
    } catch {
      return false
    }
  }

  async ensureReady() {
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    await bestEffortChmod(this.dir, 0o700)
    await this.cleanupTempFiles()
  }

  async ensureInstallation(): Promise<InstallationRecordV1> {
    await this.ensureReady()
    const raw = await readIfPresent(this.installationPath)
    if (raw !== null) {
      const existing = parseInstallation(raw)
      if (existing) return existing
      await this.setAsideDamaged(this.installationPath)
    }
    const record: InstallationRecordV1 = {
      schemaVersion: 1,
      installationId: await this.recordedInstallationId() ?? randomUUID(),
      createdAt: new Date().toISOString(),
    }
    await atomicWriteJson(this.installationPath, record, true)
    return record
  }

  async readMetadata(): Promise<ActivationMetadataV1 | null> {
    await this.ensureReady()
    const raw = await readIfPresent(this.metadataPath)
    if (raw === null) return null
    const metadata = parseMetadata(raw)
    // Only a verified response rebuilds it. Until then offline use stays refused.
    if (!metadata) await this.setAsideDamaged(this.metadataPath)
    return metadata
  }

  // Read errors are thrown before this point. These bytes were readable and can never become valid.
  private async setAsideDamaged(path: string) {
    await renameWithRetry(path, path + '.damaged-' + Date.now())
  }

  // A reserved credential or the storage proof still names the identity of a lost installation file.
  private async recordedInstallationId(): Promise<string | null> {
    const reserved = new Set((await readdir(this.dir)).filter(name => pendingName.test(name))
      .map(name => name.slice(PENDING_PREFIX.length, PENDING_PREFIX.length + 36)))
    if (reserved.size > 1) throw new Error('INSTALLATION_IDENTITY_AMBIGUOUS')
    const [id = parseJsonRecord(await readIfPresent(join(this.dir, PROBE_FILE)) ?? '')?.installationId] = reserved
    return typeof id === 'string' && isUuid(id) ? id : null
  }

  private pendingPath(installationId: string, predecessor: string) {
    if (!isUuid(installationId) || !/^(new|[0-9a-f]{64})$/.test(predecessor)) throw new Error('PENDING_IDENTITY_INVALID')
    return join(this.dir, PENDING_PREFIX + installationId + '-' + predecessor)
  }

  private async assertInstallation(installationId: string) {
    const raw = await readIfPresent(this.installationPath)
    if (parseInstallation(raw ?? '')?.installationId !== installationId) throw new Error('INSTALLATION_IDENTITY_CHANGED')
  }

  // Reserve and flush a recoverable name before the service may rotate the previous token.
  // Electron 33 safeStorage can encrypt before Chromium has saved a new Windows profile.
  // A previous main process must have produced the proof. It has no authorization value.
  async checkEnrollmentStorage(installationId: string): Promise<'ready' | 'restart'> {
    if (!this.windowsSession) return 'ready'
    await this.assertInstallation(installationId)
    if (this.recoveredCredential) {
      await this.syncWindowsProfile()
      return 'ready'
    }

    const path = join(this.dir, PROBE_FILE)
    const raw = await readIfPresent(path)
    const message = (writer: string) => 'E-Shop storage readiness v1/' + installationId + '/' + writer
    if (raw !== null) {
      const proof = parseJsonRecord(raw)
      if (proof?.schemaVersion === 1 && proof.installationId === installationId &&
          typeof proof.writer === 'string' && typeof proof.probe === 'string' && proof.probe.length > 0 && proof.probe.length <= 8192) {
        if (proof.writer === this.windowsSession) return 'restart'
        let readable = false
        try { readable = this.secretStorage.decryptString(Buffer.from(proof.probe, 'base64')) === message(proof.writer) } catch { /* retry below */ }
        if (readable) {
          await this.syncWindowsProfile()
          return 'ready'
        }
      }
      // Never replace a failed proof while a stored credential could still depend on it. Metadata and an empty
      // reservation hold none; an interrupted reset or a rejected first PIN leaves them behind.
      for (const name of await readdir(this.dir)) {
        if ((name === CREDENTIAL_FILE || pendingName.test(name)) && await readIfPresent(join(this.dir, name))) {
          throw new Error('STORAGE_PROOF_UNAVAILABLE')
        }
      }
    }
    const probe = this.secretStorage.encryptString(message(this.windowsSession)).toString('base64')
    await atomicWriteJson(path, { schemaVersion: 1, installationId, writer: this.windowsSession, probe }, true)
    return 'restart'
  }

  private async syncWindowsProfile() {
    // Electron 33 on Windows stores its opaque provider setting in the profile.
    // Never unwrap, write or log the setting. A cached decrypt cannot attest to a replaced file.
    const path = join(dirname(this.dir), 'Local State')
    const file = await open(path, 'r+')
    try {
      const before = await file.stat({ bigint: true })
      if (!before.isFile() || before.size <= 0n || before.size > 16_777_216n) throw new Error('STORAGE_PROFILE_UNAVAILABLE')
      const state = parseJsonRecord(await file.readFile('utf8'))
      const settings = state?.os_crypt
      if (!isRecord(settings) || typeof settings.encrypted_key !== 'string' || !settings.encrypted_key.trim()) {
        throw new Error('STORAGE_PROFILE_UNAVAILABLE')
      }
      const setting = fingerprint(settings.encrypted_key)
      if (this.profileSettingFingerprint && this.profileSettingFingerprint !== setting) throw new Error('STORAGE_PROFILE_CHANGED')
      await file.sync()
      const current = await stat(path, { bigint: true })
      if (before.ino !== current.ino || before.dev !== current.dev ||
          before.size !== current.size || before.mtimeNs !== current.mtimeNs) throw new Error('STORAGE_PROFILE_CHANGED')
      this.profileSettingFingerprint = setting
    } finally { await file.close() }
  }

  async prepareCredentialWrite(installationId: string): Promise<WriteSlot> {
    if (await this.checkEnrollmentStorage(installationId) !== 'ready') throw new Error('STORAGE_RESTART_REQUIRED')
    await this.ensureReady()
    await this.assertInstallation(installationId)
    if (process.platform !== 'win32') await syncDirectory(dirname(this.dir))
    const predecessor = fingerprint(await readIfPresent(this.credentialPath))
    const path = this.pendingPath(installationId, predecessor)
    const previousSlot = await readIfPresent(path)
    if (previousSlot === null || process.platform === 'win32') {
      const tmp = path + '.tmp-' + process.pid + '-' + Date.now() + '-' + randomUUID()
      const file = await open(tmp, 'wx', 0o600)
      try {
        if (previousSlot !== null) await file.writeFile(previousSlot, 'utf8')
        await file.sync()
      } finally { await file.close() }
      await durableMove(tmp, path, previousSlot !== null)
    }
    const file = await open(path, 'r+')
    try { await file.sync() } finally { await file.close() }
    // An earlier interrupted preparation may have made the name visible without persisting it.
    if (process.platform !== 'win32') await syncDirectory(this.dir)
    return { installationId, predecessor }
  }

  async readCredential(installationId?: string): Promise<CredentialReadResult> {
    await this.ensureReady()
    const current = await readIfPresent(this.credentialPath)
    if (installationId) {
      const predecessor = fingerprint(current)
      const raw = await readIfPresent(this.pendingPath(installationId, predecessor))
      if (raw !== null) {
        const result = this.decodeCredential(raw)
        if (result.ok) return { ...result, pending: { installationId, predecessor, contents: fingerprint(raw), disposition: 'promote' } }
        if (result.reason === 'decrypt-failed' || result.reason === 'safe-storage-unavailable') return result
        // A cut before the pending write finished cannot invalidate the predecessor.
        if (current === null) return raw.length ? result : { ok: false, reason: 'missing' }
        const previous = this.decodeCredential(current)
        if (!previous.ok) return previous
        return { ...previous, pending: { installationId, predecessor, contents: fingerprint(raw), disposition: 'retire' } }
      }
    }
    return current === null ? { ok: false, reason: 'missing' } : this.decodeCredential(current)
  }

  // Even an empty reservation may correspond to a rotation whose response was lost.
  async readOfflineCredential(): Promise<ActivationCredentialV1 | null> {
    const installation = parseInstallation(await readIfPresent(this.installationPath) ?? '')
    if (!installation) return null
    const result = await this.readCredential(installation.installationId)
    return result.ok && !result.pending ? result.credential : null
  }

  async commitVerifiedPending(pending: PendingCredential) {
    await this.assertInstallation(pending.installationId)
    const source = this.pendingPath(pending.installationId, pending.predecessor)
    const current = await readIfPresent(this.credentialPath)
    if (fingerprint(current) !== pending.predecessor) throw new Error('PENDING_CREDENTIAL_CHANGED')
    const file = await open(source, 'r+')
    try {
      if (fingerprint(await file.readFile('utf8')) !== pending.contents) throw new Error('PENDING_CREDENTIAL_CHANGED')
      // A killed process can leave complete, readable ciphertext in the OS page cache.
      await file.sync()
    } finally { await file.close() }
    if (pending.disposition === 'retire') {
      await this.retireFile(source)
    } else {
      await durableMove(source, this.credentialPath)
    }
  }

  private decodeCredential(raw: string): CredentialReadResult {
    if (!this.isEncryptionAvailable()) return { ok: false, reason: 'safe-storage-unavailable' }

    const parsed = parseCredentialFile(raw)
    if (!parsed) {
      return { ok: false, reason: 'corrupt' }
    }

    let decrypted: string
    try {
      decrypted = this.secretStorage.decryptString(Buffer.from(parsed.ciphertextBase64, 'base64'))
    } catch {
      return { ok: false, reason: 'decrypt-failed' }
    }

    const credential = parseCredential(decrypted)
    if (!credential) {
      return { ok: false, reason: 'schema-mismatch' }
    }
    this.recoveredCredential = true
    return { ok: true, credential }
  }

  async writeCredential(
    credential: ActivationCredentialV1,
    metadata: ActivationMetadataV1,
    prepared?: WriteSlot,
  ): Promise<CredentialWriteResult> {
    await this.ensureReady()
    if (!this.isEncryptionAvailable()) return { ok: false, reason: 'safe-storage-unavailable' }

    let ciphertext: Buffer
    try {
      ciphertext = this.secretStorage.encryptString(JSON.stringify(credential))
    } catch {
      return { ok: false, reason: 'encrypt-failed' }
    }

    const encryptedFile: EncryptedCredentialFileV1 = {
      schemaVersion: 1,
      encryption: 'electron.safeStorage',
      ciphertextBase64: ciphertext.toString('base64'),
      updatedAt: new Date().toISOString(),
    }

    try {
      const slot = prepared ?? await this.prepareCredentialWrite((await this.ensureInstallation()).installationId)
      await this.assertInstallation(slot.installationId)
      if (fingerprint(await readIfPresent(this.credentialPath)) !== slot.predecessor) throw new Error('ACTIVE_CREDENTIAL_CHANGED')
      const pending = this.pendingPath(slot.installationId, slot.predecessor)
      // Sync ciphertext directly into the pre-existing durable name, before consuming it.
      const file = await open(pending, 'r+')
      try {
        await file.truncate(0)
        await file.writeFile(JSON.stringify(encryptedFile, null, 2) + '\n', 'utf8')
        await file.sync()
      } finally {
        await file.close()
      }
      await durableMove(pending, this.credentialPath)
      await atomicWriteJson(this.metadataPath, metadata)
      return { ok: true }
    } catch {
      // The service may already have rotated the previous credential. Keep any committed bytes.
      return { ok: false, reason: 'write-failed' }
    }
  }

  async setOfflineBlocked(blocked: boolean) {
    const metadata = await this.readMetadata()
    if (metadata && Boolean(metadata.offlineBlocked) !== blocked) {
      await atomicWriteJson(this.metadataPath, { ...metadata, offlineBlocked: blocked }, 'strict')
    }
  }

  async updateVerifiedMetadata(device: PublicDeviceIdentity) {
    const previous = await this.readMetadata()
    const metadata: ActivationMetadataV1 = {
      schemaVersion: 1,
      storeCodeHint: device.storeCode,
      deviceId: device.deviceId,
      credentialVersion: device.credentialVersion,
      tokenExpiresAt: device.tokenExpiresAt,
      lastVerifiedAt: new Date().toISOString(),
      ...(previous?.storeCodeHint && !device.storeCode ? { storeCodeHint: previous.storeCodeHint } : {}),
    }
    await atomicWriteJson(this.metadataPath, metadata, previous?.offlineBlocked === true)
  }

  async auditReset(requestId: string, phase: 'requested' | 'denied' | 'cancelled' | 'confirmed' | 'completed' | 'failed', state: string) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    const file = await open(join(this.dir, 'reset-audit.ndjson'), 'a', 0o600)
    try {
      await file.writeFile(JSON.stringify({ at: new Date().toISOString(), requestId, phase, state,
        actor: 'local-activation-window', pid: process.pid }) + '\n')
      await file.sync()
    } finally {
      await file.close()
    }
  }

  private async retireFile(path: string) {
    const retired = path + '.tmp-' + process.pid + '-' + Date.now() + '-' + randomUUID()
    await durableMove(path, retired)
    await rm(retired)
  }

  async resetLocalActivation() {
    await this.ensureReady()
    const staged = (await readdir(this.dir)).filter(name => pendingName.test(name))
    for (const path of [...staged.map(name => join(this.dir, name)), this.credentialPath, this.metadataPath]) {
      if (await readIfPresent(path) === null) continue
      await this.retireFile(path)
    }
    if (process.platform !== 'win32') await syncDirectory(this.dir)
  }

  async cleanupTempFiles(maxAgeMs = TEMP_MAX_AGE_MS) {
    await mkdir(this.dir, { recursive: true, mode: 0o700 })
    const entries = await readdir(this.dir, { withFileTypes: true })
    const now = Date.now()
    await Promise.all(entries.map(async (entry) => {
      if (!entry.isFile() || !entry.name.includes('.tmp-')) return
      const parts = entry.name.split('.tmp-')
      if (parts.length !== 2) return
      const maybeTimestamp = Number(parts[1].split('-')[1])
      if (!Number.isFinite(maybeTimestamp) || now - maybeTimestamp < maxAgeMs) return
      await rm(join(this.dir, entry.name), { force: true })
    }))
  }
}
