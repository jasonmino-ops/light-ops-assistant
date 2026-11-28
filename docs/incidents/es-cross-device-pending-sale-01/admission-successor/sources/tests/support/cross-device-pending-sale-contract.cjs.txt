'use strict'

const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function load(root, path, dependencies) {
  const filename = join(root, path)
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exported = {}
  vm.compileFunction(outputText, ['exports', 'require'], { filename })(exported, specifier => {
    assert.ok(Object.hasOwn(dependencies, specifier), `unexpected dependency: ${specifier}`)
    return dependencies[specifier]
  })
  return exported
}

async function assertCloudDeferredAdapterContract(root) {
  class DeferredSaleError extends Error { constructor(code, status = 409) { super(code); this.code = code; this.status = status } }
  class V3ReprintError extends Error {}
  const actor = { tenantId: 'tenant', storeId: 'store', userId: 'creator', role: 'STAFF' }
  async function run({ action = 'checkout', method = 'POST', body, context = actor, desktop = null,
    storeCode = '', origin = 'http://localhost', fail, replayed = false, fixed, query = '' } = {}) {
    const calls = [], queued = [], wakes = []
    let resolved = false
    const prisma = {
      store: { async findUnique({ where }) { assert.equal(where.code, 'signed'); return { id: actor.storeId, tenantId: actor.tenantId, status: 'ACTIVE' } } },
      async $transaction(fn) { calls.push('validation-transaction'); return fn({}) },
      saleRecord: { async groupBy(options) { calls.push(options); return [] } },
    }
    const invoke = name => async (db, identity, orderNo, ...args) => {
      assert.equal(db, prisma); assert.deepEqual(identity, actor); assert.equal(orderNo, 'original-order')
      calls.push({ name, args })
      if (fail) throw fail
      resolved = true
      return { orderNo, paymentIntentId: 'original-intent', status: action === 'cancel' ? 'CANCELLED' : 'PAID', replayed, pendingTransition: !replayed && action !== 'recover' }
    }
    const service = { DeferredSaleError, async validateDeferredActor(_tx, identity) { assert.deepEqual(identity, actor) },
      readCloudDeferredSale: invoke('read'), settleCloudDeferredSale: invoke('checkout'),
      confirmCloudDeferredSale: invoke('confirm'), cancelCloudDeferredSale: invoke('cancel'), recoverCloudDeferredFront: invoke('recover') }
    const adapter = load(root, 'lib/cloud-deferred-http.ts', {
      'next/server': { after(fn) { assert.ok(resolved, 'wake is scheduled only after the service resolves'); queued.push(fn) },
        NextResponse: { json(body, init) { return { body, status: init?.status ?? 200, headers: init?.headers } } } },
      './prisma': { prisma }, './context': { async getContext() { return context } },
      './desktop-pos-auth': { async authorizeDesktopPosRequest(_req, scope, options) {
        assert.deepEqual(options, { allowStoreCodeFallback: false }); assert.equal(scope.storeId, actor.storeId); return desktop
      } },
      './cashier-realtime-notify': { notifyCashierGateway(payload) { wakes.push(payload); return { then() { throw new Error('wake must not be awaited') } } } },
      './cloud-deferred-sale': service, './v3-print-reprint': { V3ReprintError },
    })
    const headers = new Map([['origin', origin], ['host', 'localhost']])
    const req = { method, nextUrl: new URL(`http://localhost/api/cloud-deferred-sales?${query}${storeCode ? '&storeCode=' + storeCode : ''}`),
      headers: { get(key) { return headers.get(key) ?? null } },
      async text() { return body === undefined ? JSON.stringify({ action, orderNo: 'original-order', paymentMethod: 'CASH', displayedCurrency: 'USD', paymentId: 'original-intent', lang: 'km', confirmation: 'OPERATOR_CONFIRMED' }) : body } }
    const originalError = console.error
    console.error = () => {}
    let response
    try { response = await adapter.cloudDeferredRequest(req, fixed) } finally { console.error = originalError }
    assert.equal(wakes.length, 0, 'gateway calls stay outside the business response')
    queued.forEach(fn => fn())
    return { response, calls, wakes, adapter, req }
  }
  for (const action of ['checkout', 'confirm', 'cancel', 'recover']) {
    const result = await run({ action })
    assert.equal(result.response.status, 200)
    assert.equal(result.calls[0].name, action)
    assert.deepEqual(result.wakes, action === 'recover' ? [] : [{ tenantId: actor.tenantId, storeId: actor.storeId, type: 'pending_orders_changed' }])
    assert.equal(Object.hasOwn(result.response.body, 'pendingTransition'), false)
    assert.equal(result.response.headers['Cache-Control'], 'private, no-store')
  }
  assert.deepEqual((await run({ action: 'checkout' })).calls[0].args, ['CASH', 'km', 'USD', false])
  assert.deepEqual((await run({ action: 'confirm' })).calls[0].args, ['original-intent', 'km'])
  for (const options of [{ context: null }, { storeCode: 'signed', desktop: null }, { origin: 'https://evil.example' },
    { body: 'null' }, { body: '{' }, { body: '[]' }, { body: '{}' },
    { action: 'recover', body: JSON.stringify({ action: 'recover', orderNo: 'original-order' }) }]) {
    const result = await run(options)
    assert.ok(result.response.status >= 400)
    assert.equal(result.calls.length, 0)
    assert.equal(result.wakes.length, 0)
  }
  const rollback = await run({ fail: new Error('transaction rollback or unknown outcome') })
  assert.deepEqual(rollback.response.body, { error: 'OUTCOME_UNKNOWN', reconcileRequired: true })
  assert.equal(rollback.response.status, 500); assert.equal(rollback.wakes.length, 0)
  const denied = await run({ fail: new DeferredSaleError('NOT_FOUND', 404) })
  assert.equal(denied.response.status, 404); assert.equal(denied.wakes.length, 0)
  const get = await run({ method: 'GET', query: 'page=999999' })
  const grouped = get.calls[1]
  assert.equal(grouped.take, 21); assert.equal(grouped.skip, 199980)
  assert.deepEqual(grouped.where, { tenantId: actor.tenantId, storeId: actor.storeId, saleType: 'SALE', status: 'PENDING_PAYMENT',
    orderNo: { not: null }, diningBatchId: null, offlineOrderId: null, source: null, operatorUserId: actor.userId })
  assert.equal(get.wakes.length, 0)

  const created = await run({ fixed: { action: 'checkout', orderNo: 'original-order' } })
  assert.equal(created.response.status, 201)
  const conflict = await run({ replayed: true, fixed: { action: 'checkout', orderNo: 'original-order' } })
  assert.equal(conflict.response.status, 409)
  assert.equal(conflict.response.body.paymentIntentId, 'original-intent')
  assert.equal(conflict.wakes.length, 0)

  for (const action of ['checkout', 'confirm', 'cancel']) {
    const path = action === 'checkout' ? 'app/api/orders/[orderNo]/checkout/route.ts' : `app/api/payments/[paymentId]/${action}/route.ts`
    const dispatched = []
    const deps = { 'next/server': { NextResponse: { json(body, init) { return { body, status: init?.status ?? 200 } } } },
      '@/lib/cloud-deferred-http': { async cloudDeferredRequest(req, fixed) { dispatched.push(fixed); return { status: 200 } } } }
    if (action !== 'checkout') Object.assign(deps, {
      '@/lib/context': { async getContext() { return actor } }, '@/lib/order-settlement-lock': {}, '@/lib/cashier-realtime-notify': {},
      '@/lib/prisma': { prisma: { paymentIntent: { async findFirst() { return { id: 'original-intent', tenantId: actor.tenantId, storeId: 'wrong-store', orderNo: 'original-order' } } },
        saleRecord: { async findMany({ where }) { assert.deepEqual(where, { tenantId: actor.tenantId, orderNo: 'original-order' }); return [{ status: 'PENDING_PAYMENT', source: null, offlineOrderId: null, diningBatchId: null }] } },
        operationLog: { async findFirst() { return null } } } },
    })
    const route = load(root, path, deps)
    await route.POST({}, { params: Promise.resolve({ orderNo: 'original-order', paymentId: 'original-intent' }) })
    assert.deepEqual(dispatched, [{ action, orderNo: 'original-order', ...(action === 'checkout' ? {} : { paymentId: 'original-intent' }) }])
  }
  for (const action of ['confirm', 'cancel']) for (const statuses of [['PENDING_PAYMENT', 'COMPLETED'], ['PENDING_PAYMENT', 'MIXED_SOURCE'], ['COMPLETED', 'MIXED_SOURCE'], ['MIXED_SOURCE', 'COMPLETED'], ['PROVED_EXCLUDED'], ['CANCELLED'], ['PENDING_PAYMENT']]) {
    const dispatched = []
    const route = load(root, `app/api/payments/[paymentId]/${action}/route.ts`, {
      'next/server': { NextResponse: { json(body, init) { return { body, status: init?.status ?? 200 } } } },
      '@/lib/context': { async getContext() { return actor } }, '@/lib/order-settlement-lock': {}, '@/lib/cashier-realtime-notify': {},
      '@/lib/prisma': { prisma: {
        paymentIntent: { async findFirst() { return { id: 'original-intent', tenantId: actor.tenantId, storeId: 'wrong-store', orderNo: 'original-order' } } },
        saleRecord: { async findMany({ where }) { assert.deepEqual(where, { tenantId: actor.tenantId, orderNo: 'original-order' });
          return statuses.map(status => ({ status: ['MIXED_SOURCE', 'PROVED_EXCLUDED'].includes(status) ? 'COMPLETED' : status, source: ['MIXED_SOURCE', 'PROVED_EXCLUDED'].includes(status) ? 'CASHIER_OFFLINE' : null, diningBatchId: null, offlineOrderId: null })) } },
        operationLog: { async findFirst() { return statuses.includes('PROVED_EXCLUDED') ? { id: 'defer-proof' } : null } },
        $transaction() { assert.fail('ordinary mixed/cancelled/other-creator/wrong-PI-store routes must not mutate through the legacy branch') },
      } },
      '@/lib/cloud-deferred-http': { async cloudDeferredRequest(_req, fixed) { dispatched.push(fixed); return { status: 409 } } },
    })
    const response = await route.POST({}, { params: Promise.resolve({ paymentId: 'original-intent' }) })
    assert.equal(response.status, 409)
    assert.deepEqual(dispatched, [{ action, orderNo: 'original-order', paymentId: 'original-intent' }])
  }
  for (const variant of ['mixed', 'other-creator', 'wrong-store', 'proof-excluded']) {
    let reads = 0, legacy = 0, delegated = 0
    const rows = variant === 'proof-excluded'
      ? [{ id: 'excluded', status: 'PENDING_PAYMENT', storeId: actor.storeId, source: 'CASHIER_OFFLINE', offlineOrderId: 'offline', diningBatchId: null }]
      : [{ id: 'ordinary', status: 'PENDING_PAYMENT', storeId: actor.storeId, source: null, offlineOrderId: null, diningBatchId: null },
         { id: 'excluded', status: 'PENDING_PAYMENT', storeId: variant === 'wrong-store' ? 'wrong-store' : actor.storeId, source: 'CASHIER_OFFLINE', offlineOrderId: 'offline', diningBatchId: null }]
    const route = load(root, 'app/api/orders/[orderNo]/cancel/route.ts', {
      'next/server': { NextResponse: { json(body, init) { return { body, status: init?.status ?? 200 } } } },
      '@/lib/context': { async getContext() { return actor } }, '@/lib/order-settlement-lock': {}, '@/lib/cashier-realtime-notify': {},
      '@/lib/prisma': { prisma: {
        saleRecord: { async findMany() { reads++; return rows } },
        operationLog: { async findFirst() { return variant === 'proof-excluded' ? { id: 'proof' } : null } },
        async $transaction() { legacy++; assert.fail('ordinary/proved mixed cancellation must not mutate through legacy') },
      } },
      '@/lib/cloud-deferred-http': { async cloudDeferredRequest(_req, fixed) {
        delegated++; assert.deepEqual(fixed, { action: 'cancel', orderNo: 'original-order' }); return { status: 409 }
      } },
    })
    assert.equal((await route.POST({}, { params: Promise.resolve({ orderNo: 'original-order' }) })).status, 409)
    assert.equal(reads, 2); assert.equal(legacy, 0); assert.equal(delegated, 1)
  }
  // Retain the historical invariant: a replay/no transition emits no wake.
  // The sealed product currently fails this assertion; do not weaken it to green.
  for (const action of ['confirm', 'cancel']) assert.equal((await run({ action, replayed: true })).wakes.length, 0, `${action}: replay must not wake pending orders`)
}

