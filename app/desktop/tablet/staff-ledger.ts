'use client';
import { posDeviceHeaders } from '@/lib/desktop-pos-client';
import { canonical } from '@/lib/tablet/contracts';
export type StaffIntent = {
    id: string;
    scope: string;
    target: string;
    path: string;
    body: Record<string, unknown>;
    kind: 'ACCEPT' | 'REJECT' | 'SESSION_FENCE' | 'ACCEPTANCE_FENCE' | 'DEVICE_ACTION';
    phase: 'SEND_STARTED' | 'UNKNOWN' | 'DONE' | 'NOT_COMMITTED';
    result?: unknown;
    receiptReviewedAt?: string;
    createdAt: string;
};
type SessionFenceReceipt = {
    oldSessionId: string;
    oldSeq?: string;
    resolutionKey: string;
    outcome?: string;
    savedRequests?: { id: string; key: string; state: string; tableName?: string; quote?: { total?: string } }[];
};
export function sessionFenceReceipt(intent: StaffIntent): SessionFenceReceipt | null {
    if (intent.kind !== 'SESSION_FENCE' || intent.phase !== 'DONE') return null;
    const receipt = (intent.result as { data?: SessionFenceReceipt } | undefined)?.data;
    return receipt && typeof receipt.oldSessionId === 'string' && receipt.oldSessionId === intent.body.oldSessionId &&
        receipt.resolutionKey === intent.body.resolutionKey ? receipt : null;
}
export type StaffEnvelope<T> = {
    protocol: 1;
    outcome: string;
    data: T;
};
let opening: Promise<IDBDatabase> | undefined;
function db() { return opening ??= new Promise((resolve, reject) => { const q = indexedDB.open('eshop-tablet-staff-v1', 1); q.onupgradeneeded = () => q.result.createObjectStore('intent', { keyPath: 'id' }); q.onsuccess = () => resolve(q.result); q.onerror = () => reject(Error('员工恢复记录不可用；请勿再次提交')); }); }
export async function intents(scope: string): Promise<StaffIntent[]> { const d = await db(); return new Promise((resolve, reject) => { const q = d.transaction('intent', 'readonly').objectStore('intent').getAll(); q.onsuccess = () => resolve((q.result as StaffIntent[]).filter(x => x.scope === scope).sort((a, b) => a.createdAt.localeCompare(b.createdAt))); q.onerror = () => reject(Error('恢复记录读取失败')); }); }
export const STAFF_INTENTS_CHANGED = 'tablet-staff-intents-changed';
export async function persistIntent(value: StaffIntent) {
    const d = await db();
    await new Promise<void>((resolve, reject) => {
        const tx = d.transaction('intent', 'readwrite', { durability: 'strict' });
        if (tx.durability !== 'strict') {
            tx.abort();
            reject(Error('需要支持严格持久化的浏览器'));
            return;
        }
        tx.objectStore('intent').put(value);
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(Error('恢复记录未保存；禁止发起操作'));
    });
    const all = await intents(value.scope);
    if (!all.some(x => x.id === value.id && canonical(x) === canonical(value))) throw Error('恢复记录校验失败');
    window.dispatchEvent(new CustomEvent(STAFF_INTENTS_CHANGED, { detail: value.scope }));
}
export type StaffTransport = 'operator' | 'account';
export async function staffRequest<T>(scope: string, path: string, csrf?: string, body?: unknown, method = 'POST', signal?: AbortSignal, transport: StaffTransport = 'operator'): Promise<StaffEnvelope<T>> {
    const headers = { ...(transport === 'account' ? {} : posDeviceHeaders(scope)), ...(body === undefined ? {} : { 'content-type': 'application/json', 'x-tablet-csrf': csrf ?? '' }) }, controller = new AbortController(), timer = setTimeout(() => controller.abort(), 25000);
    const abort = () => controller.abort();
    if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
    try {
        const r = await fetch(`/api/tablet-staff/${path}${path.includes('?') ? '&' : '?'}storeCode=${encodeURIComponent(scope)}`, { method: body === undefined ? 'GET' : method, credentials: 'same-origin', cache: 'no-store', headers, body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
        const v = await r.json();
        if (v?.protocol !== 1 || typeof v.outcome !== 'string')
            throw Error('结果未知；只可查询');
        return v as StaffEnvelope<T>;
    }
    finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
    }
}
/** The lock is shared by tabs; no original business operation is automatically replayed. */
export async function withStaffLock<T>(scope: string, fn: () => Promise<T>) { if (!navigator.locks)
    throw Error('需要支持 Web Locks 的浏览器'); return navigator.locks.request(`tablet-staff:${scope}`, { mode: 'exclusive', ifAvailable: true }, lock => { if (!lock)
    throw Error('另一窗口正在处理平板请求'); return fn(); }); }
export function newIntent(scope: string, target: string, path: string, kind: StaffIntent['kind'], body: Record<string, unknown>): StaffIntent { return { id: crypto.randomUUID(), scope, target, path, kind, body, phase: 'SEND_STARTED', createdAt: new Date().toISOString() }; }
export async function sendIntent(intent: StaffIntent, csrf: string, manualFenceReplay = false, transport: StaffTransport = 'operator') {
    if (manualFenceReplay) {
        if (!['SESSION_FENCE', 'ACCEPTANCE_FENCE'].includes(intent.kind) || !['SEND_STARTED', 'UNKNOWN'].includes(intent.phase))
            throw Error('不允许重发此操作');
        const old = (await intents(intent.scope)).find(x => x.id === intent.id);
        if (!old || canonical(old.body) !== canonical(intent.body) || old.path !== intent.path)
            throw Error('收口内容不一致');
    }
    else {
        if (intent.phase !== 'SEND_STARTED')
            throw Error('原操作只能查询');
        const pending = (await intents(intent.scope)).find(x => x.target === intent.target && ['SEND_STARTED', 'UNKNOWN'].includes(x.phase) && !(intent.kind === 'SESSION_FENCE' && x.kind === 'DEVICE_ACTION'));
        if (pending)
            throw Error('该目标仍有结果未知的操作，请先核对');
        await persistIntent(intent);
    }
    try {
        const r = await staffRequest<Record<string, unknown>>(intent.scope, intent.path, csrf, intent.body, 'POST', undefined, transport);
        const receipt = r.data.receipt as { id?: string; payloadHash?: string; tableId?: string; mealId?: string; batchId?: string } | undefined;
        const target = intent.body.autoOpen as { tableId?: string } | undefined;
        const batch = r.data.batch as { batchId?: string; meal?: { mealId?: string; table?: { id?: string } } } | undefined;
        const accepted = intent.kind === 'ACCEPT' && r.outcome === 'ACCEPTED' && r.data.attemptId === intent.body.attemptId &&
            receipt?.id === intent.target && receipt.payloadHash === intent.body.payloadHash &&
            (target ? !!target.tableId && receipt.tableId === target.tableId && batch?.meal?.table?.id === target.tableId &&
                !!receipt.mealId && receipt.mealId === batch?.meal?.mealId && typeof receipt.batchId === 'string' && receipt.batchId === batch?.batchId : receipt.mealId === intent.body.mealId);
        const negative = intent.kind === 'ACCEPT' && r.outcome === 'NOT_COMMITTED' && r.data.attemptId === intent.body.attemptId &&
            r.data.submissionId === intent.target && r.data.payloadHash === intent.body.payloadHash &&
            (target ? r.data.tableId === target.tableId : r.data.mealId === intent.body.mealId);
        const otherDone = intent.kind === 'DEVICE_ACTION' && r.outcome === 'OK' && r.data.deviceId === intent.target && r.data.actionKey === intent.body.actionKey || intent.kind === 'REJECT' && r.outcome === 'REJECTED' && r.data.id === intent.target || intent.kind === 'SESSION_FENCE' && r.outcome === 'RESOLUTION' && r.data.resolutionKey === intent.body.resolutionKey && r.data.oldSessionId === intent.body.oldSessionId || intent.kind === 'ACCEPTANCE_FENCE' && r.outcome === 'RESOLUTION' && r.data.resolutionKey === intent.body.resolutionKey && r.data.submissionId === intent.target;
        const done = accepted || negative || otherDone;
        const next: StaffIntent = { ...intent, phase: negative ? 'NOT_COMMITTED' : done ? 'DONE' : 'UNKNOWN', result: r };
        await persistIntent(next);
        return { intent: next, response: r };
    }
    catch (error) {
        await persistIntent({ ...intent, phase: 'UNKNOWN' });
        throw error;
    }
}
