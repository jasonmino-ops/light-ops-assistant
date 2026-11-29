// ES-PRODUCT-CATEGORY-REORDER-01: OWNER category display order.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  CATEGORY_REORDER_MAX_ITEMS,
  changedCategoryGroups,
  moveCategoryInGroup,
  categoryGroup,
  nextCategorySortOrder,
  parseReorderInput,
  reorderCategorySiblings,
  type CategoryOrderDb,
  type SortableCategory,
} from '../lib/product-category-order'

type Row = { id: string; tenantId: string; parentId: string | null; sortOrder: number }

function fakeDb(rows: Row[]) {
  const updates: Array<{ where: { id: string; tenantId: string; parentId: string | null }; data: { sortOrder: number } }> = []
  let transactions = 0
  const db: CategoryOrderDb = {
    productCategory: {
      async findMany({ where }) {
        return rows.filter((r) => r.tenantId === where.tenantId && r.parentId === where.parentId).map((r) => ({ id: r.id }))
      },
      async aggregate({ where }) {
        const matches = rows.filter((r) =>
          r.tenantId === where.tenantId && r.parentId === where.parentId && (!where.id || r.id !== where.id.not))
        return { _max: { sortOrder: matches.length ? Math.max(...matches.map((r) => r.sortOrder)) : null } }
      },
      async updateMany(args) {
        updates.push(args)
        const row = rows.find((r) => r.id === args.where.id && r.tenantId === args.where.tenantId && r.parentId === args.where.parentId)
        if (!row) return { count: 0 }
        row.sortOrder = args.data.sortOrder
        return { count: 1 }
      },
    },
    async $transaction(operations) {
      transactions += 1
      return Promise.all(operations)
    },
  }
  return { db, updates, transactionCount: () => transactions }
}

