'use client'

/**
 * CheckoutSheet
 * 从首页/记录页发起挂单结账的共享弹层，复用 /api/orders/:orderNo/checkout 链路。
 * Props:
 *   orderNo      — 订单号
 *   totalAmount  — 应收金额
 *   onSuccess()  — 结账完成后回调（页面刷新数据）
 *   onClose()    — 关闭弹层（不结账）
 */

import { useEffect, useState } from 'react'
import { useCloudDeferredOutcomeLock } from './useCloudDeferredOutcomeLock'
import { apiFetch } from '@/lib/api'
import { useLocale } from '@/app/components/LangProvider'
import KhqrSheet from '@/app/components/KhqrSheet'
import { formatMoney, isKhqrSupportedCurrency, isSupportedCurrencyCode } from '@/lib/currency'

type Step = 'selecting' | 'khqr_pending'
type Status = 'idle' | 'loading'

export default function CheckoutSheet({
  orderNo,
  totalAmount,
  currencyCode,
  onSuccess,
  onClose,
  onOverridePay,
  overrideKhqrUrl,
}: {
  orderNo: string
  totalAmount: number
  currencyCode?: string | null
  onSuccess: () => void
  onClose: () => void
  /** 传入后完全接管付款逻辑（用于顾客订单等非主链场景），成功后由组件内部调用 onSuccess */
  onOverridePay?: (method: 'CASH' | 'KHQR') => Promise<void>
  /**
   * onOverridePay 场景下，点击 KHQR 时调此 URL 获取门店 KHQR payload/imageUrl，
   * 不创建 PaymentIntent；KhqrSheet 走 confirmOnly 模式，点「已收款」时再 onOverridePay('KHQR')。
   * 不传则 KHQR 沿用旧行为（直接 onOverridePay 登记）。
   */
  overrideKhqrUrl?: string
}) {
  const { t } = useLocale()
  const [step, setStep] = useState<Step>('selecting')
  const [status, setStatus] = useState<Status>('idle')
  const [khqrId, setKhqrId] = useState<string | null>(null)
  const [khqrPayload, setKhqrPayload] = useState<string | null>(null)
  const [khqrImageUrl, setKhqrImageUrl] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [overrideConfirmOnly, setOverrideConfirmOnly] = useState(false)
  // Older order-detail callers have no currency prop. Resolve only a trusted
  // original-order proof; never infer denomination from the current store.
  const needsOriginalCurrency = !onOverridePay && !currencyCode
  const [originalCurrency, setOriginalCurrency] = useState<{
    orderNo: string; totalAmount: number; code: string | null
  } | null>(null)
  const original = originalCurrency?.orderNo === orderNo && originalCurrency.totalAmount === totalAmount
    ? originalCurrency : null
  const paymentCurrency = currencyCode ?? original?.code
  const currencyReady = !needsOriginalCurrency || Boolean(original?.code)
  useEffect(() => {
    if (!needsOriginalCurrency) return
    let current = true
    setOriginalCurrency(null)
    void apiFetch(`/api/cloud-deferred-sales?${new URLSearchParams({ orderNo })}`, {
      method: 'GET', cache: 'no-store',
    }).then(async response => {
      const body = await response.json()
      const code = response.ok && body.orderNo === orderNo && body.state === 'UNPAID' &&
        typeof body.totalAmount === 'number' && Number.isFinite(body.totalAmount) && Number.isFinite(totalAmount) &&
        body.totalAmount.toFixed(2) === totalAmount.toFixed(2) && body.currencyReview === false && isSupportedCurrencyCode(body.currencyCode)
        ? body.currencyCode as string : null
      if (current) setOriginalCurrency({ orderNo, totalAmount, code })
    }).catch(() => { if (current) setOriginalCurrency({ orderNo, totalAmount, code: null }) })
    return () => { current = false }
  }, [orderNo, totalAmount, needsOriginalCurrency])
  const khqrSupported = currencyReady && isKhqrSupportedCurrency(paymentCurrency)
  const outcome = useCloudDeferredOutcomeLock(orderNo, !onOverridePay)

  async function reconcileDeferred() {
    setStatus('loading')
    try {
      const state = await outcome.reconcile()
      if (state === 'PAID') onSuccess()
      else if (state === 'CANCELLED') onClose()
      else setError(t('cloudDeferred.unknown'))
    } catch { setError(t('cloudDeferred.unknown')) }
    finally { setStatus('idle') }
  }

  async function handleOverridePay(method: 'CASH' | 'KHQR') {
    setError(null)
    setStatus('loading')
    try {
      // CASH 直接登记（原行为）；KHQR 若提供 overrideKhqrUrl 则先拉二维码弹层
      if (method === 'KHQR' && overrideKhqrUrl) {
        const res = await apiFetch(overrideKhqrUrl, { method: 'GET' })
        const body = await res.json().catch(() => ({}))
        if (!res.ok) {
          setError(body.message ?? body.error ?? t('sale.khqrNotConfigured'))
          setStatus('idle')
          return
        }
        setKhqrPayload(body.khqrPayload ?? null)
        setKhqrImageUrl(body.khqrImageUrl ?? null)
        setKhqrId(null)
        setOverrideConfirmOnly(true)
        setStep('khqr_pending')
        setStatus('idle')
        return
      }
      await onOverridePay!(method)
      onSuccess()
    } catch (e) {
      setError((e as Error).message ?? t('sale.checkoutFailed'))
      setStatus('idle')
    }
  }

  async function handlePay(method: 'CASH' | 'KHQR') {
    if (!currencyReady || !outcome.begin()) return
    setError(null)
    setStatus('loading')
    try {
      const res = await apiFetch(`/api/orders/${encodeURIComponent(orderNo)}/checkout`, {
        method: 'POST',
        body: JSON.stringify({ paymentMethod: method, displayedCurrency: paymentCurrency }),
      })
      const body = await res.json()
      if (res.ok) {
        outcome.resolved()
        if (method === 'CASH') {
          onSuccess()
        } else {
          setKhqrId(body.paymentIntentId)
          setKhqrPayload(body.khqrPayload ?? null)
          setKhqrImageUrl(body.khqrImageUrl ?? null)
          setStep('khqr_pending')
          setStatus('idle')
        }
      } else if (body.mutationApplied !== false) {
        outcome.markUnknown()
        setError(t('cloudDeferred.unknown'))
        setStatus('idle')
      } else if (body.error === 'KHQR_NOT_CONFIGURED') {
        outcome.resolved()
        setError(body.message ?? t('sale.khqrNotConfigured'))
        setStatus('idle')
      } else {
        outcome.resolved()
        setError(body.message ?? body.error ?? t('common.networkError'))
        setStatus('idle')
      }
    } catch {
      outcome.markUnknown()
      setError(t('cloudDeferred.unknown'))
      setStatus('idle')
    } finally { outcome.end() }
  }

  const busy = status !== 'idle'

  if (step === 'khqr_pending' && (khqrId || overrideConfirmOnly)) {
    return (
      <KhqrSheet
        orderNo={orderNo}
        totalAmount={totalAmount}
        currencyCode={paymentCurrency}
        paymentIntentId={khqrId}
        cloudDeferred={!onOverridePay}
        khqrPayload={khqrPayload}
        khqrImageUrl={khqrImageUrl}
        onSuccess={onSuccess}
        onCancel={onClose}
        confirmOnly={overrideConfirmOnly}
        onConfirm={overrideConfirmOnly && onOverridePay
          ? () => onOverridePay('KHQR')
          : undefined}
      />
    )
  }

  return (
    <div style={cs.overlay} onClick={() => { if (!busy) onClose() }}>
      <div style={cs.sheet} onClick={(e) => e.stopPropagation()}>
        <div style={cs.title}>{t('sale.paymentTitle')}</div>
        <div style={cs.amtRow}>
          <span style={cs.amtLabel}>{t('sale.total')}</span>
          <span style={cs.amtValue}>{currencyReady ? formatMoney(totalAmount, paymentCurrency) : String(totalAmount)}</span>
        </div>

        <button style={cs.option} onClick={() => onOverridePay ? handleOverridePay('CASH') : handlePay('CASH')} disabled={busy || outcome.uncertain || !currencyReady}>
          <span style={cs.optIcon}>💵</span>
          <div style={cs.optText}>
            <div style={cs.optLabel}>{t('sale.paymentCash')}</div>
            <div style={cs.optDesc}>{busy ? t('common.submitting') : t('sale.paymentCashDesc')}</div>
          </div>
        </button>

        {khqrSupported && (
          <button
            style={{ ...cs.option, ...((!onOverridePay && error) ? cs.optDisabled : {}) }}
            onClick={() => onOverridePay ? handleOverridePay('KHQR') : handlePay('KHQR')}
            disabled={busy || outcome.uncertain || !currencyReady || (!onOverridePay && !!error)}
          >
            <span style={cs.optIcon}>📱</span>
            <div style={cs.optText}>
              <div style={cs.optLabel}>{onOverridePay ? t('sale.checkoutQrLabel') : t('sale.paymentKhqr')}</div>
              <div style={cs.optDesc}>{onOverridePay ? t('sale.checkoutQrDesc') : t('sale.paymentKhqrDesc')}</div>
            </div>
          </button>
        )}

        {outcome.uncertain && <button type="button" disabled={busy} onClick={() => void reconcileDeferred()}>{t('cloudDeferred.reconcile')}</button>}
        {outcome.uncertain && !error && <div role="alert" style={cs.errorMsg}>{t('cloudDeferred.unknown')}</div>}
        {needsOriginalCurrency && !currencyReady && <div role="alert" style={cs.errorMsg}>{t(original ? 'cloudDeferred.currencyReview' : 'common.loading')}</div>}
        {error && <div style={cs.errorMsg}>{error}</div>}
      </div>
    </div>
  )
}

