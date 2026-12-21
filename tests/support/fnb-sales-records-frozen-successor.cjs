'use strict'

const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync, lstatSync, readFileSync } = require('node:fs')
const { dirname, resolve } = require('node:path')

const TASK = 'ES-FNB-SALES-RECORD-OPTIMIZATION-01'
const GRANT = `docs/change-gates/exceptions/${TASK}.json`
const EXECUTOR = 'tests/support/fnb-sales-records-frozen-successor.cjs'
const ORDERING_GRANT = 'docs/change-gates/ES-FNB-ORDERING-UI-01-FROZEN-SUCCESSOR.json'
const ORDERING_SCOPE = 'docs/change-gates/exceptions/ES-FNB-ORDERING-UI-01.json'
const ORDERING_BASE = '0072b20b40d091ae3933dcd0a46690a5a05052ec'
const ORDERING_PROJECTION = 'a6ff94e301450a1085d635951c9b11bbb6ab1b01'
const ORDERING_PICKER = 'app/desktop/dine-in/components/DiningProductPicker.tsx'
const ORDERING_TASK = 'ES-FNB-ORDERING-UI-01'
const CASHIER = 'app/cashier/page.tsx'
const RECORDS = 'app/records/page.tsx'
const PRINT = 'app/components/ShiftReportPrint.tsx'
const CONSUMERS = ['tests/browser-print-readiness.test.ts', 'tests/es-tray-desktop-pos-entry.test.ts',
  'tests/es-tray-device-print-contract.test.ts', 'tests/v3-reprint-recovery.test.ts']
const MAIN_BASE = '377067797c2413fc877d47fd4539eb587bd0e932'
const PRODUCTION = '52eeb8e54017af8fd4ad81c5c8f76c98fb8d5800'
const SIGNED = '203f4e5e8dffc718e7cc100643fcd01f75b575afcd6174ab41902429221e3792'
const HASH = /^[0-9a-f]{64}$/
const COMMIT = /^[0-9a-f]{40}$/
const BLOCKED = Object.freeze({ blocked: true })
const TABLET_V2_TASK = 'ES-TABLET-ORDER-01-FIELD-UX-V2'
const TABLET_V2_GRANT = `docs/change-gates/${TABLET_V2_TASK}-FNB-FROZEN-SUCCESSOR.json`
const TABLET_V2_SCOPE = `docs/change-gates/exceptions/${TABLET_V2_TASK}.json`
const TABLET_V2_BASE = 'e654bfa95038ab23679f2cd983eaa3fb2f86fe42'
const TABLET_V2_PARENT = '444f591bd8a39696c3aa7dd32d8e89bf90e8b524'
const TABLET_V2_TREE = 'd42dab1d66b840a34cdc60e77aad9d3b09733db6'
const TABLET_V2_MANIFEST = '89938d84ed170b17d3e33f16eb05a976d19d77aeb020982bfba0f584bf76e470'
const TABLET_V2_PROTECTED = [CASHIER, 'app/desktop/dine-in/page.tsx', 'lib/dine-in/commands.ts']
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const samePaths = (actual, expected) => actual.length === expected.length &&
  new Set(actual).size === actual.length && actual.every(path => expected.includes(path))

/**
 * Supply exact test input bytes for this task. Historical readers, release
 * authorization and physical output are outside this proof.
 * @param {string} root
 * @returns {{blocked: true, cashierHash?: never, recordsHash?: never} |
 *   {blocked?: never, cashierHash: string, recordsHash: string} | null}
 */
