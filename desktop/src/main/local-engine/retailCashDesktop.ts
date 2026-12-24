import { app, BrowserWindow, dialog, ipcMain, safeStorage, session } from 'electron'
import { createHash, createPublicKey, randomUUID } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { CredentialStore } from '../activation/credentialStore'
import type { ActivationMetadataV1, PublicDeviceIdentity } from '../activation/activationTypes'
import { CashTransactionStore, type CashLedgerDatabase } from './cashTransactionStore'
import { CashWitnessFile } from './cashWitnessFile'
import { RetailCashCustody } from './retailCashCustody'
import {
  bindVerifiedRetailCashCatalog, retailKhrDue, verifyRetailCashGrant, type RetailCashCatalog,
} from './retailCashGrant'
import { V3PrintingRuntime } from '../printing/v3PrintingRuntime'
import { V3ControlPlaneRuntime } from '../printing/controlPlaneRuntime'
import { V3ControlPlaneClient } from '../printing/controlPlaneClient'
import { verifyRetailFrontPermit } from './retailFrontPermit'
import { RetailCashClock, type RetailClockAnchor } from './retailCashClock'
import { readStoredCashFact, type CashFact, type CashLine, type CashScope } from '../../shared/cashTransaction'

type SqliteDatabase = CashLedgerDatabase & { close(): void }
type Provision = { credentialDigest: string; settings?: RetailCashDeskSettings; signed: string; catalog: RetailCashCatalog; serverAt: number; clock: RetailClockAnchor; front?: string | null }
type VerifiedBundle = ReturnType<RetailCashDesktop['verify']>
type IssuerPin = Readonly<{ issuerKeyId: string; publicKey: string }>
export type RetailCashDeskSettings = Readonly<{ rate: number; shiftStart: string }>
type Attempt = { id: string; request: string; fact: CashFact }
const infoChannel = 'eshop:m1-retail-cash:info'
const checkoutChannel = 'eshop:m1-retail-cash:checkout'
const reconcileChannel = 'eshop:m1-retail-cash:reconcile'
const maxBundleBytes = 3_000_000

export class RetailCashDesktop {
  private readonly base = join(app.getPath('userData'), 'm1-retail-cash')
  private window?: BrowserWindow
  private refreshing = false
  private checkedEnrollment?: string
  private attempt?: Attempt

  constructor(private readonly origin: string, private readonly credentials: CredentialStore, private readonly issuer?: IssuerPin) {}

  static fromPackagedPolicy(baseUrl: string, credentials: CredentialStore) {
    const policyPath = join(__dirname, 'm1-cash-policy.json')
    if (!existsSync(policyPath)) return null
    const { origin, issuerKeyId, publicKey } = JSON.parse(readFileSync(policyPath, 'utf8'))
    if (typeof origin !== 'string' || origin !== new URL(baseUrl).origin || new URL(origin).protocol !== 'https:' ||
      typeof issuerKeyId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(issuerKeyId) ||
      typeof publicKey !== 'string' || createPublicKey(publicKey).asymmetricKeyType !== 'ed25519') return null
    return new RetailCashDesktop(origin, credentials, { issuerKeyId, publicKey })
  }

  private bundlePath() { return join(this.base, 'provision.bin') }

