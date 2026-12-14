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
const controlRef = 'refs/heads/codex/release-validator-control'
const ownerId = 268623006
const appId = 5590705, installationId = 178077967, creatorId = 351820557
const task = 'ES-FNB-SETTLEMENT-01'
const receiptPath = 'docs/releases/' + task + '.json'
const registryPath = 'docs/change-gates/' + task + '-FINAL-ADMISSION.json'
const migration = 'prisma/migrations/20261213090000_es_fnb_settlement_01/migration.sql'
const migrationSha = '2554014758e1dd7183e9fcb5e934a5ba53b228a60ad66862437962bbdda7cf83'
const controlPaths = [
  '.github/release-validator/es-fnb-settlement-exact-selective.mjs',
  '.github/release-validator/es-fnb-settlement-exact-selective.test.mjs',
  '.github/workflows/es-fnb-settlement-exact-selective-release.yml',
]
export const binding = Object.freeze({
  controlBase: '39e8792879478035a9a1b61a4cde2883ab3a755b',
  main: '62bbdacf608ab2f2fed5d07a7209a438cee76b4f',
  mainTree: 'be889de597f908ca73300afcfeaef9dfa7f3f2f3',
  production: 'e2dc505c5d49875fa42c3e9a5d025b2edf1d5a63',
  source: '9be8a9252fc4b7707b9e784c4789239924b01f64',
  candidate: '9a575bc52b173526ac18b1ce15736e8ac469e50c',
  tree: '4fa5092e23e3b59ef8c949b551e55a4e8bc0ad93',
  standby: '4d21439cbd620a3fb92e14a0e8e6d6d686956b41',
  standbyTree: 'd599549231503de1421b6bbdc33337933846823b',
  receipt: '55eb9e84d84de5e0fd92051dc28d42a517ef8f29153cbdf030bec4eab501dfd2',
  registry: 'e4ba5f96a0fa3bc7b0a5d9686450943aa7412d5b6c8ceb3300e5272e75222530',
  receiptHead: '0efbb9cbebd28b8f73c56af77417fa047dd12770',
})
const { main, production, source, candidate, standby, receipt: manifestSha256 } = binding
const scopeRun = 49195202148, cloudRun = 49195202141, ownerApproval = 6324195636
const gitEnv = { PATH: process.env.PATH, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1',
  GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }
