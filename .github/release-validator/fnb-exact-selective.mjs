import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const binding = Object.freeze({
  repository: 'jasonmino-ops/light-ops-assistant',
  controlRef: 'refs/heads/codex/release-validator-control',
  controlBase: '70b04fd3b4c3bfe3e64781308f64cff14da9056e',
  stagingRef: 'refs/heads/candidate/es-fnb-exact-selective-release',
  productRef: 'refs/heads/codex/es-fnb-order-print-enhancement-01',
  base: '3ca8ea73610d1e5e00a53fc49832e8fa47447470',
  product: 'b22debddc637ddd6be2da867229803861f416a4f',
  source: 'bdf772c59c6d812f20222cc4db0bf22865a6496a',
  mainTree: 'abce289fd5fa3858cf63a85dd5ade36a2411bb3d',
  release: 'bec5fa46631f876d6dbc13bca4dbe36dcbfa1fa2',
  releaseTree: '16ee0c5feb6c66c81b71af15af654e2d0db66b12',
  record: 'docs/releases/ES-FNB-ORDER-PRINT-ENHANCEMENT-01.json',
  recordHash: '0424761f6a16010e96c8cfa103217726967637c97f62257a78a37daf88e6ae8f',
})
const { repository, controlRef, controlBase, stagingRef, productRef, base, product, source,
  mainTree, release, releaseTree, record, recordHash } = binding
