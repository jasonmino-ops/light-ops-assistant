/** Tablet-owned protocol. No POS identity, payment or print capability. */
export const isHandoffCode = (code: string) => /^[0-9]{3,12}$/.test(code);

export type Scope = {
    tenantId: string;
    storeId: string;
};
export type Actor = {
    userId: string | null;
    source: string;
    role?: 'OWNER' | 'STAFF';
};
export type Device = Scope & {
    createdBySource?: string;
    id: string;
    name: string;
    status: 'PAIRING' | 'APPROVAL_PENDING' | 'ACTIVE' | 'DISABLED' | 'REVOKED';
    credentialHash: string | null;
    credentialVersion: number;
    credentialExpiresAt: Date | null;
    currentSessionId: string;
    sessionSeq: bigint;
    sessionState: 'IDLE' | 'IN_USE';
    preboundTableId: string | null;
    bindingVersion: bigint;
    claimFingerprint: string | null;
    grantSessionSeq: bigint | null;
    grantCodeVersion: number | null;
    handoffGrantHash: string | null;
    grantExpiresAt: Date | null;
    handoffFailures: number;
    handoffLockedUntil: Date | null;
    pairHandle: string | null;
    pairCodeHash: string | null;
    pairExpiresAt: Date | null;
    pairFailureCount: number;
};
export type Policy = Scope & {
    id: string;
    entryEnabled: boolean;
    acceptanceEnabled: boolean;
    handoffHash: string | null;
    handoffCodeVersion: number;
    handoffFailureCount: number;
    handoffWindowAt: Date | null;
    handoffLockedUntil: Date | null;
    productOverrides: Record<string, 'SOLD_OUT' | 'STAFF_ONLY'>;
    version: bigint;
};
export type QuoteLine = {
    productId: string;
    barcode: string;
    baseName: string;
    spec: string | null;
    displayName: string;
    unitPrice: string;
    quantity: number;
    lineAmount: string;
    kitchenFlag: boolean;
};
export type Submission = Scope & {
    id: string;
    deviceId: string;
    submissionKey: string;
    sessionId: string;
    sessionSeq: bigint;
    payloadHash: string;
    canonicalRequest: SubmitBody;
    state: 'PENDING' | 'ACCEPTED' | 'REJECTED' | 'SEALED';
    tableId: string | null;
    tableNameSnapshot: string | null;
    areaKindSnapshot: string | null;
    observedMealId: string | null;
    observedEndedCount: bigint | null;
    ownershipAckRequired: boolean;
    quote: {
        currency: 'USD';
        lines: QuoteLine[];
        total: string;
    } | null;
    receivedAt: Date | null;
    overdueAt: Date | null;
    acceptedMealId: string | null;
    acceptedBatchId: string | null;
    reason: string | null;
    resolutionCode: string | null;
    processedAt: Date | null;
};
export type SubmitBody = {
    protocol: 1;
    key: string;
    sessionId: string;
    seq: string;
    context: string;
    lang: 'zh' | 'en' | 'km';
    catalogRevision: string;
    items: {
        productId: string;
        quantity: number;
        displayedUnitPrice: string;
        quoteToken: string;
    }[];
};
export class TabletError extends Error {
    constructor(public code: string, public status = 409, public details?: unknown) { super(code); this.name = 'TabletError'; }
}
export function invariant(value: unknown, code: string, status = 409): asserts value { if (!value)
    throw new TabletError(code, status); }
