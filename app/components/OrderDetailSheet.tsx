'use client'

import { useState, useEffect, useRef } from 'react'
import { apiFetch } from '@/lib/api'
import { useLocale } from '@/app/components/LangProvider'
import CheckoutSheet from '@/app/components/CheckoutSheet'
import { useCloudDeferredOutcomeLock } from './useCloudDeferredOutcomeLock'
import OrderShareCard, { buildPrintHTML, type ShareData, type ShareLabels } from '@/app/components/OrderShareCard'
import { renderTicketHtmlToEscPosRaw } from '@/lib/qzHtmlBitmapRenderer'
import { renderFrontReprintHtml } from '@/app/components/DesktopReceipt'
import { frontReprintReceiptAppearance } from '@/lib/receipt-profile'
import { ES_TRAY_MAX_COMMAND_BYTES } from '@/lib/es-tray-relay/config'
import {
  getOrCreateEshopTray02PrintIntent,
  getOrCreateV3ReprintIntent,
  refreshV3ReprintRecoveryProof,
  readAccountV3ReprintAvailability,
  readDesktopV3OperatorRecoveryProof,
  readDeviceV3ReprintAvailability,
  readEshopTray02CloudEnableState,
  readEshopTray02DeviceCloudEnableState,
  submitAccountV3Reprint,
  submitDeviceV3Reprint,
  submitEshopTray02CloudPrint,
  submitEshopTray02DeviceCloudPrint,
  type EshopTray02CloudEnableState,
  type EshopTray02PrintIntent,
  type V3ReprintAvailability,
  type V3ReprintIntent,
  type V3OperatorRoleStatus,
} from '@/lib/eShopTrayCloudClient'
import {
  isDesktopPosDeviceRuntime,
  readDesktopPosDeviceOrderDetail,
} from '@/lib/es-tray-device-client'
import { openExistingBrowserPrint } from '@/lib/browserPrintFallback'
import { getKitchenTicketHtmlForTest } from '@/app/components/KitchenTicket'

// ─── Types ────────────────────────────────────────────────────────────────────

type OrderItem = {
  id: string
  recordNo: string
  productNameSnapshot: string
  specSnapshot: string | null
  quantity: number
  unitPrice: number
  lineAmount: number
  saleType: string
}

type OrderDetail = {
  orderNo: string
  storeName: string
  operatorDisplayName: string
  createdAt: string
  saleStatus: string
  items: OrderItem[]
  diningSettlement?: { items: OrderItem[]; totalAmount: number }
  tableName?: string | null
  confirmedPaymentAmount?: number
  settlementMismatch?: boolean
  totalAmount: number
  paymentMethod: 'CASH' | 'KHQR' | 'QR' | string | null
  paymentStatus: string | null
  paidAt: string | null
  cancelledAt: string | null
  // 顾客 H5 订单专用（可选）
  subtotal?: number
  discountAmount?: number
  couponName?: string | null
  orderSource?: 'CUSTOMER_H5' | string
  customerTelegramId?: string | null
  remark?: string | null
  // 配送/上门订单
  customerName?: string | null
  customerPhone?: string | null
  deliveryAddress?: string | null
  deliveryNote?: string | null
  deliveryLat?: number | null
  deliveryLng?: number | null
  mapUrl?: string | null
  deliveryAddressPhotoUrl?: string | null
}

