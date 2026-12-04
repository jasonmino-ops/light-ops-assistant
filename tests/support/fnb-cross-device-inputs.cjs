'use strict'

// Test-only identity for the already-merged cross-device contract. This is not
// a Scope exception, production authorization, or a print execution path.
const { execFileSync } = require('node:child_process')
const { lstatSync, readFileSync } = require('node:fs')
const { dirname, resolve } = require('node:path')
const { readPrintProtectedSourceBaseline } = require('./print-protected-source-baseline.cjs')
const { readLf01aPrintFrozenSuccessor } = require('./lf01a-print-frozen-successor.cjs')
const BASE = 'e4e60ca82ddce4eeb0a3a50c036c8febdd3c8fa7'
const INPUTS = Object.freeze([
  'app/api/orders/[orderNo]/checkout/route.ts',
  'app/api/orders/[orderNo]/cancel/route.ts',
  'app/api/payments/[paymentId]/confirm/route.ts',
  'app/api/payments/[paymentId]/cancel/route.ts',
  'app/api/sales/route.ts',
  'lib/cloud-deferred-http.ts', 'lib/cloud-deferred-sale.ts', 'lib/order-settlement-lock.ts',
  'tests/support/cross-device-pending-sale-contract.cjs',
  'tests/support/native-inventory-payment-contract.cjs',
])
const FNB_PATHS = Object.freeze([
  "app/api/me/route.ts",
  "app/api/dine-in/sessions/[id]/batches/[batchId]/renotify/route.ts",
  "app/api/dine-in/sessions/[id]/kitchen/menu/route.ts",
  "app/api/dine-in/sessions/[id]/kitchen/report/route.ts",
  "app/api/store/settings/route.ts",
  "app/components/WorkModeProvider.tsx",
  "app/desktop/dine-in/components/DiningMealBill.tsx",
  "app/desktop/dine-in/components/DiningProductPicker.tsx",
  "app/desktop/dine-in/page.tsx",
  "app/management/DiningKitchenSettings.tsx",
  "app/management/PrintSettingsPanel.tsx",
  "lib/dine-in/commands.ts",
  "lib/dine-in/i18n.ts",
  "lib/dine-in/menu-print-draft.ts",
  "lib/dine-in/ticket-bundle.ts",
  "lib/dine-in/ticket-renderer.ts",
  "lib/i18n/en.ts",
  "lib/i18n/km.ts",
  "lib/i18n/zh.ts",
  "lib/tablet/queries.ts",
  "prisma/migrations/20261202150000_es_fnb_order_print_enhancement_01/migration.sql",
  "prisma/schema.prisma",
  "scripts/test/manifests/root-core-tests.json",
  "scripts/test/manifests/root-integration-tests.json",
  "tests/cashier-realtime-integration.test.ts",
  "tests/dine-in-m1-contract.test.ts",
  "tests/dine-in-m1-db.test.ts",
  "tests/fnb-cross-device-inputs.test.cjs",
  "tests/fnb-dining-interaction.test.ts",
  "tests/fnb-known-oversized.test.ts",
  "tests/fnb-menu-draft.test.ts",
  "tests/fnb-order-ui.test.ts",
  "tests/support/fnb-cross-device-inputs.cjs",
  "tests/tablet-order-document.test.ts"
])
function readFnbCrossDeviceInputs(root) {
  try {
    root = resolve(root)
    const frozenPrintSources = readLf01aPrintFrozenSuccessor(root) ?? readPrintProtectedSourceBaseline(root)
    if (!frozenPrintSources || frozenPrintSources.blocked) return null
    const git = (...args) => execFileSync('git', ['--no-replace-objects', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args], {
      cwd: root, stdio: ['ignore','pipe','pipe'], timeout: 10000, maxBuffer: 64 * 1024 * 1024,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
    })
    git('merge-base','--is-ancestor',BASE,'origin/main')
    git('merge-base','--is-ancestor',BASE,'HEAD')
    for (const file of INPUTS) {
      const expected = git('show', BASE + ':' + file)
      for (const ref of [BASE, 'origin/main', 'HEAD']) {
        if (!/^100644 blob [a-f0-9]{40}\t/.test(git('ls-tree', ref, '--', file).toString('utf8'))) return null
      }
      if (!/^100644 [a-f0-9]{40} 0\t/.test(git('ls-files', '--stage', '--', file).toString('utf8'))) return null
      for (const ref of ['origin/main:', 'HEAD:', ':']) if (!git('show', ref + file).equals(expected)) return null
      const full = resolve(root, file)
      for (let parent = dirname(full); parent !== root; parent = dirname(parent)) if (!lstatSync(parent).isDirectory() || lstatSync(parent).isSymbolicLink()) return null
      const stat = lstatSync(full)
      if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o111) || !readFileSync(full).equals(expected)) return null
    }
    return { currentPaymentContractKind: 'CROSS_DEVICE_V1', paths: FNB_PATHS }
  } catch { return null }
}
module.exports = { readFnbCrossDeviceInputs, FNB_PATHS }
