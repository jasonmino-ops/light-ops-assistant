import { Prisma, type PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { canonical, invariant, type Scope, type Actor, type Policy, type Device } from './contracts';
import { hash } from './crypto';
const explicitDefaultHandoff = 'default-000-v1';

export function handoffMode({ handoffHash, handoffCodeVersion }: Pick<Policy, 'handoffHash' | 'handoffCodeVersion'>) {
    if (handoffHash === explicitDefaultHandoff || (handoffHash === null && handoffCodeVersion === 0)) return 'DEFAULT';
    return handoffHash === null ? 'DISABLED' : 'CUSTOM';
}

export type Tx = Prisma.TransactionClient;
export type Db = Pick<PrismaClient, '$transaction' | '$queryRaw' | '$executeRaw'>;
export const transact = <T>(db: Db, fn: (tx: Tx) => Promise<T>) => db.$transaction(async (tx) => { await tx.$executeRaw `SET LOCAL TIME ZONE 'UTC'`; return fn(tx); }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, maxWait: 5000, timeout: 15000 });
export async function databaseNow(tx: Pick<Tx, '$queryRaw'>) { const [r] = await tx.$queryRaw<{
    now: Date;
}[]> `SELECT clock_timestamp() AS now`; return r.now; }
export async function loadPolicy(tx: Pick<Tx, '$queryRaw'>, scope: Scope, write = false) {
    const rows = await tx.$queryRaw<Policy[]>(Prisma.sql `SELECT * FROM "TabletStorePolicy" WHERE "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId} ${write ? Prisma.sql `FOR UPDATE` : Prisma.sql `FOR SHARE`}`);
    invariant(rows[0], 'TABLET_NOT_ENABLED', 403);
    return rows[0];
}
export async function lockDevice(tx: Tx, scope: Scope, id: string) {
    const [r] = await tx.$queryRaw<Device[]> `SELECT * FROM "TabletDevice" WHERE id=${id}::uuid AND "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId} FOR UPDATE`;
    invariant(r, 'DEVICE_NOT_FOUND', 404);
    return r;
}
export async function audit(tx: Tx, scope: Scope, actor: Actor, kind: string, target: string, key: string, receipt: unknown) {
    await tx.operationLog.create({ data: { tenantId: scope.tenantId, storeId: scope.storeId, userId: actor.userId, actionType: `TABLET_${kind}`, targetType: 'Tablet', targetId: target, requestId: key, status: 'SUCCESS', payloadSnapshot: JSON.parse(canonical({ actorSource: actor.source, receipt })) } });
}
export async function originalReceipt(tx: Pick<Tx, 'operationLog'>, scope: Scope, kind: string, target: string, key: string, resolutionRequestHash?: string) {
    const rows = await tx.operationLog.findMany({ where: { tenantId: scope.tenantId, storeId: scope.storeId, actionType: `TABLET_${kind}`, targetId: target, requestId: key, status: 'SUCCESS' }, select: { payloadSnapshot: true }, take: 2 });
    invariant(rows.length <= 1, 'INTEGRITY_HOLD');
    if (!rows[0])
        return null;
    const receipt = (rows[0].payloadSnapshot as {
        receipt: Record<string, unknown>;
    }).receipt;
    invariant(receipt && (!resolutionRequestHash || receipt.resolutionRequestHash === resolutionRequestHash), 'RESOLUTION_CONTENT_CONFLICT');
    return receipt;
}
export function resolution(kind: string, targetId: string, body: unknown) { return { kind, targetId, resolutionRequestHash: hash(canonical(body)), receiptId: randomUUID() }; }
export async function updatePolicy(db: Db, scope: Scope, actor: Actor, input: {
    expectedVersion: string;
    entryEnabled?: boolean;
    acceptanceEnabled?: boolean;
    code?: string | null;
    restoreDefaultHandoff?: true;
    productOverrides?: Record<string, 'SOLD_OUT' | 'STAFF_ONLY'>;
}) {
    const { hashHandoff } = await import('./crypto');
    invariant(input.code !== '000' && (!input.restoreDefaultHandoff || input.code === undefined), 'DEFAULT_HANDOFF_CONFIRMATION_REQUIRED', 400);
    const codeHash = input.restoreDefaultHandoff ? explicitDefaultHandoff :
        input.code == null ? input.code : await hashHandoff(input.code);
    return transact(db, async (tx) => {
        const p = await loadPolicy(tx, scope, true);
        invariant(p.version.toString() === input.expectedVersion, 'POLICY_CHANGED');
        if (input.productOverrides) {
            const ids = Object.keys(input.productOverrides);
            invariant(ids.length <= 1000 && Object.values(input.productOverrides).every(v => ['SOLD_OUT', 'STAFF_ONLY'].includes(v)), 'INVALID_OVERRIDES', 400);
            if (ids.length) {
                const products = await tx.product.findMany({ where: { tenantId: scope.tenantId, id: { in: ids } }, select: { id: true } });
                invariant(products.length === ids.length, 'INVALID_OVERRIDES', 400);
            }
        }
        await tx.$executeRaw `UPDATE "TabletStorePolicy" SET "entryEnabled"=${input.entryEnabled ?? p.entryEnabled},"acceptanceEnabled"=${input.acceptanceEnabled ?? p.acceptanceEnabled},"productOverrides"=${canonical(input.productOverrides ?? p.productOverrides)}::jsonb,"handoffHash"=${codeHash === undefined ? p.handoffHash : codeHash},"handoffCodeVersion"="handoffCodeVersion"+${codeHash === undefined ? 0 : 1},"handoffFailureCount"=CASE WHEN ${codeHash !== undefined} THEN 0 ELSE "handoffFailureCount" END,"handoffLockedUntil"=CASE WHEN ${codeHash !== undefined} THEN NULL ELSE "handoffLockedUntil" END,"version"="version"+1,"updatedAt"=clock_timestamp(),"updatedByActorId"=${actor.userId},"updatedBySource"=${actor.source} WHERE id=${p.id}::uuid`;
        await audit(tx, scope, actor, 'POLICY_UPDATE', p.id, randomUUID(), {
            codeChanged: codeHash !== undefined,
            ...(codeHash !== undefined && { handoffMode: handoffMode({ handoffHash: codeHash, handoffCodeVersion: p.handoffCodeVersion + 1 }) }),
            entryEnabled: input.entryEnabled,
            acceptanceEnabled: input.acceptanceEnabled,
        });
        return { updated: true };
    });
}
