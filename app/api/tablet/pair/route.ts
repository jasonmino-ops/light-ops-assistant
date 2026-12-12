import type { NextRequest } from 'next/server';
import { handle, json, readJson, requireTabletOrigin, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, object, text, uuid } from '@/lib/tablet/contracts';
import { DEVICE_COOKIE } from '@/lib/tablet/auth';
import { claimDevice, requestDeviceByStoreCode, requireUnboundPairing, storePairingSetupExpired } from '@/lib/tablet/pairing';
import { randomToken, sign, verify } from '@/lib/tablet/crypto';

const SETUP_COOKIE = '__Secure-eshop-tablet-setup';
const SETUP_SECONDS = 30 * 60;
const MIN_SETUP_REMAINING_MS = 16 * 60 * 1000;
type Setup = { token: string; expiresAt: number };

function readSetup(req: NextRequest): Setup | null {
    const signed = req.cookies.get(SETUP_COOKIE)?.value;
    if (!signed) return null;
    try {
        const setup = verify<Setup>('pairing-setup', signed);
        return /^[0-9a-f]{64}$/.test(setup.token) && setup.expiresAt > Date.now() ? setup : null;
    } catch {
        return null;
    }
}

export async function GET(req: NextRequest) {
    return handle(async () => {
        requireTabletOrigin(req);
        invariant(req.headers.get('sec-fetch-site') === 'same-origin', 'ORIGIN_REJECTED', 403);
        const response = json({ ready: true });
        const current = readSetup(req)?.token;
        const token = current && !(await storePairingSetupExpired(current)) ? current : randomToken();
        setDeviceCookie(response, SETUP_COOKIE,
            sign('pairing-setup', { token, expiresAt: Date.now() + SETUP_SECONDS * 1000 }), SETUP_SECONDS);
        return response;
    });
}

export async function POST(req: NextRequest) {
    return handle(async () => {
        const body = object(await readJson(req));
        if ('storeCode' in body) {
            const o = fields(body, ['storeCode'], ['storeCode']);
            const setup = readSetup(req);
            // The browser must be able to recover a saved request even if this reply is lost.
            invariant(setup && setup.expiresAt - Date.now() >= MIN_SETUP_REMAINING_MS, 'PAIRING_SETUP_REQUIRED', 409);
            const existing = req.cookies.get(DEVICE_COOKIE)?.value;
            const result = await requestDeviceByStoreCode(text(o.storeCode, 80), setup.token, existing);
            const response = json(result, 'APPROVAL_PENDING', 201);
            setDeviceCookie(response, DEVICE_COOKIE, setup.token, 90 * 86400);
            return response;
        }
        const o = fields(body, ['handle', 'code'], ['handle', 'code']);
        const existing = req.cookies.get(DEVICE_COOKIE)?.value;
        const prepared = readSetup(req)?.token;
        await requireUnboundPairing(existing, true);
        const result = await claimDevice(uuid(o.handle), text(o.code, 64), prepared);
        const response = json({ deviceId: result.deviceId, fingerprint: result.fingerprint }, 'APPROVAL_PENDING', 201);
        setDeviceCookie(response, DEVICE_COOKIE, result.token, 90 * 86400);
        return response;
    });
}
