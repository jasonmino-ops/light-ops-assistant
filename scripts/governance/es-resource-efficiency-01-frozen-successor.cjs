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
        !EXECUTORS.every(file => atHead(file, registered[file]) && sha(blob(registration, file)) === registered[file]) ||
        !PRESERVED.every(file => atHead(file, preserved[file]) && sha(blob(base, file)) === preserved[file])) return BLOCKED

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
