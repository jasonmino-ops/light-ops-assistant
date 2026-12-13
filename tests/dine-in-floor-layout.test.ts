/**
 * ES-DINE-IN-FLOORPLAN-01 — the floor plan, without a database: validation and
 * normalisation, the default plan, wording completeness and the module boundary
 * (the plan never reads or writes business records). PostgreSQL behaviour lives
 * in tests/dine-in-floor-layout-db.test.ts.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import {
  DEFAULT_CANVAS, FLOOR_LAYOUT_SCHEMA, FLOOR_LIMITS, defaultFloorLayout, findFreeSpot, floorLayoutFingerprint,
  normalizeFloorLayout, overlappingTables, placeTable, refitLayout, type FloorLayout, type FloorTableRef,
} from '../lib/dine-in/floor-layout'
import { FLOOR_PLAN_WORDS } from '../lib/dine-in/floor-plan-i18n'

const root = path.resolve(__dirname, '..')
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')

function tables(hall: number, rooms: number): FloorTableRef[] {
  return [
    ...Array.from({ length: hall }, (_, i) => ({ id: `h${i}`, name: `${i + 1}号桌`, areaKind: 'HALL' as const, isActive: true, sortOrder: i })),
    ...Array.from({ length: rooms }, (_, i) => ({ id: `r${i}`, name: `${101 + i}厅`, areaKind: 'ROOM' as const, isActive: true, sortOrder: i })),
  ]
}

const sample = (): FloorLayout => ({
  schema: FLOOR_LAYOUT_SCHEMA,
  canvas: { cols: 48, rows: 30 },
  tables: [{ tableId: 't1', x: 2, y: 2, w: 4, h: 4, shape: 'ROUND' }],
  elements: [{ id: 'wall-1', kind: 'WALL', x: 0, y: 0, w: 48, h: 0.5, label: '' }],
})

test('normalise: a valid layout survives unchanged and its fingerprint is stable', () => {
  const result = normalizeFloorLayout(sample())
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(result.layout, sample())
  assert.equal(floorLayoutFingerprint(result.layout), floorLayoutFingerprint(sample()))
})

test('normalise: positions snap to the lattice and boxes are pulled inside the canvas', () => {
  const result = normalizeFloorLayout({ ...sample(), canvas: { cols: 500, rows: 1 }, tables: [{ tableId: 't1', x: 999, y: -5, w: 1, h: 99.13, shape: 'SQUARE' }] })
  assert.equal(result.ok, true)
  if (!result.ok) return
  assert.deepEqual(result.layout.canvas, { cols: FLOOR_LIMITS.colsMax, rows: FLOOR_LIMITS.rowsMin })
  const [box] = result.layout.tables
  assert.equal(box.w, FLOOR_LIMITS.tableMin)
  assert.equal(box.h, FLOOR_LIMITS.rowsMin)
  assert.equal(box.x, FLOOR_LIMITS.colsMax - box.w)
  assert.equal(box.y, 0)
})

test('normalise: wrong types, duplicates, unknown tables and oversize input are refused', () => {
  const code = (input: unknown, known?: Set<string>) => {
    const result = normalizeFloorLayout(input, { knownTableIds: known })
    return result.ok ? 'OK' : result.code
  }
  assert.equal(code(null), 'LAYOUT_INVALID')
  assert.equal(code({ ...sample(), schema: 2 }), 'LAYOUT_INVALID')
  assert.equal(code({ ...sample(), tables: [{ ...sample().tables[0], x: Number.NaN }] }), 'LAYOUT_INVALID')
  assert.equal(code({ ...sample(), tables: [{ ...sample().tables[0], shape: 'HEXAGON' }] }), 'LAYOUT_INVALID')
  assert.equal(code({ ...sample(), tables: [{ ...sample().tables[0], tableId: 'a b' }] }), 'LAYOUT_INVALID')
  assert.equal(code({ ...sample(), elements: [{ ...sample().elements[0], kind: 'DOOR' }] }), 'LAYOUT_INVALID')
  assert.equal(code({ ...sample(), tables: [sample().tables[0], sample().tables[0]] }), 'LAYOUT_TABLE_DUPLICATE')
  assert.equal(code({ ...sample(), elements: [sample().elements[0], sample().elements[0]] }), 'LAYOUT_ELEMENT_DUPLICATE')
  assert.equal(code(sample(), new Set(['other'])), 'LAYOUT_TABLE_UNKNOWN')
  assert.equal(code(sample(), new Set(['t1'])), 'OK')
  assert.equal(code({ ...sample(), elements: Array.from({ length: FLOOR_LIMITS.maxElements + 1 }, (_, i) => ({ ...sample().elements[0], id: `w${i}` })) }), 'LAYOUT_TOO_LARGE')
  const dropped = normalizeFloorLayout(sample(), { knownTableIds: new Set(), dropUnknownTables: true })
  assert.equal(dropped.ok && dropped.layout.tables.length, 0)
})

test('normalise: element labels are trimmed, stripped of control characters and capped', () => {
  const result = normalizeFloorLayout({ ...sample(), elements: [{ ...sample().elements[0], label: ' \u0007前台收银区域非常非常非常非常非常非常非常长的名字 ' }] })
  assert.equal(result.ok, true)
  if (!result.ok) return
  const label = result.layout.elements[0].label
  assert.equal(label.length, FLOOR_LIMITS.labelMax)
  assert.ok(!label.includes('\u0007'))
})

test('default plan: every active table placed once, hall and rooms separated, deterministic', () => {
  const list = tables(17, 9)
  const plan = defaultFloorLayout(list)
  assert.deepEqual(plan, defaultFloorLayout([...list].reverse()))
  assert.equal(plan.tables.length, list.length)
  assert.equal(new Set(plan.tables.map((p) => p.tableId)).size, list.length)
  const valid = normalizeFloorLayout(plan, { knownTableIds: new Set(list.map((t) => t.id)) })
  assert.equal(valid.ok && floorLayoutFingerprint(valid.layout), floorLayoutFingerprint(plan))
  const partition = plan.elements.find((e) => e.kind === 'PARTITION')!
  for (const p of plan.tables) {
    if (p.tableId.startsWith('h')) assert.ok(p.x + p.w <= partition.x, `${p.tableId} left of the partition`)
    else assert.ok(p.x >= partition.x + partition.w, `${p.tableId} right of the partition`)
  }
  for (const [i, a] of plan.tables.entries()) {
    for (const b of plan.tables.slice(i + 1)) {
      const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y
      assert.ok(apart, `${a.tableId} and ${b.tableId} do not overlap`)
    }
  }
  assert.ok(plan.elements.some((e) => e.kind === 'ENTRANCE') && plan.elements.some((e) => e.kind === 'CASHIER'))
})

test('default plan: disabled tables stay off the plan; an empty store gets an empty canvas', () => {
  const list = tables(3, 0).map((t, i) => ({ ...t, isActive: i !== 1 }))
  const plan = defaultFloorLayout(list)
  assert.deepEqual(plan.tables.map((p) => p.tableId), ['h0', 'h2'])
  assert.equal(plan.elements.some((e) => e.kind === 'PARTITION'), false)
  assert.deepEqual(defaultFloorLayout([]).canvas, DEFAULT_CANVAS)
})

test('placing a table uses a free spot and never duplicates; shrinking the canvas keeps items inside', () => {
  const base = defaultFloorLayout(tables(4, 0))
  const extra: FloorTableRef = { id: 'new', name: 'New', areaKind: 'ROOM', isActive: true, sortOrder: 99 }
  const placed = placeTable(base, extra)
  assert.equal(placed.tables.length, base.tables.length + 1)
  assert.equal(placeTable(placed, extra), placed)
  const added = placed.tables.find((p) => p.tableId === 'new')!
  assert.equal(added.shape, 'RECT')
  assert.ok(findFreeSpot({ ...base, canvas: { cols: 24, rows: 16 }, tables: [{ tableId: 'x', x: 0, y: 0, w: 24, h: 16, shape: 'SQUARE' }], elements: [] }, { w: 4, h: 4 }) === null)
  const shrunk = refitLayout({ ...placed, canvas: { cols: 24, rows: 16 } })
  for (const p of shrunk.tables) assert.ok(p.x + p.w <= 24 && p.y + p.h <= 16)
})

test('a full canvas grows to take another table; at the size limit the table stays unplaced instead of covering one', () => {
  const full: FloorLayout = { schema: FLOOR_LAYOUT_SCHEMA, canvas: { cols: 24, rows: 16 }, tables: [{ tableId: 'x', x: 0, y: 0, w: 20, h: 16, shape: 'SQUARE' }], elements: [] }
  const grown = placeTable(full, { id: 'n', name: 'N', areaKind: 'HALL', isActive: true, sortOrder: 0 })
  assert.ok(grown.canvas.rows > 16)
  assert.equal(overlappingTables(grown).size, 0)
  const capped: FloorLayout = { ...full, canvas: { cols: 24, rows: FLOOR_LIMITS.rowsMax }, tables: [{ tableId: 'x', x: 0, y: 0, w: 20, h: 20, shape: 'SQUARE' }] }
  const crowded = { ...capped, tables: Array.from({ length: 5 }, (_, i) => ({ tableId: `x${i}`, x: 0, y: i * 19.2, w: 20, h: 19.2, shape: 'SQUARE' as const })) }
  assert.equal(placeTable(crowded, { id: 'n', name: 'N', areaKind: 'HALL', isActive: true, sortOrder: 0 }), crowded)
})

test('overlapping tables are detected, touching edges are not', () => {
  const box = (tableId: string, x: number, y: number) => ({ tableId, x, y, w: 4, h: 4, shape: 'SQUARE' as const })
  assert.deepEqual([...overlappingTables({ tables: [box('a', 0, 0), box('b', 4, 0), box('c', 8, 0)] })], [])
  assert.deepEqual([...overlappingTables({ tables: [box('a', 0, 0), box('b', 3, 3), box('c', 20, 0)] })].sort(), ['a', 'b'])
  // Shrinking the canvas can clamp two tables onto each other: the plan reports it.
  const shrunk = refitLayout({ schema: FLOOR_LAYOUT_SCHEMA, canvas: { cols: 48, rows: 30 }, tables: [box('a', 40, 0), box('b', 44, 0)], elements: [] })
  assert.equal(shrunk.canvas.cols, 48)
  const narrower = refitLayout({ ...shrunk, canvas: { cols: 40, rows: 30 } })
  assert.deepEqual([...overlappingTables(narrower)].sort(), ['a', 'b'])
})

test('wording: every language has every floor plan key', () => {
  const keys = (value: object, prefix = ''): string[] => Object.entries(value).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]))
  const zh = keys(FLOOR_PLAN_WORDS.zh).sort()
  for (const lang of ['en', 'km'] as const) {
    assert.deepEqual(keys(FLOOR_PLAN_WORDS[lang]).sort(), zh, lang)
    for (const key of zh) {
      const value = key.split('.').reduce<unknown>((acc, part) => (acc as Record<string, unknown>)[part], FLOOR_PLAN_WORDS[lang])
      assert.ok(typeof value === 'string' && value.length > 0, `${lang}.${key}`)
    }
  }
})

test('boundary: the floor plan never touches business records, polling or printing', () => {
  const store = read('lib/dine-in/floor-layout-store.ts')
  for (const forbidden of ['diningMeal', 'diningBatch', 'saleRecord', 'paymentIntent', 'diningTable.update', 'diningTable.create', 'diningTable.delete']) {
    assert.ok(!store.includes(forbidden), `store module must not use ${forbidden}`)
  }
  const ui = read('app/desktop/dine-in/components/DiningFloorPlan.tsx') + read('app/desktop/dine-in/components/DiningTableOverview.tsx')
  assert.ok(!/setInterval\(/.test(ui), 'no new polling in the table overview')
  for (const forbidden of ['eshopV3Printing', '/api/print', '/api/dine-in/sessions']) assert.ok(!ui.includes(forbidden), `UI must not reach ${forbidden}`)
  const model = read('lib/dine-in/floor-layout.ts')
  assert.ok(!/^import /m.test(model), 'the layout model is dependency-free so browser and server share it')
  const migration = read('prisma/migrations/20261214120000_es_dine_in_floorplan_01/migration.sql')
  const uncommented = migration.replace(/--.*$/gm, '')
  const acl = uncommented.match(/DO \$acl\$[\s\S]*?END \$acl\$;/g) ?? []
  assert.equal(acl.length, 1, 'one role hardening block')
  assert.match(acl[0], /ARRAY\['anon','authenticated'\]/)
  assert.match(acl[0], /REVOKE ALL ON public\."DiningFloorLayout" FROM %I/)
  assert.doesNotMatch(acl[0], /GRANT|DROP|DELETE|UPDATE|INSERT/i)
  const statements = uncommented.replace(acl[0], '').split(';').map((part) => part.replace(/\s+/g, ' ').trim()).filter(Boolean)
  assert.equal(statements.length, 5)
  for (const statement of statements) {
    assert.ok(/^(CREATE TABLE "DiningFloorLayout" |CREATE UNIQUE INDEX "DiningFloorLayout_[A-Za-z_]+" ON "DiningFloorLayout"|ALTER TABLE "DiningFloorLayout" ADD CONSTRAINT |REVOKE ALL ON public\."DiningFloorLayout" FROM PUBLIC$|ALTER TABLE public\."DiningFloorLayout" ENABLE ROW LEVEL SECURITY$)/.test(statement), `the migration only adds and hardens the new table: ${statement.slice(0, 60)}`)
  }
})
