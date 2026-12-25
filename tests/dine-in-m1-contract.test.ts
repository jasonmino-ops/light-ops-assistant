import { readCrossDevicePendingSaleSuccessor } from '../scripts/governance/es-cross-device-pending-sale-01.cjs'
import { readLocalFirstRecoveryInputs } from './support/local-first-recovery-inputs.cjs'
import { readFnbCrossDeviceInputs } from './support/fnb-cross-device-inputs.cjs'
import { assertCloudDeferredServiceExclusions } from './support/cross-device-pending-sale-contract.cjs'
/**
 * ES-DINE-IN-01 M1 — rules that hold without a database: the pure kitchen-notice
 * logic, wording completeness, and the structural boundaries of the module
 * (what it must never import, write or store). Behaviour against PostgreSQL lives
 * in tests/dine-in-m1-db.test.ts.
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { DiningReadRequests } from '../app/desktop/dine-in/readRequests'
import {
  DINING_NOTICE_REPORT_OUTCOMES,
  DINING_NOTICE_TTL_MS,
  bridgeResultToReportOutcome,
  deriveDiningNoticeStatus,
  diningNoticeDeliverable,
  diningNoticeStale,
  diningNoticePrintOrderNo,
  kitchenAwareness,
  type DiningNoticeEvidence,
  type DiningNoticeStatus,
} from '../lib/dine-in/kitchen-notice'
import { DINING_ERROR_CODES, DINING_TEXT, diningErrorText, diningText, fill, noticeStatusText } from '../lib/dine-in/i18n'
import { TRANSFER_ERROR_CODES, TRANSFER_WORDS, transferErrorText, transferText } from '../lib/dine-in/transfer-i18n'
import { diningNoticeHeading, renderDiningKitchenNoticeHtml, type DiningNoticeContent } from '../lib/dine-in/ticket-renderer'
import { DiningCommandError, money, parseMoney, requestDigest, requireRequestKey } from '../lib/dine-in/types'
import { canonicalV3PrintEffectKey } from '../lib/v3-print-identity'

const root = process.cwd()
const read = (file: string) => fs.readFileSync(path.join(root, file), 'utf8')
function files(dir: string): string[] {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(path.join(dir, entry.name)) : [path.join(dir, entry.name)])
}
const moduleFiles = [...files('lib/dine-in'), ...files('app/api/dine-in'), ...files('app/desktop/dine-in')]
const moduleSource = new Map(moduleFiles.map((file) => [file, read(file)]))

function usesAdmittedCloudDeferredCheckout() {
  if (readCrossDevicePendingSaleSuccessor(root) ||
      readLocalFirstRecoveryInputs(root)?.currentPaymentContractKind === 'CROSS_DEVICE_V1' ||
      readFnbCrossDeviceInputs(root)?.currentPaymentContractKind === 'CROSS_DEVICE_V1') return true

  // The already-admitted payment boundary can be checked without requiring the
  // unrelated cashier and records pages to match their former print baseline.
  const admitted = 'e4e60ca82ddce4eeb0a3a50c036c8febdd3c8fa7'
  const inputs = [
    'app/api/orders/[orderNo]/checkout/route.ts',
    'app/api/orders/[orderNo]/cancel/route.ts',
    'app/api/payments/[paymentId]/confirm/route.ts',
    'app/api/payments/[paymentId]/cancel/route.ts',
    'app/api/sales/route.ts',
    'lib/cloud-deferred-http.ts',
    'lib/cloud-deferred-sale.ts',
    'lib/order-settlement-lock.ts',
    'tests/support/cross-device-pending-sale-contract.cjs',
    'tests/support/native-inventory-payment-contract.cjs',
  ]
  const git = (...args: string[]) => execFileSync('git', ['--no-replace-objects', '--literal-pathspecs', ...args], {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000,
    env: { NODE_ENV: 'test', PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
      GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' },
  })
  const main = 'refs/remotes/origin/main'
  try {
    git('merge-base', '--is-ancestor', admitted, main)
    git('merge-base', '--is-ancestor', admitted, 'HEAD')
    if (!git('show', `${main}:${inputs[0]}`).equals(git('show', `${admitted}:${inputs[0]}`))) return false
  } catch {
    return false
  }

  // ES-FNB-SETTLEMENT-01 admitted one replacement sales route for FOOD refunds.
  // All other payment inputs still have to match the original admitted contract.
  const salesPath = 'app/api/sales/route.ts'
  const salesMerge = '9bfce3b848145cc4e71bc81d46ed1ed7af65c311'
  const settlementAdmission = 'bfad50ad6058701f5d183339beab0da14bca0cff'
  const settlementRebind = '76d3af6c67c28e419cc1b4ca451ee5988a18cf60'
  const settlementRecord = 'docs/change-gates/ES-FNB-SETTLEMENT-01-FINAL-ADMISSION.json'
  const salesBefore = git('show', `${admitted}:${salesPath}`)
  let admittedSales = salesBefore
  if (git('merge-base', salesMerge, main).toString().trim() === salesMerge) {
    for (const ref of [main, 'HEAD']) git('merge-base', '--is-ancestor', salesMerge, ref)
    git('merge-base', '--is-ancestor', admitted, salesMerge)
    assert.equal(git('rev-parse', `${salesMerge}^1`).toString().trim(), settlementAdmission)
    const record = git('show', `${settlementAdmission}:${settlementRecord}`)
    // PR #210 changed the seven release identity fields. Keep comparing the
    // entire record to its exact approved Git object.
    const binding = git('merge-base', settlementRebind, main).toString().trim() === settlementRebind
      ? settlementRebind
      : settlementAdmission
    git('merge-base', '--is-ancestor', binding, 'HEAD')
    const approvedRecord = git('show', `${binding}:${settlementRecord}`)
    assert.ok(git('show', `${main}:${settlementRecord}`).equals(approvedRecord),
      'Settlement version binding must match the exact approved record')
    const approval = JSON.parse(approvedRecord.toString())
    if (binding === settlementRebind) {
      const original = JSON.parse(record.toString())
      const restored = { ...approval, release: { ...approval.release }, standby: { ...approval.standby } }
      const identityFields = [
        ['release', ['base', 'source', 'commit', 'tree']],
        ['standby', ['commit', 'parent', 'tree']],
      ] as const
      assert.equal(JSON.stringify(approval, null, 2) + '\n', approvedRecord.toString())
      for (const [section, keys] of identityFields) {
        for (const key of keys) {
          assert.match(restored[section][key], /^[a-f0-9]{40}$/)
          assert.notEqual(restored[section][key], original[section][key])
          restored[section][key] = original[section][key]
        }
      }
      assert.equal(JSON.stringify(restored, null, 2) + '\n', record.toString(),
        'PR #210 may change only the seven settlement version fields')
    }
    assert.equal(approval.taskId, 'ES-FNB-SETTLEMENT-01')
    assert.equal(approval.approvedBy, 'Founder')
    assert.equal(approval.status, 'ENGINEERING_ADMISSION_APPROVED')
    assert.equal(approval.sales.path, salesPath)
    assert.equal(approval.sales.productionPreimageSha256, createHash('sha256').update(salesBefore).digest('hex'))
    admittedSales = git('show', `${salesMerge}:${salesPath}`)
    const salesAfterHash = createHash('sha256').update(admittedSales).digest('hex')
    assert.equal(approval.sales.mainPostimageSha256, salesAfterHash)
    assert.equal(approval.mainProductFiles[salesPath], salesAfterHash)
  }

  for (const file of inputs) {
    const original = git('show', `${admitted}:${file}`)
    const expected = file === salesPath ? admittedSales : original
    for (const ref of [admitted, main, 'HEAD']) {
      assert.match(git('ls-tree', ref, '--', file).toString(), /^100644 blob [a-f0-9]{40}\t/, file)
      assert.ok(git('show', `${ref}:${file}`).equals(ref === admitted ? original : expected), `${file}: ${ref} must preserve the admitted payment bytes`)
    }
    assert.match(git('ls-files', '--stage', '--', file).toString(), /^100644 [a-f0-9]{40} 0\t/, file)
    assert.match(git('ls-files', '-v', '--', file).toString(), /^H /, file)
    assert.ok(git('show', `:${file}`).equals(expected), `${file}: staged payment bytes differ`)
    const disk = path.join(root, file)
    assert.equal(fs.realpathSync(disk), path.join(fs.realpathSync(root), file), file)
    const stat = fs.lstatSync(disk)
    assert.ok(stat.isFile() && !(stat.mode & 0o111), file)
    assert.ok(fs.readFileSync(disk).equals(expected), `${file}: working payment bytes differ`)
  }
  return true
}

/** Execute the actual page callbacks, with controlled network/state ports, without a browser or DB. */
function diningReadsFixture() {
  const source = moduleSource.get('app/desktop/dine-in/page.tsx')!
  const tree = ts.createSourceFile('page.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const callbacks = new Map<string, string>()
  let boot = ''
  let menuCatalog = ''
  const walk = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isCallExpression(node.initializer) &&
      node.initializer.expression.getText(tree) === 'useCallback') callbacks.set(node.name.text, node.initializer.arguments[0].getText(tree))
    if (ts.isCallExpression(node) && node.expression.getText(tree) === 'useEffect' && node.arguments[0]?.getText(tree).includes('void loadGate(storeCode)')) boot = node.arguments[0].getText(tree)
    if (ts.isCallExpression(node) && node.expression.getText(tree) === 'useEffect' && node.arguments[0]?.getText(tree).includes('return subscribeCashierCatalog(scope.code')) menuCatalog = node.arguments[0].getText(tree)
    ts.forEachChild(node, walk)
  }
  walk(tree)
  const ref = <T>(current: T) => ({ current })
  const state: Record<string, unknown> = { meal: null, catalog: null, gate: null, tables: null }
  const requests: { code: string; path: string; body?: unknown; resolve: (result: unknown) => void }[] = []
  const catalogs: { code: string; emit: (result: unknown) => void; stopped: boolean }[] = []
  let headers: Record<string, string> = { 'x-pos-device-id': 'synthetic-device-a', 'x-pos-device-token': 'synthetic-token-a' }
  const env: Record<string, any> = {
    mounted: ref(true), storeCodeRef: ref('store-a'), readScope: ref(null), gateEpoch: ref(0), gateIdentity: ref(null),
    mealEpoch: ref(0), tablesEpoch: ref(0), recoverPages: ref(1), shownRecoverable: ref(0), tablesBusy: ref('idle'),
    viewRef: ref({ kind: 'bill', mealId: 'meal-a' }), mealRef: ref(null), readRequests: ref(new DiningReadRequests()), menuCatalogEnabled: true,
    refreshTablesRef: ref(null), storeCode: 'store-a', lang: 'zh', online: true, canResolveVoid: true,
    posDeviceHeaders: () => headers, diningText: () => ({ catalogFailed: 'catalog-failed' }),
    api: (code: string, path: string, body?: unknown) => new Promise((resolve) => requests.push({ code, path, body, resolve })),
    subscribeCashierCatalog: (code: string, emit: (value: unknown) => void) => {
      const subscription = { code, emit, stopped: false }
      catalogs.push(subscription)
      return () => { subscription.stopped = true }
    },
  }
  for (const name of ['Meal', 'Catalog', 'Gate', 'GateProblem', 'Tables', 'Recoverable', 'Notice', 'View', 'Receipt', 'Dialog']) {
    const key = name[0].toLowerCase() + name.slice(1)
    env[`set${name}`] = (value: unknown) => { state[key] = typeof value === 'function' ? value(state[key]) : value }
  }
  const context = vm.createContext(env)
  const evaluate = (expression: string) => {
    const js = ts.transpileModule(`globalThis.__callback = ${expression}`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
    vm.runInContext(js, context)
    return env.__callback
  }
  for (const name of ['isCurrentScope', 'resetReadScope', 'loadGate', 'refreshTables', 'applyMeal', 'refreshMeal', 'showTables', 'showMeal', 'submitManualVoidResolution']) {
    assert.ok(callbacks.has(name), `actual callback ${name}`)
    env[name] = evaluate(callbacks.get(name)!)
  }
  env.refreshTablesRef.current = env.refreshTables
  env.resetReadScope('store-a')
  return { env, state, requests, catalogs, boot: () => evaluate(boot)(), enterMenu: () => evaluate(menuCatalog)(), headers: (next: Record<string, string>) => { headers = next } }
}

