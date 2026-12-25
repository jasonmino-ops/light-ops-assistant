'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { apiFetch } from '@/lib/api'
import { isPosUnauthorized, posDeviceHeaders } from '@/lib/desktop-pos-client'
import { useLocale } from '@/app/components/LangProvider'
import { useWorkMode } from '@/app/components/WorkModeProvider'
import LangToggleBtn from '@/app/components/LangToggleBtn'
import OrderDetailSheet from '@/app/components/OrderDetailSheet'
import CheckoutSheet from '@/app/components/CheckoutSheet'
import { formatMoney } from '@/lib/currency'
import { readManagementReturnHref } from '@/lib/management-navigation'
import { displayRecordLines } from '@/lib/records-display'

// ─── Types ────────────────────────────────────────────────────────────────────

type SaleType = 'SALE' | 'REFUND'

type RecordItem = {
  id: string
  recordNo: string
  orderNo: string | null
  diningMealId?: string
  confirmedDiningPayment?: number
  tableName?: string | null
  diningStaffScope?: boolean
  createdAt: string
  storeName: string
  operatorDisplayName: string
  productNameSnapshot: string
  specSnapshot: string | null
  quantity: number
  unitPrice: number
  lineAmount: number
  sellingUnitName?: string
  sellingUnitType?: 'MAIN' | 'AUX'
  sellingConversionFactor?: number
  baseQuantity?: number
  saleType: SaleType
  status?: string
  refundReason: string | null
  remark?: string | null
  paymentMethod?: 'CASH' | 'KHQR' | 'MEMBER_BALANCE' | null
  paymentStatus?: string | null
  source?: 'SALE_RECORD' | 'CUSTOMER_ORDER'
  saleRecordSource?: string | null
  offlineOrderId?: string | null
  offlineCreatedAtClientTimestamp?: string | null
  offlineSyncedAt?: string | null
  offlineSyncStatus?: string | null
  inventoryException?: string | null
  // 送货/上门（仅 CUSTOMER_ORDER 行）
  isDelivery?: boolean
  customerPhone?: string | null
  deliveryAddress?: string | null
  deliveryLat?: number | null
  deliveryLng?: number | null
  mapUrl?: string | null
}

type Summary = {
  saleCount: number
  refundCount: number
  netAmount: number
  cashSaleAmount?: number
  khqrSaleAmount?: number
  deliveryCount?: number
  deliveryAmount?: number
}

type ApiResponse = {
  total: number
  paginationTotal?: number
  page: number
  pageSize: number
  items: RecordItem[]
  diningOrderRows?: Record<string, RecordItem[]>
  summary: Summary
  desktopStore?: {
    storeCode: string
    storeName: string
    currencyCode?: string | null
    businessType?: string
  } | null
}

type OrderGroup = {
  kind: 'order'
  key: string
  orderNo: string
  canonicalOrderNo: string | null
  tableName?: string | null
  diningStaffScope?: boolean
  createdAt: string
  storeName: string
  operatorDisplayName: string
  items: RecordItem[]
  totalAmount: number
  confirmedDiningPayment?: number
  paymentMethod?: 'CASH' | 'KHQR' | 'MEMBER_BALANCE' | null
  paymentStatus?: string | null
  source?: 'SALE_RECORD' | 'CUSTOMER_ORDER'
  saleRecordSource?: string | null
  offlineOrderId?: string | null
  offlineCreatedAtClientTimestamp?: string | null
  offlineSyncedAt?: string | null
  offlineSyncStatus?: string | null
  inventoryException?: string | null
  remark?: string | null
  // 送货/上门摘要
  isDelivery?: boolean
  customerPhone?: string | null
  deliveryAddress?: string | null
  mapUrl?: string | null
}

type RefundEntry = {
  kind: 'refund'
  item: RecordItem
}

type DisplayEntry = OrderGroup | RefundEntry

// ─── Utils ────────────────────────────────────────────────────────────────────

function todayStr() {
  return new Date().toISOString().slice(0, 10)
}

function sevenDaysAgoStr() {
  const d = new Date()
  d.setDate(d.getDate() - 6) // inclusive of today = 7 days
  return d.toISOString().slice(0, 10)
}

function yesterdayStr() {
  const d = new Date()
  d.setDate(d.getDate() - 1)
  return d.toISOString().slice(0, 10)
}

