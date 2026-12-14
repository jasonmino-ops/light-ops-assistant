'use client'

import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useLocale } from '@/app/components/LangProvider'
import { formatMoney } from '@/lib/currency'
import type { DiningRecoverableMeal, DiningTableView } from '@/lib/dine-in/commands'
import { fill, type DiningDict } from '@/lib/dine-in/i18n'
import { posDeviceHeaders } from '@/lib/desktop-pos-client'
import { normalizeFloorLayout, type FloorLayout } from '@/lib/dine-in/floor-layout'
import { floorPlanText } from '@/lib/dine-in/floor-plan-i18n'
import { TabletNoticeContext } from '../../tablet/TabletNoticeContext'
import { FloorLegend, FloorPlanBoard, FloorPlanEditor, type FloorSaveOutcome } from './DiningFloorPlan'

type Area = 'ALL' | 'HALL' | 'ROOM'
export type TableDraft = { tableId?: string; name?: string; areaKind?: 'HALL' | 'ROOM'; sortOrder?: number; isActive?: boolean }

type Props = {
  t: DiningDict
  tables: DiningTableView[]
  /** Ended meals that still have a void notice a person can send or send again. */
  recoverable: DiningRecoverableMeal[]
  /** The server has more of them than are shown. */
  recoverableHasMore: boolean
  onLoadMoreRecoverable: () => void
  onResolveVoid: (entry: DiningRecoverableMeal, seq: number) => void
  onFindHistory: () => void
  online: boolean
  canResolveVoid: boolean
  currencyCode: string
  now: number
  /** New business allowed and online: free tables can be opened. */
  canOpen: boolean
  /** Owner with new business allowed: table maintenance is offered. */
  canEdit: boolean
  busy: boolean
  onOpenRequest: (table: DiningTableView) => void
  onEnterMeal: (mealId: string) => void
  onSaveTable: (draft: TableDraft) => Promise<boolean>
}

const s: Record<string, CSSProperties> = {
  bar: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 14 },
  tab: { minHeight: 36, padding: '0 16px', borderRadius: 18, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: 14, fontWeight: 700, cursor: 'pointer' },
  tabOn: { background: '#0f172a', borderColor: '#0f172a', color: '#fff' },
  spacer: { flex: 1 },
  ghost: { minHeight: 36, padding: '0 14px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontSize: 13, fontWeight: 700, cursor: 'pointer' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(172px, 1fr))', gap: 12 },
  card: { textAlign: 'left', minHeight: 128, borderRadius: 16, padding: 14, border: '1px solid #e2e8f0', background: '#fff', color: '#0f172a', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4, fontFamily: 'inherit' },
  cardDining: { background: '#fff7ed', borderColor: '#fdba74' },
  cardPaid: { background: '#ecfdf5', borderColor: '#6ee7b7' },
  cardOff: { background: '#f1f5f9', color: '#94a3b8', cursor: 'default' },
  name: { fontSize: 20, fontWeight: 900, lineHeight: 1.15, overflowWrap: 'anywhere' },
  area: { fontSize: 11, color: '#64748b', fontWeight: 700 },
  state: { marginTop: 'auto', fontSize: 13, fontWeight: 800 },
  meta: { fontSize: 12, color: '#475569' },
  amount: { fontSize: 16, fontWeight: 900 },
  warn: { fontSize: 11, fontWeight: 800, color: '#b45309' },
  empty: { padding: 32, textAlign: 'center', color: '#64748b', fontSize: 14 },
  editRow: { display: 'grid', gridTemplateColumns: 'minmax(120px, 2fr) 120px 80px auto auto', gap: 8, alignItems: 'center', padding: '8px 0', borderBottom: '1px solid #e2e8f0' },
  input: { minHeight: 38, borderRadius: 8, border: '1px solid #cbd5e1', padding: '0 10px', fontSize: 14, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' },
  primary: { minHeight: 38, padding: '0 14px', borderRadius: 8, border: 'none', background: '#2563eb', color: '#fff', fontSize: 13, fontWeight: 800, cursor: 'pointer' },
  recover: { marginTop: 18, background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 14, padding: 14 },
  recoverTitle: { fontSize: 15, fontWeight: 900, color: '#92400e' },
  recoverRow: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '8px 0', borderTop: '1px dotted #fcd34d', fontSize: 14 },
  panel: { background: '#fff', borderRadius: 16, border: '1px solid #e2e8f0', padding: 16 },
}

