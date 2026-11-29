import { NextRequest } from 'next/server'
import { cloudDeferredRequest } from '@/lib/cloud-deferred-http'

/** Ordinary cloud DEFER only: no cart reconstruction or second sales write. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = await params
  return cloudDeferredRequest(req, { action: 'checkout', orderNo })
}
