import test from 'node:test';
import assert from 'node:assert/strict';
import { canonical, submissionBody, cents, money } from '../lib/tablet/contracts';
import { hash, sign, verify, hashHandoff, verifyHandoff } from '../lib/tablet/crypto';
import { legacyTableName } from '../lib/tablet/tables';
const key = '11111111-1111-4111-8111-111111111111', session = '22222222-2222-4222-8222-222222222222';
const body = () => ({ protocol: 1, key, sessionId: session, seq: '1', context: 'signed', lang: 'zh', catalogRevision: 'test', items: [{ productId: 'p', quantity: 1, displayedUnitPrice: '0.10', quoteToken: 'q' }] });
test('submission identity merges identical product rows, fixes ordering, rejects price/token drift and foreign scope', () => {
    const a = body();
    a.items.push({ ...a.items[0], quantity: 2 });
    assert.equal(submissionBody(a).items[0].quantity, 3);
    assert.throws(() => submissionBody({ ...body(), tenantId: 'other' }));
    assert.throws(() => submissionBody({ ...body(), items: [{ ...a.items[0], quantity: 1.2 }] }));
    a.items[1].displayedUnitPrice = '0.11';
    assert.throws(() => submissionBody(a));
    assert.throws(() => submissionBody({ ...body(), seq: '0' }));
    assert.equal(hash(canonical(submissionBody(body()))), hash(canonical(submissionBody(JSON.parse(JSON.stringify(body()))))));
    const b = body();
    b.items[0].displayedUnitPrice = '0.11';
    assert.notEqual(hash(canonical(submissionBody(body()))), hash(canonical(submissionBody(b))));
});
test('money never sums binary floating amounts and supports the largest line quantity', () => {
    assert.equal(money(cents('0.10') * BigInt(3) + cents('0.20')), '0.50');
    assert.equal(money(cents('9999999999.99') * BigInt(999)), '9989999999990.01');
    assert.throws(() => cents('0.1'));
    assert.throws(() => cents('-1.00'));
    assert.throws(() => money(-BigInt(1)));
});
test('canonical audit can represent DB times and bigint without changing original protocol content', () => {
    assert.equal(canonical({ seq: BigInt(2), at: new Date('2026-11-30T00:00:00Z') }), '{"at":"2026-11-30T00:00:00.000Z","seq":"2"}');
    assert.throws(() => canonical(JSON.parse('{"__proto__":{}}')));
});
test('new signatures fail closed without configured secret, are purpose separated and tamper evident', () => {
    const previous = process.env.AUTH_SECRET;
    try {
        delete process.env.AUTH_SECRET;
        assert.throws(() => sign('test', {}));
        process.env.AUTH_SECRET = 'x'.repeat(48);
        const token = sign('quote', { price: '1.00' });
        assert.deepEqual(verify('quote', token), { price: '1.00' });
        assert.throws(() => verify('csrf', token));
        assert.throws(() => verify('quote', token + 'x'));
    }
    finally {
        if (previous === undefined)
            delete process.env.AUTH_SECRET;
        else
            process.env.AUTH_SECRET = previous;
    }
});
test('handoff KDF accepts 3–12 ASCII digits and never grants permission beyond equality', async () => {
    const previous = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = 'y'.repeat(48);
    try {
        for (const invalid of ['12', '1234567890123', '12a', '123\n'])
            await assert.rejects(hashHandoff(invalid), /INVALID_HANDOFF_CODE/);
        const h = await hashHandoff('18376049');
        assert.ok(!h.includes('18376049'));
        assert.equal(await verifyHandoff('18376049', h), true);
        assert.equal(await verifyHandoff('18376048', h), false);
        const short = await hashHandoff('123');
        assert.equal(await verifyHandoff('123', short), true);
        assert.equal(await verifyHandoff('023', short), false);
        const long = await hashHandoff('123456789012');
        assert.equal(await verifyHandoff('123456789012', long), true);
    }
    finally {
        if (previous === undefined)
            delete process.env.AUTH_SECRET;
        else
            process.env.AUTH_SECRET = previous;
    }
});
test('legacy QR exact host/store and single decode preserve room names and reject ambiguity', () => {
    assert.equal(legacyTableName('https://shop.test/menu?code=STORE&table=666%20%E8%BE%BD%E5%AE%81%E5%8E%85', 'https://shop.test', 'STORE'), '666 辽宁厅');
    assert.throws(() => legacyTableName('https://foreign.test/menu?code=STORE&table=1', 'https://shop.test', 'STORE'));
    assert.throws(() => legacyTableName('https://shop.test/menu?code=STORE&table=1&table=2', 'https://shop.test', 'STORE'));
    assert.equal(legacyTableName('https://shop.test/menu?code=STORE&table=%252F', 'https://shop.test', 'STORE'), '%2F');
});
test('accepted notice recovery distinguishes unclaimed, stale, unknown and confirmed sent renotification chains', async () => {
    const { noticeDisposition } = await import('../lib/tablet/queries'), { canonicalV3OriginalPrintJobId } = await import('../lib/v3-print-operator-status');
    const now = new Date('2026-11-30T12:00:00Z'), batch = { id: 'batch', seq: 1, createdAt: '2026-11-30T11:55:00', noticeRequired: true, noticeClaimedAt: null as string | null, noticeWithdrawnAt: null, noticeReportedOutcome: null };
    const row = { submissionId: 'request', mealId: 'meal', batchId: 'batch', billNo: 'BILL', tableName: '1', createdAt: now, chain: [{ batch, job: null }] };
    assert.equal(noticeDisposition(row, now)?.kind, 'UNSENT');
    assert.equal(noticeDisposition(row, now)?.needsRenotify, false);
    assert.equal(noticeDisposition({ ...row, chain: [{ batch: { ...batch, createdAt: '2026-11-30T10:00:00' }, job: null }] }, now)?.needsRenotify, true);
    const unknown = { batch: { ...batch, noticeClaimedAt: now.toISOString() }, job: null };
    assert.equal(noticeDisposition({ ...row, chain: [unknown] }, now)?.kind, 'ATTENTION');
    const key = canonicalV3OriginalPrintJobId('BILL.2', 'KITCHEN'), job = { id: 'job', idempotencyKey: key, schemaVersion: 3, payload: {}, status: 'SUCCEEDED', claimTokenHash: null, claimAttempt: 1, attemptCount: 1, leaseExpiresAt: null, completedAt: now, resultStatus: 'CROSSED', resultCode: 'OK', resultMessage: null, effectBoundary: 'CROSSED', physicalCompletionKnown: false, updatedAt: now };
    assert.equal(noticeDisposition({ ...row, chain: [unknown, { batch: { ...batch, id: 'renotify', seq: 2, noticeClaimedAt: now.toISOString() }, job }] }, now), null);
});