// ─── Utils ────────────────────────────────────────────────────────────────────

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function OrderDetailSheet({
  orderNo,
  onClose,
  wideLayout = false,
  showDiningInfo = true,
}: {
  orderNo: string | null
  onClose: () => void
  wideLayout?: boolean
  showDiningInfo?: boolean
}) {
  const { t, lang } = useLocale()
  const [detail, setDetail] = useState<OrderDetail | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showCheckout, setShowCheckout] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [shareStatus, setShareStatus] = useState<'idle' | 'generating' | 'printing'>('idle')
  const [cancelConfirm, setCancelConfirm] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cloudRelayState, setCloudRelayState] = useState<EshopTray02CloudEnableState>('pending')
  const [v3Reprint, setV3Reprint] = useState<V3ReprintAvailability | null>(null)
  const [reprintChoice, setReprintChoice] = useState<'FRONT' | 'KITCHEN' | 'BOTH' | null>(null)
  const [operatorRecoveryRole, setOperatorRecoveryRole] = useState<'FRONT' | 'KITCHEN' | null>(null)
  const [reprintError, setReprintError] = useState<string | null>(null)
  const shareCardRef = useRef<HTMLDivElement>(null)
  const relayIntentRef = useRef<EshopTray02PrintIntent | null>(null)
  const v3ReprintIntentRef = useRef<Record<'FRONT' | 'KITCHEN', V3ReprintIntent | null>>({ FRONT: null, KITCHEN: null })
  const printInFlightRef = useRef(false)

  async function hydrateDesktopRecoveryProofs(availability: V3ReprintAvailability | null, currentOrderNo: string) {
    if (!availability?.enabled || !availability.roles || !isDesktopPosDeviceRuntime()) return availability
    const roles = { ...availability.roles }
    for (const role of ['FRONT', 'KITCHEN'] as const) {
      const status = roles[role]
      if (!status?.localProofEligible) continue
      const recoveryProof = await readDesktopV3OperatorRecoveryProof({
        orderNo: currentOrderNo,
        originalJobId: status.originalJobId,
        role,
      })
      if (recoveryProof) {
        roles[role] = {
          ...status,
          state: 'DEFINITELY_NOT_PRINTED',
          localProofEligible: false,
          recoveryProof,
        }
      }
    }
    return { ...availability, roles }
  }

  async function loadV3ReprintAvailability(currentOrderNo: string) {
    const availability = await (isDesktopPosDeviceRuntime()
      ? readDeviceV3ReprintAvailability(currentOrderNo)
      : readAccountV3ReprintAvailability(currentOrderNo))
    return hydrateDesktopRecoveryProofs(availability, currentOrderNo)
  }

  async function readCurrentV3ReprintAvailability() {
    if (!orderNo) return null
    const availability = await loadV3ReprintAvailability(orderNo)
    setV3Reprint(availability)
    return availability
  }

  useEffect(() => {
    if (!orderNo) {
      relayIntentRef.current = null
      setCloudRelayState('pending')
      setV3Reprint(null)
      setReprintChoice(null)
      setOperatorRecoveryRole(null)
      setReprintError(null)
      v3ReprintIntentRef.current = { FRONT: null, KITCHEN: null }
      return
    }

    if (relayIntentRef.current?.orderNo !== orderNo) {
      relayIntentRef.current = null
      v3ReprintIntentRef.current = { FRONT: null, KITCHEN: null }
    }
    let active = true
    setCloudRelayState('pending')
    setV3Reprint(null)
    setReprintChoice(null)
    setOperatorRecoveryRole(null)
    setReprintError(null)
    const deviceRuntime = isDesktopPosDeviceRuntime()
    const readEnableState = deviceRuntime
      ? readEshopTray02DeviceCloudEnableState
      : readEshopTray02CloudEnableState
    void Promise.all([readEnableState(), loadV3ReprintAvailability(orderNo)]).then(([state, availability]) => {
      if (!active) return
      setCloudRelayState(state)
      setV3Reprint(availability)
    })
    return () => { active = false }
  }, [orderNo])

  useEffect(() => {
    if (!orderNo) {
      setDetail(null)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    setDetail(null)
    let active = true
    const detailRequest = isDesktopPosDeviceRuntime()
      ? readDesktopPosDeviceOrderDetail(orderNo)
      : apiFetch(`/api/orders/${encodeURIComponent(orderNo)}`)
    detailRequest
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((data: OrderDetail) => {
        if (!active) return
        if (data.orderNo === orderNo) setDetail(data)
        else setError(t('order.loadFailed'))
      })
      .catch(() => { if (active) setError(t('order.loadFailed')) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [orderNo, reloadKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const guardedDetail = Boolean(orderNo && detail?.orderNo === orderNo && detail.orderSource !== 'CUSTOMER_H5')
  const ordinaryDeferred = guardedDetail && detail?.saleStatus === 'PENDING_PAYMENT' && !detail.paymentMethod
  const deferredOutcome = useCloudDeferredOutcomeLock(detail?.orderNo === orderNo ? detail.orderNo : orderNo ?? '', guardedDetail)

  if (!orderNo) return null

  const d = detail?.orderNo === orderNo ? detail : null
  const receipt = d?.diningSettlement ? { ...d, ...d.diningSettlement, saleStatus: 'COMPLETED' } : d
  const displayedSaleStatus = receipt?.saleStatus
  const isDeferred = d?.saleStatus === 'PENDING_PAYMENT' && !d?.paymentMethod
  const deferredBlocked = d?.orderNo !== orderNo || (ordinaryDeferred && deferredOutcome.uncertain)
  const isPending = d?.paymentStatus === 'PENDING' || isDeferred
  const isCancelled = d?.paymentStatus === 'CANCELLED' || displayedSaleStatus === 'CANCELLED'

  const payMethodLabel =
    d?.paymentMethod === 'KHQR' ? 'KHQR' :
    d?.paymentMethod === 'CASH' ? t('order.payMethodCash') :
    d?.diningSettlement && d.paymentMethod === 'MEMBER_BALANCE' ? t('records.memberBalanceSale') :
    t('order.noPayment')
  const payStatusLabel =
    d?.paymentStatus === 'PENDING'   ? t('order.payStatusPending') :
    d?.paymentStatus === 'PAID'      ? t('order.payStatusPaid') :
    d?.paymentStatus === 'CANCELLED' ? t('order.payStatusCancelled') :
    d?.paymentStatus === 'FAILED'    ? t('order.payStatusFailed') :
    d?.paymentStatus === 'EXPIRED'   ? t('order.payStatusExpired') :
    isDeferred                       ? t('order.payStatusPending') :
    d?.paymentStatus ?? ''
  const saleStatusLabel =
    displayedSaleStatus === 'COMPLETED'       ? t('order.saleStatusCompleted') :
    d?.saleStatus === 'PENDING_PAYMENT' ? t('order.saleStatusPending') :
    displayedSaleStatus === 'CANCELLED'       ? t('order.saleStatusCancelled') :
    displayedSaleStatus ?? ''

  // ── Share / Print labels ──────────────────────────────────────────────────

  const shareLabels: ShareLabels & { title: string; subtotal: string } = {
    title: d?.orderNo ?? '',
    orderNo: t('order.labelOrderNo'),
    time: t('order.labelCreatedAt'),
    operator: t('order.labelOperator'),
    products: t('order.labelProduct'),
    qty: t('order.qty'),
    unitPrice: t('sale.unitPrice'),
    subtotal: t('sale.subtotal'),
    total: t('order.labelTotal'),
    payMethod: t('order.labelPayMethod'),
    payStatus: t('order.labelPayStatus'),
    cash: t('order.payMethodCash'),
    khqr: 'KHQR',
    noPayment: t('order.noPayment'),
    completed: t('order.saleStatusCompleted'),
    pending: t('order.saleStatusPending'),
    cancelled: t('order.saleStatusCancelled'),
    paid: t('order.payStatusPaid'),
    unpaidHint: t('order.unpaidHint'),
  }

  // ── Handlers ──────────────────────────────────────────────────────────────

  async function reconcileDeferredOutcome() {
    if (!d || d.orderNo !== orderNo || !guardedDetail) return
    setCancelling(true)
    setCancelError(null)
    try {
      const state = await deferredOutcome.reconcile()
      if (state === 'PAID' || state === 'CANCELLED') {
        setCancelConfirm(false)
        setShowCheckout(false)
        setReloadKey((key) => key + 1)
      } else setCancelError(t('cloudDeferred.unknown'))
    } catch { setCancelError(t('cloudDeferred.unknown')) }
    finally { setCancelling(false) }
  }

  async function handleCancelOrder() {
    if (!d || d.orderNo !== orderNo) return
    if (ordinaryDeferred && !deferredOutcome.begin()) return
    setCancelling(true)
    setCancelError(null)
    try {
      const res = await apiFetch(`/api/orders/${encodeURIComponent(d.orderNo)}/cancel`, { method: 'POST' })
      if (res.ok) {
        if (ordinaryDeferred) deferredOutcome.resolved()
        setCancelConfirm(false)
        setReloadKey((k) => k + 1)
      } else {
        const body = await res.json().catch(() => ({}))
        if (ordinaryDeferred && body.mutationApplied !== false) {
          deferredOutcome.markUnknown()
          setCancelError(t('cloudDeferred.unknown'))
        } else {
          if (ordinaryDeferred) deferredOutcome.resolved()
          setCancelError(body.message ?? t('order.cancelFailed'))
        }
      }
    } catch {
      if (ordinaryDeferred) deferredOutcome.markUnknown()
      setCancelError(ordinaryDeferred ? t('cloudDeferred.unknown') : t('order.cancelFailed'))
    } finally {
      if (ordinaryDeferred) deferredOutcome.end()
      setCancelling(false)
    }
  }

  async function handleShare() {
    if (!d || !shareCardRef.current || shareStatus !== 'idle') return
    setShareStatus('generating')
    try {
      const html2canvas = (await import('html2canvas')).default
      const canvas = await html2canvas(shareCardRef.current, {
        scale: 2,
        useCORS: true,
        backgroundColor: '#fff',
        logging: false,
      })
      canvas.toBlob(async (blob) => {
        if (!blob) { setShareStatus('idle'); return }
        const file = new File([blob], `order-${d.orderNo}.png`, { type: 'image/png' })
        if (navigator.share && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ files: [file] }).catch(() => {})
        } else {
          const url = URL.createObjectURL(blob)
          const a = document.createElement('a')
          a.href = url
          a.download = `order-${d.orderNo}.png`
          document.body.appendChild(a)
          a.click()
          document.body.removeChild(a)
          URL.revokeObjectURL(url)
        }
        setShareStatus('idle')
      }, 'image/png')
    } catch {
      setShareStatus('idle')
    }
  }

  async function handlePrint() {
    if (d?.orderNo !== orderNo || (guardedDetail && deferredOutcome.blockedNow())) {
      setReprintError(t('cloudDeferred.unknown'))
      return
    }
    if (
      !d
      || shareStatus !== 'idle'
      || cloudRelayState === 'pending'
      || printInFlightRef.current
    ) return

    if (d.settlementMismatch) {
      setReprintError(t('records.settlementMismatch'))
      return
    }

    printInFlightRef.current = true
    setShareStatus('printing')
    const completePrintAction = () => {
      printInFlightRef.current = false
      setShareStatus('idle')
    }

    // A record detail can remain open while the authoritative printing mode
    // changes. Never use the availability snapshot captured when it opened to
    // decide whether the legacy browser path is permitted.
    const availability = await readCurrentV3ReprintAvailability()
    if (guardedDetail && deferredOutcome.blockedNow()) {
      setReprintError(t('cloudDeferred.unknown')); completePrintAction(); return
    }
    if (!availability?.legacyAllowed) {
      setReprintError('打印模式正在切换或状态不可确认，请稍后核对后重试。')
      completePrintAction()
      return
    }

    let html: string
    try {
      html = buildPrintHTML(receipt as ShareData, shareLabels)
    } catch (error) {
      console.warn('[es-tray-02] receipt document generation failed', error)
      if (cloudRelayState === 'enabled') window.alert(t('order.trayRelayFailed'))
      completePrintAction()
      return
    }

    if (cloudRelayState !== 'enabled') {
      if (guardedDetail && deferredOutcome.blockedNow()) {
        setReprintError(t('cloudDeferred.unknown')); completePrintAction(); return
      }
      void openExistingBrowserPrint(html, completePrintAction)
      return
    }

    try {
      if (guardedDetail && deferredOutcome.blockedNow()) { setReprintError(t('cloudDeferred.unknown')); return }
      const intent = getOrCreateEshopTray02PrintIntent(relayIntentRef.current, d.orderNo)
      relayIntentRef.current = intent
      if (!intent.commandStream) {
        intent.commandStream = await renderTicketHtmlToEscPosRaw(html)
      }
      const submitPrint = isDesktopPosDeviceRuntime()
        ? submitEshopTray02DeviceCloudPrint
        : submitEshopTray02CloudPrint
      if (guardedDetail && deferredOutcome.blockedNow()) { setReprintError(t('cloudDeferred.unknown')); return }
      await submitPrint({
        orderNo: d.orderNo,
        requestId: intent.requestId,
        commandStream: intent.commandStream,
      })
      if (relayIntentRef.current === intent) relayIntentRef.current = null
      window.alert(t('order.trayRelaySubmitted'))
    } catch (error) {
      // Retain the intent and exact command bytes. A retry therefore reuses
      // the same idempotency key even if the first response was lost.
      console.warn('[es-tray-02] relay submission failed', error)
      window.alert(t('order.trayRelayFailed'))
    } finally {
      completePrintAction()
    }
  }

  async function handleReprintAction() {
    if (d?.orderNo !== orderNo || (guardedDetail && deferredOutcome.blockedNow())) {
      setReprintError(t('cloudDeferred.unknown'))
      return
    }
    if (!d || shareStatus !== 'idle' || printInFlightRef.current) return
    setReprintError(null)
    const availability = await readCurrentV3ReprintAvailability()
    if (guardedDetail && deferredOutcome.blockedNow()) { setReprintError(t('cloudDeferred.unknown')); return }
    if (availability?.enabled) {
      setOperatorRecoveryRole(null)
      setReprintChoice(null)
      const frontSafe = Boolean(availability.roles?.FRONT && availability.roles.FRONT.state !== 'AMBIGUOUS')
      const kitchenSafe = Boolean(availability.roles?.KITCHEN && availability.roles.KITCHEN.state !== 'AMBIGUOUS')
      if (frontSafe) setReprintChoice('FRONT')
      else if (kitchenSafe) setReprintChoice('KITCHEN')
      else setReprintError('当前打印状态待确认，请先确认打印机是否已经出票。')
      return
    }
    if (availability?.legacyAllowed) {
      void handlePrint()
      return
    }
    setReprintError('打印模式正在切换或状态不可确认，请稍后核对后重试。')
  }

  async function handleV3Reprint() {
    if (d?.orderNo !== orderNo || (guardedDetail && deferredOutcome.blockedNow())) {
      setReprintError(t('cloudDeferred.unknown'))
      return
    }
    if (!d || !reprintChoice || printInFlightRef.current) return
    const roles = reprintChoice === 'BOTH' ? ['FRONT', 'KITCHEN'] as const : [reprintChoice]
    if (d.settlementMismatch && reprintChoice !== 'KITCHEN') {
      setReprintError(t('records.settlementMismatch'))
      return
    }

    printInFlightRef.current = true
    setShareStatus('printing')
    setReprintError(null)
    try {
      const availability = await readCurrentV3ReprintAvailability()
      if (guardedDetail && deferredOutcome.blockedNow()) { setReprintError(t('cloudDeferred.unknown')); return }
      if (!availability?.enabled || !availability.roles || roles.some((role) => availability.roles?.[role]?.state === 'AMBIGUOUS')) {
        throw new Error('V3_REPRINT_ROLE_NOT_RECOVERABLE')
      }
      if (operatorRecoveryRole && (
        roles.length !== 1
        || roles[0] !== operatorRecoveryRole
        || availability.roles[operatorRecoveryRole]?.state !== 'DEFINITELY_NOT_PRINTED'
      )) {
        setReprintChoice(null)
        setOperatorRecoveryRole(null)
        setReprintError('打印状态已更新，请重新核对后操作。')
        return
      }
      for (const role of roles) {
        if (guardedDetail && deferredOutcome.blockedNow()) { setReprintError(t('cloudDeferred.unknown')); return }
        const intent = getOrCreateV3ReprintIntent(v3ReprintIntentRef.current[role], d.orderNo, role)
        const recoveryProof = availability.roles[role]?.recoveryProof
        refreshV3ReprintRecoveryProof(intent, recoveryProof)
        v3ReprintIntentRef.current[role] = intent
      }
      for (const role of roles) {
        const intent = v3ReprintIntentRef.current[role]!
        // Seal personalized bytes only when they are usable before the first
        // submission. Otherwise the existing default renderer still owns the ticket.
        if (!intent.commandStream && role === 'FRONT' && guardedDetail &&
            receipt?.saleStatus === 'COMPLETED' && receipt.paymentStatus === 'PAID') {
          const appearance = frontReprintReceiptAppearance(receipt)
          if (appearance) {
            const brandedHtml = renderFrontReprintHtml({
              storeName: receipt.storeName,
              orderNo: receipt.orderNo,
              createdAt: receipt.createdAt,
              cashierName: receipt.operatorDisplayName,
              paymentMethod: receipt.paymentMethod ?? shareLabels.noPayment,
              totalAmount: Math.abs(receipt.totalAmount),
              items: receipt.items.map(item => ({
                name: item.productNameSnapshot,
                spec: item.specSnapshot,
                qty: Math.abs(item.quantity),
                price: item.unitPrice,
                lineAmount: Math.abs(item.lineAmount),
              })),
            }, lang, appearance, {
              tableName: receipt.diningSettlement ? receipt.tableName : null,
              status: `${saleStatusLabel} · ${payStatusLabel}`,
            })
            const brandedBytes = await renderTicketHtmlToEscPosRaw(brandedHtml).catch(() => null)
            if (brandedBytes?.byteLength && brandedBytes.byteLength <= ES_TRAY_MAX_COMMAND_BYTES) {
              intent.commandStream = brandedBytes
            }
          }
        }
        if (!intent.commandStream) {
          const html = role === 'FRONT'
            ? buildPrintHTML(receipt as ShareData, shareLabels)
            : getKitchenTicketHtmlForTest({
                storeName: d.storeName,
                orderNo: d.orderNo,
                createdAt: d.createdAt,
                items: d.items
                  .filter((item) => item.saleType === 'SALE')
                  .map((item) => ({
                    name: item.productNameSnapshot,
                    spec: item.specSnapshot,
                    qty: Math.abs(item.quantity),
                  })),
              }, lang)
          intent.commandStream = await renderTicketHtmlToEscPosRaw(html)
        }
        const submit = isDesktopPosDeviceRuntime() ? submitDeviceV3Reprint : submitAccountV3Reprint
        if (guardedDetail && deferredOutcome.blockedNow()) { setReprintError(t('cloudDeferred.unknown')); return }
        await submit({ intent })
        v3ReprintIntentRef.current[role] = null
      }
      await readCurrentV3ReprintAvailability()
      setReprintChoice(null)
      setOperatorRecoveryRole(null)
      window.alert('补打请求已安全接收')
    } catch (error) {
      console.warn('[v3-reprint] submission failed closed', error)
      const unresolvedRoles = roles.filter((role) => v3ReprintIntentRef.current[role] !== null)
      if (unresolvedRoles.length === 2) setReprintChoice('BOTH')
      else if (unresolvedRoles[0]) setReprintChoice(unresolvedRoles[0])
      setReprintError('补打请求尚未确认接收。请核对状态后，仅重试当前角色。')
    } finally {
      printInFlightRef.current = false
      setShareStatus('idle')
    }
  }

  const busy = shareStatus !== 'idle'
  const printDisabled = busy || cloudRelayState === 'pending' || v3Reprint === null ||
    (!v3Reprint.enabled && !v3Reprint.legacyAllowed) || (guardedDetail && deferredOutcome.uncertain)
  const bothReprintAllowed = Boolean(
    v3Reprint?.roles?.KITCHEN
    && v3Reprint.roles.FRONT.state === 'PRINTED'
    && v3Reprint.roles.KITCHEN.state === 'PRINTED',
  )
  const reprintRoleChoices = (['FRONT', ...(v3Reprint?.kitchenEnabled ? ['KITCHEN'] : []),
    ...(bothReprintAllowed ? ['BOTH'] : [])] as Array<'FRONT' | 'KITCHEN' | 'BOTH'>)
    .filter((role) => role === 'BOTH' || v3Reprint?.roles?.[role]?.state !== 'AMBIGUOUS')

  function operatorStatusLabel(status: V3OperatorRoleStatus) {
    if (status.state === 'PRINTED') return { icon: '↗', label: '已提交打印，出纸待确认', style: sh.printStatusOk }
    if (status.state === 'DEFINITELY_NOT_PRINTED') return { icon: '⚠', label: '未打印', style: sh.printStatusFailed }
    return { icon: '⚠', label: '状态待确认', style: sh.printStatusUnknown }
  }

  return (
    <div className={wideLayout ? 'management-order-detail' : undefined} style={sh.overlay} onClick={onClose}>
      {wideLayout && <style>{wideDetailStyles}</style>}
      <div className="management-order-detail-panel" style={sh.sheet} onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div style={sh.header}>
          <span style={sh.title}>{t('order.detailTitle')}</span>
          <button style={sh.closeBtn} onClick={onClose} aria-label={t('common.close')}>✕</button>
        </div>

        {/* Loading */}
        {loading && (
          <div style={sh.loadingWrap}>
            <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.4} }`}</style>
            {[18, 18, 18, 18, 80, 18].map((h, i) => (
              <div key={i} style={{ ...sh.skeleton, height: h, marginBottom: 10 }} />
            ))}
          </div>
        )}

        {/* Error */}
        {error && <div style={sh.errorText}>{error}</div>}

        {/* Detail body */}
        {d && (
          <div style={sh.body}>
            {/* Meta */}
            <div className="management-order-detail-meta" style={sh.metaGrid}>
              <InfoRow label={t('order.labelOrderNo')} value={d.orderNo} mono />
              <InfoRow label={t('order.labelStore')} value={d.storeName} />
              <InfoRow label={t('order.labelOperator')} value={d.operatorDisplayName} />
              <InfoRow label={t('order.labelCreatedAt')} value={fmtDateTime(d.createdAt)} />
              {showDiningInfo && d.tableName && <InfoRow label={t('records.tableName')} value={d.tableName} />}
            </div>

            {/* Items */}
            <div style={sh.section}>
              <div className="management-order-detail-compact-value" style={sh.sectionLabel}>{t('order.labelProduct')}</div>
              {wideLayout && <div className="management-order-detail-columns" aria-hidden="true">
                <span>{t('order.labelProduct')}</span>
                <span>{t('order.qty')}</span>
                <span>{t('sale.unitPrice')}</span>
                <span>{t('order.labelTotal')}</span>
              </div>}
              {(receipt?.items ?? d.items).map((item) => (
                <div key={item.id} className="management-order-detail-item" style={sh.itemRow}>
                  <div style={sh.itemName}>
                    {item.productNameSnapshot}
                    {item.specSnapshot && <span style={sh.itemSpec}> · {item.specSnapshot}</span>}
                  </div>
                  <div className="management-order-detail-numbers" style={sh.itemRight}>
                    <span className="management-order-detail-compact-value" style={sh.itemQty}>
                      {Math.abs(item.quantity)} × ${item.unitPrice.toFixed(2)}
                    </span>
                    {wideLayout && <>
                      <span className="management-order-detail-desktop-value">
                        <span className="management-order-detail-cell-label">{t('order.qty')} </span>
                        {Math.abs(item.quantity)}
                      </span>
                      <span className="management-order-detail-desktop-value">
                        <span className="management-order-detail-cell-label">{t('sale.unitPrice')} </span>
                        ${item.unitPrice.toFixed(2)}
                      </span>
                    </>}
                    <span className="management-order-detail-line-amount" style={sh.itemAmt}>
                      {wideLayout && <span className="management-order-detail-cell-label management-order-detail-desktop-value">{t('order.labelTotal')} </span>}
                      ${Math.abs(item.lineAmount).toFixed(2)}
                    </span>
                  </div>
                </div>
              ))}
              {/* 顾客 H5 订单 + 用券：展示「商品金额 / 已优惠 / 实收」三段 */}
              {d.orderSource === 'CUSTOMER_H5' && typeof d.discountAmount === 'number' && d.discountAmount > 0 ? (
                <>
                  <div style={sh.subRow}>
                    <span style={sh.subLabel}>{t('sale.subtotal')}</span>
                    <span style={sh.subAmt}>${(d.subtotal ?? d.totalAmount).toFixed(2)}</span>
                  </div>
                  <div style={sh.subRow}>
                    <span style={sh.subLabel}>🎟️ {d.couponName || t('order.coupon')}</span>
                    <span style={{ ...sh.subAmt, color: '#fa8c16' }}>-${d.discountAmount.toFixed(2)}</span>
                  </div>
                  <div style={sh.totalRow}>
                    <span style={sh.totalLabel}>{t('order.paidAmount')}</span>
                    <span style={sh.totalAmt}>${Math.abs(receipt?.totalAmount ?? d.totalAmount).toFixed(2)}</span>
                  </div>
                </>
              ) : (
                <div style={sh.totalRow}>
                  <span style={sh.totalLabel}>{t('order.labelTotal')}</span>
                  <span style={sh.totalAmt}>${Math.abs(receipt?.totalAmount ?? d.totalAmount).toFixed(2)}</span>
                </div>
              )}
            </div>

            {/* 配送/上门 */}
            {(d.deliveryAddress || d.customerPhone) && (
              <div style={sh.section}>
                <div style={sh.deliveryBanner}>🚚 {t('order.deliveryOrder')}</div>
                <div style={sh.sectionLabel}>{t('order.detail')}</div>
                {d.customerName    && <InfoRow label={t('order.contact')} value={d.customerName} />}
                {d.customerPhone   && <InfoRow label={t('order.phone')}   value={d.customerPhone} />}
                {d.deliveryAddress && (
                  <div style={sh.infoRowWrap}>
                    <span style={sh.infoLabel}>{t('order.address')}</span>
                    <span style={{ ...sh.infoValue, whiteSpace: 'pre-wrap' }}>{d.deliveryAddress}</span>
                  </div>
                )}
                {d.deliveryNote && (
                  <div style={sh.infoRowWrap}>
                    <span style={sh.infoLabel}>{t('order.remark')}</span>
                    <span style={{ ...sh.infoValue, whiteSpace: 'pre-wrap' }}>{d.deliveryNote}</span>
                  </div>
                )}
                {d.mapUrl && (
                  <div style={sh.infoRowWrap}>
                    <span style={sh.infoLabel}>{t('order.map')}</span>
                    <a href={d.mapUrl} target="_blank" rel="noreferrer" style={{ ...sh.infoValue, color: '#1677ff', textDecoration: 'underline' }}>
                      {t('order.viewMap')}
                    </a>
                  </div>
                )}
                {d.deliveryAddressPhotoUrl && (
                  <div style={{ marginTop: 6 }}>
                    <div style={{ ...sh.infoLabel, marginBottom: 4 }}>{t('order.addressPhoto')}</div>
                    <a href={d.deliveryAddressPhotoUrl} target="_blank" rel="noreferrer">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={d.deliveryAddressPhotoUrl} alt={t('order.addressPhotoAlt')}
                           style={{ width: '100%', maxHeight: 200, objectFit: 'cover', borderRadius: 8, border: '1px solid #ebebeb' }} />
                    </a>
                  </div>
                )}
              </div>
            )}

            {/* Payment */}
            <div style={sh.section}>
              <InfoRow label={t('order.labelPayMethod')} value={payMethodLabel} />
              <div style={sh.infoRowWrap}>
                <span style={sh.infoLabel}>{t('order.labelPayStatus')}</span>
                <span style={{
                  ...sh.statusBadge,
                  ...(isPending ? sh.statusPending : isCancelled ? sh.statusCancelled : sh.statusPaid),
                }}>
                  {payStatusLabel}
                </span>
              </div>
              {d.paidAt && (
                <InfoRow label={t('order.labelPaidAt')} value={fmtDateTime(d.paidAt)} />
              )}
              {typeof d.confirmedPaymentAmount === 'number' && (
                <InfoRow label={t('order.paidAmount')} value={`$${d.confirmedPaymentAmount.toFixed(2)}`} />
              )}
              {d.settlementMismatch && <div style={sh.errorText}>{t('records.settlementMismatch')}</div>}
            </div>

            {/* Sale status */}
            <div style={sh.section}>
              <div style={sh.infoRowWrap}>
                <span style={sh.infoLabel}>{t('order.labelSaleStatus')}</span>
                <span style={{
                  ...sh.statusBadge,
                  ...(displayedSaleStatus === 'CANCELLED' ? sh.statusCancelled :
                      d.saleStatus === 'PENDING_PAYMENT' ? sh.statusPending : sh.statusPaid),
                }}>
                  {saleStatusLabel}
                </span>
              </div>
            </div>

            {/* V3 operator-facing print status. Technical claim/ledger details stay hidden. */}
            {v3Reprint?.enabled && v3Reprint.roles && (
              <div style={sh.section}>
                <div style={sh.sectionLabel}>打印状态</div>
                {(['FRONT', 'KITCHEN'] as const).map((role) => {
                  const status = v3Reprint.roles?.[role]
                  if (!status) return null
                  const presentation = operatorStatusLabel(status)
                  return (
                    <div key={role} style={sh.printStatusRow}>
                      <div>
                        <div style={sh.printStatusRole}>{role === 'FRONT' ? '前台小票' : '厨房小票'}</div>
                        <div style={{ ...sh.printStatusValue, ...presentation.style }}>
                          {presentation.icon} {presentation.label}
                        </div>
                        {status.state === 'AMBIGUOUS' && (
                          <div style={sh.printStatusHint}>请先确认打印机是否已经出票</div>
                        )}
                      </div>
                      {status.state === 'DEFINITELY_NOT_PRINTED' && (
                        <button
                          type="button"
                          style={sh.roleReprintBtn}
                          disabled={printDisabled}
                          onClick={() => { if (guardedDetail && deferredOutcome.blockedNow()) return; setOperatorRecoveryRole(role); setReprintChoice(role); setReprintError(null) }}
                        >
                          {role === 'FRONT' ? '补打前台小票' : '补打厨房小票'}
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}

            {/* Checkout button — only for deferred unpaid orders */}
            {isDeferred && (
              <button style={sh.checkoutBtn} disabled={deferredBlocked} onClick={() => {
                if (d.orderNo !== orderNo || (ordinaryDeferred && deferredOutcome.blockedNow())) return
                setShowCheckout(true)
              }}>
                {t('sale.checkoutBtn')}
              </button>
            )}

            {/* Cancel order button — only for deferred unpaid orders */}
            {isDeferred && (
              <button style={sh.cancelOrderBtn} disabled={deferredBlocked} onClick={() => {
                if (d.orderNo !== orderNo || (ordinaryDeferred && deferredOutcome.blockedNow())) return
                setCancelError(null); setCancelConfirm(true)
              }}>
                {t('order.cancelOrder')}
              </button>
            )}

            {guardedDetail && deferredOutcome.uncertain && <div>
              <div role="alert" style={sh.confirmError}>{cancelError ?? t('cloudDeferred.unknown')}</div>
              <button type="button" disabled={cancelling} onClick={() => void reconcileDeferredOutcome()}>{t('cloudDeferred.reconcile')}</button>
            </div>}

            {/* Share / Print action row */}
            <div style={sh.actionRow}>
              <button style={{ ...sh.actionBtn, opacity: busy ? 0.6 : 1 }} disabled={busy} onClick={handleShare}>
                {shareStatus === 'generating' ? t('order.generating') : t('order.shareImage')}
              </button>
              <button
                style={{ ...sh.actionBtn, opacity: printDisabled ? 0.6 : 1 }}
                disabled={printDisabled}
                onClick={() => void handleReprintAction()}
              >
                {shareStatus === 'printing'
                  ? t('order.preparingPrint')
                  : v3Reprint?.enabled
                    ? '补打小票'
                    : v3Reprint?.legacyAllowed
                      ? t('order.print')
                      : '打印暂不可用'}
              </button>
            </div>
            {v3Reprint && !v3Reprint.enabled && !v3Reprint.legacyAllowed && (
              <div style={sh.confirmError}>打印模式正在切换或状态不可确认，请稍后核对后重试。</div>
            )}
            {v3Reprint?.enabled && reprintChoice && (
              <div style={sh.reprintPanel}>
                <div style={sh.confirmHint}>选择要补打的角色。每次确认都会创建新的、可审计的补打任务。</div>
                <div style={sh.reprintChoices}>
                  {(operatorRecoveryRole ? [operatorRecoveryRole] : reprintRoleChoices).map((role) => (
                    <button
                      key={role}
                      type="button"
                      style={{ ...sh.confirmBackBtn, ...(reprintChoice === role ? sh.reprintChoiceActive : {}) }}
                      disabled={busy}
                      onClick={() => { setReprintChoice(role); setReprintError(null) }}
                    >
                      {role === 'FRONT' ? '前台' : role === 'KITCHEN' ? '厨房' : '两者'}
                    </button>
                  ))}
                </div>
                {reprintError && <div style={sh.confirmError}>{reprintError}</div>}
                <div style={sh.confirmBtns}>
                  <button style={sh.confirmBackBtn} disabled={busy} onClick={() => { setReprintChoice(null); setOperatorRecoveryRole(null); setReprintError(null) }}>取消</button>
                  <button style={sh.confirmDoBtn} disabled={printDisabled} onClick={() => void handleV3Reprint()}>
                    {busy ? '提交中…' : '确认补打'}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Hidden share card — rendered off-screen for html2canvas capture */}
      {d && (
        <div style={{ position: 'fixed', left: '-9999px', top: 0, zIndex: -1, pointerEvents: 'none' }}>
          <OrderShareCard ref={shareCardRef} data={receipt as ShareData} labels={shareLabels} />
        </div>
      )}

      {/* Cancel confirmation dialog */}
      {cancelConfirm && (
        <div style={sh.confirmOverlay} onClick={() => { if (!cancelling) setCancelConfirm(false) }}>
          <div style={sh.confirmBox} onClick={(e) => e.stopPropagation()}>
            <div style={sh.confirmTitle}>{t('order.cancelConfirmTitle')}</div>
            <div style={sh.confirmHint}>{t('order.cancelConfirmHint')}</div>
            {cancelError && <div style={sh.confirmError}>{cancelError}</div>}
            <div style={sh.confirmBtns}>
              <button style={sh.confirmBackBtn} disabled={cancelling} onClick={() => setCancelConfirm(false)}>
                {t('order.cancelBack')}
              </button>
              <button style={{ ...sh.confirmDoBtn, opacity: cancelling ? 0.6 : 1 }} disabled={cancelling || deferredBlocked} onClick={handleCancelOrder}>
                {cancelling ? t('order.cancelling') : t('order.cancelConfirmBtn')}
              </button>
            </div>
          </div>
        </div>
      )}

      {showCheckout && d && (
        <CheckoutSheet
          orderNo={d.orderNo}
          totalAmount={d.totalAmount}
          onSuccess={() => { setShowCheckout(false); setReloadKey((k) => k + 1) }}
          onClose={() => { setShowCheckout(false); if (ordinaryDeferred) deferredOutcome.blockedNow() }}
        />
      )}
    </div>
  )
}

// ─── InfoRow ──────────────────────────────────────────────────────────────────

function InfoRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div style={sh.infoRowWrap}>
      <span style={sh.infoLabel}>{label}</span>
      <span style={{ ...sh.infoValue, ...(mono ? sh.infoMono : {}) }}>{value}</span>
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const wideDetailStyles = `
  .management-order-detail .management-order-detail-columns,
  .management-order-detail .management-order-detail-desktop-value { display: none; }
  .management-order-detail .management-order-detail-cell-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  @media (min-width: 900px) {
    .management-order-detail { align-items: center !important; }
    .management-order-detail .management-order-detail-panel {
      width: min(840px, calc(100% - 48px)) !important;
      max-width: none !important;
      max-height: min(88dvh, calc(100dvh - 32px)) !important;
      border-radius: 16px !important;
    }
    .management-order-detail .management-order-detail-meta {
      display: grid !important;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      column-gap: 24px !important;
    }
    .management-order-detail .management-order-detail-meta > * { min-width: 0; overflow-wrap: anywhere; }
    .management-order-detail .management-order-detail-item,
    .management-order-detail .management-order-detail-columns {
      display: grid !important;
      grid-template-columns: minmax(0, 1fr) 5.5rem 7rem 8rem;
      align-items: baseline !important;
      column-gap: 12px !important;
      overflow-wrap: anywhere;
    }
    .management-order-detail .management-order-detail-columns {
      background: #f8fafc;
      padding: 8px 0;
      font-size: 12px;
      font-weight: 700;
      color: var(--muted, #64748b);
    }
    .management-order-detail .management-order-detail-columns > :nth-child(n+2),
    .management-order-detail .management-order-detail-item > :nth-child(n+2),
    .management-order-detail .management-order-detail-line-amount {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    .management-order-detail .management-order-detail-compact-value { display: none; }
    .management-order-detail .management-order-detail-desktop-value { display: inline; }
    .management-order-detail .management-order-detail-numbers { display: contents !important; }
  }
`

const sh: Record<string, React.CSSProperties> = {
  overlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
    zIndex: 600, display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
  },
  sheet: {
    width: '100%', maxWidth: 480, background: '#fff',
    borderRadius: '16px 16px 0 0', maxHeight: '85vh',
    display: 'flex', flexDirection: 'column',
    boxShadow: '0 -4px 24px rgba(0,0,0,0.15)',
  },
  header: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    padding: '16px 16px 12px', borderBottom: '1px solid #f0f0f0', flexShrink: 0,
  },
  title: { fontSize: 16, fontWeight: 700, color: '#1a1a1a' },
  closeBtn: {
    background: 'none', border: 'none', fontSize: 18,
    color: '#8c8c8c', cursor: 'pointer', padding: '0 4px',
  },
  loadingWrap: { padding: '16px 16px 0' },
  skeleton: {
    background: '#e8e8e8', borderRadius: 6,
    animation: 'pulse 1.2s ease-in-out infinite',
  },
  errorText: { padding: 16, color: '#ff4d4f', fontSize: 14, textAlign: 'center' },
  body: { padding: '12px 16px 32px', overflowY: 'auto', flex: 1 },
  metaGrid: { display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 4 },
  section: {
    borderTop: '1px solid #f0f0f0', paddingTop: 12,
    marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8,
  },
  sectionLabel: {
    fontSize: 11, fontWeight: 600, color: '#8c8c8c',
    textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2,
  },
  itemRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  itemName: { fontSize: 14, color: '#1a1a1a', flex: 1 },
  itemSpec: { color: '#8c8c8c', fontWeight: 400 },
  itemRight: { display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 2, flexShrink: 0 },
  itemQty: { fontSize: 12, color: '#8c8c8c' },
  itemAmt: { fontSize: 14, fontWeight: 600, color: '#1a1a1a' },
  totalRow: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    borderTop: '1px dashed #e8e8e8', paddingTop: 8, marginTop: 4,
  },
  subRow: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center',
    paddingTop: 4,
  },
  subLabel: { fontSize: 13, color: '#595959' },
  subAmt:   { fontSize: 14, fontWeight: 600, color: '#1a1a1a' },
  totalLabel: { fontSize: 14, fontWeight: 600, color: '#1a1a1a' },
  totalAmt: { fontSize: 20, fontWeight: 700, color: '#1677ff' },
  deliveryBanner: {
    fontSize: 13, fontWeight: 700, color: '#1677ff',
    background: '#e6f4ff', border: '1px solid #91caff',
    borderRadius: 8, padding: '6px 10px', marginBottom: 8,
  },
  infoRowWrap: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  infoLabel: { fontSize: 13, color: '#8c8c8c', flexShrink: 0 },
  infoValue: { fontSize: 13, color: '#1a1a1a', textAlign: 'right' },
  infoMono: { fontFamily: 'monospace', fontSize: 12, color: '#595959' },
  statusBadge: { fontSize: 12, fontWeight: 600, padding: '2px 10px', borderRadius: 20 },
  statusPaid: { background: '#f6ffed', color: '#52c41a', border: '1px solid #b7eb8f' },
  statusPending: { background: '#fff7e6', color: '#fa8c16', border: '1px solid #ffd591' },
  statusCancelled: { background: '#f5f5f5', color: '#8c8c8c', border: '1px solid #d9d9d9' },
  checkoutBtn: {
    display: 'block', width: '100%', height: 48, marginTop: 16,
    background: '#fa8c16', color: '#fff', border: 'none',
    borderRadius: 10, fontSize: 16, fontWeight: 700, cursor: 'pointer',
  },
  actionRow: {
    display: 'flex', gap: 10, marginTop: 12,
  },
  actionBtn: {
    flex: 1, height: 42,
    background: 'transparent', color: '#595959',
    border: '1.5px solid #d9d9d9', borderRadius: 10,
    fontSize: 14, fontWeight: 600, cursor: 'pointer',
  },
  reprintPanel: {
    marginTop: 10, padding: 12, borderRadius: 10,
    border: '1px solid #d9d9d9', background: '#fafafa',
  },
  reprintChoices: { display: 'flex', gap: 8, marginBottom: 12 },
  reprintChoiceActive: { background: '#1677ff', color: '#fff' },
  printStatusRow: {
    display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12,
    padding: '8px 0', borderBottom: '1px solid #f5f5f5',
  },
  printStatusRole: { fontSize: 13, fontWeight: 600, color: '#1a1a1a', marginBottom: 3 },
  printStatusValue: { fontSize: 13, fontWeight: 700 },
  printStatusOk: { color: '#389e0d' },
  printStatusFailed: { color: '#d4380d' },
  printStatusUnknown: { color: '#d48806' },
  printStatusHint: { marginTop: 3, fontSize: 12, color: '#8c8c8c' },
  roleReprintBtn: {
    flexShrink: 0, minHeight: 36, padding: '0 12px', background: '#fff2f0', color: '#cf1322',
    border: '1px solid #ffa39e', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer',
  },
  cancelOrderBtn: {
    display: 'block', width: '100%', height: 42, marginTop: 8,
    background: 'transparent', color: '#ff4d4f',
    border: '1.5px solid #ffccc7', borderRadius: 10,
    fontSize: 14, fontWeight: 600, cursor: 'pointer',
  },
  confirmOverlay: {
    position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
    zIndex: 800, display: 'flex', alignItems: 'center', justifyContent: 'center',
    padding: '0 24px',
  },
  confirmBox: {
    width: '100%', maxWidth: 340, background: '#fff',
    borderRadius: 16, padding: '24px 20px 20px',
    boxShadow: '0 8px 32px rgba(0,0,0,0.18)',
  },
  confirmTitle: {
    fontSize: 16, fontWeight: 700, color: '#1a1a1a',
    textAlign: 'center', marginBottom: 8,
  },
  confirmHint: {
    fontSize: 13, color: '#8c8c8c', textAlign: 'center', marginBottom: 16,
  },
  confirmError: {
    fontSize: 12, color: '#ff4d4f', textAlign: 'center',
    background: '#fff2f0', border: '1px solid #ffccc7',
    borderRadius: 6, padding: '6px 10px', marginBottom: 12,
  },
  confirmBtns: {
    display: 'flex', gap: 10,
  },
  confirmBackBtn: {
    flex: 1, height: 44,
    background: '#f5f5f5', color: '#595959',
    border: 'none', borderRadius: 10,
    fontSize: 15, fontWeight: 600, cursor: 'pointer',
  },
  confirmDoBtn: {
    flex: 1, height: 44,
    background: '#ff4d4f', color: '#fff',
    border: 'none', borderRadius: 10,
    fontSize: 15, fontWeight: 700, cursor: 'pointer',
  },
}
