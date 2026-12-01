'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import QRCode from 'react-qr-code';
import type { DiningTableView } from '@/lib/dine-in/commands';
import { intents, newIntent, persistIntent, sendIntent, staffRequest, withStaffLock, type StaffIntent } from './staff-ledger';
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
    version: string;
    productOverrides: Record<string, 'SOLD_OUT' | 'STAFF_ONLY'>;
};
export default function TabletDeviceManager({ storeCode, tables }: {
    storeCode: string;
    tables: DiningTableView[];
}) {
    const [devices, setDevices] = useState<Device[]>([]), [role, setRole] = useState('STAFF'), [csrf, setCsrf] = useState(''), [policy, setPolicy] = useState<Policy | null>(null), [history, setHistory] = useState<StaffIntent[]>([]), [busy, setBusy] = useState(false), [error, setError] = useState(''), [pair, setPair] = useState<{
        handle: string;
        code: string;
    } | null>(null), [code, setCode] = useState(''), [entry, setEntry] = useState(false), [acceptance, setAcceptance] = useState(false), [overrides, setOverrides] = useState<Record<string, 'SOLD_OUT' | 'STAFF_ONLY'>>({}), [products, setProducts] = useState<{
        id: string;
        name: string;
        spec: string | null;
    }[]>([]), [search, setSearch] = useState(''), [sessions, setSessions] = useState<Record<string,string>>({});
    const lifecycle = useRef(0), active = useRef(storeCode), running = useRef(false);
    active.current = storeCode;
    const load = useCallback(async () => { const scope = storeCode, generation = lifecycle.current, r = await staffRequest<{
        devices: Device[];
        role: string;
        csrfToken: string;
        products?: {
            id: string;
            name: string;
            spec: string | null;
        }[];
    }>(scope, 'devices'); if (scope !== active.current || generation !== lifecycle.current)
        return; if (r.outcome !== 'OK')
        throw Error('设备列表读取失败'); setDevices(r.data.devices); setSessions(old => Object.fromEntries(Object.entries(old).filter(([id,key]) => { const d=r.data.devices.find(v=>v.id===id); return d && [{sessionId:d.currentSessionId,seq:d.sessionSeq},...(d.recoverableSessions??[])].some(v=>`${v.sessionId}:${v.seq}`===key); }))); setProducts(r.data.products ?? []); setRole(r.data.role); setCsrf(r.data.csrfToken); const h = await intents(scope); if (scope !== active.current || generation !== lifecycle.current)
        return; setHistory(h.filter(i => ['DEVICE_ACTION', 'SESSION_FENCE'].includes(i.kind))); if (r.data.role === 'OWNER') {
        const p = await staffRequest<Policy>(scope, 'policy');
        if (scope !== active.current || generation !== lifecycle.current)
            return;
        if (p.outcome === 'OK') {
            setPolicy(p.data);
            setEntry(p.data.entryEnabled);
            setAcceptance(p.data.acceptanceEnabled);
            setOverrides(p.data.productOverrides);
        }
    } }, [storeCode]);
    useEffect(() => { lifecycle.current++; active.current = storeCode; setBusy(false); setDevices([]); setPolicy(null); setRole('STAFF'); setPair(null); setCode(''); setHistory([]); setSessions({}); void load().catch(e => setError(e.message)); return () => { lifecycle.current++; if (active.current === storeCode)
        active.current = ''; }; }, [load]);
    async function run(fn: () => Promise<void>) { if (running.current)
        return; const generation = lifecycle.current; running.current = true; setBusy(true); setError(''); try {
        await withStaffLock(storeCode, fn);
    }
    catch (e) {
        if (active.current === storeCode && generation === lifecycle.current)
            setError((e as Error).message);
    }
    finally {
        running.current = false;
        if (generation === lifecycle.current && active.current === storeCode) {
            setBusy(false);
            await load().catch(e => { if (generation === lifecycle.current) setError(e.message); });
        }
    } }
    async function action(d: Device, a: string, extra: Record<string, unknown> = {}) { const generation=lifecycle.current; await run(async () => { const i = newIntent(storeCode, d.id, `devices/${d.id}/actions`, 'DEVICE_ACTION', { actionKey: crypto.randomUUID(), action: a, expectedVersion: d.version, ...extra }), r = await sendIntent(i, csrf); if (r.intent.phase !== 'DONE')
        throw Error('设备操作结果未知，请查询原回执'); if (generation === lifecycle.current && active.current === storeCode && typeof r.response.data.handle === 'string' && typeof r.response.data.code === 'string')
        setPair({ handle: r.response.data.handle, code: r.response.data.code }); }); }
    async function reconcileActions(target: string, fence: Record<string, unknown>) {
        if (typeof fence.deviceVersionAfter !== 'string')
            return;
        for (const old of (await intents(storeCode)).filter(i => i.target === target && i.kind === 'DEVICE_ACTION' && ['SEND_STARTED', 'UNKNOWN'].includes(i.phase))) {
            if (typeof old.body.expectedVersion !== 'string' || old.body.expectedVersion >= fence.deviceVersionAfter)
                continue;
            const r = await staffRequest<Record<string, unknown>>(storeCode, `${old.path}?receiptKey=${old.body.actionKey}`);
            if (r.outcome === 'MISSING' || r.outcome === 'RECEIPT' && r.data.actionKey === old.body.actionKey)
                await persistIntent({ ...old, phase: 'DONE', result: { fence, original: r, disposition: r.outcome === 'MISSING' ? 'NOT_APPLIED_FENCED' : 'ORIGINAL_RECEIPT' } });
        }
    }
    async function resolve(d: Device) {
        const choices = [{sessionId:d.currentSessionId,seq:d.sessionSeq,action:'CURRENT'},...(d.recoverableSessions ?? [])];
        const selected = choices.find(v => `${v.sessionId}:${v.seq}` === (sessions[d.id] ?? `${d.currentSessionId}:${d.sessionSeq}`));
        if (!selected) { setError('会话列表已变化，请刷新后核对'); return; }
        const reason = window.prompt('已核对平板显示的会话及本店全部待确认请求；保留已保存请求，不新增订单或打印。请输入解除原因：');
        if (!reason?.trim() || !window.confirm(`确认核定 ${d.name} 会话 #${selected.seq} · ${selected.sessionId.slice(0,8)}？保留已存请求，不能据此重下同一份菜；普通交接不解除预绑定。`)) return;
        await run(async () => {
            const i = newIntent(storeCode, d.id, `devices/${d.id}/resolve-session`, 'SESSION_FENCE', { oldSessionId: selected.sessionId, seq: selected.seq, resolutionKey: crypto.randomUUID(), reason: reason.trim(), checked: true });
            const r = await sendIntent(i, csrf);
            if (r.intent.phase !== 'DONE') throw Error('核定结果未知；可查询或手动重发原负向收口');
            await reconcileActions(d.id, r.response.data);
        });
    }
    async function query(i: StaffIntent) { await run(async () => { const q = i.kind === 'SESSION_FENCE' ? `resolutionKey=${i.body.resolutionKey}&oldSessionId=${i.body.oldSessionId}` : `receiptKey=${i.body.actionKey}`, r = await staffRequest<Record<string, unknown>>(storeCode, `${i.path}?${q}`); if (r.outcome !== 'RECEIPT')
        throw Error('尚无回执，继续保留锁定'); if (i.kind === 'SESSION_FENCE' ? r.data.oldSessionId !== i.body.oldSessionId || r.data.resolutionKey !== i.body.resolutionKey : r.data.deviceId !== i.target || r.data.actionKey !== i.body.actionKey)
        throw Error('回执不匹配'); await persistIntent({ ...i, phase: 'DONE', result: r }); if (i.kind === 'SESSION_FENCE')
        await reconcileActions(i.target, r.data); }); }
    async function replay(i: StaffIntent) { if (!window.confirm('仅以同一键及原内容重发负向会话核定，不下单、不接单、不打印。继续？'))
        return; await run(async () => { const r = await sendIntent(i, csrf, true); if (r.intent.phase !== 'DONE')
        throw Error('仍未知，请继续查询'); await reconcileActions(i.target, r.response.data); }); }
    const b = { minHeight: 44, padding: '8px 12px', margin: 4 };
    return <details style={{ background: '#fff', padding: 16, color: '#0f172a', border: '1px solid #cbd5e1', borderRadius: 12 }}><summary>平板设备与门店交接设置 / Tablet devices</summary><p>平板凭证仅能点餐。此处 OWNER 指现有系统验证的老板权限，不代表平板获得老板权限。设备停用、撤销和交接均保留既有待确认请求。</p>{error ? <p role="alert">{error}</p> : null}<button style={b} disabled={busy} onClick={() => void load().catch(e => setError(e.message))}>刷新</button>{role === 'OWNER' ? <button style={b} disabled={busy} onClick={() => { const name = window.prompt('平板名称'); if (name?.trim())
        { const generation=lifecycle.current; void run(async () => { const r = await staffRequest<{
            handle: string;
            code: string;
        }>(storeCode, 'devices', csrf, { name: name.trim() }); if (r.outcome !== 'DEVICE_CREATED')
            throw Error('创建设备结果未知；请先刷新设备列表，避免盲目重复创建'); if(generation===lifecycle.current&&active.current===storeCode)setPair(r.data); }); } }}>添加平板</button> : null}
 {pair ? <div><h3>一次性配对 · 10 分钟有效</h3><QRCode value={`${typeof window === 'undefined' ? '' : window.location.origin}/tablet?handle=${pair.handle}&code=${pair.code}`} size={180}/><p>Handle: {pair.handle}</p><p>配对码：{pair.code}</p><p>在平板打开 /tablet，扫码或输入。配对后核对两端指纹并批准。</p><button style={b} onClick={() => setPair(null)}>隐藏配对凭证</button></div> : null}
 {history.filter(i => ['SEND_STARTED', 'UNKNOWN'].includes(i.phase)).map(i => <div key={i.id} role="status"><p>{i.kind} · {i.target} · 结果待核对</p><button style={b} disabled={busy} onClick={() => void query(i)}>查询原回执</button>{i.kind === 'SESSION_FENCE' ? <button style={b} disabled={busy} onClick={() => void replay(i)}>手动重发原负向收口</button> : null}</div>)}
 {history.filter(i => i.kind === 'SESSION_FENCE' && i.phase === 'DONE').map(i => {
    const r = (i.result as {data?:{oldSessionId?:string;oldSeq?:string;outcome?:string;savedRequests?:{id:string;key:string;state:string;tableName?:string;quote?:{total?:string}}[]}})?.data;
    return r && typeof r.oldSessionId === 'string' && r.oldSessionId === i.body.oldSessionId ? <section key={i.id} role="status" aria-label="会话核定回执" style={{border:'1px solid #94a3b8',padding:12,margin:8}}><h3>已核定原会话 #{r.oldSeq} · {r.oldSessionId.slice(0,8)}</h3><p>设备 {i.target.slice(0,8)} · {r.outcome}</p><p>不要据此重新下同一份菜。已存请求继续由待确认区或原账单处理；本次核定不取消、不接单、不打印。</p>{r.savedRequests?.length ? r.savedRequests.map(v => <p key={v.id}>{v.key} · {v.state} · {v.tableName} · {v.quote?.total ?? '—'} USD</p>) : <p>原会话无已存请求；不要把此结论用于其他会话。</p>}<p>若原设备已撤销或已在此浏览器重新配对：先核对本回执中的旧设备及会话，再由授权员工清除此平板的站点数据并重新配对。未取得原会话确定回执前禁止清除。此操作不处理已保存请求。</p></section> : null;
 })}
 {devices.map(d => <article key={d.id} style={{ borderTop: '1px solid #cbd5e1', padding: 12 }}><h3>{d.name} · {d.status}</h3><p>凭证到期 {d.credentialExpiresAt ? new Date(d.credentialExpiresAt).toLocaleDateString() : '—'}{d.credentialExpiresAt && Date.parse(d.credentialExpiresAt) - Date.now() < 14 * 86400000 ? ' · 即将到期，请安排撤销后重新配对' : ''}</p><p>会话 {d.sessionState} · 待确认 {d.pendingCount} · 桌台 {tables.find(t => t.id === d.preboundTableId)?.name ?? (d.preboundTableId ? '原桌台已停用' : '顾客自主选择')}</p>{d.claimFingerprint ? <p>配对指纹：{d.claimFingerprint}</p> : null}{role === 'OWNER' ? <>{d.status === 'APPROVAL_PENDING' ? <button style={b} disabled={busy} onClick={() => { const fingerprint = window.prompt('请输入平板上显示的指纹（请现场核对）'); if (fingerprint)
            void action(d, 'APPROVE', { fingerprint: fingerprint.trim() }); }}>核对并批准</button> : null}{['PAIRING', 'APPROVAL_PENDING'].includes(d.status) ? <button style={b} disabled={busy} onClick={() => void action(d, 'ROTATE_PAIRING')}>重发配对挑战</button> : null}{d.status !== 'REVOKED' ? <><button style={b} disabled={busy} onClick={() => { const name = window.prompt('修改名称', d.name); if (name?.trim())
            void action(d, 'RENAME', { name: name.trim() }); }}>命名</button>{['ACTIVE', 'DISABLED'].includes(d.status) ? <button style={b} disabled={busy} onClick={() => { if (window.confirm('将结束当前设备会话，但保留已保存请求和预绑定。继续？'))
            void action(d, d.status === 'ACTIVE' ? 'DISABLE' : 'ENABLE'); }}>{d.status === 'ACTIVE' ? '停用' : '启用'}</button> : null}<button style={b} disabled={busy} onClick={() => { if (window.confirm('永久撤销此设备凭证，保留所有历史请求。继续？'))
            void action(d, 'REVOKE'); }}>撤销</button></> : null}</> : null}
 {d.status === 'ACTIVE' && d.sessionState === 'IDLE' ? <><select aria-label={`${d.name}预绑定桌台`} value={d.preboundTableId ?? ''} disabled={busy} onChange={e => { const id = e.target.value; if (window.confirm('修改预绑定仅由授权收银端执行，普通交接后仍保留。继续？'))
            void action(d, id ? 'PREBIND' : 'UNBIND', { ...(id ? { tableId: id } : {}), expectedSessionId: d.currentSessionId, expectedBindingVersion: d.bindingVersion }); }}><option value="">共享平板 / 顾客自主选桌</option>{tables.filter(t => t.isActive).map(t => <option value={t.id} key={t.id}>{t.areaKind} · {t.name}</option>)}</select></> : null}<label>核定会话 <select aria-label={`${d.name}核定会话`} value={sessions[d.id] ?? `${d.currentSessionId}:${d.sessionSeq}`} disabled={busy} onChange={e => setSessions(old => ({...old,[d.id]:e.target.value}))}><option value={`${d.currentSessionId}:${d.sessionSeq}`}>当前 #{d.sessionSeq} · {d.currentSessionId.slice(0,8)}</option>{(d.recoverableSessions ?? []).map(v => <option key={`${v.sessionId}:${v.seq}`} value={`${v.sessionId}:${v.seq}`}>{v.action === 'NORMAL_END' ? '已结束会话（撤销后核对）' : '尚未核定旧会话'} #{v.seq} · {v.sessionId.slice(0,8)} · {v.action}</option>)}</select></label><button style={b} disabled={busy} onClick={() => void resolve(d)}>核对并解除异常会话</button></article>)}
 {role === 'OWNER' && policy ? <fieldset disabled={busy}><legend>门店点餐与安全设置</legend><label><input type="checkbox" checked={entry} onChange={e => setEntry(e.target.checked)}/>允许开始点餐</label><label><input type="checkbox" checked={acceptance} onChange={e => setAcceptance(e.target.checked)}/>允许员工接单</label><p>交接码 {policy.hasCode ? '已设置' : '未设置'} · 版本 {policy.codeVersion} · 仅授权结束顾客会话</p><input type="password" inputMode="numeric" autoComplete="new-password" aria-label="新门店交接码" value={code} minLength={8} maxLength={12} onChange={e => setCode(e.target.value)}/><p>留空保留原码；8–12 位数字，拒绝简单重复码。修改或撤销后旧交接授权立即失效。</p><div><h4>售罄与请服务员代点</h4><p>特殊菜、时价和复杂加料请设为服务员代点；这里不修改商品价格。</p><input aria-label="搜索菜品" value={search} onChange={e => setSearch(e.target.value)}/>{products.filter(p => (p.name + ' ' + (p.spec ?? '')).toLocaleLowerCase().includes(search.toLocaleLowerCase())).slice(0, 40).map(p => <p key={p.id}><label>{p.name} {p.spec} <select value={overrides[p.id] ?? 'AVAILABLE'} onChange={e => setOverrides(old => { const next = { ...old }; if (e.target.value === 'AVAILABLE')
        delete next[p.id];
    else
        next[p.id] = e.target.value as 'SOLD_OUT' | 'STAFF_ONLY'; return next; })}><option value="AVAILABLE">正常可点</option><option value="SOLD_OUT">已售罄</option><option value="STAFF_ONLY">请服务员代点</option></select></label></p>)}{products.length === 1000 ? <p>本页仅加载前 1000 项；其余配置保留，请通过原商品管理停用或联系负责人核对。</p> : null}</div><button style={b} onClick={() => void run(async () => { const productOverrides = overrides; const r = await staffRequest(storeCode, 'policy', csrf, { expectedVersion: policy.version, entryEnabled: entry, acceptanceEnabled: acceptance, productOverrides, ...(code ? { code } : {}) }, 'PATCH'); setCode(''); if (r.outcome !== 'OK')
        throw Error('政策更新未确认，请读取当前版本后人工核对'); })}>保存设置</button><button style={b} onClick={() => { if (window.confirm('撤销门店交接码；普通平板交接将暂停，可由收银端核定。继续？'))
        void run(async () => { const r = await staffRequest(storeCode, 'policy', csrf, { expectedVersion: policy.version, code: null }, 'PATCH'); if (r.outcome !== 'OK')
            throw Error('撤销结果未确认，请刷新核对'); }); }}>撤销交接码</button></fieldset> : null}</details>;
}
