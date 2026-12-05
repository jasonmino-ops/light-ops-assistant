import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { binding, checkManifestData, issueOnce, readManifest, runPaths, verifyCloud, verifyMainProtection, verifyRefs } from './lf01a-exact-selective.mjs'

const manifest = readFileSync(new URL('./lf01a-exact-selective.json', import.meta.url))
const control = 'a'.repeat(40)
const refs = { main: 'c'.repeat(40), release: binding.production, staging: binding.candidate, control }
const [scopeRun, cloudRun] = [...runPaths.keys()]
const cloud = {
  id: cloudRun,
  path: '.github/workflows/cloud-ci.yml',
  event: 'pull_request',
  repository: { full_name: 'jasonmino-ops/light-ops-assistant' },
  head_sha: binding.prHead,
  head_branch: 'codex/es-industry-category-ops-01-prod-source-admission',
  status: 'completed',
  conclusion: 'success',
}

test('only the exact Founder record and reviewed evidence manifest are accepted', () => {
  const expected = readManifest(manifest)
  assert.equal(expected.releaseRecord.releaseSha, binding.candidate)
  assert.equal(expected.releaseRecord.sourceMainSha, binding.main)
  assert.equal(expected.admission.head, binding.prHead)
  assert.throws(() => readManifest(Buffer.concat([manifest, Buffer.from(' ')])))
  checkManifestData(structuredClone(expected))
  expected.releaseRecord.founderAuthorization.status = 'PENDING'
  assert.throws(() => checkManifestData(expected), /PENDING|APPROVED/)
})

test('CORE, type-check, task-test and browser carry-over evidence must match exactly', () => {
  const base = readManifest(manifest)
  for (const mutate of [
    d => { d.releaseRecord.releaseExecutionAuthorized = false },
    d => { d.coreEvidence.candidate.environment = 'FAIL'; d.coreEvidence.production.environment = 'FAIL' },
    d => { d.coreEvidence.candidate.known_environment_blocked = 1; d.coreEvidence.production.known_environment_blocked = 1 },
    d => { d.coreEvidence.candidate.recovered = 0 },
    d => { d.coreEvidence.candidateOnlyFailures = ['tests/business-type-ops/static.test.cjs'] },
    d => { d.coreEvidence.productionFailingFiles = d.coreEvidence.productionFailingFiles.slice(1) },
    d => { const [file] = d.coreEvidence.failingFiles; d.coreEvidence.matchingFailureAssertions[file].candidate.firstError[0] += ' (different)' },
    d => { const f = d.coreEvidence.matchingFailureAssertions['tests/tablet-order-document.test.ts'].candidate
      f.failedSubtests.push('✖ a candidate-only failure after the first one'); f.counters.fail += 1; f.counters.pass -= 1 },
    d => { d.coreEvidence.matchingFailureAssertions['tests/tablet-order-document.test.ts'].candidate.passedChecks -= 1 },
    d => { delete d.coreEvidence.matchingFailureAssertions[d.coreEvidence.failingFiles[0]] },
    d => { d.coreEvidence.trustedMain.summary.fail = 4 },
    d => { d.coreEvidence.trustedMain.summary.environment = 'BLOCKED' },
    d => { d.coreEvidence.trustedMain.head = 'b'.repeat(40) },
    d => { d.coreEvidence.trustedMain.failingFiles = [...d.coreEvidence.trustedMain.failingFiles, 'tests/business-type-ops/static.test.cjs'].sort() },
    d => { const [file] = d.coreEvidence.trustedMain.failingFiles; d.coreEvidence.trustedMain.failureAssertions[file].failedSubtests.push('✖ app/settings/page.tsx renders') },
    d => { d.coreEvidence.trustedMain.passingFiles = d.coreEvidence.trustedMain.passingFiles.filter(f => !f.includes('cashier-realtime-integration')) },
    d => { d.coreEvidence.trustedMain.passingFiles = d.coreEvidence.trustedMain.passingFiles.filter(f => !f.includes('settings-center-static')) },
    d => { d.browserEvidenceCarryover.settingsBrowser.failed = 1 },
    d => { d.browserEvidenceCarryover.hermeticBrowser.passed = 79 },
    d => { d.browserEvidenceCarryover.hermeticBrowser.failedTests[0] = '[chromium] › tests/settings-center-browser.spec.ts:1:1 › x' },
    d => { d.residualRisks = [] },
    d => { d.tscEvidence.candidate = [...d.tscEvidence.candidate, 'app/settings/page.tsx(1,1): error TS2322: x'] },
    d => { d.tscEvidence.candidate = ['app/settings/page.tsx(1,1): error TS2322: x']; d.tscEvidence.production = d.tscEvidence.candidate },
    d => { d.taskTests.db.fail = 1 },
    d => { d.taskTests.static = d.taskTests.static.slice(1) },
    d => { d.browserEvidenceCarryover.approvedPathsIdentical = false },
    d => { d.browserEvidenceCarryover.importClosureHits = [['app/settings/page.tsx', 'lib/merchant-config.ts']] },
    d => { d.browserEvidenceCarryover.baseChangedPaths = [...d.browserEvidenceCarryover.baseChangedPaths, 'app/settings/page.tsx'] },
    d => { delete d.evidenceSha256['browser-evidence-carryover.txt'] },
  ]) {
    const copy = structuredClone(base)
    mutate(copy)
    assert.throws(() => checkManifestData(copy), String(mutate))
  }
})

