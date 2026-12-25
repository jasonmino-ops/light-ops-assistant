import { NextRequest, NextResponse } from 'next/server'
import {
  authorizeDesktopPosAccount,
  authorizeDesktopPosDevice,
  authorizeDesktopPosRequest,
  getDesktopOperatorSource,
  isDesktopOperatorBoundaryEnabled,
  verifyPosDeviceRequest,
  type DesktopPosAuthorization,
  type DesktopPosStoreScope,
  type PosDeviceTokenPayload,
} from '@/lib/desktop-pos-auth'
import { getContext } from '@/lib/context'
import { prisma } from '@/lib/prisma'
import { isSameDesktopOperator, isSoleOwnerAccount } from '@/app/desktop/pos/operator-autoselect'

type AccountContext = Awaited<ReturnType<typeof getContext>>

/** Issuer that POST /api/pos-session/desktop signs into a managed Desktop session. */
const DESKTOP_SESSION_ISSUER = 'DESKTOP_DEVICE'

/**
 * ES-DESKTOP-OPERATOR-AUTOSELECT-01: how long ago the server issued the
 * verified Desktop session, so the page can recognise the one issued for its
 * current app run. Null for a browser authorization or an unverified token.
 */
function desktopSessionAgeMs(device: PosDeviceTokenPayload | null): number | null {
  if (!device || device.issuedBy !== DESKTOP_SESSION_ISSUER || !device.browserPosSessionId) return null
  return Math.max(0, Date.now() - device.iat)
}

/**
 * ES-DESKTOP-OPERATOR-AUTOSELECT-01: whether getContext resolves an identity
 * for this request, including one that cannot act in this store (another
 * store or tenant, no ACTIVE role, an Ops session). A cookie getContext
 * rejects (expired, bad signature, inactive user or tenant) counts as absent,
 * as it already does for every other route. Read-only; a failure counts as
 * present so the explicit dialog keeps deciding.
 */
async function readAccountContext(req: NextRequest): Promise<{ present: boolean; ctx: AccountContext }> {
  try {
    const ctx = await getContext(req)
    return { present: ctx !== null, ctx }
  } catch {
    return { present: true, ctx: null }
  }
}

const NO_ACCOUNT_MATCH = { sameAsDevice: false, accountIsSoleOwner: false }

/**
 * ES-DESKTOP-OPERATOR-AUTOSELECT-01: two read-only signals about the account.
 * accountIsSoleOwner: the account cookie is the store's single ACTIVE OWNER,
 * in this store. sameAsDevice ("same person, same store, same role"): the
 * managed device session resolves to that same user as well.
 * Any doubt or failure answers false, which keeps the explicit dialog.
 */
async function resolveAccountMatch(
  req: NextRequest,
  expected: DesktopPosStoreScope,
  accountAuth: DesktopPosAuthorization | null,
  deviceVerified: boolean,
  ctx: AccountContext,
): Promise<typeof NO_ACCOUNT_MATCH> {
  if (!accountAuth || accountAuth.role !== 'OWNER' || !ctx) return NO_ACCOUNT_MATCH
  try {
    const [device, activeOwners] = await Promise.all([
      deviceVerified ? authorizeDesktopPosDevice(req, expected) : null,
      prisma.userStoreRole.findMany({
        where: {
          tenantId: expected.tenantId,
          storeId: expected.storeId,
          role: 'OWNER',
          status: 'ACTIVE',
        },
        select: { userId: true },
        take: 2,
      }),
    ])
    const operator = {
      storeId: expected.storeId,
      tenantId: expected.tenantId,
      account: {
        userId: accountAuth.operatorUserId,
        role: accountAuth.role,
        contextUserId: ctx.userId,
        contextTenantId: ctx.tenantId,
        contextStoreId: ctx.storeId,
        contextRole: ctx.role,
      },
      device: device?.ok
        ? { userId: device.authorization.operatorUserId, role: device.authorization.role }
        : null,
      activeOwnerUserIds: activeOwners.map((row: { userId: string }) => row.userId),
    }
    return { sameAsDevice: isSameDesktopOperator(operator), accountIsSoleOwner: isSoleOwnerAccount(operator) }
  } catch {
    return NO_ACCOUNT_MATCH
  }
}

export async function GET(req: NextRequest) {
  const storeCode = req.nextUrl.searchParams.get('storeCode')?.trim()
  if (!storeCode) return NextResponse.json({ error: 'MISSING_STORE_CODE' }, { status: 400 })

  if (req.headers.get('x-lightops-client') !== 'desktop-pos') {
    return NextResponse.json({ enabled: false }, { headers: { 'Cache-Control': 'no-store' } })
  }

  const store = await prisma.store.findUnique({
    where: { code: storeCode },
    select: { id: true, code: true, tenantId: true, status: true },
  })
  if (!store || store.status !== 'ACTIVE') {
    return NextResponse.json({ error: 'STORE_NOT_FOUND' }, { status: 404 })
  }

  const expected = {
    tenantId: store.tenantId,
    storeId: store.id,
    storeCode: store.code,
  }
  if (!isDesktopOperatorBoundaryEnabled()) {
    return NextResponse.json({ enabled: false }, { headers: { 'Cache-Control': 'no-store' } })
  }

  const [accountAuth, deviceAuth, activeAuth] = await Promise.all([
    authorizeDesktopPosAccount(req, expected, { ignoreOperatorBoundary: true }),
    verifyPosDeviceRequest(req, expected, { ignoreOperatorBoundary: true }),
    authorizeDesktopPosRequest(req, expected, { allowStoreCodeFallback: false }),
  ])

  const accountContext = await readAccountContext(req)
  const accountMatch = await resolveAccountMatch(req, expected, accountAuth, Boolean(deviceAuth), accountContext.ctx)

  return NextResponse.json({
    enabled: true,
    selectedSource: getDesktopOperatorSource(req) ?? 'DEVICE',
    deviceAvailable: Boolean(deviceAuth),
    account: accountAuth ? { role: accountAuth.role } : null,
    active: activeAuth ? { source: activeAuth.source, role: activeAuth.role } : null,
    sameAsDevice: accountMatch.sameAsDevice,
    accountPresent: accountContext.present,
    accountIsSoleOwner: accountMatch.accountIsSoleOwner,
    desktopSessionAgeMs: desktopSessionAgeMs(deviceAuth),
  }, { headers: { 'Cache-Control': 'no-store' } })
}
