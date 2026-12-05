import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRules, verifyRunner } from './fnb-exact-selective.mjs'

// ES-INDUSTRY-CATEGORY-OPS-01 field-gap fix (PR #140): exact selective release of the two product commits
// cherry-picked (-x) onto the exact Production base. Same binding pattern as es-rm-01-p1-exact-selective.
const repository = 'jasonmino-ops/light-ops-assistant'
const origin = 'https://github.com/' + repository + '.git'
const root = '/repos/' + repository
const context = 'eshop/selective-release-validator'
const controlRef = 'refs/heads/codex/release-validator-control'
const stagingRef = 'refs/heads/candidate/es-industry-category-ops-01-field-fix-production'
const rules = '.github/release-validator/es-ico-01-field-fix-exact-selective.json'
const productPaths = [
  'app/api/ops/tenants/route.ts',
  'app/ops/[tenantId]/page.tsx',
  'app/ops/page.tsx',
  'tests/business-type-ops/static.test.cjs',
].sort()
const auditDoc = 'docs/audits/ES-INDUSTRY-CATEGORY-OPS-01 Candidate Record.md'
const appId = 5590705, installationId = 178077967, creatorId = 351820557
export const binding = Object.freeze({
  production: '2a7ae427caf6a0c569fcb2266be20706695c56a9',
  sources: Object.freeze(['4f3875f9fd48dc1b237d88dc6e174d49c58f9f2e', 'b4a93b610c43bea468f560cb8500018c4bc0d5fa']),
  docCommits: Object.freeze(['90ca700d696ca51afd64b4f637ded5b75335f39a', 'e3bf104a21590e743b66a35759893b8d49d63ead']),
  releaseCommits: Object.freeze(['cbfca6e70c18eac2b2bb515a8cec5e98ef51ff30', 'e11656ed9c4cd7a206b54193252983a118f87d62']),
  candidate: 'e11656ed9c4cd7a206b54193252983a118f87d62',
  candidateTree: 'bc57744744f422845ebdbe355cfeefa2ef75d3b7',
  controlBase: 'b3a512e30b79c55b29d543de099e24852e1890ad',
  main: 'ea1a576b4e61f0b1812ed131276e2dd4025a5294',
  mainTree: '507759e44f211f11c96f0beaeed4559e17bc6e98',
  prBase: '194abda89a135351f0e21afd7b3f410a6318470e',
  prHead: 'e3bf104a21590e743b66a35759893b8d49d63ead',
  manifestSha256: '871032756ce31df479a124baa1f40b2ba2ca1de9f78d4896f2697e9dc9261bf0',
  fingerprints: Object.freeze([
    '0816639bce2bf8f5841b3c1d833a3abdf693ba889fea08656c074987dcc8e331',
    '1ace3ab2bd293dc78833ca5d6d450414932a26a1a60006ceed2ca8a11eb59962',
  ]),
})
const { production, sources, docCommits, releaseCommits, candidate, candidateTree, controlBase, main, mainTree, prBase, prHead, manifestSha256, fingerprints } = binding
// PR #140 merge commit; live main may only add commits on top of it (checked with merge-base --is-ancestor).
const sourceMerge = '12eb43d0b4dc365d5804d8f6f17c95e1075a7a2a'
const prNumber = 140
const prBranch = 'codex/es-industry-category-ops-01-field-fix'
const controlPaths = [
  rules,
  '.github/release-validator/es-ico-01-field-fix-exact-selective.mjs',
  '.github/release-validator/es-ico-01-field-fix-exact-selective.test.mjs',
  '.github/workflows/es-ico-01-field-fix-exact-selective-release.yml',
].sort()
const runPaths = new Map([
  [47469115074, '.github/workflows/scope-guard.yml'],
  [47469114916, '.github/workflows/cloud-ci.yml'],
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

export function readManifest(bytes) {
  assert.equal(sha256(bytes), manifestSha256)
  const data = JSON.parse(bytes)
  const { releaseRecord: r, evidenceSha256, approvedPathSha256, coreEvidence, liveVercelBaseline } = data
  assert.equal(r.releaseId, 'ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX')
  assert.deepEqual(r.taskIds, ['ES-INDUSTRY-CATEGORY-OPS-01'])
  assert.equal(r.baseProductionSha, production)
  assert.equal(r.releaseSha, candidate)
  assert.equal(r.sourceMainSha, sourceMerge)
  assert.deepEqual(r.includedSourceCommits, sources)
  assert.equal(r.founderAuthorization.status, 'APPROVED')
  assert.equal(r.founderAuthorization.approvedBy, 'Founder')
  assert.deepEqual(r.founderAuthorization.includedSourceCommits, sources)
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
  { hostname: 'elifekh.com', id: 'dpl_6NRfy7id8f7xpF4PoJzwVDU8mBLL', sha: production, readyState: 'READY', target: 'production', ref: 'release' })
  assert.match(liveVercelBaseline.observedAt, /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z$/)
  for (const name of ['founder-release-instruction.txt', 'live-vercel-baseline.json', 'selective-rehearsal.log', 'candidate-build.log',
    'candidate-static-test.log', 'manifest-run-candidate.json', 'manifest-run-production.json', 'manifest-run.mjs', 'independent-review.md']) {
    assert.match(evidenceSha256[name], /^[a-f0-9]{64}$/)
  }
  assert.equal(coreEvidence.production.head, production)
  assert.equal(coreEvidence.candidate.head, candidate)
  assert.equal(coreEvidence.candidate.executed, coreEvidence.production.executed)
  assert.deepEqual(coreEvidence.candidateOnlyFailures, [])
  assert.deepEqual(data.releaseFingerprints, fingerprints)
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
  assert.equal(tree(main), mainTree)
  // PR #140 shape: merge(prBase, prHead); prHead chain = source[0] -> doc[0] -> source[1] -> doc[1] (= prHead).
  assert.deepEqual(parents(sourceMerge), [prBase, prHead])
  git('merge-base', '--is-ancestor', sourceMerge, main)
  assert.equal(tree(prHead), tree(sourceMerge))
  assert.equal(docCommits[1], prHead)
  assert.deepEqual(parents(sources[0]), [prBase])
  assert.deepEqual(parents(docCommits[0]), [sources[0]])
  assert.deepEqual(parents(sources[1]), [docCommits[0]])
  assert.deepEqual(parents(docCommits[1]), [sources[1]])
  assert.deepEqual(paths(prBase, sourceMerge), [...productPaths, auditDoc].sort())
  assert.deepEqual(paths(prBase, sources[0]), productPaths)
  for (const doc of docCommits) assert.deepEqual(paths(doc + '^', doc), [auditDoc])
  const secondPaths = paths(docCommits[0], sources[1])
  assert(secondPaths.length > 0 && secondPaths.every(file => productPaths.includes(file)))
  // Release chain: exact Production parent, one cherry-pick -x per source commit, same per-commit paths.
  assert.deepEqual(parents(releaseCommits[0]), [production])
  assert.deepEqual(parents(releaseCommits[1]), [releaseCommits[0]])
  assert.equal(releaseCommits[1], candidate)
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(production, releaseCommits[0]), productPaths)
  assert.deepEqual(paths(releaseCommits[0], candidate), secondPaths)
  for (const [index, commit] of releaseCommits.entries()) {
    const trailers = git('show', '-s', '--format=%B', commit).split('\n').filter(line => line.startsWith('(cherry picked from commit '))
    assert.deepEqual(trailers, ['(cherry picked from commit ' + sources[index] + ')'])
  }
  const manifest = readManifest(gitBytes('show', control + ':' + rules))
  assert.deepEqual(paths(production, candidate), productPaths)
  for (const [file, digest] of Object.entries(manifest.approvedPathSha256)) {
    for (const ref of [prHead, main, candidate]) {
      assert.equal(sha256(gitBytes('show', ref + ':' + file)), digest, file)
    }
    // Projection invariant: Production holds the PR base version, so the release delta equals the PR delta.
    assert.equal(sha256(gitBytes('show', production + ':' + file)), sha256(gitBytes('show', prBase + ':' + file)), file)
  }
  return manifest.releaseRecord
}

