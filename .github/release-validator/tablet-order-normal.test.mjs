import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {prepareCoreTestEnvironment} from './tablet-core-test-environment.mjs'
import {manifest,controlPaths,controllerDigest,candidateShape,verifyAuthorization,verifyRegistration,verifyEvidence,verifySource,contextEntries,readIssuedStatus,issueOnce,verifyActualCoreSummary,verifyCloudRun,verifyPreviousAttempt} from './tablet-order-normal.mjs'
const sha=b=>createHash('sha256').update(b).digest('hex')
const control='a'.repeat(40),digest='b'.repeat(64),at=Date.parse(manifest.authorizationWindowStart)+1000
function fixture(){
 const hashes=Object.fromEntries(controlPaths.map(p=>[p,'c'.repeat(64)])),manifestSha=sha(readFileSync(new URL('./tablet-order-normal.json',import.meta.url)))
 const review={verdict:'PASS',releaseId:manifest.releaseId,productCandidateSha:manifest.product,sourceMainSha:manifest.sourceMainSha,baseProductionSha:manifest.base,releaseSha:manifest.candidate,releaseTree:manifest.tree,fieldVerified:false,manifestSha256:manifestSha,controllerSha256:hashes,readOnly:true,freshContext:true,notFounderOrAppSigner:true,evidence:'SYNTHETIC TEST FIXTURE ONLY. Not actual Founder authority, App signing or independent review. '.repeat(3)}
 review.evidenceSha256=sha(review.evidence)
 const receipt=['SYNTHETIC TEST FIXTURE ONLY','EXACT_TABLET_NORMAL_RELEASE_APPROVED','FIELD PENDING','Founder',manifest.product,manifest.candidate,manifest.sourceMainSha,manifest.base,control,manifestSha,controllerDigest(hashes),manifest.authorizationWindowStart,manifest.deadlineExclusive,'ACTUAL_FOUNDER_ADOPTION_REQUIRED','APPLICATION_TLS_RISK_EXPLICITLY_DISCLOSED','NO_AUTOMATIC_UNKNOWN_RETRY','NO_FIELD_OR_FINAL_CLOSED'].join('\n')
 const record={releaseId:manifest.releaseId,taskIds:[manifest.taskId],releaseMode:'NORMAL',releaseSha:manifest.candidate,releaseTree:manifest.tree,sourceMainSha:manifest.sourceMainSha,baseProductionSha:manifest.base,productCandidateSha:manifest.product,control,manifestSha256:manifestSha,expiresAt:manifest.deadlineExclusive,migrationCount:1,fieldVerified:false,productionSha:'PENDING',deploymentId:'PENDING',status:'AUTHORIZED_FIELD_PENDING',controllerSha256:hashes,controllerDigest:controllerDigest(hashes),founderAuthorization:{approvedBy:'Founder',status:'APPROVED',receipt:'docs/releases/evidence/ES-TABLET-ORDER-01/release-authorization.md',approvedAt:manifest.authorizationWindowStart,validUntil:manifest.deadlineExclusive,revokedAt:null},signatureLifetimeSeconds:4500,validationEvidenceSha256:manifest.evidenceBundleSha256,core:{executed:110,passed:110,failed:0,skipped:0,environmentFailures:0},integration:{expected:31,profileEntries:31,rawAggregate:'HISTORICAL_30_FAIL_6_PASS_24_FAIL_NOT_CURRENT31_AGGREGATE',status:'EXPLICIT_PROFILES_WITH_VALID_REUSE_NOT_AGGREGATE_PASS'}}
 record.evidenceSha256={'docs/releases/evidence/ES-TABLET-ORDER-01/release-authorization.md':sha(receipt),'docs/releases/evidence/ES-TABLET-ORDER-01/controller-review.json':sha(JSON.stringify(review,null,2)+'\n'),'docs/releases/evidence/ES-TABLET-ORDER-01/validation-evidence.json':manifest.evidenceBundleSha256}
 for(const k of ['issuerInstallationAuthorized','statusPublicationAuthorized','releaseExecutionAuthorized','releaseExecutionRequiresUnexpiredAppStatus','migrationAuthorized'])record[k]=true
 for(const k of ['terminalMutationAuthorized','pilotOrFeedMutationAuthorized','defaultSelectiveValidatorChanged'])record[k]=false
 record.preparationCoreMeaning=manifest.preparationCoreMeaning;record.actualMainCoreRequiredBeforeSigning=true
 return{record,receipt,review}
}
test('actual source is latestmain plus exact five-file test-input successor preserving other accepted runtime, real ordered NORMAL two-parent tree',()=>verifySource())
test('wrong release SHA/tree/order/number rejects',()=>{
 const good={candidate:manifest.candidate,tree:manifest.tree,parents:[manifest.base,manifest.sourceMainSha]};candidateShape(good)
 for(const bad of [{candidate:control},{tree:control},{parents:good.parents.slice().reverse()},{parents:[manifest.base]}])assert.throws(()=>candidateShape({...good,...bad}))
})
test('synthetic exact authority contract with all PASS verifies',()=>{const f=fixture();verifyAuthorization(f.record,f.receipt,f.review,control,at)})
test('no history waiver, permission expansion, fake field, source drift, expiry or evidence drift',()=>{
 const f=fixture()
 for(const bad of [{releaseMode:'SELECTIVE'},{productCandidateSha:control},{sourceMainSha:control},{baseProductionSha:control},{fieldVerified:true},{productionSha:control},{migrationAuthorized:false},{migrationCount:0},{terminalMutationAuthorized:true},{pilotOrFeedMutationAuthorized:true},{defaultSelectiveValidatorChanged:true},{core:{...f.record.core,failed:1}},{integration:{...f.record.integration,passed:27}},{signatureLifetimeSeconds:86400},{founderAuthorization:{...f.record.founderAuthorization,status:'PENDING'}},{evidenceSha256:{...f.record.evidenceSha256,'docs/releases/evidence/ES-TABLET-ORDER-01/release-authorization.md':digest}},{evidenceSha256:{...f.record.evidenceSha256,'docs/releases/evidence/ES-TABLET-ORDER-01/controller-review.json':digest}},{validationEvidenceSha256:digest},{expiresAt:'2030-01-01T00:00:00Z'}])assert.throws(()=>verifyAuthorization({...f.record,...bad},f.receipt,f.review,control,at))
 assert.throws(()=>verifyAuthorization(f.record,f.receipt,f.review,control,Date.parse(manifest.deadlineExclusive)))
 for(const bad of [{freshContext:false},{readOnly:false},{notFounderOrAppSigner:false},{verdict:'PARTIAL'},{evidence:'fabricated'}])assert.throws(()=>verifyAuthorization(f.record,f.receipt,{...f.review,...bad},control,at))
})
test('actual pinned PASS evidence verifies, changed count/input/raw digest fails',()=>{
 assert(process.env.NORMAL_EVIDENCE_BUNDLE);const raw=readFileSync(process.env.NORMAL_EVIDENCE_BUNDLE);verifyEvidence(raw)
 for(const change of [e=>{e.productCandidateSha=control},e=>{delete e.files['main-core-summary.json']},e=>{e.files['main-core-summary.json'].sha256=digest}]){const e=JSON.parse(raw);change(e);assert.throws(()=>verifyEvidence(Buffer.from(JSON.stringify(e))))}
 assert.throws(()=>verifyEvidence(Buffer.concat([raw,Buffer.from(' ')])))
})
test('unknown, full status pages fail closed',()=>{
  assert.throws(()=>contextEntries(null));assert.throws(()=>contextEntries(Array(100).fill({})))
  assert.deepEqual(contextEntries([{context:'other'}]),[])
})
const issuedAt=new Date(at).toISOString(),expiresAt=new Date(at+4500000).toISOString(),target='https://github.com/example/run'
const entry={id:123,state:'success',context:'eshop/selective-release-validator',description:'Tablet order normal '+digest,
  creator:{id:351820557,login:'e-shop-release-validator[bot]'},target_url:target,created_at:issuedAt}
