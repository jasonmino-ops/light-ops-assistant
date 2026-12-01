// One exact NORMAL successor of the existing protected release App. No generic signer.
import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, appendFileSync, mkdtempSync, existsSync, rmSync, realpathSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { prepareCoreTestEnvironment } from './tablet-core-test-environment.mjs'
const repo='jasonmino-ops/light-ops-assistant',origin='https://github.com/'+repo+'.git'
const controlRef='refs/heads/codex/release-validator-control'
const appId=5590705,installationId=178077967,creatorId=351820557
const context='eshop/selective-release-validator',prefix='Tablet order normal '
const manifestPath='.github/release-validator/tablet-order-normal.json'
const manifestSha='4e45b60a711d38c60ac6151829b72004b51b13f37f58bbb6a5fc160cdce008ca'
const sha=b=>createHash('sha256').update(b).digest('hex')
const rawManifest=readFileSync(new URL('./tablet-order-normal.json',import.meta.url))
assert.equal(sha(rawManifest),manifestSha)
export const manifest=JSON.parse(rawManifest)
export const controlPaths=[manifestPath,'.github/release-validator/tablet-order-normal.mjs',
  '.github/release-validator/tablet-order-normal.test.mjs','.github/release-validator/tablet-core-test-environment.mjs',
  '.github/workflows/selective-release-validator.yml'].sort()
