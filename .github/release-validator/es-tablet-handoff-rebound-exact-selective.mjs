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
const task = 'ES-TABLET-ORDER-01-FIELD-HANDOFF-RELEASE'
const stagingRef = 'refs/heads/codex/es-tablet-field-handoff-rebound-primary'
const backupRef = "refs/heads/codex/es-tablet-field-handoff-rebound-standby"
const controlRef = 'refs/heads/codex/release-validator-control'
const manifest = '.github/release-validator/es-tablet-handoff-rebound-exact-selective.json'
const frozenFile = 'docs/change-gates/' + task + '-FNB-RELEASE-SUCCESSOR.json'
const controlPaths = [manifest, manifest.replace('.json', '.mjs'),
  manifest.replace('.json', '.test.mjs'),
  '.github/workflows/es-tablet-handoff-rebound-exact-selective-release.yml'].sort()
export const binding = Object.freeze({
  "production": "80ca0471453436ad197369f75df3ce55d8314381",
  "product": "2fbddfdc211d0b3516473204965fe356fd4c4fc2",
  "candidate": "e2dc505c5d49875fa42c3e9a5d025b2edf1d5a63",
  "candidateTree": "51a61380b7179e270b8e0db5b58683a9966df3a7",
  "sources": [
    "b9af2af8855dc7d05152b1be9790fb8e7c4f40b5",
    "e9aa61c90af44a77cd933c4d9c3388be2fd5edcb"
  ],
  "main": "8fe6fe37c96a628b89ca604d03f962537a004d8b",
  "controlBase": "9c7b52fd5fbe76de926c4d82a6e46e3d935c54f0",
  "manifestSha256": "dae152ae57dfdcb36ea93b7fcf93b0886fc22cf26f03a0d8f8d949b026418448",
  "standby": "4277553c36ced8aeb185dfc933c9ad5664ed6876",
  "standbyProjection": "df590d02b81f5d83a53463cbf179f0cc9764dedf"
})
const { production, product, candidate, candidateTree, sources, main, controlBase, manifestSha256, standby, standbyProjection } = binding
const checkedPulls = [[209, "c834892fcc113fafb17df0e7b603a88381ff562e", "8fe6fe37c96a628b89ca604d03f962537a004d8b", 49136940516, 49136940526]]
const ownerApprovalId = 6321055129
const candidateCloudRuns = [["e2dc505c5d49875fa42c3e9a5d025b2edf1d5a63", "codex/es-tablet-field-handoff-rebound-primary", 49136700478], ["4277553c36ced8aeb185dfc933c9ad5664ed6876", "codex/es-tablet-field-handoff-rebound-standby", 49136705404]]
const expectedDispositions = [
  {
    "role": "PRIMARY",
    "releaseSha": "e2dc505c5d49875fa42c3e9a5d025b2edf1d5a63",
    "releaseTree": "51a61380b7179e270b8e0db5b58683a9966df3a7"
  },
  {
    "role": "COMPATIBLE_STANDBY",
    "releaseSha": "4277553c36ced8aeb185dfc933c9ad5664ed6876",
    "releaseTree": "685e0fe94e3d869ff4bde2ebe9bb543ded4567fa"
  }
]
const rollback = {
  "sha": "4277553c36ced8aeb185dfc933c9ad5664ed6876",
  "deploymentId": "dpl_tu7Dp29U62ssqyK6EJpXvqnZKgxf",
  "projectId": "prj_Ld76p2KNULYeu7mcf40vTG0EprY1"
}
const exactCandidates = [
  {
    "role": "PRIMARY",
    "priorReleaseSha": "743a7d156424c16e1ff2679d70b3bb992ff83f88",
    "source": "b9af2af8855dc7d05152b1be9790fb8e7c4f40b5",
    "projection": "2fbddfdc211d0b3516473204965fe356fd4c4fc2",
    "productSha256": {
      "app/api/tablet-staff/policy/route.ts": "0064ffe3e4e9251d023ac767137d6789ce306e4c20aebec3de7c5e61323c1072",
      "app/desktop/tablet/TabletDeviceManager.tsx": "3b4eba8f5d2102b7d162641b0be51a9b53c5ff6c48b290e861795a406c13fbba",
      "app/desktop/tablet/TabletPendingPanel.tsx": "231aa49bcdcc8c9545c81e5b961b61c8e0bdcf4f4a2b38afedfe05f6a2b89fc2",
      "app/desktop/tablet/tablet-order-card.module.css": "a6ea969894b2d1f4011f48d0d07448a07ee1f415d0152b92c727cb8c26a4610a",
      "app/tablet/TabletApp.tsx": "40e3e9bb0858ee8348ec59fc081a5859a35a8e2cd853ec1e046c6e863569a71f",
      "app/tablet/components/Handoff.tsx": "e7cd24c6d4ce4a9f1c49d970d1b21d4bca83fda8b2f23d6a56d7f91e4fcda43f",
      "app/tablet/components/TabletScanner.tsx": "1618dd71c058077756fbe6763c0ff6c95f60021d09c3e29a83d86360e437a12d",
      "lib/tablet/contracts.ts": "945281818463d184a4efa55a6a30c9390762badc73dc54fc889cb8e51bb39a52",
      "lib/tablet/crypto.ts": "91fdaa7ac678a133aa42b118d5dabb68763fa086c3454ae80eb02d84777d3f3d",
      "lib/tablet/i18n.ts": "09a85e9a6e701dbb61d6d53f7a6dad5d7263957cb5cbb697dcf8f71d6029da9e",
      "lib/tablet/policy.ts": "5fcd5d406d19e17cdaea6f0f9c4046eb9767bcb7b697935168f4523d08b247d5",
      "lib/tablet/sessions.ts": "7725115234c77139990258164296d80b745fc03f0e4fd7bcf19c52e80f3f46f7",
      "tests/tablet-order-contract.test.ts": "536cff2e8a20c2291bb6d8975a36de207813e9f7c697327a766f854b2bf9279b"
    },
    "releaseSha": "e2dc505c5d49875fa42c3e9a5d025b2edf1d5a63",
    "releaseTree": "51a61380b7179e270b8e0db5b58683a9966df3a7",
    "readerSource": "e9aa61c90af44a77cd933c4d9c3388be2fd5edcb",
    "readerSha256": "144ebfefbc4e710f818165a0ffc1cfc12870ab8e89605a91dee8d8dbf33eb146"
  },
  {
    "role": "COMPATIBLE_STANDBY",
    "priorReleaseSha": "d634d48b9a6cecfca899b4f780df473851bf010b",
    "source": "6ea937233ec7160b6ec9200cf605e75e7501b675",
    "projection": "df590d02b81f5d83a53463cbf179f0cc9764dedf",
    "productSha256": {
      "app/api/tablet-staff/policy/route.ts": "0064ffe3e4e9251d023ac767137d6789ce306e4c20aebec3de7c5e61323c1072",
      "app/desktop/tablet/TabletDeviceManager.tsx": "94a3e451d2e48a9ede6a492569d7ee37a35bce61d9319ca573e9a06299660964",
      "app/tablet/components/Handoff.tsx": "ef0a1491038f1f1bbaff6b152aec3b1c14253e2f8473767663fe7f2e8bcc4fee",
      "lib/tablet/contracts.ts": "945281818463d184a4efa55a6a30c9390762badc73dc54fc889cb8e51bb39a52",
      "lib/tablet/crypto.ts": "91fdaa7ac678a133aa42b118d5dabb68763fa086c3454ae80eb02d84777d3f3d",
      "lib/tablet/policy.ts": "5fcd5d406d19e17cdaea6f0f9c4046eb9767bcb7b697935168f4523d08b247d5",
      "lib/tablet/sessions.ts": "7725115234c77139990258164296d80b745fc03f0e4fd7bcf19c52e80f3f46f7",
      "tests/tablet-order-contract.test.ts": "536cff2e8a20c2291bb6d8975a36de207813e9f7c697327a766f854b2bf9279b"
    },
    "releaseSha": "4277553c36ced8aeb185dfc933c9ad5664ed6876",
    "releaseTree": "685e0fe94e3d869ff4bde2ebe9bb543ded4567fa",
    "readerSource": "beb078268b902205da19ad7ef8969cf82e2bf45c",
    "readerSha256": "144ebfefbc4e710f818165a0ffc1cfc12870ab8e89605a91dee8d8dbf33eb146"
  }
]
const dispositionPath = "docs/change-gates/evidence/ES-TABLET-ORDER-01-FIELD-HANDOFF-RELEASE/release-baseline-disposition.json"
const dispositionDeadline = "2026-12-14T16:50:10+00:00"
const authorizedManifest = "9b4c4868866c61da36951c78d6080da6f3c672ff8b64754e453d73db5696316f"
const fingerprint = '89860c1250651481a9062572f73b15c07b8a0fec70902a144c8b3fa89c9abd5f'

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
  for (const [record, expected] of [[data.releaseRecord, exactCandidates[0]], [data.standbyRecord, exactCandidates[1]]]) {
    const expectedSources = [expected.source, expected.readerSource]
    assert.deepEqual([record.releaseId, record.taskIds, record.baseProductionSha, record.sourceMainSha,
      record.releaseSha, record.includedSourceCommits, record.deploymentId, record.productionSha, record.industryScope],
      [task, [task], production, main, expected.releaseSha, expectedSources, 'PENDING', 'PENDING', ['FOOD']])
    const auth = record.founderAuthorization
    assert.deepEqual([auth.status, auth.approvedBy, auth.includedSourceCommits, auth.authorizedCandidateSha,
      auth.authorizedProductionSha, auth.authorizedManifestSha256, auth.authorizationReceiptSha256],
      ['APPROVED', 'Founder', expectedSources, expected.releaseSha, production, authorizedManifest, authorizedManifest])
  }
  assert.deepEqual([data.releaseTree, data.standbyTree, data.rollback, data.authorizedManifestSha256],
    [candidateTree, exactCandidates[1].releaseTree, rollback, authorizedManifest])
  return data
}