const origin = 'https://github.com/' + repository + '.git'
const controlPaths = [
  '.github/release-validator/fnb-exact-selective.mjs',
  '.github/release-validator/fnb-exact-selective.test.mjs',
  '.github/workflows/fnb-exact-selective-release.yml',
].sort()
const context = 'eshop/selective-release-validator'
const appId = 5590705, installationId = 178077967, creatorId = 351820557
const root = '/repos/' + repository
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const gitEnv = { PATH: process.env.PATH, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
const gitBytes = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args],
  { env: gitEnv, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
const git = (...args) => gitBytes(...args).toString().trim()
const parents = ref => git('show', '-s', '--format=%P', ref).split(' ')
const tree = ref => git('rev-parse', ref + '^{tree}')
const paths = (a, b) => gitBytes('diff', '--no-renames', '--name-only', '-z', a, b).toString().split('\0').filter(Boolean).sort()

export function verifyRunner(env) {
  assert.equal(env.GITHUB_ACTIONS, 'true')
  assert.equal(env.GITHUB_EVENT_NAME, 'push')
  assert.equal(env.GITHUB_RUN_ATTEMPT, '1')
  assert.equal(env.GITHUB_REPOSITORY, repository)
  assert.equal(env.GITHUB_REF, controlRef)
  assert.match(env.GITHUB_SHA ?? '', /^[a-f0-9]{40}$/)
  assert.match(env.GITHUB_RUN_ID ?? '', /^[1-9][0-9]*$/)
}

export function verifyRefs(refs, control) {
  assert.match(refs.main ?? '', /^[a-f0-9]{40}$/)
  assert.deepEqual(refs, { main: refs.main, release: base, staging: release, product, control })
}

export function verifyTrees(actual) {
  assert.deepEqual(actual, { mainTree, releaseTree, releaseParents: [base],
    controlParents: [controlBase], paths: controlPaths, recordHash })
}

function readRefs(control) {
  const names = { main: 'refs/heads/main', release: 'refs/heads/release',
    staging: stagingRef, product: productRef, control: controlRef }
  const remote = new Map(git('ls-remote', '--heads', origin, ...Object.values(names))
    .split('\n').filter(Boolean).map(line => line.split('\t').reverse()))
  const refs = Object.fromEntries(Object.entries(names).map(([key, ref]) => [key, remote.get(ref)]))
  verifyRefs(refs, control)
  for (const [key, ref] of Object.entries(names)) {
    assert.equal(git('rev-parse', 'refs/remotes/origin/' + ref.slice(11)), refs[key], 'stale runner ref')
  }
  return refs
}

function verifyCheckout() {
  verifyRunner(process.env)
  const control = process.env.GITHUB_SHA
  assert.equal(git('rev-parse', 'HEAD'), control)
  assert.equal(git('remote', 'get-url', 'origin'), origin)
  assert.equal(git('status', '--porcelain=v1', '--untracked-files=all'), '')
  const refs = readRefs(control)
  const rawRecord = gitBytes('show', refs.main + ':' + record)
  verifyTrees({ mainTree: tree(refs.main), releaseTree: tree(release), releaseParents: parents(release),
    controlParents: parents(control), paths: paths(controlBase, control), recordHash: sha256(rawRecord) })
  git('merge-base', '--is-ancestor', product, refs.main)
  git('merge-base', '--is-ancestor', source, product)
  git('merge-base', '--is-ancestor', base, refs.main)
  return refs.main
}

function verifySelective(main, worktree) {
  assert.equal(git('-C', worktree, 'rev-parse', 'HEAD'), main)
  assert.equal(git('-C', worktree, 'status', '--porcelain=v1', '--untracked-files=all'), '')
  const output = execFileSync('/bin/bash', ['scripts/check-selective-release.sh',
    '--record', record, '--production', base, '--trusted-ref', 'origin/main', '--release-ref', release],
    { cwd: worktree, env: gitEnv, timeout: 60000, encoding: 'utf8' })
  assert(output.startsWith('AUTHORIZED_SELECTIVE_RELEASE: PASS\n'))
  console.log(output.trim())
}

export function verifyCore(summary, raw, main, manifestBytes) {
  assert.equal(summary.metadata.headSha, main)
  assert.equal(summary.metadata.manifestSha256, sha256(manifestBytes))
  assert.equal(summary.metadata.rawLogSha256, sha256(raw))
  assert(raw.toString().startsWith('SUITE_START\troot-core\tlane=CORE\tfiles=114\texpected=114\thead=' + main + '\n'))
  for (const [key, count] of Object.entries({ expected: 114, collected: 114, executed: 114, passed: 114,
    failed: 0, skipped: 0, uncollected: 0, environmentFailures: 0 })) assert.equal(summary.counts[key], count, key)
  assert.equal(summary.exitCode, 0)
  assert.equal(summary.overallStatus, 'PASS')
  return sha256(Buffer.from(JSON.stringify(summary)))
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

export function verifyCloudRun(run) {
  assert.equal(run.head_sha, product)
  assert.equal(run.head_branch, productRef.slice('refs/heads/'.length))
  assert.equal(run.path, '.github/workflows/cloud-ci.yml')
  assert.equal(run.repository?.full_name, repository)
  assert.equal(run.event, 'pull_request')
  assert.equal(run.status, 'completed')
  assert.equal(run.conclusion, 'success')
  assert.equal(run.id, 46970416377)
}

async function requireCloudRun() {
  verifyCloudRun(await request(root + '/actions/runs/46970416377', process.env.GH_TOKEN))
}

export function verifyBuild(log) {
  const lines = log.split('\n')
  assert.equal(lines[0], 'RELEASE_SHA=' + release)
  assert(lines.some(line => line.includes('Compiled successfully')), 'build success marker absent')
  assert.equal(lines.at(-2), 'RELEASE_BUILD_EXIT=0')
}

export function verifyRules(releaseRule, controlRule, activeRelease, activeControl) {
  for (const [rule, id, ref, changed] of [
    [releaseRule, 26426184, 'refs/heads/release', '2026-11-03T07:59:36.789Z'],
    [controlRule, 27201182, controlRef, '2026-11-13T12:53:32.928Z'],
  ]) {
    assert.equal(rule.id, id)
    assert.equal(rule.enforcement, 'active')
    assert.equal(new Date(rule.updated_at).toISOString(), changed)
    assert.deepEqual(rule.conditions?.ref_name, { include: [ref], exclude: [] })
  }
  if (releaseRule.bypass_actors !== undefined) assert.deepEqual(releaseRule.bypass_actors, [])
  if (controlRule.bypass_actors !== undefined) assert.deepEqual(controlRule.bypass_actors,
    [{ actor_id: 5, actor_type: 'RepositoryRole', bypass_mode: 'always' }])
  const rules = activeRelease.filter(rule => rule.ruleset_id === releaseRule.id)
  for (const type of ['deletion', 'non_fast_forward']) assert(rules.some(rule => rule.type === type))
  const checks = rules.filter(rule => rule.type === 'required_status_checks')
    .flatMap(rule => rule.parameters?.required_status_checks ?? [])
  assert.deepEqual(checks, [{ context, integration_id: appId }])
  for (const type of ['creation', 'update', 'deletion', 'non_fast_forward']) {
    assert(activeControl.some(rule => rule.ruleset_id === controlRule.id && rule.type === type))
  }
}

function contextEntries(page) {
  assert(Array.isArray(page) && page.length < 100, 'incomplete status history')
  return page.filter(status => status.context === context)
}

export async function issueOnce({ candidate, main, core, runId, readStatuses, revalidate, postStatus,
  now = Date.now, wait = ms => new Promise(done => setTimeout(done, ms)), log = console.log }) {
  assert.equal(candidate, release)
  assert.match(main, /^[a-f0-9]{40}$/)
  assert.match(core, /^[a-f0-9]{64}$/)
  assert.match(runId, /^[1-9][0-9]*$/)
  assert.equal(contextEntries(await readStatuses()).length, 0, 'existing status requires reconciliation')
  await revalidate()
  const issued = Math.floor(now() / 1000) * 1000
  const expires = new Date(issued + 45 * 60 * 1000).toISOString()
  const target = 'https://github.com/' + repository + '/actions/runs/' + runId
    + '#record=' + recordHash + '&expires=' + encodeURIComponent(expires) + '&main=' + main + '&core=' + core
  const description = 'FNB exact ' + recordHash
  const sent = await postStatus({ state: 'success', context, description, target_url: target })
  assert(Number.isSafeInteger(sent?.id) && sent.id > 0, 'status response uncertain')
  log(JSON.stringify({ candidate, statusId: sent.id, expires, main, core }))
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

async function verifyRemoteProtection(token) {
  const fetch = path => request(root + path, token)
  const [releaseRule, controlRule, activeRelease, activeControl, candidate] = await Promise.all([
    fetch('/rulesets/26426184'), fetch('/rulesets/27201182'), fetch('/rules/branches/release'),
    fetch('/rules/branches/codex%2Frelease-validator-control'), fetch('/commits/' + release),
  ])
  verifyRules(releaseRule, controlRule, activeRelease, activeControl)
  assert.equal(candidate.sha, release)
  assert.equal(candidate.commit?.tree?.sha, releaseTree)
  assert.deepEqual(candidate.parents?.map(parent => parent.sha), [base])
}

async function run(mode) {
  const main = verifyCheckout()
  await requireCloudRun()
  const worktree = resolve(process.env.RUNNER_TEMP, 'fnb-trusted-main')
  const releaseWorktree = resolve(process.env.RUNNER_TEMP, 'fnb-exact-release')
  if (mode === 'preflight') {
    git('worktree', 'add', '--detach', worktree, main)
    git('worktree', 'add', '--detach', releaseWorktree, release)
  }
  verifySelective(main, worktree)
  if (mode === 'preflight') {
    appendFileSync(process.env.GITHUB_OUTPUT, 'main=' + main + '\n')
    return
  }

  assert.equal(process.env.ADMISSION_MAIN, main)
  assert.equal(git('-C', releaseWorktree, 'rev-parse', 'HEAD'), release)
  assert.equal(git('-C', releaseWorktree, 'status', '--porcelain=v1', '--untracked-files=all'), '')
  verifyBuild(readFileSync(resolve(process.env.RUNNER_TEMP, 'fnb-release-build.log'), 'utf8'))
  const dir = resolve(process.env.RUNNER_TEMP, 'fnb-core/core')
  const core = verifyCore(JSON.parse(readFileSync(resolve(dir, 'summary.json'))),
    readFileSync(resolve(dir, 'root-core-suite.log')), main,
    gitBytes('show', main + ':scripts/test/manifests/root-core-tests.json'))
  const token = await tokenForApp()
  try {
    const repos = await request('/installation/repositories?per_page=2', token)
    assert.equal(repos.total_count, 1)
    assert.deepEqual(repos.repositories?.map(repo => repo.full_name), [repository])
    const statusPath = root + '/commits/' + release + '/statuses?per_page=100&page=1'
    await issueOnce({ candidate: release, main, core, runId: process.env.GITHUB_RUN_ID,
      readStatuses: () => request(statusPath, token),
      revalidate: async () => {
        await verifyRemoteProtection(token)
        assert.equal(verifyCheckout(), main)
      },
      postStatus: body => request(root + '/statuses/' + release, token, 'POST', body) })
  } finally {
    await request('/installation/token', token, 'DELETE')
  }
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
