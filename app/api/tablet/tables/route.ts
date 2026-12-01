import { NextRequest } from 'next/server';
import { handle, json, readJson, setDeviceCookie } from '@/lib/tablet/http';
import { fields, invariant, text, uuid, seq, submissionBody } from '@/lib/tablet/contracts';
import { authenticateDevice, requireGuestSession, requireDeviceCsrf, deviceCsrf, DEVICE_COOKIE, GRANT_COOKIE } from '@/lib/tablet/auth';
import { prisma } from '@/lib/prisma';
import { Prisma } from '@prisma/client';
export async function GET(req: NextRequest) {
    return handle(async () => {
        const a = await authenticateDevice(req);
        requireGuestSession(req, a);
        const d = a.device;
        const rows = await prisma.$queryRaw<{
            id: string;
            name: string;
            areaKind: string;
        }[]>(Prisma.sql `SELECT id,name,"areaKind" FROM "DiningTable" WHERE "tenantId"=${d.tenantId} AND "storeId"=${d.storeId} AND "isActive"=true ${d.preboundTableId ? Prisma.sql `AND id=${d.preboundTableId}` : Prisma.empty} ORDER BY "sortOrder",name,id`);
        return json({ tables: rows, locked: !!d.preboundTableId });
    });
}
