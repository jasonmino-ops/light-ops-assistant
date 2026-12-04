import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { verifyRules, verifyRunner } from './fnb-exact-selective.mjs'

const repository = 'jasonmino-ops/light-ops-assistant'
const origin = 'https://github.com/' + repository + '.git'
const root = '/repos/' + repository
const context = 'eshop/selective-release-validator'
const controlRef = 'refs/heads/codex/release-validator-control'
const stagingRef = 'refs/heads/codex/diamond-shift-selective-candidate-cf714789c'
const rules = '.github/release-validator/diamond-shift-exact-selective.json'
const cashier = 'app/cashier/page.tsx'
const appId = 5590705, installationId = 178077967, creatorId = 351820557
export const binding = Object.freeze({
  production: 'cf714789cff1790a8c30affbea2a09dfb81f531a',
  source: '96f9d291d3b6653f1658ae339310ee73033cfcd0',
  candidate: '714d97393876228222acb34d48efd8cf45874a9f',
  candidateTree: '5f3946d9e8c54957d08c502c94760d7e576bbd20',
  controlBase: 'bac0aacb749df9682697ec1968b588fca282e2ff',
  main: '8d97a00d27a4f9db9d0a9ae1365bb5c377e182be',
  mainTree: '8f24b3f38783e6c012896fe07ea28eccd22b5b04',
  prBase: 'e8c915366260b5f531307d30a7eeca4e7a8ffccc',
  prHead: 'fb608313e486b1eb4ec6aa976d6ec5a582a89068',
  manifestSha256: 'e5023cdb2e24b3991ef808c13e5d042687c784501fedec48c82b33cd29bedc0d',
  fingerprint: '158c12093054af3e6e0ee731b0a57c479c620403fd8bcf49c43719259c2b19c3',
})
const { production, source, candidate, candidateTree, controlBase, main, mainTree, prBase, prHead, manifestSha256, fingerprint } = binding
const controlPaths = [
  rules,
  '.github/release-validator/diamond-shift-exact-selective.mjs',
  '.github/release-validator/diamond-shift-exact-selective.test.mjs',
  '.github/workflows/diamond-shift-exact-selective-release.yml',
].sort()
const runPaths = new Map([
  [47342013271, '.github/workflows/scope-guard.yml'],
  [47342013292, '.github/workflows/cloud-ci.yml'],
])
const gitEnv = {
  PATH: process.env.PATH, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0',
}
const gitBytes = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args],
  { env: gitEnv, timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
const git = (...args) => gitBytes(...args).toString().trim()
const tree = ref => git('rev-parse', ref + '^{tree}')
const parents = ref => git('show', '-s', '--format=%P', ref).split(' ')
const paths = (a, b) => gitBytes('diff', '--no-renames', '--name-only', '-z', a, b).toString().split('\0').filter(Boolean).sort()
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

const markers = ['AssertionError [ERR_ASSERTION]:', 'actual:', 'expected:', 'operator:']
const failures = [
  'tests/cashier-realtime-integration.test.ts',
  'tests/es-tray-device-print-contract.test.ts',
  'tests/tablet-order-document.test.ts',
  'tests/v3-reprint-recovery.test.ts',
]
const unpack = encoded => gunzipSync(Buffer.from(encoded, 'base64'), { maxOutputLength: 150_000 })

export function verifyCoreEvidence(data, now = Date.now()) {
  const { failureDisposition, releaseRecord: record } = data
  assert.equal(failureDisposition.mode, 'EXACT_BASELINE_REPRODUCED')
  assert.equal(failureDisposition.rawStatus, 'BLOCKED')
  assert(now < Date.parse(failureDisposition.expiresAt), 'expired failure disposition')
  assert.equal(sha256(failureDisposition.evidence), record.founderAuthorization.coreDifferenceEvidenceSha256)
  const evidence = JSON.parse(failureDisposition.evidence)
  const known = JSON.parse(data.canonicalKnownFailures)
  const environment = JSON.parse(data.coreEnvironment)
  assert.equal(known.schema_version, 1)
  assert.equal(known.environment_toolchain_config_sha256, sha256(data.coreEnvironment))
  assert.deepEqual(environment.command, ['npm', 'run', 'test:core'])
  assert.equal(environment.execution_inputs.clean_status, '')
  assert.equal(environment.execution_inputs.dependency_root_shared, true)
  assert.match(environment.execution_inputs.node_sha256, /^[a-f0-9]{64}$/)
  assert.match(environment.execution_inputs.installed_dep_lock_sha256, /^[a-f0-9]{64}$/)
  assert.deepEqual(known.baseline, evidence.baseline)
  assert.deepEqual(known.candidate, evidence.candidate)
  assert.equal(known.raw_status, 'BLOCKED')
  assert.equal(known.failure_set_sha256, evidence.failure_set_sha256)
  assert.deepEqual(known.invalidate_on, ['failure_set_change', 'result_change', 'input_change', 'expiry'])
  assert.equal(evidence.raw_status, 'BLOCKED')
  assert.equal(evidence.old_approval_inherited, false)
  assert.equal(evidence.baseline.sha, production)
  assert.equal(evidence.candidate.sha, candidate)
  assert.equal(evidence.candidate.tree, candidateTree)
  assert.equal(evidence.source_sha, source)
  assert.equal(evidence.failure_set_sha256, record.founderAuthorization.authorizedFailureSetSha256)
  assert.deepEqual(evidence.failures.map(row => row.test_id), failures)
  assert.deepEqual(known.failures.map(row => row.test_id), failures)
  for (const [name, head] of [['baseline', production], ['candidate', candidate]]) {
    const summaryBytes = unpack(data.coreRuns[name].summary)
    const raw = unpack(data.coreRuns[name].raw)
    const pinned = known[name + '_evidence']
    assert.equal(sha256(raw), pinned.sha256)
    assert.deepEqual(environment.runs[name], { head, tree: known[name].tree, exit_code: 1 })
    const summary = JSON.parse(summaryBytes)
    assert.equal(summary.metadata.headSha, head)
    assert.equal(summary.metadata.rawLogSha256, pinned.sha256)
    assert.equal(summary.metadata.manifestSha256, evidence.manifest_sha256)
    assert.equal(summary.overallStatus, 'BLOCKED')
    assert.equal(summary.exitCode, 1)
    assert.deepEqual(summary.counts, evidence.counts)
    for (const [key, count] of Object.entries({expected:110,collected:110,executed:110,passed:106,failed:4,skipped:0,uncollected:0,environmentFailures:0})) {
      assert.equal(summary.counts[key], count)
    }
    assert.deepEqual(summary.files.results.filter(row => row.status === 'FAIL').map(row => row.file).sort(), failures)
    const output = raw.toString()
    const testIds = (pattern) => [...output.matchAll(pattern)].map(match => match[1]).sort()
    const executed = summary.files.results.map(row => row.file).sort()
    assert.equal(new Set(executed).size, 110)
    assert.deepEqual(testIds(/^TEST_START\t([^\r\n]+)$/gm), executed)
    assert.deepEqual(testIds(/^TEST_RESULT\t(?:PASS|FAIL)\t([^\t\r\n]+)\t/gm), executed)
    for (const [index, row] of evidence.failures.entries()) {
      const item = known.failures[index]
      assert.equal(row.attribution, 'baseline_reproduced')
      assert.equal(item.attribution, row.attribution)
      assert.equal(item.assertion, row.assertion_location)
      assert.equal(item.fingerprint, row.fingerprint)
      assert.equal(item.expires_at, failureDisposition.expiresAt)
      assert.equal(item.expected, row.signature.find(line => line.startsWith('expected: ')).slice(10, -1))
      assert.equal(item.actual, row.signature.find(line => line.startsWith('actual: ')).slice(8, -1))
      assert.equal(item.diagnostic_or_exit_code, 'exit=1;operator=' + row.signature.find(line => line.startsWith('operator: ')).slice(10, -1))
      assert.equal(row.exit_code, 1)
      const result = summary.files.results.find(item => item.file === row.test_id)
      assert.equal(result.exitStatus, 1)
      const segment = output.split('TEST_START\t' + row.test_id + '\n')[1]?.split('\nTEST_RESULT\t')[0]
      assert(segment && segment.includes(row.assertion_location))
      const log = name === 'baseline' ? item.baseline_failure_evidence : item.evidence
      assert.equal(log.path, pinned.path)
      assert.equal(sha256(segment + '\n'), log.sha256)
      const signature = Array.from(new Set(segment.split('\n').filter(line => markers.some(marker => line.includes(marker))).map(line => line.trim()))).sort()
      assert.deepEqual(signature, row.signature)
    }
  }
}

export function readManifest(bytes, now = Date.now()) {
  assert.equal(sha256(bytes), manifestSha256)
  const data = JSON.parse(bytes)
  const r = data.releaseRecord
  const authorization = r.founderAuthorization
  assert.equal(r.baseProductionSha, production)
  assert.equal(r.releaseSha, candidate)
  assert.equal(r.sourceMainSha, main)
  assert.deepEqual(r.includedSourceCommits, [source])
  assert.equal(authorization.status, 'APPROVED')
  assert.equal(authorization.approvedBy, 'Founder')
  assert.equal(authorization.authorizedCandidateSha, candidate)
  assert.equal(authorization.authorizedCandidateTree, candidateTree)
  assert.equal(authorization.authorizedProductionSha, production)
  assert.equal(authorization.authorizationReceiptSha256, data.founderReceiptSha256)
  assert.equal(data.releaseFingerprint, fingerprint)
  verifyCoreEvidence(data, now)
  return data
}

export function verifyRefs(refs, control) {
  assert.match(control, /^[0-9a-f]{40}$/)
  assert.deepEqual(refs, { main, release: production, staging: candidate, control })
}

export function verifyCloud(run) {
  assert(runPaths.has(run.id))
  assert.equal(run.path, runPaths.get(run.id))
  assert.equal(run.event, 'pull_request')
  assert.equal(run.repository?.full_name, repository)
  assert.equal(run.head_sha, prHead)
  assert.equal(run.head_branch, 'codex/diamond-shift-source-admission-cf714789c')
  assert.equal(run.status, 'completed')
  assert.equal(run.conclusion, 'success')
}

function verifyCheckout() {
  verifyRunner(process.env)
  const control = process.env.GITHUB_SHA
  assert.equal(git('rev-parse', 'HEAD'), control)
  assert.equal(git('remote', 'get-url', 'origin'), origin)
  assert.equal(git('status', '--porcelain=v1', '--untracked-files=all'), '')
  const names = { main: 'refs/heads/main', release: 'refs/heads/release', staging: stagingRef, control: controlRef }
  const remote = new Map(git('ls-remote', '--heads', origin, ...Object.values(names))
    .split('\n').filter(Boolean).map(line => line.split('\t').reverse()))
  verifyRefs(Object.fromEntries(Object.entries(names).map(([key, ref]) => [key, remote.get(ref)])), control)
  for (const [key, ref] of Object.entries(names)) {
    assert.equal(git('rev-parse', 'refs/remotes/origin/' + ref.slice(11)), remote.get(ref), 'stale runner ref ' + key)
  }
  assert.deepEqual(parents(control), [controlBase])
  assert.deepEqual(paths(controlBase, control), controlPaths)
  assert.equal(tree(main), mainTree)
  assert.deepEqual(parents(main), [prBase, prHead])
  assert.deepEqual(parents(prHead), [prBase, source])
  assert.deepEqual(paths(prBase, main), [])
  assert.deepEqual(parents(source), [prBase])
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(prBase, source), [cashier])
  assert.deepEqual(paths(production, candidate), [cashier])
  assert(git('show', '-s', '--format=%B', candidate).split('\n').includes('(cherry picked from commit ' + source + ')'))
  const manifest = readManifest(gitBytes('show', control + ':' + rules))
  for (const ref of [source, candidate]) assert.equal(sha256(gitBytes('show', ref + ':' + cashier)), manifest.cashierSha256)
  const scopePath = 'docs/change-gates/exceptions/TASK-DIAMOND-SHIFT-01.json'
  const scopeBytes = gitBytes('show', main + ':' + scopePath)
  const scope = JSON.parse(scopeBytes)
  assert.equal(scope.status, 'ACTIVE')
  assert.equal(scope.approvedBy, 'Founder')
  assert.deepEqual(scope.authorizedPaths, [cashier])
  assert.equal(scope.authorizedPathSha256[cashier], manifest.cashierSha256)
  const frozen = JSON.parse(gitBytes('show', main + ':docs/change-gates/TASK-DIAMOND-SHIFT-01-FROZEN-SUCCESSOR.json'))
  assert.equal(frozen.status, 'ACTIVE')
  assert.equal(frozen.approvedBy, 'Founder')
  assert.equal(frozen.scopeRegistration, scopePath)
  assert.equal(frozen.scopeSha256, sha256(scopeBytes))
  assert.equal(frozen.changedProtectedPath, cashier)
  assert.equal(frozen.cashierSha256, manifest.cashierSha256)
  assert.equal(frozen.predecessorCashierSha256, sha256(gitBytes('show', production + ':' + cashier)))
  assert.deepEqual(Object.keys(frozen.unchangedProtectedSha256).sort(), ['app/components/ShiftReportPrint.tsx', 'app/records/page.tsx'])
  for (const [file, digest] of Object.entries(frozen.unchangedProtectedSha256)) {
    for (const ref of [production, source, candidate]) assert.equal(sha256(gitBytes('show', ref + ':' + file)), digest)
  }
  return manifest.releaseRecord
}

