'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { canonical, cents, money, type SubmitBody } from '@/lib/tablet/contracts';
import { tabletPairingScreenText, tabletText, type TabletLang } from '@/lib/tablet/i18n';
import { request, saveJournal, loadJournal, clearJournal, identity, type Bootstrap, type Journal, type CartLine, type Dish, type Receipt, type TableChoice } from './client-ledger';
import Welcome from './components/Welcome';
import Menu, { type Category } from './components/Menu';
import Review from './components/Review';
import SubmissionResult from './components/SubmissionResult';
import Handoff from './components/Handoff';
import TablePicker from './components/TablePicker';
import TabletScanner from './components/TabletScanner';
import s from './tablet.module.css';
const POINTER = 'eshop-tablet-journal';
type MenuData = {
    categories: Category[];
    catalogRevision: string;
};
type Resolution = {
    table: TableChoice;
    context: string;
};
function claim(token: string) { try {
    return JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).value as {
        observedMealId: string | null;
        endedCount: string;
    };
}
catch {
    return null;
} }
function pairingDetails(link: URL) {
    // New invitations use the fragment to keep pairing data out of HTTP access logs.
    // Keep the original query links working for invitations already issued.
    if (link.hash && link.search) return null;
    const params = new URLSearchParams(link.hash ? link.hash.slice(1) : link.search);
    const handles = params.getAll('handle'), codes = params.getAll('code');
    if (handles.length !== 1 || codes.length !== 1 || [...params.keys()].length !== 2) return null;
    const [handle] = handles, [code] = codes;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(handle)
        || !/^[A-Z2-7]{26}$/.test(code)) return null;
    return { handle, code };
}

function scannedPairingDetails(raw: string, origin: string) {
    try {
        const link = new URL(raw);
        if (link.origin !== origin || link.pathname !== '/tablet' || link.username || link.password)
            return null;
        return pairingDetails(link);
    } catch {
        return null;
    }
}

