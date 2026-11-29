// Category display order shared by the OWNER category manager.
// Readers (products page, cashier, H5 menu) already order by
// `sortOrder asc, name asc`; this module only writes `sortOrder`.
// No schema change: `ProductCategory.sortOrder` exists since 20260419000000.

export const CATEGORY_SORT_STEP = 10
export const CATEGORY_REORDER_MAX_ITEMS = 500

type SiblingWhere = { tenantId: string; parentId: string | null }

/** Display order used by every reader; id makes equal (sortOrder, name) deterministic. */
export const CATEGORY_ORDER_BY: [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }] = [
  { sortOrder: 'asc' },
  { name: 'asc' },
  { id: 'asc' },
]

/** Interactive-transaction client used by the reorder write. */
export type CategoryOrderTx = {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>
  productCategory: {
    findMany(args: {
      where: SiblingWhere
      select: { id: true; sortOrder: true }
      orderBy: typeof CATEGORY_ORDER_BY
    }): Promise<Array<{ id: string; sortOrder: number }>>
    updateMany(args: {
      where: { id: string; tenantId: string; parentId: string | null; sortOrder: number }
      data: { sortOrder: number }
    }): Promise<{ count: number }>
  }
}

export type CategoryOrderDb = {
  productCategory: {
    aggregate(args: {
      where: SiblingWhere & { id?: { not: string } }
      _max: { sortOrder: true }
    }): Promise<{ _max: { sortOrder: number | null } }>
  }
  $transaction<T>(fn: (tx: CategoryOrderTx) => Promise<T>, options?: { maxWait?: number; timeout?: number }): Promise<T>
}

/**
 * orderedIds: the new order. expectedIds: the order the owner saw when the
 * sort screen was opened (optimistic concurrency; same set as orderedIds).
 */
export type ReorderInput = { parentId: string | null; orderedIds: string[]; expectedIds: string[] }

export type ReorderParseResult =
  | { ok: true; value: ReorderInput }
  | { ok: false; error: 'INVALID_ORDER'; message: string }

export function parseReorderInput(body: unknown): ReorderParseResult {
  const fail = (message: string): ReorderParseResult => ({ ok: false, error: 'INVALID_ORDER', message })
  if (!body || typeof body !== 'object') return fail('排序数据无效')
  const raw = body as { parentId?: unknown; orderedIds?: unknown; expectedIds?: unknown }

  let parentId: string | null = null
  if (raw.parentId !== undefined && raw.parentId !== null) {
    if (typeof raw.parentId !== 'string' || !raw.parentId.trim()) return fail('上级分类无效')
    parentId = raw.parentId.trim()
  }

  if (!Array.isArray(raw.orderedIds) || raw.orderedIds.length === 0) return fail('排序列表不能为空')
  if (raw.orderedIds.length > CATEGORY_REORDER_MAX_ITEMS) return fail('排序列表过长')
  const orderedIds: string[] = []
  for (const value of raw.orderedIds) {
    if (typeof value !== 'string' || !value.trim()) return fail('排序列表包含无效分类')
    orderedIds.push(value.trim())
  }
  if (new Set(orderedIds).size !== orderedIds.length) return fail('排序列表包含重复分类')

  if (!Array.isArray(raw.expectedIds) || raw.expectedIds.length !== orderedIds.length) {
    return fail('缺少原始顺序，请刷新后重试')
  }
  const expectedIds: string[] = []
  for (const value of raw.expectedIds) {
    if (typeof value !== 'string' || !value.trim()) return fail('原始顺序包含无效分类')
    expectedIds.push(value.trim())
  }
  const orderedSet = new Set(orderedIds)
  if (new Set(expectedIds).size !== expectedIds.length || !expectedIds.every((id) => orderedSet.has(id))) {
    return fail('原始顺序与排序列表不一致')
  }

  return { ok: true, value: { parentId, orderedIds, expectedIds } }
}

export type ReorderResult =
  | { ok: true; count: number }
  | { ok: false; error: 'STALE_ORDER'; message: string }

class StaleCategoryOrder extends Error {}

