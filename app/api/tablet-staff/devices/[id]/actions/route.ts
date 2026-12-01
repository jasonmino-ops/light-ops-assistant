import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authorizeStaff, requireStaffCsrf, staffCsrf } from '@/lib/tablet/staff-auth';
import { prisma } from '@/lib/prisma';
import { deviceAction } from '@/lib/tablet/pairing';
import { originalReceipt } from '@/lib/tablet/policy';
export async function GET(req: NextRequest, { params }: {
    params: Promise<{
        id: string;
    }>;
}) {
    return handle(async () => {
        const s = await authorizeStaff(req), id = uuid((await params).id), key = uuid(req.nextUrl.searchParams.get('receiptKey'));
        const r = await originalReceipt(prisma, s.scope, 'DEVICE_ACTION', id, key);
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
        const o = fields(await readJson(req), ['actionKey', 'action', 'expectedVersion', 'name', 'fingerprint', 'tableId', 'expectedSessionId', 'expectedBindingVersion'], ['actionKey', 'action', 'expectedVersion']);
        o.actionKey = uuid(o.actionKey);
        return json(await deviceAction(s, uuid((await params).id), o));
    });
}
