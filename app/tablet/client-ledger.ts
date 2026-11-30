import { canonical, submissionBody, type SubmitBody } from '@/lib/tablet/contracts';
export type GuestStage = 'DRAFT' | 'SEND_STARTED' | 'RECEIVED' | 'FAILED' | 'UNKNOWN';
export type Dish = {
    id: string;
    name: string;
    description: string | null;
    spec: string | null;
    imageUrl: string | null;
    unitPrice: string;
    state: string;
    quoteToken: string;
};
export type CartLine = Dish & {
    quantity: number;
};
export type TableChoice = {
    id: string;
    name: string;
    areaKind: string;
};
export type Bootstrap = {
    deviceId: string;
    name: string;
    status: string;
    fingerprint?: string;
    storeName?: string;
    sessionId?: string;
    seq?: string;
    sessionState?: string;
    preboundTableId?: string | null;
    bindingVersion?: string;
    entryEnabled?: boolean;
    csrfToken?: string;
    currentSubmission?: {
        submissionKey: string;
        payloadHash: string;
    } | null;
    fence?: {
        kind: string;
        receiptId: string;
        resolutionKey: string;
        oldSessionId: string;
        newSessionId: string;
        newSeq: string;
    } | null;
};
export type Receipt = {
    id: string;
    key: string;
    payloadHash: string;
    state: string;
    tableName: string;
    areaKind: string;
    resolutionCode?: string;
    reason?: string;
    quote?: {
        total: string;
        lines: {
            displayName: string;
            spec: string | null;
            unitPrice: string;
            quantity: number;
            lineAmount: string;
        }[];
    };
};
export type Journal = {
    revision?: number;
    id: string;
    deviceId: string;
    sessionId: string;
    seq: string;
    stage: GuestStage;
    cart: CartLine[];
    table: TableChoice | null;
    tableContext?: string;
    tableContextNeedsAcknowledgement?: boolean;
    body?: SubmitBody;
    payloadHash?: string;
    receipt?: Receipt;
    endIntent?: {
        sessionId: string;
        seq: string;
        resolutionKey: string;
        discardDraftConfirmed: true;
    };
};
let opening: Promise<IDBDatabase> | undefined;
function db() { return opening ??= new Promise((resolve, reject) => { const r = indexedDB.open('eshop-tablet-v1', 1); r.onupgradeneeded = () => r.result.createObjectStore('journal', { keyPath: 'id' }); r.onerror = () => reject(Error('STORAGE_UNAVAILABLE')); r.onsuccess = () => resolve(r.result); }); }
/** Compare-and-swap inside one strict transaction prevents stale tabs from rolling back SEND_STARTED. */
export async function saveJournal(journal: Journal): Promise<Journal> {
    const database = await db(), next = { ...journal, revision: (journal.revision ?? 0) + 1 };
    await new Promise<void>((resolve, reject) => {
        const tx = database.transaction('journal', 'readwrite', { durability: 'strict' });
        if (tx.durability !== 'strict') {
            tx.abort();
            reject(Error('STRICT_STORAGE_REQUIRED'));
            return;
        }
        const store = tx.objectStore('journal'), read = store.get(journal.id);
        read.onsuccess = () => { const old = read.result as Journal | undefined; if ((old?.revision ?? 0) !== (journal.revision ?? 0)) {
            tx.abort();
            reject(Error('STALE_JOURNAL_READ_ONLY'));
            return;
        } ; store.put(next); };
        tx.oncomplete = () => resolve();
        tx.onerror = tx.onabort = () => reject(Error('STORAGE_WRITE_FAILED'));
    });
    const saved = await loadJournal(journal.id);
    if (!saved || canonical(saved) !== canonical(next))
        throw Error('STORAGE_VERIFY_FAILED');
    return next;
}
export async function loadJournal(id: string): Promise<Journal | null> { const database = await db(); return new Promise((resolve, reject) => { const tx = database.transaction('journal', 'readonly'), r = tx.objectStore('journal').get(id); r.onsuccess = () => resolve(r.result ?? null); r.onerror = () => reject(Error('STORAGE_READ_FAILED')); }); }
export async function clearJournal(id: string, expectedRevision: number) { const database = await db(); await new Promise<void>((resolve, reject) => { const tx = database.transaction('journal', 'readwrite', { durability: 'strict' }); if (tx.durability !== 'strict') {
    tx.abort();
    reject(Error('STRICT_STORAGE_REQUIRED'));
    return;
} ; const store = tx.objectStore('journal'), read = store.get(id); read.onsuccess = () => { if ((read.result?.revision ?? 0) !== expectedRevision) {
    tx.abort();
    reject(Error('STALE_JOURNAL_READ_ONLY'));
    return;
} ; store.delete(id); }; tx.oncomplete = () => resolve(); tx.onerror = tx.onabort = () => reject(Error('STORAGE_WRITE_FAILED')); }); }
export async function identity(body: SubmitBody) { const normalized = submissionBody(body), bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(normalized))); return { body: normalized, payloadHash: [...new Uint8Array(bytes)].map(n => n.toString(16).padStart(2, '0')).join('') }; }
export type Envelope<T> = {
    protocol: 1;
    outcome: string;
    data: T;
    serverNow: string;
    operationId: string;
};
export async function request<T>(path: string, boot?: Bootstrap, body?: unknown, signal?: AbortSignal): Promise<Envelope<T>> {
    const headers: Record<string, string> = {};
    if (boot?.sessionId) {
        headers['x-tablet-session-id'] = boot.sessionId;
        headers['x-tablet-session-seq'] = boot.seq ?? '';
    }
    if (body !== undefined) {
        headers['content-type'] = 'application/json';
        headers['x-tablet-csrf'] = boot?.csrfToken ?? '';
    }
    const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 25000), abort = () => controller.abort();
    signal?.addEventListener('abort', abort, { once: true });
    try {
        const response = await fetch(`/api/tablet/${path}`, { method: body === undefined ? 'GET' : 'POST', headers, credentials: 'same-origin', cache: 'no-store', body: body === undefined ? undefined : JSON.stringify(body), signal: controller.signal });
        const value = await response.json();
        if (value?.protocol !== 1 || typeof value.outcome !== 'string')
            throw Error('RESULT_UNKNOWN');
        return value as Envelope<T>;
    }
    finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', abort);
    }
}
