'use strict'

const { isDeepStrictEqual } = require('node:util')
const { createHash } = require('node:crypto')
const { validateException } = require('../guards/check-change-scope.js')

const TASK = 'ES-RESOURCE-EFFICIENCY-01'
const BRANCH = 'codex/es-resource-efficiency-01-local-display'
const RECORD = 'docs/change-gates/ES-RESOURCE-EFFICIENCY-01-FROZEN-SUCCESSOR.json'
const SCOPE = 'docs/change-gates/exceptions/ES-RESOURCE-EFFICIENCY-01.json'
const EXECUTORS = [
  'scripts/governance/es-resource-efficiency-01-frozen-successor.cjs',
  'tests/support/lf01a-print-frozen-successor.cjs',
  'desktop/scripts/release-foundation.mjs',
]
const WEB_TASK = 'ES-RESOURCE-EFFICIENCY-01-WEB-P1'
const WEB_BRANCH = 'codex/es-resource-efficiency-01-web-p1'
const WEB_SCOPE = `docs/change-gates/exceptions/${WEB_TASK}.json`
const WEB_PRODUCTION = '873818f04b1f1c59b37367d62696141174afec10'
const WEB_TREE = '74c6ba0bfc14fd7c869270474e00626b98fbd4f7'
const WEB_PATCH = '86ab0a10cdc090167c6a8a059a7de86c51d978581eef2640f1b1af51c4bcd8b1'
const WEB_TEST = 'tests/customer-display-session-current-static.test.ts'
const WEB_DISPLAY = 'app/desktop/display/page.tsx'
const WEB_PATHS = ['app/api/pos/session/current/route.ts', WEB_DISPLAY, 'lib/merchant-config.ts', WEB_TEST]
const WEB_EXECUTORS = [EXECUTORS[0], 'scripts/guards/check-pr-scope.js']
const CASHIER = 'app/cashier/page.tsx'
const PROTECTED = [CASHIER, 'app/desktop/display/page.tsx']
const PRESERVED = ['app/records/page.tsx', 'app/components/ShiftReportPrint.tsx']
const FOUNDATION_CHANGES = new Map([
  ['CredentialStore', 'desktop/src/main/activation/credentialStore.ts'],
  ['main startup gate', 'desktop/src/main/main.ts'],
  ['WindowManager', 'desktop/src/main/windowManager.ts'],
  ['cashier/customer/mobile business', CASHIER],
])
const BLOCKED = Object.freeze({ blocked: true })
const sha = value => createHash('sha256').update(value).digest('hex')
const exactPaths = (left, right) => isDeepStrictEqual([...left].sort(), [...right].sort())

