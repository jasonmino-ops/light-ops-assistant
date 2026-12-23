#!/usr/bin/env node
'use strict';

// Git-object adapter for the existing Scope Guard. The caller pins this code
// and policy to the protected PR base. Candidate objects are read as data.
const { execFileSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { evaluateFile, validateException, validateExceptionGitProvenance } = require('./check-change-scope.js')

const SHA = /^[0-9a-f]{40}$/
const records = 'docs/change-gates/exceptions'
// Preserve the Cashier contract's unconditional exclusions. A successor
// that changes these protections requires its own frozen-policy approval.
const cashierExcludedPath = /(?:^app\/api\/cashier\/(?:orders|pending-orders)\/route\.ts$|customer-display|pos\/session\/update)/i
const webP1Test = 'tests/customer-display-session-current-static.test.ts'
const webP1TestHash = '45c4dd7f33fd9559c2066a6c6fafd317974a344563186920346a2c49ac210107'
// The only customer display files, and the only bytes, that M2-0A WP-B may land.
const localDisplayTask = 'ES-LOCAL-FIRST-M2-0A'
const localDisplayBranch = 'claude/es-local-first-m2-0a-wpb'
const localDisplayFiles = new Map([
  ['lib/customer-display-products.ts', 'db62aa73a8ecb96bfecaf13dec97c9973f46217f63e76bbce965210224243147'],
  ['lib/customer-display-realtime-channel.ts', '8db460109b853516c0489b39f51f3eecccafa70887ba8de3ef1b71d4c7823dbb'],
  ['tests/customer-display-local-first/config-runtime.test.ts', '3731ff117a2eea4de0590452eaf537382a90fcb9426970381ba81cf17046e252'],
  ['tests/customer-display-realtime-channel.test.ts', '592c53492e2747ea45c0d613a5bc75dc42c7256eb5e46c192ed585777c88a57e'],
  ['tests/customer-display-session-current-static.test.ts', 'a7876a05e36e6861357ca47ed5b084fe7e6bc54f2a20e380f31c534954cdd1f0'],
])


function git(repo, ...args) {
  return execFileSync('git', ['--no-replace-objects', '--literal-pathspecs', '-C', repo, ...args], {
    env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
      GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0' },
    stdio: ['ignore', 'pipe', 'pipe'], timeout: 15000,
  })
}

function fields(bytes) {
  const entries = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).split('\0')
  if (entries.pop() !== '') throw new Error('malformed Git object data')
  return entries
}

function blob(repo, ref, file) {
  const entries = fields(git(repo, 'ls-tree', '-z', ref, '--', file))
  if (entries.length !== 1 || !/^100644 blob [0-9a-f]{40}\t/.test(entries[0]) ||
      entries[0].slice(entries[0].indexOf('\t') + 1) !== file) throw new Error(`expected regular file: ${file}`)
  return git(repo, 'show', `${ref}:${file}`)
}

function fileHash(repo, ref, file) {
  return createHash('sha256').update(blob(repo, ref, file)).digest('hex')
}

function changedPaths(repo, base, head) {
  const raw = fields(git(repo, 'diff', '--raw', '--no-renames', '--no-ext-diff', '--no-textconv', '-z', base, head, '--'))
  if (raw.length % 2) throw new Error('malformed PR delta')
  const paths = []
  for (let i = 0; i < raw.length; i += 2) {
    const file = raw[i + 1]
    if (!/^:(?:000000|100644|100755) (?:000000|100644|100755) [0-9a-f]+ [0-9a-f]+ [AMD]$/.test(raw[i]) ||
        file !== file.trim() || /[\x00-\x1f\x7f\\]/.test(file) ||
        file.split('/').some(part => !part || ['.', '..', '.git'].includes(part.toLowerCase()))) {
      throw new Error('unsupported PR path or mode; separate approved review required')
    }
    paths.push(file)
  }
  return paths
}

function registeredGrant(repo, base, branch) {
  const entries = fields(git(repo, 'ls-tree', '-r', '-z', '--name-only', base, '--', records))
  const matches = []
  for (const file of entries) {
    const match = new RegExp(`^${records}/([A-Z0-9-]+)\\.json$`).exec(file)
    if (!match) continue
    const record = JSON.parse(blob(repo, base, file))
    if (record.taskId !== match[1]) throw new Error('registered task identity mismatch')
    const grants = [record, ...(record.additionalAuthorizations ?? [])]
    if (!grants.some(grant => grant.featureBranch === branch)) continue
    const validated = validateException(record, repo)
    matches.push({ exception: validated, grant: [validated, ...validated.additionalAuthorizations].find(item => item.featureBranch === branch) })
  }
  return matches
}

function settlementPosSuccessor(repo, base, merge, branch, file, bound) {
  const task = 'ES-FNB-SETTLEMENT-01'
  const pos = 'app/api/pos/session/update/route.ts'
  if (file !== pos || branch !== 'codex/es-fnb-settlement-01-final-source' ||
      bound?.exception.taskId !== task) return false
  const record = JSON.parse(blob(repo, base, `docs/change-gates/${task}-FINAL-ADMISSION.json`))
  const rule = record.pos
  if (record.schemaVersion !== 1 || record.taskId !== task || record.approvedBy !== 'Founder' ||
      record.status !== 'ENGINEERING_ADMISSION_APPROVED' || record.scopeBranch !== branch ||
      record.baseMain !== bound.grant.baseOriginMainSha || rule?.path !== pos ||
      rule.predecessor !== 'scripts/guards/check-pr-scope.js' ||
      fileHash(repo, record.baseMain, rule.predecessor) !== rule.policySha256) return false
  return fileHash(repo, base, pos) === rule.productionPreimageSha256 &&
    bound.grant.authorizedPathSha256[pos] === rule.mainPostimageSha256 &&
    fileHash(repo, merge, pos) === rule.mainPostimageSha256
}