function fmtTime(iso: string) {
  return new Date(iso).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function fmtAmount(n: number) {
  return n < 0 ? `-${formatMoney(Math.abs(n))}` : formatMoney(n)
}

function fmtCurrencyAmount(n: number, currencyCode?: string | null) {
  return n < 0 ? `-${formatMoney(Math.abs(n), currencyCode)}` : formatMoney(n, currencyCode)
}

const ORDER_COLORS = ['#1677ff', '#52c41a', '#fa8c16', '#722ed1']

const managementRecordsStyles = `
  .management-records .management-records-row { display: none; }
  .management-records .management-records-cell-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  @media (min-width: 900px) {
    .management-records .management-records-header,
    .management-records .management-records-body {
      box-sizing: border-box;
      max-width: 1440px !important;
      padding-inline: 24px !important;
    }
    .management-records .management-records-filters {
      flex-flow: row wrap !important;
      align-items: center;
      justify-content: flex-start;
    }
    .management-records .management-records-filters > div { min-width: 0; }
    .management-records .management-records-filters > div > button {
      flex: 0 0 auto !important;
      padding-inline: 10px !important;
    }
    .management-records .management-records-filters > form { flex: 0 1 310px; }
    .management-records .management-records-card { display: none !important; }
    .management-records .management-records-row {
      display: grid;
      grid-template-columns: minmax(8rem, .9fr) minmax(7rem, .85fr) minmax(9rem, 2fr) minmax(5rem, .75fr) minmax(5rem, .75fr) minmax(5rem, .65fr) 7.4rem;
      align-items: center;
      gap: 12px;
      padding: 10px 14px;
      border: 1px solid var(--border, #e2e8f0);
      border-top: 0;
      background: var(--card, #fff);
      font-size: 13px;
      line-height: 1.45;
      overflow-wrap: anywhere;
    }
    .management-records .management-records-columns {
      border-top: 1px solid var(--border, #e2e8f0);
      border-radius: 12px 12px 0 0;
      background: #f8fafc;
      color: var(--muted, #64748b);
      font-weight: 700;
    }
    .management-records .management-records-product { min-width: 0; }
    .management-records .management-records-product > strong {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .management-records .management-records-product > small {
      display: block;
      color: var(--muted, #64748b);
    }
    .management-records .management-records-item-disclosure { margin-top: 4px; }
    .management-records .management-records-item-disclosure > summary { cursor: pointer; }
    .management-records .management-records-money {
      text-align: right;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }
    .management-records .management-records-actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .management-records .management-records-detail {
      min-height: 30px;
      padding: 4px 9px;
      border: 1px solid #bfdbfe;
      border-radius: 8px;
      color: #1d4ed8;
      background: #eff6ff;
      font: inherit;
      font-weight: 700;
      cursor: pointer;
    }
  }
`

type RecordsColumnLabels = { time: string; table: string; product: string; method: string; status: string; total: string; detail: string; staff: string }

function buildItemSummary(items: RecordItem[]): string {
  return items.map((i) => `${i.productNameSnapshot}×${i.quantity}`).join('、')
}

// 堂食整行退菜：销售行状态变为 CANCELLED 但仍挂在餐次下，金额原样保留。
// 餐次还有未退行时不计入列表合计；整餐全退时保留原行，仍按已取消展示。
function isVoidedDiningLine(item: RecordItem): boolean {
  return item.saleType === 'SALE' && !!item.diningMealId && item.status === 'CANCELLED'
}

function buildEntries(items: RecordItem[]): DisplayEntry[] {
  const groupMap = new Map<string, OrderGroup>()
  const refunds: RefundEntry[] = []
  const liveDiningMeals = new Set(
    items.filter((i) => i.saleType === 'SALE' && i.diningMealId && i.status !== 'CANCELLED').map((i) => i.diningMealId!),
  )

  for (const item of items) {
    if (isVoidedDiningLine(item) && liveDiningMeals.has(item.diningMealId!)) continue
    if (item.saleType === 'SALE') {
      const orderNo = item.orderNo ?? item.recordNo
      const key = item.diningMealId ? 'dining:' + item.diningMealId : 'order:' + orderNo
      if (!groupMap.has(key)) {
        groupMap.set(key, {
          kind: 'order',
          key,
          orderNo,
          canonicalOrderNo: item.orderNo,
          tableName: item.tableName,
          diningStaffScope: item.diningStaffScope,
          createdAt: item.createdAt,
          storeName: item.storeName,
          operatorDisplayName: item.operatorDisplayName,
          items: [],
          totalAmount: 0,
          confirmedDiningPayment: item.confirmedDiningPayment,
          paymentMethod: item.paymentMethod ?? null,
          paymentStatus: item.paymentStatus ?? null,
          source: item.source,
          saleRecordSource: item.saleRecordSource ?? null,
          offlineOrderId: item.offlineOrderId ?? null,
          offlineCreatedAtClientTimestamp: item.offlineCreatedAtClientTimestamp ?? null,
          offlineSyncedAt: item.offlineSyncedAt ?? null,
          offlineSyncStatus: item.offlineSyncStatus ?? null,
          inventoryException: item.inventoryException ?? null,
          remark: item.remark ?? null,
          isDelivery:      item.isDelivery ?? false,
          customerPhone:   item.customerPhone   ?? null,
          deliveryAddress: item.deliveryAddress ?? null,
          mapUrl:          item.mapUrl          ?? null,
        })
      }
      const g = groupMap.get(key)!
      g.items.push(item)
      g.totalAmount += item.lineAmount
    } else {
      refunds.push({ kind: 'refund', item })
    }
  }

  const all: DisplayEntry[] = [...groupMap.values(), ...refunds]
  all.sort((a, b) => {
    const at = a.kind === 'order' ? a.createdAt : a.item.createdAt
    const bt = b.kind === 'order' ? b.createdAt : b.item.createdAt
    return bt.localeCompare(at)
  })
  return all
}

// ─── Page ─────────────────────────────────────────────────────────────────────

const PAGE_SIZE = 50
type RangePreset = 'TODAY' | 'YESTERDAY' | 'WEEK' | 'CUSTOM' | 'ALL'
export default function RecordsPage() {
  const { t, lang } = useLocale()
  const router = useRouter()
  const searchParams = useSearchParams()
  const {
    realRole,
    isOwnerInStaffMode,
    storeName: contextStoreName,
    storeCode: contextStoreCode,
    businessType,
    tenantName: contextTenantName,
    currencyCode: contextCurrencyCode,
  } = useWorkMode()
  const today = todayStr()
  const desktopStoreCode = searchParams.get('from') === 'desktop' ? searchParams.get('storeCode')?.trim() ?? '' : ''
  const isDesktopRecords = !!desktopStoreCode
  const desktopReturnTo = searchParams.get('returnTo')?.trim()
  const desktopLang = searchParams.get('lang')?.trim()
  const managementReturnHref = desktopStoreCode
    ? `/management?from=desktop&storeCode=${encodeURIComponent(desktopStoreCode)}`
    : '/management?from=desktop'
  const returnsToManagement = desktopReturnTo === managementReturnHref
  // ES-MANAGEMENT-CENTER-P5-01 FIELD corrective: Management-origin navigation
  // (Browser or Desktop) returns from the same top-left control as the other
  // Management destinations. Other entry points keep their existing behaviour.
  const managementOriginHref = readManagementReturnHref(searchParams.toString())
  const cashierReturnHref = desktopReturnTo
    || (desktopStoreCode
      ? `/desktop/pos?${new URLSearchParams({
          storeCode: desktopStoreCode,
          ...(desktopLang ? { lang: desktopLang } : {}),
        }).toString()}`
      : '/desktop/pos')

  const [rangePreset, setRangePreset] = useState<RangePreset>('TODAY')
  const [dateFrom, setDateFrom] = useState(today)
  const [dateTo, setDateTo] = useState(today)
  const [saleTypeFilter, setSaleTypeFilter] = useState<'ALL' | SaleType>('ALL')
  const [tableInput, setTableInput] = useState('')
  const [tableSearch, setTableSearch] = useState('')
  const [avatarFailed, setAvatarFailed] = useState(false)
  const [desktopCurrencyCode, setDesktopCurrencyCode] = useState<string | null>(null)
  const [desktopRecordStore, setDesktopRecordStore] = useState<{ code: string; businessType?: string } | null>(null)
  const currencyCode = isDesktopRecords ? desktopCurrencyCode : contextCurrencyCode

  const [allItems, setAllItems] = useState<RecordItem[]>([])
  const [loadedRows, setLoadedRows] = useState(0)
  const [summary, setSummary] = useState<Summary | null>(null)
  const [desktopResolvedStoreName, setDesktopResolvedStoreName] = useState<string | null>(null)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [loadedQuery, setLoadedQuery] = useState('')

  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedOrderNo, setSelectedOrderNo] = useState<string | null>(null)
  const [checkoutOrder, setCheckoutOrder] = useState<{ orderNo: string; totalAmount: number } | null>(null)
  const recordsRequest = useRef(0)
  const replacingRecords = useRef(false)
  const foodRecords = isDesktopRecords
    ? desktopRecordStore?.code === desktopStoreCode && desktopRecordStore.businessType === 'FOOD'
    : businessType === 'FOOD'
  const activeTableSearch = foodRecords ? tableSearch : ''
  const queryKey = JSON.stringify([isDesktopRecords ? desktopStoreCode : 'account', dateFrom, dateTo, saleTypeFilter, activeTableSearch])

  // ── Fetch ──────────────────────────────────────────────────────────────────

  const fetchRecords = useCallback(
    async (targetPage: number, append: boolean) => {
      const requestId = ++recordsRequest.current
      if (!append) replacingRecords.current = true
      append ? setLoadingMore(true) : setLoading(true)
      setError(null)

      const params = new URLSearchParams({
        dateFrom,
        dateTo,
        page: String(targetPage),
        pageSize: String(PAGE_SIZE),
        view: 'orders',
      })
      if (activeTableSearch) params.set('tableSearch', activeTableSearch)
      if (saleTypeFilter !== 'ALL') params.set('saleType', saleTypeFilter)
      if (isDesktopRecords) {
        params.set('storeCode', desktopStoreCode)
        params.set('from', 'desktop')
      }

      try {
        const startedAt = performance.now()
        const res = await apiFetch(`/api/records?${params}`, isDesktopRecords ? {
          headers: posDeviceHeaders(desktopStoreCode),
        } : undefined)
        const unauthorizedBody = !res.ok ? await res.clone().json().catch(() => null) : null
        if (recordsRequest.current !== requestId) return
        if (isPosUnauthorized(unauthorizedBody, res.status)) {
          setLoadedQuery('')
          setError('本 POS 电脑尚未授权，请回到电脑收银台先授权本机。')
          return
        }
        if (!res.ok) {
          setLoadedQuery('')
          setError(t('records.loadFailed'))
          return
        }
        const data: ApiResponse = await res.json()
        if (recordsRequest.current !== requestId) return
        const displayItems = displayRecordLines(data.items, data.diningOrderRows)
        setAllItems((prev) => {
          if (!append) return displayItems
          const seen = new Set(prev.map(row => row.id))
          return [...prev, ...displayItems.filter(row => !seen.has(row.id))]
        })
        setLoadedRows((previous) => (append ? previous : 0) + data.items.filter(item => item.source !== 'CUSTOMER_ORDER').length)
        if (!append) setSummary(data.summary)
        if (!append) {
          setDesktopResolvedStoreName(data.desktopStore?.storeName ?? null)
          setDesktopCurrencyCode(data.desktopStore?.currencyCode ?? null)
          setDesktopRecordStore(data.desktopStore ? { code: data.desktopStore.storeCode, businessType: data.desktopStore.businessType } : null)
        }
        setTotal(data.paginationTotal ?? data.total)
        setPage(data.page)
        setLoadedQuery(queryKey)
        console.info('[records] fetch', Math.round(performance.now() - startedAt), 'ms')
      } catch {
        if (recordsRequest.current === requestId) setError(t('common.networkError'))
      } finally {
        if (recordsRequest.current === requestId) {
          if (!append) replacingRecords.current = false
          setLoading(false)
          setLoadingMore(false)
        }
      }
    },
    [dateFrom, dateTo, saleTypeFilter, isDesktopRecords, desktopStoreCode, activeTableSearch, queryKey],
  )

  useEffect(() => {
    fetchRecords(1, false)
  }, [fetchRecords])

  function handleLoadMore() {
    if (loadedQuery !== queryKey || replacingRecords.current || loading || loadingMore) return
    fetchRecords(page + 1, true)
  }

  function applyRangePreset(next: RangePreset) {
    setRangePreset(next)
    if (next === 'TODAY') {
      setDateFrom(today)
      setDateTo(today)
    } else if (next === 'YESTERDAY') {
      const y = yesterdayStr()
      setDateFrom(y)
      setDateTo(y)
    } else if (next === 'WEEK') {
      setDateFrom(sevenDaysAgoStr())
      setDateTo(today)
    } else if (next === 'ALL') {
      setDateFrom('2020-01-01')
      setDateTo(today)
    }
  }

  const wideLayout = Boolean(managementOriginHref) && foodRecords
  const columns = {
    time: t('records.transactionTime'),
    table: t('records.tableName'),
    product: t('order.labelProduct'),
    method: t('order.labelPayMethod'),
    status: t('order.labelPayStatus'),
    total: t('order.labelTotal'),
    detail: t('order.detail'),
    staff: t('records.diningStaffScope'),
  }
  const isCurrentQuery = loadedQuery === queryKey
  const entries = isCurrentQuery ? buildEntries(allItems) : []
  const hasMore = isCurrentQuery && loadedRows < total
  const currentSummary = isCurrentQuery ? summary : null
  const displayStoreName = isDesktopRecords
    ? (desktopResolvedStoreName ?? allItems[0]?.storeName ?? desktopStoreCode)
    : (contextStoreName ?? contextTenantName ?? 'E-Shop')
  const storeInitial = displayStoreName.trim().slice(0, 1).toUpperCase() || '店'
  const avatarStoreCode = isDesktopRecords ? desktopStoreCode : contextStoreCode
  const storeAvatarUrl = avatarStoreCode && !avatarFailed ? `/api/public/stores/${avatarStoreCode}/banner` : null
  const customerOrderAmount = entries.reduce((sum, entry) => (
    entry.kind === 'order' && entry.source === 'CUSTOMER_ORDER' ? sum + entry.totalAmount : sum
  ), 0)
  const refundAmount = allItems
    .filter((item) => item.saleType === 'REFUND')
    .reduce((sum, item) => sum + Math.abs(item.lineAmount), 0)

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <main className={wideLayout ? 'management-records' : undefined} style={{ ...s.page, ...(isDesktopRecords ? s.pageDesktop : {}) }}>
      {wideLayout && <style>{managementRecordsStyles}</style>}
      <style>{`@keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.4} }`}</style>

      {managementOriginHref && (
        <a
          href={managementOriginHref}
          style={s.managementBackLink}
          onClick={(event) => {
            event.preventDefault()
            router.push(managementOriginHref)
          }}
        >
          ‹ {t('records.backToManagement')}
        </a>
      )}

      <div className="management-records-header" style={{ ...s.recordsHeader, ...(isDesktopRecords ? s.recordsHeaderDesktop : {}) }}>
        <div style={s.brandLeft}>
          <span style={s.brandAvatar}>
            {storeAvatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={storeAvatarUrl} alt={displayStoreName} style={s.brandAvatarImg} onError={() => setAvatarFailed(true)} />
            ) : (
              storeInitial
            )}
          </span>
          <div style={s.brandText}>
            <div style={s.brandTitle}>{displayStoreName}</div>
            <div style={s.brandSub}>{t('records.workbenchSub')}</div>
          </div>
        </div>
        <div style={s.headerTools}>
          <LangToggleBtn />
          {isDesktopRecords && !managementOriginHref && (
            <a
              href={cashierReturnHref}
              style={s.desktopBackLink}
              onClick={(event) => {
                event.preventDefault()
                router.push(cashierReturnHref)
              }}
            >
              {returnsToManagement ? t('records.backToManagement') : t('records.backToCashier')}
            </a>
          )}
          {realRole === 'OWNER' && (
            <span style={s.modeTag}>
              {isOwnerInStaffMode ? t('home.modeLabelStaff') : t('home.modeLabelOwner')}
            </span>
          )}
        </div>
      </div>

      <div className="management-records-body" style={{ ...s.body, ...(isDesktopRecords ? s.bodyDesktop : {}) }}>
        {/* ── Summary hero ── */}
        <div style={s.heroCard}>
          <div style={s.heroTopRow}>
            <div>
              <div style={s.heroEyebrow}>{t('records.todayOverview')}</div>
              <div style={s.heroTitle}>{t('records.title')}</div>
            </div>
            <span style={s.heroDate}>{dateFrom === dateTo ? dateFrom : `${dateFrom} — ${dateTo}`}</span>
          </div>

          {!isCurrentQuery && loading ? (
            <div style={s.heroSkeletonWrap}>
              <div style={{ ...s.heroSkeleton, width: '42%', height: 42 }} />
              <div style={{ ...s.heroSkeleton, width: '88%', height: 14 }} />
              <div style={{ ...s.heroSkeleton, width: '72%', height: 14 }} />
            </div>
          ) : currentSummary ? (
            <>
              <div style={s.heroAmount}>{fmtCurrencyAmount(currentSummary.netAmount ?? 0, currencyCode)}</div>
              <div style={s.heroMetricGrid}>
                <Metric label={t('records.saleCount')} value={`${currentSummary.saleCount ?? 0}${t('records.unit')}`} />
                <Metric label={t('records.refundAmount')} value={fmtCurrencyAmount(refundAmount, currencyCode)} tone="red" />
                <Metric label={t('records.cashSale')} value={fmtCurrencyAmount(currentSummary.cashSaleAmount ?? 0, currencyCode)} />
                <Metric label={t('records.khqrSale')} value={fmtCurrencyAmount(currentSummary.khqrSaleAmount ?? 0, currencyCode)} />
                <Metric label={t('records.customerOrderAmount')} value={fmtCurrencyAmount(customerOrderAmount, currencyCode)} />
              </div>
            </>
          ) : null}
        </div>

        {/* ── Filter card ── */}
        <div className="management-records-filters" style={s.filterCard}>
          <div style={s.rangeRow}>
            {(['TODAY', 'YESTERDAY', 'WEEK', 'CUSTOM', 'ALL'] as const).map((preset) => (
              <button
                key={preset}
                type="button"
                style={{ ...s.rangePill, ...(rangePreset === preset ? s.rangePillActive : {}) }}
                onClick={() => applyRangePreset(preset)}
              >
                {t(`records.range${preset}`)}
              </button>
            ))}
          </div>

          {rangePreset === 'CUSTOM' && (
            <div style={s.dateRow}>
              <input
                type="date"
                style={s.dateInput}
                value={dateFrom}
                max={dateTo}
                onChange={(e) => {
                  setRangePreset('CUSTOM')
                  setDateFrom(e.target.value)
                }}
              />
              <span style={s.dateSep}>—</span>
              <input
                type="date"
                style={s.dateInput}
                value={dateTo}
                min={dateFrom}
                onChange={(e) => {
                  setRangePreset('CUSTOM')
                  setDateTo(e.target.value)
                }}
              />
            </div>
          )}

          <div style={s.pillRow}>
            {(['ALL', 'SALE', 'REFUND'] as const).map((f) => (
              <button
                key={f}
                style={{ ...s.pill, ...(saleTypeFilter === f ? s.pillActive : {}) }}
                onClick={() => setSaleTypeFilter(f)}
              >
                {f === 'ALL' ? t('records.filterAll') : f === 'SALE' ? t('records.filterSale') : t('records.filterRefund')}
              </button>
            ))}
          </div>
          {foodRecords && (
            <form style={s.tableSearch} role="search" onSubmit={(event) => {
              event.preventDefault()
              setTableSearch(tableInput.trim())
            }}>
              <input type="search" style={s.tableInput} value={tableInput} maxLength={40}
                aria-label={t('records.tableName')} placeholder={t('records.tableSearch')}
                onChange={(event) => {
                  setTableInput(event.target.value)
                  if (!event.target.value.trim()) setTableSearch('')
                }}
              />
              <button style={{ ...s.pill, flex: '0 0 auto', paddingInline: 12 }} type="submit">{t('records.search')}</button>
            </form>
          )}
        </div>

        {/* ── List ── */}
        <div style={s.listTitleRow}>
          <div>
            <div style={s.listTitle}>{t('records.listTitle')}</div>
            {isCurrentQuery && <div style={s.listSub}>{total} {t('records.unit')}</div>}
          </div>
          {(currentSummary?.deliveryCount ?? 0) > 0 && (
            <span style={s.deliveryStatTag}>{t('records.deliveryTag')} · {currentSummary?.deliveryCount ?? 0}{t('records.unit')}</span>
          )}
        </div>

        {loading && (
          <div style={s.skeletonWrap}>
            {[96, 86, 96, 86].map((h, i) => (
              <div key={i} style={{ ...s.skeletonCard, height: h }} />
            ))}
          </div>
        )}
        {error && <div style={s.errorText}>{error}</div>}

        {!loading && !error && entries.length === 0 && (
            <div style={s.emptyState}>
            <div style={s.emptyIcon}>□</div>
            <div style={s.emptyTitle}>{rangePreset === 'TODAY' ? t('records.emptyToday') : t('records.empty')}</div>
            <a href="/sale" style={s.emptyAction}>{t('records.goSale')}</a>
          </div>
        )}

        {wideLayout && entries.length > 0 && (
          <div className="management-records-row management-records-columns" aria-hidden="true">
            <span>{columns.time}</span>
            <span>{columns.table}</span>
            <span>{columns.product}</span>
            <span>{columns.method}</span>
            <span>{columns.status}</span>
            <span className="management-records-money">{columns.total}</span>
            <span>{columns.detail}</span>
          </div>
        )}
        {entries.map((entry, i) =>
          entry.kind === 'order' ? (
            <OrderCard
              key={entry.key}
              group={entry}
              wideLayout={wideLayout}
              columns={columns}
              showDiningInfo={foodRecords}
              index={i}
              tagSale={t('records.tagSale')}
              kindItems={t('records.kindItems')}
              checkoutBtn={t('sale.checkoutBtn')}
              payLabels={{
                cash: t('records.cashSale'),
                khqr: t('records.khqrSale'),
                memberBalance: t('records.memberBalanceSale'),
                pending: t('records.payPending'),
                paid: t('records.payPaid'),
                cancelled: t('records.payCancelled'),
                unknown: t('records.paymentUnknown'),
              }}
              sourceLabels={{
                customerOrderTag: t('records.customerOrderTag'),
                customerOrder: t('records.customerOrderSource'),
                cashier: t('records.cashierSource'),
                mpos: t('records.mposSource'),
                delivery: t('records.deliveryTag'),
                khqrFallback: t('records.khqrFallback'),
                offlineSynced: t('records.offlineSynced'),
                offlineSaleTime: t('records.offlineSaleTime'),
                offlineSyncedAt: t('records.offlineSyncedAt'),
                inventoryException: t('records.inventoryException'),
                map: t('records.deliveryMap'),
                itemUnit: t('records.itemUnit'),
              }}
              currencyCode={currencyCode}
              onOpen={() => {
                if (!entry.canonicalOrderNo) {
                  setError('该历史记录没有可验证的订单号，无法查看详情或补打。')
                  return
                }
                setSelectedOrderNo(entry.canonicalOrderNo)
              }}
              onCheckout={entry.paymentMethod === null && entry.paymentStatus !== 'UNKNOWN' && entry.canonicalOrderNo
                ? () => setCheckoutOrder({ orderNo: entry.canonicalOrderNo!, totalAmount: entry.totalAmount })
                : undefined}
            />
          ) : (
            <RefundCard
              key={entry.item.id + '-' + i}
              item={entry.item}
              wideLayout={wideLayout}
              columns={columns}
              tagRefund={t('records.tagRefund')}
              refundReasonLabel={t('records.refundReason')}
              itemUnit={t('records.itemUnit')}
              currencyCode={currencyCode}
            />
          )
        )}

        {hasMore && (
          <button
            style={s.loadMoreBtn}
            onClick={handleLoadMore}
            disabled={loading || loadingMore}
          >
            {loadingMore ? t('records.loadingMore') : `${t('records.loadMore')}（${loadedRows} / ${total}）`}
          </button>
        )}
      </div>

      <OrderDetailSheet
        orderNo={selectedOrderNo}
        wideLayout={wideLayout}
        showDiningInfo={foodRecords}
        onClose={() => setSelectedOrderNo(null)}
      />

      {checkoutOrder && (
        <CheckoutSheet
          orderNo={checkoutOrder.orderNo}
          totalAmount={checkoutOrder.totalAmount}
          currencyCode={currencyCode}
          onSuccess={() => { setCheckoutOrder(null); fetchRecords(1, false) }}
          onClose={() => setCheckoutOrder(null)}
        />
      )}

    </main>
  )
}