/**
 * Rewrites the display order of one sibling group (all top-level categories,
 * or all children of one parent) for a tenant, inside one interactive
 * transaction:
 *
 * 0. The group's rows are locked first (SELECT … ORDER BY id FOR NO KEY UPDATE: serializes reorders of the
 *    group without blocking foreign-key checks from product/child writes), so
 *    concurrent saves of the same group run one after another; the later one
 *    reads the committed result of the earlier one and fails step 1.
 * 1. The group's current order (sortOrder, name, id — same as GET) must
 *    equal `expectedIds`, the order the owner started from. A save made by
 *    another session since then, or any add/delete/move/rename that changes
 *    the group, is reported as STALE_ORDER instead of being overwritten.
 * 2. Each row is updated only while it still holds the sortOrder read in
 *    step 1 (compare-and-swap, a second guard independent of step 0).
 * 3. Rows are updated in id order so concurrent saves take row locks in the
 *    same order and cannot deadlock each other.
 * 4. The group is read again before commit; a category added to or removed
 *    from the group meanwhile rolls the write back as STALE_ORDER.
 */
export async function reorderCategorySiblings(
  db: CategoryOrderDb,
  tenantId: string,
  input: ReorderInput,
): Promise<ReorderResult> {
  const where = { tenantId, parentId: input.parentId }
  try {
    const count = await db.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "ProductCategory"
        WHERE "tenantId" = ${tenantId} AND "parentId" IS NOT DISTINCT FROM ${input.parentId}
        ORDER BY "id"
        FOR NO KEY UPDATE`
      const siblings = await tx.productCategory.findMany({
        where,
        select: { id: true, sortOrder: true },
        orderBy: CATEGORY_ORDER_BY,
      })
      if (siblings.map((row) => row.id).join('\n') !== input.expectedIds.join('\n')) {
        throw new StaleCategoryOrder()
      }
      const current = new Map(siblings.map((row) => [row.id, row.sortOrder]))
      const target = new Map(input.orderedIds.map((id, index) => [id, index * CATEGORY_SORT_STEP]))
      const lockOrder = [...input.orderedIds].sort()
      for (const id of lockOrder) {
        const result = await tx.productCategory.updateMany({
          where: { id, tenantId, parentId: input.parentId, sortOrder: current.get(id)! },
          data: { sortOrder: target.get(id)! },
        })
        if (result.count !== 1) throw new StaleCategoryOrder()
      }
      const after = await tx.productCategory.findMany({
        where,
        select: { id: true, sortOrder: true },
        orderBy: CATEGORY_ORDER_BY,
      })
      if (after.map((row) => row.id).join('\n') !== input.orderedIds.join('\n')) {
        throw new StaleCategoryOrder()
      }
      return lockOrder.length
    }, { maxWait: 5_000, timeout: 15_000 })
    return { ok: true, count }
  } catch (error) {
    if (error instanceof StaleCategoryOrder) {
      return { ok: false, error: 'STALE_ORDER', message: '分类顺序已被修改，已刷新为最新顺序，请重新调整' }
    }
    throw error
  }
}

export type CategoryReorderContext = { tenantId: string; role: string } | null

export type CategoryReorderDeps<C> = {
  db: CategoryOrderDb
  listCategories: (tenantId: string) => Promise<C[]>
}

/**
 * PUT /api/categories logic, independent of Next/Prisma singletons so the
 * authorization and tenant-isolation rules are testable. Order is fixed:
 * session → OWNER → JSON → shape → tenant-scoped write. The tenant always
 * comes from the session context, never from the request body.
 */
export async function handleCategoryReorder<C>(
  ctx: CategoryReorderContext,
  readBody: () => Promise<unknown>,
  deps: CategoryReorderDeps<C>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  if (!ctx) return { status: 401, body: { error: 'MISSING_CONTEXT' } }
  if (ctx.role !== 'OWNER') {
    return { status: 403, body: { error: 'FORBIDDEN', message: '只有老板可以管理分类' } }
  }

  let raw: unknown
  try {
    raw = await readBody()
  } catch {
    return { status: 400, body: { error: 'INVALID_JSON' } }
  }

  const parsed = parseReorderInput(raw)
  if (!parsed.ok) return { status: 400, body: { error: parsed.error, message: parsed.message } }

  const result = await reorderCategorySiblings(deps.db, ctx.tenantId, parsed.value)
  if (!result.ok) {
    return {
      status: 409,
      body: { error: result.error, message: result.message, categories: await deps.listCategories(ctx.tenantId) },
    }
  }
  return { status: 200, body: { ok: true, categories: await deps.listCategories(ctx.tenantId) } }
}

/** sortOrder that places a category at the end of its sibling group. */
export async function nextCategorySortOrder(
  db: Pick<CategoryOrderDb, 'productCategory'>,
  tenantId: string,
  parentId: string | null,
  excludeId?: string,
): Promise<number> {
  const result = await db.productCategory.aggregate({
    where: { tenantId, parentId, ...(excludeId ? { id: { not: excludeId } } : {}) },
    _max: { sortOrder: true },
  })
  const max = result._max.sortOrder
  return max === null ? 0 : max + CATEGORY_SORT_STEP
}

// ── Client-side draft helpers (pure; shared by the sort UI and tests) ──

export type SortableCategory = {
  id: string
  name: string
  parentId: string | null
  sortOrder: number
}

/** Sibling group key: '' for top-level, otherwise the parent id. */
export function categoryGroupKey(cat: Pick<SortableCategory, 'parentId'>): string {
  return cat.parentId ?? ''
}

/**
 * One sibling group in display order. Ties (legacy rows all at sortOrder 0)
 * keep the incoming array order, i.e. the server's `sortOrder, name` order,
 * so the client never re-sorts names with a different collation.
 */
export function categoryGroup(list: SortableCategory[], key: string): SortableCategory[] {
  return list
    .filter((c) => categoryGroupKey(c) === key)
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

/** Moves one item inside a sibling group and renumbers that group only. */
export function moveCategoryInGroup(
  list: SortableCategory[],
  key: string,
  from: number,
  to: number,
): SortableCategory[] {
  const group = categoryGroup(list, key)
  if (from === to || from < 0 || to < 0 || from >= group.length || to >= group.length) return list
  const next = [...group]
  const [moved] = next.splice(from, 1)
  next.splice(to, 0, moved)
  const order = new Map(next.map((c, index) => [c.id, index * CATEGORY_SORT_STEP]))
  return list.map((c) => (order.has(c.id) ? { ...c, sortOrder: order.get(c.id)! } : c))
}

/** Sibling groups whose id order differs between the original and the draft. */
export function changedCategoryGroups(
  original: SortableCategory[],
  draft: SortableCategory[],
): Array<{ parentId: string | null; orderedIds: string[]; expectedIds: string[] }> {
  const keys = [...new Set(draft.map(categoryGroupKey))]
  const changed: Array<{ parentId: string | null; orderedIds: string[]; expectedIds: string[] }> = []
  for (const key of keys) {
    const before = categoryGroup(original, key).map((c) => c.id)
    const after = categoryGroup(draft, key).map((c) => c.id)
    if (before.join('\n') !== after.join('\n')) {
      changed.push({ parentId: key || null, orderedIds: after, expectedIds: before })
    }
  }
  return changed
}

/** Parents each followed by their children (orphans last), in display order. */
export function categoriesInTreeOrder<T extends SortableCategory>(list: T[]): T[] {
  const roots = categoryGroup(list, '') as T[]
  const rootIds = new Set(roots.map((c) => c.id))
  const result: T[] = []
  for (const root of roots) {
    result.push(root, ...(categoryGroup(list, root.id) as T[]))
  }
  return result.concat(list.filter((c) => c.parentId && !rootIds.has(c.parentId)))
}

/** True when at least one sibling group has two or more categories. */
export function hasReorderableCategoryGroup(list: SortableCategory[]): boolean {
  const counts = new Map<string, number>()
  for (const c of list) counts.set(categoryGroupKey(c), (counts.get(categoryGroupKey(c)) ?? 0) + 1)
  return [...counts.values()].some((n) => n > 1)
}
