import { useEffect, useRef, useState } from 'react';
import { BrowserQRCodeReader, type IScannerControls } from '@zxing/browser';
import { tabletText, type TabletLang } from '@/lib/tablet/i18n';
import s from '../tablet.module.css';
export default function TabletScanner({ lang, onCode, onManual, onClose }: {
    lang: TabletLang;
    onCode: (raw: string) => void;
    onManual: () => void;
    onClose: () => void;
}) { const t = tabletText(lang), video = useRef<HTMLVideoElement>(null), [error, setError] = useState(''); useEffect(() => { let stopped = false, controls: IScannerControls | undefined; const reader = new BrowserQRCodeReader(); void reader.decodeFromVideoDevice(undefined, video.current!, result => { if (result && !stopped) {
    stopped = true;
    controls?.stop();
    onCode(result.getText());
} }).then(c => { controls = c; if (stopped)
    c.stop(); }).catch(() => setError('无法开启相机，请使用手动选桌 / Camera unavailable')); return () => { stopped = true; controls?.stop(); }; }, []); return <div className={`${s.modal} ${s.open}`} role="dialog" aria-modal="true" aria-label={t.scan}><div className={s.dialog}><div className={s['dialog-head']}><h2>{t.scan}</h2><button className={s.ghost} onClick={onClose}>{t.close}</button></div><div className={s['dialog-body']}><video ref={video} muted playsInline style={{ width: '100%', maxHeight: 300 }}/>{error && <p role="alert">{error}</p>}<button className={s.secondary} onClick={onManual}>{t.select}</button></div></div></div>; }
