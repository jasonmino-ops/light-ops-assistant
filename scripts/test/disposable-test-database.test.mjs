import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { devNull, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import databaseSafety from './disposable-test-database.cjs'

const { requireDisposableTestDatabase, rootTestEnvironment } = databaseSafety
const local = 'postgresql://fixture@127.0.0.1:55491/light_ops_test?schema=public'

test('known disposable CI and local fixture URL forms are accepted', () => {
  for (const input of [local, 'postgresql://fixture@localhost:5432/light_ops_test?schema=public',
    'postgresql://fixture@[::1]:55491/native_inventory_test_run', 'postgresql://fixture@127.0.0.1:55479/cross_device_defer_test']) {
    assert.equal(requireDisposableTestDatabase(input), input)
  }
})

test('production URLs, unsafe loopback names, query overrides and fallback targets fail before a connection', () => {
  for (const input of ['postgresql://fixture@192.0.2.8:5432/light_ops_test', local.replace('light_ops_test', 'postgres'),
    `${local}&host=192.0.2.8`, `${local}&options=-c%20search_path%3Dpublic`, `${local}&schema=public`,
    local.replace('fixture@', ''), `${local}#fragment`, 'postgresql://fixture@127.0.0.1:55491/light_ops_test?service=remote']) {
    assert.throws(() => requireDisposableTestDatabase(input), /TEST_ENVIRONMENT_BLOCKED/)
  }
  assert.throws(() => rootTestEnvironment({ DATABASE_URL: 'postgresql://fixture@example.invalid/production' }), /TEST_ENVIRONMENT_BLOCKED/)
  assert.throws(() => rootTestEnvironment({ DIRECT_URL: 'postgresql://fixture@example.invalid/production' }), /TEST_ENVIRONMENT_BLOCKED/)
  for (const variable of ['TABLET_TEST_DATABASE_URL', 'CONTROL_FIXTURE_OWNER_URL',
    'NATIVE_INVENTORY_MOBILE_TEST_DATABASE_URL', 'ES_DINE_IN_TEST_DATABASE_URL',
    'ES_H5_ORDER_FULFILLMENT_TEST_DATABASE_URL', 'ES_BUSINESS_TYPE_TEST_DATABASE_URL']) {
    assert.throws(() => rootTestEnvironment({ DATABASE_URL: local, [variable]: `${local}&host=192.0.2.8` }),
      /TEST_ENVIRONMENT_BLOCKED/)
  }
  assert.throws(() => rootTestEnvironment({ VERCEL_ENV: 'production' }), /TEST_ENVIRONMENT_BLOCKED/)
  assert.deepEqual(rootTestEnvironment({ DATABASE_URL: local, PGHOST: 'example.invalid', PGHOSTADDR: '192.0.2.8',
    PGOPTIONS: '-c unsafe', PGSERVICE: 'remote', CUSTOM: 'fixture' }),
  { DATABASE_URL: local, NODE_ENV: 'test', CUSTOM: 'fixture', PGPASSFILE: devNull, DOTENV_CONFIG_PATH: devNull, DOTENV_CONFIG_QUIET: 'true' })
})

test('runtime dotenv configuration cannot hydrate or override a checked database target', t => {
  const dir = mkdtempSync(join(tmpdir(), 'eshop-dotenv-isolation-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const dotenvPath = join(dir, '.env')
  const unsafe = 'postgresql://fixture@localhost/light_ops_test?host=192.0.2.8'
  writeFileSync(dotenvPath, `DATABASE_URL=${unsafe}\nDIRECT_URL=${unsafe}\n`)
  const dotenvConfig = createRequire(import.meta.url).resolve('dotenv/config')
  const read = env => execFileSync(process.execPath, ['--require', dotenvConfig, '-e',
    'process.stdout.write(JSON.stringify([process.env.DATABASE_URL, process.env.DIRECT_URL]))'], {
    cwd: dir, env, encoding: 'utf8',
  })
  const preload = { DOTENV_CONFIG_PATH: dotenvPath, DOTENV_CONFIG_OVERRIDE: 'true', DOTENV_KEY: 'synthetic' }
  assert.equal(read({ DOTENV_CONFIG_PATH: dotenvPath }), JSON.stringify([unsafe, unsafe]))
  assert.equal(read(rootTestEnvironment(preload)), JSON.stringify([null, null]))
  assert.equal(read(rootTestEnvironment({ ...preload, DATABASE_URL: local, DIRECT_URL: local })), JSON.stringify([local, local]))
})

test('the direct write-entry preload runs before dotenv/pg consumers and rejects missing or remote input', t => {
  const dir = mkdtempSync(join(tmpdir(), 'eshop-direct-db-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const unsafe = 'postgresql://fixture@192.0.2.8/light_ops_test'
  const envFile = join(dir, '.env')
  writeFileSync(envFile, `DATABASE_URL=${unsafe}\n`)
  const preload = new URL('./require-test-database.cjs', import.meta.url)
  const dotenv = pathToFileURL(createRequire(import.meta.url).resolve('dotenv/config'))
  const entry = join(dir, 'direct.mjs')
  writeFileSync(entry, `import '${preload}'; import '${dotenv}';
    process.stdout.write(JSON.stringify([process.env.DATABASE_URL, process.env.PGHOST, process.env.PGPASSFILE]))
  `)
  const launch = env => execFileSync(process.execPath, [entry], { cwd: dir, env, encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'] })
  assert.throws(() => launch({ DOTENV_CONFIG_OVERRIDE: 'true' }), /explicit disposable/)
  assert.throws(() => launch({ DATABASE_URL: unsafe }), /explicit disposable/)
  assert.equal(launch({ DATABASE_URL: local, DOTENV_CONFIG_OVERRIDE: 'true', PGHOST: '192.0.2.8',
    PGPASSFILE: '/nonfixture' }), JSON.stringify([local, null, devNull]))
})

test('the dedicated Tablet fixture can omit DATABASE_URL but cannot override the validated host', () => {
  const preload = new URL('./isolate-test-environment.cjs', import.meta.url)
  const run = value => execFileSync(process.execPath,
    ['--require', fileURLToPath(preload), '-e', 'process.stdout.write(process.env.TABLET_TEST_DATABASE_URL)'],
    { env: { TABLET_TEST_DATABASE_URL: value }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const tablet = 'postgresql://fixture@127.0.0.1:55491/tablet_order_test'
  assert.equal(run(tablet), tablet)
  assert.throws(() => run(`${tablet}?host=192.0.2.8`), /TEST_ENVIRONMENT_BLOCKED/)
})