async function requirePrEvidence(token) {
  const pr = await request(root + '/pulls/' + prNumber, token)
  assert.equal(pr.merged, true)
  assert.equal(pr.merge_commit_sha, sourceMerge)
  assert.equal(pr.head.sha, prHead)
  assert.equal(pr.base.sha, prBase)
  assert.equal(pr.changed_files, 5)
  assert.equal(pr.base.ref, 'main')
  assert.equal(pr.head.ref, prBranch)
  assert.equal(pr.head.repo?.full_name, repository)
  assert.equal(pr.user?.login, 'jasonmino-ops')
  for (const id of runPaths.keys()) verifyCloud(await request(root + '/actions/runs/' + id, token))
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'es-ico-01-field-fix-trusted-main')
  const recordFile = resolve(process.env.RUNNER_TEMP, 'es-ico-01-field-fix-selective-record.json')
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
  const description = 'ES-ICO-01 FIELD-FIX ' + manifestSha256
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
  const [releaseRule, controlRule, activeRelease, activeControl, projected, projectedFirst] = await Promise.all([
    get('/rulesets/26426184'), get('/rulesets/27201182'),
    get('/rules/branches/release'), get('/rules/branches/codex%2Frelease-validator-control'),
    get('/commits/' + candidate), get('/commits/' + releaseCommits[0]),
  ])
  verifyRules(releaseRule, controlRule, activeRelease, activeControl)
  assert.equal(projected.sha, candidate)
  assert.equal(projected.commit?.tree?.sha, candidateTree)
  assert.deepEqual(projected.parents?.map(parent => parent.sha), [releaseCommits[0]])
  assert.equal(projectedFirst.sha, releaseCommits[0])
  assert.deepEqual(projectedFirst.parents?.map(parent => parent.sha), [production])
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