const finishReads = async () => { for (let i = 0; i < 8; i += 1) await Promise.resolve() }
const mealRead = (version: number, mealId = 'meal-a') => ({ kind: 'ok', data: { meal: { mealId, version, state: 'OPEN' } } })

test('manual void confirmation leaves other reminders visible and ignores an older table response', async () => {
  const f = diningReadsFixture()
  const entry = { mealId: 'meal-a', voidNoticeSeqs: [6, 8], voidNoticeBatchIds: { 6: 'batch-six', 8: 'batch-eight' } }
  const other = { mealId: 'meal-b', voidNoticeSeqs: [6], voidNoticeBatchIds: { 6: 'other-six' } }
  const list = (items: unknown[]) => ({ kind: 'ok', data: { tables: [], recoverable: { items, hasMore: false } } })
  const snapshot = () => JSON.parse(JSON.stringify(f.state.recoverable)).items.map((item: typeof entry) => [item.mealId, item.voidNoticeSeqs])
  const pending = [['meal-a', [6, 8]], ['meal-b', [6]]]
  const remaining = [['meal-a', [8]], ['meal-b', [6]]]
  f.env.setRecoverable({ items: [entry, other], hasMore: false })
  const before = f.env.refreshTables('store-a')
  const command = { kind: 'resolveVoid', entry, seq: 6, phase: 'idle' }
  const attempt = f.env.submitManualVoidResolution(command)
  assert.equal(f.requests[1].path, 'sessions/meal-a/void-notice-resolution')
  assert.deepEqual(JSON.parse(JSON.stringify(f.requests[1].body)), { batchId: 'batch-six', confirmed: true })
  assert.deepEqual(snapshot(), pending)
  f.requests[1].resolve({ kind: 'unknown' })
  await attempt
  assert.deepEqual(snapshot(), pending)
  assert.equal((f.state.dialog as { phase: string }).phase, 'unknown')

  const retry = f.env.submitManualVoidResolution(f.state.dialog)
  f.requests[2].resolve({ kind: 'ok', data: { batchId: 'batch-six', seq: 6 } })
  await retry
  assert.deepEqual(snapshot(), remaining)
  f.requests[0].resolve(list([entry, other]))
  await before
  assert.deepEqual(snapshot(), remaining)
  f.requests[3].resolve(list([{ ...entry, voidNoticeSeqs: [8] }, other]))
  await finishReads()
  assert.deepEqual(snapshot(), remaining)
})

test('notice state: every combination of page report and print-job evidence', () => {
  const state = (reportedOutcome: string | null, evidence: DiningNoticeEvidence, extra: Partial<Parameters<typeof deriveDiningNoticeStatus>[0]> = {}) =>
    deriveDiningNoticeStatus({ required: true, claimed: true, withdrawn: false, deliverable: true, stale: false, reportedOutcome, evidence, ...extra })

  assert.equal(state(null, null, { required: false }), 'NOT_REQUIRED')
  assert.equal(state(null, null, { claimed: false }), 'PENDING_SUBMIT')
  assert.equal(state(null, null, { claimed: false, withdrawn: true }), 'WITHDRAWN')
  assert.equal(state(null, null, { claimed: false, deliverable: false }), 'NOT_NOTIFIED_SETTLED')
  // Claimed and silent: nobody can say what happened.
  assert.equal(state(null, null), 'UNKNOWN')
  assert.equal(state(null, 'AMBIGUOUS'), 'UNKNOWN')

  const sent = ['CROSSED'], notSent = ['FAILED_NOT_CROSSED', 'BRIDGE_UNAVAILABLE', 'RENDER_FAILED']
  for (const outcome of DINING_NOTICE_REPORT_OUTCOMES) {
    const expected: Record<string, DiningNoticeStatus> = sent.includes(outcome)
      // The page saying "sent" proves nothing: without a print job row that says printed, it stays unknown.
      ? { none: 'UNKNOWN', PRINTED: 'SENT', DEFINITELY_NOT_PRINTED: 'UNKNOWN', AMBIGUOUS: 'UNKNOWN' }
      : notSent.includes(outcome)
        ? { none: 'NOT_SENT', PRINTED: 'SENT', DEFINITELY_NOT_PRINTED: 'NOT_SENT', AMBIGUOUS: 'UNKNOWN' }
        // Every refusal, fallback, hold and oddity stays unknown unless the job row is conclusive.
        : { none: 'UNKNOWN', PRINTED: 'SENT', DEFINITELY_NOT_PRINTED: 'NOT_SENT', AMBIGUOUS: 'UNKNOWN' }
    assert.equal(state(outcome, null), expected.none, outcome)
    for (const evidence of ['PRINTED', 'DEFINITELY_NOT_PRINTED', 'AMBIGUOUS'] as const) {
      assert.equal(state(outcome, evidence), expected[evidence], `${outcome} + ${evidence}`)
    }
  }
  // Once the meal is no longer open a claimed notice keeps its derived state.
  assert.equal(state('CROSSED', 'PRINTED', { deliverable: false }), 'SENT')
  assert.equal(state('CROSSED', null, { deliverable: false }), 'UNKNOWN')
  // SENT has exactly one source: the print job row. No page report produces it, with or without a row that says otherwise.
  for (const outcome of [null, ...DINING_NOTICE_REPORT_OUTCOMES]) {
    for (const evidence of [null, 'DEFINITELY_NOT_PRINTED', 'AMBIGUOUS'] as const) assert.notEqual(state(outcome, evidence), 'SENT', `${outcome} + ${evidence}`)
    assert.equal(state(outcome, 'PRINTED'), 'SENT', `${outcome} + PRINTED`)
  }
  // A notice nobody took in time is stale: never "pending" again, and certainly not sent. Staleness never touches a taken notice.
  assert.equal(state(null, null, { claimed: false, stale: true }), 'NOT_SENT')
  assert.equal(state(null, null, { claimed: false, stale: true, deliverable: false }), 'NOT_NOTIFIED_SETTLED')
  assert.equal(state(null, null, { claimed: false, stale: true, withdrawn: true }), 'WITHDRAWN')
  assert.equal(state('CROSSED', 'PRINTED', { stale: true }), 'SENT')
  assert.equal(state(null, null, { stale: true }), 'UNKNOWN')
  const created = new Date('2026-10-10T00:00:00.000Z')
  assert.deepEqual(
    [0, DINING_NOTICE_TTL_MS, DINING_NOTICE_TTL_MS + 1, 48 * 60 * 60 * 1000].map((age) => diningNoticeStale(created, new Date(created.getTime() + age))),
    [false, false, true, true],
  )
})

test('bridge answers map onto the closed report set; page-only outcomes cannot be forged by the bridge', () => {
  assert.equal(bridgeResultToReportOutcome({ status: 'CROSSED', admission: 'DURABLY_ACCEPTED' }), 'CROSSED')
  assert.equal(bridgeResultToReportOutcome({ status: 'FAILED_NOT_CROSSED' }), 'FAILED_NOT_CROSSED')
  assert.equal(bridgeResultToReportOutcome({ status: 'HELD', admission: 'DURABLY_ACCEPTED' }), 'HELD')
  assert.equal(bridgeResultToReportOutcome({ status: 'NOT_EXECUTED', reason: 'EXISTING_NON_EXECUTABLE' }), 'NOT_EXECUTED')
  assert.equal(bridgeResultToReportOutcome({ status: 'V2_FALLBACK_REQUIRED', reason: 'V3_RUNTIME_UNAVAILABLE' }), 'V2_FALLBACK_REQUIRED')
  assert.equal(bridgeResultToReportOutcome({ status: 'EXECUTION_RECORDED_REPORT_PENDING', execution: { status: 'CROSSED' } }), 'CROSSED')
  assert.equal(bridgeResultToReportOutcome({ status: 'EXECUTION_RECORDED_REPORT_PENDING', execution: { status: 'CROSSING_UNKNOWN' } }), 'CROSSING_UNKNOWN')
  assert.equal(bridgeResultToReportOutcome({ status: 'EXECUTION_RECORDED_REPORT_PENDING' }), 'UNRECOGNIZED')
  for (const odd of [null, undefined, 'CROSSED', 42]) assert.equal(bridgeResultToReportOutcome(odd), 'NO_RESPONSE')
  for (const odd of [{}, { status: 'SOMETHING_NEW' }, { admission: 'DURABLY_ACCEPTED' }]) assert.equal(bridgeResultToReportOutcome(odd), 'UNRECOGNIZED')
  // Outcomes that mean "the page never called the bridge" cannot come out of a bridge answer.
  for (const status of ['BRIDGE_UNAVAILABLE', 'RENDER_FAILED', 'SUBMIT_THREW', 'NO_RESPONSE']) {
    assert.equal(bridgeResultToReportOutcome({ status }), 'UNRECOGNIZED')
  }
})

