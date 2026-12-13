import { Prisma } from '@prisma/client';
import { loadPublicMenuCatalog } from '@/lib/public-menu-data';
import { projectElectronicMenuData, groupElectronicMenu, menuProductName, menuProductDescription } from '@/lib/electronic-menu';
import { publicObjectUrl } from '@/lib/supabase-storage';
import { hash, sign, verify } from './crypto';
import { invariant, money, cents, type Device, type Policy, type QuoteLine, type SubmitBody, type Scope } from './contracts';
import type { Tx } from './policy';
export type ProductQuote = Scope & {
    productId: string;
    baseName: string;
    spec: string | null;
    unitPrice: string;
    sessionId: string;
    sessionSeq: string;
};
export function safeTabletImage(raw: string | null) {
    if (!raw)
        return null;
    try {
        const u = new URL(raw);
        if (u.protocol !== 'https:' || u.username || u.password)
            return null;
        if (u.origin === 'https://elifekh.com')
            return u.toString();
        const legacyOrigin = process.env.NEXT_PUBLIC_SUPABASE_URL;
        if (!process.env.SUPABASE_URL && !legacyOrigin)
            return null;
        const bucket = process.env.SUPABASE_URL
            ? new URL(publicObjectUrl('product-images', ''))
            : new URL('/storage/v1/object/public/product-images/', legacyOrigin);
        return u.origin === bucket.origin && u.pathname.startsWith(bucket.pathname) &&
            u.pathname.length > bucket.pathname.length ? u.toString() : null;
    }
    catch {
        return null;
    }
}
export async function menu(d: Device, policy: Policy, code: string, lang: 'zh' | 'en' | 'km') {
    const catalog = await loadPublicMenuCatalog(code);
    invariant(catalog && catalog.store.tenantId === d.tenantId && catalog.store.status === 'ACTIVE', 'STORE_UNAVAILABLE', 403);
    const groups = groupElectronicMenu(projectElectronicMenuData(catalog), lang);
    return { priceBasis: 'SELL_PRICE', currency: 'USD', catalogRevision: hash(JSON.stringify(catalog.products.map(p => [p.id, p.originalPrice, p.name, p.spec]))), categories: groups.map(g => ({ id: g.id, name: g.title, products: g.items.map(p => {
                const unitPrice = p.originalPrice.toFixed(2);
                return { id: p.id, name: menuProductName(p, lang), description: menuProductDescription(p, lang), spec: p.spec, imageUrl: safeTabletImage(p.imageUrl), unitPrice, state: policy.productOverrides[p.id] ?? (unitPrice.startsWith('-') ? 'STAFF_ONLY' : 'AVAILABLE'), quoteToken: sign('product-quote', { tenantId: d.tenantId, storeId: d.storeId, productId: p.id, baseName: p.name, spec: p.spec, unitPrice, sessionId: d.currentSessionId, sessionSeq: d.sessionSeq.toString() } satisfies ProductQuote) };
            }) })) };
}
export async function quote(tx: Tx, d: Device, policy: Policy, body: SubmitBody) {
    const ids = body.items.map(i => i.productId).sort();
    const products = await tx.$queryRaw<{
        id: string;
        barcode: string;
        name: string;
        nameZh: string | null;
        nameEn: string | null;
        nameKm: string | null;
        spec: string | null;
        sellPrice: Prisma.Decimal;
        status: string;
        printKitchenTicket: boolean;
    }[]>(Prisma.sql `SELECT id,barcode,name,"nameZh","nameEn","nameKm",spec,"sellPrice",status,"printKitchenTicket" FROM "Product" WHERE "tenantId"=${d.tenantId} AND id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE`);
    const lines: QuoteLine[] = [];
    for (const item of body.items) {
        const original = verify<ProductQuote>('product-quote', item.quoteToken), p = products.find(p => p.id === item.productId);
        invariant(original.tenantId === d.tenantId && original.storeId === d.storeId && original.sessionId === d.currentSessionId && original.sessionSeq === d.sessionSeq.toString() && original.productId === item.productId && original.unitPrice === item.displayedUnitPrice, 'QUOTE_CHANGED');
        invariant(p?.status === 'ACTIVE', 'PRODUCT_DISABLED');
        invariant(!policy.productOverrides[p.id], policy.productOverrides[p.id] === 'SOLD_OUT' ? 'PRODUCT_SOLD_OUT' : 'PRODUCT_STAFF_ONLY');
        const unitPrice = p.sellPrice.toFixed(2);
        invariant(p.name === original.baseName && p.spec === original.spec && unitPrice === original.unitPrice, 'QUOTE_CHANGED');
        const displayName = (body.lang === 'en' ? p.nameEn : body.lang === 'km' ? p.nameKm : p.nameZh) || p.nameZh || p.name;
        invariant(cents(unitPrice) * BigInt(item.quantity) <= BigInt('999999999999'), 'ORDER_AMOUNT_TOO_LARGE');
        lines.push({ productId: p.id, barcode: p.barcode, baseName: p.name, displayName, spec: p.spec, unitPrice, quantity: item.quantity, lineAmount: money(cents(unitPrice) * BigInt(item.quantity)), kitchenFlag: p.printKitchenTicket });
    }
    invariant(lines.reduce((n, l) => n + cents(l.lineAmount), BigInt(0)) <= BigInt('999999999999'), 'ORDER_AMOUNT_TOO_LARGE');
    return { currency: 'USD' as const, lines, total: money(lines.reduce((n, l) => n + cents(l.lineAmount), BigInt(0))) };
}
