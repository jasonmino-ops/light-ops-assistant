import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildVersionPayload, assertCurrentReleaseFile, normalizeSha, normalizeEnvironment } from '../lib/release/version'
import { GET } from '../app/api/version/route'

const SHA = 'a'.repeat(40)
const current = {
  schemaVersion: 1,
  releaseId: 'TEST-RELEASE',
  summary: '测试',
  industryScope: ['COMMON'],
  components: { desktop: { stable: '0.3.0', rc: null }, tray: { stable: '0.1.3' } },
  min: { desktop: null, tray: '0.1.3', addon: null },
  paused: [],
}

// 1. 纯函数：webSha 只来自环境变量且必须是完整 SHA
const prod = buildVersionPayload({
  env: { VERCEL_GIT_COMMIT_SHA: SHA.toUpperCase(), VERCEL_GIT_COMMIT_REF: 'release', VERCEL_ENV: 'production' },
  current,
  now: new Date('2026-12-05T00:00:00.000Z'),
})
assert.equal(prod.webSha, SHA)
assert.equal(prod.webShaShort, 'aaaaaaaaa')
assert.equal(prod.webRef, 'release')
assert.equal(prod.environment, 'production')
assert.equal(prod.releaseId, 'TEST-RELEASE')
assert.deepEqual(prod.min, { desktop: null, tray: '0.1.3', addon: null })
assert.equal(prod.generatedAt, '2026-12-05T00:00:00.000Z')

// 2. 本地 / 非法 SHA → null，不抛错
const local = buildVersionPayload({ env: {}, current })
assert.equal(local.webSha, null)
assert.equal(local.webShaShort, null)
assert.equal(local.environment, 'unknown')
assert.equal(normalizeSha('deadbeef'), null)
assert.equal(normalizeSha(undefined), null)
assert.equal(normalizeEnvironment('staging'), 'unknown')

// 3. 返回值不与输入共享可变数组（防止请求间串改）
prod.paused.push('x')
assert.deepEqual(current.paused, [])

// 4. current-release.json 结构校验 fail-closed
assert.throws(() => assertCurrentReleaseFile({ ...current, schemaVersion: 2 }), /CURRENT_RELEASE_SCHEMA_VERSION/)
assert.throws(() => assertCurrentReleaseFile({ ...current, paused: ['a', 1] }), /CURRENT_RELEASE_PAUSED/)
assert.throws(() => assertCurrentReleaseFile({ ...current, industryScope: 'COMMON' }), /CURRENT_RELEASE_INDUSTRY_SCOPE/)
assert.throws(() => assertCurrentReleaseFile(null), /CURRENT_RELEASE_INVALID/)

// 5. 仓库内的实际文件必须可解析，且 P1 约束：min 全为 null（Tray 除外，其 426 协商已在生产运行）
const repoFile = JSON.parse(readFileSync(new URL('../lib/release/current-release.json', import.meta.url), 'utf8'))
const parsed = assertCurrentReleaseFile(repoFile)
assert.equal(parsed.min.desktop, null, 'P1 must not enable desktop min enforcement')
assert.equal(parsed.min.addon, null, 'P1 must not enable addon min enforcement')
assert.deepEqual(parsed.paused, [])
assert.ok(parsed.industryScope.includes('COMMON'))

// 6. 路由：公开、无缓存、不读数据库；payload 不含任何疑似密钥字段
async function checkRoute() {
  const res = await GET()
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  const body = await res.json()
  assert.equal(body.schemaVersion, 1)
  assert.ok('webSha' in body && 'components' in body && 'min' in body && 'paused' in body)
  assert.doesNotMatch(JSON.stringify(body), /(secret|token|password|authorization|DATABASE_URL|DIRECT_URL)/i)
}

// 7. 路由源码静态约束：force-dynamic，且不 import prisma / context
const routeSource = readFileSync(new URL('../app/api/version/route.ts', import.meta.url), 'utf8')
assert.match(routeSource, /export const dynamic = 'force-dynamic'/)
assert.doesNotMatch(routeSource, /lib\/prisma|lib\/context|getContext\(/)

checkRoute().then(() => console.log('api-version: ok'), (error) => { console.error(error); process.exit(1) })
