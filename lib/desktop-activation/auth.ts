import type { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import {
  DesktopSecretError,
  assertDesktopActivationSecretsConfigured,
  hashDesktopDeviceToken,
  isValidDesktopDeviceTokenFormat,
} from './crypto'
import {
  isDesktopSubscriptionAllowed,
  resolveDesktopSubscriptionAccess,
  type DesktopSubscriptionAccess,
} from './subscription-access'

export type DesktopDeviceContext = {
  tenantId: string
  storeId: string
  deviceId: string
  tokenHashVersion: number
  tokenVersion: number
  subscription: DesktopSubscriptionAccess
}

export type DesktopDeviceAuthFailure = {
  ok: false
  status: number
  error: string
  device?: SerializedDesktopDevice
  store?: SerializedDesktopStore
  subscription?: DesktopSubscriptionAccess
}

export type DesktopDeviceAuthSuccess = {
  ok: true
  context: DesktopDeviceContext
  device: SerializedDesktopDevice
  store: SerializedDesktopStore
}

export type DesktopDeviceAuthResult = DesktopDeviceAuthSuccess | DesktopDeviceAuthFailure

export type SerializedDesktopDevice = {
  id: string
  tenantId: string
  storeId: string
  status: string
  tokenHashVersion: number
  tokenVersion: number
  tokenIssuedAt: string
  tokenExpiresAt: string
  tokenLastUsedAt: string | null
  lastSeenAt: string | null
  activatedAt: string
  revokedAt: string | null
  revocationReason: string | null
  replacesDeviceId: string | null
  desktopVersion: string | null
  providerVersion: string | null
  addonVersion: string | null
  versionReportedAt: string | null
}

export type SerializedDesktopStore = {
  id: string
  code: string
  name: string
  status: string
}

export type PublicDesktopDeviceIdentity = {
  deviceId: string
  tenantId: string
  storeId: string
  storeCode: string
  status: string
  tokenExpiresAt: string
  credentialVersion: number
}

function bearerToken(req: NextRequest) {
  const value = req.headers.get('authorization')?.trim() ?? ''
  const match = /^Bearer\s+(.+)$/i.exec(value)
  return match?.[1]?.trim() ?? ''
}

export function serializeDesktopDevice(device: {
  id: string
  tenantId: string
  storeId: string
  status: string
  tokenHashVersion: number
  tokenVersion: number
  tokenIssuedAt: Date
  tokenExpiresAt: Date
  tokenLastUsedAt: Date | null
  lastSeenAt: Date | null
  activatedAt: Date
  revokedAt: Date | null
  revocationReason: string | null
  replacesDeviceId: string | null
  desktopVersion?: string | null
  providerVersion?: string | null
  addonVersion?: string | null
  versionReportedAt?: Date | null
}): SerializedDesktopDevice {
  return {
    id: device.id,
    tenantId: device.tenantId,
    storeId: device.storeId,
    status: device.status,
    tokenHashVersion: device.tokenHashVersion,
    tokenVersion: device.tokenVersion,
    tokenIssuedAt: device.tokenIssuedAt.toISOString(),
    tokenExpiresAt: device.tokenExpiresAt.toISOString(),
    tokenLastUsedAt: device.tokenLastUsedAt?.toISOString() ?? null,
    lastSeenAt: device.lastSeenAt?.toISOString() ?? null,
    activatedAt: device.activatedAt.toISOString(),
    revokedAt: device.revokedAt?.toISOString() ?? null,
    revocationReason: device.revocationReason,
    replacesDeviceId: device.replacesDeviceId,
    desktopVersion: device.desktopVersion ?? null,
    providerVersion: device.providerVersion ?? null,
    addonVersion: device.addonVersion ?? null,
    versionReportedAt: device.versionReportedAt?.toISOString() ?? null,
  }
}

/**
 * ES-RESOURCE-EFFICIENCY-03 / ES-LOCAL-FIRST-M2-0A E4: activity timestamps are persisted at
 * most once per interval per device. Every request still authenticates against the live row;
 * a reported version change is persisted immediately. Setting
 * ES_DESKTOP_HEARTBEAT_THROTTLE=off restores the previous write on every request.
 */
export const HEARTBEAT_WRITE_INTERVAL_MS = 30_000

function heartbeatThrottleEnabled() {
  return process.env.ES_DESKTOP_HEARTBEAT_THROTTLE?.trim().toLowerCase() !== 'off'
}

/**
 * ES-RELEASE-MANAGEMENT-01 P2 ②: terminal running versions ride on the existing
 * verify / status requests as plain request headers. No new endpoint, no new poll.
 * A missing or malformed header means "not reported" and never clears a stored value.
 */
export const DESKTOP_VERSION_HEADERS = {
  desktopVersion: 'x-es-desktop-version',
  providerVersion: 'x-es-provider-version',
  addonVersion: 'x-es-addon-version',
} as const

export type DesktopVersionField = keyof typeof DESKTOP_VERSION_HEADERS

export type ReportedDesktopVersions = Partial<Record<DesktopVersionField, string>>

const VERSION_VALUE_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/

export function normalizeReportedVersion(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim() ?? ''
  return VERSION_VALUE_PATTERN.test(trimmed) ? trimmed : undefined
}

export function readReportedDesktopVersions(headers: Headers): ReportedDesktopVersions {
  const reported: ReportedDesktopVersions = {}
  for (const field of Object.keys(DESKTOP_VERSION_HEADERS) as DesktopVersionField[]) {
    const value = normalizeReportedVersion(headers.get(DESKTOP_VERSION_HEADERS[field]))
    if (value !== undefined) reported[field] = value
  }
  return reported
}

/**
 * Returns only the columns whose reported value differs from the stored one.
 * Empty object = nothing to write (version unchanged or nothing reported).
 */
export function diffReportedDesktopVersions(
  stored: Record<DesktopVersionField, string | null>,
  reported: ReportedDesktopVersions,
): Partial<Record<DesktopVersionField, string>> {
  const patch: Partial<Record<DesktopVersionField, string>> = {}
  for (const field of Object.keys(DESKTOP_VERSION_HEADERS) as DesktopVersionField[]) {
    const next = reported[field]
    if (next !== undefined && next !== stored[field]) patch[field] = next
  }
  return patch
}

export function serializePublicDesktopDeviceIdentity(
  device: Pick<SerializedDesktopDevice, 'id' | 'tenantId' | 'storeId' | 'status' | 'tokenExpiresAt' | 'tokenVersion'>,
  store: Pick<SerializedDesktopStore, 'code'>,
): PublicDesktopDeviceIdentity {
  return {
    deviceId: device.id,
    tenantId: device.tenantId,
    storeId: device.storeId,
    storeCode: store.code,
    status: device.status,
    tokenExpiresAt: device.tokenExpiresAt,
    credentialVersion: device.tokenVersion,
  }
}

export async function getDesktopDeviceContext(
  req: NextRequest,
  options: { updateLastSeen?: boolean } = {},
): Promise<DesktopDeviceAuthResult> {
  const token = bearerToken(req)
  if (!isValidDesktopDeviceTokenFormat(token)) {
    return { ok: false, status: 401, error: 'DESKTOP_DEVICE_UNAUTHORIZED' }
  }

  let tokenHash: string
  try {
    assertDesktopActivationSecretsConfigured()
    tokenHash = hashDesktopDeviceToken(token)
  } catch (error) {
    if (error instanceof DesktopSecretError) {
      return { ok: false, status: 503, error: error.code }
    }
    throw error
  }

  const device = await prisma.desktopDevice.findUnique({
    where: { tokenHash },
    include: {
      tenant: { select: { status: true } },
      store: { select: { id: true, code: true, name: true, status: true } },
    },
  })
  if (!device) return { ok: false, status: 401, error: 'DESKTOP_DEVICE_UNAUTHORIZED' }

  const serializedDevice = serializeDesktopDevice(device)
  const serializedStore = { id: device.store.id, code: device.store.code, name: device.store.name, status: device.store.status }

  if (device.status !== 'ACTIVE') {
    return { ok: false, status: 403, error: 'DESKTOP_DEVICE_REVOKED', device: serializedDevice, store: serializedStore }
  }
  if (device.tokenExpiresAt.getTime() <= Date.now()) {
    return { ok: false, status: 401, error: 'DESKTOP_TOKEN_EXPIRED', device: serializedDevice, store: serializedStore }
  }
  if (device.tenant.status !== 'ACTIVE') {
    return { ok: false, status: 403, error: 'TENANT_INACTIVE', device: serializedDevice, store: serializedStore }
  }
  if (device.store.status !== 'ACTIVE') {
    return { ok: false, status: 403, error: 'STORE_INACTIVE', device: serializedDevice, store: serializedStore }
  }

  const subscription = await resolveDesktopSubscriptionAccess(prisma, device.tenantId)
  if (!isDesktopSubscriptionAllowed(subscription)) {
    return {
      ok: false,
      status: 403,
      error: 'SUBSCRIPTION_BLOCKED',
      device: serializedDevice,
      store: serializedStore,
      subscription,
    }
  }

  if (options.updateLastSeen) {
    const now = new Date()
    // P2 ②: version columns join the existing UPDATE only when a reported value changed.
    const versionPatch = diffReportedDesktopVersions(
      { desktopVersion: device.desktopVersion, providerVersion: device.providerVersion, addonVersion: device.addonVersion },
      readReportedDesktopVersions(req.headers),
    )
    const versionChanged = Object.keys(versionPatch).length > 0
    const data = {
      tokenLastUsedAt: now,
      lastSeenAt: now,
      ...(versionChanged ? { ...versionPatch, versionReportedAt: now } : {}),
    }
    if (!heartbeatThrottleEnabled()) {
      await prisma.desktopDevice.update({ where: { id: device.id }, data })
    } else {
      const { lastSeenAt, tokenLastUsedAt } = device
      const age = now.getTime() - Math.max(lastSeenAt?.getTime() ?? 0, tokenLastUsedAt?.getTime() ?? 0)
      const heartbeatDue = !lastSeenAt || !tokenLastUsedAt
        || age >= HEARTBEAT_WRITE_INTERVAL_MS || age < -HEARTBEAT_WRITE_INTERVAL_MS
      if (versionChanged || heartbeatDue) {
        // A request holding an older snapshot must not overwrite a concurrent credential change.
        const credential = {
          id: device.id,
          tenantId: device.tenantId,
          storeId: device.storeId,
          status: 'ACTIVE' as const,
          tokenHash,
          tokenHashVersion: device.tokenHashVersion,
          tokenVersion: device.tokenVersion,
          tokenExpiresAt: { gt: now },
        }
        await prisma.desktopDevice.updateMany({
          // A version change is keyed only on the credential, exactly like the unthrottled write, so
          // neither a concurrent heartbeat nor a concurrent report of another version can drop it;
          // a plain heartbeat is keyed on the timestamps it read, so only one of many concurrent
          // stale requests writes and it never touches a version column.
          where: versionChanged ? credential : { ...credential, lastSeenAt, tokenLastUsedAt },
          data,
        })
      }
    }
    serializedDevice.tokenLastUsedAt = now.toISOString()
    serializedDevice.lastSeenAt = now.toISOString()
    if (versionChanged) {
      Object.assign(serializedDevice, versionPatch)
      serializedDevice.versionReportedAt = now.toISOString()
    }
  }

  return {
    ok: true,
    context: {
      tenantId: device.tenantId,
      storeId: device.storeId,
      deviceId: device.id,
      tokenHashVersion: device.tokenHashVersion,
      tokenVersion: device.tokenVersion,
      subscription,
    },
    device: serializedDevice,
    store: serializedStore,
  }
}
