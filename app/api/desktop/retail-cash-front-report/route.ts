import { createHash } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getDesktopDeviceContext } from '@/lib/desktop-activation/auth'
import { noStoreJson, withDesktopApiError } from '@/lib/desktop-activation/http'
import { retailCashEnabledFor, retailCashIssuerArchive } from '@/lib/cashier-retail-cash-admission'
import { canonicalV3PrintEffectKey } from '@/lib/v3-print-identity'

export const runtime = 'nodejs'
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/

export async function POST(req: NextRequest) {
  return withDesktopApiError(async () => {
    if (!process.env.ESHOP_M1_RETAIL_CASH_ISOLATED_STORE?.trim()) return noStoreJson({ error: 'NOT_FOUND' }, { status: 404 })
    const auth = await getDesktopDeviceContext(req)
    if (!auth.ok) return noStoreJson({ error: auth.error }, { status: auth.status })
    const authScope = auth.context
    if (!retailCashEnabledFor(authScope.storeId)) return noStoreJson({ error: 'NOT_FOUND' }, { status: 404 })
    const fact = await req.json().catch(() => null)
    if (!fact || typeof fact !== 'object' ||
      Object.keys(fact).sort().join(',') !== 'executionId,orderNo,outcome,ownerEpoch,permitId,printJobId,reportVersion' ||
      !uuid.test(String(fact.permitId)) || !uuid.test(String(fact.executionId)) ||
      typeof fact.orderNo !== 'string' || !fact.orderNo.startsWith('m1-') || !uuid.test(fact.orderNo.slice(3)) ||
      !Number.isSafeInteger(fact.ownerEpoch) || fact.ownerEpoch < 1 || fact.ownerEpoch > 2_147_483_647 ||
      ![1, 2].includes(fact.reportVersion) ||
      !['CROSSED', 'FAILED_NOT_CROSSED', 'CROSSING_UNKNOWN'].includes(fact.outcome) ||
      fact.printJobId !== 'network:' + createHash('sha256').update(canonicalV3PrintEffectKey(fact.orderNo,'FRONT')).digest('hex')) {
      return noStoreJson({ error: 'M1_FRONT_REPORT_INVALID' }, { status: 400 })
    }
    const scope = { tenantId: authScope.tenantId, storeId: authScope.storeId }
    const stored = await prisma.$transaction(async tx => {
      const [permit] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT m1_retail_print.can_report_front(
        ${scope.tenantId}, ${scope.storeId}, ${authScope.deviceId}, ${fact.permitId}::uuid, ${fact.ownerEpoch}::integer
      ) AS ok`
      if (!permit?.ok) return false
      const [sale] = await tx.$queryRaw<{ id: string }[]>`SELECT sale.id FROM public."RetailCashAdmission" sale
        JOIN public."OperationLog" issuance ON issuance.id = sale."grantId" AND issuance."tenantId" = sale."tenantId"
          AND issuance."storeId" = sale."storeId" AND issuance."targetId" = sale."deviceId"
          AND issuance."actionType" = ${retailCashIssuerArchive} AND issuance.status = 'SUCCESS'
        WHERE sale."tenantId"=${scope.tenantId} AND sale."storeId"=${scope.storeId} AND sale."deviceId"=${authScope.deviceId}
        AND sale."orderNo"=${fact.orderNo} AND sale.disposition IN ('ACCEPTED','ACCEPTED_WITH_EXCEPTION')
        AND issuance."payloadSnapshot"->>'frontPermitId' = ${fact.permitId}`
      if (!sale) return false
      const id = 'm1-front-report:' + createHash('sha256').update(JSON.stringify([
        scope.tenantId,scope.storeId,authScope.deviceId,fact.executionId,fact.reportVersion,
      ])).digest('hex')
      const snapshot = { ...fact, deviceId: authScope.deviceId }
      await tx.operationLog.createMany({ skipDuplicates: true, data: { ...scope, id,
        actionType:'M1_RETAIL_FRONT_RESULT',targetType:'RetailCashAdmission',targetId:sale.id,status:'SUCCESS',
        message:fact.outcome,payloadSnapshot:snapshot } })
      const readback = await tx.operationLog.findFirst({ where: { ...scope,id,targetId:sale.id,
        actionType:'M1_RETAIL_FRONT_RESULT' }, select: { payloadSnapshot:true } })
      const original = readback?.payloadSnapshot as Record<string, unknown> | null
      return original !== null && original !== undefined &&
        Object.entries(snapshot).every(([field, value]) => original[field] === value)
    })
    return stored ? noStoreJson({ ok:true,acknowledged:true }) :
      noStoreJson({ ok:false,error:'M1_FRONT_REPORT_UNVERIFIED' }, { status:409 })
  })
}