function readFnbSalesRecordsFrozenSuccessor(root) {
  try {
    root = resolve(root)
    const git = (...args) => execFileSync('git', ['--no-replace-objects',
      '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
        GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
    })
    const text = (...args) => git(...args).toString().trim()
    const blob = (ref, path) => git('show', `${ref}:${path}`)
    const changed = (from, to) => git('diff', '--no-renames', '--name-only', '-z', from, to, '--').toString().split('\0').filter(Boolean)
    const parents = ref => text('show', '-s', '--format=%P', ref)
    const tree = ref => text('rev-parse', `${ref}^{tree}`)
    const main = text('rev-parse', '--verify', 'refs/remotes/origin/main')
    const head = text('rev-parse', '--verify', 'HEAD')
    if (!text('ls-tree', main, '--', GRANT)) return BLOCKED
    const grantBytes = blob(main, GRANT)
    const grant = JSON.parse(grantBytes)
    const revision = grant.freezeAndLineageRevision
    if (!revision) return BLOCKED
    if (grant.taskId !== TASK || grant.approvedBy !== 'Founder' || !['ACTIVE', 'CLOSED'].includes(grant.status) ||
        grant.frontReceiptRevision?.signedPayloadSha256 !== SIGNED || revision.signedPayloadSha256 !== SIGNED ||
        revision.mainBase !== MAIN_BASE || revision.productionBase !== PRODUCTION ||
        !COMMIT.test(revision.projectionSource) || !COMMIT.test(revision.projectionTree)) return BLOCKED
    if (resolve(text('rev-parse', '--show-toplevel')) !== root || resolve(root, EXECUTOR) !== __filename ||
        !['git@github.com:jasonmino-ops/light-ops-assistant.git', 'https://github.com/jasonmino-ops/light-ops-assistant.git']
          .includes(text('remote', 'get-url', 'origin')) ||
        text('rev-parse', '--is-shallow-repository') !== 'false' || text('replace', '-l') ||
        /^[a-zS] /m.test(text('ls-files', '-v')) ||
        text('status', '--porcelain=v1', '--untracked-files=all', '--ignore-submodules=none') ||
        text('config', '--name-only', '--list').split('\n').some(key =>
          /^(filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..+\.(?:promisor|partialclonefilter)$|diff\.|core\.attributesfile$)/i.test(key))) return BLOCKED
    for (const path of ['info/grafts', 'info/attributes', 'objects/info/alternates']) {
      if (existsSync(resolve(root, text('rev-parse', '--git-path', path)))) return BLOCKED
    }
    git('merge-base', '--is-ancestor', MAIN_BASE, main)
    const orderingPresent = !!text('ls-tree', main, '--', ORDERING_GRANT)
    const ordering = orderingPresent ? JSON.parse(blob(main, ORDERING_GRANT)) : null
    if (orderingPresent && (!ordering || ordering.taskId !== ORDERING_TASK || ordering.approvedBy !== 'Founder' ||
        ordering.schemaVersion !== 1 || !['predecessor', 'pickerProjection', 'pickerSource', 'readerSource', 'releaseSha', 'releaseTree']
          .every(key => COMMIT.test(ordering[key])) ||
        !HASH.test(ordering.readerSha256) || !HASH.test(ordering.pickerSha256))) return BLOCKED

    const isOrderingRelease = ordering && head === ordering.releaseSha
    const isRelease = parents(head) === PRODUCTION
    const releaseRevision = revision.tabletCoreManifestCompatibility ?? revision
    // The audited production variant must not replace the original main admission.
    const projection = isRelease || isOrderingRelease ? releaseRevision : revision
    const projected = projection.projectionSource
    if (!COMMIT.test(projected) || !COMMIT.test(projection.projectionTree)) return BLOCKED
    const variant = isRelease || isOrderingRelease ? revision.projectionPathSha256 : grant.authorizedPathSha256
    const protectedPaths = [CASHIER, RECORDS, EXECUTOR, ...CONSUMERS]
    if (!variant || !protectedPaths.every(path => HASH.test(variant[path]))) return BLOCKED
    const auditedPaths = Object.keys(variant)
    let checkoutPaths = auditedPaths
    if (ordering) {
      const { predecessor, pickerProjection, pickerSource, readerSource, releaseSha, releaseTree } = ordering
      const originalSource = releaseRevision.projectionSource
      const approvedReleaseInputs = revision.projectionPathSha256
      const scope = JSON.parse(blob(main, ORDERING_SCOPE))
      const corePaths = Object.keys(approvedReleaseInputs)
      git('merge-base', '--is-ancestor', originalSource, main)
      git('merge-base', '--is-ancestor', scope.featureMergeCommitSha, main)
      git('merge-base', '--is-ancestor', pickerSource, scope.featureMergeCommitSha)
      git('merge-base', '--is-ancestor', readerSource, main)
      git('merge-base', '--is-ancestor', releaseSha, main)
      if (scope.taskId !== ORDERING_TASK || scope.approvedBy !== 'Founder' || scope.status !== 'CLOSED' ||
          !samePaths(scope.authorizedPaths, [ORDERING_PICKER]) ||
          scope.authorizedPathSha256[ORDERING_PICKER] !== ordering.pickerSha256 ||
          predecessor !== ORDERING_BASE || pickerProjection !== ORDERING_PROJECTION ||
          parents(originalSource) !== PRODUCTION || parents(predecessor) !== PRODUCTION ||
          tree(originalSource) !== releaseRevision.projectionTree || tree(predecessor) !== releaseRevision.projectionTree ||
          !samePaths(changed(PRODUCTION, predecessor), corePaths) ||
          (predecessor !== originalSource && !text('show', '-s', '--format=%B', predecessor)
            .endsWith(`
(cherry picked from commit ${originalSource})`)) ||
          !corePaths.every(path => sha(blob(predecessor, path)) === approvedReleaseInputs[path]) ||
          parents(pickerProjection) !== predecessor || parents(releaseSha) !== pickerProjection ||
          tree(releaseSha) !== releaseTree ||
          !samePaths(changed(predecessor, pickerProjection), [ORDERING_PICKER]) ||
          !samePaths(changed(pickerProjection, releaseSha), [EXECUTOR]) ||
          !samePaths(changed(predecessor, releaseSha), [ORDERING_PICKER, EXECUTOR]) ||
          !samePaths(changed(parents(pickerSource), pickerSource), [ORDERING_PICKER]) ||
          tree(parents(readerSource)) !== tree(predecessor) ||
          !samePaths(changed(parents(readerSource), readerSource), [EXECUTOR]) ||
          !text('show', '-s', '--format=%B', pickerProjection).endsWith(`
(cherry picked from commit ${pickerSource})`) ||
          !text('show', '-s', '--format=%B', releaseSha).endsWith(`
(cherry picked from commit ${readerSource})`) ||
          sha(blob(pickerProjection, ORDERING_PICKER)) !== ordering.pickerSha256 ||
          sha(blob(pickerSource, ORDERING_PICKER)) !== ordering.pickerSha256 ||
          sha(blob(parents(pickerSource), ORDERING_PICKER)) !== sha(blob(predecessor, ORDERING_PICKER)) ||
          sha(blob(readerSource, EXECUTOR)) !== ordering.readerSha256 ||
          sha(blob(releaseSha, EXECUTOR)) !== ordering.readerSha256) return BLOCKED
    }
    if (isOrderingRelease) {
      if (!matches(ORDERING_PICKER, ordering.pickerSha256)) return BLOCKED
    } else if (isRelease) {
      git('merge-base', '--is-ancestor', projected, main)
      if (parents(projected) !== PRODUCTION || tree(projected) !== projection.projectionTree ||
          tree(head) !== projection.projectionTree || !samePaths(changed(PRODUCTION, head), auditedPaths) ||
          (head !== projected && !text('show', '-s', '--format=%B', head).endsWith(`\n(cherry picked from commit ${projected})`))) return BLOCKED
    } else {
      git('merge-base', '--is-ancestor', MAIN_BASE, head)
      if (!blob(head, GRANT).equals(grantBytes) || !samePaths(grant.authorizedPaths, auditedPaths)) return BLOCKED
      const expectedChanges = [...auditedPaths, GRANT]
      if (!samePaths(changed(MAIN_BASE, head), expectedChanges)) {
        // After admission, retain proof of the original complete package
        // without turning unrelated files into frozen inputs on later main.
        const admitted = text('log', '--first-parent', '--reverse', '--format=%H', `${MAIN_BASE}..${main}`, '--', RECORDS).split('\n')[0]
        if (!admitted || !samePaths(changed(MAIN_BASE, admitted), expectedChanges) ||
            !auditedPaths.every(path => sha(blob(admitted, path)) === variant[path])) return BLOCKED
        git('merge-base', '--is-ancestor', projected, admitted)
        git('merge-base', '--is-ancestor', admitted, head)
        checkoutPaths = protectedPaths
      }
    }

    function matches(path, hash) {
      if (!HASH.test(hash) || !/^100644 blob [0-9a-f]{40}\t/.test(text('ls-tree', head, '--', path)) ||
          !/^100644 [0-9a-f]{40} 0\t/.test(text('ls-files', '--stage', '--', path))) return false
      const file = resolve(root, path)
      for (let parent = dirname(file); parent !== root; parent = dirname(parent)) {
        if (!parent.startsWith(root + '/') || !lstatSync(parent).isDirectory()) return false
      }
      const stat = lstatSync(file)
      return stat.isFile() && !(stat.mode & 0o111) && sha(blob(head, path)) === hash &&
        sha(blob('', path)) === hash && sha(readFileSync(file)) === hash
    }
    if (!matches('tests/support/fnb-frozen-continuity.cjs', 'ade635252fff0b6b21fdc44624a6ace4ae58405fdc822dc2fc63d2c023cfcb60')) return BLOCKED
    const continuity = require('./fnb-frozen-continuity.cjs').proof({
      git, text, blob, parents, tree, changed, sha, main, current: head, matches,
    }, false)
    function readTabletV2() {
      const receiptBytes = blob(main, TABLET_V2_GRANT)
      const receipt = JSON.parse(receiptBytes)
      if (receipt.version !== 1 || receipt.taskId !== TABLET_V2_TASK || receipt.approvedBy !== 'Founder' ||
          receipt.status !== 'APPROVED' || receipt.base !== TABLET_V2_BASE || receipt.productTree !== TABLET_V2_TREE ||
          receipt.productManifestSha256 !== TABLET_V2_MANIFEST || !COMMIT.test(receipt.validationTree) ||
          !HASH.test(receipt.scopeSha256) || !HASH.test(receipt.cashierSha256) || !HASH.test(receipt.readerSha256)) return null
      const registration = text('log', '--first-parent', '--reverse', '--format=%H',
        `${TABLET_V2_BASE}..${main}`, '--', TABLET_V2_GRANT).split('\n')[0]
      if (!COMMIT.test(registration)) return null
      const [base, administrativeSource, ...otherParents] = parents(registration).split(' ')
      if (base !== TABLET_V2_BASE || !administrativeSource || otherParents.length ||
          parents(administrativeSource) !== base || tree(registration) !== tree(administrativeSource) ||
          !samePaths(changed(base, registration), [TABLET_V2_GRANT, TABLET_V2_SCOPE]) ||
          !blob(registration, TABLET_V2_GRANT).equals(receiptBytes)) return null
      const originalScopeBytes = blob(registration, TABLET_V2_SCOPE)
      const scope = JSON.parse(originalScopeBytes)
      if (sha(originalScopeBytes) !== receipt.scopeSha256 || scope.taskId !== TABLET_V2_TASK ||
          scope.approvedBy !== 'Founder' || scope.status !== 'ACTIVE' || scope.trustedRef !== 'origin/main' ||
          scope.baseOriginMainSha !== base || scope.closeAfter !== 'FEATURE_MERGE' ||
          scope.authorizationType !== 'FOUNDER_APPROVED_TASK_SCOPED_EXCEPTION' ||
          scope.lineageMode !== 'PRE_COMMIT_CONTENT_SHA256' || scope.featureBranch !== 'codex/es-tablet-order-01-field-ux-v2' ||
          !Array.isArray(scope.authorizedPaths) || !samePaths(Object.keys(scope.authorizedPathSha256 ?? {}), scope.authorizedPaths) ||
          !TABLET_V2_PROTECTED.every(path => scope.authorizedPaths.includes(path)) ||
          scope.authorizedPathSha256[CASHIER] !== receipt.cashierSha256 || scope.authorizedPathSha256[EXECUTOR] !== receipt.readerSha256) return null

      function exactFeature(feature) {
        const [validation, registrationParent, ...extra] = parents(feature).split(' ')
        if (!validation || registrationParent !== registration || extra.length) return false
        const product = parents(validation)
        return COMMIT.test(product) && parents(product) === TABLET_V2_PARENT && parents(TABLET_V2_PARENT) === base &&
          tree(product) === TABLET_V2_TREE && tree(validation) === receipt.validationTree &&
          samePaths(changed(validation, feature), [TABLET_V2_GRANT, TABLET_V2_SCOPE]) &&
          samePaths(changed(registration, feature), scope.authorizedPaths) &&
          scope.authorizedPaths.every(path => /^100644 blob /m.test(text('ls-tree', feature, '--', path)) &&
            sha(blob(feature, path)) === scope.authorizedPathSha256[path])
      }
      function exactMerge(merge) {
        const [first, feature, ...extra] = parents(merge).split(' ')
        return first === registration && !!feature && !extra.length && tree(merge) === tree(feature) && exactFeature(feature)
      }
      const currentScope = blob(main, TABLET_V2_SCOPE)
      if (main === registration) {
        if (!exactFeature(head) && !exactMerge(head)) return null
      } else {
        const admitted = text('log', '--first-parent', '--reverse', '--format=%H', `${registration}..${main}`, '--', CASHIER).split('\n')[0]
        if (!COMMIT.test(admitted) || !exactMerge(admitted)) return null
        git('merge-base', '--is-ancestor', admitted, head)
        // The checkout is admitted history or a separately verified pre-merge delta.
        if (receipt.readerSha256 !== continuity.previous || sha(blob(admitted, EXECUTOR)) !== receipt.readerSha256) return null
        if (!currentScope.equals(originalScopeBytes)) {
          const { status, featureMergeCommitSha, closedAt, closeReason, ...retained } = JSON.parse(currentScope)
          const { status: active, ...before } = scope
          if (status !== 'CLOSED' || featureMergeCommitSha !== admitted || !Number.isFinite(Date.parse(closedAt)) ||
              Date.parse(closedAt) < Date.parse(scope.approvedAt) || JSON.stringify(before) !== JSON.stringify(retained)) return null
        }
      }
      if (!matches(TABLET_V2_GRANT, sha(receiptBytes)) || !matches(TABLET_V2_SCOPE, sha(currentScope))) return null
      return receipt
    }
    const hasTabletV2 = !isRelease && !isOrderingRelease && !!text('ls-tree', head, '--', TABLET_V2_GRANT)
    const tabletV2 = hasTabletV2 ? readTabletV2() : null
    if (hasTabletV2 && !tabletV2) return BLOCKED
    let readerHash = variant[EXECUTOR]
    if (isOrderingRelease) {
      readerHash = ordering.readerSha256
    } else if (!isRelease && ordering) {
      const admission = text('log', '--first-parent', '-1', '--format=%H', main, '--', ORDERING_GRANT)
      const afterAdmission = text('rev-list', '--count', `${head}..${admission}`) === '0'
      if (afterAdmission || sha(blob(head, EXECUTOR)) !== readerHash || text('ls-tree', head, '--', ORDERING_GRANT)) {
        git('merge-base', '--is-ancestor', admission, head)
        if (!matches(ORDERING_GRANT, sha(blob(main, ORDERING_GRANT))) ||
            sha(blob(tabletV2?.base ?? main, EXECUTOR)) !== ordering.readerSha256) return BLOCKED
        readerHash = ordering.readerSha256
      }
    }
    if (!tabletV2) return BLOCKED
    readerHash = continuity.expectedReader
    const cashierHash = tabletV2?.cashierSha256 ?? variant[CASHIER]
    const printBase = isRelease || isOrderingRelease ? PRODUCTION : MAIN_BASE
    if (!checkoutPaths.every(path => matches(path, path === CASHIER ? cashierHash : path === EXECUTOR ? readerHash : variant[path])) ||
        !matches(PRINT, sha(blob(printBase, PRINT)))) return BLOCKED
    return { cashierHash, recordsHash: variant[RECORDS] }
  } catch {
    return BLOCKED
  }
}

module.exports = { readFnbSalesRecordsFrozenSuccessor }
