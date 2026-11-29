// ES-PRODUCT-CATEGORY-SORT-01 (first commit labelled REORDER-01): OWNER category display order.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  CATEGORY_REORDER_MAX_ITEMS,
  changedCategoryGroups,
  moveCategoryInGroup,
  categoryGroup,
  categoriesInTreeOrder,
  handleCategoryReorder,
  hasReorderableCategoryGroup,
  nextCategorySortOrder,
  parseReorderInput,
  reorderCategorySiblings,
  type CategoryOrderDb,
  type CategoryOrderTx,
  type SortableCategory,
} from '../lib/product-category-order'

type Row = { id: string; tenantId: string; parentId: string | null; sortOrder: number; name: string }

// In-process fake with interactive-transaction semantics: writes are staged
// and only applied when the callback resolves; a throw rolls everything back.
function fakeDb(rows: Row[]) {
  const updates: Array<{ where: { id: string; tenantId: string; parentId: string | null; sortOrder: number }; data: { sortOrder: number } }> = []
  let transactions = 0
  const locks: Array<{ sql: string; values: unknown[]; beforeReads: boolean }> = []
  let reads = 0
  const siblings = (source: Row[], tenantId: string, parentId: string | null) =>
    source
      .filter((r) => r.tenantId === tenantId && r.parentId === parentId)
      .sort((a, b) => a.sortOrder - b.sortOrder || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
  const db: CategoryOrderDb = {
    productCategory: {
      async aggregate({ where }) {
        const matches = rows.filter((r) =>
          r.tenantId === where.tenantId && r.parentId === where.parentId && (!where.id || r.id !== where.id.not))
        return { _max: { sortOrder: matches.length ? Math.max(...matches.map((r) => r.sortOrder)) : null } }
      },
    },
    async $transaction(fn) {
      transactions += 1
      const staged = rows.map((r) => ({ ...r }))
      const tx: CategoryOrderTx = {
        async $queryRaw<T>(query: TemplateStringsArray, ...values: unknown[]) {
          locks.push({ sql: query.join('?'), values, beforeReads: reads === 0 })
          return [] as unknown as T
        },
        productCategory: {
          async findMany({ where, orderBy }) {
            reads += 1
            assert.deepEqual(orderBy, [{ sortOrder: 'asc' }, { name: 'asc' }, { id: 'asc' }], 'id tiebreak')
            return siblings(staged, where.tenantId, where.parentId).map((r) => ({ id: r.id, sortOrder: r.sortOrder }))
          },
          async updateMany(args) {
            updates.push(args)
            const row = staged.find((r) => r.id === args.where.id && r.tenantId === args.where.tenantId &&
              r.parentId === args.where.parentId && r.sortOrder === args.where.sortOrder)
            if (!row) return { count: 0 }
            row.sortOrder = args.data.sortOrder
            return { count: 1 }
          },
        },
      }
      reads = 0
      const result = await fn(tx)
      staged.forEach((r, i) => { rows[i].sortOrder = r.sortOrder })
      return result
    },
  }
  return { db, updates, locks, transactionCount: () => transactions, siblings: (t: string, p: string | null) => siblings(rows, t, p).map((r) => r.id) }
}

async function main() {
  // ── Input parsing ──
  assert.equal(parseReorderInput(null).ok, false)
  assert.equal(parseReorderInput({ orderedIds: [], expectedIds: [] }).ok, false, 'empty list rejected')
  assert.equal(parseReorderInput({ orderedIds: ['a', 'a'], expectedIds: ['a', 'a'] }).ok, false, 'duplicates rejected')
  assert.equal(parseReorderInput({ orderedIds: ['a', 7], expectedIds: ['a', 'b'] }).ok, false, 'non-string id rejected')
  assert.equal(parseReorderInput({ orderedIds: ['a'], expectedIds: ['a'], parentId: 5 }).ok, false, 'non-string parent rejected')
  assert.equal(parseReorderInput({ orderedIds: ['a', 'b'] }).ok, false, 'missing baseline rejected')
  assert.equal(parseReorderInput({ orderedIds: ['a', 'b'], expectedIds: ['a', 'c'] }).ok, false, 'baseline must be the same set')
  const big = Array.from({ length: CATEGORY_REORDER_MAX_ITEMS + 1 }, (_, i) => `c${i}`)
  assert.equal(parseReorderInput({ orderedIds: big, expectedIds: big }).ok, false, 'oversized list rejected')
  assert.deepEqual(parseReorderInput({ orderedIds: [' b ', 'a'], expectedIds: ['a', 'b'], parentId: null }), {
    ok: true,
    value: { parentId: null, orderedIds: ['b', 'a'], expectedIds: ['a', 'b'] },
  })
  assert.deepEqual(parseReorderInput({ orderedIds: ['x'], expectedIds: ['x'], parentId: 'p1' }), {
    ok: true,
    value: { parentId: 'p1', orderedIds: ['x'], expectedIds: ['x'] },
  })

  // ── Reorder: tenant + sibling scoped, baseline checked, renumbered 0,10,20 ──
  const rows: Row[] = [
    { id: 'a', tenantId: 't1', parentId: null, sortOrder: 0, name: 'A' },
    { id: 'b', tenantId: 't1', parentId: null, sortOrder: 0, name: 'B' },
    { id: 'c', tenantId: 't1', parentId: null, sortOrder: 0, name: 'C' },
    { id: 'a1', tenantId: 't1', parentId: 'a', sortOrder: 0, name: 'A1' },
    { id: 'x', tenantId: 't2', parentId: null, sortOrder: 0, name: 'X' },
  ]
  const ok = fakeDb(rows)
  assert.deepEqual(
    await reorderCategorySiblings(ok.db, 't1', { parentId: null, orderedIds: ['c', 'a', 'b'], expectedIds: ['a', 'b', 'c'] }),
    { ok: true, count: 3 },
  )
  assert.equal(ok.transactionCount(), 1, 'all writes in one transaction')
  assert.equal(ok.locks.length, 1, 'group locked once')
  assert.ok(ok.locks[0].beforeReads, 'lock taken before the group is read')
  assert.match(ok.locks[0].sql, /FROM "ProductCategory"\s+WHERE "tenantId" = \? AND "parentId" IS NOT DISTINCT FROM \?\s+ORDER BY "id"\s+FOR NO KEY UPDATE/)
  assert.deepEqual(ok.locks[0].values, ['t1', null], 'lock scoped to tenant and parent')
  assert.deepEqual(ok.siblings('t1', null), ['c', 'a', 'b'])
  assert.deepEqual(ok.updates.map((u) => u.where.id), ['a', 'b', 'c'], 'rows locked in id order (no deadlock between concurrent saves)')
  assert.ok(ok.updates.every((u) => u.where.tenantId === 't1' && u.where.parentId === null && u.where.sortOrder === 0),
    'updates scoped by tenant/parent and guarded by the sortOrder read in the transaction')
  assert.equal(rows.find((r) => r.id === 'a1')!.sortOrder, 0, 'other sibling groups untouched')
  assert.equal(rows.find((r) => r.id === 'x')!.sortOrder, 0, 'other tenants untouched')

  // Two owners opened the sort screen on the same baseline [a, b, c]
  // (before the save above). The later save must not silently overwrite.
  const late = fakeDb(rows)
  const lateResult = await reorderCategorySiblings(late.db, 't1', { parentId: null, orderedIds: ['b', 'c', 'a'], expectedIds: ['a', 'b', 'c'] })
  assert.equal(lateResult.ok, false, 'stale baseline rejected')
  assert.equal(late.updates.length, 0, 'stale save writes nothing')
  assert.deepEqual(late.siblings('t1', null), ['c', 'a', 'b'], 'first owner\'s order kept')

  // True race: both read the same state, the other save commits between our
  // read and our writes. Compare-and-swap matches 0 rows -> full rollback.
  const raceRows: Row[] = [
    { id: 'p', tenantId: 't1', parentId: null, sortOrder: 0, name: 'P' },
    { id: 'q', tenantId: 't1', parentId: null, sortOrder: 10, name: 'Q' },
    { id: 'r', tenantId: 't1', parentId: null, sortOrder: 20, name: 'R' },
  ]
  const race = fakeDb(raceRows)
  const racingDb: CategoryOrderDb = {
    ...race.db,
    async $transaction(fn) {
      return race.db.$transaction(async (tx) => fn({
        $queryRaw: tx.$queryRaw,
        productCategory: {
          findMany: async (args) => {
            const read = await tx.productCategory.findMany(args)
            // Concurrent owner commits r, p, q right after our read.
            raceRows.find((row) => row.id === 'r')!.sortOrder = 0
            raceRows.find((row) => row.id === 'p')!.sortOrder = 10
            raceRows.find((row) => row.id === 'q')!.sortOrder = 20
            return read
          },
          updateMany: async (args) => {
            const row = raceRows.find((r) => r.id === args.where.id)!
            if (row.sortOrder !== args.where.sortOrder) return { count: 0 }
            return tx.productCategory.updateMany(args)
          },
        },
      }))
    },
  }
  const raceResult = await reorderCategorySiblings(racingDb, 't1', { parentId: null, orderedIds: ['q', 'p', 'r'], expectedIds: ['p', 'q', 'r'] })
  assert.equal(raceResult.ok, false, 'concurrent save detected')
  assert.deepEqual(raceRows.map((r) => [r.id, r.sortOrder]), [['p', 10], ['q', 20], ['r', 0]], 'concurrent winner kept, nothing partially applied')

  // A category added to the group while our write runs (committed before our
  // re-read) rolls the reorder back instead of leaving it tied mid-list.
  const addRows: Row[] = [
    { id: 'm', tenantId: 't1', parentId: null, sortOrder: 0, name: 'M' },
    { id: 'n', tenantId: 't1', parentId: null, sortOrder: 0, name: 'N' },
  ]
  const add = fakeDb(addRows)
  let reads = 0
  const addingDb: CategoryOrderDb = {
    ...add.db,
    async $transaction(fn) {
      return add.db.$transaction(async (tx) => fn({
        $queryRaw: tx.$queryRaw,
        productCategory: {
          findMany: async (args) => {
            reads += 1
            const read = await tx.productCategory.findMany(args)
            return reads === 2 ? [...read, { id: 'o', sortOrder: 10 }] : read
          },
          updateMany: (args) => tx.productCategory.updateMany(args),
        },
      }))
    },
  }
  const addResult = await reorderCategorySiblings(addingDb, 't1', { parentId: null, orderedIds: ['n', 'm'], expectedIds: ['m', 'n'] })
  assert.equal(addResult.ok, false, 'concurrent add detected on re-read')
  assert.deepEqual(addRows.map((r) => r.sortOrder), [0, 0], 'rolled back')

  const stale = fakeDb(rows)
  const current = ['c', 'a', 'b']
  assert.equal((await reorderCategorySiblings(stale.db, 't1', { parentId: null, orderedIds: ['a', 'b'], expectedIds: ['a', 'b'] })).ok, false, 'missing sibling is stale')
  assert.equal((await reorderCategorySiblings(stale.db, 't1', { parentId: null, orderedIds: [...current, 'x'], expectedIds: [...current, 'x'] })).ok, false, 'foreign-tenant id is stale')
  assert.equal((await reorderCategorySiblings(stale.db, 't1', { parentId: null, orderedIds: [...current, 'a1'], expectedIds: [...current, 'a1'] })).ok, false, 'child id in top-level group is stale')
  assert.equal((await reorderCategorySiblings(stale.db, 't1', { parentId: 'missing', orderedIds: ['a1'], expectedIds: ['a1'] })).ok, false, 'unknown parent is stale')
  assert.equal(stale.updates.length, 0, 'stale requests write nothing')

  const child = fakeDb(rows)
  assert.deepEqual(await reorderCategorySiblings(child.db, 't1', { parentId: 'a', orderedIds: ['a1'], expectedIds: ['a1'] }), { ok: true, count: 1 })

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
  const tree = categoriesInTreeOrder([
    { id: 'k1', name: 'k1', parentId: 'k', sortOrder: 0 },
    { id: 'j', name: 'j', parentId: null, sortOrder: 10 },
    { id: 'k', name: 'k', parentId: null, sortOrder: 0 },
    { id: 'j1', name: 'j1', parentId: 'j', sortOrder: 10 },
    { id: 'j0', name: 'j0', parentId: 'j', sortOrder: 0 },
    { id: 'z1', name: 'z1', parentId: 'gone', sortOrder: 0 },
  ]).map((c) => c.id)
  assert.deepEqual(tree, ['k', 'k1', 'j', 'j0', 'j1', 'z1'], 'filter select lists children under their own parent')
  assert.equal(hasReorderableCategoryGroup([{ id: 'r', name: 'r', parentId: null, sortOrder: 0 }, { id: 'c', name: 'c', parentId: 'r', sortOrder: 0 }]), false,
    'one root + one child: nothing to reorder')
  assert.equal(hasReorderableCategoryGroup(draft), true)
  assert.deepEqual(changedCategoryGroups(draft, moved), [{ parentId: null, orderedIds: ['r', 'p', 'q'], expectedIds: ['p', 'q', 'r'] }])
  const childMoved = moveCategoryInGroup(moved, 'p', 1, 0)
  assert.deepEqual(changedCategoryGroups(draft, childMoved), [
    { parentId: null, orderedIds: ['r', 'p', 'q'], expectedIds: ['p', 'q', 'r'] },
    { parentId: 'p', orderedIds: ['p2', 'p1'], expectedIds: ['p1', 'p2'] },
  ])

  // ── PUT handler: authorization, tenant isolation, wrong parent ──
  {
    const seed = (): Row[] => [
      { id: 'r1', tenantId: 't1', parentId: null, sortOrder: 0, name: 'R1' },
      { id: 'r2', tenantId: 't1', parentId: null, sortOrder: 10, name: 'R2' },
      { id: 'r3', tenantId: 't1', parentId: null, sortOrder: 20, name: 'R3' },
      { id: 'k1', tenantId: 't1', parentId: 'r1', sortOrder: 0, name: 'K1' },
      { id: 'k2', tenantId: 't1', parentId: 'r1', sortOrder: 10, name: 'K2' },
      { id: 'z1', tenantId: 't2', parentId: null, sortOrder: 0, name: 'Z1' },
      { id: 'z2', tenantId: 't2', parentId: null, sortOrder: 10, name: 'Z2' },
      { id: 'y1', tenantId: 't2', parentId: 'z1', sortOrder: 0, name: 'Y1' },
      { id: 'y2', tenantId: 't2', parentId: 'z1', sortOrder: 10, name: 'Y2' },
    ]
    const owner1 = { tenantId: 't1', role: 'OWNER' }

    async function call(ctx: { tenantId: string; role: string } | null, body: unknown, opts: { badJson?: boolean } = {}) {
      const rows = seed()
      const before = JSON.stringify(rows)
      const fake = fakeDb(rows)
      let bodyRead = false
      const listedFor: string[] = []
      const res = await handleCategoryReorder(ctx, async () => {
        bodyRead = true
        if (opts.badJson) throw new SyntaxError('Unexpected token')
        return body
      }, {
        db: fake.db,
        listCategories: async (tenantId: string) => {
          listedFor.push(tenantId)
          return rows.filter((r) => r.tenantId === tenantId).map((r) => ({ id: r.id, tenantId: r.tenantId }))
        },
      })
      return { res, rows, unchanged: JSON.stringify(rows) === before, fake, bodyRead, listedFor }
    }
    const t2Untouched = (rows: Row[]) =>
      JSON.stringify(rows.filter((r) => r.tenantId === 't2')) === JSON.stringify(seed().filter((r) => r.tenantId === 't2'))

    // No session / non-OWNER: rejected before the body is read or the DB is touched.
    for (const [ctx, status, error] of [
      [null, 401, 'MISSING_CONTEXT'],
      [{ tenantId: 't1', role: 'STAFF' }, 403, 'FORBIDDEN'],
      [{ tenantId: 't1', role: 'CASHIER' }, 403, 'FORBIDDEN'],
      [{ tenantId: 't1', role: 'owner' }, 403, 'FORBIDDEN'],
    ] as const) {
      const r = await call(ctx, { parentId: null, orderedIds: ['r3', 'r2', 'r1'], expectedIds: ['r1', 'r2', 'r3'] })
      assert.equal(r.res.status, status, `${JSON.stringify(ctx)} -> ${status}`)
      assert.equal(r.res.body.error, error)
      assert.equal(r.bodyRead, false, 'body not read before authorization')
      assert.equal(r.fake.transactionCount(), 0, 'no transaction for rejected caller')
      assert.ok(r.unchanged, 'nothing written')
      assert.equal(r.res.body.categories, undefined, 'no category data leaked to rejected caller')
    }

    // Malformed input.
    let r = await call(owner1, null, { badJson: true })
    assert.deepEqual([r.res.status, r.res.body.error], [400, 'INVALID_JSON'])
    r = await call(owner1, { parentId: null, orderedIds: ['r1', 'r1'], expectedIds: ['r1', 'r1'] })
    assert.deepEqual([r.res.status, r.res.body.error], [400, 'INVALID_ORDER'])
    assert.equal(r.fake.transactionCount(), 0)

    // Cross-tenant: an OWNER of t1 cannot reorder or read t2's categories.
    const crossCases: Array<[string, unknown]> = [
      ['t2 root ids', { parentId: null, orderedIds: ['z2', 'z1'], expectedIds: ['z1', 'z2'] }],
      ['t2 ids with body tenantId spoof', { tenantId: 't2', parentId: null, orderedIds: ['z2', 'z1'], expectedIds: ['z1', 'z2'] }],
      ['t2 parent + t2 children', { parentId: 'z1', orderedIds: ['y2', 'y1'], expectedIds: ['y1', 'y2'] }],
      ['own roots + one t2 root', { parentId: null, orderedIds: ['r3', 'r2', 'r1', 'z1'], expectedIds: ['r1', 'r2', 'r3', 'z1'] }],
      ['own roots with a t2 id swapped in', { parentId: null, orderedIds: ['r3', 'r2', 'z1'], expectedIds: ['z1', 'r2', 'r3'] }],
    ]
    for (const [label, body] of crossCases) {
      const c = await call(owner1, body)
      assert.equal(c.res.status, 409, `cross-tenant: ${label}`)
      assert.equal(c.res.body.error, 'STALE_ORDER')
      assert.ok(c.unchanged && t2Untouched(c.rows), `cross-tenant: ${label} writes nothing`)
      assert.deepEqual(c.listedFor, ['t1'], `cross-tenant: ${label} only lists the caller's tenant`)
      assert.ok((c.res.body.categories as Array<{ tenantId: string }>).every((x) => x.tenantId === 't1'), 'no t2 data in response')
      assert.ok(c.fake.locks.every((l) => l.values[0] === 't1'), 'locks scoped to the session tenant')
    }

    // Wrong parent: ids must belong to exactly the named sibling group of this tenant.
    const parentCases: Array<[string, unknown]> = [
      ['children under a parent that is not theirs', { parentId: 'r2', orderedIds: ['k2', 'k1'], expectedIds: ['k1', 'k2'] }],
      ['level-2 category used as parent', { parentId: 'k1', orderedIds: ['k2'], expectedIds: ['k2'] }],
      ['unknown parent', { parentId: 'nope', orderedIds: ['k2', 'k1'], expectedIds: ['k1', 'k2'] }],
      ['children sent as top-level', { parentId: null, orderedIds: ['k2', 'k1'], expectedIds: ['k1', 'k2'] }],
      ['roots sent under a parent', { parentId: 'r1', orderedIds: ['r3', 'r2', 'r1'], expectedIds: ['r1', 'r2', 'r3'] }],
      ['root mixed into a child group', { parentId: 'r1', orderedIds: ['k2', 'k1', 'r2'], expectedIds: ['k1', 'k2', 'r2'] }],
    ]
    for (const [label, body] of parentCases) {
      const c = await call(owner1, body)
      assert.equal(c.res.status, 409, `wrong parent: ${label}`)
      assert.ok(c.unchanged, `wrong parent: ${label} writes nothing`)
    }

    // Allowed: OWNER reorders own roots and own child group; only own tenant changes.
    r = await call(owner1, { tenantId: 't2', parentId: null, orderedIds: ['r3', 'r1', 'r2'], expectedIds: ['r1', 'r2', 'r3'] })
    assert.equal(r.res.status, 200)
    assert.deepEqual(r.fake.siblings('t1', null), ['r3', 'r1', 'r2'])
    assert.ok(t2Untouched(r.rows), 'body tenantId ignored; t2 untouched')
    assert.deepEqual(r.listedFor, ['t1'])
    r = await call(owner1, { parentId: 'r1', orderedIds: ['k2', 'k1'], expectedIds: ['k1', 'k2'] })
    assert.equal(r.res.status, 200)
    assert.deepEqual(r.fake.siblings('t1', 'r1'), ['k2', 'k1'])
    assert.deepEqual(r.fake.siblings('t1', null), ['r1', 'r2', 'r3'], 'other group untouched')
  }

  // ── Source contracts ──
  const route = fs.readFileSync('app/api/categories/route.ts', 'utf8')
  const put = route.slice(route.indexOf('export async function PUT'))
  assert.ok(put.includes('handleCategoryReorder(await getContext(req), () => req.json()'), 'PUT delegates to the tested handler with the session context')
  assert.ok(route.includes('nextCategorySortOrder(categoryOrderDb, ctx.tenantId, parentId)'), 'POST appends to end')
  assert.ok(route.includes('orderBy: CATEGORY_ORDER_BY'), 'GET uses the shared order (sortOrder, name, id)')

  const page = fs.readFileSync('app/products/page.tsx', 'utf8')
  assert.ok(page.includes("method: 'PUT'"), 'page saves via PUT')
  assert.ok(page.includes("body.error === 'STALE_ORDER' ? t('products.catSortStale')"), '409 shown with localized text, not the server string')
  assert.ok(page.includes('changedCategoryGroups(categories, catSortDraft)'), 'save sends the opened baseline (expectedIds)')
  assert.ok(page.includes('<CategorySortList'), 'page renders the sort list')
  assert.ok(page.includes("t('products.catSortBtn')"), 'sort entry button present')

  const list = fs.readFileSync('app/products/CategorySortList.tsx', 'utf8')
  assert.ok(list.includes("touchAction: 'none'"), 'drag handle blocks touch scrolling')
  assert.ok(!list.includes('setPointerCapture'), 'no element pointer capture (DOM reorder would release it)')
  assert.ok(list.includes("window.addEventListener('pointermove'"), 'drag tracked on window')
  assert.ok(list.includes("window.removeEventListener('pointercancel'"), 'listeners removed on end')
  assert.ok(list.includes('ev.buttons === 0'), 'released mouse ends the drag')
  assert.ok(list.includes('requestAnimationFrame(tick)'), 'edge auto-scroll keeps running while held')
  assert.ok(list.includes('if (off) return'), 'no reordering while saving')
  assert.ok(page.includes('categoriesInTreeOrder(categories).map'), 'product filter select grouped by parent')
  assert.ok(page.includes('hasReorderableCategoryGroup(categories)'), 'reorder entry only when something can move')
  assert.ok(list.includes("t('products.catSortUp')") && list.includes("t('products.catSortDown')"), 'arrow fallback present')

  for (const locale of ['zh', 'en', 'km']) {
    const text = fs.readFileSync(`lib/i18n/${locale}.ts`, 'utf8')
    for (const key of ['catSortBtn', 'catSortHint', 'catSortSave', 'catSortCancel', 'catSortError', 'catSortStale', 'catSortDrag', 'catSortUp', 'catSortDown']) {
      assert.ok(text.includes(`${key}:`), `${locale} has ${key}`)
    }
  }

  console.log('product-category-reorder: PASS')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