  private activateSafeStorage() {
    if (!safeStorage.isEncryptionAvailable() ||
        (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')) {
      throw new Error('M1_CASH_STORAGE_UNAVAILABLE')
    }
  }

  private save(provision: Provision) {
    this.activateSafeStorage()
    mkdirSync(this.base, { recursive: true, mode: 0o700 })
    const bytes = safeStorage.encryptString(JSON.stringify(provision))
    if (bytes.length > maxBundleBytes) throw new Error('M1_CASH_CATALOG_TOO_LARGE')
    const target = this.bundlePath()
    const temporary = target + '.next-' + randomUUID()
    const fd = openSync(temporary, 'wx', 0o600)
    try { writeFileSync(fd, bytes); fsyncSync(fd) } finally { closeSync(fd) }
    renameSync(temporary, target)
    const current = openSync(target, 'r+')
    try { fsyncSync(current) } finally { closeSync(current) }
    if (process.platform !== 'win32') {
      const parent = openSync(this.base, 'r')
      try { fsyncSync(parent) } finally { closeSync(parent) }
    }
  }

  private read(): Provision | null {
    if (!existsSync(this.bundlePath())) return null
    this.activateSafeStorage()
    const bytes = readFileSync(this.bundlePath())
    if (!bytes.length || bytes.length > maxBundleBytes) return null
    return JSON.parse(safeStorage.decryptString(bytes))
  }

  private verify(bundle: Provision, metadata: ActivationMetadataV1, now: number) {
    const keyId = this.issuer?.issuerKeyId ?? process.env.ESHOP_M1_RETAIL_CASH_ISSUER_KEY_ID?.trim()
    const publicKey = this.issuer?.publicKey ?? process.env.ESHOP_M1_RETAIL_CASH_PUBLIC_KEY?.trim()
    if (!keyId || !publicKey || typeof bundle.signed !== 'string' || bundle.signed.length > 8192 ||
      !metadata.deviceId || !metadata.credentialVersion || !metadata.tokenExpiresAt ||
      !bundle.clock || bundle.clock.serverTime !== bundle.serverAt || Date.parse(metadata.tokenExpiresAt) <= now) {
      throw new Error('M1_CASH_NO_TRUSTED_ENROLLMENT')
    }
    const claims = JSON.parse(Buffer.from(bundle.signed.split('.')[1], 'base64url').toString('utf8'))
    if (claims.notBefore !== bundle.serverAt || !bundle.catalog) throw new Error('M1_CASH_INVALID_ENROLLMENT')
    const scope = { tenantId: bundle.catalog.tenantId, storeId: bundle.catalog.storeId, deviceId: metadata.deviceId }
    const grant = verifyRetailCashGrant(bundle.signed, new Map([[keyId, createPublicKey(publicKey)]]), {
      ...scope, operatorId: claims.operatorId, tokenVersion: metadata.credentialVersion, policyGeneration: 1,
      confirmedRevoked: false, trustedNow: now, trustedClockFloor: bundle.clock.seenFloor,
      grantNotBeforeFloor: bundle.serverAt,
    })
    return { scope, grant, verifyFact: bindVerifiedRetailCashCatalog(bundle.catalog, grant) }
  }

  private openLedger(scope: CashScope) {
    const ledgerId = createHash('sha256').update(JSON.stringify(scope)).digest('hex')
    const folder = join(this.base, ledgerId)
    mkdirSync(folder, { recursive: true, mode: 0o700 })
    const Driver = require('better-sqlite3') as new (path: string, options: {timeout: number}) => SqliteDatabase
    const db = new Driver(join(folder, 'cash.sqlite'), { timeout: 2_000 })
    try {
      db.exec('PRAGMA journal_mode=WAL')
      return { db, ledger: new CashTransactionStore(db, new CashWitnessFile(folder), scope, ledgerId) }
    } catch (error) { db.close(); throw error }
  }

  private recoveryHold(scope: CashScope) {
    return join(this.base, createHash('sha256').update(JSON.stringify(scope)).digest('hex') + '.recovery-hold')
  }

  private openCustody(scope: CashScope, online = false) {
    const marker = this.recoveryHold(scope) + '.custody-enrolled'
    const tracked = existsSync(marker)
    const custody = RetailCashCustody.fromConfiguredStorage(app.getPath('userData'), scope, online && !tracked)
    if (tracked && !custody) throw new Error('M1_CUSTODY_CONFIGURATION_MISSING')
    if (custody && !tracked && online) this.persistRecoveryGuard(marker, 'CUSTODY_ENROLLED')
    return custody
  }

  private persistRecoveryGuard(path: string, reason: string) {
    mkdirSync(this.base, { recursive: true, mode: 0o700 })
    const fd = openSync(path, 'w', 0o600)
    try { writeFileSync(fd, reason); fsyncSync(fd) } finally { closeSync(fd) }
  }

  private async verifyCloudWitness(scope: CashScope, headers: Record<string, string>, db: SqliteDatabase | null) {
    let after = ''
    for (;;) {
      const url = new URL('/api/cashier/retail-cash-admission', this.origin)
      url.searchParams.set('checkpoint', '1')
      if (after) url.searchParams.set('after', after)
      const res = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(8_000) })
      if (!res.ok) throw new Error('M1_CASH_CLOUD_WITNESS_UNAVAILABLE')
      const result = await res.json() as { ok?: boolean; receipts?: unknown }
      if (result.ok !== true || !Array.isArray(result.receipts) || result.receipts.length > 128) {
        throw new Error('M1_CASH_CLOUD_WITNESS_INVALID')
      }
      for (const witness of result.receipts) {
        if (!witness || typeof witness.transactionId !== 'string' || witness.transactionId <= after ||
            !/^[a-zA-Z0-9._:-]{1,128}$/.test(witness.transactionId) ||
            typeof witness.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(witness.fingerprint)) {
          throw new Error('M1_CASH_CLOUD_WITNESS_INVALID')
        }
        const local = db?.prepare('SELECT body, hash FROM sale WHERE id=?').get(witness.transactionId)
        let matches = false
        if (local && local.hash === witness.fingerprint) {
          try {
            matches = readStoredCashFact(String(local.body), witness.fingerprint, scope).transactionId === witness.transactionId
          } catch { /* A corrupt local fact does not satisfy the cloud witness. */ }
        }
        if (!matches) {
          this.persistRecoveryGuard(this.recoveryHold(scope), 'CLOUD_FACT_NOT_IN_LOCAL_LEDGER')
          throw new Error('M1_CASH_ROLLBACK_DETECTED')
        }
        after = witness.transactionId
      }
      if (result.receipts.length < 128) return
    }
  }

  private checkCustody(db: SqliteDatabase, ledger: CashTransactionStore, custody: RetailCashCustody, now: number) {
    ledger.auditIntegrity()
    const backedUp = custody.assertCurrent(sequence => {
      const row = db.prepare('SELECT body, hash FROM sale WHERE seq=?').get(sequence)
      return row && { body: String(row.body), fingerprint: String(row.hash) }
    }, now)
    const pending = db.prepare('SELECT seq, id, body, hash FROM sale WHERE seq>? ORDER BY seq').all(backedUp)
    for (const row of pending) {
      const fingerprint = String(row.hash)
      if (ledger.getStatus({ transactionId: String(row.id), fingerprint }).status !== 'COMMITTED') {
        throw new Error('M1_CUSTODY_COMMIT_UNVERIFIED')
      }
      custody.append({ sequence: Number(row.seq), body: String(row.body), fingerprint })
    }
  }

  async provisionAndSync(device: PublicDeviceIdentity, settings?: RetailCashDeskSettings, endpoint?: string) {
    if (this.refreshing || this.window) return
    this.refreshing = true
    try {
      const credential = await this.credentials.readCredential()
      if (!credential.ok) return
      const headers = { Authorization: 'Bearer ' + credential.credential.deviceToken }
      const scope = { tenantId: device.tenantId, storeId: device.storeId, deviceId: device.deviceId }
      const enrollmentKey = JSON.stringify([scope, device.credentialVersion])
      if (this.checkedEnrollment !== enrollmentKey || existsSync(this.recoveryHold(scope))) {
        const folderId = createHash('sha256').update(JSON.stringify(scope)).digest('hex')
        const existing = existsSync(join(this.base, folderId, 'cash.sqlite')) ? this.openLedger(scope) : null
        try {
          await this.verifyCloudWitness(scope, headers, existing?.db ?? null)
          const custody = this.openCustody(scope, true)
          if (custody) {
            if (existing) this.checkCustody(existing.db, existing.ledger, custody, Date.now())
            else custody.assertCurrent(() => undefined, Date.now())
          }
          if (existsSync(this.recoveryHold(scope))) unlinkSync(this.recoveryHold(scope))
          this.checkedEnrollment = enrollmentKey
        } finally { existing?.db.close() }
      }
      await this.sync(scope, headers)
      if (!settings) return
      const credentialDigest = createHash('sha256').update(credential.credential.deviceToken).digest('hex')
      const cookies = await session.defaultSession.cookies.get({ url: this.origin, name: 'auth-session' })
      if (cookies.length !== 1) return
      const current = this.read()
      if (current) {
        try {
          const now = new RetailCashClock(current.clock).read()
          const verified = this.verify(current, { schemaVersion: 1, deviceId: device.deviceId,
            credentialVersion: device.credentialVersion, tokenExpiresAt: device.tokenExpiresAt }, now)
          const front = verifyRetailFrontPermit(current.front, scope, device.credentialVersion, now, this.issuer)
          if (current.credentialDigest === credentialDigest && current.settings?.shiftStart === settings.shiftStart &&
            current.catalog.khrExchangeRate === settings.rate && verified.grant.notAfter - now > 60 * 60_000 &&
            (!endpoint || (front?.endpointKey === endpoint && front.notAfter - now > 15 * 60_000))) return
        } catch { /* Sealed older or expired state is refreshed only from a valid issuer response. */ }
      }
      const response = await fetch(new URL('/api/desktop/retail-cash-grant', this.origin), {
        method: 'POST', headers: { ...headers, Cookie: 'auth-session=' + cookies[0].value,
          'x-eshop-m1-cash-rate': String(settings.rate), 'x-eshop-m1-shift-start': settings.shiftStart,
          ...(endpoint && { 'x-eshop-m1-front-endpoint': endpoint }),
        },
        redirect: 'error', signal: AbortSignal.timeout(8_000),
      })
      if (!response.ok) return
      const packet = await response.json() as Omit<Provision, 'clock' | 'credentialDigest' | 'settings'>
      if (!Number.isSafeInteger(packet.serverAt) || packet.serverAt <= 0) return
      const clock = { serverTime: packet.serverAt, observedWall: Date.now(), seenFloor: packet.serverAt }
      const candidate = { ...packet, credentialDigest, settings, clock }
      const checked = this.verify(candidate, { schemaVersion: 1, deviceId: device.deviceId,
        credentialVersion: device.credentialVersion, tokenExpiresAt: device.tokenExpiresAt }, packet.serverAt)
      if (checked.scope.tenantId !== device.tenantId || checked.scope.storeId !== device.storeId ||
          (current && current.clock.seenFloor > packet.serverAt)) return
      this.save(candidate)
    } finally { this.refreshing = false }
  }

  private async sync(scope: CashScope, headers: Record<string, string>) {
    const folderId = createHash('sha256').update(JSON.stringify(scope)).digest('hex')
    if (!existsSync(join(this.base, folderId, 'cash.sqlite'))) return
    const { db, ledger } = this.openLedger(scope)
    try {
      const pending = db.prepare("SELECT sale.id, sale.body, sale.hash FROM sale JOIN sync_outbox ON sync_outbox.sale_id = sale.id WHERE sync_outbox.state='PENDING' ORDER BY sale.seq LIMIT 100").all()
      for (const row of pending) {
        const id = String(row.id), body = String(row.body), hash = String(row.hash)
        if (ledger.getStatus({ transactionId: id, fingerprint: hash }).status !== 'COMMITTED') break
        const response = await fetch(new URL('/api/cashier/retail-cash-admission', this.origin), {
          method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
          redirect: 'error', signal: AbortSignal.timeout(10_000), body: JSON.stringify({ body, hash }),
        })
        const result = await response.json().catch(() => null) as {
          ok?: boolean; error?: string; contentHash?: string; disposition?: string
        } | null
        if (response.status === 409 && (result?.error === 'M1_CASH_IDENTITY_CONFLICT' ||
            result?.error === 'M1_CASH_RECEIPT_ID_CONFLICT')) {
          db.prepare("UPDATE sync_outbox SET state='QUARANTINED' WHERE sale_id=? AND hash=? AND state='PENDING'").run(id, hash)
          continue
        }
        if (!response.ok || !result?.ok || result.contentHash !== hash ||
            !['ACCEPTED', 'ACCEPTED_WITH_EXCEPTION'].includes(result.disposition ?? '')) break
        db.prepare("UPDATE sync_outbox SET state='ADMITTED' WHERE sale_id=? AND hash=? AND state='PENDING'").run(id,hash)
      }
    } finally { db.close() }
  }

  async isIssuerReachable(): Promise<boolean> {
    // Reachability alone grants no authority. Only the regular credentialed verifier decides.
    try {
      const response = await fetch(new URL('/api/desktop/device/status', this.origin), {
        credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(4_000),
      })
      await response.body?.cancel()
      return [200, 401, 403].includes(response.status)
    } catch { return false }
  }

  focusOfflineWindow(): boolean {
    const win = this.window
    if (!win || win.isDestroyed()) return false
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
    return true
  }

  async openOffline(onClosed: () => void, onResume?: () => void): Promise<boolean> {
    if (this.window || this.refreshing) return false
    const metadata = await this.credentials.readMetadata()
    if (!metadata || metadata.offlineBlocked) return false
    const credential = await this.credentials.readOfflineCredential()
    if (!credential) return false
    const bundle = this.read()
    if (!bundle ||
        createHash('sha256').update(credential.deviceToken).digest('hex') !== bundle.credentialDigest) return false
    const clock = new RetailCashClock(bundle.clock)
    const openedAt = clock.read()
    const enrollment = this.verify(bundle, metadata, openedAt)
    if (existsSync(this.recoveryHold(enrollment.scope))) throw new Error('M1_CASH_ROLLBACK_DETECTED')
    const custody = this.openCustody(enrollment.scope)
    const { db, ledger } = this.openLedger(enrollment.scope)
    try {
      if (custody) this.checkCustody(db, ledger, custody, openedAt)
      this.save({ ...bundle, clock: clock.advance(openedAt) })
    } catch (error) { db.close(); throw error }
    const page = join(__dirname, '../../renderer/m1-retail-cash/index.html')
    const win = new BrowserWindow({ width: 960, height: 740, show: false,
      webPreferences: { preload: join(__dirname, '../../preload/retailCashPreload.js'), sandbox: true,
        nodeIntegration: false, contextIsolation: true, webSecurity: true } })
    this.window = win
    let resume = false
    let closing = false
    let reconciling = false
    let printer: V3PrintingRuntime | null = null
    const readPermit = () => this.window === win && !closing
      ? verifyRetailFrontPermit(bundle.front, enrollment.scope, enrollment.grant.tokenVersion, clock.read(), this.issuer) : null
    try {
      const controlPlane = new V3ControlPlaneRuntime(
        new V3ControlPlaneClient(this.origin, credential.deviceToken),
        enrollment.scope.deviceId,
      )
      printer = await V3PrintingRuntime.open({ userDataPath: app.getPath('userData'), controlPlane,
        storeId: enrollment.scope.storeId, deviceId: enrollment.scope.deviceId, storeCode: metadata.storeCodeHint })
    } catch {
      // An unreadable execution ledger never grants permission to print.
    }
    const reconnect = onResume ? setInterval(() => {
      if (closing) return
      void this.isIssuerReachable().then(reachable => {
        if (closing || !reachable) return
        resume = true
        closing = true
        win.close()
      })
    }, 12_000) : null
    const allowed = (event: Electron.IpcMainInvokeEvent) =>
      event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame &&
      event.senderFrame?.url === pathToFileURL(page).href
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', event => event.preventDefault())
    win.webContents.on('will-redirect', event => event.preventDefault())
    win.once('closed', () => {
      if (reconnect) clearInterval(reconnect)
      closing = true
      ipcMain.removeHandler(infoChannel)
      ipcMain.removeHandler(checkoutChannel)
      ipcMain.removeHandler(reconcileChannel)
      this.window = undefined
      this.attempt = undefined
      void (async () => {
        try { await printer?.close() } finally {
          db.close()
          if (resume && onResume) onResume()
          else onClosed()
        }
      })().catch(() => {})
    })
    const witness = new CashWitnessFile(join(this.base, createHash('sha256').update(JSON.stringify(enrollment.scope)).digest('hex')))
    const recoverableAttempt = () => {
      const pending = witness.load()?.pending
      return pending && ledger.getStatus(pending).status === 'RECONCILIATION_REQUIRED' ? pending : null
    }
    ipcMain.handle(infoChannel, event => {
      if (!allowed(event)) throw new Error('M1_CASH_IPC_DENIED')
      const latest = db.prepare('SELECT receipt_no FROM sale ORDER BY seq DESC LIMIT 1').get()
      return { rows: bundle.catalog.rows, last: latest?.receipt_no, exchangeRate: bundle.catalog.khrExchangeRate,
        reconciliation: recoverableAttempt()?.receiptNo ?? null }
    })
    ipcMain.handle(reconcileChannel, async event => {
      if (!allowed(event) || closing || reconciling) throw new Error('M1_CASH_IPC_DENIED')
      const pending = recoverableAttempt()
      if (!pending) return { status: 'COMMIT_UNKNOWN' }
      reconciling = true
      try {
        const before = clock.read()
        this.verify(bundle, metadata, before)
        const answer = await dialog.showMessageBox(win, { type: 'warning', title: '核对未入账现金',
          message: '请现场核对收据 ' + pending.receiptNo,
          detail: '只有确认未收取现金，或已将整笔现金退回给顾客，方可解除。无法确认时请保留待核。',
          buttons: ['保留待核', '确认无现金留存'], defaultId: 0, cancelId: 0, noLink: true })
        if (answer.response !== 1 || closing) return { status: 'RECONCILIATION_REQUIRED' }
        const now = clock.read()
        this.verify(bundle, metadata, now)
        this.save({ ...bundle, clock: clock.advance(now) })
        const result = ledger.reconcileUncommitted(pending, { operatorId: enrollment.grant.operatorId,
          occurredAt: new Date(now).toISOString(), reference: 'NO_CASH_RETAINED_AFTER_OPERATOR_CHECK' })
        if (result.status === 'RECONCILED_NO_SALE') this.attempt = undefined
        return result
      } finally { reconciling = false }
    })
    ipcMain.handle(checkoutChannel, async (event, input: unknown) => {
      if (!allowed(event) || closing || reconciling) throw new Error('M1_CASH_IPC_DENIED')
      const trustedNow = clock.read()
      this.verify(bundle, metadata, trustedNow)
      const request = JSON.stringify(input)
      const data = input as { attempt?: string }
      if (!data || typeof data.attempt !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(data.attempt)) throw new Error('M1_CASH_INVALID_REQUEST')
      const existing = this.attempt?.id === data.attempt ? this.attempt : undefined
      const id = 'm1-' + data.attempt
      if (existing && existing.request !== request) throw new Error('M1_CASH_ATTEMPT_CHANGED')
      const durable = db.prepare('SELECT seq, body, hash FROM sale WHERE id=?').get(id)
      if (durable) {
        const fingerprint = String(durable.hash)
        const fact = readStoredCashFact(String(durable.body), fingerprint, enrollment.scope)
        const value = input as { items?: unknown; currency?: unknown; tender?: unknown }
        const rows = Array.isArray(value.items) ? value.items : []
        if (value.tender !== fact.cash.tenderedMinor || value.currency !== fact.cash.tenderCurrency ||
          rows.length !== fact.lines.length || fact.lines.some((line, index) => {
            const row = rows[index]
            return row?.id !== line.productId || row?.unit !== line.unit || row?.quantityHundredths !== line.quantityHundredths
          })) throw new Error('M1_CASH_ATTEMPT_CHANGED')
        const status = ledger.getStatus({ transactionId: id, fingerprint })
        if (custody && status.status === 'COMMITTED') {
          try { custody.append({ sequence: Number(durable.seq), body: String(durable.body), fingerprint }) }
          catch { return { status: 'COMMIT_UNKNOWN' } }
        }
        if (status.status === 'COMMITTED' && this.attempt?.id === data.attempt) this.attempt = undefined
        const handedOff = db.prepare('SELECT state FROM print_intent WHERE sale_id=?').get(id)?.state === 'HANDED_OFF'
        const print = printer
          ? await printer.retailFrontStatus(fact.receiptNo) ?? (handedOff ? 'CROSSING_UNKNOWN' : 'PENDING')
          : 'CROSSING_UNKNOWN'
        return { ...status, print }
      }
      if (witness.load()?.pending) return { status: 'RECONCILIATION_REQUIRED', reconciliation: recoverableAttempt()?.receiptNo ?? null }
      if (this.attempt && !existing) return { status: 'COMMIT_UNKNOWN' }
      if (custody) {
        const head = db.prepare('SELECT MAX(seq) AS seq FROM sale').get()
        custody.assertNoLaterReceipt(Number(head?.seq ?? 0))
      }
      let fact: CashFact
      try { fact = existing?.fact ?? this.composeFact(input, bundle, enrollment, trustedNow, id) }
      catch { return { status: 'REJECTED_BEFORE_COMMIT' } }
      this.save({ ...bundle, clock: clock.advance(trustedNow) })
      const validated = enrollment.verifyFact(fact, trustedNow)
      if (!existing) this.attempt = { id: data.attempt, request, fact }
      const committed = ledger.commit(validated.fact)
      if (custody && committed.status === 'COMMITTED') {
        try {
          custody.append({ sequence: committed.receipt.sequence, body: validated.body, fingerprint: validated.fingerprint })
        } catch { return { status: 'COMMIT_UNKNOWN' } }
      }
      if (committed.status !== 'COMMIT_UNKNOWN' && committed.status !== 'RECONCILIATION_REQUIRED') {
        this.attempt = undefined
      }
      let print = 'PENDING'
      if (committed.status === 'COMMITTED' && printer && metadata.storeCodeHint) {
        try {
          print = await printer.executeRetailFront(validated.fact, metadata.storeCodeHint, readPermit, () => {
            const result = db.prepare("UPDATE print_intent SET state='HANDED_OFF' WHERE sale_id=? AND hash=? AND state='PENDING'")
              .run(fact.transactionId, validated.fingerprint) as { changes: number }
            if (result.changes !== 1) throw new Error('M1_FRONT_INTENT_ALREADY_HANDED_OFF')
          })
        } catch {
          print = 'PENDING'
        }
      }
      return { ...committed, print, reconciliation: recoverableAttempt()?.receiptNo ?? null }
    })
    try { await win.loadFile(page); win.show(); return true }
    catch (error) { win.destroy(); throw error }
  }

  private composeFact(input: unknown, bundle: Provision, enrollment: VerifiedBundle, at: number, id: string): CashFact {
    const value = input as { items?: unknown; tender?: unknown; currency?: unknown }
    if (!value || !Array.isArray(value.items) || !value.items.length || value.items.length > 100 ||
      typeof value.tender !== 'number' || !Number.isSafeInteger(value.tender) || value.tender < 0 ||
      (value.currency !== 'USD' && value.currency !== 'KHR')) throw new Error('M1_CASH_INVALID_REQUEST')
    const products = new Map(bundle.catalog.rows.map(row => [row.id, row]))
    const lines: CashLine[] = value.items.map(({ id, unit, quantityHundredths }) => {
      const item = products.get(id)
      if (!item || (unit !== 'MAIN' && unit !== 'AUX') || !Number.isSafeInteger(quantityHundredths) ||
        quantityHundredths <= 0 || quantityHundredths > 100_000) throw new Error('M1_CASH_INVALID_ITEM')
      const selected = unit === 'AUX' ? item.auxiliary : { barcode: item.mainBarcode, unitName: item.mainUnitName,
        unitPriceMinor: item.mainUnitPriceMinor, conversionFactor: 1 }
      if (!selected || (unit === 'AUX' && quantityHundredths % 100 !== 0)) throw new Error('M1_CASH_INVALID_UNIT')
      return { productId: item.id, name: item.name, spec: item.spec || null, unit,
        barcode: selected.barcode, unitName: selected.unitName, quantityHundredths,
        conversionFactor: selected.conversionFactor, baseQuantityHundredths: quantityHundredths * selected.conversionFactor,
        unitPriceMinor: selected.unitPriceMinor,
        lineTotalMinor: Number((BigInt(quantityHundredths) * BigInt(selected.unitPriceMinor) + BigInt(50)) / BigInt(100)) }
    })
    const totalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0)
    const khr = value.currency === 'KHR'
    const due = khr ? retailKhrDue(totalMinor, bundle.catalog.khrExchangeRate) : totalMinor
    if (value.tender < due) throw new Error('M1_CASH_INSUFFICIENT_TENDER')
    const { grant, scope } = enrollment
    return { ...scope, contractVersion: 1, transactionId: id, receiptNo: id,
      operatorId: grant.operatorId, grantId: grant.id, catalogVersion: grant.catalogVersion,
      ruleVersion: grant.ruleVersion, shiftId: grant.shiftId, occurredAt: new Date(at).toISOString(), currency: 'USD',
      lines, totalMinor, cash: { method: 'CASH', tenderCurrency: value.currency, dueTenderMinor: due,
        tenderedMinor: value.tender, changeMinor: value.tender - due,
        settledMinor: totalMinor, exchangeRate: khr ? bundle.catalog.khrExchangeRate : null } }
  }
}
