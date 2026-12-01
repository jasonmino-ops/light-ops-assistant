import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authenticateDevice, requireGuestSession, requireDeviceCsrf, deviceCsrf, DEVICE_COOKIE, GRANT_COOKIE } from '@/lib/tablet/auth';
import { prisma } from '@/lib/prisma';
import { menu } from '@/lib/tablet/catalog';
import { loadPolicy } from '@/lib/tablet/policy';
export async function GET(req: NextRequest) {
    return handle(async () => {
        const a = await authenticateDevice(req);
        requireGuestSession(req, a);
        const lang = req.nextUrl.searchParams.get('lang') ?? 'zh';
        invariant(['zh', 'en', 'km'].includes(lang), 'INVALID_LANGUAGE', 400);
        const p = await loadPolicy(prisma, a.device);
        return json(await menu(a.device, p, a.store.code, lang as 'zh' | 'en' | 'km'));
    });
}
