import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRules, verifyRunner } from './fnb-exact-selective.mjs'

// ES-A4-CLOUD-RELEASE-01: exact selective release of one Production-parented source commit (cashier operator
// auto-select #238, keep newer POS session #239, Desktop heartbeat write throttle #242, dormant same-terminal
// customer display #245; 13 product files + lib/release/current-release.json) cherry-picked (-x) onto the exact
// Production base. Same binding pattern as es-rm-01-p2-cloud-exact-selective: a three-parent connect merge with
// the trusted-main tree carries the source and the projection into main through one owner PR (#254) that also
// adds the release record and evidence. No migration. The Founder authorization was re-issued on 2026-12-26
// after Production advanced past the first baseline; the receipt file is that re-issued text.
const repository = 'jasonmino-ops/light-ops-assistant'
const origin = 'https://github.com/' + repository + '.git'
const root = '/repos/' + repository
const context = 'eshop/selective-release-validator'
const ownerId = 268623006, ownerLogin = 'jasonmino-ops'
const appId = 5590705, installationId = 178077967, creatorId = 351820557
const task = 'ES-A4-CLOUD-RELEASE-01'
const authorizationId = 'FA-ES-A4-CLOUD-RELEASE-01-20261226'
const controlRef = 'refs/heads/codex/release-validator-control'
const stagingRef = 'refs/heads/claude/es-a4-cloud-release-candidate-2'
const sourceRef = 'refs/heads/claude/es-a4-cloud-release-source-2'
const manifest = '.github/release-validator/es-a4-cloud-release-exact-selective.json'
const receiptFile = '.github/release-validator/es-a4-cloud-release-founder-authorization.txt'
const controlPaths = [manifest, manifest.replace('.json', '.mjs'), manifest.replace('.json', '.test.mjs'), receiptFile,
  '.github/workflows/es-a4-cloud-release-exact-selective-release.yml'].sort()
const manifestPath = 'lib/release/current-release.json'
const productPaths = [
  'app/api/desktop/display-config/route.ts',
  'app/api/operator-boundary/route.ts',
  'app/api/pos/session/current/route.ts',
  'app/cashier/page.tsx',
  'app/components/CloudDeferredSalesPanel.tsx',
  'app/desktop/display/page.tsx',
  'app/desktop/pos/operator-autoselect.ts',
  'app/desktop/pos/page.tsx',
  'lib/customer-display-products.ts',
  'lib/customer-display-realtime-channel.ts',
  'lib/desktop-activation/auth.ts',
  'lib/merchant-config.ts',
  manifestPath,
  'lib/v3-print-job-adapter.ts',
].sort()
// Paths that main must hold at the approved bytes. The release manifest is the one path whose main bytes differ
// on purpose: main still carries the ES-DINE-IN-TABLE-TRANSFER-01 manifest until the A4 backfill PR syncs it.
const mainBoundPaths = productPaths.filter(path => path !== manifestPath)
export const binding = Object.freeze({
  production: '00089637ecc2349ed250d6f7b19fa792e3fdd1ba',
  source: '64b7d93286a3f9ecad590ead6947d81a5a1b2052',
  candidate: 'f8002badfb03699a5719b22d9c03a609cf406f18',
  candidateTree: '70ead8e8cb4982c40d127e9d4e21561027b2de0b',
  connectFirstParent: '3b1ac44b9124ea1a89e0f5765263a0759c48ada4',
  connect: '5427c3bc2c19c3728a4d6fee604910ca84d9927e',
  main: '3ee2644f27798cfefa94de5e995c9c384634fd85',
  mainTree: '8ec8393639f609746e550a1737df548d3bd822c3',
  controlBase: '6b60ab6add83011819df51900e3381899cfcae4b',
  manifestSha256: '6f87995622cbe64646cb8407efaf384e86f2580d1dfd7cb78758a52d41ff1763',
  receiptSha256: 'c91effde31a00d861e03de0a537d58a6b7f10bd53f7355979d0574946c6dd5b7',
  fingerprint: '83f6e78aaa64afaa03f52a5796f29ad8d4f8430d0ca504459979f6830dd4dc91',
  liveDeployment: 'dpl_UNPb1topeQzcjVqZMRfxCR3Pb3Ed',
})
const { production, source, candidate, candidateTree, connectFirstParent, connect, main, mainTree, controlBase,
  manifestSha256, receiptSha256, fingerprint, liveDeployment } = binding
