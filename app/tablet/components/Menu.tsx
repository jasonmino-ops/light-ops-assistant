import { useRef, useState, useEffect } from 'react';
import type { Dish, CartLine } from '../client-ledger';
import { money, cents } from '@/lib/tablet/contracts';
import { tabletText, type TabletLang } from '@/lib/tablet/i18n';
import s from '../tablet.module.css';
export type Category = {
    id: string;
    name: string;
    products: Dish[];
};
function DishPicture({ src }: {
    src: string | null;
}) { const [failed, setFailed] = useState(false); useEffect(() => setFailed(false), [src]); return src && !failed ? <img className={s.dishImage} src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)}/> : <div className={s['dish-visual']} aria-hidden="true">◇</div>; }
export default function Menu({ categories, cart, lang, onChange, onReview, disabled, session }: {
    categories: Category[];
    cart: CartLine[];
    lang: TabletLang;
    onChange: (dish: Dish, delta: number) => void;
    onReview: () => void;
    disabled: boolean;
    session: string;
}) {
    const t = tabletText(lang), [active, setActive] = useState(''), catalog = useRef<HTMLDivElement>(null), nav = useRef<HTMLElement>(null);
    useEffect(() => { catalog.current?.scrollTo(0, 0); nav.current?.scrollTo(0, 0); setActive(categories[0]?.id ?? ''); }, [session]); // explicit new guest only
    const total = money(cart.reduce((n, l) => n + cents(l.unitPrice) * BigInt(l.quantity), BigInt(0)));
    const controls = (d: Dish) => { const q = cart.find(l => l.id === d.id)?.quantity ?? 0; return <div className={s.qty}>{q > 0 && <><button aria-label={`− ${d.name}`} disabled={disabled} onClick={() => onChange(d, -1)}>−</button><b>{q}</b></>}<button className={s.add} aria-label={`+ ${d.name}`} disabled={disabled || d.state !== 'AVAILABLE' || q >= 999} onClick={() => onChange(d, 1)}>+</button></div>; };
    return <section className={`${s.screen} ${s.active} ${s.menu}`}><nav ref={nav} className={s.categories} aria-label={t.menu}>{categories.map(c => <button key={c.id} className={`${s.cat} ${active === c.id ? s.active : ''}`} onClick={() => { setActive(c.id); document.getElementById(`category-${c.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }}>{c.name}</button>)}</nav><div ref={catalog} className={s.catalog}><div className={s['catalog-header']}><h2>{t.menu}</h2><span className={s.hint}>{t.translation}</span></div>{categories.map(c => <section id={`category-${c.id}`} key={c.id}><h3 className={s['section-label']}>{c.name}</h3><div className={s.grid}>{c.products.map(d => <article className={s.dish} key={d.id}><DishPicture src={d.imageUrl}/><div className={s['dish-body']}><div className={s['dish-name']}>{d.name}</div><div className={s['dish-desc']}>{d.description || d.spec}</div><div className={s['dish-bottom']}><span className={s.price}>${d.unitPrice}</span>{controls(d)}</div>{d.state !== 'AVAILABLE' && <div className={s.hint}>{d.state === 'SOLD_OUT' ? t.soldOut : t.staffOnly}</div>}</div></article>)}</div></section>)}</div><aside className={s.cart}><div className={s['cart-head']}><h2>{t.cart}</h2></div><div className={s['cart-list']}>{!cart.length ? <div className={s.empty}>{t.empty}</div> : cart.map(d => <div className={s['cart-row']} key={d.id}><div className={s['cart-row-top']}><span>{d.name}</span><span>${money(cents(d.unitPrice) * BigInt(d.quantity))}</span></div><div className={s['cart-row-bottom']}><span className={s.hint}>${d.unitPrice}</span>{controls(d)}</div></div>)}</div><div className={s['cart-foot']}><div className={s.total}><span>{t.total}</span><strong>${total}</strong></div><button className={`${s.primary} ${s.wide}`} disabled={disabled || !cart.length} onClick={onReview}>{t.review}</button></div></aside></section>;
}
