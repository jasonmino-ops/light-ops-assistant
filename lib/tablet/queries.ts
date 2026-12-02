import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { deriveDiningNoticeStatus, kitchenAwareness, diningNoticeStale } from '@/lib/dine-in/kitchen-notice';
import { canonicalV3OriginalPrintJobId, classifyV3OperatorPrintJob } from '@/lib/v3-print-operator-status';
import { invariant, publicReceipt, type Scope, type Submission } from './contracts';
import { sign, verify } from './crypto';
import { staffCsrf, staffActorContext, type Staff } from './staff-auth';
type ChainEntry = {
    batch: {
        id: string;
        seq: number;
        createdAt: string;
        noticeRequired: boolean;
        noticeClaimedAt: string | null;
        noticeWithdrawnAt: string | null;
        noticeReportedOutcome: string | null;
        kitchenLineIds?: string[];
    };
    job: Parameters<typeof classifyV3OperatorPrintJob>[0];
};
type NoticeRow = {
    submissionId: string;
    mealId: string;
    batchId: string;
    billNo: string;
    tableName: string;
    createdAt: Date;
    chain: ChainEntry[];
    activeLineIds?: string[];
    hasMissingLine?: boolean;
};
const utcDate = (s: string) => new Date(/[zZ]|[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`);
export function noticeDisposition(raw: NoticeRow, now: Date) {
    const row = { ...raw, createdAt: raw.createdAt instanceof Date ? raw.createdAt : utcDate(String(raw.createdAt)) };
    const states = row.chain.map(({ batch: b, job }) => {
        const key = canonicalV3OriginalPrintJobId(`${row.billNo}.${b.seq}`, 'KITCHEN');
        return deriveDiningNoticeStatus({ required: b.noticeRequired, claimed: !!b.noticeClaimedAt, withdrawn: !!b.noticeWithdrawnAt, reportedOutcome: b.noticeReportedOutcome, deliverable: true, stale: diningNoticeStale(utcDate(b.createdAt), now), evidence: job ? classifyV3OperatorPrintJob(job, key).state : null });
    });
    // Each subset carries evidence only for its selected original lines.
    // Legacy callers without line IDs retain the original whole-chain behavior.
    if (row.hasMissingLine)
        return { ...row, chain: undefined, activeLineIds: undefined, hasMissingLine: undefined, kind: 'ATTENTION', needsRenotify: false };
    const lineSets = row.chain.map(entry => new Set(entry.batch.kitchenLineIds ?? []));
    const covers = (index: number, id: string) => {
        const b = row.chain[index].batch;
        return b.id === row.batchId || lineSets[index].size === 0 || lineSets[index].has(id);
    };
    const originalIds = row.chain.find(entry => entry.batch.id === row.batchId)?.batch.kitchenLineIds ?? [];
    const canceledUnknown = row.activeLineIds !== undefined && originalIds.some(id => !row.activeLineIds!.includes(id) && states.some((state, index) => state === 'UNKNOWN' && covers(index, id)));
    if (canceledUnknown)
        return { ...row, chain: undefined, activeLineIds: undefined, hasMissingLine: undefined, kind: 'ATTENTION', needsRenotify: false };
    const uncovered = row.activeLineIds === undefined ? [kitchenAwareness(states)] : row.activeLineIds.map(id => kitchenAwareness(states.filter((_state, index) => covers(index, id)))).filter(state => state !== 'SENT');
    if (uncovered.length === 0 || uncovered.every(state => state === 'SENT'))
        return null;
    if (uncovered.includes('UNKNOWN'))
        return { ...row, chain: undefined, activeLineIds: undefined, hasMissingLine: undefined, kind: 'ATTENTION', needsRenotify: false };
    const pending = row.chain.filter((c, index) => states[index] === 'PENDING_SUBMIT');
    const originalPending = pending.find(entry => entry.batch.id === row.batchId);
    if (originalPending)
        return { ...row, chain: undefined, activeLineIds: undefined, hasMissingLine: undefined, kind: 'UNSENT', needsRenotify: false };
    // The tablet action can claim only the original batch; open the bill to
    // handle an independently pending subset instead of offering a dead button.
    if (pending.length)
        return { ...row, chain: undefined, activeLineIds: undefined, hasMissingLine: undefined, kind: 'ATTENTION', needsRenotify: false };
    const staleOriginal = row.chain.find(entry => entry.batch.id === row.batchId && entry.batch.noticeRequired && !entry.batch.noticeClaimedAt && !entry.batch.noticeWithdrawnAt);
    if (staleOriginal)
        return { ...row, chain: undefined, activeLineIds: undefined, hasMissingLine: undefined, kind: 'UNSENT', needsRenotify: true };
    return { ...row, chain: undefined, activeLineIds: undefined, hasMissingLine: undefined, kind: 'ATTENTION', needsRenotify: true };
}
/** One snapshot/roundtrip for the store summary and accepted notice chains; no claim/write/bridge. */
export async function staffSummary(s: Staff) {
    const [r] = await prisma.$queryRaw<{
        now: Date;
        pendingCount: bigint;
        overdueCount: bigint;
        oldestReceivedAt: Date | null;
        revision: string;
        configured: boolean;
        tabletOrderingEnabled: boolean;
        notices: NoticeRow[];
    }[]> `
    WITH pending AS (
      SELECT * FROM "TabletSubmission" WHERE "tenantId"=${s.scope.tenantId} AND "storeId"=${s.scope.storeId} AND state='PENDING'
    ), policy AS (
      SELECT ("entryEnabled" OR "acceptanceEnabled") AS enabled
      FROM "TabletStorePolicy" WHERE "tenantId"=${s.scope.tenantId} AND "storeId"=${s.scope.storeId}
    ), notices AS (
      SELECT su.id AS "submissionId",m.id AS "mealId",b.id AS "batchId",m."billNo",t.name AS "tableName",b."createdAt",
        ARRAY(SELECT line.id FROM "SaleRecord" line WHERE line.id = ANY(b."kitchenLineIds") AND line."tenantId"=b."tenantId" AND line."storeId"=b."storeId" AND line."diningBatchId"=b.id AND line.status <> 'CANCELLED' ORDER BY line.id) AS "activeLineIds",
        (cardinality(b."kitchenLineIds") = 0 OR EXISTS(SELECT 1 FROM unnest(b."kitchenLineIds") AS target(line_id) WHERE NOT EXISTS (SELECT 1 FROM "SaleRecord" line WHERE line.id=target.line_id AND line."tenantId"=b."tenantId" AND line."storeId"=b."storeId" AND line."diningBatchId"=b.id))) AS "hasMissingLine",
        jsonb_agg(jsonb_build_object('batch',jsonb_build_object('id',c.id,'seq',c.seq,'createdAt',c."createdAt",'noticeRequired',c."noticeRequired",'noticeClaimedAt',c."noticeClaimedAt",'noticeWithdrawnAt',c."noticeWithdrawnAt",'noticeReportedOutcome',c."noticeReportedOutcome",'kitchenLineIds',c."kitchenLineIds"),
          'job',CASE WHEN j.id IS NULL THEN NULL ELSE jsonb_build_object(
            'id',j.id,'idempotencyKey',j."idempotencyKey",'schemaVersion',j."schemaVersion",'payload',NULL,'status',j.status,
            'claimTokenHash',j."claimTokenHash",'claimAttempt',j."claimAttempt",'attemptCount',j."attemptCount",'leaseExpiresAt',j."leaseExpiresAt",'completedAt',j."completedAt",
            'resultStatus',j."resultStatus",'resultCode',j."resultCode",'resultMessage',j."resultMessage",'effectBoundary',j."effectBoundary",'physicalCompletionKnown',j."physicalCompletionKnown",'updatedAt',j."updatedAt") END) ORDER BY c.seq) AS chain
      FROM "TabletSubmission" su JOIN "DiningBatch" b ON b.id=su."acceptedBatchId" AND b."tenantId"=su."tenantId" AND b."storeId"=su."storeId"
      JOIN "DiningMeal" m ON m.id=b."mealId" AND m."tenantId"=b."tenantId" AND m."storeId"=b."storeId"
      JOIN "DiningTable" t ON t.id=m."tableId"
      JOIN "DiningBatch" c ON c."mealId"=m.id AND (c.id=b.id OR c.kind='RENOTIFY' AND c."refBatchId"=b.id)
      LEFT JOIN "EshopTrayPrintJob" j ON j."tenantId"=m."tenantId" AND j."storeId"=m."storeId" AND j."idempotencyKey"='network:'||encode(sha256(convert_to('cashier-network-v2:'||m."billNo"||'.'||c.seq||':KITCHEN','UTF8')),'hex')
      WHERE su."tenantId"=${s.scope.tenantId} AND su."storeId"=${s.scope.storeId} AND su.state='ACCEPTED' AND b.kind='ORDER' AND b."noticeRequired" AND b."noticeWithdrawnAt" IS NULL AND m.state='OPEN'
      GROUP BY su.id,m.id,b.id,t.name
    ) SELECT clock_timestamp() AS now,(SELECT count(*) FROM pending) AS "pendingCount",(SELECT count(*) FROM pending WHERE "overdueAt"<=clock_timestamp()) AS "overdueCount",(SELECT min("receivedAt") FROM pending) AS "oldestReceivedAt",
      (SELECT coalesce(md5(string_agg(id::text,',' ORDER BY id)),'empty') FROM pending) AS revision,
      EXISTS(SELECT 1 FROM policy) AS configured,
      coalesce((SELECT enabled FROM policy), false) AS "tabletOrderingEnabled",
      coalesce((SELECT jsonb_agg(to_jsonb(notices) ORDER BY "createdAt","batchId") FROM notices),'[]'::jsonb) AS notices`;
    const notices = r.notices.map(n => noticeDisposition(n, r.now)).filter(n => n !== null);
    const tabletOrderingEnabled = s.store.businessType === 'FOOD' && s.store.currencyCode === 'USD' && r.tabletOrderingEnabled;
    return { pendingCount: Number(r.pendingCount), overdueCount: Number(r.overdueCount), oldestReceivedAt: r.oldestReceivedAt, noticeUnsentCount: notices.filter(n => n.kind === 'UNSENT').length, noticeAttentionCount: notices.filter(n => n.kind === 'ATTENTION').length, revision: r.revision, serverNow: r.now.toISOString(), configured: r.configured, tabletOrderingEnabled, csrfToken: staffCsrf(s), operatorContext: staffActorContext(s), notices };
}
export async function listSubmissions(scope: Scope, view: string, cursor?: string, tableId?: string) {
    invariant(['pending', 'overdue', 'processed'].includes(view), 'INVALID_VIEW', 400);
    const after = cursor ? verify<Scope & {
        view: string;
        tableId: string | null;
        at: string;
        id: string;
    }>('submission-cursor', cursor) : null;
    if (after)
        invariant(after.tenantId === scope.tenantId && after.storeId === scope.storeId && after.view === view && after.tableId === (tableId ?? null), 'INVALID_CURSOR', 400);
    const rows = await prisma.$queryRaw<Submission[]>(Prisma.sql `SELECT * FROM "TabletSubmission" WHERE "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId}
    AND ${view === 'processed' ? Prisma.sql `state IN ('ACCEPTED','REJECTED')` : Prisma.sql `state='PENDING'`}
    ${view === 'overdue' ? Prisma.sql `AND "overdueAt"<=clock_timestamp()` : Prisma.empty}
    ${tableId ? Prisma.sql `AND "tableId"=${tableId}` : Prisma.empty}
    ${after ? Prisma.sql `AND ("receivedAt",id)>(${new Date(after.at)},${after.id}::uuid)` : Prisma.empty}
    ORDER BY "receivedAt",id LIMIT 51`);
    const page = rows.slice(0, 50), last = page.at(-1);
    return { items: page.map(r => ({ ...publicReceipt(r), deviceId: r.deviceId, ownershipAckRequired: r.ownershipAckRequired, observedMealId: r.observedMealId })), nextCursor: rows.length > 50 && last?.receivedAt ? sign('submission-cursor', { ...scope, view, tableId: tableId ?? null, at: last.receivedAt.toISOString(), id: last.id }) : null };
}
export async function staffSubmission(scope: Scope, id: string) {
    const [row] = await prisma.$queryRaw<Submission[]> `SELECT * FROM "TabletSubmission" WHERE id=${id}::uuid AND "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId}`;
    invariant(row, 'SUBMISSION_NOT_FOUND', 404);
    const [d] = await prisma.$queryRaw<{
        name: string;
        status: string;
    }[]> `SELECT name,status FROM "TabletDevice" WHERE id=${row.deviceId}::uuid AND "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId}`;
    return { ...publicReceipt(row), ownershipAckRequired: row.ownershipAckRequired, observedMealId: row.observedMealId, deviceId: row.deviceId, deviceName: d?.name, deviceStatus: d?.status };
}
/** Scoped barrier history makes replaced, unresolved sessions reachable without trusting a typed session ID.
 * A BARRIER alone never clears UNKNOWN. Revoked devices also expose known NORMAL_END sessions for staff confirmation before physical cleanup; only an existing SESSION_FENCE hides those entries.
 * Only IDs/sequence/time/action are listed, never credentials or order/print payloads. */
export async function listDevices(scope: Scope) {
    return prisma.$queryRaw<Record<string, unknown>[]> `
      SELECT d.id,d.name,d.status,d."credentialExpiresAt",d."currentSessionId",d."sessionSeq",d."sessionState",d."preboundTableId",d."bindingVersion",d."claimFingerprint",d."updatedAt" AS version,
        (SELECT count(*) FROM "TabletSubmission" s WHERE s."tenantId"=d."tenantId" AND s."storeId"=d."storeId" AND s."deviceId"=d.id AND s.state='PENDING') AS "pendingCount",
        coalesce((SELECT jsonb_agg(jsonb_build_object('sessionId',v.session_id,'seq',v.seq,'action',v.action,'barrierAt',v."createdAt") ORDER BY v."createdAt",v.session_id)
          FROM (SELECT DISTINCT ON (b."payloadSnapshot"#>>'{receipt,oldSessionId}',b."payloadSnapshot"#>>'{receipt,oldSeq}')
            b."payloadSnapshot"#>>'{receipt,oldSessionId}' AS session_id,b."payloadSnapshot"#>>'{receipt,oldSeq}' AS seq,
            coalesce(b."payloadSnapshot"#>>'{receipt,action}','NORMAL_END') AS action,b."createdAt"
            FROM "OperationLog" b
            WHERE b."tenantId"=d."tenantId" AND b."storeId"=d."storeId" AND b."targetId"=d.id::text AND (b."actionType"='TABLET_SESSION_BARRIER' OR d.status='REVOKED' AND b."actionType"='TABLET_NORMAL_END') AND b.status='SUCCESS'
            AND b."payloadSnapshot"#>>'{receipt,oldSessionId}' IS NOT NULL AND b."payloadSnapshot"#>>'{receipt,oldSeq}' IS NOT NULL
            AND NOT EXISTS (SELECT 1 FROM "OperationLog" f WHERE f."tenantId"=d."tenantId" AND f."storeId"=d."storeId" AND f."targetId"=d.id::text
              AND (f."actionType"='TABLET_SESSION_FENCE' OR b."actionType"='TABLET_SESSION_BARRIER' AND f."actionType"='TABLET_NORMAL_END') AND f.status='SUCCESS'
              AND f."payloadSnapshot"#>>'{receipt,oldSessionId}'=b."payloadSnapshot"#>>'{receipt,oldSessionId}'
              AND f."payloadSnapshot"#>>'{receipt,oldSeq}'=b."payloadSnapshot"#>>'{receipt,oldSeq}')
            ORDER BY b."payloadSnapshot"#>>'{receipt,oldSessionId}',b."payloadSnapshot"#>>'{receipt,oldSeq}',b."createdAt" DESC) v),'[]'::jsonb) AS "recoverableSessions"
      FROM "TabletDevice" d WHERE d."tenantId"=${scope.tenantId} AND d."storeId"=${scope.storeId} ORDER BY d."createdAt",d.id`;
}