export function object(value: unknown): Record<string, unknown> {
    invariant(value !== null && typeof value === 'object' && !Array.isArray(value), 'INVALID_JSON', 400);
    const o = value as Record<string, unknown>;
    invariant(Object.getPrototypeOf(o) === Object.prototype || Object.getPrototypeOf(o) === null, 'INVALID_JSON', 400);
    return o;
}
export function fields(value: unknown, allowed: readonly string[], required: readonly string[] = []) {
    const o = object(value);
    invariant(Object.keys(o).every(k => allowed.includes(k) && !['__proto__', 'constructor', 'prototype'].includes(k)), 'UNKNOWN_FIELD', 400);
    invariant(required.every(k => Object.hasOwn(o, k)), 'MISSING_FIELD', 400);
    return o;
}
export function text(value: unknown, max = 200): string {
    invariant(typeof value === 'string' && value.trim().length > 0 && value.length <= max && !/[\u0000-\u001f]/.test(value), 'INVALID_TEXT', 400);
    return value.trim();
}
export function uuid(value: unknown) { const s = text(value, 36); invariant(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(s), 'INVALID_ID', 400); return s.toLowerCase(); }
export function seq(value: unknown) { invariant(typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= BigInt(9223372036854775807), 'INVALID_SEQUENCE', 400); return value; }
export function price(value: unknown): string { invariant(typeof value === 'string' && /^(0|[1-9]\d{0,9})\.\d{2}$/.test(value), 'INVALID_PRICE', 400); return value; }
export function cents(value: string) { return BigInt(price(value).replace('.', '')); }
export function money(value: bigint) { invariant(value >= BigInt(0), 'INVALID_PRICE'); return `${value / BigInt(100)}.${String(value % BigInt(100)).padStart(2, '0')}`; }
export function canonical(value: unknown): string {
    if (value === undefined)
        return 'null';
    if (value instanceof Date)
        return JSON.stringify(value.toISOString());
    if (typeof value === 'bigint')
        return JSON.stringify(value.toString());
    if (value === null || typeof value !== 'object')
        return JSON.stringify(value);
    if (Array.isArray(value))
        return `[${value.map(canonical).join(',')}]`;
    const o = object(value);
    return `{${Object.keys(o).filter(k => o[k] !== undefined).sort().map(k => { invariant(!['__proto__', 'constructor', 'prototype'].includes(k), 'INVALID_JSON', 400); return `${JSON.stringify(k)}:${canonical(o[k])}`; }).join(',')}}`;
}
export function submissionBody(value: unknown): SubmitBody {
    const o = fields(value, ['protocol', 'key', 'sessionId', 'seq', 'context', 'lang', 'catalogRevision', 'items'], ['protocol', 'key', 'sessionId', 'seq', 'context', 'lang', 'catalogRevision', 'items']);
    invariant(o.protocol === 1 && ['zh', 'en', 'km'].includes(String(o.lang)), 'INVALID_PROTOCOL', 400);
    invariant(Array.isArray(o.items) && o.items.length > 0 && o.items.length <= 100, 'INVALID_ITEMS', 400);
    const items = new Map<string, SubmitBody['items'][number]>();
    for (const value of o.items) {
        const r = fields(value, ['productId', 'quantity', 'displayedUnitPrice', 'quoteToken'], ['productId', 'quantity', 'displayedUnitPrice', 'quoteToken']);
        const id = text(r.productId, 128);
        invariant(Number.isSafeInteger(r.quantity) && Number(r.quantity) >= 1 && Number(r.quantity) <= 999, 'INVALID_QUANTITY', 400);
        const previous = items.get(id), unit = price(r.displayedUnitPrice), token = text(r.quoteToken, 4096);
        invariant(!previous || (previous.displayedUnitPrice === unit && previous.quoteToken === token), 'KEY_CONTENT_CONFLICT');
        const quantity = Number(r.quantity) + (previous?.quantity ?? 0);
        invariant(quantity <= 999, 'INVALID_QUANTITY', 400);
        items.set(id, { productId: id, quantity, displayedUnitPrice: unit, quoteToken: token });
    }
    return { protocol: 1, key: uuid(o.key), sessionId: uuid(o.sessionId), seq: seq(o.seq), context: text(o.context, 4096), lang: o.lang as SubmitBody['lang'], catalogRevision: text(o.catalogRevision, 128), items: [...items.values()].sort((a, b) => a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0) };
}
export function publicReceipt(s: Submission) {
    return { id: s.id, key: s.submissionKey, payloadHash: s.payloadHash, state: s.state, tableId: s.tableId, tableName: s.tableNameSnapshot, areaKind: s.areaKindSnapshot, quote: s.quote && { currency: s.quote.currency, total: s.quote.total, lines: s.quote.lines.map(({ displayName, spec, unitPrice, quantity, lineAmount }) => ({ displayName, spec, unitPrice, quantity, lineAmount })) }, receivedAt: s.receivedAt, overdueAt: s.overdueAt, mealId: s.acceptedMealId, batchId: s.acceptedBatchId, resolutionCode: s.resolutionCode, reason: s.reason };
}
