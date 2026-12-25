import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRules, verifyRunner } from './fnb-exact-selective.mjs'

// ES-RECORDS-VOIDED-LINES-01: exact selective release of the one reviewed fix commit (PR #253, voided dine-in
// lines excluded from /records totals and GET /api/orders/[orderNo]) cherry-picked (-x) onto the exact
// Production base. Same binding pattern as es-ico-01-field-fix-exact-selective.
const repository = 'jasonmino-ops/light-ops-assistant'
const origin = 'https://github.com/' + repository + '.git'
const root = '/repos/' + repository
const context = 'eshop/selective-release-validator'
const controlRef = 'refs/heads/codex/release-validator-control'
const stagingRef = 'refs/heads/candidate/es-records-voided-lines-01-production'
const task = 'ES-RECORDS-VOIDED-LINES-01'
const rules = '.github/release-validator/es-records-voided-lines-exact-selective.json'
const scopeFile = 'docs/change-gates/exceptions/' + task + '.json'
const recordFile = 'docs/releases/' + task + '.json'
const productPaths = ['app/api/orders/[orderNo]/route.ts', 'app/records/page.tsx'].sort()
const appId = 5590705, installationId = 178077967, creatorId = 351820557
export const binding = Object.freeze({
  production: '8cedd77cd29b4ecffba6faaf0d549e15e13da4bd',
  source: 'a7ac81a8065d7a48a3a05958ce4d476f124872e1',
  sourceParent: '13177f3a7646b0941159004cc9fe7b10f39d15b2',
  candidate: '2d776de50a4ac5cffc52aaf7a489a79c637bca69',
  candidateTree: 'ea169bf6c6ea12912e873237b69df7be170ea57a',
  controlBase: 'b317e082b32999e36f83228fb46eb363fc4a29e0',
  main: '2fbadbbb11ec78f8091faca69e03f4499a3996db',
  mainTree: '845ce0363db2aa5473c25b6d71cd327154fdbb77',
  sourceMainSha: 'ac1488905a4fdc1d73d5c1866973a543854ebfa0',
  manifestSha256: '5e56b29e643ab91e2ebeef49e16dc93aeef156b3ee4a64f5e2c35436ca2c024e',
  fingerprint: 'bf78e049c593e1d5dbaa25266607b306ef8341d6b0177208daab8dc2a2ad1b49',
})
const { production, source, sourceParent, candidate, candidateTree, controlBase, main, mainTree, sourceMainSha,
  manifestSha256, fingerprint } = binding