async function requirePrEvidence(token) {
  const pr = await request(root + '/pulls/123', token)
  assert.equal(pr.merged, true)
  assert.equal(pr.merge_commit_sha, main)
  assert.equal(pr.head.sha, prHead)
  assert.equal(pr.base.sha, prBase)
  assert.equal(pr.changed_files, 0)
  assert.equal(pr.user?.login, 'eshop-engineer')
  const reviews = await request(root + '/pulls/123/reviews?per_page=100&page=1', token)
  assert(Array.isArray(reviews) && reviews.length < 100, 'incomplete review history')
  const review = reviews.filter(item => item.user?.login === 'jasonmino-ops' &&
    ['APPROVED', 'DISMISSED', 'CHANGES_REQUESTED'].includes(item.state)).at(-1)
  assert.equal(review?.state, 'APPROVED')
  assert.equal(review.commit_id, prHead)
  for (const id of runPaths.keys()) verifyCloud(await request(root + '/actions/runs/' + id, token))
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'diamond-shift-trusted-main')
  const recordFile = resolve(process.env.RUNNER_TEMP, 'diamond-shift-selective-record.json')
  const recordBytes = JSON.stringify(record) + '\n'
  if (prepare) {
    git('worktree', 'add', '--detach', trusted, main)
    writeFileSync(recordFile, recordBytes, { flag: 'wx', mode: 0o600 })
  }
  assert.equal(readFileSync(recordFile, 'utf8'), recordBytes)
  assert.equal(git('-C', trusted, 'rev-parse', 'HEAD'), main)
  assert.equal(git('-C', trusted, 'status', '--porcelain=v1', '--untracked-files=all'), '')
  const result = execFileSync('/bin/bash', ['scripts/check-selective-release.sh',
    '--record', recordFile, '--production', production, '--trusted-ref', 'origin/main',
    '--release-ref', candidate], { cwd: trusted, env: gitEnv, timeout: 60_000, encoding: 'utf8' })
  assert(result.startsWith('AUTHORIZED_SELECTIVE_RELEASE: PASS\n'))
  console.log(result.split('\n').slice(0, 5).join('\n'))
}

