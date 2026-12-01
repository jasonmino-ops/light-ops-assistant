'use strict'
// Exact test-input successor only. A local draft, tag, environment variable or
// this source alone NEVER grants admission, release, FIELD or Founder authority.
const assert=require('node:assert/strict')
const {execFileSync}=require('node:child_process')
const {createHash}=require('node:crypto')
const {readFileSync,lstatSync,existsSync}=require('node:fs')
const {resolve}=require('node:path')
const TASK='ES-TABLET-ORDER-01'
const BASE='c73d7c8922a65b5fadbb0ccf720deddeb42ed706'
const BASE_TREE='0adeaab135114778e0fc9b2b6713ee04460379a9'
const PRODUCTION='8df770088ef130ddf8d2d09adcc02566e5c77523'
const SELF='scripts/governance/es-tablet-order-01-successor.cjs'
const TEST='tests/tablet-order-successor.test.cjs'
const LEGACY='scripts/governance/es-product-category-sort-01-successor.cjs'
const RECORD='docs/freezes/ES-TABLET-ORDER-01-EXACT-SUCCESSOR.json'
const RECEIPT='docs/releases/evidence/ES-TABLET-ORDER-01/frozen-successor-authorization.md'
const REVIEW='docs/releases/evidence/ES-TABLET-ORDER-01/frozen-successor-review.json'
const SCOPE='docs/change-gates/exceptions/ES-TABLET-ORDER-01.json'
// The new top-level test belongs to the 110-file PRODUCT manifest, not to the
// old 106-file REGISTERED_BASE projection. No old manifest/count is weakened.
const GOVERNANCE=[SELF,LEGACY,RECORD,RECEIPT,REVIEW].sort()
// Future normal-release records only; creating or mutating them still needs the
// separate release/main grants. This reader never produces release authority.
const RELEASE_DOCS=['docs/releases/'+TASK+'.json',...['release-authorization.md','controller-review.json','validation-evidence.json'].map(p=>'docs/releases/evidence/'+TASK+'/'+p)].sort()
const RELEASE_RECORD='docs/releases/'+TASK+'.json'
const RELEASE_AUTH='docs/releases/evidence/'+TASK+'/release-authorization.md'
const RELEASE_REVIEW='docs/releases/evidence/'+TASK+'/controller-review.json'
const RELEASE_VALIDATION='docs/releases/evidence/'+TASK+'/validation-evidence.json'
const PREPARATORY_RECEIPT_SHA256='0d3d9cedb351562e6731739fb6f641131a874d26b3665a1df2ee326c91551569'
const ACTIVE_SCOPE_SHA256='b5892ca1a1363b1017b1f1e4ad327213e6e8ce8e175e0c1a8160b323dccd4812'
const INTEGRATION_MANIFEST_SHA256='3de26142f206d28bd9b66e0a7ce2267ef3881524d23e551161daa22c69c17624'
const PRODUCT_PATHS=[
  "app/api/tablet-staff/devices/[id]/actions/route.ts",
  "app/api/tablet-staff/devices/[id]/resolve-session/route.ts",
  "app/api/tablet-staff/devices/route.ts",
  "app/api/tablet-staff/policy/route.ts",
  "app/api/tablet-staff/submissions/[id]/accept/route.ts",
  "app/api/tablet-staff/submissions/[id]/reject/route.ts",
  "app/api/tablet-staff/submissions/[id]/resolve/route.ts",
  "app/api/tablet-staff/submissions/[id]/route.ts",
  "app/api/tablet-staff/submissions/route.ts",
  "app/api/tablet/bootstrap/route.ts",
  "app/api/tablet/handoff/verify/route.ts",
  "app/api/tablet/menu/route.ts",
  "app/api/tablet/pair/route.ts",
  "app/api/tablet/session/end/route.ts",
  "app/api/tablet/session/start/route.ts",
  "app/api/tablet/submissions/[key]/route.ts",
  "app/api/tablet/submissions/route.ts",
  "app/api/tablet/table-resolution/route.ts",
  "app/api/tablet/tables/route.ts",
  "app/desktop/dine-in/page.tsx",
  "app/desktop/pos/TabletPendingReminder.tsx",
  "app/desktop/pos/page.tsx",
  "app/desktop/tablet/TabletDeviceManager.tsx",
  "app/desktop/tablet/TabletPendingPanel.tsx",
  "app/desktop/tablet/staff-ledger.ts",
  "app/desktop/tablet/useTabletSummary.ts",
  "app/layout.tsx",
  "app/tablet/TabletApp.tsx",
  "app/tablet/TabletBoundary.tsx",
  "app/tablet/TabletDocument.tsx",
  "app/tablet/client-ledger.ts",
  "app/tablet/components/Handoff.tsx",
  "app/tablet/components/Menu.tsx",
  "app/tablet/components/Review.tsx",
  "app/tablet/components/SubmissionResult.tsx",
  "app/tablet/components/TablePicker.tsx",
  "app/tablet/components/TabletScanner.tsx",
  "app/tablet/components/Welcome.tsx",
  "app/tablet/page.tsx",
  "app/tablet/tablet.module.css",
  "docs/tablet/ES-TABLET-ORDER-01 Acceptance Plan.md",
  "docs/tablet/ES-TABLET-ORDER-01 Implementation Record.md",
  "lib/dine-in/commands.ts",
  "lib/tablet/acceptance.ts",
  "lib/tablet/auth.ts",
  "lib/tablet/catalog.ts",
  "lib/tablet/contracts.ts",
  "lib/tablet/crypto.ts",
  "lib/tablet/http.ts",
  "lib/tablet/i18n.ts",
  "lib/tablet/pairing.ts",
  "lib/tablet/policy.ts",
  "lib/tablet/queries.ts",
  "lib/tablet/sessions.ts",
  "lib/tablet/staff-auth.ts",
  "lib/tablet/submission.ts",
  "lib/tablet/tables.ts",
  "next.config.ts",
  "prisma/migrations/20261130013000_es_tablet_order_01/migration.sql",
  "prisma/schema.prisma",
  "scripts/governance/es-product-category-sort-01-successor.cjs",
  "scripts/governance/es-tablet-order-01-successor.cjs",
  "scripts/test/manifests/root-core-tests.json",
  "scripts/test/manifests/root-integration-tests.json",
  "tests/tablet-order-contract.test.ts",
  "tests/tablet-order-document.test.ts",
  "tests/tablet-order-migration.test.ts",
  "tests/tablet-order-postgres.test.ts",
  "tests/tablet-order-security.test.ts",
  "tests/tablet-order-successor.test.cjs",
  "tests/tablet-order-ui.spec.ts"
]
const EXACT_PATHS={
  "prisma/schema.prisma": "a018e6aa43f517e02467423475812bf37e315da5faa322b5aa544683cb1da14b",
  "lib/dine-in/commands.ts": "6b201466c027dd4d2fb19b994ff3443cb4ae35e1683881e0a1d2ec4f923f39e0",
  "app/layout.tsx": "60cb9c6c269fa7b6fcc7f55f374293808aec324b867d18c348ef4e9c0634a768",
  "app/desktop/pos/page.tsx": "870d29016ce1209cf922aa9c34e04c511c480340172cdd4d3a8ec14d2f666414",
  "app/desktop/dine-in/page.tsx": "72d19c2106661ff3b9239d8d5b5b308cd48ee359d6e0e8be905b00fbfbadf0e4",
  "next.config.ts": "0551977cb7c5f35e839926bf04dcd680999d4261e46de1655f50e0834d420ef0",
  "scripts/test/manifests/root-core-tests.json": "f86daada46b1dfb4f9c599a0b3ff311be83b03134d0de7d3f3f02797d76c4020",
  "scripts/test/manifests/root-integration-tests.json": "20a472e7c59752f93cfd00d4aa8e3fd6307cdbb3382ecf0a62700b10c3b8b859",
  "scripts/governance/es-product-category-sort-01-successor.cjs": "d9f1d57d36f5979ba062ac6fca36a86b39cb96d0722f689352131696db0e4577",
  "prisma/migrations/20261130013000_es_tablet_order_01/migration.sql": "0793c6b777acb6319cc18b43f00a50025b75c445498935937012badf348812f1"
}

