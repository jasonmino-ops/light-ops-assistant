import '../scripts/test/require-test-database.cjs'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { PrismaPg } from '@prisma/adapter-pg'
import { Prisma, PrismaClient } from '@prisma/client'
import { NextRequest } from 'next/server'
import pg from 'pg'
import { prisma } from '../lib/prisma'
import { createActivationPin, hashActivationPin, hashDesktopDeviceToken } from '../lib/desktop-activation/crypto'
import { activateDesktopDevice } from '../lib/desktop-activation/service'
import { getDesktopDeviceContext, HEARTBEAT_WRITE_INTERVAL_MS } from '../lib/desktop-activation/auth'
import { POST as revokeDevice } from '../app/api/desktop/devices/[id]/revoke/route'
import { POST as holdV3LocalPrint } from '../app/api/desktop/v3-print-jobs/route'
import { GET as listOpsDesktopDevices } from '../app/api/ops/desktop-devices/route'
import { signSession } from '../lib/session'

if (process.env.DESKTOP_ACTIVATION_TEST_DATABASE !== '1') {
  throw new Error('DESKTOP_ACTIVATION_TEST_DATABASE=1 is required for real database activation tests')
}
if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required for real database activation tests')
}
if (!process.env.DESKTOP_DEVICE_TOKEN_SECRET || !process.env.DESKTOP_ACTIVATION_PIN_SECRET) {
  throw new Error('Desktop activation test secrets are required')
}

function activationRequest() {
  return new NextRequest('http://localhost/api/desktop/activate', {
    headers: {
      'user-agent': 'desktop-activation-runtime-test',
      'x-real-ip': '127.0.0.1',
    },
  })
}

function bearerRequest(token: string, extraHeaders: Record<string, string> = {}) {
  return new NextRequest('http://localhost/api/desktop/auth/verify', {
    headers: {
      authorization: `Bearer ${token}`,
      'user-agent': 'desktop-activation-runtime-test',
      ...extraHeaders,
    },
  })
}

function opsRequest(query = '') {
  const legacyOps = signSession({ tenantId: '_ops', userId: '_ops_admin', storeId: '_ops', role: 'OWNER' })
  return new NextRequest(`http://localhost/api/ops/desktop-devices${query}`, {
    headers: { cookie: `auth-session=${legacyOps}` },
  })
}

function ownerRequest(input: { tenantId: string; storeId: string; userId: string; body?: unknown }) {
  return new NextRequest('http://localhost/api/desktop/devices/revoke', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-tenant-id': input.tenantId,
      'x-store-id': input.storeId,
      'x-user-id': input.userId,
      'x-role': 'OWNER',
    },
    body: JSON.stringify(input.body ?? {}),
  })
}

async function seedTenant(prefix: string) {
  const suffix = `${Date.now()}-${randomUUID().slice(0, 8)}`
  const tenant = await prisma.tenant.create({
    data: {
      name: `${prefix} tenant ${suffix}`,
      status: 'ACTIVE',
      tier: 'STANDARD',
    },
  })
  const store = await prisma.store.create({
    data: {
      tenantId: tenant.id,
      code: `${prefix}-${suffix}`,
      name: `${prefix} store`,
      status: 'ACTIVE',
    },
  })
  const owner = await prisma.user.create({
    data: {
      tenantId: tenant.id,
      username: `owner-${suffix}`,
      displayName: 'Owner',
      role: 'OWNER',
      status: 'ACTIVE',
    },
  })
  await prisma.userStoreRole.create({
    data: {
      tenantId: tenant.id,
      userId: owner.id,
      storeId: store.id,
      role: 'OWNER',
      status: 'ACTIVE',
    },
  })
  await prisma.tenantSubscription.create({
    data: {
      tenantId: tenant.id,
      status: 'ACTIVE',
    },
  })
  return { tenant, store, owner }
}

