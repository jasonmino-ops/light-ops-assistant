import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authenticateDevice, requireGuestSession, requireDeviceCsrf, deviceCsrf, DEVICE_COOKIE, GRANT_COOKIE } from '@/lib/tablet/auth';
import { prisma } from '@/lib/prisma';
import { lookupSubmission } from '@/lib/tablet/submission';
export async function GET(req: NextRequest, { params }: {
    params: Promise<{
        key: string;
    }>;
}) {
    return handle(async () => {
        const a = await authenticateDevice(req);
        requireGuestSession(req, a);
        const result = await lookupSubmission(a, uuid((await params).key), text(req.nextUrl.searchParams.get('payloadHash'), 64));
        return json(result.receipt, result.outcome);
    });
}