test('kitchen awareness across a notice and its manual re-notifications', () => {
  assert.equal(kitchenAwareness([]), 'NEVER_TOLD')
  assert.equal(kitchenAwareness(['PENDING_SUBMIT']), 'NEVER_TOLD')
  assert.equal(kitchenAwareness(['WITHDRAWN', 'NOT_REQUIRED', 'NOT_NOTIFIED_SETTLED']), 'NEVER_TOLD')
  assert.equal(kitchenAwareness(['NOT_SENT']), 'NOT_SENT')
  assert.equal(kitchenAwareness(['NOT_SENT', 'NOT_SENT', 'PENDING_SUBMIT']), 'NOT_SENT')
  assert.equal(kitchenAwareness(['NOT_SENT', 'UNKNOWN']), 'UNKNOWN')
  assert.equal(kitchenAwareness(['UNKNOWN', 'SENT']), 'SENT')
  assert.equal(kitchenAwareness(['NOT_SENT', 'SENT']), 'SENT')
})

test('print identity fits the existing contract slot; notices expire in thirty minutes', () => {
  const orderNo = diningNoticePrintOrderNo('S-20261010-MAIN-0007', 3)
  assert.equal(orderNo, 'S-20261010-MAIN-0007.3')
  assert.equal(canonicalV3PrintEffectKey(orderNo, 'KITCHEN'), 'cashier-network-v2:S-20261010-MAIN-0007.3:KITCHEN')
  assert.notEqual(diningNoticePrintOrderNo('S-1', 12), diningNoticePrintOrderNo('S-11', 2))
  assert.equal(DINING_NOTICE_TTL_MS, 30 * 60 * 1000)
})

test('request key, digest and money helpers', () => {
  assert.equal(requireRequestKey('di-0123456789'), 'di-0123456789')
  for (const bad of ['short', '', ' di-0123456789', 'has space 123', 'x'.repeat(129), null, 12345678]) {
    assert.throws(() => requireRequestKey(bad), (error: unknown) => error instanceof DiningCommandError && error.code === 'REQUEST_KEY_REQUIRED' && error.status === 400)
  }
  assert.equal(requestDigest({ b: 2, a: [{ y: 1, x: 2 }], skip: undefined }), requestDigest({ a: [{ x: 2, y: 1 }], b: 2 }))
  assert.notEqual(requestDigest({ a: [1, 2] }), requestDigest({ a: [2, 1] }))
  assert.match(requestDigest({}), /^[0-9a-f]{64}$/)
  assert.equal(money('3.5'), '3.50')
  assert.equal(money(0), '0.00')
  assert.equal(parseMoney('8.20')!.toFixed(2), '8.20')
  for (const bad of [8.2, '8.200', '-1.00', '1e3', '', ' 8.20', '8,20', null]) assert.equal(parseMoney(bad), null)

})

