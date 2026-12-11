import { createHash, createPrivateKey, createPublicKey, randomUUID, sign } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { getContext } from '@/lib/context'
import { getDesktopDeviceContext } from '@/lib/desktop-activation/auth'
import { noStoreJson, withDesktopApiError } from '@/lib/desktop-activation/http'
import { prisma } from '@/lib/prisma'
import { retailCashEnabledFor, retailCashIssuerArchive } from '@/lib/cashier-retail-cash-admission'
import {
  retailCashCatalogDigest, type RetailCashCatalog, type RetailCashGrant,
} from '../../../../desktop/src/main/local-engine/retailCashGrant'

import { retailFrontDomain, type RetailFrontPermit } from '../../../../desktop/src/main/local-engine/retailFrontPermit'

export const runtime = 'nodejs'
const maxProducts = 5_000
const eightHoursMs = 8 * 60 * 60 * 1000

export async function POST(req: NextRequest) {
  return withDesktopApiError(async () => {
    if (!process.env.ESHOP_M1_RETAIL_CASH_ISOLATED_STORE?.trim()) return noStoreJson({ error: 'NOT_FOUND' }, { status: 404 })
    const [device, account] = await Promise.all([getDesktopDeviceContext(req), getContext(req)])
    if (!device.ok) return noStoreJson({ error: device.error }, { status: device.status })
    const scope = device.context
    if (!retailCashEnabledFor(scope.storeId)) return noStoreJson({ error: 'NOT_FOUND' }, { status: 404 })
    if (!account || account.tenantId !== scope.tenantId || account.storeId !== scope.storeId ||
        (account.role !== 'OWNER' && account.role !== 'STAFF')) {
      return noStoreJson({ error: 'M1_CASH_OPERATOR_REQUIRED' }, { status: 403 })
    }
    const keyId = process.env.ESHOP_M1_RETAIL_CASH_ISSUER_KEY_ID?.trim()
    const privateSource = process.env.ESHOP_M1_RETAIL_CASH_PRIVATE_KEY?.trim()
    const publicSource = process.env.ESHOP_M1_RETAIL_CASH_PUBLIC_KEY?.trim()
    if (!keyId || !/^[A-Za-z0-9_-]{1,64}$/.test(keyId) || !privateSource || !publicSource) {
      return noStoreJson({ error: 'M1_CASH_ISSUER_UNAVAILABLE' }, { status: 503 })
    }
    const privateKey = createPrivateKey(privateSource)
    const enrolledKey = createPublicKey(publicSource)
    if (privateKey.asymmetricKeyType !== 'ed25519' ||
        !createPublicKey(privateKey).export({ type: 'spki', format: 'der' })
          .equals(enrolledKey.export({ type: 'spki', format: 'der' }))) {
      return noStoreJson({ error: 'M1_CASH_ISSUER_UNAVAILABLE' }, { status: 503 })
    }
    const rate = Number(req.headers.get('x-eshop-m1-cash-rate'))
    const shiftStart = req.headers.get('x-eshop-m1-shift-start') ?? ''
    const shiftStartedAt = Date.parse(shiftStart)
    if (!Number.isSafeInteger(rate) || rate < 1000 || rate > 10_000 || !Number.isFinite(shiftStartedAt) ||
        new Date(shiftStartedAt).toISOString() !== shiftStart) {
      return noStoreJson({ error: 'M1_CASH_POS_SETTINGS_REQUIRED' }, { status: 400 })
    }
    const hint = req.headers.get('x-eshop-m1-front-endpoint')
    const endpoint = hint && /^[A-Za-z0-9+_:#.,%|= /-]{1,256}$/.test(hint) ? hint : null
    const result = await prisma.$transaction(async tx => {
      const [live] = await tx.$queryRaw<{ now_ms: bigint; expires_ms: bigint }[]>`SELECT
        floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint AS now_ms,
        floor(extract(epoch FROM "tokenExpiresAt" AT TIME ZONE 'UTC') * 1000)::bigint AS expires_ms
        FROM public."DesktopDevice" WHERE id = ${scope.deviceId} AND "tenantId" = ${scope.tenantId}
        AND "storeId" = ${scope.storeId} AND "tokenVersion" = ${scope.tokenVersion}::integer
        AND status = 'ACTIVE' AND "activeSlot" = 'ACTIVE' FOR UPDATE`
      if (!live || live.expires_ms <= live.now_ms) return null
      const member = await tx.userStoreRole.findFirst({ where: { tenantId: scope.tenantId, storeId: scope.storeId,
        userId: account.userId, status: 'ACTIVE', role: account.role,
        user: { status: 'ACTIVE', tenantId: scope.tenantId },
        store: { status: 'ACTIVE', tenant: { status: 'ACTIVE' }, businessType: 'RETAIL', currencyCode: 'USD' },
      }, select: { id: true } })
      if (!member) return null

      const products = await tx.product.findMany({ where: { tenantId: scope.tenantId, status: 'ACTIVE' },
        take: maxProducts + 1, orderBy: { id: 'asc' }, select: {
          id: true, name: true, spec: true, barcode: true, mainUnitName: true, sellPrice: true,
          auxEnabled: true, auxBarcode: true, auxUnitName: true, auxSellPrice: true, auxConversionFactor: true,
        } })
      if (!products.length || products.length > maxProducts) return null
      const rows = products.map(product => {
        const auxiliary = product.auxEnabled && product.auxBarcode && product.auxUnitName &&
          product.auxSellPrice !== null && product.auxConversionFactor !== null && product.auxConversionFactor >= 2
          ? { barcode: product.auxBarcode, unitName: product.auxUnitName,
              unitPriceMinor: Number(product.auxSellPrice.mul(100).toFixed(0)), conversionFactor: product.auxConversionFactor }
          : null
        return { id: product.id, name: product.name, spec: product.spec, mainBarcode: product.barcode,
          mainUnitName: product.mainUnitName?.trim() || '件',
          mainUnitPriceMinor: Number(product.sellPrice.mul(100).toFixed(0)), auxiliary }
      })
      const khrExchangeRate = rate
      const catalog: RetailCashCatalog = {
        tenantId: scope.tenantId, storeId: scope.storeId, currency: 'USD', khrExchangeRate, rows,
        version: createHash('sha256').update(JSON.stringify([khrExchangeRate, rows])).digest('hex'),
      }
      const notBefore = Number(live.now_ms)
      const notAfter = Math.min(Number(live.expires_ms), notBefore + eightHoursMs)
      const id = randomUUID()
      if (shiftStartedAt > notBefore + 120_000) return null
      const shiftId = 'm1:' + createHash('sha256').update(JSON.stringify([scope.tenantId, scope.storeId,
        scope.deviceId, account.userId, shiftStart])).digest('hex')
      const claims: RetailCashGrant = {
        v: 1, purpose: 'RETAIL_CASH', id, tenantId: scope.tenantId, storeId: scope.storeId, deviceId: scope.deviceId,
        tokenVersion: scope.tokenVersion, operatorId: account.userId, shiftId, notBefore, notAfter,
        catalogVersion: catalog.version, catalogDigest: retailCashCatalogDigest(catalog), ruleVersion: 'RET-USD-V1', policyGeneration: 1,
      }
      const [inventory] = await tx.$queryRaw<{ epoch_ms: bigint }[]>`SELECT
        floor(extract(epoch FROM "salesEnabledAt") * 1000)::bigint AS epoch_ms
        FROM public."NativeInventoryStore" WHERE "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId}
        AND "enabledAt" IS NOT NULL AND "currencyCode"='USD'
        AND "salesEnabledAt" <= ${new Date(notBefore).toISOString()}::timestamptz`
      const inventoryEpoch = inventory ? new Date(Number(inventory.epoch_ms)).toISOString() : null
      const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
      const signature = sign(null, Buffer.from('eshop-m1-retail-cash.v1.' + keyId + '.' + payload), privateKey).toString('base64url')
      const signed = keyId + '.' + payload + '.' + signature
      let front: string | null = null
      let frontPermitId: string | null = null
      if (endpoint) {
        const permitId = randomUUID()
        const permitEnd = Math.min(notAfter, notBefore + 30 * 60_000)
        const [resolution] = await tx.$queryRaw<{ owner_epoch: number; reservation_id: string }[]>`SELECT owner_epoch, reservation_id FROM m1_retail_print.reserve_front_for_device(
          ${scope.tenantId}, ${scope.storeId}, ${scope.deviceId}, ${scope.tokenVersion}::integer, ${permitId}::uuid,
          ${endpoint}, ${new Date(permitEnd).toISOString()}::timestamptz
        )`
        if (resolution) {
          frontPermitId = resolution.reservation_id
          const permit: RetailFrontPermit = { purpose:'RETAIL_CASH_FRONT', tenantId:scope.tenantId, storeId:scope.storeId,
            deviceId:scope.deviceId, tokenVersion:scope.tokenVersion, ownerEpoch:resolution.owner_epoch,
            permitId:frontPermitId, endpointKey:endpoint, notBefore, notAfter:permitEnd }
          const body = Buffer.from(JSON.stringify(permit)).toString('base64url')
          front = keyId + '.' + body + '.' +
            sign(null, Buffer.from(retailFrontDomain + '.' + keyId + '.' + body), privateKey).toString('base64url')
        }
      }
      await tx.operationLog.create({ data: {
        id, tenantId: scope.tenantId, storeId: scope.storeId, userId: account.userId,
        actionType: retailCashIssuerArchive, targetType: 'DesktopDevice', targetId: scope.deviceId, status: 'SUCCESS',
        payloadSnapshot: { signed, catalog, inventoryEpoch,
          shiftId, shiftStart, notBefore, frontPermitId, front },
      } })
      return { signed, catalog, serverAt: notBefore, front }
    }, { isolationLevel: 'RepeatableRead' })
    return result ? noStoreJson(result) : noStoreJson({ error: 'M1_CASH_ENROLLMENT_REJECTED' }, { status: 403 })
  })
}