const cs: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
    zIndex: 700, display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
  },
  sheet: {
    width: '100%', maxWidth: 480, background: '#fff',
    borderRadius: '16px 16px 0 0', padding: '20px 16px 40px',
    boxShadow: '0 -4px 24px rgba(0,0,0,0.15)',
  },
  title: { fontSize: 16, fontWeight: 700, color: '#1a1a1a', marginBottom: 12, textAlign: 'center' },
  amtRow: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: 16, padding: '8px 0', borderBottom: '1px solid #f0f0f0',
  },
  amtLabel: { fontSize: 14, color: '#8c8c8c' },
  amtValue: { fontSize: 22, fontWeight: 700, color: '#1677ff' },
  option: {
    display: 'flex', alignItems: 'center', gap: 14, width: '100%',
    padding: '14px 16px', border: '1.5px solid #e8e8e8', borderRadius: 12,
    background: '#fff', cursor: 'pointer', marginBottom: 10, textAlign: 'left',
  },
  optDisabled: { opacity: 0.45, cursor: 'not-allowed' },
  optIcon: { fontSize: 28, flexShrink: 0 },
  optText: { flex: 1 },
  optLabel: { fontSize: 15, fontWeight: 600, color: '#1a1a1a' },
  optDesc: { fontSize: 12, color: '#8c8c8c', marginTop: 2 },
  errorMsg: {
    fontSize: 13, color: '#d97706', background: '#fffbeb',
    border: '1px solid #fcd34d', borderRadius: 8, padding: '8px 12px',
    textAlign: 'center', marginTop: 4,
  },
}
