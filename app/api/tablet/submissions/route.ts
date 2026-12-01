import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authenticateDevice, requireGuestSession, requireDeviceCsrf, deviceCsrf, DEVICE_COOKIE, GRANT_COOKIE } from '@/lib/tablet/auth';
import { prisma } from '@/lib/prisma';
import { receiveSubmission } from '@/lib/tablet/submission';
export async function POST(req: NextRequest) {
    return handle(async () => {
        const a = await authenticateDevice(req);
        requireGuestSession(req, a);
        requireDeviceCsrf(req, a);
        const result = await receiveSubmission(a, submissionBody(await readJson(req)));
        return json(result.receipt, result.outcome, result.outcome === 'RECEIVED' ? 201 : 409);
    });
}
