import '../scripts/test/require-test-database.cjs';
import { readdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { signSession } from '../lib/session';
import { authorizeStaff, staffCsrf } from '../lib/tablet/staff-auth';
import net from 'node:net';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import * as dining from '../lib/dine-in/commands';
import { staffSummary } from '../lib/tablet/queries';
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { NextRequest } from 'next/server';
import { prisma } from '../lib/prisma';
import { createDevice, claimDevice, deviceAction, requestDeviceByStoreCode, storePairingSetupExpired } from '../lib/tablet/pairing';
import { authenticateDevice } from '../lib/tablet/auth';
import { updatePolicy, loadPolicy, handoffMode } from '../lib/tablet/policy';
import { menu } from '../lib/tablet/catalog';
import { startSession, resolveSession, handoffGrant, endSession } from '../lib/tablet/sessions';
import { resolveTable } from '../lib/tablet/tables';
import { receiveSubmission, lookupSubmission } from '../lib/tablet/submission';
import { acceptSubmission, resolveAcceptance, rejectSubmission } from '../lib/tablet/acceptance';
import { hash, randomToken, sign } from '../lib/tablet/crypto';
import { submissionBody } from '../lib/tablet/contracts';
import type { Staff } from '../lib/tablet/staff-auth';
const url = process.env.TABLET_TEST_DATABASE_URL;
function localOnly() { assert.ok(url, 'TABLET_TEST_DATABASE_URL required: no implicit production fallback'); const u = new URL(url); assert.ok(['127.0.0.1', 'localhost'].includes(u.hostname) && u.pathname === '/tablet_order_test'); assert.equal(process.env.DATABASE_URL, url); }
test('real PostgreSQL: independent device, single saved submission, receipt fences and session barriers', async (t) => {
    localOnly();
    const pool = new pg.Pool({ connectionString: url, max: 4 }), suffix = randomUUID(), scope = { tenantId: `tablet-test-${suffix}`, storeId: `tablet-store-${suffix}` }, actorId = `tablet-owner-${suffix}`;
    try {
        await prisma.tenant.create({ data: { id: scope.tenantId, name: 'SYNTHETIC TABLET TEST' } });
        const store = await prisma.store.create({ data: { id: scope.storeId, tenantId: scope.tenantId, code: `T${suffix}`, name: 'SYNTHETIC TABLET TEST', businessType: 'FOOD', currencyCode: 'USD', checkoutMode: 'DEFERRED_PAYMENT' } });
        await prisma.user.create({ data: { id: actorId, tenantId: scope.tenantId, username: actorId, displayName: 'Synthetic owner', role: 'OWNER' } });
        const s = { store, scope, actor: { userId: actorId, source: 'ACCOUNT', role: 'OWNER' }, auth: { tenantId: scope.tenantId, storeId: scope.storeId, operatorUserId: actorId, storeCode: store.code, role: 'OWNER', source: 'ACCOUNT' } } as Staff;
        const table = await prisma.diningTable.create({ data: { ...scope, name: 'TEST ROOM', areaKind: 'ROOM' } });
        const product = await prisma.product.create({ data: { tenantId: scope.tenantId, barcode: suffix, name: 'TEST DISH', spec: 'TEST', sellPrice: '12.35' } });
        const pair = await createDevice(s, 'Synthetic reusable tablet'), claim = await claimDevice(pair.handle, pair.code);
        const req = () => new NextRequest('https://elifekh.com/api/tablet/bootstrap', { headers: { cookie: `__Secure-eshop-tablet=${claim.token}` } });
        let auth = await authenticateDevice(req(), true);
        assert.equal(auth.device.status, 'APPROVAL_PENDING');
        await assert.rejects(() => authenticateDevice(req()), /DEVICE_UNAUTHORIZED/);
        const version = (await pool.query('SELECT "updatedAt" FROM "TabletDevice" WHERE id=$1', [pair.deviceId])).rows[0].updatedAt.toISOString();
        const approval = { actionKey: randomUUID(), action: 'APPROVE', expectedVersion: version, fingerprint: claim.fingerprint };
        await deviceAction(s, pair.deviceId, approval);
        const receipt = await deviceAction(s, pair.deviceId, approval);
        assert.equal(receipt.actionKey, approval.actionKey);
        await assert.rejects(() => deviceAction(s, pair.deviceId, { ...approval, fingerprint: 'different' }), /RESOLUTION_CONTENT_CONFLICT/);
        await updatePolicy(prisma, scope, s.actor, { expectedVersion: '1', entryEnabled: true, acceptanceEnabled: true, code: '38290574' });
        auth = await authenticateDevice(req());
        const bindingVersion=(await pool.query('SELECT "updatedAt" FROM "TabletDevice" WHERE id=$1',[pair.deviceId])).rows[0].updatedAt.toISOString();
        await deviceAction(s,pair.deviceId,{actionKey:randomUUID(),action:'PREBIND',expectedVersion:bindingVersion,expectedSessionId:auth.device.currentSessionId,expectedBindingVersion:auth.device.bindingVersion.toString(),tableId:table.id});
        auth=await authenticateDevice(req());
        await startSession(auth, auth.device.currentSessionId, auth.device.sessionSeq.toString());
        auth = await authenticateDevice(req());
        const resolved = await resolveTable(prisma, auth.device, { tableId: table.id }, 'https://elifekh.com', store.code);
        const item = { productId: product.id, quantity: 2, displayedUnitPrice: '12.35', quoteToken: sign('product-quote', { ...scope, productId: product.id, baseName: product.name, spec: product.spec, unitPrice: '12.35', sessionId: auth.device.currentSessionId, sessionSeq: auth.device.sessionSeq.toString() }) };
        const body = submissionBody({ protocol: 1, key: randomUUID(), sessionId: auth.device.currentSessionId, seq: auth.device.sessionSeq.toString(), context: resolved.context, lang: 'zh', catalogRevision: 'test', items: [item] });
        let received: Awaited<ReturnType<typeof receiveSubmission>>;
        await t.test('concurrent same-key same-content writes produce one immutable request; different content conflicts', async () => {
            const results = await Promise.all([receiveSubmission(auth, body), receiveSubmission(auth, body), receiveSubmission(auth, body)]);
            received = results[0];
            assert.ok(results.every(x => x.receipt.id === received.receipt.id));
            assert.equal(received.receipt.quote?.total, '24.70');
            assert.equal(results[0].outcome, 'RECEIVED');
            await assert.rejects(() => receiveSubmission(auth, { ...body, items: [{ ...item, quantity: 3 }] }), /KEY_CONTENT_CONFLICT/);
            const second = await receiveSubmission(auth, { ...body, key: randomUUID() });
            assert.equal(second.outcome, 'FAILED');
            assert.equal(second.receipt.state, 'SEALED');
            assert.equal((await pool.query('SELECT count(*)::int n FROM "TabletSubmission" WHERE "deviceId"=$1 AND "receivedAt" IS NOT NULL', [pair.deviceId])).rows[0].n, 1);
            await assert.rejects(() => pool.query('UPDATE "TabletSubmission" SET "payloadHash"=$1 WHERE id=$2', ['a'.repeat(64), received.receipt.id]), /IDENTITY_IMMUTABLE/);
        });
        await t.test('installed core rejects a tablet prefix without a trusted checkpoint before sales',async()=>{
            assert.equal(Reflect.get(dining,'TABLET_CHECKPOINT_PROTOCOL'),1);
            const before=await prisma.diningBatch.count({where:scope});
            await assert.rejects(()=>dining.addOrderBatch(prisma,scope,{userId:actorId,role:'OWNER'},{store:{code:store.code,printKitchenTicket:true},mealId:'not-created',requestKey:'tablet.'+randomUUID(),items:[{barcode:product.barcode,quantity:1}]}),/REQUEST_KEY_REQUIRED/);
            assert.equal(await prisma.diningBatch.count({where:scope}),before);
        });
        await t.test('server handoff grant retains saved pending request and persistent table binding',async()=>{
            const grant=await handoffGrant(auth,body.sessionId,body.seq,'38290574');
            await assert.rejects(()=>endSession(auth,{sessionId:body.sessionId,seq:body.seq,resolutionKey:randomUUID(),discardDraftConfirmed:false},grant),/CHECK_REQUIRED/);
            const result=await endSession(auth,{sessionId:body.sessionId,seq:body.seq,resolutionKey:randomUUID(),discardDraftConfirmed:true},grant);
            assert.notEqual(result.newSessionId,body.sessionId);
            const fresh=await authenticateDevice(req());assert.equal(fresh.device.preboundTableId,table.id);assert.equal(fresh.device.sessionState,'IDLE');
            assert.equal((await pool.query('SELECT state FROM "TabletSubmission" WHERE id=$1',[received.receipt.id])).rows[0].state,'PENDING');
        });
        await t.test('lost acceptance fence receipt is safely recovered with the same key and content only', async () => {
            const input = { resolutionKey: randomUUID(), action: 'FENCE_UNCONFIRMED_ACCEPT' as const, reason: 'SYNTHETIC lost receipt' };
            const [a, b] = await Promise.all([resolveAcceptance(s, received.receipt.id, input), resolveAcceptance(s, received.receipt.id, input)]);
            assert.equal(a.receiptId, b.receiptId);
            assert.equal(a.outcome, 'NOT_ACCEPTED_FENCED');
            await assert.rejects(() => resolveAcceptance(s, received.receipt.id, { ...input, reason: 'different' }), /RESOLUTION_CONTENT_CONFLICT/);
            assert.equal((await pool.query('SELECT count(*)::int n FROM "OperationLog" WHERE "targetId"=$1 AND "requestId"=$2', [received.receipt.id, input.resolutionKey])).rows[0].n, 1);
            const terminal = await rejectSubmission(s, received.receipt.id, 'another reject');
            assert.equal(terminal.state, 'REJECTED');
        });
        await t.test('session fence waits for device lock, rotates once, preserves requests and rejects old-session replay', async () => {
            const blocker = await pool.connect();
            await blocker.query('BEGIN');
            await blocker.query('SELECT id FROM "TabletDevice" WHERE id=$1 FOR UPDATE', [pair.deviceId]);
            const input = { oldSessionId: auth.device.currentSessionId, seq: auth.device.sessionSeq.toString(), resolutionKey: randomUUID(), reason: 'SYNTHETIC reconciliation', checked: true as const };
            let completed = false;
            const resolving = resolveSession(s, pair.deviceId, input).then(r => { completed = true; return r; });
            await new Promise(r => setTimeout(r, 70));
            assert.equal(completed, false);
            await blocker.query('COMMIT');
            blocker.release();
            const a = await resolving, b = await resolveSession(s, pair.deviceId, input);
            assert.equal(a.receiptId, b.receiptId);
            assert.notEqual(a.newSessionId, input.oldSessionId);
            assert.equal((await lookupSubmission(auth, body.key, received.receipt.payloadHash)).receipt?.state, 'REJECTED');
            await assert.rejects(() => receiveSubmission(auth, body), /SESSION_FENCED/);
            assert.equal((await pool.query('SELECT count(*)::int n FROM "TabletSubmission" WHERE "deviceId"=$1', [pair.deviceId])).rows[0].n, 2);
        });
        await t.test('fence transaction rollback leaves no receipt; exact manual replay closes once and fences stale device actions', async () => {
            const next = await authenticateDevice(req()), input = { oldSessionId: next.device.currentSessionId, seq: next.device.sessionSeq.toString(), resolutionKey: randomUUID(), reason: 'SYNTHETIC failed fence recovery', checked: true as const };
            const version = (await pool.query('SELECT "updatedAt" FROM "TabletDevice" WHERE id=$1', [pair.deviceId])).rows[0].updatedAt.toISOString();
            const name = 'tablet_test_abort_' + suffix.replaceAll('-', '').slice(0, 12), connection = await pool.connect();
            try {
                await connection.query(`CREATE FUNCTION public."${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SYNTHETIC_TABLET_ABORT'; END $$; CREATE TRIGGER "${name}" BEFORE INSERT ON public."OperationLog" FOR EACH ROW WHEN (NEW."requestId"='${input.resolutionKey}') EXECUTE FUNCTION public."${name}"()`);
                await assert.rejects(() => resolveSession(s, pair.deviceId, input), /SYNTHETIC_TABLET_ABORT/);
                assert.equal((await connection.query('SELECT "currentSessionId" FROM "TabletDevice" WHERE id=$1', [pair.deviceId])).rows[0].currentSessionId, input.oldSessionId);
                assert.equal((await connection.query('SELECT count(*)::int n FROM "OperationLog" WHERE "requestId"=$1', [input.resolutionKey])).rows[0].n, 0);
            }
            finally {
                await connection.query(`DROP TRIGGER IF EXISTS "${name}" ON public."OperationLog"; DROP FUNCTION IF EXISTS public."${name}"()`);
                connection.release();
            }
            const first = await resolveSession(s, pair.deviceId, input), replay = await resolveSession(s, pair.deviceId, input);
            assert.equal(first.receiptId, replay.receiptId);
            assert.equal(typeof first.deviceVersionAfter,'string');assert.ok(String(first.deviceVersionAfter) > version);
            await assert.rejects(() => deviceAction(s, pair.deviceId, { actionKey: randomUUID(), action: 'RENAME', name: 'late action', expectedVersion: version }), /DEVICE_CHANGED/);
            assert.equal((await pool.query('SELECT count(*)::int n FROM "OperationLog" WHERE "requestId"=$1', [input.resolutionKey])).rows[0].n, 1);
        });
        await t.test('cross-store table and revocation fail closed', async () => {
            const nextAuth = await authenticateDevice(req());
            await assert.rejects(() => resolveTable(prisma, nextAuth.device, { tableId: 'other-store-table' }, 'https://elifekh.com', store.code));
            const version = (await pool.query('SELECT "updatedAt" FROM "TabletDevice" WHERE id=$1', [pair.deviceId])).rows[0].updatedAt.toISOString();
            await deviceAction(s, pair.deviceId, { actionKey: randomUUID(), action: 'REVOKE', expectedVersion: version });
            await assert.rejects(() => authenticateDevice(req()), /DEVICE_UNAUTHORIZED/);
        });
    }
    finally {
        await pool.end();

    }
});

after(async()=>{await prisma.$disconnect()});

test('installed checkpoint: real PostgreSQL acceptance, locks, checkout and request isolation',async t=>{
 localOnly();assert.equal(Reflect.get(dining,'TABLET_CHECKPOINT_PROTOCOL'),1)
 const pool=new pg.Pool({connectionString:url,max:6}),tag=randomUUID(),scope={tenantId:'tablet-integrated-'+tag,storeId:'tablet-integrated-store-'+tag}
 await prisma.tenant.create({data:{id:scope.tenantId,name:'SYNTHETIC INTEGRATION'}})
 const store=await prisma.store.create({data:{id:scope.storeId,tenantId:scope.tenantId,code:'I'+tag,name:'SYNTHETIC INTEGRATION',businessType:'FOOD',currencyCode:'USD',checkoutMode:'DEFERRED_PAYMENT',printKitchenTicket:true}})
 const user=await prisma.user.create({data:{tenantId:scope.tenantId,username:'owner-'+tag,displayName:'SYNTHETIC',role:'OWNER'}})
 const actor={userId:user.id,role:'OWNER' as const},s={store,scope,actor:{...actor,source:'ACCOUNT'},auth:{...scope,storeCode:store.code,operatorUserId:user.id,role:'OWNER',source:'ACCOUNT'}} as Staff
 const products=await Promise.all(Array.from({length:100},(_,i)=>prisma.product.create({data:{tenantId:scope.tenantId,barcode:tag+'-'+i,name:'SYNTHETIC '+i,spec:null,sellPrice:'1.25',printKitchenTicket:true}})))
 await prisma.$executeRaw`INSERT INTO "TabletStorePolicy" (id,"tenantId","storeId","entryEnabled","acceptanceEnabled") VALUES (${randomUUID()}::uuid,${scope.tenantId},${scope.storeId},true,true)`
 const elapsed:number[]=[]
 async function table(){return prisma.diningTable.create({data:{...scope,name:'T-'+randomUUID(),areaKind:'HALL'}})}
 async function opened(tableId:string){return dining.openMeal(prisma,scope,actor,{tableId,guestCount:2,requestKey:'open-'+randomUUID(),newBusinessBlockers:[]})}
 async function request(tableId:string,count=1){
  const d=await createDevice(s,'SYNTHETIC '+randomUUID()),c=await claimDevice(d.handle,d.code)
  const req=()=>new NextRequest('https://elifekh.com/api/tablet/bootstrap',{headers:{cookie:`__Secure-eshop-tablet=${c.token}`}})
  const version=(await pool.query('SELECT "updatedAt" FROM "TabletDevice" WHERE id=$1',[d.deviceId])).rows[0].updatedAt.toISOString()
  await deviceAction(s,d.deviceId,{actionKey:randomUUID(),action:'APPROVE',expectedVersion:version,fingerprint:c.fingerprint})
  let auth=await authenticateDevice(req());await startSession(auth,auth.device.currentSessionId,auth.device.sessionSeq.toString());auth=await authenticateDevice(req())
  const ctx=await resolveTable(prisma,auth.device,{tableId},'https://elifekh.com',store.code),items=products.slice(0,count).map(p=>({productId:p.id,quantity:1,displayedUnitPrice:p.sellPrice.toFixed(2),quoteToken:sign('product-quote',{...scope,productId:p.id,baseName:p.name,spec:p.spec,unitPrice:p.sellPrice.toFixed(2),sessionId:auth.device.currentSessionId,sessionSeq:auth.device.sessionSeq.toString()})}))
  const body=submissionBody({protocol:1,key:randomUUID(),sessionId:auth.device.currentSessionId,seq:auth.device.sessionSeq.toString(),context:ctx.context,lang:'zh',catalogRevision:'integration',items}),saved=await receiveSubmission(auth,body);assert.equal(saved.outcome,'RECEIVED')
  return{auth,body,saved,deviceId:d.deviceId,req}
 }
 const input=(r:Awaited<ReturnType<typeof request>>,mealId:string)=>({attemptId:randomUUID(),payloadHash:r.saved.receipt.payloadHash,mealId,unopenedAtSubmitAcknowledged:true,overdueAcknowledged:true,revokedDeviceAcknowledged:true})
 async function rows(r:Awaited<ReturnType<typeof request>>){return(await pool.query('SELECT * FROM "TabletSubmission" WHERE id=$1',[r.saved.receipt.id])).rows[0]}
 async function integrity(r:Awaited<ReturnType<typeof request>>){const row=await rows(r),b=await prisma.diningBatch.findMany({where:{...scope,requestKey:'tablet.'+r.saved.receipt.id}});assert.equal(b.length,row.state==='ACCEPTED'?1:0);if(row.state==='ACCEPTED'){assert.equal(row.acceptedBatchId,b[0].id);assert.equal(row.acceptedMealId,b[0].mealId)}return row}
 try{
 await t.test('V2 store-code binding, repeat application and default handoff stay scoped', async () => {
  const token = randomToken();
  const [first, again] = await Promise.all([requestDeviceByStoreCode(store.code, token), requestDeviceByStoreCode(store.code, token)]);
  assert.deepEqual(first, again);
  const req = new NextRequest('https://elifekh.com/api/tablet/bootstrap', { headers: { cookie: `__Secure-eshop-tablet=${token}` } });
  await assert.rejects(() => authenticateDevice(req), /DEVICE_UNAUTHORIZED/);
  const pending = await authenticateDevice(req, true);
  assert.equal(pending.device.status, 'APPROVAL_PENDING');
  assert.equal(pending.device.tenantId, scope.tenantId);
  const version = (await pool.query('SELECT "updatedAt" FROM "TabletDevice" WHERE id=$1', [first.deviceId])).rows[0].updatedAt.toISOString();
  const approval = { actionKey: randomUUID(), action: 'APPROVE', expectedVersion: version, fingerprint: first.fingerprint };
  await assert.rejects(() => deviceAction({ ...s, auth: { ...s.auth, source: 'DEVICE' }, actor: { ...s.actor, source: 'DEVICE' } }, first.deviceId, approval), /OWNER_REQUIRED/);
  await deviceAction(s, first.deviceId, approval);
  await assert.rejects(() => requestDeviceByStoreCode(store.code, randomToken(), token), /PAIRING_ALREADY_BOUND/);
  const freshToken = randomToken(), fresh = await requestDeviceByStoreCode(store.code, freshToken);
  assert.equal(await storePairingSetupExpired(freshToken), false);
  await pool.query(`UPDATE "TabletDevice" SET "credentialExpiresAt"=clock_timestamp()-interval '1 second' WHERE id=$1`, [fresh.deviceId]);
  assert.equal(await storePairingSetupExpired(freshToken), true);
  const replacement = await requestDeviceByStoreCode(store.code, randomToken(), freshToken);
  assert.notEqual(replacement.deviceId, fresh.deviceId);

  const mixedToken = randomToken(), invite = await createDevice(s, 'SYNTHETIC MIXED PAIRING');
  const competing = await Promise.allSettled([
   requestDeviceByStoreCode(store.code, mixedToken),
   claimDevice(invite.handle, invite.code, mixedToken),
  ]);
  assert.equal(competing.filter(result => result.status === 'fulfilled').length, 1);
  const winner = competing.find(result => result.status === 'fulfilled');
  assert.ok(winner && winner.status === 'fulfilled');
  const matching = await prisma.tabletDevice.findMany({ where: { credentialHash: hash(mixedToken) } });
  assert.deepEqual(matching.map(row => row.id), [winner.value.deviceId]);
  await deviceAction(s, matching[0].id, { actionKey: randomUUID(), action: 'REVOKE', expectedVersion: matching[0].updatedAt.toISOString() });
  assert.equal(await storePairingSetupExpired(mixedToken), true);
  await assert.rejects(() => requestDeviceByStoreCode(store.code, mixedToken), /PAIRING_ALREADY_BOUND/);
  const device = (await authenticateDevice(req)).device;
  await startSession(await authenticateDevice(req), device.currentSessionId, String(device.sessionSeq));
  const auth = await authenticateDevice(req);
  await assert.rejects(() => handoffGrant(auth, device.currentSessionId, String(device.sessionSeq), '123'), /HANDOFF_CODE_INVALID/);
  const grant = await handoffGrant(auth, device.currentSessionId, String(device.sessionSeq), '000');
  const end = await endSession(auth, { sessionId: device.currentSessionId, seq: String(device.sessionSeq), resolutionKey: randomUUID(), discardDraftConfirmed: true }, grant);
  assert.notEqual(end.newSessionId, device.currentSessionId);
  const beforePolicy = await loadPolicy(prisma, scope);
  await updatePolicy(prisma, scope, s.actor, { expectedVersion: String(beforePolicy.version), code: null });
  const idle = (await authenticateDevice(req)).device;
  await startSession(await authenticateDevice(req), idle.currentSessionId, String(idle.sessionSeq));
  const active = await authenticateDevice(req);
  await assert.rejects(() => handoffGrant(active, idle.currentSessionId, String(idle.sessionSeq), '000'), /HANDOFF_UNAVAILABLE/);
  const revoked = await loadPolicy(prisma, scope);
  await updatePolicy(prisma, scope, s.actor, { expectedVersion: String(revoked.version), entryEnabled: true });
  const stillRevoked = await loadPolicy(prisma, scope);
  assert.equal(handoffMode(stillRevoked), 'DISABLED');
  assert.equal(stillRevoked.handoffCodeVersion, revoked.handoffCodeVersion);
  await assert.rejects(() => updatePolicy(prisma, scope, s.actor, { expectedVersion: String(revoked.version), restoreDefaultHandoff: true }), /POLICY_CHANGED/);
  await updatePolicy(prisma, scope, s.actor, { expectedVersion: String(stillRevoked.version), code: '123' });
  const custom = await loadPolicy(prisma, scope);
  assert.equal(handoffMode(custom), 'CUSTOM');
  const seq = String(idle.sessionSeq);
  const oldGrant = await handoffGrant(active, idle.currentSessionId, seq, '123');
  await assert.rejects(() => handoffGrant(active, idle.currentSessionId, seq, '000'), /HANDOFF_CODE_INVALID/);
  await updatePolicy(prisma, scope, s.actor, { expectedVersion: String(custom.version), restoreDefaultHandoff: true });
  const restored = await loadPolicy(prisma, scope);
  assert.equal(handoffMode(restored), 'DEFAULT');
  assert.equal(restored.handoffCodeVersion, custom.handoffCodeVersion + 1);
  const endBody = { sessionId: idle.currentSessionId, seq, resolutionKey: randomUUID(), discardDraftConfirmed: true };
  await assert.rejects(() => endSession(active, endBody, oldGrant), /HANDOFF_GRANT_INVALID/);
  // The wrong default code tried before the reset still counts on this device.
  for (let attempt = 0; attempt < 4; attempt++)
    await assert.rejects(async () => handoffGrant(await authenticateDevice(req), idle.currentSessionId, seq, '123'), /HANDOFF_CODE_INVALID/);
  await assert.rejects(async () => handoffGrant(await authenticateDevice(req), idle.currentSessionId, seq, '000'), /HANDOFF_LOCKED/);
  await pool.query('UPDATE "TabletDevice" SET "handoffLockedUntil"=clock_timestamp()-interval \'1 second\' WHERE id=$1', [active.device.id]);
  const restoredGrant = await handoffGrant(await authenticateDevice(req), idle.currentSessionId, seq, '000');
  const restoredEnd = await endSession(active, endBody, restoredGrant);
  assert.notEqual(restoredEnd.newSessionId, idle.currentSessionId);
  await assert.rejects(() => endSession(active, endBody, restoredGrant), /SESSION_FENCED/);
 });
 const autoInput = (r: Awaited<ReturnType<typeof request>>, tableId: string) => ({
  ...input(r, ''), autoOpen: { tableId, guestCount: 2 },
  unopenedAtSubmitAcknowledged: false, overdueAcknowledged: false, revokedDeviceAcknowledged: false,
 });
 await t.test('V2 auto-open, ordinary batch and acceptance are atomic and replay exactly once', async () => {
  const tab = await table(), r = await request(tab.id), a = autoInput(r, tab.id);
  const results = await Promise.all([acceptSubmission(s, r.saved.receipt.id, a, []), acceptSubmission(s, r.saved.receipt.id, a, [])]);
  assert.equal(results.filter(x => x.outcome === 'ACCEPTED' && !x.batch.replayed).length, 1);
  assert.equal(results.filter(x => x.outcome === 'ACCEPTED' && x.batch.replayed).length, 1);
  const stored = await integrity(r);
  const meals = await prisma.diningMeal.findMany({ where: { ...scope, tableId: tab.id } });
  assert.equal(meals.length, 1);
  assert.equal(meals[0].id, stored.acceptedMealId);
  assert.equal(meals[0].guestCount, 2);
  const unrelatedIntent = await acceptSubmission(s, r.saved.receipt.id, {
   ...a, autoOpen: { tableId: tab.id, guestCount: 3 },
  }, []);
  assert.equal(unrelatedIntent.outcome === 'NOT_COMMITTED' && unrelatedIntent.code, 'ACCEPTED_ELSEWHERE');
  const extra = await request(tab.id);
  assert.equal((await acceptSubmission(s, extra.saved.receipt.id, input(extra, meals[0].id), [])).outcome, 'ACCEPTED');
  assert.equal(await prisma.diningBatch.count({ where: { ...scope, mealId: meals[0].id } }), 2);
 });
 await t.test('V2 concurrent manual open and auto acceptance serialize without a second meal', async () => {
  const tab = await table(), r = await request(tab.id);
  const results = await Promise.allSettled([opened(tab.id), acceptSubmission(s, r.saved.receipt.id, autoInput(r, tab.id), [])]);
  const mealRows = await prisma.diningMeal.findMany({ where: { ...scope, tableId: tab.id } });
  assert.equal(mealRows.length, 1);
  const saved = await integrity(r);
  if (results[0].status === 'fulfilled') {
   assert.equal(saved.state, 'PENDING');
   assert.ok(results[1].status === 'fulfilled' && results[1].value.outcome === 'NOT_COMMITTED');
   assert.equal(await prisma.diningBatch.count({ where: { ...scope, mealId: mealRows[0].id } }), 0);
  } else {
   assert.equal(saved.state, 'ACCEPTED');
   assert.ok(results[1].status === 'fulfilled' && results[1].value.outcome === 'ACCEPTED');
   assert.equal(saved.acceptedMealId, mealRows[0].id);
   assert.equal(await prisma.diningBatch.count({ where: { ...scope, mealId: mealRows[0].id } }), 1);
  }
 });
 await t.test('V2 stale quote rolls back the opening, and intervening or paid meals preserve the request', async () => {
  const empty = await table(), stale = await request(empty.id);
  const product = products[0];
  await prisma.product.update({ where: { id: product.id }, data: { sellPrice: '2.50' } });
  try {
   const failure = await acceptSubmission(s, stale.saved.receipt.id, autoInput(stale, empty.id), []);
   assert.equal(failure.outcome, 'NOT_COMMITTED');
   assert.equal(await prisma.diningMeal.count({ where: { ...scope, tableId: empty.id } }), 0);
   assert.equal((await integrity(stale)).state, 'PENDING');
  } finally {
   await prisma.product.update({ where: { id: product.id }, data: { sellPrice: product.sellPrice } });
  }
  const tab = await table(), pending = await request(tab.id), meal = await opened(tab.id);
  const different = await acceptSubmission(s, pending.saved.receipt.id, autoInput(pending, tab.id), []);
  assert.equal(different.outcome === 'NOT_COMMITTED' && different.code, 'MEAL_CHANGED');
  await dining.addOrderBatch(prisma, scope, actor, { store, mealId: meal.mealId, requestKey: 'employee-' + randomUUID(), items: [{ barcode: product.barcode, quantity: 1 }] });
  const view = await dining.getMealView(prisma, scope, meal.mealId);
  await dining.settleMeal(prisma, scope, actor, { store, mealId: meal.mealId, requestKey: 'cash-' + randomUUID(),
      paymentMethod: 'CASH', expectedAmount: view.unpaidAmount, expectedVersion: view.version, manualPaymentConfirmed: true });
  const paid = await acceptSubmission(s, pending.saved.receipt.id, autoInput(pending, tab.id), []);
  assert.equal(paid.outcome === 'NOT_COMMITTED' && paid.code, 'TABLE_AWAITING_CLEAR');
  await dining.clearMeal(prisma, scope, actor, { mealId: meal.mealId, requestKey: 'clear-' + randomUUID() });
  const crossed = await acceptSubmission(s, pending.saved.receipt.id, autoInput(pending, tab.id), []);
  assert.equal(crossed.outcome === 'NOT_COMMITTED' && crossed.code, 'MEAL_CHANGED');
  assert.equal((await integrity(pending)).state, 'PENDING');
 });
 await t.test('concurrent same request is accepted once with original batch receipt and pending kitchen notice',async()=>{
  const tab=await table(),meal=await opened(tab.id),r=await request(tab.id),a=input(r,meal.mealId),before=await prisma.customerOrder.count({where:scope})
  const result=await Promise.all([acceptSubmission(s,r.saved.receipt.id,a,[]),acceptSubmission(s,r.saved.receipt.id,{...a,attemptId:randomUUID()},[])])
  assert.ok(result.every(x=>x.outcome==='ACCEPTED'));assert.ok(result.some(x=>'batch'in x&&x.batch.replayed));const row=await integrity(r);assert.equal(row.state,'ACCEPTED')
  const sales=await prisma.saleRecord.findMany({where:{...scope,diningBatchId:row.acceptedBatchId}});assert.equal(sales.length,1);assert.equal(sales[0].lineAmount.toFixed(2),'1.25');assert.equal(sales[0].status,'PENDING_PAYMENT');assert.equal(await prisma.customerOrder.count({where:scope}),before)
  const summary=await staffSummary(s);assert.ok(summary.notices.some(n=>n.batchId===row.acceptedBatchId&&n.kind==='UNSENT'));const view=await dining.getMealView(prisma,scope,meal.mealId);assert.equal(view.unpaidAmount,'1.25');assert.equal(view.batches.find(b=>b.id===row.acceptedBatchId)?.notice.canClaim,true)
 })
 await t.test('notice summary classifies canonical metadata while a large print payload stays out of the query',async()=>{
  const {canonicalV3OriginalPrintJobId}=await import('../lib/v3-print-operator-status');
  const tab=await table(),meal=await opened(tab.id),r=await request(tab.id);assert.equal((await acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[])).outcome,'ACCEPTED');
  const row=await rows(r),claim=await dining.claimNotice(prisma,scope,actor,{mealId:meal.mealId,batchId:row.acceptedBatchId});assert.equal(claim.claimed,true);
  const view=await dining.getMealView(prisma,scope,meal.mealId),batch=view.batches.find(v=>v.id===row.acceptedBatchId)!;
  const job=await prisma.eshopTrayPrintJob.create({data:{...scope,idempotencyKey:canonicalV3OriginalPrintJobId(view.billNo+'.'+batch.seq,'KITCHEN'),requestHash:'a'.repeat(64),schemaVersion:3,payload:{schemaVersion:3,payloadKind:'RAW_BYTES',orderNo:view.billNo+'.'+batch.seq,role:'KITCHEN',payloadBase64:'SYNTHETIC-NOT-PRINTED-'.repeat(100000)},status:'FAILED',resultStatus:'CROSSING_UNKNOWN',resultCode:'SYNTHETIC',effectBoundary:'CROSSING_UNKNOWN',completedAt:new Date(),expiresAt:new Date(Date.now()+60000)}});
  const attention=async()=>((await staffSummary(s)).notices.find(n=>n.batchId===row.acceptedBatchId));
  assert.equal((await attention())?.kind,'ATTENTION');assert.equal((await attention())?.needsRenotify,false);
  await prisma.eshopTrayPrintJob.update({where:{id:job.id},data:{status:'SUCCEEDED',resultStatus:'CROSSED',effectBoundary:'CROSSED'}});assert.equal(await attention(),undefined);
  await prisma.eshopTrayPrintJob.update({where:{id:job.id},data:{status:'FAILED',resultStatus:'FAILED_NOT_CROSSED',effectBoundary:'NOT_CROSSED'}});assert.equal((await attention())?.needsRenotify,true);
  // Rows above are synthetic ledger hints; this test never invokes a bridge
  // and never treats a canonical CROSSED state as observed physical paper.
 })
 await t.test('cross-meal concurrent acceptance cannot attach one request twice',async()=>{
  const tab=await table(),other=await table(),meal=await opened(tab.id),wrong=await opened(other.id),r=await request(tab.id)
  const x=await Promise.all([acceptSubmission(s,r.saved.receipt.id,input(r,wrong.mealId),[]),acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[])])
  assert.equal(x[1].outcome,'ACCEPTED');assert.notEqual(x[0].outcome,'ACCEPTED');const row=await integrity(r);assert.equal(row.acceptedMealId,meal.mealId);assert.equal(await prisma.saleRecord.count({where:{...scope,orderNo:(await dining.getMealView(prisma,scope,wrong.mealId)).billNo??'no-bill'}}),0)
 })
 await t.test('reject versus accept has one durable result and no orphan batch or sale',async()=>{
  const tab=await table(),meal=await opened(tab.id),r=await request(tab.id)
  await Promise.allSettled([acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[]),rejectSubmission(s,r.saved.receipt.id,'SYNTHETIC reject race')]);const row=await integrity(r);assert.ok(['ACCEPTED','REJECTED'].includes(row.state));assert.equal(await prisma.saleRecord.count({where:{...scope,orderNo:(await dining.getMealView(prisma,scope,meal.mealId)).billNo??'no-bill'}}),row.state==='ACCEPTED'?1:0)
 })
 await t.test('negative fence wins while acceptance waits for the meal lock',async()=>{
  const tab=await table(),meal=await opened(tab.id),r=await request(tab.id),block=await pool.connect();await block.query('BEGIN');await block.query('SELECT id FROM "DiningMeal" WHERE id=$1 FOR UPDATE',[meal.mealId])
  const pending=acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[]);await new Promise(x=>setTimeout(x,50));const fence=await resolveAcceptance(s,r.saved.receipt.id,{action:'FENCE_UNCONFIRMED_ACCEPT',resolutionKey:randomUUID(),reason:'SYNTHETIC fence first'});assert.equal(fence.outcome,'NOT_ACCEPTED_FENCED');await block.query('COMMIT');block.release();assert.equal((await pending).outcome,'NOT_COMMITTED');assert.equal((await integrity(r)).state,'REJECTED')
 })
 await t.test('audit failure rolls back all core effects and stays UNKNOWN until employee fence',async()=>{
  const tab=await table(),meal=await opened(tab.id),r=await request(tab.id),name='tablet_accept_abort_'+randomUUID().replaceAll('-','').slice(0,10),conn=await pool.connect()
  try{await conn.query(`CREATE FUNCTION public."${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'SYNTHETIC_ACCEPT_ABORT'; END $$; CREATE TRIGGER "${name}" BEFORE INSERT ON public."OperationLog" FOR EACH ROW WHEN (NEW."targetId"='${r.saved.receipt.id}' AND NEW."actionType"='TABLET_ACCEPT') EXECUTE FUNCTION public."${name}"()`)
   const result=await acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[]);assert.equal(result.outcome,'UNKNOWN');assert.equal((await integrity(r)).state,'PENDING');assert.equal((await dining.getMealView(prisma,scope,meal.mealId)).unpaidAmount,'0.00')
  }finally{await conn.query(`DROP TRIGGER IF EXISTS "${name}" ON public."OperationLog"; DROP FUNCTION IF EXISTS public."${name}"()`);conn.release()}
  const f=await resolveAcceptance(s,r.saved.receipt.id,{action:'FENCE_UNCONFIRMED_ACCEPT',resolutionKey:randomUUID(),reason:'SYNTHETIC unknown reconciliation'});assert.equal(f.outcome,'NOT_ACCEPTED_FENCED');assert.equal((await integrity(r)).state,'REJECTED')
 })
 await t.test('policy and device contention abort within checkpoint budget without partial sales',async()=>{
  for(const kind of ['policy','device']){const tab=await table(),meal=await opened(tab.id),r=await request(tab.id),conn=await pool.connect();await conn.query('BEGIN');await conn.query(kind==='policy'?'SELECT id FROM "TabletStorePolicy" WHERE "storeId"=$1 FOR UPDATE':'SELECT id FROM "TabletDevice" WHERE id=$1 FOR UPDATE',[kind==='policy'?scope.storeId:r.deviceId]);const time=performance.now();let result
   try{result=await acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[])}finally{await conn.query('ROLLBACK');conn.release()}
   assert.equal(result.outcome,'NOT_COMMITTED');assert.ok(performance.now()-time<5000);assert.equal((await integrity(r)).state,'PENDING');assert.equal((await dining.getMealView(prisma,scope,meal.mealId)).unpaidAmount,'0.00')}
 })
 await t.test('real cancellation and deadlock with adapter errors remain UNKNOWN until explicit fence',async()=>{
  for(const kind of ['cancel','deadlock']){
   const tab=await table(),meal=await opened(tab.id),r=await request(tab.id),key=Math.floor(Math.random()*800000000)+100000000,name='tablet_fault_'+randomUUID().replaceAll('-','').slice(0,10),block=await pool.connect()
   await block.query('BEGIN');await block.query("SET LOCAL deadlock_timeout='5s'");await block.query('SELECT pg_advisory_xact_lock($1::bigint)',[key])
   await pool.query(`CREATE FUNCTION public."${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM set_config('deadlock_timeout','50ms',true); PERFORM pg_advisory_xact_lock(${key}::bigint); RETURN NEW; END $$; CREATE TRIGGER "${name}" BEFORE INSERT ON public."OperationLog" FOR EACH ROW WHEN (NEW."actionType"='TABLET_ACCEPT' AND NEW."targetId"='${r.saved.receipt.id}') EXECUTE FUNCTION public."${name}"()`)
   const pending=acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[])
   try{let pid:number|undefined;for(let n=0;n<150&&!pid;n++){pid=(await pool.query("SELECT pid FROM pg_locks WHERE locktype='advisory' AND classid=0 AND objid=$1 AND NOT granted",[key])).rows[0]?.pid;if(!pid)await new Promise(x=>setTimeout(x,10))};assert.ok(pid,'checkpoint barrier must be reached')
    if(kind==='cancel')await pool.query('SELECT pg_cancel_backend($1)',[pid]);else await block.query('SELECT id FROM "TabletSubmission" WHERE id=$1 FOR UPDATE',[r.saved.receipt.id])
    const result=await pending;assert.equal(result.outcome,'UNKNOWN');assert.equal((await integrity(r)).state,'PENDING');assert.equal((await dining.getMealView(prisma,scope,meal.mealId)).unpaidAmount,'0.00')
   }finally{await block.query('ROLLBACK').catch(()=>{});block.release();await pending.catch(()=>{});await pool.query(`DROP TRIGGER IF EXISTS "${name}" ON public."OperationLog"; DROP FUNCTION IF EXISTS public."${name}"()`)}
   const fence=await resolveAcceptance(s,r.saved.receipt.id,{action:'FENCE_UNCONFIRMED_ACCEPT',resolutionKey:randomUUID(),reason:'SYNTHETIC adapter abort reconciliation'});assert.equal(fence.outcome,'NOT_ACCEPTED_FENCED');assert.equal((await integrity(r)).state,'REJECTED')
  }
 })
 await t.test('expired existing transaction budget remains UNKNOWN and needs explicit reconciliation',async()=>{
  const tab=await table(),meal=await opened(tab.id),r=await request(tab.id),name='tablet_expiry_'+randomUUID().replaceAll('-','').slice(0,10)
  await pool.query(`CREATE FUNCTION public."${name}"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(16); RETURN NEW; END $$; CREATE TRIGGER "${name}" BEFORE INSERT ON public."OperationLog" FOR EACH ROW WHEN (NEW."actionType"='TABLET_ACCEPT' AND NEW."targetId"='${r.saved.receipt.id}') EXECUTE FUNCTION public."${name}"()`)
  try{const result=await acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[]);assert.equal(result.outcome,'UNKNOWN');assert.equal((await integrity(r)).state,'PENDING')}finally{await pool.query(`DROP TRIGGER IF EXISTS "${name}" ON public."OperationLog"; DROP FUNCTION IF EXISTS public."${name}"()`)}
  const f=await resolveAcceptance(s,r.saved.receipt.id,{action:'FENCE_UNCONFIRMED_ACCEPT',resolutionKey:randomUUID(),reason:'SYNTHETIC expiry check'});assert.equal(f.outcome,'NOT_ACCEPTED_FENCED')
 })
 await t.test('actual PostgreSQL wire disconnect before COMMIT and after COMMIT reply preserves UNKNOWN semantics',async()=>{
  for(const fault of ['before','after']){
   const tab=await table(),meal=await opened(tab.id),r=await request(tab.id),sockets=new Set<net.Socket>();let crossed=false
   const server=net.createServer(client=>{
    const upstream=net.createConnection({host:'127.0.0.1',port:Number(new URL(url!).port)});sockets.add(client);sockets.add(upstream);let incoming=Buffer.alloc(0),outgoing=Buffer.alloc(0),startup=true,cut=false
    const drop=()=>{cut=true;client.destroy();upstream.destroy()}
    client.on('error',()=>{});upstream.on('error',drop);client.on('close',()=>{upstream.destroy();sockets.delete(client)});upstream.on('close',()=>{client.destroy();sockets.delete(upstream)})
    client.on('data',data=>{incoming=Buffer.concat([incoming,data]);while(!cut){if(startup){if(incoming.length<4)return;const n=incoming.readInt32BE(0);if(incoming.length<n)return;upstream.write(incoming.subarray(0,n));incoming=incoming.subarray(n);startup=false;continue};if(incoming.length<5)return;const n=1+incoming.readInt32BE(1);if(incoming.length<n)return;const frame=incoming.subarray(0,n);incoming=incoming.subarray(n);if(fault==='before'&&frame[0]===81&&/^COMMIT\b/i.test(frame.subarray(5).toString())){crossed=true;drop();return};upstream.write(frame)}})
    upstream.on('data',data=>{outgoing=Buffer.concat([outgoing,data]);while(!cut){if(outgoing.length<5)return;const n=1+outgoing.readInt32BE(1);if(outgoing.length<n)return;const frame=outgoing.subarray(0,n);outgoing=outgoing.subarray(n);if(fault==='after'&&frame[0]===67&&frame.subarray(5).toString().startsWith('COMMIT')){crossed=true;drop();return};client.write(frame)}})
   });await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const proxyUrl=new URL(url!);proxyUrl.port=String((server.address() as net.AddressInfo).port);proxyUrl.searchParams.set('sslmode','disable')
   const proxyPool=new pg.Pool({connectionString:proxyUrl.toString(),max:1}),proxy=new PrismaClient({adapter:new PrismaPg(proxyPool)}),original=prisma.$transaction
   try{Reflect.set(prisma,'$transaction',proxy.$transaction.bind(proxy));const result=await acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[]);assert.equal(result.outcome,'UNKNOWN');assert.ok(crossed,'fault must cross intended wire boundary');const row=await integrity(r);assert.equal(row.state,fault==='after'?'ACCEPTED':'PENDING')}
   finally{Reflect.set(prisma,'$transaction',original);for(const socket of sockets)socket.destroy();await proxy.$disconnect();if(!(proxyPool as unknown as {ended?:boolean}).ended)await proxyPool.end();await new Promise<void>(resolve=>server.close(()=>resolve()))}
   const f=await resolveAcceptance(s,r.saved.receipt.id,{action:'FENCE_UNCONFIRMED_ACCEPT',resolutionKey:randomUUID(),reason:'SYNTHETIC wire reconciliation'});assert.equal(f.outcome,fault==='after'?'ACCEPTED':'NOT_ACCEPTED_FENCED');await integrity(r)
  }
 })
 await t.test('changed price or product state rolls the whole batch back, never silently reprices',async()=>{
  const tab=await table(),meal=await opened(tab.id),r=await request(tab.id);await prisma.product.update({where:{id:products[0].id},data:{sellPrice:'1.26'}})
  const x=await acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[]);assert.equal(x.outcome,'NOT_COMMITTED');assert.equal((await integrity(r)).state,'PENDING');assert.equal((await dining.getMealView(prisma,scope,meal.mealId)).unpaidAmount,'0.00');await prisma.product.update({where:{id:products[0].id},data:{sellPrice:'1.25'}})
  await prisma.product.update({where:{id:products[0].id},data:{status:'DISABLED'}});assert.equal((await acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[])).outcome,'NOT_COMMITTED');await prisma.product.update({where:{id:products[0].id},data:{status:'ACTIVE'}})
 })
 await t.test('acceptance versus cash settlement preserves exact paid bill and one payment',async()=>{
  const tab=await table(),meal=await opened(tab.id);await dining.addOrderBatch(prisma,scope,actor,{store,mealId:meal.mealId,requestKey:'employee-'+randomUUID(),items:[{barcode:products[0].barcode,quantity:2}],newBusinessBlockers:[]});const r=await request(tab.id),view=await dining.getMealView(prisma,scope,meal.mealId)
  await Promise.allSettled([acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[]),dining.settleMeal(prisma,scope,actor,{store,mealId:meal.mealId,requestKey:'cash-'+randomUUID(),paymentMethod:'CASH',expectedAmount:view.unpaidAmount,expectedVersion:view.version,manualPaymentConfirmed:true})]);const row=await integrity(r);let end=await dining.getMealView(prisma,scope,meal.mealId)
  if(end.state==='OPEN'){await dining.settleMeal(prisma,scope,actor,{store,mealId:meal.mealId,requestKey:'cash-final-'+randomUUID(),paymentMethod:'CASH',expectedAmount:end.unpaidAmount,expectedVersion:end.version,manualPaymentConfirmed:true});end=await dining.getMealView(prisma,scope,meal.mealId)}
  assert.equal(end.state,'PAID');const dbMeal=await prisma.diningMeal.findUniqueOrThrow({where:{id:meal.mealId}});assert.ok(dbMeal.paymentIntentId);assert.equal(await prisma.paymentIntent.count({where:{...scope,orderNo:dbMeal.billNo!}}),1);const sales=await prisma.saleRecord.findMany({where:{...scope,orderNo:dbMeal.billNo!}});assert.equal(sales.length,row.state==='ACCEPTED'?2:1);assert.ok(sales.every(x=>x.status==='COMPLETED'))
 })
 await t.test('old sitting request cannot attach after settlement, clear and opening the next sitting',async()=>{
  const tab=await table(),old=await opened(tab.id);await dining.addOrderBatch(prisma,scope,actor,{store,mealId:old.mealId,requestKey:'employee-'+randomUUID(),items:[{barcode:products[0].barcode,quantity:1}],newBusinessBlockers:[]});const r=await request(tab.id),v=await dining.getMealView(prisma,scope,old.mealId);await dining.settleMeal(prisma,scope,actor,{store,mealId:old.mealId,requestKey:'cash-'+randomUUID(),paymentMethod:'CASH',expectedAmount:v.unpaidAmount,expectedVersion:v.version,manualPaymentConfirmed:true});await dining.clearMeal(prisma,scope,actor,{mealId:old.mealId,requestKey:'clear-'+randomUUID()});const next=await opened(tab.id)
  assert.equal((await acceptSubmission(s,r.saved.receipt.id,input(r,next.mealId),[])).outcome,'NOT_COMMITTED');assert.equal((await integrity(r)).state,'PENDING');assert.equal((await dining.getMealView(prisma,scope,next.mealId)).unpaidAmount,'0.00')
 })
 await t.test('same table concurrent tablets create distinct incremental batches within one meal',async()=>{
  const tab=await table(),meal=await opened(tab.id),requests=await Promise.all(Array.from({length:6},()=>request(tab.id)))
  const result=await Promise.all(requests.map(r=>acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[])));assert.ok(result.every(x=>x.outcome==='ACCEPTED'));const batches=await prisma.diningBatch.findMany({where:{...scope,mealId:meal.mealId,kind:'ORDER'},orderBy:{seq:'asc'}});assert.deepEqual(batches.map(b=>b.seq),[1,2,3,4,5,6]);assert.equal((await dining.getMealView(prisma,scope,meal.mealId)).unpaidAmount,'7.50');for(const r of requests)await integrity(r)
 })
 await t.test('20 active tablets and 50 device capacity probe retain menu and summary isolation without a count ceiling',async()=>{
  const tab=await table();
  for(const count of [20,50]){const active=[] as Awaited<ReturnType<typeof request>>[];for(let n=0;n<count;n++)active.push(await request(tab.id));const timings:number[]=[];const p=await loadPolicy(prisma,scope);
   await Promise.all(active.map(async r=>{const begin=performance.now(),auth=await authenticateDevice(r.req());assert.equal(auth.device.sessionState,'IN_USE');const catalog=await menu(auth.device,p,store.code,'zh');assert.equal(catalog.currency,'USD');assert.equal(catalog.priceBasis,'SELL_PRICE');timings.push(performance.now()-begin)}));timings.sort((a,b)=>a-b);const summaryBegin=performance.now(),summary=await staffSummary(s),summaryMs=performance.now()-summaryBegin;assert.ok(summary.pendingCount>=count);assert.ok(timings.at(-1)!<15000);assert.ok(summaryMs<2000);console.log('SYNTHETIC_CAPACITY',JSON.stringify({activeDevices:count,menuP95Ms:Math.round(timings[Math.ceil(count*.95)-1]),menuMaxMs:Math.round(timings.at(-1)!),summaryMs:Math.round(summaryMs)}));
  }
 })
 await t.test('100 line orders complete inside original 15 second command limit',async()=>{
  for(let n=0;n<3;n++){const tab=await table(),meal=await opened(tab.id),r=await request(tab.id,100),time=performance.now(),result=await acceptSubmission(s,r.saved.receipt.id,input(r,meal.mealId),[]);elapsed.push(performance.now()-time);assert.equal(result.outcome,'ACCEPTED');assert.ok(elapsed.at(-1)!<15000);assert.equal((await dining.getMealView(prisma,scope,meal.mealId)).unpaidAmount,'125.00');const row=await integrity(r);assert.equal(await prisma.saleRecord.count({where:{...scope,diningBatchId:row.acceptedBatchId}}),100)}
  console.log('SYNTHETIC_100_LINE_ACCEPT_MS',JSON.stringify(elapsed.map(n=>Math.round(n))))
 })
 }finally{await pool.end()}
})

