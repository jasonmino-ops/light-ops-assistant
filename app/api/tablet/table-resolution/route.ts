import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authenticateDevice, requireGuestSession, requireDeviceCsrf, deviceCsrf, DEVICE_COOKIE, GRANT_COOKIE } from '@/lib/tablet/auth';
import { prisma } from '@/lib/prisma';
import { resolveTable } from '@/lib/tablet/tables';
export async function POST(req: NextRequest) {
    return handle(async () => {
        const a = await authenticateDevice(req);
        requireGuestSession(req, a);
        requireDeviceCsrf(req, a);
        const o = fields(await readJson(req), ['tableId', 'rawQr']);
        invariant(Boolean(o.tableId) !== Boolean(o.rawQr), 'TABLE_REQUIRED', 400);
        return json(await resolveTable(prisma, a.device, { tableId: o.tableId ? text(o.tableId, 128) : undefined, rawQr: o.rawQr ? text(o.rawQr, 2048) : undefined }, req.nextUrl.origin, a.store.code));
    });
}
