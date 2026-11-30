// One finite Web App admission in the existing protected workflow. No release execution grant.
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
const manifestPath='.github/release-validator/rc7-web-app-admission.json'
const reviewPath='.github/release-validator/rc7-web-app-admission-review.json'
const manifestSha='bd3b1c6c54e229be110f65b94adbaa821603bd07c4523fcf4bf238956aed0dae'
const sha=b=>createHash('sha256').update(b).digest('hex')
const rawManifest=readFileSync(new URL('./rc7-web-app-admission.json',import.meta.url))
assert.equal(sha(rawManifest),manifestSha)
export const manifest=JSON.parse(rawManifest)
export const reviewInputs=[manifestPath,'.github/release-validator/rc7-web-app-admission.mjs',
 '.github/release-validator/rc7-web-app-admission.test.mjs','.github/workflows/selective-release-validator.yml'].sort()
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
 for(const [k,v] of Object.entries({releaseId:manifest.taskId,releaseSha:manifest.candidate,sourceMainSha:manifest.main,baseProductionSha:manifest.base,
  deploymentId:'PENDING',productionSha:'PENDING',authorizationScope:'EXACT_WEB_APP_ADMISSION_ONLY',releaseExecutionAuthorized:false,
  productionDeploymentAuthorized:false,statusPublicationAuthorized:true,issuerInstallationAuthorized:true,signatureLifetimeSeconds:4500,expiresAt:manifest.deadlineExclusive,migrationCount:0,fieldVerified:false}))assert.deepEqual(record[k],v,k)
 assert.deepEqual(record.includedSourceCommits,[manifest.source]);assert.deepEqual(record.taskIds,[manifest.taskId])
 const a=record.founderAuthorization;assert.equal(a.approvedBy,'Founder');assert.equal(a.status,'APPROVED');assert.equal(a.authorizationScope,'EXACT_WEB_APP_ADMISSION_ONLY')
 assert.deepEqual(a.includedSourceCommits,[manifest.source]);assert.equal(a.authorizedCandidateSha,manifest.candidate);assert.equal(a.recordedAt,manifest.authorizationWindowStart)
 assert.equal(a.approvedAt,manifest.authorizationWindowStart);assert.equal(a.approvedAtMeaning,'AGENT_RECEIPT_RECORDING_TIME_NOT_EXACT_FOUNDER_SIGNATURE_TIME');assert.equal(a.timestampMeaning,'AGENT_OPERATIONAL_WINDOW_NOT_FOUNDER_SIGNATURE');assert.equal(a.authorizationId,manifest.authorizationId)
 const start=Date.parse(manifest.authorizationWindowStart),end=Date.parse(manifest.deadlineExclusive)
 assert(Number.isFinite(start)&&start<=now&&now<end&&end-start===4500000,'Finite App authorization window expired')
 assert(end<=Date.parse(manifest.frozenSignatureExpiresAt));assert.equal(manifest.signatureLifetimeSeconds,4500)
 const receipt=manifest.authorizationReceipt
 for(const term of [manifest.candidate,manifest.main,'批准精确 Web 候选进入受保护 App 发布准入阶段','不授权 release 推进','Production 部署'])assert(receipt.includes(term),'Missing original bounded App authority')
 assert.equal(record.authorizationReceiptSha256,sha(Buffer.from(receipt)))
 assert.equal(record.terminalMutationAuthorized,false);assert.equal(record.defaultSelectiveValidatorChanged,false)
}
export function verifyEvidence(){
 assert(manifest.evidence&&Object.keys(manifest.evidence).length>20)
 let total=0;for(const name of Object.keys(manifest.evidence)){assert(!name.split('/').includes('..'));total+=evidence(name).length}assert(total<16*1024*1024)
 const p=data('closure/PAYLOAD.json');assert.equal(sha(evidence('closure/PAYLOAD.json')),manifest.frozenPayloadSha256)
 assert.equal(p.source,manifest.source);assert.equal(p.projection,manifest.candidate);assert.equal(p.sourceBaseMain,manifest.sourceBase);assert.equal(p.baseProduction,manifest.base)
 assert.equal(p.sourceTree,manifest.sourceTree);assert.equal(p.projectionTree,manifest.tree)
 for(const [name,digest] of Object.entries(p.proofSha256))assert.equal(sha(evidence('closure/'+name)),digest)
 const f=data('closure/FAILURE-DISPOSITION.DRAFT.json');assert.equal(sha(evidence('closure/FAILURE-DISPOSITION.DRAFT.json')),p.failureDispositionSha256)
 assert.equal(f.raw_status,'BLOCKED');assert.equal(f.expires_at,manifest.frozenSignatureExpiresAt)
 const reg=parse(blob(manifest.main,manifest.registrationPath));assert.equal(reg.frozenSuccessorAuthorization.status,'PERSONALLY_APPROVED_EXACT_PAYLOAD')
 assert.equal(reg.frozenSuccessorAuthorization.payloadSha256,manifest.frozenPayloadSha256);assert.equal(reg.frozenSuccessorAuthorization.revokedAt,null)
 assert.equal(reg.failureDisposition.acceptedDraftSha256,p.failureDispositionSha256);assert.equal(reg.failureDisposition.rawFailuresChangedToPass,false)
 const receipt=blob(manifest.main,manifest.frozenReceiptPath);assert.equal(sha(receipt),reg.evidenceSha256[manifest.frozenReceiptPath]);assert(receipt.toString().includes(manifest.frozenPayloadSha256))
 assert.equal(sha(evidence('closure/INDEPENDENT-REVIEW.json')),reg.evidenceSha256[manifest.originalReviewPath])
 for(const [lane,commit,expected,passed,attribution] of [['source',manifest.source,110,106,'candidate_triggered_admission'],['projection',manifest.candidate,106,102,'baseline_reproduced']]){
  const summary=data('closure/'+lane+'-core-summary.json'),raw=evidence('canonical/'+lane+'-core-raw.log')
  assert.equal(summary.metadata.headSha,commit);assert.equal(sha(raw),summary.metadata.rawLogSha256)
  assert(evidence('closure/'+lane+'-core.log').subarray(0,raw.length).equals(raw),'Original raw log prefix changed')
  for(const [k,v] of Object.entries({expected,collected:expected,executed:expected,passed,failed:4,skipped:0,uncollected:0,environmentFailures:0}))assert.equal(summary.counts[k],v)
  assert.equal(summary.metadata.manifestSha256,sha(blob(commit,'scripts/test/manifests/root-core-tests.json')))
  const failures=summary.files.results.filter(r=>r.status==='FAIL').map(r=>r.file).sort()
  assert.deepEqual(failures,f[lane].failures.map(r=>r.test_id).sort());assert.equal(f[lane].failures.length,4)
  for(const row of f[lane].failures){
   assert.equal(row.attribution,attribution);assert.equal(row.raw_status,'FAIL');assert.equal(row.fingerprint,reg.failureDisposition[lane].fingerprints[row.test_id])
   const whole=evidence('closure/'+lane+'-core.log').toString(),segment=whole.split('TEST_START\t'+row.test_id+'\n')[1]?.split('TEST_RESULT\t')[0]
   assert(segment);assert.deepEqual(signatures(segment),row.assertion_signature)
   if(lane==='projection'){const control=evidence('baseline/'+row.test_id.split('/').at(-1)+'.log');assert.equal(sha(control),row.baseline_evidence.sha256);assert.deepEqual(signatures(control),row.assertion_signature)}
  }
 }
 const post=data('post/AFFECTED-CHECKS.json');assert.equal(post.main,manifest.main);assert.equal(post.context,'ACTUAL_FETCHED_MAIN');assert.equal(post.signatureConditionsUnchanged,true)
 assert.equal(post.results.length,5)
 for(const row of post.results){assert.equal(sha(evidence('post/'+row.rawLog)),row.sha256);assert.equal(row.acceptedResult,true)
  const failure=f.source.failures.find(r=>r.test_id===row.file)
  if(failure){assert.equal(row.exit,1);assert.equal(row.matchesSignedFailure,true);assert.deepEqual(signatures(evidence('post/'+row.rawLog)),failure.assertion_signature)}
  else {assert.equal(row.file,'tests/browser-print-readiness.test.ts');assert.equal(row.exit,0)}
 }
}
export function verifySource(){
 assert.equal(git('replace','-l'),'');assert.equal(git('rev-parse','--is-shallow-repository'),'false')
 assert.equal(git('rev-parse',manifest.candidate+'^{tree}'),manifest.tree);assert.equal(git('show','-s','--format=%P',manifest.candidate),manifest.base)
 assert.equal(git('rev-parse',manifest.source+'^{tree}'),manifest.sourceTree);assert.equal(git('show','-s','--format=%P',manifest.source),manifest.sourceBase)
 assert.equal(git('rev-parse',manifest.main+'^{tree}'),manifest.mainTree);assert.equal(git('show','-s','--format=%P',manifest.main),manifest.sourceBase+' '+manifest.admissionHead)
 assert.equal(git('show','-s','--format=%P',manifest.admissionHead),manifest.source);assert.equal(git('rev-parse',manifest.admissionHead+'^{tree}'),manifest.mainTree)
 git('merge-base','--is-ancestor',manifest.source,manifest.main);git('merge-base','--is-ancestor',manifest.base,manifest.main)
 assert.deepEqual(paths(manifest.source,manifest.main),[manifest.registrationPath,manifest.frozenReceiptPath].sort())
 for(const [candidate,base] of [[manifest.candidate,manifest.base],[manifest.source,manifest.sourceBase]]){
  assert.deepEqual(paths(base,candidate),manifest.paths.map(p=>p.path).sort())
  for(const p of manifest.paths){for(const ref of [base,candidate])assert(git('ls-tree',ref,'--',p.path).startsWith('100644 blob '));assert.equal(sha(blob(base,p.path)),p.before);assert.equal(sha(blob(candidate,p.path)),p.after)}
 }
 const mapped=[...git('show','-s','--format=%B',manifest.candidate).matchAll(/\(cherry picked from commit ([a-f0-9]{40})\)/g)].map(x=>x[1]);assert.deepEqual(mapped,[manifest.source])
 for(const [p,digest] of Object.entries(manifest.trustedEngineering)){assert.equal(sha(blob(manifest.main,p)),digest);assert.equal(git('ls-tree',manifest.main,'--',p).split(' ')[0],manifest.trustedModes[p])}
 const config=parse(blob(manifest.candidate,'vercel.json'));assert.deepEqual(config.git.deploymentEnabled,{'**':false,main:false,release:true})
}
export function verifyReview(review,hashes){
 assert.equal(review.verdict,'PASS');assert.equal(review.readOnly,true);assert.equal(review.freshContext,true);assert.equal(review.notFounderOrAppSigner,true)
 assert.equal(review.scope,'EXACT_WEB_APP_CONTROL_ONLY');assert.equal(review.candidate,manifest.candidate);assert.equal(review.main,manifest.main);assert.equal(review.manifestSha256,manifestSha)
 assert.equal(review.reviewedControlParent,manifest.previousControl);assert.deepEqual(Object.keys(review.controllerSha256).sort(),reviewInputs);assert.deepEqual(review.controllerSha256,hashes)
 assert.equal(review.releaseExecutionAuthorized,false);assert.equal(review.productCodeReviewedAgain,false);assert(typeof review.reviewer==='string'&&review.reviewer.length>0)
}
export function defaultSelective(record=manifest.record,main=manifest.main){
 const dir=realpathSync(mkdtempSync(resolve(tmpdir(),'web-app-selective-'))),trusted=resolve(dir,'main'),file=resolve(dir,'record.json')
 try{git('worktree','add','--detach',trusted,main);appendFileSync(file,JSON.stringify(record,null,2)+'\n')
  const output=execFileSync('/bin/bash',[resolve(trusted,'scripts/check-selective-release.sh'),'--record',file,'--production',manifest.base,'--trusted-ref','origin/main','--release-ref','refs/remotes/origin/'+manifest.productRef.slice(11)],{cwd:trusted,env:cleanEnv,timeout:60000,encoding:'utf8'})
  assert(output.includes('AUTHORIZED_SELECTIVE_RELEASE: PASS'));return output
 }finally{if(existsSync(trusted))git('worktree','remove','--force',trusted);rmSync(dir,{recursive:true,force:true})}
}
function readRefs(){
 const refs=['refs/heads/main','refs/heads/release',manifest.productRef,controlRef]
 const live=new Map(git('ls-remote','--heads',origin,...refs).split('\n').map(line=>line.split('\t').reverse()))
 for(const ref of refs){assert.match(live.get(ref)||'',/^[a-f0-9]{40}$/);assert.equal(git('rev-parse','refs/remotes/origin/'+ref.slice(11)),live.get(ref),'Stale checkout ref')}
 return live
}
function validated(expectedDigest){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GITHUB_EVENT_NAME,'push');assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1','No replay of uncertain POST')
 assert.equal(process.env.GITHUB_REPOSITORY,repo);assert.equal(process.env.GITHUB_REF,controlRef)
 const control=process.env.GITHUB_SHA;assert.equal(git('rev-parse','HEAD'),control);assert.equal(git('remote','get-url','origin'),origin);assert.equal(git('status','--porcelain=v1','--untracked-files=all'),'')
 assert.equal(git('show','-s','--format=%P',control),manifest.previousControl);assert.deepEqual(paths(manifest.previousControl,control),controlPaths);for(const p of controlPaths)assert(git('ls-tree',control,'--',p).startsWith('100644 blob '))
 const refs=readRefs(),main=refs.get('refs/heads/main');assert.equal(main,manifest.main);assert.equal(refs.get(controlRef),control);assert.equal(refs.get('refs/heads/release'),manifest.base);assert.equal(refs.get(manifest.productRef),manifest.candidate)
 verifyAuthorization();verifySource();verifyEvidence()
 const hashes=Object.fromEntries(reviewInputs.map(p=>[p,sha(blob(control,p))]));verifyReview(parse(blob(control,reviewPath)),hashes)
 const digest=sha(rawManifest);if(expectedDigest!==undefined)assert.equal(digest,expectedDigest)
 return {main,digest,record:manifest.record,candidate:manifest.candidate}
}
function preflight(){const {main,digest,record}=validated();console.log(defaultSelective(record,main).trim());console.log('EXACT WEB APP ADMISSION ONLY; RAW FAIL/BLOCKED RETAINED; RELEASE EXECUTION NOT AUTHORIZED');appendFileSync(process.env.GITHUB_OUTPUT,'main='+main+'\ndigest='+digest+'\n')}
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
