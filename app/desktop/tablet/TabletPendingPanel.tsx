'use client';
import { posDeviceHeaders } from '@/lib/desktop-pos-client';
import { useCallback, useContext, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import type { BatchResult, DiningTableView } from '@/lib/dine-in/commands';
import { intents, newIntent, persistIntent, sendIntent, staffRequest, withStaffLock, sessionFenceReceipt, STAFF_INTENTS_CHANGED, type StaffIntent } from './staff-ledger';
import { useTabletSummary, type TabletSummary } from './useTabletSummary';
import { TabletNoticeContext } from './TabletNoticeContext';
import styles from './tablet-order-card.module.css';
type Row = {
    id: string;
    key: string;
    state: string;
    payloadHash: string;
    tableId: string;
    tableName: string;
    deviceId: string;
    deviceName?: string;
    deviceStatus?: string;
    ownershipAckRequired: boolean;
    observedMealId: string | null;
    receivedAt: string;
    overdueAt: string;
    mealId: string | null;
    batchId: string | null;
    reason?: string;
    quote: {
        total: string;
        lines: {
            displayName: string;
            spec: string | null;
            quantity: number;
            unitPrice: string;
            lineAmount: string;
        }[];
    } | null;
};
type Notice = {
    submissionId: string;
    mealId: string;
    batchId: string;
    tableName: string;
    billNo: string;
    kind: string;
    needsRenotify: boolean;
};
export type TabletActivity = {
    count: number;
    pendingRevision?: string | null;
    hasUnresolved: boolean;
    configured: boolean;
    enabled: boolean;
};
export default function TabletPendingPanel({ storeCode, tables, onAccepted, onOpenMeal, onNotice, effectGuardProtocol, open = true, autoSelect = false, onActivity, onBusyChange }: {
    storeCode: string;
    tables: DiningTableView[];
    onAccepted: (batch: BatchResult, effectAllowed: () => Promise<boolean>) => void;
    effectGuardProtocol?: 1;
    open?: boolean;
    autoSelect?: boolean;
    onBusyChange?: (busy: boolean) => void;
    onActivity?: (activity: TabletActivity) => void;
    onOpenMeal: (mealId: string) => void;
    onNotice: (mealId: string, batchId: string, effectAllowed: () => Promise<boolean>) => void;
}) {
    const { summary, stale, refresh, sound, enableSound } = useTabletSummary(storeCode), [view, setView] = useState('pending'), [rows, setRows] = useState<Row[]>([]), [notices, setNotices] = useState<Notice[]>([]), [cursor, setCursor] = useState<string | null>(null), [selected, setSelected] = useState<Row | null>(null), [history, setHistory] = useState<StaffIntent[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [reason, setReason] = useState(''), [ackFor, setAckFor] = useState<string | null>(null);
    const [guestCount, setGuestCount] = useState('2');
    const [rejectOpen, setRejectOpen] = useState(false);
    const cardRef = useRef<HTMLDivElement>(null);
    const notice = useContext(TabletNoticeContext);
    const inspected = useRef(0);
    const autoSelected = useRef<string | null>(null);
    const [hasDeviceRecovery, setHasDeviceRecovery] = useState(false);
    const [fenceDraft, setFenceDraft] = useState<{ intent: StaffIntent; reason: string } | null>(null);
    const viewRef = useRef(view);
    viewRef.current = view;
    const openRef = useRef(open);
    openRef.current = open;
    const running = useRef(false), epoch = useRef(0), lifecycle = useRef(0), mounted = useRef(false), active = useRef(storeCode);
    active.current = storeCode;
    const load = useCallback(async (append = false, next?: string) => { const generation = ++epoch.current, scope = storeCode; try {
        const r = await staffRequest<{
            items: Row[] | Notice[];
            nextCursor: string | null;
        }>(scope, `submissions?view=${view}${next ? `&cursor=${encodeURIComponent(next)}` : ''}`);
        if (generation !== epoch.current || scope !== active.current)
            return;
        if (r.outcome !== 'OK' || !Array.isArray(r.data.items))
            throw Error('列表读取失败，请人工核对');
        if (view === 'accepted-notice')
            setNotices(x => append ? [...x, ...r.data.items as Notice[]] : r.data.items as Notice[]);
        else {
            const page = r.data.items as Row[];
            setRows(current => append ? [...current, ...page] : page);
            if (view === 'pending' && !append && !running.current) {
                setSelected(current => current && current.id === autoSelected.current && !page.some(row => row.id === current.id)
                    ? null : current);
            }
        }
        setCursor(r.data.nextCursor);
        setError('');
    }
    catch (e) {
        if (generation === epoch.current)
            setError(String((e as Error).message));
    } }, [storeCode, view]);
    const reloadHistory = useCallback(async () => {
        const value = await intents(storeCode);
        if (active.current !== storeCode || !mounted.current) return;
        setHistory(value.filter(x => x.kind === 'ACCEPT' || x.kind === 'REJECT' || x.kind === 'ACCEPTANCE_FENCE'));
        setHasDeviceRecovery(value.some(x => {
            if (x.kind !== 'DEVICE_ACTION' && x.kind !== 'SESSION_FENCE') return false;
            return x.phase === 'SEND_STARTED' || x.phase === 'UNKNOWN' || (!x.receiptReviewedAt && sessionFenceReceipt(x) !== null);
        }));
    }, [storeCode]);
    useEffect(() => {
        mounted.current = true;
        lifecycle.current++;
        void reloadHistory().catch(e => setError(e.message));
        const events = () => void reloadHistory().catch(e => setError(e.message));
        const reconcile = (event: Event) => {
            if ((event as CustomEvent<string>).detail === storeCode) events();
        };
        window.addEventListener('focus', events);
        window.addEventListener(STAFF_INTENTS_CHANGED, reconcile);
        return () => {
            window.removeEventListener('focus', events);
            window.removeEventListener(STAFF_INTENTS_CHANGED, reconcile);
            mounted.current = false;
            lifecycle.current++;
        };
    }, [reloadHistory, storeCode]);
    useEffect(() => {
        lifecycle.current++;
    }, [open]);
    useEffect(() => { onBusyChange?.(busy); }, [busy, onBusyChange]);
    useEffect(() => {
        setSelected(null);
        inspected.current++;
        autoSelected.current = null;
        setFenceDraft(null);
        setRows([]);
        setNotices([]);
        setCursor(null);
        if (!open) return;
        void load();
        const timer = setInterval(() => { if (!running.current) void load(); }, 10000);
        return () => { epoch.current++; clearInterval(timer); };
    }, [open, load]);
    const unresolved = history.filter(x => ['SEND_STARTED', 'UNKNOWN'].includes(x.phase));
    const work = summary ? summary.pendingCount + summary.noticeUnsentCount + summary.noticeAttentionCount : 0;
    const hasUnresolved = hasDeviceRecovery || unresolved.length > 0;
    const configured = summary?.configured === true;
    // Older servers omit the enablement flag. Missing or stale data cannot open idle operations.
    const enabled = !stale && summary !== null && 'tabletOrderingEnabled' in summary && summary.tabletOrderingEnabled === true;
    const pendingRevision = !stale && summary?.oldestReceivedAt && summary.pendingCount > 0 ? summary.revision : null;
    useEffect(() => { onActivity?.({ count: work, hasUnresolved, configured, enabled, pendingRevision }); },
        [work, hasUnresolved, configured, enabled, pendingRevision, onActivity]);
    async function run(fn: () => Promise<void>) { if (running.current)
        return; running.current = true; setBusy(true); setError(''); try {
        await withStaffLock(storeCode, fn);
    }
    catch (e) {
        if (active.current === storeCode)
            setError((e as Error).message);
    }
    finally {
        running.current = false;
        setBusy(false);
        await reloadHistory().catch(e => setError(e.message));
        refresh();
        if (openRef.current) void load();
    } }
    const inspect = useCallback(async (row: Row, automatic = false) => {
        const generation = lifecycle.current, requestedView = view, requestId = ++inspected.current;
        const r = await staffRequest<Row>(storeCode, `submissions/${row.id}`);
        if (storeCode !== active.current || generation !== lifecycle.current || !openRef.current || requestedView !== viewRef.current || requestId !== inspected.current || running.current) return;
        if (r.outcome !== 'OK') throw Error('订单详情读取失败');
        if (automatic) {
            autoSelected.current = row.id;
            if (r.data.state !== 'PENDING') return;
        }
        setSelected(r.data);
        setReason('');
        setRejectOpen(false);
        setError('');
        setAckFor(null);
        setGuestCount('2');
    }, [storeCode, view]);
    useEffect(() => {
        const first = rows[0];
        if (!open || !autoSelect || !enabled || view !== 'pending' || !first || selected || busy || first.id === autoSelected.current) return;
        void inspect(first, true).catch(e => setError(e.message));
    }, [open, autoSelect, enabled, view, rows, selected, busy, inspect]);
    const selectedId = selected?.id;
    useEffect(() => {
        if (!selectedId || !open) return;
        const card = cardRef.current;
        const previous = document.activeElement;
        card?.focus();
        return () => {
            if (previous instanceof HTMLElement && previous.isConnected &&
                (document.activeElement === document.body || card?.contains(document.activeElement))) {
                previous.focus();
            }
        };
    }, [selectedId, open]);
    useEffect(() => {
        const card = cardRef.current;
        if (busy && card && !card.contains(document.activeElement)) card.focus();
    }, [busy]);
    const table = selected && tables.find(t => t.id === selected.tableId);
    const currentMeal = table?.meal;
    const autoOpen = !!(selected && table && selected.observedMealId === null && !currentMeal);
    const currentMealId = currentMeal?.state === 'OPEN' ? currentMeal.mealId : '';
    const requiresReview = !!selected && (
        !!selected.ownershipAckRequired && !autoOpen ||
        !!selected.deviceStatus && selected.deviceStatus !== 'ACTIVE' ||
        !!selected.overdueAt && Date.parse(selected.overdueAt) <= Date.parse(summary?.serverNow ?? '')
    );
    const targetKey = selected ? JSON.stringify([selected.id, autoOpen ? 'vacant' : currentMealId]) : null;
    const ack = targetKey !== null && ackFor === targetKey;
    const targetAllowed = !!selected && !!table && (
        autoOpen ? /^\d{1,3}$/.test(guestCount) && Number(guestCount) > 0
            : !!currentMealId && (!selected.observedMealId || selected.observedMealId === currentMealId)
    );
    const selectedUnresolved = unresolved.some(intent => intent.target === selectedId);
    function dismissCard() {
        if (busy) return;
        inspected.current++;
        setSelected(null);
        if (autoSelect) notice?.close();
    }
    function handleCardKey(event: KeyboardEvent<HTMLDivElement>) {
        if (event.key === 'Escape') {
            event.stopPropagation();
            dismissCard();
        }
        if (event.key !== 'Tab') return;
        event.stopPropagation();
        const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)'));
        const first = focusable[0], last = focusable.at(-1), active = document.activeElement;
        if (!first || !last || active === event.currentTarget || (event.shiftKey ? active === first : active === last)) {
            event.preventDefault();
            (event.shiftKey ? last : first)?.focus();
        }
    }
    function effectGuard(actor: string, generation = lifecycle.current, identity = JSON.stringify(posDeviceHeaders(storeCode))) {
        const current = () => mounted.current && openRef.current && generation === lifecycle.current && active.current === storeCode && identity === JSON.stringify(posDeviceHeaders(storeCode));
        return async () => { if (!current()) return false; try { const r = await staffRequest<TabletSummary>(storeCode, 'submissions?view=summary'); return current() && r.outcome === 'OK' && r.data.operatorContext === actor; } catch { return false; } };
    }
    async function accept() {
        if (!selected || !summary || !targetAllowed || (requiresReview && !ack)) return;
        const row = selected, generation = lifecycle.current, identity = JSON.stringify(posDeviceHeaders(storeCode));
        await run(async () => {
        const target = autoOpen ? { autoOpen: { tableId: row.tableId, guestCount: Number(guestCount) } } : { mealId: currentMealId };
        const intent = newIntent(storeCode, row.id, `submissions/${row.id}/accept`, 'ACCEPT', {
            attemptId: crypto.randomUUID(), payloadHash: row.payloadHash, ...target,
            unopenedAtSubmitAcknowledged: ack, overdueAcknowledged: ack, revokedDeviceAcknowledged: ack,
        });
        const result = await sendIntent(intent, summary.csrfToken);
        if (result.intent.phase === 'DONE' && result.response.outcome === 'ACCEPTED') {
        const batch = result.response.data.batch as BatchResult | undefined;
        if (!batch || batch.meal.table.id !== row.tableId || (!autoOpen && batch.meal.mealId !== currentMealId))
            throw Error('接单回执关联异常；保持核对');
        const verified = await staffRequest<TabletSummary>(storeCode, 'submissions?view=summary');
        if (verified.outcome !== 'OK' || verified.data.operatorContext !== summary.operatorContext || result.response.data.operatorContext !== summary.operatorContext)
            return;
        if (!mounted.current || !openRef.current || generation !== lifecycle.current || active.current !== storeCode || identity !== JSON.stringify(posDeviceHeaders(storeCode)))
            return;
        setSelected(null);
        if (!batch.replayed) {
            if (effectGuardProtocol !== 1) { setError('接单已保存。厨房通知尚未发送，请核对本桌账单。'); return; }
            onAccepted(batch, effectGuard(summary.operatorContext, generation, identity));
        }
    }
    else if (result.intent.phase === 'NOT_COMMITTED')
        setError(`本次接单已回滚：${String(result.response.data.code)}。请重新核对整单。`);
    else
        throw Error('接单结果未知；禁止再次接单。请查询或执行负向收口。'); }); }
    async function reject() { if (!selected || !summary || !reason.trim())
        return; const row = selected; await run(async () => { const i = newIntent(storeCode, row.id, `submissions/${row.id}/reject`, 'REJECT', { reason: reason.trim() }); const r = await sendIntent(i, summary.csrfToken); if (r.intent.phase === 'DONE')
        setSelected(null);
    else
        throw Error('退回结果未知；只可查询'); }); }
    async function query(i: StaffIntent) {
        await run(async () => {
            if (i.kind === 'ACCEPTANCE_FENCE') {
                const r = await staffRequest<Record<string, unknown>>(storeCode, `${i.path}?resolutionKey=${i.body.resolutionKey}`);
                if (r.outcome === 'RECEIPT' && r.data.resolutionKey === i.body.resolutionKey && r.data.submissionId === i.target)
                    await persistIntent({ ...i, phase: 'DONE', result: r });
                else
                    throw Error('尚无收口回执；可由员工手动重发原收口键与原内容。');
            }
            else {
                const r = await staffRequest<Row>(storeCode, `submissions/${i.target}`);
                if (r.outcome !== 'OK')
                    throw Error('无法核对，保持 UNKNOWN');
                const x = r.data;
                if (x.id !== i.target || (i.kind === 'ACCEPT' && x.payloadHash !== i.body.payloadHash))
                    throw Error('内容不一致，保持锁定');
                const autoTarget = i.body.autoOpen as { tableId?: string } | undefined;
                if (autoTarget && (x.tableId !== autoTarget.tableId || (x.state === 'ACCEPTED' && (!x.mealId || !x.batchId))))
                    throw Error('接单回执与原桌台不一致，保持锁定');
                if (x.state === 'ACCEPTED' || x.state === 'REJECTED') {
                    await persistIntent({ ...i, phase: 'DONE', result: r });
                    setError(x.state === 'ACCEPTED'
                        ? '服务器记录显示原请求已接单。恢复查询不会自动打印；厨房状态请人工核对。'
                        : '服务器记录显示原请求已退回。恢复查询不会再次提交。');
                }
                else
                    throw Error('仍待确认，不能据此推定原操作失败。');
            }
        });
    }
    async function fence(i: StaffIntent, reason: string) {
        if (!summary || !reason.trim() || !openRef.current) return;
        setFenceDraft(null);
        await run(async () => { const f = newIntent(storeCode, i.target, `submissions/${i.target}/resolve`, 'ACCEPTANCE_FENCE', { action: 'FENCE_UNCONFIRMED_ACCEPT', resolutionKey: crypto.randomUUID(), reason: reason.trim() }); await persistIntent(f); const r = await staffRequest<Record<string, unknown>>(storeCode, f.path, summary.csrfToken, f.body).catch(() => null); await persistIntent({ ...f, phase: r?.outcome === 'RESOLUTION' ? 'DONE' : 'UNKNOWN', result: r ?? undefined }); if (r?.outcome === 'RESOLUTION' && r.data.resolutionKey === f.body.resolutionKey && r.data.submissionId === i.target) {
        await persistIntent({ ...i, phase: 'DONE', result: r });
        setSelected(null);
    }
    else
        throw Error('收口结果未知；请查原回执，必要时手动重发同一收口。'); }); }
    async function replayFence(i: StaffIntent) { if (!summary || !window.confirm('仅重发同一负向收口；不提交菜品、不接单、不打印。继续？'))
        return; await run(async () => { const r = await sendIntent(i, summary.csrfToken, true); if (r.intent.phase !== 'DONE')
        throw Error('仍未知；请查询原回执'); }); }
    const buttons = { minHeight: 44, padding: '8px 12px' };
    return <section aria-label="平板待确认" style={{ background: '#fff', color: '#0f172a', border: '1px solid #cbd5e1', borderRadius: 12, padding: 16, marginBottom: 16 }}><div inert={open && !!selected}><h2>平板待确认 / Tablet requests</h2><p role="status">待确认 {summary?.pendingCount ?? '—'} · 超时 {summary?.overdueCount ?? '—'} · 厨房未发送 {summary?.noticeUnsentCount ?? '—'} / 需核对 {summary?.noticeAttentionCount ?? '—'}{stale ? ' · 提醒连接中断，请人工刷新核对' : ''}</p><nav>{[['pending', '待确认'], ['overdue', '超时仍待处理'], ['processed', '已处理'], ['accepted-notice', '厨房恢复']].map(([v, n]) => <button style={buttons} key={v} aria-pressed={view === v} disabled={busy} onClick={() => setView(v)}>{n}</button>)}<button style={buttons} onClick={() => { refresh(); void load(); }}>刷新</button><button type="button" style={buttons} disabled={sound} onClick={() => void enableSound().catch(() => {})}>{sound ? '提示音已启用' : '启用提示音'}</button></nav>{error ? <p role="alert">{error}</p> : null}
 {unresolved.map(i => <div key={i.id} style={{ padding: 12, background: '#fff7ed', margin: '10px 0' }}><b>结果待核定 · {i.kind}</b><p>请求 {i.target} · {i.createdAt}</p><button style={buttons} disabled={busy} onClick={() => void query(i)}>查询服务器</button>{i.kind === 'ACCEPTANCE_FENCE' ? <button style={buttons} disabled={busy} onClick={() => void replayFence(i)}>手动重发原负向收口</button> : <button style={buttons} disabled={busy || unresolved.some(f => f.kind === 'ACCEPTANCE_FENCE' && f.target === i.target)} onClick={() => setFenceDraft({ intent: i, reason: '' })}>员工核对并负向收口</button>}</div>)}
 {fenceDraft && <form onSubmit={event => { event.preventDefault(); void fence(fenceDraft.intent, fenceDraft.reason); }}>
    <p>请先核对请求 {fenceDraft.intent.target} 与整桌账单。若尚未接单，此操作将整单退回。</p>
    <label>负向收口原因 <input required maxLength={200} value={fenceDraft.reason} disabled={busy} onChange={event => {
        const reason = event.target.value;
        setFenceDraft(draft => draft ? { ...draft, reason } : null);
    }} /></label>
    <button type="submit" style={buttons} disabled={busy || !fenceDraft.reason.trim()}>确认负向收口</button>
    <button type="button" style={buttons} onClick={() => setFenceDraft(null)}>取消</button>
 </form>}
 {view === 'accepted-notice' ? notices.map(n => <div key={n.batchId}><p>{n.tableName} · {n.billNo} · {n.kind === 'UNSENT' ? '厨房未发送' : '厨房状态需人工核对'}{n.needsRenotify ? ' · 使用原堂食补打流程' : ''}</p><button style={buttons} onClick={() => onOpenMeal(n.mealId)}>打开账单</button>{n.kind === 'UNSENT' && !n.needsRenotify ? <button style={buttons} disabled={effectGuardProtocol !== 1 || !summary || stale} onClick={() => { if(summary && effectGuardProtocol === 1)onNotice(n.mealId, n.batchId, effectGuard(summary.operatorContext)); }}>领取并发送厨房通知</button> : null}</div>) : rows.map(r => <button style={{ ...buttons, display: 'block', width: '100%', textAlign: 'left', marginTop: 8 }} key={r.id} onClick={() => void inspect(r).catch(e => setError(e.message))}>{r.tableName} · {r.quote?.total ?? '—'} USD · {r.state === 'PENDING' ? '待接单' : r.state === 'ACCEPTED' ? '已接单' : '已退回'} · {new Date(r.receivedAt).toLocaleString()}</button>)}{cursor ? <button style={buttons} onClick={() => void load(true, cursor)}>更多</button> : null}
 </div>{open && selected && <div className={styles.overlay}>
    <div ref={cardRef} className={styles.card} role="dialog" aria-modal="true" aria-label="核对平板请求"
        tabIndex={-1} onKeyDown={handleCardKey}>
        <header className={styles.header}>
            <h3>{selected.tableName} <span>· {selected.deviceName ?? '点餐平板'}</span></h3>
            <p>提交于 {new Date(selected.receivedAt).toLocaleString()}</p>
        </header>
        <div className={styles.body}>
            {selected.quote && <ul className={styles.items}>{selected.quote.lines.map((line, i) => <li key={i}>
                <div><strong>{line.displayName}</strong>{line.spec && <small>{line.spec}</small>}</div>
                <span>× {line.quantity}</span>
                <span>${line.lineAmount}</span>
            </li>)}</ul>}
            <div className={styles.total}><span>订单合计</span><strong>{selected.quote ? `$${selected.quote.total}` : '—'}</strong></div>
            {selected.state === 'PENDING' ? <>
                {autoOpen && <label className={styles.guests}>开台人数 <input type="number" min={1} max={999}
                    inputMode="numeric" value={guestCount} disabled={busy} onChange={event => setGuestCount(event.target.value)} /></label>}
                {!targetAllowed && <p className={styles.warning} role="status">{currentMeal?.state === 'PAID'
                    ? '已付款待清台。原订单已保留，请核对。' : '桌台或餐次有变化，请核对原订单。'}</p>}
                {requiresReview && targetAllowed && <label className={styles.warning}>
                    <input type="checkbox" checked={ack} disabled={busy} onChange={event => setAckFor(event.target.checked ? targetKey : null)} />
                    已核对{currentMeal?.billNo ? `账单 ${currentMeal.billNo}` : '当前桌台'}、顾客及设备来源
                </label>}
                {rejectOpen && <label className={styles.reason}>退回原因
                    <input value={reason} maxLength={200} disabled={busy} autoFocus onChange={event => setReason(event.target.value)} />
                </label>}
            </> : selected.reason && <p>{selected.reason}</p>}
            {error && <p className={styles.warning} role="alert">{error}</p>}
        </div>
        <footer className={styles.actions}>
            {selected.state === 'PENDING' && (rejectOpen ? <>
                <button type="button" disabled={busy} onClick={() => { cardRef.current?.focus(); setRejectOpen(false); setReason(''); }}>返回</button>
                <button type="button" className={styles.danger} disabled={busy || !reason.trim() || selectedUnresolved} onClick={() => void reject()}>整单退回</button>
            </> : <>
                <button type="button" disabled={busy} onClick={dismissCard}>稍后处理</button>
                <button type="button" disabled={busy || selectedUnresolved} onClick={() => setRejectOpen(true)}>退回</button>
                <button type="button" className={styles.primary}
                    disabled={busy || !targetAllowed || (requiresReview && !ack) || selectedUnresolved}
                    onClick={() => void accept()}>确认整单接单</button>
            </>)}
            {selected.state !== 'PENDING' && <>
                <button type="button" disabled={busy} onClick={dismissCard}>关闭</button>
                {selected.mealId && <button type="button" className={styles.primary} onClick={() => onOpenMeal(selected.mealId!)}>打开原账单</button>}
            </>}
        </footer>
    </div>
 </div>}</section>;
}
