'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { posDeviceHeaders } from '@/lib/desktop-pos-client';
import { staffRequest } from './staff-ledger';
export type TabletSummary = {
    operatorContext: string;
    pendingCount: number;
    overdueCount: number;
    oldestReceivedAt: string | null;
    noticeUnsentCount: number;
    noticeAttentionCount: number;
    revision: string;
    serverNow: string;
    configured: boolean;
    tabletOrderingEnabled?: boolean;
    csrfToken: string;
};
export function useTabletSummary(scope: string, pauseWhenDisabled = false, newBusinessEligible = true) {
    const [summary, setSummary] = useState<TabletSummary | null>(null), [stale, setStale] = useState(true), [refreshIndex, setRefreshIndex] = useState(0), [sound, setSound] = useState(false);
    const soundRef = useRef(false), audio = useRef<AudioContext | null>(null), lastSound = useRef(0), revision = useRef(''), lastScope = useRef(''), identityRef = useRef('');
    const refresh = useCallback(() => setRefreshIndex(x => x + 1), []);
    useEffect(() => { soundRef.current = sound; }, [sound]);
    useEffect(() => {
        if (!scope) {
            setSummary(null);
            setStale(true);
            lastScope.current = '';
            return;
        }
        ;
        let active = true, inFlight = false, queued = false, failures = 0, keepPolling = true;
        let timer: ReturnType<typeof setTimeout> | undefined, requestController: AbortController | undefined;
        const delay = () => Math.min((document.hidden ? 15000 : 5000) * 2 ** failures, 30000);
        const schedule = (ms = delay()) => { clearTimeout(timer); if (active) timer = setTimeout(() => void poll(), ms); };
        const identity = JSON.stringify(posDeviceHeaders(scope));
        if (lastScope.current !== scope || identityRef.current !== identity) {
            setSummary(null);
            revision.current = '';
        }
        ;
        lastScope.current = scope;
        identityRef.current = identity;
        setStale(true);
        async function poll() {
            if (!active) return;
            if (inFlight) { queued = true; return; }
            const currentIdentity = JSON.stringify(posDeviceHeaders(scope));
            if (currentIdentity !== identityRef.current) {
                identityRef.current = currentIdentity;
                setSummary(null);
                setStale(true);
                revision.current = '';
            }
            ;
            inFlight = true;
            requestController = new AbortController();
            try {
                const r = await staffRequest<TabletSummary>(scope, 'submissions?view=summary', undefined, undefined, 'POST', requestController.signal);
                if (!active)
                    return;
                if (currentIdentity !== JSON.stringify(posDeviceHeaders(scope))) {
                    setStale(true);
                    queued = true;
                    return;
                }
                ;
                if (r.outcome !== 'OK')
                    throw Error();
                failures = 0;
                // Disabled stores need no background polling unless existing work needs recovery.
                keepPolling = !pauseWhenDisabled || (newBusinessEligible && r.data.tabletOrderingEnabled === true) ||
                    r.data.pendingCount + r.data.noticeUnsentCount + r.data.noticeAttentionCount > 0;
                setSummary(r.data);
                setStale(false);
                if (r.data.pendingCount > 0 && soundRef.current && audio.current && Date.now() - lastSound.current >= 30000 && (revision.current !== r.data.revision || r.data.overdueCount > 0)) {
                    const a = audio.current, osc = a.createOscillator(), gain = a.createGain();
                    osc.connect(gain);
                    gain.connect(a.destination);
                    gain.gain.value = .05;
                    osc.frequency.value = 660;
                    osc.start();
                    osc.stop(a.currentTime + .18);
                    lastSound.current = Date.now();
                }
                ;
                revision.current = r.data.revision;
            }
            catch {
                if (active) {
                    keepPolling = true; // A failed explicit refresh leaves current enablement/work unknown.
                    failures = Math.min(failures + 1, 3);
                    setStale(true);
                }
            }
            finally {
                inFlight = false;
                if (active) { const immediate = queued; queued = false; if (immediate || keepPolling) schedule(immediate ? 0 : delay()); }
            }
        }
        void poll();
        const focus = () => { clearTimeout(timer); void poll(); };
        const visibility = () => { if (!document.hidden) focus(); else if (!inFlight && keepPolling) schedule(); };
        window.addEventListener('focus', focus);
        window.addEventListener('online', focus);
        document.addEventListener('visibilitychange', visibility);
        return () => { active = false; queued = false; clearTimeout(timer); requestController?.abort(); window.removeEventListener('focus', focus); window.removeEventListener('online', focus); document.removeEventListener('visibilitychange', visibility); };
    }, [scope, refreshIndex, pauseWhenDisabled, newBusinessEligible]);
    useEffect(() => () => { void audio.current?.close(); }, []);
    const enableSound = async () => { if (!audio.current)
        audio.current = new AudioContext(); await audio.current.resume(); setSound(true); };
    return { summary, stale, refresh, sound, enableSound };
}
