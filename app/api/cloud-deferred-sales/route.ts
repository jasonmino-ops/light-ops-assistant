import type { NextRequest } from 'next/server'
import { cloudDeferredRequest } from '@/lib/cloud-deferred-http'
export const dynamic = 'force-dynamic'
export const GET = (req: NextRequest) => cloudDeferredRequest(req)
export const POST = (req: NextRequest) => cloudDeferredRequest(req)
