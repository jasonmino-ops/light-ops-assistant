'use client';
import { useEffect, useState } from 'react';
import { getPosDeviceToken, getDesktopOperatorSelection } from '@/lib/desktop-pos-client';
import { useTabletSummary } from '../tablet/useTabletSummary';
export default function TabletPendingReminder({ storeCode: provided }: {
    storeCode?: string;
}) {
    const [storeCode, setStoreCode] = useState(provided ?? '');
    useEffect(() => {
        const read = () => { try {
            const query = new URLSearchParams(window.location.search).get('storeCode')?.trim(), cached = localStorage.getItem('cashier:lastStoreCode')?.trim();
            const candidate = provided ?? query ?? cached ?? '';
            const authorized = !!query || !!provided || !!getPosDeviceToken(candidate) || getDesktopOperatorSelection(candidate) === 'ACCOUNT';
            setStoreCode(authorized && /^[A-Za-z0-9_-]{2,80}$/.test(candidate) ? candidate : '');
        }
        catch {
            setStoreCode('');
        } };
        // Defer until CashierPage has consumed launchStoreCode and remembered the actual resolved store.
        const initial = setTimeout(read, 0), timer = setInterval(read, 1000);
        window.addEventListener('focus', read);
        window.addEventListener('storage', read);
        return () => { clearTimeout(initial); clearInterval(timer); window.removeEventListener('focus', read); window.removeEventListener('storage', read); };
    }, [provided]);
    const { summary, stale, refresh, sound, enableSound } = useTabletSummary(storeCode);
    return <aside aria-label="平板订单提醒" style={{ padding: 10, background: stale ? '#fff1f2' : '#eff6ff', color: '#172554', display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}><a href={`/desktop/dine-in?from=desktop&storeCode=${encodeURIComponent(storeCode)}&tablet=pending`}>平板待确认 / Tablet pending: <strong>{summary?.pendingCount ?? '—'}</strong>{summary?.overdueCount ? ` · 超时 ${summary.overdueCount}` : ''} · 厨房未发送 {summary?.noticeUnsentCount ?? '—'} / 需核对 {summary?.noticeAttentionCount ?? '—'}</a>{stale ? <span role="status">提醒连接中断或门店尚未确定；请进入堂食页面人工刷新核对。</span> : null}<button onClick={refresh}>刷新</button><button disabled={sound} onClick={() => void enableSound().catch(() => { })}>{sound ? '提示音已启用' : '启用提示音'}</button></aside>;
}
