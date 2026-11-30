import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authenticateDevice, requireGuestSession, requireDeviceCsrf, deviceCsrf, DEVICE_COOKIE, GRANT_COOKIE } from '@/lib/tablet/auth';
import { prisma } from '@/lib/prisma';
import { endSession } from '@/lib/tablet/sessions';
export async function POST(req: NextRequest) {
    return handle(async () => {
        const a = await authenticateDevice(req);
        requireGuestSession(req, a);
        requireDeviceCsrf(req, a);
        const o = fields(await readJson(req), ['sessionId', 'seq', 'resolutionKey', 'discardDraftConfirmed'], ['sessionId', 'seq', 'resolutionKey', 'discardDraftConfirmed']);
        invariant(o.discardDraftConfirmed === true, 'INVALID_CONFIRMATION', 400);
        const result = await endSession(a, { sessionId: uuid(o.sessionId), seq: seq(o.seq), resolutionKey: uuid(o.resolutionKey), discardDraftConfirmed: o.discardDraftConfirmed }, req.cookies.get(GRANT_COOKIE)?.value ?? '');
        const response = json(result, 'SESSION_ENDED');
        setDeviceCookie(response, GRANT_COOKIE, '', 0);
        return response;
    });
}
