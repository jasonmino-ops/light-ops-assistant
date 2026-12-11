import { createPublicKey, randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import { recordInventoryOrderCurrency } from './native-inventory/order-currency'
import type { DesktopDeviceContext } from './desktop-activation/auth'
import {
  bindVerifiedRetailCashCatalog, verifyRetailCashGrant, type RetailCashCatalog,
} from '../desktop/src/main/local-engine/retailCashGrant'
import { readStoredCashFact, type CashFact } from '../desktop/src/shared/cashTransaction'

export const retailCashIssuerArchive = 'M1_RETAIL_CASH_GRANT_ISSUED'
export const retailCashTransactionId = /^[A-Za-z0-9._:-]{1,128}$/
const original = /^m1-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/
const digest = /^[a-f0-9]{64}$/
type DeviceScope = Pick<DesktopDeviceContext, 'tenantId' | 'storeId' | 'deviceId' | 'tokenVersion'>
type RawReceipt = { contentHash: string; disposition: string; orderNo: string | null; reason: string | null }
type VerifiedArchive = { signed: string; catalog: RetailCashCatalog; inventoryEpoch: string | null; shiftId: string; notBefore: number }
type Outcome = { status: number; result: Record<string, unknown> }

export function retailCashEnabledFor(storeId: string) {
  const pilot = process.env.ESHOP_M1_RETAIL_CASH_ISOLATED_STORE?.trim()
  return !!pilot && storeId === pilot
}

function minor(value: number) {
  return (value / 100).toFixed(2)
}

async function findReceipt(tx: Pick<Prisma.TransactionClient,'$queryRaw'>, scope: DeviceScope, transactionId: string) {
  const [row] = await tx.$queryRaw<RawReceipt[]>`SELECT "contentHash", disposition, "orderNo", reason
    FROM public."RetailCashAdmission"
    WHERE "tenantId" = ${scope.tenantId} AND "storeId" = ${scope.storeId}
    AND "deviceId" = ${scope.deviceId} AND "transactionId" = ${transactionId}`
  return row
}

function renderReceipt(row: RawReceipt, hash?: string): Outcome {
  if (hash !== undefined && row.contentHash !== hash) {
    return { status: 409, result: { ok: false, error: 'M1_CASH_IDENTITY_CONFLICT' } }
  }
  return { status: 200, result: { ok: true, ...row } }
}

export async function readRetailCashReceipt(scope: DeviceScope, transactionId: string): Promise<Outcome> {
  const row = await findReceipt(prisma, scope, transactionId)
  return row ? renderReceipt(row) : { status: 404, result: { ok: false, error: 'M1_CASH_NOT_RECORDED' } }
}

function validEpoch(value: unknown, issued: number) {
  if (typeof value !== 'string') return null
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value && parsed.getTime() <= issued ? parsed : null
}

async function verifyHistoricalFact(tx: Prisma.TransactionClient, scope: DeviceScope, fact: CashFact, acceptedAt: Date) {
  const keyId = process.env.ESHOP_M1_RETAIL_CASH_ISSUER_KEY_ID?.trim()
  const key = process.env.ESHOP_M1_RETAIL_CASH_PUBLIC_KEY?.trim()
  if (!keyId || !key) return null
  const issuance = await tx.operationLog.findFirst({
    where: { id: fact.grantId, tenantId: scope.tenantId, storeId: scope.storeId, userId: fact.operatorId,
      targetType: 'DesktopDevice', targetId: scope.deviceId, actionType: retailCashIssuerArchive, status: 'SUCCESS' },
    select: { payloadSnapshot: true },
  })
  const archive = issuance?.payloadSnapshot as unknown as VerifiedArchive | null
  if (!archive || typeof archive.signed !== 'string' || archive.shiftId !== fact.shiftId || !archive.catalog) return null
  if (fact.currency !== 'USD') return null
  const occurred = Date.parse(fact.occurredAt)
  try {
    const grant = verifyRetailCashGrant(archive.signed, new Map([[keyId, createPublicKey(key)]]), {
      ...scope, operatorId: fact.operatorId, policyGeneration: 1, confirmedRevoked: false,
      trustedNow: occurred, trustedClockFloor: archive.notBefore, grantNotBeforeFloor: archive.notBefore,
    })
    // The cloud verifies the event against the issuance interval. A live,
    // non-revoked authenticated device is checked separately below.
    const verified = bindVerifiedRetailCashCatalog(archive.catalog, grant)(fact, acceptedAt.getTime())
    return { verified, inventoryEpoch: validEpoch(archive.inventoryEpoch, grant.notBefore) }
  } catch (error) {
    // Every parser error denies admission. Connectivity errors are handled separately by the route.
    return null
  }
}

export async function admitRetailCash(scope: DeviceScope, body: string, hash: string, receivedAt: Date): Promise<Outcome> {
  if (typeof body !== 'string' || !digest.test(hash) || Buffer.byteLength(body) > 512_000) {
    return { status: 400, result: { ok: false, error: 'M1_CASH_INVALID_FACT' } }
  }
  let fact: CashFact
  try {
    fact = readStoredCashFact(body, hash, scope)
    if (!original.test(fact.receiptNo)) throw new Error('M1 invalid original receipt namespace')
  } catch {
    return { status: 400, result: { ok: false, error: 'M1_CASH_INVALID_FACT' } }
  }

  return prisma.$transaction(async tx => {
    const [device] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public."DesktopDevice"
      WHERE id = ${scope.deviceId} AND "tenantId" = ${scope.tenantId} AND "storeId" = ${scope.storeId}
        AND status = 'ACTIVE' AND "activeSlot" = 'ACTIVE' AND "tokenVersion" = ${scope.tokenVersion}::integer
        AND "tokenExpiresAt" AT TIME ZONE 'UTC' > clock_timestamp() FOR SHARE`
    if (!device) return { status: 403, result: { ok: false, error: 'M1_CASH_DEVICE_STALE' } }

    const recorded = await findReceipt(tx, scope, fact.transactionId)
    if (recorded) return renderReceipt(recorded, hash)

    const evidence = await verifyHistoricalFact(tx, scope, fact, receivedAt)
    if (!evidence || evidence.verified.body !== body || evidence.verified.fingerprint !== hash) {
      return { status: 409, result: { ok: false, error: 'M1_CASH_HISTORY_UNVERIFIED' } }
    }

    const store = await tx.store.findFirst({ where: { id: scope.storeId, tenantId: scope.tenantId,
      status: 'ACTIVE', businessType: 'RETAIL' }, select: { currencyCode: true } })
    if (!store) return { status: 403, result: { ok: false, error: 'M1_CASH_SCOPE' } }

    const known = new Set((await tx.product.findMany({ where: {
      id: { in: [...new Set(fact.lines.map(line => line.productId))] }, tenantId: scope.tenantId,
    }, select: { id: true } })).map(p => p.id))
    const retention = fact.lines.some(line => !known.has(line.productId)) ? 'HISTORIC_PRODUCT_MISSING' :
      store.currencyCode !== fact.currency ? 'HISTORIC_CURRENCY_CHANGED' : null
    const occurredAt = new Date(fact.occurredAt)
    const admittedAt = new Date(Math.max(Date.now(), receivedAt.getTime()))
    const ids = fact.lines.map(() => randomUUID())
    const [owned] = await tx.$queryRaw<{ id: string }[]>`INSERT INTO public."RetailCashAdmission" (
        id,"tenantId","storeId","deviceId","transactionId","contentHash","canonicalFact","operatorId","grantId",
        "shiftId","orderNo","occurredAt","receivedAt","admittedAt","inventoryEpoch","currencyCode","saleRecordIds",disposition,reason
      ) VALUES (${randomUUID()},${scope.tenantId},${scope.storeId},${scope.deviceId},${fact.transactionId},${hash},${body},
        ${fact.operatorId},${fact.grantId},${fact.shiftId},${fact.receiptNo},
        ${occurredAt.toISOString()}::timestamptz,${receivedAt.toISOString()}::timestamptz,${admittedAt.toISOString()}::timestamptz,${(store.currencyCode === fact.currency ? evidence.inventoryEpoch?.toISOString() : null) ?? null}::timestamptz,
        ${fact.currency},${ids}::text[],${retention ? 'ACCEPTED_WITH_EXCEPTION' : 'ACCEPTED'},${retention})
      ON CONFLICT DO NOTHING RETURNING id`
    if (!owned) {
      const winner = await findReceipt(tx, scope, fact.transactionId)
      if (!winner) return { status: 409, result: { ok: false, error: 'M1_CASH_RECEIPT_ID_CONFLICT' } }
      return renderReceipt(winner, hash)
    }

    await recordInventoryOrderCurrency(tx, { tenantId: scope.tenantId, storeId: scope.storeId,
      currencyCode: fact.currency, paymentCurrencyCode: fact.currency, kind: 'POS' })
    await tx.paymentIntent.create({ data: {
      tenantId: scope.tenantId, storeId: scope.storeId, operatorUserId: fact.operatorId,
      orderNo: fact.receiptNo, paymentMethod: 'CASH', status: 'PAID',
      amount: minor(fact.totalMinor), paidAt: occurredAt, createdAt: occurredAt,
    } })
    await tx.saleRecord.createMany({ data: fact.lines.map((line, i) => ({
      id: ids[i], tenantId: scope.tenantId, storeId: scope.storeId, operatorUserId: fact.operatorId,
      recordNo: i === 0 ? fact.receiptNo : fact.receiptNo + ':' + (i + 1), orderNo: fact.receiptNo,
      saleType: 'SALE', status: 'COMPLETED', source: 'CASHIER_RETAIL_CASH_M1',
      productId: known.has(line.productId) ? line.productId : null,
      barcode: line.barcode, productNameSnapshot: line.name, specSnapshot: line.spec,
      quantity: minor(line.baseQuantityHundredths), unitPrice: minor(line.unitPriceMinor), lineAmount: minor(line.lineTotalMinor),
      sellingUnitType: line.unit, sellingUnitNameSnapshot: line.unitName,
      sellingQuantity: minor(line.quantityHundredths), sellingConversionFactor: line.conversionFactor,
      createdAt: occurredAt, offlineOrderId: fact.transactionId, offlineDeviceId: scope.deviceId,
      offlineCreatedAtClientTimestamp: occurredAt, offlineSyncedAt: receivedAt, offlineSyncStatus: 'SYNCED',
      inventoryException: retention,
    })) })
    // No Cloud print producer runs on this path. The original identity is kept.
    return renderReceipt({ contentHash: hash, disposition: retention ? 'ACCEPTED_WITH_EXCEPTION' : 'ACCEPTED',
      orderNo: fact.receiptNo, reason: retention })
  })
}