const args={candidate:manifest.candidate,digest,issuedAt,expiresAt,target,now:()=>at,wait:async()=>{},log:()=>{}}
test('single synthetic POST then original status-ID readback; no network or key',async()=>{
  let posts=0,reads=0,rechecks=0
  const id=await issueOnce({...args,readStatuses:async()=>++reads<=2?[]:[entry],revalidate:async()=>{rechecks++},
    postStatus:async body=>{posts++;assert.equal(body.context,entry.context);assert.equal(body.description,entry.description);return {id:123}}})
  assert.equal(id,123);assert.equal(posts,1);assert.equal(rechecks,1);assert.equal(reads,3)
})
test('existing/duplicate status or drift stops before POST',async()=>{
  for(const entries of [[entry],[entry,entry]]) {let posts=0
    await assert.rejects(issueOnce({...args,readStatuses:async()=>entries,revalidate:async()=>{},postStatus:async()=>{posts++;return {id:123}}}))
    assert.equal(posts,0)
  }
  let posts=0
  await assert.rejects(issueOnce({...args,readStatuses:async()=>[],revalidate:async()=>{throw Error('ref drift')},postStatus:async()=>{posts++;return {id:123}}}))
  assert.equal(posts,0)
})
test('ambiguous POST failure is never retried',async()=>{
  let posts=0
  await assert.rejects(issueOnce({...args,readStatuses:async()=>[],revalidate:async()=>{},postStatus:async()=>{posts++;throw Error('response lost')}}))
  assert.equal(posts,1)
})
test('wrong App/ID/state/digest/target/time, duplicates and absent readback never republish',async()=>{
  for(const bad of [{id:124},{state:'failure'},{creator:{id:1,login:'human'}},{description:'other '+digest},
    {target_url:'https://evil.example'},{created_at:'2000-01-01T00:00:00Z'}]) {
    let reads=0,posts=0
    await assert.rejects(issueOnce({...args,readStatuses:async()=>++reads===1?[]:[{...entry,...bad}],revalidate:async()=>{},postStatus:async()=>{posts++;return {id:123}}}))
    assert.equal(posts,1)
  }
  for(const result of [[],[entry,entry]]) {let reads=0,posts=0
    await assert.rejects(issueOnce({...args,readStatuses:async()=>++reads===1?[]:result,revalidate:async()=>{},postStatus:async()=>{posts++;return {id:123}}}))
    assert.equal(posts,1)
  }
})
test('expired, evidence-boundary and excessive status lifetime reject before POST',async()=>{
  for(const bad of [{now:()=>Date.parse(expiresAt)},{expiresAt:new Date(Date.parse(manifest.deadlineExclusive)+1).toISOString()},
    {issuedAt:'2026-11-26T12:00:00Z',expiresAt:'2026-11-26T13:00:00Z',now:()=>Date.parse('2026-11-26T12:00:00Z')}]) {
    let posts=0
    await assert.rejects(issueOnce({...args,...bad,readStatuses:async()=>[],revalidate:async()=>{},postStatus:async()=>{posts++;return {id:123}}}))
    assert.equal(posts,0)
  }
})
test('readback retains original ID through eventual consistency, never a second POST',async()=>{
  let reads=0
  await readIssuedStatus({...args,id:123,readStatuses:async()=>++reads<3?[]:[entry]})
  assert.equal(reads,3)
})

