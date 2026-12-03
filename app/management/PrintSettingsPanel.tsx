'use client'

import { useEffect, useRef, useState } from 'react'
import { useLocale } from '@/app/components/LangProvider'
import { DiningKitchenSettings } from './DiningKitchenSettings'
import type { PrintSettingsReply, PrintSettingsRequest, PrintSettingsState, UsbQueueChoice } from '../../desktop/src/shared/v3PrintSettings'

declare global {
  interface Window {
    eshopDesktopV3PrintSettings?: { request: (input: PrintSettingsRequest) => Promise<PrintSettingsReply> }
  }
}

const statusKeys: Record<string, string> = {
  PRINT_SETTINGS_AUTHORITY_REQUIRED: 'authority',
  NO_OWNER_SCOPED_BATCH: 'authority',
  CONTROL_PLANE_FENCED: 'authority',
  PRINT_SETTINGS_CANCELLED: 'cancelled',
  PRINT_SETTINGS_BUSY: 'busy',
  PRINT_SETTINGS_PENDING_REPORTS: 'pending',
  PRINT_SETTINGS_STORE_MISMATCH: 'store',
  ENDPOINT_CONFIG_REVISION_STALE: 'stale',
  ENDPOINT_CONFIG_INVALID: 'invalid',
  PRINT_SETTINGS_INPUT_INVALID: 'invalid',
  USB_QUEUE_NOT_READY: 'queueChanged',
  USB_QUEUE_DISCOVERY_FAILED: 'discovery',
  USB_FRONT_NOT_CONFIGURED: 'usbNotSaved',
  USB_TEST_FAILED_NOT_CROSSED: 'notSent',
  LOCAL_EFFECT_AMBIGUITY: 'unknown',
  USB_TEST_EXECUTION_UNVERIFIABLE: 'unknown',
  SETTINGS_SAVED: 'saved',
  USB_TEST_SPOOLED: 'spooled',
  TCP_TEST_SENT: 'tcpSent',
  TCP_TEST_FAILED_NOT_CROSSED: 'tcpNotSent',
  TCP_TEST_UNAVAILABLE: 'tcpTestUnavailable',
  TCP_TEST_TARGET_UNVERIFIED: 'tcpUnverified',
  PRINT_TEST_TARGET_CHANGED: 'testTargetChanged',
  PRINT_TEST_CONFIRMATION_REQUIRED: 'testRefreshFirst',
  PRINT_TEST_CONFIRMATION_EXPIRED: 'testConfirmationExpired',
}

const additionalCodes = new Set([
  'PRINT_SETTINGS_UNAVAILABLE', 'PRINT_SETTINGS_CHANGE_FAILED', 'PRINT_SETTINGS_ACCESS_DENIED',
  'ENDPOINT_CONFIG_CORRUPT', 'ENDPOINT_CONFIG_UNAVAILABLE',
  'ENDPOINT_IDENTITY_MISMATCH', 'ENDPOINT_SECURE_STORAGE_UNAVAILABLE', 'USB_TEST_UNAVAILABLE',
  'USB_TEST_NOT_EXECUTED', 'RUNTIME_STOPPED',
])

type Role = 'FRONT' | 'KITCHEN'
type SaveFeedback = { kind: 'saved' | 'failed' | 'cancelled' | 'unconfirmed' | 'refresh'; code?: string }

function sameUsbQueue(queue: UsbQueueChoice, endpoint: PrintSettingsState['front']) {
  return endpoint?.kind === 'USB' && queue.queueName === endpoint.queueName && queue.portName === endpoint.portName
}

function statusCode(value: string): string {
  return Object.hasOwn(statusKeys, value) || additionalCodes.has(value) ? value : 'PRINT_SETTINGS_UNAVAILABLE'
}