// The one protected PR on main: #254, opened and merged by the owner (CODEOWNER route for docs/releases/),
// merge commit, carrying the connect merge, the release record and the evidence folder. Live main must equal it.
export const checkedPulls = Object.freeze([
  Object.freeze({ number: 254, head: '5404fc80e9138063cdbb6621f5c27aabf92e0b60', merge: '3ee2644f27798cfefa94de5e995c9c384634fd85',
    branch: 'claude/es-a4-cloud-release-connect', scopeGuardRun: 51934041026, cloudRun: 51934041024 }),
])
const runIndex = new Map(checkedPulls.flatMap(pull => [
  [pull.scopeGuardRun, { path: '.github/workflows/scope-guard.yml', head: pull.head, branch: pull.branch }],
  [pull.cloudRun, { path: '.github/workflows/cloud-ci.yml', head: pull.head, branch: pull.branch }],
]))
const recordPath = 'docs/releases/' + task + '.json'
const evidenceDir = 'docs/releases/evidence/' + task + '/'
const gitEnv = { PATH: process.env.PATH, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
const gitBytes = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args],
  { env: gitEnv, timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
const git = (...args) => gitBytes(...args).toString().trim()
const parents = ref => git('show', '-s', '--format=%P', ref).split(' ')
const tree = ref => git('rev-parse', ref + '^{tree}')
const paths = (a, b) => gitBytes('diff', '--no-renames', '--name-only', '-z', a, b).toString().split('\0').filter(Boolean).sort()
const patchId = (a, b) => execFileSync('git', ['patch-id', '--stable'],
  { env: gitEnv, input: gitBytes('diff', '--no-renames', a, b), timeout: 60_000 }).toString().split(' ')[0]
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const hex64 = /^[a-f0-9]{64}$/
const preImage = (ref, file) => git('ls-tree', ref, '--', file) === '' ? 'ABSENT' : sha256(gitBytes('show', ref + ':' + file))

export function readManifest(bytes) {
  assert.equal(sha256(bytes), manifestSha256)
  const data = JSON.parse(bytes)
  const record = data.releaseRecord
  assert.deepEqual([record.releaseId, record.releaseMode, record.baseProductionSha, record.sourceMainSha, record.releaseSha,
    record.releaseTree, record.releaseFingerprint, record.includedSourceCommits, record.sourcePullRequests],
  [task, 'SELECTIVE', production, connect, candidate, candidateTree, fingerprint, [source], [238, 239, 242, 245]])
  assert(record.taskIds.includes(task))
  const auth = record.founderAuthorization
  assert.deepEqual([auth.authorizationId, auth.status, auth.approvedBy, auth.includedSourceCommits, auth.authorizedCandidateSha,
    auth.authorizedCandidateTree, auth.authorizedProductionSha, auth.authorizedTrustedMain, auth.textSha256, auth.textFile],
  [authorizationId, 'APPROVED', 'Founder', [source], candidate, candidateTree, production, connectFirstParent, receiptSha256,
    evidenceDir + 'founder-authorization.txt'])
  assert.match(auth.approvedAt, /^2026-12-26T10:19:24Z$/)
  assert.equal(auth.supersedes?.authorizationId, 'FA-ES-A4-CLOUD-RELEASE-01-20261225')
  assert.deepEqual([record.deploymentId, record.productionSha, record.migrationCount, record.migrationAuthorized,
    record.releaseExecutionAuthorized, record.terminalMutationAuthorized, record.riskLevel, record.status],
  ['PENDING', 'PENDING', 0, false, true, false, 'L3', 'PENDING'])
  assert.deepEqual([record.rollback.sha, record.rollback.deploymentId], [production, liveDeployment])
  assert.deepEqual([data.trustedMain, data.trustedMainTree, data.requiredAppId, data.requiredStatusContext, data.stagingRef, data.sourceRef,
    data.controlBase, data.connectMerge, data.connectMergeFirstParent, data.source, data.candidate, data.candidateTree, data.releaseFingerprint],
  [main, mainTree, appId, context, stagingRef, sourceRef, controlBase, connect, connectFirstParent, source, candidate, candidateTree, fingerprint])
  assert.deepEqual(data.rollback, { webSha: production, deployment: liveDeployment, database: 'none: no migration in this release' })
  const live = data.liveVercelBaseline
  assert.deepEqual([live.id, live.sha, live.target, live.readyState, live.ref, live.hostname, live.liveVersionEndpoint?.webSha,
    live.liveVersionEndpoint?.environment],
  [liveDeployment, production, 'production', 'READY', 'release', 'elifekh.com', production, 'production'])
  assert.match(live.observedAt, /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z$/)
  assert.deepEqual(data.checkedPulls, checkedPulls.map(pull => ({ ...pull })))
  assert.deepEqual(Object.keys(data.approvedPathSha256).sort(), productPaths)
  assert.deepEqual(Object.keys(data.productionPreImageSha256).sort(), productPaths)
  assert(Object.values(data.approvedPathSha256).every(digest => hex64.test(digest)))
  assert(Object.values(data.productionPreImageSha256).every(digest => digest === 'ABSENT' || hex64.test(digest)))
  for (const digest of [data.productionSchemaSha256, data.trustedRecordSha256, data.mainCurrentReleaseSha256,
    ...Object.values(data.evidenceSha256)]) assert.match(digest, hex64)
  assert.equal(Object.keys(data.evidenceSha256).length, 16)
  assert.equal(data.evidenceSha256['founder-authorization.txt'], receiptSha256)
  assert.equal(data.releaseReceiptFile, receiptFile)
  return data
}

export function verifyRefs(refs, control) {
  assert.match(control, /^[0-9a-f]{40}$/)
  assert.deepEqual(refs, { main, release: production, staging: candidate, source, control })
}

export function verifyCloud(run) {
  const expected = runIndex.get(run.id)
  assert(expected, 'unknown run')
  assert.deepEqual([run.path, run.repository?.full_name, run.head_sha, run.head_branch, run.event, run.status, run.conclusion],
    [expected.path, repository, expected.head, expected.branch, 'pull_request', 'completed', 'success'])
}

export function verifyPushEvent(event, control) {
  assert.deepEqual([event.ref, event.before, event.after, event.sender?.id, event.repository?.full_name, event.forced],
    [controlRef, controlBase, control, ownerId, repository, false])
}

export function verifyCandidate(data) {
  assert.equal(tree(main), mainTree)
  // Candidate: one parent (Production), exact reviewed tree, exactly the fourteen product paths changed.
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(production, candidate), productPaths)
  // Source: parented directly on Production with the same tree and the same patch; the candidate is its cherry-pick -x.
  assert.deepEqual(parents(source), [production])
  assert.equal(tree(source), candidateTree)
  assert.deepEqual(paths(production, source), productPaths)
  assert.equal(patchId(production, candidate), patchId(production, source))
  const trailers = git('show', '-s', '--format=%B', candidate).split('\n').filter(line => line.startsWith('(cherry picked from commit '))
  assert.deepEqual(trailers, ['(cherry picked from commit ' + source + ')'])
  // Connect merge: three parents, tree identical to its first parent (trusted main at construction), ancestor of live main.
  assert.deepEqual(parents(connect), [connectFirstParent, source, candidate])
  assert.equal(tree(connect), tree(connectFirstParent))
  git('merge-base', '--is-ancestor', connect, main)
  git('merge-base', '--is-ancestor', connectFirstParent, main)
  for (const pull of checkedPulls) git('merge-base', '--is-ancestor', pull.merge, main)
  assert.equal(checkedPulls.at(-1).merge, main)
  // Exact bytes on the candidate and the source for all fourteen paths; on main for the thirteen product files;
  // Production pre-images are the bytes the source was built on.
  for (const path of productPaths) {
    const digest = data.approvedPathSha256[path]
    for (const ref of [candidate, source]) assert.equal(sha256(gitBytes('show', ref + ':' + path)), digest, path)
    if (mainBoundPaths.includes(path)) assert.equal(sha256(gitBytes('show', main + ':' + path)), digest, path)
    assert.equal(preImage(production, path), data.productionPreImageSha256[path], path)
  }
  assert.equal(sha256(gitBytes('show', main + ':' + manifestPath)), data.mainCurrentReleaseSha256)
  assert.equal(JSON.parse(git('show', main + ':' + manifestPath)).releaseId, 'ES-DINE-IN-TABLE-TRANSFER-01')
  // No schema or migration change: Production and candidate hold the same prisma schema bytes.
  assert.equal(sha256(gitBytes('show', production + ':prisma/schema.prisma')), data.productionSchemaSha256)
  assert.equal(sha256(gitBytes('show', candidate + ':prisma/schema.prisma')), data.productionSchemaSha256)
  assert.deepEqual(paths(production, candidate).filter(path => path.startsWith('prisma/')), [])
  // Trusted-main release record and evidence are the reviewed bytes; the committed record is the manifest's record.
  const recordBytes = gitBytes('show', main + ':' + recordPath)
  assert.equal(sha256(recordBytes), data.trustedRecordSha256)
  assert.deepEqual(JSON.parse(recordBytes), data.releaseRecord)
  for (const [name, digest] of Object.entries(data.evidenceSha256)) {
    assert.equal(sha256(gitBytes('show', main + ':' + evidenceDir + name)), digest, name)
  }
  assert.equal(sha256(gitBytes('show', main + ':' + evidenceDir + 'founder-authorization.txt')), receiptSha256)
  assert.deepEqual(JSON.parse(git('show', candidate + ':vercel.json')).git.deploymentEnabled, { '**': false, main: false, release: true })
  const live = JSON.parse(git('show', candidate + ':' + manifestPath))
  assert.equal(live.releaseId, task)
  assert.equal(live.components?.desktop?.rc ?? null, null)
}

