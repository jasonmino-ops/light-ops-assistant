'use client'

/**
 * /desktop/pos — 员工端电脑收银台
 *
 * 复用现有 /cashier 页面，避免复制或重构收银主流程。
 */

import { useEffect, useState } from 'react'
import CashierPage from '@/app/cashier/page'
import DesktopModePage from '@/app/desktop/page'
import UsbCustomerDisplayBridge from './UsbCustomerDisplayBridge'
import DesktopOwnerWebSession from './DesktopOwnerWebSession'
import {
  getDesktopOperatorSelection,
  getPosDeviceToken,
  posDeviceHeaders,
  saveDesktopOperatorSelection,
  type DesktopOperatorSelection,
} from '@/lib/desktop-pos-client'
import {
  fingerprintHandoffCredential,
  parseSessionHandoffMarker,
  resolveSessionHandoff,
  resolveStartupAutoSelection,
  type SessionHandoffState,
} from './operator-autoselect'

type DesktopLang = 'zh' | 'en' | 'km'

type OperatorBoundaryState = {
  enabled: boolean
  deviceAvailable: boolean
  account: { role: 'OWNER' | 'STAFF' } | null
  active: { source: 'ACCOUNT' | 'DEVICE' | 'STORE_CODE'; role: 'OWNER' | 'STAFF' } | null
  selectedSource?: 'ACCOUNT' | 'DEVICE'
  sameAsDevice?: boolean
  accountPresent?: boolean
}

const SESSION_HANDOFF_KEY_PREFIX = 'cashier:desktopOperatorHandoff:'
// Device-wide (localStorage): fingerprint of the credential this page last
// observed, so the next window can tell this run's credential from the last one.
const HANDOFF_SEEN_KEY_PREFIX = 'cashier:desktopOperatorHandoffSeen:'
// Set once this window has had any operator selection (chosen, kept or
// auto-selected). Auto-selection is a startup-only step and never runs again.
const AUTOSELECT_SPENT_KEY_PREFIX = 'cashier:desktopOperatorAutoselectSpent:'

function isDesktopEmployeeWindow() {
  const runtime = window.eshopDesktopRuntime
  return runtime?.isDesktop === true && runtime.windowRole === 'employee'
}

function readNavigationType(): string | null {
  try {
    const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    return entry?.type ?? null
  } catch {
    return null
  }
}

function readCredentialFingerprint(storeCode: string) {
  let deviceId = ''
  try {
    deviceId = localStorage.getItem('cashier:deviceId')?.trim() ?? ''
  } catch {}
  return fingerprintHandoffCredential(deviceId, getPosDeviceToken(storeCode))
}

function readLastSeenFingerprint(storeCode: string): string | null {
  try {
    return localStorage.getItem(`${HANDOFF_SEEN_KEY_PREFIX}${storeCode}`) || null
  } catch {
    return null
  }
}

function recordSeenFingerprint(storeCode: string) {
  const fingerprint = readCredentialFingerprint(storeCode)
  if (!fingerprint) return
  try {
    localStorage.setItem(`${HANDOFF_SEEN_KEY_PREFIX}${storeCode}`, fingerprint)
  } catch {}
}

function isAutoselectSpent(storeCode: string) {
  try {
    return sessionStorage.getItem(`${AUTOSELECT_SPENT_KEY_PREFIX}${storeCode}`) === '1'
  } catch {
    // Storage that cannot be read cannot prove this is the first selection.
    return true
  }
}

function markAutoselectSpent(storeCode: string) {
  try {
    sessionStorage.setItem(`${AUTOSELECT_SPENT_KEY_PREFIX}${storeCode}`, '1')
  } catch {}
}

function resolveDesktopLang(raw: string | null): DesktopLang {
  if (raw === 'en' || raw === 'km' || raw === 'zh') return raw
  return 'en'
}