async function createPin(input: { tenantId: string; storeId: string; ownerId: string; pin?: string }) {
  const pin = input.pin ?? createActivationPin()
  const row = await prisma.desktopActivationPin.create({
    data: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      pinHash: hashActivationPin({ tenantId: input.tenantId, storeId: input.storeId, pin }),
      pinHashVersion: 1,
      status: 'ACTIVE',
      activeSlot: 'ACTIVE',
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      createdByUserId: input.ownerId,
    },
  })
  return { pin, row }
}

async function testSuccessfulActivationAndRotation() {
  const { tenant, store, owner } = await seedTenant('rt-success')
  const { pin, row: pinRow } = await createPin({ tenantId: tenant.id, storeId: store.id, ownerId: owner.id, pin: '123456' })
  const installationId = `installation-${randomUUID()}`

  const first = await activateDesktopDevice({
    req: activationRequest(),
    store: { id: store.id, code: store.code, tenantId: tenant.id },
    pin,
    installationId,
  })
  assert.equal(first.ok, true, 'first activation should succeed')
  assert.match(first.deviceToken, /^edt_v1_[A-Za-z0-9_-]{40,128}$/)

  const consumedPin = await prisma.desktopActivationPin.findUniqueOrThrow({ where: { id: pinRow.id } })
  assert.equal(consumedPin.status, 'USED')
  assert.equal(consumedPin.activeSlot, null)
  assert.equal(consumedPin.usedByDeviceId, first.device.id)

  const device = await prisma.desktopDevice.findUniqueOrThrow({ where: { id: first.device.id } })
  assert.equal(device.status, 'ACTIVE')
  assert.equal(device.tokenHash, hashDesktopDeviceToken(first.deviceToken))
  assert.notEqual(device.tokenHash, first.deviceToken)
  assert.equal(device.tokenHashVersion, 1)
  assert.equal(device.tokenVersion, 1)

  const verify = await getDesktopDeviceContext(bearerRequest(first.deviceToken))
  assert.equal(verify.ok, true, 'fresh token should verify')

  const activatedAudit = await prisma.desktopActivationAudit.findFirst({
    where: { tenantId: tenant.id, deviceId: device.id, eventType: 'DEVICE_ACTIVATED' },
  })
  assert.ok(activatedAudit, 'DEVICE_ACTIVATED audit should be written')
  assert.deepEqual(activatedAudit.metadata, {
    credentialVersion: 1,
    reusedDevice: false,
    replacesDeviceId: null,
  })

  const { pin: rotatePin } = await createPin({ tenantId: tenant.id, storeId: store.id, ownerId: owner.id, pin: '654321' })
  const rotated = await activateDesktopDevice({
    req: activationRequest(),
    store: { id: store.id, code: store.code, tenantId: tenant.id },
    pin: rotatePin,
    installationId,
  })
  assert.equal(rotated.ok, true, 'same-store reactivation should succeed')
  assert.equal(rotated.device.id, device.id)
  assert.notEqual(rotated.deviceToken, first.deviceToken)

  const rotatedDevice = await prisma.desktopDevice.findUniqueOrThrow({ where: { id: device.id } })
  assert.equal(rotatedDevice.tokenHashVersion, 1)
  assert.equal(rotatedDevice.tokenVersion, 2)
  assert.equal(rotatedDevice.tokenHash, hashDesktopDeviceToken(rotated.deviceToken))

  for (const eventType of ['DEVICE_REACTIVATED', 'TOKEN_ROTATED']) {
    const audit = await prisma.desktopActivationAudit.findFirst({
      where: { tenantId: tenant.id, deviceId: device.id, eventType },
    })
    assert.ok(audit, `${eventType} audit should be written`)
    const metadata = audit.metadata as { credentialVersion?: number } | null
    assert.equal(metadata?.credentialVersion, 2)
  }

  const secondStore = await prisma.store.create({
    data: {
      tenantId: tenant.id,
      code: `rt-cross-${randomUUID().slice(0, 8)}`,
      name: 'Cross store',
      status: 'ACTIVE',
    },
  })
  const { pin: crossStorePin } = await createPin({ tenantId: tenant.id, storeId: secondStore.id, ownerId: owner.id })
  const crossStore = await activateDesktopDevice({
    req: activationRequest(),
    store: { id: secondStore.id, code: secondStore.code, tenantId: tenant.id },
    pin: crossStorePin,
    installationId,
  })
  assert.equal(crossStore.ok, false)
  assert.equal(crossStore.status, 409)
  assert.equal(crossStore.error, 'INSTALLATION_BOUND_TO_OTHER_STORE')

  const revokeResponse = await revokeDevice(
    ownerRequest({ tenantId: tenant.id, storeId: store.id, userId: owner.id, body: { reason: 'runtime test' } }),
    { params: Promise.resolve({ id: device.id }) },
  )
  assert.equal(revokeResponse.status, 200)
  const revokedDevice = await prisma.desktopDevice.findUniqueOrThrow({ where: { id: device.id } })
  assert.equal(revokedDevice.status, 'REVOKED')
  assert.equal(revokedDevice.activeSlot, null)
  assert.equal(revokedDevice.tokenHash, hashDesktopDeviceToken(rotated.deviceToken))

  const revokedVerify = await getDesktopDeviceContext(bearerRequest(rotated.deviceToken), { updateLastSeen: true })
  assert.equal(revokedVerify.ok, false)
  assert.equal(revokedVerify.status, 403)
  assert.equal(revokedVerify.error, 'DESKTOP_DEVICE_REVOKED')
}

