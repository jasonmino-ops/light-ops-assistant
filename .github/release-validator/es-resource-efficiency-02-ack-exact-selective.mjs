import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRules, verifyRunner } from './fnb-exact-selective.mjs'

// Exact PR #150 binding for the existing protected selective-release App.
const repository = 'jasonmino-ops/light-ops-assistant'
const origin = 'https://github.com/' + repository + '.git'
const root = '/repos/' + repository
const context = 'eshop/selective-release-validator'
const task = 'ES-RESOURCE-EFFICIENCY-02'
const controlRef = 'refs/heads/codex/release-validator-control'
const stagingRef = 'refs/heads/candidate/es-resource-efficiency-02-ack-production'
const rules = '.github/release-validator/es-resource-efficiency-02-ack-exact-selective.json'
const productPaths = ['lib/v3-print-job-adapter.ts', 'tests/v3-print-job-adapter.test.ts']
const freezePath = 'docs/freezes/ES-DIAMOND-V3-FINALIZE-HELD-UPDATE-OPTIMIZATION-01.md'
const freezeSha256 = '651a95eecb395c4a522ec469fc9d3e954e3bd33fa5290e350aed17bae0d1d5b7'
const prNumber = 150
const prBranch = 'codex/es-resource-efficiency-02-ack-admission'
const appId = 5590705, installationId = 178077967, creatorId = 351820557
const founderId = 268623006
const ownerReviewId = 6200827486
export const binding = Object.freeze({
  production: 'e11656ed9c4cd7a206b54193252983a118f87d62',
  source: '5afaa8a3b672ddb96a1e1b66109310010e3198e5',
  candidate: '1ae27fb02c18065fb376854ebafac8d75497de78',
  candidateTree: 'e1ca6d666ed0bf7a655d8b70d1eeda7e00f90a62',
  main: '7f60b000fbd7acb9249a9f4c87933f724e03a1b9',
  mainTree: '2548a780179a4b5303519094a718bc2cb2b79179',
  prBase: '53a8def70a346db3af58246c1d5271855bd4be53',
  prHead: '698b2ee9ba81ea23272afa3188263c82304acc12',
  prBodySha256: 'fc921440044854e9600d83cfe073ed03610909ec6f438ae9b62db87fc2308c65',
  controlBase: 'a7120b4f0010b46679ca2778296d1e28718f7739',
  manifestSha256: '0b4fc8c6dcfdb53f85408043d092bf474657365a8f8b89b19ae03e9e8ca7fa9d',
})
const { production, source, candidate, candidateTree, main, mainTree, prBase, prHead,
  prBodySha256, controlBase, manifestSha256 } = binding
