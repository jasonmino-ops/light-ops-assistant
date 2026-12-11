import { createPublicKey, randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { prisma } from './prisma'
import recoveryPilot from './v3-print-recovery-pilot.json'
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
type ReceiptScope = Omit<DeviceScope, 'tokenVersion'>
type AdmissionAuthorization = { kind: 'ACTIVE'; tokenVersion: number } |
  { kind: 'RETIRED'; ownerId: string; evidenceRef: string }
type RawReceipt = { contentHash: string; disposition: string; orderNo: string | null; reason: string | null }
type VerifiedArchive = { signed: string; catalog: RetailCashCatalog; inventoryEpoch: string | null; shiftId: string; notBefore: number }
type Outcome = { status: number; result: Record<string, unknown> }

export function retailCashEnabledFor(storeId: string) {
  const pilot = process.env.ESHOP_M1_RETAIL_CASH_ISOLATED_STORE?.trim()
  // These isolated authority paths take device and plane locks in opposite order.
  // Keep M1 opt-in away from the existing V3 recovery pilot.
  return !!pilot && storeId === pilot && storeId !== recoveryPilot.storeId
}

function minor(value: number) {
  return (value / 100).toFixed(2)
}

async function findReceipt(tx: Pick<Prisma.TransactionClient,'$queryRaw'>, scope: ReceiptScope, transactionId: string) {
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

export async function readRetailCashReceipt(scope: ReceiptScope, transactionId: string): Promise<Outcome> {
  const row = await findReceipt(prisma, scope, transactionId)
  return row ? renderReceipt(row) : { status: 404, result: { ok: false, error: 'M1_CASH_NOT_RECORDED' } }
}

function validEpoch(value: unknown, issued: number) {
  if (typeof value !== 'string') return null
  const parsed = new Date(value)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value && parsed.getTime() <= issued ? parsed : null
}

async function verifyHistoricalFact(tx: Prisma.TransactionClient, scope: ReceiptScope, fact: CashFact, acceptedAt: Date,
  authorization: AdmissionAuthorization) {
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
    // For a retired device only the verified archived grant determines the historic credential version.
    // The parsed claim is subsequently covered by Ed25519 verification by verifyRetailCashGrant.
    const version = authorization.kind === 'ACTIVE' ? authorization.tokenVersion :
      Number((JSON.parse(Buffer.from(archive.signed.split('.')[1] ?? '', 'base64url').toString('utf8')) as {tokenVersion?: unknown}).tokenVersion)
    const grant = verifyRetailCashGrant(archive.signed, new Map([[keyId, createPublicKey(key)]]), {
      ...scope, tokenVersion: version, operatorId: fact.operatorId, policyGeneration: 1, confirmedRevoked: false,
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

export function admitRetailCash(scope: DeviceScope, body: string, hash: string, receivedAt: Date): Promise<Outcome> {
  return admitCashFact(scope, body, hash, receivedAt, { kind: 'ACTIVE', tokenVersion: scope.tokenVersion })
}

export function admitRetiredRetailCash(scope: ReceiptScope, body: string, hash: string, receivedAt: Date,
  ownerId: string, evidenceRef: string): Promise<Outcome> {
  return admitCashFact(scope, body, hash, receivedAt, { kind: 'RETIRED', ownerId, evidenceRef })
}

export async function readRetailCashWitness(scope: ReceiptScope, after: string) {
  // Uses the existing composite fact identity index. No cursor or heartbeat write is required.
  return prisma.$queryRaw<Array<{ transactionId: string; fingerprint: string }>>`
    SELECT "transactionId", "contentHash" AS fingerprint
    FROM public."RetailCashAdmission"
    WHERE "tenantId" = ${scope.tenantId} AND "storeId" = ${scope.storeId} AND "deviceId" = ${scope.deviceId}
      AND "transactionId" COLLATE "C" > ${after} AND disposition IN ('ACCEPTED', 'ACCEPTED_WITH_EXCEPTION')
    ORDER BY "transactionId" COLLATE "C" LIMIT 128`
}

async function admitCashFact(scope: ReceiptScope, body: string, hash: string, receivedAt: Date,
  authorization: AdmissionAuthorization): Promise<Outcome> {
  if (typeof body !== 'string' || !digest.test(hash) || Buffer.byteLength(body) > 512_000) {
    return { status: 400, result: { ok: false, error: 'M1_CASH_INVALID_FACT' } }
  }
  let fact: CashFact
  try {
    fact = readStoredCashFact(body, hash, scope)
    if (!original.test(fact.receiptNo) || (authorization.kind === 'RETIRED' && fact.receiptNo !== fact.transactionId)) throw new Error('M1 invalid original receipt namespace')
  } catch {
    return { status: 400, result: { ok: false, error: 'M1_CASH_INVALID_FACT' } }
  }

  return prisma.$transaction(async tx => {
    if (authorization.kind === 'ACTIVE') {
      const [device] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM public."DesktopDevice"
        WHERE id = ${scope.deviceId} AND "tenantId" = ${scope.tenantId} AND "storeId" = ${scope.storeId}
          AND status = 'ACTIVE' AND "activeSlot" = 'ACTIVE' AND "tokenVersion" = ${authorization.tokenVersion}::integer
          AND "tokenExpiresAt" AT TIME ZONE 'UTC' > clock_timestamp() FOR SHARE`
      if (!device) return { status: 403, result: { ok: false, error: 'M1_CASH_DEVICE_STALE' } }
    } else {
      const [device] = await tx.$queryRaw<{ cutoff: string }[]>`SELECT
          to_char(d."revokedAt", 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS cutoff
        FROM public."DesktopDevice" d
        WHERE d.id = ${scope.deviceId} AND d."tenantId" = ${scope.tenantId} AND d."storeId" = ${scope.storeId}
          AND d.status = 'REVOKED' AND d."activeSlot" IS NULL AND d."revokedAt" IS NOT NULL
        FOR SHARE`
      if (!device || fact.occurredAt >= device.cutoff) {
        return { status: 403, result: { ok: false, error: 'M1_CASH_RETIREMENT_CUTOFF' } }
      }
      const [actor] = await tx.$queryRaw<{ id: string }[]>`SELECT u.id
        FROM public."UserStoreRole" m
        JOIN public."User" u ON u.id = m."userId" AND u."tenantId" = m."tenantId"
        JOIN public."Store" s ON s.id = m."storeId" AND s."tenantId" = m."tenantId"
        JOIN public."Tenant" t ON t.id = m."tenantId"
        WHERE m."tenantId" = ${scope.tenantId} AND m."storeId" = ${scope.storeId}
          AND u.id = ${authorization.ownerId} AND m.role = 'OWNER' AND u.role = 'OWNER'
          AND m.status = 'ACTIVE' AND u.status = 'ACTIVE' AND s.status = 'ACTIVE' AND t.status = 'ACTIVE'`
      if (!actor) return { status: 403, result: { ok: false, error: 'M1_CASH_RETIREMENT_OWNER_STALE' } }
    }

    const recorded = await findReceipt(tx, scope, fact.transactionId)
    if (recorded) return renderReceipt(recorded, hash)

    const evidence = await verifyHistoricalFact(tx, scope, fact, receivedAt, authorization)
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
    if (authorization.kind === 'RETIRED') {
      await tx.operationLog.create({ data: {
        tenantId: scope.tenantId, storeId: scope.storeId, userId: authorization.ownerId,
        actionType: 'M1_RETIRED_CASH_ADMITTED', targetType: 'RetailCashAdmission', targetId: owned.id,
        requestId: fact.transactionId, status: 'SUCCESS', message: 'OWNER_RECONCILED_ORIGINAL_CASH',
        payloadSnapshot: { deviceId: scope.deviceId, receiptNo: fact.receiptNo, fingerprint: hash,
          evidenceRef: authorization.evidenceRef, occurredAt: fact.occurredAt },
      } })
    }
    // No Cloud print producer runs on this path. The original identity is kept.
    return renderReceipt({ contentHash: hash, disposition: retention ? 'ACCEPTED_WITH_EXCEPTION' : 'ACCEPTED',
      orderNo: fact.receiptNo, reason: retention })
  })
}
