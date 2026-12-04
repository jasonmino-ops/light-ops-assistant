'use strict'

const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync, lstatSync, readFileSync } = require('node:fs')
const { dirname, resolve } = require('node:path')
const { isDeepStrictEqual } = require('node:util')
const { validateException } = require('../../scripts/guards/check-change-scope.js')

const TASK = 'ES-PRODUCT-DATA-SYNC-01'
const BRANCH = 'codex/es-product-data-sync-01-lf01a'
const BASE = '99de06044854c6767b3ca9c960966f434493ca87'
const PRODUCT_TREE = '178f499fad53772bd7965baf84a3b79dec1fc849'
const PATCH_SHA = '907a162865e511b5f9890ce841d63b3db01aaea37b99d81de7f9b2e7972ec5cb'
const SCOPE = `docs/change-gates/exceptions/${TASK}.json`
const FREEZE = 'docs/change-gates/ES-PRODUCT-DATA-SYNC-01-LF-01-A-FROZEN-SUCCESSOR.json'
const EXECUTABLES = [
  'tests/es-tray-device-print-contract.test.ts',
  'tests/support/fnb-cross-device-inputs.cjs',
  'tests/support/lf01a-print-frozen-successor.cjs',
  'tests/v3-reprint-recovery.test.ts',
]
const CONFIG = 'docs/change-gates/gate-config.json'
const GUARD = 'scripts/guards/check-change-scope.js'
const CASHIER = 'app/cashier/page.tsx'
const RECORDS = 'app/records/page.tsx'
const PROTECTED = ['app/api/cashier/store/route.ts', CASHIER, 'app/desktop/dine-in/page.tsx']
const PRODUCT_PATHS = [
  ...PROTECTED,
  'docs/architecture/ES-PRODUCT-DATA-SYNC-01-LF-01-A.md',
  'lib/cashier-catalog.ts',
  'lib/cashier-offline-db.ts',
  'tests/cashier-catalog-sync.spec.ts',
  'tests/cashier-retail-regression.spec.ts',
  'tests/dine-in-m1-contract.test.ts',
  'tests/support/cashier-catalog-resources.ts',
]
const PRIOR_CASHIER_SHA = '6a78856f1f686bb713e599e8727abcb82a32c2d26567aa83081d8c5a13e3e692'
const CASHIER_SHA = 'a0cd34a031a7b7e439e8682dcf65153ef0ec56f8242fa8fc068df8053eda62b4'
const RECORDS_SHA = 'ea5d384ef42d51668e4641a2f6be5e0dfd17f0a8c6f407f420bc9390b9ed664a'
const HOTFIX_TASK = 'ES-PRODUCT-DATA-SYNC-01-LF-01-A-NAME-HOTFIX'
const HOTFIX_BASE = '8d97a00d27a4f9db9d0a9ae1365bb5c377e182be'
const HOTFIX_BRANCH = 'codex/lf01a-product-display-name-hotfix'
const HOTFIX_SCOPE = `docs/change-gates/exceptions/${HOTFIX_TASK}.json`
const HOTFIX_FREEZE = `docs/change-gates/${HOTFIX_TASK}-FROZEN-SUCCESSOR.json`
const SHIFT_FREEZE = 'docs/change-gates/TASK-DIAMOND-SHIFT-01-FROZEN-SUCCESSOR.json'
const SHIFT_PRINT = 'app/components/ShiftReportPrint.tsx'
const EXECUTOR = 'tests/support/lf01a-print-frozen-successor.cjs'
const HOTFIX_PROTECTED = ['app/api/cashier/store/route.ts', CASHIER, 'app/desktop/dine-in/components/DiningProductPicker.tsx']
const HOTFIX_PATHS = [...HOTFIX_PROTECTED, 'lib/cashier-catalog.ts', 'lib/cashier-offline-db.ts', 'lib/electronic-menu.ts', 'tests/cashier-catalog-sync.spec.ts', 'tests/cashier-retail-regression.spec.ts']
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const samePaths = (a, b) => a.length === b.length && new Set(a).size === a.length && a.every(path => b.includes(path))
const blocked = Object.freeze({ blocked: true })

