/**
 * ES-DINE-IN-FLOORPLAN-01
 *
 * GET  /api/dine-in/floor-layout?storeCode=…   the store's saved floor plan (or none)
 * POST /api/dine-in/floor-layout?storeCode=…   OWNER saves the plan { baseVersion, layout }
 *
 * Presentation configuration only. Reading follows the table list's gate; saving
 * follows table maintenance (OWNER behind the new-business gate). Nothing here
 * touches a meal, bill, order or the tables themselves.
 */
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { diningActor, diningScope, loadDiningStore, requireNewBusinessGate, requireOwner, requireRecoveryGate } from '@/lib/dine-in/eligibility'
import { readFloorLayout, saveFloorLayout } from '@/lib/dine-in/floor-layout-store'
import { errorResponse, json, readBody, storeCodeFrom } from '@/lib/dine-in/http'

export async function GET(req: NextRequest) {
  try {
    const store = await loadDiningStore(storeCodeFrom(req))
    await requireRecoveryGate(req, store)
    return json(await readFloorLayout(prisma, diningScope(store)))
  } catch (error) { return errorResponse(error) }
}

export async function POST(req: NextRequest) {
  try {
    const store = await loadDiningStore(storeCodeFrom(req))
    const authorization = await requireNewBusinessGate(req, store)
    requireOwner(authorization)
    const input = await readBody(req)
    return json(await saveFloorLayout(prisma, diningScope(store), diningActor(authorization), { baseVersion: input.baseVersion, layout: input.layout }))
  } catch (error) { return errorResponse(error) }
}