test('release, staging and control refs are pinned exactly; main must be a full SHA', () => {
  verifyRefs(refs, control)
  for (const key of ['release', 'staging', 'control']) {
    assert.throws(() => verifyRefs({ ...refs, [key]: null }, control))
    assert.throws(() => verifyRefs({ ...refs, [key]: 'b'.repeat(40) }, control))
  }
  assert.throws(() => verifyRefs({ ...refs, main: null }, control))
  assert.throws(() => verifyRefs({ ...refs, main: 'main' }, control))
})

test('only the exact successful admission PR check runs qualify', () => {
  verifyCloud(cloud)
  verifyCloud({ ...cloud, id: scopeRun, path: '.github/workflows/scope-guard.yml' })
  for (const delta of [
    { conclusion: 'failure' }, { status: 'in_progress' }, { id: 1 },
    { event: 'push' }, { head_sha: binding.candidate }, { path: '.github/workflows/scope-guard.yml' },
    { head_branch: 'main' }, { repository: { full_name: 'someone-else/light-ops-assistant' } },
  ]) assert.throws(() => verifyCloud({ ...cloud, ...delta }))
})

test('main must stay deletion and non-fast-forward protected without bypass', () => {
  const rule = { id: 28676122, enforcement: 'active', target: 'branch', conditions: { ref_name: { include: ['refs/heads/main'] } },
    updated_at: '2026-12-05T04:14:32.244+07:00',
    bypass_actors: [], rules: ['deletion', 'non_fast_forward', 'pull_request', 'required_status_checks'].map(type => ({ type })) }
  verifyMainProtection(rule)
  const { bypass_actors, ...appView } = rule
  verifyMainProtection(appView)
  assert.throws(() => verifyMainProtection({ ...rule, updated_at: '2026-12-06T00:00:00Z' }))
  assert.throws(() => verifyMainProtection({ ...appView, updated_at: undefined }))
  assert.throws(() => verifyMainProtection({ ...rule, enforcement: 'evaluate' }))
  assert.throws(() => verifyMainProtection({ ...rule, bypass_actors: [{ actor_id: 5 }] }))
  assert.throws(() => verifyMainProtection({ ...rule, rules: rule.rules.filter(item => item.type !== 'non_fast_forward') }))
  assert.throws(() => verifyMainProtection({ ...rule, conditions: { ref_name: { include: ['~ALL'] } } }))
})

function issuance() {
  const issued = Date.UTC(2026, 11, 4)
  let latest
  let posts = 0
  const args = {
    sha: binding.candidate,
    runId: '120',
    now: () => issued,
    wait: async () => {},
    log: () => {},
    readStatuses: async () => latest ? [latest] : [],
    revalidate: async () => {},
    postStatus: async body => {
      posts++
      latest = { ...body, id: 17, created_at: new Date(issued).toISOString(),
        creator: { id: 351820557, login: 'e-shop-release-validator[bot]' } }
      return { id: 17 }
    },
  }
  return { args, getLatest: () => latest, getPosts: () => posts, issued }
}

test('one original App status is read back with the candidate approval hash and time limit', async () => {
  const f = issuance()
  assert.equal(await issueOnce(f.args), 17)
  const status = f.getLatest()
  assert.equal(status.context, 'eshop/selective-release-validator')
  assert.match(status.description, new RegExp(binding.manifestSha256 + '$'))
  const target = new URL(status.target_url)
  const params = new URLSearchParams(target.hash.slice(1))
  assert.equal(params.get('record'), binding.manifestSha256)
  assert.equal(params.get('main'), binding.main)
  assert.equal(Date.parse(params.get('expires')), f.issued + 45 * 60 * 1000)
  await assert.rejects(issueOnce(f.args), /existing status/)
  assert.equal(f.getPosts(), 1)
})

test('wrong candidate, bad run ID or changed refs fail before POST', async () => {
  const f = issuance()
  await assert.rejects(issueOnce({ ...f.args, sha: binding.source }))
  await assert.rejects(issueOnce({ ...f.args, runId: '120-override' }))
  await assert.rejects(issueOnce({ ...f.args, revalidate: async () => { throw new Error('changed ref') } }))
  assert.equal(f.getPosts(), 0)
})

test('status respects the prior bounded issuance window and expired authority prevents POST', async () => {
  const remaining = issuance()
  const cutoff = remaining.issued + 25000
  await issueOnce({ ...remaining.args, validUntil: cutoff })
  const target = new URL(remaining.getLatest().target_url)
  assert.equal(Date.parse(new URLSearchParams(target.hash.slice(1)).get('expires')), cutoff)
  const expired = issuance()
  await assert.rejects(issueOnce({ ...expired.args, validUntil: expired.issued }), /expired exact failure disposition/)
  assert.equal(expired.getPosts(), 0)
})

test('uncertain POST, wrong App, duplicate, missing and expired readback fail closed', async () => {
  for (const mutate of [
    (args) => {
      const post = args.postStatus
      args.postStatus = async body => { await post(body); throw new Error('response lost') }
    },
    (args, f) => { args.readStatuses = async () => f.getLatest() ? [{ ...f.getLatest(), id: 18 }] : [] },
    (args, f) => { args.readStatuses = async () => f.getLatest() ? [{ ...f.getLatest(), creator: { id: 18 } }] : [] },
    (args, f) => { args.readStatuses = async () => f.getLatest() ? [f.getLatest(), f.getLatest()] : [] },
    (args) => { args.readStatuses = async () => [] },
    (args, f) => { args.now = () => f.getLatest() ? f.issued + 46 * 60 * 1000 : f.issued },
  ]) {
    const f = issuance()
    mutate(f.args, f)
    await assert.rejects(issueOnce(f.args))
    assert.equal(f.getPosts(), 1)
  }
})