/** What GET /api/dine-in/floor-layout returns (lib/dine-in/floor-layout-store.ts). */
type FloorLayoutView = { layout: FloorLayout | null; version: number; updatedAt: string | null; storage: 'READY' | 'UNAVAILABLE' }
type FloorState = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; view: FloorLayoutView }
type ViewMode = 'floor' | 'cards'

function viewModeKey(storeCode: string) {
  return `eshop:dining:tableView:${storeCode}`
}

const useBeforePaint = typeof window === 'undefined' ? useEffect : useLayoutEffect

/**
 * The last plan this terminal read, per store. The overview unmounts whenever a
 * meal is opened; drawing the cached plan on return (and refreshing it in the
 * background) keeps the cards from flashing under a waiter's finger. Display only:
 * every tap still uses the live table list, and a failed or refused read falls
 * back to cards.
 */
const floorCache = new Map<string, FloorLayoutView>()
function floorCacheKey(storeCode: string) {
  return `eshop:dining:floorLayout:${storeCode}`
}
function readCachedFloor(storeCode: string): FloorLayoutView | null {
  const memory = floorCache.get(storeCode)
  if (memory) return memory
  try {
    const raw = JSON.parse(window.localStorage.getItem(floorCacheKey(storeCode)) ?? 'null') as FloorLayoutView | null
    if (!raw || typeof raw.version !== 'number' || raw.storage !== 'READY') return null
    const parsed = raw.layout === null ? null : normalizeFloorLayout(raw.layout)
    if (parsed && !parsed.ok) return null
    return { layout: parsed ? parsed.layout : null, version: raw.version, updatedAt: raw.updatedAt ?? null, storage: 'READY' }
  } catch { return null }
}
function writeCachedFloor(storeCode: string, view: FloorLayoutView | null) {
  if (view && view.storage === 'READY') floorCache.set(storeCode, view)
  else floorCache.delete(storeCode)
  try {
    if (view && view.storage === 'READY' && view.layout) window.localStorage.setItem(floorCacheKey(storeCode), JSON.stringify(view))
    else window.localStorage.removeItem(floorCacheKey(storeCode))
  } catch { /* the plan is simply read again next time */ }
}

/**
 * The floor plan is read once when the table overview opens (no polling) and
 * again before editing. Any failure leaves the store on the card view.
 */
