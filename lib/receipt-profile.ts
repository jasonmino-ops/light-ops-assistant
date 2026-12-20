import { cashHelperQuote } from '@/app/components/CashTenderPanel'
import type { DesktopReceiptData } from '@/app/components/DesktopReceipt'
import { requiresDefaultQzReceipt } from './cashier-qz-config'
import { receiptLogoUrl, type ReceiptLogo } from './receipt-logo'

// The standalone network renderer builds this module without the cashier
// page's global Window declarations. It has neither employee bridge.
declare const window: Window & {
  eshopDesktopRuntime?: { isDesktop?: boolean; windowRole?: string }
  eshopV3Printing?: unknown
}

export type ReceiptProfile = {
  largeTotal: boolean
  showKhr: boolean
  topAdjustmentMm: number
  adjustmentMm: number
  logo: ReceiptLogo | null
}
export type ReceiptStore = { storeCode: string; storeId: string; storeName: string }

const targetMm = 35
export const adjustmentLimit = 30

// Match the existing cashier preference. Only the cash helper computes KHR.
export function receiptRate() {
  try {
    const rate = Number(localStorage.getItem('cashier:usdKhrRate'))
    if (rate >= 1000 && rate <= 10000) return Math.round(rate)
  } catch { /* Same default as the cashier. */ }
  return 4100
}

function deviceKey(code: string) {
  const device = localStorage.getItem('cashier:deviceId')
  if (!device || !/^desktop-[A-Za-z0-9_-]+$/.test(device) || !/^[A-Za-z0-9_-]{1,64}$/.test(code)) return null
  return `eshop:receipt:v1:${device}:${code}`
}

export function saveReceiptProfile(store: ReceiptStore, profile: ReceiptProfile | null) {
  const key = deviceKey(store.storeCode)
  if (!key || !store.storeId || !store.storeName) throw new Error('RECEIPT_STORE_UNAVAILABLE')
  const { storeId, storeCode, storeName } = store
  if (profile) localStorage.setItem(key, JSON.stringify({ storeId, storeCode, storeName, profile }))
  else localStorage.removeItem(key)
}

export function loadReceiptProfile(store: Pick<ReceiptStore, 'storeCode' | 'storeName'> & { storeId?: string }): ReceiptProfile | null {
  try {
    const key = deviceKey(store.storeCode)
    const raw = key && localStorage.getItem(key)
    if (!raw || raw.length > 16_384) return null
    const saved = JSON.parse(raw)
    if (saved.storeCode !== store.storeCode || !saved.storeId || saved.storeName !== store.storeName ||
        (store.storeId && saved.storeId !== store.storeId)) return null
    const profile = saved.profile
    // Keep the artwork and bottom trim from the first local preview.
    if (profile.topAdjustmentMm === undefined && [0, 10, 20, 30, 40, 50, 60].includes(profile.gapMm)) {
      profile.topAdjustmentMm = 0
      delete profile.gapMm
    }
    if (typeof profile.largeTotal !== 'boolean' || typeof profile.showKhr !== 'boolean' ||
        ![profile.topAdjustmentMm, profile.adjustmentMm].every(mm => Number.isInteger(mm) && Math.abs(mm) <= adjustmentLimit)) return null
    return profile
  } catch {
    return null
  }
}

export const receiptBodyWidthMm = 74

export function receiptAppearance(
  data: Pick<DesktopReceiptData, 'totalAmount' | 'currencyCode'>,
  profile: ReceiptProfile,
  rate: number,
) {
  const logo = profile.logo && receiptLogoUrl(profile.logo)
  const reference = profile.showKhr && data.currencyCode === 'USD'
    ? cashHelperQuote(data.totalAmount, rate, 'USD', '')?.khrDue
    : null
  return {
    // 74 mm of HTML maps to 576 dots (72 mm). Allow for the logo border
    // or text ascent at the top and descent + 24-dot rounding at the end.
    // Trim the remaining physical feed/cutter offsets on each printer.
    paddingTopMm: (targetMm + profile.topAdjustmentMm - (logo ? 0.25 : 1)) * receiptBodyWidthMm / 72,
    paddingBottomMm: (targetMm + profile.adjustmentMm - 2) * receiptBodyWidthMm / 72,
    largeTotal: profile.largeTotal,
    logo: logo && profile.logo ? { src: logo, width: profile.logo.width } : null,
    reference: reference ? reference.replace('៛', '') : null,
  }
}

