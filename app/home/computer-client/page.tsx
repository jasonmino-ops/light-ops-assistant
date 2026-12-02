'use client'

import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { apiFetch } from '@/lib/api'
import { useLocale } from '@/app/components/LangProvider'
import { useWorkMode } from '@/app/components/WorkModeProvider'
import { useManagementReturnHref } from '@/app/components/useManagementReturnHref'
import TabletDeviceManager from '@/app/desktop/tablet/TabletDeviceManager'

type PendingRequest = {
  requestId: string
  computerName: string
  agentVersion: string | null
  osVersion: string | null
  status: string
  requestedAt: string
}

type ManagedComputer = {
  computerId: string
  computerName: string
  agentVersion: string | null
  boundAt: string | null
  disabledAt: string | null
  status: 'ACTIVE' | 'DISABLED'
  reapplyAllowed?: boolean
  reapplyConsumed?: boolean
}

type ActivationStore = {
  id: string
  name: string
  code: string
  currencyCode: string
}

type IssuedActivationPin = {
  pin: string
  expiresAt: string
  storeId: string
}

type UnifiedTerminal = {
  terminalId: string
  identityKind: 'DESKTOP_DEVICE' | 'LEGACY_COMPUTER_BINDING'
  displayName: string
  status: 'ACTIVE' | 'DISABLED' | 'REVOKED' | 'EXPIRED'
  activatedAt: string
  lastSeenAt: string | null
  credentialExpiresAt: string | null
  agentVersion: string | null
  posSession: {
    state: 'ACTIVE' | 'NOT_ESTABLISHED' | 'EXPIRED'
    expiresAt: string | null
    lastSeenAt: string | null
  } | null
  legalActions: { disable: boolean; revoke: boolean }
}

