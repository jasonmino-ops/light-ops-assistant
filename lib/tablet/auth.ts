import { requireTabletOrigin } from './http';
import type { NextRequest } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { invariant, type Device } from './contracts';
import { hash, sign, verify } from './crypto';
import { databaseNow, loadPolicy, lockDevice, type Tx } from './policy';
export const DEVICE_COOKIE = '__Secure-eshop-tablet';
export const GRANT_COOKIE = '__Secure-eshop-tablet-handoff';
export type DeviceAuth = {
    device: Device;
    tokenHash: string;
    store: {
        code: string;
        name: string;
        status: string;
        businessType: string;
        currencyCode: string;
    };
};
export async function authenticateDevice(req: NextRequest, provisional = false): Promise<DeviceAuth> {
    requireTabletOrigin(req);
    invariant(!req.nextUrl.searchParams.has('tenantId') && !req.nextUrl.searchParams.has('storeId'), 'UNKNOWN_FIELD', 400);
    const token = req.cookies.get(DEVICE_COOKIE)?.value;
    invariant(token && /^[0-9a-f]{64}$/.test(token), 'DEVICE_UNAUTHORIZED', 403);
    const rows = await prisma.$queryRaw<(Device & {
        storeCode: string;
        storeName: string;
        storeStatus: string;
        businessType: string;
        currencyCode: string;
        now: Date;
        dbTimeZone: string;
    })[]> `
    SELECT d.*, s.code AS "storeCode", s.name AS "storeName", s.status AS "storeStatus", s."businessType", s."currencyCode", clock_timestamp() AS now,current_setting('TimeZone') AS "dbTimeZone"
    FROM "TabletDevice" d JOIN "TabletStorePolicy" p ON p."tenantId"=d."tenantId" AND p."storeId"=d."storeId" JOIN "Store" s ON s.id=d."storeId" AND s."tenantId"=d."tenantId"
    WHERE d."credentialHash"=${hash(token)}`;
    const d = rows[0];
    invariant(!d || ['UTC', 'Etc/UTC'].includes(d.dbTimeZone), 'TABLET_DB_TIMEZONE_UNSUPPORTED', 503);
    invariant(d && (d.status === 'ACTIVE' || provisional && d.status === 'APPROVAL_PENDING') && d.credentialExpiresAt && d.credentialExpiresAt > d.now, 'DEVICE_UNAUTHORIZED', 403);
    invariant(d.storeStatus === 'ACTIVE' && d.businessType === 'FOOD' && d.currencyCode === 'USD', 'STORE_UNAVAILABLE', 403);
    return { device: d, tokenHash: hash(token), store: { code: d.storeCode, name: d.storeName, status: d.storeStatus, businessType: d.businessType, currencyCode: d.currencyCode } };
}
export async function revalidateDevice(tx: Tx, auth: DeviceAuth, expected?: {
    sessionId: string;
    seq: string;
}, inUse = true) {
    const policy = await loadPolicy(tx, auth.device);
    const d = await lockDevice(tx, auth.device, auth.device.id), now = await databaseNow(tx);
    invariant(d.status === 'ACTIVE' && d.credentialHash === auth.tokenHash && d.credentialVersion === auth.device.credentialVersion && d.credentialExpiresAt && d.credentialExpiresAt > now, 'DEVICE_UNAUTHORIZED', 403);
    const [store] = await tx.$queryRaw<{
        status: string;
        businessType: string;
        currencyCode: string;
    }[]> `SELECT status,"businessType","currencyCode" FROM "Store" WHERE id=${d.storeId} AND "tenantId"=${d.tenantId}`;
    invariant(store?.status === 'ACTIVE' && store.businessType === 'FOOD' && store.currencyCode === 'USD', 'STORE_UNAVAILABLE', 403);
    if (expected)
        invariant(d.currentSessionId === expected.sessionId && d.sessionSeq.toString() === expected.seq, 'SESSION_FENCED');
    if (inUse)
        invariant(d.sessionState === 'IN_USE', 'SESSION_NOT_STARTED');
    return { device: d, policy, now };
}
export function deviceCsrf(auth: DeviceAuth) { return sign('device-csrf', { id: auth.device.id, sessionId: auth.device.currentSessionId, seq: auth.device.sessionSeq.toString(), version: auth.device.credentialVersion }); }
export function requireDeviceCsrf(req: NextRequest, auth: DeviceAuth) {
    const value = verify<{
        id: string;
        sessionId: string;
        seq: string;
        version: number;
    }>('device-csrf', req.headers.get('x-tablet-csrf') ?? '');
    invariant(value.id === auth.device.id && value.sessionId === auth.device.currentSessionId && value.seq === auth.device.sessionSeq.toString() && value.version === auth.device.credentialVersion, 'CSRF_REJECTED', 403);
}
export const scopeWhere = (d: Device) => Prisma.sql `"tenantId"=${d.tenantId} AND "storeId"=${d.storeId}`;
export function requireGuestSession(req: NextRequest, auth: DeviceAuth, inUse = true) {
    invariant(req.headers.get('x-tablet-session-id') === auth.device.currentSessionId && req.headers.get('x-tablet-session-seq') === auth.device.sessionSeq.toString(), 'SESSION_FENCED');
    if (inUse)
        invariant(auth.device.sessionState === 'IN_USE', 'SESSION_NOT_STARTED');
}
