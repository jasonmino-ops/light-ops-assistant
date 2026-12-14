import type { AppliedBillOffer, BillQuote } from './settlement-math'

export const DINING_PRE_BILL_WINDOW_MS = 2 * 60 * 1000
export const DINING_PRE_BILL_PURPOSE = 'DINING_PRE_BILL'
export const DINING_PRE_BILL_MAX_LINES = 200

export type PreBillReference = { requestId: string; version: number; capturedAt: string }
export type PreBillStatus = 'QUEUED' | 'SENT' | 'NOT_SENT' | 'UNKNOWN'

export type PreBillTicket = {
  billNo: string
  tableName: string
  storeName: string
  currencyCode: string
  capturedAt: string
  quote: BillQuote
  offer: AppliedBillOffer | null
  lines: { name: string; spec: string | null; quantity: number; unitPrice: string; lineAmount: string }[]
}

export function readPreBillStatus(value: unknown): PreBillStatus {
  if (value && typeof value === 'object' && 'status' in value
    && (value.status === 'QUEUED' || value.status === 'SENT' || value.status === 'NOT_SENT')) return value.status
  return 'UNKNOWN'
}

export function preBillOrderNo(requestId: unknown) {
  if (typeof requestId !== 'string') return null
  const match = /^v3-reprint:front:([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.exec(requestId)
  return match ? `prebill.${match[1].replaceAll('-', '')}` : null
}

export function readPreBillReference(value: unknown): PreBillReference | null {
  if (!value || typeof value !== 'object' || !('requestId' in value) || !preBillOrderNo(value.requestId)
    || !('version' in value) || typeof value.version !== 'number' || !Number.isSafeInteger(value.version) || value.version < 1
    || !('capturedAt' in value) || typeof value.capturedAt !== 'string') return null
  const captured = new Date(value.capturedAt)
  if (!Number.isFinite(captured.getTime()) || captured.toISOString() !== value.capturedAt) return null
  return { requestId: value.requestId as string, version: value.version, capturedAt: value.capturedAt }
}
