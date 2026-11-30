import { prisma } from '@/lib/prisma';
import { requireTabletOrigin } from './http';
import type { NextRequest } from 'next/server';
import { loadDiningStore, requireRecoveryGate, requireNewBusinessGate } from '@/lib/dine-in/eligibility';
import { invariant } from './contracts';
import { secret, sign, verify, hash } from './crypto';
export async function authorizeStaff(req: NextRequest, options: {
    owner?: boolean;
    newBusiness?: boolean;
} = {}) {
    requireTabletOrigin(req);
    invariant(!req.nextUrl.searchParams.has('tenantId') && !req.nextUrl.searchParams.has('storeId'), 'UNKNOWN_FIELD', 400);
    secret(); // New purposes must never inherit the legacy development-secret fallback.
    const store = await loadDiningStore(req.nextUrl.searchParams.get('storeCode'));
    const auth = options.newBusiness ? await requireNewBusinessGate(req, store) : await requireRecoveryGate(req, store);
    invariant(auth.tenantId === store.tenantId && auth.storeId === store.id && auth.source !== 'STORE_CODE', 'STAFF_UNAUTHORIZED', 403);
    const [db] = await prisma.$queryRaw<{
        zone: string;
    }[]> `SELECT current_setting('TimeZone') AS zone`;
    invariant(['UTC', 'Etc/UTC'].includes(db.zone), 'TABLET_DB_TIMEZONE_UNSUPPORTED', 503);
    if (options.owner)
        invariant(auth.role === 'OWNER', 'OWNER_REQUIRED', 403);
    return { store, auth, scope: { tenantId: store.tenantId, storeId: store.id }, actor: { userId: auth.operatorUserId, source: auth.source, role: auth.role } };
}
export type Staff = Awaited<ReturnType<typeof authorizeStaff>>;
function binding(s: Staff) { return { tenantId: s.scope.tenantId, storeId: s.scope.storeId, userId: s.auth.operatorUserId, source: s.auth.source, role: s.auth.role }; }
export function staffCsrf(s: Staff) { return sign('staff-csrf', { ...binding(s), expiresAt: Date.now() + 10 * 60000 }); }
export function requireStaffCsrf(req: NextRequest, s: Staff) {
    const claim = verify<ReturnType<typeof binding> & {
        expiresAt: number;
    }>('staff-csrf', req.headers.get('x-tablet-csrf') ?? '');
    invariant(Object.entries(binding(s)).every(([k, v]) => claim[k as keyof typeof claim] === v) && claim.expiresAt > Date.now(), 'CSRF_REJECTED', 403);
}
/** Stable identity hint only; never accepted as authorization. */
export function staffActorContext(s: Staff) { return hash(sign('staff-actor-context', binding(s))); }
