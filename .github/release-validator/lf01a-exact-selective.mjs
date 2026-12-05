import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRules, verifyRunner } from './fnb-exact-selective.mjs'

const repository = 'jasonmino-ops/light-ops-assistant'
const origin = 'https://github.com/' + repository + '.git'
const root = '/repos/' + repository
const context = 'eshop/selective-release-validator'
const controlRef = 'refs/heads/codex/release-validator-control'
const stagingRef = 'refs/heads/codex/es-industry-category-ops-01-release-candidate'
const admissionBranch = 'codex/es-industry-category-ops-01-prod-source-admission'
const admissionPr = 134
const rules = '.github/release-validator/lf01a-exact-selective.json'
const productPaths = [
  'app/api/ops/applications/[id]/approve/route.ts',
  'app/api/ops/stores/[storeId]/business-type/route.ts',
  'app/api/ops/tenants/route.ts',
  'app/api/store/settings/route.ts',
  'app/dashboard/page.tsx',
  'app/ops/[tenantId]/page.tsx',
  'app/ops/page.tsx',
  'app/settings/page.tsx',
  'lib/business-type.ts',
  'lib/ops-business-type.ts',
  'tests/business-type-ops/dashboard-hidden.static.test.cjs',
  'tests/business-type-ops/db.test.ts',
  'tests/business-type-ops/static.test.cjs',
].sort()
const appId = 5590705, installationId = 178077967, creatorId = 351820557
export const binding = Object.freeze({
  production: 'a8afeaa5af0309d426c22e6de8bfed198714ebe7',
  productionDeployment: 'dpl_4ZHeCqjvBxkh16q1N8QEiUyYMcvA',
  source: '939c492e547147b6c54c51e2e1d52b25e946ac89',
  candidate: 'eea0d72746c6312a71f6873f1d72e54b78da4b49',
  candidateTree: '6b20934bd1363e42ab1488f8c25b864d05771221',
  controlBase: '2b96cd8b497fc4accf28c77c77cf3791d5c0d596',
  main: '194abda89a135351f0e21afd7b3f410a6318470e',
  mainTree: '0609fedbe1e634de355053b50990ca86acb02652',
  prBase: '2af56f33b2ce418c3d48568d6d8a63a1bd5e3ff2',
  prHead: 'd5c1b103f3351a9b2d7e1ec320acf068e0ffd157',
  manifestSha256: 'd27e3a06b5f11c342779cb08a11c0731e08b12bfcd1b0f8725847cf91e1a35a8',
  fingerprint: '541b96810701b14a73054e35cdb02978f710f85fbce47e23d7cda28e077329b2',
})
const { production, productionDeployment, source, candidate, candidateTree, controlBase, main, mainTree, prBase, prHead, manifestSha256, fingerprint } = binding
const controlPaths = [
  rules,
  '.github/release-validator/lf01a-exact-selective.mjs',
  '.github/release-validator/lf01a-exact-selective.test.mjs',
  '.github/workflows/lf01a-exact-selective-release.yml',
].sort()
const candidateEvidence = ['candidate-core.log', 'candidate-build.log', 'candidate-tsc.log', 'candidate-task-tests.log',
  'baseline-core.log', 'baseline-build.log', 'baseline-tsc.log', 'trusted-main-core.log',
  'candidate-browser-hermetic.log', 'candidate-browser-settings.log', 'browser-evidence-carryover.txt']
// Every SUITE_SUMMARY field is pinned for both the exact Production base and the candidate.
const coreSummary = Object.freeze({ expected: 110, collected: 110, executed: 110, pass: 106, fail: 4, known: 0, new: 4,
  recovered: 1, known_environment_blocked: 0, environment_failures: 0, skipped: 0, uncollected: 0,
  environment: 'PASS', overall: 'BLOCKED' })
const taskStatic = ['business-type-ops-static: OK', 'business-type-ops dashboard-hidden: OK']
const trustedCoreMainHead = '8d7bb0751b52859109b8183ef9a942def7aa0d6e'
const trustedCoreMainSummary = Object.freeze({ expected: 114, collected: 114, executed: 114, pass: 111, fail: 3, known: 0, new: 3,
  recovered: 1, known_environment_blocked: 0, environment_failures: 0, skipped: 0, uncollected: 0,
  environment: 'PASS', overall: 'BLOCKED' })
const trustedCoreMainFailures = ['tests/dine-in-m1-contract.test.ts', 'tests/es-tray-device-print-contract.test.ts',
  'tests/v3-reprint-recovery.test.ts']
