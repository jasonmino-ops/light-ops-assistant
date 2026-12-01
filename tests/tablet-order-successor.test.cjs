'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {mkdtempSync,readFileSync,writeFileSync,mkdirSync,rmSync,chmodSync}=require('node:fs')
const {join,dirname,resolve}=require('node:path'),{tmpdir}=require('node:os')
const api=require('../scripts/governance/es-tablet-order-01-successor.cjs')
// Synthetic Git histories ONLY. A locally constructed origin/main ref is a
// verifier fixture, never actual Founder/GitHub registration or authorization.
const ownerRoot=resolve(__dirname,'..')
const env={...process.env,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0',GIT_AUTHOR_NAME:'Synthetic verifier',GIT_AUTHOR_EMAIL:'synthetic@example.invalid',GIT_COMMITTER_NAME:'Synthetic verifier',GIT_COMMITTER_EMAIL:'synthetic@example.invalid'}
for(const k of Object.keys(env))if(/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|NAMESPACE|GRAFT_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG_COUNT|CONFIG_KEY_|CONFIG_VALUE_)/.test(k))delete env[k]
function git(root,...args){return execFileSync('git',['-c','core.hooksPath=/dev/null',...args],{cwd:root,env,maxBuffer:256*1024*1024,stdio:['ignore','pipe','pipe']}).toString().trim()}
const json=v=>JSON.stringify(v,null,2)+'\n'
function write(root,p,bytes){mkdirSync(dirname(join(root,p)),{recursive:true});writeFileSync(join(root,p),bytes)}
function fixture(owner=ownerRoot,committedMode=false,recordMode=false,receiptMode=false){
 const root=require('node:fs').realpathSync(mkdtempSync(join(tmpdir(),'tablet-successor-')))
 git(owner,'clone','--no-local','--no-checkout',owner,root)
 git(root,'remote','set-url','origin','https://github.com/jasonmino-ops/light-ops-assistant.git')
 git(root,'checkout','-B','codex/es-tablet-order-01',api.BASE)
 // Historical contract fixtures use historical signed bytes, never current31/newdispatch.
 const historical='ed4b92306785ec07801f86a3f9824c654855e93b'
 for(const p of api.PRODUCT_PATHS)write(root,p,execFileSync('git',['show',historical+':'+p],{cwd:owner,env}))
 let preparatory=readFileSync(join(owner,api.RECEIPT))
 if(api.hash(preparatory)!==api.PREPARATORY_RECEIPT_SHA256){const trusted=JSON.parse(execFileSync('git',['show','refs/remotes/origin/main:'+api.RECORD],{cwd:owner,env}));assert.equal(trusted.taskId,api.TASK);assert.match(trusted.product,/^[a-f0-9]{40}$/);preparatory=execFileSync('git',['show',trusted.product+':'+api.RECEIPT],{cwd:owner,env})}
 assert.equal(api.hash(preparatory),api.PREPARATORY_RECEIPT_SHA256);write(root,api.RECEIPT,preparatory)
 if(committedMode)chmodSync(join(root,'next.config.ts'),0o755);if(receiptMode)chmodSync(join(root,api.RECEIPT),0o755)
 git(root,'add','--',...api.PRODUCT_PATHS,api.RECEIPT);git(root,'commit','-m','SYNTHETIC product fixture')
 const product=git(root,'rev-parse','HEAD'),productTree=git(root,'rev-parse','HEAD^{tree}'),productPathsSha256=Object.fromEntries(api.PRODUCT_PATHS.map(p=>[p,api.hash(readFileSync(join(root,p)))])),codeSha256=Object.fromEntries([api.SELF,api.TEST,api.LEGACY].map(p=>[p,productPathsSha256[p]]))
 git(root,'checkout','-B','codex/es-tablet-order-01-frozen-successor',api.BASE)
 for(const p of [api.SELF,api.LEGACY])write(root,p,execFileSync('git',['show',historical+':'+p],{cwd:owner,env}))
 write(root,api.RECEIPT,['SYNTHETIC ONLY — not actual authority','EXACT_TABLET_PRODUCT_SUCCESSOR_APPROVED','Founder',api.TASK,product,productTree,api.BASE,api.INTEGRATION_MANIFEST_SHA256,'FIELD PENDING'].join('\n'))
 write(root,api.REVIEW,json({taskId:api.TASK,verdict:'PASS',readOnly:true,freshContext:true,product,productTree,codeSha256,productPathsSha256,synthetic:true}))
 const record={schemaVersion:1,taskId:api.TASK,status:'EXACT_TEST_INPUT_SUCCESSOR_FIELD_PENDING',baseMain:api.BASE,baseTree:api.BASE_TREE,production:api.PRODUCTION,product,productTree,productPathsSha256,productBeforeSha256:Object.fromEntries(api.PRODUCT_PATHS.map(p=>[p,git(root,'ls-tree',api.BASE,'--',p)?api.hash(execFileSync('git',['show',api.BASE+':'+p],{cwd:root,env})):null])),governancePathsSha256:Object.fromEntries(api.GOVERNANCE.filter(p=>p!==api.RECORD).map(p=>[p,api.hash(readFileSync(join(root,p)))])),preparatoryAuthorizationSha256:api.PREPARATORY_RECEIPT_SHA256,integrationManifestSha256:api.INTEGRATION_MANIFEST_SHA256,authorization:{approvedBy:'Founder',status:'APPROVED',receipt:api.RECEIPT,branch:'codex/es-tablet-order-01',sourceReference:'SYNTHETIC ONLY',approvedAt:new Date(Date.now()-60000).toISOString(),validUntil:new Date(Date.now()+3600000).toISOString(),revokedAt:null,modes:['REGISTERED_BASE','REGISTERED_PRODUCT']},review:{verdict:'PASS',readOnly:true,freshContext:true,path:api.REVIEW},migrationCount:1,fieldVerified:false,releaseAuthority:false,admission:null,productHasRuntimeChange:true,successorRegistrationHasRuntimeChange:false,closed:false}
 assert(api.validRecord(record));write(root,api.RECORD,json(record));if(recordMode)chmodSync(join(root,api.RECORD),0o755);git(root,'add','--',...api.GOVERNANCE);git(root,'commit','-m','SYNTHETIC registration fixture');const source=git(root,'rev-parse','HEAD')
 git(root,'checkout','-B','main',api.BASE);git(root,'merge','--no-ff','--no-edit',source);const registration=git(root,'rev-parse','HEAD');git(root,'update-ref','refs/remotes/origin/main',registration)
 const read=()=>{delete require.cache[require.resolve(join(root,api.SELF))];return require(join(root,api.SELF)).readTabletOrderSuccessor(root)}
 return {root,product,registration,source,record,read}
}
test('exact tablet successor synthetic Git modes and full fail-closed trust boundaries',async t=>{
 const f=fixture(),{root,read}=f
 try{
  await t.test('REGISTERED_BASE keeps unchanged 106-file manifest and excludes new product test',()=>{const r=read();assert(r);assert.equal(r.mode,'REGISTERED_BASE');assert.equal(r.mainline,true);assert.equal(r.releaseAuthority,false);assert.equal(r.fieldVerified,false);assert.equal(git(root,'ls-tree','HEAD','--',api.TEST),'');assert.equal(JSON.parse(readFileSync(join(root,'scripts/test/manifests/root-core-tests.json'))).expectedCount,106)})
  await t.test('revoked, expired or unapproved modes and invented runtime claims are rejected',()=>{for(const delta of [{validUntil:new Date(Date.now()-1).toISOString()},{revokedAt:new Date().toISOString()},{modes:['ADMITTED_MAIN']},{expiresAt:'2000-01-01',revoked:true,allowedModes:[]}])assert.equal(api.validRecord({...f.record,authorization:{...f.record.authorization,...delta}}),false);assert.equal(api.validRecord({...f.record,productHasRuntimeChange:false}),false)})
  git(root,'checkout','codex/es-tablet-order-01');try{git(root,'merge','--no-ff','--no-commit',f.registration)}catch{assert.deepEqual(git(root,'diff','--name-only','--diff-filter=U').split('\n'),[api.RECEIPT])};write(root,api.RECEIPT,execFileSync('git',['show',f.registration+':'+api.RECEIPT],{cwd:root,env}));git(root,'add','--',api.RECEIPT);git(root,'commit','-m','SYNTHETIC exact overlay integration');const integration=git(root,'rev-parse','HEAD')
  await t.test('registration remains historical after expiry but an unmerged integration gets no new expired permission',()=>{
   const original=Date.now;Date.now=()=>original()+7200000;
   try{assert.equal(read(),null,'unmerged feature action cannot use expired grant');git(root,'checkout','main');assert.equal(read()?.mode,'REGISTERED_BASE','completed trusted registration is permanent history');git(root,'checkout','codex/es-tablet-order-01')}
   finally{Date.now=original}
  })
  await t.test('REGISTERED_PRODUCT verifies complete tree and returns actual Scope comparison paths',()=>{const r=read();assert(r);assert.equal(r.mode,'REGISTERED_PRODUCT');assert.equal(r.mainline,false);assert.equal(r.productCandidateSha,f.product);assert(r.corePaths.includes('prisma/schema.prisma'));assert.equal(JSON.parse(readFileSync(join(root,'scripts/test/manifests/root-core-tests.json'))).expectedCount,110)})
  await t.test('local record and tag cannot replace trusted main registration',()=>{git(root,'tag','synthetic-approved',f.registration);git(root,'update-ref','refs/remotes/origin/main',api.BASE);assert.equal(read(),null);git(root,'update-ref','refs/remotes/origin/main',f.registration);assert(read())})
  await t.test('dirty bytes, staged blob, executable mode, symlink and ignored extra source fail',()=>{
   const p=api.PRODUCT_PATHS.find(p=>p.startsWith('lib/tablet/')),raw=readFileSync(join(root,p));write(root,p,Buffer.concat([raw,Buffer.from('\n// synthetic dirty\n')]));assert.equal(read(),null);git(root,'add','--',p);assert.equal(read(),null);git(root,'restore','--staged','--worktree','--',p);chmodSync(join(root,p),0o755);assert.equal(read(),null);chmodSync(join(root,p),0o644);
   const {symlinkSync}=require('node:fs');rmSync(join(root,p));symlinkSync(join(root,'package.json'),join(root,p));assert.equal(read(),null);rmSync(join(root,p));write(root,p,raw);
   write(root,'.git/info/exclude','tablet-hidden-source.ts\n');write(root,'tablet-hidden-source.ts','synthetic hidden source');assert.equal(read(),null);rmSync(join(root,'tablet-hidden-source.ts'));rmSync(join(root,'.git/info/exclude'));assert(read())
  })
  await t.test('hidden index bit, attributes, foreign branch and foreign Git env fail',()=>{
   const p=api.PRODUCT_PATHS[0];git(root,'update-index','--assume-unchanged',p);assert.equal(read(),null);git(root,'update-index','--no-assume-unchanged',p);write(root,'.git/info/attributes','* -text\n');assert.equal(read(),null);rmSync(join(root,'.git/info/attributes'));
   git(root,'checkout','-B','codex/not-authorized');assert.equal(read(),null);git(root,'checkout','codex/es-tablet-order-01');const old=process.env.GIT_INDEX_FILE;process.env.GIT_INDEX_FILE='/synthetic/foreign-index';try{assert.equal(read(),null)}finally{if(old===undefined)delete process.env.GIT_INDEX_FILE;else process.env.GIT_INDEX_FILE=old}assert(read())
  })
  await t.test('unapproved main drift and altered trusted review cannot pass',()=>{
   git(root,'update-ref','refs/remotes/origin/main',f.product);assert.equal(read(),null);git(root,'update-ref','refs/remotes/origin/main',f.registration);
   const old=readFileSync(join(root,api.REVIEW));write(root,api.REVIEW,json({...JSON.parse(old),verdict:'HOLD'}));assert.equal(read(),null);write(root,api.REVIEW,old);assert(read())
  })
  await t.test('fixture survives the final receipt overlay and rejects committed signed-file executable mode',()=>{const overlay=fixture(root);try{assert(overlay.read())}finally{rmSync(overlay.root,{recursive:true,force:true})};const mode=fixture(ownerRoot,true);try{assert.equal(mode.read(),null)}finally{rmSync(mode.root,{recursive:true,force:true})}})
  await t.test('product preparatory receipt and registration record cannot acquire executable mode',()=>{for(const args of [[ownerRoot,false,true,false],[ownerRoot,false,false,true]]){const bad=fixture(...args);try{assert.equal(bad.read(),null)}finally{rmSync(bad.root,{recursive:true,force:true})}}})
  await t.test('ADMITTED_MAIN requires exact normal product merge and explicit CLOSED Scope successor',()=>{
   git(root,'checkout','main');git(root,'merge','--no-ff','--no-edit',integration);const merged=git(root,'rev-parse','HEAD');git(root,'update-ref','refs/remotes/origin/main',merged);assert.equal(read()?.mode,'MERGED_PENDING_SCOPE_CLOSURE');assert.equal(read()?.releaseAuthority,false);const wall=Date.now;Date.now=()=>wall()+7200000;try{assert.equal(read()?.mode,'MERGED_PENDING_SCOPE_CLOSURE')}finally{Date.now=wall};git(root,'checkout','-B','codex/es-tablet-order-01-finalization');const scope=JSON.parse(readFileSync(join(root,api.SCOPE)));write(root,api.SCOPE,json({...scope,status:'CLOSED',featureMergeCommitSha:merged,closedAt:new Date().toISOString(),closeReason:'SYNTHETIC ONLY explicit Scope closure'}));const scopeSha256=api.hash(readFileSync(join(root,api.SCOPE)));write(root,api.RECEIPT,['SYNTHETIC ONLY',api.TASK,f.product,merged,integration,scopeSha256,'EXACT_TABLET_ADMITTED_MAIN_APPROVED','Founder','FIELD PENDING'].join('\n'));const finalReview={taskId:api.TASK,verdict:'PASS',readOnly:true,freshContext:true,product:f.product,productMergeSha:merged,integrationSha:integration,scopeSha256,productPathsSha256:f.record.productPathsSha256,codeSha256:Object.fromEntries([api.SELF,api.TEST,api.LEGACY].map(p=>[p,f.record.productPathsSha256[p]]))};write(root,api.REVIEW,json(finalReview));const admitted={...f.record,admission:{productMergeSha:merged,productMergeTree:git(root,'rev-parse',merged+'^{tree}'),integrationSha:integration,integrationTree:git(root,'rev-parse',integration+'^{tree}'),scopeSha256,authorization:{...f.record.authorization,modes:['ADMITTED_MAIN']}},governancePathsSha256:Object.fromEntries(api.GOVERNANCE.filter(p=>p!==api.RECORD).map(p=>[p,api.hash(readFileSync(join(root,p)))]))};write(root,api.RECORD,json(admitted));git(root,'add','--',api.SCOPE,api.RECORD,api.RECEIPT,api.REVIEW);git(root,'commit','-m','SYNTHETIC explicitly signed Scope closure and admission');const close=git(root,'rev-parse','HEAD');git(root,'checkout','main');git(root,'merge','--no-ff','--no-edit',close);git(root,'update-ref','refs/remotes/origin/main','HEAD');const r=read();assert(r);assert.equal(r.mode,'ADMITTED_MAIN');assert.equal(r.releaseAuthority,false);f.closed=git(root,'rev-parse','HEAD');f.merged=merged;f.integration=integration
   const good=git(root,'rev-parse','HEAD');for(const p of [api.SCOPE,api.RECORD,api.RECEIPT,api.REVIEW]){git(root,'update-index','--chmod=+x',p);const alteredTree=git(root,'write-tree');git(root,'restore','--staged','--',p);const badSource=git(root,'commit-tree',alteredTree,'-p',merged,'-m','SYNTHETIC wrong closure mode'),badMain=git(root,'commit-tree',alteredTree,'-p',merged,'-p',badSource,'-m','SYNTHETIC wrong mode normal merge');git(root,'checkout','--detach',badMain);git(root,'update-ref','refs/remotes/origin/main',badMain);assert.equal(read(),null,p+' executable closure refused');git(root,'checkout','main');git(root,'update-ref','refs/remotes/origin/main',good);assert(read())}
  })
  await t.test('admitted exact history stays valid after registration and admission authorization expiry',()=>{
   const original=Date.now;Date.now=()=>original()+7200000;
   try{assert.equal(read()?.mode,'ADMITTED_MAIN');assert.equal(read()?.releaseAuthority,false)}finally{Date.now=original}
  })
  await t.test('enumerated normal release registration, exact release branch, reconciliation and terminal remain fail closed',()=>{
   const closed=f.closed;assert(closed);git(root,'checkout','-B','release',api.PRODUCTION);git(root,'merge','--no-ff','--no-edit',closed);const release=git(root,'rev-parse','HEAD');assert.equal(git(root,'rev-parse','HEAD^{tree}'),git(root,'rev-parse',closed+'^{tree}'));git(root,'checkout','main');
   const claims={releaseId:api.TASK,productCandidateSha:f.product,sourceMainSha:closed,baseProductionSha:api.PRODUCTION,releaseSha:release,releaseTree:git(root,'rev-parse',release+'^{tree}'),fieldVerified:false};
   write(root,api.RELEASE_AUTH,['SYNTHETIC ONLY',api.TASK,f.product,closed,api.PRODUCTION,release,'EXACT_TABLET_NORMAL_RELEASE_APPROVED','Founder','FIELD PENDING'].join('\n'));
   write(root,api.RELEASE_REVIEW,json({...claims,verdict:'PASS',readOnly:true,freshContext:true}));write(root,api.RELEASE_VALIDATION,json({...claims,verdict:'PASS',releaseMode:'NORMAL',migrationCount:1}));
   const releaseRecord={releaseId:api.TASK,releaseMode:'NORMAL',productCandidateSha:f.product,sourceMainSha:closed,baseProductionSha:api.PRODUCTION,releaseSha:release,migrationCount:1,fieldVerified:false,productionSha:'PENDING',deploymentId:'PENDING',status:'AUTHORIZED_FIELD_PENDING',founderAuthorization:{approvedBy:'Founder',status:'APPROVED',receipt:api.RELEASE_AUTH,approvedAt:new Date(Date.now()-60000).toISOString(),validUntil:new Date(Date.now()+3600000).toISOString(),revokedAt:null},evidenceSha256:Object.fromEntries([api.RELEASE_AUTH,api.RELEASE_REVIEW,api.RELEASE_VALIDATION].map(p=>[p,api.hash(readFileSync(join(root,p)))]))};
   const releaseEvidence=Object.fromEntries([api.RELEASE_AUTH,api.RELEASE_REVIEW,api.RELEASE_VALIDATION].map(p=>[p,readFileSync(join(root,p))]));const register=body=>{for(const [p,bytes] of Object.entries(releaseEvidence))write(root,p,bytes);write(root,api.RELEASE_RECORD,json(body));git(root,'add','--',...api.RELEASE_DOCS);git(root,'commit','-m','SYNTHETIC exact release registration');const sha=git(root,'rev-parse','HEAD');git(root,'update-ref','refs/remotes/origin/main',sha);return sha};
   const registered=register(releaseRecord);assert.equal(read()?.mode,'RELEASE_REGISTERED_MAIN');
   const original=Date.now;Date.now=()=>original()+7200000;try{assert.equal(read()?.mode,'RELEASE_REGISTERED_MAIN');git(root,'checkout','release');assert.equal(read()?.mode,'NORMAL_RELEASE_CANDIDATE');assert.equal(read()?.releaseAuthority,false);git(root,'checkout','main')}finally{Date.now=original}
   const reset=()=>{git(root,'checkout','main');git(root,'reset','--hard',registered);git(root,'update-ref','refs/remotes/origin/main',registered)};
   // Expired new registration, revoked approval and forged physical truth all
   // refuse despite otherwise exact candidate/review/graph/evidence.
   for(const body of [{...releaseRecord,founderAuthorization:{...releaseRecord.founderAuthorization,validUntil:new Date(Date.now()-2000).toISOString()}},{...releaseRecord,founderAuthorization:{...releaseRecord.founderAuthorization,revokedAt:new Date().toISOString()}},{...releaseRecord,fieldVerified:true}]){
    git(root,'reset','--hard',closed);register(body);assert.equal(read(),null);reset()
   }
   write(root,'UNAPPROVED-RELEASE-NOTE.md','synthetic unapproved docs');git(root,'add','--','UNAPPROVED-RELEASE-NOTE.md');git(root,'commit','-m','SYNTHETIC arbitrary main docs');git(root,'update-ref','refs/remotes/origin/main','HEAD');assert.equal(read(),null);reset();
   git(root,'checkout','-B','codex/unregistered-release',release);assert.equal(read(),null,'an unapproved branch cannot inherit release');git(root,'checkout','main');
   git(root,'merge','--no-ff','--no-edit',release);const reconciled=git(root,'rev-parse','HEAD');git(root,'update-ref','refs/remotes/origin/main',reconciled);assert.equal(read()?.mode,'RECONCILED_MAIN');
   const terminal={...releaseRecord,status:'DEPLOYED_READY_FIELD_PENDING',productionSha:release,deploymentId:'dpl_SYNTHETIC',postDeployment:{readyState:'READY',deployedSha:release,lineage:'STRICT_PASS',smoke:'PASS_READ_ONLY',fieldVerified:false}};write(root,api.RELEASE_RECORD,json(terminal));git(root,'add','--',api.RELEASE_RECORD);git(root,'commit','-m','SYNTHETIC terminal readback, never real FIELD');git(root,'update-ref','refs/remotes/origin/main','HEAD');assert.equal(read()?.mode,'DEPLOYED_MAIN_FIELD_PENDING');
   Date.now=()=>original()+7200000;try{assert.equal(read()?.mode,'DEPLOYED_MAIN_FIELD_PENDING');git(root,'checkout','release');assert.equal(read()?.mode,'NORMAL_RELEASE_CANDIDATE');git(root,'checkout','main')}finally{Date.now=original}
   const good=git(root,'rev-parse','HEAD');write(root,'UNAPPROVED-POST-TERMINAL.md','synthetic drift');git(root,'add','--','UNAPPROVED-POST-TERMINAL.md');git(root,'commit','-m','SYNTHETIC unknown later main');git(root,'update-ref','refs/remotes/origin/main','HEAD');assert.equal(read(),null);git(root,'reset','--hard',good);git(root,'update-ref','refs/remotes/origin/main',good);assert(read())
  })

 }finally{rmSync(root,{recursive:true,force:true})}
})
test('registration window is not an implicit product-main write grant or a later independent merge deadline',()=>{
 const f=fixture(),{root}=f;
 try{
  git(root,'checkout','codex/es-tablet-order-01');try{git(root,'merge','--no-ff','--no-commit',f.registration)}catch{assert.deepEqual(git(root,'diff','--name-only','--diff-filter=U').split('\n'),[api.RECEIPT])};write(root,api.RECEIPT,execFileSync('git',['show',f.registration+':'+api.RECEIPT],{cwd:root,env}));git(root,'add','--',api.RECEIPT);git(root,'commit','-m','SYNTHETIC in-window integration');const integration=git(root,'rev-parse','HEAD');
  git(root,'checkout','main');const later=new Date(Date.now()+7200000).toISOString();env.GIT_AUTHOR_DATE=later;env.GIT_COMMITTER_DATE=later;
  try{git(root,'merge','--no-ff','--no-edit',integration)}finally{delete env.GIT_AUTHOR_DATE;delete env.GIT_COMMITTER_DATE}
  git(root,'update-ref','refs/remotes/origin/main','HEAD');const r=f.read();assert.equal(r?.mode,'MERGED_PENDING_SCOPE_CLOSURE');assert.equal(r?.releaseAuthority,false);
  // This constructed trusted event models a SEPARATE main-merge approval.
  // The old registration's window authorized registration/integration only;
  // this reader does not create or validate an external main-write grant.
 }finally{rmSync(root,{recursive:true,force:true})}
})
test('record schema rejects placeholders, missing paths, reused pre-product authority and extra capabilities',()=>{
 assert.equal(api.validRecord({}),false);assert.equal(api.PRODUCT_PATHS.length,71);assert.equal(api.GOVERNANCE.length,5);assert(!api.GOVERNANCE.includes(api.TEST));assert.equal(Object.keys(api.EXACT_PATHS).length,10)
 // Missing hashes and a release grant never become a permissive fallback.
 const x={schemaVersion:1,taskId:api.TASK,baseMain:api.BASE,status:'EXACT_TEST_INPUT_SUCCESSOR_FIELD_PENDING',releaseAuthority:true};assert.equal(api.validRecord(x),false)
})

