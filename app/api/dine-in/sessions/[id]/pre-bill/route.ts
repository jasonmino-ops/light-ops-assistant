import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getDiningPreBillStatus, submitDiningPreBill } from '@/lib/dine-in/commands'
import { diningActor, diningScope, loadDiningStore, requireRecoveryGate } from '@/lib/dine-in/eligibility'
import { errorResponse, json, readBody, storeCodeFrom } from '@/lib/dine-in/http'
import { readPreBillReference } from '@/lib/dine-in/pre-bill'
import { renderDiningPreBill } from '@/lib/dine-in/pre-bill-renderer'
import { DiningCommandError } from '@/lib/dine-in/types'

export const runtime = 'nodejs'

type Params = { params: Promise<{ id: string }> }

async function scopeFor(req: NextRequest) {
  const store = await loadDiningStore(storeCodeFrom(req))
  const actor = diningActor(await requireRecoveryGate(req, store))
  if (store.businessType !== 'FOOD') throw new DiningCommandError('DINE_IN_NEW_BUSINESS_UNAVAILABLE', 403)
  return { store, actor, scope: diningScope(store) }
}

export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { scope } = await scopeFor(req)
    const { id } = await params
    const query = req.nextUrl.searchParams
    if (!query.has('requestId')) return json({ capturedAt: new Date().toISOString() })
    const reference = readPreBillReference({
      requestId: query.get('requestId'), version: Number(query.get('version')), capturedAt: query.get('capturedAt'),
    })
    if (!reference) throw new DiningCommandError('ORDER_ITEM_INVALID', 400)
    return json({ status: await getDiningPreBillStatus(prisma, scope, id, reference) })
  } catch (error) { return errorResponse(error) }
}

export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { store, scope, actor } = await scopeFor(req)
    const { id } = await params
    const body = await readBody(req)
    const reference = readPreBillReference(body.reference)
    const { billNo, checkoutHandle, lang } = body
    if (Object.keys(body).sort().join(',') !== 'billNo,checkoutHandle,lang,reference'
      || !reference || typeof billNo !== 'string' || (lang !== 'zh' && lang !== 'en' && lang !== 'km')) {
      throw new DiningCommandError('ORDER_ITEM_INVALID', 400)
    }
    const status = await submitDiningPreBill(prisma, scope, actor, {
      mealId: id, billNo, storeName: store.name, currencyCode: store.currencyCode, handle: checkoutHandle, reference,
    }, lang, renderDiningPreBill)
    return json({ status })
  } catch (error) { return errorResponse(error) }
}
