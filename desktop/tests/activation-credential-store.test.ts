import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { describe, expect, it, vi } from 'vitest'
import * as durableFile from '../src/main/activation/durableMove'
import { CredentialStore } from '../src/main/activation/credentialStore'
import type { ActivationSecretSafeStorage } from '../src/main/activation/activationTypes'

function adapter(options: { available?: boolean; encryptThrow?: boolean; decryptThrow?: boolean } = {}): ActivationSecretSafeStorage {
  return {
    isEncryptionAvailable: () => options.available ?? true,
    encryptString: (value: string) => {
      if (options.encryptThrow) throw new Error('encrypt failed')
      return Buffer.from(`wrapped:${value}`, 'utf8')
    },
    decryptString: (encrypted: Buffer) => {
      if (options.decryptThrow) throw new Error('decrypt failed')
      const value = encrypted.toString('utf8')
      if (!value.startsWith('wrapped:')) throw new Error('bad wrapper')
      return value.slice('wrapped:'.length)
    },
  }
}

// The Windows first-run storage gate has its own tests below, which name their process. The rest of the
// suite exercises a store whose gate has passed, on every platform, so it opens the store without one.
async function tempStore(storage = adapter()) {
  const dir = await mkdtemp(join(tmpdir(), 'activation-store-'))
  return { dir, store: new CredentialStore(dir, storage, null) }
}

// On Windows every durable write starts a PowerShell process and syncs the file, and the first test in
// this file alone does that several times: 5.0 s on GitHub's Windows runners against the 5 s default.
// 15 s is the helper's own limit for one call, so a single stuck helper call still fails the test.
const platformTimeout = process.platform === 'win32' ? { timeout: 15_000 } : {}

