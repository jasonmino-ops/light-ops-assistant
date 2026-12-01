import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authenticateDevice, requireGuestSession, requireDeviceCsrf, deviceCsrf, DEVICE_COOKIE, GRANT_COOKIE } from '@/lib/tablet/auth';
import { prisma } from '@/lib/prisma';
import { claimDevice } from '@/lib/tablet/pairing';
export async function POST(req: NextRequest) {
    return handle(async () => {
        const o = fields(await readJson(req), ['handle', 'code'], ['handle', 'code']);
        const result = await claimDevice(uuid(o.handle), text(o.code, 64));
        const response = json({ deviceId: result.deviceId, fingerprint: result.fingerprint }, 'APPROVAL_PENDING', 201);
        setDeviceCookie(response, DEVICE_COOKIE, result.token, 90 * 86400);
        return response;
    });
}
