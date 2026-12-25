import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { verifyRules, verifyRunner } from './fnb-exact-selective.mjs'

// ES-DINE-IN-TABLE-TRANSFER-01: exact selective release of the one reviewed release-projection source commit
// (PR #262, Desktop dine-in table transfer) cherry-picked (-x) onto the exact Production base. Same binding
// pattern as es-dine-in-table-transfer-exact-selective; the feature PR changes 15 sealed paths, of which the
// nine product and doc paths are released.
const repository = 'jasonmino-ops/light-ops-assistant'
const origin = 'https://github.com/' + repository + '.git'
const root = '/repos/' + repository
const context = 'eshop/selective-release-validator'
const controlRef = 'refs/heads/codex/release-validator-control'
const stagingRef = 'refs/heads/candidate/es-dine-in-table-transfer-01-production'
const task = 'ES-DINE-IN-TABLE-TRANSFER-01'
const rules = '.github/release-validator/es-dine-in-table-transfer-exact-selective.json'
const scopeFile = 'docs/change-gates/exceptions/' + task + '.json'
const recordFile = 'docs/releases/' + task + '.json'
const productPaths = ['app/api/dine-in/sessions/[id]/transfer/route.ts',
  'app/desktop/dine-in/components/DiningMealBill.tsx',
  'app/desktop/dine-in/components/DiningTransferDialog.tsx',
  'app/desktop/dine-in/page.tsx',
  'docs/designs/ES-DINE-IN-TABLE-TRANSFER-01.md',
  'lib/dine-in/commands.ts',
  'lib/dine-in/history.ts',
  'lib/dine-in/transfer-i18n.ts',
  'tests/dine-in-transfer-ui.spec.ts'].sort()
const featurePaths = ['app/api/dine-in/sessions/[id]/transfer/route.ts',
  'app/desktop/dine-in/components/DiningMealBill.tsx',
  'app/desktop/dine-in/components/DiningTransferDialog.tsx',
  'app/desktop/dine-in/page.tsx',
  'docs/designs/ES-DINE-IN-TABLE-TRANSFER-01.md',
  'lib/dine-in/commands.ts',
  'lib/dine-in/history.ts',
  'lib/dine-in/transfer-i18n.ts',
  'scripts/test/fnb-frozen-continuity.test.cjs',
  'tests/dine-in-m1-contract.test.ts',
  'tests/dine-in-m1-db.test.ts',
  'tests/dine-in-transfer-ui.spec.ts',
  'tests/support/fnb-frozen-continuity.cjs',
  'tests/support/fnb-sales-records-frozen-successor.cjs',
  'tests/tablet-order-document.test.ts'].sort()
const appId = 5590705, installationId = 178077967, creatorId = 351820557
export const binding = Object.freeze({
  production: '2d776de50a4ac5cffc52aaf7a489a79c637bca69',
  source: '1b052a6982c55b62801c726c05beb3cdd08d2bf7',
  sourceParent: '2fccc8036ef414bbd17f49b7b2458296fe85c722',
  candidate: '00089637ecc2349ed250d6f7b19fa792e3fdd1ba',
  candidateTree: 'f2687de8739524b29c76ca0ea0bdf015db5df3f8',
  controlBase: '0a3bcf071ae9444dcc0fd0d58924ff7adb5bc82b',
  main: 'c19d3559716edb000147a58708f422ba99b176c3',
  mainTree: '9872705980b70f9b30140bcefc4a48dfa4d965cf',
  sourceMainSha: 'e2be8b35b78c10e1e7440dacb80fa6102d40f8b1',
  manifestSha256: '356ffc787b73a016da6ce0d0d44d76c1f7a8e90aa311bfd0cfa8e53e9b70ae06',
  fingerprint: '1a67d19aae555f7f69ce9f72f95222692752d7e8e6d1afd09c681bb76190043c',
})
const { production, source, sourceParent, candidate, candidateTree, controlBase, main, mainTree, sourceMainSha,
  manifestSha256, fingerprint } = binding
