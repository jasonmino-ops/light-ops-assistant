import '../../scripts/test/require-test-database.cjs'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server'
import { prisma } from '../../lib/prisma'
import { createDesktopDeviceToken } from '../../lib/desktop-activation/crypto'
import { GET as readDisplayConfig } from '../../app/api/desktop/display-config/route'
import { GET as currentSession } from '../../app/api/pos/session/current/route'

async function main() {
  const suffix = randomBytes(5).toString('hex')
  const tenant = await prisma.tenant.create({ data: { name: `display-${suffix}` } })
  try {
    await prisma.tenantSubscription.create({ data: { tenantId: tenant.id, status: 'ACTIVE' } })
    const store = await prisma.store.create({ data: { tenantId: tenant.id, code: `display-${suffix}`, name: 'Display fixture' } })
    const image = `data:image/png;base64,${randomBytes(90_000).toString('base64')}`
    const scoped = await prisma.merchantPaymentConfig.create({
      data: { tenantId: tenant.id, storeId: store.id, khqrImageUrl: image },
    })
    const tenantDefault = await prisma.merchantPaymentConfig.create({
      data: { tenantId: tenant.id, isDefault: true, khqrImageUrl: 'data:image/png;base64,YQ==' },
    })
    const token = createDesktopDeviceToken(new Date())
    const device = await prisma.desktopDevice.create({ data: {
      tenantId: tenant.id, storeId: store.id, installationIdHash: `display-${suffix}`,
      tokenHash: token.tokenHash, tokenHashVersion: token.tokenHashVersion,
      tokenIssuedAt: token.tokenIssuedAt, tokenExpiresAt: token.tokenExpiresAt,
    } })

    const config = async (query: Record<string, string> = {}, bearer: string | null = token.token) => {
      const headers = bearer ? { authorization: `Bearer ${bearer}` } : undefined
      return readDisplayConfig(new NextRequest(`http://127.0.0.1/api/desktop/display-config?${new URLSearchParams(query)}`, { headers }))
    }
    async function queryCount() {
      const [count] = await prisma.$queryRaw<{calls: bigint}[]>`
        SELECT COALESCE(SUM(calls),0)::bigint AS calls FROM pg_stat_statements
        WHERE query LIKE 'SELECT%' AND query NOT LIKE '%pg_stat_statements%'
      `
      return count.calls
    }
    const beforeLegacy = await queryCount()
    const legacy = await currentSession(new NextRequest(`http://127.0.0.1/api/pos/session/current?storeCode=${store.code}`))
    const legacySelects = await queryCount() - beforeLegacy
    assert.equal(legacy.status, 200)
    const legacyText = await legacy.text()
    const legacyBody = JSON.parse(legacyText)
    assert.equal(legacyBody.storeKhqrImageUrl, image)
    // a8afeaa5a (Production): the hosted response always carries the static KHQR version.
    assert.equal(legacyBody.storeKhqrVersion, `${scoped.id}:${scoped.updatedAt.getTime()}`, 'main response shape retained')
    assert.equal('storeKhqrImageUnchanged' in legacyBody, false)
    assert.equal((await config({}, null)).status, 401)

    const bootstrap = await config({ storeCode: 'ignored-untrusted-input' })
    assert.equal(bootstrap.status, 200)
    const initial = await bootstrap.json()
    assert.equal(initial.storeCode, store.code)
    assert.equal(initial.khqrImage, image)
    assert.equal(initial.presentation.storeName, store.name)
    assert.equal(initial.khqrVersion, legacyBody.storeKhqrVersion, 'display-config reuses the hosted static KHQR version')
    const hostedUnchanged = await (await currentSession(new NextRequest(
      `http://127.0.0.1/api/pos/session/current?storeCode=${store.code}&khqrV=${encodeURIComponent(initial.khqrVersion)}`,
    ))).json()
    assert.equal(hostedUnchanged.storeKhqrImageUnchanged, true)
    assert.equal('storeKhqrImageUrl' in hostedUnchanged, false)

    const checks = await prisma.$queryRaw<{calls: bigint}[]>`
      SELECT COALESCE(SUM(calls),0)::bigint AS calls FROM pg_stat_statements
      WHERE query LIKE '%"MerchantPaymentConfig"%' AND query LIKE '%"khqrImageUrl"%' AND query LIKE 'SELECT%'
    `
    const versioned = { khqrV: initial.khqrVersion, presentationV: initial.presentation.version }
    const beforeUnchanged = await queryCount()
    const unchanged = await config(versioned)
    const unchangedSelects = await queryCount() - beforeUnchanged
    const unchangedText = await unchanged.text()
    assert.equal(unchanged.status, 200)
    assert.deepEqual(JSON.parse(unchangedText), {
      storeId: store.id, tenantId: tenant.id, storeCode: store.code, khqrVersion: initial.khqrVersion,
    })
    const after = await prisma.$queryRaw<{calls: bigint}[]>`
      SELECT COALESCE(SUM(calls),0)::bigint AS calls FROM pg_stat_statements
      WHERE query LIKE '%"MerchantPaymentConfig"%' AND query LIKE '%"khqrImageUrl"%' AND query LIKE 'SELECT%'
    `
    assert.equal(after[0].calls - checks[0].calls, BigInt(0), 'unchanged authenticated check does not SELECT the KHQR image')

    await prisma.merchantPaymentConfig.update({ where: { id: scoped.id }, data: { khqrEnabled: false } })
    const forwarded = await (await config(versioned)).json()
    assert.equal(forwarded.khqrImage, tenantDefault.khqrImageUrl)
    assert.notEqual(forwarded.khqrVersion, initial.khqrVersion)
    await prisma.merchantPaymentConfig.delete({ where: { id: tenantDefault.id } })
    const storeDelegate = prisma.store
    const findFirst = storeDelegate.findFirst
    let presentationFailed = false
    const withPresentationFault = (query: Parameters<typeof findFirst>[0]) => {
      if (query?.select?.bannerData) {
        presentationFailed = true
        throw new Error('synthetic banner read failure')
      }
      return findFirst.call(storeDelegate, query)
    }
    assert.ok(Reflect.set(storeDelegate, 'findFirst', withPresentationFault))
    try {
      const deletion = await config({ ...versioned, khqrV: forwarded.khqrVersion, refreshProducts: '1' })
      assert.equal(deletion.status, 200)
      const removed = await deletion.json()
      assert.equal(removed.khqrVersion, null)
      assert.equal(removed.khqrImage, null)
      assert.equal(removed.presentation, undefined)
      assert.ok(presentationFailed, 'optional presentation failure was injected')
    } finally {
      Reflect.set(storeDelegate, 'findFirst', findFirst)
    }
    await prisma.desktopDevice.update({ where: { id: device.id }, data: { status: 'REVOKED' } })
    assert.equal((await config(versioned)).status, 403)

    console.log(JSON.stringify({
      oldIdleResponseBytes: Buffer.byteLength(legacyText),
      unchangedRuntimeResponseBytes: Buffer.byteLength(unchangedText),
      legacySelects: Number(legacySelects),
      unchangedRuntimeSelects: Number(unchangedSelects),
      unchangedImageFieldSqlReads: Number(after[0].calls - checks[0].calls),
      oldSecondsPerPoll: 0.8,
      runtimeSecondsPerCheck: 30,
    }))
  } finally {
    await prisma.merchantPaymentConfig.deleteMany({ where: { tenantId: tenant.id } })
    await prisma.desktopDevice.deleteMany({ where: { tenantId: tenant.id } })
    await prisma.tenantSubscription.deleteMany({ where: { tenantId: tenant.id } })
    await prisma.store.deleteMany({ where: { tenantId: tenant.id } })
    await prisma.tenant.delete({ where: { id: tenant.id } })
    await prisma.$disconnect()
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