test('wording: three complete languages with matching placeholders', () => {
  const keys = Object.keys(DINING_TEXT.zh) as (keyof typeof DINING_TEXT.zh)[]
  for (const lang of ['zh', 'en', 'km'] as const) {
    assert.deepEqual(Object.keys(DINING_TEXT[lang]).sort(), [...keys].sort(), lang)
    for (const key of keys) {
      const value = DINING_TEXT[lang][key]
      assert.ok(typeof value === 'string' && value.trim().length > 0, `${lang}.${key}`)
      // Nothing shown to staff may assert that the kitchen has received, seen or confirmed a notice; the system only has
      // sending evidence. (Saying that this is NOT known, and asking a person to check, is allowed.)
      assert.doesNotMatch(value, /厨房已(确认|收到|知晓|接单)|已(确认)?送达厨房|确认送达|kitchen (has|have) (confirmed|received|acknowledged)|kitchen confirmed|(was|were|been) (delivered to|received by) the kitchen|ផ្ទះបាយបានបញ្ជាក់/i, `${lang}.${key}`)
      assert.deepEqual((value.match(/\{\w+\}/g) ?? []).sort(), (DINING_TEXT.zh[key].match(/\{\w+\}/g) ?? []).sort(), `${lang}.${key} placeholders`)
    }
  }
  // Khmer is Khmer and Chinese is Chinese for the phrases an operator must not misread.
  for (const key of ['entryNew', 'checkout', 'clearTable', 'kitchenConfirmLabel', 'renotifyDuplicateWarn', 'payUnknown', 'ticketVoid'] as const) {
    assert.match(DINING_TEXT.km[key], /[ក-៿]/, key)
    assert.match(DINING_TEXT.zh[key], /[一-鿿]/, key)
    assert.doesNotMatch(DINING_TEXT.en[key], /[ក-៿一-鿿]/, key)
  }
  assert.equal(diningText('fr'), DINING_TEXT.zh)
  assert.equal(fill('第 {n} 批 {missing}', { n: 3 }), '第 3 批 ')
  const statuses: DiningNoticeStatus[] = ['NOT_REQUIRED', 'PENDING_SUBMIT', 'WITHDRAWN', 'NOT_NOTIFIED_SETTLED', 'SENT', 'NOT_SENT', 'UNKNOWN']
  for (const lang of ['zh', 'en', 'km']) for (const status of statuses) assert.ok(noticeStatusText(lang, status).length > 0)
  // "Sent" never claims paper or that the kitchen knows.
  assert.match(noticeStatusText('zh', 'SENT'), /不代表/)
  assert.match(noticeStatusText('en', 'SENT'), /not guaranteed/)
  for (const lang of ['zh', 'en', 'km']) {
    assert.notEqual(diningErrorText(lang, 'BILL_CHANGED'), diningErrorText(lang, 'NO_SUCH_CODE'))
    assert.match(diningErrorText(lang, 'NO_SUCH_CODE'), /NO_SUCH_CODE/)
  }
  // Refusal wording exists for the same codes in every language …
  assert.deepEqual([...DINING_ERROR_CODES.en].sort(), [...DINING_ERROR_CODES.zh].sort())
  assert.deepEqual([...DINING_ERROR_CODES.km].sort(), [...DINING_ERROR_CODES.zh].sort())
  // … and for every refusal the server can send, except malformed-request codes the page cannot produce.
  const server = ['lib/dine-in/commands.ts', 'lib/dine-in/eligibility.ts', 'lib/dine-in/types.ts', 'lib/dine-in/http.ts', ...moduleFiles.filter((file) => file.endsWith('route.ts'))].map(read).join('\n')
  const thrown = [...new Set([...server.matchAll(/DiningCommandError\('([A-Z0-9_]+)'/g)].map((match) => match[1]))]
  assert.ok(thrown.length > 40)
  // ES-DINE-IN-TABLE-TRANSFER-01 keeps its own refusal wording beside the frozen dictionary.
  assert.deepEqual(thrown.filter((code) => !DINING_ERROR_CODES.zh.includes(code) && !TRANSFER_ERROR_CODES.includes(code)).sort(), [
    'BATCH_TYPE_INVALID', 'EXPECTED_AMOUNT_REQUIRED', 'EXPECTED_VERSION_REQUIRED', 'INVALID_JSON', 'MEAL_CHANGED', 'MISSING_STORE_CODE', 'NOTICE_NOT_CLAIMED',
    'NOTICE_OUTCOME_INVALID', 'ORDER_ITEMS_REQUIRED', 'PAYMENT_METHOD_INVALID', 'REQUEST_KEY_REQUIRED', 'SESSION_ACTION_INVALID',
    'TABLE_ACTIVE_INVALID', 'TABLE_AREA_INVALID', 'TABLE_SORT_INVALID', 'VOID_LINES_REQUIRED', 'VOID_LINE_INVALID',
  ])
})

test('table transfer: wording is complete in three languages, never claims the kitchen knows, and the audit name is shared', () => {
  const keys = Object.keys(TRANSFER_WORDS.zh) as (keyof typeof TRANSFER_WORDS.zh)[]
  for (const lang of ['zh', 'en', 'km'] as const) {
    assert.deepEqual(Object.keys(TRANSFER_WORDS[lang]).sort(), [...keys].sort(), lang)
    for (const key of keys) {
      const value = TRANSFER_WORDS[lang][key]
      assert.ok(typeof value === 'string' && value.trim().length > 0, `${lang}.${key}`)
      assert.doesNotMatch(value, /厨房已(确认|收到|知晓|接单)|已(确认)?送达厨房|确认送达|kitchen (has|have) (confirmed|received|acknowledged)|kitchen confirmed|(was|were|been) (delivered to|received by) the kitchen|ផ្ទះបាយបានបញ្ជាក់/i, `${lang}.${key}`)
      assert.deepEqual((value.match(/\{\w+\}/g) ?? []).sort(), (TRANSFER_WORDS.zh[key].match(/\{\w+\}/g) ?? []).sort(), `${lang}.${key} placeholders`)
    }
    for (const code of TRANSFER_ERROR_CODES) assert.doesNotMatch(transferErrorText(lang, code), new RegExp(code), `${lang} ${code}`)
    // Existing refusals keep the frozen wording.
    assert.equal(transferErrorText(lang, 'TABLE_OCCUPIED'), diningErrorText(lang, 'TABLE_OCCUPIED'))
  }
  assert.equal(transferText('fr'), TRANSFER_WORDS.zh)
  assert.match(TRANSFER_WORDS.km.transfer, /[ក-៿]/)
  // Printed paper keeps the old table: the operator is told to tell the kitchen.
  assert.match(TRANSFER_WORDS.zh.sentHint, /口头|告知/)
  const commands = moduleSource.get('lib/dine-in/commands.ts')!
  const history = moduleSource.get('lib/dine-in/history.ts')!
  assert.match(commands, /export const DINE_IN_TABLE_TRANSFER_ACTION = 'DINE_IN_TABLE_TRANSFER'/)
  assert.match(history, /const TABLE_TRANSFER_ACTION = 'DINE_IN_TABLE_TRANSFER'/)
  const body = commands.slice(commands.indexOf('export async function transferMeal'))
  // Replay first, then the conditions, then both tables in id order, then the one write.
  assert.ok(body.indexOf('const earlier = await tx.operationLog.findFirst(') < body.indexOf('requireNewBusiness(input.newBusinessBlockers)'))
  assert.ok(body.indexOf('requireNewBusiness(input.newBusinessBlockers)') < body.indexOf('requireUnreserved('))
  assert.match(body, /for \(const id of \[meal\.tableId, toTableId\]\.sort\(\)\) tables\.set\(id, await lockTable\(tx, scope, id\)\)/)
  assert.match(body, /"state" = 'PENDING'/)
  assert.match(body, /version: \{ increment: 1 \}/)
  // A transfer moves the table link only: no lines, batches, sales, payments or print work.
  assert.doesNotMatch(body, /diningBatch\.(create|update)|saleRecord\.(create|update)|paymentIntent\.(create|update)|enqueueV3PrintIntent|tabletSubmission\.(create|update)/)
  assert.equal([...body.matchAll(/tx\.diningMeal\.update\(/g)].length, 1)
})

test('kitchen ticket: table, batch, void and re-send marks are on the paper; content is escaped', () => {
  const content: DiningNoticeContent = {
    kind: 'ORDER', subject: 'ORDER', seq: 2, refSeq: null, billNo: 'S-20261010-MAIN-0007', tableName: 'A<3>', areaKind: 'HALL', guestCount: 4,
    createdAt: '2026-10-10T03:04:05.000Z', lines: [{ saleRecordId: 'r1', name: 'Rice & "egg"', spec: 'large', quantity: 2 }],
  }
  const order = renderDiningKitchenNoticeHtml(content, 'Store <b>', 'zh')
  assert.match(order, /厨房单 · 堂食/)
  assert.match(order, /A&lt;3&gt;/)
  assert.match(order, /Rice &amp; &quot;egg&quot;/)
  assert.match(order, /Store &lt;b&gt;/)
  assert.match(order, /第 2 批/)
  assert.match(order, /S-20261010-MAIN-0007/)
  assert.doesNotMatch(order, /<b>|A<3>|不做|补发/)
  // A kitchen notice shows no money at all.
  assert.doesNotMatch(order, /\$|price|amount|金额|单价/i)

  const voided = renderDiningKitchenNoticeHtml({ ...content, kind: 'VOID', subject: 'VOID', seq: 3 }, 'S', 'en')
  assert.match(voided, /VOID NOTICE/)
  assert.match(voided, /DO NOT MAKE/)
  const resent = renderDiningKitchenNoticeHtml({ ...content, kind: 'RENOTIFY', subject: 'ORDER', seq: 5, refSeq: 2 }, 'S', 'km')
  assert.match(resent, /ផ្ញើឡើងវិញ · នៃលើកទី 2/)
  assert.match(resent, /លើកទី 5/)
  assert.deepEqual(diningNoticeHeading({ kind: 'RENOTIFY', subject: 'VOID', seq: 6, refSeq: 3 }, 'zh'), { title: '退菜通知', resent: '补发 · 原第 3 批' })
  assert.deepEqual(diningNoticeHeading({ kind: 'ORDER', subject: 'ORDER', seq: 1, refSeq: null }, 'en'), { title: 'Kitchen · Dine-in', resent: null })
})

test('boundary: only manual menu checks and unpaid bill checks enqueue V3 work', () => {
  const forbidden: [RegExp, string][] = [
    [/v3-print-job-adapter|v3-print-reprint|v3-print-control-plane|es-tray-relay|cashier-network-producer|networkContract|customer-order-/, 'imports a print producer, adapter or H5 fulfilment module'],
    [/enqueueV3PrintIntent|enqueueHeldV3PrintIntent|reportV3Execution|enqueueCashierNetworkJobs|cancelPendingV3PrintIntent/, 'calls a print queue function'],
    [/eshopTrayPrintJob\s*\.\s*(create|createMany|update|updateMany|upsert|delete|deleteMany)\b/, 'writes the print job table'],
    [/v3PrintControlPlane\s*\.\s*(create|update|updateMany|upsert|delete)\b/, 'writes the print control plane'],
    [/window\.(confirm|alert|prompt)\(|\balert\(/, 'opens a native dialog'],
    [/readOperatorRecoveryProof|eshopTray\b/, 'uses the operator reprint path'],
  ]
  for (const [file, source] of moduleSource) {
    // The menu check is an explicitly scoped successor: it enqueues one audited
    // ordinary V3 ticket, never a cooking batch or transaction operation.
    if (file === 'app/api/dine-in/sessions/[id]/kitchen/menu/route.ts') {
      assert.match(source, /await requireRecoveryGate\(req, store\)/)
      assert.match(source, /FOR UPDATE/)
      assert.match(source, /enqueueV3PrintIntent\(/)
      assert.match(source, /DINING_MENU_CHECK/)
      assert.doesNotMatch(source, /diningBatch\.(create|update)|saleRecord\.(create|update)|paymentIntent\.(create|update)/)
      continue
    }
    if (file === 'app/api/dine-in/sessions/[id]/pre-bill/route.ts') {
      assert.match(source, /await requireRecoveryGate\(req, store\)/)
      assert.match(source, /store.businessType !== 'FOOD'/)
      assert.match(source, /submitDiningPreBill\(prisma,[\s\S]*lang, renderDiningPreBill\)/)
      assert.match(source, /'billNo,checkoutHandle,lang,reference'/)
      assert.doesNotMatch(source, /body\.print|parseV3ReprintRequest|controlCheckout\(|settleMeal\(|enqueueV3PrintIntent\(/)
      continue
    }
    let existingSource = source
    if (file === 'lib/dine-in/commands.ts') {
      const newCommands = source.slice(source.indexOf('const PRE_BILL_AUDIT_ACTION'), source.indexOf('function checkoutMethod('))
      assert.match(newCommands, /await lockMeal\(tx, scope, input.mealId\)/)
      assert.match(newCommands, /await render\(\{ \.\.\.initial.snapshot, capturedAt: initial.capturedAt \}, lang\)/)
      assert.match(newCommands, /requestDigest\(current\) !== contentDigest/)
      assert.match(newCommands, /await enqueueV3PrintIntent\(tx, scope, intent, deadline/)
      assert.match(newCommands, /role: 'FRONT'/)
      assert.match(newCommands, /purpose: DINING_PRE_BILL_PURPOSE/)
      assert.doesNotMatch(newCommands, /tx\.\w+\.(create|update|delete|upsert)(?:Many)?\(|enableSettlementWriter\(/)
      existingSource = source.replace(newCommands, '').replace(/^import .* from '@\/lib\/v3-print-job-adapter'\n/m, '')
    }
    for (const [pattern, why] of forbidden) assert.doesNotMatch(existingSource, pattern, `${file} ${why}`)
  }
  // The only reads of the print tables.
  const reads = [...moduleSource].filter(([, source]) => /eshopTrayPrintJob|v3PrintControlPlane/.test(source)).map(([file]) => file).sort()
  assert.deepEqual(reads, ['app/api/dine-in/sessions/[id]/kitchen/menu/route.ts', 'lib/dine-in/commands.ts', 'lib/dine-in/eligibility.ts'])
  assert.match(moduleSource.get('lib/dine-in/commands.ts')!, /eshopTrayPrintJob\.findMany\(/)
  assert.match(moduleSource.get('lib/dine-in/eligibility.ts')!, /v3PrintControlPlane\.findUnique\(/)

  // Exactly two bridge call sites in the whole module: one kitchen notice, one payment receipt.
  const bridgeCalls = [...moduleSource].flatMap(([file, source]) => [...source.matchAll(/bridge\.submit\(/g)].map(() => file))
  assert.deepEqual(bridgeCalls, ['app/desktop/dine-in/page.tsx', 'app/desktop/dine-in/page.tsx'])
  const page = moduleSource.get('app/desktop/dine-in/page.tsx')!
  assert.equal([...page.matchAll(/role: 'KITCHEN',/g)].length, 2) // One bridge submission and one menu-check queue request.
  assert.equal([...page.matchAll(/role: 'FRONT',/g)].length, 1) // Paid receipt bridge. Pre-bill is server rendered and queued.
  const preBillPage = page.slice(page.indexOf('async function printPreBill'), page.indexOf('async function controlPay'))
  assert.doesNotMatch(preBillPage, /renderTicketHtmlToEscPosRaw|commandStream|payloadBase64/)
  // The kitchen submit sits after the claim and nowhere inside a loop or retry.
  const submitNotice = page.slice(page.indexOf('const submitNotice = useCallback'), page.indexOf('const submitNoticeIfPending'))
  assert.ok(submitNotice.indexOf('/claim') > 0 && submitNotice.indexOf('/claim') < submitNotice.indexOf('bridge.submit('))
  assert.ok(submitNotice.indexOf('bridge.submit(') < submitNotice.indexOf('for (let attempt'))
  assert.equal([...submitNotice.matchAll(/bridge\.submit\(/g)].length, 1)
  // Without a bridge nothing is claimed: the notice stays with the server for a real Desktop window.
  assert.ok(submitNotice.indexOf('if (!printBridge())') > 0 && submitNotice.indexOf('if (!printBridge())') < submitNotice.indexOf('/claim'))
  // Request keys: one per intent. The order key survives refusals and lost responses and is renewed only by editing or discarding the cart.
  assert.deepEqual([...page.matchAll(/cartKey\.current = null/g)].length, 3)
  assert.match(page, /cartKey\.current \?\?= newKey\(\)/)
  assert.equal([...page.matchAll(/key: newKey\(\)/g)].length, 8) // ES-DINE-IN-TABLE-TRANSFER-01 added the transfer dialog key.
  assert.match(page, /onReprintSegment=\{/)
  // After an unknown payment result the dialog offers no way to start a different collection.
  const payDialog = page.slice(page.indexOf("{dialog?.kind === 'pay' && ("), page.indexOf("{dialog?.kind === 'end' && ("))
  const unknownBranch = payDialog.slice(payDialog.indexOf("dialog.phase === 'unknown' ? ("), payDialog.indexOf(') : (\n              <>\n                <div style={s.dWarn}>{t.payResend}'))
  assert.ok(unknownBranch.length > 100)
  assert.doesNotMatch(unknownBranch, /setDialog\(null\)|newKey\(/)
})

test('boundary: every handler is gated; new-business conditions apply after the request-key lookup; owner-only actions say so', () => {
  const routes = moduleFiles.filter((file) => file.endsWith('route.ts'))
  assert.equal(routes.length, 15) // ES-DINE-IN-FLOORPLAN-01 added floor-layout; ES-DINE-IN-TABLE-TRANSFER-01 added sessions/[id]/transfer
  for (const file of routes) {
    const source = moduleSource.get(file)!
    // Split the file into its handlers and require a gate in each one, before any command is called.
    const handlers = source.split(/(?=export async function (?:GET|POST)\b)/).filter((part) => /^export async function (GET|POST)\b/.test(part))
    assert.ok(handlers.length >= 1, file)
    for (const handler of handlers) {
      const preBill = file === 'app/api/dine-in/sessions/[id]/pre-bill/route.ts'
      const gate = (preBill ? /await scopeFor\(req\)/ : /await (requireNewBusinessGate|requireRecoveryGate|authorizeDiningOperator)\(req, store\)/).exec(handler)
      assert.ok(gate, `${file}: handler without a gate`)
      if (!preBill) assert.ok(handler.indexOf('loadDiningStore(storeCodeFrom(req))') >= 0 && handler.indexOf('loadDiningStore(storeCodeFrom(req))') < gate.index, file)
      const firstCommand = /(?:\b(openMeal|addOrderBatch|voidLines|renotifyBatch|claimNotice|reportNotice|settleMeal|clearMeal|voidMeal|saveTable|listTables|getMealView|hasActiveMeals|findHistoricalMeal|resolveManualVoidNotice|submitDiningPreBill|getDiningPreBillStatus|readFloorLayout|saveFloorLayout|transferMeal)\(prisma|prisma\.\$transaction\(|prisma\.diningMeal\.findFirst\()/.exec(handler)
      assert.ok(firstCommand && firstCommand.index > gate.index, `${file}: command before gate`)
    }
  }
  // Opening and ordering: authorise, then let the command replay by key, then apply the conditions.
  const commands = moduleSource.get('lib/dine-in/commands.ts')!
  for (const file of ['app/api/dine-in/sessions/route.ts', 'app/api/dine-in/sessions/[id]/batches/route.ts', 'app/api/dine-in/sessions/[id]/transfer/route.ts']) {
    assert.match(moduleSource.get(file)!, /newBusinessBlockers: await newBusinessBlockers\(req, store\)/, file)
  }
  const openBody = commands.slice(commands.indexOf('export async function openMeal'), commands.indexOf('// ── Order batch'))
  assert.ok(openBody.indexOf('const earlier = await replay(tx)') < openBody.indexOf('requireNewBusiness(input.newBusinessBlockers)'))
  assert.ok(openBody.indexOf('requireNewBusiness(input.newBusinessBlockers)') < openBody.indexOf('insertOpenMeal(tx'))
  assert.match(commands.slice(commands.indexOf('async function insertOpenMeal'), commands.indexOf('export async function openMeal')), /tx\.diningMeal\.create\(/)
  const orderBody = commands.slice(commands.indexOf('export async function addOrderBatch'), commands.indexOf('// ── Void lines'))
  const manualOrder = orderBody.slice(orderBody.indexOf("replayBatch(tx, meal, 'ORDER'"))
  assert.match(manualOrder, /replayBatch\(tx, meal, 'ORDER'/)
  assert.ok(manualOrder.indexOf('requireNewBusiness(input.newBusinessBlockers)') > 0)
  assert.ok(manualOrder.indexOf('requireNewBusiness(input.newBusinessBlockers)') < manualOrder.indexOf('diningBatch.create('))
  const tabletOpen = orderBody.slice(orderBody.indexOf('if (input.tabletAutoOpen)'), orderBody.indexOf('insertOpenMeal(tx'))
  assert.match(tabletOpen, /requireNewBusiness\(input.newBusinessBlockers\)/)
  assert.match(moduleSource.get('app/api/dine-in/tables/route.ts')!, /await requireNewBusinessGate\(req, store\)\s+requireOwner\(authorization\)/)
  // The floor plan is saved like table maintenance: OWNER behind the new-business gate; reading follows the table list.
  assert.match(moduleSource.get('app/api/dine-in/floor-layout/route.ts')!, /await requireNewBusinessGate\(req, store\)\s+requireOwner\(authorization\)/)
  assert.match(moduleSource.get('app/api/dine-in/floor-layout/route.ts')!, /export async function GET[\s\S]*await requireRecoveryGate\(req, store\)[\s\S]*export async function POST/)
  // Everything else is recovery only.
  for (const file of ['settle', 'close', 'kitchen/claim', 'kitchen/report', 'kitchen/menu', 'batches/[batchId]/renotify', 'void-notice-resolution']) {
    const source = moduleSource.get(`app/api/dine-in/sessions/[id]/${file}/route.ts`)!
    assert.doesNotMatch(source, /NewBusiness|newBusinessBlockers/, file)
  }
  // Owner-only actions are refused both at the route and inside the command.
  assert.match(moduleSource.get('app/api/dine-in/sessions/[id]/route.ts')!, /requireOwner\(authorization\)[\s\S]*voidMeal\(/)
  assert.match(moduleSource.get('app/api/dine-in/sessions/[id]/batches/route.ts')!, /requireOwner\(authorization\)[\s\S]*voidLines\(/)
  for (const name of ['voidLines', 'voidMeal', 'saveTable']) {
    const body = commands.slice(commands.indexOf(`export async function ${name}`))
    assert.ok(body.indexOf("if (actor.role !== 'OWNER') throw new DiningCommandError('OWNER_REQUIRED', 403)") < 900, name)
  }
  const eligibility = moduleSource.get('lib/dine-in/eligibility.ts')!
  assert.match(eligibility, /allowStoreCodeFallback: false/)
  const recovery = eligibility.slice(eligibility.indexOf('export async function requireRecoveryGate'), eligibility.indexOf('export function requireOwner'))
  assert.doesNotMatch(recovery, /businessType|v3PrintControlPlane|isDesktopPosRequest|newBusinessBlockers/)
  assert.match(recovery, /store\.status !== 'ACTIVE'/)
})

test('boundary: the new tables store no money, the migration only adds, the legacy entries are guarded', () => {
  const schema = read('prisma/schema.prisma')
  const model = (name: string) => schema.slice(schema.indexOf(`model ${name} {`), schema.indexOf('\n}\n', schema.indexOf(`model ${name} {`)))
  for (const name of ['DiningTable', 'DiningMeal', 'DiningBatch', 'DiningVoidLine']) {
    const body = model(name)
    assert.ok(body.length > 50, name)
    const fields = body.split('\n').map((line) => /^\s{2}(\w+)\s+(\w+)/.exec(line)).filter((match): match is RegExpExecArray => Boolean(match))
    for (const [, field, type] of fields) {
      assert.doesNotMatch(field, /amount|price|total|subtotal|paidAt|paidAmount|received|change/i, `${name}.${field}`)
      if (type === 'Decimal' || type === 'Float') assert.equal(`${name}.${field}`, 'DiningVoidLine.quantity')
    }
  }
  assert.match(schema, /diningBatch\s+DiningBatch\?\s+@relation\(fields: \[diningBatchId, tenantId, storeId\], references: \[id, tenantId, storeId\], onDelete: Restrict\)/)

  const migration = read('prisma/migrations/20261010_es_dine_in_01/migration.sql')
  const sql = migration.replace(/--.*$/gm, '')
  assert.doesNotMatch(sql, /ON DELETE (?!RESTRICT)|ON UPDATE (?!CASCADE)/)
  assert.doesNotMatch(sql.replace(/ON DELETE RESTRICT ON UPDATE CASCADE/g, ''), /\bDROP\b|\bRENAME\b|ALTER COLUMN|\bDELETE\b|\bUPDATE\b|\bTRUNCATE\b|ALTER TYPE|\bINSERT\b/i)
  const altered = [...sql.matchAll(/ALTER TABLE "(\w+)" (ADD COLUMN|ADD CONSTRAINT)/g)].map((match) => `${match[1]} ${match[2]}`)
  assert.deepEqual(altered.filter((entry) => !entry.startsWith('Dining')), ['SaleRecord ADD COLUMN', 'SaleRecord ADD CONSTRAINT'])
  assert.match(sql, /ALTER TABLE "SaleRecord" ADD COLUMN "diningBatchId" TEXT;/)
  const touched = [...new Set([...sql.matchAll(/(?:CREATE (?:UNIQUE )?INDEX "\w+"\s+ON|CREATE TABLE|ALTER TABLE) "(\w+)"/g)].map((match) => match[1]))].sort()
  assert.deepEqual(touched, ['DiningBatch', 'DiningMeal', 'DiningTable', 'DiningVoidLine', 'SaleRecord'])
  assert.match(sql, /CREATE UNIQUE INDEX "DiningMeal_one_active_per_table"\s+ON "DiningMeal"\("tableId"\)\s+WHERE "state" IN \('OPEN', 'PAID'\);/)
  assert.match(sql, /FOREIGN KEY \("diningBatchId", "tenantId", "storeId"\) REFERENCES "DiningBatch"\("id", "tenantId", "storeId"\) ON DELETE RESTRICT/)
  assert.match(sql, /FOREIGN KEY \("tableId", "tenantId", "storeId"\) REFERENCES "DiningTable"\("id", "tenantId", "storeId"\) ON DELETE RESTRICT/)
  assert.match(sql, /CREATE UNIQUE INDEX "DiningVoidLine_saleRecordId_key"/)
  assert.equal([...sql.matchAll(/REFERENCES "(\w+)"/g)].filter((match) => !['Store', 'DiningTable', 'DiningMeal', 'DiningBatch', 'SaleRecord', 'PaymentIntent'].includes(match[1])).length, 0)

  // The two legacy write entries that could reach a dining bill refuse it before touching anything.
  const checkout = read('app/api/orders/[orderNo]/checkout/route.ts')
  const cancel = read('app/api/orders/[orderNo]/cancel/route.ts')
  if (usesAdmittedCloudDeferredCheckout()) {
    assert.match(checkout, /return cloudDeferredRequest\(req, \{ action: 'checkout', orderNo \}\)/)
  } else {
    assert.ok(checkout.indexOf('DINING_CHECKOUT_REQUIRED') > 0 && checkout.indexOf('DINING_CHECKOUT_REQUIRED') < checkout.indexOf('paymentIntent.findFirst'))
    assert.ok(checkout.indexOf('DINING_CHECKOUT_REQUIRED') < checkout.indexOf('$transaction'))
  }
  assert.ok(cancel.indexOf('DINING_VOID_REQUIRED') > 0 && cancel.indexOf('DINING_VOID_REQUIRED') < cancel.indexOf('updateMany'))
  assert.match(cancel, /select: \{[^}]*diningBatchId: true/)

  // Dine-in rows are identified by diningBatchId alone; no new SaleRecord.source value, no pending payment rows.
  const commands = moduleSource.get('lib/dine-in/commands.ts')!
  assert.doesNotMatch(commands.replace("source: 'CLOUD_REMOTE_REPRINT', role: 'FRONT'", ''), /source:\s*'/)
  assert.doesNotMatch(commands, /status: 'PENDING'[,\s]/)
  assert.equal([...commands.matchAll(/paymentIntent\.create\(/g)].length, 1)
  assert.match(commands, /paymentIntent\.create\(\{\s*data: \{[\s\S]*?status: 'PAID'/)
})

test('payment and kitchen: no notice gates money; after the meal ends only a void notice is deliverable; re-sending is one manual entry', () => {
  // The one rule that decides whether an untaken notice may still be handed out.
  assert.deepEqual(
    [diningNoticeDeliverable(true, 'ORDER'), diningNoticeDeliverable(true, 'VOID'), diningNoticeDeliverable(false, 'ORDER'), diningNoticeDeliverable(false, 'VOID')],
    [true, true, false, true],
  )
  const derive = (deliverable: boolean) => deriveDiningNoticeStatus({ required: true, claimed: false, withdrawn: false, reportedOutcome: null, deliverable, stale: false, evidence: null })
  assert.deepEqual([derive(true), derive(false)], ['PENDING_SUBMIT', 'NOT_NOTIFIED_SETTLED'])

  // The confirmation that used to stand between a cashier and a payment is gone everywhere, not merely unused.
  for (const [file, source] of moduleSource) {
    assert.doesNotMatch(source, /acceptedNoticeSeqs|PENDING_KITCHEN_NOTICES|pendingNoticesAck|coversAll/, file)
  }
  const commands = moduleSource.get('lib/dine-in/commands.ts')!
  const settle = commands.slice(commands.indexOf('export async function settleMeal('), commands.indexOf('// ── End of a meal'))
  const refusals = [...settle.matchAll(/new DiningCommandError\('(\w+)'/g)].map((match) => match[1])
  assert.deepEqual([...new Set(refusals)].sort(), ['BILL_CHANGED', 'CHECKOUT_LOCKED', 'COLLECTION_TIME_INVALID', 'EXPECTED_AMOUNT_REQUIRED', 'EXPECTED_VERSION_REQUIRED', 'EXTERNAL_PAYMENT_EXISTS', 'KHQR_UNSUPPORTED_CURRENCY', 'MANUAL_PAYMENT_CONFIRMATION_REQUIRED', 'MEAL_NOT_OPEN', 'NOTHING_TO_SETTLE', 'PAYMENT_METHOD_INVALID', 'REQUEST_KEY_REUSED'])
  assert.doesNotMatch(settle, /noticeLines|unsentNoticeSeqs|kitchenAwareness|graph\.status/)
  // The settle digest names every input the outcome depends on.
  assert.match(settle, /requestDigest\(\{ paymentMethod, expectedAmount: money\(expectedAmount\), expectedVersion,\s+manualPaymentConfirmed, handleDigest, verifiedReceivedAt: input\.verifiedReceivedAt \}\)/)
  assert.match(commands, /requestDigest\(\{ lines: targets, reason: why, kitchenConfirmed, expectedVersion: input\.expectedVersion \}\)/)
  assert.match(commands, /requestDigest\(\{ refBatchId: input\.refBatchId, reason: why, duplicateRiskAccepted, \.\.\.selection \}\)/)

  // Voiding a meal looks at payment facts before it looks at anything else about the bill.
  const end = commands.slice(commands.indexOf('async function endMeal('))
  assert.ok(end.indexOf("'PAYMENT_FACT_EXISTS'") > 0 && end.indexOf("'PAYMENT_FACT_EXISTS'") < end.indexOf("'MEAL_HAS_UNPAID_LINES'"))
  assert.ok(end.indexOf("'PAYMENT_FACT_EXISTS'") < end.indexOf('tx.diningMeal.update('))
  for (const lang of ['zh', 'en', 'km'] as const) assert.ok(DINING_ERROR_CODES[lang].includes('PAYMENT_FACT_EXISTS'), lang)
  // No command of this module adopts, creates or changes a payment for someone else's payment row.
  assert.equal([...commands.matchAll(/paymentIntent\.(update|updateMany|upsert|delete|deleteMany)\(/g)].length, 0)

  // A re-notification batch is created in exactly one place, by one command, reached from one page action.
  assert.equal([...commands.matchAll(/kind: 'RENOTIFY',/g)].length, 1)
  const renotify = commands.slice(commands.indexOf('export async function renotifyBatch('), commands.indexOf('// ── Kitchen notice: claim once'))
  assert.match(renotify, /kind: 'RENOTIFY',/)
  assert.match(renotify, /ref\.kind === 'RENOTIFY' \|\| \(!ref\.noticeRequired/)
  assert.match(renotify, /input\.allLines && ref\.kind !== 'ORDER'/)
  assert.match(renotify, /ref\.kind === 'VOID' && input\.saleRecordId/)
  assert.match(renotify, /!diningNoticeDeliverable\(meal\.state === 'OPEN', ref\.kind === 'VOID' \? 'VOID' : 'ORDER'\)/)
  assert.equal([...commands.matchAll(/renotifyBatch\(/g)].length, 1)
  const page = moduleSource.get('app/desktop/dine-in/page.tsx')!
  assert.equal([...page.matchAll(/\/renotify`/g)].length, 1)
  assert.ok(page.indexOf('/renotify`') > page.indexOf('const submitRenotify = useCallback(') && page.indexOf('/renotify`') < page.indexOf('const submitPay = useCallback('))
  assert.equal([...page.matchAll(/submitRenotify\(/g)].length, 2) // the dialog's confirm button and its "send the same request again"
  // The pay and end dialogs show information; no checkbox, no disabled state depends on kitchen notices.
  const payDialog = page.slice(page.indexOf("{dialog?.kind === 'pay' && ("), page.indexOf("{dialog?.kind === 'discard'"))
  assert.doesNotMatch(payDialog, /type="checkbox"|pendingNoticeSeqs\.length|accepted/)
  // The confirm buttons depend on the request being in flight and on nothing else.
  assert.match(payDialog, /disabled=\{dialog\.phase !== 'idle'\} onClick=\{\(\) => \{ void submitPay\(dialog\) \}\}/)
  assert.match(payDialog, /disabled=\{busyDialog\} onClick=\{\(\) => \{ void submitEnd\(dialog\) \}\}/)
  const submitPay = page.slice(page.indexOf('const submitPay = useCallback('), page.indexOf('const recheckPay = useCallback('))
  const submitEnd = page.slice(page.indexOf('const submitEnd = useCallback('), page.indexOf('const saveTable = useCallback('))
  for (const body of [submitPay, submitEnd]) {
    // What the kitchen has not been told is read only from the server's answer, after the command has been applied.
    assert.doesNotMatch(body, /pendingNoticeSeqs|noSendEvidence\b|noticeLocks|submittingNotices/)
    assert.ok(body.indexOf('await api<') < body.search(/kitchenWarnings|noSendEvidenceVoidSeqs/))
  }

  // kitchenLineIds: NOT NULL in SQL, an empty-list default in both places.
  const migration = read('prisma/migrations/20261010_es_dine_in_01/migration.sql')
  assert.match(migration, /"kitchenLineIds" TEXT\[\] NOT NULL DEFAULT ARRAY\[\]::TEXT\[\],/)
  assert.match(read('prisma/schema.prisma'), /kitchenLineIds\s+String\[\]\s+@default\(\[\]\)/)
  // Some migration runners split a script on every semicolon; none may sit inside a comment or mid-line.
  assert.deepEqual(migration.split('\n').filter((line) => line.includes(';') && (line.trimStart().startsWith('--') || !line.trimEnd().endsWith(';'))), [])
})

test('r4: line voids stop under a live external payment; "sent" has one source; the recovery list is paged and has no time window', () => {
  const commands = moduleSource.get('lib/dine-in/commands.ts')!
  // Void lines: decided under the meal lock, after the request-key replay, before any row is read or written.
  const voidLines = commands.slice(commands.indexOf('export async function voidLines('), commands.indexOf('// ── Manual re-notification'))
  const guard = voidLines.indexOf("foreign.status === 'PAID' || foreign.status === 'PENDING'")
  assert.ok(guard > voidLines.indexOf('await lockMeal(') && guard > voidLines.indexOf("await replayBatch(tx, meal, 'VOID'"))
  for (const later of ['tx.saleRecord.findMany(', 'tx.diningBatch.create(', 'tx.diningVoidLine.createMany(', 'tx.saleRecord.updateMany(']) assert.ok(guard < voidLines.indexOf(later), later)
  assert.doesNotMatch(voidLines, /CANCELLED'.*EXTERNAL_PAYMENT_EXISTS|FAILED'.*EXTERNAL_PAYMENT_EXISTS|EXPIRED'/)

  // SENT is returned in exactly one place, and that place is the print job row saying "printed".
  const notice = moduleSource.get('lib/dine-in/kitchen-notice.ts')!
  const derive = notice.slice(notice.indexOf('export function deriveDiningNoticeStatus('), notice.indexOf('export type DiningKitchenAwareness'))
  assert.deepEqual([...derive.matchAll(/return 'SENT'/g)].length, 1)
  assert.match(derive, /if \(input\.evidence === 'PRINTED'\) return 'SENT'/)
  assert.doesNotMatch(derive, /reportedSent\) return 'SENT'/)
  // The module still only reads print jobs, and nothing turns "unknown" into a re-notification by itself.
  assert.equal([...commands.matchAll(/eshopTrayPrintJob\.(create|createMany|update|updateMany|upsert|delete|deleteMany)\(/g)].length, 0)
  assert.doesNotMatch(commands, /(INSERT INTO|UPDATE|DELETE FROM)\s+"EshopTrayPrintJob"/i)
  assert.equal([...commands.matchAll(/kind: 'RENOTIFY',/g)].length, 1)

  // Recovery list: no time window and no fixed cut; a bounded page, a cursor, and a separate existence check.
  const recover = commands.slice(commands.indexOf('const RECOVERABLE_PAGE_DEFAULT'), commands.indexOf('function tableName('))
  assert.doesNotMatch(commands, /RECOVERABLE_WINDOW|RECOVERABLE_SCAN_LIMIT/)
  assert.doesNotMatch(recover, /endedAt: \{ gte|"endedAt" >|Date\.now\(\)/)
  assert.match(recover, /const RECOVERABLE_PAGE_MAX = 50\b/)
  assert.match(recover, /Math\.min\(input\.limit, RECOVERABLE_PAGE_MAX\)/)
  assert.match(recover, /LIMIT \$\{limit \+ 1\}/)
  assert.match(recover, /ORDER BY m\."endedAt" DESC, m\."id" DESC/)
  assert.match(recover, /\(m\."endedAt", m\."id"\) < \(/)
  assert.match(recover, /nextCursor: hasMore && last \? encodeRecoverCursor\(/)
  // The cursor comes from the database's own rows, in the database's own rendering of the instant.
  assert.match(recover, /const last = pageRows\.at\(-1\)/)
  assert.match(recover, /to_char\(m\."endedAt", 'YYYY-MM-DD"T"HH24:MI:SS\.MS"Z"'\) AS "endedAt"/)
  // Unknown activity remains distinct from a real meal, and the authenticated recovery entry stays open.
  assert.match(recover, /return await hasRecoverableMeals\(db, scope\)\s*\} catch \(error\) \{\s*console\.error\('\[dine-in\] recovery check unavailable', error\)\s*return null/)
  const cashierRecovery = read('app/cashier/page.tsx')
  assert.match(cashierRecovery, /data\.hasActiveMeals === null && data\.recoveryAvailable === true/)
  assert.match(cashierRecovery, /setDineInEntry\(canRecover \? 'RECOVERY' : null\)/)
  const exists = recover.slice(recover.indexOf('export async function hasRecoverableMeals('), recover.indexOf('export async function hasActiveMeals('))
  assert.match(exists, /SELECT EXISTS \(SELECT 1 FROM "DiningMeal" m WHERE \$\{recoverableMealCondition\(scope\)\}\)/)
  assert.doesNotMatch(exists, /listRecoverableMeals|LIMIT|cursor/)
  // The SQL selects with the trusted "printed" shape only, on the canonical job key, for notices a page actually took.
  const condition = recover.slice(recover.indexOf('function recoverableMealCondition('), recover.indexOf('function encodeRecoverCursor('))
  for (const piece of [`'network:' || encode(sha256(convert_to('cashier-network-v2:' || m."billNo" || '.' || c."seq" || ':KITCHEN', 'UTF8')), 'hex')`, 'j."schemaVersion" = 3', `j."status" = 'SUCCEEDED'`, `j."resultStatus" = 'CROSSED'`, `j."effectBoundary" = 'CROSSED'`, 'j."completedAt" IS NOT NULL', `j."resultCode" <> ''`, 'c."noticeClaimedAt" IS NOT NULL', 'j."tenantId" = m."tenantId"', 'j."storeId" = m."storeId"']) {
    assert.ok(condition.includes(piece), piece)
  }
  assert.doesNotMatch(condition, /noticeReportedOutcome/)

  // A stale identity is not handed out: the claim goes by the derived status, which is never "pending" for a stale notice.
  const claim = commands.slice(commands.indexOf('export async function claimNotice('), commands.indexOf('export async function reportNotice('))
  assert.match(claim, /if \(status !== 'PENDING_SUBMIT'\) return \{ claimed: false as const/)
  assert.match(commands, /stale: diningNoticeStale\(batch\.createdAt, now\)/)
  // …decided with the database's clock, and the identity's execution window ends with the batch's own window.
  assert.match(commands, /const now = at \?\? await databaseNow\(tx\)/)
  assert.match(claim, /expiresAt: new Date\(batch\.createdAt\.getTime\(\) \+ DINING_NOTICE_TTL_MS\)\.toISOString\(\)/)
  // A line void looks for a live external payment twice: before anything is read, and again after the rows are cancelled.
  assert.equal([...voidLines.matchAll(/\.status === 'PAID' \|\| \w+\.status === 'PENDING'/g)].length, 2)
  assert.ok(voidLines.lastIndexOf("appeared.status === 'PAID'") > voidLines.indexOf('tx.saleRecord.updateMany('))

  // The page: more of the list on request, re-read from the top on every refresh; no line void under a live external payment.
  const page = moduleSource.get('app/desktop/dine-in/page.tsx')!
  assert.match(page, /onLoadMoreRecoverable=\{\(\) => \{ if \(storeCode\) void refreshTables\(storeCode, 1\) \}\}/)
  assert.match(page, /const wanted = recoverPages\.current \+ morePages/)
  // One refresh at a time, so a long list is neither starved by the timer nor fetched twice over.
  assert.match(page, /if \(tablesBusy\.current !== 'idle'\) \{ if \(morePages === 0\) tablesBusy\.current = 'again'; return \}/)
  assert.match(page, /&recoverCursor=\$\{encodeURIComponent\(page\.nextCursor\)\}/)
  const overview = moduleSource.get('app/desktop/dine-in/components/DiningTableOverview.tsx')!
  assert.match(overview, /\{recoverableHasMore && \(/)
  const bill = moduleSource.get('app/desktop/dine-in/components/DiningMealBill.tsx')!
  assert.match(bill, /disabled=\{!isOwner \|\| !online \|\| liveExternal \|\| checkoutLocked\} title=\{isOwner \? undefined : t\.ownerOnly\} onClick=\{\(\) => props\.onVoidLine\(line\)\}/)
})

test('cashier entry: one button, one read-only question, nothing else', () => {
  const cashier = read('app/cashier/page.tsx')
  assert.equal([...cashier.matchAll(/\/api\/dine-in\//g)].length, 1)
  assert.match(cashier, /fetch\(`\/api\/dine-in\/eligibility\?storeCode=/)
  assert.equal([...cashier.matchAll(/\/desktop\/dine-in\?from=desktop&storeCode=/g)].length, 1)
  assert.equal([...cashier.matchAll(/@\/lib\/dine-in\//g)].length, 1)
  assert.match(cashier, /import \{ diningText \} from '@\/lib\/dine-in\/i18n'/)
  const button = cashier.slice(cashier.indexOf('{isDesktopPos && dineInEntry !== null'), cashier.indexOf('{isFullscreen ? d.exitFullscreen'))
  assert.ok(button.length > 0 && button.length < 900)
  // Leaving is blocked, not confirmed away, while a sale is in progress.
  assert.match(button, /cart\.length > 0 \|\| submitting \|\| checkoutStep !== 'SELECT_ITEMS'/)
  assert.match(button, /showToast\(diningText\(lang\)\.entryLeaveBlocked\)\s*return/)
  assert.doesNotMatch(button, /confirm\(/)
  assert.match(button, /dineInEntry === 'NEW' \? diningText\(lang\)\.entryNew : diningText\(lang\)\.entryRecovery/)
})

test('dining reads: repeated polls join the actual slow page read and its first success is applied', async () => {
  const f = diningReadsFixture()
  const epoch = f.env.mealEpoch.current
  const first = f.env.refreshMeal('store-a', 'meal-a')
  await finishReads()
  const second = f.env.refreshMeal('store-a', 'meal-a')
  const third = f.env.refreshMeal('store-a', 'meal-a')
  await finishReads()
  assert.equal(f.requests.length, 1)
  assert.equal(f.env.mealEpoch.current, epoch)
  f.requests[0].resolve(mealRead(4))
  const results = await Promise.all([first, second, third])
  assert.ok(results.every((result) => result.version === 4))
  assert.equal((f.state.meal as { version: number }).version, 4)
})

test('dining reads: mutation invalidates an old poll and a fresh check waits for a separate post-mutation GET', async () => {
  const f = diningReadsFixture()
  const old = f.env.refreshMeal('store-a', 'meal-a')
  await finishReads()
  f.env.applyMeal({ mealId: 'meal-a', version: 2, state: 'OPEN' })
  const fresh = f.env.refreshMeal('store-a', 'meal-a', true)
  await finishReads()
  assert.equal(f.requests.length, 1, 'no overlapping GET even across mutation epochs')
  f.requests[0].resolve(mealRead(1))
  assert.equal(await old, null)
  await finishReads()
  assert.equal(f.requests.length, 2)
  assert.equal((f.state.meal as { version: number }).version, 2)
  f.requests[1].resolve(mealRead(3))
  assert.equal((await fresh).version, 3)
  assert.equal((f.state.meal as { version: number }).version, 3)
})

test('dining reads: rapid A-B-A navigation does not reuse or apply the first visit response', async () => {
  const f = diningReadsFixture()
  const first = f.env.refreshMeal('store-a', 'meal-a')
  await finishReads()
  f.env.showMeal('meal-b')
  await finishReads()
  f.env.showMeal('meal-a')
  f.requests[0].resolve(mealRead(1))
  assert.equal(await first, null)
  await finishReads()
  assert.equal(f.requests.length, 3)
  f.requests.find((entry) => entry.path.endsWith('/meal-b'))!.resolve(mealRead(9, 'meal-b'))
  await finishReads()
  assert.equal(f.state.meal, null)
  f.requests[2].resolve(mealRead(3))
  await finishReads()
  assert.equal((f.state.meal as unknown as { mealId: string; version: number }).mealId, 'meal-a')
  assert.equal((f.state.meal as unknown as { version: number }).version, 3)
})

test('dining reads: stale versions, mismatched meal IDs and unmounted replies are not usable as fresh checks', async () => {
  const f = diningReadsFixture()
  f.env.mealRef.current = { mealId: 'meal-a', version: 5 }
  f.state.meal = f.env.mealRef.current
  const stale = f.env.refreshMeal('store-a', 'meal-a')
  await finishReads()
  f.requests[0].resolve(mealRead(4))
  assert.equal(await stale, null)
  assert.equal((f.state.meal as { version: number }).version, 5)
  const wrong = f.env.refreshMeal('store-a', 'meal-a')
  await finishReads()
  f.requests[1].resolve(mealRead(6, 'meal-b'))
  assert.equal(await wrong, null)
  const unmounted = f.env.refreshMeal('store-a', 'meal-a')
  await finishReads()
  f.env.mounted.current = false
  f.requests[2].resolve(mealRead(6))
  assert.equal(await unmounted, null)
})

test('dining reads: scope/header changes cannot apply old meal or catalog notifications', async () => {
  const f = diningReadsFixture()
  const meal = f.env.refreshMeal('store-a', 'meal-a')
  const unsubscribe = f.enterMenu()
  await finishReads()
  f.headers({ 'x-pos-device-id': 'synthetic-device-b', 'x-pos-device-token': 'synthetic-token-b' })
  f.requests[0].resolve(mealRead(2))
  f.catalogs[0].emit({ error: null, snapshot: { products: ['old-identity'], categories: [] } })
  assert.equal(await meal, null)
  assert.equal(f.state.catalog, null)
  assert.equal(f.state.meal, null)
  unsubscribe()
  assert.equal(f.catalogs[0].stopped, true)
  const gate = f.env.loadGate('store-a')
  assert.equal(f.env.readScope.current.generation, 2)
  f.requests[1].resolve({ kind: 'ok', data: { eligible: true, recoveryAvailable: true, role: 'STAFF', operatorSource: 'ACCOUNT', store: { code: 'store-a' } } })
  await gate
  f.enterMenu()
  f.catalogs[1].emit({ error: null, snapshot: { products: ['current-identity'], categories: [] } })
  assert.equal((f.state.catalog as unknown as { products: string[] }).products[0], 'current-identity')
})

test('dining reads: active menu consumes replacements, retains last-good data and drops the old store', () => {
  const f = diningReadsFixture()
  f.enterMenu()
  assert.equal(f.catalogs[0].code, 'store-a')
  const original = { products: ['old-version'], categories: [] }
  f.catalogs[0].emit({ error: 0, snapshot: original })
  assert.equal((f.state.catalog as { products: string[] }).products[0], 'old-version')
  f.catalogs[0].emit({ error: null, snapshot: { products: ['new-version'], categories: [] } })
  assert.equal((f.state.catalog as { products: string[] }).products[0], 'new-version')
  f.env.storeCodeRef.current = 'store-b'
  f.env.resetReadScope('store-b')
  f.catalogs[0].emit({ error: null, snapshot: original })
  assert.equal(f.state.catalog, null)
  f.enterMenu()
  assert.equal(f.catalogs[1].code, 'store-b')
})

test('dining reads: gate and tables dispatch together; gate refusal clears parallel results and late responses', async () => {
  const f = diningReadsFixture()
  const cleanup = f.boot()
  assert.deepEqual(f.requests.map((entry) => entry.path), ['eligibility', 'tables'])
  f.requests[1].resolve({ kind: 'ok', data: { tables: ['authorized-read'], recoverable: null } })
  await finishReads()
  assert.equal(f.state.gate, null, 'display still awaits the gate')
  f.requests[0].resolve({ kind: 'refused', code: 'POS_DEVICE_UNAUTHORIZED' })
  await finishReads()
  assert.equal(f.state.tables, null)
  assert.equal(f.state.gate, null)
  assert.equal(f.state.gateProblem, 'POS_DEVICE_UNAUTHORIZED')
  assert.equal(f.catalogs.length, 0)
  cleanup()
})

test('dining reads: latest gate result wins; ineligible gate never prefetches; changed role invalidates cache', async () => {
  const f = diningReadsFixture()
  const first = f.env.loadGate('store-a'), second = f.env.loadGate('store-a')
  const gate = { eligible: false, recoveryAvailable: true, role: 'OWNER', operatorSource: 'DEVICE', store: { code: 'store-a' } }
  f.requests[1].resolve({ kind: 'ok', data: gate })
  await second
  f.requests[0].resolve({ kind: 'refused', code: 'POS_DEVICE_UNAUTHORIZED' })
  assert.equal(await first, null)
  assert.equal((f.state.gate as { role: string }).role, 'OWNER')
  assert.equal(f.catalogs.length, 0)
  f.env.menuCatalogEnabled = false
  assert.equal(f.enterMenu(), undefined)
  assert.equal(f.catalogs.length, 0)
  f.env.setCatalog({ products: ['owner-only-memory'], categories: [] })
  const changed = f.env.loadGate('store-a')
  f.requests[2].resolve({ kind: 'ok', data: { ...gate, role: 'STAFF', operatorSource: 'ACCOUNT' } })
  await changed
  assert.equal(f.state.catalog, null)
  assert.equal((f.state.gate as { role: string }).role, 'STAFF')
})

test('dining reads: old tables completion queues a refresh for the current store, not its captured store', async () => {
  const f = diningReadsFixture()
  const old = f.env.refreshTables('store-a')
  f.env.storeCodeRef.current = 'store-b'
  f.env.resetReadScope('store-b')
  await f.env.refreshTables('store-b')
  f.requests[0].resolve({ kind: 'ok', data: { tables: ['old-store'], recoverable: null } })
  await old
  await finishReads()
  assert.equal(f.state.tables, null)
  assert.equal(f.requests[1].code, 'store-b')
  f.requests[1].resolve({ kind: 'ok', data: { tables: ['current-store'], recoverable: null } })
  await finishReads()
  assert.equal((f.state.tables as unknown as string[])[0], 'current-store')
})

test('dining reads: explicit authorization refusal invalidates sibling reads; ordinary network failure does not masquerade as authorization', async () => {
  const f = diningReadsFixture()
  const read = f.env.refreshMeal('store-a', 'meal-a')
  f.enterMenu()
  await finishReads()
  f.requests[0].resolve({ kind: 'refused', code: 'POS_DEVICE_UNAUTHORIZED' })
  assert.equal(await read, null)
  f.catalogs[0].emit({ error: null, snapshot: { products: ['revoked'], categories: [] } })
  assert.equal(f.state.catalog, null)
  assert.equal(f.state.gateProblem, 'POS_DEVICE_UNAUTHORIZED')
  const next = f.env.refreshMeal('store-a', 'meal-a')
  await finishReads()
  const scope = f.env.readScope.current
  f.requests[1].resolve({ kind: 'unknown' })
  assert.equal(await next, null)
  assert.equal(f.env.readScope.current, scope, 'unknown read result does not invent an auth change')
})

test('dining read queue: rejection releases the key and a queued newer revision still runs once', async () => {
  const queue = new DiningReadRequests()
  let reject!: (reason: Error) => void, reads = 0
  const first = queue.run('same-resource', 1, () => new Promise<void>((_, no) => { reject = no; reads += 1 }))
  await finishReads()
  const second = queue.run('same-resource', 2, async () => { reads += 1; return 2 })
  reject(new Error('synthetic-read-failure'))
  await assert.rejects(first, /synthetic-read-failure/)
  assert.equal(await second, 2)
  assert.equal(reads, 2)
  assert.equal(await queue.run('same-resource', 2, async () => 3), 3, 'result is not cached by the scheduler')
})

test('exact cross-device successor rejects excluded orders before payment effects', async () => {
  if (usesAdmittedCloudDeferredCheckout()) {
    await assertCloudDeferredServiceExclusions(process.cwd())
  }
})

test('settlement cents: rate, exact amount, deterministic remainder and cumulative refunds', async () => {
  const { quoteBill, allocateNet, cappedRefundCents } = await import('../lib/dine-in/settlement-math')
  assert.deepEqual(quoteBill(1060, { mode: 'RATE', value: '90' }), { grossCents: 1060, discountCents: 106, dueCents: 954 })
  const exact = quoteBill(1060, { mode: 'AMOUNT', value: '9.00' })!
  assert.equal(exact.dueCents, 900)
  assert.equal(quoteBill(1060, { mode: 'AMOUNT', value: '10.61' }), null)
  assert.equal(quoteBill(1060, { mode: 'AMOUNT', value: '0' }), null)
  assert.deepEqual([...allocateNet([{ id: 'b', grossCents: 100 }, { id: 'a', grossCents: 100 }],
    { grossCents: 200, discountCents: 99, dueCents: 101 })], [['a', 51], ['b', 50]])
  assert.equal(cappedRefundCents(1500, 300, 0, 0, 200), 1000)
  assert.equal(cappedRefundCents(1500, 300, 200, 1000, 100), 500)
  assert.equal(cappedRefundCents(1500, 300, 200, 1000, 200), null)
})
