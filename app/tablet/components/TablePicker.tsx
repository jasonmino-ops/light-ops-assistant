import { useState } from 'react';
import type { TableChoice } from '../client-ledger';
import { tabletText, type TabletLang } from '@/lib/tablet/i18n';
import s from '../tablet.module.css';
export default function TablePicker({ tables, lang, onSelect, onClose }: {
    tables: TableChoice[];
    lang: TabletLang;
    onSelect: (t: TableChoice) => void;
    onClose: () => void;
}) { const t = tabletText(lang), [area, setArea] = useState('HALL'); return <div className={`${s.modal} ${s.open}`} role="dialog" aria-modal="true" aria-label={t.select}><div className={s.dialog}><div className={s['dialog-head']}><h2>{t.select}</h2><button className={s.ghost} onClick={onClose}>{t.close}</button></div><div className={s['dialog-body']}><div className={s['area-tabs']}>{['HALL', 'ROOM'].map(a => <button key={a} className={a === area ? s.selected : ''} onClick={() => setArea(a)}>{a === 'ROOM' ? t.room : t.hall}</button>)}</div><div className={s.tables}>{tables.filter(v => v.areaKind === area).map(v => <button key={v.id} onClick={() => onSelect(v)}>{v.name}</button>)}</div></div></div></div>; }
