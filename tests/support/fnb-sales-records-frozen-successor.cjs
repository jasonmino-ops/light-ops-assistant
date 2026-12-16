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
const TABLET_TASK = 'ES-TABLET-ORDER-01-FIELD-UX-V2'
const TABLET_SCOPE = 'docs/change-gates/exceptions/' + TABLET_TASK + '.json'
const TABLET_RELEASE_GRANT = 'docs/change-gates/' + TABLET_TASK + '-FNB-RELEASE-SUCCESSOR.json'
const TABLET_RELEASE_BASE = 'bb339ea0817c3ebb9205ccc97ddb1fd867be38c1'
const TABLET_PAIRING_SOURCE = '444f591bd8a39696c3aa7dd32d8e89bf90e8b524'
const TABLET_RUNTIME = '9486cb94f206d6b4e68f596d93dfa2f076c8d364'
const TABLET_PROJECTION = '559327d2f231aa012bc615859f9be2fe19683632'
const TABLET_PAIRING_UI = 'tests/tablet-order-ui.spec.ts'
const TABLET_COMPANIONS = ['tests/dine-in-m1-contract.test.ts', 'tests/tablet-order-document.test.ts',
  'tests/tablet-order-security.test.ts']
const MOBILE_TASK = 'ES-TABLET-ORDER-01-MOBILE-MANAGEMENT'
const MOBILE_GRANT = 'docs/change-gates/' + MOBILE_TASK + '-FNB-RELEASE-SUCCESSOR.json'
const MOBILE_MAIN = '901ebb7eb1a4d978afeffa609ce79b90c21198d0'
const MOBILE_BASE = '6ae3e177fdb39412e2a66eacdcd9189f4c4312d1'
const MOBILE_SOURCE = '5ddea8d44db81802c4e912ee44843bbd33154eb1'
const MOBILE_PROJECTION = '3ccb3414faa255e45625e3d619b5db01b7a224f2'
const MOBILE_UI = ['app/desktop/tablet/TabletDeviceManager.tsx', 'app/home/computer-client/page.tsx']
const MOBILE_PREDECESSOR_GRANT = 'e25acb6e534a333b7e7954a4dd8cab68c6610d20ba40a456187eeb65b1abd00e'
const IMAGE_TASK = 'ES-TABLET-ORDER-01-FIELD-IMAGES'
const IMAGE_GRANT = 'docs/change-gates/' + IMAGE_TASK + '-FNB-RELEASE-SUCCESSOR.json'
const IMAGE_BASE = 'eecd9670b89926889625dbda81953713c38363d6'
const IMAGE_MAIN = 'bfad50ad6058701f5d183339beab0da14bca0cff'
const IMAGE_SOURCE = 'b63d6ef616cd25257bcbda0cec2468d52ac64ea1'
const IMAGE_PATHS = ['lib/tablet/catalog.ts', 'next.config.ts', 'tests/electronic-menu-data.test.ts']
const IMAGE_PREDECESSOR_GRANT = 'd8e2892f783c9190944e0e145b01ccb8761a3eef32102575bdfba055e8f31cb5'
const HANDOFF_TASK = 'ES-TABLET-ORDER-01-FIELD-HANDOFF-RELEASE'
const HANDOFF_GRANT = 'docs/change-gates/' + HANDOFF_TASK + '-FNB-RELEASE-SUCCESSOR.json'
const HANDOFF_BASE = '80ca0471453436ad197369f75df3ce55d8314381'
const HANDOFF_MAIN_BASE = 'c3f442db09ce9aad082c54d996a3a561bffb5b2b'
const IMAGE_GRANT_SHA256 = '88476b3377a3b888e48531a981928fb45998c476611d368ee552d7d92306d5cb'
const HANDOFF_PATHS = {
  "PRIMARY": [
    "app/api/tablet-staff/policy/route.ts",
    "app/desktop/tablet/TabletDeviceManager.tsx",
    "app/desktop/tablet/TabletPendingPanel.tsx",
    "app/desktop/tablet/tablet-order-card.module.css",
    "app/tablet/TabletApp.tsx",
    "app/tablet/components/Handoff.tsx",
    "app/tablet/components/TabletScanner.tsx",
    "lib/tablet/contracts.ts",
    "lib/tablet/crypto.ts",
    "lib/tablet/i18n.ts",
    "lib/tablet/policy.ts",
    "lib/tablet/sessions.ts",
    "tests/tablet-order-contract.test.ts"
  ],
  "COMPATIBLE_STANDBY": [
    "app/api/tablet-staff/policy/route.ts",
    "app/desktop/tablet/TabletDeviceManager.tsx",
    "app/tablet/components/Handoff.tsx",
    "lib/tablet/contracts.ts",
    "lib/tablet/crypto.ts",
    "lib/tablet/policy.ts",
    "lib/tablet/sessions.ts",
    "tests/tablet-order-contract.test.ts"
  ]
}
const HANDOFF_INPUTS = {
  "PRIMARY": {
    "source": "b9af2af8855dc7d05152b1be9790fb8e7c4f40b5",
    "projection": "2fbddfdc211d0b3516473204965fe356fd4c4fc2"
  },
  "COMPATIBLE_STANDBY": {
    "source": "6ea937233ec7160b6ec9200cf605e75e7501b675",
    "projection": "df590d02b81f5d83a53463cbf179f0cc9764dedf"
  }
}
const HASH = /^[0-9a-f]{64}$/
const COMMIT = /^[0-9a-f]{40}$/
const BLOCKED = Object.freeze({ blocked: true })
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
    const current = text('rev-parse', '--verify', 'HEAD')
    let handoffCandidate = null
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
    if (!matchesCurrent('tests/support/fnb-frozen-continuity.cjs', 'ade635252fff0b6b21fdc44624a6ace4ae58405fdc822dc2fc63d2c023cfcb60')) return BLOCKED
    const { anchor: checkout, replacements } = require('./fnb-frozen-continuity.cjs').proof({
      git, text, blob, parents, tree, changed, sha, main, current, matches: matchesCurrent,
    }, true)
    let head = checkout
    const projectedRole = Object.keys(HANDOFF_INPUTS).find(role => parents(checkout) === HANDOFF_INPUTS[role].projection)
    if (projectedRole) {
      if (!text('ls-tree', main, '--', HANDOFF_GRANT)) return BLOCKED
      const recordBytes = blob(main, HANDOFF_GRANT)
      const record = JSON.parse(recordBytes)
      const candidates = Array.isArray(record.candidates) ? record.candidates : []
      if (!samePaths(candidates.map(candidate => candidate?.role), Object.keys(HANDOFF_INPUTS)) ||
          new Set(candidates.map(candidate => candidate?.releaseSha)).size !== 2 ||
          !candidates.every(candidate => COMMIT.test(candidate.releaseSha ?? '') &&
            candidate.source === HANDOFF_INPUTS[candidate.role].source &&
            candidate.projection === HANDOFF_INPUTS[candidate.role].projection)) return BLOCKED
      const selected = candidates.filter(candidate => candidate?.releaseSha === checkout && candidate.role === projectedRole)
      if (selected.length !== 1) return BLOCKED
      if (selected.length) {
        const [candidate] = selected
        const outPaths = HANDOFF_PATHS[candidate.role]
        const { source, projection, releaseTree, readerSource, readerSha256, productSha256 } = candidate
        const registration = text('log', '--first-parent', '--reverse', '--format=%H',
          HANDOFF_MAIN_BASE + '..' + main, '--', HANDOFF_GRANT).split('\n')[0]
        if (selected.length !== 1 || !Array.isArray(outPaths) ||
            record.schemaVersion !== 1 || record.taskId !== HANDOFF_TASK ||
            record.approvedBy !== 'Founder' || record.status !== 'APPROVED' ||
            record.sourceMain !== HANDOFF_MAIN_BASE || record.productionBase !== HANDOFF_BASE ||
            record.migrationCount !== 0 || record.fieldVerified !== false || record.releaseAuthority !== false ||
            !samePaths(record.industryScope ?? [], ['FOOD']) ||
            ![source, projection, releaseTree, readerSource, registration].every(value => COMMIT.test(value ?? '')) ||
            !HASH.test(readerSha256 ?? '') || !samePaths(Object.keys(productSha256 ?? {}), outPaths) ||
            !blob(registration, HANDOFF_GRANT).equals(recordBytes)) return BLOCKED
        const imageRecord = blob(main, IMAGE_GRANT)
        if (sha(imageRecord) !== IMAGE_GRANT_SHA256 || JSON.parse(imageRecord).releaseSha !== HANDOFF_BASE)
          return BLOCKED
        for (const ref of [HANDOFF_MAIN_BASE, source, readerSource])
          git('merge-base', '--is-ancestor', ref, main)
        git('merge-base', '--is-ancestor', source, registration)
        git('merge-base', '--is-ancestor', readerSource, registration)
        const sourceBase = parents(source)
        const mappedFrom = (destination, original) => text('show', '-s', '--format=%B', destination)
          .endsWith('\n(cherry picked from commit ' + original + ')')
        if (!COMMIT.test(sourceBase) || parents(projection) !== HANDOFF_BASE ||
            parents(readerSource) !== projection || parents(checkout) !== projection ||
            tree(readerSource) !== releaseTree || tree(checkout) !== releaseTree ||
            !mappedFrom(projection, source) || !mappedFrom(checkout, readerSource) ||
            !samePaths(changed(sourceBase, source), outPaths) ||
            !samePaths(changed(HANDOFF_BASE, projection), outPaths) ||
            !samePaths(changed(projection, readerSource), [EXECUTOR]) ||
            !samePaths(changed(HANDOFF_BASE, checkout), [...outPaths, EXECUTOR]) ||
            sha(blob(readerSource, EXECUTOR)) !== readerSha256 ||
            !matchesCheckout(EXECUTOR, readerSha256) ||
            !outPaths.every(path => {
              const expected = productSha256[path]
              const predecessor = (ref) => text('ls-tree', ref, '--', path)
                ? sha(blob(ref, path)) : null
              return HASH.test(expected) && predecessor(sourceBase) === predecessor(HANDOFF_BASE) &&
                sha(blob(source, path)) === expected && matchesCheckout(path, expected)
            })) return BLOCKED
        handoffCandidate = candidate
        head = HANDOFF_BASE
      }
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
    function readTabletRelease(receipt, matchesFrozen = matches) {
      if (ordering?.releaseSha !== TABLET_RELEASE_BASE ||
          receipt.schemaVersion !== 1 || receipt.taskId !== TABLET_TASK ||
          receipt.approvedBy !== 'Founder' || receipt.status !== 'APPROVED' ||
          receipt.productionBase !== TABLET_RELEASE_BASE || receipt.projectionSha !== TABLET_PROJECTION ||
          !['closureSha', 'productMergeSha', 'readerSource', 'releaseSha', 'releaseTree']
            .every(key => COMMIT.test(receipt[key])) || !HASH.test(receipt.readerSha256)) return BLOCKED

      const { closureSha, productMergeSha, readerSource, releaseSha, releaseTree } = receipt
      git('merge-base', '--is-ancestor', closureSha, main)
      git('merge-base', '--is-ancestor', productMergeSha, closureSha)
      git('merge-base', '--is-ancestor', readerSource, main)
      git('merge-base', '--is-ancestor', TABLET_RELEASE_BASE, TABLET_PROJECTION)
      const scope = JSON.parse(blob(closureSha, TABLET_SCOPE))
      const successorPaths = [EXECUTOR, ...TABLET_COMPANIONS]
      const sourceBase = parents(readerSource)
      if (!COMMIT.test(sourceBase) || parents(sourceBase) !== TABLET_PROJECTION + ' ' + TABLET_RUNTIME ||
          tree(sourceBase) !== tree(TABLET_PROJECTION)) return BLOCKED
      if (!blob(main, TABLET_SCOPE).equals(blob(closureSha, TABLET_SCOPE)) ||
          scope.taskId !== TABLET_TASK || scope.approvedBy !== 'Founder' || scope.status !== 'CLOSED' ||
          scope.featureMergeCommitSha !== productMergeSha || !Array.isArray(scope.authorizedPaths) ||
          scope.authorizedPaths.length !== 29 || new Set(scope.authorizedPaths).size !== 29 ||
          !TABLET_COMPANIONS.every(path => scope.authorizedPaths.includes(path)) ||
          !samePaths(changed(sourceBase, readerSource), successorPaths) ||
          parents(releaseSha) !== TABLET_PROJECTION || tree(releaseSha) !== releaseTree ||
          !samePaths(changed(TABLET_PROJECTION, releaseSha), successorPaths) ||
          !text('show', '-s', '--format=%B', releaseSha).endsWith('\n(cherry picked from commit ' + readerSource + ')') ||
          sha(blob(readerSource, EXECUTOR)) !== receipt.readerSha256 ||
          !matchesFrozen(EXECUTOR, receipt.readerSha256) ||
          !samePaths(Object.keys(receipt.companionSha256 ?? {}), TABLET_COMPANIONS) ||
          !TABLET_COMPANIONS.every(path => {
            const expected = receipt.companionSha256[path]
            return sha(blob(readerSource, path)) === expected && matchesFrozen(path, expected)
          })) return BLOCKED

      const runtimePaths = scope.authorizedPaths.filter(path => !path.startsWith('tests/'))
      if (runtimePaths.length !== 22 ||
          !samePaths(changed(TABLET_RELEASE_BASE, TABLET_PROJECTION), [...runtimePaths, TABLET_PAIRING_UI]) ||
          !matchesFrozen(TABLET_PAIRING_UI, sha(blob(TABLET_PAIRING_SOURCE, TABLET_PAIRING_UI))) ||
          !runtimePaths.every(path => {
            const expected = scope.authorizedPathSha256[path]
            return sha(blob(productMergeSha, path)) === expected && matchesFrozen(path, expected)
          }) || ![RECORDS, PRINT, ...CONSUMERS].every(path =>
            matchesFrozen(path, sha(blob(TABLET_RELEASE_BASE, path))))) return BLOCKED

      return { cashierHash: scope.authorizedPathSha256[CASHIER], recordsHash: sha(blob(TABLET_RELEASE_BASE, RECORDS)) }
    }

    const tabletReleaseReceipt = text('ls-tree', main, '--', TABLET_RELEASE_GRANT) ?
      JSON.parse(blob(main, TABLET_RELEASE_GRANT)) : null
    if (tabletReleaseReceipt && head === tabletReleaseReceipt.releaseSha) {
      return readTabletRelease(tabletReleaseReceipt)
    }

    if (text('ls-tree', main, '--', MOBILE_GRANT)) {
      const mobileBytes = blob(main, MOBILE_GRANT)
      const mobile = JSON.parse(mobileBytes)
      let imageSuccessor = false
      let matchesMobile = matches
      if (head !== mobile.releaseSha && text('ls-tree', main, '--', IMAGE_GRANT)) {
        const receiptBytes = blob(main, IMAGE_GRANT)
        const receipt = JSON.parse(receiptBytes)
        if (head === receipt.releaseSha) {
          const { projectionSha, readerSource, releaseTree, readerSha256, productSha256 } = receipt
          if (receipt.schemaVersion !== 1 || receipt.taskId !== IMAGE_TASK ||
              receipt.approvedBy !== 'Founder' || receipt.status !== 'APPROVED' ||
              receipt.sourceMain !== IMAGE_MAIN || receipt.productionBase !== IMAGE_BASE ||
              receipt.productSource !== IMAGE_SOURCE || receipt.migrationCount !== 0 ||
              receipt.fieldVerified !== false || receipt.releaseAuthority !== false ||
              !samePaths(receipt.industryScope ?? [], ['FOOD']) ||
              ![projectionSha, readerSource, releaseTree].every(value => COMMIT.test(value ?? '')) ||
              !HASH.test(readerSha256 ?? '') || !samePaths(Object.keys(productSha256 ?? {}), IMAGE_PATHS) ||
              mobile.releaseSha !== IMAGE_BASE || sha(mobileBytes) !== IMAGE_PREDECESSOR_GRANT) return BLOCKED

          for (const ref of [IMAGE_MAIN, IMAGE_SOURCE, readerSource]) git('merge-base', '--is-ancestor', ref, main)
          const registration = text('log', '--first-parent', '--reverse', '--format=%H',
            IMAGE_MAIN + '..' + main, '--', IMAGE_GRANT).split('\n')[0]
          const mappedFrom = (projection, source) => text('show', '-s', '--format=%B', projection)
            .endsWith('\n(cherry picked from commit ' + source + ')')
          if (!registration || !blob(registration, IMAGE_GRANT).equals(receiptBytes) ||
              parents(projectionSha) !== IMAGE_BASE || parents(readerSource) !== projectionSha ||
              parents(head) !== projectionSha || tree(readerSource) !== releaseTree || tree(head) !== releaseTree ||
              !mappedFrom(projectionSha, IMAGE_SOURCE) || !mappedFrom(head, readerSource) ||
              !samePaths(changed(parents(IMAGE_SOURCE), IMAGE_SOURCE), IMAGE_PATHS) ||
              !samePaths(changed(IMAGE_BASE, projectionSha), IMAGE_PATHS) ||
              !samePaths(changed(projectionSha, readerSource), [EXECUTOR]) ||
              !samePaths(changed(IMAGE_BASE, head), [...IMAGE_PATHS, EXECUTOR]) ||
              sha(blob(readerSource, EXECUTOR)) !== readerSha256 || !matches(EXECUTOR, readerSha256) ||
              !IMAGE_PATHS.every(path => {
                const approved = productSha256[path]
                return HASH.test(approved) && sha(blob(parents(IMAGE_SOURCE), path)) === sha(blob(IMAGE_BASE, path)) &&
                  sha(blob(IMAGE_SOURCE, path)) === approved && matches(path, approved)
              })) return BLOCKED

          // Keep the previous release's complete proof on its exact historical inputs.
          matchesMobile = (path, digest) => sha(blob(IMAGE_BASE, path)) === digest &&
            matches(path, path === EXECUTOR ? readerSha256 : (productSha256[path] ?? digest))
          imageSuccessor = true
        }
      }
      if (head === mobile.releaseSha || imageSuccessor) {
        const { readerSource, releaseSha, releaseTree, readerSha256, uiSha256 } = mobile
        if (mobile.schemaVersion !== 1 || mobile.taskId !== MOBILE_TASK ||
            mobile.approvedBy !== 'Founder' || mobile.status !== 'APPROVED' ||
            mobile.sourceMain !== MOBILE_MAIN || mobile.productionBase !== MOBILE_BASE ||
            mobile.projectionSha !== MOBILE_PROJECTION || mobile.uiSource !== MOBILE_SOURCE ||
            !COMMIT.test(readerSource) || !COMMIT.test(releaseTree) || !HASH.test(readerSha256) ||
            !samePaths(Object.keys(uiSha256 ?? {}), MOBILE_UI) ||
            tabletReleaseReceipt?.releaseSha !== MOBILE_BASE ||
            sha(blob(main, TABLET_RELEASE_GRANT)) !== MOBILE_PREDECESSOR_GRANT) return BLOCKED

        git('merge-base', '--is-ancestor', MOBILE_MAIN, main)
        git('merge-base', '--is-ancestor', MOBILE_SOURCE, MOBILE_MAIN)
        git('merge-base', '--is-ancestor', readerSource, main)
        const registration = text('log', '--first-parent', '--reverse', '--format=%H',
          MOBILE_MAIN + '..' + main, '--', MOBILE_GRANT).split('\n')[0]
        if (!registration || !blob(registration, MOBILE_GRANT).equals(mobileBytes) ||
            parents(MOBILE_PROJECTION) !== MOBILE_BASE ||
            parents(readerSource) !== MOBILE_PROJECTION || parents(releaseSha) !== MOBILE_PROJECTION ||
            tree(readerSource) !== releaseTree || tree(releaseSha) !== releaseTree ||
            !samePaths(changed(MOBILE_BASE, MOBILE_PROJECTION), MOBILE_UI) ||
            !samePaths(changed(parents(MOBILE_SOURCE), MOBILE_SOURCE), MOBILE_UI) ||
            !samePaths(changed(MOBILE_PROJECTION, readerSource), [EXECUTOR]) ||
            !samePaths(changed(MOBILE_BASE, releaseSha), [...MOBILE_UI, EXECUTOR]) ||
            !text('show', '-s', '--format=%B', MOBILE_PROJECTION).endsWith(
              '\n(cherry picked from commit ' + MOBILE_SOURCE + ')') ||
            !text('show', '-s', '--format=%B', releaseSha).endsWith(
              '\n(cherry picked from commit ' + readerSource + ')') ||
            sha(blob(readerSource, EXECUTOR)) !== readerSha256 || !matchesMobile(EXECUTOR, readerSha256) ||
            !MOBILE_UI.every(path => {
              const approved = uiSha256[path]
              return sha(blob(MOBILE_MAIN, path)) === approved &&
                sha(blob(MOBILE_SOURCE, path)) === approved &&
                sha(blob(parents(MOBILE_SOURCE), path)) === sha(blob(MOBILE_BASE, path)) &&
                matchesMobile(path, approved)
            })) return BLOCKED

        // Revalidate every historical frozen input against its predecessor.
        // Only these three byte-checked successors may differ in the current checkout.
        return readTabletRelease(tabletReleaseReceipt, (path, digest) =>
          sha(blob(MOBILE_BASE, path)) === digest &&
          matchesMobile(path, path === EXECUTOR ? readerSha256 : (MOBILE_UI.includes(path) ? uiSha256[path] : digest)))
      }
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
      if (!handoffCandidate) return matchesCheckout(path, hash)
      if (sha(blob(HANDOFF_BASE, path)) !== hash) return false
      const expected = path === EXECUTOR ? handoffCandidate.readerSha256 : (handoffCandidate.productSha256[path] ?? hash)
      return matchesCheckout(path, expected)
    }

    function matchesCheckout(path, hash) {
      // Original proofs must still hold on the exact historical release. Only
      // registered later changes may alter the bytes required on the real checkout.
      return HASH.test(hash) && sha(blob(checkout, path)) === hash &&
        matchesCurrent(path, replacements.get(path) ?? hash)
    }
    function matchesCurrent(path, hash) {
      if (!HASH.test(hash) || !/^100644 blob [0-9a-f]{40}\t/.test(text('ls-tree', current, '--', path)) ||
          !/^100644 [0-9a-f]{40} 0\t/.test(text('ls-files', '--stage', '--', path))) return false
      const file = resolve(root, path)
      for (let parent = dirname(file); parent !== root; parent = dirname(parent)) {
        if (!parent.startsWith(root + '/') || !lstatSync(parent).isDirectory()) return false
      }
      const stat = lstatSync(file)
      return stat.isFile() && !(stat.mode & 0o111) && sha(blob(current, path)) === hash &&
        sha(blob('', path)) === hash && sha(readFileSync(file)) === hash
    }
    let readerHash = variant[EXECUTOR]
    if (isOrderingRelease) {
      readerHash = ordering.readerSha256
    } else if (!isRelease && ordering) {
      const admission = text('log', '--first-parent', '-1', '--format=%H', main, '--', ORDERING_GRANT)
      const afterAdmission = text('rev-list', '--count', `${head}..${admission}`) === '0'
      if (afterAdmission || sha(blob(head, EXECUTOR)) !== readerHash || text('ls-tree', head, '--', ORDERING_GRANT)) {
        git('merge-base', '--is-ancestor', admission, head)
        if (!matches(ORDERING_GRANT, sha(blob(main, ORDERING_GRANT))) ||
            sha(blob(main, EXECUTOR)) !== ordering.readerSha256) return BLOCKED
        readerHash = ordering.readerSha256
      }
    }
    const printBase = isRelease || isOrderingRelease ? PRODUCTION : MAIN_BASE
    if (!checkoutPaths.every(path => matches(path, path === EXECUTOR ? readerHash : variant[path])) ||
        !matches(PRINT, sha(blob(printBase, PRINT)))) return BLOCKED
    return { cashierHash: variant[CASHIER], recordsHash: variant[RECORDS] }
  } catch {
    return BLOCKED
  }
}

module.exports = { readFnbSalesRecordsFrozenSuccessor }
