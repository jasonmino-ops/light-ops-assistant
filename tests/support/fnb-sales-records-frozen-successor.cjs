'use strict'

const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync, lstatSync, readFileSync } = require('node:fs')
const { dirname, resolve } = require('node:path')

const TASK = 'ES-FNB-SALES-RECORD-OPTIMIZATION-01'
const GRANT = `docs/change-gates/exceptions/${TASK}.json`
const EXECUTOR = 'tests/support/fnb-sales-records-frozen-successor.cjs'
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
  let registered = false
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
    if (!text('ls-tree', main, '--', GRANT)) return null
    const grantBytes = blob(main, GRANT)
    registered = true
    const grant = JSON.parse(grantBytes)
    const revision = grant.freezeAndLineageRevision
    if (!revision) return null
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
    const isRelease = parents(head) === PRODUCTION
    // A Production-only test successor does not replace the originally
    // admitted main source used by later main-side ancestry verification.
    const projection = isRelease && revision.tabletCoreManifestCompatibility
      ? revision.tabletCoreManifestCompatibility : revision
    const projected = projection.projectionSource
    if (!COMMIT.test(projected) || !COMMIT.test(projection.projectionTree)) return BLOCKED
    const variant = isRelease ? revision.projectionPathSha256 : grant.authorizedPathSha256
    const protectedPaths = [CASHIER, RECORDS, EXECUTOR, ...CONSUMERS]
    if (!variant || !protectedPaths.every(path => HASH.test(variant[path]))) return BLOCKED
    const auditedPaths = Object.keys(variant)
    let checkoutPaths = auditedPaths
    if (isRelease) {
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
    if (!checkoutPaths.every(path => matches(path, variant[path])) ||
        !matches(PRINT, sha(blob(isRelease ? PRODUCTION : MAIN_BASE, PRINT)))) return BLOCKED
    return { cashierHash: variant[CASHIER], recordsHash: variant[RECORDS] }
  } catch {
    return registered ? BLOCKED : null
  }
}

module.exports = { readFnbSalesRecordsFrozenSuccessor }
