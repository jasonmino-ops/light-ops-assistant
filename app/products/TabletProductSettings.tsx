'use client'

import { useEffect, useRef, useState } from 'react'
import { staffRequest } from '@/app/desktop/tablet/staff-ledger'

type Override = 'SOLD_OUT' | 'STAFF_ONLY'
type Policy = { version: string; csrfToken: string; productOverrides: Record<string, Override> }

export function useTabletProductSettings(storeCode: string | null) {
  const [policy, setPolicy] = useState<(Policy & { storeCode: string }) | null>(null)
  const [draft, setDraft] = useState<Record<string, Override>>({})
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [reload, setReload] = useState(0)
  const scope = useRef(storeCode)
  scope.current = storeCode

  useEffect(() => {
    setPolicy(null)
    setEditing(false)
    setBusy(false)
    setMessage('')
    if (!storeCode) return
    const controller = new AbortController()
    void staffRequest<Policy>(storeCode, 'policy', undefined, undefined, 'GET', controller.signal, 'account')
      .then(result => {
        if (controller.signal.aborted || result.outcome !== 'OK') return
        setPolicy({ ...result.data, storeCode })
        setDraft(result.data.productOverrides)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [storeCode, reload])

  const visible = !!policy && policy.storeCode === storeCode
  async function save() {
    if (!storeCode || !policy || !visible || busy) return
    setBusy(true)
    setMessage('')
    try {
      const response = await staffRequest(storeCode, 'policy', policy.csrfToken, {
        expectedVersion: policy.version, productOverrides: draft,
      }, 'PATCH', undefined, 'account')
      if (scope.current !== storeCode) return
      if (response.outcome !== 'OK') throw Error()
      const confirmed = await staffRequest<Policy>(storeCode, 'policy', undefined, undefined, 'GET', undefined, 'account')
      if (scope.current !== storeCode) return
      if (confirmed.outcome !== 'OK') throw Error()
      setPolicy({ ...confirmed.data, storeCode })
      setDraft(confirmed.data.productOverrides)
      setMessage('已保存本店平板点餐设置。')
    } catch {
      if (scope.current !== storeCode) return
      setPolicy(null)
      setMessage('未能确认保存结果，请重新读取本店设置后核对。')
    } finally {
      if (scope.current === storeCode) setBusy(false)
    }
  }

  const toolbar = (visible || (storeCode && message)) && <section aria-label="本店平板点餐">
    {visible && <button type="button" aria-expanded={editing} onClick={() => setEditing(!editing)} disabled={busy}>本店平板点餐</button>}
    {visible && editing && <>
      <p>使用上方商品搜索。此设置仅影响本店平板点餐。</p>
      <button type="button" disabled={busy} onClick={() => void save()}>保存平板点餐设置</button>
    </>}
    {message && <p role="status">{message} {!visible && <button type="button" onClick={() => setReload(n => n + 1)}>重新读取</button>}</p>}
  </section>
  function field(product: { id: string; name: string; status: string }) {
    return visible && editing && product.status === 'ACTIVE' && <label>
      平板点餐 <select aria-label={`${product.name}平板点餐`} value={draft[product.id] ?? 'AVAILABLE'} disabled={busy}
        onChange={event => {
          const value = event.target.value
          setDraft(previous => {
            const next = { ...previous }
            if (value === 'SOLD_OUT' || value === 'STAFF_ONLY') next[product.id] = value
            else delete next[product.id]
            return next
          })
        }}>
        <option value="AVAILABLE">正常可点</option>
        <option value="SOLD_OUT">平板已售罄</option>
        <option value="STAFF_ONLY">请服务员代点</option>
      </select>
    </label>
  }
  return { toolbar, field }
}
