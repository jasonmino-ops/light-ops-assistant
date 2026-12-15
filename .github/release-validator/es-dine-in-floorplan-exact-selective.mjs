import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRules, verifyRunner } from './fnb-exact-selective.mjs'

const repository = 'jasonmino-ops/light-ops-assistant'
const origin = 'https://github.com/' + repository + '.git'
const root = '/repos/' + repository
const context = 'eshop/selective-release-validator'
const ownerId = 268623006
const appId = 5590705, installationId = 178077967, creatorId = 351820557
const task = 'ES-DINE-IN-FLOORPLAN-01'
const stagingRef = 'refs/heads/claude/es-dine-in-floorplan-01-release-candidate'
const controlRef = 'refs/heads/codex/release-validator-control'
const manifest = '.github/release-validator/es-dine-in-floorplan-exact-selective.json'
const scopeFile = 'docs/change-gates/exceptions/' + task + '.json'
const controlPaths = [manifest, manifest.replace('.json', '.mjs'), manifest.replace('.json', '.test.mjs'),
  '.github/workflows/es-dine-in-floorplan-exact-selective-release.yml'].sort()
export const binding = Object.freeze({
  production: '9c52216f50a8a9b40ef2ce019b1f8c6a4adf3a9f',
  candidate: '71efaea82ab6a2278afb06cf90785f026d7ffba5',
  candidateTree: '1b58ee25bea29a2d0b40098d4dbbdac506cfda99',
  main: 'ce82913d35ad5894993b206c97b019bf881c9170',
  sourceMain: 'ed91af1df2d22a75029b2902ae03f9df1f07c4b1',
  controlBase: '0dedd5fa25e1d7b62efbfe20ad7bbba349a5e943',
  manifestSha256: 'dd58a5a6252d7379b620ff622a33f58a5555be2375cc377f9bcd078e6d80e24d',
  sources: Object.freeze(['7632402531c0eb2fc395787c5e2fcb9363740952']),
})
const { production, candidate, candidateTree, sources, main, sourceMain, controlBase, manifestSha256 } = binding
const checkedPulls = [
  [
    216,
    "d47ae5ef189bdbec426def4861c9b916d6c0dafd",
    "bae0a694542b87b019f712d17aff7614557965f1",
    49372903496,
    49372903705,
    6338091450
  ],
  [
    217,
    "18477519a378a867a11ea6528b1678417a7a875f",
    "499b784ad2e0aaf98516d05796dd409391e06cf3",
    49374268031,
    49374268077,
    6338172409
  ],
  [
    218,
    "15b9d50160f7dc14a727f02d701cd13bc6e1183e",
    "6021282c3b2ae907da6c5a394814b0452a6092b5",
    49375431870,
    49375431855,
    6338532765
  ],
  [
    219,
    "01abd271ff86927473ad761eb085489a46c5facd",
    "ed91af1df2d22a75029b2902ae03f9df1f07c4b1",
    49379904838,
    49379905017,
    null
  ],
  [
    220,
    "0cd39bbec213be0cc9c74d7e0068445a46ff3aea",
    "ce82913d35ad5894993b206c97b019bf881c9170",
    49380898769,
    49380898760,
    6357652893
  ]
]
const expectedReleasePaths = [
  "app/api/dine-in/floor-layout/route.ts",
  "app/desktop/dine-in/components/DiningFloorPlan.tsx",
  "app/desktop/dine-in/components/DiningTableOverview.tsx",
  "lib/dine-in/floor-layout-store.ts",
  "lib/dine-in/floor-layout.ts",
  "lib/dine-in/floor-plan-i18n.ts",
  "prisma/migrations/20261214120000_es_dine_in_floorplan_01/migration.sql",
  "prisma/schema.prisma"
]
const receiptPath = 'docs/releases/' + task + '.json'
const admissionPath = 'docs/change-gates/' + task + '-FINAL-ADMISSION.json'
const migration = '20261214120000_es_dine_in_floorplan_01'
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
    record.releaseSha, record.includedSourceCommits], [task, [task], production, sourceMain, candidate, sources])
  const auth = record.founderAuthorization
  assert.deepEqual([auth.status, auth.approvedBy, auth.includedSourceCommits, auth.authorizedCandidateSha,
    auth.authorizedCandidateTree, auth.authorizedProductionSha, auth.rollbackSha],
    ['APPROVED', 'Founder', sources, candidate, candidateTree, production, production])
  assert.match(auth.authorizationReceiptSha256, /^[a-f0-9]{64}$/)
  assert.deepEqual([record.deploymentId, record.productionSha, record.reviewedProjectionTree],
    ['PENDING', 'PENDING', candidateTree])
  assert.deepEqual([data.trustedMain, data.requiredAppId, data.requiredStatusContext, data.stagingRef],
    [main, appId, context, stagingRef])
  assert.deepEqual(data.rollback, { webSha: production, deployment: 'dpl_49f8GNG8Qw4oqsEANa8FfEVS7SPa' })
  assert.equal(auth.authorizedMigration, migration)
  assert.equal(auth.authorizationReceiptSha256, data.evidenceSha256['founder.txt'])
  assert.equal(data.controlBase, controlBase)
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

