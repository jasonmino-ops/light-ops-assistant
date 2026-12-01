// ES-RESOURCE-EFFICIENCY-01 real-database behaviour checks:
//  P1 static KHQR version handshake (incl. no-config single lookup), P2 heartbeat write throttle,
//  and the unchanged pending-payment PosSession KHQR image contract (P3 withdrawn).
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server'
import { prisma } from '../../lib/prisma'
import { GET as currentSession } from '../../app/api/pos/session/current/route'
import { POST as updateSession } from '../../app/api/pos/session/update/route'
import { getDesktopDeviceContext } from '../../lib/desktop-activation/auth'
import { createDesktopDeviceToken } from '../../lib/desktop-activation/crypto'

if (process.env.RESOURCE_EFFICIENCY_TEST_DATABASE !== '1') {
  throw new Error('RESOURCE_EFFICIENCY_TEST_DATABASE=1 is required for real database resource efficiency tests')
}
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for real database resource efficiency tests')
if (!process.env.DESKTOP_DEVICE_TOKEN_SECRET || !process.env.DESKTOP_ACTIVATION_PIN_SECRET) {
  throw new Error('Desktop activation test secrets are required')
}

const image = (bytes: number) => `data:image/png;base64,${randomBytes(bytes).toString('base64')}`
const current = async (storeCode: string, khqrV?: string | null) => {
  const res = await currentSession(new NextRequest(
    `http://localhost/api/pos/session/current?storeCode=${storeCode}${khqrV ? `&khqrV=${encodeURIComponent(khqrV)}` : ''}`,
  ))
  assert.equal(res.status, 200)
  return res.json()
}

