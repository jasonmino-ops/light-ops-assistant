import { useEffect, useRef, useState } from 'react';
import { BrowserQRCodeReader, type IScannerControls } from '@zxing/browser';
import { tabletPairingScreenText, tabletText, type TabletLang } from '@/lib/tablet/i18n';
import s from '../tablet.module.css';

function stopTracks(stream: MediaStream) {
    for (const track of stream.getTracks())
        if (track.readyState !== 'ended') track.stop();
}

export default function TabletScanner({ lang, mode = 'table', onCode, onManual, onClose }: {
    lang: TabletLang;
    mode?: 'table' | 'pairing';
    onCode: (raw: string) => void;
    onManual: () => void;
    onClose: () => void;
}) {
    const t = tabletText(lang);
    const pairing = mode === 'pairing';
    const title = pairing ? t.scanPairing : t.scan;
    const video = useRef<HTMLVideoElement>(null);
    const onResult = useRef(onCode);
    const [cameraUnavailable, setCameraUnavailable] = useState(false);
    onResult.current = onCode;

    useEffect(() => {
        const element = video.current;
        if (!element) return;
        const preview = element;
        let stopped = false;
        let stream: MediaStream | undefined;
        let controls: IScannerControls | undefined;

        function stop() {
            stopped = true;
            controls?.stop();
            controls = undefined;
            if (stream) {
                stopTracks(stream);
                if (preview.srcObject === stream) preview.srcObject = null;
                stream = undefined;
            }
        }

        async function start() {
            try {
                const camera = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
                if (stopped) {
                    stopTracks(camera);
                    return;
                }
                stream = camera;
                const reader = new BrowserQRCodeReader();
                const scanner = await reader.decodeFromStream(camera, preview, result => {
                    if (!result || stopped) return;
                    stop();
                    onResult.current(result.getText());
                });
                if (stopped) scanner.stop();
                else controls = scanner;
            } catch {
                if (stopped) return;
                stop();
                setCameraUnavailable(true);
            }
        }

        void start();
        return stop;
    }, []);

    return <div className={`${s.modal} ${s.open}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className={s.dialog}>
            <div className={s['dialog-head']}>
                <h2>{title}</h2>
                <button type="button" className={s.ghost} onClick={onClose}>{t.close}</button>
            </div>
            <div className={s['dialog-body']}>
                <video ref={video} muted playsInline style={{ width: '100%', maxHeight: 300 }}/>
                {cameraUnavailable && <p role="alert">{pairing ? tabletPairingScreenText(lang).cameraFallback : '无法开启相机，请使用手动选桌 / Camera unavailable'}</p>}
                <button type="button" className={s.secondary} onClick={onManual}>{pairing ? tabletPairingScreenText(lang).useStoreCode : t.select}</button>
            </div>
        </div>
    </div>;
}
