import { useState } from 'react';
import { isHandoffCode } from '@/lib/tablet/contracts';
import { tabletText, type TabletLang } from '@/lib/tablet/i18n';
import s from '../tablet.module.css';
export default function Handoff({ lang, busy, onEnd, onClose }: {
    lang: TabletLang;
    busy: boolean;
    onEnd: (code: string) => Promise<void>;
    onClose: () => void;
}) { const t = tabletText(lang), [code, setCode] = useState(''), [checked, setChecked] = useState(false); return <div className={`${s.modal} ${s.open}`} role="dialog" aria-modal="true" aria-label={t.staff}><form className={s.dialog} onSubmit={e => { e.preventDefault(); void onEnd(code).finally(() => setCode('')); }}><div className={s['dialog-head']}><h2>{t.staff}</h2><button type="button" className={s.ghost} disabled={busy} onClick={onClose}>{t.close}</button></div><div className={s['dialog-body']}><p>{t.handoffHint}</p><p className={s.hint}>{t.locked}</p><label>{t.handoff}<input className={s.pairInput} type="password" inputMode="numeric" minLength={3} maxLength={12} autoComplete="off" value={code} disabled={busy} onChange={e => setCode(e.target.value)} required/></label><label><input type="checkbox" checked={checked} onChange={e => setChecked(e.target.checked)} disabled={busy}/> {t.finishConfirm}</label></div><div className={s['dialog-foot']}><button className={`${s.primary} ${s.wide}`} disabled={!checked || busy || !isHandoffCode(code)}>{t.end}</button></div></form></div>; }
