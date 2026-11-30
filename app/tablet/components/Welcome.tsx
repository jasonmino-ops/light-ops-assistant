import type { Bootstrap } from '../client-ledger';
import { tabletText, type TabletLang } from '@/lib/tablet/i18n';
import s from '../tablet.module.css';
export default function Welcome({ boot, lang, onStart, busy }: {
    boot: Bootstrap;
    lang: TabletLang;
    onStart: () => void;
    busy: boolean;
}) { const t = tabletText(lang); return <section className={`${s.screen} ${s.active} ${s.welcome}`}><div className={s['welcome-card']}><div className={s.eyebrow}>{boot.storeName}</div><h1>{t.start}</h1><p>{t.online} · {t.translation}</p><button className={s.primary} onClick={onStart} disabled={busy || !boot.entryEnabled}>{t.start}</button>{!boot.entryEnabled && <p role="status">请联系服务员开启平板点餐 / Please ask staff</p>}</div></section>; }
