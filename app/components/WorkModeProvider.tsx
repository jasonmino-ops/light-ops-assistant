'use client'

import { createContext, useContext, useState, useEffect, useReducer, ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { useLocale } from './LangProvider'
import { apiFetch, STAFF_CTX } from '@/lib/api'

const BANNER_H = 40
const STORAGE_KEY = 'work-mode'

type Ctx = {
  realRole: string
  effectiveRole: string
  isOwnerInStaffMode: boolean
  tier: string
  storeName: string | null
  storeCode: string | null
  businessType: string | null
  refreshStoreContext: () => void
  tenantName: string | null
  checkoutMode: string
  currencyCode: string
  enterStaffMode: () => void
  exitStaffMode: () => void
}

const WorkModeContext = createContext<Ctx>({
  realRole: 'STAFF',
  effectiveRole: 'STAFF',
  isOwnerInStaffMode: false,
  tier: 'LITE',
  storeName: null,
  storeCode: null,
  businessType: null,
  refreshStoreContext() {},
  tenantName: null,
  checkoutMode: 'DIRECT_PAYMENT',
  currencyCode: 'USD',
  enterStaffMode() {},
  exitStaffMode() {},
})

export function useWorkMode() {
  return useContext(WorkModeContext)
}

export default function WorkModeProvider({ role, children }: { role: string; children: ReactNode }) {
  const { t } = useLocale()
  const router = useRouter()
  const [workMode, setWorkMode] = useState<'owner' | 'staff'>('owner')
  const [tier, setTier] = useState('LITE')
  const [storeName, setStoreName] = useState<string | null>(null)
  const [sessionRevision, refreshStoreContext] = useReducer((revision: number) => revision + 1, 0)
  const [verifiedStore, setVerifiedStore] = useState<{ revision: number; code: string | null; businessType: string | null } | null>(null)
  const storeCode = verifiedStore?.revision === sessionRevision ? verifiedStore.code : null
  const businessType = verifiedStore?.revision === sessionRevision ? verifiedStore.businessType : null
  const [tenantName, setTenantName] = useState<string | null>(null)
  const [checkoutMode, setCheckoutMode] = useState('DIRECT_PAYMENT')
  const [currencyCode, setCurrencyCode] = useState('USD')

  useEffect(() => {
    if (role === 'OWNER' && localStorage.getItem(STORAGE_KEY) === 'staff') {
      setWorkMode('staff')
    }
  }, [role])

  useEffect(() => {
    const request = new AbortController()
    apiFetch('/api/me', { cache: 'no-store', signal: request.signal }, STAFF_CTX)
      .then((r) => (r.ok ? r.json() : { tier: 'LITE' }))
      .then((d) => {
        if (request.signal.aborted) return
        setTier(d.tier ?? 'LITE')
        setStoreName(d.storeName ?? null)
        setVerifiedStore({ revision: sessionRevision, code: d.storeCode ?? null, businessType: d.businessType ?? null })
        setTenantName(d.tenantName ?? null)
        setCheckoutMode(d.checkoutMode ?? 'DIRECT_PAYMENT')
        setCurrencyCode(d.currencyCode ?? 'USD')
      })
      .catch(() => {})
    return () => request.abort()
  }, [sessionRevision])

  const isOwnerInStaffMode = role === 'OWNER' && workMode === 'staff'
  const effectiveRole = isOwnerInStaffMode ? 'STAFF' : role

  function enterStaffMode() {
    setWorkMode('staff')
    localStorage.setItem(STORAGE_KEY, 'staff')
    router.push('/home')
  }

  function exitStaffMode() {
    setWorkMode('owner')
    localStorage.removeItem(STORAGE_KEY)
    router.push('/sale')
  }

  return (
    <WorkModeContext.Provider value={{
      realRole: role, effectiveRole, isOwnerInStaffMode, tier,
      storeName, storeCode, businessType, tenantName, checkoutMode, currencyCode,
      enterStaffMode, exitStaffMode, refreshStoreContext,
    }}>
      {isOwnerInStaffMode && (
        <>
          <div style={bannerStyle}>
            <span>{t('home.staffModeBanner')}</span>
            <button style={exitBtnStyle} onClick={exitStaffMode}>
              {t('home.exitStaffMode')}
            </button>
          </div>
          <div style={{ height: BANNER_H }} />
        </>
      )}
      {children}
    </WorkModeContext.Provider>
  )
}

const bannerStyle: React.CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  height: BANNER_H,
  zIndex: 999,
  background: '#fa8c16',
  color: '#fff',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '0 16px',
  fontSize: 13,
  fontWeight: 600,
}

const exitBtnStyle: React.CSSProperties = {
  background: 'rgba(255,255,255,0.25)',
  border: 'none',
  color: '#fff',
  padding: '4px 12px',
  borderRadius: 6,
  fontSize: 12,
  fontWeight: 600,
}
