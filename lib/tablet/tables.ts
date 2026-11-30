import { invariant, text, type Scope, type Device } from './contracts';
import { sign, verify } from './crypto';
import type { Tx } from './policy';
export type TableSnapshot = {
    id: string;
    name: string;
    areaKind: string;
    isActive: boolean;
    mealId: string | null;
    mealState: string | null;
    endedCount: bigint;
};
export type TableContext = {
    tableId: string;
    observedMealId: string | null;
    endedCount: string;
    sessionId: string;
    sessionSeq: string;
    bindingVersion: string;
    ownershipAckRequired: boolean;
};
export async function tableSnapshot(tx: Pick<Tx, '$queryRaw'>, scope: Scope, id: string) {
    const [row] = await tx.$queryRaw<TableSnapshot[]> `
    SELECT t.id,t.name,t."areaKind",t."isActive", m.id AS "mealId",m.state AS "mealState",
      (SELECT count(*) FROM "DiningMeal" e WHERE e."tableId"=t.id AND e."tenantId"=t."tenantId" AND e."storeId"=t."storeId" AND e.state IN ('CLOSED','VOIDED')) AS "endedCount"
    FROM "DiningTable" t LEFT JOIN "DiningMeal" m ON m."tableId"=t.id AND m."tenantId"=t."tenantId" AND m."storeId"=t."storeId" AND m.state IN ('OPEN','PAID')
    WHERE t.id=${id} AND t."tenantId"=${scope.tenantId} AND t."storeId"=${scope.storeId}`;
    invariant(row?.isActive, 'TABLE_NOT_ACTIVE');
    invariant(row.mealState !== 'PAID', 'TABLE_AWAITING_CLEAR');
    return row;
}
export function legacyTableName(raw: string, origin: string, storeCode: string) {
    invariant(raw.length <= 2048 && !/[\u0000-\u001f]/.test(raw), 'INVALID_TABLE_QR', 400);
    let url: URL;
    try {
        url = new URL(raw);
    }
    catch {
        throw Error('INVALID_TABLE_QR');
    }
    invariant(url.origin === origin && url.pathname === '/menu' && !url.hash && !url.username && !url.password, 'INVALID_TABLE_QR', 400);
    invariant(url.searchParams.getAll('code').length === 1 && url.searchParams.getAll('table').length === 1 && url.searchParams.get('code') === storeCode, 'INVALID_TABLE_QR', 400);
    invariant([...url.searchParams.keys()].every(k => ['code', 'table', 'lang'].includes(k)), 'INVALID_TABLE_QR', 400);
    // URLSearchParams already decoded once; never decode the table label a second time.
    return text(url.searchParams.get('table'), 40);
}
export async function resolveTable(tx: Pick<Tx, '$queryRaw'>, d: Device, input: {
    tableId?: string;
    rawQr?: string;
}, origin: string, storeCode: string) {
    let id = input.tableId;
    if (input.rawQr) {
        const name = legacyTableName(input.rawQr, origin, storeCode);
        const matches = await tx.$queryRaw<{
            id: string;
        }[]> `SELECT id FROM "DiningTable" WHERE "tenantId"=${d.tenantId} AND "storeId"=${d.storeId} AND name=${name} AND "isActive"=true`;
        invariant(matches.length === 1, 'TABLE_QR_AMBIGUOUS');
        id = matches[0].id;
    }
    invariant(id, 'TABLE_REQUIRED', 400);
    invariant(!d.preboundTableId || d.preboundTableId === id, 'PREBOUND_TABLE_MISMATCH', 403);
    const table = await tableSnapshot(tx, d, id);
    const claim: TableContext = { tableId: id, observedMealId: table.mealId, endedCount: table.endedCount.toString(), sessionId: d.currentSessionId, sessionSeq: d.sessionSeq.toString(), bindingVersion: d.bindingVersion.toString(), ownershipAckRequired: !table.mealId };
    return { table: { id, name: table.name, areaKind: table.areaKind }, context: sign('table-context', { ...claim, tenantId: d.tenantId, storeId: d.storeId }) };
}
export function contextFor(d: Device, token: string) {
    const claim = verify<TableContext & Scope>('table-context', token);
    invariant(claim.tenantId === d.tenantId && claim.storeId === d.storeId && claim.sessionId === d.currentSessionId && claim.sessionSeq === d.sessionSeq.toString() && claim.bindingVersion === d.bindingVersion.toString(), 'TABLE_CONTEXT_CHANGED');
    invariant(!d.preboundTableId || claim.tableId === d.preboundTableId, 'PREBOUND_TABLE_MISMATCH', 403);
    return claim;
}
