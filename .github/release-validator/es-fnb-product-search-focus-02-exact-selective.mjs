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
const task = 'ES-FNB-PRODUCT-SEARCH-FOCUS-02'
const stagingRef = "refs/heads/candidate/es-fnb-product-search-focus-02-web"
const controlRef = 'refs/heads/codex/release-validator-control'
const manifest = '.github/release-validator/es-fnb-product-search-focus-02-exact-selective.json'
const controlPaths = [manifest, manifest.replace('.json', '.mjs'), manifest.replace('.json', '.test.mjs'),
  '.github/workflows/es-fnb-product-search-focus-02-exact-selective-release.yml'].sort()
export const binding = Object.freeze({
  "production": "e819d3da342e246391659013a7416f8e9fa7a55d",
  "candidate": "90e26a107ca04b9d76a02425278631abfebee0c8",
  "candidateTree": "8d7dfb7cb5feffb2927cf29e68f4881aef8171b8",
  "main": "f915150f9edc5d44f90e246ac20d8dc75103c3f4",
  "sourceMain": "064dc56a8139bee00ece949fc421f90cda500c6d",
  "controlBase": "14be5365c0dbef8dae2a95963da72343eaf818da",
  "manifestSha256": "4f08eee7a48fe93686c4bf62b46e29f89d26eef1c920fc9592024212df6cdd10",
  "sources": [
    "428eba59411c7ddc2ae292ac899849b51a744f5c"
  ],
  "productionParent": "e819d3da342e246391659013a7416f8e9fa7a55d"
})
const { production, candidate, candidateTree, sources, main, sourceMain, controlBase, manifestSha256, productionParent } = binding
const expectedReleasePaths = ["app/desktop/dine-in/components/DiningProductPicker.tsx"]
const scopeFile = 'docs/change-gates/exceptions/' + task + '.json'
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
  assert.deepEqual([record.taskIds, record.baseProductionSha, record.sourceMainSha, record.releaseSha,
    record.includedSourceCommits], [[task], production, sourceMain, candidate, sources])
  assert.deepEqual([record.releaseId, record.reviewedProjectionTree], [task, candidateTree])
  const auth = record.founderAuthorization
  assert.deepEqual([auth.status, auth.approvedBy, auth.includedSourceCommits, auth.authorizedCandidateSha,
    auth.authorizedCandidateTree, auth.authorizedProductionSha, auth.rollbackSha],
    ['APPROVED', 'Founder', sources, candidate, candidateTree, production, production])
  assert.equal(sha256(data.founderReceipt), auth.authorizationReceiptSha256)
  assert.deepEqual([record.deploymentId, record.productionSha], ['PENDING', 'PENDING'])
  assert.deepEqual([data.trustedMain, data.stagingRef, data.controlBase], [main, stagingRef, controlBase])
  assert.deepEqual(data.rollback, {"webSha":"e819d3da342e246391659013a7416f8e9fa7a55d","deployment":"dpl_7csWUJaTjGQTVbE9udoVtbZQWmEL"})
  assert.equal(data.core.rawStatus, 'BLOCKED')
  assert.deepEqual([data.core.baseline.passed, data.core.candidate.passed, data.core.candidate.failed,
    data.core.candidate.executed, data.core.candidate.skipped], [109, 109, 2, 111, 0])
  assert.equal(data.core.failedAssertions.length, 5)
  assert(data.core.failedAssertions.every(item => item.attribution === 'baseline_reproduced'))
  assert.equal(sha256(JSON.stringify(data.core.failedAssertions)), data.core.failureSetSha256)
  assert(Date.now() < Date.parse(data.core.expiresAt), 'Candidate CORE evidence expired')
  assert.deepEqual(data.core.baseline, data.core.candidate)
  assert.equal(data.browser.rawStatus, 'BLOCKED')
  assert.deepEqual(data.browser.baseline, { pass: 27, skipped: 4, failed: 9 })
  assert.deepEqual(data.browser.baseline, data.browser.candidate)
  assert.deepEqual(data.browser.currentContracts, { pass: 47, skipped: 6, failed: 0 })
  assert.deepEqual(data.browser.receiptPersonalization, { pass: 8, skipped: 0, failed: 0 })
  assert.equal(data.browser.failedAssertions.length, 9)
  assert(data.browser.failedAssertions.every(item => item.attribution === 'baseline_reproduced'))
  assert.equal(sha256(JSON.stringify(data.browser.failedAssertions)), data.browser.failureSetSha256)
  assert(Date.now() < Date.parse(data.browser.expiresAt), 'Candidate browser evidence expired')
  assert.deepEqual(auth.candidateOnlyDisposition, {
    candidate, baseProductionSha: production, coreFailureSet: data.core.failureSetSha256,
    browserFailureSet: data.browser.failureSetSha256, rawStatus: 'BLOCKED', permanentWaiver: false,
  })
  assert.deepEqual(data.protectedPulls.map(p => [p.number, p.ownerReview]),
    [[226, 6429110203], [227, null], [228, 6429172933]])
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
  assert.deepEqual(parents(candidate), [productionParent])
  assert.equal(productionParent, production)
  git('merge-base', '--is-ancestor', production, candidate)
  for (const source of sources) git('merge-base', '--is-ancestor', source, sourceMain)
  git('merge-base', '--is-ancestor', sourceMain, main)
  assert.deepEqual(paths(sourceMain, main), [scopeFile])
  const scopeBytes = gitBytes('show', main + ':' + scopeFile)
  const scope = JSON.parse(scopeBytes)
  assert.equal(sha256(scopeBytes), data.scopeRetirement.sha256)
  assert.deepEqual([scope.status, scope.featureMergeCommitSha], ['CLOSED', sourceMain])
  const mainTest = 'tests/dine-in-floor-plan-ui.spec.ts'
  assert.deepEqual(Object.keys(data.mainOnlyTests), [mainTest])
  assert.deepEqual([scope.taskId, scope.webPaths, scope.mainOnlyTests, scope.authorizedPaths, scope.authorizedPathSha256],
    [task, expectedReleasePaths, [mainTest], [...expectedReleasePaths, mainTest], { ...data.scope, ...data.mainOnlyTests }])
  for (const ref of [sourceMain, main]) {
    assert.equal(sha256(gitBytes('show', ref + ':' + mainTest)), data.mainOnlyTests[mainTest])
  }
  assert.deepEqual(data.releaseRecord.founderAuthorization.authorizedPathSha256, data.scope)
  assert.deepEqual(paths(production, candidate), expectedReleasePaths)
  assert.deepEqual(Object.keys(data.scope).sort(), expectedReleasePaths)
  assert.equal(sha256(gitBytes('diff', '--no-renames', '--no-ext-diff', '--no-color', '--abbrev=9', '--binary', production, candidate)), data.patchDigest)
  for (const name of expectedReleasePaths) {
    for (const ref of [candidate, ...sources, sourceMain, main]) {
      assert.equal(sha256(gitBytes('show', ref + ':' + name)), data.scope[name])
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
  return data
}

async function requireProtectedPr(token, data) {
  for (const { number, head, merge, author, mergeActor, runIds, ownerReview } of data.protectedPulls) {
    const get = pathname => request(root + pathname, token)
    const pr = await get('/pulls/' + number)
    assert.deepEqual([pr.merged, pr.merge_commit_sha, pr.head.sha, pr.base.ref, pr.head.repo?.full_name],
      [true, merge, head, 'main', repository])
    git('merge-base', '--is-ancestor', merge, main)
    assert.deepEqual([pr.user?.login, pr.merged_by?.login], [author, mergeActor])
    if (ownerReview !== null) {
      const reviews = await get('/pulls/' + number + '/reviews?per_page=100')
      assert(Array.isArray(reviews) && reviews.length < 100, 'incomplete independent review history')
      const exact = reviews.filter(review => review.user?.id === ownerId &&
        ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)).at(-1)
      assert.deepEqual([exact?.id, exact?.state, exact?.commit_id], [ownerReview, 'APPROVED', head])
    }
    for (const [label, workflowPath] of [['Scope Guard', '.github/workflows/scope-guard.yml'], ['cloud', '.github/workflows/cloud-ci.yml']]) {
      assert(runIds[label]?.length > 0)
      for (const id of runIds[label]) {
        const run = await get('/actions/runs/' + id)
        assert.deepEqual([run.path, run.repository?.full_name, run.head_sha, run.event, run.status, run.conclusion],
          [workflowPath, repository, head, 'pull_request', 'completed', 'success'])
      }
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
    [candidate, candidateTree, [productionParent]])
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
  const trusted = resolve(process.env.RUNNER_TEMP, 'search-focus-trusted-main')
  const receiptPath = resolve(process.env.RUNNER_TEMP, 'search-focus-release-approved.json')
  if (prepare) {
    git('worktree', 'add', '--detach', trusted, main)
    writeFileSync(receiptPath, JSON.stringify(record), {flag: 'wx'})
  }
  assert.deepEqual(JSON.parse(readFileSync(receiptPath)), record)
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
  const data = verifyCheckout()
  await requireProtectedPr(process.env.GH_TOKEN, data)
  await verifyRemoteProtection(process.env.GH_TOKEN)
  verifySelective(data.releaseRecord, mode === 'preflight')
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
        const current = verifyCheckout()
        await requireProtectedPr(process.env.GH_TOKEN, current)
        verifySelective(current.releaseRecord, false)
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