// Protected PRs on main: #255 registered the exact-hash exception, #253 merged the fix, #256 closed the
// exception, #257 added the release record and evidence. Live main may only add commits on top.
export const checkedPulls = Object.freeze([
  Object.freeze({ number: 255, branch: 'claude/es-records-voided-lines-01-exception', head: 'c7767ea793430f4a40ec95e4ac7ce12bdb125db3',
    merge: '070ea574237b2489f9a3acc0e2e040eaa13bd28b', scopeRun: 51815926458, cloudRun: 51815926482 }),
  Object.freeze({ number: 253, branch: 'fix/records-exclude-voided-lines', head: 'bf571c8beb43563d266cf66a969f6ac9a7c7104a',
    merge: 'bde9e0e87e5d999fb0355a10a8c2d936ea206981', scopeRun: 51817430236, cloudRun: 51817430210 }),
  Object.freeze({ number: 256, branch: 'claude/es-records-voided-lines-01-close', head: '8a46f7aa8d0c1b75aff108d59f6c2d2440b402f4',
    merge: 'ac1488905a4fdc1d73d5c1866973a543854ebfa0', scopeRun: 51821041034, cloudRun: 51821041048 }),
  Object.freeze({ number: 257, branch: 'claude/es-records-voided-lines-01-release-record', head: '3aa561213d2cfc4bbe77c42fc2362e04b1f848f5',
    merge: '2fbadbbb11ec78f8091faca69e03f4499a3996db', scopeRun: 51824537937, cloudRun: 51824538002 }),
])
const fixPull = checkedPulls[1]
const controlPaths = [
  rules,
  '.github/release-validator/es-records-voided-lines-exact-selective.mjs',
  '.github/release-validator/es-records-voided-lines-exact-selective.test.mjs',
  '.github/workflows/es-records-voided-lines-exact-selective-release.yml',
].sort()
const gitEnv = {
  PATH: process.env.PATH, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0',
}
const gitBytes = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args],
  { env: gitEnv, timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
const git = (...args) => gitBytes(...args).toString().trim()
const tree = ref => git('rev-parse', ref + '^{tree}')
const parents = ref => git('show', '-s', '--format=%P', ref).split(' ')
const paths = (a, b) => gitBytes('-c', 'core.quotepath=off', 'diff', '--no-renames', '--name-only', '-z', a, b)
  .toString().split('\0').filter(Boolean).sort()
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')

export function readManifest(bytes) {
  assert.equal(sha256(bytes), manifestSha256)
  const data = JSON.parse(bytes)
  const { releaseRecord: r, evidenceSha256, approvedPathSha256, coreEvidence, liveVercelBaseline } = data
  assert.equal(r.releaseId, task)
  assert.deepEqual(r.taskIds, [task])
  assert.equal(r.baseProductionSha, production)
  assert.equal(r.releaseSha, candidate)
  assert.equal(r.sourceMainSha, sourceMainSha)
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
  { hostname: 'elifekh.com', id: 'dpl_86oagGV8EMUNaAXHBtz99F5kNk6j', sha: production, readyState: 'READY', target: 'production', ref: 'release' })
  assert.match(liveVercelBaseline.observedAt, /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z$/)
  for (const name of ['founder-release-instruction.txt', 'live-vercel-baseline.json', 'selective-rehearsal.log',
    'pre-release-lineage-8cedd77cd.log', 'candidate-build.log', 'candidate-core.log', 'baseline-core.log', 'independent-review.md']) {
    assert.match(evidenceSha256[name], /^[a-f0-9]{64}$/, name)
  }
  assert.equal(coreEvidence.production.head, production)
  assert.equal(coreEvidence.candidate.head, candidate)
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

export function verifyRun(run, pull, kind) {
  const id = kind === 'scope' ? pull.scopeRun : pull.cloudRun
  const path = kind === 'scope' ? '.github/workflows/scope-guard.yml' : '.github/workflows/cloud-ci.yml'
  assert.equal(run.id, id)
  assert.equal(run.path, path)
  assert.equal(run.event, 'pull_request')
  assert.equal(run.repository?.full_name, repository)
  assert.equal(run.head_sha, pull.head)
  assert.equal(run.head_branch, pull.branch)
  assert.equal(run.status, 'completed')
  assert.equal(run.conclusion, 'success')
}

export function verifyPull(pr, pull) {
  assert.equal(pr.number, pull.number)
  assert.equal(pr.merged, true)
  assert.equal(pr.merge_commit_sha, pull.merge)
  assert.equal(pr.head.sha, pull.head)
  assert.equal(pr.base.ref, 'main')
  assert.equal(pr.head.ref, pull.branch)
  assert.equal(pr.head.repo?.full_name, repository)
  assert.equal(pr.user?.login, 'jasonmino-ops')
}

function verifyCheckout() {
  verifyRunner(process.env)
  const control = process.env.GITHUB_SHA
  assert.equal(git('rev-parse', 'HEAD'), control)
  assert([origin, origin.slice(0, -4)].includes(git('remote', 'get-url', 'origin')))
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
  // Every protected PR merge is in live main, in order; the fix merge is the source-main ancestor chain.
  for (const pull of checkedPulls) git('merge-base', '--is-ancestor', pull.merge, main)
  git('merge-base', '--is-ancestor', sourceMainSha, main)
  git('merge-base', '--is-ancestor', source, sourceMainSha)
  // PR #253 shape: merge(prBase = #255 merge, prHead); prHead = merge(source, prBase) bringing main into the branch.
  assert.deepEqual(parents(fixPull.merge), [checkedPulls[0].merge, fixPull.head])
  assert.deepEqual(parents(fixPull.head), [source, checkedPulls[0].merge])
  assert.deepEqual(parents(source), [sourceParent])
  assert.equal(tree(fixPull.head), tree(fixPull.merge))
  assert.deepEqual(paths(sourceParent, source), productPaths)
  assert.deepEqual(paths(checkedPulls[0].merge, fixPull.merge), productPaths)
  // Release chain: exact Production parent, one cherry-pick -x of the source, same paths, same tree as reviewed.
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(production, candidate), productPaths)
  const trailers = git('show', '-s', '--format=%B', candidate).split('\n').filter(line => line.startsWith('(cherry picked from commit '))
  assert.deepEqual(trailers, ['(cherry picked from commit ' + source + ')'])
  const manifest = readManifest(gitBytes('show', control + ':' + rules))
  for (const [file, digest] of Object.entries(manifest.approvedPathSha256)) {
    for (const ref of [source, fixPull.head, main, candidate]) {
      assert.equal(sha256(gitBytes('show', ref + ':' + file)), digest, file)
    }
    // Projection invariant: Production holds the pre-fix version, so the release delta equals the fix delta.
    assert.equal(sha256(gitBytes('show', production + ':' + file)), sha256(gitBytes('show', sourceParent + ':' + file)), file)
  }
  // The task-scoped exception on live main is CLOSED on the fix merge with the same exact hashes.
  const scope = JSON.parse(gitBytes('show', main + ':' + scopeFile))
  assert.equal(scope.taskId, task)
  assert.equal(scope.status, 'CLOSED')
  assert.equal(scope.featureMergeCommitSha, fixPull.merge)
  assert.deepEqual(scope.authorizedPaths.slice().sort(), productPaths)
  assert.deepEqual(scope.authorizedPathSha256, manifest.approvedPathSha256)
  // The committed release record on live main is the manifest's record.
  assert.deepEqual(JSON.parse(gitBytes('show', main + ':' + recordFile)), manifest.releaseRecord)
  const deploy = JSON.parse(git('show', candidate + ':vercel.json')).git.deploymentEnabled
  assert.deepEqual(deploy, { '**': false, main: false, release: true })
  return manifest.releaseRecord
}

