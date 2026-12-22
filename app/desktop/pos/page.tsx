'use client'

/**
 * /desktop/pos — 员工端电脑收银台
 *
 * 复用现有 /cashier 页面，避免复制或重构收银主流程。
 */

import { useEffect, useRef, useState } from 'react'
import CashierPage from '@/app/cashier/page'
import DesktopModePage from '@/app/desktop/page'
import UsbCustomerDisplayBridge from './UsbCustomerDisplayBridge'
import OwnerWebSessionExchange from './DesktopOwnerWebSession'
import {
  getDesktopOperatorSelection,
  getPosDeviceToken,
  posDeviceHeaders,
  saveDesktopOperatorSelection,
  type DesktopOperatorSelection,
} from '@/lib/desktop-pos-client'
import {
  DESKTOP_RUN_SESSION_STARTED,
  DESKTOP_SESSION_HANDOFF_WAIT_MS,
  fingerprintHandoffCredential,
  isHeldDuringHandoff,
  resolveStartupAutoSelection,
  resolveStartupSession,
  waitedRecordFor,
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
  accountIsSoleOwner?: boolean
  desktopSessionAgeMs?: number | null
}

// What this app run knows about its POS session. A cookie without an expiry is
// the one store Electron shares between windows of one app run (a window
// reopened from the tray) and drops when the app ends, even if it is killed.
const RUN_SESSION_COOKIE = 'eshop-desktop-run-session'
// Set once this window has had any operator selection (chosen, kept or
// auto-selected). Auto-selection is a startup-only step and never runs again.
const AUTOSELECT_SPENT_KEY_PREFIX = 'cashier:desktopOperatorAutoselectSpent:'
// Whether this window is the app run's first one or was reopened later.
const WINDOW_ORDER_KEY = 'cashier:desktopOperatorWindow'
const ASK_AGAIN_MS = 2_000
// Nobody else is signed in, or the operator has chosen.
const ACCOUNT_SETTLED_EVENT = 'desktop-operator-account-settled'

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

function readRunSessionRecord(): string | null {
  try {
    const prefix = `${RUN_SESSION_COOKIE}=`
    return document.cookie.split('; ').find((part) => part.startsWith(prefix))?.slice(prefix.length) || null
  } catch {
    return null
  }
}

