'use client';

import { useEffect, useRef } from 'react';
import { useTabletSummary } from '../tablet/useTabletSummary';

const text = {
    zh: { title: '平板点餐', open: '打开待确认区', pending: '待确认', overdue: '超时', unsent: '厨房未发送', attention: '需核对', stale: '提醒数据可能过期，请刷新或进入待确认区核对。', refresh: '刷新', sound: '启用提示音', soundOn: '提示音已启用' },
    en: { title: 'Tablet orders', open: 'Open pending orders', pending: 'Pending', overdue: 'Overdue', unsent: 'Kitchen unsent', attention: 'Needs review', stale: 'The reminder may be out of date. Refresh or check pending orders.', refresh: 'Refresh', sound: 'Enable sound', soundOn: 'Sound enabled' },
    km: { title: 'ការកុម្ម៉ង់តាមថេប្លេត', open: 'បើកការកុម្ម៉ង់រង់ចាំ', pending: 'រង់ចាំ', overdue: 'ហួសពេល', unsent: 'មិនទាន់ផ្ញើទៅផ្ទះបាយ', attention: 'ត្រូវពិនិត្យ', stale: 'សូមធ្វើបច្ចុប្បន្នភាព ឬពិនិត្យការកុម្ម៉ង់រង់ចាំ។', refresh: 'ធ្វើបច្ចុប្បន្នភាព', sound: 'បើកសំឡេងជូនដំណឹង', soundOn: 'បានបើកសំឡេងជូនដំណឹង' },
};

export default function TabletPendingReminder({ storeCode, onOpen, onAutoOpen, lang = 'zh', newBusinessEligible = true }: {
    storeCode: string;
    onOpen: () => void;
    onAutoOpen?: () => boolean;
    lang?: string;
    newBusinessEligible?: boolean;
}) {
    const { summary, stale, refresh, sound, enableSound } = useTabletSummary(storeCode, true, newBusinessEligible);
    const t = text[lang as keyof typeof text] ?? text.zh;
    const work = summary ? summary.pendingCount + summary.noticeUnsentCount + summary.noticeAttentionCount : 0;
    const notified = useRef<string | null>(null);
    const first = summary?.oldestReceivedAt && summary.pendingCount > 0 ? summary.revision : null;
    useEffect(() => {
        if (!first) { notified.current = null; return; }
        if (stale || !newBusinessEligible || summary?.tabletOrderingEnabled !== true || !onAutoOpen || notified.current === first) return;
        let timer: number | undefined;
        const attempt = () => { if (notified.current !== first && onAutoOpen()) notified.current = first; };
        const afterFocus = () => { window.clearTimeout(timer); timer = window.setTimeout(attempt, 0); };
        attempt();
        document.addEventListener('focusout', afterFocus);
        return () => { window.clearTimeout(timer); document.removeEventListener('focusout', afterFocus); };
    }, [first, stale, newBusinessEligible, summary?.tabletOrderingEnabled, onAutoOpen]);
    if (!summary || work <= 0) return null;

    return (
        <details aria-label={t.title} style={{ position: 'relative', flexShrink: 0 }}>
            <summary style={{ cursor: 'pointer', whiteSpace: 'nowrap', color: '#92400e', fontSize: 12, fontWeight: 800 }}>
                {t.title} · {work}
            </summary>
            <div style={{ position: 'absolute', insetInlineEnd: 0, top: '100%', zIndex: 20, width: 240, padding: 12, background: '#fff', border: '1px solid #cbd5e1', borderRadius: 8 }}>
                <p role="status">
                    {t.pending} <strong>{summary?.pendingCount ?? '—'}</strong> · {t.overdue} {summary?.overdueCount ?? '—'}<br />
                    {t.unsent} {summary?.noticeUnsentCount ?? '—'} · {t.attention} {summary?.noticeAttentionCount ?? '—'}
                </p>
                {stale && <p role="status">{t.stale}</p>}
                <button type="button" onClick={onOpen}>{t.open}</button>{' '}
                <button type="button" onClick={refresh}>{t.refresh}</button>{' '}
                <button type="button" disabled={sound} onClick={() => void enableSound().catch(() => {})}>{sound ? t.soundOn : t.sound}</button>
            </div>
        </details>
    );
}