async function main() {
  // ── Input parsing ──
  assert.equal(parseReorderInput(null).ok, false)
  assert.equal(parseReorderInput({ orderedIds: [] }).ok, false, 'empty list rejected')
  assert.equal(parseReorderInput({ orderedIds: ['a', 'a'] }).ok, false, 'duplicates rejected')
  assert.equal(parseReorderInput({ orderedIds: ['a', 7] }).ok, false, 'non-string id rejected')
  assert.equal(parseReorderInput({ orderedIds: ['a'], parentId: 5 }).ok, false, 'non-string parent rejected')
  assert.equal(
    parseReorderInput({ orderedIds: Array.from({ length: CATEGORY_REORDER_MAX_ITEMS + 1 }, (_, i) => `c${i}`) }).ok,
    false,
    'oversized list rejected',
  )
  assert.deepEqual(parseReorderInput({ orderedIds: [' b ', 'a'], parentId: null }), {
    ok: true,
    value: { parentId: null, orderedIds: ['b', 'a'] },
  })
  assert.deepEqual(parseReorderInput({ orderedIds: ['x'], parentId: 'p1' }), {
    ok: true,
    value: { parentId: 'p1', orderedIds: ['x'] },
  })

  // ── Reorder: tenant + sibling scoped, exact set, renumbered 0,10,20 ──
  const rows: Row[] = [
    { id: 'a', tenantId: 't1', parentId: null, sortOrder: 0 },
    { id: 'b', tenantId: 't1', parentId: null, sortOrder: 0 },
    { id: 'c', tenantId: 't1', parentId: null, sortOrder: 0 },
    { id: 'a1', tenantId: 't1', parentId: 'a', sortOrder: 0 },
    { id: 'x', tenantId: 't2', parentId: null, sortOrder: 0 },
  ]
  const ok = fakeDb(rows)
  assert.deepEqual(await reorderCategorySiblings(ok.db, 't1', { parentId: null, orderedIds: ['c', 'a', 'b'] }), { ok: true, count: 3 })
  assert.equal(ok.transactionCount(), 1, 'all writes in one transaction')
  assert.deepEqual(rows.filter((r) => r.tenantId === 't1' && !r.parentId).map((r) => [r.id, r.sortOrder]), [['a', 10], ['b', 20], ['c', 0]])
  assert.ok(ok.updates.every((u) => u.where.tenantId === 't1' && u.where.parentId === null), 'updates scoped by tenant and parent')
  assert.equal(rows.find((r) => r.id === 'a1')!.sortOrder, 0, 'other sibling groups untouched')
  assert.equal(rows.find((r) => r.id === 'x')!.sortOrder, 0, 'other tenants untouched')

  const stale = fakeDb(rows)
  assert.equal((await reorderCategorySiblings(stale.db, 't1', { parentId: null, orderedIds: ['a', 'b'] })).ok, false, 'missing sibling is stale')
  assert.equal((await reorderCategorySiblings(stale.db, 't1', { parentId: null, orderedIds: ['a', 'b', 'x'] })).ok, false, 'foreign-tenant id is stale')
  assert.equal((await reorderCategorySiblings(stale.db, 't1', { parentId: null, orderedIds: ['a', 'b', 'a1'] })).ok, false, 'child id in top-level group is stale')
  assert.equal((await reorderCategorySiblings(stale.db, 't1', { parentId: 'missing', orderedIds: ['a1'] })).ok, false, 'unknown parent is stale')
  assert.equal(stale.updates.length, 0, 'stale requests write nothing')

  const child = fakeDb(rows)
  assert.deepEqual(await reorderCategorySiblings(child.db, 't1', { parentId: 'a', orderedIds: ['a1'] }), { ok: true, count: 1 })

  // ── New / moved categories go to the end of their group ──
  const tail = fakeDb(rows)
  assert.equal(await nextCategorySortOrder(tail.db, 't1', null), 30, 'after max 20')
  assert.equal(await nextCategorySortOrder(tail.db, 't1', 'empty-parent'), 0, 'first child starts at 0')
  assert.equal(await nextCategorySortOrder(tail.db, 't1', null, 'b'), 20, 'excluded id ignored (max of c=0, a=10)')
  assert.equal(await nextCategorySortOrder(tail.db, 't2', null), 10, 'tenant scoped')

  // ── Client draft helpers ──
  const draft: SortableCategory[] = [
    { id: 'p', name: 'Zeta', parentId: null, sortOrder: 0 },
    { id: 'q', name: 'Alpha', parentId: null, sortOrder: 0 },
    { id: 'r', name: 'Mid', parentId: null, sortOrder: 0 },
    { id: 'p1', name: 'child 1', parentId: 'p', sortOrder: 0 },
    { id: 'p2', name: 'child 2', parentId: 'p', sortOrder: 0 },
  ]
  assert.deepEqual(categoryGroup(draft, '').map((c) => c.id), ['p', 'q', 'r'], 'ties keep server order (no client name re-sort)')
  const moved = moveCategoryInGroup(draft, '', 2, 0)
  assert.deepEqual(categoryGroup(moved, '').map((c) => c.id), ['r', 'p', 'q'])
  assert.deepEqual(categoryGroup(moved, 'p').map((c) => c.sortOrder), [0, 0], 'other group not renumbered')
  assert.equal(moveCategoryInGroup(draft, '', 0, 9), draft, 'out-of-range move is a no-op')
  assert.deepEqual(changedCategoryGroups(draft, draft), [], 'no change, no request')
  assert.deepEqual(changedCategoryGroups(draft, moved), [{ parentId: null, orderedIds: ['r', 'p', 'q'] }])
  const childMoved = moveCategoryInGroup(moved, 'p', 1, 0)
  assert.deepEqual(changedCategoryGroups(draft, childMoved), [
    { parentId: null, orderedIds: ['r', 'p', 'q'] },
    { parentId: 'p', orderedIds: ['p2', 'p1'] },
  ])

  // ── Source contracts ──
  const route = fs.readFileSync('app/api/categories/route.ts', 'utf8')
  const put = route.slice(route.indexOf('export async function PUT'))
  assert.ok(put.includes("ctx.role !== 'OWNER'"), 'PUT is OWNER only')
  assert.ok(put.includes('reorderCategorySiblings(categoryOrderDb, ctx.tenantId'), 'PUT uses the session tenant')
  assert.ok(put.includes('status: 409'), 'stale order returns 409')
  assert.ok(route.includes('nextCategorySortOrder(categoryOrderDb, ctx.tenantId, parentId)'), 'POST appends to end')
  assert.ok(route.includes("orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }]"), 'GET order unchanged')

  const page = fs.readFileSync('app/products/page.tsx', 'utf8')
  assert.ok(page.includes("method: 'PUT'"), 'page saves via PUT')
  assert.ok(page.includes('<CategorySortList'), 'page renders the sort list')
  assert.ok(page.includes("t('products.catSortBtn')"), 'sort entry button present')

  const list = fs.readFileSync('app/products/CategorySortList.tsx', 'utf8')
  assert.ok(list.includes("touchAction: 'none'"), 'drag handle blocks touch scrolling')
  assert.ok(list.includes('setPointerCapture'), 'drag keeps pointer capture')
  assert.ok(list.includes("t('products.catSortUp')") && list.includes("t('products.catSortDown')"), 'arrow fallback present')

  for (const locale of ['zh', 'en', 'km']) {
    const text = fs.readFileSync(`lib/i18n/${locale}.ts`, 'utf8')
    for (const key of ['catSortBtn', 'catSortHint', 'catSortSave', 'catSortCancel', 'catSortError', 'catSortDrag', 'catSortUp', 'catSortDown']) {
      assert.ok(text.includes(`${key}:`), `${locale} has ${key}`)
    }
  }

  console.log('product-category-reorder: PASS')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
