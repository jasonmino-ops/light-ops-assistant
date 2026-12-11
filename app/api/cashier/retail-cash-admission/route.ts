import type { NextRequest } from 'next/server'
import { getDesktopDeviceContext } from '@/lib/desktop-activation/auth'
import { noStoreJson, withDesktopApiError } from '@/lib/desktop-activation/http'
import { admitRetailCash, readRetailCashReceipt, readRetailCashWitness, retailCashEnabledFor, retailCashTransactionId } from '@/lib/cashier-retail-cash-admission'
import { boundedJSON } from '@/lib/retail-cash-request-body'

export const runtime = 'nodejs'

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
    const checkpoint = req.nextUrl.searchParams.get('checkpoint')
    if (checkpoint === '1') {
      const after = req.nextUrl.searchParams.get('after') ?? ''
      if (after && !retailCashTransactionId.test(after)) return noStoreJson({ error: 'M1_CASH_INVALID_REQUEST' }, { status: 400 })
      return noStoreJson({ ok: true, receipts: await readRetailCashWitness(auth.context, after) })
    }
    const transactionId = req.nextUrl.searchParams.get('transactionId')
    if (!transactionId || !retailCashTransactionId.test(transactionId)) return noStoreJson({ error: 'M1_CASH_INVALID_REQUEST' }, { status: 400 })
    const outcome = await readRetailCashReceipt(auth.context, transactionId)
    return noStoreJson(outcome.result, { status: outcome.status })
  })
}
