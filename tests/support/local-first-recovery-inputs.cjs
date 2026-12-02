'use strict'

// Exact reviewed test inputs, not a Scope exception or release authorization.
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { lstatSync, readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { PRINT_SOURCE_BASELINE, readPrintProtectedSourceBaseline } = require('./print-protected-source-baseline.cjs')
const RECORD = 'tests/support/local-first-recovery-inputs.json'
const READER = 'tests/support/local-first-recovery-inputs.cjs'
// Independent, nonrecursive identity for every reviewed product/test input.
// This reader's own identity is bound by the final external review evidence.
const INPUTS_DIGEST = '3364684381a073828ca76db65c82d8ce38d90dedfb6d107381220c4355844128'
const RECOVERY_PATHS = Object.freeze([
  'app/api/ops/tenants/[tenantId]/stores/[storeId]/v3-print-control-plane/finalization.ts',
  'app/api/ops/tenants/[tenantId]/stores/[storeId]/v3-print-control-plane/route.ts',
  'lib/v3-legacy-seven/clean-start.ts',
  'tests/cashier-realtime-integration.test.ts',
  'tests/dine-in-m1-contract.test.ts',
  'tests/es-tray-device-print-contract.test.ts',
  'tests/v3-legacy-seven-clean-start.test.ts',
  'tests/v3-print-control-plane-service.test.ts',
  'tests/v3-reprint-recovery.test.ts',
  'tests/support/print-protected-source-baseline.cjs',
  'tests/support/local-first-recovery-inputs.cjs',
  'tests/support/unchanged-product-baseline.test.cjs',
].sort())
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const split = bytes => bytes.toString('utf8').split('\0').filter(Boolean)
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())

function readLocalFirstRecoveryInputs(root) {
  try {
    root = resolve(root)
    if (!readPrintProtectedSourceBaseline(root)) return null
    const git = (...args) => execFileSync('git', ['--no-replace-objects',
      '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000, maxBuffer: 64 * 1024 * 1024,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
        GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
    })
    const text = (...args) => git(...args).toString('utf8').trim()
    const bytes = readFileSync(resolve(root, RECORD))
    const record = JSON.parse(bytes.toString('utf8'))
    if (!same(Object.keys(record), ['schemaVersion', 'recordType', 'taskId', 'baseline', 'pathsSha256']) ||
        record.schemaVersion !== 1 || record.recordType !== 'TEST_INPUT_EVIDENCE_ONLY' ||
        record.taskId !== 'ES-V727-LOCAL-FIRST-RECOVERY-01' || record.baseline !== PRINT_SOURCE_BASELINE ||
        !same(Object.keys(record.pathsSha256), RECOVERY_PATHS)) return null
    const identity = Object.entries(record.pathsSha256).filter(([path]) => path !== READER)
      .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    if (sha(JSON.stringify(identity)) !== INPUTS_DIGEST) return null
    const allowed = new Set([...RECOVERY_PATHS, RECORD])
    const committedCandidate = text('rev-parse', 'HEAD') !== PRINT_SOURCE_BASELINE
    const deltas = [...new Set([
      ...split(git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', PRINT_SOURCE_BASELINE, 'HEAD')),
      ...split(git('diff', '--cached', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', PRINT_SOURCE_BASELINE)),
      ...split(git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', PRINT_SOURCE_BASELINE)),
      ...split(git('ls-files', '--others', '-z', '--', ...['node_modules', '.next', '.task-state',
        'test-results', 'playwright-report', 'tsconfig.tsbuildinfo'].map(path => ':(top,exclude,literal)' + path))),
    ])]
    if (!same(deltas, allowed)) return null
    const checkedDirectories = new Set([root])
    const regularParents = path => {
      const parts = path.split('/').slice(0, -1)
      let parent = root
      for (const part of parts) {
        parent = resolve(parent, part)
        if (!checkedDirectories.has(parent)) {
          const stat = lstatSync(parent)
          if (!stat.isDirectory() || stat.isSymbolicLink()) return false
          checkedDirectories.add(parent)
        }
      }
      return true
    }
    const regular = path => {
      const stat = lstatSync(resolve(root, path))
      return regularParents(path) && stat.isFile() && !stat.isSymbolicLink() && !(stat.mode & 0o111)
    }
    for (const path of RECOVERY_PATHS) {
      const expected = record.pathsSha256[path]
      if (!/^[a-f0-9]{64}$/.test(expected) || !regular(path) || sha(readFileSync(resolve(root, path))) !== expected) return null
      const baseEntry = text('ls-tree', PRINT_SOURCE_BASELINE, '--', path)
      const baseHash = baseEntry ? sha(git('show', PRINT_SOURCE_BASELINE + ':' + path)) : null
      const headEntry = text('ls-tree', 'HEAD', '--', path)
      const indexEntry = text('ls-files', '--stage', '--', path)
      if ((baseEntry || committedCandidate) && (!headEntry || !indexEntry)) return null
      if (headEntry && !indexEntry) return null
      if (headEntry && (!headEntry.startsWith('100644 blob ') || ![baseHash, expected].includes(sha(git('show', 'HEAD:' + path))))) return null
      if (indexEntry && (!/^100644 [a-f0-9]{40} 0\t/.test(indexEntry) || ![baseHash, expected].includes(sha(git('show', ':' + path))))) return null
    }
    if (!regular(RECORD)) return null
    if (committedCandidate && (!text('ls-tree', 'HEAD', '--', RECORD) || !text('ls-files', '--stage', '--', RECORD))) return null
    for (const ref of ['HEAD:', ':']) {
      const present = ref === ':' ? text('ls-files', '--stage', '--', RECORD) : text('ls-tree', 'HEAD', '--', RECORD)
      if (present && (!present.startsWith(ref === ':' ? '100644 ' : '100644 blob ') || !git('show', ref + RECORD).equals(bytes))) return null
    }
    // Independently hash every remaining raw baseline input. This establishes
    // current payment contracts without importing any historical task grant.
    for (const entry of split(git('ls-tree', '-r', '-z', PRINT_SOURCE_BASELINE))) {
      const match = /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry)
      if (!match) return null
      const [, mode, oid, path] = match
      if (allowed.has(path)) continue
      const full = resolve(root, path), stat = lstatSync(full)
      if (!regularParents(path) || !stat.isFile() || stat.isSymbolicLink() || Boolean(stat.mode & 0o111) !== (mode === '100755')) return null
      const raw = readFileSync(full)
      if (createHash('sha1').update('blob ' + raw.length + '\0').update(raw).digest('hex') !== oid) return null
    }
    return { inputStatus: 'EXACT_RECOVERY_TEST_INPUTS', baseline: PRINT_SOURCE_BASELINE,
      currentPaymentContractKind: 'CROSS_DEVICE_V1', candidatePaths: deltas }
  } catch { return null }
}

module.exports = { RECORD, RECOVERY_PATHS, readLocalFirstRecoveryInputs }