// All five files must be registered and merged with exactly these bytes, or none of them passes.
function localDisplaySuccessor(repo, merge, branch, file, bound) {
  if (!localDisplayFiles.has(file) || branch !== localDisplayBranch ||
      bound?.exception.taskId !== localDisplayTask) return false
  return [...localDisplayFiles].every(([path, hash]) =>
    bound.grant.authorizedPathSha256[path] === hash && fileHash(repo, merge, path) === hash)
}

function checkPullRequest(repo, base, head, branch, merge, approvedPaths = null) {
  if (![base, head, merge].every(value => SHA.test(value ?? '')) || !/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(branch ?? '') ||
      spawnSync('git', ['check-ref-format', `refs/heads/${branch}`], { stdio: 'ignore' }).status !== 0) {
    throw new Error('expected exact PR base, head, merge commit and source branch')
  }
  if (git(repo, 'rev-parse', 'HEAD').toString().trim() !== base) throw new Error('Scope Guard must run from the exact PR base')
  git(repo, 'merge-base', '--is-ancestor', base, head)
  const parents = git(repo, 'show', '-s', '--format=%P', merge).toString().trim()
  if (parents !== `${base} ${head}` ||
      !git(repo, 'rev-parse', `${head}^{tree}`).equals(git(repo, 'rev-parse', `${merge}^{tree}`))) {
    throw new Error('GitHub merge object does not match current base and head')
  }
  const config = JSON.parse(blob(repo, base, 'docs/change-gates/gate-config.json'))
  if (!Array.isArray(config.forbidden_paths?.absolute) || !Array.isArray(config.forbidden_paths?.glob_patterns)) {
    throw new Error('trusted Scope Guard policy is invalid')
  }
  const paths = changedPaths(repo, base, merge)
  const matches = registeredGrant(repo, base, branch)
  const active = matches.filter(({ grant }) => grant.status === 'ACTIVE')
  const bound = active[0]
  if (approvedPaths !== null && paths.some(file => !approvedPaths.includes(file))) {
    throw new Error('path is outside the independently approved task scope')
  }
  if (matches.length && paths.length) {
    if (!bound) {
      throw new Error('the registered branch authorization is not ACTIVE')
    }
    if (active.length > 1) {
      throw new Error('multiple active exact authorizations require a single independently approved successor package')
    }
    if (paths.some(file => file === 'docs/change-gates/gate-config.json' || file.startsWith(`${records}/`))) {
      throw new Error('exact packages cannot change the policy or authorization registry')
    }
    const sealed = new Set(bound.grant.authorizedPaths)
    if (paths.some(file => !sealed.has(file))) {
      throw new Error('path is outside the exact task-scoped authorization')
    }
    validateExceptionGitProvenance(bound.exception, branch, repo, base, head)
  }
  for (const file of paths) {
    // Permit only the Founder-approved P1 test bytes through its exact main grant.
    const webP1TestSuccessor = file === webP1Test &&
      branch === 'codex/es-resource-efficiency-01-web-p1' &&
      bound?.exception.taskId === 'ES-RESOURCE-EFFICIENCY-01-WEB-P1' &&
      bound.grant.authorizedPathSha256[file] === webP1TestHash &&
      fileHash(repo, merge, file) === webP1TestHash
    if (cashierExcludedPath.test(file) && !webP1TestSuccessor &&
        !settlementPosSuccessor(repo, base, merge, branch, file, bound) &&
        !localDisplaySuccessor(repo, merge, branch, file, bound)) {
      throw new Error(`${file}: frozen exclusion requires an independent policy successor`)
    }
    const result = evaluateFile({ filePath: file, repoRoot: repo, config,
      taskId: bound?.exception.taskId, currentBranch: branch, exception: bound?.exception,
      contentHashResolver: path => fileHash(repo, merge, path) })
    if (!result.allowed) throw new Error(`${file}: ${result.reason}`)
  }
  if (bound && paths.length) {
    // A sealed input already present on protected main need not appear in
    // the PR delta, but all sealed inputs must match the complete candidate.
    for (const file of bound.grant.authorizedPaths) {
      if (fileHash(repo, merge, file) !== bound.grant.authorizedPathSha256[file]) {
        throw new Error(`${file}: incomplete exact package SHA-256 mismatch`)
      }
    }
  }
  return paths
}

if (require.main === module) {
  try {
    const args = process.argv.slice(2)
    if (![4, 5].includes(args.length)) throw new Error('usage: check-pr-scope.js BASE HEAD BRANCH MERGE [REVIEWED_PATHS_JSON]')
    const hasReviewedScope = args.length === 5
    const approved = hasReviewedScope ? JSON.parse(require('node:fs').readFileSync(args.pop(), 'utf8')) : null
    if (hasReviewedScope && (!Array.isArray(approved) || !approved.every(file => typeof file === 'string'))) {
      throw new Error('reviewed task scope must be a JSON array of exact paths')
    }
    const paths = checkPullRequest(process.cwd(), ...args, approved)
    console.log(`Scope Guard PASS for ${paths.length} changed paths`)
  } catch (error) {
    console.error(`Scope Guard BLOCKED: ${error.message}`)
    process.exitCode = 1
  }
}

module.exports = { checkPullRequest }
