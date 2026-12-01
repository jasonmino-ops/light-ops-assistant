import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authenticateDevice, requireGuestSession, requireDeviceCsrf, deviceCsrf, DEVICE_COOKIE, GRANT_COOKIE } from '@/lib/tablet/auth';
import { prisma } from '@/lib/prisma';
import { startSession } from '@/lib/tablet/sessions';
export async function POST(req: NextRequest) {
    return handle(async () => {
        const a = await authenticateDevice(req);
        requireGuestSession(req, a, false);
        requireDeviceCsrf(req, a);
        const o = fields(await readJson(req), ['sessionId', 'seq'], ['sessionId', 'seq']);
        return json(await startSession(a, uuid(o.sessionId), seq(o.seq)));
    });
}
