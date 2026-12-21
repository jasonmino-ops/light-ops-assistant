import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRules, verifyRunner } from './fnb-exact-selective.mjs'

// ES-RELEASE-MANAGEMENT-01 P2 cloud: exact selective release of one Production-bound source commit
// (Desktop version reporting + ops device center + nullable DesktopDevice version columns, migration already applied).
const repository = 'jasonmino-ops/light-ops-assistant'
const origin = 'https://github.com/' + repository + '.git'
const root = '/repos/' + repository
const context = 'eshop/selective-release-validator'
const ownerId = 268623006, ownerLogin = 'jasonmino-ops'
const appId = 5590705, installationId = 178077967, creatorId = 351820557
const task = 'ES-RELEASE-MANAGEMENT-01-P2-CLOUD'
const controlRef = 'refs/heads/codex/release-validator-control'
const stagingRef = 'refs/heads/claude/es-release-management-01-p2-cloud-release-candidate'
const manifest = '.github/release-validator/es-rm-01-p2-cloud-exact-selective.json'
const receiptFile = '.github/release-validator/es-rm-01-p2-cloud-founder-release-authorization.txt'
const controlPaths = [manifest, manifest.replace('.json', '.mjs'), manifest.replace('.json', '.test.mjs'), receiptFile,
  '.github/workflows/es-rm-01-p2-cloud-exact-selective-release.yml'].sort()
const productPaths = [
  'app/api/ops/desktop-devices/route.ts',
  'app/ops/device-center/page.tsx',
  'app/ops/page.tsx',
  'lib/desktop-activation/auth.ts',
  'lib/ops-desktop-devices.ts',
  'lib/release/current-release.json',
  'prisma/migrations/20261205120000_es_release_management_01_p2_desktop_device_version/migration.sql',
  'prisma/schema.prisma',
].sort()
const addedPaths = [
  'app/api/ops/desktop-devices/route.ts',
  'app/ops/device-center/page.tsx',
  'lib/ops-desktop-devices.ts',
  'prisma/migrations/20261205120000_es_release_management_01_p2_desktop_device_version/migration.sql',
]
const migration = '20261205120000_es_release_management_01_p2_desktop_device_version'
export const binding = Object.freeze({
  production: 'd43e83f5178950b93f7f138bfe73225379bdb0f6',
  baseParent: 'dbd1b8d309a0595899e7087ac31e8ad96f308650',
  base: '57cca5b23c7aa081264b142736a844053eab14c4',
  source: '4edf288ff201762a0fde12bc8d7a92ad85336319',
  candidate: '8cedd77cd29b4ecffba6faaf0d549e15e13da4bd',
  candidateTree: '7fc3f7476bcf72dd350eff5e0758da0a62fcd212',
  connectFirstParent: '1c36a2543244083050ebc88f06bec56dff66d5c6',
  connect: '021cc0c93cf3ffe0fafd55c9d9e65930371b86e3',
  main: '3efc6f17a60d611f5ce8aa4234f81b9c10a74520',
  mainTree: 'fa36a874b02e4352a571b89a5366bb833cde4bf3',
  controlBase: '2da2413c18b378e3dc8aba31b86fa29dbd79c82a',
  manifestSha256: '64bfccdd3795b68f657a0773bdf346a9b3f2943d4e74a1877b4d01b5690c7bea',
  receiptSha256: '7ec02a024ef78daf5615a0189538961986c33208b41fe1e9924ef489ba396244',
})
const { production, baseParent, base, source, candidate, candidateTree, connectFirstParent, connect, main, mainTree,
  controlBase, manifestSha256, receiptSha256 } = binding