async function floorRequest(storeCode: string, body?: unknown): Promise<{ kind: 'ok'; view: FloorLayoutView } | { kind: 'refused'; code: string; status: number } | { kind: 'unknown' }> {
  try {
    const response = await fetch(`/api/dine-in/floor-layout?storeCode=${encodeURIComponent(storeCode)}`, {
      method: body === undefined ? 'GET' : 'POST',
      cache: 'no-store',
      headers: { ...posDeviceHeaders(storeCode), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const data = await response.json().catch(() => null) as (FloorLayoutView & { error?: string }) | null
    if (response.ok && data && typeof data.version === 'number') return { kind: 'ok', view: data }
    if (response.status >= 500 && data?.error !== 'FLOOR_LAYOUT_STORAGE_UNAVAILABLE') return { kind: 'unknown' }
    if (!data || typeof data.error !== 'string') return { kind: 'unknown' }
    return { kind: 'refused', code: data.error, status: response.status }
  } catch {
    return { kind: 'unknown' }
  }
}

function useStoreCode(): string | null {
  const notice = useContext(TabletNoticeContext)
  const [code, setCode] = useState<string | null>(null)
  useBeforePaint(() => {
    // Same source as the page itself: the tablet notice scope, else ?storeCode=.
    setCode(notice?.storeCode ?? new URLSearchParams(window.location.search).get('storeCode')?.trim() ?? null)
  }, [notice?.storeCode])
  return code || null
}

function EditRow({ t, table, busy, onSave }: { t: DiningDict; table: DiningTableView | null; busy: boolean; onSave: (draft: TableDraft) => Promise<boolean> }) {
  const [name, setName] = useState(table?.name ?? '')
  const [areaKind, setAreaKind] = useState<'HALL' | 'ROOM'>(table?.areaKind ?? 'HALL')
  const [sortOrder, setSortOrder] = useState(String(table?.sortOrder ?? 0))
  const order = Number.parseInt(sortOrder, 10)
  const valid = name.trim().length >= 1 && name.trim().length <= 40 && Number.isInteger(order) && order >= 0 && order <= 9999
  return (
    <div style={s.editRow}>
      <input style={s.input} value={name} maxLength={40} placeholder={t.tableName} aria-label={t.tableName} onChange={(event) => setName(event.target.value)} />
      <select style={s.input} value={areaKind} aria-label={t.areaHall} onChange={(event) => setAreaKind(event.target.value === 'ROOM' ? 'ROOM' : 'HALL')}>
        <option value="HALL">{t.areaHall}</option>
        <option value="ROOM">{t.areaRoom}</option>
      </select>
      <input style={s.input} value={sortOrder} inputMode="numeric" aria-label={t.sortOrder} onChange={(event) => setSortOrder(event.target.value.replace(/\D/g, '').slice(0, 4))} />
      <button
        type="button"
        style={{ ...s.primary, opacity: valid && !busy ? 1 : 0.5 }}
        disabled={!valid || busy}
        onClick={async () => {
          const saved = await onSave({ ...(table ? { tableId: table.id } : {}), name: name.trim(), areaKind, sortOrder: order })
          if (saved && !table) { setName(''); setSortOrder('0') }
        }}
      >
        {table ? t.save : t.addTable}
      </button>
      {table ? (
        <button
          type="button"
          style={{ ...s.ghost, opacity: busy || (table.isActive && table.meal) ? 0.5 : 1 }}
          disabled={busy || Boolean(table.isActive && table.meal)}
          onClick={() => { void onSave({ tableId: table.id, isActive: !table.isActive }) }}
        >
          {table.isActive ? t.disable : t.enable}
        </button>
      ) : <span />}
    </div>
  )
}

export default function DiningTableOverview({ t, tables, recoverable, recoverableHasMore, onLoadMoreRecoverable, onResolveVoid, onFindHistory, online, canResolveVoid, currencyCode, now, canOpen, canEdit, busy, onOpenRequest, onEnterMeal, onSaveTable }: Props) {
  const [area, setArea] = useState<Area>('ALL')
  const [editing, setEditing] = useState(false)
  const visible = useMemo(
    () => tables.filter((table) => (table.isActive || table.meal) && (area === 'ALL' || table.areaKind === area)),
    [tables, area],
  )
  const { lang } = useLocale()
  const words = floorPlanText(lang)
  const storeCode = useStoreCode()
  const [floor, setFloor] = useState<FloorState>({ status: 'loading' })
  const [viewMode, setViewMode] = useState<ViewMode>('floor')
  const [layoutEditing, setLayoutEditing] = useState(false)
  const [floorNotice, setFloorNotice] = useState<string | null>(null)
  const live = useRef(true)
  useEffect(() => { live.current = true; return () => { live.current = false } }, [])

  useBeforePaint(() => {
    if (!storeCode) return
    let stored: string | null = null
    try { stored = window.localStorage.getItem(viewModeKey(storeCode)) } catch { stored = null }
    if (stored === 'cards' || stored === 'floor') setViewMode(stored)
    const cached = readCachedFloor(storeCode)
    setFloor(cached ? { status: 'ready', view: cached } : { status: 'loading' })
  }, [storeCode])

  useEffect(() => {
    if (!storeCode) return
    void floorRequest(storeCode).then((result) => {
      if (!live.current) return
      if (result.kind === 'ok') { writeCachedFloor(storeCode, result.view); setFloor({ status: 'ready', view: result.view }); return }
      // A refusal (for example storage or permission) is authoritative; a network failure keeps any cached plan.
      if (result.kind === 'refused') writeCachedFloor(storeCode, null)
      setFloor((current) => (result.kind === 'unknown' && current.status === 'ready' ? current : { status: 'failed' }))
    })
  }, [storeCode])

  // A confirmation clears itself so it does not keep space above the plan.
  useEffect(() => {
    if (!floorNotice) return
    const timer = window.setTimeout(() => setFloorNotice(null), 6000)
    return () => window.clearTimeout(timer)
  }, [floorNotice])

  const chooseView = (mode: ViewMode) => {
    setViewMode(mode)
    if (storeCode) { try { window.localStorage.setItem(viewModeKey(storeCode), mode) } catch { /* the choice just is not remembered */ } }
  }

  const floorView = floor.status === 'ready' && floor.view.storage === 'READY' ? floor.view : null
  const savedLayout = floorView?.layout ?? null
  // A store without a saved plan keeps exactly the card view it had.
  const showFloor = Boolean(savedLayout) && viewMode === 'floor'
  const canEditLayout = canEdit && Boolean(floorView) && Boolean(storeCode)

  const openLayoutEditor = useCallback(async () => {
    if (!storeCode || !online) return
    setFloorNotice(null)
    const result = await floorRequest(storeCode)
    if (!live.current) return
    if (result.kind !== 'ok') { setFloorNotice(words.loadFailed); return }
    writeCachedFloor(storeCode, result.view)
    setFloor({ status: 'ready', view: result.view })
    if (result.view.storage !== 'READY') { setFloorNotice(words.storageUnavailable); return }
    setLayoutEditing(true)
  }, [storeCode, online, words])

  const saveLayout = useCallback(async (layout: FloorLayout): Promise<FloorSaveOutcome> => {
    if (!storeCode || !floorView) return { kind: 'unknown' }
    const result = await floorRequest(storeCode, { baseVersion: floorView.version, layout })
    if (result.kind === 'ok') {
      writeCachedFloor(storeCode, result.view)
      if (live.current) { setFloor({ status: 'ready', view: result.view }); chooseView('floor'); setFloorNotice(words.saved) }
      return { kind: 'saved' }
    }
    if (result.kind === 'unknown') return { kind: 'unknown' }
    if (result.code === 'LAYOUT_VERSION_CONFLICT') return { kind: 'conflict' }
    return { kind: 'refused', code: result.code }
  }, [storeCode, floorView, words]) // eslint-disable-line react-hooks/exhaustive-deps

  const reloadLatestLayout = useCallback(async (): Promise<{ ok: true; layout: FloorLayout | null } | { ok: false }> => {
    if (!storeCode) return { ok: false }
    const result = await floorRequest(storeCode)
    if (result.kind !== 'ok' || result.view.storage !== 'READY') return { ok: false }
    writeCachedFloor(storeCode, result.view)
    if (live.current) setFloor({ status: 'ready', view: result.view })
    return { ok: true, layout: result.view.layout }
  }, [storeCode])

  if (layoutEditing && canEditLayout) {
    return (
      <FloorPlanEditor
        t={t}
        words={words}
        tables={tables}
        base={savedLayout}
        online={online}
        onSave={saveLayout}
        onReloadLatest={reloadLatestLayout}
        onClose={() => setLayoutEditing(false)}
      />
    )
  }

  if (editing && canEdit) {
    return (
      <section style={s.panel} aria-label={t.editTables}>
        <div style={s.bar}>
          <strong style={{ fontSize: 16 }}>{t.editTables}</strong>
          <span style={s.spacer} />
          <button type="button" style={s.ghost} onClick={() => setEditing(false)}>{t.doneEditing}</button>
        </div>
        {tables.map((table) => <EditRow key={`${table.id}:${table.name}:${table.areaKind}:${table.sortOrder}`} t={t} table={table} busy={busy} onSave={onSaveTable} />)}
        <EditRow t={t} table={null} busy={busy} onSave={onSaveTable} />
      </section>
    )
  }

  return (
    <section aria-label={t.title}>
      <div style={s.bar}>
        {(['ALL', 'HALL', 'ROOM'] as const).map((value) => (
          <button key={value} type="button" style={{ ...s.tab, ...(area === value ? s.tabOn : {}) }} onClick={() => setArea(value)}>
            {value === 'ALL' ? t.areaAll : value === 'HALL' ? t.areaHall : t.areaRoom}
          </button>
        ))}
        {showFloor && <FloorLegend tables={tables} words={words} />}
        <span style={s.spacer} />
        {savedLayout && (
          <span style={{ display: 'inline-flex', gap: 4 }} role="group" aria-label={words.viewFloor}>
            <button type="button" style={{ ...s.tab, ...(viewMode === 'floor' ? s.tabOn : {}) }} aria-pressed={viewMode === 'floor'} onClick={() => chooseView('floor')}>{words.viewFloor}</button>
            <button type="button" style={{ ...s.tab, ...(viewMode === 'cards' ? s.tabOn : {}) }} aria-pressed={viewMode === 'cards'} onClick={() => chooseView('cards')}>{words.viewCards}</button>
          </span>
        )}
        <button type="button" style={s.ghost} disabled={!online} onClick={onFindHistory}>{t.recoverHistory}</button>
        {canEditLayout && (
          <button type="button" style={s.ghost} disabled={!online} title={online ? undefined : words.needOnline} onClick={() => { void openLayoutEditor() }} data-floor-edit>
            {savedLayout ? words.editLayout : words.setupLayout}
          </button>
        )}
        {canEdit && <button type="button" style={s.ghost} onClick={() => setEditing(true)}>{t.editTables}</button>}
      </div>
      {floorNotice && (
        <div style={{ ...s.meta, marginBottom: 10, padding: '8px 12px', borderRadius: 10, background: '#f8fafc', border: '1px solid #e2e8f0', display: 'flex', gap: 8, alignItems: 'center' }} role="status">
          <span style={{ flex: 1 }}>{floorNotice}</span>
          <button type="button" style={{ ...s.ghost, minHeight: 28 }} aria-label="×" onClick={() => setFloorNotice(null)}>×</button>
        </div>
      )}
      {showFloor && savedLayout ? (
        <FloorPlanBoard
          t={t}
          words={words}
          layout={savedLayout}
          tables={tables}
          area={area}
          canOpen={canOpen}
          currencyCode={currencyCode}
          now={now}
          onOpenRequest={onOpenRequest}
          onEnterMeal={onEnterMeal}
        />
      ) : visible.length === 0 ? <div style={s.empty}>{t.noTables}</div> : (
        <div style={s.grid}>
          {visible.map((table) => {
            const meal = table.meal
            const free = !meal
            const disabled = free && (!canOpen || !table.isActive)
            const minutes = meal ? Math.max(0, Math.floor((now - Date.parse(meal.openedAt)) / 60_000)) : 0
            return (
              <button
                key={table.id}
                type="button"
                disabled={disabled}
                style={{ ...s.card, ...(meal?.state === 'OPEN' ? s.cardDining : meal?.state === 'PAID' ? s.cardPaid : {}), ...(disabled ? s.cardOff : {}) }}
                onClick={() => (meal ? onEnterMeal(meal.mealId) : onOpenRequest(table))}
              >
                <span style={s.area}>{table.areaKind === 'ROOM' ? t.areaRoom : t.areaHall}</span>
                <span style={s.name}>{table.name}</span>
                {meal ? (
                  <>
                    <span style={s.meta}>{meal.guestCount} {t.guests} · {minutes} {t.minutes} · {meal.batchCount} {t.batches}</span>
                    {meal.state === 'OPEN' && <span style={s.amount}>{t.unpaid} {formatMoney(Number(meal.unpaidAmount), currencyCode)}</span>}
                    {meal.pendingNoticeCount > 0 && <span style={s.warn}>{t.noticePending}</span>}
                    <span style={s.state}>{meal.state === 'PAID' ? t.tableAwaitingClear : t.tableDining}</span>
                  </>
                ) : (
                  <span style={s.state}>{table.isActive ? t.tableFree : t.tableDisabled}</span>
                )}
              </button>
            )
          })}
        </div>
      )}
      {recoverable.length > 0 && (
        <div style={s.recover} data-recoverable-meals>
          <div style={s.recoverTitle}>{t.recoverTitle}</div>
          <div style={s.meta}>{t.recoverHint}</div>
          {!canResolveVoid && <div style={s.meta}>{t.recoverAccountRequired}</div>}
          {recoverable.map((entry) => (
            <div key={entry.mealId} style={s.recoverRow}>
              <strong>{entry.tableName}</strong>
              <span style={s.meta}>{entry.state === 'VOIDED' ? t.mealEndedVoided : t.mealEndedCleared}{entry.billNo ? ` · ${t.billNo} ${entry.billNo}` : ''}</span>
              <span style={s.spacer} />
              {entry.voidNoticeSeqs.map((seq) => (
                <span key={seq} style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                  <span style={s.warn}>{fill(t.batchNo, { n: seq })}</span>
                  {entry.voidNoticeBatchIds?.[seq] && <button type="button" style={s.ghost} disabled={!online || !canResolveVoid} aria-label={`${t.recoverMarkHandled} · ${fill(t.batchNo, { n: seq })}`} onClick={() => onResolveVoid(entry, seq)}>{t.recoverMarkHandled}</button>}
                </span>
              ))}
              <button type="button" style={s.ghost} onClick={() => onEnterMeal(entry.mealId)}>{t.recoverOpen}</button>
            </div>
          ))}
          {recoverableHasMore && (
            <div style={s.recoverRow}>
              <span style={s.spacer} />
              <button type="button" style={s.ghost} data-recoverable-more onClick={onLoadMoreRecoverable}>{t.recoverLoadMore}</button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
