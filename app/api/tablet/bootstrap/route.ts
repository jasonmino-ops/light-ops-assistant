import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authenticateDevice, requireGuestSession, requireDeviceCsrf, deviceCsrf, DEVICE_COOKIE, GRANT_COOKIE } from '@/lib/tablet/auth';
import { prisma } from '@/lib/prisma';
export async function GET(req: NextRequest) {
    return handle(async () => {
        const a = await authenticateDevice(req, true), d = a.device;
        if (d.status === 'APPROVAL_PENDING')
            return json({ deviceId: d.id, name: d.name, status: d.status, fingerprint: d.claimFingerprint });
        const [p] = await prisma.$queryRaw<{
            entryEnabled: boolean;
        }[]> `SELECT "entryEnabled" FROM "TabletStorePolicy" WHERE "tenantId"=${d.tenantId} AND "storeId"=${d.storeId}`;
        const [saved] = await prisma.$queryRaw<{
            submissionKey: string;
            payloadHash: string;
        }[]> `SELECT "submissionKey","payloadHash" FROM "TabletSubmission" WHERE "deviceId"=${d.id}::uuid AND "sessionId"=${d.currentSessionId}::uuid AND "receivedAt" IS NOT NULL`;
        const old = req.nextUrl.searchParams.get('previousSessionId'), key = req.nextUrl.searchParams.get('resolutionKey');
        let fence: Record<string, unknown> | null = null;
        if (old) {
            const records = await prisma.operationLog.findMany({ where: { tenantId: d.tenantId, storeId: d.storeId, targetId: d.id, actionType: { in: ['TABLET_NORMAL_END', 'TABLET_SESSION_FENCE', 'TABLET_SESSION_BARRIER'] }, status: 'SUCCESS', payloadSnapshot: { path: ['receipt', 'oldSessionId'], equals: uuid(old) } }, select: { id: true, requestId: true, actionType: true, payloadSnapshot: true }, orderBy: { createdAt: 'desc' }, take: 100 });
            const record = records.find(v => v.actionType === 'TABLET_SESSION_FENCE') ?? records.find(v => { const r = (v.payloadSnapshot as {
                receipt: Record<string, unknown>;
            }).receipt; return !key || r.resolutionKey === uuid(key); });
            if (record) {
                const r = (record.payloadSnapshot as {
                    receipt: Record<string, unknown>;
                }).receipt;
                fence = { kind: record.actionType, receiptId: r.receiptId ?? record.id, resolutionKey: r.resolutionKey ?? record.requestId, oldSessionId: r.oldSessionId, newSessionId: r.newSessionId, newSeq: r.newSeq };
            }
        }
        return json({ deviceId: d.id, name: d.name, status: d.status, storeName: a.store.name, sessionId: d.currentSessionId, seq: d.sessionSeq.toString(), sessionState: d.sessionState, preboundTableId: d.preboundTableId, bindingVersion: d.bindingVersion.toString(), entryEnabled: p.entryEnabled, csrfToken: deviceCsrf(a), currentSubmission: saved ?? null, fence });
    });
}
