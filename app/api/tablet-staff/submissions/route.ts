import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authorizeStaff, requireStaffCsrf, staffCsrf } from '@/lib/tablet/staff-auth';
import { prisma } from '@/lib/prisma';
import { staffSummary, listSubmissions } from '@/lib/tablet/queries';
import { sign, verify } from '@/lib/tablet/crypto';
export async function GET(req: NextRequest) {
    return handle(async () => {
        const s = await authorizeStaff(req), view = req.nextUrl.searchParams.get('view') ?? 'pending';
        if (view === 'summary') {
            const { notices, ...summary } = await staffSummary(s);
            return json(summary);
        }
        if (view === 'accepted-notice') {
            const r = await staffSummary(s), cursor = req.nextUrl.searchParams.get('cursor');
            const after = cursor ? verify<{
                tenantId: string;
                storeId: string;
                at: string;
                batchId: string;
            }>('notice-cursor', cursor) : null;
            if (after)
                invariant(after.tenantId === s.scope.tenantId && after.storeId === s.scope.storeId && Number.isFinite(Date.parse(after.at)) && typeof after.batchId === 'string', 'INVALID_CURSOR', 400);
            const candidates = r.notices.filter(n => !after || new Date(n.createdAt).getTime() > Date.parse(after.at) || new Date(n.createdAt).getTime() === Date.parse(after.at) && n.batchId > after.batchId);
            const items = candidates.slice(0, 50), last = items.at(-1);
            return json({ items, nextCursor: candidates.length > 50 && last ? sign('notice-cursor', { ...s.scope, at: new Date(last.createdAt).toISOString(), batchId: last.batchId }) : null });
        }
        return json(await listSubmissions(s.scope, view, req.nextUrl.searchParams.get('cursor') ?? undefined, req.nextUrl.searchParams.get('tableId') ?? undefined));
    });
}
