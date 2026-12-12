import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { invariant, type Device } from './contracts';
import { hash, pairingCode, randomToken } from './crypto';
import { transact, audit, loadPolicy, lockDevice, databaseNow, originalReceipt, resolution, type Tx } from './policy';
import type { Staff } from './staff-auth';
export async function createDevice(s: Staff, name: string) {
    const code = pairingCode(), handle = randomUUID(), id = randomUUID();
    return transact(prisma, async (tx) => {
        invariant(s.store.businessType === 'FOOD' && s.store.currencyCode === 'USD' && s.auth.role === 'OWNER', 'OWNER_REQUIRED', 403);
        await tx.$executeRaw `INSERT INTO "TabletStorePolicy" (id,"tenantId","storeId") VALUES (${randomUUID()}::uuid,${s.scope.tenantId},${s.scope.storeId}) ON CONFLICT ("tenantId","storeId") DO NOTHING`;
        await loadPolicy(tx, s.scope);
        await tx.$executeRaw `INSERT INTO "TabletDevice" (id,"tenantId","storeId",name,status,"pairHandle","pairCodeHash","pairExpiresAt","currentSessionId","createdByActorId","createdBySource") VALUES (${id}::uuid,${s.scope.tenantId},${s.scope.storeId},${name},'PAIRING',${handle}::uuid,${hash(code)},clock_timestamp()+interval '10 minutes',${randomUUID()}::uuid,${s.actor.userId},${s.actor.source})`;
        await audit(tx, s.scope, s.actor, 'DEVICE_CREATE', id, randomUUID(), { deviceId: id });
        return { deviceId: id, handle, code, expiresInSeconds: 600 };
    });
}
function pairingAuditKey(token: string) {
    return `tablet-browser-pairing:${hash(token)}`;
}

async function browserPairingSpent(db: Pick<Tx, 'operationLog'>, token: string): Promise<boolean> {
    return !!await db.operationLog.findFirst({
        where: { requestId: pairingAuditKey(token), actionType: 'TABLET_DEVICE_CLAIM', status: 'SUCCESS' },
        select: { id: true },
    });
}