const controlPaths = [
  rules,
  '.github/release-validator/es-resource-efficiency-02-ack-exact-selective.mjs',
  '.github/release-validator/es-resource-efficiency-02-ack-exact-selective.test.mjs',
  '.github/workflows/es-resource-efficiency-02-ack-exact-selective-release.yml',
].sort()
const runPaths = new Map([
  [47483764008, '.github/workflows/scope-guard.yml'],
  [47483764101, '.github/workflows/cloud-ci.yml'],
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
const paths = (a, b) => gitBytes('-c', 'core.quotepath=off', 'diff', '--no-renames', '--name-only', '-z', a, b).toString().split('\0').filter(Boolean).sort()
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')


export function verifyDisposition(evidence) {
  assert.equal(evidence.taskId, task)
  assert.equal(evidence.archiveSha256, '4d2181f702e54465d620df82edac1414e9260f59d11593f7e5e0e3f79f320de6')
  const pair = evidence.candidates
  for (const [key, sha] of [['production-base', production], ['release-candidate', candidate]]) {
    assert.equal(pair[key].head, sha)
    assert.deepEqual([pair[key].canonicalCore.state, pair[key].canonicalCore.executed], ['BLOCKED', 0])
    assert.deepEqual([pair[key].supplemental.passed, pair[key].supplemental.executed], [106, 110])
    assert.equal(pair[key].typeCheck.state, 'FAIL')
    for (const proof of [pair[key].canonicalCore, pair[key].supplemental, pair[key].typeCheck]) {
      assert.match(proof.sha256, /^[a-f0-9]{64}$/)
    }
  }
  const failures = evidence.supplementalFailureSet
  assert.deepEqual(Object.keys(failures).sort(), [
    'tests/cashier-realtime-integration.test.ts',
    'tests/es-tray-device-print-contract.test.ts',
    'tests/tablet-order-document.test.ts',
    'tests/v3-reprint-recovery.test.ts',
  ])
  assert(Object.values(failures).every(row => row.exit === 1 && row.firstAssertion.startsWith('AssertionError')))
  assert.equal(evidence.supplementalAll110FileResultsSame, true)
  assert.equal(evidence.independentTypeCheckByteIdentical, true)
  assert.equal(pair['production-base'].typeCheck.sha256, pair['release-candidate'].typeCheck.sha256)
}

export function readManifest(bytes) {
  assert.equal(sha256(bytes), manifestSha256)
  const data = JSON.parse(bytes)
  const { releaseRecord: record, founderReceipt, approvedPathSha256, limitedDisposition } = data
  assert.equal(record.releaseId, task)
  assert.deepEqual(record.taskIds, [task])
  assert.equal(record.baseProductionSha, production)
  assert.equal(record.sourceMainSha, main)
  assert.equal(record.releaseSha, candidate)
  assert.deepEqual(record.includedSourceCommits, [source])
  const approval = record.founderAuthorization
  assert.equal(approval.status, 'APPROVED')
  assert.equal(approval.approvedBy, 'Founder')
  assert.deepEqual(approval.includedSourceCommits, [source])
  assert.equal(approval.conditionalOnProductionGates, true)
  assert.equal(approval.approvedAt, founderReceipt.created_at)
  assert.equal(founderReceipt.created_at, founderReceipt.updated_at)
  assert.equal(founderReceipt.author_association, 'OWNER')
  assert.equal(founderReceipt.id, 7432775745)
  assert.equal(approval.sourceCommentId, founderReceipt.id)
  assert.equal(approval.authorizationReceiptSha256, sha256(founderReceipt.body))
  assert.equal(record.deploymentId, 'PENDING')
  assert.equal(record.productionSha, 'PENDING')
  assert.deepEqual(Object.keys(approvedPathSha256).sort(), productPaths)
  assert(Object.values(approvedPathSha256).every(digest => /^[a-f0-9]{64}$/.test(digest)))
  verifyDisposition(limitedDisposition)
  return data
}

export function verifyRefs(refs, control) {
  assert.match(control, /^[a-f0-9]{40}$/)
  assert.deepEqual(refs, { main, release: production, staging: candidate, control })
}

export function verifyCloud(run) {
  assert(runPaths.has(run.id))
  assert.equal(run.path, runPaths.get(run.id))
  assert.equal(run.event, 'pull_request')
  assert.equal(run.repository?.full_name, repository)
  assert.equal(run.head_sha, prHead)
  assert.equal(run.head_branch, prBranch)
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
  assert.deepEqual(parents(main), [prBase, prHead])
  assert.deepEqual(parents(prHead), [source, prBase])
  assert.equal(tree(main), mainTree)
  assert.equal(tree(prHead), mainTree)
  assert.deepEqual(paths(prBase, main), productPaths)
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(production, candidate), productPaths)
  const trailers = git('show', '-s', '--format=%B', candidate).split('\n')
    .filter(line => line.startsWith('(cherry picked from commit '))
  assert.deepEqual(trailers, ['(cherry picked from commit ' + source + ')'])
  assert.equal(sha256(gitBytes('show', main + ':' + freezePath)), freezeSha256)
  const manifest = readManifest(gitBytes('show', control + ':' + rules))
  for (const [file, digest] of Object.entries(manifest.approvedPathSha256)) {
    for (const ref of [source, prHead, main, candidate]) {
      assert.equal(sha256(gitBytes('show', ref + ':' + file)), digest, file)
    }
    assert.equal(sha256(gitBytes('show', production + ':' + file)), sha256(gitBytes('show', prBase + ':' + file)), file)
  }
  return manifest.releaseRecord
}

async function requirePrEvidence(token) {
  const get = path => request(root + path, token)
  const [pr, reviews, comment] = await Promise.all([
    get('/pulls/' + prNumber),
    get('/pulls/' + prNumber + '/reviews?per_page=100'),
    get('/issues/comments/7432775745'),
  ])
  const manifest = readManifest(gitBytes('show', 'HEAD:' + rules))
  assert.equal(pr.merged, true)
  assert.equal(pr.merge_commit_sha, main)
  assert.equal(pr.head.sha, prHead)
  assert.equal(pr.base.sha, prBase)
  assert.equal(pr.changed_files, 2)
  assert.equal(pr.base.ref, 'main')
  assert.equal(pr.head.ref, prBranch)
  assert.equal(pr.head.repo?.full_name, repository)
  assert.equal(pr.user?.login, 'eshop-engineer')
  assert.equal(sha256(pr.body), prBodySha256)
  assert(Array.isArray(reviews) && reviews.length < 100)
  const ownerReviews = reviews.filter(item => item.user?.id === founderId && item.state !== 'COMMENTED')
  const approval = ownerReviews.at(-1)
  assert.equal(approval?.id, ownerReviewId)
  assert.equal(approval.state, 'APPROVED')
  assert.equal(approval.commit_id, prHead)
  assert.equal(approval.author_association, 'OWNER')
  assert.equal(comment.user?.id, founderId)
  assert.equal(comment.user?.login, 'jasonmino-ops')
  assert.equal(comment.author_association, 'OWNER')
  assert.equal(comment.id, manifest.founderReceipt.id)
  assert.equal(comment.created_at, manifest.founderReceipt.created_at)
  assert.equal(comment.updated_at, manifest.founderReceipt.updated_at)
  assert.equal(sha256(comment.body), manifest.releaseRecord.founderAuthorization.authorizationReceiptSha256)
  for (const id of runPaths.keys()) verifyCloud(await get('/actions/runs/' + id))
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'es-resource-efficiency-02-ack-trusted-main')
  const recordFile = resolve(process.env.RUNNER_TEMP, 'es-resource-efficiency-02-ack-selective-record.json')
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
  const description = 'ES-RESOURCE-EFFICIENCY-02 ACK ' + manifestSha256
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