async function requirePrEvidence(token) {
  for (const pull of checkedPulls) {
    const get = pathname => request(root + pathname, token)
    const [pr, scope, cloud] = await Promise.all([get('/pulls/' + pull.number),
      get('/actions/runs/' + pull.scopeRun), get('/actions/runs/' + pull.cloudRun)])
    verifyPull(pr, pull)
    verifyRun(scope, pull, 'scope')
    verifyRun(cloud, pull, 'cloud')
  }
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'es-records-voided-lines-trusted-main')
  const file = resolve(process.env.RUNNER_TEMP, 'es-records-voided-lines-selective-record.json')
  const recordBytes = JSON.stringify(record) + '\n'
  if (prepare) {
    git('worktree', 'add', '--detach', trusted, main)
    writeFileSync(file, recordBytes, { flag: 'wx', mode: 0o600 })
  }
  assert.equal(readFileSync(file, 'utf8'), recordBytes)
  assert.equal(git('-C', trusted, 'rev-parse', 'HEAD'), main)
  assert.equal(git('-C', trusted, 'status', '--porcelain=v1', '--untracked-files=all'), '')
  const result = execFileSync('/bin/bash', ['scripts/check-selective-release.sh',
    '--record', file, '--production', production, '--trusted-ref', 'origin/main',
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
  const expires = new Date(issued + 45 * 60 * 1000).toISOString()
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
