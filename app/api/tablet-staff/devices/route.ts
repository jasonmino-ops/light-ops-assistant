import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authorizeStaff, requireStaffCsrf, staffCsrf } from '@/lib/tablet/staff-auth';
import { prisma } from '@/lib/prisma';
import { listDevices } from '@/lib/tablet/queries';
import { createDevice } from '@/lib/tablet/pairing';
export async function GET(req: NextRequest) {
    return handle(async () => {
        const s = await authorizeStaff(req);
        return json({ products: s.auth.role === 'OWNER' ? await prisma.product.findMany({ where: { tenantId: s.scope.tenantId, status: 'ACTIVE' }, select: { id: true, name: true, spec: true }, orderBy: { id: 'asc' }, take: 1000 }) : undefined, devices: await listDevices(s.scope), csrfToken: staffCsrf(s), role: s.auth.role, operatorSource: s.auth.source });
    });
}
export async function POST(req: NextRequest) {
    return handle(async () => {
        const s = await authorizeStaff(req, { owner: true });
        requireStaffCsrf(req, s);
        const o = fields(await readJson(req), ['name'], ['name']);
        return json(await createDevice(s, text(o.name, 80)), 'DEVICE_CREATED', 201);
    });
}