export const checkedPulls = Object.freeze([
  Object.freeze({ number: 231, head: '4c9d4b7bb1566e03221f8b858e4005c3c23243fa', merge: '28252dafae074c02ccb78317e871dac1b74e6947',
    branch: 'claude/es-release-management-01-p2-cloud-selective', scopeGuardRun: 50851669201, cloudRun: 50851669091 }),
  Object.freeze({ number: 233, head: '219d1d293a890bd83f733bd5b4cb535012847a63', merge: '3efc6f17a60d611f5ce8aa4234f81b9c10a74520',
    branch: 'claude/es-release-management-01-p2-cloud-migration-evidence', scopeGuardRun: 50856871581, cloudRun: 50856871672 }),
])
const runIndex = new Map(checkedPulls.flatMap(pull => [
  [pull.scopeGuardRun, { path: '.github/workflows/scope-guard.yml', head: pull.head, branch: pull.branch }],
  [pull.cloudRun, { path: '.github/workflows/cloud-ci.yml', head: pull.head, branch: pull.branch }],
]))
const recordPath = 'docs/releases/' + task + '.json'
const admissionPath = 'docs/change-gates/' + task + '-FINAL-ADMISSION.json'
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

export function readManifest(bytes) {
  assert.equal(sha256(bytes), manifestSha256)
  const data = JSON.parse(bytes)
  const record = data.releaseRecord
  assert.deepEqual([record.releaseId, record.taskIds, record.baseProductionSha, record.sourceMainSha, record.releaseSha,
    record.includedSourceCommits], [task, [task], production, connect, candidate, [source]])
  const auth = record.founderAuthorization
  assert.deepEqual([auth.status, auth.approvedBy, auth.includedSourceCommits, auth.authorizedCandidateSha,
    auth.authorizedCandidateTree, auth.authorizedProductionSha, auth.rollbackSha, auth.authorizedMigration],
  ['APPROVED', 'Founder', [source], candidate, candidateTree, production, production, migration])
  assert.equal(auth.authorizationReceiptSha256, receiptSha256)
  assert.match(auth.migrationAppliedAt, /^2026-12-21T17:18:11Z$/)
  assert.deepEqual([record.deploymentId, record.productionSha, record.reviewedProjectionTree, record.migrationAuthorized,
    record.migrationApplied, record.releaseExecutionAuthorized, record.releaseStatusPublished],
  ['PENDING', 'PENDING', candidateTree, true, true, true, false])
  assert.deepEqual([data.trustedMain, data.trustedMainTree, data.requiredAppId, data.requiredStatusContext, data.stagingRef,
    data.controlBase, data.productionBoundBase, data.productionBoundBaseParent, data.connectMerge, data.connectMergeFirstParent],
  [main, mainTree, appId, context, stagingRef, controlBase, base, baseParent, connect, connectFirstParent])
  assert.deepEqual(data.rollback, { webSha: production, deployment: 'dpl_2CwZA5J5gmgoMWCT3ea2952k52UJ',
    database: 'keep the four nullable DesktopDevice columns' })
  assert.deepEqual([data.liveVercelBaseline.id, data.liveVercelBaseline.sha, data.liveVercelBaseline.target,
    data.liveVercelBaseline.readyState, data.liveVercelBaseline.ref, data.liveVercelBaseline.hostname],
  ['dpl_2CwZA5J5gmgoMWCT3ea2952k52UJ', production, 'production', 'READY', 'release', 'elifekh.com'])
  assert.deepEqual(data.checkedPulls, checkedPulls.map(pull => ({ ...pull })))
  assert.deepEqual(Object.keys(data.approvedPathSha256).sort(), productPaths)
  assert(Object.values(data.approvedPathSha256).every(digest => hex64.test(digest)))
  for (const digest of [data.productionSchemaSha256, data.trustedRecordSha256, data.admissionSha256,
    ...Object.values(data.evidenceSha256)]) assert.match(digest, hex64)
  assert.equal(Object.keys(data.evidenceSha256).length, 10)
  assert.equal(data.releaseReceiptFile, receiptFile)
  return data
}

