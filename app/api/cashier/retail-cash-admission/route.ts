import type { NextRequest } from 'next/server'
import { getDesktopDeviceContext } from '@/lib/desktop-activation/auth'
import { noStoreJson, withDesktopApiError } from '@/lib/desktop-activation/http'
import { admitRetailCash, readRetailCashReceipt, retailCashEnabledFor, retailCashTransactionId } from '@/lib/cashier-retail-cash-admission'

export const runtime = 'nodejs'

async function boundedJSON(req: NextRequest) {
  if (req.headers.get('content-type')?.split(';')[0] !== 'application/json') return null
  const reader = req.body?.getReader()
  if (!reader) return null
  const buffers: Uint8Array[] = []
  let bytes = 0
  for (;;) {
    const part = await reader.read()
    if (part.done) break
    bytes += part.value.byteLength
    if (bytes > 1_050_000) {
      await reader.cancel()
      return null
    }
    buffers.push(part.value)
  }
  try { return JSON.parse(Buffer.concat(buffers).toString('utf8')) } catch { return null }
}

export async function POST(req: NextRequest) {
  const receivedAt = new Date()
  return withDesktopApiError(async () => {
    if (!process.env.ESHOP_M1_RETAIL_CASH_ISOLATED_STORE?.trim()) return noStoreJson({ error: 'NOT_FOUND' }, { status: 404 })
    const auth = await getDesktopDeviceContext(req)
    if (!auth.ok) return noStoreJson({ error: auth.error }, { status: auth.status })
    if (!retailCashEnabledFor(auth.context.storeId)) return noStoreJson({ error: 'NOT_FOUND' }, { status: 404 })
    const body = await boundedJSON(req)
    if (!body || typeof body !== 'object' || Object.keys(body).sort().join(',') !== 'body,hash' ||
      typeof body.body !== 'string' || typeof body.hash !== 'string') {
      return noStoreJson({ error: 'M1_CASH_INVALID_REQUEST' }, { status: 400 })
    }
    const outcome = await admitRetailCash(auth.context, body.body, body.hash, receivedAt)
    return noStoreJson(outcome.result, { status: outcome.status })
  })
}

export async function GET(req: NextRequest) {
  return withDesktopApiError(async () => {
    if (!process.env.ESHOP_M1_RETAIL_CASH_ISOLATED_STORE?.trim()) return noStoreJson({ error: 'NOT_FOUND' }, { status: 404 })
    const auth = await getDesktopDeviceContext(req)
    if (!auth.ok) return noStoreJson({ error: auth.error }, { status: auth.status })
    if (!retailCashEnabledFor(auth.context.storeId)) return noStoreJson({ error: 'NOT_FOUND' }, { status: 404 })
    const transactionId = req.nextUrl.searchParams.get('transactionId')
    if (!transactionId || !retailCashTransactionId.test(transactionId)) return noStoreJson({ error: 'M1_CASH_INVALID_REQUEST' }, { status: 400 })
    const outcome = await readRetailCashReceipt(auth.context, transactionId)
    return noStoreJson(outcome.result, { status: outcome.status })
  })
}
