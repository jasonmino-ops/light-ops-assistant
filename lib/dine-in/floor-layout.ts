/**
 * ES-DINE-IN-FLOORPLAN-01 — the visual floor plan of one store.
 *
 * Pure presentation configuration, shared by the browser and the server. A layout
 * only says where each existing DiningTable is drawn and which fixtures (walls,
 * entrance, cashier …) surround it. It never carries meal, bill, order or table
 * state, and nothing in the business flow reads it.
 *
 * Coordinates are grid units of a fixed-aspect canvas (`cols` × `rows`), so the
 * same layout looks the same on every terminal whatever its screen width.
 */

export const FLOOR_LAYOUT_SCHEMA = 1 as const

export const FLOOR_SHAPES = ['SQUARE', 'ROUND', 'RECT'] as const
export type FloorShape = (typeof FLOOR_SHAPES)[number]

export const FLOOR_ELEMENT_KINDS = ['WALL', 'PARTITION', 'ENTRANCE', 'AISLE', 'CASHIER'] as const
export type FloorElementKind = (typeof FLOOR_ELEMENT_KINDS)[number]

export type FloorCanvas = { cols: number; rows: number }
export type FloorTablePlacement = { tableId: string; x: number; y: number; w: number; h: number; shape: FloorShape }
export type FloorElement = { id: string; kind: FloorElementKind; x: number; y: number; w: number; h: number; label: string }
export type FloorLayout = {
  schema: typeof FLOOR_LAYOUT_SCHEMA
  canvas: FloorCanvas
  tables: FloorTablePlacement[]
  elements: FloorElement[]
}

/** What the layout needs to know about a table; a subset of DiningTableView. */
export type FloorTableRef = { id: string; areaKind: 'HALL' | 'ROOM'; isActive: boolean; sortOrder: number; name: string }

export const FLOOR_LIMITS = {
  colsMin: 24, colsMax: 96, rowsMin: 16, rowsMax: 96,
  tableMin: 2, tableMax: 20,
  elementMin: 0.5,
  maxTables: 500, maxElements: 200,
  labelMax: 20,
  /** Positions and sizes are kept on a quarter-unit lattice. */
  step: 0.25,
} as const

export const DEFAULT_CANVAS: FloorCanvas = { cols: 48, rows: 30 }

/** Default footprint per shape, in grid units. */
export const SHAPE_SIZE: Record<FloorShape, { w: number; h: number }> = {
  SQUARE: { w: 4, h: 4 },
  ROUND: { w: 4, h: 4 },
  RECT: { w: 8, h: 4 },
}

export const ELEMENT_SIZE: Record<FloorElementKind, { w: number; h: number }> = {
  WALL: { w: 12, h: 0.5 },
  PARTITION: { w: 0.5, h: 8 },
  ENTRANCE: { w: 6, h: 2 },
  AISLE: { w: 16, h: 3 },
  CASHIER: { w: 6, h: 3 },
}

export type FloorLayoutRefusal =
  | 'LAYOUT_INVALID'
  | 'LAYOUT_TOO_LARGE'
  | 'LAYOUT_TABLE_DUPLICATE'
  | 'LAYOUT_TABLE_UNKNOWN'
  | 'LAYOUT_ELEMENT_DUPLICATE'

export type FloorLayoutResult = { ok: true; layout: FloorLayout } | { ok: false; code: FloorLayoutRefusal }

const ELEMENT_ID = /^[A-Za-z0-9_-]{1,40}$/
const TABLE_ID = /^[A-Za-z0-9_-]{1,64}$/