export type ReceiptAppearance = ReturnType<typeof receiptAppearance>

export function receiptLogoHtml(logo: ReceiptAppearance['logo']): string {
  return logo
    ? `<img alt="" src="${logo.src}" style="display:block;width:${logo.width / 576 * 100}%;height:auto;margin:0 auto 2mm" />`
    : ''
}

export function receiptTotalSize(total: string): number {
  return total.length <= 12 ? 26 : total.length <= 17 ? 22 : 18
}

function receiptStoreCode(orderNo: string | null | undefined, query: URLSearchParams) {
  const code = /^S-\d{8}-([A-Za-z0-9_-]{1,64})-\d{4,}$/.exec(orderNo ?? '')?.[1]
  const stores = query.getAll('storeCode')
  return code && stores.length === 1 && stores[0] === code ? code : null
}

/** For the already approved V3 FRONT action in Desktop sales records. */
export function frontReprintReceiptAppearance(
  data: Pick<DesktopReceiptData, 'orderNo' | 'storeName' | 'totalAmount'>,
): ReceiptAppearance | null {
  try {
    if (typeof window === 'undefined' || window.location.pathname !== '/records' ||
        !window.eshopDesktopRuntime?.isDesktop || window.eshopDesktopRuntime.windowRole !== 'employee' ||
        !window.eshopV3Printing) return null
    const query = new URLSearchParams(window.location.search)
    const sources = query.getAll('from')
    const code = receiptStoreCode(data.orderNo, query)
    if (sources.length !== 1 || sources[0] !== 'desktop' || !code ||
        requiresDefaultQzReceipt(code) || process.env.NEXT_PUBLIC_QZ_PRINT_PREVIEW_LABEL === 'QZ-PRINT-02D') return null
    const profile = loadReceiptProfile({ storeCode: code, storeName: data.storeName })
    // The historical receipt supplies its own money text. It does not carry
    // an authoritative currency for a newly calculated reference amount.
    return profile && receiptAppearance(data, profile, receiptRate())
  } catch {
    return null
  }
}
// Preserve the same presentation on preview and in-memory admission retries.
// Nothing is attached to the order, print intent or network contract.
const snapshots = new WeakMap<DesktopReceiptData, { key: string; appearance: ReceiptAppearance | null }>()

export function desktopReceiptAppearance(data: DesktopReceiptData): ReceiptAppearance | null {
  try {
    if (typeof window === 'undefined' || !window.eshopDesktopRuntime?.isDesktop ||
        window.eshopDesktopRuntime.windowRole !== 'employee' || !window.eshopV3Printing ||
        !['/desktop/pos', '/desktop/dine-in'].includes(window.location.pathname)) return null

    // Both paid flows use generateRecordNo(S, …, store.code). Refuse other
    // documents and ambiguous navigation, including two stores with equal names.
    const code = receiptStoreCode(data.orderNo, new URLSearchParams(window.location.search))
    if (!code) return null
    const key = deviceKey(code)
    if (!key) return null
    // The employee bridge also exists in V2. A configured POS QZ queue
    // or RAW preview must keep the original document, even after a V3
    // admission attempt. The browser-launch canary uses a separate session
    // from the managed Desktop device. Dining has no QZ handoff.
    if (window.location.pathname === '/desktop/pos' &&
        (requiresDefaultQzReceipt(code) || process.env.NEXT_PUBLIC_QZ_PRINT_PREVIEW_LABEL === 'QZ-PRINT-02D')) {
      // Keep this sale on the same default document if the switch is
      // turned off while awaiting V3 admission and a late V2 fallback.
      snapshots.set(data, { key, appearance: null })
      return null
    }
    const snapshot = snapshots.get(data)
    if (snapshot) return snapshot.key === key ? snapshot.appearance : null
    const profile = loadReceiptProfile({ storeCode: code, storeName: data.storeName })
    const appearance = profile && receiptAppearance(data, profile, receiptRate())
    snapshots.set(data, { key, appearance })
    return appearance
  } catch {
    // Local preferences must never interrupt a completed sale.
    return null
  }
}
