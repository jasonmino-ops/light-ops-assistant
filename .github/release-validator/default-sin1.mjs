// One exact project-default sin1 successor in the existing protected App workflow.
// App admission does not execute a release, migration, trade, retry or print.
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
const context='eshop/selective-release-validator',prefix='Default sin1 '
const manifestPath='.github/release-validator/default-sin1.json'
const reviewPath='.github/release-validator/default-sin1-review.json'
const manifestSha='d4a1933b82eebcbd3a410c603d97cfc01d7a6975b1f458e8ae5abc73cde4681f'
const sha=b=>createHash('sha256').update(b).digest('hex')
const rawManifest=readFileSync(new URL('./default-sin1.json',import.meta.url))
assert.equal(sha(rawManifest),manifestSha)
export const manifest=JSON.parse(rawManifest)
export const reviewInputs=[manifestPath,'.github/release-validator/default-sin1.mjs',
 '.github/release-validator/default-sin1.test.mjs','.github/workflows/selective-release-validator.yml'].sort()
export const controlPaths=[...reviewInputs,reviewPath].sort()
const cleanEnv={PATH:process.env.PATH,HOME:process.env.HOME,LC_ALL:'C',GIT_NO_REPLACE_OBJECTS:'1',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'}
const bytes=(...a)=>execFileSync('git',['--no-replace-objects','-c','core.fsmonitor=false',...a],{env:cleanEnv,timeout:30000,maxBuffer:64*1024*1024,stdio:['ignore','pipe','pipe']})
const git=(...a)=>bytes(...a).toString().trim()
const paths=(a,b)=>bytes('diff','--no-ext-diff','--no-textconv','--no-renames','--name-only','-z',a,b).toString().split('\0').filter(Boolean).sort()
const blob=(ref,p)=>{assert(/^(100644|100755) blob /.test(git('ls-tree',ref,'--',p)),'Regular file required: '+p);return bytes('show',ref+':'+p)}
export function evidence(name){const e=manifest.evidence[name];assert(e,'Missing pinned evidence');const raw=Buffer.from(e.base64,'base64');assert.equal(raw.length,e.bytes);assert.equal(sha(raw),e.sha256);return raw}
export function signatures(raw){return [...new Set(raw.toString().split('\n').filter(x=>['AssertionError [ERR_ASSERTION]:','actual:','expected:','operator:',"assert.ok(checkout.indexOf('DINING_CHECKOUT_REQUIRED')"].some(y=>x.includes(y))).map(x=>x.trim()))].sort()}
export function verifyAuthorization(record=manifest.record,now=Date.now()){
 assert.equal(manifest.materialized,true)
 for(const[k,v]of Object.entries({releaseId:manifest.taskId,releaseSha:manifest.candidate,sourceMainSha:manifest.main,baseProductionSha:manifest.base,
  deploymentId:'PENDING',productionSha:'PENDING',statusPublicationAuthorized:true,issuerInstallationAuthorized:true,
  authorizationScope:'EXACT_DEFAULT_SIN1_APP_ADMISSION_ONLY',releaseExecutionAuthorized:false,productionDeploymentAuthorized:false,
  signatureLifetimeSeconds:4500,expiresAt:manifest.deadlineExclusive,migrationCount:0,fieldVerified:false,
  terminalMutationAuthorized:false,defaultSelectiveValidatorChanged:false}))assert.deepEqual(record[k],v,k)
 assert.deepEqual(record.taskIds,[manifest.taskId]);assert.deepEqual(record.includedSourceCommits,[manifest.source])
 const a=record.founderAuthorization;assert.equal(a.approvedBy,'Founder');assert.equal(a.status,'APPROVED')
 assert.equal(a.authorizedCandidateSha,manifest.candidate);assert.deepEqual(a.includedSourceCommits,[manifest.source])
 assert.equal(a.approvedAt,manifest.authorizationWindowStart);assert.equal(a.recordedAt,manifest.authorizationWindowStart)
 assert.equal(a.approvedAtMeaning,'AGENT_OPERATIONAL_WINDOW_NOT_EXACT_FOUNDER_SIGNATURE_TIME')
 assert.equal(a.authorizationId,'CURRENT-CHAT-DEFAULT-SIN1-EXACT-5E0597B4F')
 const start=Date.parse(manifest.authorizationWindowStart),end=Date.parse(manifest.deadlineExclusive)
 assert(Number.isFinite(start)&&start<=now&&now<end&&end-start===4500000,'Finite App authorization window expired')
 assert(end<=Date.parse(manifest.evidenceExpiry));assert.equal(manifest.signatureLifetimeSeconds,4500)
 const authority=evidence('FOUNDER-ORIGINAL.txt').toString()
 for(const term of ['批准新投影 `5e0597b4f` 的精确四项历史失败处置','保留原始 RAW FAIL','不修改默认基线及治理守卫','授权完成 App 准入、受保护 release 及 Production 发布','完整保留当前生产 H5 能力','若生产基线再次变化，停止发布'])assert(authority.includes(term))
 assert.equal(record.authorizationReceiptSha256,sha(evidence('FOUNDER-ORIGINAL.txt')))
 const receipt=JSON.parse(evidence('FOUNDER-RECEIPT.json')),gate=JSON.parse(evidence('GATE.DRAFT.json'))
 assert.equal(receipt.originalSHA256,sha(evidence('FOUNDER-ORIGINAL.txt')));assert.equal(receipt.approvedGateSHA256,manifest.approvedGateSha256)
 assert.equal(receipt.productionReleaseAuthorized,true);assert.equal(receipt.projection,manifest.candidate);assert.equal(receipt.projectionTree,manifest.tree);assert.equal(receipt.productionBase,manifest.base)
 assert.equal(receipt.rawFailRetained,true);assert.equal(receipt.defaultBaselineChanged,false);assert.equal(receipt.guardRelaxed,false)
 assert.equal(gate.source,manifest.source);assert.equal(gate.projection,manifest.candidate);assert.equal(gate.projectionTree,manifest.tree)
 assert.equal(gate.productionBase,manifest.base);assert.equal(gate.failureSetSha256,manifest.failureSetSha256)
}
export function verifyFixedSource(){
 assert.equal(git('replace','-l'),'');assert.equal(git('rev-parse','--is-shallow-repository'),'false')
 assert.deepEqual(manifest.paths.map(p=>p.path).sort(),['tests/network-release-deployment-policy.test.cjs','vercel.json'])
 for(const[commit,base,tree]of [[manifest.source,manifest.sourceBase,manifest.sourceTree],[manifest.candidate,manifest.base,manifest.tree]]){
  assert.equal(git('rev-parse',commit+'^{tree}'),tree);assert.equal(git('show','-s','--format=%P',commit),base)
  assert.deepEqual(paths(base,commit),manifest.paths.map(p=>p.path).sort())
  for(const p of manifest.paths){assert(git('ls-tree',commit,'--',p.path).startsWith('100644 blob '));assert.equal(sha(blob(commit,p.path)),p.after);assert.equal(sha(blob(base,p.path)),p.before)}
 }
 assert.deepEqual([...git('show','-s','--format=%B',manifest.candidate).matchAll(/\(cherry picked from commit ([a-f0-9]{40})\)/g)].map(x=>x[1]),[manifest.source])
 const before=JSON.parse(blob(manifest.base,'vercel.json'));before.regions=['sin1']
 const after=JSON.parse(blob(manifest.candidate,'vercel.json'));assert.deepEqual(after,before)
 assert.deepEqual(after.git.deploymentEnabled,{'**':false,main:false,release:true})
}
export function verifySource(){
 verifyFixedSource();assert.equal(git('rev-parse',manifest.main+'^{tree}'),manifest.mainTree)
 git('merge-base','--is-ancestor',manifest.source,manifest.main);git('merge-base','--is-ancestor',manifest.mainBase,manifest.main)
 assert.deepEqual(paths(manifest.mainBase,manifest.main),Object.keys(manifest.governanceHashes).sort())
 for(const[p,h]of Object.entries(manifest.governanceHashes))assert.equal(sha(blob(manifest.main,p)),h)
 for(const p of manifest.paths)assert.equal(sha(blob(manifest.main,p.path)),p.after)
 for(const[p,h]of Object.entries(manifest.trustedEngineering))assert.equal(sha(blob(manifest.main,p)),h)
 git('merge-base','--is-ancestor',manifest.base,manifest.main)
 const registered=JSON.parse(blob(manifest.main,manifest.releaseRecordPath))
 assert.equal(registered.releaseSha,manifest.candidate);assert.equal(registered.sourceMainSha,manifest.mainBase);assert.equal(registered.failureDispositionSha256,manifest.governanceHashes[manifest.dispositionPath])
 assert.equal(registered.defaultBaselineChanged,false);assert.equal(registered.guardWeakened,false)
 const receipt=blob(manifest.main,manifest.authorizationPath).toString();assert(receipt.startsWith(evidence('FOUNDER-ORIGINAL.txt').toString()))
 const disposition=JSON.parse(blob(manifest.main,manifest.dispositionPath));assert.equal(disposition.status,'FOUNDER_APPROVED_FOR_EXACT_PROJECTION_ONLY')
 assert.equal(disposition.source,manifest.source);assert.equal(disposition.projection,manifest.candidate);assert.equal(disposition.rawCoreStatus,'BLOCKED')
 assert.equal(disposition.failure_set_sha256,manifest.failureSetSha256)
}
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v
const data=n=>JSON.parse(evidence(n))
export function verifyEvidence(){
 assert.equal(sha(evidence('FOUNDER-ORIGINAL.txt')),manifest.record.authorizationReceiptSha256)
 assert.equal(data('FOUNDER-RECEIPT.json').originalSHA256,sha(evidence('FOUNDER-ORIGINAL.txt')))
 let total=0;for(const n of Object.keys(manifest.evidence)){assert(!n.split('/').includes('..'));total+=evidence(n).length}assert(total<16*1024*1024)
 const seal=data('GATE-SEAL.json'),index=data('EVIDENCE-INDEX.json'),gate=data('GATE.DRAFT.json')
 assert.equal(sha(evidence('GATE.DRAFT.json')),manifest.approvedGateSha256);assert.equal(seal.gateSHA256,manifest.approvedGateSha256)
 assert.equal(sha(evidence('EVIDENCE-INDEX.json')),seal.evidenceIndexSHA256)
 const requiredIndexEvidence=["CURRENT-FAILURE-SET.canonical.json","CURRENT-FAILURE-SET.json","FINAL-EVIDENCE-REVIEW.txt","GATE.DRAFT.json","KNOWN-FAILURES-projection.canonical.json","KNOWN-FAILURES-projection.json","baseline-production302/cashier-realtime-integration.test.ts.log","baseline-production302/combined.raw.log","baseline-production302/dine-in-m1-contract.test.ts.log","baseline-production302/es-tray-device-print-contract.test.ts.log","baseline-production302/v3-reprint-recovery.test.ts.log","build-projection.log","build-run.json","core-projection/checksums.json","core-projection/core/manifest.json","core-projection/core/root-core-suite.log","core-projection/core/summary.json","failure-details/cashier-realtime-integration.test.ts","failure-details/dine-in-m1-contract.test.ts","failure-details/es-tray-device-print-contract.test.ts","failure-details/v3-reprint-recovery.test.ts","projection-toolchain-config.json","scope-projection.log","typecheck-projection.log","typecheck-run.json","upstream/KNOWN-FAILURES-source-unmodified.json"]
 assert.deepEqual(manifest.indexEvidence,requiredIndexEvidence)
 for(const n of requiredIndexEvidence){const e=index.files[n];assert(e);assert.equal(sha(evidence(n)),e.sha256);assert.equal(evidence(n).length,e.bytes)}
 const f=data('CURRENT-FAILURE-SET.json');assert.deepEqual(f.failures,manifest.failures)
 assert.equal(f.source,manifest.source);assert.equal(f.projection,manifest.candidate);assert.equal(f.raw_status,'BLOCKED')
 assert.equal(sha(evidence('CURRENT-FAILURE-SET.canonical.json')),manifest.failureSetSha256)
 assert.equal(sha(Buffer.from(JSON.stringify(canonical(f.failures)))),manifest.failureSetSha256)
 const ids=manifest.failures.map(x=>x.test_id).sort();assert.equal(ids.length,4);assert.equal(new Set(ids).size,4)
 for(const[lane,commit,count,passed]of [['source',manifest.source,110,106],['projection',manifest.candidate,106,102]]){
  const summary=data(lane==='source'?'source/summary.json':'core-projection/core/summary.json')
  const raw=evidence(lane==='source'?'source/raw.log':'core-projection/core/root-core-suite.log')
  assert.equal(summary.metadata.headSha,commit);assert.equal(summary.metadata.rawLogSha256,sha(raw))
  assert.equal(summary.metadata.manifestSha256,sha(blob(commit,'scripts/test/manifests/root-core-tests.json')))
  for(const[k,v]of Object.entries({expected:count,collected:count,executed:count,passed,failed:4,skipped:0,uncollected:0,environmentFailures:0}))assert.equal(summary.counts[k],v)
  assert.equal(summary.overallStatus,'BLOCKED');assert.deepEqual(summary.files.results.filter(x=>x.status==='FAIL').map(x=>x.file).sort(),ids)
  for(const f of manifest.failures){const part=raw.toString().split('TEST_START\t'+f.test_id+'\n')[1]?.split('TEST_RESULT\t')[0];assert(part);assert.deepEqual(signatures(part),f.signature)}
 }
 const known=data('KNOWN-FAILURES-projection.json');assert.equal(known.schema_version,1);assert.equal(known.raw_status,'BLOCKED')
 assert.equal(sha(evidence('KNOWN-FAILURES-projection.json')),gate.knownFailureEvidence.projection.sha256)
 assert.deepEqual(known.candidate,{sha:manifest.candidate,tree:manifest.tree});assert.equal(known.baseline.sha,manifest.base)
 assert.equal(known.baseline.tree,git('rev-parse',manifest.base+'^{tree}'));assert.equal(known.old_approval_inherited,false)
 assert.equal(sha(evidence('KNOWN-FAILURES-projection.canonical.json')),known.failure_set_sha256)
 assert.equal(sha(Buffer.from(JSON.stringify(canonical(known.failures)))),known.failure_set_sha256)
 assert.equal(known.failure_set_sha256,gate.knownFailureEvidence.projection.failureArraySha256)
 assert.equal(known.environment_toolchain_config_sha256,sha(evidence('projection-toolchain-config.json')))
 assert.equal(known.candidate_evidence.sha256,sha(evidence(known.candidate_evidence.path)))
 assert.equal(known.baseline_evidence.sha256,sha(evidence(known.baseline_evidence.path)))
 assert.deepEqual(known.failures.map(x=>x.test_id).sort(),ids)
 for(const row of known.failures){assert(Date.now()<Date.parse(row.expires_at));assert.equal(row.attribution,'baseline_reproduced');assert.equal(row.diagnostic_or_exit_code,1)
  const f=manifest.failures.find(x=>x.test_id===row.test_id);assert.deepEqual(row.signature,f.signature);assert.equal(row.fingerprint,sha(Buffer.from(JSON.stringify(f.signature))))
  assert.equal(sha(evidence(row.evidence.path)),row.evidence.sha256);assert.equal(sha(evidence(row.baseline_evidence.path)),row.baseline_evidence.sha256)
  assert.deepEqual(signatures(evidence(row.evidence.path)),f.signature);assert.deepEqual(signatures(evidence(row.baseline_evidence.path)),f.signature)
 }
 assert.equal(known.failures.find(x=>x.test_id==='tests/dine-in-m1-contract.test.ts').assertion_location,'tests/dine-in-m1-contract.test.ts:384:12')
 const sourceKnown=data('upstream/KNOWN-FAILURES-source-unmodified.json');assert.equal(sha(evidence('upstream/KNOWN-FAILURES-source-unmodified.json')),gate.knownFailureEvidence.sourceReusedUnmodified.sha256)
 assert.equal(sourceKnown.candidate.sha,manifest.source);assert.equal(sourceKnown.candidate.tree,manifest.sourceTree)
 assert.equal(sourceKnown.environment_toolchain_config_sha256,sha(evidence('source/toolchain.json')))
 assert(Date.now()<Date.parse(manifest.evidenceExpiry));assert.equal(manifest.evidenceExpiry,gate.evidenceExpiry)
 for(const row of sourceKnown.failures){assert(Date.parse(manifest.evidenceExpiry)<=Date.parse(row.expires_at));assert(Date.now()<Date.parse(row.expires_at))}
 const post=manifest.postMainEvidence;assert.equal(post.main,manifest.main);assert.equal(post.results.length,4)
 assert.deepEqual(post.results.map(x=>x.file).sort(),ids)
 for(const row of post.results){assert.equal(row.exit,1);assert.equal(row.head,manifest.main);assert.deepEqual(signatures(evidence(row.evidenceName)),manifest.failures.find(x=>x.test_id===row.file).signature)}
 for(const[name,path,argv]of [['build','build-run.json',['npm','run','build']],['typecheck','typecheck-run.json',['node','node_modules/typescript/bin/tsc','--noEmit','--incremental','false']]]){
  const x=data(path);assert.equal(x.exit,0);assert.equal(x.candidate,manifest.candidate);assert.equal(x.tree,manifest.tree);assert.deepEqual(x.argv,argv)
 }
 assert.equal(data('build-run.json').cleanAfterBuild,true)
 const lines=evidence('scope-projection.log').toString().trim().split('\n');assert.equal(lines.pop(),'PASS')
 assert.deepEqual(lines.map(x=>{assert(x.endsWith(' ALLOWED'));return x.slice(0,-8)}).sort(),manifest.paths.map(x=>x.path).sort())
 assert(evidence('FINAL-EVIDENCE-REVIEW.txt').toString().includes('PASS'))
 assert(evidence('FINAL-EVIDENCE-REVIEW.txt').toString().includes(manifest.candidate))
}
export function verifyReview(review,hashes){
 assert.equal(review.verdict,'PASS');assert.equal(review.readOnly,true);assert.equal(review.freshContext,true);assert.equal(review.notFounderOrAppSigner,true)
 assert.equal(review.scope,'EXACT_DEFAULT_SIN1_APP_CONTROL_ONLY');assert.equal(review.candidate,manifest.candidate);assert.equal(review.main,manifest.main)
 assert.equal(review.manifestSha256,manifestSha);assert.equal(review.reviewedControlParent,manifest.previousControl)
 assert.deepEqual(Object.keys(review.controllerSha256).sort(),reviewInputs);assert.deepEqual(review.controllerSha256,hashes)
 assert.equal(review.releaseExecutionAuthorized,false);assert.equal(review.defaultGuardChanged,false);assert(typeof review.reviewer==='string'&&review.reviewer.length>0)
}
export function defaultSelective(record=manifest.record,main=manifest.main){
 const dir=realpathSync(mkdtempSync(resolve(tmpdir(),'default-sin1-selective-'))),trusted=resolve(dir,'main'),file=resolve(dir,'record.json')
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
 const hashes=Object.fromEntries(reviewInputs.map(p=>[p,sha(blob(control,p))]));verifyReview(JSON.parse(blob(control,reviewPath)),hashes)
 const digest=sha(rawManifest);if(expectedDigest!==undefined)assert.equal(digest,expectedDigest)
 return {main,digest,record:manifest.record,candidate:manifest.candidate}
}
function preflight(){const {main,digest,record}=validated();console.log(defaultSelective(record,main).trim());console.log('EXACT DEFAULT SIN1 APP ADMISSION; RAW FAIL/BLOCKED RETAINED; NO RELEASE EXECUTION');appendFileSync(process.env.GITHUB_OUTPUT,'main='+main+'\ndigest='+digest+'\n')}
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
