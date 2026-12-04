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
const stagingRef = 'refs/heads/candidate/es-lf01a-name-hotfix-exact-selective-release'
const rules = '.github/release-validator/lf01a-exact-selective.json'
const firstBase = '8d97a00d27a4f9db9d0a9ae1365bb5c377e182be'
const governanceHead = '197c7ceeea88f8435d0a32d81a4de5f95548ac62'
const signedMainProduct = '9e67afc52a3ec2353d95d71c5aca90c69871aec4'
const expectedFailureSet = '1d392fd32602169eaa7a7553e2049c0d1b7d9249752974ab6ddd3c568828fd4b'
const previousProductionTree = '5f3946d9e8c54957d08c502c94760d7e576bbd20'
const expectedFailures = [
  'tests/cashier-realtime-integration.test.ts',
  'tests/es-tray-device-print-contract.test.ts',
  'tests/tablet-order-document.test.ts',
  'tests/v3-reprint-recovery.test.ts',
]
const stages = [
  ['codex/lf01a-name-hotfix-governance', 3],
  ['codex/lf01a-product-display-name-hotfix', 8],
  ['codex/lf01a-name-hotfix-scope-close', 1],
  ['codex/lf01a-name-hotfix-prod-source-admission', 0],
]
const appId = 5590705, installationId = 178077967, creatorId = 351820557
export const binding = Object.freeze({
  production: '714d97393876228222acb34d48efd8cf45874a9f',
  source: '6cf7cc18b5e3d8559d78c29316acb9ba9960e260',
  candidate: '44602e4a14cab9cb2a6b8976783193713ebd3ba1',
  candidateTree: '7a6da29c611514c8f093b229fd8fee024436f176',
  controlBase: '71883043d1e36406bf7ea928c560b8e258f6f183',
  main: 'e26edd5703a4eb56aefc97c0d4e46b0af3fc1b73',
  mainTree: 'de2a70e463c884d84adbc839c74f366c036ad8d5',
  manifestSha256: '138c9d7811e9f56bd9b6fbc2f4ecf6f42c891ea36487b8f428c35551b5284d7f',
  fingerprint: 'f6f6bb38e00f6f9c2f08a9e6bb81a87fe46edc2f4fdf01251d1dc5b25993ff3d',
})
const { production, source, candidate, candidateTree, controlBase, main, mainTree, manifestSha256, fingerprint } = binding
const controlPaths = [
  rules,
  '.github/release-validator/lf01a-exact-selective.mjs',
  '.github/release-validator/lf01a-exact-selective.test.mjs',
  '.github/workflows/lf01a-exact-selective-release.yml',
].sort()
const requiredWorkflowPaths = ['.github/workflows/cloud-ci.yml', '.github/workflows/scope-guard.yml']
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
const unpack = file => gunzipSync(Buffer.from(file, 'base64'), { maxOutputLength: 150_000 })

