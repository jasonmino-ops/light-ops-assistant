import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authorizeStaff, requireStaffCsrf, staffCsrf } from '@/lib/tablet/staff-auth';
import { prisma } from '@/lib/prisma';
import { resolveSession } from '@/lib/tablet/sessions';
import { originalReceipt } from '@/lib/tablet/policy';
export async function GET(req: NextRequest, { params }: {
    params: Promise<{
        id: string;
    }>;
}) {
    return handle(async () => {
        const s = await authorizeStaff(req), id = uuid((await params).id), key = uuid(req.nextUrl.searchParams.get('resolutionKey')), old = uuid(req.nextUrl.searchParams.get('oldSessionId'));
        const r = await originalReceipt(prisma, s.scope, 'SESSION_FENCE', id, key);
        invariant(!r || r.oldSessionId === old, 'RESOLUTION_CONTENT_CONFLICT');
        return json(r, r ? 'RECEIPT' : 'MISSING');
    });
}
export async function POST(req: NextRequest, { params }: {
    params: Promise<{
        id: string;
    }>;
}) {
    return handle(async () => {
        const s = await authorizeStaff(req);
        requireStaffCsrf(req, s);
        const o = fields(await readJson(req), ['oldSessionId', 'seq', 'resolutionKey', 'reason', 'checked'], ['oldSessionId', 'seq', 'resolutionKey', 'reason', 'checked']);
        invariant(o.checked === true, 'CHECK_REQUIRED', 400);
        return json(await resolveSession(s, uuid((await params).id), { oldSessionId: uuid(o.oldSessionId), seq: seq(o.seq), resolutionKey: uuid(o.resolutionKey), reason: text(o.reason), checked: true }), 'RESOLUTION');
    });
}