async function testHeartbeatPersistence() {
  const { tenant, store, owner } = await seedTenant('rt-heartbeat')
  const { pin } = await createPin({ tenantId: tenant.id, storeId: store.id, ownerId: owner.id })
  const activated = await activateDesktopDevice({
    req: activationRequest(),
    store: { id: store.id, code: store.code, tenantId: tenant.id },
    pin,
    installationId: `installation-${randomUUID()}`,
  })
  assert.ok(activated.ok)
  const request = () => getDesktopDeviceContext(bearerRequest(activated.deviceToken), { updateLastSeen: true })
  const where = { id: activated.device.id }
  async function persisted() {
    const [row] = await prisma.$queryRaw<Array<{
      version: string; lastSeenAt: Date | null; tokenLastUsedAt: Date | null; updatedAt: Date
    }>>`SELECT xmin::text AS version, "lastSeenAt", "tokenLastUsedAt", "updatedAt"
         FROM "DesktopDevice" WHERE id = ${where.id}`
    assert.ok(row)
    return row
  }

  const first = await request()
  assert.ok(first.ok)
  const initial = await persisted()
  assert.ok(initial.lastSeenAt)
  assert.equal(first.device.lastSeenAt, initial.lastSeenAt.toISOString())
  assert.deepEqual(initial.tokenLastUsedAt, initial.lastSeenAt)

  const warm = await Promise.all(Array.from({ length: 8 }, request))
  for (const result of warm) {
    assert.ok(result.ok)
    assert.equal(result.device.lastSeenAt, result.device.tokenLastUsedAt)
  }
  assert.deepEqual(await persisted(), initial, 'fresh requests must not create a new row version')

  const stale = new Date(Date.now() - HEARTBEAT_WRITE_INTERVAL_MS - 1_000)
  await prisma.desktopDevice.update({ where, data: { lastSeenAt: stale, tokenLastUsedAt: stale } })
  const reconnected = await Promise.all(Array.from({ length: 8 }, request))
  assert.ok(reconnected.every((result) => result.ok))
  const refreshed = await persisted()
  assert.ok(refreshed.lastSeenAt && refreshed.lastSeenAt > stale)
  assert.deepEqual(refreshed.lastSeenAt, refreshed.tokenLastUsedAt)

  const future = new Date(Date.now() + 60_000)
  await prisma.desktopDevice.update({ where, data: { lastSeenAt: future, tokenLastUsedAt: future } })
  assert.ok((await request()).ok)
  const corrected = await persisted()
  assert.ok(corrected.lastSeenAt && corrected.lastSeenAt < future)
  assert.deepEqual(corrected.lastSeenAt, corrected.tokenLastUsedAt)

  // Kill switch: ES_DESKTOP_HEARTBEAT_THROTTLE=off restores one write per request.
  process.env.ES_DESKTOP_HEARTBEAT_THROTTLE = 'off'
  try {
    assert.ok((await request()).ok)
    const offFirst = await persisted()
    assert.ok((await request()).ok)
    assert.notEqual((await persisted()).version, offFirst.version, 'switch off must write on every request')
  } finally {
    delete process.env.ES_DESKTOP_HEARTBEAT_THROTTLE
  }
  const settled = await persisted()

  await prisma.tenantSubscription.update({ where: { tenantId: tenant.id }, data: { status: 'EXPIRED' } })
  const blocked = await request()
  assert.ok(!blocked.ok)
  assert.equal(blocked.error, 'SUBSCRIPTION_BLOCKED')
  assert.deepEqual(await persisted(), settled, 'fresh heartbeats must still enforce subscription changes')
}