// Production 873818f04 -> a8afeaa5a changed only these paths; the 13 approved paths are byte-identical, so the
// reviewed browser evidence from the earlier candidate is carried over (see browser-evidence-carryover.txt).
const browserCarryover = Object.freeze({
  fromCandidate: '4340e6153d7763ff0a23145b610323ebe10913ab',
  fromEvidenceCommit: '6bd2c467d49207bc53573dee59a08f6bf543b398',
  baseChangedPaths: ['app/api/pos/session/current/route.ts', 'app/desktop/display/page.tsx',
    'lib/merchant-config.ts', 'tests/customer-display-session-current-static.test.ts'],
})
export const runPaths = new Map([
  [47463570302, '.github/workflows/scope-guard.yml'],
  [47463570412, '.github/workflows/cloud-ci.yml'],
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
const isAncestor = (ancestor, descendant) => {
  try { gitBytes('merge-base', '--is-ancestor', ancestor, descendant); return true } catch { return false }
}

export function readManifest(bytes) {
  assert.equal(sha256(bytes), manifestSha256)
  return checkManifestData(JSON.parse(bytes))
}

// Content checks, separate from the hash pin so each one is exercised by the tests.
export function checkManifestData(data) {
  const { releaseRecord: r, evidenceSha256, approvedPathSha256, liveVercelBaseline, admission, coreEvidence } = data
  assert.equal(r.releaseId, 'ES-INDUSTRY-CATEGORY-OPS-01')
  assert.equal(r.baseProductionSha, production)
  assert.equal(r.releaseSha, candidate)
  assert.equal(r.sourceMainSha, main)
  assert.deepEqual(r.includedSourceCommits, [source])
  assert.equal(r.founderAuthorization.status, 'APPROVED')
  assert.equal(r.founderAuthorization.approvedBy, 'Founder')
  assert.equal(r.releaseExecutionAuthorized, true)
  assert.deepEqual(r.founderAuthorization.includedSourceCommits, [source])
  assert.equal(r.founderAuthorization.authorizedCandidateTree, candidateTree)
  assert.equal(r.founderAuthorization.authorizedCandidateSha, candidate)
  assert.equal(r.founderAuthorization.authorizedProductionSha, production)
  assert.match(r.founderAuthorization.authorizationReceiptSha256, /^[a-f0-9]{64}$/)
  assert.equal(r.founderAuthorization.authorizationReceiptSha256, evidenceSha256['AUTHORIZATION.txt'])
  assert.equal(r.deploymentId, 'PENDING')
  assert.equal(r.productionSha, 'PENDING')
  assert.match(evidenceSha256['live-vercel-baseline.json'], /^[a-f0-9]{64}$/)
  assert.match(evidenceSha256['selective-preflight.txt'], /^[a-f0-9]{64}$/)
  for (const name of candidateEvidence) assert.match(evidenceSha256[name], /^[a-f0-9]{64}$/, name)
  assert.equal(data.candidateEvidenceTree, candidateTree)
  // CORE: identical summaries, failing files and failing assertions on the exact Production base and the candidate.
  assert.deepEqual(coreEvidence.production, coreSummary)
  assert.deepEqual(coreEvidence.candidate, coreSummary)
  assert.equal(coreEvidence.failingFiles.length, coreSummary.fail)
  assert.deepEqual(coreEvidence.productionFailingFiles, coreEvidence.failingFiles)
  assert.deepEqual(coreEvidence.candidateOnlyFailures, [])
  assert.equal(coreEvidence.rawResult, 'BLOCKED')
  assert.deepEqual(Object.keys(coreEvidence.matchingFailureAssertions).sort(), coreEvidence.failingFiles)
  for (const [file, sides] of Object.entries(coreEvidence.matchingFailureAssertions)) {
    // First error, every failed subtest name, node:test counters and passed-check count must all be identical.
    assert.match(sides.candidate.firstError[0] ?? '', /Error\b/, file)
    assert.deepEqual(Object.keys(sides.candidate).sort(), ['counters', 'failedSubtests', 'firstError', 'passedChecks'])
    assert.deepEqual(sides.candidate, sides.production, file)
  }
  for (const file of coreEvidence.failingFiles) assert(!productPaths.includes(file), file)
  // The trusted main containing the 13 paths ran the complete CORE lane in a healthy environment; its own
  // pre-existing failures are pinned and none of them is, or asserts on, an approved path.
  const m = coreEvidence.trustedMain
  assert.equal(m.head, trustedCoreMainHead)
  assert.deepEqual(m.summary, trustedCoreMainSummary)
  assert.deepEqual(m.failingFiles, trustedCoreMainFailures)
  assert.deepEqual(Object.keys(m.failureAssertions).sort(), trustedCoreMainFailures)
  for (const [file, detail] of Object.entries(m.failureAssertions)) {
    assert(!productPaths.includes(file), file)
    assert.match(detail.firstError[0] ?? '', /Error\b/, file)
    for (const line of [...detail.firstError, ...detail.failedSubtests]) {
      assert(!productPaths.some(path => line.includes(path)), file + ': ' + line)
    }
  }
  for (const file of ['tests/cashier-realtime-integration.test.ts', 'tests/tablet-order-document.test.ts',
    'tests/settings-center-static.test.cjs']) {
    assert(m.passingFiles.includes(file), file)
  }
  // Type check: identical clean tsc output on both sides, never inside the approved paths.
  assert.deepEqual(data.tscEvidence.candidate, data.tscEvidence.production)
  assert.equal(data.tscEvidence.candidateExit, data.tscEvidence.productionExit)
  for (const line of data.tscEvidence.candidate) assert(!productPaths.some(file => line.startsWith(file + '(')), line)
  // Task tests on the candidate.
  assert.deepEqual(data.taskTests.static, taskStatic)
  assert.deepEqual(data.taskTests.db, { tests: 41, suites: 0, pass: 41, fail: 0, cancelled: 0, skipped: 0, todo: 0 })
  // Browser evidence carry-over is limited to a base change disjoint from the approved paths.
  const carry = data.browserEvidenceCarryover
  assert.deepEqual({ fromCandidate: carry.fromCandidate, fromEvidenceCommit: carry.fromEvidenceCommit,
    baseChangedPaths: carry.baseChangedPaths }, browserCarryover)
  assert.equal(carry.approvedPathsIdentical, true)
  assert.deepEqual(carry.importClosureHits, [])
  for (const file of carry.baseChangedPaths) assert(!productPaths.includes(file), file)
  assert.deepEqual(carry.settingsBrowser, { passed: 5, failed: 0, skipped: 0, flaky: 0, exit: 0, failedTests: [] })
  assert.deepEqual({ ...carry.hermeticBrowser, failedTests: undefined },
    { passed: 80, failed: 4, skipped: 4, flaky: 0, exit: 1, failedTests: undefined })
  assert(carry.hermeticBrowser.failedTests.every(name => name.startsWith('[chromium] › tests/cashier-retail-regression.spec.ts:')))
  assert(Array.isArray(data.residualRisks) && data.residualRisks.length >= 3)
  assert.deepEqual({hostname:liveVercelBaseline.hostname, id:liveVercelBaseline.id, sha:liveVercelBaseline.sha,
    readyState:liveVercelBaseline.readyState, target:liveVercelBaseline.target, ref:liveVercelBaseline.ref},
  {hostname:'elifekh.com', id:productionDeployment, sha:production, readyState:'READY', target:'production', ref:'release'})
  assert.match(liveVercelBaseline.observedAt, /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z$/)
  assert.deepEqual(admission, { pr: admissionPr, branch: admissionBranch, base: prBase, head: prHead, merge: main,
    files: 0, author: 'eshop-engineer', approvedBy: 'jasonmino-ops', runs: [...runPaths.keys()] })
  assert.equal(data.releaseFingerprint, fingerprint)
  assert.deepEqual(Object.keys(approvedPathSha256).sort(), productPaths)
  assert(Object.values(approvedPathSha256).every(digest => /^[a-f0-9]{64}$/.test(digest)))
  return data
}

// release, staging and control are pinned exactly. main only has to be a live descendant of the
// exact admission merge; later unrelated main merges are checked by content in verifyCheckout.
export function verifyRefs(refs, control) {
  assert.match(control, /^[0-9a-f]{40}$/)
  assert.match(refs.main ?? '', /^[0-9a-f]{40}$/)
  assert.deepEqual({ release: refs.release, staging: refs.staging, control: refs.control },
    { release: production, staging: candidate, control })
}

export function verifyCloud(run) {
  assert(runPaths.has(run.id))
  assert.equal(run.path, runPaths.get(run.id))
  assert.equal(run.event, 'pull_request')
  assert.equal(run.repository?.full_name, repository)
  assert.equal(run.head_sha, prHead)
  assert.equal(run.head_branch, admissionBranch)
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
  const live = Object.fromEntries(Object.entries(names).map(([key, ref]) => [key, remote.get(ref)]))
  verifyRefs(live, control)
  for (const [key, ref] of Object.entries(names)) {
    if (key === 'main') continue
    assert.equal(git('rev-parse', 'refs/remotes/origin/' + ref.slice(11)), remote.get(ref), 'stale runner ref ' + key)
  }
  // main may advance while the job runs. It is deletion/non-fast-forward protected without bypass
  // (verifyMainProtection), so the runner's fetched main is checked by ancestry and content.
  const runnerMain = git('rev-parse', 'refs/remotes/origin/main')
  console.log(JSON.stringify({ pinnedAdmissionMain: main, runnerMain, liveMain: live.main }))
  assert.deepEqual(parents(control), [controlBase])
  assert.deepEqual(paths(controlBase, control), controlPaths)
  // Exact zero-file admission of the source into main.
  assert.deepEqual(parents(main), [prBase, prHead])
  assert.deepEqual(parents(prHead), [prBase, source])
  assert.equal(tree(prHead), tree(prBase))
  assert.equal(tree(main), mainTree)
  assert.equal(mainTree, tree(prBase))
  assert(isAncestor(main, runnerMain), 'main does not contain the admission merge')
  // Exact Production-base source and candidate.
  assert.deepEqual(parents(source), [production])
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(source), candidateTree)
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(production, source), productPaths)
  assert.deepEqual(paths(production, candidate), productPaths)
  const manifest = readManifest(gitBytes('show', control + ':' + rules))
  assert(isAncestor(trustedCoreMainHead, main), 'trusted CORE main is not contained in the admission main')
  for (const [file, digest] of Object.entries(manifest.approvedPathSha256)) {
    for (const ref of [source, candidate, main, runnerMain, trustedCoreMainHead]) {
      assert.equal(sha256(gitBytes('show', ref + ':' + file)), digest, file + ' at ' + ref)
    }
  }
  return manifest.releaseRecord
}

