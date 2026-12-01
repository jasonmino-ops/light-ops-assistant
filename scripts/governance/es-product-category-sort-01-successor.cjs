'use strict'
// One task-bound test-input successor. No release authority or generic whitelist.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { readFileSync, existsSync, lstatSync } = require('node:fs')
const { resolve } = require('node:path')
const TASK = 'ES-PRODUCT-CATEGORY-SORT-01'
const PRODUCT = '3d7d01c94f7749dea3635063d867597b00e1fbba'
const PRODUCT_TREE = 'cfb47bda96c9f0a9b0a26213a9747b964e594888'
const BASE = '30328936db948742d7513235b53b4530c758284d'
const PRODUCTION = 'fec001110ca400285251818a05a53cf6430567f7'
const SELF = 'scripts/governance/es-product-category-sort-01-successor.cjs'
const TEST = 'scripts/governance/es-product-category-sort-01-successor.test.cjs'
const LEGACY = 'scripts/governance/es-cross-device-pending-sale-01-main.cjs'
const RECORD = 'docs/freezes/ES-PRODUCT-CATEGORY-SORT-01-EXACT-SUCCESSOR.json'
const RECEIPT = 'docs/releases/evidence/ES-PRODUCT-CATEGORY-SORT-01/frozen-successor-authorization.md'
const REVIEW = 'docs/releases/evidence/ES-PRODUCT-CATEGORY-SORT-01/frozen-successor-review.json'
const GOVERNANCE = [SELF, TEST, LEGACY, RECORD, RECEIPT, REVIEW].sort()
const RELEASE_DOCS = ['docs/releases/ES-PRODUCT-CATEGORY-SORT-01.json', ...['release-authorization.md','controller-review.json','validation-evidence.json'].map(p=>'docs/releases/evidence/'+TASK+'/'+p)].sort()
const PRODUCT_PATHS = ['app/api/categories/route.ts','app/products/CategorySortList.tsx','app/products/page.tsx','lib/i18n/en.ts','lib/i18n/km.ts','lib/i18n/zh.ts','lib/product-category-order.ts','scripts/test/manifests/root-core-tests.json','tests/product-category-reorder.test.ts'].sort()
const hash = b => createHash('sha256').update(b).digest('hex')
const same = (a,b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
const split = b => b.toString().split('\0').filter(Boolean)
function validRecord(r) {
  return r?.schemaVersion===1 && r.taskId===TASK && r.status==='EXACT_TEST_INPUT_SUCCESSOR_FIELD_PENDING' &&
    r.product===PRODUCT && r.productTree===PRODUCT_TREE && r.base===BASE && r.production===PRODUCTION &&
    same(Object.keys(r.productPathsSha256||{}),PRODUCT_PATHS) &&
    same(Object.keys(r.governancePathsSha256||{}),GOVERNANCE.filter(p=>p!==RECORD)) &&
    [...Object.values(r.productPathsSha256),...Object.values(r.governancePathsSha256)].every(h=>/^[a-f0-9]{64}$/.test(h)) &&
    r.authorization?.approvedBy==='Founder' && r.authorization.status==='APPROVED' && r.authorization.receipt===RECEIPT &&
    r.review?.verdict==='PASS' && r.review.readOnly===true && r.review.freshContext===true && r.review.path===REVIEW &&
    r.businessRuntimeChange===false && r.migrationCount===0 && r.fieldVerified===false && r.releaseAuthority===false &&
    same(Object.keys(r),['schemaVersion','taskId','status','product','productTree','base','production','productPathsSha256','governancePathsSha256','authorization','review','businessRuntimeChange','migrationCount','fieldVerified','releaseAuthority'])
}
function validNormal({parents,tree,base,source,result}) {
  return parents(result).join(' ')===base+' '+source && tree(result)===tree(source)
}
function readCategorySortSuccessor(root) {
  if (['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_NAMESPACE','GIT_GRAFT_FILE'].some(k=>process.env[k])) return null
  try {
    assert.equal(resolve(root,SELF),__filename)
    if (existsSync(resolve(root, 'docs/freezes/ES-TABLET-ORDER-01-EXACT-SUCCESSOR.json'))) return require('./es-tablet-order-01-successor.cjs').readTabletOrderSuccessor(root)
    const env={PATH:process.env.PATH,GIT_CONFIG_GLOBAL:'/dev/null',GIT_CONFIG_NOSYSTEM:'1',GIT_NO_LAZY_FETCH:'1',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0',GIT_TERMINAL_PROMPT:'0'}
    const git=(...a)=>execFileSync('git',['--no-replace-objects','-c','core.fsmonitor=false','-c','core.untrackedCache=false',...a],{cwd:root,env,timeout:10000,maxBuffer:256*1024*1024,stdio:['ignore','pipe','pipe']})
    const text=(...a)=>git(...a).toString().trim(),blob=(r,p)=>git('show',r+':'+p)
    const paths=(a,b)=>split(git('diff','--no-ext-diff','--no-textconv','--no-renames','--name-only','-z',a,b))
    const parents=r=>text('rev-list','--parents','-1',r).split(' ').slice(1),tree=r=>text('rev-parse',r+'^{tree}')
    const trusted=text('rev-parse','refs/remotes/origin/main'),head=text('rev-parse','HEAD'),branch=text('branch','--show-current')
    assert(['','main','release','codex/es-product-category-sort-01-frozen-successor','codex/es-product-category-sort-01-release','codex/es-product-category-sort-01-release-admission','codex/es-product-category-sort-01-finalization'].includes(branch))
    assert(['git@github.com:jasonmino-ops/light-ops-assistant.git','https://github.com/jasonmino-ops/light-ops-assistant.git'].includes(text('remote','get-url','origin')))
    assert.equal(text('rev-parse','--is-shallow-repository'),'false');assert.equal(text('replace','-l'),'')
    assert(!/^[a-zS] /m.test(text('ls-files','-v')))
    for(const p of ['info/grafts','info/attributes'])assert(!existsSync(resolve(root,text('rev-parse','--git-path',p))))
    assert(!text('config','--name-only','--list').split('\n').some(k=>/^(filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..+\.promisor$|diff\.|core\.attributesfile$)/i.test(k)))
    git('merge-base','--is-ancestor',PRODUCT,trusted)
    assert.equal(tree(PRODUCT),PRODUCT_TREE);assert(same(paths(BASE,PRODUCT),PRODUCT_PATHS))
    const events=text('log','--first-parent','--format=%H',PRODUCT+'..'+trusted,'--',RECORD).split('\n').filter(Boolean)
    assert.equal(events.length,1)
    const admission=events[0];assert.deepEqual(parents(admission),[PRODUCT]);assert(same(paths(PRODUCT,admission),GOVERNANCE))
    const record=JSON.parse(blob(admission,RECORD));assert(validRecord(record))
    for(const [p,h] of Object.entries(record.productPathsSha256))assert.equal(hash(blob(PRODUCT,p)),h)
    for(const [p,h] of Object.entries(record.governancePathsSha256))assert.equal(hash(blob(admission,p)),h)
    const receipt=blob(admission,RECEIPT).toString();for(const term of [TASK,PRODUCT,'RELEASE APPROVED','FIELD PENDING'])assert(receipt.includes(term))
    const review=JSON.parse(blob(admission,REVIEW));assert.equal(review.verdict,'PASS');assert.equal(review.readOnly,true);assert.equal(review.freshContext,true)
    for(const p of [SELF,TEST,LEGACY])assert.equal(review.codeSha256[p],hash(blob(admission,p)))
    // The old verifier and all original test assertions stay intact: only this
    // exact-record dispatch is added to the old reader; no old allowance changes.
    const dispatch="    if (existsSync(resolve(root, '"+RECORD+"'))) return require('./es-product-category-sort-01-successor.cjs').readCategorySortSuccessor(root)\n"
    assert.equal(blob(admission,LEGACY).toString().replace(dispatch,''),blob(PRODUCT,LEGACY).toString())
    let cursor=admission,registered=null,release=null,reconciled=false,terminal=false
    for(const commit of text('rev-list','--first-parent','--reverse',admission+'..'+trusted).split('\n').filter(Boolean)) {
      const changed=paths(cursor,commit)
      if(!registered && same(changed,RELEASE_DOCS) && parents(commit).join(' ')===cursor) {
        const r=JSON.parse(blob(commit,RELEASE_DOCS[0]))
        assert.equal(r.releaseId,TASK);assert.equal(r.releaseMode,'NORMAL');assert.equal(r.productCandidateSha,PRODUCT)
        assert.equal(r.sourceMainSha,admission);assert.equal(r.baseProductionSha,PRODUCTION)
        assert.equal(r.migrationCount,0);assert.equal(r.fieldVerified,false);assert.equal(r.productionSha,'PENDING');assert.equal(r.deploymentId,'PENDING')
        assert.equal(r.founderAuthorization?.approvedBy,'Founder');assert.equal(r.founderAuthorization?.status,'APPROVED')
        assert(validNormal({parents,tree,base:PRODUCTION,source:admission,result:r.releaseSha}))
        registered=commit;release=r.releaseSha
      } else if(registered && !reconciled && changed.length===0 && parents(commit).join(' ')===cursor+' '+release && tree(commit)===tree(cursor)) {
        reconciled=true
      } else if(reconciled && !terminal && same(changed,[RELEASE_DOCS[0]]) && parents(commit).join(' ')===cursor) {
        const before=JSON.parse(blob(cursor,RELEASE_DOCS[0])),after=JSON.parse(blob(commit,RELEASE_DOCS[0]))
        const allowed=['deploymentId','productionSha','postDeployment','status']
        for(const k of new Set([...Object.keys(before),...Object.keys(after)]))if(!allowed.includes(k))assert.deepEqual(after[k],before[k])
        assert.equal(before.productionSha,'PENDING');assert.equal(before.deploymentId,'PENDING')
        assert.equal(after.productionSha,release);assert(/^dpl_[A-Za-z0-9]+$/.test(after.deploymentId));assert.equal(after.fieldVerified,false)
        assert.equal(after.status,'DEPLOYED_READY_FIELD_PENDING')
        assert.deepEqual(after.postDeployment,{readyState:'READY',deployedSha:release,lineage:'STRICT_PASS',smoke:'PASS_READ_ONLY',fieldVerified:false})
        terminal=true
      } else throw Error('Unapproved successor history or path')
      cursor=commit
    }
    assert.equal(cursor,trusted)
    if(head!==trusted && head!==admission) {
      assert(release && head===release);assert(validNormal({parents,tree,base:PRODUCTION,source:admission,result:head}))
    }
    // HEAD, index and raw worktree must be identical regular-file inventories.
    const entries=split(git('ls-tree','-r','-z',head)),index=split(git('ls-files','--stage','-z'))
    assert.equal(entries.length,index.length)
    for(let i=0;i<entries.length;i++) {
      const e=/^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(entries[i]);assert(e)
      const [,mode,id,p]=e;assert.equal(index[i],mode+' '+id+' 0\t'+p)
      const f=resolve(root,p),st=lstatSync(f);assert(st.isFile());assert.equal(Boolean(st.mode&0o111),mode==='100755')
      const raw=readFileSync(f),oid=createHash('sha1').update('blob '+raw.length+'\0').update(raw).digest('hex');assert.equal(oid,id)
    }
    assert.equal(split(git('ls-files','--others','-z','--',':(top,exclude,literal)node_modules',':(top,exclude,literal).next',':(top,exclude,literal).task-state')).length,0)
    return {taskId:TASK,mainline:true,productCandidateSha:PRODUCT,trustedMainSha:trusted,admissionSha:admission,
      corePaths:paths(trusted,head),cashierHash:hash(blob(PRODUCT,'app/cashier/page.tsx')),recordsHash:hash(blob(PRODUCT,'app/records/page.tsx')),
      status:'EXACT_CATEGORY_SORT_TEST_INPUT_SUCCESSOR',releaseAuthority:false,fieldVerified:false}
  } catch { return null }
}
module.exports={readCategorySortSuccessor,validRecord,validNormal,TASK,PRODUCT,PRODUCT_TREE,BASE,PRODUCTION,SELF,TEST,LEGACY,RECORD,RECEIPT,REVIEW,GOVERNANCE,RELEASE_DOCS,PRODUCT_PATHS}
