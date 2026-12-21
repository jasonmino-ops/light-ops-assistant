/**
 * GET  /api/dine-in/tables?storeCode=…   tables with the meal currently on each, plus the first page of ended
 *                                        meals that still have a void notice to send
 * GET  /api/dine-in/tables?storeCode=…&recoverCursor=…   the next page of that list only
 * POST /api/dine-in/tables?storeCode=…   OWNER table maintenance (add / rename / hall-room / order / enable-disable)
 */
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { diningActor, diningScope, loadDiningStore, requireNewBusinessGate, requireOwner, requireRecoveryGate } from '@/lib/dine-in/eligibility'
import { listRecoverableMeals, listTables, saveTable, type DiningRecoverablePage } from '@/lib/dine-in/commands'
import { errorResponse, json, readBody, storeCodeFrom } from '@/lib/dine-in/http'

function applyFounderDisplayDecision(store: Awaited<ReturnType<typeof loadDiningStore>>, page: DiningRecoverablePage): DiningRecoverablePage {
  if (store.code !== 'STD9E5497D' || store.id !== 'cmx0882bx000902pbc3v6zx3g' || store.tenantId !== 'cmx08825r000802pbhaloyduu') {
    return page
  }
  // ES-DINE-IN-VOID-0020-FOUNDER-DISPLAY-01: Founder authorized hiding this
  // historical reminder on the overview. Keep the original failure and bill evidence.
  const items = page.items.flatMap((meal) => {
    if (meal.state !== 'CLOSED' || meal.mealId !== 'cmxd532r9000l08la1hiu4uqe' || meal.billNo !== 'S-20261207-STD9E5497D-0020') {
      return [meal]
    }
    const voidNoticeSeqs = meal.voidNoticeSeqs.filter((seq) => seq !== 6)
    return voidNoticeSeqs.length ? [{ ...meal, voidNoticeSeqs }] : []
  })
  return { ...page, items }
}

export async function GET(req: NextRequest) {
  try {
    const store = await loadDiningStore(storeCodeFrom(req))
    await requireRecoveryGate(req, store)
    const scope = diningScope(store)
    const cursor = req.nextUrl.searchParams.get('recoverCursor')
    // A following page of the recovery list: nothing else is read, and a bad cursor is an error the page sees.
    if (cursor) {
      const page = await listRecoverableMeals(prisma, scope, { cursor })
      return json({ recoverable: applyFounderDisplayDecision(store, page) })
    }
    const tables = await listTables(prisma, scope)
    // The table list must not fail because the recovery list could not be read; null tells the page it is unknown.
    const recoverable = await listRecoverableMeals(prisma, scope).catch((error) => { console.error('[dine-in] recoverable meals unavailable', error); return null })
    return json({ tables, recoverable: recoverable && applyFounderDisplayDecision(store, recoverable) })
  } catch (error) { return errorResponse(error) }
}

export async function POST(req: NextRequest) {
  try {
    const store = await loadDiningStore(storeCodeFrom(req))
    // Table maintenance prepares new business, so it sits behind the same gate.
    const authorization = await requireNewBusinessGate(req, store)
    requireOwner(authorization)
    const input = await readBody(req)
    const table = await saveTable(prisma, diningScope(store), diningActor(authorization), {
      tableId: input.tableId, name: input.name, areaKind: input.areaKind, sortOrder: input.sortOrder, isActive: input.isActive,
    })
    return json({ table }, input.tableId === undefined ? 201 : 200)
  } catch (error) { return errorResponse(error) }
}
