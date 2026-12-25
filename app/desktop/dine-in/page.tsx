'use client'

/**
 * /desktop/dine-in — ES-DINE-IN-01 M1.
 *
 * Three views inside the Desktop employee window: table overview, product
 * selection for one batch, and the whole-table bill. The server is the only
 * authority: this page never decides that something was ordered, paid or printed.
 *
 * Two rules shape the code below.
 *  1. One user intent = one request key. A retry after a lost response reuses the
 *     key; only a new intent gets a new one.
 *  2. One kitchen notice identity = one call to the print bridge. `submitNotice`
 *     is the only place that calls it for kitchen notices, and it can only run
 *     after the server handed this page the content (which it does once).
 */
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale } from '@/app/components/LangProvider'
import { renderDesktopReceiptHtml, type DesktopReceiptData } from '@/app/components/DesktopReceipt'
import { formatMoney, isKhqrSupportedCurrency } from '@/lib/currency'
import { posDeviceHeaders } from '@/lib/desktop-pos-client'
import { renderTicketHtmlToEscPosRaw } from '@/lib/qzHtmlBitmapRenderer'
import type {
  BatchResult,
  ClaimNoticeResult,
  DiningBatchView,
  DiningLineView,
  DiningMealView,
  DiningRecoverableMeal,
  DiningRecoverablePage,
  DiningTableView,
  EndMealResult,
  OpenMealResult,
  SettleResult,
  TransferMealResult,
} from '@/lib/dine-in/commands'
import { diningErrorText, diningPreBillText, diningSettlementText, diningText, fill, noticeStatusText, type DiningLang } from '@/lib/dine-in/i18n'
import { bridgeResultToReportOutcome, type DiningNoticeReportOutcome } from '@/lib/dine-in/kitchen-notice'
import { bytesToBase64, renderDiningKitchenNoticeHtml } from '@/lib/dine-in/ticket-renderer'
import DiningMealBill from './components/DiningMealBill'
import { renderDiningTicketBundle } from '@/lib/dine-in/ticket-bundle'
import { canClearMenuDraft, menuDraftKey, readMenuDraft, type MenuPrintDraft } from '@/lib/dine-in/menu-print-draft'
import DiningProductPicker, { type DiningCategory, type DiningProduct, type DiningCartLine } from './components/DiningProductPicker'
import { TabletNoticeContext } from '../tablet/TabletNoticeContext'
import TabletPendingPanel, { type TabletActivity } from '../tablet/TabletPendingPanel'
import TabletDeviceManager from '../tablet/TabletDeviceManager'
import { staffRequest } from '../tablet/staff-ledger'
import DiningTableOverview, { type TableDraft } from './components/DiningTableOverview'
import DiningTransferDialog from './components/DiningTransferDialog'
import { transferErrorText, transferText } from '@/lib/dine-in/transfer-i18n'
import { DiningReadRequests } from './readRequests'
import { quoteBill, type BillOffer } from '@/lib/dine-in/settlement-math'
import { readPreBillReference, readPreBillStatus, type PreBillStatus } from '@/lib/dine-in/pre-bill'
import { subscribeCashierCatalog } from '@/lib/cashier-catalog'

type Gate = {
  eligible: boolean
  reasons: string[]
  recoveryAvailable: boolean
  hasActiveMeals: boolean | null
  role: 'OWNER' | 'STAFF'
  operatorSource: 'ACCOUNT' | 'DEVICE' | 'STORE_CODE'
  store: { code: string; name: string; currencyCode: string; printKitchenTicket: boolean }
}

type ApiResult<T> =
  | { kind: 'ok'; data: T }
  /** The server answered and said no. Nothing was written for this request. */
  | { kind: 'refused'; code: string; details?: unknown }
  /** No usable answer. The request may or may not have been applied. */
  | { kind: 'unknown' }

type View = { kind: 'tables' } | { kind: 'bill' | 'menu'; mealId: string; readOnlyHistory?: true }
type Catalog = { products: DiningProduct[]; categories: DiningCategory[] }
type ReadScope = { code: string; headers: string; generation: number; active: boolean }
type Phase = 'idle' | 'submitting' | 'unknown'
type PayDialog = { kind: 'pay'; method: 'CASH' | 'KHQR'; amount: string; version: number; key: string;
  handle?: string; holderProof?: string; phase: Phase | 'unknownOffline' | 'resend' | 'recovered'; editor?: BillOffer; receivedAt?: string }
type Dialog =
  | { kind: 'open'; table: DiningTableView; guestCount: string; note: string; key: string; phase: Phase }
  | { kind: 'void'; line: DiningLineView; quantity?: string; version?: number; reason: string; needConfirm: boolean; kitchenConfirmed: boolean; key: string; phase: Phase }
  | { kind: 'renotify'; batch: DiningBatchView; line?: DiningLineView; reason: string; segment?: boolean; accepted: boolean; key: string; phase: Phase }
  | { kind: 'menuCheck'; phase: Phase }
  | PayDialog
  | { kind: 'end'; action: 'clear' | 'voidMeal'; key: string; phase: Phase }
  | { kind: 'transfer'; targetId: string | null; kitchenAcknowledged: boolean; version: number; key: string; phase: Phase }
  | { kind: 'resolveVoid'; entry: DiningRecoverableMeal; seq: number; phase: Phase }
  | { kind: 'findHistory'; billNo: string; phase: Phase }
  | { kind: 'discard' }

function preBillStorageKey(storeCode: string, mealId: string) {
  return `eshop:dining:pre-bill:${storeCode}:${mealId}`
}

function checkoutStorageKey(storeCode: string, mealId: string) {
  return `eshop:dining:checkout:${storeCode}:${mealId}`
}

async function proofForCheckoutHandle(handle: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(handle)))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

type PrintBridge = {
  submit: (intent: { orderNo: string; printJobId: string; role: 'FRONT' | 'KITCHEN'; rendererVersion: 'network-1'; expiresAt: string; payloadBase64: string }) => Promise<unknown>
}
type MenuHistory = { truncated: boolean; entries: { requestId: string | null; at: string; status: 'SENT' | 'NOT_SENT' | 'UNKNOWN'; mealVersion: number | null; segment: { index: number; total: number; saleRecordId: string } | null }[] }

function printBridge(): PrintBridge | null {
  if (typeof window === 'undefined') return null
  const host = window as unknown as { eshopDesktopRuntime?: { isDesktop?: boolean }; eshopV3Printing?: PrintBridge }
  return host.eshopDesktopRuntime?.isDesktop && host.eshopV3Printing ? host.eshopV3Printing : null
}