export function verifyExactRefs(actual, control) {
  assert.match(control, /^[a-f0-9]{40}$/)
  assert.deepEqual(actual, { main, release: production, staging: candidate, backup: standby, control })
}

export function verifyPushEvent(event, control) {
  assert.deepEqual([event.ref, event.before, event.after, event.sender?.id, event.repository?.full_name],
    [controlRef, controlBase, control, ownerId, repository])
  assert.equal(event.forced, false)
}

function verifyCandidate(data) {
  assert.equal(tree(main), data.sourceMainTree)
  const frozenBytes = gitBytes('show', main + ':' + frozenFile)
  assert.equal(sha256(frozenBytes), data.registrySha256)
  const frozen = JSON.parse(frozenBytes)
  assert.deepEqual([frozen.schemaVersion, frozen.taskId, frozen.approvedBy, frozen.status, frozen.productionBase,
    frozen.migrationCount, frozen.fieldVerified, frozen.releaseAuthority, frozen.industryScope, frozen.approvedManifestSha256, frozen.candidates],
    [1, task, 'Founder', 'APPROVED', production, 0, false, false, ['FOOD'], authorizedManifest, exactCandidates])
  const reader = 'tests/support/fnb-sales-records-frozen-successor.cjs'
  for (const [item, pathHashes, role] of [[exactCandidates[0], data.approvedPathSha256, 'primary'],
                                          [exactCandidates[1], data.standbyPathSha256, 'standby']]) {
    const ref = item.releaseSha
    assert.equal(tree(ref), item.releaseTree)
    assert.deepEqual(parents(ref), [item.projection])
    assert.deepEqual(parents(item.projection), [production])
    for (const source of [item.source, item.readerSource]) git('merge-base', '--is-ancestor', source, main)
    assert.deepEqual(pathHashes, { ...item.productSha256, [reader]: item.readerSha256 })
    assert.deepEqual(paths(production, ref), Object.keys(pathHashes).sort())
    for (const path of Object.keys(pathHashes))
      assert.equal(sha256(gitBytes('show', ref + ':' + path)), pathHashes[path])
    assert.deepEqual(paths(item.priorReleaseSha, ref),
      [reader, 'tests/tablet-order-contract.test.ts'].sort())
    const deploy = JSON.parse(git('show', ref + ':vercel.json')).git.deploymentEnabled
    assert.deepEqual(deploy, { '**': false, main: false, release: true })
    const core = data.core[role]
    assert.match(core.sha256, /^[a-f0-9]{64}$/)
    assert.deepEqual([core.counts.executed, core.counts.passed, core.counts.failed, core.counts.skipped, core.counts.uncollected],
      [111, 110, 1, 0, 0])
  }
  const dispositionBytes = gitBytes('show', main + ':' + dispositionPath)
  assert.equal(sha256(dispositionBytes), data.baselineDispositionSha256)
  const disposition = JSON.parse(dispositionBytes)
  assert.deepEqual([disposition.task_id, disposition.candidates, disposition.production_base, disposition.raw_status,
    disposition.expires_at, disposition.production_deployment_authority, disposition.approved_manifest_sha256],
    [task, expectedDispositions, production, 'BLOCKED', dispositionDeadline, false, authorizedManifest])
  assert(Date.now() < Date.parse(dispositionDeadline), 'exact disposition expired')
  assert.equal(disposition.failures.length, 1)
  const [failure] = disposition.failures
  assert.deepEqual([failure.test_id, failure.fingerprint, failure.attribution, failure.raw_status, failure.release_disposition],
    ['tests/cashier-realtime-integration.test.ts', fingerprint, 'baseline_reproduced', 'FAIL',
      'FOUNDER_APPROVED_EXACT_CANDIDATE_BASELINE_ONLY'])
}

