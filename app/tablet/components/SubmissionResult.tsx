import type { GuestStage, Receipt } from '../client-ledger';
import { tabletText, type TabletLang } from '@/lib/tablet/i18n';
import s from '../tablet.module.css';
export default function SubmissionResult({ stage, receipt, lang, onLookup, onBack, onHandoff }: {
    stage: GuestStage;
    receipt?: Receipt;
    lang: TabletLang;
    onLookup: () => void;
    onBack: () => void;
    onHandoff: () => void;
}) { const t = tabletText(lang), title = stage === 'SEND_STARTED' ? t.sending : stage === 'RECEIVED' ? t.received : stage === 'FAILED' ? t.failed : t.unknown; return <section className={`${s.screen} ${s.active} ${s.result}`}><div className={s['result-card']}><div className={s.symbol}>{stage === 'RECEIVED' ? '✓' : stage === 'FAILED' ? '!' : '?'}</div><h2 role="status">{title}</h2><p>{stage === 'RECEIVED' ? t.waiting : stage === 'FAILED' ? receipt?.resolutionCode : t.unknownHint}</p>{receipt && <div className={s.receipt}><div>{receipt.areaKind === 'ROOM' ? t.room : t.hall} · {receipt.tableName}</div><div>{receipt.key}</div><div>{receipt.state === 'ACCEPTED' ? '员工已确认 / Staff accepted' : receipt.state === 'REJECTED' ? '已退回 / Returned' : '待员工处理 / Awaiting staff'}</div>{receipt.quote?.lines.map((l, i) => <div key={i}>{l.displayName} × {l.quantity} · ${l.lineAmount}</div>)}<strong>{t.total} ${receipt.quote?.total}</strong>{receipt.reason && <p>{receipt.reason}</p>}</div>}<p className={s.hint}>{t.notice}</p>{stage === 'FAILED' ? <button className={`${s.primary} ${s.resultAction}`} onClick={onBack}>{t.review}</button> : stage === 'RECEIVED' ? <button className={`${s.primary} ${s.resultAction}`} onClick={onHandoff}>{t.staff}</button> : <button className={`${s.primary} ${s.resultAction}`} onClick={onLookup} disabled={stage === 'SEND_STARTED'}>{t.lookup}</button>}</div></section>; }
