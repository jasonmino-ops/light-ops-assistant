'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
export const isTabletPath = (path: string) => path === '/tablet' || path.startsWith('/tablet/');
export function TabletDocumentBoundary({ children }: {
    children: ReactNode;
}) { const path = usePathname(); useEffect(() => { if (!isTabletPath(path))
    window.location.replace(window.location.href); }, [path]); return isTabletPath(path) ? children : null; }
export function TabletPageBoundary({ children }: {
    children: ReactNode;
}) { const [ready, setReady] = useState(false); useEffect(() => { if (document.body.dataset.tabletDocument !== 'true') {
    window.location.replace(window.location.href);
    return;
} ; setReady(true); }, []); return ready ? children : null; }