function lattice(value: number): number {
  return Math.round(value / FLOOR_LIMITS.step) * FLOOR_LIMITS.step
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function record(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Keeps a box on the lattice, inside its size bounds and inside the canvas. */
export function fitBox<T extends { x: number; y: number; w: number; h: number }>(box: T, canvas: FloorCanvas, minSize: number, maxSize: number): T {
  const w = clamp(lattice(box.w), minSize, Math.min(maxSize, canvas.cols))
  const h = clamp(lattice(box.h), minSize, Math.min(maxSize, canvas.rows))
  const x = clamp(lattice(box.x), 0, canvas.cols - w)
  const y = clamp(lattice(box.y), 0, canvas.rows - h)
  return { ...box, x, y, w, h }
}

export function fitTable(placement: FloorTablePlacement, canvas: FloorCanvas): FloorTablePlacement {
  return fitBox(placement, canvas, FLOOR_LIMITS.tableMin, FLOOR_LIMITS.tableMax)
}

export function fitElement(element: FloorElement, canvas: FloorCanvas): FloorElement {
  return fitBox(element, canvas, FLOOR_LIMITS.elementMin, Math.max(canvas.cols, canvas.rows))
}

export function fitCanvas(canvas: FloorCanvas): FloorCanvas {
  return {
    cols: clamp(Math.round(canvas.cols), FLOOR_LIMITS.colsMin, FLOOR_LIMITS.colsMax),
    rows: clamp(Math.round(canvas.rows), FLOOR_LIMITS.rowsMin, FLOOR_LIMITS.rowsMax),
  }
}

/** Re-fits every item after the canvas changed size. */
export function refitLayout(layout: FloorLayout): FloorLayout {
  const canvas = fitCanvas(layout.canvas)
  return {
    ...layout,
    canvas,
    tables: layout.tables.map((placement) => fitTable(placement, canvas)),
    elements: layout.elements.map((element) => fitElement(element, canvas)),
  }
}

/**
 * Structural validation and deterministic normalisation (lattice, bounds). Values
 * out of range are pulled back in; wrong types, duplicates and unknown tables are
 * refused. `knownTableIds` restricts placements to the store's own tables; with
 * `dropUnknownTables` a stored layout simply forgets tables that are gone.
 */
export function normalizeFloorLayout(
  input: unknown,
  options: { knownTableIds?: ReadonlySet<string>; dropUnknownTables?: boolean } = {},
): FloorLayoutResult {
  if (!record(input) || input.schema !== FLOOR_LAYOUT_SCHEMA || !record(input.canvas)) return { ok: false, code: 'LAYOUT_INVALID' }
  const { cols, rows } = input.canvas
  if (!finite(cols) || !finite(rows)) return { ok: false, code: 'LAYOUT_INVALID' }
  if (!Array.isArray(input.tables) || !Array.isArray(input.elements)) return { ok: false, code: 'LAYOUT_INVALID' }
  if (input.tables.length > FLOOR_LIMITS.maxTables || input.elements.length > FLOOR_LIMITS.maxElements) return { ok: false, code: 'LAYOUT_TOO_LARGE' }
  const canvas = fitCanvas({ cols, rows })

  const tables: FloorTablePlacement[] = []
  const seenTables = new Set<string>()
  for (const raw of input.tables) {
    if (!record(raw) || typeof raw.tableId !== 'string' || !TABLE_ID.test(raw.tableId)) return { ok: false, code: 'LAYOUT_INVALID' }
    if (![raw.x, raw.y, raw.w, raw.h].every(finite)) return { ok: false, code: 'LAYOUT_INVALID' }
    if (!FLOOR_SHAPES.includes(raw.shape as FloorShape)) return { ok: false, code: 'LAYOUT_INVALID' }
    if (seenTables.has(raw.tableId)) return { ok: false, code: 'LAYOUT_TABLE_DUPLICATE' }
    seenTables.add(raw.tableId)
    if (options.knownTableIds && !options.knownTableIds.has(raw.tableId)) {
      if (options.dropUnknownTables) continue
      return { ok: false, code: 'LAYOUT_TABLE_UNKNOWN' }
    }
    tables.push(fitTable({ tableId: raw.tableId, x: raw.x as number, y: raw.y as number, w: raw.w as number, h: raw.h as number, shape: raw.shape as FloorShape }, canvas))
  }

  const elements: FloorElement[] = []
  const seenElements = new Set<string>()
  for (const raw of input.elements) {
    if (!record(raw) || typeof raw.id !== 'string' || !ELEMENT_ID.test(raw.id)) return { ok: false, code: 'LAYOUT_INVALID' }
    if (![raw.x, raw.y, raw.w, raw.h].every(finite)) return { ok: false, code: 'LAYOUT_INVALID' }
    if (!FLOOR_ELEMENT_KINDS.includes(raw.kind as FloorElementKind)) return { ok: false, code: 'LAYOUT_INVALID' }
    if (raw.label !== undefined && typeof raw.label !== 'string') return { ok: false, code: 'LAYOUT_INVALID' }
    if (seenElements.has(raw.id)) return { ok: false, code: 'LAYOUT_ELEMENT_DUPLICATE' }
    seenElements.add(raw.id)
    const label = typeof raw.label === 'string' ? raw.label.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, FLOOR_LIMITS.labelMax) : ''
    elements.push(fitElement({ id: raw.id, kind: raw.kind as FloorElementKind, x: raw.x as number, y: raw.y as number, w: raw.w as number, h: raw.h as number, label }, canvas))
  }

  return { ok: true, layout: { schema: FLOOR_LAYOUT_SCHEMA, canvas, tables, elements } }
}

/** Stable text form, used to recognise a re-sent identical layout. */
export function floorLayoutFingerprint(layout: FloorLayout): string {
  return JSON.stringify({
    schema: layout.schema,
    canvas: [layout.canvas.cols, layout.canvas.rows],
    tables: layout.tables.map((t) => [t.tableId, t.x, t.y, t.w, t.h, t.shape]),
    elements: layout.elements.map((e) => [e.id, e.kind, e.x, e.y, e.w, e.h, e.label]),
  })
}

function overlaps(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, gap = 0): boolean {
  return a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap
}

/**
 * First free spot for a box of the given size, scanning row by row, or null when
 * the canvas has no room. Used when a table is put onto an existing plan.
 */
export function findFreeSpot(layout: FloorLayout, size: { w: number; h: number }): { x: number; y: number } | null {
  const taken = [...layout.tables, ...layout.elements.filter((e) => e.kind !== 'AISLE')]
  for (let y = 1; y + size.h <= layout.canvas.rows; y += 1) {
    for (let x = 1; x + size.w <= layout.canvas.cols; x += 1) {
      const box = { x, y, w: size.w, h: size.h }
      if (!taken.some((other) => overlaps(box, other, 1))) return { x, y }
    }
  }
  return null
}

/**
 * Puts one more table on the plan at the first free spot. When the canvas is
 * full it grows downwards; at the size limit the table stays unplaced (and so
 * stays reachable in the list below the plan) rather than covering another.
 */
export function placeTable(layout: FloorLayout, table: FloorTableRef): FloorLayout {
  if (layout.tables.some((t) => t.tableId === table.id)) return layout
  const shape: FloorShape = table.areaKind === 'ROOM' ? 'RECT' : 'SQUARE'
  const size = SHAPE_SIZE[shape]
  let current = layout
  for (;;) {
    const spot = findFreeSpot(current, size)
    if (spot) return { ...current, tables: [...current.tables, fitTable({ tableId: table.id, ...spot, ...size, shape }, current.canvas)] }
    if (current.canvas.rows >= FLOOR_LIMITS.rowsMax) return layout
    current = { ...current, canvas: fitCanvas({ cols: current.canvas.cols, rows: current.canvas.rows + size.h + 1 }) }
  }
}

/** Tables whose box overlaps another table's box: one may hide the other. */
export function overlappingTables(layout: Pick<FloorLayout, 'tables'>): Set<string> {
  const found = new Set<string>()
  layout.tables.forEach((a, i) => {
    for (const b of layout.tables.slice(i + 1)) {
      if (overlaps(a, b)) { found.add(a.tableId); found.add(b.tableId) }
    }
  })
  return found
}

function byOrder(a: FloorTableRef, b: FloorTableRef): number {
  return a.sortOrder - b.sortOrder || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
}

/**
 * The default plan: hall tables in a grid on the left, rooms in a grid on the
 * right behind a partition, cashier and entrance along the bottom. The split is
 * chosen so the canvas stays landscape. Deterministic for a given table list;
 * tables that do not fit stay unplaced and remain reachable.
 */
export function defaultFloorLayout(tables: readonly FloorTableRef[]): FloorLayout {
  const active = tables.filter((t) => t.isActive)
  const hall = active.filter((t) => t.areaKind !== 'ROOM').sort(byOrder)
  const rooms = active.filter((t) => t.areaKind === 'ROOM').sort(byOrder)
  const hallPitch = 6
  const room = { w: 8, h: 4, pitchX: 10, pitchY: 5 }
  const bottom = 6

  type Plan = { cols: number; rows: number; roomCols: number; hallPerRow: number }
  const planFor = (cols: number): Plan => {
    const options = rooms.length === 0 ? [0] : Array.from({ length: Math.min(4, rooms.length) }, (_, i) => i + 1)
    let best: Plan | null = null
    for (const roomCols of options) {
      const roomWidth = roomCols ? roomCols * room.pitchX + 2 : 0
      const hallWidth = cols - roomWidth - 2
      const hallPerRow = Math.floor(hallWidth / hallPitch)
      if (hall.length > 0 && hallPerRow < 1) continue
      const hallRows = hall.length ? Math.ceil(hall.length / hallPerRow) * hallPitch : 0
      const roomRows = roomCols ? Math.ceil(rooms.length / roomCols) * room.pitchY : 0
      const rows = Math.max(DEFAULT_CANVAS.rows, Math.max(hallRows, roomRows) + 2 + bottom)
      if (!best || rows < best.rows) best = { cols, rows, roomCols, hallPerRow: Math.max(1, hallPerRow) }
    }
    return best ?? { cols, rows: DEFAULT_CANVAS.rows, roomCols: 0, hallPerRow: Math.floor((cols - 2) / hallPitch) }
  }
  // Grow the width with the floor so a large restaurant keeps a landscape canvas.
  let chosen = planFor(DEFAULT_CANVAS.cols)
  for (let cols = DEFAULT_CANVAS.cols + 8; cols <= FLOOR_LIMITS.colsMax && chosen.rows * 1.4 > chosen.cols; cols += 8) {
    chosen = planFor(cols)
  }
  const canvas = fitCanvas({ cols: chosen.cols, rows: chosen.rows })
  const placements: FloorTablePlacement[] = []
  const usableBottom = canvas.rows - bottom

  hall.forEach((table, index) => {
    const x = 2 + (index % chosen.hallPerRow) * hallPitch
    const y = 2 + Math.floor(index / chosen.hallPerRow) * hallPitch
    if (y + SHAPE_SIZE.SQUARE.h <= usableBottom) placements.push({ tableId: table.id, x, y, ...SHAPE_SIZE.SQUARE, shape: 'SQUARE' })
  })
  const roomLeft = canvas.cols - chosen.roomCols * room.pitchX
  rooms.forEach((table, index) => {
    const x = roomLeft + (index % chosen.roomCols) * room.pitchX
    const y = 2 + Math.floor(index / chosen.roomCols) * room.pitchY
    if (y + room.h <= usableBottom) placements.push({ tableId: table.id, x, y, w: room.w, h: room.h, shape: 'RECT' })
  })

  const elements: FloorElement[] = []
  if (chosen.roomCols) elements.push({ id: 'partition-1', kind: 'PARTITION', x: roomLeft - 2, y: 1, w: 0.5, h: usableBottom - 1, label: '' })
  elements.push(
    { id: 'cashier-1', kind: 'CASHIER', x: 2, y: canvas.rows - 4, w: 6, h: 3, label: '' },
    { id: 'entrance-1', kind: 'ENTRANCE', x: Math.round(canvas.cols / 2) - 3, y: canvas.rows - 2, w: 6, h: 2, label: '' },
  )
  return {
    schema: FLOOR_LAYOUT_SCHEMA,
    canvas,
    tables: placements.map((p) => fitTable(p, canvas)),
    elements: elements.map((e) => fitElement(e, canvas)),
  }
}

export function emptyFloorLayout(): FloorLayout {
  return { schema: FLOOR_LAYOUT_SCHEMA, canvas: { ...DEFAULT_CANVAS }, tables: [], elements: [] }
}

export function newElementId(layout: FloorLayout, kind: FloorElementKind): string {
  const prefix = kind.toLowerCase()
  let n = 1
  const ids = new Set(layout.elements.map((e) => e.id))
  while (ids.has(`${prefix}-${n}`)) n += 1
  return `${prefix}-${n}`
}
