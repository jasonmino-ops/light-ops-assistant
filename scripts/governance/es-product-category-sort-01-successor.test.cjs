'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {readFileSync,writeFileSync,mkdtempSync,realpathSync,mkdirSync,copyFileSync,rmSync,symlinkSync,chmodSync}=require('node:fs')
const {tmpdir}=require('node:os'),{resolve,dirname}=require('node:path'),{execFileSync}=require('node:child_process'),{createHash}=require('node:crypto')
const m=require('./es-product-category-sort-01-successor.cjs'),root=resolve(__dirname,'../..'),hash=b=>createHash('sha256').update(b).digest('hex')
const git=(cwd,...a)=>execFileSync('git',a,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
const fixture=()=>({schemaVersion:1,taskId:m.TASK,status:'EXACT_TEST_INPUT_SUCCESSOR_FIELD_PENDING',product:m.PRODUCT,productTree:m.PRODUCT_TREE,base:m.BASE,production:m.PRODUCTION,
 productPathsSha256:Object.fromEntries(m.PRODUCT_PATHS.map(p=>[p,'a'.repeat(64)])),governancePathsSha256:Object.fromEntries(m.GOVERNANCE.filter(p=>p!==m.RECORD).map(p=>[p,'b'.repeat(64)])),
 authorization:{approvedBy:'Founder',status:'APPROVED',receipt:m.RECEIPT},review:{verdict:'PASS',readOnly:true,freshContext:true,path:m.REVIEW},businessRuntimeChange:false,migrationCount:0,fieldVerified:false,releaseAuthority:false})
test('record cannot become another product, wildcard, runtime grant, migration or FIELD claim',()=>{
 assert(m.validRecord(fixture()))
 for(const mutate of [r=>r.product='0'.repeat(40),r=>r.productTree='0'.repeat(40),r=>r.base='0'.repeat(40),r=>r.production='0'.repeat(40),r=>r.taskId='OTHER',r=>r.status='FINAL_FROZEN',r=>r.releaseAuthority=true,r=>r.fieldVerified=true,r=>r.migrationCount=1,r=>r.businessRuntimeChange=true,r=>r.review.verdict='PENDING',r=>r.review.freshContext=false,r=>r.authorization.approvedBy='Agent',r=>r.authorization.receipt='elsewhere',r=>r.productPathsSha256['app/cashier/page.tsx']='a'.repeat(64),r=>delete r.governancePathsSha256[m.LEGACY],r=>r.governancePathsSha256[m.SELF]='*',r=>r.extra=true]){const r=fixture();mutate(r);assert(!m.validRecord(r))}
})
test('normal-release shape is ordered exact parents and exact tree',()=>{
 const p={base:'base',source:'source',result:'release',parents:()=>['base','source'],tree:()=> 'same'}
 assert(m.validNormal(p));assert(!m.validNormal({...p,parents:()=>['source','base']}));assert(!m.validNormal({...p,parents:()=>['base','source','third']}));assert(!m.validNormal({...p,tree:x=>x}))
})
test('actual predecessor assertions remain byte-identical; only exact dispatch added',()=>{
 const old=execFileSync('git',['show',m.PRODUCT+':'+m.LEGACY],{cwd:root,encoding:'utf8'})
 const dispatch="    if (existsSync(resolve(root, '"+m.RECORD+"'))) return require('./es-product-category-sort-01-successor.cjs').readCategorySortSuccessor(root)\n"
 assert.equal(readFileSync(resolve(root,m.LEGACY),'utf8').replace(dispatch,''),old)
 for(const p of ['tests/cashier-realtime-integration.test.ts','tests/es-tray-device-print-contract.test.ts','tests/v3-reprint-recovery.test.ts','tests/browser-order-sync-static.test.ts','tests/dine-in-m1-contract.test.ts'])assert.deepEqual(readFileSync(resolve(root,p)),execFileSync('git',['show',m.PRODUCT+':'+p],{cwd:root}))
})
test('unadopted real draft and foreign Git identity cannot activate',()=>{
 const record=git(root,'ls-tree','origin/main','--',m.RECORD)
 if(!record)assert.equal(m.readCategorySortSuccessor(root),null)
 const prev=process.env.GIT_INDEX_FILE;process.env.GIT_INDEX_FILE='/private/tmp/foreign-index'
 try{assert.equal(m.readCategorySortSuccessor(root),null)}finally{if(prev===undefined)delete process.env.GIT_INDEX_FILE;else process.env.GIT_INDEX_FILE=prev}
})
test('synthetic isolated Git fixture: exact inventory activates, tampering and unrelated history fail closed',()=>{
 // Deliberately synthetic unit authority. Never copied to the real record or published.
 const tmp=realpathSync(mkdtempSync(resolve(tmpdir(),'category-successor-unit-'))),p=resolve(tmp,'repo')
 try{
  execFileSync('git',['clone','--shared','--no-checkout',root,p],{stdio:'ignore'});git(p,'checkout','--detach',m.PRODUCT)
  for(const f of m.GOVERNANCE){mkdirSync(dirname(resolve(p,f)),{recursive:true});if(f!==m.RECORD&&f!==m.REVIEW)copyFileSync(resolve(root,f),resolve(p,f))}
  const review={verdict:'PASS',readOnly:true,freshContext:true,reviewer:'SYNTHETIC_UNIT_FIXTURE_NOT_AUTHORITY',codeSha256:Object.fromEntries([m.SELF,m.TEST,m.LEGACY].map(f=>[f,hash(readFileSync(resolve(p,f)))]))}
  writeFileSync(resolve(p,m.REVIEW),JSON.stringify(review,null,2)+'\n')
  const r=fixture();r.productPathsSha256=Object.fromEntries(m.PRODUCT_PATHS.map(f=>[f,hash(readFileSync(resolve(p,f)))]));r.governancePathsSha256=Object.fromEntries(m.GOVERNANCE.filter(f=>f!==m.RECORD).map(f=>[f,hash(readFileSync(resolve(p,f)))]));writeFileSync(resolve(p,m.RECORD),JSON.stringify(r,null,2)+'\n')
  git(p,'add',...m.GOVERNANCE);git(p,'-c','user.name=Synthetic Unit','-c','user.email=unit@invalid','commit','-m','SYNTHETIC exact registration; not authority')
  const admission=git(p,'rev-parse','HEAD');git(p,'remote','set-url','origin','git@github.com:jasonmino-ops/light-ops-assistant.git');git(p,'update-ref','refs/remotes/origin/main',admission)
  const reader=require(resolve(p,m.SELF));assert(reader.readCategorySortSuccessor(p),'synthetic exact admission')
  for(const f of ['app/cashier/page.tsx','lib/session.ts',m.SELF,m.RECORD]){
   const bytes=readFileSync(resolve(p,f));writeFileSync(resolve(p,f),Buffer.concat([bytes,Buffer.from('\n//tamper\n')]));assert.equal(reader.readCategorySortSuccessor(p),null,f);writeFileSync(resolve(p,f),bytes)
  }
  const cashier=resolve(p,'app/cashier/page.tsx'),original=readFileSync(cashier);writeFileSync(cashier,Buffer.concat([original,Buffer.from('\n//staged\n')]));git(p,'add','app/cashier/page.tsx');writeFileSync(cashier,original);assert.equal(reader.readCategorySortSuccessor(p),null,'staged change hidden by restored raw file');git(p,'reset','--hard',admission)
  chmodSync(cashier,0o755);assert.equal(reader.readCategorySortSuccessor(p),null,'mode change');chmodSync(cashier,0o644)
  writeFileSync(resolve(p,'hidden-new-input.txt'),'unapproved');assert.equal(reader.readCategorySortSuccessor(p),null);rmSync(resolve(p,'hidden-new-input.txt'))
  git(p,'update-ref','refs/remotes/origin/main',m.PRODUCT);assert.equal(reader.readCategorySortSuccessor(p),null,'missing trusted registration');git(p,'update-ref','refs/remotes/origin/main',admission)
  // Exercise the full bounded registration -> normal release -> reconciliation -> terminal chain.
  const tree=git(p,'rev-parse','HEAD^{tree}'),release=git(p,'-c','user.name=Synthetic Unit','-c','user.email=unit@invalid','commit-tree',tree,'-p',m.PRODUCTION,'-p',admission,'-m','SYNTHETIC normal release')
  const releaseRecord={releaseId:m.TASK,releaseMode:'NORMAL',productCandidateSha:m.PRODUCT,sourceMainSha:admission,baseProductionSha:m.PRODUCTION,releaseSha:release,migrationCount:0,fieldVerified:false,productionSha:'PENDING',deploymentId:'PENDING',founderAuthorization:{approvedBy:'Founder',status:'APPROVED'},status:'RELEASE_READY_FIELD_PENDING'}
  for(const mutate of [r=>r.sourceMainSha=m.PRODUCT,r=>r.baseProductionSha=m.BASE,r=>r.releaseSha=admission,r=>r.fieldVerified=true,r=>r.migrationCount=1]){
   const wrong=structuredClone(releaseRecord);mutate(wrong)
   for(const f of m.RELEASE_DOCS){mkdirSync(dirname(resolve(p,f)),{recursive:true});writeFileSync(resolve(p,f),f===m.RELEASE_DOCS[0]?JSON.stringify(wrong,null,2)+'\n':'SYNTHETIC authority fixture\n')}
   git(p,'add',...m.RELEASE_DOCS);git(p,'-c','user.name=Synthetic Unit','-c','user.email=unit@invalid','commit','-m','SYNTHETIC invalid registration');git(p,'update-ref','refs/remotes/origin/main',git(p,'rev-parse','HEAD'));assert.equal(reader.readCategorySortSuccessor(p),null,'wrong registration identity rejected');git(p,'reset','--hard',admission);git(p,'update-ref','refs/remotes/origin/main',admission)
  }
  for(const f of m.RELEASE_DOCS){mkdirSync(dirname(resolve(p,f)),{recursive:true});writeFileSync(resolve(p,f),f===m.RELEASE_DOCS[0]?JSON.stringify(releaseRecord,null,2)+'\n':'SYNTHETIC immutable authority/evidence fixture\n')}
  git(p,'add',...m.RELEASE_DOCS);git(p,'-c','user.name=Synthetic Unit','-c','user.email=unit@invalid','commit','-m','SYNTHETIC registration');const registration=git(p,'rev-parse','HEAD');git(p,'update-ref','refs/remotes/origin/main',registration);assert(reader.readCategorySortSuccessor(p),'exact registration')
  writeFileSync(resolve(p,m.RELEASE_DOCS[0]),JSON.stringify({...releaseRecord,status:'duplicate unreviewed node'})+'\n');git(p,'add',m.RELEASE_DOCS[0]);git(p,'-c','user.name=Synthetic Unit','-c','user.email=unit@invalid','commit','-m','SYNTHETIC duplicate registration');git(p,'update-ref','refs/remotes/origin/main',git(p,'rev-parse','HEAD'));assert.equal(reader.readCategorySortSuccessor(p),null,'duplicate or out-of-order history');git(p,'reset','--hard',registration);git(p,'update-ref','refs/remotes/origin/main',registration)
  git(p,'checkout','--detach',release);assert(reader.readCategorySortSuccessor(p),'exact release snapshot under trusted registration')
  git(p,'checkout','--detach',registration)
  const reconciled=git(p,'-c','user.name=Synthetic Unit','-c','user.email=unit@invalid','commit-tree',git(p,'rev-parse','HEAD^{tree}'),'-p',registration,'-p',release,'-m','SYNTHETIC zero-tree reconciliation');git(p,'reset','--hard',reconciled);git(p,'update-ref','refs/remotes/origin/main',reconciled);assert(reader.readCategorySortSuccessor(p),'exact reconciliation')
  const terminal={...releaseRecord,productionSha:release,deploymentId:'dpl_SYNTHETIC',status:'DEPLOYED_READY_FIELD_PENDING',postDeployment:{readyState:'READY',deployedSha:release,lineage:'STRICT_PASS',smoke:'PASS_READ_ONLY',fieldVerified:false}}
  for(const mutate of [r=>r.fieldVerified=true,r=>r.status='CLOSED',r=>r.productionSha='0'.repeat(40),r=>r.postDeployment.smoke='FAIL',r=>r.postDeployment.extraGrant=true]){
   const r=structuredClone(terminal);mutate(r);writeFileSync(resolve(p,m.RELEASE_DOCS[0]),JSON.stringify(r,null,2)+'\n');git(p,'add',m.RELEASE_DOCS[0]);git(p,'-c','user.name=Synthetic Unit','-c','user.email=unit@invalid','commit','-m','SYNTHETIC invalid terminal');git(p,'update-ref','refs/remotes/origin/main',git(p,'rev-parse','HEAD'));assert.equal(reader.readCategorySortSuccessor(p),null,'invalid terminal rejected');git(p,'reset','--hard',reconciled);git(p,'update-ref','refs/remotes/origin/main',reconciled)
  }
  writeFileSync(resolve(p,m.RELEASE_DOCS[0]),JSON.stringify(terminal,null,2)+'\n');writeFileSync(resolve(p,m.RELEASE_DOCS[1]),'rewritten original authority');git(p,'add',...m.RELEASE_DOCS);git(p,'-c','user.name=Synthetic Unit','-c','user.email=unit@invalid','commit','-m','SYNTHETIC authority rewrite');git(p,'update-ref','refs/remotes/origin/main',git(p,'rev-parse','HEAD'));assert.equal(reader.readCategorySortSuccessor(p),null,'authority rewrite rejected');git(p,'reset','--hard',reconciled);git(p,'update-ref','refs/remotes/origin/main',reconciled)
  writeFileSync(resolve(p,m.RELEASE_DOCS[0]),JSON.stringify(terminal,null,2)+'\n');git(p,'add',m.RELEASE_DOCS[0]);git(p,'-c','user.name=Synthetic Unit','-c','user.email=unit@invalid','commit','-m','SYNTHETIC exact terminal');git(p,'update-ref','refs/remotes/origin/main',git(p,'rev-parse','HEAD'));assert(reader.readCategorySortSuccessor(p),'exact terminal receipt')
  writeFileSync(resolve(p,'unrelated.md'),'drift');git(p,'add','unrelated.md');git(p,'-c','user.name=Synthetic Unit','-c','user.email=unit@invalid','commit','-m','unapproved history');git(p,'update-ref','refs/remotes/origin/main',git(p,'rev-parse','HEAD'));assert.equal(reader.readCategorySortSuccessor(p),null,'unrelated main drift')
 }finally{rmSync(tmp,{recursive:true,force:true})}
})
