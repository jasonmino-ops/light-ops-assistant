/**
 * ES-DESKTOP-OPERATOR-AUTOSELECT-01 — pure decision helpers for the Desktop
 * operator boundary. No I/O, no storage, no React: callers pass every input.
 *
 * Safety contract:
 * - The only value auto-selection can ever produce is 'DEVICE'. ACCOUNT is
 *   never chosen without an explicit click.
 * - 'DEVICE' is also the value the client already sends when nothing has been
 *   selected (lib/desktop-pos-client.ts), so auto-selection never changes who a
 *   request is attributed to; it only skips the dialog when identity is clear.
 * - Anything missing, unexpected or contradictory answers "no auto-selection",
 *   which keeps the existing explicit dialog.
 */

export type AutoSelectableOperator = 'DEVICE'

export type OperatorBoundarySnapshot = {
  enabled?: unknown
  selectedSource?: unknown
  deviceAvailable?: unknown
  account?: unknown
  active?: unknown
  sameAsDevice?: unknown
  accountPresent?: unknown
}

/** Server side: same person, same store, same role (OWNER). */
export type SameDesktopOperatorInput = {
  tenantId: string
  storeId: string
  account: {
    userId: string
    role: 'OWNER' | 'STAFF'
    contextUserId: string | null
    contextTenantId: string | null
    contextStoreId: string | null
    contextRole: string | null
  }
  device: { userId: string; role: 'OWNER' | 'STAFF' } | null
  activeOwnerUserIds: readonly string[]
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function isSameDesktopOperator(input: SameDesktopOperatorInput): boolean {
  const { account, device } = input
  if (!nonEmpty(input.tenantId) || !nonEmpty(input.storeId)) return false
  if (!nonEmpty(account.userId) || !device || !nonEmpty(device.userId)) return false
  // Same role: both sides are the store OWNER.
  if (account.role !== 'OWNER' || account.contextRole !== 'OWNER' || device.role !== 'OWNER') return false
  // Same person: the account session, the device authority and the store's
  // single ACTIVE OWNER are one user. Two or more ACTIVE OWNERs make the device
  // principal ambiguous, so the dialog stays.
  if (account.contextUserId !== account.userId || device.userId !== account.userId) return false
  if (input.activeOwnerUserIds.length !== 1 || input.activeOwnerUserIds[0] !== account.userId) return false
  // Same store: the account session is currently scoped to this store.
  if (account.contextTenantId !== input.tenantId || account.contextStoreId !== input.storeId) return false
  return true
}

/**
 * Client side: decide whether the startup boundary may select DEVICE without
 * showing the dialog. Returns null whenever the dialog must decide.
 */
export function resolveStartupAutoSelection(body: OperatorBoundarySnapshot | null | undefined): AutoSelectableOperator | null {
  if (!body || typeof body !== 'object') return null
  if (body.enabled !== true || body.deviceAvailable !== true) return null
  if (body.selectedSource !== 'DEVICE') return null
  const active = body.active as { source?: unknown; role?: unknown } | null | undefined
  if (!active || active.source !== 'DEVICE' || active.role !== 'OWNER') return null
  // (a) No signed-in identity at all in this browser session. A session that
  // exists but cannot act in this store (another store, another tenant, no
  // ACTIVE role, an Ops session) still has the dialog decide.
  if (body.account === null) return body.accountPresent === false ? 'DEVICE' : null
  const account = body.account as { role?: unknown } | undefined
  if (!account || typeof account !== 'object' || body.accountPresent !== true) return null
  // (b) The signed-in account is the same OWNER as the device, in this store.
  if (account.role === 'OWNER' && body.sameAsDevice === true) return 'DEVICE'
  return null
}

/**
 * Startup session handoff. In the Desktop employee window the preload swaps in
 * this run's POS session token and reloads the page once. Until that has been
 * observed, the boundary neither asks nor selects; if it is not observed in
 * time, auto-selection stays off until a new credential appears.
 *
 * A reload alone never proves the handoff: a manual reload looks the same. It
 * settles only when the credential differs from the one first seen in this
 * window, or when the credential first seen in this window already differed
 * from the last one this device's page observed (the preload wrote it before
 * the page mounted). Without that earlier observation nothing is proven.
 */
export const DESKTOP_SESSION_HANDOFF_WAIT_MS = 10_000

export type SessionHandoffState = 'awaiting' | 'settled' | 'timed_out'

export type SessionHandoffMarker = {
  v: 2
  state: SessionHandoffState
  fingerprint: string
  /** The credential first seen in this window was newer than the last one observed on this device. */
  fresh: boolean
  firstSeenAt: number
}

export type SessionHandoffInput = {
  isDesktopEmployeeWindow: boolean
  navigationType: string | null
  marker: SessionHandoffMarker | null
  fingerprint: string
  /** Credential fingerprint this device's page last observed (earlier window or run); null when unknown. */
  lastSeenFingerprint: string | null
  now: number
  waitMs?: number
}

export type SessionHandoffResult = {
  phase: SessionHandoffState
  /** Marker to persist for this window, or null when nothing needs storing. */
  marker: SessionHandoffMarker | null
  /** For 'awaiting': how long until the wait ends. */
  remainingMs: number
}

export function parseSessionHandoffMarker(raw: string | null): SessionHandoffMarker | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<SessionHandoffMarker>
    if (
      value?.v === 2 &&
      (value.state === 'awaiting' || value.state === 'settled' || value.state === 'timed_out') &&
      typeof value.fingerprint === 'string' &&
      typeof value.fresh === 'boolean' &&
      typeof value.firstSeenAt === 'number' &&
      Number.isFinite(value.firstSeenAt)
    ) {
      return value as SessionHandoffMarker
    }
  } catch {}
  return null
}

