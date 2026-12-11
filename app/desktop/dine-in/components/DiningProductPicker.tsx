'use client'

import { useMemo, useState, type CSSProperties } from 'react'
import { useLocale } from '@/app/components/LangProvider'
import { formatMoney } from '@/lib/currency'
import { menuProductName, type ProductNameFields } from '@/lib/electronic-menu'
import type { DiningMealView } from '@/lib/dine-in/commands'
import type { DiningDict } from '@/lib/dine-in/i18n'

export type DiningProduct = ProductNameFields & { barcode: string; spec: string | null; sellPrice: number; categoryId: string | null; imageUrl: string | null }
export type DiningCartLine = { id: string; barcode: string; quantity: number; displayName?: string; spice?: string; otherNote?: string; unitPriceOverride?: string }
export type DiningCategory = { id: string; name: string; parentId: string | null }

type Props = {
  t: DiningDict
  meal: DiningMealView
  products: DiningProduct[]
  categories: DiningCategory[]
  currencyCode: string
  /** barcode → quantity of the batch being built. Page memory only; never authoritative. */
  cart: DiningCartLine[]
  /** The last submit has no known result: the batch is frozen until that is resolved. */
  frozen: boolean
  submitting: boolean
  canSubmit: boolean
  canOverridePrice: boolean
  onChange: (barcode: string, delta: number, lineId?: string) => void
  onEdit: (id: string, edits: Pick<DiningCartLine, 'displayName' | 'spice' | 'otherNote' | 'unitPriceOverride'>) => void
  onSubmit: () => void
  onBack: () => void
}

