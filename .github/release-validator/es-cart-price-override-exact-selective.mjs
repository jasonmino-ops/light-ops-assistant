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
const task = 'ES-CART-PRICE-OVERRIDE-01'
const stagingRef = 'refs/heads/candidate/es-cart-price-override-production'
const controlRef = 'refs/heads/codex/release-validator-control'
const prBranch = 'codex/es-cart-price-override-01'
const runtimePaths = ["app/desktop/dine-in/components/DiningProductPicker.tsx", "app/desktop/dine-in/page.tsx", "lib/dine-in/commands.ts", "lib/dine-in/i18n.ts"]
const mergedPaths = ["app/desktop/dine-in/components/DiningProductPicker.tsx", "app/desktop/dine-in/page.tsx", "lib/dine-in/commands.ts", "lib/dine-in/i18n.ts", "tests/cashier-retail-regression.spec.ts", "tests/dine-in-m1-db.test.ts"]
const approvedHashes = {
  "app/desktop/dine-in/components/DiningProductPicker.tsx": "acddb3d176db2de16fb5c607725398a3780a201ec1e3301f9a5c70e153c58520",
  "app/desktop/dine-in/page.tsx": "306399fbbcdfa608116b2827b48ef43eaa4e63cf78d48caf15f4c4500b877a6e",
  "lib/dine-in/commands.ts": "23611255f9ea2fc09b3470247d4d52bc4eca04ed9289799b2b9f9e6e3af1abfe",
  "lib/dine-in/i18n.ts": "7aa409fcf1a71ee0b908e6cc3094dafd7023fbae1cce7d86d0e296d915608873"
}
const mergedHashes = {
  "app/desktop/dine-in/components/DiningProductPicker.tsx": "acddb3d176db2de16fb5c607725398a3780a201ec1e3301f9a5c70e153c58520",
  "app/desktop/dine-in/page.tsx": "306399fbbcdfa608116b2827b48ef43eaa4e63cf78d48caf15f4c4500b877a6e",
  "lib/dine-in/commands.ts": "23611255f9ea2fc09b3470247d4d52bc4eca04ed9289799b2b9f9e6e3af1abfe",
  "lib/dine-in/i18n.ts": "7aa409fcf1a71ee0b908e6cc3094dafd7023fbae1cce7d86d0e296d915608873",
  "tests/cashier-retail-regression.spec.ts": "de72b394752186f47146de5fb0d9963e8fd98b50af9ca2e514f5ced6a23a2e8a",
  "tests/dine-in-m1-db.test.ts": "8c36eb52ccdbef605cbf5921bc670e824573dd75834db0142f3a8f5da513d4de"
}
const manifest = '.github/release-validator/es-cart-price-override-exact-selective.json'
const controlPaths = [
  manifest,
  '.github/release-validator/es-cart-price-override-exact-selective.mjs',
  '.github/release-validator/es-cart-price-override-exact-selective.test.mjs',
  '.github/workflows/es-cart-price-override-exact-selective-release.yml',
].sort()
export const binding = Object.freeze({
  "production": "1f5c0bd6559a2ce4f57d59acdc34f20c4975fe35",
  "candidate": "82ff1803ccdca915499330ce5f874d1413c85f3d",
  "candidateTree": "e0ebda0afb3a8c1f7d665d63ed1f2293ada986b1",
  "source": "5cc30aab72442f00c2b3ef18c47307d94a31696a",
  "main": "3599b75f601a01def9a5fd3a29afdad1058a623f",
  "mainBase": "4935bcae356b5410cf653ffe1b994860d5944524",
  "mainTree": "651d71ac94d600ad27988fcf19d17c9adf661c70",
  "controlBase": "d8d388280553c155572c8c6673d6a0b86d443a35",
  "prHead": "35f9e488c0a03179ed39044b38db7f31e5b509fa",
  "manifestSha256": "f440b3ab368ba7f067d5f13c5e5c9da0fb7adc4b94dce85591fe0522054ff4b7",
  "sourceBase": "9d9571e37f2167ab603e576b2e13fe99618d8723",
  "product": "6873abf16a2e8e400ddc24b96372cf9ac3f7f651",
  "prMerge": "ac5426690ca9013479e44b859ff4ae25931a58af"
})
const { production, candidate, candidateTree, source, main, mainBase, mainTree, controlBase,
  prHead, sourceBase, manifestSha256, product, prMerge } = binding
const runs = new Map([
  [48834170658, '.github/workflows/scope-guard.yml'],
  [48834170963, '.github/workflows/cloud-ci.yml'],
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
  assert.equal(data.previousDeployment, 'dpl_E9HuRdoJwiujibHtF6LwK5nxk4Jz')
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
  assert.deepEqual(parents(prMerge), [mainBase, prHead])
  for (const approved of [prMerge, product, source]) {
    git('merge-base', '--is-ancestor', approved, main)
  }
  assert.equal(tree(prMerge), tree(prHead))
  assert.deepEqual(paths(prMerge, main), ['docs/change-gates/exceptions/ES-CART-PRICE-OVERRIDE-01.json'])
  const registry = JSON.parse(git('show', main + ':docs/change-gates/exceptions/ES-CART-PRICE-OVERRIDE-01.json'))
  assert.deepEqual([registry.status, registry.featureMergeCommitSha, registry.authorizedPathSha256],
    ['CLOSED', prMerge, mergedHashes])
  assert.deepEqual(parents(source), [sourceBase])
  assert.equal(tree(main), mainTree)
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(mainBase, prMerge), mergedPaths)
  for (const file of mergedPaths) {
    for (const ref of [product, prMerge, main]) {
      assert.equal(sha256(gitBytes('show', ref + ':' + file)), mergedHashes[file])
    }
  }
  assert.deepEqual(paths(sourceBase, source), runtimePaths)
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
    get('/pulls/173'),
    ...Array.from(runs.keys(), id => get('/actions/runs/' + id)),
  ])
  assert.deepEqual([pr.merged, pr.merge_commit_sha, pr.merged_by?.id, pr.changed_files],
    [true, prMerge, ownerId, 6])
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
  const trusted = resolve(process.env.RUNNER_TEMP, 'cart-price-trusted-main')
  const recordFile = resolve(process.env.RUNNER_TEMP, 'cart-price-release-record.json')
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
