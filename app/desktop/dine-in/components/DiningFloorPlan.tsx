'use client'

/**
 * ES-DINE-IN-FLOORPLAN-01 — the visual floor plan.
 *
 * FloorPlanBoard (business mode) draws the saved plan and hands every table tap
 * to the same handlers the card view uses: it adds no business action.
 * FloorPlanEditor (edit mode) changes only a local draft until the owner saves.
 * Both work with mouse and touch through pointer events.
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { formatMoney } from '@/lib/currency'
import type { DiningTableView } from '@/lib/dine-in/commands'
import type { DiningDict } from '@/lib/dine-in/i18n'
import {
  ELEMENT_SIZE, FLOOR_ELEMENT_KINDS, FLOOR_LIMITS, FLOOR_SHAPES, SHAPE_SIZE,
  defaultFloorLayout, fitElement, fitTable, floorLayoutFingerprint, newElementId, overlappingTables, placeTable, refitLayout,
  type FloorElement, type FloorElementKind, type FloorLayout, type FloorShape, type FloorTablePlacement,
} from '@/lib/dine-in/floor-layout'
import type { FloorPlanWords } from '@/lib/dine-in/floor-plan-i18n'

type Area = 'ALL' | 'HALL' | 'ROOM'
type Box = { x: number; y: number; w: number; h: number }
type Selection = { kind: 'table' | 'element'; id: string } | null

const COLORS = {
  free: { background: '#ffffff', border: '#94a3b8', text: '#0f172a' },
  dining: { background: '#fff7ed', border: '#f59e0b', text: '#7c2d12' },
  paid: { background: '#ecfdf5', border: '#10b981', text: '#064e3b' },
  off: { background: '#f1f5f9', border: '#cbd5e1', text: '#94a3b8' },
}

const ELEMENT_STYLE: Record<FloorElementKind, CSSProperties> = {
  WALL: { background: '#334155', border: '1px solid #1e293b', color: '#f8fafc' },
  PARTITION: { background: '#94a3b8', border: '1px solid #64748b', color: '#0f172a' },
  ENTRANCE: { background: '#dcfce7', border: '2px dashed #16a34a', color: '#166534' },
  AISLE: { background: 'repeating-linear-gradient(45deg,#f8fafc,#f8fafc 6px,#eef2f7 6px,#eef2f7 12px)', border: '1px dashed #cbd5e1', color: '#94a3b8' },
  CASHIER: { background: '#e0e7ff', border: '2px solid #6366f1', color: '#3730a3' },
}

const s: Record<string, CSSProperties> = {
  bar: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 10 },
  spacer: { flex: 1 },
  btn: { minHeight: 40, padding: '0 14px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit', touchAction: 'manipulation' },
  btnOn: { background: '#0f172a', borderColor: '#0f172a', color: '#fff' },
  primary: { minHeight: 40, padding: '0 18px', borderRadius: 10, border: 'none', background: '#2563eb', color: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', touchAction: 'manipulation' },
  danger: { minHeight: 40, padding: '0 14px', borderRadius: 10, border: '1px solid #fecaca', background: '#fff1f2', color: '#b91c1c', fontSize: 14, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' },
  stepper: { display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 13, color: '#475569', fontWeight: 700 },
  stepBtn: { width: 40, height: 40, borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', fontSize: 18, fontWeight: 900, cursor: 'pointer', color: '#0f172a', touchAction: 'manipulation' },
  stepValue: { minWidth: 34, textAlign: 'center', fontVariantNumeric: 'tabular-nums', color: '#0f172a' },
  canvasWrap: { width: '100%', display: 'flex', justifyContent: 'center' },
  canvas: { position: 'relative', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 14, overflow: 'hidden', userSelect: 'none', WebkitUserSelect: 'none' },
  chip: { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px', borderRadius: 999, background: '#fff', border: '1px solid #e2e8f0', fontSize: 13, fontWeight: 700, color: '#334155' },
  dot: { width: 10, height: 10, borderRadius: 5, display: 'inline-block' },
  tray: { marginTop: 12, background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 12 },
  trayTitle: { fontSize: 13, fontWeight: 800, color: '#475569', marginBottom: 8 },
  trayRow: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  trayItem: { minHeight: 44, padding: '6px 12px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', fontSize: 14, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit', color: '#0f172a', textAlign: 'left' },
  editGrid: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 280px', gap: 12, alignItems: 'start' },
  side: { background: '#fff', border: '1px solid #e2e8f0', borderRadius: 14, padding: 12, display: 'flex', flexDirection: 'column', gap: 12 },
  sideTitle: { fontSize: 13, fontWeight: 800, color: '#475569' },
  hint: { fontSize: 12, color: '#64748b', lineHeight: 1.5 },
  banner: { padding: '10px 12px', borderRadius: 10, fontSize: 13, fontWeight: 700, marginBottom: 10 },
  input: { minHeight: 40, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 14, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' },
}

/**
 * Fits the canvas into the visible width and, where possible, the height left
 * below it. On short screens (1024×600 cashiers) at least `minViewportShare` of
 * the window height is used, so tables stay large enough to tap; the page then
 * scrolls a little instead.
 */
