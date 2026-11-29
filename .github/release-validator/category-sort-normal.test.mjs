import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {manifest,controlPaths,controllerDigest,candidateShape,verifyAuthorization,verifyRegistration,verifyEvidence,verifySource,contextEntries,readIssuedStatus,issueOnce} from './category-sort-normal.mjs'
const sha=b=>createHash('sha256').update(b).digest('hex')
const control='a'.repeat(40),digest='b'.repeat(64),at=Date.parse(manifest.authorizationWindowStart)+1000
function fixture(){
 const hashes=Object.fromEntries(controlPaths.map(p=>[p,'c'.repeat(64)])),manifestSha=sha(readFileSync(new URL('./category-sort-normal.json',import.meta.url)))
 const review={verdict:'PASS',candidate:manifest.candidate,manifestSha256:manifestSha,controllerSha256:hashes,readOnly:true,freshContext:true,notFounderOrAppSigner:true,evidence:'SYNTHETIC TEST FIXTURE ONLY. Not actual Founder authority, App signing or independent review. '.repeat(3)}
 review.evidenceSha256=sha(review.evidence)
 const receipt=['SYNTHETIC TEST FIXTURE ONLY','RELEASE APPROVED','FIELD PENDING','AGENT_OPERATIONAL_WINDOW_NOT_FOUNDER_SIGNATURE',manifest.product,manifest.candidate,manifest.sourceMainSha,manifest.base,control,manifestSha,controllerDigest(hashes),manifest.authorizationWindowStart,manifest.deadlineExclusive].join('\n')
 const record={releaseId:manifest.releaseId,taskIds:[manifest.taskId],releaseMode:'NORMAL',releaseSha:manifest.candidate,releaseTree:manifest.tree,sourceMainSha:manifest.sourceMainSha,baseProductionSha:manifest.base,productCandidateSha:manifest.product,control,manifestSha256:manifestSha,expiresAt:manifest.deadlineExclusive,migrationCount:0,fieldVerified:false,productionSha:'PENDING',deploymentId:'PENDING',controllerSha256:hashes,controllerDigest:controllerDigest(hashes),founderAuthorization:{approvedBy:'Founder',status:'APPROVED',acceptedProduct:manifest.product,authority:'CURRENT_CHAT_RELEASE_APPROVED',timestampMeaning:'AGENT_OPERATIONAL_WINDOW_NOT_FOUNDER_SIGNATURE',recordedAt:manifest.authorizationWindowStart},signatureLifetimeSeconds:4500,authorizationReceiptSha256:sha(receipt),reviewReceiptSha256:sha(JSON.stringify(review,null,2)+'\n'),validationEvidenceSha256:manifest.evidenceBundleSha256,core:{mode:'REUSED_BASELINE_PLUS_TARGETED_RELEASE',baselineExecuted:105,targetedExpected:22,targetedExecuted:22,targetedPassed:22,coverage:106,failed:0,skipped:0},integration:{expected:28,originalExecuted:28,newlyExecuted:0,reused:28,failed:0,skipped:0,mode:'REUSED_UNAFFECTED_DEPENDENCY_SCOPE'}}
 for(const k of ['issuerInstallationAuthorized','statusPublicationAuthorized','releaseExecutionAuthorized','releaseExecutionRequiresUnexpiredAppStatus'])record[k]=true
 for(const k of ['migrationAuthorized','terminalMutationAuthorized','pilotOrFeedMutationAuthorized','defaultSelectiveValidatorChanged'])record[k]=false
 return{record,receipt,review}
}
test('actual source is exact accepted product plus six frozen-successor governance paths, real ordered NORMAL two-parent tree',()=>verifySource())
test('wrong release SHA/tree/order/number rejects',()=>{
 const good={candidate:manifest.candidate,tree:manifest.tree,parents:[manifest.base,manifest.sourceMainSha]};candidateShape(good)
 for(const bad of [{candidate:control},{tree:control},{parents:good.parents.slice().reverse()},{parents:[manifest.base]}])assert.throws(()=>candidateShape({...good,...bad}))
})
test('synthetic exact authority contract with all PASS verifies',()=>{const f=fixture();verifyAuthorization(f.record,f.receipt,f.review,control,at)})
test('no history waiver, permission expansion, fake field, source drift, expiry or evidence drift',()=>{
 const f=fixture()
 for(const bad of [{releaseMode:'SELECTIVE'},{productCandidateSha:control},{sourceMainSha:control},{baseProductionSha:control},{fieldVerified:true},{productionSha:control},{migrationAuthorized:true},{migrationCount:1},{terminalMutationAuthorized:true},{pilotOrFeedMutationAuthorized:true},{defaultSelectiveValidatorChanged:true},{core:{...f.record.core,failed:1}},{integration:{...f.record.integration,passed:27}},{signatureLifetimeSeconds:86400},{founderAuthorization:{...f.record.founderAuthorization,status:'PENDING'}},{authorizationReceiptSha256:digest},{reviewReceiptSha256:digest},{validationEvidenceSha256:digest},{expiresAt:'2030-01-01T00:00:00Z'}])assert.throws(()=>verifyAuthorization({...f.record,...bad},f.receipt,f.review,control,at))
 assert.throws(()=>verifyAuthorization(f.record,f.receipt,f.review,control,Date.parse(manifest.deadlineExclusive)))
 for(const bad of [{freshContext:false},{readOnly:false},{notFounderOrAppSigner:false},{verdict:'PARTIAL'},{evidence:'fabricated'}])assert.throws(()=>verifyAuthorization(f.record,f.receipt,{...f.review,...bad},control,at))
})
test('actual pinned PASS evidence verifies, changed count/input/raw digest fails',()=>{
 assert(process.env.NORMAL_EVIDENCE_BUNDLE);const raw=readFileSync(process.env.NORMAL_EVIDENCE_BUNDLE);verifyEvidence(raw)
 for(const change of [e=>{e.product=control},e=>{delete e.files['integration-summary.json']},e=>{e.files['targeted-summary.json'].sha256=digest}]){const e=JSON.parse(raw);change(e);assert.throws(()=>verifyEvidence(Buffer.from(JSON.stringify(e))))}
 assert.throws(()=>verifyEvidence(Buffer.concat([raw,Buffer.from(' ')])))
})
test('unknown, full status pages fail closed',()=>{
  assert.throws(()=>contextEntries(null));assert.throws(()=>contextEntries(Array(100).fill({})))
  assert.deepEqual(contextEntries([{context:'other'}]),[])
})
const issuedAt=new Date(at).toISOString(),expiresAt=manifest.deadlineExclusive,target='https://github.com/example/run'
const entry={id:123,state:'success',context:'eshop/selective-release-validator',description:'Category sort normal '+digest,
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