// The Web registration preserves the M3 records and its original product
// proof. Until Web is admitted, normal branches must keep the predecessor bytes.
function readWebP1Successor(context, registration, scopeBytes, predecessor) {
  const { root, main, head, branch, git, text, blob, changed, followsExactChange, atHead } = context
  const trusted = !!text('ls-tree', main, '--', WEB_SCOPE)
  const webRegistration = trusted
    ? text('log', '--first-parent', '--reverse', '--format=%H', `${registration}..${main}`, '--', WEB_SCOPE).split('\n')[0]
    : head
  if ((!trusted && main !== registration) || !followsExactChange(webRegistration, registration) ||
      !exactPaths(changed(registration, webRegistration), [WEB_SCOPE, ...WEB_EXECUTORS]) ||
      !atHead(SCOPE, sha(scopeBytes)) || !atHead(CASHIER, predecessor[CASHIER])) return BLOCKED

  const registeredBytes = blob(webRegistration, WEB_SCOPE)
  const record = JSON.parse(registeredBytes)
  const grant = validateException(record, root)
  if (grant.taskId !== WEB_TASK || grant.status !== 'ACTIVE' || record.approvedBy !== 'Founder' ||
      grant.featureBranch !== WEB_BRANCH || grant.baseOriginMainSha !== registration ||
      grant.lineageMode !== 'PRE_COMMIT_CONTENT_SHA256' || grant.additionalAuthorizations.length !== 0 ||
      record.m3Registration !== registration || record.productionBase !== WEB_PRODUCTION ||
      record.releaseTree !== WEB_TREE || record.productPatchSha256 !== WEB_PATCH ||
      record.releaseAuthority !== false || record.fieldVerified !== false ||
      !exactPaths(grant.authorizedPaths, WEB_PATHS) || !exactPaths(record.protectedPaths, [WEB_DISPLAY]) ||
      !exactPaths(Object.keys(record.executablesSha256), WEB_EXECUTORS) ||
      !WEB_EXECUTORS.every(file => sha(blob(webRegistration, file)) === record.executablesSha256[file] &&
        atHead(file, record.executablesSha256[file]))) return BLOCKED

  function isExactWebProduct(product, base) {
    if (!followsExactChange(product, base) ||
        !exactPaths(changed(base, product), WEB_PATHS)) return false
    git('merge-base', '--is-ancestor', webRegistration, base)
    const patch = git('diff', '--binary', '--full-index', '--no-renames', '--no-ext-diff', '--no-textconv',
      '--no-color', '--src-prefix=a/', '--dst-prefix=b/', base, product)
    return sha(patch) === WEB_PATCH && WEB_PATHS.every(file =>
      /^100644 blob [a-f0-9]{40}\t/.test(text('ls-tree', product, '--', file)) &&
      sha(blob(product, file)) === grant.authorizedPathSha256[file])
  }

  const baselineDisplay = predecessor[WEB_DISPLAY]
  const baselineTest = sha(blob(registration, WEB_TEST))
  function showPredecessor() {
    return atHead(WEB_SCOPE, sha(registeredBytes)) && atHead(WEB_DISPLAY, baselineDisplay) &&
      atHead(WEB_TEST, baselineTest) ? { cashierHash: predecessor[CASHIER] } : BLOCKED
  }
  // The registration PR may test only the prior bytes before the grant is trusted.
  if (!trusted) return showPredecessor()

  const product = text('log', '--first-parent', '-1', '--format=%H', `${webRegistration}..${main}`, '--', WEB_DISPLAY)
  if (!product) {
    if (head !== main && branch === WEB_BRANCH) {
      return isExactWebProduct(head, main) && atHead(WEB_SCOPE, sha(registeredBytes)) &&
        WEB_PATHS.every(file => atHead(file, grant.authorizedPathSha256[file]))
        ? { cashierHash: predecessor[CASHIER] } : BLOCKED
    }
    return showPredecessor()
  }

  const productBase = text('rev-parse', `${product}^1`)
  if (!isExactWebProduct(product, productBase)) return BLOCKED
  git('merge-base', '--is-ancestor', product, head)
  const currentBytes = blob(main, WEB_SCOPE)
  if (!currentBytes.equals(registeredBytes)) {
    const closure = text('log', '--first-parent', '-1', '--format=%H', main, '--', WEB_SCOPE)
    const closureBase = text('rev-parse', `${closure}^1`)
    const closed = JSON.parse(currentBytes)
    validateException(closed, root)
    const { closedAt, featureMergeCommitSha, closureReason, ...fields } = closed
    git('merge-base', '--is-ancestor', product, closureBase)
    if (closed.status !== 'CLOSED' || featureMergeCommitSha !== product ||
        !isDeepStrictEqual({ ...fields, status: 'ACTIVE' }, record) ||
        !followsExactChange(closure, closureBase) || !exactPaths(changed(closureBase, closure), [WEB_SCOPE])) return BLOCKED
    git('merge-base', '--is-ancestor', closure, head)
  }
  return atHead(WEB_SCOPE, sha(currentBytes)) &&
    [WEB_DISPLAY, WEB_TEST].every(file => atHead(file, grant.authorizedPathSha256[file]))
    ? { cashierHash: predecessor[CASHIER] } : BLOCKED
}