export function verifyRefs(refs, control) {
  assert.match(control, /^[0-9a-f]{40}$/)
  assert.deepEqual(refs, { main, release: production, staging: candidate, control })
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
  // Candidate: one parent (Production), exact reviewed tree, exactly the eight product paths changed.
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(production, candidate), productPaths)
  // Source lineage: Production-bound base on top of main history, exact source on top of the base.
  assert.deepEqual(parents(base), [baseParent])
  assert.deepEqual(parents(source), [base])
  assert.deepEqual(paths(baseParent, base), productPaths)
  assert.deepEqual(paths(base, source), productPaths)
  assert.equal(patchId(production, candidate), patchId(base, source))
  // Connect merge: three parents, tree identical to its first parent, ancestor of trusted main.
  assert.deepEqual(parents(connect), [connectFirstParent, source, candidate])
  assert.equal(tree(connect), tree(connectFirstParent))
  git('merge-base', '--is-ancestor', connect, main)
  git('merge-base', '--is-ancestor', connectFirstParent, main)
  for (const pull of checkedPulls) git('merge-base', '--is-ancestor', pull.merge, main)
  assert.equal(checkedPulls.at(-1).merge, main)
  // Exact bytes on the candidate, the source and trusted main; Production pre-images.
  for (const path of productPaths) {
    const digest = data.approvedPathSha256[path]
    for (const ref of [candidate, source, main]) assert.equal(sha256(gitBytes('show', ref + ':' + path)), digest, path)
    if (addedPaths.includes(path)) {
      for (const ref of [production, base]) assert.throws(() => gitBytes('cat-file', '-e', ref + ':' + path), path + ' must be new')
    } else {
      assert.equal(sha256(gitBytes('show', production + ':' + path)), sha256(gitBytes('show', base + ':' + path)), path)
    }
  }
  assert.equal(sha256(gitBytes('show', production + ':prisma/schema.prisma')), data.productionSchemaSha256)
  // Trusted-main governance records and evidence are the reviewed bytes.
  const recordBytes = gitBytes('show', main + ':' + recordPath)
  const admissionBytes = gitBytes('show', main + ':' + admissionPath)
  assert.equal(sha256(recordBytes), data.trustedRecordSha256)
  assert.equal(sha256(admissionBytes), data.admissionSha256)
  const record = JSON.parse(recordBytes)
  const admission = JSON.parse(admissionBytes)
  assert.deepEqual([record.releaseId, record.baseProductionSha, record.sourceMainSha, record.includedSourceCommits, record.releaseSha,
    record.migrationAuthorized, record.productionMigration?.migration, record.productionMigration?.appliedAt],
  [task, production, connect, [source], candidate, true, migration, '2026-12-21T17:18:11Z'])
  assert.deepEqual([admission.taskId, admission.release.base, admission.release.source, admission.release.commit, admission.release.tree,
    admission.pendingMigrations, admission.productionMigrationAuthorized],
  [task, production, source, candidate, candidateTree, [migration], true])
  assert.deepEqual(admission.release.productFiles, data.approvedPathSha256)
  assert.equal(admission.release.schema['prisma/schema.prisma'].old, data.productionSchemaSha256)
  for (const [name, digest] of Object.entries(data.evidenceSha256)) {
    assert.equal(sha256(gitBytes('show', main + ':' + evidenceDir + name)), digest, name)
  }
  assert.deepEqual(JSON.parse(git('show', candidate + ':vercel.json')).git.deploymentEnabled, { '**': false, main: false, release: true })
  const live = JSON.parse(git('show', candidate + ':lib/release/current-release.json'))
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
  const names = { main: 'refs/heads/main', release: 'refs/heads/release', staging: stagingRef, control: controlRef }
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
  const trusted = resolve(process.env.RUNNER_TEMP, 'es-rm-01-p2-cloud-trusted-main')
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
  const description = 'ES-RM-01 P2-CLOUD ' + manifestSha256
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
