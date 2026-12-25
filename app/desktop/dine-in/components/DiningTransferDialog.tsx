'use client'

/**
 * ES-DINE-IN-TABLE-TRANSFER-01 — choose a free table and confirm the move.
 * Presentation only: the page owns the request, its key and its phase.
 */
import type { CSSProperties } from 'react'
import type { DiningMealView, DiningTableView } from '@/lib/dine-in/commands'
import { fill } from '@/lib/dine-in/i18n'
import type { TransferWords } from '@/lib/dine-in/transfer-i18n'

export type TransferPhase = 'idle' | 'submitting' | 'unknown'

type Props = {
  t: TransferWords
  /** Words the page already has for an unknown result. */
  unknownText: string
  retrySameText: string
  closeText: string
  meal: DiningMealView
  tables: DiningTableView[] | null
  targetId: string | null
  kitchenAcknowledged: boolean
  tabletConfigured: boolean
  online: boolean
  phase: TransferPhase
  onSelect: (tableId: string) => void
  onAcknowledge: (value: boolean) => void
  onCancel: () => void
  onSubmit: () => void
  onCloseUnknown: () => void
}

const s: Record<string, CSSProperties> = {
  overlay: { position: 'fixed', inset: 0, background: 'rgba(15,23,42,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 50 },
  dialog: { width: 'min(620px, 100%)', background: '#fff', borderRadius: 18, padding: 20, display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '92dvh', overflowY: 'auto' },
  title: { fontSize: 19, fontWeight: 900 },
  label: { fontSize: 13, fontWeight: 800, color: '#334155' },
  group: { display: 'flex', flexDirection: 'column', gap: 6 },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: 8 },
  table: { minHeight: 56, borderRadius: 12, border: '2px solid #cbd5e1', background: '#fff', color: '#0f172a', fontSize: 16, fontWeight: 900, cursor: 'pointer', padding: '4px 8px', overflowWrap: 'anywhere' },
  tableOn: { borderColor: '#2563eb', background: '#eff6ff', color: '#1d4ed8' },
  route: { display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 10, background: '#f8fafc', borderRadius: 12, padding: 12 },
  end: { display: 'flex', flexDirection: 'column', gap: 2 },
  small: { fontSize: 12, color: '#64748b', fontWeight: 700 },
  name: { fontSize: 18, fontWeight: 900, overflowWrap: 'anywhere' },
  arrow: { fontSize: 22, fontWeight: 900, color: '#2563eb' },
  text: { fontSize: 14, color: '#334155', lineHeight: 1.55 },
  warn: { fontSize: 14, color: '#92400e', background: '#fef3c7', borderRadius: 10, padding: 10, lineHeight: 1.55, fontWeight: 700 },
  check: { display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14, fontWeight: 700, lineHeight: 1.45 },
  actions: { display: 'flex', gap: 10, marginTop: 4 },
  primary: { flex: 1, minHeight: 52, borderRadius: 12, border: 'none', background: '#2563eb', color: '#fff', fontSize: 16, fontWeight: 900, cursor: 'pointer' },
  ghost: { minHeight: 52, padding: '0 18px', borderRadius: 12, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontSize: 15, fontWeight: 800, cursor: 'pointer' },
}

/** Tables a meal can move to: active, holding no meal, not the meal's own table. */
export function freeTransferTables(tables: readonly DiningTableView[], currentTableId: string) {
  const free = tables.filter((table) => table.isActive && !table.meal && table.id !== currentTableId)
  return { hall: free.filter((table) => table.areaKind !== 'ROOM'), room: free.filter((table) => table.areaKind === 'ROOM') }
}

