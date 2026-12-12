'use client'

import { createContext } from 'react'

export const TabletNoticeContext = createContext<{ storeCode: string; close: () => void } | null>(null)
