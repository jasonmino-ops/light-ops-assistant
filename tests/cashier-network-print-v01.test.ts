import '../scripts/test/require-test-database.cjs'
import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { NextRequest } from 'next/server'
import { Prisma } from '@prisma/client'
import { prisma } from '../lib/prisma'
import { signSession } from '../lib/session'
import { hashClaimSecret, hashDeviceSecret, hashInstallationId } from '../lib/computer-client/crypto'
import { POST as sell } from '../app/api/cashier/sales/route'
import { POST as receive, GET as queueState } from '../app/api/es-tray-02/print-jobs/receive/route'
import { GET as readDesktopNetworkMode } from '../app/api/computer-client/network-mode/route'
import { POST as executing } from '../app/api/es-tray-02/print-jobs/[jobId]/executing/route'
import { POST as result } from '../app/api/es-tray-02/print-jobs/[jobId]/result/route'
import { enqueueCashierNetworkJobs } from '../lib/es-tray-relay/cashier-network-producer'
import { parseConfirmedCashierNetworkRoles } from '../lib/es-tray-relay/cashier-network-confirmation'
import {
  DESKTOP_NETWORK_PRINT_STALE_AFTER_MS,
  isDesktopNetworkPrintEnabled,
  isFreshDesktopNetworkMode,
  resolveDesktopNetworkMode,
} from '../lib/desktop-network-print'
import { enqueueRelayPrintJob, claimNextRelayPrintJob, markRelayPrintJobExecuting, completeRelayPrintJob } from '../lib/es-tray-relay/service'
import { parsePrintRequest } from '../lib/es-tray-relay/contract'
import { readRelayTimingConfig } from '../lib/es-tray-relay/config'
import { NETWORK_PROFILE, NETWORK_CLIENT_VERSION, NETWORK_MODE_GUARD_CLIENT_VERSION, parseNetworkRequest, type NetworkMode } from '../e-shop-tray/src/networkContract'

