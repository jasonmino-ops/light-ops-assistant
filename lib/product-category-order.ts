// Category display order shared by the OWNER category manager.
// Readers (products page, cashier, H5 menu) already order by
// `sortOrder asc, name asc`; this module only writes `sortOrder`.
// No schema change: `ProductCategory.sortOrder` exists since 20260419000000.

export const CATEGORY_SORT_STEP = 10
export const CATEGORY_REORDER_MAX_ITEMS = 500

type SiblingWhere = { tenantId: string; parentId: string | null }

export type CategoryOrderDb = {
  productCategory: {
    findMany(args: {
      where: SiblingWhere
      select: { id: true }
    }): Promise<Array<{ id: string }>>
    aggregate(args: {
      where: SiblingWhere & { id?: { not: string } }
      _max: { sortOrder: true }
    }): Promise<{ _max: { sortOrder: number | null } }>
    updateMany(args: {
      where: { id: string; tenantId: string; parentId: string | null }
      data: { sortOrder: number }
    }): Promise<{ count: number }>
  }
  $transaction<T>(operations: Promise<T>[]): Promise<T[]>
}

export type ReorderInput = { parentId: string | null; orderedIds: string[] }

export type ReorderParseResult =
  | { ok: true; value: ReorderInput }
  | { ok: false; error: 'INVALID_ORDER'; message: string }

export function parseReorderInput(body: unknown): ReorderParseResult {
  const fail = (message: string): ReorderParseResult => ({ ok: false, error: 'INVALID_ORDER', message })
  if (!body || typeof body !== 'object') return fail('排序数据无效')
  const raw = body as { parentId?: unknown; orderedIds?: unknown }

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

  return { ok: true, value: { parentId, orderedIds } }
}

export type ReorderResult =
  | { ok: true; count: number }
  | { ok: false; error: 'STALE_ORDER'; message: string }

/**
 * Rewrites the display order of one sibling group (all top-level categories,
 * or all children of one parent) for a tenant. The submitted list must be
 * exactly the current sibling set, so a stale screen cannot drop, add or
 * move categories across tenants/parents.
 */
export async function reorderCategorySiblings(
  db: CategoryOrderDb,
  tenantId: string,
  input: ReorderInput,
): Promise<ReorderResult> {
  const stale: ReorderResult = { ok: false, error: 'STALE_ORDER', message: '分类已变化，请刷新后重新排序' }
  const where = { tenantId, parentId: input.parentId }
  const siblings = await db.productCategory.findMany({ where, select: { id: true } })
  if (siblings.length !== input.orderedIds.length) return stale
  const siblingIds = new Set(siblings.map((row) => row.id))
  if (!input.orderedIds.every((id) => siblingIds.has(id))) return stale

  const results = await db.$transaction(
    input.orderedIds.map((id, index) =>
      db.productCategory.updateMany({
        where: { id, tenantId, parentId: input.parentId },
        data: { sortOrder: index * CATEGORY_SORT_STEP },
      }),
    ),
  )
  const count = results.reduce((sum, row) => sum + row.count, 0)
  if (count !== input.orderedIds.length) {
    // A sibling was deleted or moved between the read and the write. Only
    // display order was touched; report it so the client reloads the real
    // order and the owner can retry.
    return stale
  }
  return { ok: true, count }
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
): Array<{ parentId: string | null; orderedIds: string[] }> {
  const keys = [...new Set(draft.map(categoryGroupKey))]
  const changed: Array<{ parentId: string | null; orderedIds: string[] }> = []
  for (const key of keys) {
    const before = categoryGroup(original, key).map((c) => c.id)
    const after = categoryGroup(draft, key).map((c) => c.id)
    if (before.join('\n') !== after.join('\n')) changed.push({ parentId: key || null, orderedIds: after })
  }
  return changed
}
