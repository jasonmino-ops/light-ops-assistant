import { readFnbSalesRecordsFrozenSuccessor } from './support/fnb-sales-records-frozen-successor.cjs'
import { readCrossDevicePendingSaleSuccessor } from '../scripts/governance/es-cross-device-pending-sale-01.cjs'
import { readUnchangedProductBaseline } from './support/unchanged-product-baseline.cjs'
import { readPrintProtectedSourceBaseline } from './support/print-protected-source-baseline.cjs'
import { readLf01aPrintFrozenSuccessor } from './support/lf01a-print-frozen-successor.cjs'
import { readDirectShiftSuccessor } from '../scripts/governance/es-shift-report-direct-print-01.cjs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { readShiftReportSuccessor } from '../scripts/governance/es-shift-report-follow-front-print-01.cjs'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { NextRequest } from 'next/server'
import { POST as ownerEnqueue } from '../app/api/es-tray-02/print-jobs/route'
import {
  getOrCreateEshopTray02PrintIntent,
  readEshopTray02CloudEnableState,
  readEshopTray02DeviceCloudEnableState,
  submitEshopTray02CloudPrint,
  submitEshopTray02DeviceCloudPrint,
  type EshopTray02Fetch,
} from '../lib/eShopTrayCloudClient'
import {
  authenticateDeviceRelayPrincipal,
  type DeviceRelayAuthResult,
  type DeviceRelayContext,
} from '../lib/es-tray-relay/device-auth'
import { handleDeviceRelayOrderDetailRequest } from '../lib/es-tray-relay/device-order-route'
import {
  handleDeviceRelayConfigRequest,
  handleDeviceRelayEnqueueRequest,
  type DeviceRelayRouteDependencies,
} from '../lib/es-tray-relay/device-routes'

process.env.COMPUTER_CLIENT_TOKEN_SECRET ||= 'test-device-relay-computer-secret-32-bytes'

const context: DeviceRelayContext = {
  principal: 'BROWSER_POS_DEVICE',
  browserPosDeviceId: 'browser-session-a',
  computerBindingId: 'computer-binding-a',
  tenantId: 'tenant-a',
  storeId: 'store-a',
  storeCode: 'STORE-A',
  enabled: true,
  unavailableReason: null,
}

const acceptedJob = {
  id: 'job-device-001',
  schemaVersion: 1,
  status: 'PENDING',
}

function auth(value: DeviceRelayAuthResult = { ok: true, context }) {
  return async () => value
}

function printBody(overrides: Record<string, unknown> = {}) {
  const bytes = Buffer.from([0x1b, 0x40, 0x0a])
  return {
    relayVersion: '0.1',
    requestId: 'desktop-order-print:11111111-2222-4333-8444-555555555555',
    orderNo: 'ORDER-DEVICE-001',
    documentName: 'E-Shop ORDER-DEVICE-001',
    target: { transport: 'windows-queue', queueName: '前台' },
    commandStream: {
      encoding: 'base64',
      byteLength: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      data: bytes.toString('base64'),
    },
    ...overrides,
  }
}

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  const headers = new Headers(init?.headers)
  if (!headers.has('x-pos-device-id')) headers.set('x-pos-device-id', context.browserPosDeviceId)
  return new NextRequest(`http://localhost${path}`, { ...init, headers })
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function acceptedResponse(requestId: string, created = true) {
  return jsonResponse({
    fieldOnly: true,
    productionContract: true,
    schemaVersion: 1,
    jobId: 'job-device-001',
    requestId,
    status: 'PENDING_RECEIVE',
    created,
  }, 202)
}

async function responseBody(response: Response) {
  return await response.json() as Record<string, unknown>
}

let cases = 0
async function test(name: string, run: () => void | Promise<void>) {
  await run()
  cases += 1
  console.log(`PASS ${name}`)
}

