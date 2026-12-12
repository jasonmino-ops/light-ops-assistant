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
const task = 'ES-TABLET-ORDER-01-FIELD-UX-V2'
const stagingRef = 'refs/heads/codex/es-tablet-order-01-field-ux-v2-production-type-rebind'
const controlRef = 'refs/heads/codex/release-validator-control'
const manifest = '.github/release-validator/es-tablet-field-ux-v2-exact-selective.json'
const scopeFile = 'docs/change-gates/exceptions/' + task + '.json'
const frozenFile = 'docs/change-gates/ES-TABLET-ORDER-01-FIELD-UX-V2-FNB-RELEASE-SUCCESSOR.json'
const knownFile = 'docs/change-gates/evidence/ES-TABLET-ORDER-01-FIELD-UX-V2/release-known-failures.json'
const controlPaths = [manifest, manifest.replace('.json', '.mjs'), manifest.replace('.json', '.test.mjs'),
  '.github/workflows/es-tablet-field-ux-v2-exact-selective-release.yml'].sort()
export const binding = Object.freeze({
  "production": "bb339ea0817c3ebb9205ccc97ddb1fd867be38c1",
  "product": "559327d2f231aa012bc615859f9be2fe19683632",
  "candidate": "6ae3e177fdb39412e2a66eacdcd9189f4c4312d1",
  "candidateTree": "4987248df0697fe06f97fc476e35781976c20e99",
  "sources": [
    "444f591bd8a39696c3aa7dd32d8e89bf90e8b524",
    "9486cb94f206d6b4e68f596d93dfa2f076c8d364",
    "0337edf2e4c0d184c25f8677e7a2a566cce5a450"
  ],
  "main": "f9e94daff7cc808433ee2e400c28b3563ae4fcc0",
  "controlBase": "1ddb553d17f396e06ecbc26ddcfe601020cd0f85",
  "closedMain": "5adaed00572951f20f54376c67cd3ea0b67f188c",
  "mainTree": "29462293c99935e5bd052e8e96ffe4741b1fc49e",
  "signoffManifestSha256": "d9d22bc98749db83f57ef2175c467bbbc9a1d091457f47f7a930f112cddbd31e",
  "authorizationReceiptSha256": "a9cecb4a2376a81fc036462820838c8714076820e72a07c7f12304257bf85f39",
  "windowStart": "2026-12-12T18:00:00Z",
  "windowEnd": "2026-12-12T22:00:00Z",
  "proposalFailure": "tests/cashier-realtime-integration.test.ts",
  "failureFingerprint": "975fd8655e9c7fa7f63840f0b0f3a04244063afef78af2e34edc18a18deff994",
  "manifestSha256": "10701fb27bbb7374b30a1e4d8203f96c8cf66a84ae41cc8a40bf43cdb0bf5dfc"
})
const { production, product, candidate, candidateTree, sources, main, controlBase, manifestSha256 } = binding
const checkedPulls = [
  [195, 'dd37eb3422ef182458b0b86173976f71c1feb550', 'e3c564968501b74d198f15f43580d54b8f34f616', 48993146697, 48993146702],
  [196, 'e022d07b5147342491a0c2a4281643fb11cc29e1', binding.closedMain, 48995129345, 48995129376],
]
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
  assert.equal(auth.authorizationReceiptSha256, binding.authorizationReceiptSha256)
  assert.equal(auth.authorizedManifestSha256, binding.signoffManifestSha256)
  assert.equal(record.productionDeploymentAuthorized, false)
  assert.deepEqual(data.window, { start: binding.windowStart, endExclusive: binding.windowEnd })
  assert.deepEqual(Object.keys(data.governance).sort(), [frozenFile, knownFile].sort())
  assert.equal(Object.keys(data.approvedPathSha256).length, 27)
  assert.deepEqual([record.deploymentId, record.productionSha, data.releaseTree], ['PENDING', 'PENDING', candidateTree])
  assert.deepEqual(data.rollback, { sha: production, deploymentId: 'dpl_GxStYs2h7bbtPrUwW4qRLTvWKs7q' })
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


export function verifyWindow(now = Date.now()) {
  assert(now >= Date.parse(binding.windowStart) && now < Date.parse(binding.windowEnd), 'outside authorized receipt window')
}

export function verifyCoreDisposition(bytes, expected, now = Date.now()) {
  verifyWindow(now)
  assert.equal(sha256(bytes), expected)
  const data = JSON.parse(bytes)
  assert.deepEqual([data.task_id, data.baseline.sha, data.candidate.sha, data.candidate.tree, data.candidate.source,
    data.actual_scope_closed_main, data.raw_status, data.production_deployment_authorized, data.expires_at],
  [task, production, candidate, candidateTree, sources.at(-1), binding.closedMain, 'BLOCKED', false, binding.windowEnd])
  assert.deepEqual(data.candidate_triggered_failures, [])
  assert.deepEqual(data.failures.map(item => [item.test_id, item.raw_status, item.attribution, item.fingerprint, item.expires_at]),
    [[binding.proposalFailure, 'FAIL', 'baseline_reproduced', binding.failureFingerprint, binding.windowEnd]])
  for (const [lane, passed, failed] of [['baseline', 108, 3], ['candidate', 110, 1]]) {
    const entry = data.core_counts[lane]
    assert.deepEqual([entry.expected, entry.collected, entry.executed, entry.passed, entry.failed, entry.skipped,
      entry.uncollected, entry.environmentFailures], [111, 111, 111, passed, failed, 0, 0, 0])
  }
}

