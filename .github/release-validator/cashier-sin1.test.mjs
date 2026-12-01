import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {manifest,reviewInputs,verifyAuthorization,verifyFixedSource,verifySource,verifyEvidence,verifyReview,defaultSelective,contextEntries,readIssuedStatus,issueOnce} from './cashier-sin1.mjs'
const clone=x=>JSON.parse(JSON.stringify(x)),digest='b'.repeat(64)
const fixtureStart='2026-12-01T08:55:00.000Z',fixtureEnd='2026-12-01T10:10:00.000Z',at=Date.parse(fixtureStart)+1000
test('actual two-file source/projection, x mapping, sole parent and exact one-function delta',()=>verifyFixedSource())
test('actual exact Founder authorization is current and cannot extend candidate or privileges',()=>{
 verifyAuthorization()
 const record=manifest.record
 for(const bad of [{releaseSha:'a'.repeat(40)},{sourceMainSha:'a'.repeat(40)},{baseProductionSha:'a'.repeat(40)},
 {includedSourceCommits:[]},{taskIds:['OTHER']},{statusPublicationAuthorized:false},{issuerInstallationAuthorized:false},
 {releaseExecutionAuthorized:true},{productionDeploymentAuthorized:true},{migrationCount:1},{terminalMutationAuthorized:true},
 {fieldVerified:true},{defaultSelectiveValidatorChanged:true},{signatureLifetimeSeconds:86400},
 {founderAuthorization:{...record.founderAuthorization,status:'PENDING'}}])assert.throws(()=>verifyAuthorization({...clone(record),...bad}))
 assert.throws(()=>verifyAuthorization(record,Date.parse(manifest.deadlineExclusive)))
})
test('materialized main receipts, default engineering bytes and all approved RAW evidence verify',()=>{verifySource();verifyEvidence();assert(defaultSelective().includes('AUTHORIZED_SELECTIVE_RELEASE: PASS'))})
test('region candidate cannot add another path or pretend one-file or broad default migration',()=>{
 const save=clone(manifest.paths)
 try{manifest.paths.push({path:'app/api/cashier/sales/route.ts'});assert.throws(()=>verifyFixedSource())}finally{manifest.paths=save}
})
test('missing/tampered evidence, new failure and changed statement fail closed',()=>{
 for(const n of ['source/raw.log','projection/summary.json','sealed-failure-comparison.json','FOUNDER-ORIGINAL.txt']){
  const save=manifest.evidence[n]
  try{delete manifest.evidence[n];assert.throws(()=>verifyEvidence());if(n==='FOUNDER-ORIGINAL.txt')assert.throws(()=>verifyAuthorization())}finally{manifest.evidence[n]=save}
 }
 const f=manifest.failures;try{manifest.failures=[...f,{test:'tests/extra.test.ts',signature:[]}];assert.throws(()=>verifyEvidence())}finally{manifest.failures=f}
})
test('precise control review binds all four inputs and denies extra/self approval',()=>{
 const hashes=Object.fromEntries(reviewInputs.map(p=>[p,'c'.repeat(64)]))
 const r={verdict:'PASS',readOnly:true,freshContext:true,notFounderOrAppSigner:true,scope:'EXACT_CASHIER_SIN1_APP_CONTROL_ONLY',
 candidate:manifest.candidate,main:manifest.main,manifestSha256:createHash('sha256').update(readFileSync(new URL('./cashier-sin1.json',import.meta.url))).digest('hex'),
 reviewedControlParent:manifest.previousControl,controllerSha256:hashes,releaseExecutionAuthorized:false,defaultGuardChanged:false,reviewer:'SYNTHETIC TEST ONLY'}
 verifyReview(r,hashes)
 for(const bad of [{verdict:'PARTIAL'},{readOnly:false},{freshContext:false},{notFounderOrAppSigner:false},{releaseExecutionAuthorized:true},
 {defaultGuardChanged:true},{candidate:'a'.repeat(40)},{main:'a'.repeat(40)},{manifestSha256:digest},{controllerSha256:{...hashes,self:digest}}])assert.throws(()=>verifyReview({...r,...bad},hashes))
})
test('unknown/full status histories fail closed',()=>{assert.throws(()=>contextEntries(null));assert.throws(()=>contextEntries(Array(100).fill({})));assert.deepEqual(contextEntries([{context:'other'}]),[])})
// Status helpers below use synthetic ports only. They never request a key,
// network, installation token, repository write or real App status.
const issuedAt=new Date(at).toISOString(),expiresAt=fixtureEnd,target='https://github.com/example/synthetic'
const entry={id:123,state:'success',context:'eshop/selective-release-validator',description:'Cashier sin1 '+digest,creator:{id:351820557,login:'e-shop-release-validator[bot]'},target_url:target,created_at:issuedAt}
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
