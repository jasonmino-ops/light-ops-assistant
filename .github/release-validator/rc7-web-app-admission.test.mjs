import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {manifest,reviewInputs,verifyAuthorization,verifyEvidence,verifySource,verifyReview,defaultSelective,contextEntries,readIssuedStatus,issueOnce} from './rc7-web-app-admission.mjs'
import {createHash} from 'node:crypto'
const digest='b'.repeat(64),at=Date.parse(manifest.authorizationWindowStart)+1000
const clone=x=>JSON.parse(JSON.stringify(x))
test('actual candidate/source/main/parent/tree/four paths and trusted scripts verify',()=>verifySource())
test('real bounded App authority verifies without release execution permission',()=>verifyAuthorization(manifest.record,at))
test('wrong candidate/main/base/map/auth, permission expansion and expiry reject',()=>{
 for(const bad of [{releaseSha:'a'.repeat(40)},{sourceMainSha:'a'.repeat(40)},{baseProductionSha:'a'.repeat(40)},
  {includedSourceCommits:[]},{releaseExecutionAuthorized:true},{productionDeploymentAuthorized:true},{statusPublicationAuthorized:false},
  {issuerInstallationAuthorized:false},{signatureLifetimeSeconds:86400},{fieldVerified:true},{migrationCount:1},{defaultSelectiveValidatorChanged:true},
  {authorizationScope:'RELEASE_EXECUTION'},{expiresAt:'2030-01-01T00:00:00Z'},
  {founderAuthorization:{...manifest.record.founderAuthorization,status:'PENDING'}}])assert.throws(()=>verifyAuthorization({...manifest.record,...bad},at))
 assert.throws(()=>verifyAuthorization(manifest.record,Date.parse(manifest.deadlineExclusive)))
})
test('all original signed raw evidence and actual main five affected checks verify',()=>verifyEvidence())
test('changed or missing evidence rejects without relabeling any raw failure',()=>{
 const name='closure/projection-core-summary.json',saved=manifest.evidence[name]
 try{manifest.evidence[name]={...saved,base64:Buffer.from('{}').toString('base64')};assert.throws(()=>verifyEvidence());delete manifest.evidence[name];assert.throws(()=>verifyEvidence())}
 finally{manifest.evidence[name]=saved}
 verifyEvidence()
})
test('unchanged V1 validator verifies only candidate content approval; no branch or deployment write',()=>{
 assert(defaultSelective().includes('AUTHORIZED_SELECTIVE_RELEASE: PASS'))
 assert.equal(manifest.record.releaseExecutionAuthorized,false);assert.equal(manifest.record.productionDeploymentAuthorized,false)
})
test('review contract hashes only four inputs; missing, self-recursive or weak review rejects',()=>{
 const hashes=Object.fromEntries(reviewInputs.map(p=>[p,'c'.repeat(64)]));const review={verdict:'PASS',readOnly:true,freshContext:true,notFounderOrAppSigner:true,
  scope:'EXACT_WEB_APP_CONTROL_ONLY',candidate:manifest.candidate,main:manifest.main,manifestSha256:createHash('sha256').update(readFileSync(new URL('./rc7-web-app-admission.json',import.meta.url))).digest('hex'),
  reviewedControlParent:manifest.previousControl,controllerSha256:hashes,releaseExecutionAuthorized:false,productCodeReviewedAgain:false,reviewer:'SYNTHETIC ONLY'}
 verifyReview(review,hashes)
 for(const bad of [{verdict:'PARTIAL'},{readOnly:false},{freshContext:false},{notFounderOrAppSigner:false},{releaseExecutionAuthorized:true},
  {candidate:'a'.repeat(40)},{main:'a'.repeat(40)},{manifestSha256:digest},{controllerSha256:{...hashes,self:digest}},{productCodeReviewedAgain:true}])assert.throws(()=>verifyReview({...review,...bad},hashes))
})
test('unknown/full status pages fail closed',()=>{assert.throws(()=>contextEntries(null));assert.throws(()=>contextEntries(Array(100).fill({})));assert.deepEqual(contextEntries([{context:'other'}]),[])})
const issuedAt=new Date(at).toISOString(),expiresAt=manifest.deadlineExclusive,target='https://github.com/example/run'
const entry={id:123,state:'success',context:'eshop/selective-release-validator',description:'Web App admit '+digest,
 creator:{id:351820557,login:'e-shop-release-validator[bot]'},target_url:target,created_at:issuedAt}
const args={candidate:manifest.candidate,digest,issuedAt,expiresAt,target,now:()=>at,wait:async()=>{},log:()=>{}}
test('one synthetic POST and original ID readback; no key or network',async()=>{let reads=0,posts=0,rechecks=0
 const id=await issueOnce({...args,readStatuses:async()=>++reads<=2?[]:[entry],revalidate:async()=>{rechecks++},postStatus:async body=>{posts++;assert.equal(body.description,entry.description);return{id:123}}})
 assert.equal(id,123);assert.equal(posts,1);assert.equal(reads,3);assert.equal(rechecks,1)
})
test('existing/duplicate status or ref drift stops before POST',async()=>{
 for(const result of [[entry],[entry,entry]]){let posts=0;await assert.rejects(issueOnce({...args,readStatuses:async()=>result,revalidate:async()=>{},postStatus:async()=>{posts++;return{id:123}}}));assert.equal(posts,0)}
 let posts=0;await assert.rejects(issueOnce({...args,readStatuses:async()=>[],revalidate:async()=>{throw Error('drift')},postStatus:async()=>{posts++;return{id:123}}}));assert.equal(posts,0)
})
test('uncertain POST is never retried',async()=>{let posts=0;await assert.rejects(issueOnce({...args,readStatuses:async()=>[],revalidate:async()=>{},postStatus:async()=>{posts++;throw Error('response lost')}}));assert.equal(posts,1)})
test('wrong App/original ID/state/digest/target/time, absent/duplicate readback never republish',async()=>{
 for(const bad of [{id:124},{state:'failure'},{creator:{id:1,login:'human'}},{description:'wrong '+digest},{target_url:'https://evil.example'},{created_at:'2000-01-01T00:00:00Z'}]){
  let reads=0,posts=0;await assert.rejects(issueOnce({...args,readStatuses:async()=>++reads===1?[]:[{...entry,...bad}],revalidate:async()=>{},postStatus:async()=>{posts++;return{id:123}}}));assert.equal(posts,1)
 }
 for(const result of [[],[entry,entry]]){let reads=0,posts=0;await assert.rejects(issueOnce({...args,readStatuses:async()=>++reads===1?[]:result,revalidate:async()=>{},postStatus:async()=>{posts++;return{id:123}}}));assert.equal(posts,1)}
})
test('expired/future/overlong status window rejects before POST',async()=>{
 for(const bad of [{now:()=>Date.parse(expiresAt)},{expiresAt:new Date(Date.parse(expiresAt)+1).toISOString()},
  {issuedAt:new Date(at+1000).toISOString()},{issuedAt:'2026-01-01T00:00:00Z',expiresAt:'2026-01-01T01:00:00Z'}]){
  let posts=0;await assert.rejects(issueOnce({...args,...bad,readStatuses:async()=>[],revalidate:async()=>{},postStatus:async()=>{posts++;return{id:123}}}));assert.equal(posts,0)
 }
})
test('eventual readback keeps the original ID and never POSTs',async()=>{let reads=0;await readIssuedStatus({...args,id:123,readStatuses:async()=>++reads<3?[]:[entry]});assert.equal(reads,3)})
