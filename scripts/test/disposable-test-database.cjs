'use strict'

const { devNull } = require('node:os')

// This test-only boundary follows the existing Dine-in/H5 fixture policy:
// explicit PostgreSQL loopback, disposable name, and no connection overrides.
const hosts = new Set(['127.0.0.1', 'localhost', '[::1]'])
const params = new Set(['schema', 'application_name', 'sslmode'])
const disposableName = /^\/[a-z0-9_]*_test(?:_[a-z0-9]+)*$/
const databaseVariables = [
  'DATABASE_URL', 'DIRECT_URL', 'TABLET_TEST_DATABASE_URL', 'CONTROL_FIXTURE_OWNER_URL',
  'NATIVE_INVENTORY_MOBILE_TEST_DATABASE_URL', 'ES_DINE_IN_TEST_DATABASE_URL',
  'ES_H5_ORDER_FULFILLMENT_TEST_DATABASE_URL', 'ES_BUSINESS_TYPE_TEST_DATABASE_URL',
]

function requireDisposableTestDatabase(raw) {
  const blocked = () => new Error('TEST_ENVIRONMENT_BLOCKED: explicit disposable loopback PostgreSQL test database required')
  if (typeof raw !== 'string' || !raw || /[\s\\]/.test(raw)) throw blocked()
  let url
  try {
    url = new URL(raw)
  } catch {
    throw blocked()
  }
  const keys = [...url.searchParams.keys()]
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !hosts.has(url.hostname) ||
      !url.username || url.hash || !disposableName.test(url.pathname) ||
      new Set(keys).size !== keys.length || keys.some(key => !params.has(key)) ||
      (url.searchParams.has('schema') && url.searchParams.get('schema') !== 'public')) {
    throw blocked()
  }
  return url.href
}

function rootTestEnvironment(env) {
  const clean = { ...env, NODE_ENV: 'test' }
  if (clean.VERCEL_ENV) throw new Error('TEST_ENVIRONMENT_BLOCKED: root tests require an isolated non-Vercel environment')
  for (const key of databaseVariables) {
    if (clean[key] !== undefined) clean[key] = requireDisposableTestDatabase(clean[key])
  }
  // Keep fixture-specific variables. Block generic pg fallbacks and stop the
  // runtime's dotenv/config import from adding or overriding a checked URL.
  for (const key of Object.keys(clean)) {
    if (/^(?:DOTENV(?:_KEY$|_CONFIG_)|PG(?:HOST|PORT|DATABASE|USER|PASSWORD|PASSFILE|SERVICE|OPTIONS|SSL))/i.test(key)) {
      delete clean[key]
    }
  }
  clean.PGPASSFILE = devNull
  clean.DOTENV_CONFIG_PATH = devNull
  clean.DOTENV_CONFIG_QUIET = 'true'
  return clean
}

function isolateTestEnvironment() {
  const safe = rootTestEnvironment(process.env)
  for (const key of Object.keys(process.env)) {
    if (!Object.hasOwn(safe, key)) delete process.env[key]
  }
  Object.assign(process.env, safe)
}

module.exports = { isolateTestEnvironment, requireDisposableTestDatabase, rootTestEnvironment }
