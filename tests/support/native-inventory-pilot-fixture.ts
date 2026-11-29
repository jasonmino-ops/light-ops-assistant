import assert from 'node:assert/strict'
import type { PrismaClient } from '@prisma/client'

/** Synthetic owner fixture only. Runtime keeps its restricted role. Never
 * delete/rebind a singleton, write admissions or synthesize movements. */
export async function activateIsolatedNativePilot(db: PrismaClient, scope: { tenantId: string; storeId: string }) {
  const url = new URL(process.env.DATABASE_URL ?? 'postgresql://invalid/invalid')
  assert.equal(process.env.NATIVE_INVENTORY_TEST_DATABASE, '1')
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname))
  assert.match(url.pathname, /^\/native_inventory_test_[a-z0-9_]+$/)
  const [prior] = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) FROM native_inventory.sales_pilot`
  assert.equal(prior.count, BigInt(0), 'each pilot scenario needs its own disposable migrated database')
  const enable = () => db.$executeRaw`UPDATE "NativeInventoryStore" SET "salesEnabledAt"=clock_timestamp()
    WHERE "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId}`
  await assert.rejects(enable(), /approved non-Sheets pilot/)
  const sheets = await db.store.create({ data: { tenantId: scope.tenantId, name: 'Synthetic Sheets exclusion fixture', code: 'ST883DC00C' } })
  await db.$executeRaw`INSERT INTO native_inventory.sales_pilot(pilot_store_id,sheets_store_id) VALUES (${scope.storeId},${sheets.id})`
  await assert.rejects(db.$executeRaw`DELETE FROM native_inventory.sales_pilot`, /binding is immutable/)
  await assert.rejects(db.$executeRaw`UPDATE native_inventory.sales_pilot SET pilot_store_id=${sheets.id}`, /binding is immutable/)
  await enable()
  // TIMESTAMP(3) may round activation a fraction of a millisecond ahead of
  // wall time. Wait for the real chosen epoch, never backdate it or admissions.
  let ready = false
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const [clock] = await db.$queryRaw<{ ready: boolean }[]>`SELECT clock_timestamp()>"salesEnabledAt" AS ready
      FROM "NativeInventoryStore" WHERE "tenantId"=${scope.tenantId} AND "storeId"=${scope.storeId}`
    if (clock.ready) { ready = true; break }
    await new Promise(resolve => setTimeout(resolve, 2))
  }
  assert.equal(ready, true)
}
