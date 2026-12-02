'use strict'
// Exact inactive preparation draft. Trusted real main registration + actual
// Founder grant are required externally. Local records/tags/tests grant nothing.
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{createHash}=require('node:crypto')
const {readFileSync,lstatSync,existsSync}=require('node:fs'),{resolve}=require('node:path')
const TASK='ES-TABLET-ORDER-01-CORE-ENV'
const BASE='67434ac414e7bd6ee275dad692a0ff81e42018c3',BASE_TREE='24fc882b31c14474c0174d97a83fb31333ab06e6'
const PRODUCTION='5e0597b4f776b1c7c34661ab316e5b58252ab312',PRODUCT='ed4b92306785ec07801f86a3f9824c654855e93b'
const SELF='scripts/governance/es-tablet-order-01-core-env-successor.cjs',OLD='scripts/governance/es-tablet-order-01-final-release-successor.cjs'
const RECORD='docs/freezes/ES-TABLET-ORDER-01-CORE-ENV-SUCCESSOR.json'
const AUTH='docs/releases/evidence/ES-TABLET-ORDER-01/core-env-successor-authorization.md',REVIEW='docs/releases/evidence/ES-TABLET-ORDER-01/core-env-successor-review.json'
const PATHS=[SELF,OLD,RECORD,AUTH,REVIEW].sort()
const RD='docs/releases/ES-TABLET-ORDER-01.json',RA='docs/releases/evidence/ES-TABLET-ORDER-01/release-authorization.md',RR='docs/releases/evidence/ES-TABLET-ORDER-01/controller-review.json',RV='docs/releases/evidence/ES-TABLET-ORDER-01/validation-evidence.json',RELEASE_DOCS=[RD,RA,RR,RV].sort()
const DISPATCH=" if(existsSync(resolve(root,'"+RECORD+"')))return require('./es-tablet-order-01-core-env-successor.cjs').readCoreEnvSuccessor(root)\n"
const hash=b=>createHash('sha256').update(b).digest('hex'),same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort()),split=b=>b.toString().split('\0').filter(Boolean)
function validAuthority(a,at){return !!a&&same(Object.keys(a),['approvedBy','status','receipt','approvedAt','validUntil','revokedAt'])&&a.approvedBy==='Founder'&&a.status==='APPROVED'&&a.receipt===AUTH&&a.revokedAt===null&&Number.isFinite(Date.parse(a.approvedAt))&&Date.parse(a.approvedAt)<=at&&at<Date.parse(a.validUntil)}
function readCoreEnvSuccessor(root){
 if(existsSync(resolve(root,'docs/freezes/ES-TABLET-ORDER-01-FIELD-UX-EXACT-SUCCESSOR.json')))return require('./es-tablet-order-01-field-ux-successor.cjs').readFieldUxSuccessor(root)
 try{
  assert.equal(resolve(root,SELF),__filename)
  assert(!Object.keys(process.env).some(k=>/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|NAMESPACE|GRAFT_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG(?:_|$)|REPLACE_REF_BASE|SHALLOW_FILE)/.test(k)))
  const env={PATH:process.env.PATH,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}
  const git=(...a)=>execFileSync('git',['--no-replace-objects','-c','core.fsmonitor=false','-c','core.untrackedCache=false',...a],{cwd:root,env,timeout:15000,maxBuffer:256*1024*1024,stdio:['ignore','pipe','pipe']})
  const text=(...a)=>git(...a).toString().trim(),blob=(r,p)=>git('show',r+':'+p),paths=(a,b)=>split(git('diff','--no-ext-diff','--no-textconv','--no-renames','--name-only','-z',a,b))
  const parents=r=>text('show','-s','--format=%P',r).split(' ').filter(Boolean),tree=r=>text('rev-parse',r+'^{tree}'),time=r=>Date.parse(text('show','-s','--format=%cI',r))
  const head=text('rev-parse','HEAD'),trusted=text('rev-parse','refs/remotes/origin/main'),branch=text('branch','--show-current')
  assert(['','main','release','codex/es-tablet-order-01-core-env-correction'].includes(branch))
  assert(['https://github.com/jasonmino-ops/light-ops-assistant.git','git@github.com:jasonmino-ops/light-ops-assistant.git'].includes(text('remote','get-url','origin')))
  assert.equal(text('rev-parse','--is-shallow-repository'),'false');assert.equal(text('replace','-l'),'')
  assert(!/^[a-zS] /m.test(text('ls-files','-v')))
  for(const p of ['info/grafts','info/attributes','objects/info/alternates'])assert(!existsSync(resolve(root,text('rev-parse','--git-path',p))))
  assert(!text('config','--name-only','--list').split('\n').some(k=>/^(filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..+\.(?:promisor|partialclonefilter)$|diff\.|core\.attributesfile$)/i.test(k)))
  assert.equal(tree(BASE),BASE_TREE);git('merge-base','--is-ancestor',BASE,trusted)
  assert.equal(tree('a6ab68793c390cafd27baf60eab7f76bd4b1092e'),'e63eb82c16bb66efac2b169cdc2daf178cdd0b1c');git('merge-base','--is-ancestor','a6ab68793c390cafd27baf60eab7f76bd4b1092e',BASE)
  const chain=text('rev-list','--first-parent','--reverse',BASE+'..'+trusted).split('\n').filter(Boolean);assert(chain.length>=1)
  const n=chain[0];assert.deepEqual(parents(n),[BASE]);assert(same(paths(BASE,n),PATHS));assert(time(n)>=time(BASE))
  const record=JSON.parse(blob(n,RECORD));assert(same(Object.keys(record),['schemaVersion','taskId','status','baseMain','baseTree','production','productCandidateSha','approvedPathsSha256','beforeFrozenSha256','authorization','review','migrationCount','fieldVerified','releaseAuthority','failedAttempt']))
  assert.equal(record.schemaVersion,1);assert.equal(record.taskId,TASK);assert.equal(record.status,'EXACT_RELEASE_TEST_INPUT_SUCCESSOR_FIELD_PENDING');assert.equal(record.baseMain,BASE);assert.equal(record.baseTree,BASE_TREE);assert.equal(record.production,PRODUCTION);assert.equal(record.productCandidateSha,PRODUCT)
  assert.equal(record.migrationCount,1);assert.equal(record.fieldVerified,false);assert.equal(record.releaseAuthority,false);assert(validAuthority(record.authorization,time(n)))
  assert.deepEqual(record.failedAttempt,{
  "previousManifestSha256": "fb672f79b11706ac9dbfb120c5e2432f76af1132fcef7992598755ef58d9615a",
  "previousMain": "67434ac414e7bd6ee275dad692a0ff81e42018c3",
  "previousMainTree": "24fc882b31c14474c0174d97a83fb31333ab06e6",
  "previousController": "3fab3a0ae263ec71da924f031525c53af0510142",
  "previousCandidate": "d748d086a5a0245ee600516cc57b4abf453f5fc3",
  "previousJobId": 46716626297,
  "protectedCoreRawSha256": "d14bb1deda231c8da3c3a648860bce53e10a8c23122b3a4fecd40ecf956008f8",
  "appPostCount": 0
})
  assert(same(Object.keys(record.approvedPathsSha256),PATHS.filter(p=>p!==RECORD)))
  for(const [p,h] of Object.entries(record.approvedPathsSha256)){assert(/^[a-f0-9]{64}$/.test(h));assert.equal(hash(blob(n,p)),h);assert(/^100644 blob /.test(text('ls-tree',n,'--',p)))}
  assert(/^100644 blob /.test(text('ls-tree',n,'--',RECORD)));assert(same(Object.keys(record.beforeFrozenSha256),[OLD]))
  for(const [p,h] of Object.entries(record.beforeFrozenSha256))assert.equal(hash(blob(BASE,p)),h)
  assert.equal(blob(n,OLD).toString().replace(DISPATCH,''),blob(BASE,OLD).toString(),'historical reader bytes/constants untouched except explicit successor dispatch')
  const receipt=blob(n,AUTH).toString();for(const term of [TASK,BASE,BASE_TREE,PRODUCTION,PRODUCT,'EXACT_TABLET_RELEASE_TEST_INPUT_SUCCESSOR_APPROVED','Founder','FIELD PENDING','NO_TEST_WAIVER','KEEP_INTEGRATION_31'])assert(receipt.includes(term))
  assert.deepEqual(record.review,{path:REVIEW,verdict:'PASS',readOnly:true,freshContext:true})
  const review=JSON.parse(blob(n,REVIEW));assert.equal(review.verdict,'PASS');assert.equal(review.readOnly,true);assert.equal(review.freshContext,true);assert.equal(review.sourceMainSha,BASE);assert.equal(review.productionSha,PRODUCTION);assert.equal(review.fieldVerified,false)
  for(const p of [SELF,OLD])assert.equal(review.codeSha256[p],record.approvedPathsSha256[p])
  const core=JSON.parse(blob(n,'scripts/test/manifests/root-core-tests.json')),integration=JSON.parse(blob(n,'scripts/test/manifests/root-integration-tests.json'))
  assert.equal(core.expectedCount,110);assert.equal(integration.expectedCount,31);assert.deepEqual(blob(n,'scripts/test/manifests/root-core-tests.json'),blob(BASE,'scripts/test/manifests/root-core-tests.json'));assert.deepEqual(blob(n,'scripts/test/manifests/root-integration-tests.json'),blob(BASE,'scripts/test/manifests/root-integration-tests.json'))
  assert.equal(integration.tests.filter(x=>x.file==='tests/print-reprint-incident.test.ts').length,1)
  assert.equal(hash(blob(BASE,RD)),'c46325363bc23993504914534df492cc1e3ba1b55dc7522f313854297296ad47')
  const historical=JSON.parse(blob(BASE,RD))
  assert.equal(historical.control,'3fab3a0ae263ec71da924f031525c53af0510142');assert.equal(historical.releaseSha,'d748d086a5a0245ee600516cc57b4abf453f5fc3')
  assert.equal(historical.status,'AUTHORIZED_FIELD_PENDING');assert.equal(historical.productionSha,'PENDING');assert.equal(historical.fieldVerified,false)
  let cursor=n,mode='ADMITTED_RELEASE_BASELINE',release=null,registered=false,reconciled=false,terminal=false
  for(const commit of chain.slice(1)){
   const changed=paths(cursor,commit);assert(time(commit)>=time(cursor))
   if(!registered&&same(changed,RELEASE_DOCS)&&same(parents(commit),[cursor])){
    const r=JSON.parse(blob(commit,RD));assert.equal(r.releaseId,'ES-TABLET-ORDER-01');assert.equal(r.releaseMode,'NORMAL');assert.equal(r.sourceMainSha,n);assert.equal(r.baseProductionSha,PRODUCTION);assert.equal(r.productCandidateSha,PRODUCT);assert.equal(r.migrationCount,1);assert.equal(r.fieldVerified,false);assert.equal(r.productionSha,'PENDING');assert.equal(r.deploymentId,'PENDING');assert.equal(r.status,'AUTHORIZED_FIELD_PENDING')
    assert(/^[a-f0-9]{40}$/.test(r.releaseSha));assert(!Object.hasOwn(r,'postDeployment'));assert.deepEqual(parents(r.releaseSha),[PRODUCTION,n]);assert.equal(tree(r.releaseSha),tree(n));assert.equal(r.releaseTree,tree(n));assert(time(n)<=time(r.releaseSha)&&time(r.releaseSha)<=time(commit))
    const a=r.founderAuthorization;assert(same(Object.keys(a),['approvedBy','status','receipt','approvedAt','validUntil','revokedAt'])&&a.approvedBy==='Founder'&&a.status==='APPROVED'&&a.receipt===RA&&a.revokedAt===null&&r.expiresAt===a.validUntil&&a.approvedAt===record.authorization.approvedAt&&a.validUntil===record.authorization.validUntil&&Date.parse(a.approvedAt)<=time(commit)&&time(commit)<Date.parse(a.validUntil))
    assert(same(Object.keys(r.evidenceSha256),[RA,RR,RV]));for(const p of RELEASE_DOCS)assert(/^100644 blob /.test(text('ls-tree',commit,'--',p)));for(const [p,h]of Object.entries(r.evidenceSha256))assert.equal(hash(blob(commit,p)),h)
    for(const p of [RR,RV]){const v=JSON.parse(blob(commit,p));for(const[k,w]of Object.entries({verdict:'PASS',releaseId:'ES-TABLET-ORDER-01',sourceMainSha:n,baseProductionSha:PRODUCTION,productCandidateSha:PRODUCT,releaseSha:r.releaseSha,releaseTree:tree(n),fieldVerified:false}))assert.deepEqual(v[k],w);if(p===RR){assert.equal(v.readOnly,true);assert.equal(v.freshContext,true)}else{assert.equal(v.migrationCount,1);assert.equal(v.releaseMode,'NORMAL')}}
    for(const term of ['ES-TABLET-ORDER-01',n,PRODUCTION,PRODUCT,r.releaseSha,'EXACT_TABLET_NORMAL_RELEASE_APPROVED','Founder','FIELD PENDING'])assert(blob(commit,RA).toString().includes(term))
    registered=true;release=r.releaseSha;mode='RELEASE_REGISTERED_MAIN'
   }else if(registered&&!reconciled&&!terminal&&changed.length===0&&parents(commit).join(' ')===cursor+' '+release&&tree(commit)===tree(cursor)){reconciled=true;mode='RECONCILED_MAIN'}
   else if(reconciled&&!terminal&&same(changed,[RD])&&parents(commit).join(' ')===cursor){
    assert(/^100644 blob /.test(text('ls-tree',commit,'--',RD)))
    const before=JSON.parse(blob(cursor,RD)),after=JSON.parse(blob(commit,RD));for(const k of new Set([...Object.keys(before),...Object.keys(after)]))if(!['deploymentId','productionSha','postDeployment','status'].includes(k))assert.deepEqual(after[k],before[k]);assert.equal(after.productionSha,release);assert(/^dpl_[A-Za-z0-9]+$/.test(after.deploymentId));assert.equal(after.status,'DEPLOYED_READY_FIELD_PENDING');assert.equal(after.fieldVerified,false);assert.deepEqual(after.postDeployment,{readyState:'READY',deployedSha:release,lineage:'STRICT_PASS',smoke:'PASS_READ_ONLY',fieldVerified:false});terminal=true;mode='DEPLOYED_MAIN_FIELD_PENDING'
   }else throw Error('unapproved successor history or release transition')
   cursor=commit
  }
  assert.equal(cursor,trusted)
  if(head!==trusted){assert(release&&head===release);assert(['','release'].includes(branch));assert.deepEqual(parents(head),[PRODUCTION,n]);assert.equal(tree(head),tree(n));mode='NORMAL_RELEASE_CANDIDATE'}else assert(branch!=='release')
  const entries=split(git('ls-tree','-r','-z',head)).map(x=>{const m=/^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(x);assert(m);return{mode:m[1],oid:m[2],p:m[3]}}),index=split(git('ls-files','--stage','-z'));assert.equal(index.length,entries.length)
  entries.forEach((e,i)=>{assert.equal(index[i],e.mode+' '+e.oid+' 0\t'+e.p);const f=resolve(root,e.p),st=lstatSync(f);assert(st.isFile()&&!st.isSymbolicLink());assert.equal(Boolean(st.mode&0o111),e.mode==='100755');const b=readFileSync(f);assert.equal(createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex'),e.oid)})
  assert.equal(split(git('ls-files','--others','-z','--',...['node_modules','.next','.task-state','test-results','playwright-report','tsconfig.tsbuildinfo'].map(p=>':(top,exclude,literal)'+p))).length,0)
  return{taskId:TASK,mainline:true,mode,productCandidateSha:PRODUCT,trustedMainSha:trusted,registrationSha:n,baseMainSha:BASE,corePaths:paths(trusted,head),cashierHash:hash(blob(BASE,'app/cashier/page.tsx')),recordsHash:hash(blob(BASE,'app/records/page.tsx')),status:'EXACT_TABLET_ORDER_CORE_ENV_SUCCESSOR',releaseAuthority:false,fieldVerified:false}
 }catch{return null}
}
module.exports={readCoreEnvSuccessor,validAuthority,TASK,BASE,BASE_TREE,PRODUCTION,PRODUCT,SELF,OLD,RECORD,AUTH,REVIEW,PATHS,DISPATCH,RELEASE_DOCS,hash}
