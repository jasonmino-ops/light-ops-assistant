import assert from 'node:assert/strict'
import { createHash, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import pg from 'pg'

type Plan = {
  'Node Type': string
  'Relation Name'?: string
  'Actual Rows': number
  'Actual Loops': number
  'Shared Hit Blocks': number
  'Shared Read Blocks': number
  'Rows Removed by Filter'?: number
  Plans?: Plan[]
}

const apiUrl = process.env.LF01A_TEST_API
const databaseUrl = process.env.LF01A_TEST_DATABASE_URL

test('LF-01A real PostgreSQL scope, revision semantics and resource measurement', {
  skip: apiUrl && databaseUrl ? false : 'requires explicit disposable loopback PostgreSQL and candidate HTTP endpoint',
}, async () => {
  assert.ok(apiUrl && databaseUrl)
  const api = new URL(apiUrl)
  const db = new URL(databaseUrl)
  assert.equal(api.hostname, '127.0.0.1')
  assert.equal(api.protocol, 'http:')
  assert.equal(db.hostname, '127.0.0.1')
  assert.equal(db.protocol, 'postgresql:')
  assert.match(db.pathname, /^\/eshop_lf01a(?:_[a-z0-9]+)?$/)
  const connection = new pg.Client({ connectionString: db.href })
  await connection.connect()
  const tenant = `lf01-${randomUUID()}`
  const other = `${tenant}-other`
  const storeCode = `LF01-${randomUUID()}`
  const category = `${tenant}-cat`
  const categoryName = '冷饮 / ភេសជ្ជៈ 🍋 "冷" \\货架\t\n\u0001'
  const fixtureCategories: [string, string, string | null][] = [
    [category, categoryName, null],
    [`${category}-𐀀`, '𐀀 supplementary', category],
    [`${category}-`, 'Private use \uE000', category],
  ]
  const sortId = (n: number) => `${tenant}-${String(n).padStart(6, '0')}`
  const auxBarcode = '6934502301867'
  const sql = (statement: string, values: unknown[] = []) => connection.query(statement, values)
  const response = async (params: Record<string, string> = {}) => {
    const url = new URL('/api/cashier/store', api)
    url.search = new URLSearchParams({ storeCode, ...params }).toString()
    const started = performance.now()
    const result = await fetch(url)
    const text = await result.text()
    assert.equal(result.status, 200)
    return { value: JSON.parse(text), bytes: Buffer.byteLength(text), ms: performance.now() - started }
  }
  const fresh = () => response({ catalog: 'revision', verify: '1' })
  let finished = false
  try {
    assert.equal((await sql('SELECT current_database() AS db')).rows[0].db, db.pathname.slice(1))
    await sql('BEGIN')
    await sql('INSERT INTO "Tenant" (id,name,"updatedAt") VALUES ($1,$1,now()),($2,$2,now())', [tenant, other])
    await sql(`INSERT INTO "Store" (id,code,name,"tenantId","businessType","updatedAt")
      VALUES ($1,$2,'LF01 synthetic',$3,'RETAIL',now())`, [`${tenant}-store`, storeCode, tenant])
    for (const [id, name, parentId] of fixtureCategories) {
      await sql(`INSERT INTO "ProductCategory" (id, name, "parentId", "tenantId", "updatedAt")
        VALUES ($1,$2,$3,$4,now())`, [id, name, parentId, tenant])
    }
    const addProducts = (owner: string, count: number, group: string | null) => sql(`
      INSERT INTO "Product" (id, "tenantId", barcode, name, "sellPrice", "categoryId", "updatedAt")
      SELECT $1 || '-' || lpad(i::text, 6, '0'), $1, 'BAR-' || i, 'Product ' || i, 1.25, $3, now()
      FROM generate_series(1, $2::int) AS items(i)
    `, [owner, count, group])
    await addProducts(tenant, 3062, category)
    await addProducts(other, 27_558, null)
    await sql(`UPDATE "Product" SET "auxEnabled" = true, "auxBarcode" = $2, "auxSellPrice" = 17,
      "auxUnitName" = 'case', "auxConversionFactor" = 24, "imageUrl" = '/img',
      "imageUrls" = '["/img","/other"]' WHERE id = $1`, [sortId(2086), auxBarcode])
    await sql('COMMIT')
    finished = true
    await sql('ANALYZE "Product"')
    await sql('ANALYZE "ProductCategory"')

    const first = await fresh()
    const categoryDigest = createHash('sha256').update(fixtureCategories
      .sort(([a], [b]) => Buffer.compare(Buffer.from(a), Buffer.from(b)))
      .map(row => JSON.stringify(row)).join('\n')).digest('hex')
    assert.equal(first.value.categoryDigest, categoryDigest)
    const warm = await Promise.all(Array.from({ length: 12 }, () => response({ catalog: 'revision' })))
    assert.ok(warm.every(r => r.value.version === first.value.version && r.bytes === first.bytes))
    assert.equal(Object.hasOwn(first.value, 'products'), false)
    await sql(`UPDATE "Product" SET "sellPrice"=2.50 WHERE "tenantId"=$1 AND barcode='BAR-50'`, [other])
    assert.equal((await fresh()).value.version, first.value.version, 'another tenant cannot change the version')

    const changedStart = performance.now()
    await sql('UPDATE "Product" SET "auxSellPrice" = 19 WHERE id = $1', [sortId(2086)])
    const second = await fresh()
    const databaseToUncachedProbeMs = performance.now() - changedStart
    assert.notEqual(second.value.version, first.value.version, 'same timestamp update is detected')
    const exact = await response({ catalog: '1', lookup: auxBarcode })
    assert.equal(exact.value.products.length, 1)
    assert.deepEqual(
      [exact.value.products[0].mainUnitName, exact.value.products[0].auxSellPrice, exact.value.products[0].auxConversionFactor, exact.value.products[0].imageUrls],
      [null, 19, 24, ['/img', '/other']],
    )
    const legacy = await response()
    assert.equal(legacy.value.products.length, 500)
    assert.equal(Object.hasOwn(legacy.value, 'version'), false)
    const all = []
    let bytes = 0
    let pages = 0
    let cursor: string | null = null
    do {
      const page = await response({ catalog: '1', ...(cursor ? { after: cursor } : {}) })
      all.push(...page.value.products)
      bytes += page.bytes
      pages += 1
      cursor = page.value.nextCursor
      if (!cursor) assert.equal(page.value.proof.totalCount, 3062)
    } while (cursor)
    assert.equal(all.length, 3062)
    assert.equal(pages, 16)

    await sql('UPDATE "ProductCategory" SET name = $2 WHERE id = $1', [category, 'Changed category'])
    const third = await fresh()
    assert.notEqual(third.value.version, second.value.version)
    assert.notEqual(third.value.categoryDigest, second.value.categoryDigest)
    await sql('UPDATE "Product" SET status = $2 WHERE id = $1', [sortId(2086), 'DISABLED'])
    const fourth = await fresh()
    assert.notEqual(fourth.value.version, third.value.version)
    assert.deepEqual((await response({ catalog: '1', lookup: auxBarcode })).value.products, [])
    await sql('DELETE FROM "Product" WHERE id=$1', [sortId(50)])
    await sql(`INSERT INTO "Product" (id, "tenantId", barcode, name, "sellPrice", "categoryId", "updatedAt")
      SELECT $2, "tenantId", 'REPLACEMENT', 'Replacement', 1.25, "categoryId", "updatedAt"
      FROM "Product" WHERE id=$1`, [sortId(51), sortId(9999)])
    assert.notEqual((await fresh()).value.version, fourth.value.version)

    const source = readFileSync('app/api/cashier/store/route.ts', 'utf8')
    const probeSql = source.match(/async function readTenantRevision[\s\S]*?\x60([\s\S]*?)\x60/)?.[1]
    assert.ok(probeSql)
    const plan = (await sql(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${probeSql.replaceAll('${tenantId}', '$1')}`, [tenant])).rows[0]['QUERY PLAN'][0] as {
      Plan: Plan; 'Execution Time': number
    }
    const leaves: Plan[] = []
    function visit(node: Plan) {
      if (node['Relation Name']) leaves.push(node)
      node.Plans?.forEach(visit)
    }
    visit(plan.Plan)
    const products = leaves.find(node => node['Relation Name'] === 'Product')
    assert.ok(products)
    assert.match(products['Node Type'], /Index|Bitmap/)
    assert.ok(products['Actual Rows'] + (products['Rows Removed by Filter'] ?? 0) < 3_100)
    const warmTimes = warm.map(r => r.ms).sort((a, b) => a - b)
    console.log(JSON.stringify({
      rowsInDatabase: 30_620, scopedRowsReturned: products['Actual Rows'],
      filteredProductRows: products['Rows Removed by Filter'] ?? 0,
      productScan: products['Node Type'], totalHitBlocks: plan.Plan['Shared Hit Blocks'],
      totalReadBlocks: plan.Plan['Shared Read Blocks'], databaseProbeMs: plan['Execution Time'],
      databaseToUncachedProbeMs, firstProbeBytes: first.bytes,
      warmProbeP50Ms: warmTimes[5], warmProbeMaxMs: warmTimes.at(-1),
      legacy500Bytes: legacy.bytes, fullCatalogBytes: bytes, fullCatalogPages: pages,
    }))
  } finally {
    if (!finished) await sql('ROLLBACK').catch(() => {})
    await sql('DELETE FROM "Product" WHERE "tenantId" IN ($1,$2)', [tenant, other])
    await sql('DELETE FROM "ProductCategory" WHERE "tenantId"=$1 AND "parentId" IS NOT NULL', [tenant])
    await sql('DELETE FROM "ProductCategory" WHERE "tenantId"=$1', [tenant])
    await sql('DELETE FROM "Store" WHERE "tenantId"=$1', [tenant])
    await sql('DELETE FROM "Tenant" WHERE id IN ($1,$2)', [tenant, other])
    await connection.end()
  }
})