const workflowPath='.github/workflows/selective-release-validator.yml'
const changedControlPaths=controlPaths.filter(path=>path!==workflowPath)
const admissionPath='docs/releases/ES-TABLET-ORDER-01.json'
const dir='docs/releases/evidence/ES-TABLET-ORDER-01/'
const receiptPath=dir+'release-authorization.md',reviewPath=dir+'controller-review.json',evidencePath=dir+'validation-evidence.json'
export const registrationPaths=[admissionPath,receiptPath,reviewPath,evidencePath].sort()
const cleanEnv={PATH:process.env.PATH,HOME:process.env.HOME,LC_ALL:'C',GIT_NO_REPLACE_OBJECTS:'1',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}
const bytes=(...a)=>execFileSync('git',['--no-replace-objects','-c','core.fsmonitor=false',...a],{env:cleanEnv,timeout:30000,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']})
const git=(...a)=>bytes(...a).toString().trim()
const paths=(a,b)=>bytes('diff','--no-renames','--name-only','-z',a,b).toString().split('\0').filter(Boolean).sort()
const blob=(ref,p)=>{assert(/^100644 blob /.test(git('ls-tree',ref,'--',p)),'Regular non-executable file required: '+p);return bytes('show',ref+':'+p)}
export const controllerDigest=hashes=>sha(Buffer.from(JSON.stringify(controlPaths.map(p=>[p,hashes[p]]))))
export function candidateShape({candidate,tree,parents}) {
  assert.equal(candidate,manifest.candidate);assert.equal(tree,manifest.tree)
  assert.deepEqual(parents,[manifest.base,manifest.sourceMainSha])
}
export function verifyAuthorization(record,receipt,review,control,now=Date.now()) {
  for(const [k,v] of Object.entries({releaseId:manifest.releaseId,releaseMode:'NORMAL',releaseSha:manifest.candidate,
    releaseTree:manifest.tree,sourceMainSha:manifest.sourceMainSha,baseProductionSha:manifest.base,
    productCandidateSha:manifest.product,control,manifestSha256:manifestSha,expiresAt:manifest.deadlineExclusive,
    migrationCount:1,fieldVerified:false,productionSha:'PENDING',deploymentId:'PENDING',status:'AUTHORIZED_FIELD_PENDING'}))assert.deepEqual(record[k],v,k)
  assert.match(control,/^[a-f0-9]{40}$/);assert.deepEqual(record.taskIds,[manifest.taskId])
  assert.deepEqual(Object.keys(record.controllerSha256||{}).sort(),controlPaths)
  for(const digest of Object.values(record.controllerSha256))assert.match(digest,/^[a-f0-9]{64}$/)
  assert.equal(record.controllerDigest,controllerDigest(record.controllerSha256))
  assert.deepEqual(record.founderAuthorization,{approvedBy:'Founder',status:'APPROVED',receipt:receiptPath,
    approvedAt:manifest.authorizationWindowStart,validUntil:manifest.deadlineExclusive,revokedAt:null})
  const start=Date.parse(manifest.authorizationWindowStart),end=Date.parse(manifest.deadlineExclusive)
  assert(Number.isFinite(start)&&start<=now&&now<end&&end-start===10800000,'Finite exact operational window expired')
  assert.equal(record.signatureLifetimeSeconds,4500);assert.equal(manifest.signatureLifetimeSeconds,4500)
  for(const term of ['EXACT_TABLET_NORMAL_RELEASE_APPROVED','FIELD PENDING','Founder',manifest.product,manifest.candidate,
    manifest.sourceMainSha,manifest.base,control,manifestSha,record.controllerDigest,manifest.authorizationWindowStart,manifest.deadlineExclusive,
    'ACTUAL_FOUNDER_ADOPTION_REQUIRED','APPLICATION_TLS_RISK_EXPLICITLY_DISCLOSED','NO_AUTOMATIC_UNKNOWN_RETRY','NO_FIELD_OR_FINAL_CLOSED'])assert(receipt.includes(term),'Receipt binding: '+term)
  for(const key of ['issuerInstallationAuthorized','statusPublicationAuthorized','releaseExecutionAuthorized','releaseExecutionRequiresUnexpiredAppStatus','migrationAuthorized'])assert.equal(record[key],true)
  for(const key of ['terminalMutationAuthorized','pilotOrFeedMutationAuthorized','defaultSelectiveValidatorChanged'])assert.equal(record[key],false)
  assert.deepEqual(record.core,{executed:110,passed:110,failed:0,skipped:0,environmentFailures:0})
  assert(!Object.hasOwn(record,'postDeployment'));
  assert.deepEqual(record.integration,{expected:31,profileEntries:31,rawAggregate:'HISTORICAL_30_FAIL_6_PASS_24_FAIL_NOT_CURRENT31_AGGREGATE',status:'EXPLICIT_PROFILES_WITH_VALID_REUSE_NOT_AGGREGATE_PASS'})
  assert.equal(record.preparationCoreMeaning,manifest.preparationCoreMeaning)
  assert.equal(record.actualMainCoreRequiredBeforeSigning,true)
  assert.equal(record.validationEvidenceSha256,manifest.evidenceBundleSha256)
  assert.deepEqual(Object.keys(record.evidenceSha256||{}).sort(),[receiptPath,reviewPath,evidencePath].sort())
  assert.equal(record.evidenceSha256[receiptPath],sha(Buffer.from(receipt)));assert.equal(record.evidenceSha256[evidencePath],manifest.evidenceBundleSha256)
  assert.equal(review.verdict,'PASS');assert.equal(review.readOnly,true);assert.equal(review.freshContext,true);assert.equal(review.notFounderOrAppSigner,true)
  for(const [k,v] of Object.entries({releaseId:manifest.releaseId,productCandidateSha:manifest.product,sourceMainSha:manifest.sourceMainSha,
    baseProductionSha:manifest.base,releaseSha:manifest.candidate,releaseTree:manifest.tree,manifestSha256:manifestSha,fieldVerified:false}))assert.deepEqual(review[k],v,k)
  assert.deepEqual(review.controllerSha256,record.controllerSha256)
  assert(review.evidence.length>100);assert.equal(review.evidenceSha256,sha(Buffer.from(review.evidence)))
  assert.equal(record.evidenceSha256[reviewPath],sha(Buffer.from(JSON.stringify(review,null,2)+'\n')))
}
export function verifyEvidence(raw) {
  assert.equal(sha(raw),manifest.evidenceBundleSha256);const e=JSON.parse(raw)
  for(const [k,v] of Object.entries({verdict:'PASS',releaseId:manifest.releaseId,releaseMode:'NORMAL',productCandidateSha:manifest.product,
    sourceMainSha:manifest.sourceMainSha,baseProductionSha:manifest.base,releaseSha:manifest.candidate,releaseTree:manifest.tree,migrationCount:1,fieldVerified:false}))assert.deepEqual(e[k],v,k)
  assert.equal(e.evidenceExpiresAt,manifest.deadlineExclusive)
  assert.deepEqual(Object.keys(e.files).sort(),Object.keys(manifest.evidenceHashes).sort())
  for(const [name,digest] of Object.entries(manifest.evidenceHashes)){assert.equal(e.files[name].sha256,digest);assert.equal(sha(Buffer.from(e.files[name].base64,'base64')),digest)}
  const rawFile=p=>Buffer.from(e.files[p].base64,'base64'),data=p=>JSON.parse(rawFile(p))
  const core=data('main-core-summary.json');assert.equal(core.metadata.headSha,manifest.sourceMainSha)
  for(const [k,v] of Object.entries({expected:110,collected:110,executed:110,passed:110,failed:0,skipped:0,uncollected:0,environmentFailures:0}))assert.equal(core.counts[k],v)
  assert.equal(core.metadata.rawLogSha256,e.files['main-core-raw.log'].sha256)
  assert.equal(core.metadata.manifestSha256,sha(blob(manifest.sourceMainSha,'scripts/test/manifests/root-core-tests.json')))
  assert.equal(e.meaning,'CONDITIONAL_INACTIVE_PREPARATION_ONLY_NOT_CURRENT_MAIN_GREEN_OR_FOUNDER_AUTHORITY')
  assert.equal(e.core.source,'ISOLATED_LOCAL_S_PROJECTION; ACTUAL_S_AND_G_CORE_REQUIRED_AFTER_NEW_AUTHORITY')
  const failed=data('prior-protected-main-core-summary.json')
  assert.equal(failed.metadata.headSha,manifest.baseMain)
  assert.equal(failed.metadata.rawLogSha256,e.files['prior-protected-main-core-raw.log'].sha256)
  assert.deepEqual([failed.overallStatus,failed.counts.executed,failed.counts.passed,failed.counts.failed,failed.counts.skipped],['BLOCKED',110,104,6,0])
  verifyPreviousAttempt(data('prior-controller-run.json'),data('prior-controller-jobs.json'))
  assert.equal(contextEntries(data('prior-app-status.json')).length,0)
  const oldMain=data('actual-M-core-summary.json');assert.equal(oldMain.metadata.headSha,manifest.historicalFixtureMain)
  assert.equal(oldMain.counts.passed,106);assert.equal(oldMain.counts.failed,4);assert.equal(oldMain.overallStatus,'BLOCKED')
  assert.equal(oldMain.metadata.rawLogSha256,e.files['actual-M-core-raw.log'].sha256)
  const historical = data('baseline-failure-comparison.json')
  assert.equal(historical.main,manifest.historicalFixtureMain)
  assert.equal(historical.production,manifest.base)
  assert.equal(historical.failures.length,4)
  assert.equal(historical.allFourReproducedAtCurrentProduction,true)
  assert.equal(historical.notAReleaseWaiver,true)
  assert(data('validation-execution-receipt.json').every(r=>r.head===manifest.historicalFixtureMain&&r.exitCode===0&&!r.productionCredentials))
  const builds=data('exact-build-typecheck.json')
  assert.deepEqual(builds.map(r=>r.name),['exact-typecheck','exact-build'])
  for(const result of builds){
    assert.equal(result.head,manifest.sourceMainSha);assert.equal(result.exitCode,0)
    assert.equal(result.rawSha256,sha(rawFile(result.name+'.log')))
  }
  const inputs=data('final-input-applicability.json')
  assert.equal(inputs.status,'PASS');assert.equal(inputs.release,manifest.candidate)
  assert.equal(inputs.tree,manifest.tree);assert.equal(inputs.scope,'CLOSED')
  assert.deepEqual([...inputs.onlyDifferencesRelativeToTestFixture].sort(),[...manifest.governanceOverlay].sort())
  const ledger=data('ledger-reuse-proof.json')
  assert.equal(ledger.currentRows,84);assert.equal(ledger.sameSemanticLedger,true);assert.equal(ledger.tabletMigrationAbsent,true)
  const expected=JSON.parse(blob(manifest.sourceMainSha,'scripts/test/manifests/root-integration-tests.json')).tests.map(r=>r.file).sort()
  assert.deepEqual(e.integration.rows.map(r=>r.file).sort(),expected);assert.equal(expected.length,31)
  assert.equal(e.integration.expected,31);assert.equal(e.integration.profileEntries,31)
  assert.equal(e.integration.rawAggregate,'HISTORICAL_30_FAIL_6_PASS_24_FAIL_NOT_CURRENT31_AGGREGATE')
  assert.equal(e.integration.status,'EXPLICIT_PROFILES_WITH_VALID_REUSE_NOT_AGGREGATE_PASS')
  for(const r of e.integration.rows){
    const executed=data(r.execution)
    assert.equal(r.status,'PASS_FRESH_EXPLICIT_PROFILE')
    assert.equal(r.sourceSha256,sha(blob(manifest.sourceMainSha,r.file)))
    assert.equal(executed.sourceSha256,r.sourceSha256)
    assert.equal(executed.head,manifest.historicalFixtureMain)
    assert.equal(executed.file,r.file)
    assert.equal(executed.isolatedLoopback,true)
    assert.equal(executed.status,'PASS');assert.equal(executed.exitCode,0);assert.equal(executed.skipCount,0)
    assert.equal(r.logSha256,e.files[r.log].sha256);assert.equal(r.logSha256,executed.rawSha256)
    assert(Date.parse(executed.finishedAt)>=Date.parse(executed.startedAt))
    assert(Date.parse(executed.finishedAt)<Date.parse(manifest.deadlineExclusive))
    assert.equal(r.expiry,manifest.deadlineExclusive)
  }
  for(const [name,count] of [['tablet-order-postgres.test.ts',36],['dine-in-m1-db.test.ts',31],['tablet-order-migration.test.ts',1]]){
    const raw=rawFile('profiles/'+name+'.log').toString()
    assert(raw.includes('ℹ pass '+count+'\n')&&raw.includes('ℹ fail 0\n')&&raw.includes('ℹ skipped 0\n'))
  }
  assert.equal(data('pg17-browser-profile.json').exitCode,0)
  assert(rawFile('pg17-browser-profile.log').toString().includes('13 passed'))
  assert.equal(data('tablet-browser.json').head,manifest.historicalFixtureMain)
  assert.equal(data('tablet-browser.json').exitCode,0)
  assert(rawFile('tablet-browser.log').toString().includes('13 passed'))
  const refreshed=data('migration-on-pg17.json')
  assert.equal(refreshed.exitCode,0);assert.equal(refreshed.localOnly,true)
  assert.equal(refreshed.postgresVersion,'17.6');assert.equal(refreshed.originalLedgerRows,84)
  assert.equal(refreshed.oldLedgerUnchanged,true)
  assert.deepEqual(refreshed.objects.map(row=>row.relname).sort(),['TabletDevice','TabletStorePolicy','TabletSubmission'])
  assert(refreshed.objects.every(row=>row.relrowsecurity&&!row.anon_read&&!row.auth_read))
  assert.equal(refreshed.sqlSha256,manifest.trustedEngineering['prisma/migrations/20261130013000_es_tablet_order_01/migration.sql'])
  const migration=data('actual-shape-prisma-migrate-deploy.json')
  assert.equal(migration.status,'PASS');assert.equal(migration.role.rolsuper,false);assert.equal(migration.role.rolbypassrls,true)
  assert.equal(migration.oldRowsUnchanged,true);assert.equal(migration.oldLedgerRowsUnchanged,true)
  assert.equal(migration.addedMigrations.length,1)
  assert.equal(migration.addedMigrations[0].migration_name,'20261130013000_es_tablet_order_01')
  assert.equal(migration.addedMigrations[0].checksum,'0793c6b777acb6319cc18b43f00a50025b75c445498935937012badf348812f1')
  const wire=data('actual-prisma-strict-relay-readonly.json')
  assert.equal(wire.pendingMigrationReported,true);assert.equal(wire.serverStartupReadOnly,true)
  assert.equal(wire.productionMutation,false);assert.equal(wire.protocolFailure,false)
  assert(wire.tlsLinks.length>0&&wire.tlsLinks.every(x=>x.authorized&&x.encrypted&&x.hostnameVerified))
  assert.equal(data('pg17-tablet-first-profile-failure.json').status,'FAIL_ENVIRONMENT_TIMEOUT')

}

export function verifySource() {
  assert.equal(git('replace','-l'),'');assert.equal(git('rev-parse','--is-shallow-repository'),'false')
  candidateShape({candidate:manifest.candidate,tree:git('rev-parse',manifest.candidate+'^{tree}'),parents:git('show','-s','--format=%P',manifest.candidate).split(' ')})
  git('merge-base','--is-ancestor',manifest.product,manifest.sourceMainSha)
  assert.equal(git('rev-parse',manifest.product+'^{tree}'),manifest.productTree)
  assert.equal(git('rev-parse',manifest.sourceMainSha+'^{tree}'),manifest.tree)
  assert.equal(git('rev-parse',manifest.baseMain+'^{tree}'),manifest.baseMainTree)
  assert.deepEqual(git('show','-s','--format=%P',manifest.sourceMainSha).split(' '),[manifest.baseMain])
  assert.deepEqual(paths(manifest.baseMain,manifest.sourceMainSha),manifest.governanceOverlay)
  for(const [p,digest] of Object.entries(manifest.trustedEngineering)){assert.equal(sha(bytes('show',manifest.sourceMainSha+':'+p)),digest);assert.equal(git('ls-tree',manifest.sourceMainSha,'--',p).split(' ')[0],manifest.trustedModes[p])}
}
function readRefs() {
  const refs=['refs/heads/main','refs/heads/release',manifest.productRef,controlRef]
  const live=new Map(git('ls-remote','--heads',origin,...refs).split('\n').map(line=>line.split('\t').reverse()))
  for(const ref of refs){assert.match(live.get(ref)||'',/^[a-f0-9]{40}$/);assert.equal(git('rev-parse','refs/remotes/origin/'+ref.slice(11)),live.get(ref),'Stale actual remote ref')}
  return live
}
export function verifyRegistration(main) {
  assert.deepEqual(git('show','-s','--format=%P',main).split(' '),[manifest.sourceMainSha])
  assert.deepEqual(paths(manifest.sourceMainSha,main),registrationPaths)
  for(const p of registrationPaths)blob(main,p)
  for(const [p,digest] of Object.entries(manifest.trustedEngineering)){assert.equal(sha(bytes('show',main+':'+p)),digest);assert.equal(git('ls-tree',main,'--',p).split(' ')[0],manifest.trustedModes[p])}
}
function validated(expectedDigest) {
  assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GITHUB_EVENT_NAME,'push');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1','Never replay uncertain signing POST')
  assert.equal(process.env.GITHUB_REPOSITORY,repo);assert.equal(process.env.GITHUB_REF,controlRef)
  const control=process.env.GITHUB_SHA;assert.equal(git('rev-parse','HEAD'),control);assert.equal(git('remote','get-url','origin'),origin)
  assert.equal(git('status','--porcelain=v1','--untracked-files=all'),'')
  assert.equal(git('show','-s','--format=%P',control),manifest.previousControl);assert.deepEqual(paths(manifest.previousControl,control),changedControlPaths)
  assert.deepEqual(blob(control,workflowPath),blob(manifest.previousControl,workflowPath))
  const refs=readRefs(),main=refs.get('refs/heads/main')
  assert.equal(refs.get(controlRef),control);assert.equal(refs.get('refs/heads/release'),manifest.base);assert.equal(refs.get(manifest.productRef),manifest.candidate)
  verifyRegistration(main);verifySource();verifyEvidence(blob(main,evidencePath))
  const raw=blob(main,admissionPath),digest=sha(raw),record=JSON.parse(raw),reviewBytes=blob(main,reviewPath)
  if(expectedDigest!==undefined)assert.equal(digest,expectedDigest)
  for(const p of controlPaths)assert.equal(sha(blob(control,p)),record.controllerSha256[p])
  verifyAuthorization(record,blob(main,receiptPath).toString(),JSON.parse(reviewBytes),control)
  return {main,digest,record,candidate:manifest.candidate}
}
export function verifyActualCoreSummary(summary,raw,main) {
  assert.equal(summary.metadata.headSha,main)
  assert(raw.toString().startsWith('SUITE_START\troot-core\tlane=CORE\tfiles=110\texpected=110\thead='+main+'\n'))
  assert.equal(summary.metadata.manifestSha256,sha(blob(main,'scripts/test/manifests/root-core-tests.json')))
  assert.equal(summary.metadata.rawLogSha256,sha(raw))
  for(const [k,v]of Object.entries({expected:110,collected:110,executed:110,passed:110,failed:0,skipped:0,uncollected:0,environmentFailures:0}))assert.equal(summary.counts[k],v)
  assert.equal(summary.exitCode,0);assert.equal(summary.overallStatus,'PASS')
  return sha(Buffer.from(JSON.stringify(summary)))
}
export function defaultNormal(record,main,runCore=false) {
  const dir=realpathSync(mkdtempSync(resolve(tmpdir(),'tablet-order-normal-'))),trusted=resolve(dir,'main')
  try {
    git('worktree','add','--detach',trusted,main)
    const output=execFileSync('/bin/bash',[resolve(trusted,'scripts/check-selective-release.sh'),'--mode','normal',
      '--release-base',manifest.base,'--approved-main',manifest.sourceMainSha,'--result',manifest.candidate],{cwd:trusted,env:cleanEnv,timeout:60000,encoding:'utf8'})
    assert(output.includes('NORMAL_RELEASE_TREE_EQUALITY: PASS'))
    let coreDigest=null
    if(runCore){
      // Actual trusted main, never the preparatory projection, is tested here.
      const deps=resolve(trusted,'node_modules');mkdirSync(deps)
      for(const name of readdirSync(resolve('node_modules')))symlinkSync(resolve('node_modules',name),resolve(deps,name))
      const evidence=resolve(dir,'core-evidence')
      const testEnv=prepareCoreTestEnvironment(dir)
      execFileSync(process.execPath,[resolve(trusted,'node_modules/prisma/build/index.js'),'generate'],{cwd:trusted,env:testEnv,timeout:120000,maxBuffer:16*1024*1024,stdio:['ignore','pipe','pipe']})
      try { execFileSync(process.execPath,[resolve(trusted,'scripts/test/run-root-full-suite.mjs'),'--lane','core','--output-dir',evidence],
        {cwd:trusted,env:testEnv,timeout:1200000,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']})
      } finally {
        const durable=resolve(process.env.RUNNER_TEMP||tmpdir(),'tablet-actual-main-core-'+main);mkdirSync(durable,{recursive:true})
        for(const name of ['summary.json','root-core-suite.log','manifest.json']){const p=resolve(evidence,'core',name);if(existsSync(p))writeFileSync(resolve(durable,name),readFileSync(p))}
      }
      const raw=readFileSync(resolve(evidence,'core/root-core-suite.log')),summary=JSON.parse(readFileSync(resolve(evidence,'core/summary.json')))
      coreDigest=verifyActualCoreSummary(summary,raw,main)
      console.log(JSON.stringify({event:'ACTUAL_TRUSTED_MAIN_CORE_PASS',main,coreDigest,counts:summary.counts,rawSha256:sha(raw)}))
    }
    return{output,coreDigest}
  }finally{if(existsSync(trusted))git('worktree','remove','--force',trusted);rmSync(dir,{recursive:true,force:true})}
}
export function verifyCloudRun(run) {
  assert.equal(run.head_sha,manifest.candidate)
  assert.equal(run.head_branch,manifest.productRef.slice('refs/heads/'.length))
  assert.equal(run.path,'.github/workflows/cloud-ci.yml')
  assert.equal(run.repository?.full_name,repo)
  assert.equal(run.event,'workflow_dispatch')
  assert.equal(run.status,'completed');assert.equal(run.conclusion,'success')
  assert(Number.isSafeInteger(run.id)&&run.id>0)
  assert(Date.parse(run.created_at)>=Date.parse(manifest.authorizationWindowStart))
  return run.id
}
async function requireCloudRun() {
  assert(process.env.GH_TOKEN,'Contents/actions read credential required')
  const root='/repos/'+repo
  const branch=encodeURIComponent(manifest.productRef.slice('refs/heads/'.length))
  const path=root+'/actions/workflows/cloud-ci.yml/runs?branch='+branch+'&event=workflow_dispatch&head_sha='+manifest.candidate+'&per_page=2'
  const data=await request(path,process.env.GH_TOKEN)
  assert.equal(data.total_count,1,'Use one exact cloud-ci dispatch; investigate uncertain trigger before any replay')
  const id=verifyCloudRun(data.workflow_runs[0])
  console.log(JSON.stringify({event:'EXACT_RELEASE_CLOUD_CI_PASS',candidate:manifest.candidate,id}))
  return id
}
export function verifyPreviousAttempt(run,jobs) {
  for(const [key,value] of Object.entries({
    id:manifest.failedAttempt.runId,head_sha:manifest.previousControl,head_branch:controlRef.slice(11),
    path:workflowPath,run_attempt:1,event:'push',status:'completed',conclusion:'failure',
  }))assert.equal(run[key],value,'Previous workflow identity: '+key)
  assert.equal(run.repository?.full_name,repo)
  assert.equal(jobs.total_count,1);assert.equal(jobs.jobs?.length,1)
  const [job]=jobs.jobs
  assert.equal(job.run_id,run.id);assert.equal(job.run_attempt,1)
  assert.equal(job.name,'validate');assert.equal(job.head_sha,run.head_sha)
  assert.equal(job.status,'completed');assert.equal(job.conclusion,'failure')
  const checked=job.steps.filter(s=>s.name==='Verify exact tablet normal release, actual main CORE110 and retained raw evidence')
  const signer=job.steps.filter(s=>s.name==='Publish once and verify the original App response ID')
  assert.equal(checked.length,1);assert.equal(checked[0].conclusion,'failure')
  assert.equal(signer.length,1);assert.equal(signer[0].conclusion,'skipped')
}
async function requirePreviousAttemptStopped() {
  const credential=process.env.GH_TOKEN
  assert(credential,'Actions read credential required')
  const path='/repos/'+repo+'/actions/runs/'+manifest.failedAttempt.runId
  const [run,jobs]=await Promise.all([
    request(path,credential),request(path+'/attempts/1/jobs?per_page=2',credential),
  ])
  verifyPreviousAttempt(run,jobs)
}
async function preflight() {
  const {main,digest,record}=validated();
  await requirePreviousAttemptStopped();await requireCloudRun();const result=defaultNormal(record,main,true);console.log(result.output.trim())
  console.log('EXACT NORMAL TABLET; CURRENT ACTUAL MAIN CORE110 VERIFIED NOW;31EXPLICIT PROFILES; RAW HISTORICAL FAILURES RETAINED; FIELD PENDING')
  appendFileSync(process.env.GITHUB_OUTPUT,'main='+main+'\ndigest='+digest+'\ncore_digest='+result.coreDigest+'\n')
}
async function request(path,credential,method='GET',payload) {
  const res=await fetch('https://api.github.com'+path,{method,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),
    headers:{Authorization:'Bearer '+credential,Accept:'application/vnd.github+json','Content-Type':'application/json','X-GitHub-Api-Version':'2022-11-28'},
    body:payload===undefined?undefined:JSON.stringify(payload)})
  assert(res.ok,method+' failed with '+res.status)
  return res.status===204?null:res.json()
}
export function contextEntries(page) {
  assert(Array.isArray(page)&&page.length<100,'Status history may span multiple pages')
  return page.filter(x=>x.context===context)
}
export async function readIssuedStatus({id,candidate,digest,issuedAt,expiresAt,target,readStatuses,
  wait=ms=>new Promise(r=>setTimeout(r,ms)),now=Date.now,log=console.log}) {
  assert(Number.isSafeInteger(id)&&id>0)
  assert.equal(candidate,manifest.candidate)
  log(JSON.stringify({event:'status-post-receipt',candidate,recordSha256:digest,statusId:id,issuedAt,expiresAt}))
  for(const delay of [0,500,1500,3000]) {
    if(delay) await wait(delay)
    assert(now()<Date.parse(expiresAt),'Status expired before readback')
    const entries=contextEntries(await readStatuses())
    assert(now()<Date.parse(expiresAt),'Status expired during readback')
    if(!entries.length) continue
    assert.equal(entries.length,1,'Duplicate signing status')
    const [entry]=entries
    assert.equal(entry.id,id,'Readback must be the original POST ID')
    assert.equal(entry.state,'success')
    assert.equal(entry.creator?.id,creatorId)
    assert.equal(entry.creator?.login,'e-shop-release-validator[bot]')
    assert.equal(entry.description,prefix+digest)
    assert.equal(entry.target_url,target)
    const created=Date.parse(entry.created_at)
    assert(created>=Date.parse(issuedAt)&&created<Date.parse(expiresAt)&&now()<Date.parse(expiresAt))
    return
  }
  throw new Error('Original POST returned an ID but remains absent from readback; do not republish')
}

// No POST retries. A missing/uncertain response or readback is HOLD, never permission to republish.
export async function issueOnce({candidate,digest,issuedAt,expiresAt,target,readStatuses,revalidate,postStatus,
  now=Date.now,wait=ms=>new Promise(r=>setTimeout(r,ms)),log=console.log}) {
  assert.equal(candidate,manifest.candidate);assert.match(digest,/^[0-9a-f]{64}$/)
  const fresh=()=>assert(Date.parse(issuedAt)>=Date.parse(manifest.authorizationWindowStart)&&Date.parse(issuedAt)<=now()&&now()<Date.parse(expiresAt)&&
    Date.parse(expiresAt)<=Date.parse(manifest.deadlineExclusive)&&
    Date.parse(expiresAt)-Date.parse(issuedAt)<=manifest.signatureLifetimeSeconds*1000,'Expired or excessive status lifetime')
  fresh();assert.equal(contextEntries(await readStatuses()).length,0,'Existing status requires reconciliation; never duplicate POST')
  await revalidate();fresh()
  const sent=await postStatus({state:'success',context,description:prefix+digest,target_url:target})
  await readIssuedStatus({id:sent.id,candidate,digest,issuedAt,expiresAt,target,readStatuses,now,wait,log})
  return sent.id
}
async function publish() {
  assert.match(process.env.ADMISSION_DIGEST||'',/^[0-9a-f]{64}$/)
  const {main,digest,record,candidate}=validated(process.env.ADMISSION_DIGEST)
  assert.equal(process.env.ADMISSION_MAIN,main)
  assert.match(process.env.ADMISSION_CORE_SHA256||'',/^[a-f0-9]{64}$/,'Actual-main CORE step receipt required')
  const coreDir=resolve(process.env.RUNNER_TEMP||tmpdir(),'tablet-actual-main-core-'+main)
  assert.equal(verifyActualCoreSummary(JSON.parse(readFileSync(resolve(coreDir,'summary.json'))),readFileSync(resolve(coreDir,'root-core-suite.log')),main),process.env.ADMISSION_CORE_SHA256)
  await requirePreviousAttemptStopped()
  await requireCloudRun()
  const pem=Buffer.from(process.env.ESHOP_RELEASE_VALIDATOR_PEM||''); delete process.env.ESHOP_RELEASE_VALIDATOR_PEM
  assert(pem.length>0,'Protected App key unavailable')
  let key
  try { key=createPrivateKey(pem) } finally { pem.fill(0) }
  assert.equal(sha(createPublicKey(key).export({type:'spki',format:'der'})),
    Buffer.from('yhwqkPtVSKmkg3q61U0dLzyUnqhtANv7C32L5q6t01c=','base64').toString('hex'),'Wrong admitted App key')
  const now=Math.floor(Date.now()/1000),enc=o=>Buffer.from(JSON.stringify(o)).toString('base64url')
  const claims=enc({alg:'RS256',typ:'JWT'})+'.'+enc({iat:now-60,exp:now+300,iss:String(appId)})
  const jwt=claims+'.'+sign('RSA-SHA256',Buffer.from(claims),key).toString('base64url')
  const installPath='/app/installations/'+installationId,app=await request(installPath,jwt)
  assert(app.app_id===appId&&app.id===installationId&&app.account?.login==='jasonmino-ops'&&app.suspended_at===null&&
    app.repository_selection==='selected'&&Object.keys(app.permissions||{}).length===2&&app.permissions.metadata==='read'&&app.permissions.statuses==='write','Installation scope changed')
  const {token}=await request(installPath+'/access_tokens',jwt,'POST')
  try {
    const repos=await request('/installation/repositories?per_page=2',token)
    assert(repos.total_count===1&&repos.repositories?.length===1&&repos.repositories[0].full_name===repo)
    const root='/repos/'+repo,info=await request(root+'/commits/'+candidate,token)
    assert.equal(info.sha,candidate); assert.equal(info.commit?.tree?.sha,manifest.tree)
    assert.deepEqual(info.parents?.map(p=>p.sha),[manifest.base,manifest.sourceMainSha])
    for(const [id,ref,timestamp,actors] of [
      [26426184,'refs/heads/release','2026-11-03T07:59:36.789Z',[]],
      [27201182,controlRef,'2026-11-13T12:53:32.928Z',[{actor_id:5,actor_type:'RepositoryRole',bypass_mode:'always'}]],
    ]) {
      const policy=await request(root+'/rulesets/'+id,token)
      assert.equal(policy.id,id); assert.equal(policy.enforcement,'active')
      assert.equal(new Date(policy.updated_at).toISOString(),timestamp)
      assert.deepEqual(policy.conditions?.ref_name?.include,[ref]); assert.equal(policy.conditions?.ref_name?.exclude?.length,0)
      if(policy.bypass_actors!==undefined) assert.deepEqual(policy.bypass_actors,actors)
    }
    const rules=await request(root+'/rules/branches/release',token)
    assert(rules.some(r=>r.ruleset_id===26426184&&r.parameters?.required_status_checks?.some(c=>c.context===context&&c.integration_id===appId)))
    const controlRules=await request(root+'/rules/branches/codex%2Frelease-validator-control',token)
    assert(['creation','update','deletion','non_fast_forward'].every(type=>controlRules.some(r=>r.ruleset_id===27201182&&r.type===type)))
    const statusPath=root+'/commits/'+candidate+'/statuses?per_page=100'
    const checked=validated(digest); assert.equal(checked.main,main); assert.equal(checked.candidate,candidate)
    defaultNormal(checked.record,main)
    const issuedAt=new Date(Math.floor(Date.now()/1000)*1000).toISOString()
    const expiresAt=new Date(Math.min(Date.parse(issuedAt)+record.signatureLifetimeSeconds*1000,Date.parse(record.expiresAt))).toISOString()
    const target='https://github.com/'+repo+'/actions/runs/'+process.env.GITHUB_RUN_ID+'#record='+digest+'&expires='+encodeURIComponent(expiresAt)+'&core='+process.env.ADMISSION_CORE_SHA256
    await issueOnce({candidate,digest,issuedAt,expiresAt,target,
      readStatuses:()=>request(statusPath+'&page=1',token),
      revalidate:async()=>{
        const previousStatus=await request(root+'/commits/'+manifest.failedAttempt.candidate+'/statuses?per_page=100&page=1',token)
        assert.equal(contextEntries(previousStatus).length,0,'Prior candidate status requires reconciliation')
        const final=validated(digest);assert.equal(final.main,main)
      },
      postStatus:body=>request(root+'/statuses/'+candidate,token,'POST',body)})
    console.log(JSON.stringify({candidate,appId,status:'success',recordSha256:digest,issuedAt,expiresAt}))
  } finally { await request('/installation/token',token,'DELETE') }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    assert(process.argv.length===3&&['preflight','publish'].includes(process.argv[2]))
    if(process.argv[2]==='preflight') await preflight(); else await publish()
  } catch(error) { console.error('BLOCKED:',error instanceof Error&&!error.cmd?error.message:'Trusted command failed');process.exitCode=1 }
}