function contextEntries(page) {
  assert(Array.isArray(page) && page.length < 100, 'incomplete status history')
  return page.filter(status => status.context === context)
}

export async function issueOnce({ sha, runId, readStatuses, revalidate, postStatus,
  now = Date.now, wait = ms => new Promise(done => setTimeout(done, ms)), log = console.log }) {
  assert.equal(sha, candidate)
  assert.match(runId, /^[1-9][0-9]*$/)
  assert.equal(contextEntries(await readStatuses()).length, 0, 'existing status requires reconciliation')
  await revalidate()
  const issued = Math.floor(now() / 1000) * 1000
  const expires = new Date(Math.min(issued + 45 * 60 * 1000, Date.parse('2026-12-04T15:00:07Z'))).toISOString()
  assert(issued < Date.parse(expires), 'expired failure disposition at issuance')
  const target = 'https://github.com/' + repository + '/actions/runs/' + runId
    + '#record=' + manifestSha256 + '&expires=' + encodeURIComponent(expires) + '&main=' + main
  const description = 'Diamond shift exact ' + manifestSha256
  const sent = await postStatus({ state: 'success', context, description, target_url: target })
  assert(Number.isSafeInteger(sent?.id) && sent.id > 0, 'status response uncertain')
  log(JSON.stringify({ candidate, statusId: sent.id, expires, main, manifestSha256 }))
  for (const delay of [0, 500, 1500, 3000]) {
    if (delay) await wait(delay)
    assert(now() < Date.parse(expires))
    const entries = contextEntries(await readStatuses())
    assert(now() < Date.parse(expires))
    if (entries.length === 0) continue
    assert.equal(entries.length, 1, 'duplicate status')
    const [entry] = entries
    assert.equal(entry.id, sent.id)
    assert.equal(entry.creator?.id, creatorId)
    assert.equal(entry.creator?.login, 'e-shop-release-validator[bot]')
    assert.equal(entry.description, description)
    assert.equal(entry.target_url, target)
    assert.equal(entry.state, 'success')
    const created = Date.parse(entry.created_at)
    assert(created >= issued && created < Date.parse(expires))
    return sent.id
  }
  throw new Error('Original status absent; reconcile without another POST')
}

