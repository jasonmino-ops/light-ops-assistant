import { NextRequest } from 'next/server'
import { resolveManualVoidNotice } from '@/lib/dine-in/commands'
import { diningActor, diningScope, loadDiningStore, requireRecoveryGate } from '@/lib/dine-in/eligibility'
import { errorResponse, json, readBody, storeCodeFrom } from '@/lib/dine-in/http'
import { DiningCommandError } from '@/lib/dine-in/types'
import { prisma } from '@/lib/prisma'
import { verifySession } from '@/lib/session'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const origin = req.headers.get('origin')
    const fetchSite = req.headers.get('sec-fetch-site')
    if (origin !== req.nextUrl.origin || (fetchSite && fetchSite !== 'same-origin')) {
      throw new DiningCommandError('ORIGIN_REJECTED', 403)
    }
    const mediaType = req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase()
    if (mediaType !== 'application/json') throw new DiningCommandError('INVALID_JSON', 415)
    const store = await loadDiningStore(storeCodeFrom(req))
    const authorization = await requireRecoveryGate(req, store)
    const token = req.cookies.get('auth-session')?.value
    const session = token ? verifySession(token) : null
    // Shared Desktop devices can mint standard OWNER sessions. Only a signed STAFF
    // session identifies a person here; Ops delegation may also look like an OWNER.
    if (authorization.source !== 'ACCOUNT' || session?.role !== 'STAFF' || session.opsRole ||
        session.tenantId !== store.tenantId || session.userId !== authorization.operatorUserId) {
      throw new DiningCommandError('MANUAL_VOID_ACCOUNT_REQUIRED', 403)
    }
    const { id } = await params
    const { batchId, confirmed } = await readBody(req)
    return json(await resolveManualVoidNotice(prisma, diningScope(store), diningActor(authorization), { mealId: id, batchId, confirmed }))
  } catch (error) { return errorResponse(error) }
}