async function activateHeartbeatDevice(prefix: string) {
  const { tenant, store, owner } = await seedTenant(prefix)
  const { pin } = await createPin({ tenantId: tenant.id, storeId: store.id, ownerId: owner.id })
  const activated = await activateDesktopDevice({
    req: activationRequest(),
    store: { id: store.id, code: store.code, tenantId: tenant.id },
    pin,
    installationId: `installation-${randomUUID()}`,
  })
  assert.ok(activated.ok)
  const where = { id: activated.device.id }
  return {
    where,
    request: (headers: Record<string, string> = {}) =>
      getDesktopDeviceContext(bearerRequest(activated.deviceToken, headers), { updateLastSeen: true }),
    makeStale: () => {
      const stale = new Date(Date.now() - HEARTBEAT_WRITE_INTERVAL_MS - 1_000)
      return prisma.desktopDevice.update({ where, data: { lastSeenAt: stale, tokenLastUsedAt: stale } })
    },
    // xmin changes with every write to the row, so comparing it also catches a write of equal values.
    persisted: async (db: Pick<Prisma.TransactionClient, '$queryRaw'> = prisma) => {
      const [row] = await db.$queryRaw<Array<{ version: string; lastSeenAt: Date | null; desktopVersion: string | null }>>`
        SELECT xmin::text AS version, "status"::text, "tokenHash", "tokenVersion", "tokenExpiresAt", "lastSeenAt",
          "tokenLastUsedAt", "desktopVersion", "versionReportedAt", "updatedAt"
        FROM "DesktopDevice" WHERE id = ${where.id}`
      assert.ok(row)
      return row
    },
  }
}

