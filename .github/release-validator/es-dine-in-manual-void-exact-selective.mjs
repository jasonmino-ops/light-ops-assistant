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
const task = 'ES-DINE-IN-MANUAL-VOID-RESOLUTION-01'
const stagingRef = 'refs/heads/candidate/es-dine-in-manual-void-resolution-production'
const controlRef = 'refs/heads/codex/release-validator-control'
const prBranch = 'codex/dine-in-manual-void-resolution'
const runtimePaths = ["app/api/dine-in/sessions/[id]/void-notice-resolution/route.ts", "app/api/dine-in/sessions/route.ts", "app/api/ops/cleanup/stats/route.ts", "app/desktop/dine-in/components/DiningMealBill.tsx", "app/desktop/dine-in/components/DiningTableOverview.tsx", "app/desktop/dine-in/page.tsx", "lib/dine-in/commands.ts", "lib/dine-in/i18n.ts", "lib/dine-in/types.ts"]
const mergedPaths = ["app/api/dine-in/sessions/[id]/void-notice-resolution/route.ts", "app/api/dine-in/sessions/route.ts", "app/api/ops/cleanup/stats/route.ts", "app/desktop/dine-in/components/DiningMealBill.tsx", "app/desktop/dine-in/components/DiningTableOverview.tsx", "app/desktop/dine-in/page.tsx", "lib/dine-in/commands.ts", "lib/dine-in/i18n.ts", "lib/dine-in/types.ts", "tests/dine-in-m1-contract.test.ts", "tests/dine-in-m1-db.test.ts", "tests/dine-in-manual-void-ui.spec.ts"]
const approvedHashes = {
  "app/api/dine-in/sessions/[id]/void-notice-resolution/route.ts": "ddab0714d913f808fa5ce9253fef28e61c26028c6096875f58241f0554def86b",
  "app/api/dine-in/sessions/route.ts": "2d508385e0d2d5e99165cdfcc3f0600ae31cdc5c0fdfc35c8216c2b080784270",
  "app/api/ops/cleanup/stats/route.ts": "6c5831607f96a48964940cd946cea729819986953ccc0ec06c8409c6aa659149",
  "app/desktop/dine-in/components/DiningMealBill.tsx": "fdcba5f1af17f751fece6c4c17a23e9e413d6d4b535b2867d29fac33022bdf33",
  "app/desktop/dine-in/components/DiningTableOverview.tsx": "035f8c3498ebe668d09fd08eed01ed3d3a0ad6b614f296a3cb9e7bdf314de974",
  "app/desktop/dine-in/page.tsx": "f8a2863f77b5bca6eac25efd9a21d3a81594c581faa0125948bd12dd04b20717",
  "lib/dine-in/commands.ts": "22a3619357740d349cf0bcae449169c7a0ee1a1b31e918a13179e31f8c21afe8",
  "lib/dine-in/i18n.ts": "39cb48004ffb6a11fd8d67d24aadc6d45afd8e1c8395290dea6d93beee8996c9",
  "lib/dine-in/types.ts": "9a91888da9029dc11ff38b0169c1dabad7ce8a5744c8d71b7d0809f484c8ca68"
}
const manifest = '.github/release-validator/es-dine-in-manual-void-exact-selective.json'
const controlPaths = [
  manifest,
  '.github/release-validator/es-dine-in-manual-void-exact-selective.mjs',
  '.github/release-validator/es-dine-in-manual-void-exact-selective.test.mjs',
  '.github/workflows/es-dine-in-manual-void-exact-selective-release.yml',
].sort()
export const binding = Object.freeze({
  "production": "267b216fd4f1f14179877e8a4517cc1e2a3c8ecd",
  "candidate": "33dce8a22ff3103a16890e09948c52cca2d02778",
  "candidateTree": "ba0c97cb7759b2b6aecd2059f84b2caa57a5c5cc",
  "source": "b70cd8d8f24dce820c8ff1f938097623ae4cbf6a",
  "main": "9faae5e064459ddff00655f8d39c1d3a7acedc9c",
  "mainBase": "ba77feaa12f63bf689ba728c8549cff9f51c420a",
  "mainTree": "37e27f889e0d7b1e49b1c7bb6ab875995bce47ed",
  "controlBase": "c9e5f8f5aabb40a6f40054577b203d2b8c0a8302",
  "prHead": "af5b47a32790f16a065b2ecf047e2f60f98069b1",
  "manifestSha256": "caa19d4e3a5b6c9ea9c7266ef7c7158b5fde1333ed30e8adf5c6655857c9d9fc"
})
const { production, candidate, candidateTree, source, main, mainBase, mainTree, controlBase,
  prHead, manifestSha256 } = binding