test('actual main core receipt rejects historical projection, dirty count, skip, failure and wrong raw',()=>{
 const e=JSON.parse(readFileSync(process.env.NORMAL_EVIDENCE_BUNDLE)),s=JSON.parse(Buffer.from(e.files['main-core-summary.json'].base64,'base64')),raw=Buffer.from(e.files['main-core-raw.log'].base64,'base64')
 verifyActualCoreSummary(s,raw,manifest.sourceMainSha)
 // A simulated registration identity must never accept the isolated source receipt.
 const simulatedJ='f'.repeat(40);assert.notEqual(simulatedJ,manifest.sourceMainSha);assert.throws(()=>verifyActualCoreSummary(s,raw,simulatedJ))
 for(const changed of [{metadata:{...s.metadata,headSha:manifest.baseMain}},{counts:{...s.counts,passed:104,failed:6}},{counts:{...s.counts,skipped:1}},{exitCode:1},{overallStatus:'FAIL'}])assert.throws(()=>verifyActualCoreSummary({...s,...changed},raw,manifest.sourceMainSha))
 assert.throws(()=>verifyActualCoreSummary(s,Buffer.concat([raw,Buffer.from('tamper')]),manifest.sourceMainSha))
})

test('only one successful cloud workflow for the exact release ref qualifies',()=>{
 const good={head_sha:manifest.candidate,head_branch:manifest.productRef.slice(11),path:'.github/workflows/cloud-ci.yml',repository:{full_name:'jasonmino-ops/light-ops-assistant'},event:'workflow_dispatch',status:'completed',conclusion:'success',id:123,created_at:manifest.authorizationWindowStart}
 assert.equal(verifyCloudRun(good),123)
 for(const change of [{head_sha:manifest.base},{head_branch:'main'},{path:'.github/workflows/other.yml'},{conclusion:'failure'},{event:'push'},{status:'in_progress'},{created_at:'2020-01-01T00:00:00Z'}])assert.throws(()=>verifyCloudRun({...good,...change}))
})

