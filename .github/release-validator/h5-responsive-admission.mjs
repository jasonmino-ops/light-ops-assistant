// INACTIVE TEMPLATE. One exact H5 App admission; no release/deploy execution.
import assert from 'node:assert/strict'
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFileSync, appendFileSync, mkdtempSync, existsSync, rmSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
const repo='jasonmino-ops/light-ops-assistant',origin='https://github.com/'+repo+'.git'
const controlRef='refs/heads/codex/release-validator-control'
const appId=5590705,installationId=178077967,creatorId=351820557
const context='eshop/selective-release-validator',prefix='Web App admit '
const manifestPath='.github/release-validator/h5-responsive-admission.json'
const reviewPath='.github/release-validator/h5-responsive-admission-review.json'
const manifestSha='29b02b54398063a9f25f1e4e534d7c3d26560f3b58558a05299a70ba0c8767ee'
const sha=b=>createHash('sha256').update(b).digest('hex')
const rawManifest=readFileSync(new URL('./h5-responsive-admission.json',import.meta.url))
assert.equal(sha(rawManifest),manifestSha)
export const manifest=JSON.parse(rawManifest)
export const reviewInputs=[manifestPath,'.github/release-validator/h5-responsive-admission.mjs',
 '.github/release-validator/h5-responsive-admission.test.mjs','.github/workflows/selective-release-validator.yml'].sort()
