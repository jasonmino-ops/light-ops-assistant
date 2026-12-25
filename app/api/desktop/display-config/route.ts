import { NextRequest } from 'next/server'
import { getDesktopDeviceContext } from '@/lib/desktop-activation/auth'
import { noStoreJson, withDesktopApiError } from '@/lib/desktop-activation/http'
import { cleanDisplayImageUrl, getIdleDisplayProducts } from '@/lib/customer-display-products'
import { readStaticKhqrDisplay } from '@/lib/merchant-config'
import { prisma } from '@/lib/prisma'

export const runtime = 'nodejs'

export async function GET(request: NextRequest) {
  return withDesktopApiError(async () => {
    const auth = await getDesktopDeviceContext(request)
    if (!auth.ok) return noStoreJson({ error: auth.error }, { status: auth.status })
    const { tenantId, storeId } = auth.context
    const params = request.nextUrl.searchParams
    const [khqr, store] = await Promise.all([
      readStaticKhqrDisplay(tenantId, storeId, params.get('khqrV') ?? ''),
      prisma.store.findFirst({
        where: { id: storeId, tenantId, status: 'ACTIVE' },
        select: { id: true, code: true, name: true, updatedAt: true },
      }),
    ])
    if (!store) return noStoreJson({ error: 'STORE_INACTIVE' }, { status: 403 })

    const presentationVersion = store.updatedAt.toISOString()
    const sendPresentation = params.get('refreshProducts') === '1' || params.get('presentationV') !== presentationVersion
    let presentation: { version: string; storeName: string; banner: string | null; products: Awaited<ReturnType<typeof getIdleDisplayProducts>> } | undefined
    if (sendPresentation) {
      try {
        const row = await prisma.store.findFirst({
          where: { id: storeId, tenantId, status: 'ACTIVE' },
          select: { name: true, updatedAt: true, bannerUrl: true, bannerData: true },
        })
        if (!row) return noStoreJson({ error: 'STORE_INACTIVE' }, { status: 403 })
        presentation = {
          version: row.updatedAt.toISOString(),
          storeName: row.name,
          banner: cleanDisplayImageUrl(row.bannerData ?? row.bannerUrl),
          products: await getIdleDisplayProducts({ tenantId, id: storeId }),
        }
      } catch { /* Return the verified KHQR result so optional presentation can be retried separately. */ }
    }

    return noStoreJson({
      tenantId,
      storeId,
      storeCode: store.code,
      khqrVersion: khqr.version,
      ...(khqr.unchanged ? {} : { khqrImage: cleanDisplayImageUrl(khqr.image) }),
      ...(presentation ? { presentation } : {}),
    })
  })
}