// Release-baseline successor fixtures are additive; every historical negative
// assertion above remains unchanged. Synthetic refs never establish real trust.
const reboundApi=require('../scripts/governance/es-tablet-order-01-release-baseline-successor.cjs')
function reboundFixture(change=()=>{}){
 const root=require('node:fs').realpathSync(mkdtempSync(join(tmpdir(),'tablet-rebind-successor-')))
 git(ownerRoot,'clone','--no-local','--no-checkout',ownerRoot,root);git(root,'fetch','--no-tags',ownerRoot,reboundApi.PRODUCTION);git(root,'remote','set-url','origin','https://github.com/jasonmino-ops/light-ops-assistant.git');git(root,'checkout','--detach',reboundApi.BASE)
 const code=[reboundApi.SELF,reboundApi.OLD,reboundApi.DOC_TEST,reboundApi.TEST]
 for(const p of code)write(root,p,readFileSync(join(ownerRoot,p)))
 write(root,reboundApi.AUTH,['SYNTHETIC ONLY NOT FOUNDER AUTHORITY',reboundApi.TASK,reboundApi.BASE,reboundApi.BASE_TREE,reboundApi.PRODUCTION,reboundApi.PRODUCT,'EXACT_TABLET_RELEASE_TEST_INPUT_SUCCESSOR_APPROVED','Founder','FIELD PENDING','NO_TEST_WAIVER','KEEP_INTEGRATION_31'].join('\n'))
 const codeSha256=Object.fromEntries(code.map(p=>[p,api.hash(readFileSync(join(root,p)))]));write(root,reboundApi.REVIEW,json({verdict:'PASS',readOnly:true,freshContext:true,sourceMainSha:reboundApi.BASE,productionSha:reboundApi.PRODUCTION,fieldVerified:false,codeSha256,synthetic:true}))
 const record={schemaVersion:1,taskId:reboundApi.TASK,status:'EXACT_RELEASE_TEST_INPUT_SUCCESSOR_FIELD_PENDING',baseMain:reboundApi.BASE,baseTree:reboundApi.BASE_TREE,production:reboundApi.PRODUCTION,productCandidateSha:reboundApi.PRODUCT,approvedPathsSha256:Object.fromEntries(reboundApi.PATHS.filter(p=>p!==reboundApi.RECORD).map(p=>[p,api.hash(readFileSync(join(root,p)))])),beforeFrozenSha256:Object.fromEntries([reboundApi.OLD,reboundApi.DOC_TEST,reboundApi.TEST].map(p=>[p,api.hash(execFileSync('git',['show',reboundApi.BASE+':'+p],{cwd:root,env}))])),authorization:{approvedBy:'Founder',status:'APPROVED',receipt:reboundApi.AUTH,approvedAt:new Date(Date.now()-60000).toISOString(),validUntil:new Date(Date.now()+3600000).toISOString(),revokedAt:null},review:{path:reboundApi.REVIEW,verdict:'PASS',readOnly:true,freshContext:true},migrationCount:1,fieldVerified:false,releaseAuthority:false};change(record);write(root,reboundApi.RECORD,json(record));git(root,'add','--',...reboundApi.PATHS);git(root,'commit','-m','SYNTHETIC exact test-input rebind draft');const registration=git(root,'rev-parse','HEAD');git(root,'update-ref','refs/remotes/origin/main',registration)
 const read=()=>{delete require.cache[require.resolve(join(root,reboundApi.SELF))];return require(join(root,reboundApi.SELF)).readReleaseBaselineSuccessor(root)}
 return{root,record,registration,read}
}
test('exact current release-baseline successor preserves31 and has no authority before trusted registration',async t=>{
 const f=reboundFixture(),{root,read}=f
 try{
  await t.test('only exact trusted successor activates, currentruntime/31manifest unchanged',()=>{const r=read();assert(r);assert.equal(r.mode,'ADMITTED_RELEASE_BASELINE');assert.equal(r.releaseAuthority,false);assert.equal(r.fieldVerified,false);assert.deepEqual(r.corePaths,[]);assert.equal(JSON.parse(readFileSync(join(root,'scripts/test/manifests/root-integration-tests.json'))).expectedCount,31);git(root,'update-ref','refs/remotes/origin/main',reboundApi.BASE);git(root,'tag','local-approved-rebind',f.registration);assert.equal(read(),null);git(root,'update-ref','refs/remotes/origin/main',f.registration);assert(read())})
  await t.test('completed registration survivesexpiry without granting newwrites or physicaltruth',()=>{const now=Date.now;Date.now=()=>now()+7200000;try{assert.equal(read()?.mode,'ADMITTED_RELEASE_BASELINE');assert.equal(read()?.releaseAuthority,false)}finally{Date.now=now}})
  await t.test('dirtysource, executablemode, hiddenindex, ignoredsource andforeignGit refuse',()=>{
   const p='app/management/PrintSettingsPanel.tsx',raw=readFileSync(join(root,p));write(root,p,Buffer.concat([raw,Buffer.from('\n// synthetic tamper\n')]));assert.equal(read(),null);write(root,p,raw);write(root,p,Buffer.concat([raw,Buffer.from('\n// staged\n')]));git(root,'add','--',p);assert.equal(read(),null);git(root,'restore','--staged','--worktree','--',p);chmodSync(join(root,p),0o755);assert.equal(read(),null);chmodSync(join(root,p),0o644);const fs=require('node:fs');rmSync(join(root,p));fs.symlinkSync(join(root,'package.json'),join(root,p));assert.equal(read(),null);rmSync(join(root,p));write(root,p,raw);git(root,'update-index','--assume-unchanged',p);assert.equal(read(),null);git(root,'update-index','--no-assume-unchanged',p);write(root,'.git/info/exclude','rebind-hidden-source.ts\n');write(root,'rebind-hidden-source.ts','SYNTHETIC');assert.equal(read(),null);rmSync(join(root,'rebind-hidden-source.ts'));rmSync(join(root,'.git/info/exclude'));const prior=process.env.GIT_INDEX_FILE;process.env.GIT_INDEX_FILE='/synthetic/invalid-index';try{assert.equal(read(),null)}finally{if(prior===undefined)delete process.env.GIT_INDEX_FILE;else process.env.GIT_INDEX_FILE=prior}assert(read())
  })
  await t.test('arbitrarynewmain/runtime/31to30 is refused, originalRC7bytes survive',()=>{write(root,'UNAPPROVED-RELEASE-DRIFT.md','SYNTHETIC');git(root,'add','--','UNAPPROVED-RELEASE-DRIFT.md');git(root,'commit','-m','SYNTHETIC unapprovedmain');git(root,'update-ref','refs/remotes/origin/main','HEAD');assert.equal(read(),null);git(root,'reset','--hard',f.registration);git(root,'update-ref','refs/remotes/origin/main',f.registration);const p='scripts/test/manifests/root-integration-tests.json',raw=readFileSync(join(root,p));write(root,p,execFileSync('git',['show',api.PRODUCTION+':'+p],{cwd:root,env}));assert.equal(read(),null);write(root,p,raw);assert(read())})
 }finally{rmSync(root,{recursive:true,force:true})}
 for(const change of [r=>{r.authorization.status='PENDING'},r=>{r.authorization.revokedAt=new Date().toISOString()},r=>{r.authorization.validUntil=new Date(Date.now()-10000).toISOString()},r=>{r.production=api.PRODUCTION},r=>{r.fieldVerified=true},r=>{r.releaseAuthority=true},r=>{delete r.beforeFrozenSha256[reboundApi.OLD]},r=>{r.approvedPathsSha256[reboundApi.OLD]='0'.repeat(64)}]){
  const bad=reboundFixture(change);try{assert.equal(bad.read(),null)}finally{rmSync(bad.root,{recursive:true,force:true})}
 }
})
test('new release-baseline reader verifies exact J/R/Q/terminal and rejects every altered transition',async t=>{
 const f=reboundFixture(),{root,read}=f,n=f.registration,nTree=git(root,'rev-parse',n+'^{tree}'),[RD,RR,RA,RV]=reboundApi.RELEASE_DOCS
 // RELEASE_DOCS is sorted; use explicit names instead of positional meaning.
 const recordPath='docs/releases/ES-TABLET-ORDER-01.json',authPath='docs/releases/evidence/ES-TABLET-ORDER-01/release-authorization.md',reviewPath='docs/releases/evidence/ES-TABLET-ORDER-01/controller-review.json',validationPath='docs/releases/evidence/ES-TABLET-ORDER-01/validation-evidence.json'
 const makeR=(parents=[reboundApi.PRODUCTION,n],tree=nTree)=>git(root,'commit-tree',tree,...parents.flatMap(x=>['-p',x]),'-m','SYNTHETIC exact normalR')
 const rSha=makeR(),reset=(head=n,trusted=n)=>{git(root,'checkout','--detach',head);git(root,'reset','--hard',head);git(root,'update-ref','refs/remotes/origin/main',trusted)}
 function makeJ(change=()=>{},changeEvidence=()=>{}){
  reset();const value={verdict:'PASS',releaseId:'ES-TABLET-ORDER-01',sourceMainSha:n,baseProductionSha:reboundApi.PRODUCTION,productCandidateSha:reboundApi.PRODUCT,releaseSha:rSha,releaseTree:nTree,fieldVerified:false,readOnly:true,freshContext:true,migrationCount:1,releaseMode:'NORMAL'}
  let receipt=['SYNTHETIC ONLY','ES-TABLET-ORDER-01',n,reboundApi.PRODUCTION,reboundApi.PRODUCT,rSha,'EXACT_TABLET_NORMAL_RELEASE_APPROVED','Founder','FIELD PENDING'].join('\n');const review={...value},validation={...value};const evidence={review,validation,receipt};changeEvidence(evidence);receipt=evidence.receipt;write(root,authPath,receipt);write(root,reviewPath,json(review));write(root,validationPath,json(validation));const record={releaseId:'ES-TABLET-ORDER-01',releaseMode:'NORMAL',sourceMainSha:n,baseProductionSha:reboundApi.PRODUCTION,productCandidateSha:reboundApi.PRODUCT,releaseSha:rSha,migrationCount:1,fieldVerified:false,productionSha:'PENDING',deploymentId:'PENDING',status:'AUTHORIZED_FIELD_PENDING',founderAuthorization:{approvedBy:'Founder',status:'APPROVED',receipt:authPath,approvedAt:new Date(Date.now()-60000).toISOString(),validUntil:new Date(Date.now()+3600000).toISOString(),revokedAt:null},evidenceSha256:Object.fromEntries([authPath,reviewPath,validationPath].map(p=>[p,api.hash(readFileSync(join(root,p)))]))};change(record);write(root,recordPath,json(record));git(root,'add','--',...reboundApi.RELEASE_DOCS);git(root,'commit','-m','SYNTHETIC exactJ');const j=git(root,'rev-parse','HEAD');git(root,'update-ref','refs/remotes/origin/main',j);return{j,record}
 }
 try{
  await t.test('R has no candidate grant beforeJ',()=>{reset(rSha,n);assert.equal(read(),null);reset()})
  let good=makeJ(),j=good.j;
  await t.test('exactJ/R and historical expiry read are accepted withoutreleaseauthority',()=>{assert.equal(read()?.mode,'RELEASE_REGISTERED_MAIN');reset(rSha,j);assert.equal(read()?.mode,'NORMAL_RELEASE_CANDIDATE');assert.equal(read()?.releaseAuthority,false);const now=Date.now;Date.now=()=>now()+7200000;try{assert.equal(read()?.mode,'NORMAL_RELEASE_CANDIDATE')}finally{Date.now=now};reset(j,j)})
  await t.test('wrongparent/order/count orRtree, metadata, evidence and expired/revokedJ deny',()=>{
   for(const patch of [r=>r.releaseSha=makeR([n,reboundApi.PRODUCTION]),r=>r.releaseSha=makeR([n]),r=>r.releaseSha=makeR([reboundApi.PRODUCTION,n],git(root,'rev-parse',reboundApi.BASE+'^{tree}')),r=>r.sourceMainSha=reboundApi.BASE,r=>r.baseProductionSha=api.PRODUCTION,r=>r.productCandidateSha=reboundApi.BASE,r=>r.migrationCount=0,r=>r.fieldVerified=true,r=>r.evidenceSha256[authPath]='0'.repeat(64),r=>r.founderAuthorization.validUntil=new Date(Date.now()-10000).toISOString(),r=>r.founderAuthorization.revokedAt=new Date().toISOString()]){makeJ(patch);assert.equal(read(),null)}
   for(const change of [e=>e.review.freshContext=false,e=>e.review.verdict='HOLD',e=>e.validation.releaseTree=reboundApi.BASE_TREE,e=>e.validation.migrationCount=0,e=>e.receipt='SYNTHETIC missingterms']){makeJ(()=>{},change);assert.equal(read(),null)}
   good=makeJ();j=good.j
  })
  await t.test('unregisteredbranch/origin/config/ref/receipt andduplicate/outoforder transitions deny',()=>{
   reset(j,j);git(root,'checkout','-B','codex/foreign-rebind',j);assert.equal(read(),null);reset(j,j);git(root,'remote','set-url','origin','https://example.invalid/foreign.git');assert.equal(read(),null);git(root,'remote','set-url','origin','https://github.com/jasonmino-ops/light-ops-assistant.git');git(root,'config','filter.synthetic.clean','cat');assert.equal(read(),null);git(root,'config','--unset','filter.synthetic.clean');git(root,'update-ref','refs/remotes/origin/main',reboundApi.BASE);assert.equal(read(),null);git(root,'update-ref','refs/remotes/origin/main',j);write(root,authPath,'SYNTHETIC receipt changed');assert.equal(read(),null);git(root,'restore','--',authPath);assert(read());
   const r={...good.record,status:'DEPLOYED_READY_FIELD_PENDING',productionSha:rSha,deploymentId:'dpl_SYNTHETICONLY',postDeployment:{readyState:'READY',deployedSha:rSha,lineage:'STRICT_PASS',smoke:'PASS_READ_ONLY',fieldVerified:false}};write(root,recordPath,json(r));git(root,'add','--',recordPath);git(root,'commit','-m','SYNTHETIC terminalbeforeQ');git(root,'update-ref','refs/remotes/origin/main','HEAD');assert.equal(read(),null);reset(j,j)
   for(const p of reboundApi.RELEASE_DOCS)write(root,p,Buffer.concat([readFileSync(join(root,p)),Buffer.from(' ')]));git(root,'add','--',...reboundApi.RELEASE_DOCS);git(root,'commit','-m','SYNTHETIC duplicateJ');git(root,'update-ref','refs/remotes/origin/main','HEAD');assert.equal(read(),null);reset(j,j)
  })
  const q=git(root,'commit-tree',git(root,'rev-parse',j+'^{tree}'),'-p',j,'-p',rSha,'-m','SYNTHETIC exactzeroTreeQ');reset(q,q);assert.equal(read()?.mode,'RECONCILED_MAIN')
  await t.test('Q cannot be reversed/duplicated or contain runtime changes',()=>{const bad=git(root,'commit-tree',git(root,'rev-parse',j+'^{tree}'),'-p',rSha,'-p',j,'-m','SYNTHETIC reversedQ');reset(bad,bad);assert.equal(read(),null);reset(q,q);const duplicate=git(root,'commit-tree',git(root,'rev-parse',q+'^{tree}'),'-p',q,'-p',rSha,'-m','SYNTHETIC duplicateQ');reset(duplicate,duplicate);assert.equal(read(),null);reset(q,q);write(root,'app/tablet/TabletApp.tsx','SYNTHETIC unapprovedruntime');git(root,'add','--','app/tablet/TabletApp.tsx');git(root,'commit','-m','SYNTHETIC runtimeafterQ');git(root,'update-ref','refs/remotes/origin/main','HEAD');assert.equal(read(),null);reset(q,q)})
  await t.test('terminal only four actual-readback fields, neverexecutablerecord/FIELD/extracapability',()=>{
   const terminal={...good.record,status:'DEPLOYED_READY_FIELD_PENDING',productionSha:rSha,deploymentId:'dpl_SYNTHETICONLY',postDeployment:{readyState:'READY',deployedSha:rSha,lineage:'STRICT_PASS',smoke:'PASS_READ_ONLY',fieldVerified:false}};
   const commitTerminal=(r,executable=false)=>{reset(q,q);write(root,recordPath,json(r));if(executable)chmodSync(join(root,recordPath),0o755);git(root,'add','--',recordPath);git(root,'commit','-m','SYNTHETIC terminalfixture');git(root,'update-ref','refs/remotes/origin/main','HEAD')}
   commitTerminal(terminal);assert.equal(read()?.mode,'DEPLOYED_MAIN_FIELD_PENDING');assert.equal(read()?.fieldVerified,false)
   for(const [r,mode]of [[terminal,true],[{...terminal,fieldVerified:true},false],[{...terminal,sourceMainSha:reboundApi.BASE},false],[{...terminal,productionSha:reboundApi.BASE},false],[{...terminal,postDeployment:{...terminal.postDeployment,smoke:'FAIL'}},false],[{...terminal,unauthorizedPermission:true},false]]){commitTerminal(r,mode);assert.equal(read(),null)}
   commitTerminal(terminal);const done=git(root,'rev-parse','HEAD');git(root,'commit','--allow-empty','-m','SYNTHETIC unapprovedpostterminal');git(root,'update-ref','refs/remotes/origin/main','HEAD');assert.equal(read(),null);reset(done,done);assert(read())
  })
 }finally{rmSync(root,{recursive:true,force:true})}
})