export default function DiningTransferDialog(props: Props) {
  const { t, meal, tables, targetId, phase } = props
  const areaText = (kind: 'HALL' | 'ROOM') => kind === 'ROOM' ? t.room : t.hall
  const free = tables ? freeTransferTables(tables, meal.table.id) : null
  const target = targetId && tables ? tables.find((table) => table.id === targetId) ?? null : null
  const sent = meal.batches.filter((batch) => batch.notice.status === 'SENT')
  const unknown = meal.batches.filter((batch) => batch.notice.status === 'UNKNOWN')
  const needAck = unknown.length > 0
  const checkoutLocked = meal.settlement?.locked === true
  const busy = phase === 'submitting'
  const canSubmit = Boolean(target) && props.online && !busy && !checkoutLocked && (!needAck || props.kitchenAcknowledged)

  const group = (label: string, list: DiningTableView[]) => list.length === 0 ? null : (
    <div style={s.group}>
      <div style={s.label}>{label}</div>
      <div style={s.grid}>
        {list.map((table) => (
          <button
            key={table.id}
            type="button"
            aria-pressed={table.id === targetId}
            disabled={busy || phase === 'unknown'}
            style={{ ...s.table, ...(table.id === targetId ? s.tableOn : {}) }}
            onClick={() => props.onSelect(table.id)}
          >
            {table.name}
          </button>
        ))}
      </div>
    </div>
  )

  return (
    <div style={s.overlay} role="dialog" aria-modal="true" aria-label={t.title}>
      <div style={s.dialog}>
        <div style={s.title}>{t.title} · {meal.table.name}</div>
        <div style={s.route}>
          <div style={s.end}>
            <span style={s.small}>{t.from} · {areaText(meal.table.areaKind)}</span>
            <span style={s.name}>{meal.table.name}</span>
            <span style={s.small}>{fill(t.guests, { count: meal.guestCount })}</span>
          </div>
          <span style={s.arrow} aria-hidden="true">→</span>
          <div style={s.end}>
            <span style={s.small}>{t.to}{target ? ` · ${areaText(target.areaKind)}` : ''}</span>
            <span style={s.name}>{target ? target.name : '—'}</span>
          </div>
        </div>

        {checkoutLocked && <div style={s.warn} role="alert">{t.checkoutLockedHint}</div>}

        <div style={s.label}>{t.pickTarget}</div>
        {free === null ? <div style={s.text}>{t.loadingTables}</div>
          : free.hall.length + free.room.length === 0 ? <div style={s.text}>{t.noFreeTable}</div>
            : <>{group(t.hall, free.hall)}{group(t.room, free.room)}</>}

        {sent.length > 0 && <div style={s.warn}>{fill(t.sentHint, { count: sent.length, from: meal.table.name })}</div>}
        {needAck && (
          <>
            <div style={s.warn}>{fill(t.unknownHint, { count: unknown.length, seqs: unknown.map((batch) => batch.seq).join(', ') })}</div>
            <label style={s.check}>
              <input type="checkbox" checked={props.kitchenAcknowledged} disabled={busy || phase === 'unknown'} onChange={(event) => props.onAcknowledge(event.target.checked)} />
              <span>{fill(t.unknownAck, { to: target?.name ?? '—' })}</span>
            </label>
          </>
        )}
        {props.tabletConfigured && <div style={s.text}>{t.tabletHint}</div>}

        {phase === 'unknown' ? (
          <div style={{ ...s.warn, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <span>{props.unknownText}</span>
            <button type="button" style={{ ...s.primary, flex: 'none' }} onClick={props.onSubmit}>{props.retrySameText}</button>
            <button type="button" style={{ ...s.ghost, minHeight: 44 }} onClick={props.onCloseUnknown}>{props.closeText}</button>
          </div>
        ) : (
          <div style={s.actions}>
            <button type="button" style={s.ghost} disabled={busy} onClick={props.onCancel}>{t.cancel}</button>
            <button type="button" style={{ ...s.primary, opacity: canSubmit ? 1 : 0.5 }} disabled={!canSubmit} onClick={props.onSubmit}>
              {busy ? t.submitting : t.confirm}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