// These are the actual exported Next handlers + database authentication, not auth mocks.
// HTTP transport / root hydration is tested separately in the browser suite.
test('live handler inventory: real account/device authorization and tenant isolation on PostgreSQL', async(t)=>{
 localOnly();const previous=process.env.ESHOP_DISABLE_DEV_HEADERS;process.env.ESHOP_DISABLE_DEV_HEADERS='1';const suffix=randomUUID(),tenantId='handler-'+suffix,storeId='handler-store-'+suffix,owner='handler-owner-'+suffix,employee='handler-employee-'+suffix,origin='https://elifekh.com';
 const pool=new pg.Pool({connectionString:url,max:4});
 try{
  await prisma.tenant.create({data:{id:tenantId,name:'SYNTHETIC HANDLER TEST'}});
  const store=await prisma.store.create({data:{id:storeId,tenantId,code:'H'+suffix,name:'SYNTHETIC HTTP',businessType:'FOOD',checkoutMode:'DEFERRED_PAYMENT',currencyCode:'USD'}});
  await prisma.user.createMany({data:[{id:owner,tenantId,username:owner,displayName:'SYNTHETIC owner',role:'OWNER'},{id:employee,tenantId,username:employee,displayName:'SYNTHETIC staff',role:'STAFF'}]});
  await prisma.userStoreRole.create({data:{tenantId,storeId,userId:employee,role:'STAFF'}});
  const other=await prisma.store.create({data:{tenantId,code:'O'+suffix,name:'SYNTHETIC other',businessType:'FOOD',currencyCode:'USD'}});
  const foreignTenant=await prisma.tenant.create({data:{name:'SYNTHETIC FOREIGN'}}),foreign=await prisma.store.create({data:{tenantId:foreignTenant.id,code:'F'+suffix,name:'SYNTHETIC foreign',businessType:'FOOD',currencyCode:'USD'}});
  const cookie=(userId:string,role:'OWNER'|'STAFF')=>'auth-session='+signSession({tenantId,storeId,userId,role});
  const hdr=(who:'owner'|'employee'|'anonymous'|'guest',csrf?:string)=>({origin,'sec-fetch-site':'same-origin','content-type':'application/json','x-lightops-client':'desktop-pos','x-pos-operator-source':'ACCOUNT',...(who==='owner'?{cookie:cookie(owner,'OWNER')}:who==='employee'?{cookie:cookie(employee,'STAFF')}:{}),...(csrf?{'x-tablet-csrf':csrf}:{})});
  const staffReq=new NextRequest(origin+'/api/tablet-staff/devices?storeCode='+store.code,{headers:hdr('owner')}),staff=await authorizeStaff(staffReq),employeeStaff=await authorizeStaff(new NextRequest(staffReq.url,{headers:hdr('employee')}));
  const pair=await createDevice(staff,'SYNTHETIC HANDLER DEVICE'),claim=await claimDevice(pair.handle,pair.code);
  await updatePolicy(prisma,{tenantId,storeId},staff.actor,{expectedVersion:'1',entryEnabled:true,acceptanceEnabled:true,code:'38290574'});
  const v=(await pool.query('SELECT "updatedAt" FROM "TabletDevice" WHERE id=$1',[pair.deviceId])).rows[0].updatedAt.toISOString();await deviceAction(staff,pair.deviceId,{action:'APPROVE',actionKey:randomUUID(),expectedVersion:v,fingerprint:claim.fingerprint});
  const deviceCookie='__Secure-eshop-tablet='+claim.token;
  const files=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(join(dir,e.name)):e.name==='route.ts'?[join(dir,e.name)]:[]);
  const inventory=[] as {path:string;method:string;fn:(r:NextRequest,p:any)=>Promise<Response>}[];
  for(const file of [...files('app/api/tablet-staff'),...files('app/api/tablet')]){const mod=await import(pathToFileURL(resolve(file)).href);for(const method of ['GET','POST','PATCH'])if(mod[method])inventory.push({path:file.replace(/^app/,'').replace(/\/route\.ts$/,'').replace('[id]',pair.deviceId).replace('[key]',randomUUID()),method,fn:mod[method]})}
  assert.equal(inventory.length,25);const params={params:Promise.resolve({id:pair.deviceId,key:randomUUID()})};
  async function call(h:typeof inventory[number],headers:Record<string,string>,body:unknown={},storeCode=store.code){return h.fn(new NextRequest(origin+h.path+'?storeCode='+storeCode+'&receiptKey='+randomUUID(),{method:h.method,headers,...(h.method==='GET'?{}:{body:JSON.stringify(body)})}),params)}
  await t.test('all 25 handlers enforce origin and credentials at the appropriate boundary',async()=>{
   for(const h of inventory){
    if(h.path==='/api/tablet/pair'&&h.method==='GET'){
     const setup=await call(h,hdr('anonymous'));assert.equal(setup.status,200);assert.match(setup.headers.get('set-cookie')??'',/HttpOnly/);
     assert.equal((await call(h,{...hdr('anonymous'),'sec-fetch-site':'cross-site'})).status,403);continue;
    }
    const a=await call(h,hdr('anonymous'));assert.ok([400,403,404,409].includes(a.status),h.method+' '+h.path+' anonymous '+a.status);
    if(h.path.startsWith('/api/tablet-staff')){assert.equal((await call(h,{...hdr('anonymous'),cookie:deviceCookie})).status,403);assert.equal((await call(h,hdr('owner'),{},foreign.code)).status,403);assert.equal((await call(h,hdr('employee'),{},other.code)).status,403)}}
  });
  await t.test('real OWNER and assigned STAFF can read permitted lists; STAFF cannot administer policy/devices',async()=>{
   for(const h of inventory.filter(x=>x.path.startsWith('/api/tablet-staff')&&x.method==='GET'&&['/api/tablet-staff/devices','/api/tablet-staff/submissions','/api/tablet-staff/policy'].includes(x.path))){assert.equal((await call(h,hdr('owner'))).status,200,h.path);assert.equal((await call(h,hdr('employee'))).status,h.path.endsWith('/policy')?403:200,h.path)}
   const creation=inventory.find(x=>x.path==='/api/tablet-staff/devices'&&x.method==='POST')!;assert.equal((await call(creation,hdr('employee',staffCsrf(employeeStaff)),{name:'not allowed'})).status,403);
   const policy=inventory.find(x=>x.path==='/api/tablet-staff/policy'&&x.method==='PATCH')!;assert.equal((await call(policy,hdr('employee',staffCsrf(employeeStaff)),{expectedVersion:'2'})).status,403)
  });
  await t.test('every staff write rejects missing CSRF, cross origin and foreign actor CSRF before mutation',async()=>{
   for(const h of inventory.filter(x=>x.path.startsWith('/api/tablet-staff')&&x.method!=='GET')){
    assert.ok([403,409].includes((await call(h,hdr('owner'))).status),h.path+' missing csrf');
    assert.equal((await call(h,{...hdr('owner',staffCsrf(staff)),origin:'https://attacker.invalid'})).status,403,h.path+' origin');
    assert.ok([403,409].includes((await call(h,hdr('owner',staffCsrf(employeeStaff)))).status),h.path+' foreign csrf')
   }
  });
  await t.test('only an authenticated store owner can explicitly restore the default handoff code', async () => {
   const patch = inventory.find(h => h.path === '/api/tablet-staff/policy' && h.method === 'PATCH')!;
   const get = inventory.find(h => h.path === '/api/tablet-staff/policy' && h.method === 'GET')!;
   const restore = { expectedVersion: '2', restoreDefaultHandoff: true };
   assert.equal((await call(patch, hdr('employee', staffCsrf(employeeStaff)), restore)).status, 403);
   const missingCsrf = await call(patch, hdr('owner'), restore);
   assert.equal(missingCsrf.status, 409);
   assert.equal((await missingCsrf.json()).data.code, 'INVALID_SIGNATURE');
   assert.equal((await call(patch, hdr('owner', staffCsrf(staff)), restore, foreign.code)).status, 403);
   for (const unsafe of [{ expectedVersion: '2', code: '000' }, { ...restore, code: '123' }, { ...restore, restoreDefaultHandoff: false }]) {
    assert.equal((await call(patch, hdr('owner', staffCsrf(staff)), unsafe)).status, 400);
   }
   assert.equal((await (await call(get, hdr('owner'))).json()).data.handoffMode, 'CUSTOM');
   assert.equal((await call(patch, hdr('owner', staffCsrf(staff)), restore)).status, 200);
   const { data } = await (await call(get, hdr('owner'))).json();
   assert.equal(data.handoffMode, 'DEFAULT');
   assert.equal(data.codeVersion, 2);
   assert.equal(data.version, '3');
   assert.equal(data.handoffHash, undefined);
  });
  await t.test('every protected guest handler checks revocation and expiration on the server',async()=>{
   const boot=inventory.find(x=>x.path==='/api/tablet/bootstrap')!;assert.equal((await call(boot,{...hdr('guest'),cookie:deviceCookie})).status,200);
   const expired=await pool.query(`UPDATE "TabletDevice" SET "credentialExpiresAt"=clock_timestamp()-interval '1 second' WHERE id=$1 RETURNING id`,[pair.deviceId]);assert.equal(expired.rowCount,1);
   for(const h of inventory.filter(x=>x.path.startsWith('/api/tablet/')&&!x.path.endsWith('/pair')))assert.equal((await call(h,{...hdr('guest'),cookie:deviceCookie})).status,403,h.path+' expired');
   const version=(await pool.query('SELECT "updatedAt" FROM "TabletDevice" WHERE id=$1',[pair.deviceId])).rows[0].updatedAt.toISOString();await deviceAction(staff,pair.deviceId,{action:'REVOKE',actionKey:randomUUID(),expectedVersion:version});
   for(const h of inventory.filter(x=>x.path.startsWith('/api/tablet/')&&!x.path.endsWith('/pair')))assert.equal((await call(h,{...hdr('guest'),cookie:deviceCookie})).status,403,h.path+' revoked')
  });
 }finally{if(previous===undefined)delete process.env.ESHOP_DISABLE_DEV_HEADERS;else process.env.ESHOP_DISABLE_DEV_HEADERS=previous;await pool.end()}
});