export function verifyCandidate(data) {
  assert.equal(tree(main), data.trustedMainTree)
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(parents(candidate), [production])
  for (const source of sources) git('merge-base', '--is-ancestor', source, sourceMain)
  git('merge-base', '--is-ancestor', sourceMain, main)
  assert.deepEqual(paths(sourceMain, main), [receiptPath, admissionPath, 'scripts/lib/release-provenance.mjs'].sort())
  assert.deepEqual(parents(sourceMain)[1], checkedPulls[3][1])
  assert.deepEqual(parents(checkedPulls[3][1]), [checkedPulls[2][2], sources[0], candidate])
  assert.equal(tree(checkedPulls[2][2]), tree(sourceMain))
  const scopeBytes = gitBytes('show', main + ':' + scopeFile)
  const scope = JSON.parse(scopeBytes)
  assert.equal(sha256(scopeBytes), data.scopeRetirement.sha256)
  assert.deepEqual([scope.status, scope.featureMergeCommitSha], ['CLOSED', checkedPulls[1][2]])
  assert.equal(Object.keys(scope.authorizedPathSha256).length, 16)
  for (const [path, hash] of Object.entries(scope.authorizedPathSha256))
    assert.equal(sha256(gitBytes('show', main + ':' + path)), hash)
  const receipt = gitBytes('show', main + ':' + receiptPath)
  const registry = gitBytes('show', main + ':' + admissionPath)
  assert.equal(sha256(receipt), data.trustedRecordSha256)
  assert.equal(sha256(registry), data.admissionSha256)
  const admission = JSON.parse(registry)
  assert.deepEqual(admission.pendingMigrations, [migration])
  assert.deepEqual(admission.release.productFiles, data.approvedPathSha256)
  assert.deepEqual(paths(production, candidate), expectedReleasePaths)
  assert.deepEqual(Object.keys(data.approvedPathSha256).sort(), expectedReleasePaths)
  for (const path of expectedReleasePaths) {
    for (const ref of [candidate, ...sources])
      assert.equal(sha256(gitBytes('show', ref + ':' + path)), data.approvedPathSha256[path])
    if (path !== 'prisma/schema.prisma') {
      assert.equal(scope.authorizedPathSha256[path], data.approvedPathSha256[path])
    } else {
      // Main already had unrelated columns. Compare the exact additive patch on both baselines.
      const delta = (a, b) => git('diff', '--unified=0', a, b, '--', path).split('\n')
        .filter(line => /^[+-]/.test(line))
      assert.deepEqual(delta(production, candidate), delta(checkedPulls[0][2], checkedPulls[1][2]))
      assert.equal(sha256(gitBytes('show', production + ':' + path)), admission.release.schema[path].old)
    }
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
  for (const [number, head, merge, scopeRun, cloudRun, approvalId] of checkedPulls) {
    const get = pathname => request(root + pathname, token)
    const [pr, scope, cloud] = await Promise.all([get('/pulls/' + number), get('/actions/runs/' + scopeRun),
      get('/actions/runs/' + cloudRun)])
    assert.deepEqual([pr.merged, pr.merge_commit_sha, pr.head.sha, pr.base.ref, pr.head.repo?.full_name],
      [true, merge, head, 'main', repository])
    git('merge-base', '--is-ancestor', merge, main)
    assert.equal(pr.user?.login, 'eshop-engineer')
    assert.equal(pr.merged_by?.login, 'eshop-engineer')
    if (approvalId !== null) {
      const reviews = await get('/pulls/' + number + '/reviews?per_page=100')
      assert(Array.isArray(reviews) && reviews.length < 100, 'incomplete independent review history')
      const exactApproval = reviews.filter(review => review.user?.id === ownerId &&
        ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)).at(-1)
      assert.deepEqual([exactApproval?.id, exactApproval?.state, exactApproval?.commit_id], [approvalId, 'APPROVED', head])
    }
    for (const [run, path] of [[scope, '.github/workflows/scope-guard.yml'], [cloud, '.github/workflows/cloud-ci.yml']]) {
      assert.deepEqual([run.path, run.repository?.full_name, run.head_sha, run.event, run.status, run.conclusion],
        [path, repository, head, 'pull_request', 'completed', 'success'])
    }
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
    const current = await fetch('https://' + host + '/api/version', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    assert(current.ok, 'production readback failed')
    const { webSha, environment } = await current.json()
    assert.deepEqual([webSha, environment], [production, 'production'])
  }
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'dine-in-floorplan-trusted-main')
  if (prepare) git('worktree', 'add', '--detach', trusted, main)
  assert.equal(record.releaseSha, candidate)
  assert.equal(git('-C', trusted, 'rev-parse', 'HEAD'), main)
  assert.equal(git('-C', trusted, 'status', '--porcelain=v1', '--untracked-files=all'), '')
  const result = execFileSync('/bin/bash', ['scripts/check-selective-release.sh',
    '--record', receiptPath, '--production', production, '--trusted-ref', 'origin/main',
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
