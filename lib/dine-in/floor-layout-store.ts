/**
 * ES-DINE-IN-FLOORPLAN-01 — read and save one store's floor plan.
 *
 * Writes only DiningFloorLayout plus one OperationLog row. It never reads or
 * changes a meal, batch, bill, sale record or a table's own fields.
 */
import { Prisma, type PrismaClient } from '@prisma/client'
import { floorLayoutFingerprint, normalizeFloorLayout, type FloorLayout } from './floor-layout'
import { DiningCommandError, asJson, iso, isUniqueViolation, type DiningActor, type DiningScope } from './types'

type Db = PrismaClient | Prisma.TransactionClient

export const FLOOR_LAYOUT_SAVED_ACTION = 'DINE_IN_FLOOR_LAYOUT_SAVED'

export type FloorLayoutView = {
  /** null: the store has never saved a plan and keeps the card view. */
  layout: FloorLayout | null
  /** 0 when nothing is saved; the next save must name this value. */
  version: number
  updatedAt: string | null
  /** UNAVAILABLE: this database has not been migrated yet. Cards keep working. */
  storage: 'READY' | 'UNAVAILABLE'
}

/** The table is missing until the migration runs; code may be deployed first. */
function storageMissing(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && (error.code === 'P2021' || error.code === 'P2022')
}

async function storeTableIds(db: Db, scope: DiningScope): Promise<Set<string>> {
  const rows = await db.diningTable.findMany({ where: { tenantId: scope.tenantId, storeId: scope.storeId }, select: { id: true } })
  return new Set(rows.map((row) => row.id))
}

function viewOf(row: { layout: unknown; version: number; updatedAt: Date } | null, tableIds: Set<string>): FloorLayoutView {
  if (!row) return { layout: null, version: 0, updatedAt: null, storage: 'READY' }
  const parsed = normalizeFloorLayout(row.layout, { knownTableIds: tableIds, dropUnknownTables: true })
  // A stored document this code cannot read is reported as no plan, never as an error page.
  return { layout: parsed.ok ? parsed.layout : null, version: row.version, updatedAt: iso(row.updatedAt), storage: 'READY' }
}

export async function readFloorLayout(db: Db, scope: DiningScope): Promise<FloorLayoutView> {
  try {
    const [row, tableIds] = await Promise.all([
      db.diningFloorLayout.findUnique({
        where: { storeId_tenantId: { storeId: scope.storeId, tenantId: scope.tenantId } },
        select: { layout: true, version: true, updatedAt: true },
      }),
      storeTableIds(db, scope),
    ])
    return viewOf(row, tableIds)
  } catch (error) {
    if (storageMissing(error)) return { layout: null, version: 0, updatedAt: null, storage: 'UNAVAILABLE' }
    throw error
  }
}

/**
 * Saves a plan when `baseVersion` is still the stored version (optimistic lock:
 * two terminals cannot silently overwrite each other). Re-sending the plan that
 * is already stored succeeds without a new version, so a retry after an unknown
 * outcome is safe.
 */
export async function saveFloorLayout(
  db: PrismaClient,
  scope: DiningScope,
  actor: DiningActor,
  input: { baseVersion: unknown; layout: unknown },
): Promise<FloorLayoutView> {
  const baseVersion = input.baseVersion
  if (typeof baseVersion !== 'number' || !Number.isInteger(baseVersion) || baseVersion < 0) throw new DiningCommandError('LAYOUT_VERSION_REQUIRED', 400)
  try {
    return await db.$transaction(async (tx) => {
      const tableIds = await storeTableIds(tx, scope)
      const parsed = normalizeFloorLayout(input.layout, { knownTableIds: tableIds })
      if (!parsed.ok) throw new DiningCommandError(parsed.code, 400)
      const layout = parsed.layout
      const key = { storeId_tenantId: { storeId: scope.storeId, tenantId: scope.tenantId } }
      const current = await tx.diningFloorLayout.findUnique({ where: key, select: { id: true, layout: true, version: true, updatedAt: true } })

      if ((current?.version ?? 0) !== baseVersion) {
        const stored = current && normalizeFloorLayout(current.layout, { knownTableIds: tableIds, dropUnknownTables: true })
        if (current && stored && stored.ok && floorLayoutFingerprint(stored.layout) === floorLayoutFingerprint(layout)) return viewOf(current, tableIds)
        throw new DiningCommandError('LAYOUT_VERSION_CONFLICT', 409, { version: current?.version ?? 0 })
      }

      let saved: { layout: unknown; version: number; updatedAt: Date }
      if (!current) {
        saved = await tx.diningFloorLayout.create({
          data: { tenantId: scope.tenantId, storeId: scope.storeId, version: 1, layout: asJson(layout), updatedByUserId: actor.userId },
          select: { layout: true, version: true, updatedAt: true },
        })
      } else {
        const updated = await tx.diningFloorLayout.updateMany({
          where: { id: current.id, version: baseVersion },
          data: { layout: asJson(layout), version: baseVersion + 1, updatedByUserId: actor.userId },
        })
        if (updated.count !== 1) throw new DiningCommandError('LAYOUT_VERSION_CONFLICT', 409, { version: current.version })
        saved = { layout, version: baseVersion + 1, updatedAt: new Date() }
      }

      await tx.operationLog.create({
        data: {
          tenantId: scope.tenantId,
          storeId: scope.storeId,
          userId: actor.userId,
          actionType: FLOOR_LAYOUT_SAVED_ACTION,
          targetType: 'DINING_FLOOR_LAYOUT',
          targetId: scope.storeId,
          status: 'SUCCESS',
          payloadSnapshot: asJson({ version: saved.version, tables: layout.tables.length, elements: layout.elements.length, canvas: layout.canvas }),
        },
      })
      return viewOf(saved, tableIds)
    })
  } catch (error) {
    if (storageMissing(error)) throw new DiningCommandError('FLOOR_LAYOUT_STORAGE_UNAVAILABLE', 503)
    // Two first saves raced on the store's unique key. If the winner stored this
    // very plan (a retry overlapping its own first attempt) it is a success;
    // otherwise the later save is a conflict.
    if (isUniqueViolation(error, 'DiningFloorLayout')) {
      const current = await readFloorLayout(db, scope).catch(() => null)
      // The input already passed validation inside the transaction, so it normalises the same way here.
      const mine = normalizeFloorLayout(input.layout)
      if (current?.layout && mine.ok && floorLayoutFingerprint(mine.layout) === floorLayoutFingerprint(current.layout)) return current
      throw new DiningCommandError('LAYOUT_VERSION_CONFLICT', 409, { version: current?.version ?? 0 })
    }
    throw error
  }
}
