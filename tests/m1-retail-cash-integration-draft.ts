import assert from 'node:assert/strict'
import { createHash, createHmac, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { createServer } from 'node:http'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { hashDesktopDeviceToken, createDesktopDeviceToken } from '../lib/desktop-activation/crypto'
import { canonicalV3PrintEffectKey } from '../lib/v3-print-identity'
import { signSession } from '../lib/session'
import { prepareCashFact } from '../desktop/src/shared/cashTransaction'

const database = process.env.DATABASE_URL
const runtimeUrl = process.env.DATABASE_RUNTIME_URL
assert.match(database ?? '', /^postgresql:\/\/postgres@127\.0\.0\.1:57993\/eshop_m1_(?:integrated|safety)_test$/)
assert.equal(runtimeUrl, database?.replace('postgres@', 'eshop_app_runtime@'))
const ownerDb = new PrismaClient({ adapter: new PrismaPg({ connectionString: database }) })

async function main() {
  const tenant = await ownerDb.tenant.create({ data: { name: 'M1 synthetic tenant', status: 'ACTIVE', tier: 'STANDARD' } })
  const store = await ownerDb.store.create({ data: { tenantId: tenant.id, name: 'M1 synthetic store', code: 'M1-SYNTHETIC',
    businessType: 'RETAIL', currencyCode: 'USD' } })
  const owner = await ownerDb.user.create({ data: { tenantId: tenant.id, username: 'm1-owner', role: 'OWNER', displayName: 'Operator', telegramId: '700000001' } })
  await ownerDb.userStoreRole.create({ data: { tenantId: tenant.id, storeId: store.id, userId: owner.id, role: 'OWNER' } })
  await ownerDb.tenantSubscription.create({ data: { tenantId: tenant.id, status: 'ACTIVE' } })
  const product = await ownerDb.product.create({ data: { tenantId: tenant.id, name: 'Original signed name', barcode: 'M1-FIXTURE', sellPrice: '6.52', mainUnitName: 'piece' } })
  const inventoryAt = new Date(Date.now() - 60_000)
  const sheets = await ownerDb.store.create({data:{tenantId:tenant.id,code:'ST883DC00C',name:'Synthetic mirror',currencyCode:'USD'}})
  await ownerDb.nativeInventoryStore.create({data:{ tenantId:tenant.id,storeId:store.id,enabledAt:inventoryAt,
    currencyCode:'USD' }})
  await ownerDb.$executeRaw`INSERT INTO native_inventory.sales_pilot(pilot_store_id,sheets_store_id) VALUES (${store.id},${sheets.id})`
  await ownerDb.nativeInventoryStore.update({where:{tenantId_storeId:{tenantId:tenant.id,storeId:store.id}},data:{salesEnabledAt:inventoryAt}})
  const inventory = await ownerDb.nativeInventoryItem.create({data:{tenantId:tenant.id,storeId:store.id,
    productId:product.id,productTenantId:tenant.id,productName:product.name,baseUnitName:'piece',onHand:100,averageUnitCost:2}})
  const token = createDesktopDeviceToken()
  const device = await ownerDb.desktopDevice.create({ data: {
    tenantId: tenant.id, storeId: store.id, installationIdHash: 'm1-synthetic-install', tokenHash: hashDesktopDeviceToken(token.token),
    tokenIssuedAt: token.tokenIssuedAt, tokenExpiresAt: token.tokenExpiresAt, tokenVersion: 1,
  } })
  await ownerDb.$executeRawUnsafe('GRANT USAGE ON SCHEMA public TO eshop_app_runtime')
  await ownerDb.$executeRawUnsafe('GRANT SELECT ON public."Tenant",public."Store",public."User",public."UserStoreRole",public."Product",public."TenantSubscription",public."DesktopDevice" TO eshop_app_runtime')
  // Row locking also needs the ordinary runtime UPDATE grant.
  await ownerDb.$executeRawUnsafe('GRANT UPDATE ON public."DesktopDevice" TO eshop_app_runtime')
  await ownerDb.$executeRawUnsafe('GRANT SELECT, INSERT ON public."OperationLog",public."SaleRecord",public."PaymentIntent" TO eshop_app_runtime')
  await ownerDb.$executeRawUnsafe('GRANT SELECT, INSERT, UPDATE ON public."V3PrintControlPlane",public."V3PrintExecutionBatch",public."EshopTrayPrintJob" TO eshop_app_runtime')
  await ownerDb.$executeRawUnsafe('GRANT SELECT, UPDATE ON public."ComputerBinding" TO eshop_app_runtime')
  process.env.TELEGRAM_BOT_TOKEN = 'synthetic-m1-telegram-owner-proof'
  process.env.DATABASE_URL = runtimeUrl
  process.env.ESHOP_M1_RETAIL_CASH_ISOLATED_STORE = store.id
  const issuer = generateKeyPairSync('ed25519')
  process.env.ESHOP_M1_RETAIL_CASH_ISSUER_KEY_ID = 'local-m1-test'
  process.env.ESHOP_M1_RETAIL_CASH_PRIVATE_KEY = issuer.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  process.env.ESHOP_M1_RETAIL_CASH_PUBLIC_KEY = issuer.publicKey.export({ type: 'spki', format: 'pem' }).toString()
  const { POST: grant } = await import('../app/api/desktop/retail-cash-grant/route')
  const { POST: receive, GET: status } = await import('../app/api/cashier/retail-cash-admission/route')
  const { POST: recoverCash } = await import('../app/api/cashier/retail-cash-recovery/route')
  const { POST: printReport } = await import('../app/api/desktop/retail-cash-front-report/route')
  const { verifyRetailFrontPermit } = await import('../desktop/src/main/local-engine/retailFrontPermit')
  const { GET: readReplacement, POST: replace } = await import('../app/api/owner/v3-print-control-plane/route')
  const { recoverExpiredSelfV3Authority } = await import('../lib/v3-print-control-plane')
  const { prisma } = await import('../lib/prisma')
  const { preparePrintReplacementTarget } = await import('../lib/v3-print-replacement-target')
  const server = createServer(async (incoming, outgoing) => {
    try {
      const chunks: Buffer[] = []
      for await (const chunk of incoming) chunks.push(chunk)
      const request = new NextRequest('http://m1.test.invalid' + incoming.url, {
        method: incoming.method, headers: incoming.headers as Record<string, string>,
        ...(incoming.method !== 'GET' && { body: Buffer.concat(chunks).toString() }),
      })
      const response = await (incoming.url?.startsWith('/print-report') ? printReport(request)
        : incoming.url?.startsWith('/replace')
        ? (incoming.method === 'GET' ? readReplacement(request) : replace(request))
        : incoming.url?.startsWith('/grant') ? grant(request)
        : incoming.url?.startsWith('/recover') ? recoverCash(request) :
        incoming.method === 'GET' ? status(request) : receive(request))
      outgoing.writeHead(response.status, Object.fromEntries(response.headers))
      outgoing.end(await response.text())
    } catch (error) {
      console.error(error)
      outgoing.writeHead(500)
      outgoing.end()
    }
  })
  try {
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const source = 'http://127.0.0.1:' + (server.address() as { port: number }).port
    const requestHeaders = { authorization: 'Bearer ' + token.token, 'content-type': 'application/json' }
    const cookie = 'auth-session=' + signSession({ tenantId: tenant.id, storeId: store.id, userId: owner.id, role: 'OWNER' })
    assert.equal((await fetch(source+'/grant', { method:'POST',headers:requestHeaders })).status,403)
    const plane=await ownerDb.v3PrintControlPlane.create({data:{
      tenantId:tenant.id,storeId:store.id,ownerDeviceId:device.id,ownerEpoch:1,mode:'V3_ACTIVE',
      leaseId:randomUUID(),leaseExpiresAt:new Date(Date.now()+300_000),
    }})
    const shiftStart = new Date(Date.now()-3_600_000).toISOString()
    function mint(endpoint: string, shift = shiftStart, rate = '4200') {
      return fetch(source+'/grant', {method:'POST',headers:{...requestHeaders,cookie,
        'x-eshop-m1-front-endpoint':endpoint,'x-eshop-m1-shift-start':shift,'x-eshop-m1-cash-rate':rate}})
    }
    const minted = await mint('192.168.77.1:9100')
    const issued = await minted.json()
    assert.equal(minted.status,200,JSON.stringify(issued))
    const claims = JSON.parse(Buffer.from(issued.signed.split('.')[1],'base64url').toString())
    const scope = { tenantId:tenant.id, storeId:store.id, deviceId:device.id }
    const signedFront=verifyRetailFrontPermit(issued.front,scope,device.tokenVersion,issued.serverAt)
    assert.ok(signedFront)
    const permit=signedFront.permitId
    assert.equal(issued.catalog.khrExchangeRate,4200)
    const id = 'm1-' + randomUUID()
    const fact = { ...scope, contractVersion:1, transactionId:id, receiptNo:id, operatorId:owner.id,
      grantId:claims.id, catalogVersion:claims.catalogVersion, shiftId:claims.shiftId, ruleVersion: claims.ruleVersion,
      occurredAt:new Date().toISOString(), currency:'USD', totalMinor:652,
      cash:{ method:'CASH',tenderCurrency:'USD',dueTenderMinor:652,tenderedMinor:700,changeMinor:48,settledMinor:652,exchangeRate:null },
      lines:[{ productId:product.id,barcode:product.barcode,name:product.name,spec:null,unit:'MAIN',unitName:'piece',
        quantityHundredths:100,conversionFactor:1,baseQuantityHundredths:100,unitPriceMinor:652,lineTotalMinor:652 }],
    }
    const submit = (request: unknown) => fetch(source+'/admit', { method:'POST',headers:requestHeaders, body:JSON.stringify(request) })
    const sendable = prepareCashFact(fact, scope)
    await ownerDb.product.update({ where:{id:product.id}, data:{name:'Changed after issuance',sellPrice:'99.99'} })
    const results = await Promise.all([submit({body:sendable.body,hash:sendable.fingerprint}),submit({body:sendable.body,hash:sendable.fingerprint})])
    for (const result of results) assert.equal(result.status,200,await result.text())
    const mutation = prepareCashFact({...fact,cash:{...fact.cash,tenderedMinor:800,changeMinor:148}}, scope)
    assert.equal((await submit({body:mutation.body,hash:mutation.fingerprint})).status,409)
    const replay = await fetch(source+'/admit?transactionId='+id, {headers:requestHeaders})
    assert.deepEqual(await replay.json(),{ok:true,contentHash:sendable.fingerprint,disposition:'ACCEPTED',orderNo:id,reason:null})
    const checkpoint = await fetch(source + '/admit?checkpoint=1', { headers: requestHeaders })
    assert.deepEqual(await checkpoint.json(), { ok: true, receipts: [{ transactionId: id, fingerprint: sendable.fingerprint }] })
    const nextCheckpoint = await fetch(source + '/admit?checkpoint=1&after=' + id, { headers: requestHeaders })
    assert.deepEqual(await nextCheckpoint.json(), { ok: true, receipts: [] })
    assert.equal((await fetch(source + '/admit?checkpoint=1')).status, 401)
    const sales = await ownerDb.saleRecord.findMany({where:{ orderNo:id }})
    assert.equal(sales.length,1)
    assert.equal(sales[0].productNameSnapshot,'Original signed name')
    assert.equal(sales[0].lineAmount.toFixed(2),'6.52')
    assert.equal(await ownerDb.paymentIntent.count({where:{orderNo:id,status:'PAID',paymentMethod:'CASH'}}),1)
    const [times] = await ownerDb.$queryRaw<{ occurred_ms: bigint; pinned: boolean }[]>`SELECT
      floor(extract(epoch FROM a."occurredAt")*1000)::bigint AS occurred_ms,
      a."inventoryEpoch" = n."salesEnabledAt" AS pinned
      FROM public."RetailCashAdmission" a JOIN public."NativeInventoryStore" n
      ON n."tenantId" = a."tenantId" AND n."storeId" = a."storeId" WHERE a."orderNo"=${id}`
    assert.equal(Number(times.occurred_ms),Date.parse(fact.occurredAt))
    assert.equal(times.pinned,true)
    assert.equal((await ownerDb.nativeInventoryItem.findUniqueOrThrow({where:{tenantId_storeId_id:{
      tenantId:tenant.id,storeId:store.id,id:inventory.id,
    }}})).onHand.toFixed(2),'99.00')
    assert.equal(await ownerDb.nativeInventoryMovement.count({where:{tenantId:tenant.id,storeId:store.id,type:'SALE'}}),1)
    console.log('PASS real HTTP issuer rejects missing staff session; concurrent receipt, signed historical price/name, duplicate shape conflict, readback, one payment and exactly one existing-trigger stock movement')
    const offset = 7 * 3_600_000
    const businessMidnight = new Date(Date.now() + offset).setUTCHours(0, 0, 0, 0) - offset
    const historicalOrder = 'm1-' + randomUUID()
    const historicalAt = businessMidnight - 180_000
    const historicalGrant = { ...claims, id:randomUUID(), shiftId:'m1-fixture-closed-shift',
      notBefore:historicalAt-600_000, notAfter:businessMidnight+1_800_000 }
    const historicalPayload = Buffer.from(JSON.stringify(historicalGrant)).toString('base64url')
    const historicalSignature = sign(null, Buffer.from('eshop-m1-retail-cash.v1.local-m1-test.' + historicalPayload), issuer.privateKey)
    await ownerDb.operationLog.create({data:{ id:historicalGrant.id, tenantId:tenant.id,storeId:store.id,userId:owner.id,
      actionType:'M1_RETAIL_CASH_GRANT_ISSUED',targetType:'DesktopDevice',targetId:device.id,status:'SUCCESS',
      payloadSnapshot:{ signed:'local-m1-test.'+historicalPayload+'.'+historicalSignature.toString('base64url'),
        catalog:issued.catalog, shiftId:historicalGrant.shiftId, notBefore:historicalGrant.notBefore,
        inventoryEpoch:new Date(historicalAt-900_000).toISOString() } }})
    const older = prepareCashFact({...fact,transactionId:historicalOrder,receiptNo:historicalOrder,
      occurredAt:new Date(historicalAt).toISOString(),grantId:historicalGrant.id,shiftId:historicalGrant.shiftId},scope)
    const uploadOld = await submit({body:older.body,hash:older.fingerprint})
    assert.equal(uploadOld.status,200,await uploadOld.text())
    const [historic] = await ownerDb.$queryRaw<{ shiftId:string; occurred_ms:bigint; received_ms:bigint }[]>`SELECT
      "shiftId",floor(extract(epoch FROM "occurredAt")*1000)::bigint AS occurred_ms,
      floor(extract(epoch FROM "receivedAt")*1000)::bigint AS received_ms
      FROM public."RetailCashAdmission" WHERE "orderNo"=${historicalOrder}`
    assert.equal(historic.shiftId,historicalGrant.shiftId)
    assert.equal(Number(historic.occurred_ms),historicalAt)
    assert.ok(Number(historic.received_ms)>=businessMidnight)
    assert.equal(await ownerDb.nativeInventoryMovement.count({where:{tenantId:tenant.id,storeId:store.id,type:'SALE'}}),1)
    console.log('PASS historical receipt crosses Cambodia day and shift, preserves both timestamps, and cannot deduct against a new inventory epoch')
    const executionId=randomUUID()
    const printJobId='network:'+createHash('sha256').update(canonicalV3PrintEffectKey(id,'FRONT')).digest('hex')
    const printerReport={permitId:permit,orderNo:id,executionId,printJobId,ownerEpoch:plane.ownerEpoch,
      outcome:'CROSSING_UNKNOWN',reportVersion:1}
    const report = (data: unknown) => fetch(source+'/print-report',{method:'POST',headers:requestHeaders,body:JSON.stringify(data)})
    const firstReport=await report(printerReport)
    assert.equal(firstReport.status,200,await firstReport.text())
    assert.equal((await report(printerReport)).status,200)
    assert.equal((await report({...printerReport,outcome:'CROSSED'})).status,409)
    assert.equal((await report({...printerReport,outcome:'CROSSED',reportVersion:2})).status,200)
    await assert.rejects(ownerDb.eshopTrayPrintJob.create({ data:{
      tenantId:tenant.id,storeId:store.id,idempotencyKey:printJobId,requestHash:'b'.repeat(64),
      schemaVersion:2,payload:{order:{orderNo:id}},expiresAt:new Date(Date.now()+5000),
    }}),/M1_FRONT_ORIGINAL_IS_TERMINAL_OWNED/)
    console.log('PASS signed DB-bound FRONT issuance, separately sequenced report, immutable duplicate content, and Cloud ORIGINAL rejected')
    await ownerDb.v3PrintControlPlane.update({where:{id:plane.id},data:{leaseExpiresAt:new Date(Date.now()-1_000)}})
    const expired = await ownerDb.v3PrintControlPlane.findUniqueOrThrow({where:{id:plane.id}})
    assert.ok(expired.leaseId)
    const recovered=await recoverExpiredSelfV3Authority(prisma,{ ...scope, ownerEpoch:expired.ownerEpoch,
      stateVersion:expired.stateVersion,leaseId:expired.leaseId })
    assert.ok(recovered.ok,JSON.stringify(recovered))
    assert.notEqual(recovered.value.controlPlane.leaseId,expired.leaseId)
    assert.equal(recovered.value.controlPlane.ownerEpoch,plane.ownerEpoch)
    const renewal = await (await mint('192.168.77.1:9100')).json()
    const renewedPrint = verifyRetailFrontPermit(renewal.front,scope,device.tokenVersion,renewal.serverAt)
    assert.equal(renewedPrint?.permitId,permit)
    const claimsOf = (packet: {signed: string}) => JSON.parse(Buffer.from(packet.signed.split('.')[1],'base64url').toString())
    assert.equal(claimsOf(renewal).shiftId,claims.shiftId)
    const alternate = await (await mint('192.168.77.2:9100', new Date().toISOString(),'4100')).json()
    assert.equal(alternate.front,null)
    assert.notEqual(claimsOf(alternate).shiftId,claims.shiftId)
    console.log('PASS same healthy owner rotates expired lease and refreshes original reservation without changing owner, epoch, target or shift; another endpoint has no original permit')
    const nextToken = createDesktopDeviceToken()
    const next = await ownerDb.desktopDevice.create({data:{
      tenantId:tenant.id,storeId:store.id,installationIdHash:'m1-synthetic-replacement',
      tokenHash:nextToken.tokenHash,tokenIssuedAt:nextToken.tokenIssuedAt,tokenExpiresAt:nextToken.tokenExpiresAt,
    }})
    await ownerDb.computerBinding.create({data:{
      tenantId:tenant.id,storeId:store.id,installationIdHash:'m1-synthetic-replacement-child',
      parentDesktopDeviceId:next.id,identityKind:'DESKTOP_PRINT_CHILD',childActiveSlot:'ACTIVE',
      computerName:'Synthetic replacement',status:'APPROVED',expiresAt:new Date(Date.now()+3600_000),
      claimSecretHash:'synthetic-claim-not-a-token',deviceSecretHash:'synthetic-device-not-a-token',
      credentialStatus:'ACTIVE',credentialActivatedAt:new Date(),credentialExpiresAt:new Date(Date.now()+3600_000),boundAt:new Date(),
    }})
    const ready=await preparePrintReplacementTarget(ownerDb,{tenantId:tenant.id,storeId:store.id,
      deviceId:next.id,tokenVersion:next.tokenVersion})
    assert.ok(ready)
    const init = new URLSearchParams({auth_date:String(Math.floor(Date.now()/1000)),user:JSON.stringify({id:700000001})})
    const key = createHmac('sha256','WebAppData').update(process.env.TELEGRAM_BOT_TOKEN!).digest()
    init.set('hash',createHmac('sha256',key).update([...init.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>k+'='+v).join('\n')).digest('hex'))
    const portal = { 'content-type':'application/json',origin:'http://m1.test.invalid',cookie,'x-telegram-init-data':init.toString() }
    const readback = await fetch(source+'/replace',{headers:portal})
    const { targets } = await readback.json()
    assert.equal(readback.status,200,JSON.stringify(targets))
    const [replacement]=targets
    assert.equal(replacement.retailFrontFence,permit)
    const command = {action:'REPLACE_PRINT_COMPUTER',storeId:store.id,deviceId:next.id,confirmationId:ready.confirmationId,
      expectedStateVersion:replacement.expectedStateVersion,previousDeviceId:device.id,previousEpoch:1,previousDeviceStopped:true}
    const post = (request: unknown) => fetch(source+'/replace',{method:'POST',headers:portal,body:JSON.stringify(request)})
    const missingProof=await post(command); assert.equal(missingProof.status,409,await missingProof.text())
    const physicallyIsolated = {...command,retailIsolation:{permitId:permit,method:'DISCONNECTED_AND_SECURED'}}
    const stillActive=await post(physicallyIsolated)
    assert.equal(stillActive.status,409)
    assert.equal((await stillActive.json()).error,'M1_FRONT_PHYSICAL_FENCE_UNVERIFIED')
    await ownerDb.desktopDevice.update({where:{id:device.id},data:{status:'REVOKED',activeSlot:null,revokedAt:new Date()}})
    await ownerDb.$executeRawUnsafe(`ALTER TABLE public."OperationLog" ADD CONSTRAINT "m1_fixture_reject_handoff" CHECK (message IS DISTINCT FROM 'HANDOFF_CONFIRMED')`)
    try { assert.ok((await post(physicallyIsolated)).status >= 400) }
    finally { await ownerDb.$executeRawUnsafe('ALTER TABLE public."OperationLog" DROP CONSTRAINT "m1_fixture_reject_handoff"') }
    assert.equal((await ownerDb.v3PrintControlPlane.findUniqueOrThrow({where:{id:plane.id}})).ownerDeviceId,device.id)
    assert.equal(await ownerDb.operationLog.count({where:{actionType:'M1_RETAIL_FRONT_FENCE'}}),0)
    const switched=await post(physicallyIsolated)
    const newOwner=await switched.json()
    assert.equal(switched.status,200,JSON.stringify(newOwner))
    assert.deepEqual(newOwner,{ok:true,ownerDeviceId:next.id,epoch:2})
    assert.equal(await ownerDb.operationLog.count({where:{actionType:'M1_RETAIL_FRONT_FENCE'}}),1)
    assert.equal(await ownerDb.eshopTrayPrintJob.count({where:{tenantId:tenant.id,storeId:store.id}}),0)
    console.log('PASS existing OWNER-presence route: physical proof required, active old terminal denied, failed audit rolls back, revoked isolated terminal hands off atomically without replay')

    assert.equal((await submit({body:sendable.body,hash:sendable.fingerprint})).status,403)
    console.log('PASS revoked device cannot use HTTP admission')

    function retiredFact(changes = {}) {
      const number = 'm1-' + randomUUID()
      const recoveryFact = prepareCashFact({ ...fact, receiptNo: number, transactionId: number, ...changes }, scope)
      return { body: recoveryFact.body, hash: recoveryFact.fingerprint, deviceId: device.id,
        confirmation: 'ORIGINAL_CASH_AND_CUSTODY_RECONCILED', evidenceRef: 'AUDIT-FIXTURE-0001' }
    }
    const recover = (payload: unknown, headers = portal) =>
      fetch(source + '/recover', { method: 'POST', headers, body: JSON.stringify(payload) })
    const legal = retiredFact()
    const archive = await ownerDb.operationLog.findUniqueOrThrow({ where: { id: claims.id } })
    assert.ok(archive.payloadSnapshot && typeof archive.payloadSnapshot === 'object')
    const historical = archive.payloadSnapshot as { signed: string }
    const [kid, encoded, signed] = historical.signed.split('.')
    const changedVersion = { ...JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')), tokenVersion: device.tokenVersion + 1 }
    const altered = [kid, Buffer.from(JSON.stringify(changedVersion)).toString('base64url'), signed].join('.')
    await ownerDb.operationLog.update({ where: { id: claims.id }, data: { payloadSnapshot: { ...historical, signed: altered } } })
    try {
      const denial = await recover(legal)
      assert.equal(denial.status, 409)
      assert.equal((await denial.json()).error, 'M1_CASH_HISTORY_UNVERIFIED')
    } finally {
      await ownerDb.operationLog.update({ where: { id: claims.id }, data: { payloadSnapshot: historical } })
    }
    assert.equal((await recover(legal, { ...portal, 'x-telegram-init-data': '' })).status, 403)
    assert.equal((await recover(legal, { ...portal, origin: 'http://other.test.invalid' })).status, 403)
    assert.equal((await recover({ ...legal, confirmation: '' })).status, 400)
    assert.equal((await recover({ ...legal, deviceId: next.id })).status, 400)
    const cutoff = await ownerDb.desktopDevice.findUniqueOrThrow({ where: { id: device.id } })
    assert.equal((await recover(retiredFact({ occurredAt: cutoff.revokedAt!.toISOString() }))).status, 403)
    assert.equal((await fetch(source + '/admit?checkpoint=1', { headers: requestHeaders })).status, 403)
    const recoveryOrder = JSON.parse(legal.body).transactionId
    const collision = prepareCashFact({ ...JSON.parse(legal.body),
      cash: { ...fact.cash, tenderedMinor: 800, changeMinor: 148 } }, scope)
    const inventoryBefore = await ownerDb.nativeInventoryMovement.count({ where: { tenantId: tenant.id, storeId: store.id, type: 'SALE' } })
    for (const result of await Promise.all([recover(legal), recover(legal)])) {
      assert.equal(result.status, 200, await result.text())
    }
    assert.equal((await recover({ ...legal, body: collision.body, hash: collision.fingerprint })).status, 409)
    assert.equal(await ownerDb.saleRecord.count({ where: { orderNo: recoveryOrder } }), 1)
    assert.equal(await ownerDb.paymentIntent.count({ where: { orderNo: recoveryOrder, status: 'PAID' } }), 1)
    assert.equal(await ownerDb.operationLog.count({ where: { requestId: recoveryOrder, actionType: 'M1_RETIRED_CASH_ADMITTED' } }), 1)
    assert.equal(await ownerDb.nativeInventoryMovement.count({ where: { tenantId: tenant.id, storeId: store.id, type: 'SALE' } }), inventoryBefore + 1)
    assert.equal(await ownerDb.eshopTrayPrintJob.count({ where: { tenantId: tenant.id, storeId: store.id } }), 0)
    assert.equal((await ownerDb.desktopDevice.findUniqueOrThrow({ where: { id: device.id } })).status, 'REVOKED')
    assert.equal((await ownerDb.v3PrintControlPlane.findUniqueOrThrow({ where: { id: plane.id } })).ownerDeviceId, next.id)

    const interrupted = retiredFact()
    await ownerDb.$executeRawUnsafe(`ALTER TABLE public."OperationLog" ADD CONSTRAINT "m1_fixture_reject_recovery" CHECK ("actionType" <> 'M1_RETIRED_CASH_ADMITTED') NOT VALID`)
    try { assert.ok((await recover(interrupted)).status >= 400) }
    finally { await ownerDb.$executeRawUnsafe('ALTER TABLE public."OperationLog" DROP CONSTRAINT "m1_fixture_reject_recovery"') }
    assert.equal(await ownerDb.saleRecord.count({ where: { orderNo: JSON.parse(interrupted.body).transactionId } }), 0)
    assert.equal(await ownerDb.paymentIntent.count({ where: { orderNo: JSON.parse(interrupted.body).transactionId } }), 0)
    assert.equal(await ownerDb.nativeInventoryMovement.count({ where: { tenantId: tenant.id, storeId: store.id, type: 'SALE' } }), inventoryBefore + 1)
    console.log('PASS cloud witness scope and cursor; archived retired CASH admits once with one inventory effect and no printing; missing presence, wrong origin, altered signed tokenVersion, cutoff, conflict and atomic audit failure denied')
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    await prisma.$disconnect()
  }
}

void main().catch(error => {console.error(error);process.exitCode=1}).finally(() => ownerDb.$disconnect())