function useCellSize(cols: number, rows: number, reserveBelow: number, minViewportShare = 0.7) {
  const wrap = useRef<HTMLDivElement | null>(null)
  const [cell, setCell] = useState(16)
  useLayoutEffect(() => {
    const element = wrap.current
    if (!element) return
    const measure = () => {
      const rect = element.getBoundingClientRect()
      const width = Math.max(240, rect.width)
      const top = Math.max(0, rect.top)
      const height = Math.max(260, window.innerHeight - top - reserveBelow, window.innerHeight * minViewportShare)
      setCell(Math.max(6, Math.min(width / cols, height / rows)))
    }
    measure()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    window.addEventListener('resize', measure)
    return () => { observer?.disconnect(); window.removeEventListener('resize', measure) }
  }, [cols, rows, reserveBelow])
  return { wrap, cell }
}

function tableTone(table: DiningTableView) {
  if (table.meal?.state === 'OPEN') return COLORS.dining
  if (table.meal?.state === 'PAID') return COLORS.paid
  if (!table.isActive) return COLORS.off
  return COLORS.free
}

function radius(shape: FloorShape, px: { w: number; h: number }) {
  return shape === 'ROUND' ? '50%' : shape === 'RECT' ? Math.min(10, px.h / 5) : Math.min(14, Math.min(px.w, px.h) / 5)
}