const hash=b=>createHash('sha256').update(b).digest('hex')
const split=b=>b.toString().split('\0').filter(Boolean)
const same=(a,b)=>JSON.stringify([...a].sort())===JSON.stringify([...b].sort())
const oid=s=>typeof s==='string'&&/^[a-f0-9]{40}$/.test(s)
const digest=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)
// An unused action is evaluated at wall clock. Once the exact action is in
// trusted main, validate its immutable commit time: expiry is NOT revocation of
// already accepted history. This is test-input provenance, never a write grant.
function validAuthority(a,modes,at=Date.now()){
 return a&&same(Object.keys(a),['approvedBy','status','receipt','branch','sourceReference','approvedAt','validUntil','revokedAt','modes'])&&a.approvedBy==='Founder'&&a.status==='APPROVED'&&a.receipt===RECEIPT&&a.branch==='codex/es-tablet-order-01'&&typeof a.sourceReference==='string'&&a.sourceReference.length>0&&Number.isFinite(Date.parse(a.approvedAt))&&Number.isFinite(Date.parse(a.validUntil))&&Date.parse(a.approvedAt)<=at&&Date.parse(a.validUntil)>at&&Date.parse(a.approvedAt)<Date.parse(a.validUntil)&&a.revokedAt===null&&same(a.modes||[],modes)
}
function validRecord(r,at=Date.now()){
 return r?.schemaVersion===1&&r.taskId===TASK&&r.status==='EXACT_TEST_INPUT_SUCCESSOR_FIELD_PENDING'&&
 r.baseMain===BASE&&r.baseTree===BASE_TREE&&r.production===PRODUCTION&&oid(r.product)&&oid(r.productTree)&&r.product!==BASE&&
 same(Object.keys(r.productBeforeSha256||{}),PRODUCT_PATHS)&&Object.values(r.productBeforeSha256).every(h=>h===null||digest(h))&&same(Object.keys(r.productPathsSha256||{}),PRODUCT_PATHS)&&Object.values(r.productPathsSha256).every(digest)&&
 same(Object.keys(r.governancePathsSha256||{}),GOVERNANCE.filter(p=>p!==RECORD))&&Object.values(r.governancePathsSha256).every(digest)&&
 r.preparatoryAuthorizationSha256===PREPARATORY_RECEIPT_SHA256&&r.integrationManifestSha256===INTEGRATION_MANIFEST_SHA256&&
 validAuthority(r.authorization,['REGISTERED_BASE','REGISTERED_PRODUCT'],at)&&r.admission===null&&r.productHasRuntimeChange===true&&r.successorRegistrationHasRuntimeChange===false&&r.closed===false&&
 r.review?.verdict==='PASS'&&r.review.readOnly===true&&r.review.freshContext===true&&r.review.path===REVIEW&&
 r.migrationCount===1&&r.fieldVerified===false&&r.releaseAuthority===false&&
 same(Object.keys(r),['schemaVersion','taskId','status','baseMain','baseTree','production','product','productTree','productPathsSha256','productBeforeSha256','governancePathsSha256','preparatoryAuthorizationSha256','integrationManifestSha256','authorization','review','migrationCount','fieldVerified','releaseAuthority','admission','productHasRuntimeChange','successorRegistrationHasRuntimeChange','closed'])
}
function readTabletOrderSuccessor(root){
 if(existsSync(resolve(root,'docs/freezes/ES-TABLET-ORDER-01-RELEASE-BASELINE-SUCCESSOR.json')))return require('./es-tablet-order-01-release-baseline-successor.cjs').readReleaseBaselineSuccessor(root)
 if(Object.keys(process.env).some(k=>/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|NAMESPACE|GRAFT_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG(?:_|$)|REPLACE_REF_BASE|SHALLOW_FILE)/.test(k)))return null
 try{
  assert.equal(resolve(root,SELF),__filename)
  const env={PATH:process.env.PATH,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}
  const git=(...a)=>execFileSync('git',['--no-replace-objects','-c','core.fsmonitor=false','-c','core.untrackedCache=false',...a],{cwd:root,env,timeout:15000,maxBuffer:256*1024*1024,stdio:['ignore','pipe','pipe']})
  const text=(...a)=>git(...a).toString().trim(),blob=(r,p)=>git('show',r+':'+p)
  const paths=(a,b)=>split(git('diff','--no-ext-diff','--no-textconv','--no-renames','--name-only','-z',a,b))
  const parents=r=>text('rev-list','--parents','-1',r).split(' ').slice(1),tree=r=>text('rev-parse',r+'^{tree}'),time=r=>{const t=Date.parse(text('show','-s','--format=%cI',r));assert(Number.isFinite(t));return t}
  const entries=r=>new Map(split(git('ls-tree','-r','-z',r)).map(v=>{const m=/^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(v);assert(m,'regular blob inventory only');return [m[3],{mode:m[1],id:m[2]}]}))
  const eqTree=(actual,expected)=>assert.deepEqual([...entries(actual)], [...expected].sort(([a],[b])=>Buffer.compare(Buffer.from(a),Buffer.from(b))))
  const overlay=(product,governance)=>{const e=entries(product),g=entries(governance);for(const p of GOVERNANCE){assert(g.has(p));e.set(p,g.get(p))}return e}
  const trusted=text('rev-parse','refs/remotes/origin/main'),head=text('rev-parse','HEAD'),branch=text('branch','--show-current')
  assert(['','main','release','codex/es-tablet-order-01','codex/es-tablet-order-01-frozen-successor','codex/es-tablet-order-01-finalization'].includes(branch))
  assert(['git@github.com:jasonmino-ops/light-ops-assistant.git','https://github.com/jasonmino-ops/light-ops-assistant.git'].includes(text('remote','get-url','origin')))
  assert.equal(text('rev-parse','--is-shallow-repository'),'false');assert.equal(text('replace','-l'),'')
  assert(!/^[a-zS] /m.test(text('ls-files','-v')))
  for(const p of ['info/grafts','info/attributes','objects/info/alternates'])assert(!existsSync(resolve(root,text('rev-parse','--git-path',p))))
  assert(!text('config','--name-only','--list').split('\n').some(k=>/^(filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..+\.(?:promisor|partialclonefilter)$|diff\.|core\.attributesfile$)/i.test(k)))
  git('merge-base','--is-ancestor',BASE,trusted);assert.equal(tree(BASE),BASE_TREE)
  assert.equal(hash(blob(BASE,SCOPE)),ACTIVE_SCOPE_SHA256)
  const events=text('log','--first-parent','--reverse','--format=%H',BASE+'..'+trusted,'--',RECORD).split('\n').filter(Boolean)
  assert([1,2].includes(events.length),'one registration and at most one explicit admission revision')
  const registration=events[0],rp=parents(registration);assert.equal(rp.length,2);assert.equal(rp[0],BASE)
  const source=rp[1];assert.deepEqual(parents(source),[BASE]);assert.equal(tree(registration),tree(source));assert(same(paths(BASE,source),GOVERNANCE))
  const record=JSON.parse(blob(registration,RECORD));assert(validRecord(record,time(source)));assert(validAuthority(record.authorization,['REGISTERED_BASE','REGISTERED_PRODUCT'],time(registration)));assert(time(registration)>=time(source))
  const productEntries=entries(record.product),registeredEntries=entries(registration),baseEntries=entries(BASE);assert.equal(tree(record.product),record.productTree);assert.deepEqual(parents(record.product),[BASE]);assert(same(paths(BASE,record.product),[...PRODUCT_PATHS,RECEIPT]))
  assert.equal(hash(blob(record.product,RECEIPT)),PREPARATORY_RECEIPT_SHA256);assert.equal(productEntries.get(RECEIPT).mode,'100644');assert.equal(registeredEntries.get(RECORD).mode,'100644')
  for(const [p,h] of Object.entries(record.productPathsSha256)){assert.equal(hash(blob(record.product,p)),h);assert.equal(productEntries.get(p).mode,'100644')}
  for(const p of PRODUCT_PATHS)assert.equal(record.productBeforeSha256[p],baseEntries.has(p)?hash(blob(BASE,p)):null)
  for(const [p,h] of Object.entries(EXACT_PATHS))assert.equal(hash(blob(record.product,p)),h,'signed integration bytes')
  for(const [p,h] of Object.entries(record.governancePathsSha256)){assert.equal(hash(blob(registration,p)),h);assert.equal(registeredEntries.get(p).mode,'100644')}
  for(const p of [SELF,LEGACY])assert.equal(hash(blob(record.product,p)),hash(blob(registration,p)))
  const dispatch="    if (existsSync(resolve(root, '"+RECORD+"'))) return require('./es-tablet-order-01-successor.cjs').readTabletOrderSuccessor(root)\n"
  assert.equal(blob(record.product,LEGACY).toString().replace(dispatch,''),blob(BASE,LEGACY).toString())
  const receipt=blob(registration,RECEIPT).toString();for(const term of [TASK,record.product,record.productTree,BASE,INTEGRATION_MANIFEST_SHA256,'EXACT_TABLET_PRODUCT_SUCCESSOR_APPROVED','Founder','FIELD PENDING'])assert(receipt.includes(term))
  assert.notEqual(hash(blob(registration,RECEIPT)),PREPARATORY_RECEIPT_SHA256,'pre-integration signature is not product approval')
  const review=JSON.parse(blob(registration,REVIEW));assert.equal(review.taskId,TASK);assert.equal(review.verdict,'PASS');assert.equal(review.readOnly,true);assert.equal(review.freshContext,true);assert.equal(review.product,record.product);assert.equal(review.productTree,record.productTree)
  assert.deepEqual(review.productPathsSha256,record.productPathsSha256)
  assert(same(Object.keys(review.codeSha256||{}),[SELF,TEST,LEGACY]));for(const p of [SELF,TEST,LEGACY])assert.equal(review.codeSha256[p],hash(blob(record.product,p)))
  // Registration contains no top-level test addition, so the unchanged base
  // manifest still collects 106. The 110-file product manifest collects TEST.
  assert(!paths(BASE,source).includes(TEST));assert.equal(hash(blob(registration,SCOPE)),ACTIVE_SCOPE_SHA256)
  const later=text('rev-list','--first-parent','--reverse',registration+'..'+trusted).split('\n').filter(Boolean)
  let mode='REGISTERED_BASE',mainline=true,integration=null,merged=null,closed=null,release=null,releaseRegistration=null,reconciled=false,terminal=false,cursor=registration
  const verifyIntegration=commit=>{assert.deepEqual(parents(commit),[record.product,registration]);eqTree(commit,overlay(record.product,registration));assert(validAuthority(record.authorization,['REGISTERED_BASE','REGISTERED_PRODUCT'],time(commit)));assert(time(commit)>=time(registration));return commit}
  // Enumerated transition 1: exact normal product merge. This intermediate
  // state is readable with ACTIVE Scope, but grants no closure or release.
  if(later.length){
   merged=later.shift();const mp=parents(merged);assert.equal(mp[0],registration);assert.equal(mp.length,2);integration=verifyIntegration(mp[1]);assert.equal(tree(merged),tree(integration));assert(time(merged)>=time(integration));cursor=merged;mode='MERGED_PENDING_SCOPE_CLOSURE'
  }
  // Enumerated transition 2: separately signed four-file Scope closure.
  if(later.length){
   closed=later.shift();const cp=parents(closed);assert.equal(cp[0],merged);assert.equal(cp.length,2);assert.deepEqual(parents(cp[1]),[merged]);assert.equal(tree(closed),tree(cp[1]));assert(same(paths(merged,cp[1]),[SCOPE,RECORD,RECEIPT,REVIEW]));assert.equal(events.length,2);assert.equal(events[1],closed)
   const before=JSON.parse(blob(registration,SCOPE)),after=JSON.parse(blob(closed,SCOPE));assert.equal(after.status,'CLOSED');assert.equal(after.featureMergeCommitSha,merged)
   for(const k of new Set([...Object.keys(before),...Object.keys(after)]))if(!['status','featureMergeCommitSha','closedAt','closeReason'].includes(k))assert.deepEqual(after[k],before[k]);assert(Number.isFinite(Date.parse(after.closedAt)));assert(typeof after.closeReason==='string'&&after.closeReason.length>0)
   for(const p of [SCOPE,RECORD,RECEIPT,REVIEW])assert.equal(entries(closed).get(p).mode,'100644')
   const admitted=JSON.parse(blob(closed,RECORD)),ad=admitted.admission
   assert(ad&&ad.productMergeSha===merged&&ad.productMergeTree===tree(merged)&&ad.integrationSha===integration&&ad.integrationTree===tree(integration)&&ad.scopeSha256===hash(blob(closed,SCOPE)))
   for(const event of [cp[1],closed])assert(validAuthority(ad.authorization,['ADMITTED_MAIN'],time(event)))
   assert(time(closed)>=time(cp[1])&&time(cp[1])>=time(merged))
   for(const k of Object.keys(record))if(!['admission','governancePathsSha256'].includes(k))assert.deepEqual(admitted[k],record[k])
   assert(same(Object.keys(admitted),Object.keys(record)));assert(same(Object.keys(admitted.governancePathsSha256),GOVERNANCE.filter(p=>p!==RECORD)))
   for(const [p,h] of Object.entries(admitted.governancePathsSha256))assert.equal(hash(blob(closed,p)),h)
   for(const p of [SELF,LEGACY])assert.equal(hash(blob(closed,p)),hash(blob(registration,p)))
   const finalReceipt=blob(closed,RECEIPT).toString();for(const term of [TASK,record.product,merged,integration,ad.scopeSha256,'EXACT_TABLET_ADMITTED_MAIN_APPROVED','Founder','FIELD PENDING'])assert(finalReceipt.includes(term))
   const finalReview=JSON.parse(blob(closed,REVIEW));assert.equal(finalReview.verdict,'PASS');assert.equal(finalReview.readOnly,true);assert.equal(finalReview.freshContext,true);assert.equal(finalReview.product,record.product);assert.equal(finalReview.productMergeSha,merged);assert.equal(finalReview.integrationSha,integration);assert.equal(finalReview.scopeSha256,ad.scopeSha256);assert.deepEqual(finalReview.productPathsSha256,record.productPathsSha256);assert.deepEqual(finalReview.codeSha256,review.codeSha256)
   cursor=closed;mode='ADMITTED_MAIN'
  } else assert.equal(events.length,1)
  // Enumerated transitions 3–5 follow the preceding category leaf: an exact
  // normal-release record, zero-tree reconciliation, and terminal readback.
  // No generic docs commit, merge, later runtime change or release is admitted.
  for(const commit of later){
   const changed=paths(cursor,commit)
   if(!releaseRegistration&&closed&&same(changed,RELEASE_DOCS)&&same(parents(commit),[cursor])){
    assert.deepEqual(parents(commit),[cursor]);for(const p of RELEASE_DOCS)assert.equal(entries(commit).get(p).mode,'100644')
    const r=JSON.parse(blob(commit,RELEASE_RECORD));assert.equal(r.releaseId,TASK);assert.equal(r.releaseMode,'NORMAL');assert.equal(r.productCandidateSha,record.product);assert.equal(r.sourceMainSha,closed);assert.equal(r.baseProductionSha,PRODUCTION);assert(oid(r.releaseSha));assert.equal(r.migrationCount,1);assert.equal(r.fieldVerified,false);assert.equal(r.productionSha,'PENDING');assert.equal(r.deploymentId,'PENDING');assert.equal(r.status,'AUTHORIZED_FIELD_PENDING')
    assert.deepEqual(parents(r.releaseSha),[PRODUCTION,closed]);assert.equal(tree(r.releaseSha),tree(closed));assert(time(r.releaseSha)>=time(closed))
    const a=r.founderAuthorization;assert(a&&same(Object.keys(a),['approvedBy','status','receipt','approvedAt','validUntil','revokedAt'])&&a.approvedBy==='Founder'&&a.status==='APPROVED'&&a.receipt===RELEASE_AUTH&&a.revokedAt===null);assert(Date.parse(a.approvedAt)<=time(commit)&&time(commit)<Date.parse(a.validUntil))
    const receipt=blob(commit,RELEASE_AUTH).toString();for(const term of [TASK,record.product,closed,PRODUCTION,r.releaseSha,'EXACT_TABLET_NORMAL_RELEASE_APPROVED','Founder','FIELD PENDING'])assert(receipt.includes(term))
    assert(same(Object.keys(r.evidenceSha256||{}),[RELEASE_AUTH,RELEASE_REVIEW,RELEASE_VALIDATION]));for(const [p,h] of Object.entries(r.evidenceSha256))assert(digest(h)&&hash(blob(commit,p))===h)
    const review=JSON.parse(blob(commit,RELEASE_REVIEW)),validation=JSON.parse(blob(commit,RELEASE_VALIDATION))
    for(const v of [review,validation]){assert.equal(v.verdict,'PASS');assert.equal(v.releaseId,TASK);assert.equal(v.productCandidateSha,record.product);assert.equal(v.sourceMainSha,closed);assert.equal(v.baseProductionSha,PRODUCTION);assert.equal(v.releaseSha,r.releaseSha);assert.equal(v.releaseTree,tree(r.releaseSha));assert.equal(v.fieldVerified,false)}
    assert.equal(review.readOnly,true);assert.equal(review.freshContext,true);assert.equal(validation.releaseMode,'NORMAL');assert.equal(validation.migrationCount,1)
    release=r.releaseSha;releaseRegistration=commit;mode='RELEASE_REGISTERED_MAIN'
   }else if(releaseRegistration&&!reconciled&&!terminal&&changed.length===0&&parents(commit).join(' ')===cursor+' '+release&&tree(commit)===tree(cursor)){
    reconciled=true;mode='RECONCILED_MAIN'
   }else if(reconciled&&!terminal&&same(changed,[RELEASE_RECORD])&&parents(commit).join(' ')===cursor){
    assert.equal(entries(commit).get(RELEASE_RECORD).mode,'100644');const before=JSON.parse(blob(cursor,RELEASE_RECORD)),after=JSON.parse(blob(commit,RELEASE_RECORD));for(const k of new Set([...Object.keys(before),...Object.keys(after)]))if(!['deploymentId','productionSha','postDeployment','status'].includes(k))assert.deepEqual(after[k],before[k])
    assert.equal(before.productionSha,'PENDING');assert.equal(before.deploymentId,'PENDING');assert.equal(after.productionSha,release);assert(/^dpl_[A-Za-z0-9]+$/.test(after.deploymentId));assert.equal(after.status,'DEPLOYED_READY_FIELD_PENDING');assert.equal(after.fieldVerified,false);assert.deepEqual(after.postDeployment,{readyState:'READY',deployedSha:release,lineage:'STRICT_PASS',smoke:'PASS_READ_ONLY',fieldVerified:false});terminal=true;mode='DEPLOYED_MAIN_FIELD_PENDING'
   }else throw Error('Unapproved exact successor history or release transition')
   assert(time(commit)>=time(cursor));cursor=commit
  }
  assert.equal(cursor,trusted)
  if(head!==trusted){
   if(!merged&&head===source){assert.equal(tree(head),tree(registration));assert(['','codex/es-tablet-order-01-frozen-successor'].includes(branch))}
   else if(!merged){integration=verifyIntegration(head);assert(validAuthority(record.authorization,['REGISTERED_BASE','REGISTERED_PRODUCT']));mode='REGISTERED_PRODUCT';mainline=false;assert.equal(branch,'codex/es-tablet-order-01')}
   else if(release&&head===release){assert(['','release'].includes(branch));assert.deepEqual(parents(head),[PRODUCTION,closed]);assert.equal(tree(head),tree(closed));mode='NORMAL_RELEASE_CANDIDATE'}
   else throw Error('HEAD is not the exact trusted state or enumerated release candidate')
  }else assert(branch!=='release','main cannot masquerade as release')
  // HEAD, index and raw bytes/modes must all match. Git clean filters alone do
  // not prove equality. No ignored source, symlink, staged blob or hidden bit.
  const e=entries(head),index=split(git('ls-files','--stage','-z'));assert.equal(index.length,e.size);let n=0
  for(const [p,{mode,id}] of e){assert.equal(index[n++],mode+' '+id+' 0\t'+p);const f=resolve(root,p),st=lstatSync(f);assert(st.isFile()&&!st.isSymbolicLink());assert.equal(Boolean(st.mode&0o111),mode==='100755');const raw=readFileSync(f);assert.equal(createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex'),id)}
  assert.equal(split(git('ls-files','--others','-z','--',...['node_modules','.next','.task-state','test-results','playwright-report','tsconfig.tsbuildinfo'].map(p=>':(top,exclude,literal)'+p))).length,0)
  return {taskId:TASK,mainline,mode,productCandidateSha:record.product,trustedMainSha:trusted,registrationSha:registration,corePaths:paths(trusted,head),cashierHash:hash(blob(record.product,'app/cashier/page.tsx')),recordsHash:hash(blob(record.product,'app/records/page.tsx')),status:'EXACT_TABLET_ORDER_TEST_INPUT_SUCCESSOR',releaseAuthority:false,fieldVerified:false}
 }catch{return null}
}
module.exports={readTabletOrderSuccessor,validRecord,validAuthority,hash,same,TASK,BASE,BASE_TREE,PRODUCTION,SELF,TEST,LEGACY,RECORD,RECEIPT,REVIEW,SCOPE,GOVERNANCE,PRODUCT_PATHS,EXACT_PATHS,PREPARATORY_RECEIPT_SHA256,ACTIVE_SCOPE_SHA256,INTEGRATION_MANIFEST_SHA256,RELEASE_DOCS,RELEASE_RECORD,RELEASE_AUTH,RELEASE_REVIEW,RELEASE_VALIDATION}