async function verifyRemoteProtection(token) {
  const get = path => request(root + path, token)
  const [releaseRule, controlRule, activeRelease, activeControl, projected] = await Promise.all([
    get('/rulesets/26426184'), get('/rulesets/27201182'),
    get('/rules/branches/release'), get('/rules/branches/codex%2Frelease-validator-control'),
    get('/commits/' + candidate),
  ])
  verifyRules(releaseRule, controlRule, activeRelease, activeControl)
  assert.equal(projected.sha, candidate)
  assert.equal(projected.commit?.tree?.sha, candidateTree)
  assert.deepEqual(projected.parents?.map(parent => parent.sha), [production])
}

async function run(mode) {
  const record = verifyCheckout()
  await requirePrEvidence(process.env.GH_TOKEN)
  verifySelective(record, mode === 'preflight')
  if (mode === 'preflight') {
    appendFileSync(process.env.GITHUB_OUTPUT, 'main=' + main + '\n')
    return
  }
  assert.equal(process.env.ADMISSION_MAIN, main)
  const token = await tokenForApp()
  try {
    const repos = await request('/installation/repositories?per_page=2', token)
    assert.equal(repos.total_count, 1)
    assert.deepEqual(repos.repositories?.map(repo => repo.full_name), [repository])
    const statusPath = root + '/commits/' + candidate + '/statuses?per_page=100&page=1'
    await issueOnce({ sha: candidate, runId: process.env.GITHUB_RUN_ID,
      readStatuses: () => request(statusPath, token),
      revalidate: async () => {
        await verifyRemoteProtection(token)
        await requirePrEvidence(process.env.GH_TOKEN)
        verifySelective(verifyCheckout(), false)
      },
      postStatus: body => request(root + '/statuses/' + candidate, token, 'POST', body) })
  } finally {
    await request('/installation/token', token, 'DELETE')
  }
}