/** Rough text width in em: CJK and Khmer glyphs are wide, Latin digits narrow. */
function textEm(text: string): number {
  let em = 0
  for (const char of text) em += /[\u1780-\u17ff\u2e80-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(char) ? 1 : 0.62
  return Math.max(1, em)
}

/** The largest font that keeps a table name on one line inside its box. */
export function nameFontSize(name: string, boxWidth: number, boxHeight: number, max = 22): number {
  // Border and padding take ~10px; bold glyphs run ~10% wider than the estimate.
  return Math.max(9, Math.min(max, (boxWidth - 12) / (textEm(name) * 1.1), boxHeight / 2.6))
}

function TableFace({ table, placement, cell, t, words, currencyCode, now }: { table: DiningTableView; placement: FloorTablePlacement; cell: number; t: DiningDict; words: FloorPlanWords; currencyCode: string; now: number }) {
  const w = placement.w * cell
  const h = placement.h * cell
  const meal = table.meal
  const notice = Boolean(meal && meal.pendingNoticeCount > 0)
  // The notice dot sits in front of the name and takes about one narrow glyph.
  const nameSize = nameFontSize(notice ? `•${table.name}` : table.name, w, h)
  const metaSize = Math.max(10, Math.min(13, Math.min(w, h) / 6))
  const minutes = meal ? Math.max(0, Math.floor((now - Date.parse(meal.openedAt)) / 60_000)) : 0
  const fullGuests = meal ? `${meal.guestCount} ${t.guests} · ${minutes} ${t.minutes}` : ''
  const guestsText = meal && textEm(fullGuests) * metaSize * 1.1 > w - 12 ? `${meal.guestCount}${t.guests}·${minutes}′` : fullGuests
  // Lines are granted by priority until the box is full: name, then the amount or
  // status, then guests and time, then the notice wording. Nothing is pushed out.
  let room = h - 10 - nameSize * 1.15
  const fits = (size: number) => { const need = size * 1.3; if (room < need) return false; room -= need; return true }
  const line: CSSProperties = { fontSize: metaSize, fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%', lineHeight: 1.2 }
  const primary = meal ? fits(metaSize + 1) : fits(metaSize)
  const guests = meal ? fits(metaSize) : false
  const noticeText = notice && w >= 110 ? fits(metaSize) : false
  return (
    <>
      <span style={{ fontSize: nameSize, fontWeight: 900, lineHeight: 1.15, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%', textAlign: 'center' }}>
        {notice && <span style={{ color: '#b45309', fontSize: Math.max(8, nameSize * 0.5), verticalAlign: 'middle', marginRight: 1 }} aria-label={t.noticePending}>●</span>}
        {table.name}
      </span>
      {meal ? (
        <>
          {guests && <span style={{ ...line, fontWeight: 700 }}>{guestsText}</span>}
          {primary && (meal.state === 'OPEN'
            ? <span style={{ ...line, fontSize: metaSize + 1, fontWeight: 900 }}>{formatMoney(Number(meal.unpaidAmount), currencyCode)}</span>
            : <span style={line}>{t.tableAwaitingClear}</span>)}
          {noticeText && <span style={{ ...line, color: '#b45309' }}>{t.noticePending}</span>}
        </>
      ) : (
        primary && <span style={{ ...line, fontWeight: 700 }}>{table.isActive ? t.tableFree : words.disabledOnPlan}</span>
      )}
    </>
  )
}

function ElementFace({ element, cell, words }: { element: FloorElement; cell: number; words: FloorPlanWords }) {
  const w = element.w * cell
  const h = element.h * cell
  if (Math.min(w, h) < 14 || Math.max(w, h) < 40) return null
  const vertical = h > w * 1.6
  return (
    <span style={{ fontSize: Math.max(10, Math.min(14, Math.min(w, h) / 2.2)), fontWeight: 800, writingMode: vertical ? 'vertical-rl' : undefined, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%', maxHeight: '100%' }}>
      {element.label || words.elements[element.kind]}
    </span>
  )
}

function boxStyle(box: Box, cell: number): CSSProperties {
  return { position: 'absolute', left: box.x * cell, top: box.y * cell, width: box.w * cell, height: box.h * cell, boxSizing: 'border-box' }
}

const centered: CSSProperties = { display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, padding: 3, overflow: 'hidden' }

/** What a screen reader announces for a table on the plan: the card's information. */
function describeTable(table: DiningTableView, t: DiningDict, currencyCode: string, now: number): string {
  const meal = table.meal
  if (!meal) return `${table.name} · ${table.isActive ? t.tableFree : t.tableDisabled}`
  const minutes = Math.max(0, Math.floor((now - Date.parse(meal.openedAt)) / 60_000))
  return [
    table.name,
    meal.state === 'PAID' ? t.tableAwaitingClear : t.tableDining,
    `${meal.guestCount} ${t.guests}`,
    `${minutes} ${t.minutes}`,
    meal.state === 'OPEN' ? `${t.unpaid} ${formatMoney(Number(meal.unpaidAmount), currencyCode)}` : '',
    meal.pendingNoticeCount > 0 ? t.noticePending : '',
  ].filter(Boolean).join(' · ')
}

export function floorStats(tables: DiningTableView[]) {
  let free = 0, dining = 0, awaiting = 0
  for (const table of tables) {
    if (table.meal?.state === 'OPEN') dining += 1
    else if (table.meal?.state === 'PAID') awaiting += 1
    else if (table.isActive) free += 1
  }
  return { free, dining, awaiting }
}

export function FloorLegend({ tables, words }: { tables: DiningTableView[]; words: FloorPlanWords }) {
  const stats = floorStats(tables)
  return (
    <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }} data-floor-stats>
      <span style={s.chip}><i style={{ ...s.dot, background: COLORS.free.background, border: `2px solid ${COLORS.free.border}` }} />{words.countFree} {stats.free}</span>
      <span style={s.chip}><i style={{ ...s.dot, background: COLORS.dining.border }} />{words.countDining} {stats.dining}</span>
      <span style={s.chip}><i style={{ ...s.dot, background: COLORS.paid.border }} />{words.countAwaiting} {stats.awaiting}</span>
    </span>
  )
}

type BoardProps = {
  t: DiningDict
  words: FloorPlanWords
  layout: FloorLayout
  tables: DiningTableView[]
  area: Area
  canOpen: boolean
  currencyCode: string
  now: number
  onOpenRequest: (table: DiningTableView) => void
  onEnterMeal: (mealId: string) => void
}

/** Business mode: the plan is read-only and a table tap does what a card tap does. */
export function FloorPlanBoard({ t, words, layout, tables, area, canOpen, currencyCode, now, onOpenRequest, onEnterMeal }: BoardProps) {
  const { wrap, cell } = useCellSize(layout.canvas.cols, layout.canvas.rows, 24)
  const byId = useMemo(() => new Map(tables.map((table) => [table.id, table])), [tables])
  const placed = new Set(layout.tables.map((p) => p.tableId))
  // A table another one overlaps may be hidden on the plan, so it is also offered below.
  const covered = useMemo(() => overlappingTables(layout), [layout])
  const unplaced = tables.filter((table) => (!placed.has(table.id) || covered.has(table.id)) && (table.isActive || table.meal) && (area === 'ALL' || table.areaKind === area))
  const tap = (table: DiningTableView) => (table.meal ? onEnterMeal(table.meal.mealId) : onOpenRequest(table))
  const disabledOf = (table: DiningTableView) => !table.meal && (!canOpen || !table.isActive)

  return (
    <div>
      <div ref={wrap} style={s.canvasWrap}>
        <div style={{ ...s.canvas, width: layout.canvas.cols * cell, height: layout.canvas.rows * cell }} data-floor-canvas="business">
          {[...layout.elements].sort((a, b) => Number(b.kind === 'AISLE') - Number(a.kind === 'AISLE')).map((element) => (
            <div key={element.id} aria-hidden style={{ ...boxStyle(element, cell), ...ELEMENT_STYLE[element.kind], ...centered, borderRadius: element.kind === 'WALL' || element.kind === 'PARTITION' ? 2 : 8, pointerEvents: 'none', opacity: 0.9 }}>
              <ElementFace element={element} cell={cell} words={words} />
            </div>
          ))}
          {layout.tables.map((placement) => {
            const table = byId.get(placement.tableId)
            // A disabled table with nothing on it is hidden, as in the card view.
            if (!table || (!table.isActive && !table.meal)) return null
            const tone = tableTone(table)
            const dim = area !== 'ALL' && table.areaKind !== area
            const disabled = disabledOf(table)
            const px = { w: placement.w * cell, h: placement.h * cell }
            return (
              <button
                key={placement.tableId}
                type="button"
                disabled={disabled}
                data-floor-table={table.name}
                aria-label={describeTable(table, t, currencyCode, now)}
                onClick={() => tap(table)}
                style={{
                  ...boxStyle(placement, cell), ...centered,
                  background: tone.background, color: tone.text, border: `2px solid ${tone.border}`,
                  borderRadius: radius(placement.shape, px), cursor: disabled ? 'default' : 'pointer', fontFamily: 'inherit',
                  boxShadow: table.meal ? '0 2px 6px rgba(15,23,42,.12)' : 'none', opacity: dim ? 0.25 : disabled ? 0.6 : 1,
                  // Tables in use stay on top if the owner let two overlap.
                  touchAction: 'manipulation', zIndex: table.meal ? 3 : 2,
                }}
              >
                <TableFace table={table} placement={placement} cell={cell} t={t} words={words} currencyCode={currencyCode} now={now} />
              </button>
            )
          })}
        </div>
      </div>
      {unplaced.length > 0 && (
        <div style={s.tray} data-floor-unplaced>
          <div style={s.trayTitle}>{words.unplacedTray}</div>
          <div style={s.trayRow}>
            {unplaced.map((table) => {
              const tone = tableTone(table)
              const disabled = disabledOf(table)
              return (
                <button key={table.id} type="button" disabled={disabled} onClick={() => tap(table)} style={{ ...s.trayItem, background: tone.background, borderColor: tone.border, color: tone.text, opacity: disabled ? 0.6 : 1 }}>
                  {table.name} · {table.meal ? (table.meal.state === 'PAID' ? t.tableAwaitingClear : t.tableDining) : t.tableFree}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )
}

function Stepper({ label, value, onMinus, onPlus, testId }: { label: string; value: string; onMinus: () => void; onPlus: () => void; testId?: string }) {
  return (
    <span style={s.stepper} data-stepper={testId}>
      {label}
      <button type="button" style={s.stepBtn} aria-label={`${label} −`} onClick={onMinus}>−</button>
      <span style={s.stepValue}>{value}</span>
      <button type="button" style={s.stepBtn} aria-label={`${label} +`} onClick={onPlus}>+</button>
    </span>
  )
}

export type FloorSaveOutcome =
  | { kind: 'saved' }
  | { kind: 'conflict' }
  | { kind: 'unknown' }
  | { kind: 'refused'; code: string }

type EditorProps = {
  t: DiningDict
  words: FloorPlanWords
  tables: DiningTableView[]
  /** The stored plan the draft starts from; null when the store has none yet. */
  base: FloorLayout | null
  online: boolean
  onSave: (layout: FloorLayout) => Promise<FloorSaveOutcome>
  /** ok:false when the latest plan could not be read; the draft is then kept. */
  onReloadLatest: () => Promise<{ ok: true; layout: FloorLayout | null } | { ok: false }>
  onClose: () => void
}

type Drag = { pointerId: number; mode: 'move' | 'resize'; target: NonNullable<Selection>; startX: number; startY: number; origin: Box; moved: boolean }

/** Edit mode: a local draft of the plan; nothing is stored until Save. */
export function FloorPlanEditor({ t, words, tables, base, online, onSave, onReloadLatest, onClose }: EditorProps) {
  const initial = useMemo(() => base ?? defaultFloorLayout(tables), [base]) // eslint-disable-line react-hooks/exhaustive-deps
  const [savedPoint, setSavedPoint] = useState(() => floorLayoutFingerprint(base ?? { ...initial, tables: [], elements: [] }))
  const [draft, setDraft] = useState<FloorLayout>(initial)
  const [selected, setSelected] = useState<Selection>(null)
  const [snap, setSnap] = useState(true)
  const [confirmReset, setConfirmReset] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'saving'>('idle')
  const [message, setMessage] = useState<{ tone: 'error' | 'warn' | 'ok'; text: string; reload?: boolean } | null>(null)
  const drag = useRef<Drag | null>(null)
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const { wrap, cell } = useCellSize(draft.canvas.cols, draft.canvas.rows, 24, 0.8)
  const byId = useMemo(() => new Map(tables.map((table) => [table.id, table])), [tables])
  const placed = new Set(draft.tables.map((p) => p.tableId))
  const unplaced = tables.filter((table) => !placed.has(table.id) && (table.isActive || table.meal))
  const dirty = floorLayoutFingerprint(draft) !== savedPoint
  const overlapping = useMemo(() => overlappingTables(draft), [draft])
  const step = snap ? 1 : FLOOR_LIMITS.step

  useEffect(() => { if (!confirmReset) return; const timer = window.setTimeout(() => setConfirmReset(false), 4000); return () => window.clearTimeout(timer) }, [confirmReset])
  useEffect(() => { if (!confirmDiscard) return; const timer = window.setTimeout(() => setConfirmDiscard(false), 4000); return () => window.clearTimeout(timer) }, [confirmDiscard])

  const selectedTable = selected?.kind === 'table' ? draft.tables.find((p) => p.tableId === selected.id) ?? null : null
  const selectedElement = selected?.kind === 'element' ? draft.elements.find((e) => e.id === selected.id) ?? null : null

  const updateTable = useCallback((tableId: string, change: (p: FloorTablePlacement) => FloorTablePlacement) => {
    setDraft((layout) => ({ ...layout, tables: layout.tables.map((p) => (p.tableId === tableId ? fitTable(change(p), layout.canvas) : p)) }))
  }, [])
  const updateElement = useCallback((id: string, change: (e: FloorElement) => FloorElement) => {
    setDraft((layout) => ({ ...layout, elements: layout.elements.map((e) => (e.id === id ? fitElement(change(e), layout.canvas) : e)) }))
  }, [])
  const updateSelected = useCallback((change: (box: Box) => Box) => {
    if (!selected) return
    if (selected.kind === 'table') updateTable(selected.id, (p) => ({ ...p, ...change(p) }))
    else updateElement(selected.id, (e) => ({ ...e, ...change(e) }))
  }, [selected, updateTable, updateElement])

  const removeSelected = useCallback(() => {
    if (!selected) return
    setDraft((layout) => selected.kind === 'table'
      ? { ...layout, tables: layout.tables.filter((p) => p.tableId !== selected.id) }
      : { ...layout, elements: layout.elements.filter((e) => e.id !== selected.id) })
    setSelected(null)
  }, [selected])

  const snapValue = (value: number) => (snap ? Math.round(value) : value)

  const startDrag = (event: ReactPointerEvent, target: NonNullable<Selection>, mode: Drag['mode'], box: Box) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return
    event.stopPropagation()
    setSelected(target)
    // Capture keeps the drag on this item when the finger or mouse outruns it.
    try { (event.currentTarget as Element).setPointerCapture(event.pointerId) } catch { /* the drag still works without capture */ }
    drag.current = { pointerId: event.pointerId, mode, target, startX: event.clientX, startY: event.clientY, origin: { x: box.x, y: box.y, w: box.w, h: box.h }, moved: false }
  }
  const moveDrag = (event: ReactPointerEvent) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    const dx = (event.clientX - current.startX) / cell
    const dy = (event.clientY - current.startY) / cell
    if (!current.moved && Math.abs(dx) + Math.abs(dy) < 0.15) return
    current.moved = true
    const next = current.mode === 'move'
      ? { x: snapValue(current.origin.x + dx), y: snapValue(current.origin.y + dy) }
      : { w: snapValue(current.origin.w + dx), h: snapValue(current.origin.h + dy) }
    if (current.target.kind === 'table') updateTable(current.target.id, (p) => ({ ...p, ...next }))
    else updateElement(current.target.id, (e) => ({ ...e, ...next }))
  }
  const endDrag = (event: ReactPointerEvent) => {
    if (drag.current?.pointerId === event.pointerId) drag.current = null
  }

  // Keys act only while the canvas itself has focus, never from a toolbar button or field.
  const onKey = (event: ReactKeyboardEvent) => {
    if (!selected || event.target !== event.currentTarget) return
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }
    const move = moves[event.key]
    if (move) { event.preventDefault(); updateSelected((box) => ({ ...box, x: box.x + move[0], y: box.y + move[1] })) }
    else if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); removeSelected() }
    else if (event.key === 'Escape') setSelected(null)
  }

  const addElement = (kind: FloorElementKind) => {
    const size = ELEMENT_SIZE[kind]
    const id = newElementId(draft, kind)
    const element = fitElement({ id, kind, x: Math.round((draft.canvas.cols - size.w) / 2), y: Math.round((draft.canvas.rows - size.h) / 2), ...size, label: '' }, draft.canvas)
    setDraft((layout) => ({ ...layout, elements: [...layout.elements.filter((e) => e.id !== id), element] }))
    setSelected({ kind: 'element', id })
  }

  const placeOne = (table: DiningTableView) => {
    setDraft((layout) => placeTable(layout, table))
    setSelected({ kind: 'table', id: table.id })
  }
  const placeAll = () => setDraft((layout) => unplaced.reduce((acc, table) => placeTable(acc, table), layout))

  const resizeCanvas = (dc: number, dr: number) => setDraft((layout) => refitLayout({ ...layout, canvas: { cols: layout.canvas.cols + dc, rows: layout.canvas.rows + dr } }))

  const save = async () => {
    if (phase === 'saving' || !online) return
    setPhase('saving')
    setMessage(null)
    const snapshot = draft
    const outcome = await onSave(snapshot)
    setPhase('idle')
    if (outcome.kind === 'saved') { setSavedPoint(floorLayoutFingerprint(snapshot)); onClose(); return }
    if (outcome.kind === 'conflict') setMessage({ tone: 'warn', text: words.conflict, reload: true })
    else if (outcome.kind === 'unknown') setMessage({ tone: 'error', text: words.saveUnknown })
    else setMessage({ tone: 'error', text: outcome.code === 'FLOOR_LAYOUT_STORAGE_UNAVAILABLE' ? words.storageUnavailable : `${words.saveRefused}${outcome.code}` })
  }

  const reloadLatest = async () => {
    const result = await onReloadLatest()
    if (!result.ok) { setMessage({ tone: 'error', text: words.loadFailed, reload: true }); return }
    const latest = result.layout
    const next = latest ?? defaultFloorLayout(tables)
    setDraft(next)
    setSavedPoint(floorLayoutFingerprint(latest ?? { ...next, tables: [], elements: [] }))
    setSelected(null)
    setMessage(null)
  }

  // Unsaved changes need a second tap (no native dialog: it would block the cashier window).
  const cancel = () => {
    if (dirty && !confirmDiscard) { setConfirmDiscard(true); return }
    onClose()
  }

  const gridBg: CSSProperties = cell >= 8
    ? { backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)', backgroundSize: `${cell}px ${cell}px`, backgroundPosition: `${-cell / 2}px ${-cell / 2}px` }
    : {}

  const handle = (target: NonNullable<Selection>, box: Box): ReactNode => (
    <span
      role="presentation"
      data-resize-handle
      onPointerDown={(event) => startDrag(event, target, 'resize', box)}
      onPointerMove={moveDrag}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      style={{ position: 'absolute', right: -12, bottom: -12, width: 20, height: 20, borderRadius: 10, background: '#2563eb', border: '3px solid #fff', boxShadow: '0 1px 4px rgba(0,0,0,.3)', cursor: 'nwse-resize', touchAction: 'none', zIndex: 5 }}
    />
  )

  const selectedBox = selectedTable ?? selectedElement

  return (
    <section aria-label={words.editLayout}>
      <div style={{ ...s.banner, background: '#eff6ff', color: '#1e40af', border: '1px solid #bfdbfe' }}>{words.editingBanner}</div>
      <div style={s.bar}>
        <button type="button" style={{ ...s.primary, opacity: phase === 'saving' || !online ? 0.6 : 1 }} disabled={phase === 'saving' || !online} onClick={() => { void save() }} data-floor-save>
          {phase === 'saving' ? words.saving : words.save}
        </button>
        <button type="button" style={confirmDiscard ? s.danger : s.btn} onClick={cancel} disabled={phase === 'saving'} data-floor-cancel>{confirmDiscard ? words.discardChanges : words.cancel}</button>
        <button
          type="button"
          style={confirmReset ? s.danger : s.btn}
          disabled={phase === 'saving'}
          onClick={() => {
            if (!confirmReset) { setConfirmReset(true); return }
            setConfirmReset(false)
            setDraft(defaultFloorLayout(tables))
            setSelected(null)
          }}
        >
          {confirmReset ? words.restoreConfirm : words.restoreDefault}
        </button>
        <span style={s.spacer} />
        <label style={{ ...s.stepper, cursor: 'pointer' }}>
          <input type="checkbox" checked={snap} onChange={(event) => setSnap(event.target.checked)} style={{ width: 20, height: 20 }} />
          {words.snap}
        </label>
        <Stepper label={words.canvasWidth} value={String(draft.canvas.cols)} onMinus={() => resizeCanvas(-2, 0)} onPlus={() => resizeCanvas(2, 0)} testId="canvas-cols" />
        <Stepper label={words.canvasHeight} value={String(draft.canvas.rows)} onMinus={() => resizeCanvas(0, -2)} onPlus={() => resizeCanvas(0, 2)} testId="canvas-rows" />
      </div>
      {!online && <div style={{ ...s.banner, background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca' }}>{words.needOnline}</div>}
      {message && (
        <div style={{ ...s.banner, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', ...(message.tone === 'error' ? { background: '#fef2f2', color: '#991b1b', border: '1px solid #fecaca' } : { background: '#fffbeb', color: '#92400e', border: '1px solid #fcd34d' }) }} role="alert">
          <span style={{ flex: 1 }}>{message.text}</span>
          {message.reload && <button type="button" style={s.btn} onClick={() => { void reloadLatest() }}>{words.reloadLatest}</button>}
        </div>
      )}
      {overlapping.size > 0 && (
        <div style={{ ...s.banner, background: '#fffbeb', color: '#92400e', border: '1px solid #fcd34d' }} data-floor-overlap>
          {words.overlapWarning}{[...overlapping].map((id) => byId.get(id)?.name ?? id).join('、')}
        </div>
      )}
      <div style={s.editGrid} className="floor-edit-grid">
        <div ref={wrap} style={s.canvasWrap}>
          <div
            ref={canvasRef}
            tabIndex={0}
            data-floor-canvas="edit"
            aria-label={words.selectHint}
            onKeyDown={onKey}
            // overflow visible: the resize handle of an item at the edge stays grabbable.
            style={{ ...s.canvas, ...gridBg, width: draft.canvas.cols * cell, height: draft.canvas.rows * cell, outline: 'none', overflow: 'visible' }}
            onPointerDown={(event) => { if (event.target === event.currentTarget) setSelected(null) }}
          >
            {[...draft.elements].sort((a, b) => Number(b.kind === 'AISLE') - Number(a.kind === 'AISLE')).map((element) => {
              const target = { kind: 'element' as const, id: element.id }
              const isSelected = selected?.kind === 'element' && selected.id === element.id
              return (
                <div
                  key={element.id}
                  data-floor-element={element.kind}
                  onPointerDown={(event) => { canvasRef.current?.focus({ preventScroll: true }); startDrag(event, target, 'move', element) }}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  style={{
                    ...boxStyle(element, cell), ...ELEMENT_STYLE[element.kind], ...centered,
                    borderRadius: element.kind === 'WALL' || element.kind === 'PARTITION' ? 2 : 8,
                    cursor: 'grab', touchAction: 'none', zIndex: isSelected ? 4 : element.kind === 'AISLE' ? 0 : 1,
                    outline: isSelected ? '3px solid #2563eb' : 'none', outlineOffset: 2, overflow: 'visible',
                  }}
                >
                  <ElementFace element={element} cell={cell} words={words} />
                  {isSelected && handle(target, element)}
                </div>
              )
            })}
            {draft.tables.map((placement) => {
              const table = byId.get(placement.tableId)
              if (!table) return null
              const target = { kind: 'table' as const, id: placement.tableId }
              const isSelected = selected?.kind === 'table' && selected.id === placement.tableId
              const tone = table.isActive ? COLORS.free : COLORS.off
              const px = { w: placement.w * cell, h: placement.h * cell }
              return (
                <div
                  key={placement.tableId}
                  data-floor-table={table.name}
                  onPointerDown={(event) => { canvasRef.current?.focus({ preventScroll: true }); startDrag(event, target, 'move', placement) }}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  style={{
                    ...boxStyle(placement, cell), ...centered,
                    background: tone.background, color: table.isActive ? '#0f172a' : '#94a3b8', border: `2px solid ${isSelected ? '#2563eb' : overlapping.has(placement.tableId) ? '#f59e0b' : tone.border}`,
                    borderRadius: radius(placement.shape, px), cursor: 'grab', touchAction: 'none', zIndex: isSelected ? 4 : 2,
                    boxShadow: isSelected ? '0 0 0 3px rgba(37,99,235,.35)' : '0 1px 3px rgba(15,23,42,.1)', overflow: 'visible',
                  }}
                >
                  <span style={{ fontSize: nameFontSize(table.name, px.w, px.h, 20), fontWeight: 900, textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%', lineHeight: 1.1 }}>{table.name}</span>
                  {px.h >= 46 && <span style={{ fontSize: 11, fontWeight: 700, color: '#64748b' }}>{table.areaKind === 'ROOM' ? t.areaRoom : t.areaHall}{table.isActive ? '' : ` · ${words.disabledOnPlan}`}</span>}
                  {isSelected && handle(target, placement)}
                </div>
              )
            })}
          </div>
        </div>
        <aside style={s.side}>
          {selectedBox ? (
            <>
              <div style={s.sideTitle}>
                {selectedTable ? byId.get(selectedTable.tableId)?.name : selectedElement ? (selectedElement.label || words.elements[selectedElement.kind]) : ''}
              </div>
              {selectedTable && (
                <div>
                  <div style={{ ...s.hint, marginBottom: 6 }}>{words.shape}</div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {FLOOR_SHAPES.map((shape) => (
                      <button
                        key={shape}
                        type="button"
                        style={{ ...s.btn, ...(selectedTable.shape === shape ? s.btnOn : {}) }}
                        onClick={() => updateTable(selectedTable.tableId, (p) => {
                          if (p.shape === shape) return p
                          const size = SHAPE_SIZE[shape]
                          // Switching to or from a long table takes that shape's proportions.
                          const keep = (p.shape === 'RECT') === (shape === 'RECT')
                          return { ...p, shape, ...(keep ? {} : { w: size.w, h: size.h }) }
                        })}
                      >
                        {words.shapes[shape]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {selectedElement && (
                <label style={{ ...s.hint, display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {words.label}
                  <input
                    style={s.input}
                    value={selectedElement.label}
                    maxLength={FLOOR_LIMITS.labelMax}
                    placeholder={words.elements[selectedElement.kind]}
                    onChange={(event) => { const label = event.target.value; updateElement(selectedElement.id, (e) => ({ ...e, label })) }}
                  />
                </label>
              )}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <Stepper label={words.width} value={String(selectedBox.w)} onMinus={() => updateSelected((b) => ({ ...b, w: b.w - step }))} onPlus={() => updateSelected((b) => ({ ...b, w: b.w + step }))} testId="item-w" />
                <Stepper label={words.height} value={String(selectedBox.h)} onMinus={() => updateSelected((b) => ({ ...b, h: b.h - step }))} onPlus={() => updateSelected((b) => ({ ...b, h: b.h + step }))} testId="item-h" />
              </div>
              <button type="button" style={s.btn} onClick={() => updateSelected((b) => ({ ...b, w: b.h, h: b.w }))}>{words.rotate}</button>
              <div>
                <div style={{ ...s.hint, marginBottom: 6 }}>{words.move}</div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 44px)', gap: 4 }}>
                  <span />
                  <button type="button" style={s.stepBtn} aria-label="↑" onClick={() => updateSelected((b) => ({ ...b, y: b.y - step }))}>↑</button>
                  <span />
                  <button type="button" style={s.stepBtn} aria-label="←" onClick={() => updateSelected((b) => ({ ...b, x: b.x - step }))}>←</button>
                  <span />
                  <button type="button" style={s.stepBtn} aria-label="→" onClick={() => updateSelected((b) => ({ ...b, x: b.x + step }))}>→</button>
                  <span />
                  <button type="button" style={s.stepBtn} aria-label="↓" onClick={() => updateSelected((b) => ({ ...b, y: b.y + step }))}>↓</button>
                  <span />
                </div>
              </div>
              <button type="button" style={s.danger} onClick={removeSelected}>{selectedTable ? words.removeFromPlan : words.deleteElement}</button>
            </>
          ) : (
            <div style={s.hint}>{words.selectHint}</div>
          )}
          <div>
            <div style={{ ...s.sideTitle, marginBottom: 6 }}>{words.addElement}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {FLOOR_ELEMENT_KINDS.map((kind) => (
                <button key={kind} type="button" style={s.btn} data-add-element={kind} onClick={() => addElement(kind)}>+ {words.elements[kind]}</button>
              ))}
            </div>
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
              <span style={s.sideTitle}>{words.unplaced} ({unplaced.length})</span>
              <span style={s.spacer} />
              {unplaced.length > 1 && <button type="button" style={{ ...s.btn, minHeight: 34 }} onClick={placeAll}>{words.placeAll}</button>}
            </div>
            {unplaced.length === 0 ? <div style={s.hint}>{words.noneUnplaced}</div> : (
              <>
                <div style={{ ...s.hint, marginBottom: 6 }}>{words.unplacedHint}</div>
                <div style={s.trayRow} data-floor-unplaced-edit>
                  {unplaced.map((table) => (
                    <button key={table.id} type="button" style={s.trayItem} onClick={() => placeOne(table)}>
                      {table.name}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
      <style>{'@media (max-width: 900px) { .floor-edit-grid { grid-template-columns: minmax(0, 1fr) !important; } }'}</style>
    </section>
  )
}