function verifyCheckout() {
  verifyRunner(process.env)
  const control = process.env.GITHUB_SHA
  verifyPushEvent(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')), control)
  assert.equal(git('rev-parse', 'HEAD'), control)
  assert([origin, origin.slice(0, -4)].includes(git('remote', 'get-url', 'origin')))
  assert.equal(git('status', '--porcelain=v1', '--untracked-files=all'), '')
  const names = { main: 'refs/heads/main', release: 'refs/heads/release', staging: stagingRef, source: sourceRef, control: controlRef }
  const remote = new Map(git('ls-remote', '--heads', origin, ...Object.values(names))
    .split('\n').filter(Boolean).map(line => line.split('\t').reverse()))
  verifyRefs(Object.fromEntries(Object.entries(names).map(([key, ref]) => [key, remote.get(ref)])), control)
  for (const [key, ref] of Object.entries(names)) {
    assert.equal(git('rev-parse', 'refs/remotes/origin/' + ref.slice(11)), remote.get(ref), 'stale runner ref ' + key)
  }
  assert.deepEqual(parents(control), [controlBase])
  assert.deepEqual(paths(controlBase, control), controlPaths)
  assert.equal(sha256(gitBytes('show', control + ':' + receiptFile)), receiptSha256)
  const data = readManifest(gitBytes('show', control + ':' + manifest))
  verifyCandidate(data)
  return data.releaseRecord
}

async function requireProtectedPr(token) {
  for (const pull of checkedPulls) {
    const get = pathname => request(root + pathname, token)
    const [pr, scope, cloud] = await Promise.all([get('/pulls/' + pull.number), get('/actions/runs/' + pull.scopeGuardRun),
      get('/actions/runs/' + pull.cloudRun)])
    assert.deepEqual([pr.merged, pr.merge_commit_sha, pr.head.sha, pr.head.ref, pr.base.ref, pr.head.repo?.full_name,
      pr.user?.login, pr.user?.id, pr.merged_by?.login],
    [true, pull.merge, pull.head, pull.branch, 'main', repository, ownerLogin, ownerId, ownerLogin])
    verifyCloud(scope)
    verifyCloud(cloud)
  }
}

async function verifyRemoteProtection(token) {
  const get = pathname => request(root + pathname, token)
  const [releaseRule, controlRule, activeRelease, activeControl, projected] = await Promise.all([
    get('/rulesets/26426184'), get('/rulesets/27201182'),
    get('/rules/branches/release'), get('/rules/branches/codex%2Frelease-validator-control'),
    get('/commits/' + candidate),
  ])
  verifyRules(releaseRule, controlRule, activeRelease, activeControl)
  assert.deepEqual([projected.sha, projected.commit?.tree?.sha, projected.parents?.map(parent => parent.sha)],
    [candidate, candidateTree, [production]])
  for (const host of ['elifekh.com', 'www.elifekh.com']) {
    const current = await fetch('https://' + host + '/api/version', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) })
    assert(current.ok, 'production readback failed')
    const { webSha, environment, components } = await current.json()
    assert.deepEqual([webSha, environment, components?.desktop?.rc ?? null], [production, 'production', null])
  }
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'es-a4-cloud-release-trusted-main')
  if (prepare) git('worktree', 'add', '--detach', trusted, main)
  assert.equal(record.releaseSha, candidate)
  assert.equal(git('-C', trusted, 'rev-parse', 'HEAD'), main)
  assert.equal(git('-C', trusted, 'status', '--porcelain=v1', '--untracked-files=all'), '')
  const result = execFileSync('/bin/bash', ['scripts/check-selective-release.sh',
    '--record', recordPath, '--production', production, '--trusted-ref', 'origin/main', '--release-ref', candidate],
  { cwd: trusted, env: gitEnv, timeout: 120_000, encoding: 'utf8' })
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
    assert.deepEqual([entry.id, entry.creator?.id, entry.creator?.login, entry.description, entry.target_url, entry.state],
      [sent.id, creatorId, 'e-shop-release-validator[bot]', description, target, 'success'])
    const created = Date.parse(entry.created_at)
    assert(created >= issued && created < Date.parse(expires))
    return sent.id
  }
  throw new Error('Original status absent; reconcile without another POST')
}

async function run(mode) {
  const record = verifyCheckout()
  await requireProtectedPr(process.env.GH_TOKEN)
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
        await requireProtectedPr(process.env.GH_TOKEN)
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
  assert.equal(installation.account?.login, ownerLogin)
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
