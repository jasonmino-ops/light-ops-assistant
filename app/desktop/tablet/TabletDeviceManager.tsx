'use client';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import { deviceStyles } from '@/app/home/computer-client/deviceStyles';
import QRCode from 'react-qr-code';
import type { DiningTableView } from '@/lib/dine-in/commands';
import { canonical, isHandoffCode } from '@/lib/tablet/contracts';
import { intents, newIntent, persistIntent, sendIntent, staffRequest, withStaffLock, sessionFenceReceipt, type StaffEnvelope, type StaffIntent } from './staff-ledger';
type RecoverySession = { sessionId: string; seq: string; action: string; barrierAt: string };
type Device = {
    recoverableSessions?: RecoverySession[];
    id: string;
    name: string;
    status: string;
    currentSessionId: string;
    sessionSeq: string;
    sessionState: string;
    preboundTableId: string | null;
    bindingVersion: string;
    claimFingerprint: string | null;
    version: string;
    pendingCount: string;
    credentialExpiresAt: string | null;
};
type Policy = {
    entryEnabled: boolean;
    acceptanceEnabled: boolean;
    hasCode: boolean;
    codeVersion: number;
    handoffMode?: 'DEFAULT' | 'CUSTOM' | 'DISABLED';
    version: string;
};
type DeviceList = { devices: Device[]; role: string; operatorSource: string; csrfToken: string };
type SessionTarget = Pick<RecoverySession, 'sessionId' | 'seq'>;
type Form =
    | { kind: 'create' }
    | { kind: 'rename' | 'approve'; device: Device }
    | { kind: 'resolve'; device: Device; session: SessionTarget };

const managementStyles = {
    stack: { display: 'grid', gap: 14, minWidth: 0 },
    header: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10 },
    headerActions: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
    title: { margin: 0, fontSize: 18, lineHeight: 1.35, fontWeight: 900 },
    group: { display: 'grid', gap: 8 },
    groupTitle: { margin: 0, fontSize: 14, fontWeight: 800, color: 'var(--muted, #475569)' },
    cardList: { display: 'grid', gap: 8 },
    cardTitle: { display: 'flex', alignItems: 'center', flexWrap: 'wrap', columnGap: 8, rowGap: 4, margin: 0, fontSize: 16, overflowWrap: 'anywhere' },
    cardBody: { margin: '6px 0 0', fontSize: 14, lineHeight: 1.45, color: 'var(--muted, #475569)', overflowWrap: 'anywhere' },
    statusWaiting: { ...deviceStyles.statusActive, background: '#fef3c7', color: '#854d0e' },
    actions: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 },
    primary: { ...deviceStyles.copyPinBtn, minHeight: 44, padding: '8px 16px', fontSize: 14 },
    secondary: { ...deviceStyles.regeneratePinBtn, minHeight: 44, padding: '8px 12px', fontSize: 14 },
    empty: { margin: 0, padding: '8px 0', fontSize: 13, color: 'var(--muted, #475569)' },
    disclosure: { border: '1px solid #e2e8f0', borderRadius: 12, minWidth: 0 },
    summary: { padding: '12px', lineHeight: '20px', fontSize: 14, cursor: 'pointer', fontWeight: 700 },
    detailBody: { padding: '0 12px 12px', overflowWrap: 'anywhere' },
    review: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, margin: 0, padding: '8px 10px', borderRadius: 12, background: '#fffbeb', color: '#854d0e', fontSize: 14 },
    form: { display: 'grid', gap: 8, minWidth: 0, padding: 12, border: '1px solid #cbd5e1', borderRadius: 12, overflowWrap: 'anywhere' },
    input: { display: 'block', boxSizing: 'border-box', width: '100%', marginTop: 4, minHeight: 44, padding: '8px 10px', border: '1px solid #94a3b8', borderRadius: 8, fontSize: 16 },
} satisfies Record<string, CSSProperties>;

const unresolvedIntent = (intent: StaffIntent) => intent.phase === 'SEND_STARTED' || intent.phase === 'UNKNOWN';

async function matchesDeviceReceipt(intent: StaffIntent, response: StaffEnvelope<Record<string, unknown> | null>) {
    const receipt = response.data;
    if (response.outcome !== 'RECEIPT' || !receipt || receipt.kind !== 'DEVICE_ACTION' ||
        receipt.targetId !== intent.target || receipt.deviceId !== intent.target ||
        receipt.actionKey !== intent.body.actionKey || receipt.action !== intent.body.action) return false;
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical(intent.body)));
    const digest = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
    return receipt.resolutionRequestHash === digest;
}