const gitBytes = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args],
  { env: gitEnv, timeout: 60000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
const git = (...args) => gitBytes(...args).toString().trim()
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const blob = (ref, path) => gitBytes('show', ref + ':' + path)
const tree = ref => git('rev-parse', ref + '^{tree}')
const parents = ref => git('show', '-s', '--format=%P', ref).split(' ')
const changedPaths = (base, next, path = '.') =>
  gitBytes('diff', '--no-renames', '--name-only', '-z', base, next, '--', path)
    .toString().split('\0').filter(Boolean).sort()

export function verifyPushEvent(event, control) {
  assert.match(control, /^[a-f0-9]{40}$/)
  assert.deepEqual([event.ref, event.before, event.after, event.sender?.id, event.repository?.full_name, event.forced],
    [controlRef, binding.controlBase, control, ownerId, repository, false])
}

export function verifyExactRefs(actual, control) {
  assert.deepEqual(actual, { main, release: production, control })
}

export function verifyTrustedRecords(receiptBytes, registryBytes) {
  assert.equal(sha256(receiptBytes), manifestSha256)
  assert.equal(sha256(registryBytes), binding.registry)
  const record = JSON.parse(receiptBytes)
  const registry = JSON.parse(registryBytes)
  assert.deepEqual(
    [record.releaseId, record.taskIds, record.baseProductionSha, record.includedSourceCommits,
      record.releaseSha, record.releaseTree, record.standby, record.migration, record.productionSha, record.deploymentId],
    [task, [task], production, [source], candidate, binding.tree, { sha: standby, tree: binding.standbyTree },
      { path: migration, sha256: migrationSha }, 'PENDING', 'PENDING'])
  assert.deepEqual([record.founderAuthorization?.approvedBy, record.founderAuthorization?.status,
    record.founderAuthorization?.includedSourceCommits], ['Founder', 'APPROVED', [source]])
  assert.deepEqual([registry.taskId, registry.status, registry.release?.commit, registry.standby?.commit,
    registry.release?.schema?.[migration]?.next], [task, 'ENGINEERING_ADMISSION_APPROVED', candidate, standby, migrationSha])
  return registry
}

function verifyTrustedObjects() {
  assert.equal(git('rev-parse', 'refs/remotes/origin/main'), main)
  assert.equal(git('rev-parse', 'refs/remotes/origin/release'), production)
  assert.equal(tree(main), binding.mainTree)
  assert.deepEqual([tree(candidate), tree(standby)], [binding.tree, binding.standbyTree])
  assert.deepEqual(parents(candidate), [production])
  assert.deepEqual(parents(standby), [candidate])
  for (const object of [production, source, candidate, standby]) git('merge-base', '--is-ancestor', object, main)
  const registry = verifyTrustedRecords(blob(main, receiptPath), blob(main, registryPath))
  assert.deepEqual(changedPaths(production, candidate, 'prisma/migrations/'), [migration])
  for (const object of [main, candidate, standby]) assert.equal(sha256(blob(object, migration)), migrationSha)
  assert.deepEqual(changedPaths(candidate, standby), Object.keys(registry.standby.fileHashes).sort())
  for (const [path, hash] of Object.entries(registry.standby.fileHashes)) assert.equal(sha256(blob(standby, path)), hash)
}

function verifyCheckout() {
  verifyRunner(process.env)
  const control = process.env.GITHUB_SHA
  verifyPushEvent(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')), control)
  assert.equal(git('rev-parse', 'HEAD'), control)
  assert.equal(git('remote', 'get-url', 'origin'), origin)
  assert.equal(git('status', '--porcelain=v1', '--untracked-files=all'), '')
  assert.deepEqual(parents(control), [binding.controlBase])
  assert.deepEqual(changedPaths(binding.controlBase, control), controlPaths)
  verifyTrustedObjects()
  return control
}

async function verifyRemoteRefs(token, control) {
  const getRef = branch => request(root + '/git/ref/heads/' + branch, token)
  const [mainRef, releaseRef, activeControlRef] =
    await Promise.all([getRef('main'), getRef('release'), getRef('codex/release-validator-control')])
  verifyExactRefs({ main: mainRef.object.sha, release: releaseRef.object.sha, control: activeControlRef.object.sha }, control)
}

async function verifyProtectionAndProduction(token) {
  const get = path => request(root + path, token)
  const [releaseRule, controlRule, activeRelease, activeControl] =
    await Promise.all([get('/rulesets/26426184'), get('/rulesets/27201182'),
      get('/rules/branches/release'), get('/rules/branches/codex%2Frelease-validator-control')])
  verifyRules(releaseRule, controlRule, activeRelease, activeControl)
  for (const host of ['elifekh.com', 'www.elifekh.com']) {
    const response = await fetch('https://' + host + '/api/version', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    assert(response.ok, 'production readback failed')
    const { webSha, environment } = await response.json()
    assert.deepEqual([webSha, environment], [production, 'production'])
  }
}

async function verifyProtectedPr(token) {
  const get = path => request(root + path, token)
  const [pr, reviews, scope, cloud] = await Promise.all([get('/pulls/212'), get('/pulls/212/reviews?per_page=100'),
    get('/actions/runs/' + scopeRun), get('/actions/runs/' + cloudRun)])
  assert.deepEqual([pr.merged, pr.merge_commit_sha, pr.head.sha, pr.base.ref, pr.head.repo?.full_name, pr.changed_files],
    [true, main, binding.receiptHead, 'main', repository, 1])
  assert(Array.isArray(reviews) && reviews.length < 100, 'incomplete independent review history')
  const review = reviews.filter(item => item.user?.id === ownerId &&
    ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(item.state)).at(-1)
  assert.deepEqual([review?.id, review?.state, review?.commit_id], [ownerApproval, 'APPROVED', binding.receiptHead])
  for (const [run, path] of [[scope, '.github/workflows/scope-guard.yml'], [cloud, '.github/workflows/cloud-ci.yml']]) {
    assert.deepEqual([run.path, run.repository?.full_name, run.head_sha, run.event, run.status, run.conclusion],
      [path, repository, binding.receiptHead, 'pull_request', 'completed', 'success'])
  }
}

function verifySelective(prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'es-fnb-settlement-trusted-main')
  if (prepare) git('worktree', 'add', '--detach', trusted, main)
  assert.equal(git('-C', trusted, 'rev-parse', 'HEAD'), main)
  assert.equal(git('-C', trusted, 'status', '--porcelain=v1', '--untracked-files=all'), '')
  const result = execFileSync('/bin/bash', ['scripts/check-selective-release.sh', '--record', receiptPath,
    '--production', production, '--trusted-ref', 'origin/main', '--release-ref', candidate],
  { cwd: trusted, env: gitEnv, timeout: 60000, encoding: 'utf8' })
  assert(result.startsWith('AUTHORIZED_SELECTIVE_RELEASE: PASS\n'))
  console.log(result.split('\n').slice(0, 5).join('\n'))
}

async function run(mode) {
  const control = verifyCheckout()
  await verifyProtectedPr(process.env.GH_TOKEN)
  verifySelective(mode === 'preflight')
  if (mode === 'preflight') {
    await verifyRemoteRefs(process.env.GH_TOKEN, control)
    appendFileSync(process.env.GITHUB_OUTPUT, 'control=' + control + '\n')
    return
  }
  assert.equal(process.env.CHECKED_CONTROL, control)
  const token = await tokenForApp()
  try {
    const repos = await request('/installation/repositories?per_page=2', token)
    assert.equal(repos.total_count, 1)
    assert.deepEqual(repos.repositories?.map(repo => repo.full_name), [repository])
    await issueOnce({
      runId: process.env.GITHUB_RUN_ID,
      readStatuses: () => request(root + '/commits/' + candidate + '/statuses?per_page=100&page=1', token),
      revalidate: async () => {
        await verifyRemoteRefs(process.env.GH_TOKEN, control)
        await verifyProtectionAndProduction(token)
        await verifyProtectedPr(process.env.GH_TOKEN)
        verifyCheckout()
        verifySelective(false)
      },
      postStatus: body => request(root + '/statuses/' + candidate, token, 'POST', body),
    })
  } finally {
    await request('/installation/token', token, 'DELETE')
  }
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
    assert(process.argv.length === 3 && ['offline', 'preflight', 'publish'].includes(process.argv[2]))
    if (process.argv[2] === 'offline') {
      verifyTrustedObjects()
      console.log('Exact settlement objects PASS. App status publishing is unavailable in offline mode.')
    } else {
      await run(process.argv[2])
    }
  } catch (error) {
    console.error('BLOCKED:', error instanceof Error && !error.cmd ? error.message : 'Trusted command failed')
    process.exitCode = 1
  }
}