function OperatorBoundary() {
  const [storeCode, setStoreCode] = useState('')
  const [online, setOnline] = useState(true)
  const [state, setState] = useState<OperatorBoundaryState | null>(null)
  const [selected, setSelected] = useState<DesktopOperatorSelection | null>(null)
  const [open, setOpen] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const [handoff, setHandoff] = useState<SessionHandoffState | null>(null)

  useEffect(() => {
    const updateOnline = () => setOnline(navigator.onLine)
    updateOnline()
    window.addEventListener('online', updateOnline)
    window.addEventListener('offline', updateOnline)
    return () => {
      window.removeEventListener('online', updateOnline)
      window.removeEventListener('offline', updateOnline)
    }
  }, [])

  useEffect(() => {
    let attempts = 0

    const readStoreCode = () => {
      const queryStoreCode = new URLSearchParams(window.location.search).get('storeCode')?.trim()
      if (queryStoreCode) {
        setStoreCode(queryStoreCode)
        return true
      }
      try {
        const restoredStoreCode = localStorage.getItem('cashier:lastStoreCode')?.trim()
        if (restoredStoreCode) {
          setStoreCode(restoredStoreCode)
          return true
        }
      } catch {}
      return false
    }

    if (readStoreCode()) return
    const timer = window.setInterval(() => {
      attempts += 1
      if (readStoreCode() || attempts >= 25) window.clearInterval(timer)
    }, 200)
    return () => {
      window.clearInterval(timer)
    }
  }, [])

  // Track this run's POS session handoff, so that a credential this run has
  // not confirmed can never drive an automatic choice.
  useEffect(() => {
    if (!storeCode) return
    const key = `${SESSION_HANDOFF_KEY_PREFIX}${storeCode}`
    const desktopEmployee = isDesktopEmployeeWindow()
    const navigationType = readNavigationType()
    let timer: number | null = null
    let cancelled = false

    const evaluate = () => {
      if (cancelled) return
      let marker = null
      try {
        marker = parseSessionHandoffMarker(sessionStorage.getItem(key))
      } catch {}
      const result = resolveSessionHandoff({
        isDesktopEmployeeWindow: desktopEmployee,
        navigationType,
        marker,
        fingerprint: readCredentialFingerprint(storeCode),
        lastSeenFingerprint: readLastSeenFingerprint(storeCode),
        now: Date.now(),
      })
      if (result.marker) {
        try {
          sessionStorage.setItem(key, JSON.stringify(result.marker))
        } catch {
          // A window that cannot record the handoff cannot prove it.
          setHandoff('timed_out')
          return
        }
      }
      if (desktopEmployee && result.phase !== 'awaiting') recordSeenFingerprint(storeCode)
      setHandoff(result.phase)
      if (result.phase === 'awaiting') timer = window.setTimeout(evaluate, result.remainingMs)
    }

    // Whatever this page held when it goes away has been seen on this device.
    const onPageHide = () => recordSeenFingerprint(storeCode)
    if (desktopEmployee) window.addEventListener('pagehide', onPageHide)
    evaluate()
    return () => {
      cancelled = true
      if (timer !== null) window.clearTimeout(timer)
      if (desktopEmployee) window.removeEventListener('pagehide', onPageHide)
    }
  }, [storeCode])

  useEffect(() => {
    if (!online || !storeCode) return
    const existing = getDesktopOperatorSelection(storeCode)
    setSelected(existing)
    if (existing) markAutoselectSpent(storeCode)
    if (!existing && handoff === null) return
    // While the handoff is pending the boundary still asks at once, as before,
    // and opens the dialog for every answer except one that would select
    // DEVICE automatically: that answer waits for this run's credential.
    // A timed-out handoff never auto-selects.
    const awaitingHandoff = !existing && handoff === 'awaiting'
    const autoSelectAllowed = !existing && handoff === 'settled' && !isAutoselectSpent(storeCode)
    let cancelled = false
    let retryTimer: number | null = null
    const retryIfUnselected = () => {
      if (existing || getDesktopOperatorSelection(storeCode) || cancelled) return
      retryTimer = window.setTimeout(() => setRetryNonce((value) => value + 1), 2000)
    }
    fetch(`/api/operator-boundary?storeCode=${encodeURIComponent(storeCode)}`, {
      cache: 'no-store',
      headers: posDeviceHeaders(storeCode),
    })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as OperatorBoundaryState | null
        if (!response.ok || !body || cancelled) return
        if (awaitingHandoff && resolveStartupAutoSelection(body)) return
        setState(body)
        if (!body.enabled) return
        if (!body.deviceAvailable && !body.account) {
          retryIfUnselected()
          return
        }
        if (autoSelectAllowed && !getDesktopOperatorSelection(storeCode) && !isAutoselectSpent(storeCode)) {
          // Only DEVICE can come back, and only for a clear identity: device
          // authority with no signed-in identity at all, or the same OWNER in
          // the same store.
          const autoSelection = resolveStartupAutoSelection(body)
          markAutoselectSpent(storeCode)
          if (autoSelection) {
            saveDesktopOperatorSelection(storeCode, autoSelection)
            window.dispatchEvent(new Event('desktop-operator-selection-changed'))
            setSelected(autoSelection)
            setOpen(false)
            return
          }
        }
        const existingStillAvailable = existing === 'ACCOUNT'
          ? Boolean(body.account)
          : existing === 'DEVICE'
            ? body.deviceAvailable
            : false
        if (!existingStillAvailable) {
          try {
            sessionStorage.removeItem(`cashier:desktopOperatorSelection:${storeCode}`)
          } catch {}
          if (existing) window.dispatchEvent(new Event('desktop-operator-selection-changed'))
          setSelected(null)
          setOpen(Boolean(body.deviceAvailable || body.account))
        } else {
          setOpen(false)
        }
      })
      .catch(() => {
        // Network failure must not block the existing Desktop / offline path.
        retryIfUnselected()
      })
    return () => {
      cancelled = true
      if (retryTimer !== null) window.clearTimeout(retryTimer)
    }
  }, [handoff, online, retryNonce, storeCode])

  if (!online || !state?.enabled || (!state.deviceAvailable && !state.account)) return null

  const choose = (next: DesktopOperatorSelection) => {
    if (!online || (next === 'DEVICE' && !state.deviceAvailable) || (next === 'ACCOUNT' && !state.account)) return
    saveDesktopOperatorSelection(storeCode, next)
    markAutoselectSpent(storeCode)
    window.dispatchEvent(new Event('desktop-operator-selection-changed'))
    setSelected(next)
    setOpen(false)
  }

  const activeRole = selected === 'ACCOUNT' ? state.account?.role : 'OWNER'
  const activeLabel = selected === 'ACCOUNT'
    ? `当前操作人 · ${activeRole ?? 'STAFF'}`
    : '当前操作人 · OWNER（本机授权）'

  return (
    <>
      {selected && !open && (
        <div
          aria-label="当前 Desktop 操作人"
          style={{
            position: 'fixed', top: 10, right: 14, zIndex: 10001,
            padding: '7px 10px', borderRadius: 999,
            background: 'rgba(15,23,42,.88)', color: '#fff',
            fontSize: 11, fontWeight: 800, pointerEvents: 'none',
          }}
        >
          {activeLabel}
        </div>
      )}
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="选择 Desktop 操作人"
          style={{
            position: 'fixed', inset: 0, zIndex: 10000,
            display: 'grid', placeItems: 'center', padding: 24,
            background: 'rgba(15,23,42,.72)',
          }}
        >
          <section style={{ width: 'min(440px, 100%)', borderRadius: 18, padding: 24, background: '#fff', boxShadow: '0 24px 80px rgba(15,23,42,.35)' }}>
            <div style={{ color: '#64748b', fontSize: 12, fontWeight: 800, letterSpacing: '.08em' }}>DESKTOP OPERATOR BOUNDARY</div>
            <h1 style={{ margin: '8px 0 6px', color: '#0f172a', fontSize: 24 }}>选择本次操作人</h1>
            <p style={{ margin: '0 0 18px', color: '#475569', fontSize: 13, lineHeight: 1.6 }}>
              这是本次 Desktop 会话的明确边界。浏览器账号不会自动覆盖本机授权身份。
            </p>
            <div style={{ display: 'grid', gap: 10 }}>
              {state.deviceAvailable && (
                <button
                  type="button"
                  onClick={() => choose('DEVICE')}
                  style={{ padding: '14px 16px', borderRadius: 12, border: '1px solid #cbd5e1', background: '#f8fafc', color: '#0f172a', textAlign: 'left', cursor: 'pointer' }}
                >
                  <strong style={{ display: 'block', fontSize: 15 }}>OWNER · 本机授权</strong>
                  <span style={{ display: 'block', marginTop: 4, color: '#64748b', fontSize: 12 }}>沿用现有 Desktop 设备授权和 legacy OWNER fallback</span>
                </button>
              )}
              {state.account && (
                <button
                  type="button"
                  onClick={() => choose('ACCOUNT')}
                  style={{ padding: '14px 16px', borderRadius: 12, border: '1px solid #93c5fd', background: '#eff6ff', color: '#0f172a', textAlign: 'left', cursor: 'pointer' }}
                >
                  <strong style={{ display: 'block', fontSize: 15 }}>{state.account.role} · 当前登录账号</strong>
                  <span style={{ display: 'block', marginTop: 4, color: '#475569', fontSize: 12 }}>复用现有账号与 UserStoreRole，并写入已有 operatorUserId</span>
                </button>
              )}
            </div>
            <p style={{ margin: '16px 0 0', color: '#94a3b8', fontSize: 11, lineHeight: 1.5 }}>
              当前 MVP 不新增员工 PIN，也不做离线锁定；离线 CASH 继续沿用现有能力。
            </p>
          </section>
        </div>
      )}
    </>
  )
}

export default function DesktopPosPage() {
  const [mode, setMode] = useState<'checking' | 'select' | 'pos'>('checking')

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const lang = resolveDesktopLang(params.get('lang'))
    document.documentElement.lang = lang === 'km' ? 'km' : lang === 'en' ? 'en' : 'zh-CN'
    document.documentElement.dataset.lang = lang
    document.body.dataset.lang = lang
    setMode(params.get('mode') === 'pos' ? 'pos' : 'select')
  }, [])

  if (mode === 'checking') return null
  return mode === 'pos' ? (
    <>
      <CashierPage />
      <OperatorBoundary />
      <UsbCustomerDisplayBridge />
      <DesktopOwnerWebSession />
    </>
  ) : <DesktopModePage />
}