const runs = new Map([
  [48607226603, '.github/workflows/scope-guard.yml'],
  [48607226599, '.github/workflows/cloud-ci.yml'],
])
const gitEnv = {
  PATH: process.env.PATH, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
}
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
  const { releaseRecord: record, approvedPathSha256, controllerAuthorization } = data
  assert.deepEqual([record.releaseId, record.taskIds, record.baseProductionSha,
    record.sourceMainSha, record.releaseSha, record.includedSourceCommits],
  [task, [task], production, main, candidate, [source]])
  const approval = record.founderAuthorization
  assert.deepEqual([approval.status, approval.approvedBy, approval.includedSourceCommits],
    ['APPROVED', 'Founder', [source]])
  assert.equal(approval.authorizationReceiptSha256, data.evidenceSha256['Founder发布授权.txt'])
  assert.equal(controllerAuthorization.candidate, candidate)
  assert.equal(data.previousDeployment, 'dpl_BJzRJALRnJS3uTAfd2o9raCz7uqo')
  assert.deepEqual(approvedPathSha256, approvedHashes)
  assert.deepEqual([record.deploymentId, record.productionSha], ['PENDING', 'PENDING'])
  return record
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
  assert.deepEqual(parents(main), [mainBase, prHead])
  assert.deepEqual(parents(source), [mainBase])
  assert.equal(tree(main), mainTree)
  assert.deepEqual(parents(prHead), [source])
  assert.equal(tree(prHead), mainTree)
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(mainBase, main), mergedPaths)
  assert.deepEqual(paths(mainBase, source), runtimePaths)
  assert.deepEqual(paths(production, candidate), runtimePaths)
  for (const file of runtimePaths) {
    for (const ref of [source, main, candidate]) {
      assert.equal(sha256(gitBytes('show', ref + ':' + file)), approvedHashes[file])
    }
    assert.equal(git('ls-tree', production, '--', file), git('ls-tree', mainBase, '--', file))
  }
  const trailers = git('show', '-s', '--format=%B', candidate).split('\n')
    .filter(line => line.startsWith('(cherry picked from commit '))
  assert.deepEqual(trailers, ['(cherry picked from commit ' + source + ')'])
  return readManifest(gitBytes('show', control + ':' + manifest))
}

async function requireProtectedPr(token) {
  const get = pathname => request(root + pathname, token)
  const [pr, ...completed] = await Promise.all([
    get('/pulls/166'),
    ...Array.from(runs.keys(), id => get('/actions/runs/' + id)),
  ])
  assert.deepEqual([pr.merged, pr.merge_commit_sha, pr.merged_by?.id, pr.changed_files],
    [true, main, ownerId, mergedPaths.length])
  assert.deepEqual([pr.base.sha, pr.base.ref, pr.head.sha, pr.head.ref, pr.head.repo?.full_name],
    [mainBase, 'main', prHead, prBranch, repository])
  for (const run of completed) {
    assert.equal(run.path, runs.get(run.id))
    assert.deepEqual([run.repository?.full_name, run.head_sha, run.head_branch, run.event, run.status, run.conclusion],
      [repository, prHead, prBranch, 'pull_request', 'completed', 'success'])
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
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'manual-void-trusted-main')
  const recordFile = resolve(process.env.RUNNER_TEMP, 'manual-void-release-record.json')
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