export function PrintSettingsPanel({ storeCode, onLegacy, legacyBusy }: {
  storeCode: string | null
  onLegacy: () => void
  legacyBusy: boolean
}) {
  const { t } = useLocale()
  const [state, setState] = useState<PrintSettingsState | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [preparedDevice, setPreparedDevice] = useState<{ storeCode: string; deviceId: string } | null>(null)
  const [frontKind, setFrontKind] = useState<'USB' | 'TCP'>('TCP')
  const [frontHost, setFrontHost] = useState('')
  const [frontPort, setFrontPort] = useState('9100')
  const [kitchenHost, setKitchenHost] = useState('')
  const [kitchenPort, setKitchenPort] = useState('9100')
  const [queues, setQueues] = useState<UsbQueueChoice[] | null>(null)
  const [draftQueue, setDraftQueue] = useState<UsbQueueChoice | null>(null)
  const [saveFeedback, setSaveFeedback] = useState<Partial<Record<Role, SaveFeedback>>>({})
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [unknownCode, setUnknownCode] = useState<string | null>(null)
  const [testLocked, setTestLocked] = useState<Partial<Record<Role, boolean>>>({})
  const requestVersion = useRef(0)
  const currentStore = useRef(storeCode)
  const operationBusy = useRef(false)
  currentStore.current = storeCode

  const savedFront = state?.front
  const savedKitchen = state?.kitchen
  const selected = queues?.find((queue) => queue.key === draftQueue?.key)
  const savedQueue = queues?.find((queue) => sameUsbQueue(queue, savedFront ?? null))
  const frontDirty = frontKind !== (savedFront?.kind ?? 'TCP') ||
    (!!draftQueue && !sameUsbQueue(draftQueue, savedFront ?? null)) ||
    frontHost !== (savedFront?.kind === 'TCP' ? savedFront.host : '') ||
    frontPort !== String(savedFront?.kind === 'TCP' ? savedFront.port : 9100)
  const kitchenDirty = kitchenHost !== (savedKitchen?.host ?? '') || kitchenPort !== String(savedKitchen?.port ?? 9100)
  const effectiveStatus = unknownCode ?? (state?.blockedCode === 'LOCAL_EFFECT_AMBIGUITY' ? state.blockedCode : status ?? state?.blockedCode)
  const canEdit = state?.mode === 'V3' && !state.blockedCode && !unknownCode && !needsRefresh && !busy

  function apply(snapshot: PrintSettingsState, keepDraft?: Role) {
    setState(snapshot)
    setNeedsRefresh(false)
    if (keepDraft !== 'FRONT') {
      setFrontKind(snapshot.front?.kind ?? 'TCP')
      setFrontHost(snapshot.front?.kind === 'TCP' ? snapshot.front.host : '')
      setFrontPort(snapshot.front?.kind === 'TCP' ? String(snapshot.front.port) : '9100')
      setDraftQueue(null)
    }
    if (keepDraft !== 'KITCHEN') {
      setKitchenHost(snapshot.kitchen?.host ?? '')
      setKitchenPort(snapshot.kitchen ? String(snapshot.kitchen.port) : '9100')
    }
  }

  function updateSave(role: Role, feedback?: SaveFeedback) {
    setSaveFeedback((previous) => ({ ...previous, [role]: feedback }))
  }

  useEffect(() => {
    const bridge = window.eshopDesktopV3PrintSettings
    const version = ++requestVersion.current
    operationBusy.current = false
    setBusy(false)
    setState(null)
    setStatus(null)
    setPreparedDevice(null)
    setQueues(null)
    setDraftQueue(null)
    setSaveFeedback({})
    setNeedsRefresh(false)
    setUnknownCode(null)
    setTestLocked({})
    if (!storeCode || !bridge) return
    let active = true
    bridge.request({ action: 'read', storeCode }).then((reply) => {
      if (!active || version !== requestVersion.current || currentStore.current !== storeCode) return
      if (reply.ok && 'state' in reply) apply(reply.state)
      else if (!reply.ok) setStatus(statusCode(reply.code))
    }).catch(() => {
      if (active && version === requestVersion.current && currentStore.current === storeCode) setStatus('PRINT_SETTINGS_UNAVAILABLE')
    })
    return () => { active = false; requestVersion.current++ }
  }, [storeCode])

  useEffect(() => {
    const bridge = window.eshopDesktopV3PrintSettings
    const authorityBlocked = (state?.blockedCode && statusKeys[state.blockedCode] === 'authority') ||
      (status && statusKeys[status] === 'authority')
    if (!bridge || !storeCode || !authorityBlocked || busy || unknownCode) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const refresh = async () => {
      const version = requestVersion.current
      try {
        const reply = await bridge.request({ action: 'read', storeCode })
        if (!active || operationBusy.current || version !== requestVersion.current || currentStore.current !== storeCode) return
        if (reply.ok && 'state' in reply) {
          const next = reply.state
          if (state?.mode !== 'V3') {
            apply(next)
          } else if (next.mode !== 'V3') {
            // Keep the displayed configuration and both drafts while authority is unavailable.
            setState({ ...state, blockedCode: next.blockedCode ?? 'PRINT_SETTINGS_AUTHORITY_REQUIRED' })
          } else if (next.revision !== state.revision || JSON.stringify([next.front, next.kitchen]) !== JSON.stringify([state.front, state.kitchen])) {
            setState({ ...state, blockedCode: next.blockedCode })
            setNeedsRefresh(true)
            setStatus('ENDPOINT_CONFIG_REVISION_STALE')
          } else {
            setState(next)
            setNeedsRefresh(false)
            if (!next.blockedCode || statusKeys[next.blockedCode] !== 'authority') {
              setSaveFeedback((previous) => {
                const updated = { ...previous }
                for (const role of ['FRONT', 'KITCHEN'] as const) {
                  if (statusKeys[updated[role]?.code ?? ''] === 'authority') delete updated[role]
                }
                return updated
              })
            }
          }
          if (next.mode !== 'V3' || next.revision === state?.revision || state?.mode !== 'V3') {
            setStatus((previous) => previous && statusKeys[previous] === 'authority' ? null : previous)
          }
        }
      } catch { /* A transient read failure must not alter drafts or unlock UNKNOWN. */ }
      finally { if (active) timer = setTimeout(refresh, 3_000) }
    }
    timer = setTimeout(refresh, 3_000)
    return () => { active = false; clearTimeout(timer) }
  }, [storeCode, state, status, busy, unknownCode])

  async function run(request: PrintSettingsRequest) {
    const bridge = window.eshopDesktopV3PrintSettings
    if (!bridge || operationBusy.current) return
    const version = ++requestVersion.current
    const isCurrent = () => version === requestVersion.current && currentStore.current === request.storeCode
    operationBusy.current = true
    setBusy(true)
    setStatus(null)
    if (request.action === 'save') updateSave(request.role)
    const testRole = request.action === 'test-role' ? request.role : request.action === 'test' ? 'FRONT' : null
    try {
      const reply = await bridge.request(request)
      if (!isCurrent()) return
      if (!reply.ok) {
        const code = statusCode(reply.code)
        if (request.action === 'read' || code === 'ENDPOINT_CONFIG_REVISION_STALE' || statusKeys[code] === 'authority') {
          setNeedsRefresh(true)
        }
        if (statusKeys[code] === 'authority') setStatus(code)
        if (code === 'LOCAL_EFFECT_AMBIGUITY' || (testRole &&
          ['USB_TEST_EXECUTION_UNVERIFIABLE', 'PRINT_SETTINGS_UNAVAILABLE'].includes(code))) {
          setUnknownCode(code)
        } else if (request.action === 'save') {
          updateSave(request.role, { kind: code === 'PRINT_SETTINGS_CANCELLED' ? 'cancelled' : 'failed', code })
        } else {
          setStatus(code)
        }
        if (request.action === 'queues' || ['USB_QUEUE_NOT_READY', 'USB_TEST_FAILED_NOT_CROSSED', 'USB_FRONT_NOT_CONFIGURED'].includes(code)) {
          setQueues(null)
        }
        return
      }
      if ('state' in reply) {
        apply(reply.state)
        setQueues(null)
        setSaveFeedback({})
      }
      if ('queues' in reply) setQueues(reply.queues)
      if ('replacementTarget' in reply) setPreparedDevice({ storeCode: request.storeCode, deviceId: reply.replacementTarget.deviceId })
      if (testRole && 'code' in reply && (reply.code === 'USB_TEST_SPOOLED' || reply.code === 'TCP_TEST_SENT')) {
        setStatus(reply.code)
        setTestLocked((previous) => ({ ...previous, [testRole]: true }))
      }
      if (request.action === 'save' && 'code' in reply && reply.code === 'SETTINGS_SAVED') {
        const refreshed = await bridge.request({ action: 'read', storeCode: request.storeCode }).catch(() => null)
        if (!isCurrent()) return
        if (refreshed?.ok && 'state' in refreshed) {
          const keepDraft = request.role === 'FRONT' ? (kitchenDirty ? 'KITCHEN' : undefined) : (frontDirty ? 'FRONT' : undefined)
          apply(refreshed.state, keepDraft)
          updateSave(request.role, { kind: 'saved' })
        } else {
          setNeedsRefresh(true)
          updateSave(request.role, { kind: 'refresh' })
        }
      }
    } catch {
      if (!isCurrent()) return
      if (testRole) {
        setUnknownCode('LOCAL_EFFECT_AMBIGUITY')
      } else if (request.action === 'save') {
        setNeedsRefresh(true)
        updateSave(request.role, { kind: 'unconfirmed', code: 'PRINT_SETTINGS_UNAVAILABLE' })
      } else {
        if (request.action === 'queues') setQueues(null)
        if (request.action === 'read') setNeedsRefresh(true)
        setStatus(request.action === 'queues' ? 'USB_QUEUE_DISCOVERY_FAILED' : 'PRINT_SETTINGS_UNAVAILABLE')
      }
    } finally {
      if (isCurrent()) {
        operationBusy.current = false
        setBusy(false)
      }
    }
  }

  const configured = (endpoint: PrintSettingsState['front']) => endpoint?.kind === 'USB'
    ? `${endpoint.queueName} (${endpoint.portName})`
    : endpoint?.kind === 'TCP' ? `${endpoint.host}:${endpoint.port}` : t('printSettings.notConfigured')

  const isUnknown = !!unknownCode || effectiveStatus === 'LOCAL_EFFECT_AMBIGUITY'
  const noticeKey = isUnknown ? 'unknown' : effectiveStatus && effectiveStatus !== 'USB_QUEUE_DISCOVERY_FAILED'
    ? statusKeys[effectiveStatus] ?? 'failed' : null
  const noticeTone = noticeKey === 'unknown' || noticeKey === 'invalid' || noticeKey === 'failed'
    ? 'error' : (noticeKey === 'spooled' || noticeKey === 'tcpSent') ? 'success' : 'notice'
  const testBlockReason = (role: Role) => {
    if (isUnknown) return 'unknownTitle'
    if (busy) return 'busy'
    if (state?.blockedCode) return statusKeys[statusCode(state.blockedCode)] ?? 'failed'
    if (status && statusKeys[status] === 'authority') return 'authority'
    if (needsRefresh) return 'testRefreshFirst'
    const endpoint = role === 'FRONT' ? savedFront : savedKitchen
    if (!endpoint || (role === 'FRONT' ? frontDirty : kitchenDirty)) return 'testSaveFirst'
    if (testLocked[role]) return 'testLockedHelp'
    if (endpoint.kind === 'TCP') {
      if (!state?.roleTests) return 'tcpTestUnavailable'
      return state.roleTests.tcpReady[role] ? null : 'tcpNotReady'
    }
    return state?.usbSupported && savedQueue && (!draftQueue || selected?.key === savedQueue.key) ? null : 'testFindSavedUsb'
  }
  const frontTestBlock = testBlockReason('FRONT')
  const kitchenTestBlock = testBlockReason('KITCHEN')
  function startTest(role: Role) {
    if (!canEdit || !state || !storeCode || testBlockReason(role)) return
    const { revision } = state
    if (role === 'KITCHEN') {
      void run({ action: 'test-role', storeCode, revision, role, transport: 'TCP' })
    } else if (savedFront && state.roleTests) {
      void run({ action: 'test-role', storeCode, revision, role, transport: savedFront.kind })
    } else if (savedFront?.kind === 'USB') {
      void run({ action: 'test', storeCode, revision })
    }
  }

  const frontFieldError = saveFeedback.FRONT?.kind === 'failed' ? saveFeedback.FRONT.code : undefined
  const kitchenFieldError = saveFeedback.KITCHEN?.kind === 'failed' ? saveFeedback.KITCHEN.code : undefined

  function renderSaveFeedback(role: Role) {
    const feedback = saveFeedback[role]
    if (!feedback) return null
    const title = feedback.kind === 'failed' ? 'saveFailedTitle' : feedback.kind === 'cancelled' ? 'cancelled' :
      feedback.kind === 'unconfirmed' ? 'saveUnconfirmed' : 'savedTitle'
    const message = feedback.kind === 'refresh' ? 'savedRefresh' :
      feedback.kind === 'failed' ? statusKeys[feedback.code ?? ''] ?? 'failed' : null
    const tone = feedback.kind === 'failed' ? 'error' : feedback.kind === 'saved' ? 'success' : 'notice'
    return (
      <div role="status" id={`print-save-${role}`} style={{ ...styles.notice, ...noticeStyles[tone] }}>
        <div>
          <strong>{t(`printSettings.${title}`)}</strong>
          {message && <p style={styles.noticeText}>{t(`printSettings.${message}`)}</p>}
        </div>
        {feedback.code && <TechnicalDetails code={feedback.code} label={t('printSettings.technicalDetails')} />}
      </div>
    )
  }
  const frontSummary = state?.front?.kind ?? ''
  const button = (primary = false): React.CSSProperties => primary ? { ...styles.button, ...styles.primary } : styles.button

  return (
    <div data-print-settings-ui style={styles.panel}>
      <DiningKitchenSettings storeCode={storeCode} />
      <style>{`
        [data-print-settings-ui] :is(button, input, select):focus-visible { outline: 2px solid #155dcc; outline-offset: 2px; }
        [data-print-settings-ui] button:disabled, [data-print-settings-ui] fieldset:disabled button { opacity: .55; cursor: not-allowed; }
      `}</style>
      <div style={styles.toolbar}>
        <p style={styles.body}>{state?.mode === 'V3' ? t('printSettings.v3Only') : t('printSettings.deviceScope')}</p>
        {storeCode && <button type="button" style={button()} disabled={busy} onClick={() => {
          if ((frontDirty || kitchenDirty) && !window.confirm(t('printSettings.confirmDiscard'))) return
          void run({ action: 'read', storeCode })
        }}>
          {t('printSettings.refresh')}
        </button>}
      </div>
      {storeCode && state?.replacementAvailable && <div>
        <button type="button" style={button()} disabled={busy} onClick={() => void run({ action: 'prepare-replacement', storeCode })}>{t('printSettings.startOnThisComputer')}</button>
        {preparedDevice?.storeCode === storeCode && <p role="status">{t('printSettings.confirmFromOwner')} <strong>{preparedDevice.deviceId}</strong></p>}
      </div>}
      {!storeCode && <p role="status" style={styles.body}>{t('printSettings.store')}</p>}
      {storeCode && !state && !effectiveStatus && <p role="status" style={styles.body}>{t('printSettings.loading')}</p>}
      {state?.mode === 'LEGACY' && <div style={styles.notice}>
        <p style={styles.body}>{t('printSettings.legacyOnly')}</p>
        <button type="button" style={button()} disabled={legacyBusy} onClick={onLegacy}>{t('printSettings.openLegacy')}</button>
      </div>}
      {noticeKey && effectiveStatus && (
        <div role="status" style={{ ...styles.notice, ...noticeStyles[noticeTone] }}>
          <div>
            <strong>{t(`printSettings.${noticeTitles[noticeKey] ?? 'noticeTitle'}`)}</strong>
            <p style={styles.noticeText}>{t(`printSettings.${noticeKey}`)}</p>
          </div>
          <TechnicalDetails code={effectiveStatus} label={t('printSettings.technicalDetails')} />
        </div>
      )}
      {state?.mode === 'V3' && storeCode && <>
        <div style={styles.cards}>
          <fieldset aria-labelledby="front-printer-title" disabled={busy} style={styles.card}>
            <div style={styles.cardHeader}>
              <div>
                <h3 id="front-printer-title" style={styles.cardTitle}>{t('printSettings.frontTitle')}</h3>
                <p style={styles.description}>{t('management.frontPrinterDesc')}</p>
              </div>
              <span style={styles.badge}>{frontDirty ? t('printSettings.unsaved') : frontSummary || t('printSettings.notConfigured')}</span>
            </div>
            <div style={styles.saved}>
              <span style={styles.label}>{t(needsRefresh ? 'printSettings.lastRead' : 'printSettings.current')}</span>
              <strong style={styles.configured}>{configured(state.front)}</strong>
            </div>
            <label style={styles.field}>{t('printSettings.method')}
              <select style={styles.control} value={frontKind} onChange={(event) => {
                setFrontKind(event.target.value === 'USB' ? 'USB' : 'TCP')
                updateSave('FRONT')
              }}>
                <option value="TCP">TCP</option>
                {state.usbSupported && <option value="USB">USB</option>}
              </select>
            </label>
            {frontKind === 'USB' ? <>
              <div style={styles.queueRow}>
                <label style={{ ...styles.field, flex: '1 1 180px' }}>{t('printSettings.queue')}
                  <select style={styles.control} value={draftQueue?.key ?? savedQueue?.key ?? ''} disabled={!queues?.length}
                    aria-describedby={frontFieldError ? 'print-save-FRONT' : undefined} onChange={(event) => {
                      setDraftQueue(queues?.find((queue) => queue.key === event.target.value) ?? null)
                      updateSave('FRONT')
                    }}>
                    <option value="">{t('printSettings.choose')}</option>
                    {draftQueue && !selected && <option value={draftQueue.key} disabled>{draftQueue.queueName} ({draftQueue.portName})</option>}
                    {queues?.map((queue) => <option key={queue.key} value={queue.key}>{queue.queueName} ({queue.portName})</option>)}
                  </select>
                </label>
                <button type="button" style={button()} onClick={() => run({ action: 'queues', storeCode })}>{t('printSettings.findQueues')}</button>
              </div>
              {status === 'USB_QUEUE_DISCOVERY_FAILED' && <div role="status" style={styles.noQueues}>
                {t('printSettings.discovery')} <TechnicalDetails code={status} label={t('printSettings.technicalDetails')} />
              </div>}
              <p role={queues?.length === 0 ? 'status' : undefined} style={queues?.length === 0 ? styles.noQueues : styles.description}>
                {t(queues?.length === 0 ? 'printSettings.noQueues' : 'printSettings.usbHelp')}
              </p>
            </> : (
              <div style={styles.addressRow}>
                <label style={styles.field}>{t('printSettings.host')}
                  <input style={styles.control} value={frontHost} aria-describedby={frontFieldError ? 'print-save-FRONT' : undefined}
                    onChange={(event) => { setFrontHost(event.target.value); updateSave('FRONT') }} />
                </label>
                <label style={styles.field}>{t('printSettings.port')}
                  <input style={styles.control} type="number" min="1" max="65535" value={frontPort} aria-describedby={frontFieldError ? 'print-save-FRONT' : undefined}
                    onChange={(event) => { setFrontPort(event.target.value); updateSave('FRONT') }} />
                </label>
              </div>
            )}
            {renderSaveFeedback('FRONT')}
            <div style={styles.cardFooter}>
              <div style={styles.actions}>
                <button type="button" style={button(true)} disabled={!canEdit || (frontKind === 'USB' ? !selected : !frontDirty || !frontHost || !frontPort)} onClick={() => {
                  if (frontKind === 'USB' && !selected) return
                  void run({ action: 'save', role: 'FRONT', storeCode, revision: state.revision, target: frontKind === 'USB' && selected
                    ? { kind: 'USB', ...selected } : { kind: 'TCP', host: frontHost.trim(), port: Number(frontPort) } })
                }}>{t('printSettings.save')}</button>
                <button type="button" style={button()} disabled={!!frontTestBlock || !canEdit} aria-describedby="front-test-help" onClick={() => startTest('FRONT')}>{t('printSettings.frontTest')}</button>
              </div>
              <p id="front-test-help" style={styles.description}>
                {frontTestBlock ? t(`printSettings.${frontTestBlock}`) : `${t('printSettings.testDestination')} ${configured(savedFront ?? null)} · FRONT TEST - NO SALE`}
              </p>
            </div>
          </fieldset>
          <fieldset aria-labelledby="kitchen-printer-title" disabled={busy} style={styles.card}>
            <div style={styles.cardHeader}>
              <div>
                <h3 id="kitchen-printer-title" style={styles.cardTitle}>{t('printSettings.kitchenTitle')}</h3>
                <p style={styles.description}>{t('management.kitchenPrinterDesc')}</p>
              </div>
              <span style={styles.badge}>{kitchenDirty ? t('printSettings.unsaved') : 'TCP'}</span>
            </div>
            <div style={styles.saved}>
              <span style={styles.label}>{t(needsRefresh ? 'printSettings.lastRead' : 'printSettings.current')}</span>
              <strong style={styles.configured}>{configured(state.kitchen)}</strong>
            </div>
            <div style={styles.addressRow}>
              <label style={styles.field}>{t('printSettings.host')}
                <input style={styles.control} value={kitchenHost} aria-describedby={kitchenFieldError ? 'print-save-KITCHEN' : undefined}
                    onChange={(event) => { setKitchenHost(event.target.value); updateSave('KITCHEN') }} />
              </label>
              <label style={styles.field}>{t('printSettings.port')}
                <input style={styles.control} type="number" min="1" max="65535" value={kitchenPort} aria-describedby={kitchenFieldError ? 'print-save-KITCHEN' : undefined}
                    onChange={(event) => { setKitchenPort(event.target.value); updateSave('KITCHEN') }} />
              </label>
            </div>
            <p style={styles.description}>{t('printSettings.kitchenHelp')}</p>
            {renderSaveFeedback('KITCHEN')}
            <div style={styles.cardFooter}>
              <div style={styles.actions}>
                <button type="button" style={button(true)} disabled={!canEdit || !kitchenDirty || !kitchenHost || !kitchenPort} onClick={() => {
                  void run({ action: 'save', role: 'KITCHEN', storeCode, revision: state.revision,
                    target: { kind: 'TCP', host: kitchenHost.trim(), port: Number(kitchenPort) } })
                }}>{t('printSettings.save')}</button>
                <button type="button" style={button()} disabled={!!kitchenTestBlock || !canEdit} aria-describedby="kitchen-test-help" onClick={() => startTest('KITCHEN')}>{t('printSettings.kitchenTest')}</button>
              </div>
              <p id="kitchen-test-help" style={styles.description}>{kitchenTestBlock ? t(`printSettings.${kitchenTestBlock}`) : `${t('printSettings.testDestination')} ${configured(savedKitchen ?? null)} · KITCHEN TEST - NO SALE`}</p>
            </div>
          </fieldset>
        </div>
        <p style={styles.footnote}>{t('printSettings.pause')}</p>
      </>}
    </div>
  )
}