/** Waits until this many other sessions are blocked while writing the device table. */
async function waitForBlockedDeviceWrites(tx: Prisma.TransactionClient, expected: number) {
  const deadline = Date.now() + 10_000
  for (;;) {
    const [{ blocked }] = await tx.$queryRaw<Array<{ blocked: number }>>`
      SELECT count(DISTINCT pid)::int AS blocked FROM pg_locks WHERE NOT granted AND pid IN (
        SELECT pid FROM pg_locks WHERE relation = '"DesktopDevice"'::regclass
          AND database = (SELECT oid FROM pg_database WHERE datname = current_database()))`
    if (blocked >= expected) return
    assert.ok(Date.now() < deadline, `expected ${expected} blocked device writes, saw ${blocked}`)
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

// M2-0A E4: throttling the heartbeat write must not relax authentication, and a request that still
// holds an older snapshot must not write over newer state.
async function testHeartbeatRespectsConcurrentChanges() {
  const credentialChanges = [
    { name: 'revoked', status: 403, error: 'DESKTOP_DEVICE_REVOKED',
      data: () => ({ status: 'REVOKED' as const, activeSlot: null, revokedAt: new Date() }) },
    { name: 'expired', status: 401, error: 'DESKTOP_TOKEN_EXPIRED',
      data: () => ({ tokenExpiresAt: new Date(Date.now() - 60_000) }) },
    { name: 'rotated', status: 401, error: 'DESKTOP_DEVICE_UNAUTHORIZED',
      data: () => ({ tokenHash: createHash('sha256').update(randomUUID()).digest('hex'), tokenVersion: { increment: 1 } }) },
  ]

  // 1. A fresh heartbeat never shortcuts authentication: the very next request is refused.
  for (const change of credentialChanges) {
    const device = await activateHeartbeatDevice(`rt-fresh-${change.name}`)
    assert.ok((await device.request()).ok)
    const { lastSeenAt } = await device.persisted()
    assert.ok(lastSeenAt && Date.now() - lastSeenAt.getTime() < HEARTBEAT_WRITE_INTERVAL_MS, 'the heartbeat must be fresh')
    await prisma.desktopDevice.update({ where: device.where, data: change.data() })
    const settled = await device.persisted()
    const refused = await device.request()
    assert.ok(!refused.ok, `a fresh heartbeat must not let a credential through: ${change.name}`)
    assert.equal(refused.status, change.status)
    assert.equal(refused.error, change.error)
    assert.deepEqual(await device.persisted(), settled)
  }

  // The shared client has two connections, so the competing change runs on its own.
  const holder = new PrismaClient({ adapter: new PrismaPg(new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 })) })
  try {
    // 2. The request authenticates against the old row, then waits for the uncommitted change. Once that
    //    commits, neither a due heartbeat nor a version report may touch the row.
    for (const change of credentialChanges) {
      for (const [kind, headers] of [['heartbeat', {}], ['version report', { 'x-es-desktop-version': '9.9.9' }]] as const) {
        const device = await activateHeartbeatDevice(`rt-race-${change.name}`)
        await device.makeStale()
        const { pending, committed } = await holder.$transaction(async (tx) => {
          await tx.desktopDevice.update({ where: device.where, data: change.data() })
          const pending = device.request(headers)
          await waitForBlockedDeviceWrites(tx, 1)
          return { pending, committed: await device.persisted(tx) }
        }, { timeout: 20_000 })
        assert.ok((await pending).ok, 'the request authenticated before the change was committed')
        assert.deepEqual(await device.persisted(), committed, `a ${kind} with an old snapshot must not write over a changed credential: ${change.name}`)
      }
    }

    // 3. Two heartbeats that read the same stale row: the first write wins and the second one is dropped.
    const device = await activateHeartbeatDevice('rt-race-heartbeats')
    await device.makeStale()
    const requests = await holder.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "DesktopDevice" WHERE id = ${device.where.id} FOR UPDATE`
      const first = device.request()
      await waitForBlockedDeviceWrites(tx, 1)
      await new Promise((resolve) => setTimeout(resolve, 5))
      const second = device.request()
      await waitForBlockedDeviceWrites(tx, 2)
      return { first, second }
    }, { timeout: 20_000 })
    const [first, second] = await Promise.all([requests.first, requests.second])
    assert.ok(first.ok && second.ok)
    assert.notEqual(second.device.lastSeenAt, first.device.lastSeenAt)
    assert.equal((await device.persisted()).lastSeenAt?.toISOString(), first.device.lastSeenAt, 'a concurrent stale heartbeat must not overwrite the one that was written')
  } finally {
    await holder.$disconnect()
  }
}

async function testConcurrentActivation() {
  const { tenant, store, owner } = await seedTenant('rt-concurrent')
  const { pin, row: pinRow } = await createPin({ tenantId: tenant.id, storeId: store.id, ownerId: owner.id, pin: '222222' })

  const [one, two] = await Promise.all([
    activateDesktopDevice({
      req: activationRequest(),
      store: { id: store.id, code: store.code, tenantId: tenant.id },
      pin,
      installationId: `installation-${randomUUID()}`,
    }),
    activateDesktopDevice({
      req: activationRequest(),
      store: { id: store.id, code: store.code, tenantId: tenant.id },
      pin,
      installationId: `installation-${randomUUID()}`,
    }),
  ])

  const results = [one, two]
  const successes = results.filter((result) => result.ok)
  const failures = results.filter((result) => !result.ok)
  assert.equal(successes.length, 1, 'exactly one concurrent activation should succeed')
  assert.equal(failures.length, 1, 'exactly one concurrent activation should fail')
  assert.notEqual((failures[0] as { status: number }).status, 500)

  const activeDevices = await prisma.desktopDevice.findMany({
    where: { tenantId: tenant.id, storeId: store.id, status: 'ACTIVE' },
  })
  assert.equal(activeDevices.length, 1, 'only one active device should be created')

  const consumedPin = await prisma.desktopActivationPin.findUniqueOrThrow({ where: { id: pinRow.id } })
  assert.equal(consumedPin.status, 'USED')
  assert.equal(consumedPin.activeSlot, null)

  const tokens = successes.map((result) => result.deviceToken)
  assert.equal(new Set(tokens).size, 1, 'only one token should be issued')
}

async function testNoBatchV3HoldLocalProjectsDesktopDeviceContext() {
  const { tenant, store, owner } = await seedTenant('rt-v3-hold-local')
  const { pin } = await createPin({ tenantId: tenant.id, storeId: store.id, ownerId: owner.id })
  const activation = await activateDesktopDevice({
    req: activationRequest(),
    store: { id: store.id, code: store.code, tenantId: tenant.id },
    pin,
    installationId: `installation-${randomUUID()}`,
  })
  assert.equal(activation.ok, true)
  if (!activation.ok) return
  await prisma.v3PrintControlPlane.create({ data: {
    tenantId: tenant.id, storeId: store.id, mode: 'V3_ACTIVE', ownerEpoch: 0, stateVersion: 1,
  } })

  const payload = Buffer.from([0x1b, 0x40, 0x0a])
  for (const role of ['FRONT', 'KITCHEN'] as const) {
    const printJobId = `network:desktop-hold-${role.toLowerCase()}-${randomUUID()}`
    const response = await holdV3LocalPrint(new NextRequest('http://localhost/api/desktop/v3-print-jobs', {
      method: 'POST',
      headers: { authorization: `Bearer ${activation.deviceToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        action: 'HOLD_LOCAL', orderNo: `ORDER-${randomUUID()}`, printJobId, role, rendererVersion: 'network-1',
        expiresAt: new Date(Date.now() + 60_000).toISOString(), payloadBase64: payload.toString('base64'),
        byteLength: payload.byteLength, payloadHash: createHash('sha256').update(payload).digest('hex'),
      }),
    }))
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), { ok: true, status: 'DURABLY_ACCEPTED', created: true })
    const job = await prisma.eshopTrayPrintJob.findUniqueOrThrow({
      where: { tenantId_storeId_idempotencyKey: { tenantId: tenant.id, storeId: store.id, idempotencyKey: printJobId } },
    })
    assert.equal(job.schemaVersion, 3)
    assert.equal(job.status, 'PENDING')
    assert.equal(job.attemptCount, 0)
    assert.equal(job.claimAttempt, 0)
    assert.equal(job.effectBoundary, null)
    assert.equal(job.idempotencyKey, printJobId)
  }
}

