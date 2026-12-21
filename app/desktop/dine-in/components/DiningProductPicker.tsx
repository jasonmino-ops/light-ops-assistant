'use client'

import { useMemo, useRef, useState, type CSSProperties } from 'react'
import { useLocale } from '@/app/components/LangProvider'
import { formatMoney } from '@/lib/currency'
import { menuProductName, type ProductNameFields } from '@/lib/electronic-menu'
import { matchesProductSearch } from '@/lib/product-search'
import type { DiningMealView } from '@/lib/dine-in/commands'
import type { DiningDict } from '@/lib/dine-in/i18n'

export type DiningProduct = ProductNameFields & { barcode: string; spec: string | null; sellPrice: number; sku?: string | null; categoryId: string | null; imageUrl: string | null }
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
  head: { gridColumn: '1 / -1', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' },
  back: { minHeight: 40, padding: '0 14px', borderRadius: 10, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontSize: 14, fontWeight: 700, cursor: 'pointer' },
  title: { fontSize: 22, fontWeight: 900 },
  sub: { fontSize: 13, color: '#475569' },
  cartTitle: { fontSize: 16, fontWeight: 900 },
  cartList: { flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 },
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


function DishImage({ url }: { url: string | null }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className="dining-picker-image" aria-hidden="true">
      {url && !failed ? (
        // Reuse the catalog URL so the browser can share the cashier image cache.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} />
      ) : '🍱'}
    </span>
  )
}