// ─── OrderCard ────────────────────────────────────────────────────────────────

function OrderCard({ group, index, wideLayout, columns, showDiningInfo, tagSale, kindItems, checkoutBtn, payLabels, sourceLabels, onOpen, onCheckout, currencyCode }: {
  group: OrderGroup
  wideLayout: boolean
  columns: RecordsColumnLabels
  showDiningInfo: boolean
  index: number
  tagSale: string
  kindItems: string
  checkoutBtn: string
  payLabels: { cash: string; khqr: string; memberBalance: string; pending: string; paid: string; cancelled: string; unknown: string }
  sourceLabels: {
    customerOrderTag: string
    customerOrder: string
    cashier: string
    mpos: string
    delivery: string
    khqrFallback: string
    offlineSynced: string
    offlineSaleTime: string
    offlineSyncedAt: string
    inventoryException: string
    map: string
    itemUnit: string
  }
  onOpen?: () => void
  onCheckout?: () => void
  currencyCode?: string | null
}) {
  const isPending = group.paymentMethod === null && group.paymentStatus !== 'UNKNOWN'
  const accent = isPending ? '#fa8c16' : ORDER_COLORS[index % ORDER_COLORS.length]
  const isSingle = group.items.length === 1
  const item = group.items[0]
  const isCustomerOrder = group.source === 'CUSTOMER_ORDER'
  const isCashier = group.remark?.startsWith('电脑收银台') ?? false
  const isKhqrFallback = group.remark === '电脑收银台-KHQR兜底'
  const isOfflineSynced = !!group.offlineOrderId || group.saleRecordSource === 'CASHIER_OFFLINE'
  const quantityLabel = isSingle
    ? `${Math.abs(item.quantity)}${item.sellingUnitName ?? sourceLabels.itemUnit} × ${fmtCurrencyAmount(item.unitPrice, currencyCode)}`
    : `${group.items.length} ${kindItems}`

  const pm = group.paymentMethod
  const ps = group.paymentStatus
  const payMethodLabel =
    pm === 'KHQR' ? `📱 ${payLabels.khqr}` :
    pm === 'MEMBER_BALANCE' ? `👤 ${payLabels.memberBalance}` :
    ps === 'UNKNOWN' ? payLabels.unknown :
    pm === null   ? `⏳ ${payLabels.pending}` :
    `💵 ${payLabels.cash}`
  const payStatusLabel =
    ps === 'PENDING'   ? payLabels.pending :
    ps === 'PAID'      ? payLabels.paid :
    ps === 'CANCELLED' ? payLabels.cancelled :
    ps === 'UNKNOWN'   ? payLabels.unknown :
    null

  const itemList = !isSingle && (
    <div style={s.itemList}>
      {group.items.map((it) => (
        <div key={it.id} style={s.itemRow}>
          <span style={s.itemName}>
            {it.productNameSnapshot}
            {it.specSnapshot && <span style={s.itemSpec}> · {it.specSnapshot}</span>}
          </span>
          <span style={s.itemAmt}>{fmtCurrencyAmount(it.lineAmount, currencyCode)}</span>
        </div>
      ))}
    </div>
  )

  const compactCard = (
    <div
      className="management-records-card"
      style={{ ...s.recordCard, borderLeft: `3px solid ${isCustomerOrder ? '#722ed1' : accent}`, cursor: 'pointer', ...(isPending ? s.recordCardPending : {}) }}
      onClick={onOpen}
    >
      <div style={s.cardHeader}>
        <span style={isCustomerOrder ? s.tagCustomerOrder : s.tagSale}>
          {isCustomerOrder ? sourceLabels.customerOrderTag : tagSale}
        </span>
        <span style={isCustomerOrder ? s.sourceBadgeH5 : isCashier ? s.sourceBadgeCashier : s.sourceBadgeMpos}>
          {isCustomerOrder ? sourceLabels.customerOrder : isCashier ? sourceLabels.cashier : sourceLabels.mpos}
        </span>
        {group.isDelivery && (
          <span style={s.tagDelivery}>{sourceLabels.delivery}</span>
        )}
        {isKhqrFallback && <span style={s.tagFallback}>{sourceLabels.khqrFallback}</span>}
        {isOfflineSynced && <span style={s.tagOffline}>{sourceLabels.offlineSynced}</span>}
        {isOfflineSynced && group.inventoryException && <span style={s.tagInventoryException}>{sourceLabels.inventoryException}</span>}
        <span style={s.cardTime}>{fmtTime(group.createdAt)}</span>
        <span style={s.cardRecordNo}>{group.orderNo}</span>
        <span style={{ ...s.payBadge, ...(isPending ? s.payBadgePending : {}) }}>
          {payMethodLabel}{payStatusLabel ? ` · ${payStatusLabel}` : ''}
        </span>
      </div>
      {showDiningInfo && (group.tableName || group.diningStaffScope) && (
        <div style={s.cardTableRow}>
          {group.tableName && <span style={s.tableBadge}>{group.tableName}</span>}
          {group.diningStaffScope && <span style={s.tagOffline}>{columns.staff}</span>}
        </div>
      )}

      {isOfflineSynced && (group.offlineCreatedAtClientTimestamp || group.offlineSyncedAt) && (
        <div style={s.offlineMetaRow}>
          {group.offlineCreatedAtClientTimestamp && (
            <span>{sourceLabels.offlineSaleTime}：{fmtDateTime(group.offlineCreatedAtClientTimestamp)}</span>
          )}
          {group.offlineSyncedAt && (
            <span>{sourceLabels.offlineSyncedAt}：{fmtDateTime(group.offlineSyncedAt)}</span>
          )}
        </div>
      )}

      {group.isDelivery && (group.customerPhone || group.deliveryAddress) && (
        <div style={s.deliveryRow}>
          {group.customerPhone   && <span style={s.deliveryPhone}>📞 {group.customerPhone}</span>}
          {group.deliveryAddress && <span style={s.deliveryAddr}>📍 {group.deliveryAddress.length > 40 ? group.deliveryAddress.slice(0, 40) + '…' : group.deliveryAddress}</span>}
          {group.mapUrl && (
            <a href={group.mapUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={s.deliveryMap}>{sourceLabels.map}</a>
          )}
        </div>
      )}

      {isSingle ? (
        <div style={s.cardProduct}>
          <span style={s.cardProductName}>{item.productNameSnapshot}</span>
          {item.specSnapshot && <span style={s.cardSpec}> · {item.specSnapshot}</span>}
        </div>
      ) : (
        <div style={s.cardSummary}>{buildItemSummary(group.items)}</div>
      )}

      <div style={s.cardFooter}>
        <span style={s.cardQtyPrice}>{quantityLabel}</span>
        <div style={s.cardAmountRow}>
          <span style={{ ...s.cardAmount, color: 'var(--text)' }}>
            {fmtCurrencyAmount(group.confirmedDiningPayment ?? group.totalAmount, currencyCode)}
          </span>
          {isPending && onCheckout && (
            <button
              style={s.checkoutBtn}
              onClick={(e) => { e.stopPropagation(); onCheckout() }}
            >
              {checkoutBtn}
            </button>
          )}
        </div>
      </div>

      {itemList}
    </div>
  )
  if (!wideLayout) return compactCard

  const productSummary = isSingle
    ? [item.productNameSnapshot, item.specSnapshot].filter(Boolean).join(' · ')
    : buildItemSummary(group.items)
  return (
    <>
      {compactCard}
      <div className="management-records-row">
        <div><CellLabel label={columns.time} /><time dateTime={group.createdAt}>{fmtDateTime(group.createdAt)}</time></div>
        <div><CellLabel label={columns.table} />{group.tableName ? <span style={s.tableBadge}>{group.tableName}</span> : '—'}</div>
        <div className="management-records-product">
          <CellLabel label={columns.product} />
          <strong title={productSummary}>{productSummary}</strong>
          <small>{group.orderNo}</small>
          <small>{quantityLabel}</small>
          {group.diningStaffScope && <span style={s.tagOffline}>{columns.staff}</span>}
          <span style={isCustomerOrder ? s.sourceBadgeH5 : isCashier ? s.sourceBadgeCashier : s.sourceBadgeMpos}>
            {isCustomerOrder ? sourceLabels.customerOrder : isCashier ? sourceLabels.cashier : sourceLabels.mpos}
          </span>
          {group.isDelivery && <span style={s.tagDelivery}>{sourceLabels.delivery}</span>}
          {group.isDelivery && (group.customerPhone || group.deliveryAddress || group.mapUrl) && (
            <small>
              {[group.customerPhone, group.deliveryAddress].filter(Boolean).join(' · ')}
              {group.mapUrl && <> <a href={group.mapUrl} target="_blank" rel="noreferrer">{sourceLabels.map}</a></>}
            </small>
          )}
          {isKhqrFallback && <span style={s.tagFallback}>{sourceLabels.khqrFallback}</span>}
          {isOfflineSynced && <span style={s.tagOffline}>{sourceLabels.offlineSynced}</span>}
          {isOfflineSynced && group.inventoryException && <span style={s.tagInventoryException}>{sourceLabels.inventoryException}</span>}
          {isOfflineSynced && group.offlineCreatedAtClientTimestamp && (
            <small>{sourceLabels.offlineSaleTime} · {fmtDateTime(group.offlineCreatedAtClientTimestamp)}</small>
          )}
          {isOfflineSynced && group.offlineSyncedAt && (
            <small>{sourceLabels.offlineSyncedAt} · {fmtDateTime(group.offlineSyncedAt)}</small>
          )}
          {itemList && (
            <details className="management-records-item-disclosure">
              <summary>{columns.product}</summary>
              {itemList}
            </details>
          )}
        </div>
        <span><CellLabel label={columns.method} />{payMethodLabel}</span>
        <span><CellLabel label={columns.status} /><span style={{ ...s.payBadge, ...(isPending ? s.payBadgePending : {}) }}>
          {payStatusLabel ?? '—'}
        </span></span>
        <strong className="management-records-money"><CellLabel label={columns.total} />{fmtCurrencyAmount(group.confirmedDiningPayment ?? group.totalAmount, currencyCode)}</strong>
        <div className="management-records-actions">
          <button type="button" className="management-records-detail" onClick={onOpen} aria-label={`${columns.detail} ${group.orderNo}`}>{columns.detail}</button>
          {isPending && onCheckout && <button type="button" style={s.checkoutBtn} onClick={onCheckout} aria-label={`${checkoutBtn} ${group.orderNo}`}>{checkoutBtn}</button>}
        </div>
      </div>
    </>
  )
}

// ─── RefundCard ───────────────────────────────────────────────────────────────

function RefundCard({ item, wideLayout, columns, tagRefund, refundReasonLabel, itemUnit, currencyCode }: { item: RecordItem; wideLayout: boolean; columns: RecordsColumnLabels; tagRefund: string; refundReasonLabel: string; itemUnit: string; currencyCode?: string | null }) {
  const quantityLabel = `${Math.abs(item.quantity)}${item.sellingUnitName ?? itemUnit} × ${fmtCurrencyAmount(item.unitPrice, currencyCode)}`
  const compactCard = (
    <div className="management-records-card" style={{ ...s.recordCard, ...s.recordCardRefund }}>
      <div style={s.cardHeader}>
        <span style={s.tagRefund}>{tagRefund}</span>
        <span style={s.cardTime}>{fmtTime(item.createdAt)}</span>
        <span style={s.cardRecordNo}>{item.recordNo}</span>
      </div>
      <div style={s.cardProduct}>
        <span style={s.cardProductName}>{item.productNameSnapshot}</span>
        {item.specSnapshot && <span style={s.cardSpec}> · {item.specSnapshot}</span>}
      </div>
      <div style={s.cardFooter}>
        <span style={s.cardQtyPrice}>{quantityLabel}</span>
        <span style={{ ...s.cardAmount, color: 'var(--red)' }}>
          {fmtCurrencyAmount(item.lineAmount, currencyCode)}
        </span>
      </div>
      {item.refundReason && (
        <div style={s.cardReason}>{refundReasonLabel}{item.refundReason}</div>
      )}
    </div>
  )
  if (!wideLayout) return compactCard

  return (
    <>
      {compactCard}
      <div className="management-records-row">
        <div><CellLabel label={columns.time} /><time dateTime={item.createdAt}>{fmtDateTime(item.createdAt)}</time></div>
        <div><CellLabel label={columns.table} />—</div>
        <div className="management-records-product">
          <CellLabel label={columns.product} />
          <strong>{item.productNameSnapshot}{item.specSnapshot && ' · ' + item.specSnapshot}</strong>
          <small>{item.recordNo}</small>
          <small>{quantityLabel}</small>
          {item.refundReason && <small>{refundReasonLabel}{item.refundReason}</small>}
        </div>
        <span><CellLabel label={columns.method} />—</span>
        <span><CellLabel label={columns.status} /><span style={s.tagRefund}>{tagRefund}</span></span>
        <strong className="management-records-money" style={{ color: 'var(--red)' }}>
          <CellLabel label={columns.total} />
          {fmtCurrencyAmount(item.lineAmount, currencyCode)}
        </strong>
        <span>—</span>
      </div>
    </>
  )
}

function CellLabel({ label }: { label: string }) {
  return <span className="management-records-cell-label">{label} </span>
}

// ─── Metric ──────────────────────────────────────────────────────────────────

function Metric({ label, value, tone }: { label: string; value: string; tone?: 'green' | 'red' }) {
  const color = tone === 'green' ? '#059669' : tone === 'red' ? '#dc2626' : '#111827'
  return (
    <div style={s.metricCell}>
      <div style={{ ...s.metricValue, color }}>{value}</div>
      <div style={s.metricLabel}>{label}</div>
    </div>
  )
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const s: Record<string, React.CSSProperties> = {
  page: {
    minHeight: '100dvh',
    background: '#f7f8fa',
    display: 'flex',
    flexDirection: 'column',
    color: '#111827',
  },
  pageDesktop: {
    background: '#eef2f7',
  },
  recordsHeader: {
    padding: '12px 14px 8px',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
    maxWidth: 520,
    width: '100%',
    margin: '0 auto',
    minHeight: 64,
  },
  recordsHeaderDesktop: {
    maxWidth: 1180,
    padding: '18px 28px 12px',
    minHeight: 78,
  },
  brandLeft: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
    flex: 1,
  },
  brandAvatar: {
    width: 44,
    height: 44,
    borderRadius: '50%',
    background: 'linear-gradient(135deg, #111827 0%, #4b5563 100%)',
    color: '#fff',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: 18,
    fontWeight: 900,
    boxShadow: '0 10px 24px rgba(15,23,42,0.16)',
    flexShrink: 0,
    overflow: 'hidden',
  },
  brandAvatarImg: {
    width: '100%',
    height: '100%',
    objectFit: 'cover',
    display: 'block',
  },
  brandText: {
    minWidth: 0,
  },
  brandTitle: {
    fontSize: 18,
    fontWeight: 850,
    color: '#111827',
    lineHeight: 1.2,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    maxWidth: 190,
  },
  brandSub: {
    fontSize: 12,
    color: '#6b7280',
    marginTop: 3,
    whiteSpace: 'nowrap',
  },
  headerTools: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'flex-end',
    gap: 6,
    flexShrink: 0,
  },
  modeTag: {
    fontSize: 10,
    color: '#111827',
    background: '#fff',
    border: '1px solid #e5e7eb',
    borderRadius: 999,
    padding: '6px 10px',
    boxShadow: '0 4px 14px rgba(15,23,42,0.06)',
    minWidth: 82,
    whiteSpace: 'nowrap',
    textAlign: 'center',
  },
  managementBackLink: {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: 44,
    marginBottom: 4,
    color: '#155dcc',
    fontSize: 14,
    fontWeight: 600,
    textDecoration: 'none',
  },
  desktopBackLink: {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 96,
    minHeight: 32,
    padding: '0 12px',
    borderRadius: 999,
    border: '1px solid #bfdbfe',
    background: '#eff6ff',
    color: '#1d4ed8',
    fontSize: 12,
    fontWeight: 800,
    textDecoration: 'none',
    whiteSpace: 'nowrap',
    boxShadow: '0 4px 14px rgba(37,99,235,0.08)',
  },
  body: {
    flex: 1,
    padding: '6px 12px 0',
    maxWidth: 520,
    margin: '0 auto',
    width: '100%',
  },
  bodyDesktop: {
    maxWidth: 1180,
    padding: '12px 28px 28px',
  },
  heroCard: {
    background: 'linear-gradient(135deg, #eff6ff 0%, #f0fdfa 50%, #ffffff 100%)',
    borderRadius: 24,
    padding: '16px 16px 15px',
    marginBottom: 12,
    border: '1px solid rgba(191,219,254,0.72)',
    boxShadow: '0 14px 34px rgba(37,99,235,0.1)',
    minHeight: 176,
  },
  heroTopRow: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  heroEyebrow: {
    fontSize: 11,
    fontWeight: 800,
    color: '#2563eb',
    textTransform: 'uppercase',
    letterSpacing: '0.06em',
    marginBottom: 4,
  },
  heroTitle: {
    fontSize: 21,
    fontWeight: 900,
    color: '#111827',
    letterSpacing: '-0.4px',
  },
  heroDate: {
    fontSize: 11,
    fontWeight: 700,
    color: '#64748b',
    background: 'rgba(255,255,255,0.78)',
    border: '1px solid rgba(226,232,240,0.9)',
    borderRadius: 999,
    padding: '6px 9px',
    whiteSpace: 'nowrap',
  },
  heroAmount: {
    fontSize: 36,
    lineHeight: 1,
    fontWeight: 950,
    color: '#0f172a',
    margin: '15px 0 12px',
    letterSpacing: '-1px',
  },
  heroMetricGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
    gap: 7,
  },
  metricCell: {
    minHeight: 54,
    borderRadius: 15,
    background: 'rgba(255,255,255,0.74)',
    border: '1px solid rgba(226,232,240,0.76)',
    padding: '8px 6px',
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    minWidth: 0,
  },
  metricValue: {
    fontSize: 13,
    fontWeight: 900,
    color: '#111827',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    textAlign: 'center',
  },
  metricLabel: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 3,
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    textAlign: 'center',
  },
  heroSkeletonWrap: {
    minHeight: 124,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: 10,
  },
  heroSkeleton: {
    borderRadius: 999,
    background: 'rgba(203,213,225,0.65)',
    animation: 'pulse 1.2s ease-in-out infinite',
  },
  filterCard: {
    background: '#fff',
    borderRadius: 22,
    padding: 12,
    marginBottom: 12,
    border: '1px solid rgba(226,232,240,0.82)',
    boxShadow: '0 10px 24px rgba(15,23,42,0.05)',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  },
  dateRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  dateInput: {
    flex: 1,
    height: 38,
    padding: '0 8px',
    border: '1.5px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    fontSize: 14,
    background: '#f7f8fa',
    outline: 'none',
  },
  dateSep: {
    color: 'var(--muted)',
    flexShrink: 0,
    fontSize: 14,
  },
  rangeRow: {
    display: 'flex',
    gap: 6,
    overflowX: 'auto',
    paddingBottom: 2,
  },
  rangePill: {
    minWidth: 58,
    height: 34,
    border: '1px solid #e5e7eb',
    borderRadius: 999,
    background: '#f8fafc',
    color: '#64748b',
    fontSize: 12,
    fontWeight: 800,
    padding: '0 12px',
    whiteSpace: 'nowrap',
    cursor: 'pointer',
  },
  rangePillActive: {
    background: '#111827',
    borderColor: '#111827',
    color: '#fff',
    boxShadow: '0 8px 18px rgba(15,23,42,0.16)',
  },
  pillRow: {
    display: 'flex',
    gap: 7,
  },
  tableSearch: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 },
  tableInput: {
    flex: 1, width: 'min(100%, 230px)', minWidth: 0, padding: '8px 10px',
    border: '1px solid var(--border, #e2e8f0)', borderRadius: 8,
    background: 'var(--card, #fff)', color: 'var(--text)', font: 'inherit',
  },
  cardTableRow: { marginTop: 8 },
  tableBadge: {
    display: 'inline-block', maxWidth: '100%', overflowWrap: 'anywhere',
    padding: '3px 8px', borderRadius: 8, background: '#eff6ff',
    color: '#1d4ed8', fontWeight: 700, fontSize: 13,
  },
  pill: {
    flex: 1,
    height: 36,
    border: '1px solid #e5e7eb',
    borderRadius: 999,
    background: '#f8fafc',
    fontSize: 13,
    color: '#64748b',
    fontWeight: 800,
    cursor: 'pointer',
  },
  pillActive: {
    background: '#1677ff',
    borderColor: '#1677ff',
    color: '#fff',
    fontWeight: 900,
  },
  payBreakSep: { fontSize: 12, color: 'var(--border)' },
  payBadge: {
    fontSize: 10,
    color: '#8c8c8c',
    background: '#f5f5f5',
    borderRadius: 8,
    padding: '1px 6px',
    marginLeft: 'auto',
    whiteSpace: 'nowrap' as const,
  },
  payBadgePending: {
    color: '#fa8c16',
    background: '#fff7e6',
  },
  recordCard: {
    background: '#fff',
    borderRadius: 20,
    padding: '13px 14px',
    marginBottom: 10,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    border: '1px solid rgba(226,232,240,0.86)',
    boxShadow: '0 10px 24px rgba(15,23,42,0.05)',
  },
  recordCardRefund: {
    background: 'linear-gradient(135deg, #fff1f2 0%, #ffffff 72%)',
    border: '1px solid #fecdd3',
  },
  recordCardPending: {
    background: 'linear-gradient(135deg, #fffbeb 0%, #ffffff 72%)',
    border: '1px solid #fde68a',
  },
  cardAmountRow: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  checkoutBtn: {
    fontSize: 12,
    fontWeight: 700,
    color: '#fff',
    background: '#fa8c16',
    border: 'none',
    borderRadius: 6,
    padding: '4px 10px',
    cursor: 'pointer',
    flexShrink: 0,
  },
  reprintBtn: {
    background: '#1677ff',
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
  },
  tagSale: {
    fontSize: 11,
    fontWeight: 800,
    background: '#e6f4ff',
    color: 'var(--blue)',
    padding: '3px 8px',
    borderRadius: 999,
  },
  tagRefund: {
    fontSize: 11,
    fontWeight: 800,
    background: '#fff1f0',
    color: 'var(--red)',
    padding: '3px 8px',
    borderRadius: 999,
    border: '1px solid #ffccc7',
  },
  tagH5: {
    fontSize: 11,
    fontWeight: 700,
    background: '#fff7e6',
    color: '#fa8c16',
    padding: '1px 7px',
    borderRadius: 10,
    border: '1px solid #ffd591',
  },
  tagCustomerOrder: {
    fontSize: 11,
    fontWeight: 800,
    background: '#f9f0ff',
    color: '#722ed1',
    padding: '3px 8px',
    borderRadius: 999,
    border: '1px solid #d3adf7',
  },
  sourceBadgeMpos: {
    fontSize: 10,
    fontWeight: 700,
    background: '#f6f8fa',
    color: '#4b5563',
    padding: '1px 6px',
    borderRadius: 8,
    border: '1px solid #e5e7eb',
  },
  sourceBadgeCashier: {
    fontSize: 10,
    fontWeight: 700,
    background: '#e6f4ff',
    color: '#1677ff',
    padding: '1px 6px',
    borderRadius: 8,
    border: '1px solid #91caff',
  },
  sourceBadgeH5: {
    fontSize: 10,
    fontWeight: 700,
    background: '#f9f0ff',
    color: '#722ed1',
    padding: '1px 6px',
    borderRadius: 8,
    border: '1px solid #d3adf7',
  },
  tagFallback: {
    fontSize: 10,
    fontWeight: 700,
    background: '#fff7e6',
    color: '#ad6800',
    padding: '1px 6px',
    borderRadius: 8,
    border: '1px solid #ffd591',
  },
  tagOffline: {
    fontSize: 10,
    fontWeight: 800,
    background: '#fff7e6',
    color: '#b45309',
    padding: '1px 6px',
    borderRadius: 8,
    border: '1px solid #fcd34d',
  },
  tagInventoryException: {
    fontSize: 10,
    fontWeight: 800,
    background: '#fff1f0',
    color: '#b91c1c',
    padding: '1px 6px',
    borderRadius: 8,
    border: '1px solid #fecaca',
  },
  offlineMetaRow: {
    display: 'flex',
    flexWrap: 'wrap' as const,
    gap: 8,
    marginTop: 5,
    fontSize: 11,
    color: '#92400e',
    background: '#fffbeb',
    border: '1px solid #fde68a',
    borderRadius: 8,
    padding: '5px 8px',
  },
  tagDelivery: {
    fontSize: 11, fontWeight: 700,
    background: '#e6f4ff', color: '#1677ff',
    padding: '1px 7px', borderRadius: 10, border: '1px solid #91caff',
  },
  deliveryRow: {
    display: 'flex', flexWrap: 'wrap' as const, gap: 8, alignItems: 'center',
    fontSize: 12, color: '#595959',
    background: '#f0f7ff', borderRadius: 6, padding: '4px 8px', marginTop: 4,
  },
  deliveryPhone: { fontWeight: 600 },
  deliveryAddr:  { flex: 1, minWidth: 0, overflow: 'hidden' as const, textOverflow: 'ellipsis' as const, whiteSpace: 'nowrap' as const },
  deliveryMap:   { color: '#1677ff', fontWeight: 700, textDecoration: 'none' },
  deliveryStatCard: {
    display: 'flex', alignItems: 'center', gap: 8,
    background: '#f0f7ff', border: '1px solid #91caff',
    borderRadius: 8, padding: '8px 12px', marginTop: 8,
  },
  deliveryStatTag: { fontSize: 12, fontWeight: 700, color: '#1677ff' },
  deliveryStatNum: { fontSize: 13, fontWeight: 700, color: 'var(--text)' },
  deliveryStatAmt: { fontSize: 13, fontWeight: 700, color: '#1677ff' },
  listTitleRow: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    margin: '4px 2px 10px',
    minHeight: 38,
  },
  listTitle: {
    fontSize: 18,
    fontWeight: 900,
    color: '#111827',
    letterSpacing: '-0.3px',
  },
  listSub: {
    fontSize: 12,
    color: '#64748b',
    marginTop: 2,
  },
  cardTime: {
    fontSize: 13,
    color: 'var(--muted)',
  },
  cardRecordNo: {
    fontSize: 11,
    color: '#ccc',
    marginLeft: 'auto',
    fontFamily: 'monospace',
  },
  cardProduct: {
    display: 'flex',
    alignItems: 'baseline',
    flexWrap: 'wrap',
  },
  cardSummary: {
    fontSize: 15,
    fontWeight: 500,
    color: 'var(--text)',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  cardProductName: {
    fontSize: 16,
    fontWeight: 600,
    color: 'var(--text)',
  },
  cardSpec: {
    fontSize: 13,
    color: 'var(--muted)',
  },
  cardFooter: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardQtyPrice: {
    fontSize: 13,
    color: 'var(--muted)',
  },
  cardAmount: {
    fontSize: 18,
    fontWeight: 700,
  },
  cardReason: {
    fontSize: 12,
    color: 'var(--muted)',
    borderTop: '1px solid #ffccc7',
    paddingTop: 6,
    marginTop: 2,
  },
  itemList: {
    borderTop: '1px solid var(--border)',
    paddingTop: 8,
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  },
  itemRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  itemName: {
    fontSize: 13,
    color: 'var(--text)',
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  },
  itemSpec: {
    color: 'var(--muted)',
    fontWeight: 400,
  },
  itemAmt: {
    fontSize: 13,
    color: 'var(--muted)',
    flexShrink: 0,
    marginLeft: 8,
  },
  skeletonWrap: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  skeletonCard: {
    borderRadius: 20,
    background: '#e5e7eb',
    animation: 'pulse 1.2s ease-in-out infinite',
  },
  errorText: {
    textAlign: 'center',
    color: 'var(--red)',
    padding: '16px 0',
    fontSize: 14,
  },
  emptyState: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    padding: '42px 20px',
    gap: 8,
    background: '#fff',
    borderRadius: 22,
    border: '1px solid rgba(226,232,240,0.86)',
    boxShadow: '0 10px 24px rgba(15,23,42,0.05)',
  },
  emptyIcon: {
    fontSize: 40,
    color: '#d0d0d0',
    marginBottom: 4,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: 800,
    color: '#64748b',
  },
  emptyAction: {
    marginTop: 8,
    height: 40,
    padding: '0 18px',
    borderRadius: 999,
    background: '#1677ff',
    color: '#fff',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    textDecoration: 'none',
    fontSize: 13,
    fontWeight: 900,
    boxShadow: '0 10px 22px rgba(37,99,235,0.22)',
  },
  loadMoreBtn: {
    width: '100%',
    height: 44,
    background: 'var(--card)',
    border: '1px solid var(--border)',
    borderRadius: 'var(--radius-sm)',
    fontSize: 14,
    color: 'var(--muted)',
    marginBottom: 12,
  },
}