async function requirePrEvidence(token) {
  const pr = await request(root + '/pulls/' + admissionPr, token)
  assert.equal(pr.merged, true)
  assert.equal(pr.merge_commit_sha, main)
  assert.equal(pr.head.sha, prHead)
  assert.equal(pr.base.sha, prBase)
  assert.equal(pr.changed_files, 0)
  assert.equal(pr.base.ref, 'main')
  assert.equal(pr.head.ref, admissionBranch)
  assert.equal(pr.head.repo?.full_name, repository)
  assert.equal(pr.user?.login, 'eshop-engineer')
  const reviews = await request(root + '/pulls/' + admissionPr + '/reviews?per_page=100&page=1', token)
  assert(Array.isArray(reviews) && reviews.length < 100, 'incomplete review history')
  const review = reviews.filter(item => item.user?.login === 'jasonmino-ops' &&
    ['APPROVED', 'DISMISSED', 'CHANGES_REQUESTED'].includes(item.state)).at(-1)
  assert.equal(review?.state, 'APPROVED')
  assert.equal(review.commit_id, prHead)
  for (const id of runPaths.keys()) verifyCloud(await request(root + '/actions/runs/' + id, token))
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'industry-category-trusted-main')
  const recordFile = resolve(process.env.RUNNER_TEMP, 'industry-category-selective-record.json')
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
  validUntil = Number.POSITIVE_INFINITY, now = Date.now, wait = ms => new Promise(done => setTimeout(done, ms)), log = console.log }) {
  assert.equal(sha, candidate)
  assert.match(runId, /^[1-9][0-9]*$/)
  assert.equal(contextEntries(await readStatuses()).length, 0, 'existing status requires reconciliation')
  await revalidate()
  const signingTime = now()
  const issued = Math.floor(signingTime / 1000) * 1000
  const deadline = Math.min(issued + 45 * 60 * 1000, validUntil)
  assert(signingTime < deadline, 'expired exact failure disposition before issuing')
  const expires = new Date(deadline).toISOString()
  const target = 'https://github.com/' + repository + '/actions/runs/' + runId
    + '#record=' + manifestSha256 + '&expires=' + encodeURIComponent(expires) + '&main=' + main
  const description = 'Industry category ops ' + manifestSha256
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

export function verifyMainProtection(rule) {
  assert.equal(rule.id, 28676122)
  assert.equal(rule.enforcement, 'active')
  assert.equal(rule.target, 'branch')
  assert.deepEqual(rule.conditions?.ref_name?.include, ['refs/heads/main'])
  // bypass_actors is only returned to callers with write access to the ruleset; the pinned
  // updated_at detects any later change, including to the bypass list.
  assert.equal(new Date(rule.updated_at).toISOString(), '2026-12-04T21:14:32.244Z')
  if (rule.bypass_actors !== undefined) assert.deepEqual(rule.bypass_actors, [])
  const types = rule.rules.map(item => item.type)
  for (const type of ['deletion', 'non_fast_forward', 'pull_request', 'required_status_checks']) assert(types.includes(type), type)
}

async function verifyRemoteProtection(token) {
  const get = path => request(root + path, token)
  const [releaseRule, controlRule, activeRelease, activeControl, projected, mainRule] = await Promise.all([
    get('/rulesets/26426184'), get('/rulesets/27201182'),
    get('/rules/branches/release'), get('/rules/branches/codex%2Frelease-validator-control'),
    get('/commits/' + candidate), get('/rulesets/28676122'),
  ])
  verifyRules(releaseRule, controlRule, activeRelease, activeControl)
  verifyMainProtection(mainRule)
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