function verifyCheckout() {
  verifyRunner(process.env)
  const control = process.env.GITHUB_SHA
  verifyPushEvent(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')), control)
  assert.equal(git('rev-parse', 'HEAD'), control)
  assert([origin, origin.slice(0, -4)].includes(git('remote', 'get-url', 'origin')))
  assert.equal(git('status', '--porcelain=v1', '--untracked-files=all'), '')
  const names = { main: 'refs/heads/main', release: 'refs/heads/release', staging: stagingRef, backup: backupRef, control: controlRef }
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

async function requireProtectedPr(token) {
  for (const [number, head, merge, scopeRun, cloudRun] of checkedPulls) {
    const get = pathname => request(root + pathname, token)
    const [pr, scope, cloud] = await Promise.all([get('/pulls/' + number), get('/actions/runs/' + scopeRun),
      get('/actions/runs/' + cloudRun)])
    assert.deepEqual([pr.merged, pr.merge_commit_sha, pr.head.sha, pr.base.ref, pr.head.repo?.full_name],
      [true, merge, head, 'main', repository])
    git('merge-base', '--is-ancestor', merge, main)
    for (const [run, path] of [[scope, '.github/workflows/scope-guard.yml'], [cloud, '.github/workflows/cloud-ci.yml']]) {
      assert.deepEqual([run.path, run.repository?.full_name, run.head_sha, run.event, run.status, run.conclusion],
        [path, repository, head, 'pull_request', 'completed', 'success'])
    }
  }
  const [registrationNumber, registrationHead] = checkedPulls.at(-1)
  const reviews = await request(root + '/pulls/' + registrationNumber + '/reviews?per_page=100', token)
  assert(Array.isArray(reviews) && reviews.length < 100, 'incomplete independent review history')
  const finalOwnerReview = reviews.filter(review => review.user?.id === ownerId &&
    ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(review.state)).at(-1)
  assert.deepEqual([finalOwnerReview?.id, finalOwnerReview?.state, finalOwnerReview?.commit_id],
    [ownerApprovalId, 'APPROVED', registrationHead])
  for (const [sha, branch, id] of candidateCloudRuns) {
    const run = await request(root + '/actions/runs/' + id, token)
    assert.deepEqual([run.path, run.repository?.full_name, run.head_sha, run.head_branch, run.event, run.run_attempt,
      run.status, run.conclusion], ['.github/workflows/cloud-ci.yml', repository, sha, branch,
        'workflow_dispatch', 1, 'completed', 'success'])
  }
}

async function verifyRemoteProtection(token) {
  const get = pathname => request(root + pathname, token)
  const [releaseRule, controlRule, activeRelease, activeControl, projected, fallback] = await Promise.all([
    get('/rulesets/26426184'), get('/rulesets/27201182'),
    get('/rules/branches/release'), get('/rules/branches/codex%2Frelease-validator-control'),
    get('/commits/' + candidate), get('/commits/' + standby),
  ])
  verifyRules(releaseRule, controlRule, activeRelease, activeControl)
  for (const host of ['elifekh.com', 'www.elifekh.com']) {
    const result = await fetch('https://' + host + '/api/version', {
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000),
    })
    assert(result.ok, 'production readback failed')
    assert.equal((await result.json()).webSha, production)
  }
  assert.deepEqual([projected.sha, projected.commit?.tree?.sha, projected.parents?.map(parent => parent.sha)],
    [candidate, candidateTree, [product]])
  assert.deepEqual([fallback.sha, fallback.commit?.tree?.sha, fallback.parents?.map(parent => parent.sha)],
    [standby, exactCandidates[1].releaseTree, [standbyProjection]])
}

function verifySelective(data, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'tablet-handoff-rebound-trusted-main')
  if (prepare) git('worktree', 'add', '--detach', trusted, main)
  assert.equal(git('-C', trusted, 'rev-parse', 'HEAD'), main)
  assert.equal(git('-C', trusted, 'status', '--porcelain=v1', '--untracked-files=all'), '')
  for (const [record, stage, label] of [[data.releaseRecord, stagingRef, 'primary'], [data.standbyRecord, backupRef, 'standby']]) {
    const recordFile = resolve(process.env.RUNNER_TEMP, 'tablet-handoff-rebound-' + label + '.json')
    const bytes = JSON.stringify(record) + '\n'
    if (prepare) writeFileSync(recordFile, bytes, { flag: 'wx', mode: 0o600 })
    assert.equal(readFileSync(recordFile, 'utf8'), bytes)
    const result = execFileSync('/bin/bash', ['scripts/check-selective-release.sh',
      '--record', recordFile, '--production', production, '--trusted-ref', 'origin/main',
      '--release-ref', 'refs/remotes/origin/' + stage.slice(11)],
      { cwd: trusted, env: gitEnv, timeout: 60000, encoding: 'utf8' })
    assert(result.startsWith('AUTHORIZED_SELECTIVE_RELEASE: PASS\n'))
    console.log(result.split('\n').slice(0, 5).join('\n'))
    const checkout = resolve(process.env.RUNNER_TEMP, 'tablet-handoff-rebound-' + label + '-frozen')
    if (prepare) git('worktree', 'add', '--detach', checkout, record.releaseSha)
    assert.equal(git('-C', checkout, 'rev-parse', 'HEAD'), record.releaseSha)
    const checked = execFileSync(process.execPath, ['-e',
      'const verify = require("./tests/support/fnb-sales-records-frozen-successor.cjs"); ' +
      'console.log(JSON.stringify(verify.readFnbSalesRecordsFrozenSuccessor(process.cwd())))'
    ], { cwd: checkout, env: gitEnv, timeout: 60000, encoding: 'utf8' })
    assert.deepEqual(JSON.parse(checked), {
      cashierHash: sha256(gitBytes('show', production + ':app/cashier/page.tsx')),
      recordsHash: sha256(gitBytes('show', production + ':app/records/page.tsx')),
    })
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
  const expires = new Date(Math.min(issued + 45 * 60 * 1000, Date.parse(dispositionDeadline))).toISOString()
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
