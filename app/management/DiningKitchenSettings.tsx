'use client'

import { useEffect, useState } from 'react'
import { useLocale } from '@/app/components/LangProvider'
import { useWorkMode } from '@/app/components/WorkModeProvider'

type Policy = { storeCode: string; businessType: string; kitchenTicketCopies: number; kitchenSingleItemEnabled: boolean }

/** Merchant policy is store scoped and is loaded only when the settings panel opens. */
export function DiningKitchenSettings({ storeCode }: { storeCode: string | null }) {
  const { t, lang } = useLocale()
  const { storeCode: verifiedStoreCode, businessType } = useWorkMode()
  const [policy, setPolicy] = useState<Policy | null>(null)
  const [copies, setCopies] = useState(1)
  const [single, setSingle] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  useEffect(() => {
    let active = true
    setPolicy(null); setMessage('')
    if (!storeCode || storeCode !== verifiedStoreCode || businessType !== 'FOOD') return () => { active = false }
    void fetch('/api/store/settings', { cache: 'no-store' }).then(async (response) => {
      if (!response.ok) throw new Error('SETTINGS_READ_FAILED')
      const data = await response.json() as Policy
      if (!active || data.storeCode !== storeCode || data.businessType !== 'FOOD') return
      setPolicy(data); setCopies(data.kitchenTicketCopies); setSingle(data.kitchenSingleItemEnabled)
    }).catch(() => { if (active) setMessage(t('printSettings.kitchenPolicyReadFailed')) })
    return () => { active = false }
  }, [storeCode, verifiedStoreCode, businessType, lang])
  if (!storeCode || storeCode !== verifiedStoreCode || businessType !== 'FOOD') return null
  if (!policy) return message ? <p role="status">{message}</p> : null
  const save = async () => {
    setSaving(true); setMessage('')
    try {
      const response = await fetch('/api/store/settings', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expectedStoreCode: policy.storeCode, kitchenTicketCopies: copies, kitchenSingleItemEnabled: single }) })
      if (!response.ok) throw new Error('SETTINGS_SAVE_FAILED')
      const data = await response.json()
      setCopies(data.kitchenTicketCopies); setSingle(data.kitchenSingleItemEnabled)
      setMessage(t('printSettings.kitchenPolicySaved'))
    } catch { setMessage(t('printSettings.kitchenPolicySaveFailed')) } finally { setSaving(false) }
  }
  return <fieldset disabled={saving} style={{ border: '1px solid #cbd5e1', borderRadius: 12, padding: 16, display: 'grid', gap: 12 }}>
    <legend>{t('printSettings.kitchenPolicyTitle')}</legend>
    <label>{t('printSettings.kitchenPolicyCopies')} <select value={copies} onChange={(event) => setCopies(Number(event.target.value))}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
    <label><input type="checkbox" checked={single} onChange={(event) => setSingle(event.target.checked)} /> {t('printSettings.kitchenPolicySingle')}</label>
    <button type="button" onClick={() => void save()}>{t('printSettings.kitchenPolicySave')}</button>
    {message && <p role="status">{message}</p>}
  </fieldset>
}