export function verifyCandidate(data, now = Date.now()) {
  verifyWindow(now)
  assert.equal(tree(main), data.sourceMainTree)
  assert.deepEqual(parents(main), [binding.closedMain, data.registeredPR[1]])
  assert.deepEqual(parents(data.registeredPR[1]), [data.bridge])
  assert.deepEqual(parents(data.bridge), [binding.closedMain, sources.at(-1)])
  assert.equal(tree(data.bridge), tree(binding.closedMain))
  assert.equal(tree(data.registeredPR[1]), data.sourceMainTree)
  assert.deepEqual(paths(binding.closedMain, main), Object.keys(data.governance).sort())
  for (const [path, digest] of Object.entries(data.governance)) {
    assert.equal(sha256(gitBytes('show', main + ':' + path)), digest)
  }
  const scopeBytes = gitBytes('show', main + ':' + scopeFile)
  assert.equal(sha256(scopeBytes), data.scopeSha256)
  assert.equal(JSON.parse(scopeBytes).status, 'CLOSED')
  const frozen = JSON.parse(gitBytes('show', main + ':' + frozenFile))
  assert.deepEqual([frozen.releaseSha, frozen.releaseTree, frozen.productionBase, frozen.closureSha, frozen.readerSource,
    frozen.approvedBy, frozen.status], [candidate, candidateTree, production, binding.closedMain, sources.at(-1), 'Founder', 'APPROVED'])
  verifyCoreDisposition(gitBytes('show', main + ':' + knownFile), data.governance[knownFile], now)
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(parents(candidate), [product])
  for (const source of sources) git('merge-base', '--is-ancestor', source, main)
  const releasePaths = Object.keys(data.approvedPathSha256).sort()
  assert.deepEqual(paths(production, candidate), releasePaths)
  for (const path of releasePaths) assert.equal(sha256(gitBytes('show', candidate + ':' + path)), data.approvedPathSha256[path])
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
  return data
}

async function requireProtectedPr(token, data) {
  for (const [number, head, merge, scopeRun, cloudRun] of [...checkedPulls, data.registeredPR]) {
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
  const reviews = await request(root + '/pulls/' + data.registeredPR[0] + '/reviews?per_page=100', token)
  assert(Array.isArray(reviews) && reviews.length < 100, 'incomplete independent review history')
  const finalOwnerReview = reviews.filter(review => review.user?.id === ownerId &&
    ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)).at(-1)
  assert.deepEqual([finalOwnerReview?.id, finalOwnerReview?.state, finalOwnerReview?.commit_id],
    [data.approvedReview, 'APPROVED', data.registeredPR[1]])
  const run = await request(root + '/actions/runs/' + data.candidateCloud, token)
  assert.deepEqual([run.path, run.repository?.full_name, run.head_sha, run.head_branch, run.event, run.run_attempt,
    run.status, run.conclusion], ['.github/workflows/cloud-ci.yml', repository, candidate, stagingRef.slice(11), 'workflow_dispatch',
    1, 'completed', 'success'])

}

async function verifyRemoteProtection(token) {
  const get = pathname => request(root + pathname, token)
  const [releaseRule, controlRule, activeRelease, activeControl, projected] = await Promise.all([
    get('/rulesets/26426184'), get('/rulesets/27201182'),
    get('/rules/branches/release'), get('/rules/branches/codex%2Frelease-validator-control'),
    get('/commits/' + candidate),
  ])
  verifyRules(releaseRule, controlRule, activeRelease, activeControl)
  const live = await fetch('https://www.elifekh.com/api/version', {
    cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
  })
  assert(live.ok, 'production readback failed')
  assert.equal((await live.json()).webSha, production)

  assert.deepEqual([projected.sha, projected.commit?.tree?.sha, projected.parents?.map(parent => parent.sha)],
    [candidate, candidateTree, [product]])
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'tablet-field-ux-v2-trusted-main')
  const recordFile = resolve(process.env.RUNNER_TEMP, 'tablet-field-ux-v2-release-record.json')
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
  verifyWindow(now())
  assert.equal(contextEntries(await readStatuses()).length, 0, 'existing status requires reconciliation')
  verifyWindow(now())
  const expires = new Date(Math.min(issued + 45 * 60 * 1000, Date.parse(binding.windowEnd))).toISOString()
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
  const data = verifyCheckout()
  await requireProtectedPr(process.env.GH_TOKEN, data)
  verifySelective(data.releaseRecord, mode === 'preflight')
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
        const latest = verifyCheckout()
        await requireProtectedPr(process.env.GH_TOKEN, latest)
        verifySelective(latest.releaseRecord, false)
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
