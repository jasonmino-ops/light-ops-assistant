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
 * Startup session confirmation. When the Desktop employee window first loads
 * in an app run, the preload asks the main process for this run's POS session.
 * The server issues it on that request (revoking the previous one), the
 * preload writes it and reloads the page at once. That happens once per run,
 * and never before the run's first page has started.
 *
 * So a page may treat its credential as this run's session only when
 * - this app run has already confirmed exactly this credential, or
 * - the page came from a reload, the server says it issued this Desktop
 *   session no more than a few seconds before that page started, and the run's
 *   first page did not already find it there.
 * A manual reload, a credential left by an earlier run and a browser
 * authorization written by the cashier do not meet this.
 *
 * The age is measured by the server and the page's own time by its monotonic
 * clock, so a wrong or jumping device clock cannot confirm anything.
 */
export const DESKTOP_SESSION_HANDOFF_WAIT_MS = 10_000
export const DESKTOP_SESSION_HANDOFF_LEAD_MS = 5_000
/** Allowance for the clocks of two server instances (issuing and answering). */
export const DESKTOP_SERVER_CLOCK_TOLERANCE_MS = 500

/** App-run record: this run's handoff wait is over, nothing confirmed. */
export const DESKTOP_RUN_SESSION_WAITED = 'waited'
/** App-run record prefix: this credential was issued before the run started. */
export const DESKTOP_RUN_SESSION_EARLIER_PREFIX = 'earlier.'

export type StartupSessionInput = {
  isDesktopEmployeeWindow: boolean
  navigationType: string | null
  /** Fingerprint of the credential the boundary was asked with. */
  askedWith: string
  /** Fingerprint of the credential the page holds when the answer arrives. */
  current: string
  /** What this app run has recorded: a confirmed fingerprint, one of the records above, or null. */
  runRecord: string | null
  /** Server-measured age of the Desktop-issued session; null for any other credential. */
  sessionAgeMs: unknown
  /** Monotonic time since this page started: when asked, and when answered. */
  askedAtMs: number
  answeredAtMs: number
}

export type StartupSession = {
  /** pending: this run's handoff may still arrive, for remainingMs at most. */
  state: 'confirmed' | 'pending' | 'unconfirmed'
  remainingMs: number
  /** App-run record to write, or null to leave it as it is. */
  record: string | null
}

export function resolveStartupSession(input: StartupSessionInput): StartupSession {
  // Outside the Desktop employee window there is no startup handoff.
  if (!input.isDesktopEmployeeWindow) return { state: 'confirmed', remainingMs: 0, record: null }
  const { askedWith, runRecord, askedAtMs, answeredAtMs } = input
  const earlierRecord = `${DESKTOP_RUN_SESSION_EARLIER_PREFIX}${askedWith}`
  // An answer about a credential the page no longer holds says nothing about the current one.
  const answersCurrent = askedWith !== '' && askedWith === input.current
  if (answersCurrent && runRecord === askedWith) return { state: 'confirmed', remainingMs: 0, record: null }
  const age = typeof input.sessionAgeMs === 'number' && input.sessionAgeMs >= 0 ? input.sessionAgeMs : null
  if (
    answersCurrent && age !== null && input.navigationType === 'reload' && runRecord !== earlierRecord &&
    // Network time counts against the session, never for it.
    askedAtMs >= 0 && age - askedAtMs <= DESKTOP_SESSION_HANDOFF_LEAD_MS
  ) {
    return { state: 'confirmed', remainingMs: 0, record: askedWith }
  }
  const waitIsOver = runRecord !== null && !runRecord.startsWith(DESKTOP_RUN_SESSION_EARLIER_PREFIX)
  if (waitIsOver) return { state: 'unconfirmed', remainingMs: 0, record: null }
  const remainingMs = DESKTOP_SESSION_HANDOFF_WAIT_MS - answeredAtMs
  if (!(remainingMs > 0)) return { state: 'unconfirmed', remainingMs: 0, record: DESKTOP_RUN_SESSION_WAITED }
  // Older than the run's first page itself, even counting the whole answer time in its favour.
  const issuedEarlier = answersCurrent && age !== null && runRecord === null &&
    input.navigationType === 'navigate' && age - answeredAtMs > DESKTOP_SERVER_CLOCK_TOLERANCE_MS
  return { state: 'pending', remainingMs, record: issuedEarlier ? earlierRecord : null }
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
 * Fingerprint of the Desktop credential pair the preload hands over. Empty
 * when there is no token.
 */
export function fingerprintHandoffCredential(deviceId: string, token: string): string {
  if (!token) return ''
  return fingerprintToken(`${deviceId}\u0000${token}`)
}
