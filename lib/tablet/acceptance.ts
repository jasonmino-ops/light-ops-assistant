import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import * as dining from '@/lib/dine-in/commands';
import { DiningCommandError } from '@/lib/dine-in/types';
import { invariant, TabletError, publicReceipt, type Scope, type Submission } from './contracts';
import { databaseNow, loadPolicy, lockDevice, audit, originalReceipt, resolution, transact, type Tx } from './policy';
import type { Staff } from './staff-auth';
import { tableSnapshot } from './tables';
export type AcceptInput = {
    attemptId: string;
    payloadHash: string;
    mealId: string;
    unopenedAtSubmitAcknowledged: boolean;
    overdueAcknowledged: boolean;
    revokedDeviceAcknowledged: boolean;
};
export type CheckpointContext = {
    mealId: string;
    tableId: string;
    batchId: string;
    seq: number;
    unpaidAmount: string;
};
class RolledBackCheckpoint extends Error {
    constructor(readonly code: string) { super(code); }
}
async function submission(tx: Pick<Tx, '$queryRaw'>, scope: Scope, id: string, lock = false) {
    const rows = await tx.$queryRaw<Submission[]>(Prisma.sql `SELECT * FROM "TabletSubmission" WHERE id=${id}::uuid AND "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId} ${lock ? Prisma.sql `FOR UPDATE` : Prisma.empty}`);
    invariant(rows[0], 'SUBMISSION_NOT_FOUND', 404);
    return rows[0];
}
async function acceptedResult(s: Staff, row: Submission, attemptId: string) {
    invariant(row.acceptedMealId && row.acceptedBatchId, 'INTEGRITY_HOLD');
    const batch = await prisma.diningBatch.findFirst({ where: { ...s.scope, id: row.acceptedBatchId, mealId: row.acceptedMealId, kind: 'ORDER' }, select: { id: true, seq: true } });
    invariant(batch, 'INTEGRITY_HOLD');
    return { outcome: 'ACCEPTED', receipt: publicReceipt(row), attemptId, batch: { batchId: batch.id, seq: batch.seq, replayed: true, meal: await dining.getMealView(prisma, s.scope, row.acceptedMealId) } };
}
export async function acceptSubmission(s: Staff, id: string, input: AcceptInput, blockers: readonly string[]) {
    const original = await submission(prisma, s.scope, id);
    invariant(original.payloadHash === input.payloadHash, 'KEY_CONTENT_CONFLICT');
    if (original.state === 'ACCEPTED') {
        invariant(original.acceptedMealId === input.mealId, 'MEAL_CHANGED');
        return acceptedResult(s, original, input.attemptId);
    }
    invariant(original.state === 'PENDING' && original.quote, 'SUBMISSION_NOT_PENDING');
    // Refuse before entering the old command until the exact frozen integration is installed.
    if (Reflect.get(dining, 'TABLET_CHECKPOINT_PROTOCOL') !== 1)
        return { outcome: 'NOT_COMMITTED', code: 'CORE_CHECKPOINT_NOT_INSTALLED', attemptId: input.attemptId, submissionId: id, payloadHash: input.payloadHash, mealId: input.mealId };
    const checkpoint = async (tx: Tx, context: CheckpointContext) => {
        try {
            await tx.$executeRaw `SET LOCAL lock_timeout='1000ms'`;
            const [isolation] = await tx.$queryRaw<{
                transaction_isolation: string;
            }[]> `SHOW transaction_isolation`;
            invariant(isolation.transaction_isolation === 'read committed', 'ISOLATION_UNSUPPORTED');
            invariant(new Prisma.Decimal(context.unpaidAmount).lte('9999999999.99'), 'ORDER_AMOUNT_TOO_LARGE');
            const [store] = await tx.$queryRaw<{
                status: string;
                businessType: string;
                currencyCode: string;
            }[]> `SELECT status,"businessType","currencyCode" FROM "Store" WHERE id=${s.scope.storeId} AND "tenantId"=${s.scope.tenantId} FOR SHARE`;
            invariant(store?.status === 'ACTIVE' && store.businessType === 'FOOD' && store.currencyCode === 'USD', 'STORE_UNAVAILABLE');
            const p = await loadPolicy(tx, s.scope), d = await lockDevice(tx, s.scope, original.deviceId), row = await submission(tx, s.scope, id, true), now = await databaseNow(tx);
            invariant(p.acceptanceEnabled, 'ACCEPTANCE_PAUSED');
            invariant(row.state === 'PENDING' && row.payloadHash === input.payloadHash && row.quote && row.tableId === context.tableId && context.mealId === input.mealId, 'REJECTION_WON');
            invariant(d.status === 'ACTIVE' || input.revokedDeviceAcknowledged, 'DEVICE_SOURCE_ACK_REQUIRED');
            invariant(!row.overdueAt || row.overdueAt > now || input.overdueAcknowledged, 'OVERDUE_ACK_REQUIRED');
            invariant(!row.ownershipAckRequired || input.unopenedAtSubmitAcknowledged, 'OWNERSHIP_ACK_REQUIRED');
            const table = await tableSnapshot(tx, s.scope, context.tableId);
            invariant(table.mealId === input.mealId && table.mealState === 'OPEN' && table.endedCount === row.observedEndedCount && (!row.observedMealId || row.observedMealId === input.mealId), 'MEAL_CHANGED');
            const products = await tx.$queryRaw<{
                id: string;
                barcode: string;
                name: string;
                spec: string | null;
                sellPrice: Prisma.Decimal;
                status: string;
            }[]>(Prisma.sql `SELECT id,barcode,name,spec,"sellPrice",status FROM "Product" WHERE "tenantId"=${s.scope.tenantId} AND id IN (${Prisma.join(row.quote.lines.map(l => l.productId).sort())}) ORDER BY id FOR SHARE`);
            const sales = await tx.saleRecord.findMany({ where: { ...s.scope, diningBatchId: context.batchId }, orderBy: { productId: 'asc' } });
            invariant(sales.length === row.quote.lines.length, 'QUOTE_CHANGED');
            for (const line of row.quote.lines) {
                const product = products.find(p => p.id === line.productId), sale = sales.find(sale => sale.productId === line.productId);
                invariant(product?.status === 'ACTIVE' && !p.productOverrides[line.productId], 'PRODUCT_UNAVAILABLE');
                invariant(product.barcode === line.barcode && product.name === line.baseName && product.spec === line.spec && product.sellPrice.toFixed(2) === line.unitPrice && sale && sale.barcode === line.barcode && sale.productNameSnapshot === line.baseName && sale.specSnapshot === line.spec && sale.unitPrice.toFixed(2) === line.unitPrice && sale.quantity.eq(line.quantity) && sale.lineAmount.toFixed(2) === line.lineAmount, 'QUOTE_CHANGED');
            }
            const affected = await tx.$executeRaw `UPDATE "TabletSubmission" SET state='ACCEPTED',"acceptedMealId"=${input.mealId},"acceptedBatchId"=${context.batchId},"acceptedOperationId"=${input.attemptId}::uuid,"processedAt"=${now},"processedByActorId"=${s.actor.userId},"processedBySource"=${s.actor.source},"updatedAt"=${now} WHERE id=${id}::uuid AND "tenantId"=${s.scope.tenantId} AND "storeId"=${s.scope.storeId} AND state='PENDING'`;
            invariant(affected === 1, 'REJECTION_WON');
            await audit(tx, s.scope, s.actor, 'ACCEPT', id, input.attemptId, { submissionId: id, payloadHash: input.payloadHash, mealId: input.mealId, batchId: context.batchId });
        }
        catch (error) {
            if (error instanceof TabletError)
                throw new RolledBackCheckpoint(error.code);
            // Only an explicit server-side transaction abort inside this callback is known not to commit.
            const metadata=error instanceof Prisma.PrismaClientKnownRequestError?error.meta:undefined;
            const driver=metadata?.driverAdapterError as {cause?:{kind?:string;originalCode?:string;code?:string}}|undefined;
            const cause=driver?.cause;
            const sqlstate=typeof metadata?.code==='string'?metadata.code:cause?.kind==='postgres'&&cause.originalCode===cause.code?cause.originalCode:undefined;
            if (['55P03', '40P01', '57014'].includes(sqlstate ?? ''))
                throw new RolledBackCheckpoint('BUSY_RETRY_SAME_REQUEST');
            throw error;
        }
    };
    const commandInput = { store: { code: s.store.code, printKitchenTicket: s.store.printKitchenTicket }, mealId: input.mealId, requestKey: `tablet.${id}`, items: original.quote.lines.map(l => ({ barcode: l.barcode, quantity: l.quantity })), newBusinessBlockers: blockers, beforeCommit: checkpoint };
    try {
        const batch = await dining.addOrderBatch(prisma, s.scope, { userId: s.auth.operatorUserId, role: s.auth.role }, commandInput);
        const saved = await submission(prisma, s.scope, id);
        invariant(saved.state === 'ACCEPTED' && saved.acceptedMealId === input.mealId && saved.acceptedBatchId === batch.batchId && saved.payloadHash === input.payloadHash, 'INTEGRITY_HOLD');
        return { outcome: 'ACCEPTED', receipt: publicReceipt(saved), batch, attemptId: input.attemptId };
    }
    catch (error) {
        if (error instanceof RolledBackCheckpoint || error instanceof DiningCommandError) {
            const saved = await submission(prisma, s.scope, id);
            if (saved.state === 'ACCEPTED') {
                if (saved.acceptedMealId !== input.mealId)
                    return { outcome: 'NOT_COMMITTED', code: 'ACCEPTED_ELSEWHERE', receipt: publicReceipt(saved), attemptId: input.attemptId, submissionId: id, payloadHash: input.payloadHash, mealId: input.mealId };
                return acceptedResult(s, saved, input.attemptId);
            }
            return { outcome: 'NOT_COMMITTED', code: error.code, attemptId: input.attemptId, submissionId: id, payloadHash: input.payloadHash, mealId: input.mealId };
        }
        return { outcome: 'UNKNOWN', code: 'ACCEPTANCE_RESULT_UNKNOWN', attemptId: input.attemptId, submissionId: id, payloadHash: input.payloadHash, mealId: input.mealId };
    }
}
export async function rejectSubmission(s: Staff, id: string, reason: string) {
    return transact(prisma, async (tx) => {
        const row = await submission(tx, s.scope, id, true);
        if (row.state === 'REJECTED')
            return publicReceipt(row);
        invariant(row.state === 'PENDING', 'SUBMISSION_NOT_PENDING');
        await tx.$executeRaw `UPDATE "TabletSubmission" SET state='REJECTED',"processedAt"=clock_timestamp(),"processedByActorId"=${s.actor.userId},"processedBySource"=${s.actor.source},"resolutionCode"='EMPLOYEE_REJECTED',reason=${reason},"updatedAt"=clock_timestamp() WHERE id=${id}::uuid`;
        await audit(tx, s.scope, s.actor, 'REJECT', id, randomUUID(), { reason });
        return publicReceipt(await submission(tx, s.scope, id));
    });
}
export async function resolveAcceptance(s: Staff, id: string, input: {
    resolutionKey: string;
    action: 'FENCE_UNCONFIRMED_ACCEPT';
    reason: string;
}) {
    return transact(prisma, async (tx) => {
        const row = await submission(tx, s.scope, id, true), intent = resolution('ACCEPTANCE_FENCE', id, input);
        const old = await originalReceipt(tx, s.scope, 'ACCEPTANCE_FENCE', id, input.resolutionKey, intent.resolutionRequestHash);
        if (old)
            return old;
        let outcome: string;
        if (row.state === 'PENDING') {
            await tx.$executeRaw `UPDATE "TabletSubmission" SET state='REJECTED',"processedAt"=clock_timestamp(),"processedByActorId"=${s.actor.userId},"processedBySource"=${s.actor.source},"resolutionCode"='NOT_ACCEPTED_FENCED',reason=${input.reason},"updatedAt"=clock_timestamp() WHERE id=${id}::uuid AND state='PENDING'`;
            outcome = 'NOT_ACCEPTED_FENCED';
        }
        else
            outcome = row.state === 'ACCEPTED' ? 'ACCEPTED' : 'NOT_ACCEPTED_TERMINAL';
        const receipt = { ...intent, resolutionKey: input.resolutionKey, submissionId: id, payloadHash: row.payloadHash, outcome, mealId: row.acceptedMealId, batchId: row.acceptedBatchId, serverTime: (await databaseNow(tx)).toISOString(), actorSource: s.actor.source };
        await audit(tx, s.scope, s.actor, 'ACCEPTANCE_FENCE', id, input.resolutionKey, receipt);
        return receipt;
    });
}