async function main() {
  await test('device config accepts an authenticated delegated Browser POS principal', async () => {
    const response = await handleDeviceRelayConfigRequest(request('/api/es-tray-02/device/config'), {
      authenticate: auth(),
    })
    assert.equal(response.status, 200)
  })

  await test('device config preserves the frozen Desktop fieldOnly marker', async () => {
    const response = await handleDeviceRelayConfigRequest(request('/api/es-tray-02/device/config'), {
      authenticate: auth(),
    })
    assert.equal((await responseBody(response)).fieldOnly, true)
  })

  await test('eligible device config reports enabled=true', async () => {
    const response = await handleDeviceRelayConfigRequest(request('/api/es-tray-02/device/config'), {
      authenticate: auth(),
    })
    assert.equal((await responseBody(response)).enabled, true)
  })

  await test('device config is never cacheable', async () => {
    const response = await handleDeviceRelayConfigRequest(request('/api/es-tray-02/device/config'), {
      authenticate: auth(),
    })
    assert.match(response.headers.get('cache-control') ?? '', /no-store/)
  })

  await test('device config exposes no binding, tenant, store, or credential material', async () => {
    const response = await handleDeviceRelayConfigRequest(request('/api/es-tray-02/device/config'), {
      authenticate: auth(),
    })
    assert.deepEqual(Object.keys(await responseBody(response)).sort(), [
      'browserDeviceId', 'enabled', 'fieldOnly', 'managedAddonContext', 'principal', 'productionContract', 'storeCode',
    ])
  })

  await test('device config rejects a missing device principal', async () => {
    const response = await handleDeviceRelayConfigRequest(request('/api/es-tray-02/device/config'), {
      authenticate: auth({ ok: false, status: 401, error: 'POS_DEVICE_AUTH_REQUIRED' }),
    })
    assert.equal(response.status, 401)
  })

  await test('device authentication fails closed when AUTH_SECRET is absent', async () => {
    const previous = process.env.AUTH_SECRET
    delete process.env.AUTH_SECRET
    try {
      const result = await authenticateDeviceRelayPrincipal(request('/api/es-tray-02/device/config'))
      assert.deepEqual(result, { ok: false, status: 503, error: 'DEVICE_AUTH_NOT_CONFIGURED' })
    } finally {
      if (previous === undefined) delete process.env.AUTH_SECRET
      else process.env.AUTH_SECRET = previous
    }
  })

  await test('an authenticated but inactive binding receives enabled=false', async () => {
    const response = await handleDeviceRelayConfigRequest(request('/api/es-tray-02/device/config'), {
      authenticate: auth({
        ok: true,
        context: { ...context, enabled: false, unavailableReason: 'COMPUTER_DISABLED' },
      }),
    })
    assert.deepEqual(await responseBody(response), {
      browserDeviceId: context.browserPosDeviceId,
      fieldOnly: true,
      managedAddonContext: false,
      productionContract: true,
      principal: context.principal,
      storeCode: context.storeCode,
      enabled: false,
    })
  })

  await test('device enqueue uses only the server-derived tenant scope', async () => {
    let scope: { tenantId: string; storeId: string } | null = null
    const dependencies: DeviceRelayRouteDependencies = {
      authenticate: auth(),
      orderExists: async () => true,
      enqueue: async (input) => {
        scope = input
        return { created: true, job: acceptedJob }
      },
    }
    await handleDeviceRelayEnqueueRequest(request('/api/es-tray-02/device/print-jobs', {
      method: 'POST', body: JSON.stringify(printBody()),
    }), dependencies)
    assert.ok(scope)
    assert.equal((scope as { tenantId: string; storeId: string }).tenantId, context.tenantId)
  })

  await test('device enqueue uses only the server-derived store scope', async () => {
    let scope: { tenantId: string; storeId: string } | null = null
    const dependencies: DeviceRelayRouteDependencies = {
      authenticate: auth(),
      orderExists: async () => true,
      enqueue: async (input) => {
        scope = input
        return { created: true, job: acceptedJob }
      },
    }
    await handleDeviceRelayEnqueueRequest(request('/api/es-tray-02/device/print-jobs', {
      method: 'POST', body: JSON.stringify(printBody()),
    }), dependencies)
    assert.ok(scope)
    assert.equal((scope as { tenantId: string; storeId: string }).storeId, context.storeId)
  })

  await test('client tenant/store/binding override fields fail the exact request contract', async () => {
    let enqueueCalls = 0
    const response = await handleDeviceRelayEnqueueRequest(request('/api/es-tray-02/device/print-jobs', {
      method: 'POST',
      body: JSON.stringify(printBody({
        tenantId: 'tenant-b', storeId: 'store-b', computerBindingId: 'binding-b',
      })),
    }), {
      authenticate: auth(),
      orderExists: async () => true,
      enqueue: async () => {
        enqueueCalls += 1
        return { created: true, job: acceptedJob }
      },
    })
    assert.equal(response.status, 400)
    assert.equal(enqueueCalls, 0)
  })

  await test('device enqueue rejects orders outside its derived scope', async () => {
    let enqueueCalls = 0
    const response = await handleDeviceRelayEnqueueRequest(request('/api/es-tray-02/device/print-jobs', {
      method: 'POST', body: JSON.stringify(printBody()),
    }), {
      authenticate: auth(),
      orderExists: async () => false,
      enqueue: async () => {
        enqueueCalls += 1
        return { created: true, job: acceptedJob }
      },
    })
    assert.equal(response.status, 404)
    assert.equal(enqueueCalls, 0)
  })

  await test('device enqueue rejects an inactive binding before parsing side effects', async () => {
    let enqueueCalls = 0
    const response = await handleDeviceRelayEnqueueRequest(request('/api/es-tray-02/device/print-jobs', {
      method: 'POST', body: JSON.stringify(printBody()),
    }), {
      authenticate: auth({
        ok: true,
        context: { ...context, enabled: false, unavailableReason: 'CREDENTIAL_NOT_ACTIVE' },
      }),
      orderExists: async () => true,
      enqueue: async () => {
        enqueueCalls += 1
        return { created: true, job: acceptedJob }
      },
    })
    assert.equal(response.status, 403)
    assert.equal(enqueueCalls, 0)
  })

  await test('device enqueue keeps the target queue fixed to 前台', async () => {
    let observedQueue = ''
    const response = await handleDeviceRelayEnqueueRequest(request('/api/es-tray-02/device/print-jobs', {
      method: 'POST', body: JSON.stringify(printBody()),
    }), {
      authenticate: auth(),
      orderExists: async () => true,
      enqueue: async (_scope, relayRequest) => {
        observedQueue = relayRequest.target.queueName
        return { created: true, job: acceptedJob }
      },
    })
    assert.equal(response.status, 202)
    assert.equal(observedQueue, '前台')
  })

  await test('device enqueue retains the production response envelope', async () => {
    const response = await handleDeviceRelayEnqueueRequest(request('/api/es-tray-02/device/print-jobs', {
      method: 'POST', body: JSON.stringify(printBody()),
    }), {
      authenticate: auth(),
      orderExists: async () => true,
      enqueue: async () => ({ created: true, job: acceptedJob }),
    })
    const body = await responseBody(response)
    assert.equal(response.status, 202)
    assert.equal(body.productionContract, true)
    assert.equal(body.status, 'PENDING_RECEIVE')
  })

  await test('device order detail receives only server-derived scope', async () => {
    let observed: { tenantId: string; storeId: string } | null = null
    const response = await handleDeviceRelayOrderDetailRequest(
      request('/api/es-tray-02/device/orders/ORDER-DEVICE-001'),
      'ORDER-DEVICE-001',
      {
        authenticate: auth(),
        readOrder: async (scope) => {
          observed = scope
          return { orderNo: 'ORDER-DEVICE-001' }
        },
      },
    )
    assert.equal(response.status, 200)
    assert.deepEqual(observed, { tenantId: context.tenantId, storeId: context.storeId })
  })

  await test('device order detail returns 404 without leaking another scope', async () => {
    const response = await handleDeviceRelayOrderDetailRequest(
      request('/api/es-tray-02/device/orders/ORDER-OTHER'),
      'ORDER-OTHER',
      { authenticate: auth(), readOrder: async () => null },
    )
    assert.equal(response.status, 404)
    assert.deepEqual(await responseBody(response), { error: 'ORDER_NOT_FOUND' })
  })

  await test('device order detail is non-cacheable', async () => {
    const response = await handleDeviceRelayOrderDetailRequest(
      request('/api/es-tray-02/device/orders/ORDER-DEVICE-001'),
      'ORDER-DEVICE-001',
      { authenticate: auth(), readOrder: async () => ({ orderNo: 'ORDER-DEVICE-001' }) },
    )
    assert.match(response.headers.get('cache-control') ?? '', /no-store/)
  })

  await test('device config client calls only the device endpoint', async () => {
    const calls: string[] = []
    const state = await readEshopTray02DeviceCloudEnableState(async (input) => {
      calls.push(input)
      return jsonResponse({ fieldOnly: true, enabled: true })
    })
    assert.equal(state, 'enabled')
    assert.deepEqual(calls, ['/api/es-tray-02/device/config'])
  })

  await test('owner config client still calls only the OWNER endpoint', async () => {
    const calls: string[] = []
    await readEshopTray02CloudEnableState(async (input) => {
      calls.push(input)
      return jsonResponse({ fieldOnly: true, enabled: true })
    })
    assert.deepEqual(calls, ['/api/es-tray-02/config'])
  })

  const requestId = 'desktop-order-print:11111111-2222-4333-8444-555555555555'
  const commandStream = Uint8Array.from([0x1b, 0x40, 0x0a])

  await test('device print client calls only the device enqueue endpoint', async () => {
    const calls: string[] = []
    await submitEshopTray02DeviceCloudPrint({
      orderNo: 'ORDER-DEVICE-001', requestId, commandStream,
      fetchImpl: async (input) => {
        calls.push(input)
        return acceptedResponse(requestId)
      },
    })
    assert.deepEqual(calls, ['/api/es-tray-02/device/print-jobs'])
  })

  await test('owner print client still calls only the OWNER enqueue endpoint', async () => {
    const calls: string[] = []
    await submitEshopTray02CloudPrint({
      orderNo: 'ORDER-DEVICE-001', requestId, commandStream,
      fetchImpl: async (input) => {
        calls.push(input)
        return acceptedResponse(requestId)
      },
    })
    assert.deepEqual(calls, ['/api/es-tray-02/print-jobs'])
  })

  await test('device retry keeps one idempotency key and exact command bytes', async () => {
    const intent = getOrCreateEshopTray02PrintIntent(null, 'ORDER-DEVICE-001', () => requestId)
    intent.commandStream = commandStream
    assert.equal(getOrCreateEshopTray02PrintIntent(intent, intent.orderNo), intent)
    const bodies: string[] = []
    const capture: EshopTray02Fetch = async (_input, init) => {
      bodies.push(String(init?.body))
      return acceptedResponse(requestId, bodies.length === 1)
    }
    await submitEshopTray02DeviceCloudPrint({ ...intent, commandStream: intent.commandStream, fetchImpl: capture })
    await submitEshopTray02DeviceCloudPrint({ ...intent, commandStream: intent.commandStream, fetchImpl: capture })
    assert.equal(bodies[0], bodies[1])
  })

  const component = fs.readFileSync('app/components/OrderDetailSheet.tsx', 'utf8')
  const deviceClient = fs.readFileSync('lib/es-tray-device-client.ts', 'utf8')
  const ownerConfigRoute = fs.readFileSync('app/api/es-tray-02/config/route.ts', 'utf8')
  const ownerEnqueueRoute = fs.readFileSync('app/api/es-tray-02/print-jobs/route.ts', 'utf8')
  const cashier = fs.readFileSync('app/cashier/page.tsx', 'utf8')

  await test('OrderDetailSheet selects device config only for an explicit Desktop context', () => {
    assert.match(component, /isDesktopPosDeviceRuntime\(\)[\s\S]*readEshopTray02DeviceCloudEnableState[\s\S]*readEshopTray02CloudEnableState/)
  })

  await test('OrderDetailSheet explicitly selects device-scoped order detail', () => {
    assert.match(component, /isDesktopPosDeviceRuntime\(\)[\s\S]*readDesktopPosDeviceOrderDetail\(orderNo\)[\s\S]*apiFetch\(`\/api\/orders/)
  })

  await test('OrderDetailSheet explicitly selects device enqueue', () => {
    assert.match(component, /isDesktopPosDeviceRuntime\(\)[\s\S]*submitEshopTray02DeviceCloudPrint[\s\S]*submitEshopTray02CloudPrint/)
  })

  await test('device fetch has no OWNER apiFetch fallback', () => {
    assert.doesNotMatch(deviceClient, /\bapiFetch\b|getContext|OWNER/)
    assert.match(deviceClient, /fetch\(input, \{ \.\.\.init, credentials: 'omit', headers \}\)/)
  })

  await test('device fetch explicitly omits account-session cookies', () => {
    assert.match(deviceClient, /credentials: 'omit'/)
  })

  await test('browser device client never reads or transmits deviceSecret', () => {
    assert.doesNotMatch(deviceClient, /deviceSecret|x-installation-id|authorization/i)
  })

  await test('OWNER routes remain independent of Browser POS device auth', () => {
    assert.doesNotMatch(ownerConfigRoute + ownerEnqueueRoute, /DeviceRelay|pos-device|BrowserPos/i)
    assert.match(ownerEnqueueRoute, /ctx\.role !== 'OWNER'/)
  })

  await test('OWNER enqueue remains unavailable without an OWNER session', async () => {
    const response = await ownerEnqueue(request('/api/es-tray-02/print-jobs', {
      method: 'POST', body: JSON.stringify(printBody()),
    }))
    assert.equal(response.status, 401)
    assert.equal((await responseBody(response)).error, 'LOGIN_REQUIRED')
  })

  await test('OWNER enqueue still rejects a non-OWNER identity', async () => {
    const response = await ownerEnqueue(request('/api/es-tray-02/print-jobs', {
      method: 'POST',
      headers: {
        'x-tenant-id': 'tenant-a',
        'x-user-id': 'staff-a',
        'x-store-id': 'store-a',
        'x-role': 'STAFF',
      },
      body: JSON.stringify(printBody()),
    }))
    assert.equal(response.status, 403)
    assert.equal((await responseBody(response)).error, 'OWNER_REQUIRED')
  })

  await test('ambiguous Relay failure still cannot fall back to QZ or browser print', () => {
    const catchStart = component.indexOf('// Retain the intent and exact command bytes')
    const catchEnd = component.indexOf('} finally {', catchStart)
    assert.ok(catchStart > 0 && catchEnd > catchStart)
    assert.doesNotMatch(component.slice(catchStart, catchEnd), /openExistingBrowserPrint|window\.print|qz/i)
  })

  await test('the cashier page matches the unchanged merged baseline or exact successor', () => {
    // ES-PRINT-SOURCE-ROUTING-NORMALIZATION-01 approved the historical bytes, merged in
    // 7d4892b0aee5e2f3b203e7d11ec4c356ec137b15; its CLOSED record is provenance,
    // not permission for new Cashier edits. Historical SHA-256:
    // fba07fb078115b29428ddd5383bb9f27adc32b1afcdeeca04e0885be34a931a9.
    // Fixed successor: ES-H5-THREE-TICKET-FULFILLMENT-01 exact-path package.
    // Prior CLOSED wiring successor: 14bd645733d4cf98ee32ae09e4cc3c91ea498ad7fc1948b1db9037509ec30102.
    // Prior ES-H5-THREE-TICKET-FULFILLMENT-01 bytes: a3770bb1805b15bba52868bd072e5f144dc27da580b85c2b5993a58c8f25e1d6.
    // Historical ES-DINE-IN-01 Cashier SHA-256: 621fce631a93b986d86f71a8de868de5872055acf9d79e385bb2ce113ca27e94.
    // Prior ES-DIAMOND-V3-PRINT-FROZEN-SUCCESSOR-01: exact ES-RETAIL-MULTI-UNIT-01 bytes.
    // Successor candidate: ES-PRODUCT-COUNT-LIMIT-01 (catalogue-only).
    const { readNativeInventoryM1Successor } = createRequire(resolve(process.cwd(), 'package.json'))('./scripts/governance/es-native-inventory-m1-successor.cjs')
    const nativeInventoryM1 = readNativeInventoryM1Successor(process.cwd())
    const unchangedProduct = readUnchangedProductBaseline(process.cwd())
    const crossDevice = readCrossDevicePendingSaleSuccessor(process.cwd())
    const protectedSources = readPrintProtectedSourceBaseline(process.cwd())
    const lf01a = readLf01aPrintFrozenSuccessor(process.cwd())
    const fnbSalesRecords = readFnbSalesRecordsFrozenSuccessor(process.cwd())
    const successor = fnbSalesRecords ?? lf01a ?? protectedSources ?? crossDevice ?? unchangedProduct ?? nativeInventoryM1 ?? (readDirectShiftSuccessor(process.cwd()) ?? readShiftReportSuccessor(process.cwd()))
    assert.notEqual(successor?.blocked, true, 'merged shift report freeze successor does not match the checkout')
    assert.equal(
      createHash('sha256').update(cashier).digest('hex'),
      successor?.cashierHash ??
        '8cdf50c3ce9db38e0b160a367ab1e12b632ae4e86a0cbdb9e55b0fbeb24623e6',
    )
  })

  await test('device routes are isolated from OWNER routes at distinct paths', () => {
    assert.equal(fs.existsSync('app/api/es-tray-02/device/config/route.ts'), true)
    assert.equal(fs.existsSync('app/api/es-tray-02/device/print-jobs/route.ts'), true)
    assert.equal(fs.existsSync('app/api/es-tray-02/device/orders/[orderNo]/route.ts'), true)
  })

  console.log(`es-tray device print contract tests passed (${cases} cases)`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
