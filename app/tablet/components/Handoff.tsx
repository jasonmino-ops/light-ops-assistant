import { useState } from 'react';
import { isHandoffCode } from '@/lib/tablet/contracts';
import { tabletHandoffText, tabletText, type TabletLang } from '@/lib/tablet/i18n';
import s from '../tablet.module.css';
export default function Handoff({ lang, busy, fixedTable, onEnd, onClose }: {
    lang: TabletLang;
    busy: boolean;
    fixedTable: boolean;
    onEnd: (code: string, showVerificationError: (code: string) => void) => Promise<void>;
    onClose: () => void;
}) {
    const t = tabletText(lang), copy = tabletHandoffText(lang);
    const [code, setCode] = useState('');
    const [checked, setChecked] = useState(false);
    const [verificationError, setVerificationError] = useState('');
    const canSubmit = checked && !busy && isHandoffCode(code);
    const message = {
        HANDOFF_UNAVAILABLE: copy.disabled,
        HANDOFF_CODE_INVALID: copy.invalid,
        HANDOFF_CODE_CHANGED: copy.changed,
        HANDOFF_LOCKED: copy.locked,
        HANDOFF_NEEDS_REVIEW: t.unknownHint,
    };
    const explanation = message[verificationError as keyof typeof message];

    return <div className={`${s.modal} ${s.open}`} role="dialog" aria-modal="true" aria-label={t.staff}>
        <form className={s.dialog} style={{ maxWidth: 440 }} onSubmit={event => {
            event.preventDefault();
            if (!canSubmit) return;
            setVerificationError('');
            void onEnd(code, setVerificationError).finally(() => setCode(''));
        }}>
            <div className={s['dialog-head']}>
                <h2>{t.staff}</h2>
                <button type="button" className={s.ghost} disabled={busy} onClick={onClose}>{t.close}</button>
            </div>
            <div className={s['dialog-body']}>
                <p>{copy.description}</p>
                {fixedTable && <p className={s.hint}>{t.locked}</p>}
                <label>{t.handoff}<input className={s.pairInput} type="password" inputMode="numeric"
                    autoComplete="off" minLength={3} maxLength={12} required
                    value={code} disabled={busy} onChange={event => setCode(event.target.value)} /></label>
                <label><input type="checkbox" checked={checked} disabled={busy}
                    onChange={event => setChecked(event.target.checked)} /> {copy.confirm}</label>
                {verificationError && <p role="alert" className={s.error}>
                    {typeof explanation === 'string' ? explanation : copy.unverified}
                </p>}
            </div>
            <div className={s['dialog-foot']}>
                <button className={`${s.primary} ${s.wide}`} disabled={!canSubmit}>{t.end}</button>
            </div>
        </form>
    </div>;
}
