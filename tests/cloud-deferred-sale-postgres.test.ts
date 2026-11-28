import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { test } from 'node:test'

// Fail before importing any application database client. Never accept a
// remotely supplied URL or dotenv production credential for this fixture.
const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid/invalid')
if (process.env.CLOUD_DEFER_LOCAL_TEST !== '1' || url.hostname !== '127.0.0.1' ||
  url.pathname !== '/cross_device_defer_test' || url.port !== '55479' || url.search) throw new Error('DISPOSABLE_LOOPBACK_DATABASE_REQUIRED')

test('cloud DEFER real PostgreSQL settlement, concurrency, isolation and original print', async t => {
  const { prisma } = await import('../lib/prisma')
  const { settleCloudDeferredSale: settle, confirmCloudDeferredSale: confirm,
    cancelCloudDeferredSale: cancel, readCloudDeferredSale: read, recoverCloudDeferredFront: recover } = await import('../lib/cloud-deferred-sale')
  const { canonicalV3OriginalPrintJobId } = await import('../lib/v3-print-operator-status')
  t.after(async () => prisma.$disconnect())
  const tenant = await prisma.tenant.create({ data: { name: 'DEFER isolated fixture' } })
  const store = await prisma.store.create({ data: { tenantId: tenant.id, code: randomUUID(), name: 'DEFER test' } })
  const peer = await prisma.store.create({ data: { tenantId: tenant.id, code: randomUUID(), name: 'Other store' } })
  const owner = await prisma.user.create({ data: { tenantId: tenant.id, role: 'OWNER', username: randomUUID(), displayName: 'Owner' } })
  const staff = await prisma.user.create({ data: { tenantId: tenant.id, role: 'STAFF', username: randomUUID(), displayName: 'Staff' } })
  await prisma.userStoreRole.createMany({ data: [
    { tenantId: tenant.id, storeId: store.id, userId: owner.id, role: 'OWNER' },
    { tenantId: tenant.id, storeId: peer.id, userId: owner.id, role: 'OWNER' },
    { tenantId: tenant.id, storeId: store.id, userId: staff.id, role: 'STAFF' },
  ] })
  const actor = { tenantId: tenant.id, storeId: store.id, userId: owner.id, role: 'OWNER' as const }
  await prisma.v3PrintControlPlane.create({ data: { tenantId: tenant.id, storeId: store.id, mode: 'V3_ACTIVE' } })
  const config = await prisma.merchantPaymentConfig.create({ data: {
    tenantId: tenant.id, storeId: store.id, khqrImageUrl: 'data:image/png;base64,fixture',
  } })
  const make = async (overrides: object = {}) => {
    const orderNo = `S-TEST-${randomUUID()}`
    return prisma.saleRecord.create({ data: { tenantId: tenant.id, storeId: store.id, operatorUserId: owner.id,
      orderNo, recordNo: orderNo, saleType: 'SALE', status: 'PENDING_PAYMENT', barcode: 'case',
      productNameSnapshot: 'NESCAFE case', unitPrice: 15, quantity: 30, lineAmount: 15,
      sellingQuantity: 1, sellingConversionFactor: 30, sellingUnitType: 'AUX', sellingUnitNameSnapshot: 'case',
      ...overrides } })
  }
  const rejects = async (action: Promise<unknown>, code: string) => assert.rejects(action, (e: unknown) =>
    e instanceof Error && 'code' in e && e.code === code)
  let cashOrder: Awaited<ReturnType<typeof make>>
  await t.test('eight concurrent phone/desktop-equivalent callers yield one PI, sale transition and FRONT', async () => {
    cashOrder = await make()
    const calls = await Promise.all(Array.from({ length: 8 }, () => settle(prisma, actor, cashOrder.orderNo!, 'CASH')))
    assert.equal(new Set(calls.map(x => x.paymentIntentId)).size, 1)
    assert.equal(calls.filter(x => !x.replayed).length, 1)
    assert.ok(calls.every(x => x.status === 'PAID'))
    assert.equal(await prisma.paymentIntent.count({ where: { orderNo: cashOrder.orderNo! } }), 1)
    assert.equal(await prisma.saleRecord.count({ where: { orderNo: cashOrder.orderNo } }), 1)
    const jobs = await prisma.eshopTrayPrintJob.findMany({ where: { storeId: store.id } })
    assert.equal(jobs.length, 1)
    assert.equal(jobs[0].idempotencyKey, canonicalV3OriginalPrintJobId(cashOrder.orderNo!, 'FRONT'))
    assert.equal(jobs[0].schemaVersion, 3)
    const payload = jobs[0].payload as any
    assert.equal(payload.networkRequest.mode, 'FRONT_ONLY')
    assert.equal(payload.role, 'FRONT')
    assert.deepEqual(payload.networkRequest.order.items[0], { name: 'NESCAFE case', spec: 'case', qty: 1, price: 15, lineAmount: 15 })
    assert.equal((await read(prisma, actor, cashOrder.orderNo!)).state, 'PAID')
  })
  await t.test('different method cannot replace an existing intent', async () => {
    await rejects(settle(prisma, actor, cashOrder.orderNo!, 'KHQR'), 'PAYMENT_METHOD_CONFLICT')
    await rejects(cancel(prisma, actor, cashOrder.orderNo!), 'ALREADY_PAID')
  })
  await t.test('KHQR pending is resumable with same static image; confirm and replay create one FRONT', async () => {
    const order = await make()
    const first = await settle(prisma, actor, order.orderNo!, 'KHQR')
    assert.equal(first.status, 'PENDING')
    assert.equal(first.print.state, 'NOT_PAID')
    const resumed = await settle(prisma, actor, order.orderNo!, 'KHQR')
    assert.equal(resumed.paymentIntentId, first.paymentIntentId)
    assert.equal(resumed.khqrImageUrl, config.khqrImageUrl)
    const completed = await Promise.all(Array.from({ length: 4 }, () => confirm(prisma, actor, order.orderNo!, first.paymentIntentId)))
    assert.equal(completed.filter(x => !x.replayed).length, 1)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { idempotencyKey: canonicalV3OriginalPrintJobId(order.orderNo!, 'FRONT') } }), 1)
  })
  await t.test('checkout versus cancel has exactly one consistent winner', async () => {
    const order = await make()
    await Promise.allSettled([settle(prisma, actor, order.orderNo!, 'CASH'), cancel(prisma, actor, order.orderNo!)])
    const result = await read(prisma, actor, order.orderNo!)
    assert.ok(['PAID', 'CANCELLED'].includes(result.state))
    const payment = await prisma.paymentIntent.findUnique({ where: { orderNo: order.orderNo! } })
    assert.equal(payment?.status ?? 'CANCELLED', result.state)
  })
  await t.test('CASH versus KHQR and KHQR confirm versus cancel are serialized', async () => {
    const order = await make()
    await Promise.allSettled([settle(prisma, actor, order.orderNo!, 'CASH'), settle(prisma, actor, order.orderNo!, 'KHQR')])
    assert.equal(await prisma.paymentIntent.count({ where: { orderNo: order.orderNo! } }), 1)
    const second = await make()
    const pending = await settle(prisma, actor, second.orderNo!, 'KHQR')
    await Promise.allSettled([confirm(prisma, actor, second.orderNo!, pending.paymentIntentId), cancel(prisma, actor, second.orderNo!)])
    const state = await read(prisma, actor, second.orderNo!)
    assert.ok(['PAID', 'CANCELLED'].includes(state.state))
    const payment = await prisma.paymentIntent.findUniqueOrThrow({ where: { id: pending.paymentIntentId } })
    assert.equal(payment.status, state.state)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { idempotencyKey: canonicalV3OriginalPrintJobId(second.orderNo!, 'FRONT') } }), state.state === 'PAID' ? 1 : 0)
  })
  await t.test('STAFF cannot see/settle another creator; cross-store and cross-tenant denied', async () => {
    const order = await make()
    await rejects(settle(prisma, { ...actor, userId: staff.id, role: 'STAFF' }, order.orderNo!, 'CASH'), 'NOT_FOUND')
    await rejects(settle(prisma, { ...actor, storeId: peer.id }, order.orderNo!, 'CASH'), 'NOT_FOUND')
    await rejects(settle(prisma, { ...actor, tenantId: randomUUID() }, order.orderNo!, 'CASH'), 'NOT_FOUND')
    const own = await make({ operatorUserId: staff.id })
    assert.equal((await settle(prisma, { ...actor, userId: staff.id, role: 'STAFF' }, own.orderNo!, 'CASH')).status, 'PAID')
  })
  await t.test('offline, refund, H5 and mixed-state orders fail closed', async () => {
    for (const fields of [{ offlineOrderId: randomUUID() }, { source: 'CASHIER_OFFLINE' }, { saleType: 'REFUND' }]) {
      const row = await make(fields)
      await rejects(settle(prisma, actor, row.orderNo!, 'CASH'), 'NOT_CLOUD_DEFERRED')
    }
    const h5 = await make()
    await prisma.customerOrder.create({ data: { tenantId: tenant.id, storeId: store.id, storeCode: store.code,
      orderNo: h5.orderNo!, itemsJson: '[]', totalAmount: 15 } })
    await rejects(settle(prisma, actor, h5.orderNo!, 'CASH'), 'NOT_CLOUD_DEFERRED')
    const table = await prisma.diningTable.create({ data: { tenantId: tenant.id, storeId: store.id, name: randomUUID() } })
    const meal = await prisma.diningMeal.create({ data: { tenantId: tenant.id, storeId: store.id, tableId: table.id,
      guestCount: 1, openedByUserId: owner.id, openRequestKey: randomUUID(), openRequestDigest: '0'.repeat(64) } })
    const batch = await prisma.diningBatch.create({ data: { tenantId: tenant.id, storeId: store.id, mealId: meal.id,
      seq: 1, kind: 'ORDER', requestKey: randomUUID(), requestDigest: '0'.repeat(64), operatorUserId: owner.id } })
    const dining = await make({ diningBatchId: batch.id })
    await rejects(settle(prisma, actor, dining.orderNo!, 'CASH'), 'NOT_CLOUD_DEFERRED')
    const order = await make()
    await prisma.saleRecord.create({ data: { ...order, id: undefined, recordNo: randomUUID(), status: 'COMPLETED' } })
    await rejects(settle(prisma, actor, order.orderNo!, 'CASH'), 'DEFER_ORIGIN_UNPROVEN')
  })
  await t.test('print insertion failure rolls back PI, ledger transition and audit together', async () => {
    const order = await make()
    const broken = { $transaction: <T,>(fn: (tx: any) => Promise<T>) => prisma.$transaction(tx => fn(new Proxy(tx, {
      get(target, key) { if (key === 'eshopTrayPrintJob') return new Proxy(target.eshopTrayPrintJob, {
        get(model, method) { if (method === 'create') return async () => { throw new Error('INJECTED_PRINT_FAILURE') }; return Reflect.get(model, method) },
      }); return Reflect.get(target, key) },
    }))) }
    await assert.rejects(settle(broken, actor, order.orderNo!, 'CASH'), /INJECTED_PRINT_FAILURE/)
    assert.equal(await prisma.paymentIntent.count({ where: { orderNo: order.orderNo! } }), 0)
    assert.equal((await prisma.saleRecord.findUniqueOrThrow({ where: { id: order.id } })).status, 'PENDING_PAYMENT')
    assert.equal(await prisma.operationLog.count({ where: { targetId: order.orderNo } }), 0)
  })
  await t.test('lost successful response reconciles by GET; a paid replay never creates absent historical print', async () => {
    const order = await make()
    await prisma.v3PrintControlPlane.update({ where: { storeId: store.id }, data: { mode: 'V2_ACTIVE' } })
    const paid = await settle(prisma, actor, order.orderNo!, 'CASH')
    assert.equal(paid.print.reason, 'V3_NOT_ACTIVE')
    await prisma.v3PrintControlPlane.update({ where: { storeId: store.id }, data: { mode: 'V3_ACTIVE' } })
    const reconciled = await read(prisma, actor, order.orderNo!)
    assert.equal(reconciled.state, 'PAID')
    const replay = await settle(prisma, actor, order.orderNo!, 'CASH')
    assert.equal(replay.print.reason, 'HISTORICAL_PRINT_EVIDENCE_REQUIRED')
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { idempotencyKey: canonicalV3OriginalPrintJobId(order.orderNo!, 'FRONT') } }), 0)
    await rejects(recover(prisma, actor, order.orderNo!), 'FIRST_PRINT_EVIDENCE_REQUIRED')
  })
  await t.test('historical recovery requires known NOT_CROSSED and sealed original bytes, deduped across callers', async () => {
    const order = await make()
    const paid = await settle(prisma, actor, order.orderNo!, 'CASH')
    assert.equal(paid.print.state, 'QUEUED')
    await rejects(recover(prisma, actor, order.orderNo!), 'FIRST_PRINT_EVIDENCE_REQUIRED')
    const original = await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: paid.print.jobId! } })
    const bytes = Buffer.from([27, 64, 10])
    const payload = { schemaVersion: 3, printJobId: original.idempotencyKey, source: 'CLOUD_H5', role: 'FRONT',
      payloadKind: 'RAW_BYTES', orderNo: order.orderNo!, rendererVersion: 'fixture-only', payloadBase64: bytes.toString('base64'),
      byteLength: bytes.length, payloadHash: createHash('sha256').update(bytes).digest('hex') }
    await prisma.eshopTrayPrintJob.update({ where: { id: original.id }, data: { status: 'FAILED', completedAt: new Date(),
      resultStatus: 'CROSSING_UNKNOWN', resultCode: 'V3:fixture:1:1:CROSSING_UNKNOWN', effectBoundary: 'CROSSING_UNKNOWN' } })
    await rejects(recover(prisma, actor, order.orderNo!), 'FIRST_PRINT_EVIDENCE_REQUIRED')
    await prisma.eshopTrayPrintJob.update({ where: { id: original.id }, data: {
      resultStatus: 'FAILED_NOT_CROSSED', resultCode: 'V3:fixture:1:1:FAILED_NOT_CROSSED', effectBoundary: 'NOT_CROSSED' } })
    assert.equal((await read(prisma, actor, order.orderNo!)).print.reason, 'SEALED_PRINT_BYTES_REQUIRED')
    await rejects(recover(prisma, actor, order.orderNo!), 'SEALED_PRINT_BYTES_REQUIRED')
    await prisma.eshopTrayPrintJob.update({ where: { id: original.id }, data: { payload,
      requestHash: createHash('sha256').update(JSON.stringify(payload)).digest('hex'),
      resultStatus: 'FAILED_NOT_CROSSED', resultCode: 'V3:fixture:1:1:FAILED_NOT_CROSSED', effectBoundary: 'NOT_CROSSED' } })
    await prisma.eshopTrayPrintJob.update({ where: { id: original.id }, data: { requestHash: '0'.repeat(64) } })
    await rejects(recover(prisma, actor, order.orderNo!), 'SEALED_PRINT_BYTES_REQUIRED')
    await prisma.eshopTrayPrintJob.update({ where: { id: original.id }, data: {
      requestHash: createHash('sha256').update(JSON.stringify(payload)).digest('hex') } })
    const results = await Promise.all(Array.from({ length: 4 }, () => recover(prisma, actor, order.orderNo!)))
    assert.equal(results.filter(r => r.created).length, 1)
    assert.equal(new Set(results.map(r => r.jobId)).size, 1)
    assert.equal(await prisma.operationLog.count({ where: { targetId: order.orderNo!, actionType: 'V3_PRINT_MANUAL_REPRINT_REQUESTED' } }), 1)
    assert.equal((await prisma.eshopTrayPrintJob.findUniqueOrThrow({ where: { id: original.id } })).effectBoundary, 'NOT_CROSSED')
  })
  await t.test('legacy KHQR confirmation retains DEFER proof and does not queue an expired original', async () => {
    const order = await make()
    const intent = await prisma.paymentIntent.create({ data: { tenantId: tenant.id, storeId: store.id,
      operatorUserId: owner.id, orderNo: order.orderNo!, amount: 15, paymentMethod: 'KHQR', status: 'PENDING',
      createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } })
    const result = await confirm(prisma, actor, order.orderNo!, intent.id)
    assert.equal(result.print.reason, 'PRINT_ORIGIN_EXPIRED')
    assert.equal((await read(prisma, actor, order.orderNo!)).state, 'PAID')
    assert.equal((await confirm(prisma, actor, order.orderNo!, intent.id)).replayed, true)
    assert.equal(await prisma.eshopTrayPrintJob.count({ where: { idempotencyKey: canonicalV3OriginalPrintJobId(order.orderNo!, 'FRONT') } }), 0)
  })
})
