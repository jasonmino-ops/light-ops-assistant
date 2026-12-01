import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/prisma';
import { hash } from './crypto';
import { canonical, invariant, TabletError, publicReceipt, type SubmitBody, type Submission } from './contracts';
import { revalidateDevice, type DeviceAuth } from './auth';
import { quote } from './catalog';
import { contextFor, tableSnapshot } from './tables';
import { transact } from './policy';
export async function receiveSubmission(auth: DeviceAuth, body: SubmitBody) {
    const payloadHash = hash(canonical(body));
    return transact(prisma, async (tx) => {
        const { device: d, policy, now } = await revalidateDevice(tx, auth, { sessionId: body.sessionId, seq: body.seq });
        const [old] = await tx.$queryRaw<Submission[]> `SELECT * FROM "TabletSubmission" WHERE "tenantId"=${d.tenantId} AND "storeId"=${d.storeId} AND "submissionKey"=${body.key}::uuid FOR UPDATE`;
        if (old) {
            invariant(old.deviceId === d.id && old.sessionId === body.sessionId && old.payloadHash === payloadHash, 'KEY_CONTENT_CONFLICT');
            return { outcome: old.state === 'SEALED' ? 'FAILED' : 'RECEIVED', receipt: publicReceipt(old) };
        }
        const [limits] = await tx.$queryRaw<{
            submitMinuteCount: number;
            submitHourCount: number;
        }[]> `
      UPDATE "TabletDevice" SET
      "submitMinuteCount"=CASE WHEN "submitMinuteAt" IS NULL OR "submitMinuteAt" < ${now}::timestamptz-interval '1 minute' THEN 1 ELSE "submitMinuteCount"+1 END,
      "submitMinuteAt"=CASE WHEN "submitMinuteAt" IS NULL OR "submitMinuteAt" < ${now}::timestamptz-interval '1 minute' THEN ${now} ELSE "submitMinuteAt" END,
      "submitHourCount"=CASE WHEN "submitHourAt" IS NULL OR "submitHourAt" < ${now}::timestamptz-interval '1 hour' THEN 1 ELSE "submitHourCount"+1 END,
      "submitHourAt"=CASE WHEN "submitHourAt" IS NULL OR "submitHourAt" < ${now}::timestamptz-interval '1 hour' THEN ${now} ELSE "submitHourAt" END
      WHERE id=${d.id}::uuid RETURNING "submitMinuteCount","submitHourCount"`;
        invariant(limits.submitMinuteCount <= 10 && limits.submitHourCount <= 60, 'SUBMISSION_RATE_LIMIT', 429);
        const id = randomUUID();
        let result: Awaited<ReturnType<typeof quote>>, table: Awaited<ReturnType<typeof tableSnapshot>>, ownershipAckRequired = false;
        try {
            invariant(policy.entryEnabled, 'ENTRY_PAUSED');
            const existing = await tx.$queryRaw<{
                id: string;
            }[]> `SELECT id FROM "TabletSubmission" WHERE "deviceId"=${d.id}::uuid AND "sessionId"=${body.sessionId}::uuid AND "receivedAt" IS NOT NULL`;
            invariant(existing.length === 0, 'SESSION_ALREADY_RECEIVED');
            const context = contextFor(d, body.context);
            table = await tableSnapshot(tx, d, context.tableId);
            invariant(table.endedCount.toString() === context.endedCount && (!context.observedMealId || context.observedMealId === table.mealId), 'TABLE_CONTEXT_CHANGED');
            ownershipAckRequired = context.ownershipAckRequired || !table.mealId;
            result = await quote(tx, d, policy, body);
        }
        catch (error) {
            if (!(error instanceof TabletError))
                throw error;
            const [sealed] = await tx.$queryRaw<Submission[]> `
        INSERT INTO "TabletSubmission" (id,"tenantId","storeId","deviceId","submissionKey","sessionId","sessionSeq","payloadHash","canonicalRequest",state,"resolutionCode")
        VALUES (${id}::uuid,${d.tenantId},${d.storeId},${d.id}::uuid,${body.key}::uuid,${body.sessionId}::uuid,${BigInt(body.seq)},${payloadHash},${canonical(body)}::jsonb,'SEALED',${error.code}) RETURNING *`;
            return { outcome: 'FAILED', receipt: publicReceipt(sealed) };
        }
        const [saved] = await tx.$queryRaw<Submission[]> `
      INSERT INTO "TabletSubmission" (id,"tenantId","storeId","deviceId","submissionKey","sessionId","sessionSeq","payloadHash","canonicalRequest",state,"tableId","tableNameSnapshot","areaKindSnapshot","observedMealId","observedEndedCount","ownershipAckRequired",quote,"receivedAt","overdueAt")
      VALUES (${id}::uuid,${d.tenantId},${d.storeId},${d.id}::uuid,${body.key}::uuid,${body.sessionId}::uuid,${BigInt(body.seq)},${payloadHash},${canonical(body)}::jsonb,'PENDING',${table.id},${table.name},${table.areaKind},${table.mealId},${table.endedCount},${ownershipAckRequired},${canonical(result)}::jsonb,${now},${now}::timestamptz+interval '15 minutes') RETURNING *`;
        return { outcome: 'RECEIVED', receipt: publicReceipt(saved) };
    });
}
export async function lookupSubmission(auth: DeviceAuth, key: string, payloadHash: string) {
    const d = auth.device;
    const [r] = await prisma.$queryRaw<Submission[]> `SELECT * FROM "TabletSubmission" WHERE "tenantId"=${d.tenantId} AND "storeId"=${d.storeId} AND "submissionKey"=${key}::uuid AND "deviceId"=${d.id}::uuid AND "sessionId"=${d.currentSessionId}::uuid AND "sessionSeq"=${d.sessionSeq}`;
    if (!r)
        return { outcome: 'MISSING', receipt: null };
    invariant(r.payloadHash === payloadHash, 'KEY_CONTENT_CONFLICT');
    return { outcome: r.state === 'SEALED' ? 'FAILED' : 'RECEIVED', receipt: publicReceipt(r) };
}