const pickerStyles = `
  .dining-picker { display: grid; gap: 12px; }
  .dining-picker-body {
    display: grid; gap: 12px;
    grid-template-columns: clamp(112px, 15%, 200px) minmax(0, 1fr) clamp(250px, 28%, 340px);
    height: max(340px, calc(100dvh - 156px));
  }
  /* Only in the menu: keep search and cart anchored. Main's existing notices
     flow below the products (offline, eligibility, bridge, operator, alert, retry). */
  main:has(> .dining-picker) {
    display: grid; flex: none !important; column-gap: 12px;
    grid-template-columns: clamp(112px, 15%, 200px) minmax(0, 1fr) clamp(250px, 28%, 340px);
    grid-template-rows: auto minmax(210px, 1fr) repeat(6, auto);
    height: max(440px, calc(100dvh - 56px));
  }
  main:has(> .dining-picker) > div { grid-column: 2; min-width: 0; overflow-wrap: anywhere; }
  main:has(> .dining-picker) :is(.dining-picker, .dining-picker-body) { display: contents; }
  main:has(> .dining-picker) .dining-picker-head { grid-row: 1; padding-bottom: 12px; }
  main:has(> .dining-picker) .dining-picker-categories { grid-area: 2 / 1 / -1; }
  main:has(> .dining-picker) .dining-picker-products { grid-area: 2 / 2; }
  main:has(> .dining-picker) .dining-picker-cart { grid-area: 2 / 3 / -1; }
  /* A tablet action can become unavailable offline. Keep the header rows stable. */
  header:has(+ main > .dining-picker) { flex-wrap: nowrap !important; }
  header:has(+ main > .dining-picker) > :is(span:first-child, button) { flex: none; }
  header:has(+ main > .dining-picker) > span:nth-child(2) {
    min-width: 0; white-space: nowrap; text-overflow: ellipsis; overflow: hidden;
  }
  @media (max-width: 760px) {
    header:has(+ main > .dining-picker) {
      display: grid !important; grid-template-columns: repeat(3, minmax(0, 1fr)); grid-template-rows: auto minmax(44px, auto);
    }
    header:has(+ main > .dining-picker) > span:nth-child(2) { grid-column: 2 / -1; }
    header:has(+ main > .dining-picker) > span:nth-child(3) { display: none; }
    header:has(+ main > .dining-picker) > button { padding-inline: 6px !important; overflow-wrap: anywhere; }
    header:has(+ main > .dining-picker) > button:nth-last-child(2) { grid-column: 2; }
    main:has(> .dining-picker) {
      grid-template-columns: minmax(90px, 24%) minmax(0, 1fr);
      grid-template-rows: auto clamp(320px, 55dvh, 480px) repeat(6, auto) auto;
      height: auto;
    }
    main:has(> .dining-picker) .dining-picker-cart { grid-area: -2 / 1 / -1 / -1; margin-top: 12px; }
  }
  .dining-picker-categories, .dining-picker-products, .dining-picker-cart { min-width: 0; min-height: 0; border-radius: 12px; }
  .dining-picker-categories { background: #0f172a; overflow: auto; padding: 8px; }
  .dining-picker-category {
    display: block; width: 100%; min-height: 42px; padding: 8px; border: 0; border-radius: 8px;
    background: transparent; color: #e2e8f0; font: inherit; font-size: 14px; font-weight: 600;
    text-align: left; overflow-wrap: anywhere; cursor: pointer;
  }
  .dining-picker-category:hover { background: #1e293b; }
  .dining-picker-category[aria-pressed='true'] { background: #2563eb; color: white; }
  .dining-picker-products { display: flex; flex-direction: column; background: #fff; border: 1px solid #e2e8f0; }
  .dining-picker-search-row { position: relative; flex: none; }
  /* Repeated taps on the label should focus the field, not select its placeholder. */
  .dining-picker-search { display: block; padding: 10px; border-bottom: 1px solid #e5e7eb; user-select: none; }
  /* Keep the input's inherited weight despite the global Khmer label rule. */
  html[data-lang="km"] label.dining-picker-search { font-weight: inherit !important; }
  .dining-picker-search input {
    box-sizing: border-box; width: 100%; min-height: 42px; padding: 0 12px; border: 1px solid #cbd5e1;
    border-radius: 8px; color: #0f172a; background: #f9fafb; font: inherit; font-size: 14px; user-select: text;
  }
  .dining-picker-search input:not(:placeholder-shown) { padding-right: 46px; }
  .dining-picker-clear {
    position: absolute; right: 11px; top: 10px; width: 42px; height: calc(100% - 21px); border: 0; border-radius: 8px;
    background: transparent; color: #475569; font-size: 22px; cursor: pointer;
  }
  .dining-picker-grid {
    flex: 1; min-height: 0; overflow: auto; padding: 10px; display: grid; gap: 10px; align-content: start;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 148px), 1fr)); grid-auto-rows: max-content;
  }
  .dining-picker-card {
    min-width: 0; min-height: 190px; display: flex; flex-direction: column; overflow: hidden; padding: 0;
    border: 1px solid #e2e8f0; border-radius: 10px; background: #fff;
    color: #111827; text-align: left; font: inherit; cursor: pointer;
  }
  .dining-picker-card[data-selected='true'] { border-color: #2563eb; }
  .dining-picker-card:disabled { opacity: .6; cursor: default; }
  .dining-picker-image {
    width: 100%; height: 106px; flex: 0 0 106px; position: relative; display: grid; place-items: center; overflow: hidden; font-size: 30px; background: #fef3c7;
  }
  .dining-picker-image img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .dining-picker-card-content { flex: 1 0 auto; display: flex; flex-direction: column; gap: 3px; padding: 8px 10px; overflow-wrap: anywhere; }
  .dining-picker-card-name { font-size: 14px; font-weight: 700; }
  .dining-picker-card-detail { color: #475569; font-size: 12px; }
  .dining-picker-card-price {
    display: flex; justify-content: space-between; align-items: center; gap: 6px; padding-top: 4px;
    margin-top: auto; color: #1d4ed8; font-size: 15px; font-weight: 800;
  }
  .dining-picker-card-quantity { background: #2563eb; color: white; border-radius: 10px; padding: 1px 7px; font-size: 12px; }
  .dining-picker-cart { display: flex; flex-direction: column; gap: 10px; padding: 14px; background: #fff; border: 1px solid #e2e8f0; }
  .dining-picker-cart > button { flex-shrink: 0; }
  .dining-picker-empty { grid-column: 1 / -1; padding: 22px 6px; text-align: center; color: #64748b; font-size: 14px; }
  .dining-picker-category:focus-visible { outline: 2px solid #fff; outline-offset: -3px; }
  .dining-picker-card:focus-visible { outline: 2px solid #0f172a; outline-offset: -3px; }
  @media (max-width: 760px) {
    .dining-picker-body { height: auto; grid-template-columns: minmax(90px, 24%) minmax(0, 1fr); }
    .dining-picker-categories, .dining-picker-products { height: clamp(320px, 55dvh, 480px); }
    .dining-picker-cart { grid-column: 1 / -1; max-height: 55dvh; }
  }
`