const url = new URL(process.env.DATABASE_URL ?? 'http://invalid')
if (process.env.NETWORK_V01_TEST_DATABASE !== '1' || url.hostname !== '127.0.0.1'
  || url.port !== '65432' || url.pathname !== '/light_ops_test'
  || !process.env.COMPUTER_CLIENT_TOKEN_SECRET || process.env.VERCEL_ENV) {
  throw new Error('Explicit LOCAL test database and test secret required; migrations are never run')
}
const tenants: string[] = []
let cases = 0
async function test(name: string, run: () => Promise<void>) { await run(); console.log(`PASS ${name}`); cases++ }
const printing = (mode: NetworkMode = 'SHARED_PRINTER') => ({ profile: NETWORK_PROFILE, mode, lang: 'zh' })
async function fixture() {
  const tag = `NET${randomUUID().replaceAll('-', '').slice(0, 12)}`
  const tenant = await prisma.tenant.create({ data: { name: tag } }); tenants.push(tenant.id)
  const store = await prisma.store.create({ data: { name: tag, code: tag, tenantId: tenant.id, printKitchenTicket: true } })
  const user = await prisma.user.create({ data: { tenantId: tenant.id, username: tag, displayName: tag, role: 'STAFF' } })
  await prisma.userStoreRole.create({ data: { tenantId: tenant.id, storeId: store.id, userId: user.id, role: 'STAFF', status: 'ACTIVE' } })
  const product = await prisma.product.create({ data: { tenantId: tenant.id, barcode: tag, name: '网络打印测试', sellPrice: 2.5 } })
  const installationId = `installation_${randomUUID().replaceAll('-', '')}`
  const deviceSecret = `ecc_v1_${randomUUID().replaceAll('-', '')}`
  const binding = await prisma.computerBinding.create({ data: {
    tenantId: tenant.id, storeId: store.id, installationIdHash: hashInstallationId(installationId),
    computerName: tag, agentVersion: NETWORK_CLIENT_VERSION, status: 'APPROVED',
    expiresAt: new Date(Date.now() + 86400000), claimSecretHash: hashClaimSecret(`ecr_v1_${'a'.repeat(32)}`),
    deviceSecretHash: hashDeviceSecret(deviceSecret), credentialStatus: 'ACTIVE', boundAt: new Date(),
  } })
  const scope = { tenantId: tenant.id, storeId: store.id }
  const cookie = `auth-session=${signSession({ ...scope, userId: user.id, role: 'STAFF' })}`
  const sale = (
    printIntent: unknown = printing(),
    paymentMethod = 'CASH',
    saleItems: Array<{ barcode: string; quantity: number; sugar?: string }> = [{ barcode: product.barcode, quantity: 2 }],
    extraHeaders: Record<string, string> = {},
  ) => new NextRequest('http://localhost/api/cashier/sales', {
    method: 'POST', headers: { cookie, 'content-type': 'application/json', ...extraHeaders },
    body: JSON.stringify({ storeCode: store.code, items: saleItems,
      paymentMethod, manualPaymentConfirmed: paymentMethod === 'KHQR', ...(printIntent === null ? {} : { printing: printIntent }) }),
  })
  const agent = (path = 'receive', body?: unknown, version: 1 | 2 = 2) => new NextRequest(`http://localhost/api/es-tray-02/print-jobs/${path}`, {
    method: 'POST', headers: { 'x-installation-id': installationId, authorization: `Bearer ${deviceSecret}`,
      'x-es-tray-version': version === 2 ? NETWORK_CLIENT_VERSION : '0.1.3',
      ...(version === 2 ? { 'x-es-tray-profile': NETWORK_PROFILE } : {}), 'content-type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
  return { scope, tenant, store, user, product, binding, sale, agent }
}

async function queuedFixture(mode: NetworkMode = 'SHARED_PRINTER') {
  const f = await fixture()
  assert.equal((await sell(f.sale(printing(mode)))).status, 201)
  const jobs = await prisma.eshopTrayPrintJob.findMany({ where: f.scope })
  const front = jobs.find(job => parseNetworkRequest(job.payload).role === 'FRONT')!
  const kitchen = jobs.find(job => parseNetworkRequest(job.payload).role === 'KITCHEN')
  return { ...f, front, kitchen, timing: readRelayTimingConfig(),
    agentScope: { ...f.scope, computerBindingId: f.binding.id, schemaVersion: 2 as const } }
}

async function withTransactionObservation<T>(run: () => Promise<T>) {
  const original = prisma.$transaction.bind(prisma)
  let calls = 0
  prisma.$transaction = (async (callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => {
    calls += 1
    return original(callback)
  }) as typeof prisma.$transaction
  try {
    return { value: await run(), calls }
  } finally {
    prisma.$transaction = original as typeof prisma.$transaction
  }
}

async function run() {
  const a = await fixture(), b = await fixture()
  const guarded = (f: Awaited<ReturnType<typeof fixture>>, mode?: NetworkMode, method = 'POST') => {
    const base = f.agent()
    const headers = new Headers(base.headers)
    headers.set('x-es-tray-version', NETWORK_MODE_GUARD_CLIENT_VERSION)
    if (mode) headers.set('x-es-network-mode', mode)
    return new NextRequest(base.url, { method, headers })
  }
  await test('expectedMode true EMPTY uses the read-only fast path without opening the claim transaction', async () => {
    const f = await fixture()
    const observed = await withTransactionObservation(() => receive(guarded(f, 'SHARED_PRINTER')))
    assert.equal(observed.calls, 0)
    assert.equal(observed.value.status, 200)
    assert.equal((await observed.value.json()).job, null)
    const binding = await prisma.computerBinding.findUniqueOrThrow({ where: { id: f.binding.id } })
    assert.equal(binding.lastNetworkMode, 'SHARED_PRINTER')
    assert.ok(binding.lastNetworkModeAt)
  })
  await test('mode observation is the only source, has an exact 32s boundary, and fails closed for zero or multiple bindings', async () => {
    assert.equal(DESKTOP_NETWORK_PRINT_STALE_AFTER_MS, 32_000)
    const now = new Date()
    assert.equal(isFreshDesktopNetworkMode('FRONT_ONLY', new Date(now.getTime() - 32_000), now), true)
    assert.equal(isFreshDesktopNetworkMode('FRONT_ONLY', new Date(now.getTime() - 32_001), now), false)
    assert.equal(isFreshDesktopNetworkMode(null, now, now), false)
    assert.equal(isDesktopNetworkPrintEnabled({}), false)

    const f = await fixture()
    const previous = process.env.DESKTOP_NETWORK_PRINT_ENABLED
    process.env.DESKTOP_NETWORK_PRINT_ENABLED = '1'
    try {
      assert.equal(await resolveDesktopNetworkMode(f.scope, now), null)
      await prisma.computerBinding.update({
        where: { id: f.binding.id },
        data: { lastNetworkMode: 'FRONT_ONLY', lastNetworkModeAt: now },
      })
      assert.equal(await resolveDesktopNetworkMode(f.scope, now), 'FRONT_ONLY')
      await prisma.computerBinding.create({ data: {
        tenantId: f.tenant.id, storeId: f.store.id, installationIdHash: hashInstallationId(`second_${randomUUID()}`),
        computerName: `${f.store.code}-second`, agentVersion: NETWORK_CLIENT_VERSION, status: 'APPROVED',
        expiresAt: new Date(now.getTime() + 86_400_000), claimSecretHash: hashClaimSecret(`ecr_v1_${'b'.repeat(32)}`),
        deviceSecretHash: hashDeviceSecret(`ecc_v1_${'c'.repeat(32)}`), credentialStatus: 'ACTIVE', boundAt: now,
        lastNetworkMode: 'FRONT_ONLY', lastNetworkModeAt: now,
      } })
      assert.equal(await resolveDesktopNetworkMode(f.scope, now), null)
    } finally {
      if (previous === undefined) delete process.env.DESKTOP_NETWORK_PRINT_ENABLED
      else process.env.DESKTOP_NETWORK_PRINT_ENABLED = previous
    }
  })
  await test('legacy receive without a mode never changes the observed RC10 mode', async () => {
    const f = await fixture()
    await receive(guarded(f, 'FRONT_ONLY'))
    const before = await prisma.computerBinding.findUniqueOrThrow({ where: { id: f.binding.id }, select: { lastNetworkMode: true, lastNetworkModeAt: true } })
    assert.equal((await receive(f.agent())).status, 200)
    const after = await prisma.computerBinding.findUniqueOrThrow({ where: { id: f.binding.id }, select: { lastNetworkMode: true, lastNetworkModeAt: true } })
    assert.deepEqual(after, before)
  })
  await test('Desktop uses a fresh server mode and stale observation falls back to a successful legacy sale', async () => {
    const f = await fixture()
    const previous = process.env.DESKTOP_NETWORK_PRINT_ENABLED
    process.env.DESKTOP_NETWORK_PRINT_ENABLED = '1'
    const desktopHeaders = {
      'x-lightops-client': 'desktop-pos',
      'x-pos-operator-source': 'ACCOUNT',
      cookie: `auth-session=${signSession({ tenantId: f.tenant.id, storeId: f.store.id, userId: f.user.id, role: 'STAFF' })}`,
    }
    try {
      await prisma.computerBinding.update({ where: { id: f.binding.id }, data: { lastNetworkMode: 'FRONT_ONLY', lastNetworkModeAt: new Date() } })
      const fresh = await sell(f.sale(printing('SHARED_PRINTER'), 'CASH', undefined, desktopHeaders))
      assert.equal(fresh.status, 201)
      const freshBody = await fresh.json()
      assert.equal(freshBody.printing.mode, 'FRONT_ONLY')
      assert.equal(await prisma.eshopTrayPrintJob.count({ where: f.scope }), 1)
      const record = await prisma.saleRecord.findFirstOrThrow({ where: { tenantId: f.tenant.id, orderNo: freshBody.orderNo } })
      assert.equal(record.operatorUserId, f.user.id)

      const modeResponse = await readDesktopNetworkMode(new NextRequest(
        `http://localhost/api/computer-client/network-mode?storeCode=${f.store.code}`,
        { headers: desktopHeaders },
      ))
      assert.equal(modeResponse.status, 200)
      assert.deepEqual(await modeResponse.json(), { enabled: true, mode: 'FRONT_ONLY' })

      const browserResponse = await readDesktopNetworkMode(new NextRequest(
        `http://localhost/api/computer-client/network-mode?storeCode=${f.store.code}`,
      ))
      assert.deepEqual(await browserResponse.json(), { enabled: false, mode: null })

      await prisma.computerBinding.update({ where: { id: f.binding.id }, data: { lastNetworkModeAt: new Date(Date.now() - 32_001) } })
      const stale = await sell(f.sale(printing('FRONT_ONLY'), 'CASH', undefined, desktopHeaders))
      assert.equal(stale.status, 201)
      assert.equal((await stale.json()).printing, undefined)
      assert.equal(await prisma.eshopTrayPrintJob.count({ where: f.scope }), 1)
    } finally {
      if (previous === undefined) delete process.env.DESKTOP_NETWORK_PRINT_ENABLED
      else process.env.DESKTOP_NETWORK_PRINT_ENABLED = previous
    }
  })
  await test('expectedMode PENDING enters the original guarded claim flow', async () => {
    const f = await queuedFixture('SHARED_PRINTER')
    const observed = await withTransactionObservation(() => receive(guarded(f, 'SHARED_PRINTER')))
    assert.equal(observed.calls, 1)
    assert.equal(observed.value.status, 200)
    const body = await observed.value.json()
    assert.equal(body.modeGuard, 'SHARED_PRINTER')
    assert.equal(body.job.request.role, 'FRONT')
  })
  await test('expectedMode expired CLAIMED enters recovery and can claim again', async () => {
    const f = await queuedFixture('SHARED_PRINTER')
    const first = await claimNextRelayPrintJob(f.agentScope, f.timing)
    assert.ok(first)
    await prisma.eshopTrayPrintJob.update({ where: { id: first.id }, data: { leaseExpiresAt: new Date(0) } })
    const observed = await withTransactionObservation(() => receive(guarded(f, 'SHARED_PRINTER')))
    assert.equal(observed.calls, 1)
    assert.equal(observed.value.status, 200)
    const body = await observed.value.json()
    assert.equal(body.job.id, first.id)
    assert.equal(body.job.claimAttempt, first.claimAttempt + 1)
  })
  await test('expectedMode EXECUTING and CROSSING_UNKNOWN never use the fast path', async () => {
    const executingFixture = await queuedFixture('SHARED_PRINTER')
    const executingJob = await claimNextRelayPrintJob(executingFixture.agentScope, executingFixture.timing)
    assert.ok(executingJob)
    await markRelayPrintJobExecuting(executingFixture.agentScope, executingJob.id, executingJob, executingFixture.timing)
    const executingObserved = await withTransactionObservation(() => receive(guarded(executingFixture, 'SHARED_PRINTER')))
    assert.equal(executingObserved.calls, 1)
    assert.equal(executingObserved.value.status, 409)
    assert.equal((await executingObserved.value.json()).error, 'NETWORK_UNCERTAIN_EFFECT_REQUIRES_REVIEW')

    const unknownFixture = await queuedFixture('SHARED_PRINTER')
    await prisma.eshopTrayPrintJob.update({ where: { id: unknownFixture.front.id },
      data: { status: 'FAILED', effectBoundary: 'CROSSING_UNKNOWN' } })
    const unknownObserved = await withTransactionObservation(() => receive(guarded(unknownFixture, 'SHARED_PRINTER')))
    assert.equal(unknownObserved.calls, 1)
    assert.equal(unknownObserved.value.status, 409)
    assert.equal((await unknownObserved.value.json()).error, 'NETWORK_UNCERTAIN_EFFECT_REQUIRES_REVIEW')
  })
  await test('cold readiness is a same-store read-only observation, never expiry/recovery or claim', async () => {
    const f = await queuedFixture('SHARED_PRINTER')
    const foreign = await queuedFixture('FRONT_ONLY')
    await prisma.eshopTrayPrintJob.update({ where: { id: f.front.id }, data: { expiresAt: new Date(0) } })
    const before = await prisma.eshopTrayPrintJob.findMany({ where: { tenantId: { in: [f.tenant.id, foreign.tenant.id] } }, orderBy: { id: 'asc' } })
    const response = await queueState(guarded(f, undefined, 'GET'))
    assert.equal(response.status, 200); assert.match(response.headers.get('cache-control')!, /no-store/)
    const result = await response.json()
    assert.equal(result.bindingId, f.binding.id); assert.equal(result.storeCode, f.store.code)
    assert.deepEqual(result.queue, { pending: 2, claimed: 0, executing: 0, unknown: 0 })
    assert.deepEqual(await prisma.eshopTrayPrintJob.findMany({ where: { tenantId: { in: [f.tenant.id, foreign.tenant.id] } }, orderBy: { id: 'asc' } }), before)
    const injected = new NextRequest(`${guarded(f, undefined, 'GET').url}?storeId=${foreign.store.id}`, { headers: guarded(f).headers })
    assert.equal((await queueState(injected)).status, 400)
    assert.equal((await queueState(new NextRequest('http://localhost/api/es-tray-02/print-jobs/receive'))).status, 401)
    assert.equal((await queueState(f.agent('receive', undefined, 1))).status, 400)
  })
  await test('late old-mode jobs are preserved exactly before timeout recovery/claim; new version requires a mode', async () => {
    const f = await queuedFixture('FRONT_ONLY')
    await prisma.eshopTrayPrintJob.update({ where: { id: f.front.id }, data: { expiresAt: new Date(0), attemptCount: 3 } })
    const before = await prisma.eshopTrayPrintJob.findMany({ where: f.scope })
    const rejected = await receive(guarded(f, 'SHARED_PRINTER'))
    assert.equal(rejected.status, 409); assert.equal((await rejected.json()).error, 'NETWORK_QUEUED_MODE_MISMATCH')
    assert.deepEqual(await prisma.eshopTrayPrintJob.findMany({ where: f.scope }), before)
    assert.equal((await receive(guarded(f))).status, 400)
    assert.deepEqual(await prisma.eshopTrayPrintJob.findMany({ where: f.scope }), before)
  })
  await test('concurrent enqueue during a true EMPTY fast path cannot lose the new job', async () => {
    const f = await fixture()
    const [firstReceive, sale] = await Promise.all([
      receive(guarded(f, 'FRONT_ONLY')),
      sell(f.sale(printing('FRONT_ONLY'))),
    ])
    assert.equal(sale.status, 201)
    assert.equal(firstReceive.status, 200)
    const firstBody = await firstReceive.json()
    const jobs = await prisma.eshopTrayPrintJob.findMany({ where: f.scope, orderBy: { createdAt: 'asc' } })
    assert.equal(jobs.length, 1)
    if (firstBody.job) {
      assert.equal(firstBody.job.id, jobs[0].id)
    } else {
      const nextReceive = await receive(guarded(f, 'FRONT_ONLY'))
      assert.equal(nextReceive.status, 200)
      assert.equal((await nextReceive.json()).job.id, jobs[0].id)
    }
  })
  await test('guard checks the entire pending backlog, not only matching head, and refuses malformed hashes without terminalizing', async () => {
    const f = await queuedFixture('FRONT_ONLY')
    assert.equal((await sell(f.sale(printing('SHARED_PRINTER')))).status, 201)
    const before = await prisma.eshopTrayPrintJob.findMany({ where: f.scope, orderBy: { id: 'asc' } })
    assert.equal((await receive(guarded(f, 'FRONT_ONLY'))).status, 409)
    assert.deepEqual(await prisma.eshopTrayPrintJob.findMany({ where: f.scope, orderBy: { id: 'asc' } }), before)
    const clean = await queuedFixture('FRONT_ONLY')
    await prisma.eshopTrayPrintJob.update({ where: { id: clean.front.id }, data: { requestHash: '0'.repeat(64) } })
    const corrupt = await prisma.eshopTrayPrintJob.findMany({ where: clean.scope })
    const rejection = await receive(guarded(clean, 'FRONT_ONLY'))
    assert.equal((await rejection.json()).error, 'NETWORK_QUEUED_PAYLOAD_REQUIRES_REVIEW')
    assert.deepEqual(await prisma.eshopTrayPrintJob.findMany({ where: clean.scope }), corrupt)
  })
  await test('unknown terminal history blocks guarded claim; each valid mode echoes its guard; unextended v2 stays compatible', async () => {
    const f = await queuedFixture('FRONT_ONLY')
    await prisma.eshopTrayPrintJob.update({ where: { id: f.front.id }, data: { status: 'FAILED', effectBoundary: 'CROSSING_UNKNOWN' } })
    const before = await prisma.eshopTrayPrintJob.findMany({ where: f.scope })
    assert.equal((await queueState(guarded(f, undefined, 'GET'))).status, 200)
    const rejection = await receive(guarded(f, 'FRONT_ONLY'))
    assert.equal((await rejection.json()).error, 'NETWORK_UNCERTAIN_EFFECT_REQUIRES_REVIEW')
    assert.deepEqual(await prisma.eshopTrayPrintJob.findMany({ where: f.scope }), before)
    for (const mode of ['FRONT_ONLY', 'SHARED_PRINTER'] as const) {
      const match = await queuedFixture(mode)
      const response = await receive(guarded(match, mode))
      assert.equal(response.status, 200)
      const result = await response.json(); assert.equal(result.modeGuard, mode); assert.equal(result.job.request.mode, mode)
    }
    const legacy = await queuedFixture('FRONT_ONLY')
    const response = await receive(legacy.agent()); assert.equal(response.status, 200)
    assert.equal(Object.hasOwn(await response.json(), 'modeGuard'), false)
  })
  await test('real cashier transaction persists two jobs even when response body is discarded', async () => {
    const response = await sell(a.sale())
    assert.equal(response.status, 201) // Deliberately never consume body: no browser follow-up.
    const sales = await prisma.saleRecord.findMany({ where: a.scope })
    const jobs = await prisma.eshopTrayPrintJob.findMany({ where: a.scope })
    assert.equal(sales.length, 1); assert.equal(jobs.length, 2)
    assert.deepEqual(jobs.map(j => parseNetworkRequest(j.payload).role).sort(), ['FRONT', 'KITCHEN'])
    assert.ok(jobs.every(j => parseNetworkRequest(j.payload).mode === 'SHARED_PRINTER'))
    assert.ok(jobs.every(j => j.createdAt.toISOString() === parseNetworkRequest(j.payload).order.createdAt))
    assert.equal(parseNetworkRequest(jobs[0].payload).order.orderNo, sales[0].orderNo)
    assert.equal(parseNetworkRequest(jobs[0].payload).order.totalAmount, 5)
  })
  await test('SHARED_PRINTER routes mixed items and claims filtered KITCHEN after FRONT succeeds', async () => {
    const f = await fixture()
    const retail = await prisma.product.create({
      data: {
        tenantId: f.tenant.id, barcode: `${f.product.barcode}-OFF`, name: '瓶装水',
        sellPrice: 1, printKitchenTicket: false,
      },
    })
    const response = await sell(f.sale(printing(), 'CASH', [
      { barcode: f.product.barcode, quantity: 2 },
      { barcode: retail.barcode, quantity: 1 },
    ]))
    assert.equal(response.status, 201)
    const responseBody = await response.json()
    assert.equal(responseBody.printing.kitchenJobSuppressed, false)
    assert.deepEqual(
      parseConfirmedCashierNetworkRoles(responseBody.printing, 'SHARED_PRINTER'),
      ['FRONT', 'KITCHEN'],
    )
    const jobs = await prisma.eshopTrayPrintJob.findMany({ where: f.scope })
    assert.equal(jobs.length, 2)
    const frontJob = jobs.find((job) => parseNetworkRequest(job.payload).role === 'FRONT')!
    const kitchenJob = jobs.find((job) => parseNetworkRequest(job.payload).role === 'KITCHEN')!
    const front = parseNetworkRequest(frontJob.payload)
    const kitchen = parseNetworkRequest(kitchenJob.payload)
    assert.deepEqual(front.order.items.map((item) => item.name), ['网络打印测试', '瓶装水'])
    assert.deepEqual(kitchen.order.items.map((item) => item.name), ['网络打印测试'])
    assert.equal(front.order.totalAmount, 6)
    assert.equal(kitchen.order.totalAmount, 6)
    assert.ok(jobs.every((job) => job.kitchenJobSuppressed === false))
    const agentScope = { ...f.scope, computerBindingId: f.binding.id, schemaVersion: 2 as const }
    const timing = readRelayTimingConfig()
    const claimedFront = await claimNextRelayPrintJob(agentScope, timing); assert.ok(claimedFront)
    assert.equal(claimedFront.id, frontJob.id)
    await markRelayPrintJobExecuting(agentScope, claimedFront.id, claimedFront, timing)
    await completeRelayPrintJob(agentScope, claimedFront.id, { ...claimedFront, state: 'SUCCEEDED',
      resultCode: 'SUBMITTED_TO_NETWORK_SOCKET', effectBoundary: 'CROSSED', physicalCompletionKnown: false })
    const claimedKitchen = await claimNextRelayPrintJob(agentScope, timing); assert.ok(claimedKitchen)
    assert.equal(claimedKitchen.id, kitchenJob.id)
    assert.deepEqual(
      parseNetworkRequest(claimedKitchen.request).order.items.map((item) => item.name),
      ['网络打印测试'],
    )
  })
  await test('all kitchen-ineligible items suppress KITCHEN before parsing without rolling back sale', async () => {
    const f = await fixture()
    await prisma.product.update({ where: { id: f.product.id }, data: { printKitchenTicket: false } })
    const response = await sell(f.sale())
    assert.equal(response.status, 201)
    const body = await response.json()
    assert.deepEqual(body.printing.jobs.map((job: { role: string }) => job.role), ['FRONT'])
    assert.equal(body.printing.kitchenJobSuppressed, true)
    assert.deepEqual(parseConfirmedCashierNetworkRoles(body.printing, 'SHARED_PRINTER'), ['FRONT'])
    assert.equal(await prisma.saleRecord.count({ where: f.scope }), 1)
    assert.equal(await prisma.paymentIntent.count({ where: f.scope }), 1)
    const jobs = await prisma.eshopTrayPrintJob.findMany({ where: f.scope })
    assert.equal(jobs.length, 1)
    const front = parseNetworkRequest(jobs[0].payload)
    assert.equal(front.role, 'FRONT')
    assert.equal(front.mode, 'SHARED_PRINTER')
    assert.equal(front.order.items.length, 1)
    assert.equal(jobs[0].kitchenJobSuppressed, true)
    const claim = await receive(guarded(f, 'SHARED_PRINTER'))
    assert.equal(claim.status, 200)
    assert.equal((await claim.json()).job.request.role, 'FRONT')
  })
  await test('store kitchen switch off suppresses KITCHEN but keeps FRONT and sale successful', async () => {
    const f = await fixture()
    await prisma.store.update({ where: { id: f.store.id }, data: { printKitchenTicket: false } })
    const response = await sell(f.sale())
    assert.equal(response.status, 201)
    const body = await response.json()
    assert.equal(body.printing.kitchenJobSuppressed, true)
    assert.deepEqual(parseConfirmedCashierNetworkRoles(body.printing, 'SHARED_PRINTER'), ['FRONT'])
    const jobs = await prisma.eshopTrayPrintJob.findMany({ where: f.scope })
    assert.equal(jobs.length, 1)
    assert.equal(parseNetworkRequest(jobs[0].payload).role, 'FRONT')
    assert.equal(parseNetworkRequest(jobs[0].payload).order.items.length, 1)
    assert.equal(jobs[0].kitchenJobSuppressed, true)
    assert.equal(await prisma.saleRecord.count({ where: f.scope }), 1)
  })
  await test('cashier confirmation requires an explicit suppression signal for a one-role SHARED result', async () => {
    const base = {
      profile: 'network-v2', mode: 'SHARED_PRINTER', state: 'QUEUED',
      jobs: [{ role: 'FRONT', jobId: 'front-job' }],
    }
    assert.equal(parseConfirmedCashierNetworkRoles(base, 'SHARED_PRINTER'), null)
    assert.deepEqual(
      parseConfirmedCashierNetworkRoles({ ...base, kitchenJobSuppressed: true }, 'SHARED_PRINTER'),
      ['FRONT'],
    )
    assert.equal(
      parseConfirmedCashierNetworkRoles({ ...base, kitchenJobSuppressed: true }, 'FRONT_ONLY'),
      null,
    )
    assert.equal(
      parseConfirmedCashierNetworkRoles({ ...base, jobs: [{ role: 'FRONT' }, { role: 'KITCHEN' }] }, 'SHARED_PRINTER')?.join(','),
      'FRONT,KITCHEN',
    )
  })
  await test('suppression routing decision is idempotent and cannot later grow a KITCHEN job', async () => {
    const f = await fixture()
    const snapshot = {
      storeCode: f.store.code, storeName: f.store.name, orderNo: `ROUTE-${randomUUID()}`,
      createdAt: new Date().toISOString(), cashierName: 'Desktop POS', paymentMethod: 'CASH' as const,
      currencyCode: 'USD', totalAmount: 2.5, lang: 'zh' as const,
      items: [{ name: f.product.name, spec: null, qty: 1, price: 2.5, lineAmount: 2.5 }],
    }
    await prisma.$transaction((tx) => enqueueCashierNetworkJobs(tx, f.scope, snapshot, 'SHARED_PRINTER', []))
    await prisma.$transaction((tx) => enqueueCashierNetworkJobs(tx, f.scope, snapshot, 'SHARED_PRINTER', []))
    await assert.rejects(
      prisma.$transaction((tx) => enqueueCashierNetworkJobs(tx, f.scope, snapshot, 'SHARED_PRINTER', snapshot.items)),
      /NETWORK_KITCHEN_ROUTING_CONFLICT/,
    )
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: f.scope }), 1)
  })
  await test('FRONT_ONLY transaction creates one FRONT and no KITCHEN, including on response loss', async () => {
    const f = await queuedFixture('FRONT_ONLY')
    assert.equal(f.kitchen, undefined)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: f.scope }), 1)
    const request = parseNetworkRequest(f.front.payload)
    assert.equal(request.mode, 'FRONT_ONLY')
    assert.equal(request.requestId, `network:${createHash('sha256').update(`cashier-network-v2:${request.order.orderNo}:FRONT`).digest('hex')}`)
    await prisma.$transaction(tx => enqueueCashierNetworkJobs(tx, f.scope, request.order, 'FRONT_ONLY'))
    await assert.rejects(prisma.$transaction(tx => enqueueCashierNetworkJobs(tx, f.scope, request.order, 'SHARED_PRINTER')))
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: f.scope }), 1)
    const claimed = await claimNextRelayPrintJob(f.agentScope, f.timing)
    assert.equal(claimed?.id, f.front.id)
  })
  await test('role idempotency is stable and preserves immutable snapshot after product edits', async () => {
    const first = await prisma.eshopTrayPrintJob.findFirstOrThrow({ where: a.scope })
    const snapshot = parseNetworkRequest(first.payload).order
    const initial = await prisma.eshopTrayPrintJob.count({ where: a.scope })
    await prisma.$transaction(tx => enqueueCashierNetworkJobs(tx, a.scope, snapshot, 'SHARED_PRINTER'))
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: a.scope }), initial)
    await assert.rejects(prisma.$transaction(tx => enqueueCashierNetworkJobs(tx, a.scope, { ...snapshot, storeName: 'tamper' }, 'SHARED_PRINTER')))
    await assert.rejects(prisma.$transaction(tx => enqueueCashierNetworkJobs(tx, a.scope, snapshot, 'FRONT_ONLY')))
    await prisma.product.update({ where: { id: a.product.id }, data: { name: 'CHANGED' } })
    assert.equal(parseNetworkRequest((await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: first.id } })).payload).order.items[0].name, '网络打印测试')
  })
  await test('failure inserting KITCHEN rolls back sale, payment and already inserted FRONT', async () => {
    const count = await prisma.saleRecord.count({ where: a.scope })
    const payments = await prisma.paymentIntent.count({ where: a.scope })
    const jobs = await prisma.eshopTrayPrintJob.count({ where: a.scope })
    const original = prisma.$transaction.bind(prisma)
    // Test-only failure injection inside a REAL PostgreSQL transaction.
    prisma.$transaction = ((callback: (tx: Prisma.TransactionClient) => Promise<unknown>) => original(async tx => {
      const wrapped = new Proxy(tx, { get(target, key) {
        if (key !== 'eshopTrayPrintJob') return Reflect.get(target, key)
        return new Proxy(target.eshopTrayPrintJob, { get(delegate, method) {
          if (method !== 'createMany') return Reflect.get(delegate, method)
          return (args: Parameters<typeof delegate.createMany>[0]) => {
            const data = args?.data as { payload?: { role?: string } }
            if (data.payload?.role === 'KITCHEN') throw new Error('INJECTED_SECOND_JOB_WRITE_FAILURE')
            return delegate.createMany(args)
          }
        } })
      } })
      return callback(wrapped)
    })) as typeof prisma.$transaction
    try { assert.equal((await sell(a.sale())).status, 500) } finally { prisma.$transaction = original }
    assert.equal(await prisma.saleRecord.count({ where: a.scope }), count)
    assert.equal(await prisma.paymentIntent.count({ where: a.scope }), payments)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: a.scope }), jobs)
  })
  await test('legacy sale unchanged; normal manual-confirmed KHQR creates Network pair', async () => {
    const count = await prisma.eshopTrayPrintJob.count({ where: b.scope })
    const legacy = await sell(b.sale(null)); assert.equal(legacy.status, 201)
    assert.equal((await legacy.json()).printing, undefined)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: b.scope }), count)
    assert.equal((await sell(b.sale(undefined, 'KHQR'))).status, 201)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: b.scope }), count + 2)
  })
  await test('missing/unknown/DUAL mode, host/port injection and excluded payment cause zero writes', async () => {
    const before = await prisma.saleRecord.count({ where: a.scope })
    const payments = await prisma.paymentIntent.count({ where: a.scope })
    const jobs = await prisma.eshopTrayPrintJob.count({ where: a.scope })
    for (const intent of [
      { profile: NETWORK_PROFILE, lang: 'zh' },
      { ...printing(), mode: 'DUAL_PRINTER' }, { ...printing(), mode: 'unknown' },
      { ...printing(), mode: null }, { ...printing(), host: '10.1.2.3', port: 9100 },
    ]) assert.equal((await sell(a.sale(intent))).status, 400)
    assert.equal((await sell(a.sale(undefined, 'MEMBER_BALANCE'))).status, 400)
    assert.equal(await prisma.saleRecord.count({ where: a.scope }), before)
    assert.equal(await prisma.paymentIntent.count({ where: a.scope }), payments)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: a.scope }), jobs)
  })
  let networkJob: { id: string; claimAttempt: number; claimToken: string }
  await test('v1 cannot claim or invalidate v2; v2 cannot claim v1', async () => {
    assert.equal((await (await receive(a.agent('receive', undefined, 1))).json()).job, null)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { ...a.scope, status: 'PENDING' } }), 2)
    const bytes = Buffer.from([27, 64, 10])
    const request = parsePrintRequest({ relayVersion: '0.1', requestId: `legacy-${randomUUID()}`, orderNo: 'OLD-ORDER', documentName: 'old',
      target: { transport: 'windows-queue', queueName: '前台' }, commandStream: { encoding: 'base64', byteLength: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'), data: bytes.toString('base64') } })
    const legacy = await enqueueRelayPrintJob(a.scope, request, readRelayTimingConfig())
    const response = await receive(a.agent()); assert.equal(response.status, 200)
    networkJob = (await response.json()).job
    assert.notEqual(networkJob.id, legacy.job.id)
    const row = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: networkJob.id } })
    assert.equal(parseNetworkRequest(row.payload).role, 'FRONT')
    const old = await receive(a.agent('receive', undefined, 1))
    assert.equal((await old.json()).job.id, legacy.job.id)
  })
  await test('cross-store and wrong-protocol execution/result proofs are rejected', async () => {
    const proof = { schemaVersion: 2, claimAttempt: networkJob.claimAttempt, claimToken: networkJob.claimToken }
    const params = { params: Promise.resolve({ jobId: networkJob.id }) }
    assert.equal((await executing(b.agent(`${networkJob.id}/executing`, proof), params)).status, 409)
    assert.equal((await executing(a.agent(`${networkJob.id}/executing`, proof, 1), params)).status, 400)
    assert.equal((await executing(a.agent(`${networkJob.id}/executing`, proof), params)).status, 200)
    const terminal = { ...proof, state: 'SUCCEEDED', resultCode: 'SUBMITTED_TO_NETWORK_SOCKET', effectBoundary: 'CROSSED', physicalCompletionKnown: false }
    assert.equal((await result(b.agent(`${networkJob.id}/result`, terminal), params)).status, 409)
    assert.equal((await result(a.agent(`${networkJob.id}/result`, { ...terminal, physicalCompletionKnown: true }), params)).status, 400)
    assert.equal((await result(a.agent(`${networkJob.id}/result`, terminal), params)).status, 200)
    assert.equal((await result(a.agent(`${networkJob.id}/result`, terminal), params)).status, 200)
    assert.equal((await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: networkJob.id } })).physicalCompletionKnown, false)
  })
  await test('the old network development client is rejected before consuming mode jobs', async () => {
    const f = await queuedFixture()
    const request = f.agent()
    request.headers.set('x-es-tray-version', 'network-0.1.0')
    assert.equal((await receive(request)).status, 426)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { ...f.scope, status: 'PENDING', attemptCount: 0 } }), 2)
  })
  await test('mode is hash-bound and old mode-less stored payloads are never reinterpreted', async () => {
    for (const legacy of [false, true]) {
      const f = await queuedFixture()
      const payload: Record<string, unknown> = { ...parseNetworkRequest(f.front.payload) }
      if (legacy) delete payload.mode
      else payload.mode = 'FRONT_ONLY'
      await prisma.eshopTrayPrintJob.update({ where: { id: f.front.id }, data: {
        payload: payload as Prisma.InputJsonValue,
        ...(legacy ? { requestHash: createHash('sha256').update(JSON.stringify(payload)).digest('hex') } : {}),
      } })
      assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
      const row = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: f.front.id } })
      assert.equal(row.status, 'FAILED'); assert.equal(row.attemptCount, 0)
      assert.equal(row.resultCode, 'STORED_PAYLOAD_INVALID')
      assert.equal(row.effectBoundary, 'NOT_CROSSED')
      assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
      const kitchen = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: f.kitchen!.id } })
      assert.equal(kitchen.status, 'FAILED'); assert.equal(kitchen.attemptCount, 0)
    }
  })
  await test('Shared FRONT precedes KITCHEN at identical timestamps and active claims block later jobs', async () => {
    const f = await queuedFixture()
    assert.equal((await sell(f.sale())).status, 201)
    const sameCreatedAt = new Date(Date.now() - 1000)
    await prisma.eshopTrayPrintJob.updateMany({ where: f.scope, data: { createdAt: sameCreatedAt } })
    // Deliberately put KITCHEN first lexically; createdAt/id alone must not pass.
    const frontId = `zz-front-${randomUUID()}`, kitchenId = `aa-kitchen-${randomUUID()}`
    await prisma.eshopTrayPrintJob.update({ where: { id: f.front.id }, data: { id: frontId, createdAt: sameCreatedAt } })
    await prisma.eshopTrayPrintJob.update({ where: { id: f.kitchen!.id }, data: { id: kitchenId, createdAt: sameCreatedAt } })
    f.front.id = frontId; f.kitchen!.id = kitchenId
    const concurrent = await Promise.all([
      claimNextRelayPrintJob(f.agentScope, f.timing), claimNextRelayPrintJob(f.agentScope, f.timing),
    ])
    assert.equal(concurrent.filter(Boolean).length, 1)
    const first = concurrent.find(job => job !== null); assert.ok(first)
    assert.equal(first.id, f.front.id)
    assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
    await markRelayPrintJobExecuting(f.agentScope, first.id, first, f.timing)
    assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
    await completeRelayPrintJob(f.agentScope, first.id, { ...first, state: 'SUCCEEDED',
      resultCode: 'SUBMITTED_TO_NETWORK_SOCKET', effectBoundary: 'CROSSED', physicalCompletionKnown: false })
    const second = await claimNextRelayPrintJob(f.agentScope, f.timing)
    assert.equal(second?.id, f.kitchen!.id)
    assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
  })
  for (const phase of ['CLAIMED', 'EXECUTING', 'ACKNOWLEDGED'] as const) {
    await test(`a late earlier-dated order cannot interrupt Shared pair after FRONT ${phase}`, async () => {
      const f = await queuedFixture()
      const first = await claimNextRelayPrintJob(f.agentScope, f.timing); assert.ok(first)
      assert.equal(first.id, f.front.id)
      const success = { ...first, state: 'SUCCEEDED' as const, resultCode: 'SUBMITTED_TO_NETWORK_SOCKET',
        effectBoundary: 'CROSSED' as const, physicalCompletionKnown: false as const }
      if (phase !== 'CLAIMED') await markRelayPrintJobExecuting(f.agentScope, first.id, first, f.timing)
      if (phase === 'ACKNOWLEDGED') await completeRelayPrintJob(f.agentScope, first.id, success)

      // This transaction becomes visible after A's claim/execution/ACK while
      // carrying B's older immutable sale time, as a late sale commit can do.
      const snapshot = parseNetworkRequest(f.front.payload).order
      const older = { ...snapshot, orderNo: `LATE-B-${randomUUID()}`,
        createdAt: new Date(Date.parse(snapshot.createdAt) - 60000).toISOString() }
      const inserted = await prisma.$transaction(tx => enqueueCashierNetworkJobs(tx, f.scope, older, 'SHARED_PRINTER'))
      const laterFrontId = inserted.jobs.find(job => job.role === 'FRONT')!.jobId
      const laterFront = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: laterFrontId } })
      assert.ok(laterFront.createdAt < f.front.createdAt)
      if (phase !== 'ACKNOWLEDGED') {
        assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
        if (phase === 'CLAIMED') await markRelayPrintJobExecuting(f.agentScope, first.id, first, f.timing)
        assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
        await completeRelayPrintJob(f.agentScope, first.id, success)
      }

      // Even a delayed KITCHEN retains the started pair's priority over B.
      const now = new Date()
      await prisma.eshopTrayPrintJob.update({ where: { id: f.kitchen!.id },
        data: { nextAttemptAt: new Date(now.getTime() + 60000) } })
      assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing, now), null)
      await prisma.eshopTrayPrintJob.update({ where: { id: f.kitchen!.id }, data: { nextAttemptAt: now } })
      const kitchen = await claimNextRelayPrintJob(f.agentScope, f.timing); assert.ok(kitchen)
      assert.equal(kitchen.id, f.kitchen!.id)
      assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
      await markRelayPrintJobExecuting(f.agentScope, kitchen.id, kitchen, f.timing)
      await completeRelayPrintJob(f.agentScope, kitchen.id, { ...success, ...kitchen })
      assert.equal((await claimNextRelayPrintJob(f.agentScope, f.timing))?.id, laterFrontId)
    })
  }
  await test('KITCHEN cannot depend on a separately valid FRONT with a different immutable snapshot', async () => {
    const f = await queuedFixture()
    const first = await claimNextRelayPrintJob(f.agentScope, f.timing); assert.ok(first)
    await markRelayPrintJobExecuting(f.agentScope, first.id, first, f.timing)
    await completeRelayPrintJob(f.agentScope, first.id, { ...first, state: 'SUCCEEDED',
      resultCode: 'SUBMITTED_TO_NETWORK_SOCKET', effectBoundary: 'CROSSED', physicalCompletionKnown: false })
    const request = parseNetworkRequest(f.kitchen!.payload)
    const changed = { ...request, order: { ...request.order, storeName: 'Different snapshot' } }
    await prisma.eshopTrayPrintJob.update({ where: { id: f.kitchen!.id }, data: {
      payload: changed as unknown as Prisma.InputJsonValue,
      requestHash: createHash('sha256').update(JSON.stringify(changed)).digest('hex'),
    } })
    assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
    const kitchen = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: f.kitchen!.id } })
    assert.equal(kitchen.resultCode, 'NETWORK_FRONT_DEPENDENCY_FAILED')
    assert.equal(kitchen.attemptCount, 0)
  })
  for (const corruption of [
    {
      name: 'wrong order',
      mutate: (request: ReturnType<typeof parseNetworkRequest>) => ({
        ...request, order: { ...request.order, orderNo: `WRONG-${randomUUID()}` },
      }),
    },
    {
      name: 'item outside the FRONT ordered subset',
      mutate: (request: ReturnType<typeof parseNetworkRequest>) => ({
        ...request, order: { ...request.order, items: [{ ...request.order.items[0], name: 'Unrelated item' }] },
      }),
    },
  ] as const) {
    await test(`KITCHEN dependency rejects ${corruption.name}`, async () => {
      const f = await queuedFixture()
      const first = await claimNextRelayPrintJob(f.agentScope, f.timing); assert.ok(first)
      await markRelayPrintJobExecuting(f.agentScope, first.id, first, f.timing)
      await completeRelayPrintJob(f.agentScope, first.id, { ...first, state: 'SUCCEEDED',
        resultCode: 'SUBMITTED_TO_NETWORK_SOCKET', effectBoundary: 'CROSSED', physicalCompletionKnown: false })
      const changed = corruption.mutate(parseNetworkRequest(f.kitchen!.payload))
      await prisma.eshopTrayPrintJob.update({ where: { id: f.kitchen!.id }, data: {
        payload: changed as unknown as Prisma.InputJsonValue,
        requestHash: createHash('sha256').update(JSON.stringify(changed)).digest('hex'),
      } })
      assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
      const kitchen = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: f.kitchen!.id } })
      assert.equal(kitchen.resultCode, 'NETWORK_FRONT_DEPENDENCY_FAILED')
      assert.equal(kitchen.attemptCount, 0)
    })
  }
  await test('KITCHEN dependency cannot cross Store or tenant scope', async () => {
    const source = await queuedFixture()
    const first = await claimNextRelayPrintJob(source.agentScope, source.timing); assert.ok(first)
    await markRelayPrintJobExecuting(source.agentScope, first.id, first, source.timing)
    await completeRelayPrintJob(source.agentScope, first.id, { ...first, state: 'SUCCEEDED',
      resultCode: 'SUBMITTED_TO_NETWORK_SOCKET', effectBoundary: 'CROSSED', physicalCompletionKnown: false })
    const foreign = await fixture()
    const inserted = await prisma.$transaction((tx) => enqueueRelayPrintJob(
      foreign.scope, parseNetworkRequest(source.kitchen!.payload), readRelayTimingConfig(), new Date(), tx,
    ))
    const foreignScope = {
      ...foreign.scope, computerBindingId: foreign.binding.id, schemaVersion: 2 as const,
    }
    assert.equal(await claimNextRelayPrintJob(foreignScope, readRelayTimingConfig()), null)
    const kitchen = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: inserted.job.id } })
    assert.equal(kitchen.resultCode, 'NETWORK_FRONT_DEPENDENCY_FAILED')
    assert.equal(kitchen.attemptCount, 0)
  })
  await test('Shared retry delay and claim recovery cannot be overtaken by KITCHEN or the next order', async () => {
    const f = await queuedFixture()
    const now = new Date()
    await prisma.eshopTrayPrintJob.updateMany({ where: f.scope, data: { createdAt: new Date(now.getTime() - 2000) } })
    assert.equal((await sell(f.sale(printing('FRONT_ONLY')))).status, 201)
    await prisma.eshopTrayPrintJob.update({ where: { id: f.front.id }, data: { nextAttemptAt: new Date(now.getTime() + 60000) } })
    assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing, now), null)
    await prisma.eshopTrayPrintJob.update({ where: { id: f.front.id }, data: { nextAttemptAt: now } })
    const first = await claimNextRelayPrintJob(f.agentScope, f.timing, now); assert.ok(first)
    await prisma.eshopTrayPrintJob.update({ where: { id: first.id }, data: { leaseExpiresAt: new Date(0) } })
    const retried = await claimNextRelayPrintJob(f.agentScope, f.timing, now)
    assert.equal(retried?.id, f.front.id)
    assert.equal(retried?.claimAttempt, first.claimAttempt + 1)
    assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing, now), null)
  })
  await test('a definite FRONT failure fails only its KITCHEN dependency without sending or claiming it', async () => {
    const f = await queuedFixture()
    await prisma.eshopTrayPrintJob.updateMany({ where: f.scope, data: { createdAt: new Date(Date.now() - 2000) } })
    const first = await claimNextRelayPrintJob(f.agentScope, f.timing); assert.ok(first)
    await completeRelayPrintJob(f.agentScope, first.id, { ...first, state: 'FAILED',
      resultCode: 'NETWORK_PREPARATION_FAILED', effectBoundary: 'NOT_CROSSED', physicalCompletionKnown: false })
    assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
    const kitchen = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: f.kitchen!.id } })
    assert.equal(kitchen.status, 'FAILED'); assert.equal(kitchen.attemptCount, 0)
    assert.equal(kitchen.resultCode, 'NETWORK_FRONT_DEPENDENCY_FAILED')
    assert.equal(kitchen.effectBoundary, 'NOT_CROSSED')
    assert.equal((await sell(f.sale(printing('FRONT_ONLY')))).status, 201)
    const next = await claimNextRelayPrintJob(f.agentScope, f.timing)
    assert.ok(next); assert.notEqual(next.id, first.id); assert.notEqual(next.id, kitchen.id)
  })
  await test('an acknowledged unknown FRONT stops KITCHEN and all later network orders durably', async () => {
    const f = await queuedFixture()
    await prisma.eshopTrayPrintJob.updateMany({ where: f.scope, data: { createdAt: new Date(Date.now() - 2000) } })
    const first = await claimNextRelayPrintJob(f.agentScope, f.timing); assert.ok(first)
    await markRelayPrintJobExecuting(f.agentScope, first.id, first, f.timing)
    const terminal = { ...first, state: 'FAILED' as const, resultCode: 'NETWORK_TCP_CLOSED',
      effectBoundary: 'CROSSING_UNKNOWN' as const, physicalCompletionKnown: false as const }
    await completeRelayPrintJob(f.agentScope, first.id, terminal)
    assert.equal((await sell(f.sale(printing('FRONT_ONLY')))).status, 201)
    assert.equal(await claimNextRelayPrintJob(f.agentScope, f.timing), null)
    await completeRelayPrintJob(f.agentScope, first.id, terminal) // Late/replayed ACK never clears the barrier.
    assert.equal(await claimNextRelayPrintJob({ ...f.agentScope }, f.timing), null)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { ...f.scope, status: 'PENDING', attemptCount: 0 } }), 2)
    const otherStore = await queuedFixture('FRONT_ONLY')
    assert.equal((await claimNextRelayPrintJob(otherStore.agentScope, otherStore.timing))?.id, otherStore.front.id)
  })
  await test('CROSSING_UNKNOWN execution timeout is terminal and never reclaimed', async () => {
    const agentScope = { ...a.scope, computerBindingId: a.binding.id, schemaVersion: 2 as const }
    const job = await claimNextRelayPrintJob(agentScope, readRelayTimingConfig()); assert.ok(job)
    await prisma.eshopTrayPrintJob.update({ where: { id: job.id }, data: { status: 'EXECUTING', effectBoundary: 'CROSSING_UNKNOWN', leaseExpiresAt: new Date(0) } })
    assert.equal(await claimNextRelayPrintJob(agentScope, readRelayTimingConfig()), null)
    const recovered = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: job.id } })
    assert.equal(recovered.status, 'FAILED'); assert.equal(recovered.effectBoundary, 'CROSSING_UNKNOWN')
    assert.equal((await sell(a.sale(printing('FRONT_ONLY')))).status, 201)
    assert.equal(await claimNextRelayPrintJob(agentScope, readRelayTimingConfig()), null)
  })
  await test('cashier routes configured Browser ORIGINAL to Cloud and Desktop live-sale ORIGINAL to LOCAL FIRST', async () => {
    const source = readFileSync('app/cashier/page.tsx', 'utf8')
    assert.match(source, /const browserCashier = window\.location\.pathname === '\/cashier'/)
    assert.match(source, /!window\.eshopDesktopRuntime\?\.isDesktop/)
    assert.match(source, /const browserNetworkRequested = browserCashier/)
    assert.match(source, /browserNetworkParams\.has\('networkMode'\)/)
    assert.match(source, /browserNetworkParams\.get\('networkPrint'\) === 'v01'/)
    assert.match(source, /const networkResponse = body\.printing\?\.profile === 'network-v2'/)
    assert.match(source, /const receipt = isDesktopPos && !networkResponse/)
    assert.match(source, /\{!saleResult\.networkPrintStatus && <div[^>]*>[\s\S]*?: d\.receiptNotAuto\}\s*<\/div>\}/)
    assert.match(source, /browserNetworkParams\.get\('networkMode'\)/)
    assert.match(source, /browserNetworkMode !== 'FRONT_ONLY' && browserNetworkMode !== 'SHARED_PRINTER'/)
    assert.match(source, /mode: networkMode/)
    assert.match(source, /parseConfirmedCashierNetworkRoles\(body\.printing, responseNetworkMode\)/)
    assert.doesNotMatch(source, /api\/computer-client\/network-mode\?storeCode=/)
    assert.match(source, /saleResult\.networkPrintRoles\?\.join/)
    assert.doesNotMatch(source, /<div style=\{s\.modalSub\}>FRONT \/ KITCHEN —/)
  })
}
run().then(() => console.log(`Network V0.1 database integration PASS (${cases})`)).catch(error => {
  console.error(error); process.exitCode = 1
}).finally(async () => {
  // Delete only unique fixtures created above. Never reset/drop/truncate shared test data.
  for (const tenantId of tenants) {
    await prisma.eshopTrayPrintJob.deleteMany({ where: { tenantId } })
    await prisma.paymentIntent.deleteMany({ where: { tenantId } })
    await prisma.saleRecord.deleteMany({ where: { tenantId } })
    await prisma.computerBinding.deleteMany({ where: { tenantId } })
    await prisma.userStoreRole.deleteMany({ where: { tenantId } })
    await prisma.product.deleteMany({ where: { tenantId } })
    await prisma.user.deleteMany({ where: { tenantId } })
    await prisma.store.deleteMany({ where: { tenantId } })
    await prisma.tenant.delete({ where: { id: tenantId } })
  }
  await prisma.$disconnect()
})
