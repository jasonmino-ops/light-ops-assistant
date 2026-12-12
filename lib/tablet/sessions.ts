import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { invariant, publicReceipt, type Device, type Submission } from './contracts';
import { hash, randomToken, verifyHandoff } from './crypto';
import { audit, transact, loadPolicy, lockDevice, databaseNow, originalReceipt, resolution, type Tx } from './policy';
import { revalidateDevice, type DeviceAuth } from './auth';
import type { Staff } from './staff-auth';
export async function startSession(auth: DeviceAuth, sessionId: string, seq: string) {
    return transact(prisma, async (tx) => {
        const { device: d, policy } = await revalidateDevice(tx, auth, { sessionId, seq }, false);
        invariant(policy.entryEnabled, 'ENTRY_PAUSED', 403);
        await tx.$executeRaw `UPDATE "TabletDevice" SET "sessionState"='IN_USE',"sessionStartedAt"=coalesce("sessionStartedAt",clock_timestamp()) WHERE id=${d.id}::uuid`;
        return { sessionId, seq, preboundTableId: d.preboundTableId, bindingVersion: d.bindingVersion.toString() };
    });
}
export async function handoffGrant(auth: DeviceAuth, sessionId: string, seq: string, code: string) {
    const initial = await prisma.$queryRaw<{
        handoffHash: string | null;
        handoffCodeVersion: number; handoffLockedUntil:Date|null; now:Date;
    }[]> `SELECT "handoffHash","handoffCodeVersion","handoffLockedUntil",clock_timestamp() AS now FROM "TabletStorePolicy" WHERE "tenantId"=${auth.device.tenantId} AND "storeId"=${auth.device.storeId}`;
    invariant(initial[0], 'HANDOFF_UNAVAILABLE', 403);
    const defaultCode = initial[0].handoffHash === null && initial[0].handoffCodeVersion === 0;
    invariant(defaultCode || initial[0].handoffHash, 'HANDOFF_UNAVAILABLE', 403);
    invariant(!(initial[0].handoffLockedUntil&&initial[0].handoffLockedUntil>initial[0].now)&&!(auth.device.handoffLockedUntil&&auth.device.handoffLockedUntil>initial[0].now),'HANDOFF_LOCKED',429);
    const correct = defaultCode ? code === '000' : await verifyHandoff(code, initial[0].handoffHash);
    const token = randomToken();
    const result = await transact(prisma, async (tx) => {
        const p = await loadPolicy(tx, auth.device, true), d = await lockDevice(tx, auth.device, auth.device.id), now = await databaseNow(tx);
        invariant(d.status === 'ACTIVE' && d.credentialHash === auth.tokenHash && d.credentialExpiresAt && d.credentialExpiresAt > now && d.currentSessionId === sessionId && d.sessionSeq.toString() === seq && d.sessionState === 'IN_USE', 'SESSION_FENCED');
        invariant(p.handoffCodeVersion === initial[0].handoffCodeVersion && p.handoffHash === initial[0].handoffHash, 'HANDOFF_CODE_CHANGED');
        // A correct code never bypasses a lock established by concurrent failures.
        invariant(!(p.handoffLockedUntil && p.handoffLockedUntil > now) && !(d.handoffLockedUntil && d.handoffLockedUntil > now), 'HANDOFF_LOCKED', 429);
        if (!correct) {
            await tx.$executeRaw `UPDATE "TabletStorePolicy" SET "handoffFailureCount"=CASE WHEN "handoffWindowAt" IS NULL OR "handoffWindowAt"<${now}::timestamptz-interval '15 minutes' THEN 1 ELSE "handoffFailureCount"+1 END,"handoffWindowAt"=CASE WHEN "handoffWindowAt" IS NULL OR "handoffWindowAt"<${now}::timestamptz-interval '15 minutes' THEN ${now} ELSE "handoffWindowAt" END WHERE id=${p.id}::uuid`;
            await tx.$executeRaw `UPDATE "TabletStorePolicy" SET "handoffLockedUntil"=CASE WHEN "handoffFailureCount">=20 THEN ${now}::timestamptz+interval '15 minutes' ELSE NULL END WHERE id=${p.id}::uuid`;
            await tx.$executeRaw `UPDATE "TabletDevice" SET "handoffFailures"=CASE WHEN "handoffLockedUntil" IS NOT NULL AND "handoffLockedUntil"<=${now} THEN 1 ELSE "handoffFailures"+1 END WHERE id=${d.id}::uuid`;
            await tx.$executeRaw `UPDATE "TabletDevice" SET "handoffLockedUntil"=CASE WHEN "handoffFailures">=5 THEN ${now}::timestamptz+interval '5 minutes' ELSE NULL END WHERE id=${d.id}::uuid`;
            return false;
        }
        await tx.$executeRaw `UPDATE "TabletDevice" SET "handoffGrantHash"=${hash(token)},"grantExpiresAt"=${now}::timestamptz+interval '60 seconds',"grantSessionSeq"=${d.sessionSeq},"grantCodeVersion"=${p.handoffCodeVersion},"handoffFailures"=0,"handoffLockedUntil"=NULL WHERE id=${d.id}::uuid`;
        return true;
    });
    invariant(result, 'HANDOFF_CODE_INVALID', 403);
    return token;
}
async function savedSession(tx: Tx, d: Device, sessionId: string) {
    return tx.$queryRaw<Submission[]> `SELECT * FROM "TabletSubmission" WHERE "tenantId"=${d.tenantId} AND "storeId"=${d.storeId} AND "deviceId"=${d.id}::uuid AND "sessionId"=${sessionId}::uuid ORDER BY id FOR UPDATE`;
}
async function rotate(tx: Tx, d: Device) {
    const next = randomUUID();
    await tx.$executeRaw `UPDATE "TabletDevice" SET "currentSessionId"=${next}::uuid,"sessionSeq"="sessionSeq"+1,"sessionState"='IDLE',"sessionStartedAt"=NULL,"handoffGrantHash"=NULL,"grantExpiresAt"=NULL,"grantSessionSeq"=NULL,"grantCodeVersion"=NULL,"updatedAt"=greatest(clock_timestamp(),"updatedAt"+interval '1 millisecond') WHERE id=${d.id}::uuid`;
    return { newSessionId: next, newSeq: (d.sessionSeq + BigInt(1)).toString() };
}
export async function endSession(auth: DeviceAuth, input: {
    sessionId: string;
    seq: string;
    resolutionKey: string;
    discardDraftConfirmed: boolean;
}, grant: string) {
    invariant(input.discardDraftConfirmed === true, 'CHECK_REQUIRED', 400);
    return transact(prisma, async (tx) => {
        const { device: d, policy: p, now } = await revalidateDevice(tx, auth, { sessionId: input.sessionId, seq: input.seq });
        invariant(grant && d.handoffGrantHash === hash(grant) && d.grantExpiresAt && d.grantExpiresAt > now && d.grantSessionSeq === d.sessionSeq && d.grantCodeVersion === p.handoffCodeVersion, 'HANDOFF_GRANT_INVALID', 403);
        const requests = await savedSession(tx, d, input.sessionId);
        const receipt = { ...resolution('NORMAL_END', d.id, input), resolutionKey: input.resolutionKey, oldSessionId: d.currentSessionId, oldSeq: d.sessionSeq.toString(), ...await rotate(tx, d), bindingVersion: d.bindingVersion.toString(), savedRequests: requests.map(publicReceipt), serverTime: now.toISOString() };
        await audit(tx, d, { userId: null, source: 'HANDOFF_CODE' }, 'NORMAL_END', d.id, input.resolutionKey, receipt);
        return receipt;
    });
}
export type SessionFence = {
    oldSessionId: string;
    seq: string;
    resolutionKey: string;
    reason: string;
    checked: true;
};
export async function resolveSession(s: Staff, id: string, input: SessionFence) {
    return transact(prisma, async (tx) => {
        await loadPolicy(tx, s.scope);
        const d = await lockDevice(tx, s.scope, id), intent = resolution('SESSION_FENCE', id, input);
        const old = await originalReceipt(tx, s.scope, 'SESSION_FENCE', id, input.resolutionKey, intent.resolutionRequestHash);
        if (old)
            return old;
        const now = await databaseNow(tx), requests = await savedSession(tx, d, input.oldSessionId);
        let next: {
            newSessionId: string;
            newSeq: string;
        }, outcome: string;
        if (d.currentSessionId === input.oldSessionId && d.sessionSeq.toString() === input.seq) {
            next = await rotate(tx, d);
            outcome = requests.length ? 'SAVED_REQUESTS_PRESERVED' : 'NO_SAVED_REQUEST_IN_FENCED_SESSION';
        }
        else {
            invariant(d.sessionSeq > BigInt(input.seq), 'INTEGRITY_HOLD');
            const barriers = await tx.operationLog.findMany({ where: { ...s.scope, targetId: id, actionType: { in: ['TABLET_SESSION_BARRIER', 'TABLET_NORMAL_END', 'TABLET_SESSION_FENCE'] }, status: 'SUCCESS' }, select: { payloadSnapshot: true } });
            invariant(barriers.some(b => {
                const r = (b.payloadSnapshot as {
                    receipt?: {
                        oldSessionId?: string;
                        oldSeq?: string;
                    };
                })?.receipt;
                return r?.oldSessionId === input.oldSessionId && r?.oldSeq === input.seq;
            }), 'INTEGRITY_HOLD');
            next = { newSessionId: d.currentSessionId, newSeq: d.sessionSeq.toString() };
            outcome = 'ALREADY_FENCED';
        }
        const [versions] = await tx.$queryRaw<{
            version: Date;
        }[]> `SELECT "updatedAt" AS version FROM "TabletDevice" WHERE id=${id}::uuid`;
        const receipt = { ...intent, deviceVersionAfter: versions.version.toISOString(), resolutionKey: input.resolutionKey, ...s.scope, oldSessionId: input.oldSessionId, oldSeq: input.seq, ...next, bindingVersion: d.bindingVersion.toString(), outcome, savedRequests: requests.map(publicReceipt), serverTime: now.toISOString(), actorSource: s.actor.source };
        await audit(tx, s.scope, s.actor, 'SESSION_FENCE', id, input.resolutionKey, receipt);
        return receipt;
    });
}
