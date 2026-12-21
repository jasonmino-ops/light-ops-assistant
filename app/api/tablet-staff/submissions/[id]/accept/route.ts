import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authorizeStaff, requireStaffCsrf, staffCsrf, staffActorContext } from '@/lib/tablet/staff-auth';
import { prisma } from '@/lib/prisma';
import { acceptSubmission } from '@/lib/tablet/acceptance';
import { newBusinessBlockers } from '@/lib/dine-in/eligibility';
export async function POST(req: NextRequest, { params }: {
    params: Promise<{
        id: string;
    }>;
}) {
    return handle(async () => {
        const s = await authorizeStaff(req);
        requireStaffCsrf(req, s);
        const o = fields(await readJson(req), ['attemptId', 'payloadHash', 'mealId', 'unopenedAtSubmitAcknowledged', 'overdueAcknowledged', 'revokedDeviceAcknowledged', 'autoOpen'], ['attemptId', 'payloadHash']);
        for (const key of ['unopenedAtSubmitAcknowledged', 'overdueAcknowledged', 'revokedDeviceAcknowledged'])
            invariant(o[key] === undefined || typeof o[key] === 'boolean', 'INVALID_CONFIRMATION', 400);
        invariant((o.mealId !== undefined) !== (o.autoOpen !== undefined), 'INVALID_ACCEPT_TARGET', 400);
        const requested = o.autoOpen === undefined ? null : fields(o.autoOpen, ['tableId', 'guestCount'], ['tableId']);
        const guestCount = requested?.guestCount === undefined ? 2 : requested.guestCount;
        invariant(typeof guestCount === 'number' && Number.isInteger(guestCount) && guestCount >= 1 && guestCount <= 999, 'GUEST_COUNT_INVALID', 400);
        const result = await acceptSubmission(s, uuid((await params).id), { attemptId: uuid(o.attemptId), payloadHash: text(o.payloadHash, 64), mealId: requested ? '' : text(o.mealId, 128), autoOpen: requested ? { tableId: text(requested.tableId, 128), guestCount } : undefined, unopenedAtSubmitAcknowledged: o.unopenedAtSubmitAcknowledged === true, overdueAcknowledged: o.overdueAcknowledged === true, revokedDeviceAcknowledged: o.revokedDeviceAcknowledged === true }, await newBusinessBlockers(req, s.store));
        return json({ ...result, operatorContext: staffActorContext(s) }, result.outcome, result.outcome === 'ACCEPTED' ? 200 : result.outcome === 'NOT_COMMITTED' ? 409 : 503);
    });
}