export const controlPaths=[...reviewInputs,reviewPath].sort()
const cleanEnv={PATH:process.env.PATH,HOME:process.env.HOME,LC_ALL:'C',GIT_NO_REPLACE_OBJECTS:'1',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}
const bytes=(...a)=>execFileSync('git',['--no-replace-objects','-c','core.fsmonitor=false',...a],{env:cleanEnv,timeout:30000,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']})
const git=(...a)=>bytes(...a).toString().trim()
const paths=(a,b)=>bytes('diff','--no-ext-diff','--no-textconv','--no-renames','--name-only','-z',a,b).toString().split('\0').filter(Boolean).sort()
const blob=(ref,p)=>{assert(/^(100644|100755) blob /.test(git('ls-tree',ref,'--',p)),'Regular file required: '+p);return bytes('show',ref+':'+p)}
const parse=b=>JSON.parse(b)
export function evidence(name){const e=manifest.evidence[name];assert(e,'Missing pinned evidence');const raw=Buffer.from(e.base64,'base64');assert.equal(raw.length,e.bytes);assert.equal(sha(raw),e.sha256);return raw}
const data=name=>parse(evidence(name))
export function signatures(raw){return [...new Set(raw.toString().split('\n').filter(x=>['AssertionError [ERR_ASSERTION]:','actual:','expected:','operator:',"assert.ok(checkout.indexOf('DINING_CHECKOUT_REQUIRED')"].some(y=>x.includes(y))).map(x=>x.trim()))].sort()}
export function verifyAuthorization(record=manifest.record,now=Date.now()){
 assert.equal(manifest.materialized,true,'Unmaterialized/inactive draft cannot issue an App status')
 for(const [k,v]of Object.entries({releaseId:manifest.taskId,releaseSha:manifest.candidate,sourceMainSha:manifest.main,baseProductionSha:manifest.base,
  deploymentId:'PENDING',productionSha:'PENDING',authorizationScope:'EXACT_H5_APP_ADMISSION_ONLY',releaseExecutionAuthorized:false,
  productionDeploymentAuthorized:false,statusPublicationAuthorized:true,issuerInstallationAuthorized:true,signatureLifetimeSeconds:4500,
  expiresAt:manifest.deadlineExclusive,migrationCount:0,fieldVerified:false,terminalMutationAuthorized:false,defaultSelectiveValidatorChanged:false}))assert.deepEqual(record[k],v,k)
 assert.deepEqual(record.includedSourceCommits,[manifest.source]);assert.deepEqual(record.taskIds,[manifest.taskId])
 const a=record.founderAuthorization;assert.equal(a.approvedBy,'Founder');assert.equal(a.status,'APPROVED');assert.equal(a.authorizationScope,'EXACT_H5_APP_ADMISSION_ONLY')
 assert.deepEqual(a.includedSourceCommits,[manifest.source]);assert.equal(a.authorizedCandidateSha,manifest.candidate)
 assert.equal(a.recordedAt,manifest.authorizationWindowStart);assert.equal(a.approvedAt,manifest.authorizationWindowStart)
 assert.equal(a.approvedAtMeaning,'AGENT_RECEIPT_RECORDING_TIME_NOT_EXACT_FOUNDER_SIGNATURE_TIME')
 assert.equal(a.authorizationId,manifest.authorizationId)
 const start=Date.parse(manifest.authorizationWindowStart),end=Date.parse(manifest.deadlineExclusive)
 assert(Number.isFinite(start)&&start<=now&&now<end&&end-start===4500000,'Finite App authorization window expired')
 assert(end<=Date.parse(manifest.frozenSignatureExpiresAt));assert.equal(manifest.signatureLifetimeSeconds,4500)
 assert.match(manifest.approvedPayloadSha256,/^[a-f0-9]{64}$/)
 assert.equal(manifest.activationRecord.status,'PERSONALLY_APPROVED_EXACT_PAYLOAD')
 assert.equal(manifest.activationRecord.payloadSha256,manifest.approvedPayloadSha256)
 assert.equal(manifest.activationRecord.revokedAt,null)
 for(const term of [manifest.approvedPayloadSha256,manifest.source,manifest.candidate,'Founder','不授权 Production 部署'])assert(manifest.authorizationReceipt.includes(term),'Missing actual exact authority receipt')
 assert.equal(record.authorizationReceiptSha256,sha(Buffer.from(manifest.authorizationReceipt)))
}
export function verifyFixedSource(){
 assert.equal(git('replace','-l'),'');assert.equal(git('rev-parse','--is-shallow-repository'),'false')
 assert.equal(git('rev-parse',manifest.candidate+'^{tree}'),manifest.tree);assert.equal(git('show','-s','--format=%P',manifest.candidate),manifest.base)
 assert.equal(git('rev-parse',manifest.source+'^{tree}'),manifest.sourceTree);assert.equal(git('show','-s','--format=%P',manifest.source),manifest.sourceBase)
 for(const[candidate,base]of [[manifest.candidate,manifest.base],[manifest.source,manifest.sourceBase]]){
  assert.deepEqual(paths(base,candidate),manifest.paths.map(p=>p.path).sort())
  for(const p of manifest.paths){assert(git('ls-tree',candidate,'--',p.path).startsWith('100644 blob '));assert.equal(sha(blob(candidate,p.path)),p.after)
   if(p.before===null)assert.equal(git('ls-tree',base,'--',p.path),'');else{assert(git('ls-tree',base,'--',p.path).startsWith('100644 blob '));assert.equal(sha(blob(base,p.path)),p.before)}}
 }
 const maps=[...git('show','-s','--format=%B',manifest.candidate).matchAll(/\(cherry picked from commit ([a-f0-9]{40})\)/g)].map(x=>x[1]);assert.deepEqual(maps,[manifest.source])
 const config=parse(blob(manifest.candidate,'vercel.json'));assert.deepEqual(config.git.deploymentEnabled,{'**':false,main:false,release:true})
}
export function verifySource(){
 verifyFixedSource();assert.match(manifest.main,/^[a-f0-9]{40}$/);assert.equal(git('rev-parse',manifest.main+'^{tree}'),manifest.mainTree)
 git('merge-base','--is-ancestor',manifest.source,manifest.main);git('merge-base','--is-ancestor',manifest.mainBase,manifest.main)
 // No normal merge of all main into Production. Main may include tablet; the
 // Production candidate is exactly the reviewed eight-file fingerprint above.
 const allowed=new Set(manifest.paths.map(p=>p.path).concat(manifest.allowedGovernancePaths))
 assert(paths(manifest.mainBase,manifest.main).every(p=>allowed.has(p)),'Unapproved main advance')
 for(const p of manifest.paths)assert.equal(sha(blob(manifest.main,p.path)),p.after)
 for(const[p,h]of Object.entries(manifest.trustedEngineering))assert.equal(sha(blob(manifest.main,p)),h)
 const receipt=blob(manifest.main,manifest.authorizationPath).toString()
 assert(receipt.startsWith(evidence('authority/original-authorization.md').toString()),'Old grant receipt changed')
 assert(receipt.includes(manifest.approvedPayloadSha256)&&receipt.includes('PERSONALLY_APPROVED_EXACT_PAYLOAD'))
 assert(receipt.includes(manifest.authorizationReceipt),'Main must retain the actual exact authority receipt')
 assert.equal(sha(blob(manifest.main,manifest.failureEvidencePath)),manifest.failureDispositionSha256)
 assert(blob(manifest.main,manifest.dispositionPath).toString().includes(manifest.failureDispositionSha256))
 assert.equal(sha(blob(manifest.main,manifest.scopePath)),manifest.finalScopeSha256)
}
export function verifyPostShape(post,failures){
 assert(post&&typeof post==='object','Missing actual post-main evidence')
 assert.equal(post.main,manifest.main);assert.equal(post.context,'ACTUAL_FETCHED_MAIN')
 const expected=failures.map(r=>r.test_id).sort();assert.equal(post.results?.length,4)
 assert.deepEqual(post.results.map(r=>r.file).sort(),expected,'Post-main failure set must exactly cover all four unique identities')
 for(const row of post.results){assert.equal(row.exit,1);assert.equal(row.head,manifest.main);const old=failures.find(x=>x.test_id===row.file);assert(old)
  assert.match(row.sha256,/^[a-f0-9]{64}$/);assert.equal(typeof row.base64,'string');const raw=Buffer.from(row.base64,'base64');assert.equal(sha(raw),row.sha256);assert.deepEqual(signatures(raw),old.assertion_signature)}
 const s=post.scope;assert.equal(s?.status,'PASS');assert.equal(s.candidate,manifest.candidate);assert.equal(s.inputTree,manifest.tree)
 assert.equal(s.branch,manifest.productRef.slice(11));assert.deepEqual(s.files,manifest.paths.map(x=>x.path).sort())
 assert.deepEqual(s.argv,['node','scripts/guards/check-change-scope.js','--task-id',manifest.taskId,'--files',s.files.join(',')])
 assert.match(s.trustedMain,/^[a-f0-9]{40}$/);assert.match(s.scopeRecordSha256,/^[a-f0-9]{64}$/);assert.match(s.gateConfigSha256,/^[a-f0-9]{64}$/)
 assert.match(s.sha256,/^[a-f0-9]{64}$/);assert.equal(typeof s.base64,'string');const scopeRaw=Buffer.from(s.base64,'base64');assert.equal(sha(scopeRaw),s.sha256)
 const lines=scopeRaw.toString().trim().split('\n');assert.equal(lines.pop(),'PASS');assert.equal(lines.length,8)
 assert.deepEqual(lines.map(l=>{assert(l.includes(' ALLOWED'));assert(!/BLOCKED|ERROR/.test(l));return l.split(' ALLOWED')[0]}).sort(),s.files)
 for(const[name,argv]of [['typecheck',['node_modules/.bin/tsc','--noEmit']],['build',['node_modules/.bin/next','build']]]){
  const x=post[name];assert.equal(x?.exit,0);assert.equal(x.candidate,manifest.candidate);assert.equal(x.inputTree,manifest.tree)
  assert.deepEqual(x.argv,argv);assert.equal(x.workingTreeClean,true);assert.match(x.sha256,/^[a-f0-9]{64}$/);assert.equal(typeof x.base64,'string')
  assert.equal(sha(Buffer.from(x.base64,'base64')),x.sha256);assert.match(x.toolchainSha256,/^[a-f0-9]{64}$/)
 }
 const r=post.independentReview;assert.equal(r?.verdict,'PASS');assert.equal(r.freshContext,true);assert.equal(r.readOnly,true)
 assert.equal(r.candidate,manifest.candidate);assert.equal(r.tree,manifest.tree);assert.equal(r.source,manifest.source)
 assert.equal(r.scope,'EXACT_H5_SOURCE_AND_PROJECTION_ADMISSION');assert.equal(r.rawCoreStatus,'BLOCKED')
 assert.match(r.sha256,/^[a-f0-9]{64}$/);assert.equal(typeof r.base64,'string');const raw=Buffer.from(r.base64,'base64');assert.equal(sha(raw),r.sha256)
 const review=parse(raw);for(const k of ['verdict','freshContext','readOnly','candidate','tree','source','scope','rawCoreStatus'])assert.deepEqual(review[k],r[k])
 assert.equal(typeof review.reviewer,'string');assert(review.reviewer.length>0)
}
function verifyPostGitBindings(post){
 const s=post.scope;git('merge-base','--is-ancestor',s.trustedMain,manifest.main)
 assert.equal(sha(blob(s.trustedMain,manifest.scopePath)),s.scopeRecordSha256)
 assert.equal(sha(blob(s.trustedMain,'docs/change-gates/gate-config.json')),s.gateConfigSha256)
 assert.equal(s.gateConfigSha256,manifest.trustedEngineering['docs/change-gates/gate-config.json'])
 const registry=parse(blob(s.trustedMain,manifest.scopePath));assert.equal(registry.taskId,manifest.taskId)
 const entries=registry.additionalAuthorizations?.filter(x=>x.featureBranch===s.branch)||[];assert.equal(entries.length,1)
 const grant=entries[0];assert.equal(grant.authorizationId,'PRODUCTION-H5-PROJECTION');assert.equal(grant.status,'ACTIVE')
 assert.equal(grant.approvedBy,'Founder');assert.equal(grant.lineageMode,'PRE_COMMIT_CONTENT_SHA256');assert.equal(grant.baseOriginMainSha,manifest.scopeBase)
 const protectedPaths=['app/menu/page.tsx','app/menu/orders/page.tsx'].sort();assert.deepEqual([...grant.authorizedPaths].sort(),protectedPaths)
 assert.deepEqual(Object.keys(grant.authorizedPathSha256).sort(),protectedPaths)
 for(const p of protectedPaths)assert.equal(grant.authorizedPathSha256[p],manifest.paths.find(x=>x.path===p).after)
 git('merge-base','--is-ancestor',manifest.scopeBase,manifest.candidate);git('merge-base','--is-ancestor',manifest.scopeBase,s.trustedMain)
}

export function verifyEvidence(requirePost=true){
 let total=0;for(const n of Object.keys(manifest.evidence)){assert(!n.split('/').includes('..'));total+=evidence(n).length}assert(total<16*1024*1024)
 const f=data('FAILURE-DISPOSITION.DRAFT.json');assert.equal(sha(evidence('FAILURE-DISPOSITION.DRAFT.json')),manifest.failureDispositionSha256)
 assert.equal(f.raw_status,'BLOCKED');assert.equal(f.expires_at,manifest.frozenSignatureExpiresAt)
 const expected={source:[manifest.source,110,106],sourceBaseline:[manifest.sourceBaseline,110,106],production:[manifest.base,106,102],projection:[manifest.candidate,106,102]}
 for(const[lane,[commit,count,passed]]of Object.entries(expected)){
  const summary=data(lane+'/summary.json'),raw=evidence(lane+'/raw.log');assert.equal(summary.metadata.headSha,commit);assert.equal(summary.metadata.rawLogSha256,sha(raw))
  for(const[k,v]of Object.entries({expected:count,collected:count,executed:count,passed,failed:4,skipped:0,uncollected:0,environmentFailures:0}))assert.equal(summary.counts[k],v)
  assert.equal(summary.overallStatus,'BLOCKED');assert.equal(summary.metadata.manifestSha256,sha(blob(commit,'scripts/test/manifests/root-core-tests.json')))
  const failures=summary.files.results.filter(r=>r.status==='FAIL').map(r=>r.file).sort();assert.deepEqual(failures,f.lanes[lane].failures.map(r=>r.test_id).sort())
  assert.equal(f.lanes[lane].failures.length,4)
  for(const row of f.lanes[lane].failures){assert.equal(row.raw_status,'FAIL');assert.equal(row.attribution,'baseline_reproduced')
   const segment=raw.toString().split('TEST_START\t'+row.test_id+'\n')[1]?.split('TEST_RESULT\t')[0];assert(segment);assert.deepEqual(signatures(segment),row.assertion_signature)
   assert.equal(sha(Buffer.from(JSON.stringify(row.assertion_signature))),row.fingerprint)}
 }
 assert.deepEqual(f.lanes.source.completeResults,f.lanes.sourceBaseline.completeResults)
 assert.deepEqual(f.lanes.production.completeResults,f.lanes.projection.completeResults)
 for(const[a,b]of [['source','sourceBaseline'],['projection','production']])for(let i=0;i<4;i++)assert.deepEqual(f.lanes[a].failures[i].assertion_signature,f.lanes[b].failures[i].assertion_signature)
 // Actual post-main evidence is an enumerated materialization input, never a
 // fabricated PASS or an expansion of the four signed failure identities.
 if(!requirePost)return;
 const post=manifest.postMainEvidence;verifyPostShape(post,f.lanes.source.failures);verifyPostGitBindings(post);
}
export function verifyReview(review,hashes){
 assert.equal(review.verdict,'PASS');assert.equal(review.readOnly,true);assert.equal(review.freshContext,true);assert.equal(review.notFounderOrAppSigner,true)
 assert.equal(review.scope,'EXACT_H5_APP_CONTROL_ONLY');assert.equal(review.candidate,manifest.candidate);assert.equal(review.main,manifest.main)
 assert.equal(review.manifestSha256,manifestSha);assert.equal(review.reviewedControlParent,manifest.previousControl)
 assert.deepEqual(Object.keys(review.controllerSha256).sort(),reviewInputs);assert.deepEqual(review.controllerSha256,hashes)
 assert.equal(review.releaseExecutionAuthorized,false);assert.equal(review.productCodeReviewedAgain,false);assert(typeof review.reviewer==='string'&&review.reviewer.length>0)
}
export function defaultSelective(record=manifest.record,main=manifest.main){
 const dir=realpathSync(mkdtempSync(resolve(tmpdir(),'h5-app-selective-'))),trusted=resolve(dir,'main'),file=resolve(dir,'record.json')
 try{git('worktree','add','--detach',trusted,main);appendFileSync(file,JSON.stringify(record,null,2)+'\n')
  const output=execFileSync('/bin/bash',[resolve(trusted,'scripts/check-selective-release.sh'),'--record',file,'--production',manifest.base,'--trusted-ref','origin/main','--release-ref','refs/remotes/origin/'+manifest.productRef.slice(11)],{cwd:trusted,env:cleanEnv,timeout:60000,encoding:'utf8'})
  assert(output.includes('AUTHORIZED_SELECTIVE_RELEASE: PASS'));return output
 }finally{if(existsSync(trusted))git('worktree','remove','--force',trusted);rmSync(dir,{recursive:true,force:true})}
}
function readRefs(){
 const refs=['refs/heads/main','refs/heads/release',manifest.productRef,controlRef]
 const live=new Map(git('ls-remote','--heads',origin,...refs).split('\n').map(line=>line.split('\t').reverse()))
 for(const ref of refs){assert.match(live.get(ref)||'',/^[a-f0-9]{40}$/);assert.equal(git('rev-parse','refs/remotes/origin/'+ref.slice(11)),live.get(ref),'Stale checkout ref')}return live
}
function validated(expectedDigest){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GITHUB_EVENT_NAME,'push');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1','No replay of uncertain POST')
 assert.equal(process.env.GITHUB_REPOSITORY,repo);assert.equal(process.env.GITHUB_REF,controlRef)
 const control=process.env.GITHUB_SHA;assert.equal(git('rev-parse','HEAD'),control);assert.equal(git('remote','get-url','origin'),origin);assert.equal(git('status','--porcelain=v1','--untracked-files=all'),'')
 assert.equal(git('show','-s','--format=%P',control),manifest.previousControl);assert.deepEqual(paths(manifest.previousControl,control),controlPaths)
 for(const p of controlPaths)assert(git('ls-tree',control,'--',p).startsWith('100644 blob '))
 const refs=readRefs(),main=refs.get('refs/heads/main');assert.equal(main,manifest.main);assert.equal(refs.get(controlRef),control);assert.equal(refs.get('refs/heads/release'),manifest.base);assert.equal(refs.get(manifest.productRef),manifest.candidate)
 verifyAuthorization();verifySource();verifyEvidence()
 const hashes=Object.fromEntries(reviewInputs.map(p=>[p,sha(blob(control,p))]));verifyReview(parse(blob(control,reviewPath)),hashes)
 const digest=sha(rawManifest);if(expectedDigest!==undefined)assert.equal(digest,expectedDigest)
 return {main,digest,record:manifest.record,candidate:manifest.candidate}
}
function preflight(){const {main,digest,record}=validated();console.log(defaultSelective(record,main).trim());console.log('EXACT H5 APP ADMISSION ONLY; RAW FAIL/BLOCKED RETAINED; RELEASE EXECUTION NOT AUTHORIZED');appendFileSync(process.env.GITHUB_OUTPUT,'main='+main+'\ndigest='+digest+'\n')}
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
    assert.equal(info.parents?.length,1);assert.equal(info.parents[0].sha,git('show','-s','--format=%P',candidate))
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
    defaultSelective(checked.record,main)
    const issuedAt=new Date(Math.floor(Date.now()/1000)*1000).toISOString()
    const expiresAt=new Date(Math.min(Date.parse(issuedAt)+record.signatureLifetimeSeconds*1000,Date.parse(record.expiresAt))).toISOString()
    const target='https://github.com/'+repo+'/actions/runs/'+process.env.GITHUB_RUN_ID+'#record='+digest+'&expires='+encodeURIComponent(expiresAt)
    await issueOnce({candidate,digest,issuedAt,expiresAt,target,
      readStatuses:()=>request(statusPath+'&page=1',token),
      revalidate:()=>{const final=validated(digest);assert.equal(final.main,main)},
      postStatus:body=>request(root+'/statuses/'+candidate,token,'POST',body)})
    console.log(JSON.stringify({candidate,appId,status:'success',recordSha256:digest,issuedAt,expiresAt}))
  } finally { await request('/installation/token',token,'DELETE') }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {
    assert(process.argv.length===3&&['preflight','publish'].includes(process.argv[2]))
    if(process.argv[2]==='preflight') preflight(); else await publish()
  } catch(error) { console.error('BLOCKED:',error instanceof Error&&!error.cmd?error.message:'Trusted command failed');process.exitCode=1 }
}