export function resolveSessionHandoff(input: SessionHandoffInput): SessionHandoffResult {
  const waitMs = input.waitMs ?? DESKTOP_SESSION_HANDOFF_WAIT_MS
  // Outside the Desktop employee window there is no startup token handoff.
  if (!input.isDesktopEmployeeWindow) return { phase: 'settled', marker: null, remainingMs: 0 }

  const { marker, fingerprint, now } = input
  const reload = input.navigationType === 'reload'
  const settled = (fresh: boolean): SessionHandoffResult => ({
    phase: 'settled',
    marker: { v: 2, state: 'settled', fingerprint, fresh, firstSeenAt: marker?.firstSeenAt ?? now },
    remainingMs: 0,
  })
  const timedOut = (current: SessionHandoffMarker): SessionHandoffResult => ({
    phase: 'timed_out',
    marker: { ...current, state: 'timed_out' },
    remainingMs: 0,
  })

  if (!marker) {
    const fresh = input.lastSeenFingerprint !== null && fingerprint !== '' && fingerprint !== input.lastSeenFingerprint
    // The preload's handoff reload landed before the first load mounted, and
    // the credential is provably not the one this device saw last.
    if (reload && fresh) return settled(true)
    return {
      phase: 'awaiting',
      marker: { v: 2, state: 'awaiting', fingerprint, fresh, firstSeenAt: now },
      remainingMs: waitMs,
    }
  }
  if (marker.state === 'settled') return { phase: 'settled', marker: null, remainingMs: 0 }
  // A different credential than the one first seen in this window: the handoff wrote it.
  if (fingerprint !== '' && fingerprint !== marker.fingerprint) return settled(true)
  // Timed out earlier in this window and still no new credential: stay without auto-selection.
  if (marker.state === 'timed_out') return { phase: 'timed_out', marker: null, remainingMs: 0 }
  // The first load already held this run's credential; this is the handoff reload.
  if (reload && marker.fresh) return settled(true)
  // A clock that moved backwards can no longer measure the wait: end it without auto-selection.
  if (!Number.isFinite(now) || now < marker.firstSeenAt) return timedOut(marker)
  const elapsed = now - marker.firstSeenAt
  if (elapsed >= waitMs) return timedOut(marker)
  return { phase: 'awaiting', marker: null, remainingMs: waitMs - elapsed }
}

/** Non-reversible short fingerprint so the raw token is never copied anywhere. */
export function fingerprintToken(token: string): string {
  if (!token) return ''
  let hash = 0x811c9dc5
  for (let index = 0; index < token.length; index += 1) {
    hash ^= token.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return `${token.length.toString(36)}:${hash.toString(16).padStart(8, '0')}`
}

/**
 * Fingerprint of the Desktop credential pair the preload hands over (the same
 * pair its change check compares). Empty when there is no token.
 */
export function fingerprintHandoffCredential(deviceId: string, token: string): string {
  if (!token) return ''
  return fingerprintToken(`${deviceId}\u0000${token}`)
}
