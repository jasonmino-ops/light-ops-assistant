/**
 * ES-RELEASE-MANAGEMENT-01 P2 ③ — /api/ops/desktop-devices authorization boundary.
 * Runs the actual route in process with signed synthetic sessions. The authorized path is
 * covered by tests/desktop-activation-runtime.test.ts (real database); here we only assert
 * that unauthenticated and ordinary-merchant sessions are refused before any database read.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { NextRequest } from 'next/server'
import { GET } from '../app/api/ops/desktop-devices/route'
import { signSession } from '../lib/session'

function request(session?: string, query = '') {
  return new NextRequest(`http://localhost/api/ops/desktop-devices${query}`, {
    headers: session ? { cookie: `auth-session=${session}` } : undefined,
  })
}

async function expectForbidden(req: NextRequest) {
  const response = await GET(req)
  const body = await response.json()
  assert.equal(response.status, 403)
  assert.deepEqual(body, { error: 'FORBIDDEN' })
}

async function main() {
  await expectForbidden(request())

  const ordinaryOwner = signSession({ tenantId: 'tenant-test', userId: 'owner-test', storeId: 'store-test', role: 'OWNER' })
  await expectForbidden(request(ordinaryOwner))
  await expectForbidden(request(ordinaryOwner, '?storeCode=any'))

  const ordinaryStaff = signSession({ tenantId: 'tenant-test', userId: 'staff-test', storeId: 'store-test', role: 'STAFF' })
  await expectForbidden(request(ordinaryStaff))

  // Static boundary: read-only route, no Store.businessType, no writes, no-store cache.
  const source = readFileSync(new URL('../app/api/ops/desktop-devices/route.ts', import.meta.url), 'utf8')
  assert.match(source, /export const dynamic = 'force-dynamic'/)
  assert.match(source, /hasOpsRole\(opsRole, 'OPS_ADMIN'\)/)
  assert.match(source, /'Cache-Control': 'private, no-store'/)
  assert.doesNotMatch(source, /businessType/)
  assert.doesNotMatch(source, /prisma\.\w+\.(create|update|upsert|delete|updateMany|deleteMany)\(/)
  assert.doesNotMatch(source, /export async function (POST|PUT|PATCH|DELETE)/)

  console.log('ops-desktop-devices-auth.test.ts: PASS')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