async function request(path, credential, method = 'GET', payload) {
  assert(credential, 'missing scoped credential')
  const reply = await fetch('https://api.github.com' + path, { method, redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(15000),
    headers: { Authorization: 'Bearer ' + credential, Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' },
    body: payload === undefined ? undefined : JSON.stringify(payload) })
  assert(reply.ok, method + ' failed with HTTP ' + reply.status)
  return reply.status === 204 ? null : reply.json()
}

async function tokenForApp() {
  const pem = Buffer.from(process.env.ESHOP_RELEASE_VALIDATOR_PEM ?? '')
  delete process.env.ESHOP_RELEASE_VALIDATOR_PEM
  assert(pem.length > 0)
  let key
  try { key = createPrivateKey(pem) } finally { pem.fill(0) }
  assert.equal(createHash('sha256').update(createPublicKey(key).export({ type: 'spki', format: 'der' }))
    .digest('base64'), 'yhwqkPtVSKmkg3q61U0dLzyUnqhtANv7C32L5q6t01c=')
  const enc = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const claims = enc({ alg: 'RS256', typ: 'JWT' }) + '.' + enc({ iat: now - 60, exp: now + 300, iss: String(appId) })
  const jwt = claims + '.' + sign('RSA-SHA256', Buffer.from(claims), key).toString('base64url')
  const path = '/app/installations/' + installationId
  const installation = await request(path, jwt)
  assert.equal(installation.id, installationId)
  assert.equal(installation.app_id, appId)
  assert.equal(installation.account?.login, 'jasonmino-ops')
  assert.equal(installation.suspended_at, null)
  assert.equal(installation.repository_selection, 'selected')
  assert.deepEqual(installation.permissions, { metadata: 'read', statuses: 'write' })
  return (await request(path + '/access_tokens', jwt, 'POST')).token
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    assert(process.argv.length === 3 && ['preflight', 'publish'].includes(process.argv[2]))
    await run(process.argv[2])
  } catch (error) {
    console.error('BLOCKED:', error instanceof Error && !error.cmd ? error.message : 'Trusted command failed')
    process.exitCode = 1
  }
}