test('CORE Node children receive frozen Phnom Penh time and no Git or signing environment',()=>{
 const dir=mkdtempSync(resolve(tmpdir(),'tablet-core-env-test-'))
 try {
  const env=prepareCoreTestEnvironment(dir)
  assert.deepEqual(Object.keys(env).sort(),['DATABASE_URL','DIRECT_URL',...(process.env.HOME?['HOME']:[]),'LC_ALL','NODE_ENV','PATH','TZ'].sort())
  assert.equal(env.TZ,'Asia/Phnom_Penh')
  assert.equal(env.DATABASE_URL,'postgresql://fixture@127.0.0.1:9/unused')
  const date=execFileSync(process.execPath,['-p','new Date("2026-12-01T18:00:00Z").getDate()'],{env,encoding:'utf8'}).trim()
  assert.equal(date,'2')
  const wrapper=readFileSync(resolve(dir,'core-git-bin/git'),'utf8')
  assert.match(wrapper,/GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=\/dev\/null GIT_NO_REPLACE_OBJECTS=1 exec /)
  assert.match(execFileSync('git',['--version'],{env,encoding:'utf8'}),/^git version /)
 } finally {rmSync(dir,{recursive:true,force:true})}
})

test('a completed prior attempt is eligible only when the exact protective check failed before publishing',()=>{
 const e=JSON.parse(readFileSync(process.env.NORMAL_EVIDENCE_BUNDLE))
 const data=name=>JSON.parse(Buffer.from(e.files[name].base64,'base64'))
 const run=data('prior-controller-run.json'),jobs=data('prior-controller-jobs.json')
 verifyPreviousAttempt(run,jobs)
 for(const bad of [{run_attempt:2},{head_sha:control},{status:'in_progress'},{conclusion:'success'}])assert.throws(()=>verifyPreviousAttempt({...run,...bad},jobs))
 const started=structuredClone(jobs)
 started.jobs[0].steps.find(s=>s.name.startsWith('Publish once')).conclusion='failure'
 assert.throws(()=>verifyPreviousAttempt(run,started))
 assert.throws(()=>verifyPreviousAttempt(run,{...jobs,total_count:2}))
})