// Protected PRs on main: #261 registered the frozen successor and exact-hash exception, #262 merged the
// feature with the release-projection source, #263 added the release record and evidence and closed the
// exception. All three were opened by eshop-engineer and approved by the CODEOWNER. Live main may only add
// commits on top.
export const checkedPulls = Object.freeze([
  Object.freeze({ number: 261, branch: 'claude/es-dine-in-table-transfer-01-registration', head: '661863365dd91e2d4cc45fe243af49c60a339155',
    merge: 'a43d2610d2ceed50b2890839f0c618d03abe9aec', scopeRun: 51830616792, cloudRun: 51830616754 }),
  Object.freeze({ number: 262, branch: 'claude/es-dine-in-table-transfer-01', head: 'bc2494ac7d2e0170618a5a4bb8b0d9f0e2829b7f',
    merge: 'e2be8b35b78c10e1e7440dacb80fa6102d40f8b1', scopeRun: 51832750361, cloudRun: 51832750401 }),
  Object.freeze({ number: 263, branch: 'claude/es-dine-in-table-transfer-01-release-record', head: 'f5238e89580d7b27fb801c4dcf824a592bdf0e3b',
    merge: 'c19d3559716edb000147a58708f422ba99b176c3', scopeRun: 51834285000, cloudRun: 51834285017 }),
])
const fixPull = checkedPulls[1]
const controlPaths = [
  rules,
  '.github/release-validator/es-dine-in-table-transfer-exact-selective.mjs',
  '.github/release-validator/es-dine-in-table-transfer-exact-selective.test.mjs',
  '.github/workflows/es-dine-in-table-transfer-exact-selective-release.yml',
].sort()
const gitEnv = {
  PATH: process.env.PATH, LC_ALL: 'C', GIT_NO_REPLACE_OBJECTS: '1',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0',
}
const gitBytes = (...args) => execFileSync('git', ['-c', 'core.fsmonitor=false', ...args],
  { env: gitEnv, timeout: 60_000, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 })
const git = (...args) => gitBytes(...args).toString().trim()
const tree = ref => git('rev-parse', ref + '^{tree}')
const parents = ref => git('show', '-s', '--format=%P', ref).split(' ')
const paths = (a, b) => gitBytes('-c', 'core.quotepath=off', 'diff', '--no-renames', '--name-only', '-z', a, b)
  .toString().split('\0').filter(Boolean).sort()
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const preImage = (ref, file) => git('ls-tree', ref, '--', file) === '' ? 'ABSENT' : sha256(gitBytes('show', ref + ':' + file))

export function readManifest(bytes) {
  assert.equal(sha256(bytes), manifestSha256)
  const data = JSON.parse(bytes)
  const { releaseRecord: r, evidenceSha256, approvedPathSha256, coreEvidence, liveVercelBaseline } = data
  assert.equal(r.releaseId, task)
  assert.deepEqual(r.taskIds, [task])
  assert.equal(r.baseProductionSha, production)
  assert.equal(r.releaseSha, candidate)
  assert.equal(r.sourceMainSha, sourceMainSha)
  assert.deepEqual(r.includedSourceCommits, [source])
  assert.equal(r.founderAuthorization.status, 'APPROVED')
  assert.equal(r.founderAuthorization.approvedBy, 'Founder')
  assert.deepEqual(r.founderAuthorization.includedSourceCommits, [source])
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
  { hostname: 'elifekh.com', id: 'dpl_6HSP4p7x5KecsMgNVi9esx1oBgCG', sha: production, readyState: 'READY', target: 'production', ref: 'release' })
  assert.match(liveVercelBaseline.observedAt, /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z$/)
  for (const name of ['founder-release-instruction.txt', 'live-vercel-baseline.json', 'selective-rehearsal.log',
    'pre-release-lineage-2d776de50.log', 'candidate-build.log', 'candidate-core.log', 'baseline-core.log', 'core-subtest-diff.txt', 'independent-review.md']) {
    assert.match(evidenceSha256[name], /^[a-f0-9]{64}$/, name)
  }
  assert.equal(coreEvidence.production.head, production)
  assert.equal(coreEvidence.candidate.head, candidate)
  assert.equal(coreEvidence.candidate.executed, coreEvidence.production.executed)
  assert.deepEqual(coreEvidence.candidateOnlyFailures, [])
  assert.deepEqual(coreEvidence.production.failed, coreEvidence.candidate.failed)
  assert.equal(data.releaseFingerprint, fingerprint)
  assert.deepEqual(Object.keys(approvedPathSha256).sort(), productPaths)
  assert(Object.values(approvedPathSha256).every(digest => /^[a-f0-9]{64}$/.test(digest)))
  return data
}