// Called by the existing clean-checkout frozen-source verifier, only when the
// exact register is present on trusted main. This proves bytes, not release authority.
function readResourceEfficiencyFrozenSuccessor(context) {
  const { root, main, head, branch, git, text, blob, changed, followsExactChange, atHead } = context
  try {
    const registration = text('log', '--first-parent', '-1', '--format=%H', main, '--', RECORD)
    const recordBytes = blob(registration, RECORD)
    const scopeBytes = blob(registration, SCOPE)
    const record = JSON.parse(recordBytes)
    const scope = JSON.parse(scopeBytes)
    const allowed = validateException(scope, root)
    const base = allowed.baseOriginMainSha
    if (record.schemaVersion !== 1 || record.taskId !== TASK || record.status !== 'ACTIVE' ||
        record.approvedBy !== 'Founder' || record.baseOriginMainSha !== base ||
        record.scopeSha256 !== sha(scopeBytes) || record.productPatchSha256 !== scope.productPatchSha256 ||
        record.releaseAuthority !== false ||
        allowed.taskId !== TASK || allowed.status !== 'ACTIVE' || allowed.featureBranch !== BRANCH ||
        allowed.lineageMode !== 'PRE_COMMIT_CONTENT_SHA256' || allowed.additionalAuthorizations.length ||
        !exactPaths(scope.protectedPaths, PROTECTED) ||
        !PROTECTED.every(file => allowed.authorizedPaths.includes(file)) ||
        !followsExactChange(registration, base) ||
        !exactPaths(changed(base, registration), [RECORD, SCOPE, ...EXECUTORS])) return BLOCKED

    const registered = record.executablesSha256
    const preserved = record.preservedSourceSha256
    const predecessor = record.predecessorProtectedSha256
    if (!exactPaths(Object.keys(registered), EXECUTORS) ||
        !exactPaths(Object.keys(preserved), PRESERVED) ||
        !exactPaths(Object.keys(predecessor), PROTECTED) ||
        !PROTECTED.every(file => sha(blob(base, file)) === predecessor[file]) ||
        !atHead(RECORD, sha(recordBytes)) ||
        !EXECUTORS.every(file => sha(blob(registration, file)) === registered[file]) ||
        !PRESERVED.every(file => atHead(file, preserved[file]) && sha(blob(base, file)) === preserved[file])) return BLOCKED

    const webRegistered = text('ls-tree', main, '--', WEB_SCOPE)
    const webRegistrationPreview = main === registration && text('ls-tree', head, '--', WEB_SCOPE)
    if (webRegistered || webRegistrationPreview) {
      if (!EXECUTORS.slice(1).every(file => atHead(file, registered[file]))) return BLOCKED
      return readWebP1Successor(context, registration, scopeBytes, predecessor)
    }
    if (!EXECUTORS.every(file => atHead(file, registered[file]))) return BLOCKED

    function exactProduct(ref) {
      if (!followsExactChange(ref, registration) ||
          !exactPaths(changed(registration, ref), allowed.authorizedPaths)) return false
      const patch = git('diff', '--binary', '--full-index', '--no-renames', '--no-ext-diff',
        '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', registration, ref)
      return sha(patch) === record.productPatchSha256 && allowed.authorizedPaths.every(file =>
        /^100644 blob [a-f0-9]{40}\t/.test(text('ls-tree', ref, '--', file)) &&
        sha(blob(ref, file)) === allowed.authorizedPathSha256[file])
    }

    if (main === registration && head === registration && atHead(SCOPE, sha(scopeBytes)) &&
        PROTECTED.every(file => atHead(file, sha(blob(base, file))))) {
      return { cashierHash: sha(blob(base, CASHIER)) }
    }

    let product = head
    if (main === registration) {
      if (branch !== BRANCH || !atHead(SCOPE, sha(scopeBytes))) return BLOCKED
    } else {
      product = text('rev-list', '--first-parent', '--reverse', registration + '..' + main).split('\n')[0]
      git('merge-base', '--is-ancestor', product, head)
      const currentScopeBytes = blob(main, SCOPE)
      if (!atHead(SCOPE, sha(currentScopeBytes))) return BLOCKED
      if (!currentScopeBytes.equals(scopeBytes)) {
        const closed = JSON.parse(currentScopeBytes)
        validateException(closed, root)
        const { closedAt, featureMergeCommitSha, closureReason, ...fields } = closed
        const closure = text('log', '--first-parent', '-1', '--format=%H', main, '--', SCOPE)
        if (closed.status !== 'CLOSED' || featureMergeCommitSha !== product ||
            !isDeepStrictEqual({ ...fields, status: 'ACTIVE' }, scope) ||
            !followsExactChange(closure, product) || !exactPaths(changed(product, closure), [SCOPE])) return BLOCKED
        git('merge-base', '--is-ancestor', closure, head)
      }
    }
    if (!exactProduct(product) ||
        !allowed.authorizedPaths.every(file => atHead(file, allowed.authorizedPathSha256[file]))) return BLOCKED

    return {
      cashierHash: allowed.authorizedPathSha256[CASHIER],
      foundationSnapshot(label, paths) {
        const authorized = FOUNDATION_CHANGES.get(label)
        if (!authorized || !allowed.authorizedPaths.includes(authorized)) return undefined
        const modifiedGroup = text('diff', '--no-renames', '--name-only', base, product, '--', ...paths)
          .split('\n').filter(Boolean)
        return exactPaths(modifiedGroup, [authorized]) &&
          !text('diff', '--name-only', product, '--', ...paths) ? product : undefined
      },
    }
  } catch {
    return BLOCKED
  }
}

module.exports = { readResourceEfficiencyFrozenSuccessor }
