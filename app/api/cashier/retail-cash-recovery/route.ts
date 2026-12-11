import type { NextRequest } from 'next/server'
import { admitRetiredRetailCash, retailCashEnabledFor } from '@/lib/cashier-retail-cash-admission'
import { noStoreJson, withDesktopApiError } from '@/lib/desktop-activation/http'
import { boundedJSON } from '@/lib/retail-cash-request-body'
import { printReplacementOwner } from '@/lib/v3-print-replacement-owner'

export const runtime = 'nodejs'

export async function POST(req: NextRequest) {
  const receivedAt = new Date()
  return withDesktopApiError(async () => {
    if (!process.env.ESHOP_M1_RETAIL_CASH_ISOLATED_STORE?.trim()) return noStoreJson({ error: 'NOT_FOUND' }, { status: 404 })
    if (req.headers.get('origin') !== req.nextUrl.origin) return noStoreJson({ error: 'FORBIDDEN' }, { status: 403 })
    const owner = await printReplacementOwner(req)
    if (!owner) return noStoreJson({ error: 'OWNER_PRESENCE_REQUIRED' }, { status: 403 })
    if (!retailCashEnabledFor(owner.storeId)) return noStoreJson({ error: 'NOT_FOUND' }, { status: 404 })
    const value = await boundedJSON(req)
    if (!value || typeof value !== 'object' ||
      Object.keys(value).sort().join(',') !== 'body,confirmation,deviceId,evidenceRef,hash' ||
      typeof value.body !== 'string' || typeof value.hash !== 'string' || typeof value.deviceId !== 'string' ||
      !/^[A-Za-z0-9_-]{1,160}$/.test(value.deviceId) || typeof value.evidenceRef !== 'string' ||
      !/^[A-Za-z0-9][A-Za-z0-9._-]{7,119}$/.test(value.evidenceRef) ||
      value.confirmation !== 'ORIGINAL_CASH_AND_CUSTODY_RECONCILED') {
      return noStoreJson({ error: 'M1_CASH_RECOVERY_INVALID' }, { status: 400 })
    }
    const result = await admitRetiredRetailCash({ tenantId: owner.tenantId, storeId: owner.storeId, deviceId: value.deviceId },
      value.body, value.hash, receivedAt, owner.userId, value.evidenceRef)
    return noStoreJson(result.result, { status: result.status })
  })
}