export default function TabletApp() {
    const [boot, setBoot] = useState<Bootstrap | null>(null), [journal, setJournal] = useState<Journal | null>(null), [catalog, setCatalog] = useState<MenuData>({ categories: [], catalogRevision: '' }), [lang, setLang] = useState<TabletLang>('zh'), [view, setView] = useState<'welcome' | 'menu' | 'review' | 'result'>('welcome'), [modal, setModal] = useState<'handoff' | 'table' | 'scan' | 'pair-scan' | null>(null), [tables, setTables] = useState<TableChoice[]>([]), [context, setContext] = useState(''), [contextChanged, setContextChanged] = useState(false), [error, setError] = useState(''), [busy, setBusy] = useState(false), [storage, setStorage] = useState(true), [singleWriter, setSingleWriter] = useState(false), [clearance, setClearance] = useState(false), [handle, setHandle] = useState(''), [pairCode, setPairCode] = useState(''), [priceChanges, setPriceChanges] = useState<CartLine[] | null>(null);
    const [invitationReady, setInvitationReady] = useState(false);
    const current = useRef<Journal | null>(null), currentBoot = useRef<Bootstrap | null>(null), operation = useRef(false), epoch = useRef(0), writer = useRef(false), mounted = useRef(true), refreshBusy = useRef(false), refreshQueued = useRef(false);
    const t = tabletText(lang);
    useEffect(() => {
        function readPairingLink() {
            const link = new URL(window.location.href);
            const query = link.searchParams, fragment = new URLSearchParams(link.hash.slice(1));
            if (!query.has('handle') && !query.has('code') && !fragment.has('handle') && !fragment.has('code'))
                return;
            const details = pairingDetails(link);
            history.replaceState(null, '', '/tablet');
            if (!details || currentBoot.current) return;
            setModal(open => open === 'pair-scan' ? null : open);
            setError('');
            setHandle(details.handle);
            setPairCode(details.code);
            setInvitationReady(true);
        }
        readPairingLink();
        window.addEventListener('hashchange', readPairingLink);
        return () => window.removeEventListener('hashchange', readPairingLink);
    }, []);
    const [requestedStoreCode, setRequestedStoreCode] = useState('');
    const storeCodeInput = useRef<HTMLInputElement>(null);
    const keep = useCallback(async (j: Journal) => { if (!writer.current || !mounted.current)
        throw Error('READ_ONLY_TAB'); try { const saved = await saveJournal(j); if (!mounted.current)
        throw Error('PAGE_CLOSED'); current.current = saved; setJournal(saved); localStorage.setItem(POINTER, saved.id); setStorage(true); return saved; } catch(error) { if (mounted.current) setStorage(false); if(error instanceof Error && error.message === 'STALE_JOURNAL_READ_ONLY') throw error; throw Error('STORAGE_WRITE_FAILED'); } }, []);
    const showError = (e: unknown) => { const message=e instanceof Error?e.message:String(e);setError(/STORAGE|STRICT|QUOTA|STALE_JOURNAL/.test(message)?t.storage:/DEVICE_|SESSION_|PAIRING_|CSRF|ORIGIN|TABLET_|READ_ONLY_TAB/.test(message)?t.unavailable:/QUOTE_|PRODUCT_|ORDER_AMOUNT/.test(message)?t.staffOnly:/RESULT_UNKNOWN|Failed to fetch|AbortError/.test(message)?t.unknownHint:message); };
    const run = async (fn: () => Promise<void>) => { if (operation.current)
        return; operation.current = true; setBusy(true); setError(''); try {
        await fn();
    }
    catch (e) {
        showError(e);
    }
    finally {
        operation.current = false;
        setBusy(false);
        if (refreshQueued.current) {
            refreshQueued.current = false;
            void refresh().catch(showError);
        }
    } };
    const readMenu = useCallback(async (b: Bootstrap, l: TabletLang) => { const r = await request<MenuData>('menu?lang=' + l, b); if (r.outcome !== 'OK')
        throw Error((r.data as unknown as {
            code?: string;
        })?.code ?? 'MENU_UNAVAILABLE'); setCatalog(r.data); return r.data; }, []);
    const refresh = useCallback(async () => {
        if (refreshBusy.current || operation.current) {
            refreshQueued.current = true;
            return;
        }
        ;
        refreshBusy.current = true;
        try {
            const generation = epoch.current, pointer = current.current?.id ?? localStorage.getItem(POINTER) ?? 'none', old = await loadJournal(pointer);
            const query = old ? `?previousSessionId=${encodeURIComponent(old.sessionId)}${old.endIntent ? '&resolutionKey=' + old.endIntent.resolutionKey : ''}` : '';
            const r = await request<Bootstrap>('bootstrap' + query);
            if (r.outcome !== 'OK' && currentBoot.current?.status === 'APPROVAL_PENDING' && !old &&
                mounted.current && generation === epoch.current &&
                (r.data as unknown as { code?: string })?.code === 'DEVICE_UNAUTHORIZED') {
                currentBoot.current = null;
                setBoot(null);
                setError(tabletText(lang).pairingExpired);
                return;
            }
            if (r.outcome !== 'OK')
                throw Error((r.data as unknown as {
                    code?: string;
                })?.code ?? 'DEVICE_UNAVAILABLE');
            if (!mounted.current || generation !== epoch.current)
                return;
            const b = r.data;
            currentBoot.current = b;
            setBoot(b);
            if (b.status === 'APPROVAL_PENDING') {
                setError('');
                return;
            }
            if (!b.sessionId || !b.seq)
                throw Error('SESSION_UNAVAILABLE');
            const id = b.deviceId + ':' + b.sessionId, j = old?.id === id ? old : await loadJournal(id);
            if (old && old.id !== id && (old.stage === 'UNKNOWN' || old.stage === 'SEND_STARTED' || old.endIntent || old.cart.length > 0)) {
                current.current = old;
                setJournal(old);
                setView('result');
                const proof = b.fence, unknownBusiness = old.stage === 'UNKNOWN' || old.stage === 'SEND_STARTED';
                setClearance(!!proof && proof.oldSessionId === old.sessionId && (!unknownBusiness || proof.kind === 'TABLET_SESSION_FENCE'));
                setError('旧会话须核定后才能交接 / Previous session requires reconciliation');
                return;
            }
            let next: Journal = j ?? { id, deviceId: b.deviceId, sessionId: b.sessionId, seq: b.seq, stage: 'DRAFT', cart: [], table: null };
            if (next.stage === 'SEND_STARTED')
                next = { ...next, stage: 'UNKNOWN' };
            if (b.currentSubmission && (!next.body || next.body.key !== b.currentSubmission.submissionKey)) {
                next = { ...next, stage: 'UNKNOWN' };
                setError('本设备有另一份已送达请求，请服务员核对 / Conflicting session request');
            }
            setContext(next.tableContext ?? '');
            setContextChanged(next.tableContextNeedsAcknowledgement ?? false);
            if (!j && b.sessionState === 'IN_USE')
                next = { ...next, stage: 'UNKNOWN' };
            if (writer.current)
                await keep(next);
            else {
                current.current = next;
                setJournal(next);
            }
            ;
            setClearance(false);
            if (next.endIntent) {
                setView('result');
                setClearance(!!b.fence && b.fence.oldSessionId === next.sessionId);
                return;
            }
            if (next.stage !== 'DRAFT') {
                setView('result');
                return;
            }
            if (b.sessionState === 'IN_USE') {
                await readMenu(b, lang);
                setView('menu');
            }
            else
                setView('welcome');
        }
        finally {
            refreshBusy.current = false;
            if (refreshQueued.current && !operation.current) {
                refreshQueued.current = false;
                void Promise.resolve().then(() => refresh()).catch(showError);
            }
        }
    }, [keep, lang, readMenu]);
    useEffect(() => { mounted.current = true; const l = localStorage.getItem('eshop-tablet-lang'); if (l === 'en' || l === 'km')
        setLang(l); void navigator.storage?.persist?.().catch(() => false); void refresh().catch(e => { showError(e); if (e instanceof Error && /STORAGE|STRICT/.test(e.message))
        setStorage(false); }); return () => { mounted.current = false; epoch.current++; }; }, []); // initialize once; never submit from restoration
    useEffect(() => { if (boot?.status !== 'APPROVAL_PENDING')
        return; const timer = setInterval(() => void refresh().catch(showError), 2500); return () => clearInterval(timer); }, [boot?.status, refresh]);
    useEffect(() => {
        if (!boot?.deviceId)
            return;
        let release: () => void = () => { }, gone = false;
        const channel = new BroadcastChannel('eshop-tablet-handoff');
        channel.onmessage = () => { epoch.current++; setModal(null); void refresh().catch(showError); };
        setSingleWriter(false);
        writer.current = false;
        if (navigator.locks)
            void navigator.locks.request('eshop-tablet-writer:' + boot.deviceId, { ifAvailable: true }, async (lock) => { if (!lock) {
                setSingleWriter(false);
                return;
            } ; if (gone)
                return; writer.current = true; setSingleWriter(true); void refresh().catch(showError); await new Promise<void>(resolve => { release = resolve; }); writer.current = false; });
        return () => { gone = true; writer.current = false; setSingleWriter(false); release(); channel.close(); };
    }, [boot?.deviceId]);
    const lookup = useCallback(async () => {
        const j = current.current, b = currentBoot.current;
        if (!j || !b || !writer.current || operation.current || refreshBusy.current)
            return;
        const attempt = j.body ? { key: j.body.key, payloadHash: j.payloadHash } : b.currentSubmission ? { key: b.currentSubmission.submissionKey, payloadHash: b.currentSubmission.payloadHash } : null;
        if (j.endIntent || j.sessionId !== b.sessionId || !attempt) {
            await refresh();
            return;
        }
        const generation = epoch.current, r = await request<Receipt>(`submissions/${attempt.key}?payloadHash=${attempt.payloadHash}`, { ...b, sessionId: j.sessionId, seq: j.seq });
        if (generation !== epoch.current || current.current?.id !== j.id)
            return;
        if ((r.outcome === 'RECEIVED' || r.outcome === 'FAILED') && r.data?.key === attempt.key && r.data.payloadHash === attempt.payloadHash) {
            await keep({ ...j, stage: r.outcome === 'FAILED' ? 'FAILED' : 'RECEIVED', receipt: r.data, payloadHash: attempt.payloadHash });
            setView('result');
        }
        else if ((r.data as unknown as {
            code?: string;
        })?.code === 'SESSION_FENCED')
            await refresh();
    }, [keep, refresh]);
    useEffect(() => { if (!journal || !['UNKNOWN', 'RECEIVED'].includes(journal.stage) || journal.endIntent)
        return; const timer = setInterval(() => void lookup().catch(showError), 5000), focus = () => void lookup().catch(showError); window.addEventListener('focus', focus); window.addEventListener('online', focus); return () => { clearInterval(timer); window.removeEventListener('focus', focus); window.removeEventListener('online', focus); }; }, [journal?.stage, journal?.id, lookup]);
    useEffect(() => { const warn = (e: BeforeUnloadEvent) => { const j = current.current; if (j && (j.cart.length || j.stage === 'UNKNOWN' || j.stage === 'SEND_STARTED' || j.endIntent)) {
        e.preventDefault();
        e.returnValue = '';
    } }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, []);
    useEffect(() => { setModal(null); }, [journal?.stage, journal?.sessionId]);
    async function start() { await run(async () => { const b = currentBoot.current; if (!b || !journal || journal.stage !== 'DRAFT' || !singleWriter || !storage)
        return; const r = await request('session/start', b, { sessionId: b.sessionId, seq: b.seq }); if (r.outcome !== 'OK')
        throw Error('SESSION_START_UNKNOWN'); }); await refresh(); }
    async function change(d: Dish, delta: number) { await run(async () => { const j = current.current; if (!j || j.stage !== 'DRAFT' || j.endIntent || !singleWriter)
        return; const old = j.cart.find(l => l.id === d.id), quantity = (old?.quantity ?? 0) + delta; let cart = j.cart.filter(l => l.id !== d.id); if (quantity > 0) {
        if (quantity > 999 || !old && cart.length >= 100)
            throw Error('INVALID_QUANTITY');
        cart = [...cart, { ...(old ?? d), quantity }];
    } if (cart.reduce((n, l) => n + cents(l.unitPrice) * BigInt(l.quantity), BigInt(0)) > BigInt('999999999999'))
        throw Error('金额过大，请服务员处理 / Ask staff'); await keep({ ...j, cart }); if (!cart.length)
        setView('menu'); }); }
    async function choose(input: {
        tableId?: string;
        rawQr?: string;
    }) { await run(async () => { const b = currentBoot.current, j = current.current; if (!b || !j || j.stage !== 'DRAFT' || j.endIntent)
        return; const r = await request<Resolution>('table-resolution', b, input); if (r.outcome !== 'OK')
        throw Error((r.data as unknown as {
            code?: string;
        }).code ?? 'TABLE_UNAVAILABLE'); setContext(r.data.context); setContextChanged(false); await keep({ ...j, table: r.data.table, tableContext: r.data.context, tableContextNeedsAcknowledgement: false }); setModal(null); }); }
    async function review() {
        await run(async () => {
            const b = currentBoot.current, j = current.current;
            if (!b || !j || j.stage !== 'DRAFT' || !j.cart.length)
                return;
            const latest = await readMenu(b, lang), all = latest.categories.flatMap(c => c.products);
            const changed = j.cart.some(l => { const p = all.find(p => p.id === l.id); return !p || p.state !== 'AVAILABLE' || p.unitPrice !== l.unitPrice || p.spec !== l.spec || p.name !== l.name; });
            if (changed) {
                setPriceChanges(j.cart.flatMap(l => { const p = all.find(p => p.id === l.id); return p && p.state === 'AVAILABLE' ? [{ ...p, quantity: l.quantity }] : []; }));
                return;
            }
            const next = await keep({ ...j, cart: j.cart.map(l => ({ ...l, quoteToken: all.find(p => p.id === l.id)!.quoteToken })) });
            const tableId = next.table?.id ?? b.preboundTableId;
            if (tableId) {
                const r = await request<Resolution>('table-resolution', b, { tableId });
                if (r.outcome !== 'OK')
                    throw Error((r.data as unknown as {
                        code?: string;
                    }).code ?? 'TABLE_UNAVAILABLE');
                const before = claim(context), after = claim(r.data.context);
                if (before && after && before.observedMealId === null && before.endedCount === after.endedCount) { /* preserve the original unopened-table acknowledgement */ }
                else {
                    setContextChanged(!!before && !!after && (before.observedMealId !== after.observedMealId || before.endedCount !== after.endedCount));
                    setContext(r.data.context);
                }
                const preserve = !!before && !!after && before.observedMealId === null && before.endedCount === after.endedCount;
                const changed = !!before && !!after && (before.observedMealId !== after.observedMealId || before.endedCount !== after.endedCount) && !preserve;
                await keep({ ...next, table: r.data.table, tableContext: preserve ? context : r.data.context, tableContextNeedsAcknowledgement: changed || next.tableContextNeedsAcknowledgement });
                setContextChanged(changed || !!next.tableContextNeedsAcknowledgement);
            }
            setView('review');
        });
    }
    async function openTables() { await run(async () => { const b = currentBoot.current; if (!b || b.preboundTableId)
        return; const r = await request<{
        tables: TableChoice[];
    }>('tables', b); if (r.outcome !== 'OK')
        throw Error('TABLES_UNAVAILABLE'); setTables(r.data.tables); setModal('table'); }); }
    async function submit() {
        await run(async () => {
            const b = currentBoot.current, j = current.current;
            if (!b || !j || j.stage !== 'DRAFT' || j.endIntent || !j.table || !context || contextChanged || !singleWriter || !storage)
                return;
            const body: SubmitBody = { protocol: 1, key: crypto.randomUUID(), sessionId: j.sessionId, seq: j.seq, context, lang, catalogRevision: catalog.catalogRevision, items: j.cart.map(l => ({ productId: l.id, quantity: l.quantity, displayedUnitPrice: l.unitPrice, quoteToken: l.quoteToken })) }, fixed = await identity(body);
            const sending: Journal = { ...j, body: fixed.body, payloadHash: fixed.payloadHash, stage: 'SEND_STARTED' };
            await keep(sending);
            setModal(null);
            setView('result');
            const generation = epoch.current;
            try {
                const r = await request<Receipt>('submissions', b, fixed.body);
                if (generation !== epoch.current)
                    return;
                if ((r.outcome === 'RECEIVED' || r.outcome === 'FAILED') && r.data?.key === fixed.body.key && r.data.payloadHash === fixed.payloadHash)
                    await keep({ ...current.current ?? sending, stage: r.outcome === 'FAILED' ? 'FAILED' : 'RECEIVED', receipt: r.data });
                else
                    await keep({ ...current.current ?? sending, stage: 'UNKNOWN' });
            }
            catch {
                if (mounted.current && generation === epoch.current)
                    await keep({ ...current.current ?? sending, stage: 'UNKNOWN' });
            }
        });
    }
    async function end(code: string, showVerificationError: (code: string) => void) {
        await run(async () => {
            const b = currentBoot.current, j = current.current;
            if (!writer.current || !b || !j || ['UNKNOWN', 'SEND_STARTED'].includes(j.stage) || j.endIntent)
                return;
            const stored = await loadJournal(j.id);
            if (!stored || stored.stage === 'UNKNOWN' || stored.stage === 'SEND_STARTED') {
                showVerificationError('HANDOFF_NEEDS_REVIEW');
                return;
            }
            // A verification failure never starts a session-end operation.
            const grant = await request<{ code?: string }>('handoff/verify', b, { sessionId: j.sessionId, seq: j.seq, code }).catch(() => null);
            if (!grant || grant.outcome !== 'OK') {
                showVerificationError(grant?.data?.code ?? 'RESULT_UNKNOWN');
                return;
            }
            const endIntent = { sessionId: j.sessionId, seq: j.seq, resolutionKey: crypto.randomUUID(), discardDraftConfirmed: true as const };
            await keep({ ...j, endIntent });
            setModal(null);
            try {
                const r = await request<{
                    oldSessionId: string;
                    resolutionKey: string;
                }>('session/end', b, endIntent);
                if (r.outcome === 'SESSION_ENDED' && r.data.oldSessionId === j.sessionId && r.data.resolutionKey === endIntent.resolutionKey) {
                    await clearJournal(j.id, current.current?.revision ?? 0);
                    localStorage.removeItem(POINTER);
                    current.current = null;
                    setJournal(null);
                    setContext('');
                    epoch.current++;
                }
            }
            finally {
                await refresh();
            }
        });
    }
    async function clearApproved() { await run(async () => { const j = current.current; if (!writer.current || !j || !clearance)
        return; await clearJournal(j.id, j.revision ?? 0); localStorage.removeItem(POINTER); current.current = null; setJournal(null); setContext(''); setClearance(false); epoch.current++; const channel = new BroadcastChannel('eshop-tablet-handoff'); channel.postMessage('fenced'); channel.close(); await refresh(); }); }
    function readPairingQr(raw: string) {
        setModal(null);
        const details = scannedPairingDetails(raw, window.location.origin);
        if (!details) {
            setError(t.invalidPairingQr);
            return;
        }
        setError('');
        setHandle(details.handle);
        setPairCode(details.code);
        setInvitationReady(true);
    }
    async function withPairingLock(action: () => Promise<void>) {
        if (!navigator.locks) throw Error(t.pairingBrowserUnsupported);
        await navigator.locks.request('eshop-tablet-pairing', { ifAvailable: true }, async lock => {
            if (!lock) throw Error(t.pairingInOtherTab);
            await action();
        });
    }
    async function pair() {
        await run(() => withPairingLock(async () => {
            const ready = await request('pair');
            if (ready.outcome !== 'OK') throw Error('PAIRING_UNAVAILABLE');
            const r = await request('pair', undefined, { handle, code: pairCode });
            setPairCode('');
            setInvitationReady(false);
            if (r.outcome !== 'APPROVAL_PENDING') throw Error('PAIRING_UNAVAILABLE');
            history.replaceState(null, '', '/tablet');
            await refresh();
        }));
    }
    async function requestStorePairing() {
        await run(() => withPairingLock(async () => {
            if (localStorage.getItem(POINTER)) throw Error('SESSION_FENCED');
            const ready = await request('pair');
            if (ready.outcome !== 'OK') throw Error('PAIRING_UNAVAILABLE');
            const result = await request('pair', undefined, { storeCode: requestedStoreCode.trim() });
            if (result.outcome !== 'APPROVAL_PENDING') throw Error('PAIRING_UNAVAILABLE');
            await refresh();
        }));
    }
    const stage = journal?.stage ?? 'DRAFT', editable = stage === 'DRAFT' && !journal?.endIntent && singleWriter && storage;
    return <div className={s.app}><header className={s.top}><div className={s.brand}>{boot?.storeName ?? '店小二'}</div><span className={s.tag}>{t.online}</span><div className={s.spacer}/><span className={s.tablebadge}>{journal?.table ? `${journal.table.areaKind === 'ROOM' ? t.room : t.hall} · ${journal.table.name}` : boot?.preboundTableId ? t.locked : t.notSelected}</span><select className={s.lang} aria-label="Language" value={lang} disabled={busy || stage === 'SEND_STARTED' || stage === 'UNKNOWN'} onChange={e => { const l = e.target.value as TabletLang; setLang(l); localStorage.setItem('eshop-tablet-lang', l); if (boot?.sessionState === 'IN_USE')
        void readMenu(boot, l).catch(showError); }}><option value="zh">中文</option><option value="en">English</option><option value="km">ខ្មែរ</option></select><button className={s.employee} disabled={busy || stage === 'SEND_STARTED' || stage === 'UNKNOWN' || !!journal?.endIntent} onClick={() => setModal('handoff')}>{t.staff}</button></header>
 {error && <div role="alert" className={s.error}>{error}</div>}{journal && (['UNKNOWN','SEND_STARTED'].includes(journal.stage) || journal.endIntent || clearance) && <aside className={s.error}>请服务员核对：平板 {journal.deviceId.slice(0,8)} · 会话 #{journal.seq} · {journal.sessionId.slice(0,8)}。核定前请勿清除记录或重新下同一份菜。<button className={s.ghost} disabled={busy} onClick={() => void refresh().catch(showError)}>重新读取会话</button></aside>}{boot?.status==='ACTIVE'&&!singleWriter && <div className={s.error}>此设备已有点餐页面，请关闭其他标签页后重新读取 / Another ordering tab is active <button onClick={()=>window.location.reload()}>{t.refresh}</button></div>}
 <main className={s.main}>{!boot ? (
    <section className={`${s.screen} ${s.active} ${s.welcome}`}>
        <div className={s['welcome-card']}>
            <h1>{t.pair}</h1>
            {invitationReady && <div className={s['handoff-note']}>
                <p>{tabletPairingScreenText(lang).invitationReady}</p>
                <button type="button" className={s.primary} disabled={busy} onClick={() => void pair()}>{t.pair}</button>
            </div>}
            <form onSubmit={e => { e.preventDefault(); void requestStorePairing(); }}>
                <label>{t.storeCode}<input ref={storeCodeInput} className={s.pairInput} value={requestedStoreCode} maxLength={80}
                    onChange={e => setRequestedStoreCode(e.target.value)} autoComplete="off" required /></label>
                <button className={s.primary} disabled={busy || !requestedStoreCode.trim()}>{t.requestPairing}</button>
            </form>
            <p>{t.pairingOptionsHint}</p>
            <button type="button" className={s.secondary} disabled={busy} onClick={() => { setError(''); setModal('pair-scan'); }}>{t.scanPairing}</button>
            <details hidden={invitationReady}>
                <summary>{t.manualPairing}</summary>
                <form onSubmit={e => { e.preventDefault(); void pair(); }}>
                    <input className={s.pairInput} aria-label={t.handle} placeholder={t.handle} value={handle} onChange={e => setHandle(e.target.value)} required />
                    <input className={s.pairInput} aria-label={t.code} placeholder={t.code} value={pairCode} onChange={e => setPairCode(e.target.value)} autoComplete="off" required />
                    <button className={s.primary} disabled={busy}>{t.pair}</button>
                </form>
            </details>
            <button type="button" className={s.ghost} onClick={() => void refresh().catch(showError)}>{t.refresh}</button>
        </div>
    </section>
 ) : boot.status === 'APPROVAL_PENDING' ? <section className={`${s.screen} ${s.active} ${s.welcome}`}><div className={s['welcome-card']}><h2>{t.pending}</h2><strong>{boot.fingerprint}</strong><p>{tabletPairingScreenText(lang).approvalWait}</p></div></section> : !journal ? <p>{t.storage}</p> : journal.endIntent || clearance ? <section className={`${s.screen} ${s.active} ${s.result}`}><div className={s['result-card']}><h2>{clearance ? '员工已核定旧会话 / Session reconciled' : t.unknown}</h2><p>{t.handoffHint}</p><button className={s.secondary} onClick={() => void refresh().catch(showError)}>{t.lookup}</button><button className={s.primary} disabled={!clearance || busy} onClick={() => void clearApproved()}>{t.end}</button></div></section> : view === 'welcome' ? <Welcome boot={boot} lang={lang} busy={busy || !storage || !singleWriter} onStart={() => void start()}/> : view === 'menu' ? <Menu categories={catalog.categories} cart={journal.cart} lang={lang} onChange={(d, n) => void change(d, n)} onReview={() => void review()} disabled={busy || !editable} session={journal.sessionId}/> : view === 'review' ? <Review cart={journal.cart} table={journal.table} locked={!!boot.preboundTableId} lang={lang} busy={busy || !editable} contextChanged={contextChanged} onAcknowledge={() => void run(async () => { const j = current.current; if (!j)
        return; await keep({ ...j, tableContextNeedsAcknowledgement: false }); setContextChanged(false); })} onBack={() => setView('menu')} onPick={() => void openTables()} onScan={() => setModal('scan')} onSubmit={() => void submit()} onChange={(d, n) => void change(d, n)}/> : <SubmissionResult stage={stage} receipt={journal.receipt} lang={lang} onLookup={() => void lookup().catch(showError)} onBack={() => void run(async () => { if (stage !== 'FAILED')
        return; await keep({ ...journal, stage: 'DRAFT', body: undefined, payloadHash: undefined, receipt: undefined }); setView('menu'); })} onHandoff={() => setModal('handoff')}/>}</main>
 {boot?.status === 'ACTIVE' && view !== 'welcome' && <div className={s.portraitGuard}>{t.portrait}</div>}
 {modal === 'pair-scan' && !boot && !busy && <TabletScanner lang={lang} mode="pairing" onCode={readPairingQr} onManual={() => { setModal(null); storeCodeInput.current?.focus(); }} onClose={() => setModal(null)}/>}
 {modal === 'table' && editable && <TablePicker tables={tables} lang={lang} onSelect={v => void choose({ tableId: v.id })} onClose={() => setModal(null)}/>} {modal === 'scan' && editable && <TabletScanner lang={lang} onCode={raw => void choose({ rawQr: raw })} onManual={() => void openTables()} onClose={() => setModal(null)}/>} {modal === 'handoff' && !['UNKNOWN', 'SEND_STARTED'].includes(stage) && <Handoff lang={lang} busy={busy} fixedTable={!!boot?.preboundTableId} onEnd={end} onClose={() => setModal(null)}/>}
 {priceChanges && <div className={`${s.modal} ${s.open}`} role="dialog" aria-modal="true"><div className={s.dialog}><div className={s['dialog-body']}><h2>菜品或价格已变化 / Menu changed</h2><p>请核对新价格；不可点菜品将移除，不会部分提交。</p>{priceChanges.map(l => <div key={l.id}>{l.name} · ${l.unitPrice} × {l.quantity}</div>)}</div><div className={s['dialog-foot']}><button className={s.secondary} onClick={() => setPriceChanges(null)}>{t.close}</button><button className={s.primary} onClick={() => void run(async () => { if (current.current?.stage !== 'DRAFT')
        return; await keep({ ...current.current, cart: priceChanges }); setPriceChanges(null); setView('menu'); })}>确认以上修改 / Confirm changes</button></div></div></div>}
 </div>;
}