// Supplies only the protected bytes for the print checks and the payment
// input proof that also needs those print bytes. It returns
// no CORE exception, product authority, release authority or FIELD result.
function readLf01aPrintFrozenSuccessor(root) {
  let recordPresent = false
  try {
    root = resolve(root)
    const git = (...args) => execFileSync('git', ['--no-replace-objects',
      '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
        GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
    })
    const text = (...args) => git(...args).toString('utf8').trim()
    const blob = (ref, file) => git('show', `${ref}:${file}`)
    const changed = (from, to, ...options) => text('diff', '--no-renames', '--name-only', ...options, from, to).split('\n').filter(Boolean)
    const parents = ref => text('rev-list', '--parents', '-1', ref).split(' ').slice(1)
    const tree = ref => text('rev-parse', `${ref}^{tree}`)
    const followsExactChange = (tip, base) => {
      const ancestry = parents(tip)
      return ancestry[0] === base && (ancestry.length === 1 ||
        (ancestry.length === 2 && parents(ancestry[1]).join(' ') === base && tree(ancestry[1]) === tree(tip)))
    }
    const branch = text('branch', '--show-current')
    const main = text('rev-parse', '--verify', 'refs/remotes/origin/main')
    const hotfixRegistered = !!text('ls-tree', main, '--', HOTFIX_FREEZE)
    try { git('cat-file', '-e', `${main}:${FREEZE}`) } catch { return null }
    recordPresent = true
    const head = text('rev-parse', '--verify', 'HEAD')
    // Other branches before the registration still use their existing proof.
    if (!text('ls-tree', head, '--', FREEZE) && branch !== BRANCH) return null
    if (Object.keys(process.env).some(key =>
      /^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|NAMESPACE|GRAFT_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG(?:_|$)|REPLACE_REF_BASE|SHALLOW_FILE)/.test(key)) ||
        resolve(text('rev-parse', '--show-toplevel')) !== root ||
        text('rev-parse', '--is-shallow-repository') !== 'false' ||
        text('for-each-ref', '--format=%(refname)', 'refs/replace/') ||
        /^[a-zS] /m.test(text('ls-files', '-v')) ||
        text('status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none') ||
        text('config', '--name-only', '--list').split('\n').some(key =>
          /^(filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..+\.(?:promisor|partialclonefilter)$|diff\.|core\.attributesfile$)/i.test(key))) return blocked
    for (const file of ['info/grafts', 'info/attributes'])
      if (existsSync(resolve(root, text('rev-parse', '--git-path', file)))) return blocked

    const atHead = (file, digest) => {
      const absolute = resolve(root, file)
      for (let parent = dirname(absolute); parent !== root; parent = dirname(parent))
        if (!lstatSync(parent).isDirectory() || lstatSync(parent).isSymbolicLink()) return false
      const stat = lstatSync(absolute)
      return /^100644 blob [a-f0-9]{40}\t/.test(text('ls-tree', head, '--', file)) &&
        /^100644 [a-f0-9]{40} 0\t/.test(text('ls-files', '--stage', '--', file)) &&
        stat.isFile() && !stat.isSymbolicLink() && !(stat.mode & 0o111) &&
        sha(blob(head, file)) === digest && sha(blob('', file)) === digest && sha(readFileSync(absolute)) === digest
    }
    const resourceRecord = 'docs/change-gates/ES-RESOURCE-EFFICIENCY-01-FROZEN-SUCCESSOR.json'
    if (text('ls-tree', main, '--', resourceRecord)) {
      const { readResourceEfficiencyFrozenSuccessor } = require('../../scripts/governance/es-resource-efficiency-01-frozen-successor.cjs')
      return readResourceEfficiencyFrozenSuccessor({ root, main, head, branch, git, text, blob, changed, followsExactChange, atHead })
    }
    // Before approval, the governance PR may only prove the unchanged
    // predecessor bytes. Changed product bytes require the trusted record.
    const hotfixRegistrationPreview = !hotfixRegistered && main === HOTFIX_BASE &&
      !!text('ls-tree', head, '--', HOTFIX_FREEZE)
    if (hotfixRegistered || hotfixRegistrationPreview) {
      const registration = hotfixRegistered
        ? text('log', '--first-parent', '-1', '--format=%H', main, '--', HOTFIX_FREEZE)
        : head
      if (!followsExactChange(registration, HOTFIX_BASE) ||
          !samePaths(changed(HOTFIX_BASE, registration), [HOTFIX_SCOPE, HOTFIX_FREEZE, EXECUTOR])) return blocked
      const freezeBytes = blob(registration, HOTFIX_FREEZE)
      const freeze = JSON.parse(freezeBytes)
      const scopeBytes = blob(registration, HOTFIX_SCOPE)
      const scope = JSON.parse(scopeBytes)
      const allowed = validateException(scope, root)
      const oldExecutorHashes = JSON.parse(blob(HOTFIX_BASE, FREEZE)).executableSha256
      const oldScopeBytes = blob(HOTFIX_BASE, SCOPE)
      const oldScope = validateException(JSON.parse(oldScopeBytes), root)
      const matches = (file, expected, ref = registration) =>
        sha(blob(ref, file)) === expected && atHead(file, expected)
      if (freeze.schemaVersion !== 1 || freeze.taskId !== HOTFIX_TASK || freeze.status !== 'ACTIVE' ||
          freeze.approvedBy !== 'Founder' || freeze.baseOriginMainSha !== HOTFIX_BASE ||
          freeze.scopeRegistration !== HOTFIX_SCOPE || freeze.scopeSha256 !== sha(scopeBytes) ||
          freeze.registeredExecutor !== EXECUTOR || freeze.productPatchSha256 !== scope.productPatchSha256 ||
          allowed.taskId !== HOTFIX_TASK || allowed.status !== 'ACTIVE' || allowed.featureBranch !== HOTFIX_BRANCH ||
          allowed.baseOriginMainSha !== HOTFIX_BASE || allowed.lineageMode !== 'PRE_COMMIT_CONTENT_SHA256' ||
          scope.additionalAuthorizations !== undefined || !samePaths(scope.protectedPaths, HOTFIX_PROTECTED) ||
          !samePaths(allowed.authorizedPaths, HOTFIX_PATHS) || freeze.mainCashierAfter !== allowed.authorizedPathSha256[CASHIER] ||
          !atHead(EXECUTOR, sha(blob(registration, EXECUTOR))) || !atHead(HOTFIX_FREEZE, sha(freezeBytes)) ||
          !EXECUTABLES.every(file => file === EXECUTOR || matches(file, oldExecutorHashes[file], HOTFIX_BASE)) ||
          oldScope.status !== 'CLOSED' || !atHead(SCOPE, sha(oldScopeBytes)) || !PROTECTED.every(file =>
            HOTFIX_PROTECTED.includes(file) || matches(file, oldScope.authorizedPathSha256[file], HOTFIX_BASE)) ||
          ![CONFIG, GUARD].every(file => matches(file, sha(blob(HOTFIX_BASE, file)), HOTFIX_BASE)) ||
          ![FREEZE, SHIFT_FREEZE].every(file => matches(file, freeze.predecessorRecordsSha256[file], HOTFIX_BASE)) ||
          ![RECORDS, SHIFT_PRINT].every(file => matches(file, freeze.preservedProtectedSha256[file], HOTFIX_BASE)) ||
          sha(blob(HOTFIX_BASE, CASHIER)) !== freeze.mainCashierBefore) return blocked

      if ((main === registration || hotfixRegistrationPreview) && head === registration && atHead(HOTFIX_SCOPE, sha(scopeBytes)) &&
          atHead(CASHIER, freeze.mainCashierBefore)) return { cashierHash: freeze.mainCashierBefore }
      if (!hotfixRegistered) return blocked

      const product = main === registration ? head : text('rev-list', '--first-parent', '--reverse', `${registration}..${main}`).split('\n')[0]
      if (!followsExactChange(product, registration) || !samePaths(changed(registration, product), HOTFIX_PATHS)) return blocked
      const patch = git('diff', '--binary', '--full-index', '--no-renames', '--no-ext-diff', '--no-textconv',
        '--no-color', '--src-prefix=a/', '--dst-prefix=b/', registration, product)
      if (sha(patch) !== freeze.productPatchSha256 || !HOTFIX_PATHS.every(file =>
        sha(blob(product, file)) === allowed.authorizedPathSha256[file])) return blocked
      const currentProtectedPaths = main === registration ? HOTFIX_PATHS : HOTFIX_PROTECTED
      if (!currentProtectedPaths.every(file => atHead(file, allowed.authorizedPathSha256[file]))) return blocked
      if (main === registration) {
        if ((parents(head).length === 1 && branch !== HOTFIX_BRANCH) || !atHead(HOTFIX_SCOPE, sha(scopeBytes))) return blocked
      } else {
        git('merge-base', '--is-ancestor', product, head)
        const scopeAtMain = blob(main, HOTFIX_SCOPE)
        const scopeAtHead = blob(head, HOTFIX_SCOPE)
        const closurePreview = scopeAtMain.equals(scopeBytes) && !scopeAtHead.equals(scopeAtMain)
        if (closurePreview && main !== product) return blocked
        if (!scopeAtHead.equals(scopeBytes) || !scopeAtMain.equals(scopeBytes)) {
          if (!closurePreview && !scopeAtHead.equals(scopeAtMain)) return blocked
          const closed = JSON.parse(scopeAtHead)
          validateException(closed, root)
          const { closedAt, featureMergeCommitSha, closureReason, ...fields } = closed
          const closure = closurePreview ? head : text('log', '--first-parent', '-1', '--format=%H', main, '--', HOTFIX_SCOPE)
          if (closed.status !== 'CLOSED' || featureMergeCommitSha !== product ||
              !isDeepStrictEqual({ ...fields, status: 'ACTIVE' }, scope) || !followsExactChange(closure, product) ||
              !samePaths(changed(product, closure), [HOTFIX_SCOPE])) return blocked
          git('merge-base', '--is-ancestor', closure, head)
        }
        if (!atHead(HOTFIX_SCOPE, sha(scopeAtHead))) return blocked
      }
      return { cashierHash: freeze.mainCashierAfter }
    }
    // Existing consumers retain their original proof on checkouts that
    // still carry both original protected print blobs.
    if (branch !== BRANCH && atHead(CASHIER, PRIOR_CASHIER_SHA) &&
        atHead(RECORDS, RECORDS_SHA)) return null

    const registration = text('log', '--first-parent', '-1', '--format=%H', main, '--', FREEZE)
    git('merge-base', '--is-ancestor', registration, main)
    if (!followsExactChange(registration, BASE) ||
        !samePaths(changed(BASE, registration), [SCOPE, FREEZE, ...EXECUTABLES])) return blocked
    const recordBytes = blob(registration, FREEZE)
    const record = JSON.parse(recordBytes)
    const scopeBytes = blob(registration, SCOPE)
    const scope = JSON.parse(scopeBytes)
    const allowed = validateException(scope, root)
    if (record.schemaVersion !== 1 || record.taskId !== TASK || record.status !== 'ACTIVE' ||
        record.approvedBy !== 'Founder' || record.baseOriginMainSha !== BASE || record.productTree !== PRODUCT_TREE ||
        record.productPatchSha256 !== PATCH_SHA || record.scopeSha256 !== sha(scopeBytes) ||
        record.predecessorCashierSha256 !== PRIOR_CASHIER_SHA || record.cashierSha256 !== CASHIER_SHA ||
        record.recordsSha256 !== RECORDS_SHA || !samePaths(Object.keys(record.executableSha256), EXECUTABLES) ||
        allowed.taskId !== TASK || allowed.status !== 'ACTIVE' || allowed.featureBranch !== BRANCH ||
        allowed.baseOriginMainSha !== BASE || allowed.lineageMode !== 'PRE_COMMIT_CONTENT_SHA256' ||
        scope.productTree !== PRODUCT_TREE || scope.patchSha256 !== PATCH_SHA || scope.additionalAuthorizations !== undefined ||
        !Array.isArray(scope.protectedPaths) || !samePaths(scope.protectedPaths, PROTECTED) ||
        !samePaths(allowed.authorizedPaths, PRODUCT_PATHS) || allowed.authorizedPathSha256[CASHIER] !== CASHIER_SHA) return blocked

    if (!atHead(FREEZE, sha(recordBytes)) || !atHead(RECORDS, RECORDS_SHA) ||
        ![CONFIG, GUARD].every(file => atHead(file, sha(blob(BASE, file)))) ||
        !EXECUTABLES.every(file => sha(blob(registration, file)) === record.executableSha256[file] &&
          atHead(file, record.executableSha256[file]))) return blocked

    if (head === registration && main === registration && atHead(SCOPE, sha(scopeBytes)) &&
        atHead(CASHIER, PRIOR_CASHIER_SHA)) return { cashierHash: PRIOR_CASHIER_SHA }

    function isExactProduct(ref) {
      if (parents(ref).join(' ') !== registration) return false
      const paths = changed(registration, ref)
      if (!samePaths(paths, PRODUCT_PATHS)) return false
      const added = changed(registration, ref, '--diff-filter=A').sort()
      const modified = paths.filter(file => !added.includes(file))
      const patch = files => git('diff', '--binary', '--full-index', '--no-renames', '--no-ext-diff',
        '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/', registration, ref, '--', ...files)
      const exactPatch = Buffer.concat([patch(modified), ...added.map(file => patch([file]))])
      return sha(exactPatch) === PATCH_SHA && PRODUCT_PATHS.every(file =>
        sha(blob(ref, file)) === allowed.authorizedPathSha256[file])
    }

    if (main === registration) {
      if (branch !== BRANCH || !atHead(SCOPE, sha(scopeBytes)) || !isExactProduct(head)) return blocked
    } else {
      // Continued verification on trusted history follows the existing
      // Scope closure rule, and proves the admitted product commit again.
      const closure = text('log', '--first-parent', '-1', '--format=%H', main, '--', SCOPE)
      if (closure === registration) return blocked
      const closedBytes = blob(closure, SCOPE)
      const closedRecord = JSON.parse(closedBytes)
      validateException(closedRecord, root)
      const { closedAt, featureMergeCommitSha: merge, closureReason, ...fields } = closedRecord
      if (closedRecord.status !== 'CLOSED' || !isDeepStrictEqual({ ...fields, status: 'ACTIVE' }, scope) ||
          !followsExactChange(closure, merge) || !samePaths(changed(merge, closure), [SCOPE])) return blocked
      git('merge-base', '--is-ancestor', closure, main)
      git('merge-base', '--is-ancestor', closure, head)
      const mergeParents = parents(merge)
      const product = mergeParents.length === 1 ? merge : mergeParents[1]
      if (mergeParents[0] !== registration || mergeParents.length > 2 ||
          !isExactProduct(product) || tree(merge) !== tree(product) ||
          !atHead(SCOPE, sha(closedBytes))) return blocked
      // Once closed, a later candidate must carry its own applicable proof
      // if it changes these pinned bytes.
      if (!atHead(CASHIER, CASHIER_SHA) && branch !== BRANCH) return null
    }
    if (!atHead(CASHIER, CASHIER_SHA) ||
        !PROTECTED.every(file => atHead(file, allowed.authorizedPathSha256[file]))) return blocked
    return { cashierHash: CASHIER_SHA }
  } catch {
    return recordPresent ? blocked : null
  }
}

module.exports = { readLf01aPrintFrozenSuccessor }