export function verifyCoreEvidence(data, now = Date.now()) {
  const { releaseRecord, coreEvidence, coreRuns, disposition } = data
  assert.equal(disposition.mode, 'EXACT_BASELINE_REPRODUCED')
  assert.equal(disposition.status, 'FOUNDER_APPROVED')
  assert(now < Date.parse(disposition.expiresAt), 'expired exact failure disposition')
  assert.equal(sha256(disposition.verbatim), releaseRecord.founderAuthorization.coreDispositionReceiptSha256)
  assert.equal(sha256(coreEvidence), releaseRecord.founderAuthorization.coreEvidenceSha256)
  const proof = JSON.parse(coreEvidence)
  assert.equal(proof.raw_status, 'BLOCKED')
  assert.equal(proof.old_approval_inherited, false)
  assert.equal(proof.new_candidate_failures, 0)
  assert.equal(proof.failure_set_sha256, expectedFailureSet)
  assert.equal(releaseRecord.founderAuthorization.authorizedFailureSetSha256, expectedFailureSet)
  assert.deepEqual(proof.failures.map(row => row.file), expectedFailures)
  const normalizedFailures = proof.failures.map(({ assertion, exitStatus, file, fingerprint, signature }) => {
    assert.equal(sha256(JSON.stringify({ assertion, exitStatus, file, signature })), fingerprint)
    return { assertion, exitStatus, file, fingerprint, signature }
  })
  assert.equal(sha256(JSON.stringify(normalizedFailures)), expectedFailureSet)
  for (const [role, head, expectedTree] of [['baseline', production, previousProductionTree], ['candidate', candidate, candidateTree]]) {
    const run = proof[role]
    assert.equal(run.sha, head)
    assert.equal(run.tree, expectedTree)
    const summaryBytes = unpack(coreRuns[role].summary)
    const rawBytes = unpack(coreRuns[role].raw)
    assert.equal(sha256(summaryBytes), run.summarySha256)
    assert.equal(sha256(rawBytes), run.rawSha256)
    const summary = JSON.parse(summaryBytes)
    assert.equal(summary.metadata.headSha, head)
    assert.equal(summary.metadata.rawLogSha256, run.rawSha256)
    assert.equal(summary.metadata.manifestSha256, proof.baseline.manifestSha256)
    assert.equal(summary.overallStatus, 'BLOCKED')
    assert.equal(summary.exitCode, 1)
    assert.deepEqual(summary.counts, run.counts)
    for (const [key, value] of Object.entries({ expected:110, collected:110, executed:110, passed:106, failed:4, skipped:0, environmentFailures:0, uncollected:0 })) {
      assert.equal(summary.counts[key], value)
    }
    const log = rawBytes.toString()
    const executed = summary.files.results.map(row => row.file).sort()
    const fromLog = pattern => [...log.matchAll(pattern)].map(match => match[1]).sort()
    assert.equal(new Set(executed).size, 110)
    assert.deepEqual(fromLog(/^TEST_START\t([^\r\n]+)$/gm), executed)
    assert.deepEqual(fromLog(/^TEST_RESULT\t(?:PASS|FAIL)\t([^\t\r\n]+)\t/gm), executed)
    assert.deepEqual(summary.files.results.filter(row => row.status === 'FAIL').map(row => row.file).sort(), expectedFailures)
    for (const row of proof.failures) {
      const segment = log.split('TEST_START\t' + row.file + '\n')[1]?.split('\nTEST_RESULT\t')[0]
      assert(segment && segment.includes(row.assertion))
      assert.equal(sha256(segment + '\n'), row[role + 'SegmentSha256'])
      const signature = [...new Set(segment.split('\n').filter(line => markers.some(marker => line.includes(marker))).map(line => line.trim()))].sort()
      assert.deepEqual(signature, row.signature)
      assert.equal(row.attribution, 'baseline_reproduced')
      assert.equal(row.exitStatus, 1)
      assert.equal(summary.files.results.find(item => item.file === row.file)?.exitStatus, 1)
    }
  }
}

export function readManifest(bytes, now = Date.now()) {
  assert.equal(sha256(bytes), manifestSha256)
  const data = JSON.parse(bytes)
  const { releaseRecord: r, evidenceSha256, productionPathSha256, mainPathSha256, pullRequests } = data
  assert.equal(r.baseProductionSha, production)
  assert.equal(r.releaseSha, candidate)
  assert.equal(r.sourceMainSha, main)
  assert.deepEqual(r.includedSourceCommits, [source])
  assert.equal(r.founderAuthorization.status, 'APPROVED')
  assert.equal(r.founderAuthorization.approvedBy, 'Founder')
  assert.equal(r.founderAuthorization.authorizedCandidateSha, candidate)
  assert.equal(r.founderAuthorization.authorizedProductionSha, production)
  assert.equal(r.founderAuthorization.authorizedCandidateTree, candidateTree)
  assert.equal(r.founderAuthorization.authorizationReceiptSha256, evidenceSha256['AUTHORIZATION.txt'])
  assert.equal(data.releaseFingerprint, fingerprint)
  assert.equal(data.reviewedMainProduct, signedMainProduct)
  assert.equal(Object.keys(productionPathSha256).length, 8)
  assert.deepEqual(Object.keys(productionPathSha256).sort(), Object.keys(mainPathSha256).sort())
  assert.equal(pullRequests.length, stages.length)
  assert.equal(pullRequests[0].head, governanceHead)
  assert.equal(pullRequests.at(-1).merge, main)
  for (const [index, pr] of pullRequests.entries()) {
    assert(Number.isSafeInteger(pr.number) && pr.number > 0)
    assert.deepEqual([pr.branch, pr.files], stages[index])
    assert.equal(pr.base, index === 0 ? firstBase : pullRequests[index - 1].merge)
    assert.deepEqual(pr.runs.map(run => run.path).sort(), requiredWorkflowPaths)
    assert(pr.runs.every(run => Number.isSafeInteger(run.id) && run.id > 0))
  }
  verifyCoreEvidence(data, now)
  return data
}

