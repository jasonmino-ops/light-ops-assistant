import '../../scripts/test/require-test-database.cjs'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server'
import { getIdleDisplayProducts } from '../../lib/customer-display-products'
import { prisma } from '../../lib/prisma'
import { createDesktopDeviceToken } from '../../lib/desktop-activation/crypto'
import { GET as readDisplayConfig } from '../../app/api/desktop/display-config/route'
import { GET as currentSession } from '../../app/api/pos/session/current/route'

async function displayConfig() {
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

    const other = await prisma.store.create({ data: { tenantId: tenant.id, code: `other-${suffix}`, name: 'Other store' } })
    await prisma.merchantPaymentConfig.create({ data: { tenantId: tenant.id, storeId: other.id, khqrImageUrl: 'data:image/png;base64,b3RoZXI=' } })

    const config = async (query: Record<string, string> = {}, bearer: string | null = token.token, extraHeaders: Record<string, string> = {}) => {
      const headers = { ...extraHeaders, ...(bearer ? { authorization: `Bearer ${bearer}` } : {}) }
      const response = await readDisplayConfig(new NextRequest(`http://127.0.0.1/api/desktop/display-config?${new URLSearchParams(query)}`, { headers }))
      assert.match(response.headers.get('cache-control') ?? '', /no-store/, `a ${response.status} reply must not be cacheable`)
      return response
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
    // The device alone selects the store: neither the query nor the headers can name another one.
    const elsewhere = { storeId: other.id, tenantId: 'other-tenant', storeCode: other.code }
    const redirected = await config(elsewhere, token.token, { 'x-store-id': other.id, 'x-tenant-id': 'other-tenant', 'x-role': 'OWNER' })
    assert.equal(redirected.status, 200)
    assert.deepEqual(await redirected.json(), initial, 'store or tenant values in the request are ignored')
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
    // An unconfigured server is not a refused device: the display must be able to tell them apart.
    const secret = process.env.DESKTOP_DEVICE_TOKEN_SECRET
    delete process.env.DESKTOP_DEVICE_TOKEN_SECRET
    try {
      const unconfigured = await config(versioned)
      assert.equal(unconfigured.status, 503)
      assert.deepEqual(await unconfigured.json(), { error: 'TOKEN_SECRET_NOT_CONFIGURED' })
    } finally {
      process.env.DESKTOP_DEVICE_TOKEN_SECRET = secret
    }
    assert.equal((await config(versioned)).status, 200)
    await prisma.desktopDevice.update({ where: { id: device.id }, data: { status: 'REVOKED' } })
    const revoked = await config(versioned)
    assert.equal(revoked.status, 403)
    assert.deepEqual(await revoked.json(), { error: 'DESKTOP_DEVICE_REVOKED' })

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
  }
}

// The idle products of the shared module, as /api/pos/session/current showed them before.
async function idleProducts() {
  const suffix = randomBytes(5).toString('hex')
  const [tenant, foreign] = await Promise.all(['own', 'foreign'].map(name => prisma.tenant.create({ data: { name: `idle-${name}-${suffix}` } })))
  const tenantIds = { in: [tenant.id, foreign.id] }
  const start = Date.now()
  const clock = Date.now
  try {
    const user = await prisma.user.create({ data: { tenantId: tenant.id, username: `idle-${suffix}`, displayName: 'Idle fixture', role: 'STAFF' } })
    const [store, other] = await Promise.all(['a', 'b'].map(code => prisma.store.create({
      data: { tenantId: tenant.id, code: `idle-${code}-${suffix}`, name: `Idle ${code}` } })))
    const add = (name: string, ageMinutes: number, extra: { status?: 'DISABLED'; tenantId?: string } = {}) => prisma.product.create({ data: {
      tenantId: tenant.id, barcode: `${name}-${suffix}`, name, sellPrice: 3, imageUrl: `/${name}.png`,
      updatedAt: new Date(start - ageMinutes * 60_000), ...extra } })
    const soldHere = await add('sold-here', 60), soldThere = await add('sold-there', 59)
    await add('recent', 20)
    await add('older', 30)
    const retired = await add('retired-bestseller', 10, { status: 'DISABLED' })
    await add('retired-recent', 5, { status: 'DISABLED' })
    await add('foreign-recent', 1, { tenantId: foreign.id })
    let sale = 0
    const sell = (storeId: string, product: typeof soldHere, quantity: number) => prisma.saleRecord.create({ data: {
      tenantId: tenant.id, storeId, operatorUserId: user.id, recordNo: `idle-${suffix}-${++sale}`, saleType: 'SALE',
      productId: product.id, barcode: product.barcode, productNameSnapshot: product.name, unitPrice: 3, quantity, lineAmount: 3 * quantity } })
    await sell(store.id, soldHere, 2)
    await sell(store.id, retired, 50)
    await sell(other.id, soldThere, 9)

    const names = async (target: { id: string }) => (await getIdleDisplayProducts({ tenantId: tenant.id, id: target.id })).map(product => product.name)
    Date.now = () => start
    const own = ['sold-here', 'recent', 'older']
    assert.deepEqual(await names(store), own, 'only this store ranks its products and only active ones are shown')
    assert.deepEqual(await names(other), ['sold-there', 'recent', 'older'], 'each store has its own cache entry')
    await add('newest', 0)
    Date.now = () => start + 59_999
    assert.deepEqual(await names(store), own, 'the result is reused for 60 seconds')
    Date.now = () => start + 60_000
    assert.deepEqual(await names(store), ['sold-here', 'newest', 'recent'], 'and read again after them')
  } finally {
    Date.now = clock
    await prisma.saleRecord.deleteMany({ where: { tenantId: tenantIds } })
    await prisma.product.deleteMany({ where: { tenantId: tenantIds } })
    await prisma.store.deleteMany({ where: { tenantId: tenantIds } })
    await prisma.user.deleteMany({ where: { tenantId: tenantIds } })
    await prisma.tenant.deleteMany({ where: { id: tenantIds } })
  }
}

async function main() {
  try {
    await displayConfig()
    await idleProducts()
  } finally {
    await prisma.$disconnect()
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1 })