describe('activation credential store', platformTimeout, () => {
  it('requires a previous Windows process and a flushed profile before reserving an enrollment', async () => {
    const { dir } = await tempStore()
    const first = new CredentialStore(dir, adapter(), 'first-main')
    const { installationId } = await first.ensureInstallation()
    await writeFile(join(dir, 'activation', 'storage-readiness.json'), 'interrupted disposable proof')
    await expect(first.checkEnrollmentStorage(installationId)).resolves.toBe('restart')
    await expect(first.prepareCredentialWrite(installationId)).rejects.toThrow('STORAGE_RESTART_REQUIRED')
    const next = new CredentialStore(dir, adapter(), 'next-main')
    await expect(next.checkEnrollmentStorage(installationId)).rejects.toMatchObject({ code: 'ENOENT' })
    const localState = join(dir, 'Local State')
    for (const damaged of ['{}', 'invalid json']) {
      await writeFile(localState, damaged)
      await expect(next.prepareCredentialWrite(installationId)).rejects.toThrow('STORAGE_PROFILE_UNAVAILABLE')
    }
    const savedState = JSON.stringify({ os_crypt: { encrypted_key: 'opaque-fixture' } })
    await writeFile(localState, savedState)
    await expect(next.checkEnrollmentStorage(installationId)).resolves.toBe('ready')
    await writeFile(localState, JSON.stringify({ os_crypt: { encrypted_key: 'different-fixture' } }))
    await expect(next.prepareCredentialWrite(installationId)).rejects.toThrow('STORAGE_PROFILE_CHANGED')
    await writeFile(localState, savedState)
    await expect(next.prepareCredentialWrite(installationId)).resolves.toMatchObject({ installationId })
    const proof = join(dir, 'activation', 'storage-readiness.json')
    const saved = await readFile(proof)
    const unavailable = new CredentialStore(dir, adapter({ decryptThrow: true }), 'later-main')
    const reserved = join(dir, 'activation', 'credential.next-' + installationId + '-new')
    for (const path of [reserved, join(dir, 'activation', 'credential.json')]) {
      await writeFile(path, 'possible credential')
      await expect(unavailable.checkEnrollmentStorage(installationId)).rejects.toThrow('STORAGE_PROOF_UNAVAILABLE')
      expect(await readFile(proof)).toEqual(saved)
      await rm(path)
    }
  })

  it('lets a new PIN through after an interrupted reset or a rejected first PIN, even with a lost key', async () => {
    const { dir } = await tempStore()
    await writeFile(join(dir, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: 'opaque-fixture' } }))
    const first = new CredentialStore(dir, adapter(), 'first-main')
    const { installationId } = await first.ensureInstallation()
    await first.checkEnrollmentStorage(installationId)
    await new CredentialStore(dir, adapter(), 'next-main').prepareCredentialWrite(installationId)
    await writeFile(join(dir, 'activation', 'metadata.json'), JSON.stringify({ schemaVersion: 1, storeCodeHint: 'LAB' }))
    const proof = join(dir, 'activation', 'storage-readiness.json')
    await writeFile(proof, (await readFile(proof, 'utf8')).replace(/"probe": ".*"/, '"probe": "bG9zdA=="'))
    await expect(new CredentialStore(dir, adapter(), 'lost-main').checkEnrollmentStorage(installationId)).resolves.toBe('restart')
    const store = new CredentialStore(dir, adapter(), 'last-main')
    expect(await store.readCredential(installationId)).toEqual({ ok: false, reason: 'missing' })
    const credential = { schemaVersion: 1 as const, deviceToken: 'fixture-approved-original-token-0001' }
    expect(await store.writeCredential(credential, { schemaVersion: 1 })).toEqual({ ok: true })
    expect(await store.readCredential(installationId)).toEqual({ ok: true, credential })
  })

  it('generates a stable random installation id without hardware input', async () => {
    const { store } = await tempStore()
    const first = await store.ensureInstallation()
    const second = await store.ensureInstallation()
    expect(first.installationId).toBe(second.installationId)
    expect(first.installationId).toMatch(/^[0-9a-f-]{36}$/i)
  })

  it('reports missing credential without treating it as corruption', async () => {
    const { store } = await tempStore()
    await store.ensureInstallation()
    expect(await store.readCredential()).toEqual({ ok: false, reason: 'missing' })
  })

  it.each(['', '{', JSON.stringify({ schemaVersion: 2 })])('sets unsupported metadata bytes aside unchanged (%s)', async (raw) => {
    const { store } = await tempStore()
    expect(await store.readMetadata()).toBeNull()
    await writeFile(join(store.dir, 'metadata.json'), raw)
    expect(await store.readMetadata()).toBeNull()
    const kept = (await readdir(store.dir)).filter(name => name.startsWith('metadata.json'))
    expect(kept).toEqual([expect.stringMatching(/^metadata\.json\.damaged-\d+$/)])
    expect(await readFile(join(store.dir, kept[0]), 'utf8')).toBe(raw)
  })

  it('still reports metadata that cannot be read at all, and moves nothing', async () => {
    const { store } = await tempStore()
    await store.ensureReady()
    await mkdir(join(store.dir, 'metadata.json'))
    await expect(store.readMetadata()).rejects.toMatchObject({ code: 'EISDIR' })
    expect(await readdir(store.dir)).toEqual(['metadata.json'])
  })

  it('encrypts and decrypts credential files through safeStorage only', async () => {
    const { dir, store } = await tempStore()
    const token = 'test-device-token-value-222222222222'
    await expect(store.writeCredential(
      { schemaVersion: 1, deviceToken: token },
      { schemaVersion: 1, storeCodeHint: 'STORE-A' },
    )).resolves.toEqual({ ok: true })
    const raw = await readFile(join(dir, 'activation', 'credential.json'), 'utf8')
    expect(raw).not.toContain(token)
    await expect(store.readCredential()).resolves.toEqual({
      ok: true,
      credential: { schemaVersion: 1, deviceToken: token },
    })
  })

  it('fails closed when safeStorage is unavailable or encryption throws', async () => {
    const unavailable = await tempStore(adapter({ available: false }))
    expect(await unavailable.store.writeCredential(
      { schemaVersion: 1, deviceToken: 'test-device-token-value-333333333333' },
      { schemaVersion: 1 },
    )).toEqual({ ok: false, reason: 'safe-storage-unavailable' })

    const throwing = await tempStore(adapter({ encryptThrow: true }))
    expect(await throwing.store.writeCredential(
      { schemaVersion: 1, deviceToken: 'test-device-token-value-444444444444' },
      { schemaVersion: 1 },
    )).toEqual({ ok: false, reason: 'encrypt-failed' })
  })

  it('detects corrupted JSON and preserves ciphertext on a transient decrypt failure', async () => {
    const { dir, store } = await tempStore()
    await store.ensureInstallation()
    await writeFile(join(dir, 'activation', 'credential.json'), '{bad json', 'utf8')
    expect(await store.readCredential()).toEqual({ ok: false, reason: 'corrupt' })

    const failing = new CredentialStore(dir, adapter({ decryptThrow: true }), null)
    await failing.writeCredential(
      { schemaVersion: 1, deviceToken: 'test-device-token-value-555555555555' },
      { schemaVersion: 1 },
    )
    const path = join(dir, 'activation', 'credential.json')
    const before = await readFile(path)
    expect(await failing.readCredential()).toEqual({ ok: false, reason: 'decrypt-failed' })
    expect(await readFile(path)).toEqual(before)
    expect((await store.readCredential()).ok).toBe(true)
  })

  it('detects schema mismatch after decrypt', async () => {
    const { dir, store } = await tempStore()
    await store.ensureReady()
    const ciphertextBase64 = Buffer.from('wrapped:{"schemaVersion":1,"wrong":"shape"}').toString('base64')
    await writeFile(join(dir, 'activation', 'credential.json'), JSON.stringify({
      schemaVersion: 1,
      encryption: 'electron.safeStorage',
      ciphertextBase64,
      updatedAt: new Date().toISOString(),
    }), 'utf8')
    expect(await store.readCredential()).toEqual({ ok: false, reason: 'schema-mismatch' })
  })

  it('replaces an existing token atomically and resets local activation state', async () => {
    const { store } = await tempStore()
    await store.writeCredential(
      { schemaVersion: 1, deviceToken: 'test-device-token-value-old-000000' },
      { schemaVersion: 1, storeCodeHint: 'STORE-A' },
    )
    await store.writeCredential(
      { schemaVersion: 1, deviceToken: 'test-device-token-value-new-000000' },
      { schemaVersion: 1, storeCodeHint: 'STORE-A', credentialVersion: 2 },
    )
    expect(await store.readCredential()).toMatchObject({
      ok: true,
      credential: { deviceToken: 'test-device-token-value-new-000000' },
    })
    await store.resetLocalActivation()
    expect(await store.readCredential()).toEqual({ ok: false, reason: 'missing' })
  })

  it('keeps the committed credential when its companion file cannot be replaced', async () => {
    const { dir, store } = await tempStore()
    const identity = await store.ensureInstallation()
    const metadata = join(dir, 'activation', 'metadata.json')
    await mkdir(metadata)
    const next = { schemaVersion: 1 as const, deviceToken: 'test-only-rotated-credential-000000' }
    expect(await store.writeCredential(next, { schemaVersion: 1 })).toEqual({ ok: false, reason: 'write-failed' })
    expect(await store.readCredential()).toEqual({ ok: true, credential: next })
    expect(await store.ensureInstallation()).toEqual(identity)
    expect((await readdir(store.dir)).some(name => name.includes('quarantine'))).toBe(false)
  })

  it.each(['damaged', 'missing'])('reopens an activated shop whose installation file is %s', async kind => {
    const { store } = await tempStore()
    const credential = { schemaVersion: 1 as const, deviceToken: 'fixture-approved-original-token-0001' }
    await store.writeCredential(credential, { schemaVersion: 1, storeCodeHint: 'LAB' })
    const path = join(store.dir, 'installation.json')
    if (kind === 'damaged') await writeFile(path, '{')
    else await rm(path)
    const next = await store.ensureInstallation()
    expect(await store.ensureInstallation()).toEqual(next)
    expect(await store.readCredential(next.installationId)).toEqual({ ok: true, credential })
    const kept = (await readdir(store.dir)).filter(name => name.startsWith('installation.json.damaged-'))
    expect(kept).toHaveLength(kind === 'damaged' ? 1 : 0)
    if (kept.length) expect(await readFile(join(store.dir, kept[0]), 'utf8')).toBe('{')
  })

  it('keeps the recorded identity, so an interrupted rotation survives a damaged installation file', async () => {
    const { store } = await tempStore()
    const { installationId } = await store.ensureInstallation()
    const slot = await store.prepareCredentialWrite(installationId)
    const next = { schemaVersion: 1 as const, deviceToken: 'fixture-rotated-device-token-0002' }
    await writeFile(join(store.dir, 'credential.next-' + installationId + '-' + slot.predecessor), JSON.stringify({
      schemaVersion: 1, encryption: 'electron.safeStorage', updatedAt: new Date().toISOString(),
      ciphertextBase64: adapter().encryptString(JSON.stringify(next)).toString('base64') }))
    await writeFile(join(store.dir, 'installation.json'), '{')
    expect((await store.ensureInstallation()).installationId).toBe(installationId)
    expect(await store.readCredential(installationId)).toMatchObject({ ok: true, credential: next, pending: { disposition: 'promote' } })
    await writeFile(join(store.dir, 'credential.next-22222222-2222-4222-8222-222222222222-new'), '')
    await rm(join(store.dir, 'installation.json'))
    await expect(store.ensureInstallation()).rejects.toThrow('INSTALLATION_IDENTITY_AMBIGUOUS')
  })

  it('takes a lost identity back from the storage proof', async () => {
    const { dir } = await tempStore()
    const store = new CredentialStore(dir, adapter(), 'first-main')
    const { installationId } = await store.ensureInstallation()
    await store.checkEnrollmentStorage(installationId)
    await rm(join(store.dir, 'installation.json'))
    expect((await store.ensureInstallation()).installationId).toBe(installationId)
  })

  it('does not consume malformed ciphertext on read', async () => {
    const { dir, store } = await tempStore()
    await store.ensureReady()
    const invalid = JSON.stringify({ schemaVersion: 1, encryption: 'electron.safeStorage',
      ciphertextBase64: '????', updatedAt: new Date().toISOString() })
    const credential = join(dir, 'activation', 'credential.json')
    await writeFile(credential, invalid)
    expect(await store.readCredential()).toEqual({ok: false, reason: 'corrupt'})
    expect(await readFile(credential, 'utf8')).toBe(invalid)
  })

  it.skipIf(process.platform === 'win32')('flushes an existing slot name after interrupted preparation', async () => {
    const { store } = await tempStore()
    const { installationId } = await store.ensureInstallation()
    const slot = await store.prepareCredentialWrite(installationId)
    const originalSync = durableFile.syncDirectory
    const sync = vi.spyOn(durableFile, 'syncDirectory')
    try {
      sync.mockImplementation(async path => {
        if (path === store.dir) throw new Error('first directory flush incomplete')
        await originalSync(path)
      })
      await expect(store.prepareCredentialWrite(installationId)).rejects.toThrow()
      sync.mockReset().mockImplementation(originalSync)
      await expect(store.prepareCredentialWrite(installationId)).resolves.toEqual(slot)
      expect(sync).toHaveBeenCalledWith(store.dir)
    } finally {
      sync.mockRestore()
    }
  })

  it('recovers a verified rotation from the reserved name and keeps the V1 format', async () => {
    const { store } = await tempStore()
    const { installationId } = await store.ensureInstallation()
    const old = { schemaVersion: 1 as const, deviceToken: 'fixture-previous-device-token-0001' }
    const next = { ...old, deviceToken: 'fixture-rotated-device-token-0002' }
    await store.writeCredential(old, { schemaVersion: 1 })
    const slot = await store.prepareCredentialWrite(installationId)
    const filename = join(store.dir, 'credential.next-' + installationId + '-' + slot.predecessor)
    const wrapper = JSON.stringify({ schemaVersion: 1, encryption: 'electron.safeStorage',
      ciphertextBase64: adapter().encryptString(JSON.stringify(next)).toString('base64'), updatedAt: new Date().toISOString() })
    await writeFile(filename, wrapper)
    await store.prepareCredentialWrite(installationId)
    expect(await readFile(filename, 'utf8')).toBe(wrapper)
    expect(await store.readCredential()).toEqual({ ok: true, credential: old })
    const result = await store.readCredential(installationId)
    if (!result.ok || !result.pending) throw new Error('expected recoverable slot')
    expect(result.credential).toEqual(next)
    expect(await store.readOfflineCredential()).toBeNull()
    await store.commitVerifiedPending(result.pending)
    expect(await readFile(join(store.dir, 'credential.json'), 'utf8')).toBe(wrapper)
    await expect(readFile(filename)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await store.readCredential()).toEqual({ ok: true, credential: next })
  })

  it('keeps a readable predecessor after a torn slot, and retires reserved names on explicit reset', async () => {
    const { store } = await tempStore()
    const { installationId } = await store.ensureInstallation()
    const credential = { schemaVersion: 1 as const, deviceToken: 'fixture-previous-device-token-0001' }
    await store.writeCredential(credential, { schemaVersion: 1 })
    const slot = await store.prepareCredentialWrite(installationId)
    const pending = join(store.dir, 'credential.next-' + installationId + '-' + slot.predecessor)
    await writeFile(pending, '{')
    expect(await store.readCredential(installationId)).toMatchObject({ ok: true, credential, pending: { disposition: 'retire' } })
    await store.resetLocalActivation()
    await expect(readFile(pending)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await store.readCredential(installationId)).toEqual({ ok: false, reason: 'missing' })
    expect((await store.ensureInstallation()).installationId).toBe(installationId)
  })

  it.each(['', '{'])('requires online confirmation before restoring offline use of an unfinished rotation (%j)', async raw => {
    const { store } = await tempStore()
    const { installationId } = await store.ensureInstallation()
    const credential = { schemaVersion: 1 as const, deviceToken: 'fixture-approved-original-token-0001' }
    await store.writeCredential(credential, { schemaVersion: 1 })
    expect(await store.readOfflineCredential()).toEqual(credential)
    const slot = await store.prepareCredentialWrite(installationId)
    const path = join(store.dir, 'credential.next-' + installationId + '-' + slot.predecessor)
    await writeFile(path, raw)
    expect(await store.readOfflineCredential()).toBeNull()
    const result = await store.readCredential(installationId)
    if (!result.ok || result.pending?.disposition !== 'retire') throw new Error('expected previous credential')
    expect(result.credential).toEqual(credential)
    await store.commitVerifiedPending(result.pending)
    expect(await store.readOfflineCredential()).toEqual(credential)
    expect(await store.readCredential()).toEqual({ ok: true, credential })
  })

  it('remembers explicit cloud refusal across restart and clears it on verified metadata only', async () => {
    const { dir, store } = await tempStore()
    const credential = { schemaVersion: 1 as const, deviceToken: 'fixture-approved-original-token-0001' }
    await store.writeCredential(credential, { schemaVersion: 1, deviceId: 'lab-device', credentialVersion: 1 })
    await store.setOfflineBlocked(true)
    const reopened = new CredentialStore(dir, adapter())
    expect(await reopened.readMetadata()).toMatchObject({ offlineBlocked: true, deviceId: 'lab-device' })
    expect(await reopened.readCredential()).toEqual({ ok: true, credential })
    await reopened.updateVerifiedMetadata({ deviceId: 'lab-device', credentialVersion: 1, storeId: 'store',
      tenantId: 'tenant', storeCode: 'LAB', status: 'ACTIVE', tokenExpiresAt: '2027-01-01T00:00:00Z' })
    expect((await reopened.readMetadata())?.offlineBlocked).toBeUndefined()
  })

  it('refuses to publish a changed staged file after the verification round trip', async () => {
    const { store } = await tempStore()
    const { installationId } = await store.ensureInstallation()
    const slot = await store.prepareCredentialWrite(installationId)
    const change = join(store.dir, 'credential.next-' + installationId + '-' + slot.predecessor)
    const next = { schemaVersion: 1 as const, deviceToken: 'fixture-rotated-device-token-0002' }
    await writeFile(change, JSON.stringify({ schemaVersion: 1, encryption: 'electron.safeStorage',
      ciphertextBase64: adapter().encryptString(JSON.stringify(next)).toString('base64'), updatedAt: new Date().toISOString() }))
    const read = await store.readCredential(installationId)
    if (!read.ok || !read.pending) throw new Error('expected recoverable slot')
    await writeFile(change, 'different')
    await expect(store.commitVerifiedPending(read.pending)).rejects.toThrow('PENDING_CREDENTIAL_CHANGED')
    expect(await store.readCredential()).toEqual({ ok: false, reason: 'missing' })
  })

  it('cleans stale temp files without deleting current credential', async () => {
    const { dir, store } = await tempStore()
    await store.ensureReady()
    await writeFile(join(dir, 'activation', `credential.json.tmp-1-${Date.now() - 99_999}-abc`), 'old', 'utf8')
    await store.writeCredential(
      { schemaVersion: 1, deviceToken: 'test-device-token-value-666666666666' },
      { schemaVersion: 1 },
    )
    await store.cleanupTempFiles(1)
    expect(await store.readCredential()).toMatchObject({ ok: true })
  })
})
