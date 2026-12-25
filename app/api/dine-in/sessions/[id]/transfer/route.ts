/**
 * POST /api/dine-in/sessions/[id]/transfer?storeCode=…
 * Body: { toTableId, expectedVersion, requestKey, kitchenAcknowledged? } — move an open
 * meal, whole, to another free table (hall or room). STAFF and OWNER.
 */
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { diningActor, diningScope, loadDiningStore, newBusinessBlockers, requireRecoveryGate } from '@/lib/dine-in/eligibility'
import { transferMeal } from '@/lib/dine-in/commands'
import { errorResponse, json, readBody, storeCodeFrom } from '@/lib/dine-in/http'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const store = await loadDiningStore(storeCodeFrom(req))
    // Authorisation first; the new-business conditions are applied inside the command,
    // after the request-key lookup, so a committed transfer can always be replayed.
    const authorization = await requireRecoveryGate(req, store)
    const input = await readBody(req)
    const { id } = await params
    return json(await transferMeal(prisma, diningScope(store), diningActor(authorization), {
      mealId: id,
      toTableId: input.toTableId,
      expectedVersion: input.expectedVersion,
      requestKey: input.requestKey,
      kitchenAcknowledged: input.kitchenAcknowledged,
      newBusinessBlockers: await newBusinessBlockers(req, store),
    }))
  } catch (error) { return errorResponse(error) }
}