export function verifyRefs(refs, control) {
  assert.match(control, /^[0-9a-f]{40}$/)
  assert.deepEqual(refs, { main, release: production, staging: candidate, control })
}

export function verifyCloud(run, expected, pr) {
  assert.equal(run.id, expected.id)
  assert.equal(run.path, expected.path)
  assert.equal(run.event, 'pull_request')
  assert.equal(run.repository?.full_name, repository)
  assert.equal(run.head_sha, pr.head)
  assert.equal(run.head_branch, pr.branch)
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
  const manifest = readManifest(gitBytes('show', control + ':' + rules))
  for (const pr of manifest.pullRequests) {
    assert.deepEqual(parents(pr.merge), [pr.base, pr.head])
    assert.equal(tree(pr.merge), tree(pr.head))
    assert.equal(paths(pr.base, pr.merge).length, pr.files)
  }
  const admission = manifest.pullRequests.at(-1)
  assert.deepEqual(parents(admission.head), [admission.base, source])
  assert.deepEqual(paths(admission.base, main), [])
  git('merge-base', '--is-ancestor', production, main)
  assert.deepEqual(parents(source), [production])
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(source), candidateTree)
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(production, candidate), Object.keys(manifest.productionPathSha256).sort())
  const product = manifest.pullRequests[1]
  assert.deepEqual(paths(product.base, product.head), Object.keys(manifest.mainPathSha256).sort())
  for (const [file, digest] of Object.entries(manifest.productionPathSha256)) {
    assert.equal(sha256(gitBytes('show', source + ':' + file)), digest, file)
    assert.equal(sha256(gitBytes('show', candidate + ':' + file)), digest, file)
    assert.equal(sha256(gitBytes('show', product.head + ':' + file)), manifest.mainPathSha256[file], file)
    assert.equal(sha256(gitBytes('show', main + ':' + file)), manifest.mainPathSha256[file], file)
  }
  return manifest
}

async function requirePrEvidence(token, expectedPRs) {
  for (const expected of expectedPRs) {
    const prPath = root + '/pulls/' + expected.number
    const pr = await request(prPath, token)
    assert.equal(pr.merged, true)
    assert.equal(pr.merge_commit_sha, expected.merge)
    assert.equal(pr.head.sha, expected.head)
    assert.equal(pr.head.ref, expected.branch)
    assert.equal(pr.head.repo?.full_name, repository)
    assert.equal(pr.base.sha, expected.base)
    assert.equal(pr.base.ref, 'main')
    assert.equal(pr.changed_files, expected.files)
    assert.equal(pr.user?.login, 'eshop-engineer')
    const reviews = await request(prPath + '/reviews?per_page=100&page=1', token)
    assert(Array.isArray(reviews) && reviews.length < 100, 'incomplete review history')
    const review = reviews.filter(item => item.user?.login === 'jasonmino-ops' &&
      ['APPROVED', 'DISMISSED', 'CHANGES_REQUESTED'].includes(item.state)).at(-1)
    assert.equal(review?.state, 'APPROVED')
    assert.equal(review.commit_id, expected.head)
    for (const run of expected.runs) verifyCloud(await request(root + '/actions/runs/' + run.id, token), run, expected)
  }
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'lf01a-trusted-main')
  const recordFile = resolve(process.env.RUNNER_TEMP, 'lf01a-selective-record.json')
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
  const description = 'LF-01-A name Hotfix ' + manifestSha256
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
  const manifest = verifyCheckout()
  await requirePrEvidence(process.env.GH_TOKEN, manifest.pullRequests)
  verifySelective(manifest.releaseRecord, mode === 'preflight')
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
      validUntil: Date.parse(manifest.disposition.expiresAt),
      readStatuses: () => request(statusPath, token),
      revalidate: async () => {
        await verifyRemoteProtection(token)
        const latest = verifyCheckout()
        await requirePrEvidence(process.env.GH_TOKEN, latest.pullRequests)
        verifySelective(latest.releaseRecord, false)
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
