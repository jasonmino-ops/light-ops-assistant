'use strict'
// Includes focused negative tests for the observation-only print/recovery input proofs.
const assert = require('node:assert/strict')
const test = require('node:test')
const { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, dirname, resolve } = require('node:path')
const { execFileSync } = require('node:child_process')
const { BASELINE, readUnchangedProductBaseline } = require('./unchanged-product-baseline.cjs')

const source = process.env.ES_FROZEN_PROPOSAL_SOURCE || resolve(__dirname, '../..')

const { PRINT_SOURCE_BASELINE, readPrintProtectedSourceBaseline } = require('./print-protected-source-baseline.cjs')
const { RECORD: RECOVERY_INPUT_RECORD, RECOVERY_PATHS, readLocalFirstRecoveryInputs } = require('./local-first-recovery-inputs.cjs')
function printFixture() { const f = fixture(PRINT_SOURCE_BASELINE); return { ...f, dir: require('node:fs').realpathSync(f.dir) } }
test('protected print source proof checks HEAD, index, raw bytes, modes and symlinks without a release grant', () => {
  const f = printFixture(), path = 'app/cashier/page.tsx'
  try {
    const proof = readPrintProtectedSourceBaseline(f.dir)
    assert.ok(proof)
    assert.equal(Object.hasOwn(proof, 'corePaths'), false)
    assert.equal(Object.hasOwn(proof, 'releaseAuthority'), false)
    const original = readFileSync(join(f.dir, path))
    f.write(path, Buffer.concat([original, Buffer.from('\n// unauthorized raw source\n')]))
    assert.equal(readPrintProtectedSourceBaseline(f.dir), null)
    f.git('add', path); f.write(path, original)
    assert.equal(readPrintProtectedSourceBaseline(f.dir), null, 'restoring raw source cannot hide staged mutation')
    f.git('commit', '--quiet', '-m', 'isolated unauthorized source')
    assert.equal(readPrintProtectedSourceBaseline(f.dir), null, 'restoring raw source cannot hide committed mutation')
    f.git('reset', '--hard', PRINT_SOURCE_BASELINE)
    f.git('update-index', '--chmod=+x', path)
    assert.equal(readPrintProtectedSourceBaseline(f.dir), null)
    f.git('reset', '--hard', PRINT_SOURCE_BASELINE)
    require('node:fs').chmodSync(join(f.dir, path), 0o755)
    assert.equal(readPrintProtectedSourceBaseline(f.dir), null)
    require('node:fs').chmodSync(join(f.dir, path), 0o644)
    rmSync(join(f.dir, path)); symlinkSync(join(f.dir, 'package.json'), join(f.dir, path))
    assert.equal(readPrintProtectedSourceBaseline(f.dir), null)
  } finally { f.cleanup() }
})
test('protected source proof rejects hidden index flags, replaced refs, missing trusted ancestry and Git config injection', () => {
  const f = printFixture(), path = 'app/records/page.tsx'
  try {
    f.git('update-index', '--assume-unchanged', path)
    assert.equal(readPrintProtectedSourceBaseline(f.dir), null)
    f.git('update-index', '--no-assume-unchanged', path)
    f.git('config', 'filter.fixture.clean', 'must-not-run')
    assert.equal(readPrintProtectedSourceBaseline(f.dir), null)
    f.git('config', '--unset', 'filter.fixture.clean')
    f.git('replace', PRINT_SOURCE_BASELINE, BASELINE)
    assert.equal(readPrintProtectedSourceBaseline(f.dir), null)
    f.git('replace', '-d', PRINT_SOURCE_BASELINE)
    f.git('update-ref', 'refs/remotes/origin/main', BASELINE)
    assert.equal(readPrintProtectedSourceBaseline(f.dir), null)
  } finally { f.cleanup() }
})
test('exact recovery test inputs bind every changed layer and unchanged payment input, never a task grant', () => {
  const f = printFixture()
  try {
    for (const path of [...RECOVERY_PATHS, RECOVERY_INPUT_RECORD]) f.write(path, readFileSync(join(source, path)))
    const proof = readLocalFirstRecoveryInputs(f.dir)
    assert.ok(proof, 'exact synthetic candidate must verify')
    assert.equal(proof.currentPaymentContractKind, 'CROSS_DEVICE_V1')
    assert.equal(Object.hasOwn(proof, 'corePaths'), false)
    assert.equal(Object.hasOwn(proof, 'releaseAuthority'), false)
    const paymentDir = join(f.dir, 'app/api/payments')
    const external = mkdtempSync(join(tmpdir(), 'es-same-input-parent-'))
    try {
      require('node:fs').cpSync(paymentDir, external, { recursive: true })
      rmSync(paymentDir, { recursive: true }); symlinkSync(external, paymentDir, 'dir')
      assert.ok(readPrintProtectedSourceBaseline(f.dir), 'UI blobs remain unchanged')
      assert.equal(readLocalFirstRecoveryInputs(f.dir), null, 'same-byte payment parent symlink is not a regular input tree')
      rmSync(paymentDir); require('node:fs').cpSync(external, paymentDir, { recursive: true })
      assert.ok(readLocalFirstRecoveryInputs(f.dir))
    } finally { rmSync(external, { recursive: true, force: true }) }
    const payment = 'app/api/payments/[paymentId]/confirm/route.ts'
    const paymentBytes = readFileSync(join(f.dir, payment))
    f.write(payment, Buffer.concat([paymentBytes, Buffer.from('\n// unreviewed payment change\n')]))
    assert.equal(readLocalFirstRecoveryInputs(f.dir), null)
    f.write(payment, paymentBytes)
    const recovery = 'lib/v3-legacy-seven/clean-start.ts', approved = readFileSync(join(f.dir, recovery))
    f.write(recovery, Buffer.concat([approved, Buffer.from('\n// unsealed recovery edit\n')]))
    assert.equal(readLocalFirstRecoveryInputs(f.dir), null)
    const originalRecord = readFileSync(join(f.dir, RECOVERY_INPUT_RECORD))
    const resealed = JSON.parse(originalRecord)
    resealed.pathsSha256[recovery] = require('node:crypto').createHash('sha256').update(readFileSync(join(f.dir, recovery))).digest('hex')
    f.write(RECOVERY_INPUT_RECORD, JSON.stringify(resealed))
    assert.equal(readLocalFirstRecoveryInputs(f.dir), null, 'coordinated source+manifest reseal cannot change reviewed input identity')
    f.git('add', recovery, RECOVERY_INPUT_RECORD)
    assert.equal(readLocalFirstRecoveryInputs(f.dir), null)
    f.write(RECOVERY_INPUT_RECORD, originalRecord)
    f.git('add', recovery); f.write(recovery, approved)
    assert.equal(readLocalFirstRecoveryInputs(f.dir), null)
    f.git('commit', '--quiet', '-m', 'unsealed isolated candidate layer')
    assert.equal(readLocalFirstRecoveryInputs(f.dir), null)
    f.git('reset', '--hard', PRINT_SOURCE_BASELINE)
    for (const path of [...RECOVERY_PATHS, RECOVERY_INPUT_RECORD]) f.write(path, readFileSync(join(source, path)))
    f.write('lib/unapproved-recovery-extra.ts', 'export const unexpected = true\n')
    assert.equal(readLocalFirstRecoveryInputs(f.dir), null)
    rmSync(join(f.dir, 'lib/unapproved-recovery-extra.ts'))
    const record = JSON.parse(readFileSync(join(f.dir, RECOVERY_INPUT_RECORD)))
    record.releaseAuthority = true
    f.write(RECOVERY_INPUT_RECORD, JSON.stringify(record))
    assert.equal(readLocalFirstRecoveryInputs(f.dir), null)
    f.write(RECOVERY_INPUT_RECORD, originalRecord)
    f.git('add', ...RECOVERY_PATHS, RECOVERY_INPUT_RECORD)
    f.git('commit', '--quiet', '-m', 'exact isolated recovery inputs')
    assert.ok(readLocalFirstRecoveryInputs(f.dir))
    const exactHead = f.git('rev-parse', 'HEAD')
    f.git('update-ref', 'refs/remotes/origin/main', exactHead)
    assert.ok(readLocalFirstRecoveryInputs(f.dir), 'same exact inputs remain valid when merged')
    // Match the existing release controller's dependency layout: a real cache
    // directory with linked entries, rather than an untracked root symlink.
    mkdirSync(join(f.dir, 'node_modules'))
    for (const name of require('node:fs').readdirSync(join(source, 'node_modules')))
      symlinkSync(join(source, 'node_modules', name), join(f.dir, 'node_modules', name))
    execFileSync(process.execPath, ['--import', 'tsx', 'tests/cashier-realtime-integration.test.ts'], {
      cwd: f.dir, env: { ...process.env, NODE_ENV: 'test' }, timeout: 60000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024,
    })
    for (const path of [recovery, 'app/api/ops/tenants/[tenantId]/stores/[storeId]/v3-print-control-plane/finalization.ts']) {
      const raw = readFileSync(join(f.dir, path))
      f.git('rm', '--', path); f.write(path, raw)
      assert.equal(readLocalFirstRecoveryInputs(f.dir), null, 'restored raw cannot hide a staged deletion')
      f.git('commit', '--quiet', '-m', 'isolated deletion')
      assert.equal(readLocalFirstRecoveryInputs(f.dir), null, 'restored raw cannot hide a committed deletion')
      f.git('reset', '--hard', exactHead)
    }
  } finally { f.cleanup() }
})
const OWN_OBSERVATION='docs/change-gates/evidence/ES-ENGINEERING-GOVERNANCE-EFFECTIVENESS-01/observation.json'
const OTHER_OBSERVATION='docs/change-gates/evidence/ES-PRINT-DEVICE-TAKEOVER/observation.json'
const observation = taskId => JSON.stringify({recordType:'OBSERVATION_ONLY',taskId,observation:'isolated test fixture; no authorization effect'})+'\n'
function fixture(revision = BASELINE) {
  const dir = mkdtempSync(join(tmpdir(), 'es-frozen-inputs-'))
  execFileSync('git', ['clone', '--shared', '--quiet', '--no-checkout', source, dir])
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] }).toString().trim()
  git('checkout', '--quiet', '--detach', revision)
  git('update-ref', 'refs/remotes/origin/main', revision)
  git('config', 'user.email', 'fixture@example.invalid')
  git('config', 'user.name', 'Isolated Fixture')
  return { dir, git, write(path, text) { mkdirSync(dirname(join(dir,path)), { recursive:true }); writeFileSync(join(dir,path), text) }, cleanup() { rmSync(dir, { recursive:true, force:true }) } }
}
function check(name, callback) {
  test(name, () => { const f=fixture(); try { callback(f) } finally { f.cleanup() } })
}
check('fixed product remains valid when unrelated documentary main and own record advance', f => {
  const before = readUnchangedProductBaseline(f.dir)
  assert.ok(before)
  f.write(OWN_OBSERVATION,observation('ES-ENGINEERING-GOVERNANCE-EFFECTIVENESS-01'))
  f.git('add','.'); f.git('commit','--quiet','-m','documentary self registration')
  f.git('update-ref','refs/remotes/origin/main',f.git('rev-parse','HEAD'))
  const own = readUnchangedProductBaseline(f.dir)
  assert.ok(own);assert.equal(own.cashierHash,before.cashierHash);assert.equal(own.recordsHash,before.recordsHash)
  f.write(OTHER_OBSERVATION,observation('ES-PRINT-DEVICE-TAKEOVER'))
  f.git('add','.'); f.git('commit','--quiet','-m','other task document')
  f.git('update-ref','refs/remotes/origin/main',f.git('rev-parse','HEAD'))
  assert.ok(readUnchangedProductBaseline(f.dir))
})
check('runtime worktree and committed edits are never admitted', f => {
  const path='app/cashier/page.tsx';const original=readFileSync(join(f.dir,path))
  f.write(path,Buffer.concat([original,Buffer.from('\n// fixture unauthorized edit\n')]))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  f.git('add',path);f.git('commit','--quiet','-m','runtime mutation')
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('restored worktree cannot conceal a staged runtime edit', f => {
  const path='app/records/page.tsx';const original=readFileSync(join(f.dir,path))
  f.write(path,Buffer.concat([original,Buffer.from('\n// staged mutation\n')]))
  f.git('add',path);f.write(path,original)
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('untracked runtime additions and mode changes are rejected', f => {
  f.write('lib/new-unauthorized-runtime.ts','export const bad=true\n')
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  rmSync(join(f.dir,'lib/new-unauthorized-runtime.ts'))
  f.git('update-index','--chmod=+x','app/cashier/page.tsx')
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('actual checkout runtime, KTF and Guard changes reject the fixed-input proof', f => {
  for(const path of ['app/cashier/page.tsx','docs/change-gates/gate-config.json','docs/change-gates/ES-PRINT-RC7-KNOWN-TEST-FAILURES.md']){
    f.git('reset','--hard',BASELINE)
    f.write(path,readFileSync(join(f.dir,path)).toString()+'\n')
    f.git('add',path);f.git('commit','--quiet','-m','non documentary change')
    f.git('update-ref','refs/remotes/origin/main',f.git('rev-parse','HEAD'))
    assert.equal(readUnchangedProductBaseline(f.dir),null,path)
  }
})
check('rule and dependency changes reject the fixed-input proof', f => {
  for(const path of ['AGENTS.md','package-lock.json','docs/workflows/E_SHOP_FOUNDER_GATED_AGENT_DEVELOPMENT_WORKFLOW_V1.md']){
    f.git('reset','--hard',BASELINE)
    f.write(path,readFileSync(join(f.dir,path)).toString()+'\n')
    f.git('add',path);f.git('commit','--quiet','-m','authority/dependency change')
    f.git('update-ref','refs/remotes/origin/main',f.git('rev-parse','HEAD'))
    assert.equal(readUnchangedProductBaseline(f.dir),null,path)
  }
})
check('history replacement and index concealment reject input proof', f => {
  f.git('update-index','--assume-unchanged','app/cashier/page.tsx')
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  f.git('update-index','--no-assume-unchanged','app/cashier/page.tsx')
  f.git('replace',BASELINE,f.git('rev-parse',BASELINE+'^'))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('out-of-scope test/tool addition and documentary symlink fail closed', f => {
  f.write('tests/unrelated-assertion-edit.test.ts','// not authorized by this exact successor\n')
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  rmSync(join(f.dir,'tests/unrelated-assertion-edit.test.ts'))
  mkdirSync(dirname(join(f.dir,OWN_OBSERVATION)),{recursive:true})
  symlinkSync(join(f.dir,'package.json'),join(f.dir,OWN_OBSERVATION))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})

check('actual checkout documentary mode, binary bytes and invalid JSON are rejected', f => {
  for(const value of [Buffer.from([0,1,2]),'{not-json']){
    f.git('reset','--hard',BASELINE)
    f.write(OWN_OBSERVATION,value)
    f.git('add','.');f.git('commit','--quiet','-m','invalid documentary payload')
    f.git('update-ref','refs/remotes/origin/main',f.git('rev-parse','HEAD'))
    assert.equal(readUnchangedProductBaseline(f.dir),null)
  }
  f.git('reset','--hard',BASELINE)
  mkdirSync(dirname(join(f.dir,OWN_OBSERVATION)),{recursive:true})
  symlinkSync(join(f.dir,'package.json'),join(f.dir,OWN_OBSERVATION))
  f.git('add','.');f.git('commit','--quiet','-m','documentary symlink')
  f.git('update-ref','refs/remotes/origin/main',f.git('rev-parse','HEAD'))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('clean-filter configuration and info attributes cannot conceal changed runtime bytes', f => {
  const path='lib/cashier-realtime-client.ts'
  const original=readFileSync(join(f.dir,path))
  const external=mkdtempSync(join(tmpdir(),'es-filter-command-'))
  const marker=join(external,'unexpected-filter-execution')
  try {
    // Self-authored fixture only. Rejection must occur before this command runs.
    const program=join(external,'filter.cjs')
    writeFileSync(program,`require('node:fs').writeFileSync(${JSON.stringify(marker)},'ran');process.stdout.write(Buffer.from(${JSON.stringify(original.toString('base64'))},'base64'))`)
    f.git('config','filter.fixture.clean',`${JSON.stringify(process.execPath)} ${JSON.stringify(program)}`)
    writeFileSync(join(f.dir,'.git/info/attributes'),path+' filter=fixture\n')
    f.write(path,Buffer.concat([original,Buffer.from('\n// never executed\n')]))
    assert.equal(readUnchangedProductBaseline(f.dir),null)
    assert.equal(require('node:fs').existsSync(marker),false)
  } finally { rmSync(external,{recursive:true,force:true}) }
})
check('attributes override, include, partial clone and custom diff are unsupported', f => {
  const attributes=join(f.dir,'.git/fixture-attributes')
  writeFileSync(attributes,'lib/* -diff\n')
  f.git('config','core.attributesFile',attributes)
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  f.git('config','--unset','core.attributesFile')
  writeFileSync(join(f.dir,'.git/info/attributes'),'lib/* -diff\n')
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  rmSync(join(f.dir,'.git/info/attributes'))
  for(const [key,value] of [['include.path',join(f.dir,'.git/fixture-include')],['extensions.partialclone','origin'],['remote.origin.promisor','true'],['diff.fixture.textconv','must-not-execute']]){
    writeFileSync(join(f.dir,'.git/fixture-include'),'[fixture]\nvalue=true\n')
    f.git('config',key,value)
    assert.equal(readUnchangedProductBaseline(f.dir),null,key)
    f.git('config','--unset',key)
  }
})
check('Git environment config injection is stripped and cannot mask runtime changes', f => {
  const previous={}
  const injected={GIT_CONFIG_COUNT:'1',GIT_CONFIG_KEY_0:'core.attributesFile',GIT_CONFIG_VALUE_0:join(f.dir,'.git/injected-attributes')}
  writeFileSync(injected.GIT_CONFIG_VALUE_0,'lib/* -diff\n')
  try {
    for(const [key,value] of Object.entries(injected)){previous[key]=process.env[key];process.env[key]=value}
    assert.ok(readUnchangedProductBaseline(f.dir),'environment-only Git configuration must not replace the isolated config')
    f.write('lib/cashier-realtime-client.ts','// isolated mutation, never imported\n')
    assert.equal(readUnchangedProductBaseline(f.dir),null)
  } finally { for(const key of Object.keys(injected)){if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key]} }
})
check('raw file hashing rejects stat-cache concealment independently of diff visibility', f => {
  const path='lib/cashier-realtime-client.ts'
  const fs=require('node:fs')
  const original=fs.readFileSync(join(f.dir,path));const stat=fs.statSync(join(f.dir,path))
  f.git('config','core.trustctime','false');f.git('config','core.checkStat','minimal')
  f.git('status','--porcelain')
  const changed=Buffer.from(original);changed[0]=changed[0]===47?32:47
  f.write(path,changed);fs.utimesSync(join(f.dir,path),stat.atime,stat.mtime)
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('local excludes and core.excludesFile cannot hide new runtime or hidden files', f => {
  const fs=require('node:fs')
  f.write('app/api/hidden-fixture/route.ts','// isolated fixture, never executed\n')
  writeFileSync(join(f.dir,'.git/info/exclude'),'app/api/hidden-fixture/\n')
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  fs.rmSync(join(f.dir,'app/api/hidden-fixture'),{recursive:true,force:true})
  f.write('lib/hidden-fixture.ts','// isolated fixture, never executed\n')
  const excludes=join(f.dir,'.git/fixture-excludes')
  writeFileSync(excludes,'lib/hidden-fixture.ts\n.runtime-fixture\n')
  f.git('config','core.excludesFile',excludes)
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  fs.rmSync(join(f.dir,'lib/hidden-fixture.ts'))
  f.write('.runtime-fixture','hidden source must not be called cache\n')
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('only explicit root non-input caches are excluded from new-file enumeration', f => {
  for(const path of ['node_modules/fixture/index.js','.next/cache/fixture','.task-state/fixture.md']) f.write(path,'isolated cache\n')
  assert.ok(readUnchangedProductBaseline(f.dir))
  f.write('lib/.next/new-runtime.js','nested names are not root caches\n')
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('own grant, existing authorization and unlisted documentary records are rejected', f => {
  const fs=require('node:fs')
  const own='docs/change-gates/exceptions/ES-ENGINEERING-GOVERNANCE-EFFECTIVENESS-01.json'
  f.write(own,JSON.stringify({approvedBy:'Founder',status:'ACTIVE'}))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  fs.rmSync(join(f.dir,own))
  const prior='docs/change-gates/exceptions/ES-POS-CHECKOUT-LATENCY-01.json'
  const bytes=readFileSync(join(f.dir,prior))
  f.write(prior,Buffer.concat([bytes,Buffer.from('\n')]))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  f.write(prior,bytes)
  f.write('docs/change-gates/evidence/unlisted-observation.json',observation('OTHER'))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('actual checkout observation fixture cannot become a grant in worktree, index or HEAD', f => {
  const valid=observation('ES-ENGINEERING-GOVERNANCE-EFFECTIVENESS-01')
  const grant=JSON.stringify({recordType:'OBSERVATION_ONLY',taskId:'ES-ENGINEERING-GOVERNANCE-EFFECTIVENESS-01',observation:'fixture',approvedBy:'Founder'})
  f.write(OWN_OBSERVATION,valid);f.git('add','.');f.git('commit','--quiet','-m','observation only')
  assert.ok(readUnchangedProductBaseline(f.dir))
  f.write(OWN_OBSERVATION,grant)
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  f.git('add',OWN_OBSERVATION);f.write(OWN_OBSERVATION,valid)
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  f.write(OWN_OBSERVATION,grant);f.git('add','.');f.git('commit','--quiet','-m','not an observation')
  f.git('update-ref','refs/remotes/origin/main',f.git('rev-parse','HEAD'))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})

check('current fixed snapshot survives a later governance observation without evaluating authority', f => {
  const before=readUnchangedProductBaseline(f.dir)
  f.write(OWN_OBSERVATION,observation('ES-ENGINEERING-GOVERNANCE-EFFECTIVENESS-01'))
  f.git('add','.');f.git('commit','--quiet','-m','later governance observation only')
  const observed=f.git('rev-parse','HEAD')
  const paths=f.git('diff','--name-only',BASELINE,observed).split('\n').filter(Boolean)
  assert.deepEqual(paths,[OWN_OBSERVATION])
  f.git('reset','--hard',BASELINE)
  f.git('update-ref','refs/remotes/origin/main',observed)
  const after=readUnchangedProductBaseline(f.dir)
  assert.ok(after)
  assert.equal(after.cashierHash,before.cashierHash)
  assert.equal(after.recordsHash,before.recordsHash)
  assert.equal(after.governanceHead,observed)
  assert.equal(after.productInputStatus,'UNCHANGED_PINNED_SNAPSHOT')
  assert.equal(after.governanceStatus,'NOT_ASSESSED')
  assert.equal(after.authorizationStatus,'NOT_ASSESSED')
})
check('a changed latest-main runtime cannot grant integration or alter the old local product fact', f => {
  f.write('lib/cashier-realtime-client.ts','// isolated new-main input, never executed\n')
  f.git('add','.');f.git('commit','--quiet','-m','new main product differs')
  const newer=f.git('rev-parse','HEAD')
  f.git('reset','--hard',BASELINE)
  f.git('update-ref','refs/remotes/origin/main',newer)
  const proof=readUnchangedProductBaseline(f.dir)
  assert.ok(proof)
  assert.equal(proof.baseline,BASELINE)
  assert.equal(proof.governanceHead,newer)
  assert.equal(proof.governanceStatus,'NOT_ASSESSED')
  assert.equal(proof.authorizationStatus,'NOT_ASSESSED')
  assert.equal(Object.hasOwn(proof,'integrationReady'),false)
  assert.equal(Object.hasOwn(proof,'approved'),false)
})

const INTEGRATION_MANIFEST='scripts/test/manifests/root-integration-tests.json'
function exactManifestCorrection(f) {
  const original=f.git('show',BASELINE+':'+INTEGRATION_MANIFEST)+'\n'
  const before=JSON.parse(original)
  assert.equal(before.expectedCount,28)
  const corrected=original.replace('"expectedCount": 28','"expectedCount": 27')
    .split('\n').filter(line=>!line.includes('"file": "tests/diamond-native-sales-phase2.test.ts"')).join('\n')
  const after=JSON.parse(corrected)
  assert.equal(after.expectedCount,27)
  assert.deepEqual(after.tests,before.tests.filter(entry=>entry.file!=='tests/diamond-native-sales-phase2.test.ts'))
  return corrected
}
check('original manifest fact and the exact correction remain distinct from runner/authorization success', f => {
  const original=readUnchangedProductBaseline(f.dir)
  assert.ok(original)
  assert.equal(original.integrationManifestInput,'ORIGINAL_PINNED_INPUT')
  assert.equal(require('node:fs').existsSync(join(f.dir,'tests/diamond-native-sales-phase2.test.ts')),false)
  const corrected=exactManifestCorrection(f)
  f.write(INTEGRATION_MANIFEST,corrected)
  const working=readUnchangedProductBaseline(f.dir)
  assert.ok(working)
  assert.equal(working.integrationManifestInput,'MIXED_KNOWN_INPUTS')
  f.git('add',INTEGRATION_MANIFEST)
  assert.equal(readUnchangedProductBaseline(f.dir).integrationManifestInput,'MIXED_KNOWN_INPUTS')
  f.git('commit','--quiet','-m','exact fixture declaration correction')
  const final=readUnchangedProductBaseline(f.dir)
  assert.equal(final.integrationManifestInput,'EXACT_CORRECTION_INPUT')
  assert.equal(final.authorizationStatus,'NOT_ASSESSED')
  assert.equal(final.governanceStatus,'NOT_ASSESSED')
})
check('arbitrary manifest, other member/count changes and byte-different corrections are denied', f => {
  const corrected=exactManifestCorrection(f);const record=JSON.parse(corrected)
  const variants=[
    JSON.stringify({...record,expectedCount:26}),
    JSON.stringify({...record,tests:record.tests.slice(1),expectedCount:26}),
    JSON.stringify({...record,tests:[...record.tests,record.tests[0]],expectedCount:28}),
    corrected+'\n',
    '{}\n',
  ]
  for(const value of variants){f.write(INTEGRATION_MANIFEST,value);assert.equal(readUnchangedProductBaseline(f.dir),null)}
})
check('restored working manifest cannot hide a bad staged declaration', f => {
  const original=f.git('show',BASELINE+':'+INTEGRATION_MANIFEST)+'\n'
  f.write(INTEGRATION_MANIFEST,'{"expectedCount":999}\n')
  f.git('add',INTEGRATION_MANIFEST)
  f.write(INTEGRATION_MANIFEST,original)
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  f.write(INTEGRATION_MANIFEST,exactManifestCorrection(f))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('restored working manifest cannot hide a bad committed declaration', f => {
  f.write(INTEGRATION_MANIFEST,'{"expectedCount":999}\n')
  f.git('add',INTEGRATION_MANIFEST);f.git('commit','--quiet','-m','bad fixture declaration')
  f.write(INTEGRATION_MANIFEST,exactManifestCorrection(f))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
check('manifest correction cannot hide staged executable mode or a working symlink', f => {
  const fs=require('node:fs')
  f.write(INTEGRATION_MANIFEST,exactManifestCorrection(f));f.git('add',INTEGRATION_MANIFEST)
  f.git('update-index','--chmod=+x',INTEGRATION_MANIFEST)
  assert.equal(readUnchangedProductBaseline(f.dir),null)
  f.git('reset','--hard',BASELINE)
  fs.rmSync(join(f.dir,INTEGRATION_MANIFEST))
  symlinkSync(join(f.dir,'package.json'),join(f.dir,INTEGRATION_MANIFEST))
  assert.equal(readUnchangedProductBaseline(f.dir),null)
})