export default function DiningProductPicker({ t, meal, products, categories, currencyCode, cart, frozen, submitting, canSubmit, canOverridePrice, onChange, onEdit, onSubmit, onBack }: Props) {
  const { lang, t: translate } = useLocale()
  const [categoryId, setCategoryId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const [editing, setEditing] = useState<{ id: string; displayName: string; spice: string; otherNote: string; unitPrice: string; initialUnitPrice: string } | null>(null)
  const topCategories = useMemo(() => categories.filter((category) => !category.parentId), [categories])
  const shown = useMemo(() => {
    const family = categoryId ? new Set([categoryId, ...categories.filter((category) => category.parentId === categoryId).map((category) => category.id)]) : null
    const needle = query.trim().toLowerCase()
    return products.filter((product) =>
      (!family || (product.categoryId !== null && family.has(product.categoryId)))
      && (matchesProductSearch(product, needle) || matchesProductSearch({ name: menuProductName(product, lang) }, needle)))
  }, [products, categories, categoryId, query, lang])
  const byBarcode = useMemo(() => new Map(products.map((product) => [product.barcode, product])), [products])
  const quantitiesByBarcode = useMemo(() => {
    const quantities = new Map<string, number>()
    for (const line of cart) quantities.set(line.barcode, (quantities.get(line.barcode) ?? 0) + line.quantity)
    return quantities
  }, [cart])
  const lines = cart.filter((line) => line.quantity > 0)
  const unitPriceFor = (line: DiningCartLine) => Number(line.unitPriceOverride ?? byBarcode.get(line.barcode)?.sellPrice ?? 0)
  const total = lines.reduce((cents, line) => cents + Math.round(unitPriceFor(line) * 100) * line.quantity, 0) / 100
  const locked = frozen || submitting

  return (
    <section className="dining-picker" aria-label={t.menuTitle}>
      <style>{pickerStyles}</style>
      <div className="dining-picker-head" style={s.head}>
        <button type="button" style={s.back} onClick={onBack}>← {t.billTitle}</button>
        <span style={s.title}>{meal.table.name}</span>
        <span style={s.sub}>{meal.guestCount} {t.guests} · {t.orderedSoFar} {formatMoney(Number(meal.unpaidAmount), currencyCode)}</span>
      </div>

      <div className="dining-picker-body">
        <nav className="dining-picker-categories" aria-label={t.allCategories}>
          <button type="button" className="dining-picker-category" aria-pressed={categoryId === null} onClick={() => setCategoryId(null)}>{t.allCategories}</button>
          {topCategories.map((category) => (
            <button key={category.id} type="button" className="dining-picker-category" aria-pressed={categoryId === category.id} onClick={() => setCategoryId(category.id)}>{category.name}</button>
          ))}
        </nav>

        <div className="dining-picker-products">
          <div className="dining-picker-search-row">
            <label className="dining-picker-search">
              <input ref={searchRef} value={query} placeholder={t.searchPlaceholder} aria-label={t.searchPlaceholder} onChange={(event) => setQuery(event.target.value)} />
            </label>
            {query && (
              <button type="button" className="dining-picker-clear" aria-label={translate('products.clearFilter')}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  setQuery('')
                  searchRef.current?.focus({ preventScroll: true })
                }}>×</button>
            )}
          </div>
          <div className="dining-picker-grid">
            {shown.length === 0 && (query.trim() || categoryId) && <div role="status" className="dining-picker-empty">{translate('products.noProductMatch')}</div>}
            {shown.map((product) => {
              const quantity = quantitiesByBarcode.get(product.barcode) ?? 0
              const localizedName = menuProductName(product, lang)
              return (
                <button key={product.barcode} type="button" className="dining-picker-card" disabled={locked} data-selected={quantity > 0} onClick={() => onChange(product.barcode, 1)}>
                  <DishImage key={product.imageUrl} url={product.imageUrl} />
                  <span className="dining-picker-card-content">
                    <span className="dining-picker-card-name">{product.name}</span>
                    {localizedName !== product.name && <span className="dining-picker-card-detail">{localizedName}</span>}
                    {product.spec && <span className="dining-picker-card-detail">{product.spec}</span>}
                    <span className="dining-picker-card-price">
                      {formatMoney(product.sellPrice, currencyCode)}
                      {quantity > 0 && <span className="dining-picker-card-quantity">×{quantity}</span>}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </div>

        <aside className="dining-picker-cart" aria-label={t.thisBatch}>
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
      </div>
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
