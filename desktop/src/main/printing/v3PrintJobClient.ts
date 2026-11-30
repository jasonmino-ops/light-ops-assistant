import { createHash } from 'node:crypto'
import type { ExecutionBatchProjection } from './controlPlaneClient'
import type { OutboxEntry } from './executionOutbox'
import type { PrintIntentSource } from './localFirstPrintCoordinator'
import type { PrinterRole } from './localEndpointAuthority'
import { logger } from '../logger'

type FetchLike = (input: string, init: RequestInit) => Promise<Response>
type DeliveredBase = { printJobId: string; source: PrintIntentSource; role: PrinterRole; rendererVersion: string; expiresAt: string }
export type DeliveredV3Job = DeliveredBase & ({ payloadKind: 'RAW_BYTES'; payload: Uint8Array } | { payloadKind: 'NETWORK_REQUEST'; networkRequest: unknown })
export type V3ReceiveDiagnostic = {
  operation: 'RECEIVE'
  category: 'HTTP' | 'PROTOCOL' | 'NETWORK'
  code: string
  httpStatus?: number
}
function record(value: unknown): Record<string, unknown> | null { return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null }
function safeCode(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^[A-Z0-9_:-]{1,80}$/.test(value) ? value : fallback
}

export class V3PrintJobClient {
  private readonly baseUrl: string
  public constructor(baseUrl: string, private readonly token: string, private readonly fetchImpl: FetchLike = fetch) { this.baseUrl = baseUrl.replace(/\/+$/, '') }
  public async receive(batch: ExecutionBatchProjection, role: PrinterRole): Promise<{ ok: true; job: DeliveredV3Job | null } | { ok: false; error: V3ReceiveDiagnostic }> {
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/desktop/v3-print-jobs?batchId=${encodeURIComponent(batch.id)}&role=${encodeURIComponent(role)}`, {
        method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${this.token}` },
      })
      const body = record(await response.json().catch(() => null))
      if (!response.ok) {
        const error = { operation: 'RECEIVE' as const, category: 'HTTP' as const,
          code: safeCode(body?.error, 'V3_RECEIVE_HTTP_ERROR'), httpStatus: response.status }
        logger.warn('v3-print-jobs.receive-failed', error)
        return { ok: false, error }
      }
      if (body?.ok !== true) return this.invalidReceiveResponse(response.status)
      if (body.job === null) return { ok: true, job: null }
      const job = record(body.job), intent = record(job?.intent)
      if (!job || !intent || job.printJobId !== intent.printJobId || typeof job.expiresAt !== 'string' || !Number.isFinite(Date.parse(job.expiresAt)) || intent.schemaVersion !== 3 ||
        !['LOCAL_DESKTOP', 'CLOUD_H5', 'CLOUD_THIRD_PARTY', 'CLOUD_REMOTE_REPRINT'].includes(String(intent.source)) ||
        intent.role !== role || typeof intent.rendererVersion !== 'string' || typeof intent.payloadHash !== 'string') {
        return this.invalidReceiveResponse(response.status)
      }
      const base = { printJobId: job.printJobId as string, source: intent.source as PrintIntentSource, role: intent.role as PrinterRole,
        rendererVersion: intent.rendererVersion, expiresAt: job.expiresAt }
      if (intent.payloadKind === 'RAW_BYTES' && typeof intent.payloadBase64 === 'string' && Number.isInteger(intent.byteLength)) {
        const payload = Buffer.from(intent.payloadBase64, 'base64')
        if (payload.length !== intent.byteLength || payload.toString('base64') !== intent.payloadBase64 || createHash('sha256').update(payload).digest('hex') !== intent.payloadHash) {
          return this.invalidReceiveResponse(response.status)
        }
        const delivered = { ...base, payloadKind: 'RAW_BYTES' as const, payload: new Uint8Array(payload) }
        logger.info('v3-print-jobs.receive-claimed', { operation: 'RECEIVE', status: 'CLAIMED',
          printJobId: delivered.printJobId, batchId: batch.id, source: delivered.source, role: delivered.role })
        return { ok: true, job: delivered }
      }
      if (intent.payloadKind === 'NETWORK_REQUEST' && intent.networkRequest && typeof intent.networkRequest === 'object' &&
        createHash('sha256').update(JSON.stringify(intent.networkRequest)).digest('hex') === intent.payloadHash) {
        const delivered = { ...base, payloadKind: 'NETWORK_REQUEST' as const, networkRequest: intent.networkRequest }
        logger.info('v3-print-jobs.receive-claimed', { operation: 'RECEIVE', status: 'CLAIMED',
          printJobId: delivered.printJobId, batchId: batch.id, source: delivered.source, role: delivered.role })
        return { ok: true, job: delivered }
      }
      return this.invalidReceiveResponse(response.status)
    } catch {
      const error = { operation: 'RECEIVE' as const, category: 'NETWORK' as const, code: 'V3_RECEIVE_NETWORK_ERROR' }
      logger.warn('v3-print-jobs.receive-failed', error)
      return { ok: false, error }
    }
  }
  private invalidReceiveResponse(httpStatus: number): { ok: false; error: V3ReceiveDiagnostic } {
    const error = { operation: 'RECEIVE' as const, category: 'PROTOCOL' as const,
      code: 'V3_RECEIVE_INVALID_RESPONSE', httpStatus }
    logger.warn('v3-print-jobs.receive-failed', error)
    return { ok: false, error }
  }
  public async holdLocal(input: { orderNo: string; printJobId: string; role: PrinterRole; rendererVersion: string; expiresAt: string; payload: Uint8Array }): Promise<'DURABLY_HELD' | 'DURABLY_ACCEPTED' | null> {
    try {
      const bytes = Buffer.from(input.payload)
      const response = await this.fetchImpl(`${this.baseUrl}/api/desktop/v3-print-jobs`, { method: 'POST', headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'HOLD_LOCAL', orderNo: input.orderNo, printJobId: input.printJobId, role: input.role,
          rendererVersion: input.rendererVersion, expiresAt: input.expiresAt, payloadBase64: bytes.toString('base64'), byteLength: bytes.length,
          payloadHash: createHash('sha256').update(bytes).digest('hex') }) })
      const body = record(await response.json().catch(() => null))
      return response.ok && body?.ok === true && (body.status === 'DURABLY_HELD' || body.status === 'DURABLY_ACCEPTED') ? body.status : null
    } catch { return null }
  }
  public async prepareReplacement(): Promise<{ deviceId: string; confirmationId: string } | null> {
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/desktop/v3-print-control-plane`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` },
        body: JSON.stringify({ action: 'PREPARE_PRINT_REPLACEMENT', printStartVersion: 1 }), signal: AbortSignal.timeout(5000),
      })
      const data = record(await response.json())
      const target = record(data?.target)
      if (!response.ok || data?.ok !== true || typeof target?.deviceId !== 'string' || typeof target.confirmationId !== 'string') return null
      return { deviceId: target.deviceId, confirmationId: target.confirmationId }
    } catch { return null }
  }

  public async checkOriginal(batchId: string, orderNo: string, role: PrinterRole, printJobId: string): Promise<'ELIGIBLE' | 'EXCLUDED' | 'UNAVAILABLE'> {
    const query = new URLSearchParams({ action: 'CHECK_ORIGINAL', batchId, orderNo, role, printJobId })
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/desktop/v3-print-jobs?${query}`, {
        method: 'GET', headers: { Accept: 'application/json', Authorization: `Bearer ${this.token}` },
        signal: AbortSignal.timeout(5000),
      })
      const body = record(await response.json())
      if (!response.ok || body?.ok !== true || typeof body.eligible !== 'boolean') return 'UNAVAILABLE'
      return body.eligible ? 'ELIGIBLE' : 'EXCLUDED'
    } catch {
      return 'UNAVAILABLE'
    }
  }

  public async readOperatorRecoveryProof(input: {
    orderNo: string
    originalJobId: string
    role: PrinterRole
  }): Promise<string | null> {
    try {
      const query = new URLSearchParams({
        action: 'OPERATOR_RECOVERY_PROOF',
        orderNo: input.orderNo,
        originalJobId: input.originalJobId,
        role: input.role,
        localEvidence: 'LEDGER_ABSENT',
      })
      const response = await this.fetchImpl(`${this.baseUrl}/api/desktop/v3-print-jobs?${query}`, {
        method: 'GET',
        headers: { Accept: 'application/json', Authorization: `Bearer ${this.token}` },
      })
      const body = record(await response.json().catch(() => null))
      if (!response.ok) {
        logger.info('v3-print-jobs.recovery-proof-unavailable', { originalJobId: input.originalJobId, role: input.role,
          category: 'HTTP', code: safeCode(body?.error, 'V3_OPERATOR_PROOF_HTTP_ERROR'), httpStatus: response.status })
        return null
      }
      if (body?.ok === true && typeof body.proof === 'string' && /^v3orp1\.[A-Za-z0-9_-]+\.[0-9a-f]{64}$/.test(body.proof)) {
        return body.proof
      }
      logger.info('v3-print-jobs.recovery-proof-unavailable', { originalJobId: input.originalJobId, role: input.role,
        category: 'PROTOCOL', code: 'V3_OPERATOR_PROOF_INVALID_RESPONSE', httpStatus: response.status })
      return null
    } catch {
      logger.info('v3-print-jobs.recovery-proof-unavailable', { originalJobId: input.originalJobId, role: input.role,
        category: 'NETWORK', code: 'V3_OPERATOR_PROOF_NETWORK_ERROR' })
      return null
    }
  }
  public async report(entry: OutboxEntry): Promise<boolean> {
    try {
      const response = await this.fetchImpl(`${this.baseUrl}/api/desktop/v3-print-jobs`, { method: 'POST', headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REPORT', batchId: entry.batchId, printJobId: entry.printJobId, source: entry.source, role: entry.role,
          executionId: entry.executionId, ownerEpoch: entry.ownerEpoch, outcome: entry.outcome, reportVersion: entry.factVersion }) })
      const body = record(await response.json().catch(() => null))
      return response.ok && body?.ok === true && body.acknowledged === true
    } catch { return false }
  }
}
