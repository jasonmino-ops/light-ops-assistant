import { createHash } from 'node:crypto'
import { NextRequest } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { diningScope, loadDiningStore, requireRecoveryGate } from '@/lib/dine-in/eligibility'
import { errorResponse, json, readBody, storeCodeFrom } from '@/lib/dine-in/http'
import { DiningCommandError } from '@/lib/dine-in/types'
import { enqueueV3PrintIntent } from '@/lib/v3-print-job-adapter'
import { parseV3ReprintRequest } from '@/lib/v3-print-reprint'
import { V3_PRINT_INTENT_TTL_MS } from '@/lib/v3-print-identity'

/** On-demand history uses existing print jobs and audits; it does not poll. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const store = await loadDiningStore(storeCodeFrom(req))
    await requireRecoveryGate(req, store)
    const scope = diningScope(store)
    const { id } = await params
    const meal = await prisma.diningMeal.findFirst({ where: { id, ...scope }, select: { id: true } })
    if (!meal) throw new DiningCommandError('MEAL_NOT_FOUND', 404)
    const logs = await prisma.operationLog.findMany({ where: { ...scope, actionType: 'V3_PRINT_MANUAL_REPRINT_REQUESTED', status: 'SUCCESS', AND: [
      { payloadSnapshot: { path: ['purpose'], equals: 'DINING_MENU_CHECK' } },
      { payloadSnapshot: { path: ['mealId'], equals: id } },
    ] }, orderBy: { createdAt: 'desc' }, take: 501, select: { requestId: true, createdAt: true, payloadSnapshot: true } })
    const visible = logs.slice(0, 500)
    const ids = visible.map((row) => row.requestId).filter((value): value is string => Boolean(value))
    const jobs = await prisma.eshopTrayPrintJob.findMany({ where: { ...scope, schemaVersion: 3, idempotencyKey: { in: ids } }, select: { idempotencyKey: true, status: true, completedAt: true, resultCode: true, resultStatus: true, effectBoundary: true } })
    const byId = new Map(jobs.map((job) => [job.idempotencyKey, job]))
    return json({ truncated: logs.length > 500, entries: visible.map((log) => {
      const job = log.requestId ? byId.get(log.requestId) : undefined
      const status = job?.completedAt && job.resultCode && job.status === 'SUCCEEDED' && job.resultStatus === 'CROSSED' && job.effectBoundary === 'CROSSED' ? 'SENT'
        : job?.completedAt && job.resultCode && job.status === 'FAILED' && job.resultStatus === 'FAILED_NOT_CROSSED' && job.effectBoundary === 'NOT_CROSSED' ? 'NOT_SENT' : 'UNKNOWN'
      const payload = log.payloadSnapshot as { segment?: unknown; mealVersion?: unknown } | null
      return { requestId: log.requestId, at: log.createdAt.toISOString(), status, segment: payload?.segment ?? null, mealVersion: payload?.mealVersion ?? null }
    }) })
  } catch (error) { return errorResponse(error) }
}

/** A menu check is an ordinary, audited V3 print intent, never a dining batch. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const store = await loadDiningStore(storeCodeFrom(req))
    const auth = await requireRecoveryGate(req, store)
    const scope = diningScope(store)
    const { id } = await params
    const input = await readBody(req)
    let request: ReturnType<typeof parseV3ReprintRequest>
    try { request = parseV3ReprintRequest(input.print) } catch { throw new DiningCommandError('ORDER_ITEM_INVALID', 400) }
    const menuIdentity = `menu.${request.requestId.slice('v3-reprint:kitchen:'.length).replaceAll('-', '')}`
    if (request.role !== 'KITCHEN' || request.recoveryProof || request.orderNo !== menuIdentity || typeof input.billNo !== 'string' || !Number.isInteger(input.version) || Number(input.version) < 1) throw new DiningCommandError('ORDER_ITEM_INVALID', 400)
    const billNo = input.billNo
    const candidateSegment = input.segment as { index?: unknown; total?: unknown; saleRecordId?: unknown } | undefined
    if (candidateSegment !== undefined && (!candidateSegment || typeof candidateSegment !== 'object' || Object.keys(candidateSegment).sort().join(',') !== 'index,saleRecordId,total' || !Number.isInteger(candidateSegment.index) || !Number.isInteger(candidateSegment.total) || Number(candidateSegment.index) < 1 || Number(candidateSegment.total) < Number(candidateSegment.index) || typeof candidateSegment.saleRecordId !== 'string' || !candidateSegment.saleRecordId)) throw new DiningCommandError('ORDER_ITEM_INVALID', 400)
    const segment = candidateSegment ? { index: Number(candidateSegment.index), total: Number(candidateSegment.total), saleRecordId: candidateSegment.saleRecordId as string } : undefined
    const intent = { schemaVersion: 3 as const, printJobId: request.requestId, source: 'CLOUD_REMOTE_REPRINT' as const,
      role: 'KITCHEN' as const, payloadKind: 'RAW_BYTES' as const, orderNo: request.orderNo, rendererVersion: request.rendererVersion,
      payloadBase64: request.commandStream.data, byteLength: request.commandStream.byteLength, payloadHash: request.commandStream.sha256 }
    const hash = createHash('sha256').update(JSON.stringify(intent)).digest('hex')
    const result = await prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "DiningMeal" WHERE "id" = ${id} AND "tenantId" = ${scope.tenantId} AND "storeId" = ${scope.storeId} FOR UPDATE`
      if (locked.length !== 1) throw new DiningCommandError('MEAL_NOT_FOUND', 404)
      const meal = await tx.diningMeal.findUniqueOrThrow({ where: { id } })
      if (meal.billNo !== billNo) throw new DiningCommandError('MEAL_NOT_OPEN', 409)
      const previous = await tx.eshopTrayPrintJob.findUnique({ where: { tenantId_storeId_idempotencyKey: { ...scope, idempotencyKey: request.requestId } } })
      if (previous) {
        const audit = await tx.operationLog.findFirst({ where: { ...scope, requestId: request.requestId, actionType: 'V3_PRINT_MANUAL_REPRINT_REQUESTED', targetType: 'SaleOrder', targetId: request.orderNo, status: 'SUCCESS', AND: [
          { payloadSnapshot: { path: ['purpose'], equals: 'DINING_MENU_CHECK' } },
          { payloadSnapshot: { path: ['mealId'], equals: id } },
          { payloadSnapshot: { path: ['billNo'], equals: billNo } },
        ] }, select: { id: true, payloadSnapshot: true } })
        if (previous.schemaVersion !== 3 || previous.requestHash !== hash || !audit) throw new DiningCommandError('REQUEST_KEY_REUSED', 409)
        const prior = audit.payloadSnapshot as { segment?: { index?: unknown; total?: unknown; saleRecordId?: unknown } | null } | null
        if (segment ? !prior?.segment || prior.segment.index !== segment.index || prior.segment.total !== segment.total || prior.segment.saleRecordId !== segment.saleRecordId : prior?.segment != null) throw new DiningCommandError('REQUEST_KEY_REUSED', 409)
        return { created: false, jobId: previous.id }
      }
      if (meal.state !== 'OPEN' || meal.version !== input.version) throw new DiningCommandError('MEAL_VERSION_CHANGED', 409)
      const active = await tx.saleRecord.count({ where: { ...scope, orderNo: meal.billNo, saleType: 'SALE', status: 'PENDING_PAYMENT', diningBatchId: { not: null } } })
      if (!active) throw new DiningCommandError('NOTHING_TO_RENOTIFY', 409)
      if (segment) {
        const rows = await tx.saleRecord.findMany({ where: { ...scope, orderNo: meal.billNo, saleType: 'SALE', status: 'PENDING_PAYMENT', diningBatchId: { not: null } }, select: { id: true } })
        rows.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
        if (rows.length !== segment.total || rows[Number(segment.index) - 1]?.id !== segment.saleRecordId) throw new DiningCommandError('MEAL_VERSION_CHANGED', 409)
      }
      const plane = await tx.v3PrintControlPlane.findUnique({ where: { storeId: scope.storeId }, select: { tenantId: true, mode: true } })
      if (!plane || plane.tenantId !== scope.tenantId || plane.mode !== 'V3_ACTIVE' || !store.printKitchenTicket) throw new DiningCommandError('KITCHEN_UNAVAILABLE', 409)
      const now = new Date()
      const job = await enqueueV3PrintIntent(tx as unknown as Parameters<typeof enqueueV3PrintIntent>[0], scope, intent, new Date(now.getTime() + V3_PRINT_INTENT_TTL_MS), { idempotencyConflict: 'THROW' })
      await tx.operationLog.create({ data: { ...scope, userId: auth.operatorUserId, actionType: 'V3_PRINT_MANUAL_REPRINT_REQUESTED', targetType: 'SaleOrder', targetId: request.orderNo, requestId: request.requestId, status: 'SUCCESS', message: 'Dining menu check', payloadSnapshot: { schemaVersion: 3, purpose: 'DINING_MENU_CHECK', role: 'KITCHEN', mealId: id, billNo: meal.billNo, mealVersion: meal.version, printJobId: request.requestId, segment: segment ?? null } as Prisma.InputJsonValue } })
      return { created: true, jobId: job.job.id }
    })
    return json({ ...result, requestId: request.requestId })
  } catch (error) { return errorResponse(error) }
}