function newKey(): string {
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 12)}`
  return `di-${id}`
}

async function api<T>(storeCode: string, path: string, body?: unknown, query = '', signal?: AbortSignal): Promise<ApiResult<T>> {
  try {
    const response = await fetch(`/api/dine-in/${path}?storeCode=${encodeURIComponent(storeCode)}${query}`, {
      method: body === undefined ? 'GET' : 'POST',
      cache: 'no-store',
      signal,
      headers: { ...posDeviceHeaders(storeCode), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const data = await response.json().catch(() => null) as { error?: string; details?: unknown } | null
    if (response.ok && data) return { kind: 'ok', data: data as T }
    if (response.status >= 500 || !data || typeof data.error !== 'string') return { kind: 'unknown' }
    return { kind: 'refused', code: data.error, details: data.details }
  } catch {
    return { kind: 'unknown' }
  }
}

const s: Record<string, CSSProperties> = {
  root: { minHeight: '100dvh', background: '#f1f5f9', color: '#0f172a', fontFamily: 'system-ui,-apple-system,"Noto Sans Khmer","Microsoft YaHei",sans-serif', display: 'flex', flexDirection: 'column' },
  top: { display: 'flex', alignItems: 'center', gap: 12, padding: '10px 18px', background: '#0f172a', color: '#fff', flexWrap: 'wrap' },
  topTitle: { fontSize: 18, fontWeight: 900 },
  topStore: { fontSize: 12, color: '#94a3b8' },
  spacer: { flex: 1 },
  topBtn: { minHeight: 36, padding: '0 14px', borderRadius: 9, border: '1px solid rgba(255,255,255,.18)', background: 'rgba(255,255,255,.08)', color: '#e5e7eb', fontSize: 13, fontWeight: 700, cursor: 'pointer' },
  main: { flex: 1, padding: 18, maxWidth: 1400, width: '100%', margin: '0 auto', boxSizing: 'border-box' },
  banner: { borderRadius: 12, padding: '10px 14px', marginBottom: 12, fontSize: 14, fontWeight: 700, lineHeight: 1.5, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
  info: { background: '#e0f2fe', color: '#075985' },
  warn: { background: '#fef3c7', color: '#92400e' },
  error: { background: '#fee2e2', color: '#991b1b' },
  bannerBtn: { minHeight: 34, padding: '0 12px', borderRadius: 8, border: '1px solid currentColor', background: 'transparent', color: 'inherit', fontSize: 13, fontWeight: 800, cursor: 'pointer' },
  center: { padding: 48, textAlign: 'center', color: '#475569', fontSize: 15 },
  overlay: { position: 'fixed', inset: 0, background: 'rgba(15,23,42,.55)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 50 },
  dialog: { width: 'min(460px, 100%)', background: '#fff', borderRadius: 18, padding: 20, display: 'flex', flexDirection: 'column', gap: 12, maxHeight: '92dvh', overflowY: 'auto' },
  dTitle: { fontSize: 19, fontWeight: 900 },
  dText: { fontSize: 14, color: '#334155', lineHeight: 1.55 },
  dWarn: { fontSize: 14, color: '#92400e', background: '#fef3c7', borderRadius: 10, padding: 10, lineHeight: 1.55, fontWeight: 700 },
  label: { fontSize: 13, fontWeight: 800, color: '#334155' },
  input: { minHeight: 44, borderRadius: 10, border: '1px solid #cbd5e1', padding: '0 12px', fontSize: 16, fontFamily: 'inherit', width: '100%', boxSizing: 'border-box' },
  check: { display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14, fontWeight: 700, lineHeight: 1.45 },
  actions: { display: 'flex', gap: 10, marginTop: 4 },
  primary: { flex: 1, minHeight: 52, borderRadius: 12, border: 'none', background: '#2563eb', color: '#fff', fontSize: 16, fontWeight: 900, cursor: 'pointer' },
  green: { background: '#16a34a' },
  red: { background: '#dc2626' },
  ghost: { minHeight: 52, padding: '0 18px', borderRadius: 12, border: '1px solid #cbd5e1', background: '#fff', color: '#0f172a', fontSize: 15, fontWeight: 800, cursor: 'pointer' },
  seg: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 },
  segBtn: { minHeight: 52, borderRadius: 12, border: '2px solid #cbd5e1', background: '#fff', color: '#0f172a', fontSize: 16, fontWeight: 900, cursor: 'pointer' },
  segOn: { borderColor: '#2563eb', background: '#eff6ff', color: '#1d4ed8' },
  bigAmount: { fontSize: 38, fontWeight: 900, textAlign: 'center', lineHeight: 1.1 },
  steps: { display: 'flex', alignItems: 'center', gap: 10 },
  step: { width: 52, height: 52, borderRadius: 12, border: '1px solid #cbd5e1', background: '#f8fafc', fontSize: 22, fontWeight: 900, cursor: 'pointer', color: '#0f172a' },
}

export default function DineInPage() {
  const router = useRouter()
  const tabletNotice = useContext(TabletNoticeContext)
  const noticeStore = tabletNotice?.storeCode
  const linkedTabletMeal = useRef<string | null>(null)
  const { lang: localeLang } = useLocale()
  const lang = localeLang as DiningLang
  const t = diningText(lang)
  const tt = transferText(lang)

  const [storeCode, setStoreCode] = useState<string | null>(null)
  const [online, setOnline] = useState(true)
  const [hasBridge, setHasBridge] = useState(true)
  const [gate, setGate] = useState<Gate | null>(null)
  const [gateProblem, setGateProblem] = useState<string | null>(null)
  const [tables, setTables] = useState<DiningTableView[] | null>(null)
  const [recoverable, setRecoverable] = useState<{ items: DiningRecoverableMeal[]; hasMore: boolean }>({ items: [], hasMore: false })
  const [view, setView] = useState<View>({ kind: 'tables' })
  const [meal, setMeal] = useState<DiningMealView | null>(null)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [cart, setCart] = useState<DiningCartLine[]>([])
  const [orderPhase, setOrderPhase] = useState<Phase>('idle')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const menuPrintDraft = useRef<MenuPrintDraft | null>(null)
  const menuSubmitLock = useRef(false)
  const preBillLock = useRef(false)
  const [preBillFeedback, setPreBillFeedback] = useState<{ key: string; status: PreBillStatus | 'BUSY'; check: boolean } | null>(null)
  const menuSegmentMeal = useRef<string | null>(null)
  const [menuSegmented, setMenuSegmented] = useState(false)
  const [menuLineId, setMenuLineId] = useState('')
  const [menuHistory, setMenuHistory] = useState<MenuHistory | null>(null)
  const [notice, setNotice] = useState<{ tone: 'info' | 'warn' | 'error'; text: string } | null>(null)
  const [tableBusy, setTableBusy] = useState(false)
  const [submittingNotices, setSubmittingNotices] = useState<ReadonlySet<string>>(new Set())
  const [receipt, setReceipt] = useState<{ mealId: string; text: string } | null>(null)
  const [tabletOpen, setTabletOpen] = useState(false)
  const [tabletAutoSelect, setTabletAutoSelect] = useState(false)
  const tabletFirstSeen = useRef<string | null>(null)
  const [tabletActivity, setTabletActivity] = useState<TabletActivity>({ count: 0, hasUnresolved: false, configured: false, enabled: false })
  const updateTabletActivity = useCallback((next: TabletActivity) => {
    setTabletActivity(current => current.count === next.count && current.hasUnresolved === next.hasUnresolved &&
      current.configured === next.configured && current.enabled === next.enabled && current.pendingRevision === next.pendingRevision ? current : next)
  }, [])
  const [tabletRecovery, setTabletRecovery] = useState(false)
  const [tabletOperations, setTabletOperations] = useState(false)
  const [tabletActionBusy, setTabletActionBusy] = useState(false)
  const [receiptBusy, setReceiptBusy] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  /** Request key of the batch being built; kept until that batch is known to be stored or is given up. */
  const cartKey = useRef<string | null>(null)
  const viewRef = useRef<View>(view)
  viewRef.current = view
  const mealRef = useRef(meal)
  mealRef.current = meal
  /** Bumped by every authoritative update so that slower, older reads are dropped. */
  const mealEpoch = useRef(0)
  const tablesEpoch = useRef(0)
  const storeCodeRef = useRef(storeCode)
  storeCodeRef.current = storeCode
  const mounted = useRef(true)
  const readScope = useRef<ReadScope | null>(null)
  const gateEpoch = useRef(0)
  const gateIdentity = useRef<string | null>(null)
  const readRequests = useRef(new DiningReadRequests())
  /** How many pages of the recovery list the person has asked to see. Every refresh reads that many, from the top. */
  const recoverPages = useRef(1)
  const shownRecoverable = useRef(0)
  /** One table refresh at a time; a request made meanwhile runs once the current one is done. */
  const tablesBusy = useRef<'idle' | 'busy' | 'again'>('idle')
  const noticeLocks = useRef(new Set<string>())
  const tabletDialog = useRef<HTMLElement>(null)
  const [tabletPageVisible, setTabletPageVisible] = useState(true)
  useEffect(() => {
    const update = () => setTabletPageVisible(!document.hidden)
    update()
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  const currencyCode = gate?.store.currencyCode ?? 'USD'
  const isOwner = gate?.role === 'OWNER'
  const canResolveVoid = gate?.operatorSource === 'ACCOUNT' && gate.role === 'STAFF'
  const canNew = Boolean(gate?.eligible) && online
  const tabletStore = storeCode && gate?.store.code === storeCode && gate.recoveryAvailable &&
    gate.operatorSource !== 'STORE_CODE' && gate.store.currencyCode === 'USD' &&
    Array.isArray(gate.reasons) && !gate.reasons.includes('BUSINESS_TYPE_NOT_FOOD') ? storeCode : null
  const tabletLabel = lang === 'en' ? 'Tablet orders' : lang === 'km' ? 'ការកុម្ម៉ង់តាមថេប្លេត' : '平板待确认'
  const tabletIdleEnabled = online && tabletActivity.enabled
  const canShowTabletWork = tabletActivity.count > 0 || tabletActivity.hasUnresolved || tabletIdleEnabled || tabletRecovery
  const tabletWorkOpen = tabletOpen && (canShowTabletWork || tabletActionBusy || submittingNotices.size > 0)
  useEffect(() => {
    if (tabletNotice || !tabletStore || !tabletActivity.enabled) return
    const first = tabletActivity.pendingRevision ?? null
    if (!first) { tabletFirstSeen.current = null; return }
    if (tabletFirstSeen.current === first || !tabletPageVisible || tabletOpen || dialog || cart.length || orderPhase !== 'idle' ||
        receiptBusy || tableBusy || submittingNotices.size || view.kind === 'menu') return
    tabletFirstSeen.current = first
    setTabletAutoSelect(true)
    setTabletOpen(true)
  }, [tabletNotice, tabletStore, tabletActivity.enabled, tabletActivity.pendingRevision, tabletOpen, dialog, cart.length, orderPhase,
      receiptBusy, tableBusy, submittingNotices.size, view.kind, tabletPageVisible])
  useEffect(() => {
    if (!tabletStore || !tabletWorkOpen || !tabletDialog.current) return
    const previousFocus = document.activeElement
    tabletDialog.current.focus()
    return () => {
      if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus()
    }
  }, [tabletStore, tabletWorkOpen])
  useEffect(() => {
    setTabletRecovery(false)
    if (!tabletStore) {
      setTabletOperations(false)
      setTabletActionBusy(false)
      setTabletActivity({ count: 0, hasUnresolved: false, configured: false, enabled: false })
      return
    }

    if (!tabletActivity.configured || tabletActivity.enabled) return
    const controller = new AbortController()
    let reading = false
    async function readTabletAvailability() {
      if (!tabletStore || reading || controller.signal.aborted) return
      reading = true
      try {
        const reply = await staffRequest<{ devices: { sessionState: string; recoverableSessions?: unknown[] }[] }>(
          tabletStore, 'devices', undefined, undefined, 'GET', controller.signal,
        )
        if (!controller.signal.aborted && reply.outcome === 'OK') {
          setTabletRecovery(reply.data.devices.some(device =>
            device.sessionState === 'IN_USE' || (device.recoverableSessions?.length ?? 0) > 0,
          ))
        }
      } catch {
        // Keep last verified recovery visibility during a transport fault.
      } finally {
        reading = false
      }
    }
    void readTabletAvailability()
    const focus = () => { void readTabletAvailability() }
    window.addEventListener('focus', focus)
    return () => { controller.abort(); window.removeEventListener('focus', focus) }
  }, [tabletStore, tabletActivity.configured, tabletActivity.enabled, gate?.operatorSource])

  const st = diningSettlementText(lang)
  const checkoutSubmitting = useRef(false)
  const say = useCallback((tone: 'info' | 'warn' | 'error', text: string) => setNotice({ tone, text }), [])
  const sayRefusal = useCallback((code: string) => setNotice({ tone: 'error', text: diningErrorText(lang, code) }), [lang])

  // ── Boot ──────────────────────────────────────────────────────────────────
  useEffect(() => {
    mounted.current = true
    const query = new URLSearchParams(window.location.search)
    setStoreCode(noticeStore ?? query.get('storeCode')?.trim() ?? '')
    setTabletOpen(!!noticeStore || query.get('tablet') === 'pending')
    const linkedMeal = query.get('tabletMeal')
    linkedTabletMeal.current = !noticeStore && linkedMeal && /^[a-z0-9-]{1,100}$/i.test(linkedMeal) ? linkedMeal : null
    setTabletAutoSelect(!!noticeStore)
    setHasBridge(printBridge() !== null)
    const update = () => {
      setOnline(navigator.onLine)
      if (!navigator.onLine) setDialog(state => state?.kind === 'pay' && state.handle && state.phase === 'idle'
        ? { ...state, phase: 'unknownOffline' } : state)
    }
    update()
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    const clock = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => {
      mounted.current = false
      if (readScope.current) readScope.current.active = false
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      window.clearInterval(clock)
    }
  }, [noticeStore])

  const isCurrentScope = useCallback((scope: ReadScope) => mounted.current && scope.active &&
    readScope.current === scope && storeCodeRef.current === scope.code &&
    JSON.stringify(posDeviceHeaders(scope.code)) === scope.headers, [])

  const resetReadScope = useCallback((code: string) => {
    if (readScope.current) readScope.current.active = false
    const scope: ReadScope = { code, headers: JSON.stringify(posDeviceHeaders(code)), generation: (readScope.current?.generation ?? 0) + 1, active: true }
    readScope.current = scope
    mealEpoch.current += 1
    tablesEpoch.current += 1
    recoverPages.current = 1
    shownRecoverable.current = 0
    gateIdentity.current = null
    setGate(null)
    setTables(null)
    setRecoverable({ items: [], hasMore: false })
    setMeal(null)
    mealRef.current = null
    setCatalog(null)
    return scope
  }, [])

  const loadGate = useCallback(async (code: string) => {
    if (!mounted.current || code !== storeCodeRef.current) return null
    let scope = readScope.current
    if (!scope || !isCurrentScope(scope)) scope = resetReadScope(code)
    const epoch = ++gateEpoch.current
    const result = await api<Gate>(code, 'eligibility')
    if (!isCurrentScope(scope) || epoch !== gateEpoch.current) return null
    if (result.kind === 'ok') {
      const identity = JSON.stringify([result.data.store.code, result.data.role, result.data.operatorSource])
      if (gateIdentity.current !== null && gateIdentity.current !== identity) {
        scope = resetReadScope(code)
        void refreshTablesRef.current?.(code)
      }
      gateIdentity.current = identity
      setGate(result.data)
      setGateProblem(null)
      return result.data
    }
    // A failed authorization check must also invalidate reads started alongside it.
    resetReadScope(code)
    setGateProblem(result.kind === 'refused' ? result.code : 'NETWORK')
    return null
  }, [isCurrentScope, resetReadScope])

  const refreshTables = useCallback(async (code: string, morePages = 0) => {
    const scope = readScope.current
    if (!scope || scope.code !== code || !isCurrentScope(scope)) { void loadGate(code); return }
    // A long list takes several requests; refreshes must not pile up or cancel one another.
    if (tablesBusy.current !== 'idle') { if (morePages === 0) tablesBusy.current = 'again'; return }
    tablesBusy.current = 'busy'
    try {
      const epoch = ++tablesEpoch.current
      const wanted = recoverPages.current + morePages
      const result = await api<{ tables: DiningTableView[]; recoverable: DiningRecoverablePage | null }>(code, 'tables')
      if (!isCurrentScope(scope) || epoch !== tablesEpoch.current) return
      if (result.kind === 'refused' && (result.code === 'POS_DEVICE_UNAUTHORIZED' || result.code === 'STORE_NOT_ACTIVE')) {
        resetReadScope(code)
        setGateProblem(result.code)
      }
      if (result.kind !== 'ok') return
      setTables(result.data.tables)
      // A null recovery list means the server could not read it this time: keep what is shown.
      let page = result.data.recoverable
      if (!page) return
      const items = [...page.items]
      let read = 1
      let complete = true
      while (read < wanted && page.hasMore && page.nextCursor) {
        const next: ApiResult<{ recoverable: DiningRecoverablePage }> = await api(code, 'tables', undefined, `&recoverCursor=${encodeURIComponent(page.nextCursor)}`)
        if (!isCurrentScope(scope) || epoch !== tablesEpoch.current) return
        if (next.kind !== 'ok') { complete = false; break }
        page = next.data.recoverable
        items.push(...page.items)
        read += 1
      }
      // A following page that could not be read: what is on screen stays rather than shrinking, and the rest is still offered.
      if (!complete && shownRecoverable.current > items.length) return
      // Only pages that were actually read count as asked for.
      recoverPages.current = Math.max(1, read)
      shownRecoverable.current = items.length
      setRecoverable({ items, hasMore: page.hasMore })
    } finally {
      const again = (tablesBusy.current as 'idle' | 'busy' | 'again') === 'again'
      tablesBusy.current = 'idle'
      if (again && storeCodeRef.current) void refreshTablesRef.current?.(storeCodeRef.current)
    }
  }, [isCurrentScope, loadGate, resetReadScope])
  const refreshTablesRef = useRef<((code: string) => Promise<void>) | null>(null)
  refreshTablesRef.current = refreshTables

  const applyMeal = useCallback((next: DiningMealView) => {
    const current = viewRef.current
    if (current.kind === 'tables' || current.mealId !== next.mealId) return
    mealEpoch.current += 1
    const previous = mealRef.current
    if (!previous || previous.mealId !== next.mealId || next.version >= previous.version) mealRef.current = next
    setMeal((previous) => (!previous || previous.mealId !== next.mealId || next.version >= previous.version ? next : previous))
  }, [])

  const refreshMeal = useCallback(async (code: string, mealId: string, fresh = false): Promise<DiningMealView | null> => {
    const scope = readScope.current
    if (!scope || scope.code !== code || !isCurrentScope(scope)) { void loadGate(code); return null }
    // Polls join without advancing the authoritative epoch. Post-mutation checks
    // explicitly request a new read after any earlier poll has finished.
    if (fresh) mealEpoch.current += 1
    const epoch = mealEpoch.current
    return readRequests.current.run(`meal:${scope.generation}:${mealId}`, epoch, async () => {
      if (!isCurrentScope(scope) || epoch !== mealEpoch.current) return null
      const result = await api<{ meal: DiningMealView }>(code, `sessions/${encodeURIComponent(mealId)}`)
      const current = viewRef.current
      if (!isCurrentScope(scope) || epoch !== mealEpoch.current) return null
      if (result.kind === 'refused' && (result.code === 'POS_DEVICE_UNAUTHORIZED' || result.code === 'STORE_NOT_ACTIVE')) {
        resetReadScope(code)
        setGateProblem(result.code)
      }
      if (result.kind !== 'ok' ||
        current.kind === 'tables' || current.mealId !== mealId || result.data.meal.mealId !== mealId) return null
      if (mealRef.current?.mealId === mealId && result.data.meal.version < mealRef.current.version) return null
      mealRef.current = result.data.meal
      setMeal((previous) => (!previous || previous.mealId !== mealId || result.data.meal.version >= previous.version ? result.data.meal : previous))
      return result.data.meal
    })
  }, [isCurrentScope, loadGate, resetReadScope])

  useEffect(() => {
    if (!storeCode) return
    // Each GET retains its server authorization; rendering and new business still wait for the gate.
    void loadGate(storeCode)
    void refreshTables(storeCode)
    return () => { if (readScope.current?.code === storeCode) readScope.current.active = false }
  }, [storeCode, loadGate, refreshTables])

  // Other devices change tables and bills too; re-read quietly while nothing is in flight.
  useEffect(() => {
    if (!storeCode || !gate?.recoveryAvailable || !online) return
    const timer = window.setInterval(() => {
      if (dialog && dialog.kind !== 'discard' && dialog.phase !== 'idle') return
      const current = viewRef.current
      if (current.kind === 'tables') void refreshTables(storeCode)
      else void refreshMeal(storeCode, current.mealId).then(fresh => {
        if (!fresh) setDialog(state => state?.kind === 'pay' && state.handle && state.phase === 'idle'
          ? { ...state, phase: 'unknownOffline' } : state)
      })
    }, 5_000)
    return () => window.clearInterval(timer)
  }, [storeCode, gate?.recoveryAvailable, online, dialog, refreshTables, refreshMeal])

  // ── Navigation between the three views ────────────────────────────────────
  const showTables = useCallback(() => {
    mealEpoch.current += 1
    viewRef.current = { kind: 'tables' }
    setView({ kind: 'tables' })
    setMeal(null)
    mealRef.current = null
    setReceipt(null)
    if (storeCode) void refreshTables(storeCode)
  }, [storeCode, refreshTables])

  const showMeal = useCallback((mealId: string, kind: 'bill' | 'menu' = 'bill', readOnlyHistory?: true) => {
    if (viewRef.current.kind === 'tables' || viewRef.current.mealId !== mealId) mealEpoch.current += 1
    const next = { kind, mealId, ...(readOnlyHistory ? { readOnlyHistory } : {}) }
    viewRef.current = next
    setView(next)
    if (mealRef.current?.mealId !== mealId) mealRef.current = null
    setMeal((previous) => (previous?.mealId === mealId ? previous : null))
    if (storeCode) void refreshMeal(storeCode, mealId)
  }, [storeCode, refreshMeal])

  useEffect(() => {
    if (linkedTabletMeal.current && gate?.recoveryAvailable && gate.store.code === storeCode) {
      const mealId = linkedTabletMeal.current
      linkedTabletMeal.current = null
      showMeal(mealId)
    }
  }, [gate, storeCode, showMeal])

  const menuCatalogEnabled = view.kind === 'menu' && gate?.eligible && gate.store.code === storeCode
  const catalogScopeGeneration = readScope.current?.generation
  useEffect(() => {
    const scope = readScope.current
    if (!menuCatalogEnabled || !scope || !isCurrentScope(scope)) return
    return subscribeCashierCatalog(scope.code, state => {
      if (!isCurrentScope(scope)) return
      if (state.error === 401 || state.error === 403) {
        resetReadScope(scope.code)
        setGateProblem('POS_DEVICE_UNAUTHORIZED')
        return
      }
      const next = state.snapshot
      if (!next && state.error === null) return
      setCatalog(previous => previous?.products === next?.products && previous?.categories === next?.categories
        ? previous : next ? { products: next.products, categories: next.categories } : null)
      if (state.error !== null && !next) setNotice({ tone: 'error', text: diningText(lang).catalogFailed })
    })
  }, [menuCatalogEnabled, catalogScopeGeneration, isCurrentScope, resetReadScope, lang])

  const showMenu = useCallback((mealId: string) => {
    showMeal(mealId, 'menu')
  }, [showMeal])

  const discardCart = useCallback(() => {
    setCart([])
    cartKey.current = null
    setOrderPhase('idle')
  }, [])

  const backToCashier = useCallback(() => {
    if (!storeCode) return
    const params = new URLSearchParams({ storeCode, mode: 'pos' })
    const current = new URLSearchParams(window.location.search).get('lang')
    if (current) params.set('lang', current)
    router.push(`/desktop/pos?${params.toString()}`)
  }, [router, storeCode])

  // ── Kitchen notice: claim → one bridge call → report ──────────────────────
  const submitNotice = useCallback(async (mealId: string, batchId: string, effectAllowed?: () => Promise<boolean>) => {
    if (!storeCode || noticeLocks.current.has(batchId)) return
    // Without a print bridge the content is left with the server, still unclaimed,
    // so that a real Desktop window can make the first and only submit later.
    if (!printBridge()) { setNotice({ tone: 'warn', text: diningText(lang).notDesktop }); return }
    noticeLocks.current.add(batchId)
    setSubmittingNotices(new Set(noticeLocks.current))
    const base = `sessions/${encodeURIComponent(mealId)}/kitchen`
    try {
      if (effectAllowed && !await effectAllowed()) return
      const claim = await api<ClaimNoticeResult>(storeCode, `${base}/claim`, { batchId })
      if (claim.kind !== 'ok') {
        // If the claim was taken but its answer was lost, the content is gone for
        // good and the bill will show the notice as unknown. It is not requested again.
        if (claim.kind === 'refused') sayRefusal(claim.code)
        return
      }
      applyMeal(claim.data.meal)
      if (!claim.data.claimed) return
      if (effectAllowed && !await effectAllowed()) return

      const { notice: ticket } = claim.data
      let outcome: DiningNoticeReportOutcome
      let incompletePlan: { missingCopies: number; missingLineIds: string[]; lineIds?: string[]; ifSent?: { missingCopies: number; missingLineIds: string[] } } | null = null
      const bridge = printBridge()
      if (!bridge) {
        outcome = 'BRIDGE_UNAVAILABLE'
      } else {
        let payloadBase64: string | null = null
        let incomplete = false
        let planOmitted: { missingCopies: number; missingLineIds: string[] } | null = null
        try {
          const bundle = await renderDiningTicketBundle(ticket.content, gate?.store.name ?? '', lang, renderTicketHtmlToEscPosRaw)
          payloadBase64 = bytesToBase64(bundle.bytes)
          incomplete = bundle.incomplete
          if (incomplete) planOmitted = { missingCopies: bundle.missingCopies, missingLineIds: bundle.missingLineIds }
        } catch {
          // Any render failure occurs before the bridge. Preserve the same
          // explicit manual recovery plan as for an oversized ticket.
          incomplete = true
          planOmitted = { missingCopies: ticket.content.kind === 'ORDER' ? ticket.content.kitchenTicketCopies : 1,
            missingLineIds: ticket.content.kind === 'ORDER' && ticket.content.kitchenSingleItemEnabled ? ticket.content.lines.map((line) => line.saleRecordId) : [] }
        }
        if (incomplete) {
          // Persist the conservative full set before the bridge. Only proven
          // V3 delivery permits the UI to use the smaller ifSent remainder.
          incompletePlan = { missingCopies: ticket.content.kind === 'ORDER' ? ticket.content.kitchenTicketCopies : 1,
            missingLineIds: ticket.content.kind === 'ORDER' && ticket.content.kitchenSingleItemEnabled ? ticket.content.lines.map((line) => line.saleRecordId) : [],
            lineIds: ticket.content.lines.map((line) => line.saleRecordId),
            ...(planOmitted ? { ifSent: planOmitted } : {}) }
          // Record the incomplete plan before handing any bytes to the bridge.
          // If this write is uncertain, no part of the ticket is submitted.
          const marked = await api<{ recorded: boolean; meal: DiningMealView }>(storeCode, `${base}/report`, { batchId, planIncomplete: true, planOmitted: incompletePlan })
          if (marked.kind === 'ok') applyMeal(marked.data.meal)
          else {
            // No bridge call will occur. Everything in this notice is therefore
            // missing, including tickets that fitted in the abandoned bundle.
            payloadBase64 = null
          }
          say('warn', t.printPlanIncomplete)
        }
        if (payloadBase64 === null) {
          outcome = 'RENDER_FAILED'
        } else {
          try {
            // Tablet-only capability is checked after the final async render,
            // immediately before crossing the existing bridge. No capability
            // changes the original employee command or print semantics.
            if (effectAllowed && !await effectAllowed()) return
            // The single submit for this identity. No retry, here or anywhere.
            outcome = bridgeResultToReportOutcome(await bridge.submit({
              orderNo: ticket.printOrderNo,
              printJobId: ticket.printJobId,
              role: 'KITCHEN',
              rendererVersion: 'network-1',
              expiresAt: ticket.expiresAt,
              payloadBase64,
            }))
          } catch {
            outcome = 'SUBMIT_THREW'
          }
        }
      }
      // Reporting is written once server-side, so repeating the same report is harmless.
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const report = await api<{ recorded: boolean; meal: DiningMealView }>(storeCode, `${base}/report`, { batchId, outcome, ...(incompletePlan ? { planIncomplete: true, planOmitted: incompletePlan } : {}) })
        if (report.kind === 'ok') { applyMeal(report.data.meal); break }
        if (report.kind === 'refused') break
        await new Promise((resolve) => window.setTimeout(resolve, 1_000))
      }
    } finally {
      noticeLocks.current.delete(batchId)
      setSubmittingNotices(new Set(noticeLocks.current))
      void refreshMeal(storeCode, mealId, true)
    }
  }, [storeCode, gate?.store.name, lang, applyMeal, refreshMeal, sayRefusal])

  const submitNoticeIfPending = useCallback((result: BatchResult, effectAllowed?: () => Promise<boolean>) => {
    const batch = result.meal.batches.find((entry) => entry.id === result.batchId)
    if (batch?.notice.canClaim) void submitNotice(result.meal.mealId, batch.id, effectAllowed)
  }, [submitNotice])

  // ── Payment receipt (identity = bill number, role FRONT) ──────────────────
  const printReceipt = useCallback(async (paid: DiningMealView) => {
    const payment = paid.payment
    if (!payment?.receiptPrint || receiptBusy) return
    const done = (text: string) => setReceipt({ mealId: paid.mealId, text })
    const bridge = printBridge()
    if (!bridge) { done(`${t.notDesktop} ${t.receiptFailed}`); return }
    setReceiptBusy(true)
    try {
      const lines = paid.batches.filter((batch) => batch.kind === 'ORDER').flatMap((batch) => batch.lines).filter((line) => line.status === 'COMPLETED')
      const data: DesktopReceiptData = {
        storeName: gate?.store.name ?? '',
        orderNo: payment.billNo,
        createdAt: payment.paidAt ?? new Date().toISOString(),
        paymentMethod: payment.paymentMethod,
        totalAmount: Number(payment.amount),
        currencyCode,
        extraLines: [
          { label: t.receiptTable, value: paid.table.name },
          { label: t.receiptGuests, value: String(paid.guestCount) },
          ...(paid.settlement?.quote.discountCents ? [
            { label: st.beforeOffer, value: formatMoney(paid.settlement.quote.grossCents / 100, currencyCode) },
            { label: st.discount, value: formatMoney(-paid.settlement.quote.discountCents / 100, currencyCode) },
          ] : []),
        ],
        items: lines.map((line) => ({ name: line.name, spec: line.spec, qty: line.quantity, price: Number(line.unitPrice), lineAmount: Number(line.lineAmount) })),
      }
      const payloadBase64 = bytesToBase64(await renderTicketHtmlToEscPosRaw(renderDesktopReceiptHtml(data, lang)))
      const outcome = bridgeResultToReportOutcome(await bridge.submit({
        orderNo: payment.receiptPrint.printOrderNo,
        printJobId: payment.receiptPrint.printJobId,
        role: 'FRONT',
        rendererVersion: 'network-1',
        expiresAt: payment.receiptPrint.expiresAt,
        payloadBase64,
      }))
      done(outcome === 'CROSSED' ? t.receiptSent : outcome === 'HELD' ? t.receiptHeld : outcome === 'NOT_EXECUTED' ? t.receiptAlready : t.receiptFailed)
    } catch {
      done(t.receiptFailed)
    } finally {
      setReceiptBusy(false)
    }
  }, [receiptBusy, gate?.store.name, currencyCode, lang, t, st.beforeOffer, st.discount])

  // ── Commands ──────────────────────────────────────────────────────────────
  const afterRefusal = useCallback((code: string) => {
    sayRefusal(code)
    setDialog(null)
    if (!storeCode) return
    if (code === 'DINE_IN_NEW_BUSINESS_UNAVAILABLE' || code === 'STORE_NOT_ACTIVE' || code === 'POS_DEVICE_UNAUTHORIZED') void loadGate(storeCode)
    const current = viewRef.current
    if (current.kind === 'tables') void refreshTables(storeCode)
    else void refreshMeal(storeCode, current.mealId)
  }, [storeCode, sayRefusal, loadGate, refreshTables, refreshMeal])

  const submitManualVoidResolution = useCallback(async (state: Extract<Dialog, { kind: 'resolveVoid' }>) => {
    const scope = readScope.current
    const batchId = state.entry.voidNoticeBatchIds?.[state.seq]
    if (!scope || !batchId || !online || !canResolveVoid || state.phase === 'submitting' || !isCurrentScope(scope)) return
    setDialog({ ...state, phase: 'submitting' })
    const { mealId } = state.entry
    const result = await api<{ batchId: string; seq: number }>(scope.code, `sessions/${encodeURIComponent(mealId)}/void-notice-resolution`, { batchId, confirmed: true })
    if (!isCurrentScope(scope)) return
    if (result.kind === 'refused') { afterRefusal(result.code); return }
    if (result.kind !== 'ok' || result.data.batchId !== batchId || result.data.seq !== state.seq) { setDialog({ ...state, phase: 'unknown' }); return }

    // Ignore a table response started before the confirmation and queue a fresh read.
    tablesEpoch.current += 1
    setRecoverable((previous) => ({ ...previous, items: previous.items.flatMap((entry) => {
      if (entry.mealId !== mealId) return [entry]
      const voidNoticeSeqs = entry.voidNoticeSeqs.filter((seq) => seq !== state.seq)
      return voidNoticeSeqs.length > 0 ? [{ ...entry, voidNoticeSeqs }] : []
    }) }))
    setDialog(null)
    void refreshTables(scope.code)
  }, [online, canResolveVoid, isCurrentScope, afterRefusal, refreshTables])

  const submitFindHistory = useCallback(async (state: Extract<Dialog, { kind: 'findHistory' }>) => {
    const scope = readScope.current
    const billNo = state.billNo.trim()
    if (!scope || !online || !billNo || state.phase === 'submitting' || !isCurrentScope(scope)) return
    setDialog({ ...state, phase: 'submitting' })
    const result = await api<{ mealId: string }>(scope.code, 'sessions', undefined, `&billNo=${encodeURIComponent(billNo)}`)
    if (!isCurrentScope(scope)) return
    if (result.kind === 'refused') { afterRefusal(result.code); return }
    if (result.kind !== 'ok') { setDialog({ ...state, phase: 'unknown' }); return }
    setDialog(null)
    setNotice(null)
    showMeal(result.data.mealId, 'bill', true)
  }, [online, isCurrentScope, afterRefusal, showMeal])

  const submitOpen = useCallback(async (state: Extract<Dialog, { kind: 'open' }>) => {
    if (!storeCode) return
    setDialog({ ...state, phase: 'submitting' })
    const result = await api<OpenMealResult>(storeCode, 'sessions', {
      tableId: state.table.id, guestCount: Number.parseInt(state.guestCount, 10), note: state.note.trim() || undefined, requestKey: state.key,
    })
    if (result.kind === 'unknown') { setDialog({ ...state, phase: 'unknown' }); return }
    if (result.kind === 'refused') { afterRefusal(result.code); return }
    setDialog(null)
    setNotice(null)
    discardCart()
    showMenu(result.data.mealId)
  }, [storeCode, afterRefusal, discardCart, showMenu])

  const submitOrder = useCallback(async () => {
    if (!storeCode || view.kind !== 'menu') return
    const mealId = view.mealId
    const stillHere = () => viewRef.current.kind !== 'tables' && viewRef.current.mealId === mealId
    const items = cart.filter((line) => line.quantity > 0).map((line) => {
      const displayName = line.displayName?.trim()
      const preparationNote = [line.spice, line.otherNote?.trim()].filter(Boolean).join(' · ')
      return {
        barcode: line.barcode,
        // Earlier servers reject this shape instead of silently using the catalog price.
        ...(line.unitPriceOverride
          ? { priceOverride: { quantity: line.quantity, unitPrice: line.unitPriceOverride } }
          : { quantity: line.quantity }),
        ...(displayName ? { displayName } : {}),
        ...(preparationNote ? { preparationNote } : {}),
      }
    })
    if (items.length === 0) return
    cartKey.current ??= newKey()
    setOrderPhase('submitting')
    const result = await api<BatchResult>(storeCode, `sessions/${encodeURIComponent(mealId)}/batches`, { type: 'ORDER', requestKey: cartKey.current, items })
    // The user has moved to another table meanwhile: that table's cart and state are not ours to touch.
    if (result.kind !== 'ok' && !stillHere()) return
    if (result.kind === 'unknown') { setOrderPhase('unknown'); return }
    if (result.kind === 'refused') {
      // An older server can reject the new shape before it can check an earlier commit.
      if (orderPhase === 'unknown' && result.code === 'ORDER_ITEM_INVALID' && items.some((item) => 'priceOverride' in item)) {
        setOrderPhase('unknown')
        return
      }
      // A refusal stored nothing, so the key stays with this cart: sending the same
      // cart again is the same intent. Editing the cart is what makes a new one.
      setOrderPhase('idle')
      sayRefusal(result.code)
      if (result.code === 'DINE_IN_NEW_BUSINESS_UNAVAILABLE') void loadGate(storeCode)
      if ((result.code === 'MEAL_NOT_OPEN' || result.code === 'EXTERNAL_PAYMENT_EXISTS') && stillHere()) { discardCart(); showMeal(mealId) }
      return
    }
    if (stillHere()) {
      discardCart()
      setNotice(null)
      showMeal(mealId)
      applyMeal(result.data.meal)
    }
    submitNoticeIfPending(result.data)
  }, [storeCode, view, cart, orderPhase, sayRefusal, loadGate, discardCart, showMeal, applyMeal, submitNoticeIfPending])

  const submitVoid = useCallback(async (state: Extract<Dialog, { kind: 'void' }>) => {
    if (!storeCode || view.kind === 'tables') return
    setDialog({ ...state, phase: 'submitting' })
    const result = await api<BatchResult>(storeCode, `sessions/${encodeURIComponent(view.mealId)}/batches`, {
      type: 'VOID', requestKey: state.key, reason: state.reason.trim(), kitchenConfirmed: state.kitchenConfirmed,
      ...(state.version === undefined ? {} : { expectedVersion: state.version }),
      lines: [{ saleRecordId: state.line.saleRecordId, quantity: Number(state.quantity ?? state.line.quantity) }],
    })
    if (result.kind === 'unknown') { setDialog({ ...state, phase: 'unknown' }); return }
    if (result.kind === 'refused') {
      if (result.code === 'KITCHEN_CONFIRMATION_REQUIRED') { setDialog({ ...state, needConfirm: true, kitchenConfirmed: false, phase: 'idle' }); return }
      afterRefusal(result.code)
      return
    }
    setDialog(null)
    if (mealRef.current?.settlement?.offer && !result.data.meal.settlement?.offer) say('info', st.offerCleared)
    applyMeal(result.data.meal)
    submitNoticeIfPending(result.data)
  }, [storeCode, view, afterRefusal, applyMeal, submitNoticeIfPending, say, st.offerCleared])

  const submitRenotify = useCallback(async (state: Extract<Dialog, { kind: 'renotify' }>) => {
    if (!storeCode || view.kind === 'tables') return
    setDialog({ ...state, phase: 'submitting' })
    const result = await api<BatchResult>(storeCode, `sessions/${encodeURIComponent(view.mealId)}/batches/${encodeURIComponent(state.batch.id)}/renotify`, {
      requestKey: state.key, reason: state.reason.trim(), duplicateRiskAccepted: state.accepted,
      ...(state.line ? { saleRecordId: state.line.saleRecordId } : state.batch.kind === 'ORDER' ? { allLines: true } : {}),
    })
    if (result.kind === 'unknown') { setDialog({ ...state, phase: 'unknown' }); return }
    if (result.kind === 'refused') { afterRefusal(result.code); return }
    setDialog(null)
    applyMeal(result.data.meal)
    submitNoticeIfPending(result.data)
  }, [storeCode, view, afterRefusal, applyMeal, submitNoticeIfPending])

  const refreshMenuHistory = useCallback(async (code: string, mealId: string) => {
    const result = await api<MenuHistory>(code, `sessions/${encodeURIComponent(mealId)}/kitchen/menu`)
    if (viewRef.current.kind !== 'tables' && viewRef.current.mealId === mealId && storeCodeRef.current === code) setMenuHistory(result.kind === 'ok' ? result.data : null)
  }, [])

  const submitMenuCheck = useCallback(async (state: Extract<Dialog, { kind: 'menuCheck' }>) => {
    if (!storeCode || view.kind === 'tables' || menuSubmitLock.current) return
    menuSubmitLock.current = true
    const mealId = view.mealId
    setDialog({ ...state, phase: 'submitting' })
    try {
      if (!menuPrintDraft.current || menuPrintDraft.current.mealId !== mealId) {
        const fresh = await refreshMeal(storeCode, mealId, true)
        if (!fresh || fresh.state !== 'OPEN' || !fresh.billNo) throw new Error('MENU_UNAVAILABLE')
        const lines = fresh.batches.filter((batch) => batch.kind === 'ORDER').flatMap((batch) => batch.lines)
          .filter((line) => line.status === 'PENDING_PAYMENT')
          .map((line) => ({ saleRecordId: line.saleRecordId, name: line.name, spec: line.spec, preparationNote: line.preparationNote, quantity: line.quantity }))
          .sort((a, b) => a.saleRecordId < b.saleRecordId ? -1 : a.saleRecordId > b.saleRecordId ? 1 : 0)
        if (!lines.length) throw new Error('MENU_UNAVAILABLE')
        const index = menuSegmented ? lines.findIndex((line) => line.saleRecordId === menuLineId) : -1
        if (menuSegmented && index < 0) throw new Error('MENU_UNAVAILABLE')
        const segment = menuSegmented ? { index: index + 1, total: lines.length, saleRecordId: lines[index].saleRecordId } : undefined
        const html = renderDiningKitchenNoticeHtml({ kind: 'ORDER', subject: 'ORDER', ticketMode: 'MENU', seq: 0, refSeq: null,
          ...(segment ? { segment } : {}), billNo: fresh.billNo, tableName: fresh.table.name, areaKind: fresh.table.areaKind, guestCount: fresh.guestCount, createdAt: new Date().toISOString(), lines: segment ? [lines[index]] : lines }, gate?.store.name ?? '', lang)
        let bytes: Uint8Array
        try { bytes = await renderTicketHtmlToEscPosRaw(html) }
        catch {
          if (segment) { setDialog({ ...state, phase: 'idle' }); say('warn', t.menuSegmentTooLarge); return }
          setMenuSegmented(true); setMenuLineId(lines[0].saleRecordId); setDialog({ ...state, phase: 'idle' }); say('warn', t.menuSplitHint); return
        }
        if (!bytes.length) throw new Error('MENU_UNAVAILABLE')
        if (bytes.length > 3 * 1024 * 1024) {
          if (segment) { setDialog({ ...state, phase: 'idle' }); say('warn', t.menuSegmentTooLarge); return }
          setMenuSegmented(true); setMenuLineId(lines[0].saleRecordId); setDialog({ ...state, phase: 'idle' }); say('warn', t.menuSplitHint); return
        }
        const hash = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer)
        const sha256 = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
        const uuid = crypto.randomUUID()
        const print = { schemaVersion: 3, requestId: `v3-reprint:kitchen:${uuid}`, orderNo: `menu.${uuid.replaceAll('-', '')}`, role: 'KITCHEN', confirmation: 'OPERATOR_CONFIRMED', rendererVersion: 'reprint-raw-v1', commandStream: { encoding: 'base64', byteLength: bytes.length, sha256, data: bytesToBase64(bytes) } }
        const draft: MenuPrintDraft = { schemaVersion: 1, mealId, body: { version: fresh.version, billNo: fresh.billNo, print, ...(segment ? { segment } : {}) } }
        // Persist the exact identity and bytes before the request. Reopening or
        // restarting the page must resolve this request before creating another.
        window.localStorage.setItem(menuDraftKey(storeCode, mealId), JSON.stringify(draft))
        menuPrintDraft.current = draft
      }
      const result = await api<{ created: boolean }>(storeCode, `sessions/${encodeURIComponent(mealId)}/kitchen/menu`, menuPrintDraft.current.body)
      if (result.kind === 'unknown') { setDialog({ ...state, phase: 'unknown' }); return }
      if (result.kind === 'refused') {
        // A refusal of a later retry does not prove that the earlier unknown
        // request failed. Keep its identity until an authoritative replay.
        if (!canClearMenuDraft(state.phase === 'unknown', 'refused', result.code)) { setDialog({ ...state, phase: 'unknown' }); sayRefusal(result.code); return }
        try { window.localStorage.removeItem(menuDraftKey(storeCode, mealId)) } catch {}
        menuPrintDraft.current = null; setDialog(null); sayRefusal(result.code); return
      }
      try { window.localStorage.removeItem(menuDraftKey(storeCode, mealId)) } catch {}
      menuPrintDraft.current = null
      if (menuSegmented) { setDialog({ ...state, phase: 'idle' }); void refreshMenuHistory(storeCode, mealId) }
      else setDialog(null)
      say('info', t.manualPrintSent)
    } catch {
      menuPrintDraft.current = null
      setDialog(null)
      say('warn', t.menuPrintNotSent)
    } finally {
      menuSubmitLock.current = false
    }
  }, [storeCode, view, refreshMeal, gate?.store.name, lang, say, sayRefusal, t, menuSegmented, menuLineId, refreshMenuHistory])

  async function printPreBill(state?: PayDialog) {
    if (!storeCode || view.kind !== 'bill' || !gate?.recoveryAvailable || gate.reasons.includes('BUSINESS_TYPE_NOT_FOOD')
      || (state && (!state.handle || !gate.eligible)) || preBillLock.current) return
    const mealId = view.mealId
    const path = `sessions/${encodeURIComponent(mealId)}/pre-bill`
    const key = preBillStorageKey(storeCode, mealId)
    const feedback = (status: PreBillStatus | 'BUSY', check = false) => setPreBillFeedback({ key, status, check })
    const stillHere = () => storeCodeRef.current === storeCode && viewRef.current.kind === 'bill' && viewRef.current.mealId === mealId
    preBillLock.current = true
    feedback('BUSY')
    let hasPending = false
    const processPrint = async () => {
      const stored = window.localStorage.getItem(key)
      if (stored !== null) {
        hasPending = true
        const original = readPreBillReference(JSON.parse(stored))
        if (!original) throw new Error('PRE_BILL_REFERENCE_INVALID')
        const query = new URLSearchParams({
          requestId: original.requestId, version: String(original.version), capturedAt: original.capturedAt,
        })
        const result = await api<unknown>(storeCode, path, undefined, `&${query}`, AbortSignal.timeout(20_000))
        const status = result.kind === 'ok' ? readPreBillStatus(result.data) : 'UNKNOWN'
        const pending = status === 'UNKNOWN' || status === 'QUEUED'
        if (!pending) window.localStorage.removeItem(key)
        feedback(status, pending)
        return
      }
      if (!state) { setPreBillFeedback(null); return }
      const result = await api<unknown>(storeCode, path, undefined, '', AbortSignal.timeout(8_000))
      if (result.kind !== 'ok' || !result.data || typeof result.data !== 'object' || !('capturedAt' in result.data)) {
        feedback('NOT_SENT')
        return
      }
      const current = mealRef.current
      if (!stillHere() || checkoutSubmitting.current || current?.state !== 'OPEN' || !current.billNo
        || current.externalPaymentStatus !== null || current.version !== state.version
        || !state.holderProof || current.settlement?.holderProof !== state.holderProof
        || current.settlement.attemptRef !== state.key || current.unpaidAmount !== state.amount) {
        feedback('NOT_SENT')
        return
      }
      const reference = readPreBillReference({
        requestId: `v3-reprint:front:${crypto.randomUUID()}`, version: current.version, capturedAt: result.data.capturedAt,
      })
      if (!reference) { feedback('NOT_SENT'); return }
      window.localStorage.setItem(key, JSON.stringify(reference))
      hasPending = true
      const submitted = await api<unknown>(storeCode, path, {
        checkoutHandle: state.handle, billNo: current.billNo, reference, lang,
      }, '', AbortSignal.timeout(20_000))
      if (submitted.kind === 'refused' && submitted.code === 'PRE_BILL_EFFECT_UNCERTAIN') {
        const details = submitted.details
        const original = details && typeof details === 'object' && 'reference' in details && readPreBillReference(details.reference)
        if (original) window.localStorage.setItem(key, JSON.stringify(original))
        feedback('UNKNOWN', true)
        return
      }
      let status: PreBillStatus = 'UNKNOWN'
      if (submitted.kind === 'ok') status = readPreBillStatus(submitted.data)
      if (submitted.kind === 'refused' && submitted.code !== 'BUSY_RETRY_SAME_REQUEST') status = 'NOT_SENT'
      if (status !== 'UNKNOWN') window.localStorage.removeItem(key)
      feedback(status, status === 'UNKNOWN')
    }
    try {
      if (!navigator.locks) { feedback('NOT_SENT'); return }
      await navigator.locks.request(key, { ifAvailable: true }, async lock => {
        if (!lock) { feedback('UNKNOWN', true); return }
        await processPrint()
      })
    } catch {
      feedback(hasPending ? 'UNKNOWN' : 'NOT_SENT', hasPending)
    } finally {
      preBillLock.current = false
    }
  }

  async function controlPay(state: PayDialog, mode: 'PREPARE' | 'METHOD' | 'OFFER' | 'RELEASE' | 'RECLAIM', payload: Record<string, unknown> = {}) {
    if (!storeCode || view.kind !== 'bill' || !state.handle || checkoutSubmitting.current) return
    const mealId = view.mealId
    const stillHere = () => storeCodeRef.current === storeCode && viewRef.current.kind === 'bill'
      && viewRef.current.mealId === mealId
    checkoutSubmitting.current = true
    setDialog({ ...state, phase: 'submitting' })
    try {
      const result = await api<{ meal: DiningMealView }>(storeCode, `sessions/${encodeURIComponent(mealId)}/settle`, {
        mode, checkoutHandle: state.handle, expectedVersion: state.version, requestKey: crypto.randomUUID(),
        paymentMethod: state.method, ...(mode === 'RECLAIM' ? { reviewedOriginalPayment: true }
          : mode === 'PREPARE' ? {} : { confirmedNoCollection: true }), ...payload,
      })
      if (!stillHere()) return
      if (result.kind === 'unknown') {
        setDialog({ ...state, phase: 'unknownOffline' })
        return
      }
      if (result.kind === 'refused') {
        sayRefusal(result.code)
        if (mode === 'PREPARE') {
          try { window.sessionStorage.removeItem(checkoutStorageKey(storeCode, mealId)) } catch {}
          setDialog(null)
        }
        else setDialog({ ...state, phase: result.code === 'INVALID_BILL_OFFER' ? 'idle' : 'unknownOffline' })
        void refreshMeal(storeCode, mealId, true)
        return
      }
      const fresh = result.data.meal
      applyMeal(fresh)
      if (mode === 'RELEASE') {
        window.sessionStorage.removeItem(checkoutStorageKey(storeCode, mealId))
        setDialog(null)
      } else {
        setDialog({ ...state, editor: undefined, amount: fresh.unpaidAmount,
          method: fresh.settlement?.method ?? state.method, key: fresh.settlement?.attemptRef ?? state.key,
          holderProof: fresh.settlement?.holderProof ?? undefined, version: fresh.version, phase: mode === 'RECLAIM' ? 'recovered' : 'idle' })
      }
    } finally {
      checkoutSubmitting.current = false
    }
  }

  async function openCheckout(current: DiningMealView, initial: PayDialog) {
    if (!storeCode) return
    if (!gate || gate.reasons.includes('BUSINESS_TYPE_NOT_FOOD')) {
      setDialog(initial)
      return
    }
    try {
      const storageKey = checkoutStorageKey(storeCode, current.mealId)
      if (current.settlement?.locked) {
        const savedHandle = window.sessionStorage.getItem(storageKey)
        const holderProof = savedHandle ? await proofForCheckoutHandle(savedHandle) : undefined
        const handle = holderProof === current.settlement.holderProof ? savedHandle : null
        if (savedHandle && !handle) window.sessionStorage.removeItem(storageKey)
        if (storeCodeRef.current !== storeCode || viewRef.current.kind !== 'bill'
          || viewRef.current.mealId !== current.mealId || mealRef.current?.version !== current.version) return
        if (!handle && gate.role !== 'OWNER') { say('warn', st.checkoutHeld); return }
        setDialog({ ...initial, handle: handle ?? undefined, holderProof: handle ? holderProof : undefined,
          key: current.settlement.attemptRef ?? initial.key, method: current.settlement.method ?? 'CASH',
          phase: handle ? 'unknownOffline' : 'recovered' })
        return
      }
      const handle = crypto.randomUUID()
      window.sessionStorage.setItem(storageKey, handle)
      void controlPay({ ...initial, handle, key: handle }, 'PREPARE')
    } catch {
      say('warn', st.checkoutHeld)
    }
  }

  const submitPay = useCallback(async (state: Extract<Dialog, { kind: 'pay' }>, confirming = false): Promise<void> => {
    if (!storeCode || view.kind === 'tables' || checkoutSubmitting.current) return
    const snapshot = mealRef.current
    if (state.handle && (!navigator.onLine || snapshot?.state !== 'OPEN' || snapshot.externalPaymentStatus !== null
      || snapshot.version !== state.version || snapshot.settlement?.attemptRef !== state.key
      || snapshot.settlement.holderProof !== state.holderProof)) {
      setDialog({ ...state, phase: 'unknownOffline' })
      return
    }
    const mealId = view.mealId
    checkoutSubmitting.current = true
    setDialog({ ...state, phase: 'submitting' })
    const result = await api<SettleResult>(storeCode, `sessions/${encodeURIComponent(mealId)}/settle`, {
      requestKey: state.key, paymentMethod: state.method, expectedAmount: state.amount, expectedVersion: state.version,
      manualPaymentConfirmed: state.method === 'KHQR',
      ...(state.handle ? { checkoutHandle: state.handle } : {}),
      ...(state.receivedAt ? { verifiedReceivedAt: new Date(state.receivedAt).toISOString() } : {}),
    })
    checkoutSubmitting.current = false
    if (state.handle && (storeCodeRef.current !== storeCode || viewRef.current.kind !== 'bill'
      || viewRef.current.mealId !== mealId)) return
    if (result.kind === 'ok') {
      setDialog(null)
      applyMeal(result.data.meal)
      if (state.handle) {
        try { window.sessionStorage.removeItem(checkoutStorageKey(storeCode, mealId)) } catch {}
      }
      // The payment is recorded whatever the kitchen knows. What it does not know is said here, after the fact.
      const { orderSeqs, voidSeqs } = result.data.kitchenWarnings
      const warnings = [
        ...(orderSeqs.length > 0 ? [fill(t.payKitchenNotNotified, { seqs: orderSeqs.join(', ') })] : []),
        ...(result.data.meal.uncertainCookingSeqs?.length ? [fill(t.pendingCookingLate, { seqs: result.data.meal.uncertainCookingSeqs.join(', ') })] : []),
        ...(result.data.meal.batches.some((batch) => batch.notice.planIncomplete) ? [t.printPlanIncomplete] : []),
        ...(voidSeqs.length > 0 ? [fill(t.voidNoticePending, { seqs: voidSeqs.join(', ') })] : []),
      ]
      if (result.data.alreadySettled) { say('warn', [t.payAlreadySettled, ...warnings].join(' ')); return }
      if (warnings.length > 0) say('warn', warnings.join(' '))
      else setNotice(null)
      if (!state.handle || !result.data.replayed) void printReceipt(result.data.meal)
      return
    }
    if (state.handle) {
      if (result.kind === 'refused') sayRefusal(result.code)
      setDialog({ ...state, phase: 'unknownOffline' })
      return
    }
    if (result.kind === 'refused') { afterRefusal(result.code); return }
    // No answer. Never decide here, and never let a second, different collection start:
    // ask the server what it has.
    setDialog({ ...state, phase: 'unknown' })
    const fresh = await refreshMeal(storeCode, mealId, true)
    if (!fresh) { setDialog({ ...state, phase: 'unknownOffline' }); return }
    // Still open: the first attempt has not been applied (yet); only the same request may be sent again.
    // Paid: send the same request once more — it writes nothing and tells us whose payment it was.
    if (fresh.state === 'OPEN') { setDialog({ ...state, phase: 'resend' }); return }
    if (confirming) { setDialog({ ...state, phase: 'unknownOffline' }); return }
    await submitPayAgain.current?.(state)
  }, [storeCode, view, afterRefusal, applyMeal, refreshMeal, printReceipt, say, t.payAlreadySettled, t.payKitchenNotNotified, t.voidNoticePending])
  /** One automatic re-send of the same request once the server is known to hold a payment. */
  const submitPayAgain = useRef<((state: Extract<Dialog, { kind: 'pay' }>) => Promise<void>) | null>(null)
  submitPayAgain.current = (state) => submitPay(state, true)

  const recheckPay = useCallback(async (state: Extract<Dialog, { kind: 'pay' }>) => {
    if (!storeCode || view.kind === 'tables') return
    setDialog({ ...state, phase: 'unknown' })
    const fresh = await refreshMeal(storeCode, view.mealId, true)
    if (!fresh) { setDialog({ ...state, phase: 'unknownOffline' }); return }
    if (state.handle) {
      applyMeal(fresh)
      if (fresh.externalPaymentStatus !== null && fresh.state === 'OPEN') {
        setDialog({ ...state, phase: 'unknownOffline' })
        return
      }
      if ((fresh.state === 'PAID' || fresh.state === 'CLOSED') && fresh.payment) {
        try { window.sessionStorage.removeItem(checkoutStorageKey(storeCode, view.mealId)) } catch {}
        say('info', t.payAlreadySettled)
        setDialog(null)
        return
      }
      if (fresh.state === 'OPEN' && !fresh.settlement?.locked) {
        setDialog(null)
        return
      }
      if (fresh.state === 'OPEN' && fresh.settlement?.locked) {
        const proof = await proofForCheckoutHandle(state.handle).catch(() => undefined)
        const owns = Boolean(proof && fresh.settlement.holderProof === proof)
        if (!owns) {
          try { window.sessionStorage.removeItem(checkoutStorageKey(storeCode, view.mealId)) } catch {}
        }
        setDialog({ ...state, handle: owns ? state.handle : undefined, holderProof: owns ? proof : undefined,
          amount: fresh.unpaidAmount, version: fresh.version, method: fresh.settlement.method ?? state.method,
          key: fresh.settlement.attemptRef ?? state.key, phase: 'recovered' })
        return
      }
      setDialog({ ...state, phase: 'unknownOffline' })
      return
    }
    if (fresh.state === 'OPEN') { setDialog({ ...state, phase: 'resend' }); return }
    await submitPay(state, true)
  }, [storeCode, view, refreshMeal, submitPay, applyMeal, say, t.payAlreadySettled])

  const tender = dialog?.kind === 'pay' && dialog.handle ? dialog : null
  const preBillLabels = diningPreBillText(lang)
  const preBillKey = view.kind === 'bill' && storeCode ? preBillStorageKey(storeCode, view.mealId) : null
  const currentPreBill = preBillFeedback?.key === preBillKey ? preBillFeedback : null
  useEffect(() => {
    if (!preBillKey) return
    try {
      if (window.localStorage.getItem(preBillKey) !== null) {
        setPreBillFeedback(current => current?.key === preBillKey ? current : { key: preBillKey, status: 'UNKNOWN', check: true })
      }
    } catch { /* A browser without storage cannot safely submit a print. */ }
  }, [preBillKey])
  const preBillStatus = currentPreBill?.status
  const preBillMessage = preBillStatus && {
    BUSY: preBillLabels.submitting, QUEUED: preBillLabels.queued, SENT: preBillLabels.sent,
    NOT_SENT: preBillLabels.failed, UNKNOWN: preBillLabels.unknown,
  }[preBillStatus]
  const tenderIsCurrent = !tender || (online && meal?.state === 'OPEN' && meal.externalPaymentStatus === null && meal.version === tender.version
    && meal.settlement?.attemptRef === tender.key && Boolean(tender.holderProof)
    && meal.settlement.holderProof === tender.holderProof)

  useEffect(() => {
    if (!storeCode || view.kind !== 'bill' || !tender?.handle || tender.phase !== 'idle') return
    const handle = tender.handle
    const mealId = view.mealId
    function verifyOnReturn() {
      if (document.visibilityState !== 'visible') return
      setDialog(current => current?.kind === 'pay' && current.handle === handle && current.phase === 'idle'
        ? { ...current, phase: 'unknownOffline' } : current)
      void refreshMeal(storeCode!, mealId, true)
    }
    document.addEventListener('visibilitychange', verifyOnReturn)
    return () => document.removeEventListener('visibilitychange', verifyOnReturn)
  }, [storeCode, view, tender?.handle, tender?.phase, refreshMeal])

  useEffect(() => {
    if (!tender?.handle || tender.phase !== 'idle') return
    const handle = tender.handle
    const expired = window.setTimeout(() => {
      setDialog(current => current?.kind === 'pay' && current.handle === handle && current.phase === 'idle'
        ? { ...current, phase: 'unknownOffline' } : current)
    }, 12_000)
    return () => window.clearTimeout(expired)
  }, [meal, tender?.handle, tender?.phase])

  const submitEnd = useCallback(async (state: Extract<Dialog, { kind: 'end' }>) => {
    if (!storeCode || view.kind === 'tables') return
    setDialog({ ...state, phase: 'submitting' })
    const path = `sessions/${encodeURIComponent(view.mealId)}`
    const result = state.action === 'clear'
      ? await api<EndMealResult>(storeCode, `${path}/close`, { requestKey: state.key })
      : await api<EndMealResult>(storeCode, path, { action: 'VOID', requestKey: state.key })
    if (result.kind === 'unknown') { setDialog({ ...state, phase: 'unknown' }); return }
    if (result.kind === 'refused') { afterRefusal(result.code); return }
    setDialog(null)
    // The table is free again; a void notice that has not gone out stays reachable from the table page.
    const pending = result.data.noSendEvidenceVoidSeqs
    if (pending.length > 0) say('warn', fill(t.voidNoticePending, { seqs: pending.join(', ') }))
    else setNotice(null)
    showTables()
  }, [storeCode, view, afterRefusal, showTables, say, t.voidNoticePending])

  // ES-DINE-IN-TABLE-TRANSFER-01: one request key per dialog; an unknown result is retried with the same key and target.
  const submitTransfer = useCallback(async (state: Extract<Dialog, { kind: 'transfer' }>) => {
    if (!storeCode || view.kind === 'tables' || !state.targetId) return
    setDialog({ ...state, phase: 'submitting' })
    const result = await api<TransferMealResult>(storeCode, `sessions/${encodeURIComponent(view.mealId)}/transfer`, {
      toTableId: state.targetId, expectedVersion: state.version, requestKey: state.key,
      ...(state.kitchenAcknowledged ? { kitchenAcknowledged: true } : {}),
    })
    if (result.kind === 'unknown') { setDialog({ ...state, phase: 'unknown' }); return }
    if (result.kind === 'refused') {
      afterRefusal(result.code)
      setNotice({ tone: 'error', text: transferErrorText(lang, result.code) })
      return
    }
    setDialog(null)
    applyMeal(result.data.meal)
    const names = { from: result.data.from.tableName, to: result.data.to.tableName }
    if (result.data.sentNoticeSeqs.length > 0) say('warn', `${fill(tt.done, names)} ${fill(tt.doneSentWarn, names)}`)
    else say('info', fill(tt.done, names))
    void refreshTables(storeCode)
  }, [storeCode, view, afterRefusal, applyMeal, lang, say, tt, refreshTables])

  const saveTable = useCallback(async (draft: TableDraft): Promise<boolean> => {
    if (!storeCode) return false
    setTableBusy(true)
    const result = await api<{ table: DiningTableView }>(storeCode, 'tables', draft)
    setTableBusy(false)
    if (result.kind === 'ok') { setNotice(null); await refreshTables(storeCode); return true }
    if (result.kind === 'refused') sayRefusal(result.code)
    else say('error', t.errUnknownResult)
    return false
  }, [storeCode, refreshTables, sayRefusal, say, t.errUnknownResult])

  // ── Render ────────────────────────────────────────────────────────────────
  const banners = useMemo(() => {
    const list: { tone: 'info' | 'warn' | 'error'; text: string }[] = []
    if (!online) list.push({ tone: 'error', text: t.offline })
    if (gate && !gate.eligible) list.push({ tone: 'warn', text: t.recoveryOnly })
    if (gate && !hasBridge) list.push({ tone: 'warn', text: t.notDesktop })
    if (gate?.operatorSource === 'DEVICE') list.push({ tone: 'info', text: t.deviceOwnerNotice })
    return list
  }, [online, gate, hasBridge, t])

  let body: ReactNode
  if (storeCode === null) body = <div style={s.center}>{t.loading}</div>
  else if (storeCode === '') body = <div style={s.center}>{t.storeMissing}</div>
  else if (gateProblem) {
    body = (
      <div style={s.center}>
        <p>{gateProblem === 'NETWORK' ? t.errUnknownResult : gateProblem === 'POS_DEVICE_UNAUTHORIZED' ? t.unauthorized : diningErrorText(lang, gateProblem)}</p>
        <button type="button" style={{ ...s.ghost, marginTop: 12 }} onClick={() => { void loadGate(storeCode); void refreshTables(storeCode) }}>{t.refresh}</button>
      </div>
    )
  } else if (!gate) body = <div style={s.center}>{t.loading}</div>
  else if (!gate.recoveryAvailable) body = <div style={s.center}>{diningErrorText(lang, 'STORE_NOT_ACTIVE')}</div>
  else if (view.kind === 'tables') {
    body = tables === null ? <div style={s.center}>{t.loading}</div> : (
      <DiningTableOverview
        t={t}
        tables={tables}
        recoverable={recoverable.items}
        recoverableHasMore={recoverable.hasMore}
        onLoadMoreRecoverable={() => { if (storeCode) void refreshTables(storeCode, 1) }}
        onResolveVoid={(entry, seq) => setDialog({ kind: 'resolveVoid', entry, seq, phase: 'idle' })}
        onFindHistory={() => setDialog({ kind: 'findHistory', billNo: '', phase: 'idle' })}
        online={online}
        canResolveVoid={canResolveVoid}
        currencyCode={currencyCode}
        now={now}
        canOpen={canNew}
        canEdit={canNew && isOwner}
        busy={tableBusy}
        onOpenRequest={(table) => setDialog({ kind: 'open', table, guestCount: '2', note: '', key: newKey(), phase: 'idle' })}
        onEnterMeal={(mealId) => { discardCart(); setReceipt(null); showMeal(mealId) }}
        onSaveTable={saveTable}
      />
    )
  } else if (!meal || meal.mealId !== view.mealId) body = <div style={s.center}>{t.loading}</div>
  else if (view.kind === 'menu' && meal.state === 'OPEN') {
    body = (
      <>
        {orderPhase === 'unknown' && (
          <div style={{ ...s.banner, ...s.error }}>
            <span>{t.errUnknownResult}</span>
            <button type="button" style={s.bannerBtn} onClick={() => { void submitOrder() }}>{t.retrySame}</button>
          </div>
        )}
        <DiningProductPicker
          t={t}
          meal={meal}
          products={catalog?.products ?? []}
          categories={catalog?.categories ?? []}
          currencyCode={currencyCode}
          cart={cart}
          frozen={orderPhase === 'unknown'}
          submitting={orderPhase === 'submitting'}
          canSubmit={canNew}
          canOverridePrice={isOwner}
          onChange={(barcode, delta, lineId) => { cartKey.current = null; setCart((previous) => {
            const target = lineId ? previous.find((line) => line.id === lineId) : previous.find((line) => line.barcode === barcode && !line.displayName && !line.spice && !line.otherNote && !line.unitPriceOverride)
            if (!target) return delta > 0 ? [...previous, { id: newKey(), barcode, quantity: 1 }] : previous
            return previous.map((line) => line.id === target.id ? { ...line, quantity: Math.max(0, Math.min(999, line.quantity + delta)) } : line).filter((line) => line.quantity > 0)
          }) }}
          onEdit={(id, edits) => {
            cartKey.current = null
            setCart((previous) => previous.map((line) => line.id === id ? {
              ...line,
              displayName: edits.displayName?.trim() || undefined,
              spice: edits.spice || undefined,
              otherNote: edits.otherNote?.trim() || undefined,
              unitPriceOverride: edits.unitPriceOverride,
            } : line))
          }}
          onSubmit={() => { void submitOrder() }}
          onBack={() => {
            if (orderPhase !== 'idle') return
            if (cart.length > 0) setDialog({ kind: 'discard' })
            else showMeal(view.mealId)
          }}
        />
      </>
    )
  } else {
    body = (
      <DiningMealBill
        t={t}
        lang={lang}
        meal={meal}
        currencyCode={currencyCode}
        isOwner={isOwner}
        online={online}
        canAdd={canNew && meal.state === 'OPEN'}
        submittingNotices={submittingNotices}
        receiptMessage={receipt?.mealId === meal.mealId ? receipt.text : null}
        receiptBusy={receiptBusy}
        readOnlyHistory={view.readOnlyHistory}
        onBack={showTables}
        onAdd={() => showMenu(meal.mealId)}
        onPrintMenu={() => {
          try {
            const draft = readMenuDraft(window.localStorage, storeCode, meal.mealId)
            menuPrintDraft.current = draft
            if (menuSegmentMeal.current !== meal.mealId) { setMenuSegmented(false); setMenuLineId(''); menuSegmentMeal.current = meal.mealId }
            if (draft?.body.segment) setMenuSegmented(true)
            setMenuHistory(null)
            void refreshMenuHistory(storeCode, meal.mealId)
            setDialog({ kind: 'menuCheck', phase: draft ? 'unknown' : 'idle' })
          } catch { say('warn', t.menuDraftUnavailable) }
        }}
        onVoidLine={(line) => {
          const origin = meal.batches.find((batch) => batch.kind === 'ORDER' && batch.lines.some((entry) => entry.saleRecordId === line.saleRecordId))
          setDialog({ kind: 'void', line, reason: '', key: newKey(),
            needConfirm: Boolean(line.kitchen && origin?.notice.status === 'UNKNOWN'),
            ...(gate && !gate.reasons.includes('BUSINESS_TYPE_NOT_FOOD') ? { quantity: '1', version: meal.version } : {}),
            kitchenConfirmed: false, phase: 'idle' })
        }}
        onCheckout={() => { void openCheckout(meal, { kind: 'pay', method: 'CASH', amount: meal.unpaidAmount, version: meal.version, key: newKey(), phase: 'idle' }) }}
        onClear={() => setDialog({ kind: 'end', action: 'clear', key: newKey(), phase: 'idle' })}
        onVoidMeal={() => setDialog({ kind: 'end', action: 'voidMeal', key: newKey(), phase: 'idle' })}
        onSubmitNotice={(batch) => { void submitNotice(meal.mealId, batch.id) }}
        onRenotify={(batch, line) => setDialog({ kind: 'renotify', batch: batch.kind === 'ORDER' ? { ...batch, notice: { ...batch.notice, duplicateRisk: true } } : batch, line, reason: '', accepted: false, key: newKey(), phase: 'idle' })}
        onReprintSegment={(batch, line, reason) => setDialog({ kind: 'renotify', batch: { ...batch, notice: { ...batch.notice, duplicateRisk: true } }, line, reason, segment: true, accepted: false, key: newKey(), phase: 'idle' })}
        onPrintReceipt={() => { void printReceipt(meal) }}
        transferLabel={tt.transfer}
        canTransfer={canNew && !view.readOnlyHistory}
        onTransfer={() => {
          if (storeCode) void refreshTables(storeCode)
          setDialog({ kind: 'transfer', targetId: null, kitchenAcknowledged: false, version: meal.version, key: newKey(), phase: 'idle' })
        }}
      />
    )
  }

  const busyDialog = dialog !== null && dialog.kind !== 'discard' && dialog.phase === 'submitting'
  // For these dialogs closing is safe: if the lost request did land, a later attempt
  // with a new key is refused by the server's own state. (Payment has its own flow.)
  const unknownLine = (retry: () => void) => (
    <div style={{ ...s.dWarn, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span>{t.errUnknownResult}</span>
      <button type="button" style={{ ...s.primary, flex: 'none' }} onClick={retry}>{t.retrySame}</button>
      <button
        type="button"
        style={{ ...s.ghost, minHeight: 44 }}
        onClick={() => {
          setDialog(null)
          if (!storeCode) return
          const current = viewRef.current
          if (current.kind === 'tables') void refreshTables(storeCode)
          else void refreshMeal(storeCode, current.mealId)
        }}
      >
        {t.close}
      </button>
    </div>
  )
  /** Information only. It never disables a button: a kitchen notice is not a condition of payment. */
  const kitchenInfo = (template: string, seqs: number[] | undefined) => (seqs && seqs.length > 0
    ? <div style={s.dWarn} data-kitchen-info>{fill(template, { seqs: seqs.join(', ') })}</div>
    : null)

  const tabletPanel = tabletStore && (
          <div hidden={!tabletWorkOpen}>
            <section ref={tabletDialog} tabIndex={-1} style={{ ...s.overlay, zIndex: 45 }} role="dialog" aria-modal="true" aria-label={tabletLabel}
              onKeyDown={event => {
                if (event.key !== 'Tab') return
                const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], summary, [tabindex]'))
                  .filter(element => !element.matches(':disabled') && element.tabIndex >= 0 && element.getClientRects().length > 0)
                const first = focusable[0], last = focusable.at(-1)
                if (!first || !last) { event.preventDefault(); return }
                const active = document.activeElement
                if (event.shiftKey && (active === first || active === event.currentTarget)) {
                  event.preventDefault()
                  last.focus()
                } else if (!event.shiftKey && active === last) {
                  event.preventDefault()
                  first.focus()
                }
              }}>
              <div style={{ ...s.dialog, width: 'min(880px, 94vw)', maxHeight: '90dvh', overflowY: 'auto' }}>
                <button type="button" style={s.ghost} disabled={tabletActionBusy || submittingNotices.size > 0}
                  onClick={() => { setTabletOpen(false); setTabletAutoSelect(false); setTabletOperations(false); tabletNotice?.close() }}>{t.close}</button>
                {tabletNotice && notice && <p role="status">{notice.text}</p>}
                <TabletPendingPanel key={`pending:${tabletStore}`} effectGuardProtocol={1} storeCode={tabletStore}
                  open={tabletWorkOpen} autoSelect={tabletAutoSelect} onActivity={updateTabletActivity} onBusyChange={setTabletActionBusy} tables={tables ?? []}
                  onOpenMeal={(id) => { if (tabletActionBusy || noticeLocks.current.size > 0) return; setTabletOpen(false); setTabletOperations(false); setTabletAutoSelect(false); if (tabletNotice) {
                    tabletNotice.close()
                    router.push(`/desktop/dine-in?${new URLSearchParams({ storeCode: tabletStore, from: 'desktop', tabletMeal: id })}`)
                  } else showMeal(id) }}
                  onNotice={(id, batch, effectAllowed) => { void submitNotice(id, batch, effectAllowed) }}
                  onAccepted={(result, effectAllowed) => { applyMeal(result.meal); void refreshTables(tabletStore); if (!result.replayed) submitNoticeIfPending(result, effectAllowed) }} />
                {tabletOpen && canShowTabletWork && (
                  <button type="button" style={s.ghost} aria-expanded={tabletOperations} onClick={() => setTabletOperations(open => !open)}>
                    {lang === 'en' ? 'Table assignment and session recovery' : lang === 'km' ? 'កំណត់តុ និងស្ដារវគ្គ' : '桌台预绑定与异常会话'}
                  </button>
                )}
                {tabletOpen && canShowTabletWork && tabletOperations && (
                  <TabletDeviceManager key={`devices:${tabletStore}`} storeCode={tabletStore} surface="operations" allowPrebind={tabletIdleEnabled} tables={tables ?? []} />
                )}
              </div>
            </section>
          </div>
        )
  if (tabletNotice) {
    return <>{tabletPanel}{!tabletWorkOpen &&
      <section style={{ ...s.overlay, zIndex: 45 }} role="dialog" aria-modal="true" aria-label={tabletLabel}>
        <div style={s.dialog}>
          <p>{gateProblem ? t.errUnknownResult : (gate && !tabletStore ? t.recoveryOnly : tabletLabel)}</p>
          <button type="button" ref={element => element?.focus()} style={s.ghost} onClick={tabletNotice.close}>{t.close}</button>
        </div>
      </section>}</>
  }

  return (
    <div style={s.root} data-dine-in-root>
      <header style={s.top}>
        <span style={s.topTitle}>{t.title}</span>
        <span style={s.topStore}>{gate?.store.name ?? storeCode ?? ''}</span>
        <span style={s.spacer} />
        {tabletStore && canShowTabletWork && (
          <button type="button" style={s.topBtn} aria-expanded={tabletOpen} onClick={() => setTabletOpen(true)}>
            {tabletLabel}{tabletActivity.count > 0 ? ` · ${tabletActivity.count}` : ''}
          </button>
        )}
        {storeCode && gate?.recoveryAvailable && (
          <button type="button" style={s.topBtn} onClick={() => { void loadGate(storeCode); if (view.kind === 'tables') void refreshTables(storeCode); else void refreshMeal(storeCode, view.mealId) }}>{t.refresh}</button>
        )}
        {storeCode && <button type="button" style={s.topBtn} onClick={backToCashier}>{t.backToCashier}</button>}
      </header>
      <main style={s.main}>
        {banners.map((entry) => <div key={entry.text} style={{ ...s.banner, ...s[entry.tone] }}>{entry.text}</div>)}
        {notice && (
          <div style={{ ...s.banner, ...s[notice.tone] }} role="alert">
            <span style={{ flex: 1 }}>{notice.text}</span>
            <button type="button" style={s.bannerBtn} onClick={() => setNotice(null)}>{t.close}</button>
          </div>
        )}
        {!dialog && gate?.recoveryAvailable && !gate.reasons.includes('BUSINESS_TYPE_NOT_FOOD') && preBillMessage && (
          <div style={{ ...s.banner, ...s.info }}>
            <span role="status" style={{ flex: 1 }}>{preBillMessage}</span>
            {currentPreBill?.check && <button type="button" style={s.bannerBtn} disabled={!online || preBillStatus === 'BUSY'}
              onClick={() => { void printPreBill() }}>{preBillLabels.check}</button>}
          </div>
        )}
        {tabletPanel}
        {body}
      </main>

      {dialog?.kind === 'open' && (
        <div style={s.overlay} role="dialog" aria-modal="true" aria-label={t.openTable}>
          <div style={s.dialog}>
            <div style={s.dTitle}>{t.openTable} · {dialog.table.name}</div>
            <label style={s.label}>{t.guestCount}</label>
            <div style={s.steps}>
              <button type="button" style={s.step} disabled={dialog.phase !== 'idle'} onClick={() => setDialog({ ...dialog, guestCount: String(Math.max(1, (Number.parseInt(dialog.guestCount, 10) || 1) - 1)) })}>−</button>
              <input style={{ ...s.input, textAlign: 'center', fontSize: 22, fontWeight: 900 }} inputMode="numeric" value={dialog.guestCount} disabled={dialog.phase !== 'idle'} aria-label={t.guestCount} onChange={(event) => setDialog({ ...dialog, guestCount: event.target.value.replace(/\D/g, '').slice(0, 3) })} />
              <button type="button" style={s.step} disabled={dialog.phase !== 'idle'} onClick={() => setDialog({ ...dialog, guestCount: String(Math.min(999, (Number.parseInt(dialog.guestCount, 10) || 0) + 1)) })}>+</button>
            </div>
            <label style={s.label}>{t.noteOptional}</label>
            <input style={s.input} value={dialog.note} maxLength={200} disabled={dialog.phase !== 'idle'} aria-label={t.note} onChange={(event) => setDialog({ ...dialog, note: event.target.value })} />
            {dialog.phase === 'unknown' ? unknownLine(() => { void submitOpen(dialog) }) : (
              <div style={s.actions}>
                <button type="button" style={s.ghost} disabled={busyDialog} onClick={() => setDialog(null)}>{t.cancel}</button>
                <button type="button" style={{ ...s.primary, opacity: busyDialog || !(Number.parseInt(dialog.guestCount, 10) >= 1) ? 0.5 : 1 }} disabled={busyDialog || !(Number.parseInt(dialog.guestCount, 10) >= 1)} onClick={() => { void submitOpen(dialog) }}>
                  {busyDialog ? t.paySubmitting : t.confirmOpen}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {dialog?.kind === 'void' && (
        <div style={s.overlay} role="dialog" aria-modal="true" aria-label={t.voidDialogTitle}>
          <div style={s.dialog}>
            <div style={s.dTitle}>{t.voidDialogTitle}</div>
            <div style={s.dText}><strong>{dialog.line.name}</strong> ×{dialog.line.quantity} · {formatMoney(Number(dialog.line.lineAmount), currencyCode)}</div>
            {dialog.quantity === undefined ? <>
              <div style={s.dText}>{t.voidWholeLineOnly}</div>
              <label style={s.label}>{t.voidReason}</label>
              <input style={s.input} value={dialog.reason} maxLength={200} disabled={dialog.phase !== 'idle'} aria-label={t.voidReason} onChange={(event) => setDialog({ ...dialog, reason: event.target.value })} />
            </> : <>
              <label style={s.label} htmlFor="dining-return-quantity">{st.enterReturn}</label>
              <input id="dining-return-quantity" style={s.input} type="number" min="1" max={dialog.line.quantity}
                value={dialog.quantity} disabled={dialog.phase !== 'idle'}
                onChange={event => setDialog({ ...dialog, quantity: event.target.value })} />
              <div style={s.dText}>{st.returnPreview} {formatMoney((Number(dialog.quantity) || 0) * Number(dialog.line.unitPrice), currencyCode)}</div>
            </>}
            {dialog.needConfirm && (
              <>
                <div style={s.dWarn}>{t.kitchenConfirmWhy}</div>
                <label style={s.check}>
                  <input type="checkbox" style={{ width: 22, height: 22 }} checked={dialog.kitchenConfirmed} disabled={dialog.phase !== 'idle'} onChange={(event) => setDialog({ ...dialog, kitchenConfirmed: event.target.checked })} />
                  <span>{t.kitchenConfirmLabel}</span>
                </label>
              </>
            )}
            {dialog.phase === 'unknown' ? unknownLine(() => { void submitVoid(dialog) }) : (() => {
              const quantity = Number(dialog.quantity)
              const valid = dialog.quantity === undefined ? dialog.reason.trim().length > 0
                : Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= dialog.line.quantity
              const ready = valid && (!dialog.needConfirm || dialog.kitchenConfirmed) && !busyDialog
              return (
                <div style={s.actions}>
                  <button type="button" style={s.ghost} disabled={busyDialog} onClick={() => setDialog(null)}>{t.cancel}</button>
                  <button type="button" style={{ ...s.primary, ...s.red, opacity: ready ? 1 : 0.5 }} disabled={!ready} onClick={() => { void submitVoid(dialog) }}>{busyDialog ? t.paySubmitting : t.confirmVoid}</button>
                </div>
              )
            })()}
          </div>
        </div>
      )}

      {dialog?.kind === 'resolveVoid' && (
        <div style={s.overlay} role="dialog" aria-modal="true" aria-label={t.recoverMarkHandled}>
          <div style={s.dialog}>
            <div style={s.dTitle}>{t.recoverMarkHandled} · {fill(t.batchNo, { n: dialog.seq })}</div>
            <div style={s.dText}>{dialog.entry.tableName}{dialog.entry.billNo && ` · ${dialog.entry.billNo}`}</div>
            <div style={s.dText}>{t.recoverConfirmHandled}</div>
            {dialog.phase === 'unknown' ? unknownLine(() => { void submitManualVoidResolution(dialog) }) : (
              <div style={s.actions}>
                <button type="button" style={s.ghost} disabled={busyDialog} onClick={() => setDialog(null)}>{t.cancel}</button>
                <button type="button" style={s.primary} disabled={busyDialog || !online || !canResolveVoid} onClick={() => { void submitManualVoidResolution(dialog) }}>{busyDialog ? t.paySubmitting : t.recoverMarkHandled}</button>
              </div>
            )}
          </div>
        </div>
      )}

      {dialog?.kind === 'findHistory' && (
        <div style={s.overlay} role="dialog" aria-modal="true" aria-label={t.recoverHistory}>
          <form style={s.dialog} onSubmit={(event) => { event.preventDefault(); void submitFindHistory(dialog) }}>
            <div style={s.dTitle}>{t.recoverHistory}</div>
            <label style={s.label} htmlFor="dining-history-bill">{t.billNo}</label>
            <input id="dining-history-bill" style={s.input} value={dialog.billNo} maxLength={128} disabled={busyDialog} onChange={(event) => setDialog({ ...dialog, billNo: event.target.value, phase: 'idle' })} />
            {dialog.phase === 'unknown' && <div style={s.dWarn} role="alert">{t.errUnknownResult}</div>}
            <div style={s.actions}>
              <button type="button" style={s.ghost} disabled={busyDialog} onClick={() => setDialog(null)}>{t.cancel}</button>
              <button type="submit" style={s.primary} disabled={busyDialog || !online || !dialog.billNo.trim()}>{busyDialog ? t.loading : t.recoverHistorySearch}</button>
            </div>
          </form>
        </div>
      )}

      {dialog?.kind === 'renotify' && (
        <div style={s.overlay} role="dialog" aria-modal="true" aria-label={t.renotifyTitle}>
          <div style={s.dialog}>
            <div style={s.dTitle}>{t.renotifyTitle} · {fill(t.batchNo, { n: dialog.batch.seq })}</div>
            {dialog.batch.notice.duplicateRisk ? (
              <>
                <div style={s.dWarn}>{t.renotifyDuplicateWarn}</div>
                <label style={s.check}>
                  <input type="checkbox" style={{ width: 22, height: 22 }} checked={dialog.accepted} disabled={dialog.phase !== 'idle'} onChange={(event) => setDialog({ ...dialog, accepted: event.target.checked })} />
                  <span>{t.renotifyAck}</span>
                </label>
              </>
            ) : <div style={s.dText}>{t.renotifySafe}</div>}
            <label style={s.label}>{t.renotifyReason}</label>
            <input style={s.input} value={dialog.reason} maxLength={200} disabled={dialog.phase !== 'idle' || dialog.segment === true} aria-label={t.renotifyReason} onChange={(event) => setDialog({ ...dialog, reason: event.target.value })} />
            {dialog.phase === 'unknown' ? unknownLine(() => { void submitRenotify(dialog) }) : (() => {
              const ready = dialog.reason.trim().length > 0 && (!dialog.batch.notice.duplicateRisk || dialog.accepted) && !busyDialog
              return (
                <div style={s.actions}>
                  <button type="button" style={s.ghost} disabled={busyDialog} onClick={() => setDialog(null)}>{t.cancel}</button>
                  <button type="button" style={{ ...s.primary, opacity: ready ? 1 : 0.5 }} disabled={!ready} onClick={() => { void submitRenotify(dialog) }}>{busyDialog ? t.paySubmitting : t.confirmRenotify}</button>
                </div>
              )
            })()}
          </div>
        </div>
      )}

      {dialog?.kind === 'menuCheck' && (
        <div style={s.overlay} role="dialog" aria-modal="true" aria-label={t.printMenu}>
          <div style={s.dialog}>
            <div style={s.dTitle}>{t.printMenu}</div>
            <div style={s.dText}>{t.menuCheckTicket}</div>
            {menuSegmented && <>
              <div style={s.dWarn}>{t.menuSplitHint}</div>
              <select style={s.input} aria-label={t.menuSplitPrint} disabled={dialog.phase !== 'idle'} value={menuLineId} onChange={(event) => setMenuLineId(event.target.value)}>
                <option value="">{t.menuSplitPrint}</option>
                {meal?.batches.filter((batch) => batch.kind === 'ORDER').flatMap((batch) => batch.lines).filter((line) => line.status === 'PENDING_PAYMENT').sort((a, b) => a.saleRecordId < b.saleRecordId ? -1 : a.saleRecordId > b.saleRecordId ? 1 : 0).map((line, index, lines) => <option key={line.saleRecordId} value={line.saleRecordId}>{fill(t.ticketSegment, { index: index + 1, total: lines.length })} · {line.name} ×{line.quantity}{line.preparationNote ? ` (${line.preparationNote})` : ''}</option>)}
              </select>
            </>}
            <div style={s.label}>{t.menuSplitHistory}</div>
            <button type="button" style={s.ghost} onClick={() => { if (storeCode && meal) void refreshMenuHistory(storeCode, meal.mealId) }}>{t.menuHistoryRefresh}</button>
            {menuHistory === null ? <div style={s.dText}>{t.menuHistoryUnavailable}</div> : <>
              {menuHistory.truncated && <div style={s.dWarn}>{t.menuHistoryTruncated}</div>}
              {menuHistory.entries.map((entry) => <div key={entry.requestId ?? entry.at} style={s.dText}>{new Date(entry.at).toLocaleString()} · v{entry.mealVersion ?? '?'} · {entry.segment ? `${fill(t.ticketSegment, { index: entry.segment.index, total: entry.segment.total })} · ${meal?.batches.flatMap((batch) => batch.lines).find((line) => line.saleRecordId === entry.segment?.saleRecordId)?.name ?? entry.segment.saleRecordId}` : t.menuCheckTicket} · {noticeStatusText(lang, entry.status)}</div>)}
            </>}
            {dialog.phase === 'unknown' && <div style={s.dWarn}>{t.menuRequestPending}</div>}
            {dialog.phase === 'unknown' ? unknownLine(() => { void submitMenuCheck(dialog) }) : <div style={s.actions}>
              <button type="button" style={s.ghost} disabled={busyDialog} onClick={() => setDialog(null)}>{t.cancel}</button>
              <button type="button" style={s.primary} disabled={busyDialog || (menuSegmented && !menuLineId)} onClick={() => { void submitMenuCheck(dialog) }}>{menuSegmented ? t.menuSplitPrint : t.printMenu}</button>
            </div>}
          </div>
        </div>
      )}

      {dialog?.kind === 'pay' && (
        <div style={s.overlay} role="dialog" aria-modal="true" aria-label={t.payTitle}>
          <div style={s.dialog}>
            <div style={s.dTitle}>{t.payTitle}{meal ? ` · ${meal.table.name}` : ''}</div>
            {dialog.handle && meal?.settlement && (dialog.phase === 'submitting' || (dialog.phase === 'idle' && tenderIsCurrent)) ? (
              <div style={s.dText}>{preBillLabels.gross} <strong>{formatMoney(meal.settlement.quote.grossCents / 100, currencyCode)}</strong></div>
            ) : <>
              <div style={s.label}>{t.due}</div>
              <div style={s.bigAmount}>{formatMoney(Number(dialog.amount), currencyCode)}</div>
            </>}
            {dialog.phase === 'idle' && !tenderIsCurrent ? (
              <div style={s.dWarn}>
                {st.checkoutHeld}
                <button type="button" style={s.ghost} onClick={() => { void recheckPay(dialog) }}>{st.reviewCheckout}</button>
              </div>
            ) : dialog.phase === 'idle' && dialog.editor && meal?.settlement ? (() => {
              const preview = quoteBill(meal.settlement.quote.grossCents, dialog.editor)
              return <>
                <div style={s.seg}>
                  <button style={s.segBtn} type="button" onClick={() => setDialog({ ...dialog, editor: { mode: 'RATE', value: '90' } })}>{st.rate}</button>
                  <button style={s.segBtn} type="button" onClick={() => setDialog({ ...dialog, editor: { mode: 'AMOUNT', value: dialog.amount } })}>{preBillLabels.amountOffer}</button>
                </div>
                <label style={s.label} htmlFor="dining-offer">{dialog.editor.mode === 'RATE' ? st.rateInput : st.amountInput}</label>
                <input id="dining-offer" style={s.input} inputMode="decimal" value={dialog.editor.value}
                  onChange={event => setDialog({ ...dialog, editor: { ...dialog.editor!, value: event.target.value } })} />
                <div style={s.dText}>{preview ? `${st.discount} ${formatMoney(preview.discountCents / 100, currencyCode)} · ${t.due} ${formatMoney(preview.dueCents / 100, currencyCode)}` : st.invalidOffer}</div>
                <div style={s.dText}>{st.notCollectedHint}</div>
                <div style={s.actions}>
                  <button style={s.ghost} type="button" onClick={() => setDialog({ ...dialog, editor: undefined })}>{t.cancel}</button>
                  <button style={s.primary} type="button" disabled={!preview} onClick={() => { void controlPay(dialog, 'OFFER', { offer: dialog.editor }) }}>{st.unpaidAnd} · {st.applyOffer}</button>
                </div>
              </>
            })() : dialog.phase === 'idle' || dialog.phase === 'submitting' ? (
              <>
                {dialog.handle && dialog.phase === 'idle' && <div style={s.actions}>
                  <button style={s.ghost} type="button" onClick={() => setDialog({ ...dialog, editor: meal?.settlement?.offer ?? { mode: 'RATE', value: '90' } })}>
                    {meal?.settlement?.offer ? st.editOffer : st.offer}
                  </button>
                  {meal?.settlement?.offer && <button style={s.ghost} type="button" onClick={() => { void controlPay(dialog, 'OFFER', { offer: null }) }}>{st.unpaidAnd} · {st.cancelOffer}</button>}
                </div>}
                {dialog.handle && meal?.settlement && <>
                  {meal?.settlement?.offer && <div style={s.dText}>
                    {meal.settlement.offer.mode === 'AMOUNT' ? preBillLabels.amountOffer : st.discount}
                    {' '}{formatMoney(-meal.settlement.quote.discountCents / 100, currencyCode)}
                  </div>}
                  <div style={s.label}>{preBillLabels.due}</div>
                  <div style={s.bigAmount}>{formatMoney(Number(dialog.amount), currencyCode)}</div>
                  {gate?.eligible && <>
                    <button type="button" style={s.ghost} disabled={dialog.phase !== 'idle' || preBillStatus === 'BUSY'}
                      onClick={() => { void printPreBill(currentPreBill?.check ? undefined : dialog) }}>
                      {currentPreBill?.check ? preBillLabels.check : preBillLabels.print}
                    </button>
                    {preBillMessage && <div role="status" style={preBillStatus === 'UNKNOWN' || preBillStatus === 'NOT_SENT' ? s.dWarn : s.dText}>{preBillMessage}</div>}
                  </>}
                </>}
                <div style={s.seg}>
                  <button type="button" style={{ ...s.segBtn, ...(dialog.method === 'CASH' ? s.segOn : {}) }} disabled={dialog.phase !== 'idle'}
                    aria-label={dialog.handle && dialog.method !== 'CASH' ? `${st.unpaidAnd} · ${t.payCash}` : undefined} onClick={() => {
                    if (dialog.method === 'CASH') return
                    if (dialog.handle) void controlPay(dialog, 'METHOD', { paymentMethod: 'CASH' })
                    else setDialog({ ...dialog, method: 'CASH' })
                  }}>{dialog.handle && dialog.method !== 'CASH' ? `${st.unpaidAnd} · ${t.payCash}` : t.payCash}</button>
                  <button type="button" style={{ ...s.segBtn, ...(dialog.method === 'KHQR' ? s.segOn : {}), ...(isKhqrSupportedCurrency(currencyCode) ? {} : { opacity: 0.45 }) }} disabled={dialog.phase !== 'idle' || !isKhqrSupportedCurrency(currencyCode)} title={isKhqrSupportedCurrency(currencyCode) ? undefined : t.payKhqrUnsupported}
                    aria-label={dialog.handle && dialog.method !== 'KHQR' ? `${st.unpaidAnd} · ${t.payKhqr}` : undefined} onClick={() => {
                    if (dialog.method === 'KHQR') return
                    if (dialog.handle) void controlPay(dialog, 'METHOD', { paymentMethod: 'KHQR' })
                    else setDialog({ ...dialog, method: 'KHQR' })
                  }}>{dialog.handle && dialog.method !== 'KHQR' ? `${st.unpaidAnd} · ${t.payKhqr}` : t.payKhqr}</button>
                </div>
                {dialog.phase === 'idle' && <div style={s.dText}>{dialog.method === 'KHQR' ? t.payKhqrHint : t.payCashHint}</div>}
                {dialog.handle && dialog.phase === 'idle' && <div style={s.dText}>{st.notCollectedHint}</div>}
                {kitchenInfo(t.pendingNoticesInfo, meal?.noSendEvidence.orderSeqs)}
                {kitchenInfo(t.pendingCookingLate, meal?.uncertainCookingSeqs)}
                {meal?.batches.some((batch) => batch.notice.planIncomplete) && <div style={s.dWarn}>{t.printPlanIncomplete}</div>}
                {kitchenInfo(t.voidNoticePending, meal?.noSendEvidence.voidSeqs)}
                <div style={s.actions}>
                  <button type="button" style={s.ghost} disabled={dialog.phase !== 'idle'} onClick={() => {
                    if (dialog.handle) void controlPay(dialog, 'RELEASE')
                    else setDialog(null)
                  }}>{dialog.handle ? st.returnUnpaid : t.cancel}</button>
                  <button type="button" style={{ ...s.primary, ...s.green, opacity: dialog.phase === 'idle' ? 1 : 0.5 }} disabled={dialog.phase !== 'idle'} onClick={() => { void submitPay(dialog) }}>
                    {dialog.phase === 'submitting' ? t.paySubmitting : fill(t.confirmReceived, { amount: formatMoney(Number(dialog.amount), currencyCode) })}
                  </button>
                </div>
              </>
            ) : dialog.phase === 'recovered' ? (
              <div>
                <div style={s.dWarn}>{st.checkoutHeld}</div>
                {!dialog.handle && gate?.role !== 'OWNER' ? null : !dialog.handle ? <button style={s.primary} type="button" onClick={() => {
                  try {
                    const handle = crypto.randomUUID()
                    window.sessionStorage.setItem(checkoutStorageKey(storeCode!, meal!.mealId), handle)
                    void controlPay({ ...dialog, handle }, 'RECLAIM')
                  } catch { say('warn', st.checkoutHeld) }
                }}>{st.confirmReview}</button> : <>
                <label style={s.label} htmlFor="dining-paid-at">{st.receivedAt}</label>
                <input id="dining-paid-at" type="datetime-local" step="1" style={s.input} value={dialog.receivedAt ?? ''}
                  onChange={event => setDialog({ ...dialog, receivedAt: event.target.value })} />
                <div style={s.actions}>
                  <button style={s.ghost} type="button" onClick={() => { void controlPay(dialog, 'RELEASE') }}>{st.returnUnpaid}</button>
                  <button style={s.primary} type="button" disabled={!dialog.handle || !dialog.receivedAt || !Number.isFinite(Date.parse(dialog.receivedAt))} onClick={() => { void submitPay(dialog) }}>{st.confirmVerified}</button>
                </div></>}
              </div>
            ) : dialog.phase === 'unknown' ? (
              <div style={s.dWarn}>{t.payUnknown}</div>
            ) : dialog.phase === 'unknownOffline' ? (
              <>
                <div style={s.dWarn}>{t.payUnknownOffline}</div>
                <button type="button" style={{ ...s.primary, flex: 'none' }} onClick={() => { void recheckPay(dialog) }}>{t.payCheckAgain}</button>
              </>
            ) : (
              <>
                <div style={s.dWarn}>{t.payResend}</div>
                <div style={s.actions}>
                  <button type="button" style={s.ghost} onClick={() => setDialog(null)}>{t.cancel}</button>
                  <button type="button" style={{ ...s.primary, ...s.green }} onClick={() => { void submitPay(dialog) }}>{fill(t.confirmReceived, { amount: formatMoney(Number(dialog.amount), currencyCode) })}</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {dialog?.kind === 'end' && (
        <div style={s.overlay} role="dialog" aria-modal="true" aria-label={dialog.action === 'clear' ? t.clearTable : t.voidMeal}>
          <div style={s.dialog}>
            <div style={s.dTitle}>{dialog.action === 'clear' ? t.clearTable : t.voidMeal}{meal ? ` · ${meal.table.name}` : ''}</div>
            <div style={s.dText}>{dialog.action === 'clear' ? t.clearConfirm : t.voidMealConfirm}</div>
            {dialog.phase !== 'unknown' && kitchenInfo(t.voidNoticePending, meal?.noSendEvidence.voidSeqs)}
            {dialog.phase === 'unknown' ? unknownLine(() => { void submitEnd(dialog) }) : (
              <div style={s.actions}>
                <button type="button" style={s.ghost} disabled={busyDialog} onClick={() => setDialog(null)}>{t.cancel}</button>
                <button type="button" style={{ ...s.primary, ...(dialog.action === 'clear' ? s.green : s.red), opacity: busyDialog ? 0.5 : 1 }} disabled={busyDialog} onClick={() => { void submitEnd(dialog) }}>
                  {busyDialog ? t.paySubmitting : dialog.action === 'clear' ? t.clearTable : t.voidMeal}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {dialog?.kind === 'transfer' && meal && view.kind !== 'tables' && meal.mealId === view.mealId && (
        <DiningTransferDialog
          t={tt}
          unknownText={t.errUnknownResult}
          retrySameText={t.retrySame}
          closeText={t.close}
          meal={meal}
          tables={tables}
          targetId={dialog.targetId}
          kitchenAcknowledged={dialog.kitchenAcknowledged}
          tabletConfigured={tabletActivity.configured}
          online={online}
          phase={dialog.phase}
          onSelect={(tableId) => setDialog({ ...dialog, targetId: tableId })}
          onAcknowledge={(value) => setDialog({ ...dialog, kitchenAcknowledged: value })}
          onCancel={() => setDialog(null)}
          onSubmit={() => { void submitTransfer(dialog) }}
          onCloseUnknown={() => {
            setDialog(null)
            if (storeCode) { void refreshMeal(storeCode, view.mealId, true); void refreshTables(storeCode) }
          }}
        />
      )}

      {dialog?.kind === 'discard' && view.kind !== 'tables' && (
        <div style={s.overlay} role="dialog" aria-modal="true" aria-label={t.thisBatch}>
          <div style={s.dialog}>
            <div style={s.dText}>{t.discardCartConfirm}</div>
            <div style={s.actions}>
              <button type="button" style={s.ghost} onClick={() => setDialog(null)}>{t.cancel}</button>
              <button type="button" style={{ ...s.primary, ...s.red }} onClick={() => { setDialog(null); discardCart(); showMeal(view.mealId) }}>{t.viewBill}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
