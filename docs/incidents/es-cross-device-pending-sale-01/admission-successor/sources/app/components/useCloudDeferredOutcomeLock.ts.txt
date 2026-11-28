'use client'

import { useEffect, useRef, useState } from 'react'
import { apiFetch } from '@/lib/api'

/** Original-order uncertainty survives sheet remounts. Reconciliation is read-only;
 * a nonterminal read never grants permission to submit the mutation again. */
export function useCloudDeferredOutcomeLock(orderNo: string, enabled: boolean) {
  const key = `cloud-defer:unknown:${orderNo}`
  const [uncertain, setUncertain] = useState(enabled)
  const blocked = useRef(enabled)
  const inFlight = useRef(false)
  useEffect(() => {
    let remembered = enabled
    if (enabled) {
      try { remembered = Boolean(sessionStorage.getItem(key)) } catch { /* unavailable storage fails closed */ }
    }
    blocked.current = remembered
    setUncertain(remembered)
  }, [enabled, key])
  function blockedNow() {
    if (!enabled) return false
    try {
      if (sessionStorage.getItem(key)) { blocked.current = true; setUncertain(true) }
    } catch { blocked.current = true; setUncertain(true) }
    return blocked.current
  }
  function begin() {
    if (inFlight.current || blocked.current) return false
    if (enabled) {
      try {
        if (sessionStorage.getItem(key)) {
          blocked.current = true; setUncertain(true); return false
        }
        // A reload after dispatch must observe uncertainty, even before a response.
        sessionStorage.setItem(key, 'PENDING')
      } catch {
        blocked.current = true; setUncertain(true); return false
      }
      blocked.current = true
      setUncertain(true)
    }
    inFlight.current = true
    return true
  }
  function resolved() {
    if (!enabled) return true
    try { sessionStorage.removeItem(key) } catch { return false }
    blocked.current = false
    setUncertain(false)
    return true
  }
  function end() { inFlight.current = false }
  function markUnknown() {
    blocked.current = true
    setUncertain(true)
    try { sessionStorage.setItem(key, 'UNKNOWN') } catch { /* the current sheet remains locked */ }
  }
  async function reconcile(): Promise<'PAID' | 'CANCELLED' | null> {
    if (!enabled || inFlight.current) return null
    inFlight.current = true
    try {
      const response = await apiFetch(`/api/cloud-deferred-sales?${new URLSearchParams({ orderNo })}`, { cache: 'no-store' })
      const value = await response.json()
      let action: string | null
      try { action = sessionStorage.getItem(key) } catch { return null }
      const terminal = action === 'recover'
        ? value.print?.state === 'PRINTED' || value.print?.reason === 'RECOVERY_FAILED_NOT_CROSSED'
        : value.state === 'PAID' || value.state === 'CANCELLED'
      if (!response.ok || !terminal) return null
      try { sessionStorage.removeItem(key) } catch { /* authoritative terminal state remains valid */ }
      blocked.current = false
      setUncertain(false)
      return value.state
    } finally { inFlight.current = false }
  }
  return { uncertain, blockedNow, begin, end, resolved, markUnknown, reconcile }
}
