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
const ownerId = 268623006
const appId = 5590705, installationId = 178077967, creatorId = 351820557
const task = 'ES-TABLET-ORDER-01-FIELD-IMAGES'
const stagingRef = 'refs/heads/codex/es-tablet-field-image-fnb-release'
const controlRef = 'refs/heads/codex/release-validator-control'
const manifest = '.github/release-validator/es-tablet-field-images-exact-selective.json'
const frozenFile = 'docs/change-gates/' + task + '-FNB-RELEASE-SUCCESSOR.json'
const controlPaths = [manifest, manifest.replace('.json', '.mjs'),
  manifest.replace('.json', '.test.mjs'),
  '.github/workflows/es-tablet-field-images-exact-selective-release.yml'].sort()
export const binding = Object.freeze({
  "production": "eecd9670b89926889625dbda81953713c38363d6",
  "product": "f67f13880f6a8188e9731367522d3ae7420dde20",
  "candidate": "80ca0471453436ad197369f75df3ce55d8314381",
  "candidateTree": "de7289db881643ac79b978f37bc273f733e2deef",
  "sources": [
    "b63d6ef616cd25257bcbda0cec2468d52ac64ea1",
    "6d74a71b60bd2e653231ca3a84e5b79aeced837b"
  ],
  "main": "c3f442db09ce9aad082c54d996a3a561bffb5b2b",
  "controlBase": "d40232b76df41a1713b042011a29bf5c597cb7af",
  "manifestSha256": "9cbe86d487691d149bf56cef07a9f24198410c729e2f3692f8d8874393cb20c5"
})
const { production, product, candidate, candidateTree, sources, main, controlBase, manifestSha256 } = binding
const checkedPulls = [[205, "714db43ba6a79a746f5bba30aff7ac7878cc19ce", "c3f442db09ce9aad082c54d996a3a561bffb5b2b", 49122624186, 49122624213]]
const expectedReleasePaths = ["lib/tablet/catalog.ts", "next.config.ts", "tests/electronic-menu-data.test.ts", "tests/support/fnb-sales-records-frozen-successor.cjs"]
const candidateCloudRun = 49122020083
const ownerApprovalId = 6320434580
const dispositionPath = "docs/change-gates/evidence/ES-TABLET-ORDER-01-FIELD-IMAGES/release-baseline-disposition.json"
const dispositionDeadline = "2026-12-13T17:00:00Z"
const expectedBaselineFailures = ["89860c1250651481a9062572f73b15c07b8a0fec70902a144c8b3fa89c9abd5f", "1cb7e148b02f78c99bcf14a1d24421a94fabfeea03e6915257cd20b85bde75f5"]
const gitEnv = { PATH: process.env.PATH, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
const gitBytes = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args],
  { env: gitEnv, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
const git = (...args) => gitBytes(...args).toString().trim()
const parents = ref => git('show', '-s', '--format=%P', ref).split(' ')
const tree = ref => git('rev-parse', ref + '^{tree}')
const paths = (a, b) => gitBytes('diff', '--no-renames', '--name-only', '-z', a, b)
  .toString().split('\0').filter(Boolean).sort()
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

export function readManifest(bytes) {
  assert.equal(sha256(bytes), manifestSha256)
  const data = JSON.parse(bytes)
  const record = data.releaseRecord
  assert.deepEqual([record.releaseId, record.taskIds, record.baseProductionSha, record.sourceMainSha,
    record.releaseSha, record.includedSourceCommits], [task, [task], production, main, candidate, sources])
  const auth = record.founderAuthorization
  assert.deepEqual([auth.status, auth.approvedBy, auth.includedSourceCommits, auth.authorizedCandidateSha,
    auth.authorizedProductionSha], ['APPROVED', 'Founder', sources, candidate, production])
  assert.match(auth.authorizationReceiptSha256, /^[a-f0-9]{64}$/)
  assert.deepEqual([record.deploymentId, record.productionSha, data.releaseTree], ['PENDING', 'PENDING', candidateTree])
  assert.deepEqual(data.rollback, { sha: production, deploymentId: 'dpl_J6JyvWURV7jwQkxLqS8WLENf9Zxx' })
  return data
}

export function verifyExactRefs(actual, control) {
  assert.match(control, /^[a-f0-9]{40}$/)
  assert.deepEqual(actual, { main, release: production, staging: candidate, control })
}

export function verifyPushEvent(event, control) {
  assert.deepEqual([event.ref, event.before, event.after, event.sender?.id, event.repository?.full_name],
    [controlRef, controlBase, control, ownerId, repository])
  assert.equal(event.forced, false)
}

function verifyCandidate(data) {
  assert.equal(tree(main), data.sourceMainTree)
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(parents(candidate), [product])
  assert.deepEqual(parents(product), [production])
  for (const source of sources) git('merge-base', '--is-ancestor', source, main)
  const frozenBytes = gitBytes('show', main + ':' + frozenFile)
  assert.equal(sha256(frozenBytes), data.registrySha256)
  const frozen = JSON.parse(frozenBytes)
  assert.deepEqual([frozen.schemaVersion, frozen.taskId, frozen.approvedBy, frozen.status, frozen.productionBase,
    frozen.projectionSha, frozen.productSource, frozen.readerSource, frozen.releaseSha, frozen.releaseTree,
    frozen.migrationCount, frozen.fieldVerified, frozen.releaseAuthority, frozen.industryScope],
    [1, task, 'Founder', 'APPROVED', production, product, ...sources, candidate, candidateTree,
      0, false, false, ['FOOD']])
  const reader = 'tests/support/fnb-sales-records-frozen-successor.cjs'
  assert.deepEqual(Object.keys(data.approvedPathSha256).sort(), expectedReleasePaths)
  assert.deepEqual(data.approvedPathSha256, { ...frozen.productSha256, [reader]: frozen.readerSha256 })
  assert.deepEqual(paths(production, candidate), expectedReleasePaths)
  for (const path of expectedReleasePaths) {
    assert.equal(sha256(gitBytes('show', candidate + ':' + path)), data.approvedPathSha256[path])
  }
  const dispositionBytes = gitBytes('show', main + ':' + dispositionPath)
  assert.equal(sha256(dispositionBytes), data.baselineDispositionSha256)
  const disposition = JSON.parse(dispositionBytes)
  assert.deepEqual([disposition.task_id, disposition.candidate.sha, disposition.candidate.tree,
    disposition.baseline.sha, disposition.raw_status, disposition.expires_at, disposition.production_deployment_authority],
    [task, candidate, candidateTree, production, 'BLOCKED', dispositionDeadline, false])
  assert(Date.now() < Date.parse(dispositionDeadline), 'baseline disposition expired')
  assert.deepEqual(disposition.failures.filter(item =>
    item.release_disposition === 'FOUNDER_APPROVED_EXACT_CANDIDATE_BASELINE_ONLY' &&
    item.attribution === 'baseline_reproduced' && item.raw_status === 'FAIL')
    .map(item => item.fingerprint), expectedBaselineFailures)
  assert.equal(disposition.failures.length, 3)
  for (const side of ['baseline', 'candidate']) {
    const result = data.cleanFrozenGitRevalidation[side]
    assert.deepEqual([result.tests, result.pass, result.fail], [28, 28, 0])
    assert.match(result.sha256, /^[a-f0-9]{64}$/)
  }
  const deploy = JSON.parse(git('show', candidate + ':vercel.json')).git.deploymentEnabled
  assert.deepEqual(deploy, { '**': false, main: false, release: true })
}

function verifyCheckout() {
  verifyRunner(process.env)
  const control = process.env.GITHUB_SHA
  verifyPushEvent(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')), control)
  assert.equal(git('rev-parse', 'HEAD'), control)
  assert([origin, origin.slice(0, -4)].includes(git('remote', 'get-url', 'origin')))
  assert.equal(git('status', '--porcelain=v1', '--untracked-files=all'), '')
  const names = { main: 'refs/heads/main', release: 'refs/heads/release', staging: stagingRef, control: controlRef }
  const remote = new Map(git('ls-remote', '--heads', origin, ...Object.values(names))
    .split('\n').filter(Boolean).map(line => line.split('\t').reverse()))
  verifyExactRefs(Object.fromEntries(Object.entries(names).map(([key, ref]) => [key, remote.get(ref)])), control)
  for (const ref of Object.values(names)) {
    assert.equal(git('rev-parse', 'refs/remotes/origin/' + ref.slice(11)), remote.get(ref), 'stale runner ref')
  }
  assert.deepEqual(parents(control), [controlBase])
  assert.deepEqual(paths(controlBase, control), controlPaths)
  const data = readManifest(gitBytes('show', control + ':' + manifest))
  verifyCandidate(data)
  return data.releaseRecord
}

async function requireProtectedPr(token) {
  for (const [number, head, merge, scopeRun, cloudRun] of checkedPulls) {
    const get = pathname => request(root + pathname, token)
    const [pr, scope, cloud] = await Promise.all([get('/pulls/' + number), get('/actions/runs/' + scopeRun),
      get('/actions/runs/' + cloudRun)])
    assert.deepEqual([pr.merged, pr.merge_commit_sha, pr.head.sha, pr.base.ref, pr.head.repo?.full_name],
      [true, merge, head, 'main', repository])
    git('merge-base', '--is-ancestor', merge, main)
    for (const [run, path] of [[scope, '.github/workflows/scope-guard.yml'], [cloud, '.github/workflows/cloud-ci.yml']]) {
      assert.deepEqual([run.path, run.repository?.full_name, run.head_sha, run.event, run.status, run.conclusion],
        [path, repository, head, 'pull_request', 'completed', 'success'])
    }
  }
  const [registrationNumber, registrationHead] = checkedPulls.at(-1)
  const reviews = await request(root + '/pulls/' + registrationNumber + '/reviews?per_page=100', token)
  assert(Array.isArray(reviews) && reviews.length < 100, 'incomplete independent review history')
  const finalOwnerReview = reviews.filter(review => review.user?.id === ownerId &&
    ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)).at(-1)
  assert.deepEqual([finalOwnerReview?.id, finalOwnerReview?.state, finalOwnerReview?.commit_id],
    [ownerApprovalId, 'APPROVED', registrationHead])
  const run = await request(root + '/actions/runs/' + candidateCloudRun, token)
  assert.deepEqual([run.path, run.repository?.full_name, run.head_sha, run.head_branch, run.event, run.run_attempt,
    run.status, run.conclusion], ['.github/workflows/cloud-ci.yml', repository, candidate, stagingRef.slice(11),
      'workflow_dispatch', 1, 'completed', 'success'])
}

async function verifyRemoteProtection(token) {
  const get = pathname => request(root + pathname, token)
  const [releaseRule, controlRule, activeRelease, activeControl, projected] = await Promise.all([
    get('/rulesets/26426184'), get('/rulesets/27201182'),
    get('/rules/branches/release'), get('/rules/branches/codex%2Frelease-validator-control'),
    get('/commits/' + candidate),
  ])
  verifyRules(releaseRule, controlRule, activeRelease, activeControl)
  const domain = await fetch('https://elifekh.com/api/version', {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  assert(domain.ok, 'production readback failed')
  assert.equal((await domain.json()).webSha, production)
  assert.deepEqual([projected.sha, projected.commit?.tree?.sha, projected.parents?.map(parent => parent.sha)],
    [candidate, candidateTree, [product]])
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'tablet-images-trusted-main')
  const recordFile = resolve(process.env.RUNNER_TEMP, 'tablet-images-release-record.json')
  const bytes = JSON.stringify(record) + '\n'
  if (prepare) {
    git('worktree', 'add', '--detach', trusted, main)
    writeFileSync(recordFile, bytes, { flag: 'wx', mode: 0o600 })
  }
  assert.equal(readFileSync(recordFile, 'utf8'), bytes)
  assert.equal(git('-C', trusted, 'rev-parse', 'HEAD'), main)
  assert.equal(git('-C', trusted, 'status', '--porcelain=v1', '--untracked-files=all'), '')
  const result = execFileSync('/bin/bash', ['scripts/check-selective-release.sh',
    '--record', recordFile, '--production', production, '--trusted-ref', 'origin/main',
    '--release-ref', 'refs/remotes/origin/' + stagingRef.slice(11)],
    { cwd: trusted, env: gitEnv, timeout: 60000, encoding: 'utf8' })
  assert(result.startsWith('AUTHORIZED_SELECTIVE_RELEASE: PASS\n'))
  console.log(result.split('\n').slice(0, 5).join('\n'))
  const frozenCheckout = resolve(process.env.RUNNER_TEMP, 'tablet-images-frozen-candidate')
  if (prepare) git('worktree', 'add', '--detach', frozenCheckout, candidate)
  assert.equal(git('-C', frozenCheckout, 'rev-parse', 'HEAD'), candidate)
  const checked = execFileSync(process.execPath, ['-e',
    'const verify = require("./tests/support/fnb-sales-records-frozen-successor.cjs"); ' +
    'console.log(JSON.stringify(verify.readFnbSalesRecordsFrozenSuccessor(process.cwd())))'
  ], { cwd: frozenCheckout, env: gitEnv, timeout: 60000, encoding: 'utf8' })
  const frozen = JSON.parse(checked)
  assert.deepEqual(frozen, {
    cashierHash: sha256(gitBytes('show', production + ':app/cashier/page.tsx')),
    recordsHash: sha256(gitBytes('show', production + ':app/records/page.tsx')),
  })
}

function contextEntries(page) {
  assert(Array.isArray(page) && page.length < 100, 'incomplete status history')
  return page.filter(status => status.context === context)
}

export async function issueOnce({ runId, readStatuses, revalidate, postStatus,
  now = Date.now, wait = ms => new Promise(done => setTimeout(done, ms)), log = console.log }) {
  assert.match(runId, /^[1-9][0-9]*$/)
  assert.equal(contextEntries(await readStatuses()).length, 0, 'existing status requires reconciliation')
  await revalidate()
  const issued = Math.floor(now() / 1000) * 1000
  const expires = new Date(Math.min(issued + 45 * 60 * 1000, Date.parse(dispositionDeadline))).toISOString()
  const target = 'https://github.com/' + repository + '/actions/runs/' + runId
    + '#record=' + manifestSha256 + '&expires=' + encodeURIComponent(expires) + '&main=' + main
  const description = task + ' ' + manifestSha256
  const sent = await postStatus({ state: 'success', context, description, target_url: target })
  assert(Number.isSafeInteger(sent?.id) && sent.id > 0, 'status response uncertain')
  log(JSON.stringify({ candidate, statusId: sent.id, expires, main, manifestSha256 }))
  for (const delay of [0, 500, 1500, 3000]) {
    if (delay) await wait(delay)
    assert(now() < Date.parse(expires))
    const entries = contextEntries(await readStatuses())
    if (entries.length === 0) continue
    assert.equal(entries.length, 1, 'duplicate status')
    const [entry] = entries
    assert.deepEqual([entry.id, entry.creator?.id, entry.creator?.login, entry.description, entry.target_url, entry.state],
      [sent.id, creatorId, 'e-shop-release-validator[bot]', description, target, 'success'])
    const created = Date.parse(entry.created_at)
    assert(created >= issued && created < Date.parse(expires) && now() < Date.parse(expires))
    return sent.id
  }
  throw new Error('Original status absent; reconcile without another POST')
}

async function run(mode) {
  const record = verifyCheckout()
  await requireProtectedPr(process.env.GH_TOKEN)
  verifySelective(record, mode === 'preflight')
  if (mode === 'preflight') {
    appendFileSync(process.env.GITHUB_OUTPUT, 'control=' + process.env.GITHUB_SHA + '\n')
    return
  }
  assert.equal(process.env.CHECKED_CONTROL, process.env.GITHUB_SHA)
  const token = await tokenForApp()
  try {
    const repos = await request('/installation/repositories?per_page=2', token)
    assert.equal(repos.total_count, 1)
    assert.deepEqual(repos.repositories?.map(repo => repo.full_name), [repository])
    await issueOnce({
      runId: process.env.GITHUB_RUN_ID,
      readStatuses: () => request(root + '/commits/' + candidate + '/statuses?per_page=100&page=1', token),
      revalidate: async () => {
        await verifyRemoteProtection(token)
        await requireProtectedPr(process.env.GH_TOKEN)
        verifySelective(verifyCheckout(), false)
      },
      postStatus: body => request(root + '/statuses/' + candidate, token, 'POST', body),
    })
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
