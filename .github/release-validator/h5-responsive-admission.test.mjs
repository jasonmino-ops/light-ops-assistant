import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {manifest,reviewInputs,verifyAuthorization,verifyFixedSource,verifySource,verifyEvidence,verifyPostShape,verifyReview,defaultSelective,contextEntries,readIssuedStatus,issueOnce} from './h5-responsive-admission.mjs'
const clone=x=>JSON.parse(JSON.stringify(x)),digest='b'.repeat(64)
const actualMaterialized=manifest.materialized
const fixtureStart='2026-12-01T08:55:00.000Z',fixtureEnd='2026-12-01T10:10:00.000Z',at=Date.parse(fixtureStart)+1000
function withGrantFixture(fn){const save=clone(manifest);try{
 manifest.materialized=true;manifest.authorizationWindowStart=fixtureStart;manifest.deadlineExclusive=fixtureEnd;manifest.approvedPayloadSha256='a'.repeat(64)
 manifest.activationRecord={status:'PERSONALLY_APPROVED_EXACT_PAYLOAD',payloadSha256:manifest.approvedPayloadSha256,revokedAt:null}
 manifest.authorizationReceipt=`SYNTHETIC TEST ONLY Founder ${manifest.approvedPayloadSha256} ${manifest.source} ${manifest.candidate} 不授权 Production 部署`
 const record={...clone(manifest.record),sourceMainSha:manifest.main,statusPublicationAuthorized:true,issuerInstallationAuthorized:true,expiresAt:fixtureEnd,
  authorizationReceiptSha256:createHash('sha256').update(manifest.authorizationReceipt).digest('hex')}
 Object.assign(record.founderAuthorization,{approvedBy:'Founder',status:'APPROVED',recordedAt:fixtureStart,approvedAt:fixtureStart})
 return fn(record)
}finally{for(const k of Object.keys(manifest))delete manifest[k];Object.assign(manifest,save)}}
test('actual fixed P and inactive R preserve three paths, trees, parents and source map',()=>verifyFixedSource())
test('real materialization/authority is mandatory; pending draft cannot issue status',()=>{
 if(actualMaterialized)verifyAuthorization();else assert.throws(()=>verifyAuthorization(),/inactive draft/)
})
test('synthetic bounded grant validates without granting release or Production execution',()=>withGrantFixture(r=>verifyAuthorization(r,at)))
test('wrong source/candidate/base, permission expansion, missing authority and expiry reject',()=>withGrantFixture(r=>{
 for(const bad of [{releaseSha:'a'.repeat(40)},{sourceMainSha:'a'.repeat(40)},{baseProductionSha:'a'.repeat(40)},{includedSourceCommits:[]},
  {releaseExecutionAuthorized:true},{productionDeploymentAuthorized:true},{statusPublicationAuthorized:false},{issuerInstallationAuthorized:false},
  {signatureLifetimeSeconds:86400},{fieldVerified:true},{migrationCount:1},{defaultSelectiveValidatorChanged:true},{terminalMutationAuthorized:true},
  {founderAuthorization:{...r.founderAuthorization,status:'PENDING'}},{expiresAt:'2030-01-01T00:00:00Z'}])assert.throws(()=>verifyAuthorization({...r,...bad},at))
 assert.throws(()=>verifyAuthorization(r,Date.parse(fixtureEnd)))
 manifest.activationRecord.status='PENDING';assert.throws(()=>verifyAuthorization(r,at))
}))
test('all four complete original lane inventories and RAW FAIL signatures verify',()=>verifyEvidence(false))
test('changed/missing raw or disposition rejects; no reclassification of RAW failure',()=>{
 const n='projection/summary.json',saved=manifest.evidence[n]
 try{manifest.evidence[n]={...saved,base64:Buffer.from('{}').toString('base64')};assert.throws(()=>verifyEvidence(false));delete manifest.evidence[n];assert.throws(()=>verifyEvidence(false))}finally{manifest.evidence[n]=saved}
 verifyEvidence(false)
})
test('post-main actual replays, scope/type/build/review and unchanged default validator mandatory',()=>{
 if(actualMaterialized){verifySource();verifyEvidence();assert(defaultSelective().includes('AUTHORIZED_SELECTIVE_RELEASE: PASS'))}
 else {assert.throws(()=>verifySource());assert.throws(()=>verifyEvidence());assert.equal(manifest.postMainEvidence,null)}
})
function postFixture(){
 const f=JSON.parse(Buffer.from(manifest.evidence['FAILURE-DISPOSITION.DRAFT.json'].base64,'base64').toString()).lanes.source.failures
 const full=Buffer.from(manifest.evidence['source/raw.log'].base64,'base64').toString(),pack=b=>({base64:Buffer.from(b).toString('base64'),sha256:createHash('sha256').update(b).digest('hex')})
 const files=manifest.paths.map(p=>p.path).sort(),raw=files.map(p=>p+' ALLOWED').join('\n')+'\nPASS\n'
 const review={verdict:'PASS',readOnly:true,freshContext:true,candidate:manifest.candidate,tree:manifest.tree,source:manifest.source,scope:'EXACT_H5_SOURCE_AND_PROJECTION_ADMISSION',rawCoreStatus:'BLOCKED',reviewer:'SYNTHETIC TEST ONLY'}
 const common={exit:0,candidate:manifest.candidate,inputTree:manifest.tree,workingTreeClean:true,toolchainSha256:'d'.repeat(64),...pack('')}
 return {f,post:{main:manifest.main,context:'ACTUAL_FETCHED_MAIN',results:f.map(x=>({file:x.test_id,exit:1,head:manifest.main,...pack(full.split('TEST_START\t'+x.test_id+'\n')[1].split('TEST_RESULT\t')[0])})),
 scope:{status:'PASS',candidate:manifest.candidate,inputTree:manifest.tree,branch:manifest.productRef.slice(11),files,argv:['node','scripts/guards/check-change-scope.js','--task-id',manifest.taskId,'--files',files.join(',')],trustedMain:manifest.mainBase,scopeRecordSha256:'e'.repeat(64),gateConfigSha256:manifest.trustedEngineering['docs/change-gates/gate-config.json'],...pack(raw)},
 typecheck:{...common,argv:['node_modules/.bin/tsc','--noEmit']},build:{...common,argv:['node_modules/.bin/next','build']},independentReview:{...review,...pack(JSON.stringify(review))}}}
}
test('synthetic post evidence shape requires all four unique failures and raw bound gate evidence',()=>{const{f,post}=postFixture();verifyPostShape(post,f)
 const duplicate=clone(post);duplicate.results=Array(4).fill(duplicate.results[0]);assert.throws(()=>verifyPostShape(duplicate,f),/exactly cover all four/)
 const missing=clone(post);missing.results.pop();assert.throws(()=>verifyPostShape(missing,f))
 const wrong=clone(post);wrong.results[0].file='tests/unapproved.test.ts';assert.throws(()=>verifyPostShape(wrong,f))
})
test('post scope/type/build/review metadata cannot replace matching raw proof and candidate binding',()=>{
 const{f,post}=postFixture();for(const mutate of [x=>delete x.scope.base64,x=>x.scope.candidate='a'.repeat(40),x=>x.scope.branch='release',x=>x.scope.files.pop(),x=>x.scope.argv=['echo','PASS'],
 x=>x.scope.sha256='f'.repeat(64),x=>x.build.candidate='a'.repeat(40),x=>x.typecheck.inputTree='a'.repeat(40),x=>delete x.build.sha256,x=>x.typecheck.exit=1,
 x=>x.independentReview='PASS',x=>x.independentReview.readOnly=false,x=>x.independentReview.sha256='f'.repeat(64),x=>x.results[0].head='a'.repeat(40)]){
 const bad=clone(post);mutate(bad);assert.throws(()=>verifyPostShape(bad,f))}
})
test('independent review requires exact four input hashes and denies recursive/weak evidence',()=>{
 const hashes=Object.fromEntries(reviewInputs.map(p=>[p,'c'.repeat(64)])),review={verdict:'PASS',readOnly:true,freshContext:true,notFounderOrAppSigner:true,scope:'EXACT_H5_APP_CONTROL_ONLY',
 candidate:manifest.candidate,main:manifest.main,manifestSha256:createHash('sha256').update(readFileSync(new URL('./h5-responsive-admission.json',import.meta.url))).digest('hex'),
 reviewedControlParent:manifest.previousControl,controllerSha256:hashes,releaseExecutionAuthorized:false,productCodeReviewedAgain:false,reviewer:'SYNTHETIC ONLY'}
 verifyReview(review,hashes)
 for(const bad of [{verdict:'PARTIAL'},{readOnly:false},{freshContext:false},{notFounderOrAppSigner:false},{releaseExecutionAuthorized:true},
 {candidate:'a'.repeat(40)},{main:'a'.repeat(40)},{manifestSha256:digest},{controllerSha256:{...hashes,self:digest}},{productCodeReviewedAgain:true}])assert.throws(()=>verifyReview({...review,...bad},hashes))
})
test('unknown/full status pages fail closed',()=>{assert.throws(()=>contextEntries(null));assert.throws(()=>contextEntries(Array(100).fill({})));assert.deepEqual(contextEntries([{context:'other'}]),[])})
// Status helpers below use synthetic ports only. They never request a key,
// network, installation token, repository write or real App status.
const issuedAt=new Date(at).toISOString(),expiresAt=fixtureEnd,target='https://github.com/example/synthetic'
const entry={id:123,state:'success',context:'eshop/selective-release-validator',description:'Web App admit '+digest,creator:{id:351820557,login:'e-shop-release-validator[bot]'},target_url:target,created_at:issuedAt}
const args={candidate:manifest.candidate,digest,issuedAt,expiresAt,target,now:()=>at,wait:async()=>{},log:()=>{}}
async function statusFixture(fn){const a=manifest.authorizationWindowStart,b=manifest.deadlineExclusive;try{manifest.authorizationWindowStart=fixtureStart;manifest.deadlineExclusive=fixtureEnd;return await fn()}finally{manifest.authorizationWindowStart=a;manifest.deadlineExclusive=b}}
test('one synthetic POST and original receipt ID readback',()=>statusFixture(async()=>{let reads=0,posts=0,rechecks=0
 const id=await issueOnce({...args,readStatuses:async()=>++reads<=2?[]:[entry],revalidate:async()=>{rechecks++},postStatus:async body=>{posts++;assert.equal(body.description,entry.description);return{id:123}}})
 assert.equal(id,123);assert.equal(posts,1);assert.equal(reads,3);assert.equal(rechecks,1)
}))
test('existing/duplicate status or ref drift stops before POST',()=>statusFixture(async()=>{
 for(const result of [[entry],[entry,entry]]){let posts=0;await assert.rejects(issueOnce({...args,readStatuses:async()=>result,revalidate:async()=>{},postStatus:async()=>{posts++;return{id:123}}}));assert.equal(posts,0)}
 let posts=0;await assert.rejects(issueOnce({...args,readStatuses:async()=>[],revalidate:async()=>{throw Error('drift')},postStatus:async()=>{posts++;return{id:123}}}));assert.equal(posts,0)
}))
test('uncertain POST is never retried',()=>statusFixture(async()=>{let posts=0;await assert.rejects(issueOnce({...args,readStatuses:async()=>[],revalidate:async()=>{},postStatus:async()=>{posts++;throw Error('response lost')}}));assert.equal(posts,1)}))
test('wrong App/ID/state/digest/target/time or absent/duplicate readback never republish',()=>statusFixture(async()=>{
 for(const bad of [{id:124},{state:'failure'},{creator:{id:1,login:'human'}},{description:'wrong '+digest},{target_url:'https://evil.example'},{created_at:'2000-01-01T00:00:00Z'}]){
  let reads=0,posts=0;await assert.rejects(issueOnce({...args,readStatuses:async()=>++reads===1?[]:[{...entry,...bad}],revalidate:async()=>{},postStatus:async()=>{posts++;return{id:123}}}));assert.equal(posts,1)
 }
 for(const result of [[],[entry,entry]]){let reads=0,posts=0;await assert.rejects(issueOnce({...args,readStatuses:async()=>++reads===1?[]:result,revalidate:async()=>{},postStatus:async()=>{posts++;return{id:123}}}));assert.equal(posts,1)}
}))
test('expired/future/overlong status lifetime rejects before POST',()=>statusFixture(async()=>{
 for(const bad of [{now:()=>Date.parse(expiresAt)},{expiresAt:new Date(Date.parse(expiresAt)+1).toISOString()},{issuedAt:new Date(at+1000).toISOString()},
 {issuedAt:'2026-01-01T00:00:00Z',expiresAt:'2026-01-01T01:00:00Z'}]){let posts=0;await assert.rejects(issueOnce({...args,...bad,readStatuses:async()=>[],revalidate:async()=>{},postStatus:async()=>{posts++;return{id:123}}}));assert.equal(posts,0)}
}))
test('eventual readback retains original ID and never POSTs',()=>statusFixture(async()=>{let reads=0;await readIssuedStatus({...args,id:123,readStatuses:async()=>++reads<3?[]:[entry]});assert.equal(reads,3)}))