module.exports = { assertCloudDeferredAdapterContract, load }

async function assertCloudDeferredServiceExclusions(root) {
  const orderLock = load(root, 'lib/order-settlement-lock.ts', {})
  const forbidden = () => assert.fail('excluded order must not reach a monetary, inventory or print effect')
  const service = load(root, 'lib/cloud-deferred-sale.ts', {
    '@prisma/client': require('' + join(root, 'node_modules/@prisma/client')),
    './order-settlement-lock': orderLock,
    './khqr': { generateKhqrPayload: forbidden }, './currency': { isKhqrSupportedCurrency: () => true },
    './native-inventory/order-currency': { recordInventoryOrderCurrency: forbidden, inventoryDisplayedCurrency: forbidden },
    './es-tray-relay/cashier-network-producer': { enqueueCashierNetworkJobs: forbidden },
    './v3-print-operator-status': { canonicalV3OriginalPrintJobId: forbidden },
    './v3-print-execution-start': { isPrintOriginAfterStart: forbidden, readPrintExecutionStart: forbidden },
    'node:crypto': require('node:crypto'), './v3-print-job-adapter': { parseV3PrintIntent: forbidden },
    './v3-print-reprint': { enqueueV3ManualReprintWithDb: forbidden }, './v3-print-identity': { V3_PRINT_INTENT_TTL_MS: 900000 },
  })
  const actor = { tenantId: 'tenant', storeId: 'store', userId: 'creator', role: 'STAFF' }
  for (const scenario of [
    { row: { diningBatchId: 'dining-batch' }, code: 'DINING_CHECKOUT_REQUIRED' },
    { row: { offlineOrderId: 'offline' }, code: 'NOT_CLOUD_DEFERRED' },
    { row: { source: 'CUSTOMER_ORDER' }, code: 'NOT_CLOUD_DEFERRED' },
    { row: { saleType: 'REFUND' }, code: 'NOT_CLOUD_DEFERRED' },
    { row: { operatorUserId: 'another-creator' }, code: 'NOT_FOUND' },
    { row: { storeId: 'other-store' }, code: 'NOT_FOUND' },
    { row: {}, paymentMismatch: true, code: 'ORDER_SCOPE_MISMATCH' },
    { row: {}, mixed: true, code: 'DEFER_ORIGIN_UNPROVEN' },
    { row: {}, mixedSource: true, code: 'NOT_CLOUD_DEFERRED' },
    { row: { status: 'CANCELLED' }, noOrigin: true, code: 'DEFER_ORIGIN_UNPROVEN' },
    { member: null, code: 'NOT_FOUND' },
    { customer: { id: 'h5-order' }, code: 'NOT_CLOUD_DEFERRED' },
  ]) {
    const calls = []
    const tx = {
      async $queryRaw(strings, key) {
        assert.match(strings.join(''), /pg_advisory_xact_lock\(hashtextextended/)
        assert.equal(key, JSON.stringify(['pos-order-settlement', actor.tenantId, 'original-order'])); calls.push('lock')
      },
      store: { async findFirst({ where }) {
        assert.deepEqual(where, { id: actor.storeId, tenantId: actor.tenantId, status: 'ACTIVE', tenant: { status: 'ACTIVE' } })
        calls.push('store'); return { code: 'store-code', name: 'Store', currencyCode: 'USD' }
      } },
      userStoreRole: { async findFirst({ where }) {
        assert.deepEqual(where, { tenantId: actor.tenantId, storeId: actor.storeId, userId: actor.userId, status: 'ACTIVE', user: { tenantId: actor.tenantId, status: 'ACTIVE' } })
        calls.push('membership'); return scenario.member === null ? null : { role: 'STAFF' }
      } },
      saleRecord: { async findMany({ where }) {
        assert.deepEqual(where, { tenantId: actor.tenantId, orderNo: 'original-order' }); calls.push('rows')
        const { Prisma } = require(join(root, 'node_modules/@prisma/client'))
        const rows = [{ id: 'sale', storeId: actor.storeId, operatorUserId: actor.userId, saleType: 'SALE', status: 'PENDING_PAYMENT',
          source: null, diningBatchId: null, offlineOrderId: null, remark: null, lineAmount: new Prisma.Decimal(2), ...scenario.row }]
        return scenario.mixed || scenario.mixedSource ? [...rows, { ...rows[0], id: 'sale2', status: 'COMPLETED', ...(scenario.mixedSource ? { source: 'CASHIER_OFFLINE' } : {}) }] : rows
      }, updateMany: forbidden, create: forbidden },
      customerOrder: { async findFirst() { calls.push('customer'); return scenario.customer ?? null } },
      paymentIntent: { async findUnique() { if (scenario.paymentMismatch) return { tenantId: actor.tenantId, storeId: 'wrong-store' }; if (scenario.mixed || scenario.noOrigin) return null; return forbidden() }, create: forbidden, update: forbidden },
      cashierSaleIdempotency: { async findFirst() { assert.ok(scenario.mixed || scenario.noOrigin); return null } },
      operationLog: { async findFirst() { assert.ok(scenario.mixed || scenario.noOrigin); return null }, create: forbidden }, eshopTrayPrintJob: { create: forbidden },
    }
    const db = { async $transaction(fn) { return fn(tx) } }
    for (const action of ['checkout', 'cancel', 'confirm']) {
      calls.length = 0
      const request = action === 'checkout' ? service.settleCloudDeferredSale(db, actor, 'original-order', 'CASH', 'en', 'USD')
        : action === 'cancel' ? service.cancelCloudDeferredSale(db, actor, 'original-order')
        : service.confirmCloudDeferredSale(db, actor, 'original-order', 'original-intent', 'en')
      await assert.rejects(request, error => error.code === scenario.code,
        `excluded ${JSON.stringify(scenario)} ${action} retains denial before payment and effects`)
      assert.equal(calls[0], 'lock')
    }
  }
}
module.exports.assertCloudDeferredServiceExclusions = assertCloudDeferredServiceExclusions

async function assertCloudDeferredOutcomeLock(root) {
  const previousStorage = globalThis.sessionStorage
  const storage = new Map(), reads = []
  let state = 'UNPAID', responseOK = true, printState = null, failStorage = false, failWrites = false
  globalThis.sessionStorage = {
    getItem(key) { if (failStorage) throw new Error('storage unavailable'); return storage.get(key) ?? null },
    setItem(key, value) { if (failStorage || failWrites) throw new Error('storage unavailable'); storage.set(key, value) },
    removeItem(key) { if (failStorage) throw new Error('storage unavailable'); storage.delete(key) },
  }
  try {
    function mount(enabled = true) {
      const effects = []
      const hooks = load(root, 'app/components/useCloudDeferredOutcomeLock.ts', {
        react: { useRef(value) { return { current: value } }, useState(value) { return [value, () => {}] }, useEffect(fn) { effects.push(fn) } },
        '@/lib/api': { async apiFetch(url, options) {
          reads.push({ url, options }); return { ok: responseOK, async json() { return { state, print: printState } } }
        } },
      })
      const hook = hooks.useCloudDeferredOutcomeLock('original-order', enabled)
      return { hook, flush() { effects.forEach(fn => fn()) } }
    }
    const first = mount()
    assert.equal(first.hook.begin(), false, 'enabled sheet is locked before storage truth is read')
    first.flush()
    assert.equal(first.hook.begin(), true); assert.equal(first.hook.begin(), false, 'double mutation is refused')
    const interrupted = mount(); interrupted.flush(); assert.equal(interrupted.hook.begin(), false, 'write-ahead marker survives unmount before a response')
    first.hook.end(); first.hook.markUnknown(); assert.equal(first.hook.begin(), false)
    const remount = mount(); remount.flush(); assert.equal(remount.hook.begin(), false, 'UNKNOWN persists through remount')
    assert.equal(await remount.hook.reconcile(), null); assert.equal(remount.hook.begin(), false, 'nonterminal read cannot unlock')
    assert.ok(reads.every(item => item.url === '/api/cloud-deferred-sales?orderNo=original-order' && item.options.cache === 'no-store' && !item.options.method))
    responseOK = false; state = 'CANCELLED'
    assert.equal(await remount.hook.reconcile(), null, 'a review/error read cannot manufacture terminal cancellation')
    assert.equal(remount.hook.begin(), false)
    responseOK = true; state = 'PAID'; assert.equal(await remount.hook.reconcile(), 'PAID')
    assert.equal(storage.size, 0, 'only authoritative terminal read clears remembered uncertainty')
    failWrites = true
    const writeUnavailable = mount(); writeUnavailable.flush(); assert.equal(writeUnavailable.hook.begin(), false, 'readable storage with failed write cannot dispatch')
    failWrites = false
    storage.set('cloud-defer:unknown:original-order', 'recover'); state = 'PAID'
    const recovery = mount(); recovery.flush(); assert.equal(await recovery.hook.reconcile(), null, 'PAID alone cannot resolve a recovery UNKNOWN')
    assert.equal(recovery.hook.begin(), false)
    printState = { state: 'PRINTED' }; assert.equal(await recovery.hook.reconcile(), 'PAID')
    failStorage = true
    const unavailable = mount(); unavailable.flush(); assert.equal(unavailable.hook.begin(), false, 'unknown storage truth fails closed')
    const excluded = mount(false); excluded.flush(); assert.equal(excluded.hook.begin(), true, 'other payment flows preserve their old opt-out behavior')
  } finally {
    if (previousStorage === undefined) delete globalThis.sessionStorage
    else globalThis.sessionStorage = previousStorage
  }
}
module.exports.assertCloudDeferredOutcomeLock = assertCloudDeferredOutcomeLock

async function assertCloudDeferredServiceTransitions(root) {
  const { Prisma } = require(join(root, 'node_modules/@prisma/client'))
  const orderLock = load(root, 'lib/order-settlement-lock.ts', {})
  const actor = { tenantId: 'tenant', storeId: 'store', userId: 'creator', role: 'STAFF' }
  const effects = []
  const service = load(root, 'lib/cloud-deferred-sale.ts', {
    '@prisma/client': { Prisma }, './order-settlement-lock': orderLock,
    './khqr': { generateKhqrPayload: () => 'fixture-khqr' }, './currency': { isKhqrSupportedCurrency: () => true },
    './native-inventory/order-currency': {
      inventoryDisplayedCurrency(value, current) { assert.equal(value, 'USD'); assert.equal(current, 'USD'); return value },
      async recordInventoryOrderCurrency(_tx, event) { assert.equal(event.currencyCode, 'USD'); effects.push('currency') },
    },
    './es-tray-relay/cashier-network-producer': { enqueueCashierNetworkJobs() { assert.fail('V2-only fixture must not enqueue V3') } },
    './v3-print-operator-status': { canonicalV3OriginalPrintJobId: orderNo => `original:${orderNo}:FRONT` },
    './v3-print-execution-start': {}, 'node:crypto': require('node:crypto'), './v3-print-job-adapter': {},
    './v3-print-reprint': {}, './v3-print-identity': { V3_PRINT_INTENT_TTL_MS: 900000 },
  })
  for (const method of ['CASH', 'KHQR']) {
    effects.length = 0
    const row = { id: 'sale', tenantId: actor.tenantId, storeId: actor.storeId, operatorUserId: actor.userId,
      orderNo: 'original-order', saleType: 'SALE', status: 'PENDING_PAYMENT', source: null, offlineOrderId: null, diningBatchId: null,
      remark: null, productId: null, barcode: 'case', productNameSnapshot: 'Case', specSnapshot: null,
      quantity: new Prisma.Decimal(30), sellingUnitType: 'AUX', sellingQuantity: new Prisma.Decimal(1),
      sellingUnitNameSnapshot: 'case', sellingConversionFactor: 30, unitPrice: new Prisma.Decimal(15), lineAmount: new Prisma.Decimal(15) }
    const snapshot = { id: row.id, productId: row.productId, barcode: row.barcode, productNameSnapshot: row.productNameSnapshot,
      specSnapshot: row.specSnapshot, quantity: '30', sellingUnitType: 'AUX', sellingQuantity: '1', sellingUnitNameSnapshot: 'case',
      sellingConversionFactor: 30, unitPrice: '15', lineAmount: '15' }
    let payment = null, audit = false
    const generatedAudits = []
    const tx = {
      async $queryRaw(strings, key) { assert.match(strings.join(''), /pg_advisory_xact_lock\(hashtextextended/); assert.equal(key, JSON.stringify(['pos-order-settlement', actor.tenantId, row.orderNo])); effects.push('lock') },
      store: { async findFirst() { return { code: 'code', name: 'Store', currencyCode: 'USD' } } },
      userStoreRole: { async findFirst() { return { role: 'STAFF' } } },
      saleRecord: { async findMany() { return [row] }, async updateMany({ where, data }) {
        assert.equal(where.tenantId, actor.tenantId); assert.equal(where.storeId, actor.storeId); assert.equal(where.orderNo, row.orderNo)
        assert.equal(where.status, 'PENDING_PAYMENT'); effects.push('sale-transition'); row.status = data.status; return { count: 1 }
      }, create() { assert.fail('settlement must not create sales') } },
      customerOrder: { async findFirst() { return null } }, cashierSaleIdempotency: { async findFirst() { return { id: 'defer-proof' } } },
      operationLog: { async findFirst() { return audit ? { id: 'settlement-audit' } : null },
        async findMany({ where }) { return where.actionType === 'CLOUD_DEFER_CREATED' ? [{ userId: actor.userId, payloadSnapshot: { schemaVersion: 1, currencyCode: 'USD', creatorUserId: actor.userId,
          totalAmount: '15', lineIds: [row.id], lineSnapshots: [snapshot] } }] : generatedAudits.filter(item => item.payloadSnapshot.operation === 'CREATE_PAYMENT') },
        async create({ data }) { audit = true; effects.push('audit'); generatedAudits.push({ userId: data.userId, payloadSnapshot: data.payloadSnapshot }) } },
      paymentIntent: { async findUnique() { return payment }, async create({ data }) {
        effects.push('payment-create'); payment = { ...data, id: 'original-intent', createdAt: new Date(), merchantConfigId: data.merchantConfigId ?? null }; return payment
      }, async update({ where, data }) { assert.equal(where.id, payment.id); effects.push('payment-update'); Object.assign(payment, data); return payment },
        async updateMany({ data }) { effects.push('payment-cancel'); Object.assign(payment, data); return { count: 1 } } },
      merchantPaymentConfig: { async findFirst() { return { id: 'config', currency: 'USD', provider: 'fixture', khqrImageUrl: 'fixture-image' } }, async findUnique() { return { currency: 'USD', khqrImageUrl: 'fixture-image' } } },
      eshopTrayPrintJob: { async findUnique() { return null }, create() { assert.fail('fixture must not create a print') } },
      v3PrintControlPlane: { async findUnique() { return { tenantId: actor.tenantId, mode: 'V2_ACTIVE' } } },
    }
    const db = { async $transaction(fn) { return fn(tx) } }
    const fresh = await service.settleCloudDeferredSale(db, actor, row.orderNo, method, 'en', 'USD')
    assert.equal(fresh.pendingTransition, method === 'CASH')
    assert.equal(effects.filter(value => value === 'payment-create').length, 1)
    if (method === 'KHQR') {
      assert.equal(row.status, 'PENDING_PAYMENT')
      const confirmed = await service.confirmCloudDeferredSale(db, actor, row.orderNo, payment.id, 'en')
      assert.equal(confirmed.pendingTransition, true)
      const before = effects.length
      const replay = await service.confirmCloudDeferredSale(db, actor, row.orderNo, payment.id, 'en')
      assert.equal(replay.pendingTransition, false)
      assert.deepEqual(effects.slice(before), ['lock'], 'paid confirm replay performs no monetary, inventory, audit or print mutation')
    }
    const before = effects.length
    const replay = await service.settleCloudDeferredSale(db, actor, row.orderNo, method, 'en', 'USD')
    assert.equal(replay.pendingTransition, false)
    assert.deepEqual(effects.slice(before), ['lock'], 'paid checkout replay performs no monetary, inventory, audit or print mutation')
    assert.equal(effects.filter(value => value === 'sale-transition').length, 1)
    const legacyBefore = effects.length
    const legacy = await service.settleCloudDeferredSale(db, actor, row.orderNo, method, 'en', 'USD', true)
    assert.equal(legacy.replayed, true); assert.equal(legacy.pendingTransition, false)
    assert.deepEqual(effects.slice(legacyBefore), ['lock'])
  }
}
module.exports.assertCloudDeferredServiceTransitions = assertCloudDeferredServiceTransitions
