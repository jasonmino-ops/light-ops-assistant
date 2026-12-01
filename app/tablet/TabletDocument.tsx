import type { ReactNode } from 'react';
import { TabletDocumentBoundary } from './TabletBoundary';
import styles from './tablet.module.css';
export default function TabletDocument({ children }: {
    children: ReactNode;
}) { return <html lang="zh-CN" className={styles.document}><head><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"/><meta name="referrer" content="no-referrer"/><title>店小二 · 顾客点餐</title></head><body className={styles.document} data-tablet-document="true"><TabletDocumentBoundary>{children}</TabletDocumentBoundary></body></html>; }
