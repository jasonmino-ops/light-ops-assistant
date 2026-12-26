'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import QRCode from 'react-qr-code'
import { apiFetch } from '@/lib/api'
import { posDeviceHeaders } from '@/lib/desktop-pos-client'
import { formatMoney } from '@/lib/currency'
import { useLocale } from './LangProvider'

type Order = { orderNo: string; state: string; totalAmount: number; currencyCode: string | null; currencyReview: boolean; createdAt: string
  paymentIntentId: string | null; paymentMethod: string | null
  items: Array<{ name: string; quantity: number; unitName: string | null; lineAmount: number }>
  print: { state: string; jobId: string | null; reason?: string } }

/** A small, independent cloud-order panel. It never restores a cart or
 * submits /api/sales; all mutations retain the original order identity. */
export default function CloudDeferredSalesPanel({ storeCode, orderNo, onSettled }: {
  storeCode?: string; orderNo?: string; onSettled?: (state: string, method: string | null, order: Order) => void
}) {
  const { t, lang } = useLocale()
  const [open, setOpen] = useState(Boolean(orderNo))
  const [items, setItems] = useState<Order[]>([])
  const [selected, setSelected] = useState<Order | null>(null)
  const [page, setPage] = useState(1)
  const [more, setMore] = useState(false)
  const [busy, setBusy] = useState(false)
  const [uncertain, setUncertain] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [qr, setQr] = useState<{ payload: string | null; image: string | null } | null>(null)
  const [lookup, setLookup] = useState('')
  const inFlight = useRef(false)
  const settlementListener = useRef(onSettled)
  settlementListener.current = onSettled
  const unknownAction = useRef<string | null>(null)
  const unknownKey = useCallback((id: string) => `cloud-defer:unknown:${id}`, [])
  const markUnknown = useCallback((id: string, action: string) => {
    setUncertain(true)
    unknownAction.current = action
    try { sessionStorage.setItem(unknownKey(id), action) } catch { /* fail closed in memory */ }
  }, [unknownKey])
  function beginMutation(id: string, action: string) {
    try {
      const remembered = sessionStorage.getItem(unknownKey(id))
      if (remembered) {
        unknownAction.current = remembered; setUncertain(true); return false
      }
      sessionStorage.setItem(unknownKey(id), action)
    } catch {
      unknownAction.current = action; setUncertain(true); return false
    }
    unknownAction.current = action
    setUncertain(true)
    return true
  }
  function knownOutcome(id: string) {
    try { sessionStorage.removeItem(unknownKey(id)) } catch { return false }
    unknownAction.current = null
    setUncertain(false)
    return true
  }
  const request = useCallback((query: URLSearchParams, init?: RequestInit) => {
    if (storeCode) query.set('storeCode', storeCode)
    return apiFetch(`/api/cloud-deferred-sales?${query}`, { ...init,
      cache: 'no-store', headers: { ...init?.headers, ...(storeCode ? posDeviceHeaders(storeCode) : {}) } })
  }, [storeCode])
  const read = useCallback(async (id: string) => {
    const response = await request(new URLSearchParams({ orderNo: id }))
    const value = await response.json()
    if (!response.ok) throw new Error(value.error ?? 'READ_FAILED')
    setSelected(value as Order)
    settlementListener.current?.(value.state, value.paymentMethod, value)
    let remembered = unknownAction.current
    try {
      remembered = sessionStorage.getItem(unknownKey(id)) ?? remembered
    } catch { /* preserve in-memory uncertainty */ }
    const terminal = remembered === 'recover'
      ? value.print?.state === 'PRINTED' || value.print?.reason === 'RECOVERY_FAILED_NOT_CROSSED'
      : value.state === 'PAID' || value.state === 'CANCELLED'
    if (terminal) {
      unknownAction.current = null
      try { sessionStorage.removeItem(unknownKey(id)) } catch { /* terminal state is authoritative */ }
    }
    setUncertain(previous => terminal ? false : previous || Boolean(remembered))
    setQr(null)
    return value as Order
  }, [request, unknownKey])
  const load = useCallback(async (next: number) => {
    const response = await request(new URLSearchParams({ page: String(next) }))
    const value = await response.json()
    if (!response.ok) throw new Error(value.error ?? 'READ_FAILED')
    setItems(previous => next === 1 ? value.items : [...previous, ...value.items])
    setPage(next); setMore(value.hasMore)
  }, [request])
  useEffect(() => {
    if (!open) return
    setError(null)
    const promise = orderNo ? read(orderNo) : load(1)
    void promise.catch(() => setError(t('cloudDeferred.readFailed')))
    // Locale provider recreates t on parent updates; depend on language,
    // not its changing function identity, to avoid duplicate fetches.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, orderNo, read, load, lang])
  async function reconcile() {
    if (inFlight.current || !selected) return
    setError(null); setBusy(true)
    try { await read(selected.orderNo) } catch { setError(t('cloudDeferred.readFailed')) } finally { setBusy(false) }
  }
  async function mutate(action: string, method?: 'CASH' | 'KHQR') {
    if (!selected || inFlight.current || uncertain) return
    if ((method === 'CASH' || action === 'confirm' || action === 'recover' || action === 'cancel') &&
      !window.confirm(t(action === 'cancel' ? 'cloudDeferred.cancelConfirm' : action === 'recover'
        ? 'cloudDeferred.recoverConfirm' : 'cloudDeferred.moneyConfirm'))) return
    if (!beginMutation(selected.orderNo, action)) { setError(t('cloudDeferred.unknown')); return }
    inFlight.current = true; setBusy(true); setError(null)
    try {
      const response = await request(new URLSearchParams(), { method: 'POST', body: JSON.stringify({
        action, orderNo: selected.orderNo, paymentMethod: method, paymentId: selected.paymentIntentId,
        displayedCurrency: selected.currencyCode,
        confirmation: action === 'recover' ? 'OPERATOR_CONFIRMED' : undefined, lang,
      }) })
      const value = await response.json()
      if (!response.ok) {
        if (value.mutationApplied !== false) { markUnknown(selected.orderNo, action); setError(t('cloudDeferred.unknown')); return }
        knownOutcome(selected.orderNo)
        setError(value.error === 'ORIGINAL_CURRENCY_REVIEW_REQUIRED' ? t('cloudDeferred.currencyReview') : t('cloudDeferred.readFailed')); return
      }
      knownOutcome(selected.orderNo)
      if (value.status === 'PENDING') {
        setQr({ payload: value.khqrPayload, image: value.khqrImageUrl })
        setSelected({ ...selected, state: 'PAYMENT_PENDING', paymentIntentId: value.paymentIntentId, paymentMethod: 'KHQR' })
      } else {
        await read(selected.orderNo)
      }
    } catch { markUnknown(selected.orderNo, action); setError(t('cloudDeferred.unknown')) }
    finally { inFlight.current = false; setBusy(false) }
  }
  return <section style={{ margin: '12px 0', padding: 12, border: '1px solid var(--border, #ddd)', borderRadius: 10, color: 'var(--text)', background: 'var(--card)' }}>
    {!orderNo && <button type="button" aria-expanded={open} onClick={() => setOpen(value => !value)}>{t('cloudDeferred.title')}</button>}
    {open && <div>
      {!selected && <div style={{ marginTop: 8 }}>
        <input aria-label={t('sale.orderNo')} placeholder={t('sale.orderNo')} value={lookup}
          onChange={event => setLookup(event.target.value)} />
        <button type="button" disabled={!lookup.trim() || busy} onClick={() => {
          void read(lookup.trim()).catch(() => setError(t('cloudDeferred.readFailed')))
        }}>{t('cloudDeferred.reconcile')}</button>
      </div>}
      {!selected && items.map(item => <button key={item.orderNo} type="button" disabled={busy}
        style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 8 }}
        onClick={() => { void read(item.orderNo).catch(() => setError(t('cloudDeferred.readFailed'))) }}>
        {item.orderNo} · {item.currencyCode ? formatMoney(item.totalAmount, item.currencyCode) : item.totalAmount.toFixed(2)}
      </button>)}
      {!selected && !items.length && <p>{t('cloudDeferred.empty')}</p>}
      {!selected && more && <button type="button" onClick={() => { void load(page + 1).catch(() => setError(t('cloudDeferred.readFailed'))) }}>{t('records.loadMore')}</button>}
      {selected && <div>
        <p style={{ overflowWrap: 'anywhere' }}>{selected.orderNo}</p>
        {selected.items.map((item, index) => <div key={index}>{item.name} × {item.quantity}{item.unitName ?? ''}</div>)}
        <p><strong>{selected.currencyCode ? formatMoney(selected.totalAmount, selected.currencyCode) : selected.totalAmount.toFixed(2)}</strong> · {t(`cloudDeferred.${selected.state}`)}</p>
        {selected.currencyReview && <p role="alert">{t('cloudDeferred.currencyReview')}</p>}
        {qr && (qr.image ? <img alt="KHQR" src={qr.image} style={{ maxWidth: 220 }} /> : qr.payload ? <QRCode value={qr.payload} size={200} /> : null)}
        {selected.state === 'UNPAID' && <>
          <button type="button" disabled={busy || uncertain || selected.currencyReview} onClick={() => void mutate('checkout', 'CASH')}>{t('sale.paymentCash')}</button>{' '}
          <button type="button" disabled={busy || uncertain || selected.currencyReview} onClick={() => void mutate('checkout', 'KHQR')}>KHQR</button>
        </>}
        {selected.state === 'PAYMENT_PENDING' && <>
          {!qr && <button type="button" disabled={busy || uncertain || selected.currencyReview} onClick={() => void mutate('checkout', 'KHQR')}>{t('cloudDeferred.resumeQr')}</button>}
          {qr && <button type="button" disabled={busy || uncertain || selected.currencyReview} onClick={() => void mutate('confirm')}>{t('sale.khqrConfirmBtn')}</button>}
        </>}
        {['UNPAID', 'PAYMENT_PENDING'].includes(selected.state) && <button type="button" disabled={busy || uncertain} onClick={() => void mutate('cancel')}>{t('order.cancelOrder')}</button>}
        {selected.state === 'PAID' && <p>{t(`cloudDeferred.print${selected.print.state}`)}</p>}
        {selected.state === 'PAID' && selected.print.state === 'NOT_CROSSED' && <button type="button" disabled={busy || uncertain} onClick={() => void mutate('recover')}>{t('cloudDeferred.recover')}</button>}
        <button type="button" disabled={busy} onClick={() => void reconcile()}>{t('cloudDeferred.reconcile')}</button>
        {!orderNo && <button type="button" disabled={busy || uncertain} onClick={() => { setSelected(null); setQr(null); void load(1).catch(() => setError(t('cloudDeferred.readFailed'))) }}>{t('common.back')}</button>}
      </div>}
      {error && <p role="alert" style={{ color: 'var(--red)' }}>{error}</p>}
      {uncertain && !error && <p role="alert" style={{ color: 'var(--red)' }}>{t('cloudDeferred.unknown')}</p>}
    </div>}
  </section>
}