export default function TabletDeviceManager({ storeCode, tables = [], surface, allowPrebind = false }: {
    storeCode: string;
    tables?: DiningTableView[];
    surface: 'management' | 'operations';
    allowPrebind?: boolean;
}) {
    const management = surface === 'management';
    const transport = management ? 'account' : 'operator';
    const request = useCallback(<T,>(scope: string, path: string, token?: string, body?: unknown, method?: string) =>
        staffRequest<T>(scope, path, token, body, method, undefined, transport), [transport]);
    const [form, setForm] = useState<Form | null>(null);
    const [value, setValue] = useState('');
    const [createUnconfirmed, setCreateUnconfirmed] = useState(false);
    const [createRefreshed, setCreateRefreshed] = useState(false);
    const [devices, setDevices] = useState<Device[]>([]), [role, setRole] = useState('STAFF'), [csrf, setCsrf] = useState(''), [policy, setPolicy] = useState<Policy | null>(null), [history, setHistory] = useState<StaffIntent[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [pair, setPair] = useState<{
        deviceId: string;
        handle: string;
        code: string;
    } | null>(null), [code, setCode] = useState(''), [entry, setEntry] = useState(false), [acceptance, setAcceptance] = useState(false), [sessions, setSessions] = useState<Record<string,string>>({});
    const [pairCopy, setPairCopy] = useState<{ handle: string; copied: boolean } | null>(null);
    const advanced = useRef<HTMLDetailsElement>(null);
    const lifecycle = useRef(0), active = useRef(storeCode), running = useRef(false);
    const deviceRead = useRef(0);
    const deviceRows = useRef<Device[]>([]);
    const recovering = useRef<number | null>(null);
    const [pairReceiptRecovered, setPairReceiptRecovered] = useState(false);
    active.current = storeCode;
    const showDevices = useCallback((devices: Device[]) => {
        deviceRows.current = devices;
        setDevices(devices);
        setSessions(old => Object.fromEntries(Object.entries(old).filter(([id, key]) => {
            const device = devices.find(row => row.id === id);
            return device && [{ sessionId: device.currentSessionId, seq: device.sessionSeq }, ...(device.recoverableSessions ?? [])]
                .some(session => `${session.sessionId}:${session.seq}` === key);
        })));
    }, []);
    const recoverActions = useCallback(async (scope: string, generation: number, history: StaffIntent[]) => {
        const pending = history.filter(i => i.kind === 'DEVICE_ACTION' && unresolvedIntent(i)).slice(-6);
        const current = () => scope === active.current && generation === lifecycle.current;
        if (!current() || !pending.length || recovering.current === generation) return;
        recovering.current = generation;
        try {
            // Only read existing receipts, using the owner's authenticated management transport.
            const verified = await Promise.all(pending.map(async intent => {
                try {
                    const receipt = await staffRequest<Record<string, unknown> | null>(
                        scope, `devices/${intent.target}/actions?receiptKey=${encodeURIComponent(String(intent.body.actionKey))}`,
                        undefined, undefined, undefined, AbortSignal.timeout(5000), 'account');
                    return await matchesDeviceReceipt(intent, receipt) ? { intent, receipt } : null;
                } catch {
                    return null;
                }
            }));
            if (!current() || !verified.some(Boolean)) return;
            // A snapshot from before the receipt was committed can still offer a stale action.
            const read = ++deviceRead.current;
            const refreshed = await staffRequest<DeviceList>(
                scope, 'devices', undefined, undefined, undefined, AbortSignal.timeout(5000), 'account');
            if (!current() || read !== deviceRead.current || refreshed.outcome !== 'OK' ||
                refreshed.data.role !== 'OWNER' || refreshed.data.operatorSource !== 'ACCOUNT') return;
            showDevices(refreshed.data.devices);
            await withStaffLock(scope, async () => {
                const latest = await intents(scope);
                if (!current()) return;
                for (const match of verified) {
                    if (!match) continue;
                    const old = latest.find(i => i.id === match.intent.id);
                    if (!old || !unresolvedIntent(old) || old.target !== match.intent.target ||
                        old.path !== match.intent.path || canonical(old.body) !== canonical(match.intent.body)) continue;
                    if (!current()) return;
                    await persistIntent({ ...old, phase: 'DONE', result: match.receipt });
                    if (current() && old.body.action === 'ROTATE_PAIRING') {
                        setPair(previous => previous?.deviceId === old.target ? null : previous);
                        setPairReceiptRecovered(true);
                    }
                }
            });
            const latest = await intents(scope);
            if (current()) setHistory(latest.filter(i => i.kind === 'DEVICE_ACTION' || i.kind === 'SESSION_FENCE'));
        } catch {
            // A busy tab or unreadable ledger leaves the original records available for manual review.
        } finally {
            if (recovering.current === generation) recovering.current = null;
        }
    }, [showDevices]);
    const load = useCallback(async () => { const scope = storeCode, generation = lifecycle.current, read = ++deviceRead.current, r = await request<DeviceList>(scope, 'devices'); if (scope !== active.current || generation !== lifecycle.current || read !== deviceRead.current)
        return; if (r.outcome !== 'OK' || (management && (r.data.role !== 'OWNER' || r.data.operatorSource !== 'ACCOUNT'))) {
        setRole('STAFF');
        setCsrf('');
        setPolicy(null);
        showDevices([]);
        setHistory([]);
        setPair(null);
        setForm(null);
        setValue('');
        throw Error('无法读取设备。请核对当前门店及账户权限。');
    } showDevices(r.data.devices); setRole(r.data.role); setCsrf(r.data.csrfToken); const h = await intents(scope); if (scope !== active.current || generation !== lifecycle.current)
        return; setHistory(h.filter(i => ['DEVICE_ACTION', 'SESSION_FENCE'].includes(i.kind))); if (management) {
        void recoverActions(scope, generation, h);
        const p = await request<Policy>(scope, 'policy');
        if (scope !== active.current || generation !== lifecycle.current)
            return;
        if (p.outcome === 'OK') {
            setPolicy(p.data);
            setEntry(p.data.entryEnabled);
            setAcceptance(p.data.acceptanceEnabled);
        } else {
            setPolicy(null);
        }
    } }, [management, recoverActions, request, showDevices, storeCode]);
    useEffect(() => { lifecycle.current++; active.current = storeCode; setBusy(false); setForm(null); setValue(''); setError(''); setCreateUnconfirmed(false); setCreateRefreshed(false); showDevices([]); setPolicy(null); setRole('STAFF'); setPair(null); setPairReceiptRecovered(false); setCode(''); setHistory([]); setSessions({}); if (advanced.current) advanced.current.open = false; void load().catch(e => setError(e.message)); return () => { lifecycle.current++; if (active.current === storeCode)
        active.current = ''; }; }, [load, showDevices]);
    async function run(fn: () => Promise<void>) { if (running.current || !csrf)
        return; const generation = lifecycle.current; running.current = true; setBusy(true); setError(''); try {
        await withStaffLock(storeCode, async () => {
            if (active.current !== storeCode || generation !== lifecycle.current) return;
            await fn();
        });
    }
    catch (e) {
        if (active.current === storeCode && generation === lifecycle.current)
            setError((e as Error).message);
    }
    finally {
        if (generation === lifecycle.current && active.current === storeCode) {
            await load().catch(e => { if (generation === lifecycle.current) setError(e.message); });
            if (generation === lifecycle.current) setBusy(false);
        }
        running.current = false;
    } }
    async function action(d: Device, a: string, extra: Record<string, unknown> = {}) {
        const generation = lifecycle.current;
        await run(async () => {
            const current = deviceRows.current.find(device => device.id === d.id);
            if (!current || current.version !== d.version) throw Error('设备状态已变化，请核对列表再操作。');
            if (a === 'ROTATE_PAIRING') {
                setPair(previous => previous?.deviceId === d.id ? null : previous);
                setPairReceiptRecovered(false);
            }
            const i = newIntent(storeCode, d.id, `devices/${d.id}/actions`, 'DEVICE_ACTION', {
                actionKey: crypto.randomUUID(), action: a, expectedVersion: d.version, ...extra,
            });
            // sendIntent saves ambiguous results in the ledger. The management todo uses that record.
            const r = await sendIntent(i, csrf, false, transport).catch(async error => {
                if (management && (await intents(storeCode)).some(old => old.id === i.id && unresolvedIntent(old))) return;
                throw error;
            });
            if (!r) return;
            if (r.intent.phase !== 'DONE') {
                if (!management) throw Error('设备操作结果未知，请查询原回执');
                return;
            }
            if (generation === lifecycle.current && active.current === storeCode &&
                typeof r.response.data.handle === 'string' && typeof r.response.data.code === 'string') {
                setPairReceiptRecovered(false);
                setPair({ deviceId: d.id, handle: r.response.data.handle, code: r.response.data.code });
            }
        });
    }
    async function reconcileActions(target: string, fence: Record<string, unknown>) {
        if (typeof fence.deviceVersionAfter !== 'string')
            return;
        for (const old of (await intents(storeCode)).filter(i => i.target === target && i.kind === 'DEVICE_ACTION' && ['SEND_STARTED', 'UNKNOWN'].includes(i.phase))) {
            if (typeof old.body.expectedVersion !== 'string' || old.body.expectedVersion >= fence.deviceVersionAfter)
                continue;
            const r = await request<Record<string, unknown>>(storeCode, `${old.path}?receiptKey=${old.body.actionKey}`);
            if (r.outcome === 'MISSING' || await matchesDeviceReceipt(old, r))
                await persistIntent({ ...old, phase: 'DONE', result: { fence, original: r, disposition: r.outcome === 'MISSING' ? 'NOT_APPLIED_FENCED' : 'ORIGINAL_RECEIPT' } });
        }
    }
    function openForm(next: Form, initialValue = '') {
        setError('');
        setValue(initialValue);
        setForm(next);
    }
    function closeForm() {
        setForm(null);
        setValue('');
    }
    function prepareResolution(device: Device) {
        const selected = sessions[device.id] ?? `${device.currentSessionId}:${device.sessionSeq}`;
        const session = [{ sessionId: device.currentSessionId, seq: device.sessionSeq }, ...(device.recoverableSessions ?? [])]
            .find(v => `${v.sessionId}:${v.seq}` === selected);
        if (!session) {
            setError('会话列表已变化，请刷新后核对');
            return;
        }
        openForm({ kind: 'resolve', device, session });
    }
    async function submitForm(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const input = value.trim();
        if (!form || !input || running.current || !csrf) return;
        const draft = form;
        closeForm();
        if (draft.kind === 'rename' || draft.kind === 'approve') {
            await action(draft.device, draft.kind === 'rename' ? 'RENAME' : 'APPROVE',
                draft.kind === 'rename' ? { name: input } : { fingerprint: input });
            return;
        }
        if (draft.kind === 'resolve') {
            await run(async () => {
                const { device, session } = draft;
                const i = newIntent(storeCode, device.id, `devices/${device.id}/resolve-session`, 'SESSION_FENCE', {
                    oldSessionId: session.sessionId, seq: session.seq, resolutionKey: crypto.randomUUID(), reason: input, checked: true,
                });
                const r = await sendIntent(i, csrf, false, transport);
                if (r.intent.phase !== 'DONE') throw Error('核定结果未知；可查询或手动重发原负向收口');
                if (advanced.current) advanced.current.open = true;
                await reconcileActions(device.id, r.response.data);
            });
            return;
        }
        if (!management || role !== 'OWNER' || createUnconfirmed) return;
        const generation = lifecycle.current;
        const current = () => generation === lifecycle.current && active.current === storeCode;
        setPair(null);
        await run(async () => {
            try {
                const r = await request<{ deviceId: string; handle: string; code: string }>(storeCode, 'devices', csrf, { name: input });
                if (r.outcome !== 'DEVICE_CREATED' || typeof r.data.deviceId !== 'string' ||
                    typeof r.data.handle !== 'string' || !/^[A-Z2-7]{26}$/.test(r.data.code))
                    throw Error();
                if (current()) {
                    setPairReceiptRecovered(false);
                    setPair(r.data);
                }
            } catch {
                if (current()) {
                    setCreateUnconfirmed(true);
                    setCreateRefreshed(false);
                }
                throw Error('创建设备结果未确认。请刷新并核对设备列表，再决定是否重新添加。');
            }
        });
    }
    async function query(i: StaffIntent) { await run(async () => { const q = i.kind === 'SESSION_FENCE' ? `resolutionKey=${i.body.resolutionKey}&oldSessionId=${i.body.oldSessionId}` : `receiptKey=${i.body.actionKey}`, r = await request<Record<string, unknown>>(storeCode, `${i.path}?${q}`); if (r.outcome !== 'RECEIPT')
        throw Error('尚无回执，继续保留锁定'); if (i.kind === 'SESSION_FENCE' ? !r.data || r.data.oldSessionId !== i.body.oldSessionId || r.data.resolutionKey !== i.body.resolutionKey : !await matchesDeviceReceipt(i, r))
        throw Error('回执不匹配'); await persistIntent({ ...i, phase: 'DONE', result: r }); if (i.kind === 'SESSION_FENCE') {
        if (advanced.current) advanced.current.open = true;
        await reconcileActions(i.target, r.data);
    } else if (i.body.action === 'ROTATE_PAIRING' && active.current === storeCode) {
        setPair(previous => previous?.deviceId === i.target ? null : previous);
        setPairReceiptRecovered(true);
    } }); }
    async function replay(i: StaffIntent) { if (!window.confirm('仅以同一键及原内容重发负向会话核定，不下单、不接单、不打印。继续？'))
        return; await run(async () => { const r = await sendIntent(i, csrf, true, transport); if (r.intent.phase !== 'DONE')
        throw Error('仍未知，请继续查询'); if (advanced.current) advanced.current.open = true; await reconcileActions(i.target, r.response.data); }); }
    const pairLink = pair && typeof window !== 'undefined'
        ? `${process.env.NODE_ENV === 'production' ? 'https://elifekh.com' : window.location.origin}/tablet#${new URLSearchParams({ handle: pair.handle, code: pair.code })}`
        : '';
    async function copyPairLink(link: string, handle: string) {
        const generation = lifecycle.current;
        let copied = false;
        try {
            await navigator.clipboard.writeText(link);
            copied = true;
        } catch {
            // The owner can still select and copy the existing invitation manually.
        }
        if (generation === lifecycle.current && active.current === storeCode)
            setPairCopy({ handle, copied });
    }
    const b = management ? managementStyles.secondary : { ...deviceStyles.regeneratePinBtn, minHeight: 44, padding: '8px 12px', margin: 4 };
    const owner = management && role === 'OWNER';
    function technical(d: Device) {
        const selected = sessions[d.id] ?? `${d.currentSessionId}:${d.sessionSeq}`;
        return <>
            <p>凭证有效期 {d.credentialExpiresAt ? new Date(d.credentialExpiresAt).toLocaleDateString() : '—'} · {d.sessionState === 'IDLE' ? '等待点餐' : '顾客点餐中'}</p>
            {owner && d.status !== 'REVOKED' && <button style={b} disabled={busy} onClick={() => {
                if (window.confirm('永久撤销此平板，已保存的订单会保留。继续？')) void action(d, 'REVOKE');
            }}>撤销平板</button>}
            <label>选择需要核对的会话 <select aria-label={`${d.name}核定会话`} value={selected} disabled={busy}
                onChange={e => setSessions(old => ({ ...old, [d.id]: e.target.value }))}>
                <option value={`${d.currentSessionId}:${d.sessionSeq}`}>当前会话 #{d.sessionSeq} · {d.currentSessionId.slice(0, 8)}</option>
                {(d.recoverableSessions ?? []).map(v => <option key={`${v.sessionId}:${v.seq}`} value={`${v.sessionId}:${v.seq}`}>
                    {v.action === 'NORMAL_END' ? '已结束会话' : '需要核对的旧会话'} #{v.seq} · {v.sessionId.slice(0, 8)}</option>)}
            </select></label>
            <button style={b} disabled={busy} onClick={() => prepareResolution(d)}>核对并解除异常会话</button>
        </>;
    }
    function card(d: Device) {
        const label = { PAIRING: '待配对', APPROVAL_PENDING: '待审批', ACTIVE: '已绑定', DISABLED: '已停用', REVOKED: '已撤销' }[d.status] ?? '需核对';
        const pending = Number(d.pendingCount);
        const canEnable = d.credentialExpiresAt && Date.parse(d.credentialExpiresAt) > Date.now();
        const waiting = d.status === 'PAIRING' || d.status === 'APPROVAL_PENDING';
        const actions = <>
            {owner && d.status === 'APPROVAL_PENDING' && canEnable && <button style={management ? managementStyles.primary : b} disabled={busy}
                onClick={() => openForm({ kind: 'approve', device: d })}>核对并批准</button>}
            {owner && waiting && <button style={b} disabled={busy}
                onClick={() => void action(d, 'ROTATE_PAIRING')}>重新生成配对邀请</button>}
            {owner && ['ACTIVE', 'DISABLED'].includes(d.status) && <>
                <button style={b} disabled={busy} onClick={() => openForm({ kind: 'rename', device: d }, d.name)}>重命名</button>
                <button style={b} disabled={busy || (d.status === 'DISABLED' && !canEnable)} onClick={() => {
                    if (d.status === 'DISABLED' || window.confirm('停用会结束当前点餐会话，已保存的订单和固定桌台会保留。继续？'))
                        void action(d, d.status === 'ACTIVE' ? 'DISABLE' : 'ENABLE');
                }}>{d.status === 'ACTIVE' ? '停用' : '启用'}</button>
            </>}
        </>;
        return <article key={d.id} style={d.status === 'ACTIVE' || (management && waiting) ? deviceStyles.card : deviceStyles.cardDisabled}>
            <h4 style={management ? managementStyles.cardTitle : undefined}>{d.name}{' '}
                <span style={d.status === 'ACTIVE' ? deviceStyles.statusActive : management && waiting ? managementStyles.statusWaiting : deviceStyles.statusDisabled}>{label}</span></h4>
            {d.status === 'APPROVAL_PENDING' && d.claimFingerprint && <p style={management ? managementStyles.cardBody : undefined}>平板确认信息：{d.claimFingerprint}</p>}
            {pending > 0 && <p role="status" style={management ? managementStyles.cardBody : undefined}>{d.pendingCount} 笔点餐待核对</p>}
            <p style={management ? managementStyles.cardBody : undefined}>{d.preboundTableId ? tables.find(t => t.id === d.preboundTableId)?.name ?? '已固定桌台' : '顾客自行选桌'}</p>
            {management ? <div style={managementStyles.actions}>{actions}</div> : actions}
            {!management && allowPrebind && d.status === 'ACTIVE' && d.sessionState === 'IDLE' && <label>固定桌台 <select
                aria-label={`${d.name}预绑定桌台`} value={d.preboundTableId ?? ''} disabled={busy}
                onChange={e => {
                    const id = e.target.value;
                    if (window.confirm('普通交接后仍保留桌台绑定。确认修改？')) {
                        void action(d, id ? 'PREBIND' : 'UNBIND', { ...(id ? { tableId: id } : {}),
                            expectedSessionId: d.currentSessionId, expectedBindingVersion: d.bindingVersion });
                    }
                }}>
                <option value="">顾客自行选桌</option>
                {tables.filter(t => t.isActive).map(t => <option value={t.id} key={t.id}>{t.name}</option>)}
            </select></label>}
            {d.status !== 'REVOKED' && <details><summary style={management ? managementStyles.summary : undefined}>高级选项</summary>{technical(d)}</details>}
            {d.status === 'REVOKED' && technical(d)}
        </article>;
    }
    const groups = [
        { label: '等待配对或审批', statuses: ['PAIRING', 'APPROVAL_PENDING'] },
        { label: '已绑定平板', statuses: ['ACTIVE'] },
        { label: '已停用平板', statuses: ['DISABLED'] },
    ];
    const outstanding = history.some(i => ['SEND_STARTED', 'UNKNOWN'].includes(i.phase) ||
        (!i.receiptReviewedAt && sessionFenceReceipt(i) !== null)) || devices.some(d => d.recoverableSessions?.length);
    const renderFenceReceipt = (i: StaffIntent) => {
        const receipt = sessionFenceReceipt(i);
        if (!receipt) return null;
        return <section key={i.id} role="status" aria-label="会话核定回执" style={{ border: '1px solid #94a3b8', padding: 12, margin: 8 }}>
        <h3>已核定原会话 #{receipt.oldSeq} · {receipt.oldSessionId.slice(0, 8)}</h3>
        <p>设备 {i.target.slice(0, 8)} · {receipt.outcome}</p>
        <p>不要据此重新下同一份菜。已存请求继续由待确认区或原账单处理；本次核定不取消、不接单、不打印。</p>
        {receipt.savedRequests?.length ? receipt.savedRequests.map(v =>
            <p key={v.id}>{v.key} · {v.state} · {v.tableName} · {v.quote?.total ?? '—'} USD</p>) :
            <p>原会话无已存请求；不要把此结论用于其他会话。</p>}
        <p>若设备已撤销或已重新配对，请核对回执中的旧设备和会话，再由授权员工清除该平板的站点数据。未取得确定回执前禁止清除。此操作保留已保存的请求。</p>
        {i.receiptReviewedAt ? <p>已核对回执</p> :
            <button type="button" style={b} disabled={busy} onClick={() => void run(() =>
                persistIntent({ ...i, receiptReviewedAt: new Date().toISOString() }))}>标记回执已核对</button>}
    </section>;
    };
    const prompt = form?.kind === 'resolve' ? '解除原因' : form?.kind === 'approve' ? '平板上显示的指纹' : '平板名称';
    const refresh = <button type="button" style={b} disabled={busy} onClick={() => void load().then(() => {
        if (createUnconfirmed) setCreateRefreshed(true);
    }).catch(e => setError(e.message))}>刷新设备</button>;
    const deviceForm = <>
        {management && createUnconfirmed && (
            <p><button type="button" style={b} disabled={busy || !createRefreshed} onClick={() => {
                setCreateUnconfirmed(false);
                setCreateRefreshed(false);
                setError('');
            }}>我已核对设备列表</button></p>
        )}
        {form && (
            <form onSubmit={event => void submitForm(event)} style={management ? managementStyles.form : { padding: 12, border: '1px solid #cbd5e1' }}>
                {form.kind === 'resolve' && <p>核定 {form.device.name} 会话 #{form.session.seq} · {form.session.sessionId.slice(0, 8)}。先核对本店全部待确认请求。已保存的请求保留，请勿据此重下同一份菜。</p>}
                {form.kind === 'approve' && <p>确认是面前这台平板，再输入它屏幕上的核对号码。批准后平板会自动进入点餐页面。</p>}
                <label>{prompt} <input style={management ? managementStyles.input : undefined} autoFocus value={value} onChange={event => setValue(event.target.value)}
                    required maxLength={form.kind === 'resolve' ? 200 : 80} autoComplete="off" /></label>
                <div style={management ? managementStyles.actions : { display: 'contents' }}>
                    <button type="submit" style={management ? managementStyles.primary : b} disabled={busy || !value.trim()}>
                        {form.kind === 'create' ? '生成配对码' : form.kind === 'approve' ? '批准平板' : form.kind === 'rename' ? '保存名称' : '确认解除会话'}
                    </button>
                    <button type="button" style={b} onClick={closeForm}>取消</button>
                </div>
            </form>
        )}
    </>;
    const pairingCard = management && role === 'OWNER' && pair && pairLink && <div style={managementStyles.form}>
    <h3>一次性配对 · 10 分钟有效</h3>
    <QRCode value={pairLink} size={180}/>
    <p>在点餐平板扫码，或打开配对链接。核对平板显示的信息后批准。</p>
    <details><summary>旧版手动配对信息</summary><p>配对标识：{pair.handle}</p><p>配对码：{pair.code}</p></details>
    <button type="button" style={b} disabled={busy} onClick={() => void copyPairLink(pairLink, pair.handle)}>复制配对链接</button>
    {pairCopy?.handle === pair.handle && (pairCopy.copied ? <p role="status">已复制配对链接</p> :
        <label>无法自动复制，请手动复制配对链接
            <input style={managementStyles.input} type="text" aria-label="配对链接" value={pairLink} readOnly onFocus={event => event.currentTarget.select()}/>
        </label>)}
    <button type="button" style={b} onClick={() => setPair(null)}>隐藏配对凭证</button>
    </div>;
    const pendingReview = <>
    {devices.filter(d => d.status !== 'REVOKED' && d.recoverableSessions?.length).map(d => <details key={d.id}>
        <summary>{d.name} · 核对异常会话</summary>{technical(d)}
    </details>)}
 {history.filter(unresolvedIntent).map(i => <div key={i.id}>
    <p>{devices.find(device => device.id === i.target)?.name ?? '平板设备'} · {i.kind === 'SESSION_FENCE' ? '交接结果待核对' : '设备操作待核对'}</p>
    <button type="button" style={b} disabled={busy} onClick={() => void query(i)}>查询原回执</button>
    {i.kind === 'SESSION_FENCE' && <button type="button" style={b} disabled={busy} onClick={() => void replay(i)}>手动重发原负向收口</button>}
    <details><summary>技术详情</summary><p>{i.kind} · {i.target}</p><p>请求编号 {String(i.body.actionKey ?? i.body.resolutionKey ?? '')}</p></details>
 </div>)}
    </>;
    function savePolicy(values: { entryEnabled?: boolean; acceptanceEnabled?: boolean; code?: string | null; restoreDefaultHandoff?: true }) {
        if (!policy) return;
        void run(async () => {
            const result = await request(storeCode, 'policy', csrf, { expectedVersion: policy.version, ...values }, 'PATCH');
            if (result.outcome !== 'OK') throw Error('设置结果未确认，请刷新核对。');
            setCode('');
        });
    }
    const handoffMode = policy?.handoffMode ?? (policy?.hasCode ? 'CUSTOM' : policy?.codeVersion === 0 ? 'DEFAULT' : 'DISABLED');
    const confirmDefault = () => window.confirm('恢复默认交接码 000，原自定义码将失效。继续？');
    const settings = management && role === 'OWNER' && policy && <fieldset disabled={busy} style={managementStyles.form}>
        <legend>门店点餐与安全设置</legend>
        <label><input type="checkbox" checked={entry} onChange={event => setEntry(event.target.checked)}/>允许开始点餐</label>
        <label><input type="checkbox" checked={acceptance} onChange={event => setAcceptance(event.target.checked)}/>允许员工接单</label>
        <p>{handoffMode === 'CUSTOM' ? '已设置自定义交接码' : handoffMode === 'DEFAULT' ? '默认交接码 000' : '普通交接已停用'}。仅用于结束当前顾客会话。</p>
        <input style={managementStyles.input} type="password" inputMode="numeric" autoComplete="new-password"
            aria-label="新门店交接码" value={code} minLength={3} maxLength={12} onChange={event => setCode(event.target.value)}/>
        <p>自定义码为 3–12 位数字，留空保留当前设置。</p>
        <button type="button" style={b} disabled={!!code && !isHandoffCode(code)} onClick={() => {
            if (code === '000' && !confirmDefault()) return;
            savePolicy({ entryEnabled: entry, acceptanceEnabled: acceptance,
                ...(code === '000' ? { restoreDefaultHandoff: true } : code ? { code } : {}) });
        }}>保存设置</button>
        {handoffMode !== 'DEFAULT' && <button type="button" style={b} onClick={() => {
            if (confirmDefault()) savePolicy({ restoreDefaultHandoff: true });
        }}>恢复默认交接码 000</button>}
        {handoffMode !== 'DISABLED' && <button type="button" style={b} onClick={() => {
            if (window.confirm('撤销门店交接码后，普通平板交接将暂停。继续？')) savePolicy({ code: null });
        }}>撤销交接码</button>}
    </fieldset>;
    const unreadReceipts = history.filter(i => !i.receiptReviewedAt).map(renderFenceReceipt);
    const reviewedReceipts = history.filter(i => i.receiptReviewedAt).map(renderFenceReceipt);
    const revoked = devices.filter(d => d.status === 'REVOKED');

    if (!management) return <details open style={deviceStyles.pendingSection}>
        <summary>桌台预绑定与异常会话</summary>
        {error && <p role="alert">{error}</p>}
        {outstanding && <p role="status">有异常会话或回执待核对 <button type="button" style={b} onClick={() => { if (advanced.current) advanced.current.open = true; requestAnimationFrame(() => advanced.current?.scrollIntoView({ block: 'nearest' })); }}>查看待核对记录</button></p>}
        {unreadReceipts}
        {refresh}
        {deviceForm}
        {groups.map(group => {
            const items = devices.filter(d => group.statuses.includes(d.status));
            return <section key={group.label}><h3>{group.label}</h3>
                {items.length ? items.map(card) : <p style={deviceStyles.compactEmpty}>暂无{group.label}</p>}
            </section>;
        })}
        <details ref={advanced}>
            <summary>高级管理</summary>
            {revoked.map(card)}
            {pendingReview}
            {reviewedReceipts}
        </details>
    </details>;

    const disabled = devices.filter(d => d.status === 'DISABLED');
    const deviceSections = [
        { label: '已绑定', status: 'ACTIVE', empty: '还没有已绑定平板' },
        { label: '待审批', status: 'APPROVAL_PENDING', empty: '暂无待审批设备' },
        { label: '待配对', status: 'PAIRING' },
    ];
    return <section aria-label="平板点餐设备" style={{ ...deviceStyles.pendingSection, ...managementStyles.stack }}>
        <header style={managementStyles.header}>
            <h2 style={managementStyles.title}>平板点餐设备</h2>
            <div style={managementStyles.headerActions}>
                {owner && csrf && <button type="button" style={managementStyles.primary} disabled={busy || form !== null || createUnconfirmed}
                    onClick={() => openForm({ kind: 'create' })}>添加平板</button>}
                {refresh}
            </div>
        </header>
        {owner && csrf && <p style={managementStyles.empty}>在新平板上打开点餐页，输入门店码 <strong>{storeCode}</strong> 并申请绑定，再在下方「待审批」中批准。也可以添加平板后扫码。</p>}
        {pairReceiptRecovered && !pair && <p role="status" style={managementStyles.review}>已确认配对链接已更新。请用门店码申请绑定，或在设备选项中手动生成新链接。</p>}
        {error && <details style={managementStyles.disclosure}>
            <summary style={managementStyles.summary}><span role="alert">{createUnconfirmed ? '添加结果待确认，请先刷新并核对设备列表。' : '设备操作或读取未完成，查看提示'}</span></summary>
            <div style={managementStyles.detailBody}>{error}</div>
        </details>}
        <details ref={advanced} hidden={!outstanding} style={managementStyles.disclosure}>
            <summary style={{ ...managementStyles.summary, background: '#fffbeb', color: '#854d0e' }}>有平板操作需要核对 · 查看待办</summary>
            <div style={managementStyles.detailBody}>{pendingReview}{unreadReceipts}</div>
        </details>
        {devices.some(d => Number(d.pendingCount) > 0) && <p role="status" style={managementStyles.review}>
            <a href={`/desktop/dine-in?${new URLSearchParams({ from: 'desktop', storeCode, tablet: 'pending' })}`}>前往收银处理待确认订单</a>
        </p>}
        {deviceForm}
        {pairingCard}
        {deviceSections.map(({ label, status, empty }) => {
            const items = devices.filter(d => d.status === status);
            if (items.length === 0 && !empty) return null;
            return <section key={status} style={managementStyles.group}>
                <h3 style={managementStyles.groupTitle}>{label}{items.length > 0 ? ` · ${items.length}` : ''}</h3>
                {items.length ? <div style={managementStyles.cardList}>{items.map(card)}</div> : <p style={managementStyles.empty}>{empty}</p>}
            </section>;
        })}
        {disabled.length > 0 && <details style={managementStyles.disclosure}>
            <summary style={managementStyles.summary}>已停用设备 <span>· {disabled.length}</span></summary>
            <div style={{ ...managementStyles.detailBody, ...managementStyles.cardList }}>{disabled.map(card)}</div>
        </details>}
        <details style={managementStyles.disclosure}>
            <summary style={managementStyles.summary}>高级管理</summary>
            <div style={{ ...managementStyles.detailBody, ...managementStyles.stack }}>
                {revoked.map(card)}
                {reviewedReceipts}
                {settings}
            </div>
        </details>
    </section>;
}
