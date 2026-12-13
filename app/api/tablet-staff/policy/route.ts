import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authorizeStaff, requireStaffCsrf, staffCsrf } from '@/lib/tablet/staff-auth';
import { prisma } from '@/lib/prisma';
import { handoffMode, loadPolicy, updatePolicy } from '@/lib/tablet/policy';
import { object } from '@/lib/tablet/contracts';
export async function GET(req: NextRequest) {
    return handle(async () => {
        const s = await authorizeStaff(req, { owner: true }), p = await loadPolicy(prisma, s.scope);
        return json({ entryEnabled: p.entryEnabled, acceptanceEnabled: p.acceptanceEnabled, hasCode: !!p.handoffHash, codeVersion: p.handoffCodeVersion, handoffMode: handoffMode(p), lockedUntil: p.handoffLockedUntil, productOverrides: p.productOverrides, version: p.version.toString(), csrfToken: staffCsrf(s) });
    });
}
export async function PATCH(req: NextRequest) {
    return handle(async () => {
        const s = await authorizeStaff(req, { owner: true });
        requireStaffCsrf(req, s);
        const o = fields(await readJson(req), ['expectedVersion', 'entryEnabled', 'acceptanceEnabled', 'code', 'restoreDefaultHandoff', 'productOverrides'], ['expectedVersion']);
        invariant(o.entryEnabled === undefined || typeof o.entryEnabled === 'boolean', 'INVALID_POLICY', 400);
        invariant(o.acceptanceEnabled === undefined || typeof o.acceptanceEnabled === 'boolean', 'INVALID_POLICY', 400);
        invariant(o.code === undefined || o.code === null || typeof o.code === 'string', 'INVALID_POLICY', 400);
        invariant(o.restoreDefaultHandoff === undefined || o.restoreDefaultHandoff === true, 'INVALID_POLICY', 400);
        if (o.restoreDefaultHandoff)
            invariant(s.actor.source === 'ACCOUNT' && s.store.businessType === 'FOOD', 'OWNER_REQUIRED', 403);
        const overrides = o.productOverrides === undefined ? undefined : object(o.productOverrides) as Record<string, 'SOLD_OUT' | 'STAFF_ONLY'>;
        return json(await updatePolicy(prisma, s.scope, s.actor, { expectedVersion: seq(o.expectedVersion), entryEnabled: o.entryEnabled as boolean | undefined, acceptanceEnabled: o.acceptanceEnabled as boolean | undefined, code: o.code as string | null | undefined, restoreDefaultHandoff: o.restoreDefaultHandoff, productOverrides: overrides }));
    });
}