function writeRunSessionRecord(value: string) {
  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${RUN_SESSION_COOKIE}=${value}; path=/desktop/pos; SameSite=Strict${secure}`
  } catch {}
}

/** Must run before this window writes any other app-run record. */
function isReopenedWindow() {
  const nothingRecorded = readRunSessionRecord() === null
  if (nothingRecorded) writeRunSessionRecord(DESKTOP_RUN_SESSION_STARTED)
  try {
    const known = sessionStorage.getItem(WINDOW_ORDER_KEY)
    if (known === null) sessionStorage.setItem(WINDOW_ORDER_KEY, nothingRecorded ? 'first' : 'reopened')
    return (known ?? (nothingRecorded ? 'first' : 'reopened')) === 'reopened'
  } catch {
    // Unknown: wait as in a first window, then the dialog decides.
    return false
  }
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

function settleAccount() {
  window.dispatchEvent(new Event(ACCOUNT_SETTLED_EVENT))
}

/**
 * The owner web session replaces whoever is signed in, so it starts only once
 * the boundary has found nobody else signed in, or the operator has chosen.
 * Until then that identity stays for the next check: after a failed request, a
 * reload, a reopened window or a restart.
 */
function DesktopOwnerWebSession() {
  const [settled, setSettled] = useState(false)
  useEffect(() => {
    const onSettled = () => setSettled(true)
    window.addEventListener(ACCOUNT_SETTLED_EVENT, onSettled)
    return () => window.removeEventListener(ACCOUNT_SETTLED_EVENT, onSettled)
  }, [])
  return settled ? <OwnerWebSessionExchange /> : null
}

function OperatorBoundary() {
  const [storeCode, setStoreCode] = useState('')
  const [online, setOnline] = useState(true)
  const [state, setState] = useState<OperatorBoundaryState | null>(null)
  const [selected, setSelected] = useState<DesktopOperatorSelection | null>(null)
  const [open, setOpen] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  // The last answer held back while this run's session may still arrive.
  const heldAnswer = useRef<OperatorBoundaryState | null>(null)
  const firstAskedWith = useRef<string | null>(null)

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

  useEffect(() => {
    if (!online || !storeCode) return
    const existing = getDesktopOperatorSelection(storeCode)
    setSelected(existing)
    if (existing) {
      markAutoselectSpent(storeCode)
      settleAccount()
    }
    const desktopEmployee = isDesktopEmployeeWindow()
    const reopenedWindow = desktopEmployee && isReopenedWindow()
    const navigationType = readNavigationType()
    const askedWith = readCredentialFingerprint(storeCode)
    const askedAtMs = performance.now()
    const firstCredential = firstAskedWith.current ??= askedWith
    let cancelled = false
    let retryTimer: number | null = null
    const askAgainIn = (delayMs: number) => {
      retryTimer = window.setTimeout(() => setRetryNonce((value) => value + 1), delayMs)
    }
    const retryIfUnselected = () => {
      if (existing || getDesktopOperatorSelection(storeCode) || cancelled) return
      askAgainIn(ASK_AGAIN_MS)
    }
    // The wait ends on this page's clock, whatever happens to later requests:
    // an answer still held then opens the dialog.
    const waitTimer = window.setTimeout(() => {
      const held = heldAnswer.current
      heldAnswer.current = null
      if (!held) return
      writeRunSessionRecord(waitedRecordFor(firstCredential))
      if (getDesktopOperatorSelection(storeCode)) return
      setState(held)
      setOpen(true)
    }, Math.max(0, DESKTOP_SESSION_HANDOFF_WAIT_MS - performance.now()))
    fetch(`/api/operator-boundary?storeCode=${encodeURIComponent(storeCode)}`, {
      cache: 'no-store',
      headers: posDeviceHeaders(storeCode),
    })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as OperatorBoundaryState | null
        if (cancelled) return
        if (!response.ok || !body) {
          // 400 and 404 are answers about the store. Anything else is a failed
          // request, asked again like a network failure.
          if (response.status !== 400 && response.status !== 404) retryIfUnselected()
          return
        }
        if (!body.enabled || body.accountPresent === false || body.accountIsSoleOwner === true) settleAccount()
        // Read now: the operator may have chosen while this was being asked.
        const chosen = getDesktopOperatorSelection(storeCode)
        const session = resolveStartupSession({
          isDesktopEmployeeWindow: desktopEmployee,
          isReopenedWindow: reopenedWindow,
          navigationType,
          firstAskedWith: firstCredential,
          askedWith,
          current: readCredentialFingerprint(storeCode),
          runRecord: desktopEmployee ? readRunSessionRecord() : null,
          sessionAgeMs: body.desktopSessionAgeMs,
          askedAtMs,
          answeredAtMs: performance.now(),
        })
        if (session.record !== null) writeRunSessionRecord(session.record)
        if (!chosen && session.state === 'pending' && isHeldDuringHandoff(body, navigationType)) {
          heldAnswer.current = body
          // A dialog that is already open keeps offering the current choices.
          setState((shown) => shown ? body : shown)
          askAgainIn(ASK_AGAIN_MS)
          return
        }
        heldAnswer.current = null
        setState(body)
        if (!body.enabled) return
        if (!body.deviceAvailable && !body.account) {
          retryIfUnselected()
          return
        }
        if (!chosen && session.state === 'confirmed' && !isAutoselectSpent(storeCode)) {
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
        const chosenStillAvailable = chosen === 'ACCOUNT'
          ? Boolean(body.account)
          : chosen === 'DEVICE'
            ? body.deviceAvailable
            : false
        if (!chosenStillAvailable) {
          try {
            sessionStorage.removeItem(`cashier:desktopOperatorSelection:${storeCode}`)
          } catch {}
          if (chosen) window.dispatchEvent(new Event('desktop-operator-selection-changed'))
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
      window.clearTimeout(waitTimer)
      if (retryTimer !== null) window.clearTimeout(retryTimer)
    }
  }, [online, retryNonce, storeCode])

  if (!online || !state?.enabled || (!state.deviceAvailable && !state.account)) return null

  const choose = (next: DesktopOperatorSelection) => {
    if (!online || (next === 'DEVICE' && !state.deviceAvailable) || (next === 'ACCOUNT' && !state.account)) return
    saveDesktopOperatorSelection(storeCode, next)
    markAutoselectSpent(storeCode)
    window.dispatchEvent(new Event('desktop-operator-selection-changed'))
    settleAccount()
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
