import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authorizeStaff, requireStaffCsrf, staffCsrf } from '@/lib/tablet/staff-auth';
import { prisma } from '@/lib/prisma';
import { resolveAcceptance } from '@/lib/tablet/acceptance';
import { originalReceipt } from '@/lib/tablet/policy';
export async function GET(req: NextRequest, { params }: {
    params: Promise<{
        id: string;
    }>;
}) {
    return handle(async () => {
        const s = await authorizeStaff(req), r = await originalReceipt(prisma, s.scope, 'ACCEPTANCE_FENCE', uuid((await params).id), uuid(req.nextUrl.searchParams.get('resolutionKey')));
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
        const o = fields(await readJson(req), ['action', 'resolutionKey', 'reason'], ['action', 'resolutionKey', 'reason']);
        invariant(o.action === 'FENCE_UNCONFIRMED_ACCEPT', 'INVALID_RESOLUTION', 400);
        return json(await resolveAcceptance(s, uuid((await params).id), { action: 'FENCE_UNCONFIRMED_ACCEPT', resolutionKey: uuid(o.resolutionKey), reason: text(o.reason) }), 'RESOLUTION');
    });
}
