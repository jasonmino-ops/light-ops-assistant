import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authenticateDevice, requireGuestSession, requireDeviceCsrf, deviceCsrf, DEVICE_COOKIE, GRANT_COOKIE } from '@/lib/tablet/auth';
import { prisma } from '@/lib/prisma';
import { handoffGrant } from '@/lib/tablet/sessions';
export async function POST(req: NextRequest) {
    return handle(async () => {
        const a = await authenticateDevice(req);
        requireGuestSession(req, a);
        requireDeviceCsrf(req, a);
        const o = fields(await readJson(req), ['sessionId', 'seq', 'code'], ['sessionId', 'seq', 'code']);
        const token = await handoffGrant(a, uuid(o.sessionId), seq(o.seq), text(o.code, 12)), response = json({ expiresInSeconds: 60 });
        setDeviceCookie(response, GRANT_COOKIE, token, 60);
        return response;
    });
}