function formatTime(iso: string | null) {
  if (!iso) return '—'
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

export default function ComputerClientPage() {
  const router = useRouter()
  const { t } = useLocale()
  const managementReturnHref = useManagementReturnHref()
  const { effectiveRole, storeCode } = useWorkMode()

  const [requests, setRequests] = useState<PendingRequest[]>([])
  const [boundComputers, setBoundComputers] = useState<ManagedComputer[]>([])
  const [disabledComputers, setDisabledComputers] = useState<ManagedComputer[]>([])
  const [terminals, setTerminals] = useState<UnifiedTerminal[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const [activationStore, setActivationStore] = useState<ActivationStore | null>(null)
  const [tabletStore, setTabletStore] = useState<string | null>(null)
  const [activationStoreLoading, setActivationStoreLoading] = useState(true)
  const [activationError, setActivationError] = useState('')
  const [activationIssuing, setActivationIssuing] = useState(false)
  const [issuedActivationPin, setIssuedActivationPin] = useState<IssuedActivationPin | null>(null)
  const [activationPinCopied, setActivationPinCopied] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadFailed(false)
    try {
      const [res, terminalsRes] = await Promise.all([
        apiFetch('/api/computer-client/requests', { cache: 'no-store' }),
        apiFetch('/api/computer-client/terminals', { cache: 'no-store' }),
      ])
      if (!res.ok || !terminalsRes.ok) throw new Error('LOAD_FAILED')
      const data = await res.json()
      const terminalsData = await terminalsRes.json()
      setRequests(Array.isArray(data.requests) ? data.requests : [])
      setBoundComputers(Array.isArray(data.boundComputers) ? data.boundComputers : [])
      setDisabledComputers(Array.isArray(data.disabledComputers) ? data.disabledComputers : [])
      setTerminals(Array.isArray(terminalsData.terminals) ? terminalsData.terminals : [])
    } catch {
      setLoadFailed(true)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (effectiveRole !== 'OWNER') router.replace('/home')
  }, [effectiveRole, router])

  useEffect(() => {
    if (effectiveRole === 'OWNER') void load()
  }, [effectiveRole, load])

  useEffect(() => {
    setActivationStore(null)
    setIssuedActivationPin(null)
    setActivationPinCopied(false)
    setActivationError('')

    if (effectiveRole !== 'OWNER') return
    if (!storeCode) {
      setActivationStoreLoading(true)
      return
    }

    let active = true
    setActivationStoreLoading(true)
    apiFetch('/api/stores', { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('STORE_LOAD_FAILED')
        const stores = await response.json() as ActivationStore[]
        const currentStore = stores.find((store) => store.code === storeCode)
        if (!currentStore) throw new Error('CURRENT_STORE_NOT_FOUND')
        if (active) setActivationStore(currentStore)
      })
      .catch(() => {
        if (active) setActivationError(t('home.computerActivationStoreUnavailable'))
      })
      .finally(() => {
        if (active) setActivationStoreLoading(false)
      })

    return () => { active = false }
  }, [effectiveRole, storeCode, t])

  useEffect(() => {
    if (effectiveRole !== 'OWNER' || !storeCode || activationStore?.code !== storeCode || activationStore.currencyCode !== 'USD') {
      setTabletStore(null)
      return
    }
    const controller = new AbortController()
    setTabletStore(null)
    void fetch(`/api/dine-in/eligibility?storeCode=${encodeURIComponent(storeCode)}`, {
      cache: 'no-store', credentials: 'same-origin', signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return
      const data = await response.json()
      if (!controller.signal.aborted && data.role === 'OWNER' && data.operatorSource === 'ACCOUNT' &&
          data.store?.code === storeCode && data.store?.currencyCode === 'USD' && data.recoveryAvailable === true &&
          Array.isArray(data.reasons) && !data.reasons.includes('BUSINESS_TYPE_NOT_FOOD')) {
        setTabletStore(storeCode)
      }
    }).catch(() => {})
    return () => controller.abort()
  }, [activationStore, effectiveRole, storeCode])

  async function generateActivationPin() {
    if (!activationStore || activationIssuing) return
    if (issuedActivationPin && !window.confirm(t('home.computerActivationConfirmRegenerate'))) return

    setActivationIssuing(true)
    setActivationError('')
    setActivationPinCopied(false)
    try {
      const response = await apiFetch('/api/desktop/activation-pins', {
        method: 'POST',
        body: JSON.stringify({ storeId: activationStore.id }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error('PIN_ISSUE_FAILED')
      if (
        typeof body.pin !== 'string'
        || !/^\d{6}$/.test(body.pin)
        || body.storeId !== activationStore.id
        || typeof body.expiresAt !== 'string'
      ) {
        throw new Error('INVALID_PIN_RESPONSE')
      }
      setIssuedActivationPin({
        pin: body.pin,
        expiresAt: body.expiresAt,
        storeId: body.storeId,
      })
    } catch {
      setIssuedActivationPin(null)
      setActivationError(t('home.computerActivationGenerateFailed'))
    } finally {
      setActivationIssuing(false)
    }
  }

  async function copyActivationPin() {
    if (!issuedActivationPin) return
    try {
      await navigator.clipboard.writeText(issuedActivationPin.pin)
      setActivationPinCopied(true)
      return
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = issuedActivationPin.pin
      textarea.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none'
      document.body.appendChild(textarea)
      textarea.focus()
      textarea.select()
      try {
        if (!document.execCommand('copy')) throw new Error('COPY_FAILED')
        setActivationPinCopied(true)
      } catch {
        setActivationError(t('home.computerActivationCopyFailed'))
      } finally {
        document.body.removeChild(textarea)
      }
    }
  }

  const decide = useCallback(
    async (requestId: string, action: 'approve' | 'reject') => {
      if (action === 'reject' && !window.confirm(t('home.computerClientConfirmReject'))) return
      setBusyId(requestId)
      setNotice(null)
      try {
        const res = await apiFetch(`/api/computer-client/requests/${requestId}/${action}`, {
          method: 'POST',
        })
        if (res.ok) {
          setRequests((list) => list.filter((item) => item.requestId !== requestId))
          setNotice({
            kind: 'ok',
            text: t(
              action === 'approve' ? 'home.computerClientApproved' : 'home.computerClientRejected',
            ),
          })
          return
        }
        // 状态已被其它端改变（超时、已处理）→ 刷新列表，避免界面与云端不一致
        if (res.status === 409 || res.status === 404) {
          setNotice({ kind: 'err', text: t('home.computerClientStateChanged') })
          void load()
          return
        }
        setNotice({ kind: 'err', text: t('home.computerClientActionFailed') })
      } catch {
        setNotice({ kind: 'err', text: t('home.computerClientActionFailed') })
      } finally {
        setBusyId(null)
      }
    },
    [load, t],
  )

  const disableComputer = useCallback(
    async (computerId: string) => {
      if (!window.confirm(t('home.computerClientConfirmDisable'))) return
      setBusyId(computerId)
      setNotice(null)
      try {
        const res = await apiFetch(
          `/api/computer-client/computers/${computerId}/disable`,
          { method: 'POST' },
        )
        if (!res.ok) {
          setNotice({ kind: 'err', text: t('home.computerClientDisableFailed') })
          if (res.status === 404 || res.status === 409) void load()
          return
        }
        setNotice({ kind: 'ok', text: t('home.computerClientDisabled') })
        await load()
      } catch {
        setNotice({ kind: 'err', text: t('home.computerClientDisableFailed') })
      } finally {
        setBusyId(null)
      }
    },
    [load, t],
  )

  const allowReapply = useCallback(
    async (computerId: string) => {
      if (!window.confirm(t('home.computerClientConfirmRestoreUse'))) return
      setBusyId(computerId)
      setNotice(null)
      try {
        const res = await apiFetch(
          `/api/computer-client/computers/${computerId}/reapply`,
          { method: 'POST' },
        )
        if (!res.ok) {
          setNotice({ kind: 'err', text: t('home.computerClientRestoreUseFailed') })
          return
        }
        setDisabledComputers((list) =>
          list.map((item) =>
            item.computerId === computerId
              ? { ...item, reapplyAllowed: true, reapplyConsumed: false }
              : item,
          ),
        )
        setNotice({ kind: 'ok', text: t('home.computerClientRestoreUseAllowed') })
      } catch {
        setNotice({ kind: 'err', text: t('home.computerClientRestoreUseFailed') })
      } finally {
        setBusyId(null)
      }
    },
    [t],
  )

  const revokeDesktop = useCallback(
    async (terminalId: string) => {
      const deviceId = terminalId.startsWith('desktop:') ? terminalId.slice('desktop:'.length) : ''
      if (!deviceId || !window.confirm(t('home.computerClientConfirmRevokeDesktop'))) return
      setBusyId(terminalId)
      setNotice(null)
      try {
        const res = await apiFetch(`/api/desktop/devices/${deviceId}/revoke`, {
          method: 'POST',
          body: JSON.stringify({ reason: 'OWNER_TERMINAL_MANAGEMENT' }),
        })
        if (!res.ok) {
          setNotice({ kind: 'err', text: t('home.computerClientRevokeDesktopFailed') })
          if (res.status === 404 || res.status === 409) void load()
          return
        }
        setNotice({ kind: 'ok', text: t('home.computerClientRevokedDesktop') })
        await load()
      } catch {
        setNotice({ kind: 'err', text: t('home.computerClientRevokeDesktopFailed') })
      } finally {
        setBusyId(null)
      }
    },
    [load, t],
  )

  if (effectiveRole !== 'OWNER') return null

  return (
    <main style={s.page}>
      <div style={s.content}>
        <Link href={managementReturnHref ?? '/home'} style={s.backLink}>
          ← {t('common.back')}
        </Link>

        <section style={s.intro} aria-labelledby="computer-client-management-title">
          <div style={s.introHeading}>
            <div style={s.icon} aria-hidden="true">🖥️</div>
            <div>
              <h1 id="computer-client-management-title" style={s.title}>
                {t('home.computerClientManagementTitle')}
              </h1>
              <p style={s.description}>{t('home.computerClientManagementDesc')}</p>
            </div>
          </div>
        </section>

        <section
          style={s.activationSection}
          aria-labelledby="desktop-activation-pin-title"
          data-desktop-activation-pin="owner-entry"
        >
          <div style={s.sectionHeading}>
            <span style={s.sectionIconActivation} aria-hidden="true">🔐</span>
            <div>
              <h2 id="desktop-activation-pin-title" style={s.sectionTitle}>
                {t('home.computerActivationTitle')}
              </h2>
              <p style={s.activationDescription}>{t('home.computerActivationDesc')}</p>
            </div>
          </div>

          <div style={s.activationStore} data-desktop-activation-store>
            <span>{t('home.computerActivationCurrentStore')}</span>
            <strong>
              {activationStore
                ? `${activationStore.name} · ${activationStore.code}`
                : t('home.computerActivationStoreLoading')}
            </strong>
          </div>

          {activationError && <div style={s.noticeErr}>{activationError}</div>}

          {issuedActivationPin ? (
            <div data-desktop-activation-result>
              <div style={s.activationPinLabel}>{t('home.computerActivationPinLabel')}</div>
              <div style={s.activationPin} aria-label={t('home.computerActivationPinLabel')}>
                {issuedActivationPin.pin}
              </div>
              <p style={s.activationValidity}>{t('home.computerActivationValidity')}</p>
              <p style={s.activationInstruction}>{t('home.computerActivationInstruction')}</p>
              <div style={s.activationActions}>
                <button type="button" style={s.copyPinBtn} onClick={() => void copyActivationPin()}>
                  {activationPinCopied
                    ? t('home.computerActivationCopied')
                    : t('home.computerActivationCopy')}
                </button>
                <button
                  type="button"
                  style={s.regeneratePinBtn}
                  disabled={activationIssuing}
                  onClick={() => void generateActivationPin()}
                >
                  {activationIssuing
                    ? t('home.computerActivationGenerating')
                    : t('home.computerActivationRegenerate')}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              style={s.generatePinBtn}
              disabled={activationStoreLoading || !activationStore || activationIssuing}
              onClick={() => void generateActivationPin()}
            >
              {activationIssuing
                ? t('home.computerActivationGenerating')
                : t('home.computerActivationGenerate')}
            </button>
          )}
        </section>

        {storeCode && tabletStore === storeCode && <TabletDeviceManager key={storeCode} storeCode={storeCode} surface="management" />}

        <section style={s.pendingSection} aria-labelledby="terminals-title">
          <div style={s.sectionHeading}>
            <span style={s.sectionIconActive} aria-hidden="true">🖥️</span>
            <div>
              <h2 id="terminals-title" style={s.sectionTitle}>
                {t('home.computerClientTerminalsTitle')}
              </h2>
              <p style={s.activationDescription}>{t('home.computerClientTerminalsDesc')}</p>
            </div>
          </div>
          {loading ? (
            <div style={s.compactEmpty}>{t('home.computerClientLoading')}</div>
          ) : loadFailed ? (
            <div style={s.compactEmpty}>{t('home.computerClientLoadFailed')}</div>
          ) : terminals.length === 0 ? (
            <div style={s.compactEmpty}>{t('home.computerClientTerminalsEmpty')}</div>
          ) : (
            <div style={s.cardList}>
              {terminals.map((terminal) => (
                <div key={terminal.terminalId} style={terminal.status === 'ACTIVE' ? s.card : s.cardDisabled}>
                  <div style={s.cardHeader}>
                    <div>
                      <div style={s.cardName}>{terminal.displayName}</div>
                      <div style={s.terminalKind}>{terminal.identityKind === 'DESKTOP_DEVICE'
                        ? t('home.computerClientDesktopIdentity')
                        : t('home.computerClientLegacyIdentity')}</div>
                    </div>
                    <span style={terminal.status === 'ACTIVE' ? s.statusActive : s.statusDisabled}>
                      {terminal.status === 'ACTIVE'
                        ? t('home.computerClientStatusActive')
                        : terminal.status === 'DISABLED'
                          ? t('home.computerClientStatusDisabled')
                          : terminal.status === 'REVOKED'
                            ? t('home.computerClientStatusRevoked')
                            : t('home.computerClientStatusExpired')}
                    </span>
                  </div>
                  <dl style={s.metaList}>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientCurrentStatus')}</dt>
                      <dd style={s.metaValue}>{terminal.status === 'ACTIVE'
                        ? t('home.computerClientStatusActive')
                        : terminal.status === 'DISABLED'
                          ? t('home.computerClientStatusDisabled')
                          : terminal.status === 'REVOKED'
                            ? t('home.computerClientStatusRevoked')
                            : t('home.computerClientStatusExpired')}</dd>
                    </div>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientPosSession')}</dt>
                      <dd style={s.metaValue}>{terminal.posSession
                        ? terminal.posSession.state === 'ACTIVE'
                          ? t('home.computerClientPosSessionActive')
                          : terminal.posSession.state === 'EXPIRED'
                            ? t('home.computerClientPosSessionExpired')
                            : t('home.computerClientPosSessionMissing')
                        : t('home.computerClientNotApplicable')}</dd>
                    </div>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientActivatedAt')}</dt>
                      <dd style={s.metaValue}>{formatTime(terminal.activatedAt)}</dd>
                    </div>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientLastSeenAt')}</dt>
                      <dd style={s.metaValue}>{formatTime(terminal.lastSeenAt)}</dd>
                    </div>
                  </dl>
                  {terminal.legalActions.revoke && (
                    <button
                      type="button"
                      style={s.disableBtn}
                      disabled={busyId !== null}
                      onClick={() => void revokeDesktop(terminal.terminalId)}
                    >
                      {busyId === terminal.terminalId
                        ? t('home.computerClientRevokingDesktop')
                        : t('home.computerClientRevokeDesktop')}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section style={s.pendingSection} aria-labelledby="pending-computers-title">
          <div style={s.sectionHeading}>
            <span style={s.sectionIcon} aria-hidden="true">⌛</span>
            <h2 id="pending-computers-title" style={s.sectionTitle}>
              {t('home.computerClientPendingTitle')}
            </h2>
          </div>

          <div
            style={s.requestStateRegion}
            data-computer-request-region="loading-error-list"
            aria-live="polite"
          >
            {notice && (
              <div style={notice.kind === 'ok' ? s.noticeOk : s.noticeErr}>{notice.text}</div>
            )}

            {loading ? (
              <div style={s.emptyState}>
                <div style={s.emptyIcon} aria-hidden="true">⏳</div>
                <h3 style={s.emptyTitle}>{t('home.computerClientLoading')}</h3>
              </div>
            ) : loadFailed ? (
              <div style={s.emptyState}>
                <div style={s.emptyIcon} aria-hidden="true">⚠️</div>
                <h3 style={s.emptyTitle}>{t('home.computerClientLoadFailed')}</h3>
                <button type="button" style={s.retryBtn} onClick={() => void load()}>
                  {t('home.computerClientRetry')}
                </button>
              </div>
            ) : requests.length === 0 ? (
              <div style={s.emptyState}>
                <div style={s.emptyIcon} aria-hidden="true">🖥️</div>
                <h3 style={s.emptyTitle}>{t('home.computerClientEmptyTitle')}</h3>
                <p style={s.emptyDescription}>{t('home.computerClientEmptyDesc')}</p>
              </div>
            ) : (
              <div style={s.cardList}>
                {requests.map((item) => (
                  <div key={item.requestId} style={s.card}>
                    <div style={s.cardName}>{item.computerName}</div>
                    <dl style={s.metaList}>
                      <div style={s.metaRow}>
                        <dt style={s.metaKey}>{t('home.computerClientRequestedAt')}</dt>
                        <dd style={s.metaValue}>{formatTime(item.requestedAt)}</dd>
                      </div>
                      {item.osVersion && (
                        <div style={s.metaRow}>
                          <dt style={s.metaKey}>{t('home.computerClientSystem')}</dt>
                          <dd style={s.metaValue}>{item.osVersion}</dd>
                        </div>
                      )}
                      {item.agentVersion && (
                        <div style={s.metaRow}>
                          <dt style={s.metaKey}>{t('home.computerClientAgentVersion')}</dt>
                          <dd style={s.metaValue}>{item.agentVersion}</dd>
                        </div>
                      )}
                    </dl>
                    <div style={s.actionRow}>
                      <button
                        type="button"
                        style={busyId === item.requestId ? s.approveBtnBusy : s.approveBtn}
                        disabled={busyId !== null}
                        onClick={() => void decide(item.requestId, 'approve')}
                      >
                        {busyId === item.requestId
                          ? t('home.computerClientApproving')
                          : t('home.computerClientApprove')}
                      </button>
                      <button
                        type="button"
                        style={s.rejectBtn}
                        disabled={busyId !== null}
                        onClick={() => void decide(item.requestId, 'reject')}
                      >
                        {t('home.computerClientReject')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        <section style={s.pendingSection} aria-labelledby="bound-computers-title">
          <div style={s.sectionHeading}>
            <span style={s.sectionIconActive} aria-hidden="true">✓</span>
            <h2 id="bound-computers-title" style={s.sectionTitle}>
              {t('home.computerClientBoundTitle')}
            </h2>
          </div>
          {loading ? (
            <div style={s.compactEmpty}>{t('home.computerClientLoading')}</div>
          ) : loadFailed ? (
            <div style={s.compactEmpty}>{t('home.computerClientLoadFailed')}</div>
          ) : boundComputers.length === 0 ? (
            <div style={s.compactEmpty}>{t('home.computerClientBoundEmpty')}</div>
          ) : (
            <div style={s.cardList}>
              {boundComputers.map((item) => (
                <div key={item.computerId} style={s.card}>
                  <div style={s.cardHeader}>
                    <div style={s.cardName}>{item.computerName}</div>
                    <span style={s.statusActive}>{t('home.computerClientStatusActive')}</span>
                  </div>
                  <dl style={s.metaList}>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientComputerId')}</dt>
                      <dd style={s.metaValue}>{item.computerId}</dd>
                    </div>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientAgentVersion')}</dt>
                      <dd style={s.metaValue}>{item.agentVersion || '—'}</dd>
                    </div>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientBoundAt')}</dt>
                      <dd style={s.metaValue}>{formatTime(item.boundAt)}</dd>
                    </div>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientCurrentStatus')}</dt>
                      <dd style={s.metaValue}>{t('home.computerClientStatusActive')}</dd>
                    </div>
                  </dl>
                  <button
                    type="button"
                    style={s.disableBtn}
                    disabled={busyId !== null}
                    onClick={() => void disableComputer(item.computerId)}
                  >
                    {busyId === item.computerId
                      ? t('home.computerClientDisabling')
                      : t('home.computerClientDisable')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section style={s.pendingSection} aria-labelledby="disabled-computers-title">
          <div style={s.sectionHeading}>
            <span style={s.sectionIconDisabled} aria-hidden="true">⛔</span>
            <h2 id="disabled-computers-title" style={s.sectionTitle}>
              {t('home.computerClientDisabledTitle')}
            </h2>
          </div>
          {loading ? (
            <div style={s.compactEmpty}>{t('home.computerClientLoading')}</div>
          ) : loadFailed ? (
            <div style={s.compactEmpty}>{t('home.computerClientLoadFailed')}</div>
          ) : disabledComputers.length === 0 ? (
            <div style={s.compactEmpty}>{t('home.computerClientDisabledEmpty')}</div>
          ) : (
            <div style={s.cardList}>
              {disabledComputers.map((item) => (
                <div key={item.computerId} style={s.cardDisabled}>
                  <div style={s.cardHeader}>
                    <div style={s.cardName}>{item.computerName}</div>
                    <span style={s.statusDisabled}>
                      {t('home.computerClientStatusDisabled')}
                    </span>
                  </div>
                  <dl style={s.metaList}>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientComputerId')}</dt>
                      <dd style={s.metaValue}>{item.computerId}</dd>
                    </div>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientAgentVersion')}</dt>
                      <dd style={s.metaValue}>{item.agentVersion || '—'}</dd>
                    </div>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientBoundAt')}</dt>
                      <dd style={s.metaValue}>{formatTime(item.boundAt)}</dd>
                    </div>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientDisabledAt')}</dt>
                      <dd style={s.metaValue}>{formatTime(item.disabledAt)}</dd>
                    </div>
                    <div style={s.metaRow}>
                      <dt style={s.metaKey}>{t('home.computerClientCurrentStatus')}</dt>
                      <dd style={s.metaValue}>{t('home.computerClientStatusDisabled')}</dd>
                    </div>
                  </dl>
                  <button
                    type="button"
                    style={
                      item.reapplyAllowed ? s.restoreUseBtnWaiting : s.restoreUseBtn
                    }
                    disabled={busyId !== null || item.reapplyAllowed === true}
                    onClick={() => void allowReapply(item.computerId)}
                  >
                    {busyId === item.computerId
                      ? t('home.computerClientRestoringUse')
                      : item.reapplyConsumed
                        ? t('home.computerClientRestoreUseAgain')
                        : item.reapplyAllowed
                        ? t('home.computerClientWaitingReapply')
                        : t('home.computerClientRestoreUse')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </main>
  )
}

const s: Record<string, CSSProperties> = {
  page: {
    minHeight: 'calc(100vh - 64px)',
    padding: '18px 16px calc(36px + env(safe-area-inset-bottom))',
    background: 'var(--bg)',
  },
  content: {
    width: '100%',
    maxWidth: 560,
    margin: '0 auto',
    boxSizing: 'border-box',
  },
  backLink: {
    display: 'inline-flex',
    alignItems: 'center',
    minHeight: 36,
    marginBottom: 12,
    color: 'var(--blue)',
    fontSize: 13,
    fontWeight: 800,
    textDecoration: 'none',
  },
  intro: {
    padding: '20px 18px',
    border: '1px solid #e2e8f0',
    borderRadius: 20,
    background: 'var(--card)',
    boxShadow: '0 10px 28px rgba(15,23,42,0.06)',
  },
  introHeading: {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 13,
  },
  icon: {
    width: 48,
    height: 48,
    display: 'grid',
    placeItems: 'center',
    flex: '0 0 auto',
    borderRadius: 15,
    background: '#f5f3ff',
    fontSize: 23,
  },
  title: {
    margin: 0,
    color: 'var(--text)',
    fontSize: 21,
    fontWeight: 900,
    lineHeight: 1.3,
  },
  description: {
    margin: '7px 0 0',
    color: 'var(--muted)',
    fontSize: 14,
    lineHeight: 1.65,
  },
  pendingSection: {
    marginTop: 14,
    padding: '18px 16px 16px',
    border: '1px solid #e2e8f0',
    borderRadius: 20,
    background: 'var(--card)',
    boxShadow: '0 10px 28px rgba(15,23,42,0.05)',
  },
  activationSection: {
    marginTop: 14,
    padding: '18px 16px 16px',
    border: '1px solid #bfdbfe',
    borderRadius: 20,
    background: '#fff',
    boxShadow: '0 10px 28px rgba(15,23,42,0.05)',
  },
  sectionHeading: {
    display: 'flex',
    alignItems: 'center',
    gap: 9,
    marginBottom: 14,
  },
  sectionIcon: {
    width: 32,
    height: 32,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 10,
    background: '#fff7ed',
    fontSize: 16,
  },
  sectionIconActive: {
    width: 32,
    height: 32,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 10,
    background: '#dcfce7',
    color: '#15803d',
    fontSize: 16,
    fontWeight: 900,
  },
  sectionIconDisabled: {
    width: 32,
    height: 32,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 10,
    background: '#fee2e2',
    fontSize: 16,
  },
  sectionIconActivation: {
    width: 32,
    height: 32,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 10,
    background: '#dbeafe',
    fontSize: 16,
  },
  sectionTitle: {
    margin: 0,
    color: 'var(--text)',
    fontSize: 16,
    fontWeight: 900,
    lineHeight: 1.35,
  },
  activationDescription: {
    margin: '4px 0 0',
    color: 'var(--muted)',
    fontSize: 12.5,
    lineHeight: 1.55,
  },
  activationStore: {
    display: 'flex',
    justifyContent: 'space-between',
    gap: 12,
    marginBottom: 14,
    padding: '10px 12px',
    borderRadius: 12,
    background: '#f8fafc',
    color: '#475569',
    fontSize: 12,
    lineHeight: 1.5,
  },
  activationPinLabel: {
    color: '#475569',
    fontSize: 12,
    fontWeight: 800,
    textAlign: 'center',
  },
  activationPin: {
    marginTop: 8,
    minHeight: 76,
    display: 'grid',
    placeItems: 'center',
    border: '1px solid #93c5fd',
    borderRadius: 14,
    background: '#eff6ff',
    color: '#1e3a8a',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    fontSize: 36,
    fontWeight: 900,
    letterSpacing: 4,
  },
  activationValidity: {
    margin: '10px 0 0',
    color: '#1e40af',
    fontSize: 12.5,
    fontWeight: 800,
    textAlign: 'center',
    lineHeight: 1.5,
  },
  activationInstruction: {
    margin: '6px 0 0',
    color: '#64748b',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 1.55,
  },
  activationActions: {
    display: 'grid',
    gridTemplateColumns: '1fr 1fr',
    gap: 10,
    marginTop: 14,
  },
  generatePinBtn: {
    width: '100%',
    minHeight: 44,
    border: 'none',
    borderRadius: 12,
    background: 'var(--blue)',
    color: '#fff',
    fontSize: 14,
    fontWeight: 900,
    cursor: 'pointer',
  },
  copyPinBtn: {
    minHeight: 42,
    border: 'none',
    borderRadius: 12,
    background: 'var(--blue)',
    color: '#fff',
    fontSize: 13,
    fontWeight: 900,
    cursor: 'pointer',
  },
  regeneratePinBtn: {
    minHeight: 42,
    border: '1px solid #bfdbfe',
    borderRadius: 12,
    background: '#fff',
    color: '#1d4ed8',
    fontSize: 13,
    fontWeight: 900,
    cursor: 'pointer',
  },
  requestStateRegion: {
    minHeight: 220,
  },
  emptyState: {
    minHeight: 220,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '26px 18px',
    border: '1px dashed #cbd5e1',
    borderRadius: 16,
    background: '#f8fafc',
    textAlign: 'center',
    boxSizing: 'border-box',
  },
  emptyIcon: {
    width: 52,
    height: 52,
    display: 'grid',
    placeItems: 'center',
    borderRadius: 16,
    background: '#eef2ff',
    fontSize: 24,
    opacity: 0.78,
  },
  emptyTitle: {
    margin: '14px 0 0',
    color: 'var(--text)',
    fontSize: 16,
    fontWeight: 900,
    lineHeight: 1.4,
  },
  emptyDescription: {
    maxWidth: 390,
    margin: '9px 0 0',
    padding: '11px 12px',
    border: '1px solid #ddd6fe',
    borderRadius: 12,
    background: '#f5f3ff',
    color: '#6d28d9',
    fontSize: 12.5,
    fontWeight: 700,
    lineHeight: 1.65,
  },
  noticeOk: {
    marginBottom: 12,
    padding: '10px 12px',
    border: '1px solid #bbf7d0',
    borderRadius: 12,
    background: '#f0fdf4',
    color: '#15803d',
    fontSize: 12.5,
    fontWeight: 800,
    lineHeight: 1.6,
  },
  noticeErr: {
    marginBottom: 12,
    padding: '10px 12px',
    border: '1px solid #fecaca',
    borderRadius: 12,
    background: '#fef2f2',
    color: '#b91c1c',
    fontSize: 12.5,
    fontWeight: 800,
    lineHeight: 1.6,
  },
  retryBtn: {
    marginTop: 14,
    minHeight: 40,
    padding: '0 20px',
    border: '1px solid #cbd5e1',
    borderRadius: 12,
    background: 'var(--card)',
    color: 'var(--text)',
    fontSize: 13.5,
    fontWeight: 800,
    cursor: 'pointer',
  },
  cardList: {
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
  },
  card: {
    padding: '14px 14px 13px',
    border: '1px solid #e2e8f0',
    borderRadius: 16,
    background: '#f8fafc',
  },
  cardDisabled: {
    padding: '14px 14px 13px',
    border: '1px solid #fecaca',
    borderRadius: 16,
    background: '#fff7f7',
  },
  cardHeader: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  cardName: {
    color: 'var(--text)',
    fontSize: 15.5,
    fontWeight: 900,
    lineHeight: 1.35,
    wordBreak: 'break-word',
  },
  terminalKind: {
    marginTop: 4,
    color: 'var(--muted)',
    fontSize: 11.5,
    fontWeight: 700,
  },
  metaList: {
    margin: '10px 0 0',
  },
  metaRow: {
    display: 'flex',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 12,
    padding: '5px 0',
  },
  metaKey: {
    margin: 0,
    color: 'var(--muted)',
    fontSize: 12.5,
    fontWeight: 700,
    whiteSpace: 'nowrap',
  },
  metaValue: {
    margin: 0,
    color: 'var(--text)',
    fontSize: 12.5,
    fontWeight: 800,
    textAlign: 'right',
    wordBreak: 'break-word',
  },
  actionRow: {
    display: 'flex',
    gap: 10,
    marginTop: 13,
  },
  compactEmpty: {
    padding: '22px 16px',
    border: '1px dashed #cbd5e1',
    borderRadius: 14,
    background: '#f8fafc',
    color: 'var(--muted)',
    fontSize: 13,
    fontWeight: 700,
    textAlign: 'center',
  },
  statusActive: {
    flex: '0 0 auto',
    padding: '4px 8px',
    borderRadius: 999,
    background: '#dcfce7',
    color: '#15803d',
    fontSize: 11,
    fontWeight: 900,
  },
  statusDisabled: {
    flex: '0 0 auto',
    padding: '4px 8px',
    borderRadius: 999,
    background: '#fee2e2',
    color: '#b91c1c',
    fontSize: 11,
    fontWeight: 900,
  },
  disableBtn: {
    width: '100%',
    minHeight: 42,
    marginTop: 13,
    border: '1px solid #fecaca',
    borderRadius: 12,
    background: 'var(--card)',
    color: '#b91c1c',
    fontSize: 14,
    fontWeight: 900,
    cursor: 'pointer',
  },
  restoreUseBtn: {
    width: '100%',
    minHeight: 42,
    marginTop: 13,
    border: '1px solid #bfdbfe',
    borderRadius: 12,
    background: 'var(--card)',
    color: 'var(--blue)',
    fontSize: 14,
    fontWeight: 900,
    cursor: 'pointer',
  },
  restoreUseBtnWaiting: {
    width: '100%',
    minHeight: 42,
    marginTop: 13,
    border: '1px solid #e2e8f0',
    borderRadius: 12,
    background: '#f8fafc',
    color: '#64748b',
    fontSize: 14,
    fontWeight: 900,
    cursor: 'default',
  },
  approveBtn: {
    flex: 1,
    minHeight: 44,
    border: 'none',
    borderRadius: 12,
    background: 'var(--blue)',
    color: '#fff',
    fontSize: 14.5,
    fontWeight: 900,
    cursor: 'pointer',
  },
  approveBtnBusy: {
    flex: 1,
    minHeight: 44,
    border: 'none',
    borderRadius: 12,
    background: '#94a3b8',
    color: '#fff',
    fontSize: 14.5,
    fontWeight: 900,
    cursor: 'default',
  },
  rejectBtn: {
    minHeight: 44,
    padding: '0 18px',
    border: '1px solid #fecaca',
    borderRadius: 12,
    background: 'var(--card)',
    color: '#b91c1c',
    fontSize: 14,
    fontWeight: 800,
    cursor: 'pointer',
  },
}
