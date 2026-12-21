import ts from 'typescript';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { NextRequest } from 'next/server';
import { requireSameOrigin, readJson, handle } from '../lib/tablet/http';
import { authenticateDevice } from '../lib/tablet/auth';
const origin = 'https://elifekh.com';
const headers = { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
function files(path: string): string[] { return readdirSync(path, { withFileTypes: true }).flatMap(e => e.isDirectory() ? files(join(path, e.name)) : e.name === 'route.ts' ? [join(path, e.name)] : []); }
test('all nineteen routes and twenty-five handlers keep independent authorization and write guards', () => {
    const staff = files('app/api/tablet-staff'), guest = files('app/api/tablet');
    assert.equal(staff.length,9); assert.equal(guest.length,10);
    let count=0;
    for(const path of [...staff,...guest]){
        const source=readFileSync(path,'utf8'),tree=ts.createSourceFile(path,source,ts.ScriptTarget.Latest,true);
        const handlers=tree.statements.filter(ts.isFunctionDeclaration).filter(f=>f.name&&['GET','POST','PATCH'].includes(f.name.text));
        for(const handler of handlers){
            count++;const calls:string[]=[];
            const visit=(node:ts.Node)=>{if(ts.isCallExpression(node)&&ts.isIdentifier(node.expression))calls.push(node.expression.text);ts.forEachChild(node,visit)};
            visit(handler);
            if(path.startsWith('app/api/tablet-staff')){assert.ok(calls.includes('authorizeStaff'),path);if(handler.name!.text!=='GET'){assert.ok(calls.includes('requireStaffCsrf'),path);assert.ok(calls.includes('readJson'),path)}}
            else if(!path.endsWith('/pair/route.ts'))assert.ok(calls.includes('authenticateDevice'),path);
            else if(handler.name!.text==='GET')assert.ok(calls.includes('requireTabletOrigin'),path);
            else {assert.ok(calls.includes('readJson'),path);assert.ok(calls.includes('readSetup'),path);}
        }
        if(path.startsWith('app/api/tablet-staff'))assert.doesNotMatch(source,/resolveOperatorAuth|verifyPosDeviceToken|createSaleRecord|paymentIntent\.create/);
        else assert.doesNotMatch(source,/posDeviceToken|addOrderBatch|bridge\.submit|CustomerOrder/);
    }
    assert.equal(count,25);
});
test('same-origin alone is insufficient: canonical host, metadata and JSON required', async () => {
    requireSameOrigin(new NextRequest(`${origin}/api/tablet/pair`, { method: 'POST', headers, body: '{}' }));
    for (const h of [{ ...headers, origin: 'https://attacker.invalid' }, { ...headers, 'sec-fetch-site': 'cross-site' }, { ...headers, 'content-type': 'text/plain' }])
        assert.throws(() => requireSameOrigin(new NextRequest(`${origin}/api/tablet/pair`, { method: 'POST', headers: h, body: '{}' })));
    assert.throws(() => requireSameOrigin(new NextRequest('https://www.elifekh.com/api/tablet/pair', { method: 'POST', headers: { ...headers, origin: 'https://www.elifekh.com' }, body: '{}' })));
});
test('parser rejects prototype pollution and oversize streamed JSON', async () => {
    for (const body of ['{"constructor":{}}', '{"nested":{"__proto__":{}}}', '"' + 'x'.repeat(132000) + '"'])
        await assert.rejects(() => readJson(new NextRequest(`${origin}/api/tablet/pair`, { method: 'POST', headers, body })));
    assert.deepEqual(await readJson(new NextRequest(`${origin}/api/tablet/pair`, { method: 'POST', headers, body: '{"ok":true}' })), { ok: true });
});
test('POS/owner cookies and body scope cannot authenticate a tablet', async () => {
    await assert.rejects(() => authenticateDevice(new NextRequest(`${origin}/api/tablet/bootstrap`, { headers: { cookie: 'pos-device=owner-token; auth-session=owner-token' } })), /DEVICE_UNAUTHORIZED/);
    await assert.rejects(() => authenticateDevice(new NextRequest(`${origin}/api/tablet/bootstrap?tenantId=other`)), /UNKNOWN_FIELD/);
    const r = await handle(async () => { throw Error('secret database password'); });
    assert.equal(r.status, 500);
    assert.doesNotMatch(await r.text(), /password|database/);
});

test('notice polling projects metadata and never fetches a full print row or raw payload',()=>{
 const source=readFileSync('lib/tablet/queries.ts','utf8');
 assert.doesNotMatch(source,/to_jsonb\(j\)|j\.payload|j\."payload"/);
 assert.match(source,/'payload',NULL/);
 // Keep the canonical classifier instead of a tablet-specific paper-success rule.
 assert.match(source,/classifyV3OperatorPrintJob\(job, key\)/);
 assert.match(source,/"tenantId"=d\."tenantId" AND f\."storeId"=d\."storeId"/);
});