// ES-RELEASE-MANAGEMENT-01 P2 ①②③: version report rides on verify; change-only write; ops read-only view.
async function testDesktopVersionReportChangeOnlyWrite() {
  const { tenant, store, owner } = await seedTenant('rt-version')
  const { pin } = await createPin({ tenantId: tenant.id, storeId: store.id, ownerId: owner.id })
  const activation = await activateDesktopDevice({
    req: activationRequest(),
    store: { id: store.id, code: store.code, tenantId: tenant.id },
    pin,
    installationId: `installation-${randomUUID()}`,
  })
  assert.equal(activation.ok, true)
  const token = activation.deviceToken
  const deviceId = activation.device.id
  const read = () => prisma.desktopDevice.findUniqueOrThrow({ where: { id: deviceId } })

  // 1. Old Desktop (no headers): nothing reported, columns stay null (UNKNOWN), lastSeenAt still advances.
  const noHeaders = await getDesktopDeviceContext(bearerRequest(token), { updateLastSeen: true })
  assert.equal(noHeaders.ok, true)
  let row = await read()
  assert.equal(row.desktopVersion, null)
  assert.equal(row.providerVersion, null)
  assert.equal(row.addonVersion, null)
  assert.equal(row.versionReportedAt, null)
  assert.ok(row.lastSeenAt, 'lastSeenAt must still be written without version headers')
  if (noHeaders.ok) {
    assert.equal(noHeaders.device.desktopVersion, null)
    assert.equal(noHeaders.device.versionReportedAt, null)
  }

  // 2. First report: all three stored, versionReportedAt set.
  const first = await getDesktopDeviceContext(
    bearerRequest(token, { 'x-es-desktop-version': '0.4.0-rc.1', 'x-es-provider-version': '1.2.3', 'x-es-addon-version': '0.9.0+build.7' }),
    { updateLastSeen: true },
  )
  assert.equal(first.ok, true)
  row = await read()
  assert.equal(row.desktopVersion, '0.4.0-rc.1')
  assert.equal(row.providerVersion, '1.2.3')
  assert.equal(row.addonVersion, '0.9.0+build.7')
  assert.ok(row.versionReportedAt, 'versionReportedAt must be set on first report')
  const firstReportedAt = row.versionReportedAt!.getTime()
  if (first.ok) {
    assert.equal(first.device.desktopVersion, '0.4.0-rc.1')
    assert.equal(first.device.versionReportedAt, row.versionReportedAt!.toISOString())
  }

  // 3. Same values again: versionReportedAt unchanged (change-only write). Inside the
  //    heartbeat window nothing is written (M2-0A E4); once the window has passed lastSeenAt advances.
  const sameHeaders = { 'x-es-desktop-version': '0.4.0-rc.1', 'x-es-provider-version': '1.2.3', 'x-es-addon-version': '0.9.0+build.7' }
  await new Promise((resolve) => setTimeout(resolve, 15))
  const same = await getDesktopDeviceContext(bearerRequest(token, sameHeaders), { updateLastSeen: true })
  assert.equal(same.ok, true)
  row = await read()
  assert.equal(row.versionReportedAt!.getTime(), firstReportedAt, 'unchanged report must not rewrite versionReportedAt')
  assert.equal(row.lastSeenAt!.getTime(), firstReportedAt, 'a fresh heartbeat inside the window must not be rewritten')
  const aged = new Date(Date.now() - HEARTBEAT_WRITE_INTERVAL_MS - 1_000)
  await prisma.desktopDevice.update({ where: { id: deviceId }, data: { lastSeenAt: aged, tokenLastUsedAt: aged } })
  assert.equal((await getDesktopDeviceContext(bearerRequest(token, sameHeaders), { updateLastSeen: true })).ok, true)
  row = await read()
  assert.equal(row.versionReportedAt!.getTime(), firstReportedAt, 'heartbeat refresh must not rewrite versionReportedAt')
  assert.ok(row.lastSeenAt!.getTime() > aged.getTime(), 'lastSeenAt must advance once the window has passed')

  // 4. Partial report (only desktop changes; provider omitted; addon malformed). The stored heartbeat
  //    is made stale first, so the concurrent header-less requests also try to write; none of them may
  //    drop the change. Omitted/malformed headers never clear stored values; versionReportedAt moves.
  //    A change inside the heartbeat window is covered by 2 and 4b.
  await new Promise((resolve) => setTimeout(resolve, 15))
  const staleHeartbeat = new Date(Date.now() - HEARTBEAT_WRITE_INTERVAL_MS - 1_000)
  await prisma.desktopDevice.update({ where: { id: deviceId }, data: { lastSeenAt: staleHeartbeat, tokenLastUsedAt: staleHeartbeat } })
  const [partial] = await Promise.all([
    getDesktopDeviceContext(
      bearerRequest(token, { 'x-es-desktop-version': '0.4.0-rc.2', 'x-es-addon-version': 'bad value with spaces' }),
      { updateLastSeen: true },
    ),
    ...Array.from({ length: 6 }, () => getDesktopDeviceContext(bearerRequest(token), { updateLastSeen: true })),
  ])
  assert.equal(partial.ok, true)
  row = await read()
  assert.equal(row.desktopVersion, '0.4.0-rc.2')
  assert.equal(row.providerVersion, '1.2.3', 'omitted header must not clear stored provider version')
  assert.equal(row.addonVersion, '0.9.0+build.7', 'malformed header must not clear stored addon version')
  assert.ok(row.versionReportedAt!.getTime() > firstReportedAt)

  // 4b. Two concurrent reports of different versions inside the window: neither may be dropped
  //     (the version write is keyed only on the credential, as before throttling).
  const beforeConcurrentReports = row.versionReportedAt!.getTime()
  await new Promise((resolve) => setTimeout(resolve, 15))
  const [providerReport, addonReport] = await Promise.all([
    getDesktopDeviceContext(bearerRequest(token, { 'x-es-provider-version': '1.2.4' }), { updateLastSeen: true }),
    getDesktopDeviceContext(bearerRequest(token, { 'x-es-addon-version': '0.9.1' }), { updateLastSeen: true }),
  ])
  assert.equal(providerReport.ok, true)
  assert.equal(addonReport.ok, true)
  row = await read()
  assert.equal(row.providerVersion, '1.2.4', 'a concurrent provider version report must be persisted')
  assert.equal(row.addonVersion, '0.9.1', 'a concurrent addon version report must be persisted')
  assert.equal(row.desktopVersion, '0.4.0-rc.2')
  assert.ok(row.versionReportedAt!.getTime() > beforeConcurrentReports, 'versionReportedAt must move with the concurrent reports')

  // 5. Over-long value (65 chars) is rejected as malformed and does not overwrite.
  await getDesktopDeviceContext(bearerRequest(token, { 'x-es-desktop-version': 'v'.repeat(65) }), { updateLastSeen: true })
  row = await read()
  assert.equal(row.desktopVersion, '0.4.0-rc.2')

  // 6. updateLastSeen=false (plain context read) never writes versions.
  await getDesktopDeviceContext(bearerRequest(token, { 'x-es-desktop-version': '9.9.9' }))
  row = await read()
  assert.equal(row.desktopVersion, '0.4.0-rc.2', 'read-only context must not write version columns')

  // 7. Ops read-only view exposes the reported triple; storeCode filter narrows; unknown stays null.
  const opsResponse = await listOpsDesktopDevices(opsRequest(`?storeCode=${encodeURIComponent(store.code)}`))
  assert.equal(opsResponse.status, 200)
  assert.equal(opsResponse.headers.get('cache-control'), 'private, no-store')
  const opsBody = await opsResponse.json() as { devices: Array<Record<string, unknown>>; truncated: boolean }
  assert.equal(opsBody.truncated, false)
  assert.equal(opsBody.devices.length, 1)
  const opsRow = opsBody.devices[0]
  assert.equal(opsRow.deviceId, deviceId)
  assert.equal(opsRow.storeCode, store.code)
  assert.equal(opsRow.desktopVersion, '0.4.0-rc.2')
  assert.equal(opsRow.providerVersion, '1.2.4')
  assert.equal(opsRow.addonVersion, '0.9.1')
  assert.equal(opsRow.versionReportedAt, row.versionReportedAt!.toISOString())
  assert.doesNotMatch(JSON.stringify(opsBody), /tokenHash|edt_v1_|businessType/)

  const badFilter = await listOpsDesktopDevices(opsRequest('?storeCode=bad%20code'))
  assert.equal(badFilter.status, 400)
}

async function main() {
  await testSuccessfulActivationAndRotation()
  await testConcurrentActivation()
  await testHeartbeatPersistence()
  await testHeartbeatRespectsConcurrentChanges()
  await testNoBatchV3HoldLocalProjectsDesktopDeviceContext()
  await testDesktopVersionReportChangeOnlyWrite()
  console.log('desktop activation runtime database tests passed')
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