async function main() {
  const sfx = randomBytes(4).toString('hex')
  const tenant = await prisma.tenant.create({ data: { name: `res-eff-${sfx}` } })
  const store = await prisma.store.create({ data: { tenantId: tenant.id, code: `RE${sfx}`, name: 'Resource Efficiency' } })
  const staticImage = image(60_000)
  const config = await prisma.merchantPaymentConfig.create({
    data: { tenantId: tenant.id, storeId: null, isDefault: true, khqrImageUrl: staticImage },
  })

  try {
    // ── P1 ──────────────────────────────────────────────────────────────
    const legacy = await current(store.code)
    assert.equal(legacy.storeKhqrImageUrl, staticImage, 'clients without khqrV always receive the full static code')
    assert.equal(typeof legacy.storeKhqrVersion, 'string')
    const unchanged = await current(store.code, legacy.storeKhqrVersion)
    assert.equal(unchanged.storeKhqrImageUnchanged, true)
    assert.equal(unchanged.storeKhqrVersion, legacy.storeKhqrVersion)
    assert.equal('storeKhqrImageUrl' in unchanged, false, 'matching version must not resend the image')
    const stale = await current(store.code, 'stale-version')
    assert.equal(stale.storeKhqrImageUrl, staticImage, 'a mismatched version returns the full static code')

    const replacement = image(50_000)
    await new Promise((resolve) => setTimeout(resolve, 5))
    await prisma.merchantPaymentConfig.update({ where: { id: config.id }, data: { khqrImageUrl: replacement } })
    const changed = await current(store.code, legacy.storeKhqrVersion)
    assert.equal(changed.storeKhqrImageUrl, replacement, 'a changed config is delivered on the very next poll')
    assert.notEqual(changed.storeKhqrVersion, legacy.storeKhqrVersion)

    // ── Unconfigured store: version lookup is not followed by a duplicate full lookup ──
    const bare = await prisma.store.create({ data: { tenantId: tenant.id, code: `RN${sfx}`, name: 'No KHQR' } })
    await prisma.merchantPaymentConfig.update({ where: { id: config.id }, data: { isDefault: false } })
    const configDelegate = prisma.merchantPaymentConfig as unknown as { findFirst: (...args: unknown[]) => Promise<unknown> }
    const originalFindFirst = configDelegate.findFirst.bind(configDelegate)
    let configLookups = 0
    configDelegate.findFirst = (...args: unknown[]) => { configLookups++; return originalFindFirst(...args) }
    try {
      const noConfig = await current(bare.code, changed.storeKhqrVersion)
      assert.equal(noConfig.storeKhqrImageUrl, null)
      assert.equal(noConfig.storeKhqrVersion, null)
      assert.equal(configLookups, 2, 'store + tenant version lookups only; no second full lookup when nothing is configured')
      configLookups = 0
      const noConfigLegacy = await current(bare.code)
      assert.equal(noConfigLegacy.storeKhqrImageUrl, null)
      assert.equal(configLookups, 2, 'clients without khqrV keep the original single full lookup')
    } finally {
      configDelegate.findFirst = originalFindFirst
      await prisma.merchantPaymentConfig.update({ where: { id: config.id }, data: { isDefault: true } })
    }

    // ── Pending-payment PosSession KHQR image contract is unchanged (P3 withdrawn) ──
    const headers = {
      'content-type': 'application/json', 'x-tenant-id': tenant.id, 'x-user-id': 'u-res-eff',
      'x-store-id': store.id, 'x-role': 'STAFF',
    }
    const items = [{ productId: 'p1', name: 'Tea', price: 1.5, qty: 2, lineAmount: 3 }]
    const post = async (body: object) => {
      const res = await updateSession(new NextRequest('http://localhost/api/pos/session/update', {
        method: 'POST', headers, body: JSON.stringify(body),
      }))
      assert.equal(res.status, 200)
    }
    const stored = () => prisma.posSession.findUnique({ where: { tenantId_storeId: { tenantId: tenant.id, storeId: store.id } } })

    await post({ items, status: 'AWAITING_PAYMENT', paymentMethod: 'KHQR', paymentStatus: 'PENDING', khqrImageUrl: replacement })
    assert.equal((await stored())?.khqrImageUrl, replacement, 'pending KHQR session stores the mirrored image as before')
    const freshVersion = (await current(store.code)).storeKhqrVersion
    const khqrActive = await current(store.code, freshVersion)
    assert.equal(khqrActive.session.khqrImageUrl, replacement, 'session.khqrImageUrl is the stored order-level image')
    assert.equal(khqrActive.storeKhqrImageUnchanged, true, 'static code is still not resent while paying')

    await post({ items, status: 'AWAITING_PAYMENT', paymentMethod: 'KHQR', paymentStatus: 'PENDING', khqrImageUrl: null })
    assert.equal((await current(store.code)).session.khqrImageUrl, null, 'active KHQR session without an image does not borrow the static code')

    await post({ items, status: 'AWAITING_PAYMENT', paymentMethod: 'CASH', paymentStatus: 'PENDING' })
    const cash = await current(store.code)
    assert.equal(cash.session.khqrImageUrl, null, 'CASH never shows an order-level KHQR')
    assert.equal(cash.storeKhqrImageUrl, replacement, 'CASH keeps the persistent static code')

    // ── P2 ──────────────────────────────────────────────────────────────
    const token = createDesktopDeviceToken(new Date())
    const device = await prisma.desktopDevice.create({ data: {
      tenantId: tenant.id, storeId: store.id, installationIdHash: `res-eff-${sfx}`, tokenHash: token.tokenHash,
      tokenHashVersion: token.tokenHashVersion, tokenIssuedAt: token.tokenIssuedAt, tokenExpiresAt: token.tokenExpiresAt,
    } })
    const bearer = () => new NextRequest('http://localhost/api/desktop/device/status', { headers: { authorization: `Bearer ${token.token}` } })
    const first = await getDesktopDeviceContext(bearer(), { updateLastSeen: true })
    assert.equal(first.ok, true)
    const firstSeen = (await prisma.desktopDevice.findUnique({ where: { id: device.id } }))?.lastSeenAt
    assert.ok(firstSeen, 'first protected request records activity')
    for (let i = 0; i < 5; i++) assert.equal((await getDesktopDeviceContext(bearer(), { updateLastSeen: true })).ok, true)
    const throttled = (await prisma.desktopDevice.findUnique({ where: { id: device.id } }))?.lastSeenAt
    assert.equal(throttled?.getTime(), firstSeen.getTime(), 'activity is written at most once per interval')

    await prisma.desktopDevice.update({ where: { id: device.id }, data: { lastSeenAt: new Date(Date.now() - 61_000) } })
    assert.equal((await getDesktopDeviceContext(bearer(), { updateLastSeen: true })).ok, true)
    const refreshed = (await prisma.desktopDevice.findUnique({ where: { id: device.id } }))?.lastSeenAt
    assert.ok(refreshed && refreshed.getTime() > Date.now() - 5_000, 'activity refreshes after the interval elapses')

    await prisma.desktopDevice.update({ where: { id: device.id }, data: { status: 'REVOKED', revokedAt: new Date() } })
    const revoked = await getDesktopDeviceContext(bearer(), { updateLastSeen: true })
    assert.equal(revoked.ok, false)
    assert.equal(!revoked.ok && revoked.error, 'DESKTOP_DEVICE_REVOKED', 'revocation is enforced on the very next request')
  } finally {
    await prisma.desktopDevice.deleteMany({ where: { tenantId: tenant.id } })
    await prisma.posSession.deleteMany({ where: { tenantId: tenant.id } })
    await prisma.merchantPaymentConfig.deleteMany({ where: { tenantId: tenant.id } })
    await prisma.store.deleteMany({ where: { tenantId: tenant.id } })
    await prisma.tenant.delete({ where: { id: tenant.id } })
    await prisma.$disconnect()
  }
  console.log('resource efficiency 01 runtime database tests passed')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