async function lockPairingIdentity(tx: Tx, token: string) {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`tablet-pairing:${hash(token)}`}, 0)) IS NULL AS locked`;
}

export async function claimDevice(handle: string, code: string, browserToken?: string) {
    const token = browserToken ?? randomToken();
    const result = await transact(prisma, async (tx) => {
        if (browserToken) {
            await lockPairingIdentity(tx, browserToken);
            invariant(!await browserPairingSpent(tx, browserToken), 'PAIRING_ALREADY_BOUND', 409);
        }
        const [initial] = await tx.$queryRaw<Device[]> `SELECT * FROM "TabletDevice" WHERE "pairHandle"=${handle}::uuid`;
        invariant(initial, 'PAIRING_UNAVAILABLE', 403);
        await loadPolicy(tx, initial);
        const d = await lockDevice(tx, initial, initial.id), now = await databaseNow(tx);
        invariant(d.status === 'PAIRING' && d.pairHandle === handle && d.pairExpiresAt && d.pairExpiresAt > now && d.pairFailureCount < 5, 'PAIRING_UNAVAILABLE', 403);
        if (hash(code) !== d.pairCodeHash) {
            await tx.$executeRaw `UPDATE "TabletDevice" SET "pairFailureCount"="pairFailureCount"+1 WHERE id=${d.id}::uuid`;
            return { ok: false as const };
        }
        const fingerprint = hash(token).slice(0, 12).toUpperCase();
        await tx.$executeRaw `UPDATE "TabletDevice" SET status='APPROVAL_PENDING',"credentialHash"=${hash(token)},"credentialExpiresAt"=clock_timestamp()+interval '90 days',"claimFingerprint"=${fingerprint},"pairHandle"=NULL,"pairCodeHash"=NULL,"pairExpiresAt"=NULL,"updatedAt"=clock_timestamp() WHERE id=${d.id}::uuid`;
        await audit(tx, d, { userId: null, source: 'TABLET_PAIRING' }, 'DEVICE_CLAIM', d.id,
            browserToken ? pairingAuditKey(browserToken) : randomUUID(), { deviceId: d.id, fingerprint });
        return { ok: true as const, deviceId: d.id, fingerprint };
    });
    invariant(result.ok, 'PAIRING_UNAVAILABLE', 403);
    return { token, deviceId: result.deviceId, fingerprint: result.fingerprint };
}
const STORE_CODE_SOURCE = 'TABLET_STORE_CODE';

export async function storePairingSetupExpired(token: string): Promise<boolean> {
    const [row] = await prisma.$queryRaw<{ expired: boolean }[]>`
        SELECT ("credentialExpiresAt" <= clock_timestamp()) AS expired
          FROM "TabletDevice"
         WHERE "credentialHash"=${hash(token)}`;
    return row ? row.expired === true : browserPairingSpent(prisma, token);
}

export async function requireUnboundPairing(previousToken: string | undefined, allowLegacyExpiry = false) {
    if (!previousToken) return;
    const [previous] = await prisma.$queryRaw<{ replaceable: boolean }[]>`
        SELECT (status='APPROVAL_PENDING' AND "credentialExpiresAt"<=clock_timestamp() AND
             (${allowLegacyExpiry} OR "createdBySource"=${STORE_CODE_SOURCE})) AS replaceable
          FROM "TabletDevice" WHERE "credentialHash"=${hash(previousToken)}`;
    invariant(!previous || previous.replaceable, 'PAIRING_ALREADY_BOUND', 409);
}

export async function requestDeviceByStoreCode(storeCode: string, token: string, previousToken?: string) {
    if (previousToken !== token) await requireUnboundPairing(previousToken);
    const tokenHash = hash(token);
    const fingerprint = tokenHash.slice(0, 12).toUpperCase();
    return transact(prisma, async tx => {
        await lockPairingIdentity(tx, token);
        const store = await tx.store.findUnique({
            where: { code: storeCode },
            select: { id: true, tenantId: true, status: true, businessType: true, currencyCode: true },
        });
        invariant(store?.status === 'ACTIVE' && store.businessType === 'FOOD' && store.currencyCode === 'USD', 'PAIRING_UNAVAILABLE', 403);
        const scope = { tenantId: store.tenantId, storeId: store.id };
        await tx.$executeRaw`INSERT INTO "TabletStorePolicy" (id,"tenantId","storeId") VALUES (${randomUUID()}::uuid,${scope.tenantId},${scope.storeId}) ON CONFLICT ("tenantId","storeId") DO NOTHING`;
        await loadPolicy(tx, scope, true);
        const [existing] = await tx.$queryRaw<(Device & { now: Date })[]>`SELECT *,clock_timestamp() AS now FROM "TabletDevice" WHERE "credentialHash"=${tokenHash}`;
        if (existing) {
            invariant(existing.createdBySource === STORE_CODE_SOURCE && existing.tenantId === scope.tenantId && existing.storeId === scope.storeId &&
                ['APPROVAL_PENDING', 'ACTIVE'].includes(existing.status) && existing.credentialExpiresAt && existing.credentialExpiresAt > existing.now,
                'PAIRING_UNAVAILABLE', 403);
            return { deviceId: existing.id, fingerprint };
        }
        invariant(!await browserPairingSpent(tx, token), 'PAIRING_ALREADY_BOUND', 409);
        const [recent] = await tx.$queryRaw<{ count: bigint }[]>`
            SELECT count(*) FROM "TabletDevice" WHERE "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId}
              AND "createdBySource"=${STORE_CODE_SOURCE} AND "createdAt">clock_timestamp()-interval '15 minutes'`;
        invariant(recent.count < BigInt(5), 'PAIRING_RATE_LIMITED', 429);
        const id = randomUUID();
        await tx.$executeRaw`INSERT INTO "TabletDevice" (id,"tenantId","storeId",name,status,"credentialHash","credentialExpiresAt","claimFingerprint","currentSessionId","createdBySource")
          VALUES (${id}::uuid,${scope.tenantId},${scope.storeId},'点餐平板','APPROVAL_PENDING',${tokenHash},clock_timestamp()+interval '15 minutes',${fingerprint},${randomUUID()}::uuid,${STORE_CODE_SOURCE})`;
        await audit(tx, scope, { userId: null, source: STORE_CODE_SOURCE }, 'DEVICE_CLAIM', id, pairingAuditKey(token), { deviceId: id, fingerprint });
        return { deviceId: id, fingerprint };
    });
}

export async function deviceAction(s: Staff, id: string, input: Record<string, unknown>) {
    const newPairCode = input.action === 'ROTATE_PAIRING' ? pairingCode() : null;
    const result = await transact(prisma, async (tx) => {
        await loadPolicy(tx, s.scope);
        const d = await lockDevice(tx, s.scope, id);
        const action = input.action;
        const owner = !['PREBIND', 'UNBIND'].includes(String(action));
        invariant(!owner || s.auth.role === 'OWNER', 'OWNER_REQUIRED', 403);
        const key = String(input.actionKey);
        const intent = resolution('DEVICE_ACTION', id, input);
        const old = await originalReceipt(tx, s.scope, 'DEVICE_ACTION', id, key, intent.resolutionRequestHash);
        if (old)
            return old;
        const version = (d as Device & {
            updatedAt: Date;
        }).updatedAt.toISOString();
        invariant(input.expectedVersion === version, 'DEVICE_CHANGED');
        invariant(d.status !== 'REVOKED', 'DEVICE_REVOKED');
        if (action === 'RENAME') {
            invariant(typeof input.name === 'string' && input.name.trim().length > 0 && input.name.length <= 80, 'INVALID_NAME', 400);
            await tx.$executeRaw `UPDATE "TabletDevice" SET name=${input.name.trim()} WHERE id=${id}::uuid`;
        }
        else if (action === 'APPROVE') {
            if (d.createdBySource === STORE_CODE_SOURCE) invariant(s.actor.source === 'ACCOUNT', 'OWNER_REQUIRED', 403);
            invariant(d.status === 'APPROVAL_PENDING' && input.fingerprint === d.claimFingerprint, 'PAIRING_FINGERPRINT_MISMATCH');
            invariant(d.credentialExpiresAt && d.credentialExpiresAt > await databaseNow(tx), 'DEVICE_CREDENTIAL_EXPIRED');
            await tx.$executeRaw `UPDATE "TabletDevice" SET status='ACTIVE',"approvedAt"=clock_timestamp(),"approvedByActorId"=${s.actor.userId},"approvedBySource"=${s.actor.source},
              "credentialExpiresAt"=CASE WHEN "createdBySource"=${STORE_CODE_SOURCE} THEN clock_timestamp()+interval '90 days' ELSE "credentialExpiresAt" END WHERE id=${id}::uuid`;
        }
        else if (action === 'ROTATE_PAIRING') {
            invariant(['PAIRING', 'APPROVAL_PENDING'].includes(d.status), 'DEVICE_CHANGED');
            const handle = randomUUID();
            await tx.$executeRaw `UPDATE "TabletDevice" SET status='PAIRING',"pairHandle"=${handle}::uuid,"pairCodeHash"=${hash(newPairCode!)},"pairExpiresAt"=clock_timestamp()+interval '10 minutes',"pairFailureCount"=0,"credentialHash"=NULL,"credentialVersion"="credentialVersion"+1,"claimFingerprint"=NULL WHERE id=${id}::uuid`;
            await tx.$executeRaw `UPDATE "TabletDevice" SET "updatedAt"=greatest(clock_timestamp(),"updatedAt"+interval '1 millisecond') WHERE id=${id}::uuid`;
            const receipt = { ...intent, actionKey: key, deviceId: id, action, handle, expiresInSeconds: 600 };
            await audit(tx, s.scope, s.actor, 'DEVICE_ACTION', id, key, receipt);
            return { ...receipt, code: newPairCode };
        }
        else if (action === 'PREBIND' || action === 'UNBIND') {
            invariant(d.status === 'ACTIVE' && d.sessionState === 'IDLE' && input.expectedSessionId === d.currentSessionId && input.expectedBindingVersion === d.bindingVersion.toString(), 'DEVICE_SESSION_CHANGED');
            let tableId: string | null = null;
            if (action === 'PREBIND') {
                invariant(typeof input.tableId === 'string' && input.tableId.length <= 128, 'TABLE_REQUIRED', 400);
                const [table] = await tx.$queryRaw<{
                    id: string;
                }[]> `SELECT id FROM "DiningTable" WHERE id=${input.tableId} AND "tenantId"=${s.scope.tenantId} AND "storeId"=${s.scope.storeId} AND "isActive"=true`;
                invariant(table, 'TABLE_NOT_ACTIVE');
                tableId = table.id;
            }
            await tx.$executeRaw `UPDATE "TabletDevice" SET "preboundTableId"=${tableId},"bindingVersion"="bindingVersion"+1 WHERE id=${id}::uuid`;
        }
        else {
            invariant(['DISABLE', 'ENABLE', 'REVOKE'].includes(String(action)), 'INVALID_DEVICE_ACTION', 400);
            invariant(action !== 'DISABLE' || d.status === 'ACTIVE', 'DEVICE_CHANGED');
            invariant(action !== 'ENABLE' || d.status === 'DISABLED' && d.credentialExpiresAt && d.credentialExpiresAt > await databaseNow(tx), 'DEVICE_CREDENTIAL_EXPIRED');
            const status = action === 'REVOKE' ? 'REVOKED' : action === 'ENABLE' ? 'ACTIVE' : 'DISABLED';
            const newSession = randomUUID();
            await tx.$executeRaw `UPDATE "TabletDevice" SET status=${status},"credentialHash"=CASE WHEN ${status}='REVOKED' THEN NULL ELSE "credentialHash" END,"currentSessionId"=${newSession}::uuid,"sessionSeq"="sessionSeq"+1,"sessionState"='IDLE',"sessionStartedAt"=NULL,"handoffGrantHash"=NULL,"grantExpiresAt"=NULL,"grantSessionSeq"=NULL,"grantCodeVersion"=NULL WHERE id=${id}::uuid`;
            if (action === 'REVOKE')
                await tx.$executeRaw `UPDATE "TabletDevice" SET "credentialHash"=NULL,"credentialVersion"="credentialVersion"+1,"revokedAt"=clock_timestamp(),"revokedByActorId"=${s.actor.userId},"revokedBySource"=${s.actor.source},"pairHandle"=NULL,"pairCodeHash"=NULL,"pairExpiresAt"=NULL WHERE id=${id}::uuid`;
            await audit(tx, s.scope, s.actor, 'SESSION_BARRIER', id, randomUUID(), { oldSessionId: d.currentSessionId, oldSeq: d.sessionSeq.toString(), newSessionId: newSession, newSeq: (d.sessionSeq + BigInt(1)).toString(), action });
        }
        await tx.$executeRaw `UPDATE "TabletDevice" SET "updatedAt"=greatest(clock_timestamp(),"updatedAt"+interval '1 millisecond') WHERE id=${id}::uuid`;
        const receipt = { ...intent, actionKey: key, deviceId: id, action, bindingPreservedUnlessExplicitPrebind: true };
        await audit(tx, s.scope, s.actor, 'DEVICE_ACTION', id, key, receipt);
        return receipt;
    });
    return result;
}