function TechnicalDetails({ code, label }: { code: string; label: string }) {
  return <details style={styles.details}>
    <summary>{label}</summary>
    <code style={styles.code}>{statusCode(code)}</code>
  </details>
}

const noticeTitles: Record<string, string> = {
  authority: 'authorityTitle',
  queueChanged: 'queueChangedTitle',
  invalid: 'invalidTitle',
  stale: 'staleTitle',
  unknown: 'unknownTitle',
  saved: 'savedTitle',
  spooled: 'spooledTitle',
  tcpSent: 'spooledTitle',
}

const noticeStyles = {
  notice: { background: '#fff8e9', borderColor: '#e9d3a4', color: '#65460f' },
  error: { background: '#fff2f0', borderColor: '#ecc4bf', color: '#822b28' },
  success: { background: '#eef8f2', borderColor: '#c6e1d0', color: '#245b3b' },
}

const styles: Record<string, React.CSSProperties> = {
  panel: { display: 'grid', gap: 16, marginTop: 20 },
  toolbar: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  body: { margin: 0, color: '#536174', fontSize: 14, lineHeight: 1.55 },
  cards: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 400px), 1fr))', gap: 16 },
  card: {
    minWidth: 0, margin: 0, padding: 18, display: 'flex', flexDirection: 'column', gap: 13,
    border: '1px solid #dfe6ef', borderRadius: 14, background: '#fbfcfe',
  },
  cardHeader: { display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 9 },
  cardTitle: { margin: '0 0 4px', fontSize: 18, lineHeight: 1.35, fontWeight: 750 },
  badge: { padding: '4px 9px', borderRadius: 999, background: '#eaf2fd', color: '#245489', fontSize: 12, fontWeight: 700 },
  saved: { display: 'grid', gap: 4, padding: '10px 12px', borderRadius: 9, background: '#edf3fa', minWidth: 0 },
  label: { color: '#536174', fontSize: 12 },
  configured: { fontSize: 14, lineHeight: 1.4, overflowWrap: 'anywhere' },
  field: { display: 'grid', gap: 5, color: '#34445b', fontSize: 13, fontWeight: 650, minWidth: 0 },
  control: {
    width: '100%', minWidth: 0, minHeight: 38, boxSizing: 'border-box', border: '1px solid #ccd7e6',
    borderRadius: 8, background: '#fff', color: '#182234', padding: '6px 9px', font: 'inherit', fontWeight: 500,
  },
  addressRow: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(82px, 120px)', gap: 10 },
  queueRow: { display: 'flex', flexWrap: 'wrap', alignItems: 'end', gap: 8 },
  description: { margin: 0, color: '#536174', fontSize: 13, lineHeight: 1.55 },
  noQueues: { margin: 0, padding: '8px 10px', borderRadius: 8, background: '#fff4db', color: '#65460f', fontSize: 13, lineHeight: 1.5 },
  cardFooter: { display: 'grid', justifyItems: 'start', gap: 8, borderTop: '1px solid #e1e8f2', marginTop: 'auto', paddingTop: 12 },
  actions: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  button: {
    minHeight: 38, border: '1px solid #ccd7e6', borderRadius: 8, padding: '6px 12px', background: '#fff',
    color: '#1857ad', font: 'inherit', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'normal',
  },
  primary: { background: '#155dcc', borderColor: '#155dcc', color: '#fff' },
  notice: {
    display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'start', gap: 8,
    padding: '11px 13px', border: '1px solid #dfe6ef', borderRadius: 10, fontSize: 14,
  },
  noticeText: { margin: '3px 0 0', lineHeight: 1.5 },
  details: { maxWidth: '100%', fontSize: 12, cursor: 'pointer' },
  code: { maxWidth: '100%', padding: '3px 6px', borderRadius: 5, background: '#ffffffa8', fontSize: 11, overflowWrap: 'anywhere' },
  footnote: { margin: 0, color: '#536174', fontSize: 13, lineHeight: 1.55 },
}