const s: Record<string, CSSProperties> = {
  wrap: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 340px', gap: 14, alignItems: 'start' },
  head: { gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  back: { minHeight: 40, padding: '0 14px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontSize: 14, fontWeight: 700, cursor: 'pointer' },
  title: { fontSize: 22, fontWeight: 900 },
  sub: { fontSize: 13, color: '#475569' },
  tabs: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 },
  tab: { minHeight: 34, padding: '0 14px', borderRadius: 17, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', fontSize: 13, fontWeight: 700, cursor: 'pointer' },
  tabOn: { background: '#0f172a', borderColor: '#0f172a', color: '#fff' },
  search: { width: '100%', minHeight: 40, borderRadius: 10, border: '1px solid #cbd5e1', padding: '0 12px', fontSize: 14, marginBottom: 10, boxSizing: 'border-box', fontFamily: 'inherit' },
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 10 },
  product: { position: 'relative', textAlign: 'left', minHeight: 92, borderRadius: 14, padding: 12, border: '1px solid #e2e8f0', background: '#fff', color: '#0f172a', cursor: 'pointer', display: 'flex', flexDirection: 'column', gap: 4, fontFamily: 'inherit' },
  productOn: { borderColor: '#2563eb', boxShadow: '0 0 0 2px rgba(37,99,235,.18)' },
  pName: { fontSize: 15, fontWeight: 800, lineHeight: 1.25, overflowWrap: 'anywhere' },
  pSpec: { fontSize: 12, color: '#64748b' },
  pPrice: { marginTop: 'auto', fontSize: 15, fontWeight: 900, color: '#1d4ed8' },
  badge: { position: 'absolute', top: 8, right: 8, minWidth: 24, height: 24, borderRadius: 12, background: '#2563eb', color: '#fff', fontSize: 13, fontWeight: 900, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 6px' },
  cart: { position: 'sticky', top: 12, background: '#fff', borderRadius: 16, border: '1px solid #e2e8f0', padding: 14, display: 'flex', flexDirection: 'column', gap: 10, maxHeight: 'calc(100dvh - 120px)' },
  cartTitle: { fontSize: 16, fontWeight: 900 },
  cartList: { overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, minHeight: 60 },
  line: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) auto', gap: 8, alignItems: 'center' },
  lineName: { fontSize: 14, fontWeight: 700, overflowWrap: 'anywhere' },
  lineSub: { fontSize: 12, color: '#64748b' },
  stepper: { display: 'flex', alignItems: 'center', gap: 6 },
  step: { width: 36, height: 36, borderRadius: 10, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: 18, fontWeight: 900, cursor: 'pointer', color: '#0f172a' },
  qty: { minWidth: 24, textAlign: 'center', fontSize: 15, fontWeight: 900 },
  total: { display: 'flex', justifyContent: 'space-between', fontSize: 16, fontWeight: 900, borderTop: '1px dashed #cbd5e1', paddingTop: 10 },
  submit: { minHeight: 52, borderRadius: 12, border: 'none', background: '#16a34a', color: '#fff', fontSize: 17, fontWeight: 900, cursor: 'pointer' },
  empty: { color: '#94a3b8', fontSize: 13, padding: '12px 0' },
}

export default function DiningProductPicker({ t, meal, products, categories, currencyCode, cart, frozen, submitting, canSubmit, canOverridePrice, onChange, onEdit, onSubmit, onBack }: Props) {
  const { lang } = useLocale()
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<{ id: string; displayName: string; spice: string; otherNote: string; unitPrice: string; initialUnitPrice: string } | null>(null)
  const topCategories = useMemo(() => categories.filter((category) => !category.parentId), [categories])
  const shown = useMemo(() => {
    const family = categoryId ? new Set([categoryId, ...categories.filter((category) => category.parentId === categoryId).map((category) => category.id)]) : null
    const needle = query.trim().toLowerCase()
    return products.filter((product) =>
      (!family || (product.categoryId !== null && family.has(product.categoryId)))
      && (!needle || [product.name, menuProductName(product, lang), product.barcode].some(value => value.toLowerCase().includes(needle))))
  }, [products, categories, categoryId, query, lang])
  const byBarcode = useMemo(() => new Map(products.map((product) => [product.barcode, product])), [products])
  const lines = cart.filter((line) => line.quantity > 0)
  const unitPriceFor = (line: DiningCartLine) => Number(line.unitPriceOverride ?? byBarcode.get(line.barcode)?.sellPrice ?? 0)
  const total = lines.reduce((cents, line) => cents + Math.round(unitPriceFor(line) * 100) * line.quantity, 0) / 100
  const locked = frozen || submitting

  return (
    <section style={s.wrap} aria-label={t.menuTitle}>
      <div style={s.head}>
        <button type="button" style={s.back} onClick={onBack}>← {t.billTitle}</button>
        <span style={s.title}>{meal.table.name}</span>
        <span style={s.sub}>{meal.guestCount} {t.guests} · {t.orderedSoFar} {formatMoney(Number(meal.unpaidAmount), currencyCode)}</span>
      </div>

      <div>
        <div style={s.tabs}>
          <button type="button" style={{ ...s.tab, ...(categoryId === null ? s.tabOn : {}) }} onClick={() => setCategoryId(null)}>{t.allCategories}</button>
          {topCategories.map((category) => (
            <button key={category.id} type="button" style={{ ...s.tab, ...(categoryId === category.id ? s.tabOn : {}) }} onClick={() => setCategoryId(category.id)}>{category.name}</button>
          ))}
        </div>
        <input style={s.search} value={query} placeholder={t.searchPlaceholder} aria-label={t.searchPlaceholder} onChange={(event) => setQuery(event.target.value)} />
        <div style={s.grid}>
          {shown.map((product) => {
            const quantity = cart.filter((line) => line.barcode === product.barcode).reduce((sum, line) => sum + line.quantity, 0)
            const localizedName = menuProductName(product, lang)
            return (
              <button key={product.barcode} type="button" disabled={locked} style={{ ...s.product, ...(quantity > 0 ? s.productOn : {}), ...(locked ? { opacity: 0.6, cursor: 'default' } : {}) }} onClick={() => onChange(product.barcode, 1)}>
                {quantity > 0 && <span style={s.badge}>{quantity}</span>}
                <span style={s.pName}>{product.name}</span>
                {localizedName !== product.name && <span style={s.pSpec}>{localizedName}</span>}
                {product.spec && <span style={s.pSpec}>{product.spec}</span>}
                <span style={s.pPrice}>{formatMoney(product.sellPrice, currencyCode)}</span>
              </button>
            )
          })}
        </div>
      </div>

      <aside style={s.cart}>
        <div style={s.cartTitle}>{t.thisBatch}</div>
        <div style={s.cartList}>
          {lines.length === 0 && <div style={s.empty}>{t.emptyCart}</div>}
          {lines.map((line) => {
            const { barcode, quantity } = line
            const product = byBarcode.get(barcode)
            const unitPrice = unitPriceFor(line)
            const initialUnitPrice = unitPrice.toFixed(2)
            return (
              <div key={line.id} style={s.line}>
                <div>
                  <button type="button" disabled={locked} style={{ ...s.lineName, background: 'none', border: 0, padding: 0, cursor: 'pointer', textAlign: 'left' }} onClick={() => setEditing({ id: line.id, displayName: line.displayName ?? '', spice: line.spice ?? '', otherNote: line.otherNote ?? '', unitPrice: initialUnitPrice, initialUnitPrice })}>{line.displayName || product?.name || barcode}</button>
                  {(line.spice || line.otherNote) && <div style={s.lineSub}>{[line.spice, line.otherNote].filter(Boolean).join(' · ')}</div>}
                  <div style={s.lineSub}>{[product?.spec, formatMoney(unitPrice, currencyCode)].filter(Boolean).join(' · ')}</div>
                  {quantity > 1 && <div style={s.lineSub}>{t.lineSubtotal} {formatMoney(Math.round(unitPrice * 100) * quantity / 100, currencyCode)}</div>}
                </div>
                <div style={s.stepper}>
                  <button type="button" style={s.step} disabled={locked} aria-label="-" onClick={() => onChange(barcode, -1, line.id)}>−</button>
                  <span style={s.qty}>{quantity}</span>
                  <button type="button" style={s.step} disabled={locked || quantity >= 999} aria-label="+" onClick={() => onChange(barcode, 1, line.id)}>+</button>
                </div>
              </div>
            )
          })}
        </div>
        <div style={s.total}><span>{t.thisBatch}</span><span>{formatMoney(total, currencyCode)}</span></div>
        <button type="button" style={{ ...s.submit, opacity: lines.length > 0 && canSubmit && !locked ? 1 : 0.5 }} disabled={lines.length === 0 || !canSubmit || locked} onClick={onSubmit}>
          {submitting ? t.paySubmitting : t.submitBatch}
        </button>
      </aside>
      {editing && (() => {
        const line = cart.find((row) => row.id === editing.id)
        if (!line) return null
        const catalogPrice = (byBarcode.get(line.barcode)?.sellPrice ?? 0).toFixed(2)
        const enteredPrice = editing.unitPrice.trim()
        const validPositivePrice = /^\d{1,10}(\.\d{1,2})?$/.test(enteredPrice) && Number(enteredPrice) > 0
        const normalizedPrice = validPositivePrice ? Number(enteredPrice).toFixed(2) : enteredPrice
        const priceChanged = canOverridePrice && normalizedPrice !== editing.initialUnitPrice
        const priceIsValid = !priceChanged || normalizedPrice === catalogPrice || validPositivePrice
        // A catalog refresh during a rename must not turn the original field value into an override.
        let unitPriceOverride = line.unitPriceOverride
        if (priceChanged) unitPriceOverride = normalizedPrice === catalogPrice ? undefined : normalizedPrice
        return <div role="dialog" aria-modal="true" aria-label={t.editDish} style={{ position: 'fixed', inset: 0, background: '#0008', display: 'grid', placeItems: 'center', zIndex: 1000 }}>
          <div style={{ background: '#fff', borderRadius: 16, padding: 20, display: 'grid', gap: 12, width: 'min(420px, 90vw)' }}>
            <strong>{t.editDish}</strong>
            <label>{t.dishName}<input aria-label={t.dishName} maxLength={120} value={editing.displayName} placeholder={byBarcode.get(line.barcode)?.name} onChange={(event) => setEditing({ ...editing, displayName: event.target.value })} /></label>
            {canOverridePrice && <label>{t.temporaryUnitPrice}<input inputMode="decimal" maxLength={13} aria-label={t.temporaryUnitPrice} aria-invalid={!priceIsValid} value={editing.unitPrice} onChange={(event) => setEditing({ ...editing, unitPrice: event.target.value })} /></label>}
            {!priceIsValid && <span role="alert">{t.invalidUnitPrice}</span>}
            <button type="button" onClick={() => setEditing({ ...editing, displayName: '' })}>{t.restoreName}</button>
            <div>{[t.extraSpicy, t.lessSpicy, t.noSpicy].map((option) => <button type="button" key={option} aria-pressed={editing.spice === option} onClick={() => setEditing({ ...editing, spice: editing.spice === option ? '' : option })}>{option}</button>)}</div>
            <label>{t.otherNote}<textarea aria-label={t.otherNote} maxLength={150} value={editing.otherNote} onChange={(event) => setEditing({ ...editing, otherNote: event.target.value })} /></label>
            <button type="button" disabled={locked || !priceIsValid} onClick={() => { onEdit(editing.id, { displayName: editing.displayName, spice: editing.spice, otherNote: editing.otherNote, unitPriceOverride }); setEditing(null) }}>{t.save}</button>
            <button type="button" onClick={() => setEditing(null)}>{t.cancel}</button>
          </div>
        </div>
      })()}
    </section>
  )
}
