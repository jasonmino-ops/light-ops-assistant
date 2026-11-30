import type { CartLine, TableChoice } from '../client-ledger';
import { money, cents } from '@/lib/tablet/contracts';
import { tabletText, type TabletLang } from '@/lib/tablet/i18n';
import s from '../tablet.module.css';
export default function Review({ cart, table, locked, lang, busy, contextChanged, onAcknowledge, onBack, onPick, onScan, onSubmit, onChange }: {
    cart: CartLine[];
    table: TableChoice | null;
    locked: boolean;
    lang: TabletLang;
    busy: boolean;
    contextChanged: boolean;
    onAcknowledge: () => void;
    onBack: () => void;
    onPick: () => void;
    onScan: () => void;
    onSubmit: () => void;
    onChange: (d: CartLine, n: number) => void;
}) { const t = tabletText(lang); return <section className={`${s.screen} ${s.active} ${s.confirm}`}><div className={s['confirm-left']}><div className={s['panel-head']}><h2>{t.review}</h2></div><div className={s['review-list']}>{cart.map(d => <div className={s['review-row']} key={d.id}><div><div className={s['review-name']}>{d.name}</div><div className={s['review-meta']}>${d.unitPrice} · {d.spec}</div></div><div className={s.qty}><button onClick={() => onChange(d, -1)} disabled={busy}>−</button><b>{d.quantity}</b><button onClick={() => onChange(d, 1)} disabled={busy || d.quantity >= 999}>+</button></div></div>)}</div><button className={s.ghost} disabled={busy} onClick={onBack}>{t.back}</button></div><div className={s['confirm-right']}><h2>{t.confirmTable}</h2><div className={s.selection}>{table ? `${table.areaKind === 'ROOM' ? t.room : t.hall} · ${table.name}` : t.notSelected}</div>{locked ? <p className={s.hint}>{t.locked}</p> : <div className={s['select-actions']}><button className={s.secondary} onClick={onPick} disabled={busy}>{t.select}</button><button className={s.secondary} onClick={onScan} disabled={busy}>{t.scan}</button></div>}{contextChanged && <label className={s.error}><input type="checkbox" onChange={onAcknowledge}/> 桌台餐次已变化，请重新核对本轮客人 / Confirm current dining group</label>}<div className={s['submit-foot']}><div className={s.total}><span>{t.total}</span><strong>${money(cart.reduce((n, l) => n + cents(l.unitPrice) * BigInt(l.quantity), BigInt(0)))}</strong></div><p className={s.notice}>{t.notice}</p><button className={`${s.primary} ${s.wide}`} disabled={busy || !cart.length || !table || contextChanged} onClick={onSubmit}>{t.submit} {table?.name ?? t.table}</button></div></div></section>; }
