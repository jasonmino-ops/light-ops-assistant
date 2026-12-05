import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRules, verifyRunner } from './fnb-exact-selective.mjs'

// ES-RELEASE-MANAGEMENT-01 P1: exact selective release of one Production-projectable source commit.
const repository = 'jasonmino-ops/light-ops-assistant'
const origin = 'https://github.com/' + repository + '.git'
const root = '/repos/' + repository
const context = 'eshop/selective-release-validator'
const controlRef = 'refs/heads/codex/release-validator-control'
const stagingRef = 'refs/heads/candidate/es-release-management-01-p1-production'
const rules = '.github/release-validator/es-rm-01-p1-exact-selective.json'
const productPaths = [
  'app/api/version/route.ts',
  'docs/governance/ES-RELEASE-VERSION-POLICY-01.md',
  'docs/releases/ES-RELEASE-MANAGEMENT-01/01-现状调查报告.md',
  'docs/releases/ES-RELEASE-MANAGEMENT-01/02-MVP设计方案.md',
  'docs/releases/ES-RELEASE-MANAGEMENT-01/03-分阶段开发蓝图.md',
  'docs/releases/ES-RELEASE-MANAGEMENT-01/04-设计冻结记录-R2.md',
  'docs/releases/ES-RELEASE-MANAGEMENT-01/05-P1-待发布内容候选清单.md',
  'docs/releases/ES-RELEASE-MANAGEMENT-01/06-P1-任务状态与证据.md',
  'docs/releases/ES-RELEASE-MANAGEMENT-01/README.md',
  'lib/release/current-release.json',
  'lib/release/version.ts',
  'scripts/governance/release-candidates.mjs',
  'scripts/governance/release-candidates.test.mjs',
  'tests/api-version.test.ts',
].sort()
const appId = 5590705, installationId = 178077967, creatorId = 351820557
export const binding = Object.freeze({
  production: 'eea0d72746c6312a71f6873f1d72e54b78da4b49',
  source: 'f181ab1e91c18f7224795fa345630c52d9472f3e',
  sourceParent: '70b41252bc7cd09408f57517f42e6af685a7a25d',
  candidate: '2a7ae427caf6a0c569fcb2266be20706695c56a9',
  candidateTree: '23ed039992003f2d78b1e1c57808606d883fdc48',
  controlBase: '0e198af372855f06235786ca6cff14e9d5074f74',
  main: '194abda89a135351f0e21afd7b3f410a6318470e',
  mainTree: '0609fedbe1e634de355053b50990ca86acb02652',
  prBase: 'b2f6879af0d733aa6c4901103d8dd1170c35eade',
  prHead: 'f433117a294f8ce4bf4db37d2f9cdcb7cf885ddb',
  manifestSha256: '84103f05f5621405dcf50fce89c7e233b9c00f6c2e1b9b42417bf2ecddd91340',
  fingerprint: 'df26f501d6f68a516561e7e5395254fa96b1b08687791c7875b004d5f76c0578',
})
const { production, source, sourceParent, candidate, candidateTree, controlBase, main, mainTree, prBase, prHead, manifestSha256, fingerprint } = binding
const sourceMerge = '2af56f33b2ce418c3d48568d6d8a63a1bd5e3ff2'
const prNumber = 139
const relandBranch = 'codex/es-release-management-01-p1-exact-reland'
const controlPaths = [
  rules,
  '.github/release-validator/es-rm-01-p1-exact-selective.mjs',
  '.github/release-validator/es-rm-01-p1-exact-selective.test.mjs',
  '.github/workflows/es-rm-01-p1-exact-selective-release.yml',
].sort()
const runPaths = new Map([
  [47463025244, '.github/workflows/scope-guard.yml'],
  [47463025241, '.github/workflows/cloud-ci.yml'],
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

export function readManifest(bytes) {
  assert.equal(sha256(bytes), manifestSha256)
  const data = JSON.parse(bytes)
  const { releaseRecord: r, evidenceSha256, approvedPathSha256, coreEvidence, liveVercelBaseline } = data
  assert.equal(r.releaseId, 'ES-RELEASE-MANAGEMENT-01-P1')
  assert.equal(r.baseProductionSha, production)
  assert.equal(r.releaseSha, candidate)
  assert.equal(r.sourceMainSha, main)
  assert.deepEqual(r.includedSourceCommits, [source])
  assert.equal(r.founderAuthorization.status, 'APPROVED')
  assert.equal(r.founderAuthorization.approvedBy, 'Founder')
  assert.deepEqual(r.founderAuthorization.includedSourceCommits, [source])
  assert.equal(r.founderAuthorization.authorizedCandidateTree, candidateTree)
  assert.equal(r.founderAuthorization.authorizedCandidateSha, candidate)
  assert.equal(r.founderAuthorization.authorizedProductionSha, production)
  assert.match(r.founderAuthorization.authorizationReceiptSha256, /^[a-f0-9]{64}$/)
  assert.equal(r.founderAuthorization.authorizationReceiptSha256, evidenceSha256['founder-release-instruction.txt'])
  assert.equal(r.releaseExecutionAuthorized, true)
  assert.equal(r.migrationAuthorized, false)
  assert.equal(r.deploymentId, 'PENDING')
  assert.equal(r.productionSha, 'PENDING')
  assert.deepEqual({ hostname: liveVercelBaseline.hostname, id: liveVercelBaseline.id, sha: liveVercelBaseline.sha,
    readyState: liveVercelBaseline.readyState, target: liveVercelBaseline.target, ref: liveVercelBaseline.ref },
  { hostname: 'elifekh.com', id: 'dpl_HqyBzKSbXrxTPMVqFCPxkaRUA9Gw', sha: production, readyState: 'READY', target: 'production', ref: 'release' })
  assert.match(liveVercelBaseline.observedAt, /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z$/)
  for (const name of ['founder-release-instruction.txt', 'selective-rehearsal.log', 'candidate-build.log',
    'manifest-run-candidate.json', 'manifest-run-production.json', 'candidate-api-version-test.log', 'independent-review.md']) {
    assert.match(evidenceSha256[name], /^[a-f0-9]{64}$/)
  }
  assert.equal(coreEvidence.candidate.executed, coreEvidence.production.executed)
  assert.deepEqual(coreEvidence.candidateOnlyFailures, [])
  assert.equal(data.releaseFingerprint, fingerprint)
  assert.deepEqual(Object.keys(approvedPathSha256).sort(), productPaths)
  assert(Object.values(approvedPathSha256).every(digest => /^[a-f0-9]{64}$/.test(digest)))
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
  assert.equal(run.head_branch, relandBranch)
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
  // PR #139 re-land shape: merge(prBase, prHead); prHead = test-only commit on top of the source; source on top of the revert.
  assert.deepEqual(parents(sourceMerge), [prBase, prHead])
  assert.equal(tree(prHead), tree(sourceMerge))
  assert.deepEqual(parents(prHead), [source])
  assert.deepEqual(parents(source), [sourceParent])
  assert.deepEqual(parents(sourceParent), [prBase])
  assert.deepEqual(paths(prBase, sourceMerge), ['lib/release/current-release.json'])
  assert.deepEqual(paths(sourceParent, source), productPaths)
  git('merge-base', '--is-ancestor', sourceMerge, main)
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(candidate), candidateTree)
  const manifest = readManifest(gitBytes('show', control + ':' + rules))
  assert.deepEqual(paths(production, candidate), productPaths)
  for (const [file, digest] of Object.entries(manifest.approvedPathSha256)) {
    for (const ref of [source, main, candidate]) {
      assert.equal(sha256(gitBytes('show', ref + ':' + file)), digest, file)
    }
    assert.throws(() => gitBytes('cat-file', '-e', production + ':' + file), file + ' must be new relative to Production')
  }
  return manifest.releaseRecord
}

async function requirePrEvidence(token) {
  const pr = await request(root + '/pulls/' + prNumber, token)
  assert.equal(pr.merged, true)
  assert.equal(pr.merge_commit_sha, sourceMerge)
  assert.equal(pr.head.sha, prHead)
  assert.equal(pr.base.sha, prBase)
  assert.equal(pr.changed_files, 1)
  assert.equal(pr.base.ref, 'main')
  assert.equal(pr.head.ref, relandBranch)
  assert.equal(pr.head.repo?.full_name, repository)
  assert.equal(pr.user?.login, 'jasonmino-ops')
  for (const id of runPaths.keys()) verifyCloud(await request(root + '/actions/runs/' + id, token))
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'es-rm-01-p1-trusted-main')
  const recordFile = resolve(process.env.RUNNER_TEMP, 'es-rm-01-p1-selective-record.json')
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
  const description = 'ES-RM-01 P1 ' + manifestSha256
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