test('B-1: real route discovery and negative fences reach replaced sessions without losing saved requests',async t=>{
 localOnly();
 const {GET:devicesGet}=await import('../app/api/tablet-staff/devices/route');
 const {POST:actionPost}=await import('../app/api/tablet-staff/devices/[id]/actions/route');
 const {POST:fencePost,GET:fenceGet}=await import('../app/api/tablet-staff/devices/[id]/resolve-session/route');
 const {GET:bootstrapGet}=await import('../app/api/tablet/bootstrap/route');
 const tag=randomUUID(),tenantId='tablet-b1-'+tag,storeId='tablet-b1-store-'+tag,userId='tablet-b1-owner-'+tag,scope={tenantId,storeId};
 await prisma.tenant.create({data:{id:tenantId,name:'SYNTHETIC B1'}});const store=await prisma.store.create({data:{id:storeId,tenantId,name:'SYNTHETIC B1',code:'B1'+tag,businessType:'FOOD',currencyCode:'USD',checkoutMode:'DEFERRED_PAYMENT'}});
 await prisma.user.create({data:{id:userId,tenantId,username:userId,displayName:'SYNTHETIC',role:'OWNER'}});
 const staff={scope,store,actor:{userId,role:'OWNER',source:'ACCOUNT'},auth:{...scope,storeCode:store.code,operatorUserId:userId,role:'OWNER',source:'ACCOUNT'}} as Staff;
 const cookie='auth-session='+signSession({...scope,userId,role:'OWNER'}),base='https://elifekh.com';
 const headers={cookie,'x-lightops-client':'desktop-pos','x-pos-operator-source':'ACCOUNT',origin:base,'sec-fetch-site':'same-origin','content-type':'application/json'};
 async function listed(){const res=await devicesGet(new NextRequest(base+'/api/tablet-staff/devices?storeCode='+store.code,{headers}));assert.equal(res.status,200);return(await res.json()).data}
 async function post(fn:typeof actionPost|typeof fencePost,id:string,body:object){const list=await listed(),res=await fn(new NextRequest(base+'/api/tablet-staff/devices/'+id+'?storeCode='+store.code,{method:'POST',headers:{...headers,'x-tablet-csrf':list.csrfToken},body:JSON.stringify(body)}),{params:Promise.resolve({id})});assert.equal(res.status,200,await res.clone().text());return(await res.json()).data}
 const table=await prisma.diningTable.create({data:{...scope,name:'B1 TABLE',areaKind:'HALL'}}),product=await prisma.product.create({data:{tenantId,barcode:tag,name:'B1 DISH',sellPrice:'12.35'}});
 for(const scenario of ['DISABLE_ENABLE_SAVED','DISABLE_ENABLE_END_NOT_SENT','REVOKE_SAVED','DISABLE_ENABLE_REVOKE_SAVED','REVOKE_AFTER_LOST_END_REPLY'])await t.test(scenario,async()=>{
  const pair=await createDevice(staff,'B1 '+scenario),claim=await claimDevice(pair.handle,pair.code);let row=(await listed()).devices.find((d:any)=>d.id===pair.deviceId);
  await post(actionPost,pair.deviceId,{action:'APPROVE',actionKey:randomUUID(),expectedVersion:row.version,fingerprint:claim.fingerprint});
  if(!(await prisma.tabletStorePolicy.findFirstOrThrow({where:scope})).entryEnabled)await updatePolicy(prisma,scope,staff.actor,{expectedVersion:'1',entryEnabled:true,acceptanceEnabled:true,code:'38290574'});
  const guest=()=>new NextRequest(base+'/api/tablet/bootstrap',{headers:{cookie:'__Secure-eshop-tablet='+claim.token}});let auth=await authenticateDevice(guest());await startSession(auth,auth.device.currentSessionId,auth.device.sessionSeq.toString());auth=await authenticateDevice(guest());const old={sessionId:auth.device.currentSessionId,seq:auth.device.sessionSeq.toString()};
  let savedId:string|undefined;
  if(scenario!=='DISABLE_ENABLE_END_NOT_SENT'){
   const resolution=await resolveTable(prisma,auth.device,{tableId:table.id},base,store.code),body=submissionBody({protocol:1,key:randomUUID(),sessionId:old.sessionId,seq:old.seq,context:resolution.context,lang:'zh',catalogRevision:'B1',items:[{productId:product.id,quantity:1,displayedUnitPrice:'12.35',quoteToken:sign('product-quote',{...scope,productId:product.id,baseName:product.name,spec:product.spec,unitPrice:'12.35',sessionId:old.sessionId,sessionSeq:old.seq})}]});savedId=(await receiveSubmission(auth,body)).receipt.id;
  }
  if(scenario==='REVOKE_AFTER_LOST_END_REPLY'){const grant=await handoffGrant(auth,old.sessionId,old.seq,'38290574');await endSession(auth,{sessionId:old.sessionId,seq:old.seq,resolutionKey:randomUUID(),discardDraftConfirmed:true},grant)}
  for(const action of ['REVOKE_SAVED','REVOKE_AFTER_LOST_END_REPLY'].includes(scenario)?['REVOKE']:scenario.includes('REVOKE')?['DISABLE','ENABLE','REVOKE']:['DISABLE','ENABLE']){row=(await listed()).devices.find((d:any)=>d.id===pair.deviceId);await post(actionPost,pair.deviceId,{action,actionKey:randomUUID(),expectedVersion:row.version})}
  row=(await listed()).devices.find((d:any)=>d.id===pair.deviceId);assert.notEqual(row.currentSessionId,old.sessionId);assert(row.recoverableSessions.some((v:any)=>v.sessionId===old.sessionId&&v.seq===old.seq));
  if(!scenario.includes('REVOKE')){const before=await(await bootstrapGet(new NextRequest(base+'/api/tablet/bootstrap?previousSessionId='+old.sessionId,{headers:{cookie:'__Secure-eshop-tablet='+claim.token}}))).json();assert.equal(before.data.fence.kind,'TABLET_SESSION_BARRIER','barrier does not prove negative resolution')}
  const body={oldSessionId:old.sessionId,seq:old.seq,resolutionKey:randomUUID(),reason:'SYNTHETIC verify original session',checked:true};const receipt=await post(fencePost,pair.deviceId,body);assert.equal(receipt.outcome,'ALREADY_FENCED');assert.equal(receipt.oldSessionId,old.sessionId);assert.equal(receipt.oldSeq,old.seq);assert.equal(receipt.savedRequests.length,savedId?1:0);if(savedId)assert.equal(receipt.savedRequests[0].id,savedId);
  const again=await post(fencePost,pair.deviceId,body);assert.equal(again.receiptId,receipt.receiptId);assert.equal((await prisma.operationLog.count({where:{...scope,targetId:pair.deviceId,actionType:'TABLET_SESSION_FENCE',requestId:body.resolutionKey}})),1);
  const get=await fenceGet(new NextRequest(base+'/api/tablet-staff/devices/'+pair.deviceId+'/resolve-session?storeCode='+store.code+'&resolutionKey='+body.resolutionKey+'&oldSessionId='+old.sessionId,{headers}),{params:Promise.resolve({id:pair.deviceId})});assert.equal((await get.json()).data.receiptId,receipt.receiptId);
  row=(await listed()).devices.find((d:any)=>d.id===pair.deviceId);assert(!row.recoverableSessions.some((v:any)=>v.sessionId===old.sessionId));
  if(!scenario.includes('REVOKE')){const boot=await(await bootstrapGet(new NextRequest(base+'/api/tablet/bootstrap?previousSessionId='+old.sessionId+'&resolutionKey='+randomUUID(),{headers:{cookie:'__Secure-eshop-tablet='+claim.token}}))).json();assert.equal(boot.data.fence.kind,'TABLET_SESSION_FENCE');assert.equal(boot.data.fence.oldSessionId,old.sessionId)}
  else{assert.equal((await bootstrapGet(guest())).status,403,'revoked credential stays revoked, even after staff fence');const next=await createDevice(staff,'B1 replacement'),newClaim=await claimDevice(next.handle,next.code);row=(await listed()).devices.find((d:any)=>d.id===next.deviceId);await post(actionPost,next.deviceId,{action:'APPROVE',actionKey:randomUUID(),expectedVersion:row.version,fingerprint:newClaim.fingerprint});const boot=await(await bootstrapGet(new NextRequest(base+'/api/tablet/bootstrap?previousSessionId='+old.sessionId,{headers:{cookie:'__Secure-eshop-tablet='+newClaim.token}}))).json();assert.equal(boot.data.fence,null,'new device cannot read another device recovery receipt; authorized staff must fence then clear that browser profile')}
  if(savedId)assert.equal((await prisma.tabletSubmission.findUniqueOrThrow({where:{id:savedId}})).state,'PENDING');assert.equal(await prisma.diningBatch.count({where:scope}),0);assert.equal(await prisma.saleRecord.count({where:scope}),0);
 });
});
