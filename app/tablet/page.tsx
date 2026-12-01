import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import TabletApp from './TabletApp';
import { TabletPageBoundary } from './TabletBoundary';
export default async function TabletPage({ searchParams }: {
    searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
    const h = await headers();
    if (process.env.NODE_ENV === 'production' && h.get('host') !== 'elifekh.com') {
        const input = await searchParams, q = new URLSearchParams();
        for (const key of ['handle', 'code'])
            if (typeof input[key] === 'string')
                q.set(key, input[key]);
        redirect(`https://elifekh.com/tablet${q.size ? '?' + q.toString() : ''}`);
    }
    return <TabletPageBoundary><TabletApp /></TabletPageBoundary>;
}