export function verifyRefs(refs, control) {
  assert.match(control, /^[0-9a-f]{40}$/)
  assert.deepEqual(refs, { main, release: production, staging: candidate, control })
}

export function verifyRun(run, pull, kind) {
  const id = kind === 'scope' ? pull.scopeRun : pull.cloudRun
  const path = kind === 'scope' ? '.github/workflows/scope-guard.yml' : '.github/workflows/cloud-ci.yml'
  assert.equal(run.id, id)
  assert.equal(run.path, path)
  assert.equal(run.event, 'pull_request')
  assert.equal(run.repository?.full_name, repository)
  assert.equal(run.head_sha, pull.head)
  assert.equal(run.head_branch, pull.branch)
  assert.equal(run.status, 'completed')
  assert.equal(run.conclusion, 'success')
}

export function verifyPull(pr, pull) {
  assert.equal(pr.number, pull.number)
  assert.equal(pr.merged, true)
  assert.equal(pr.merge_commit_sha, pull.merge)
  assert.equal(pr.head.sha, pull.head)
  assert.equal(pr.base.ref, 'main')
  assert.equal(pr.head.ref, pull.branch)
  assert.equal(pr.head.repo?.full_name, repository)
  assert.equal(pr.user?.login, 'eshop-engineer')
}

function verifyCheckout() {
  verifyRunner(process.env)
  const control = process.env.GITHUB_SHA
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
  assert.equal(tree(main), mainTree)
  // Every protected PR merge is in live main, in order; the fix merge is the source-main ancestor chain.
  for (const pull of checkedPulls) git('merge-base', '--is-ancestor', pull.merge, main)
  git('merge-base', '--is-ancestor', sourceMainSha, main)
  git('merge-base', '--is-ancestor', source, sourceMainSha)
  // PR #262 shape: merge(prBase = #261 merge, prHead); prHead = merge(source, prBase) bringing main into the branch.
  assert.deepEqual(parents(fixPull.merge), [checkedPulls[0].merge, fixPull.head])
  assert.deepEqual(parents(fixPull.head), [source, checkedPulls[0].merge])
  assert.deepEqual(parents(source), [sourceParent])
  assert.equal(tree(fixPull.head), tree(fixPull.merge))
  assert.deepEqual(paths(sourceParent, source), productPaths)
  assert.deepEqual(paths(checkedPulls[0].merge, fixPull.merge), featurePaths)
  assert(productPaths.every(path => featurePaths.includes(path)))
  // Release chain: exact Production parent, one cherry-pick -x of the source, same paths, same tree as reviewed.
  assert.deepEqual(parents(candidate), [production])
  assert.equal(tree(candidate), candidateTree)
  assert.deepEqual(paths(production, candidate), productPaths)
  const trailers = git('show', '-s', '--format=%B', candidate).split('\n').filter(line => line.startsWith('(cherry picked from commit '))
  assert.deepEqual(trailers, ['(cherry picked from commit ' + source + ')'])
  const manifest = readManifest(gitBytes('show', control + ':' + rules))
  for (const [file, digest] of Object.entries(manifest.approvedPathSha256)) {
    for (const ref of [source, fixPull.head, main, candidate]) {
      assert.equal(sha256(gitBytes('show', ref + ':' + file)), digest, file)
    }
    // Projection invariant: Production holds the pre-fix version, so the release delta equals the fix delta.
    // New files are absent from both; existing files must hold the same pre-change bytes.
    assert.equal(preImage(production, file), preImage(sourceParent, file), file)
  }
  // The task-scoped exception on live main is CLOSED on the fix merge with the same exact hashes.
  const scope = JSON.parse(gitBytes('show', main + ':' + scopeFile))
  assert.equal(scope.taskId, task)
  assert.equal(scope.status, 'CLOSED')
  assert.equal(scope.featureMergeCommitSha, fixPull.merge)
  assert.deepEqual(scope.authorizedPaths.slice().sort(), featurePaths)
  for (const [file, digest] of Object.entries(manifest.approvedPathSha256)) assert.equal(scope.authorizedPathSha256[file], digest, file)
  for (const file of featurePaths) assert.equal(sha256(gitBytes('show', fixPull.merge + ':' + file)), scope.authorizedPathSha256[file], file)
  // The committed release record on live main is the manifest's record.
  assert.deepEqual(JSON.parse(gitBytes('show', main + ':' + recordFile)), manifest.releaseRecord)
  const deploy = JSON.parse(git('show', candidate + ':vercel.json')).git.deploymentEnabled
  assert.deepEqual(deploy, { '**': false, main: false, release: true })
  return manifest.releaseRecord
}

async function requirePrEvidence(token) {
  for (const pull of checkedPulls) {
    const get = pathname => request(root + pathname, token)
    const [pr, scope, cloud] = await Promise.all([get('/pulls/' + pull.number),
      get('/actions/runs/' + pull.scopeRun), get('/actions/runs/' + pull.cloudRun)])
    verifyPull(pr, pull)
    verifyRun(scope, pull, 'scope')
    verifyRun(cloud, pull, 'cloud')
  }
}

function verifySelective(record, prepare) {
  const trusted = resolve(process.env.RUNNER_TEMP, 'es-dine-in-table-transfer-trusted-main')
  const file = resolve(process.env.RUNNER_TEMP, 'es-dine-in-table-transfer-selective-record.json')
  const recordBytes = JSON.stringify(record) + '\n'
  if (prepare) {
    git('worktree', 'add', '--detach', trusted, main)
    writeFileSync(file, recordBytes, { flag: 'wx', mode: 0o600 })
  }
  assert.equal(readFileSync(file, 'utf8'), recordBytes)
  assert.equal(git('-C', trusted, 'rev-parse', 'HEAD'), main)
  assert.equal(git('-C', trusted, 'status', '--porcelain=v1', '--untracked-files=all'), '')
  const result = execFileSync('/bin/bash', ['scripts/check-selective-release.sh',
    '--record', file, '--production', production, '--trusted-ref', 'origin/main',
    '--release-ref', candidate], { cwd: trusted, env: gitEnv, timeout: 60_000, encoding: 'utf8' })
  assert(result.startsWith('AUTHORIZED_SELECTIVE_RELEASE: PASS\n'))
  console.log(result.split('\n').slice(0, 5).join('\n'))
}

function contextEntries(page) {
  assert(Array.isArray(page) && page.length < 100, 'incomplete status history')
  return page.filter(status => status.context === context)
}

export async function issueOnce({ sha, runId, readStatuses, revalidate, postStatus,
  now = Date.now, wait = ms => new Promise(done => setTimeout(done, ms)), log = console.log }) {
  assert.equal(sha, candidate)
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
  const [releaseRule, controlRule, activeRelease, activeControl, projected] = await Promise.all([
    get('/rulesets/26426184'), get('/rulesets/27201182'),
    get('/rules/branches/release'), get('/rules/branches/codex%2Frelease-validator-control'),
    get('/commits/' + candidate),
  ])
  verifyRules(releaseRule, controlRule, activeRelease, activeControl)
  assert.equal(projected.sha, candidate)
  assert.equal(projected.commit?.tree?.sha, candidateTree)
  assert.deepEqual(projected.parents?.map(parent => parent.sha), [production])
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
