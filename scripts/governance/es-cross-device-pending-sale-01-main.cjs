'use strict'
// Exact accepted-product main/normal-release continuation. This is test identity
// recognition, never a deploy grant, an open path prefix or a physical FIELD claim.
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { readFileSync, lstatSync, existsSync } = require('node:fs')
const { resolve } = require('node:path')
const { isDeepStrictEqual } = require('node:util')
const TASK = 'ES-CROSS-DEVICE-PENDING-SALE-01'
const PRODUCT = 'be93d30f758f42f8c832d0f3b45df143a80b28c8'
const PRODUCT_TREE = '3536547f78dcab9034a6996d363ed790f6bb5dcc'
const BASE_MAIN = 'acb391712e8b0f11dadef560e463534db0d0b521'
const PRODUCTION = 'b7776e703a770ea78632d38ac652d0bad6e7379f'
const RECORD = `docs/change-gates/${TASK}-MAIN-SUCCESSOR.json`
const SCOPE = `docs/change-gates/exceptions/${TASK}.json`
const SELF = 'scripts/governance/es-cross-device-pending-sale-01-main.cjs'
const RECEIPT = `docs/releases/evidence/${TASK}/founder-release.md`
const REVIEW = `docs/freezes/${TASK}-MAIN-REVIEW.md`
const GOVERNANCE = [SELF, 'scripts/governance/es-cross-device-pending-sale-01-main.test.cjs',
  'scripts/governance/es-cross-device-pending-sale-01.cjs', 'tests/cashier-realtime-integration.test.ts',
  'tests/dine-in-m1-contract.test.ts', RECORD, RECEIPT, REVIEW].sort()
const RELEASE_DOCS = [`docs/releases/${TASK}.json`, `docs/releases/evidence/${TASK}/release-authorization.md`,
  `docs/releases/evidence/${TASK}/controller-review.json`, `docs/releases/evidence/${TASK}/validation-evidence.json`].sort()
const hash = b => createHash('sha256').update(b).digest('hex')
const same = (a,b) => isDeepStrictEqual([...a].sort(), [...b].sort())
const split = b => b.toString().split('\0').filter(Boolean)
function validRecord(r) {
  return same(Object.keys(r ?? {}), ['schemaVersion','taskId','status','productCandidate','productTree','baseMain','production',
    'governancePathsSha256','authorization','review','migrationCount','businessRuntimeChange','fieldVerified']) &&
    r.schemaVersion === 1 && r.taskId === TASK && r.status === 'SOURCE_ACCEPTED_RELEASE_APPROVED_FIELD_PENDING' &&
    r.productCandidate === PRODUCT && r.productTree === PRODUCT_TREE && r.baseMain === BASE_MAIN && r.production === PRODUCTION &&
    same(Object.keys(r.governancePathsSha256 ?? {}), GOVERNANCE.filter(p => p !== RECORD)) &&
    Object.values(r.governancePathsSha256).every(v => /^[a-f0-9]{64}$/.test(v)) &&
    r.authorization?.approvedBy === 'Founder' && r.authorization?.status === 'RELEASE_APPROVED' &&
    r.authorization?.acceptedProduct === PRODUCT && r.authorization?.receiptPath === RECEIPT &&
    r.authorization?.timestampMeaning === 'AGENT_RECEIPT_RECORDING_NOT_FOUNDER_SIGNATURE_TIME' &&
    Number.isFinite(Date.parse(r.authorization?.recordedAt)) && Date.parse(r.authorization.recordedAt) <= Date.now() &&
    r.review?.result === 'PASS' && r.review?.readOnly === true && r.review?.freshContext === true &&
    r.review?.path === REVIEW && typeof r.review?.reviewer === 'string' && r.review.reviewer.length > 0 &&
    r.migrationCount === 0 && r.businessRuntimeChange === false && r.fieldVerified === false
}
function validScope(before, after, admission, admittedAt) {
  if (isDeepStrictEqual(before,after)) return { closed:false }
  const expected = { ...before, status:'CLOSED', closedAt:after.closedAt, featureMergeCommitSha:admission }
  return isDeepStrictEqual(after,expected) && before.status === 'ACTIVE' &&
    /^\d{4}-\d{2}-\d{2}T/.test(after.closedAt ?? '') && Number.isFinite(Date.parse(after.closedAt)) &&
    Date.parse(after.closedAt) >= admittedAt && Date.parse(after.closedAt) <= Date.now() ? { closed:true } : null
}
function validRegistrationEnvelope({ tip, base, allowed, parents, paths, tree }) {
  const ps = parents(tip)
  if (![1,2].includes(ps.length) || ps[0] !== base || !same(paths(base,tip),allowed)) return null
  const envelope = [tip]
  if (ps.length === 2) {
    const proposal = ps[1]
    if (!same(parents(proposal),[base]) || tree(proposal) !== tree(tip) || !same(paths(base,proposal),allowed)) return null
    envelope.push(proposal)
  }
  return envelope
}
// A normal release must later rejoin main without changing its tree, so the
// newly deployed real release is again a STRICT ancestor. This admits only
// the exact release already bound by the one four-document registration.
function validReleaseReconciliation({ tip, base, release, parents, tree }) {
  return parents(tip).join(' ') === base+' '+release && tree(tip) === tree(base)
}
function readAcceptedMainSuccessor(root) {
  if (['GIT_DIR','GIT_WORK_TREE','GIT_INDEX_FILE','GIT_COMMON_DIR','GIT_NAMESPACE','GIT_GRAFT_FILE'].some(k => process.env[k])) return null
  try {
    if (existsSync(resolve(root, 'docs/freezes/ES-PRODUCT-CATEGORY-SORT-01-EXACT-SUCCESSOR.json'))) return require('./es-product-category-sort-01-successor.cjs').readCategorySortSuccessor(root)
    if (resolve(root,SELF) !== __filename) return null
    const env = { PATH:process.env.PATH, GIT_CONFIG_GLOBAL:'/dev/null', GIT_CONFIG_NOSYSTEM:'1', GIT_NO_LAZY_FETCH:'1',
      GIT_NO_REPLACE_OBJECTS:'1', GIT_OPTIONAL_LOCKS:'0', GIT_TERMINAL_PROMPT:'0' }
    const git = (...a) => execFileSync('git',['--no-replace-objects','-c','core.fsmonitor=false','-c','core.untrackedCache=false',...a],
      {cwd:root,env,stdio:['pipe','pipe','pipe'],timeout:10000,maxBuffer:256*1024*1024})
    const text = (...a) => git(...a).toString().trim()
    const blob = (ref,p) => git('show',ref+':'+p)
    const paths = (a,b) => split(git('diff','--no-ext-diff','--no-textconv','--no-renames','--name-only','-z',a,b))
    const parents = ref => text('rev-list','--parents','-1',ref).split(' ').slice(1)
    const tree = ref => text('rev-parse',ref+'^{tree}')
    const ancestor = (a,b) => git('merge-base','--is-ancestor',a,b)
    const branch = text('branch','--show-current'), trusted = text('rev-parse','refs/remotes/origin/main'), head = text('rev-parse','HEAD')
    if (!['','main','release','codex/es-cross-device-pending-sale-01-release-candidate'].includes(branch) ||
      !['git@github.com:jasonmino-ops/light-ops-assistant.git','https://github.com/jasonmino-ops/light-ops-assistant.git'].includes(text('remote','get-url','origin')) ||
      text('for-each-ref','--format=%(refname)','refs/replace/') || /^[a-zS] /m.test(text('ls-files','-v')) ||
      existsSync(resolve(root,text('rev-parse','--git-path','info/grafts'))) || existsSync(resolve(root,text('rev-parse','--git-path','info/attributes'))) ||
      text('config','--name-only','--list').split('\n').some(k => /^(filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..+\.promisor$|diff\.|core\.attributesfile$)/i.test(k))) return null
    ancestor(BASE_MAIN,PRODUCT); ancestor(PRODUCT,trusted); if (tree(PRODUCT) !== PRODUCT_TREE) return null
    const events = text('log','--first-parent','--format=%H',BASE_MAIN+'..'+trusted,'--',RECORD).split('\n').filter(Boolean)
    if (events.length !== 1) return null
    const admission = events[0], ap = parents(admission)
    // The first prepared governance child is immutable. One reviewed follow-up
    // may complete normal-release ancestry handling; no arbitrary intermediate
    // history or business delta is admitted.
    const prepared='63ad70318139c111486560877c189978ad2af54a'
    const preparedTree='bd75be84a38e6fed99d9340f6df5a265763c0de3'
    const proposalLineage = tip => {
      if (parents(tip).join(' ') === PRODUCT) return true
      return parents(tip).join(' ') === prepared && parents(prepared).join(' ') === PRODUCT &&
        tree(prepared) === preparedTree && same(paths(PRODUCT,prepared),GOVERNANCE) &&
        paths(prepared,tip).every(p => [SELF, 'scripts/governance/es-cross-device-pending-sale-01-main.test.cjs', RECORD, REVIEW].includes(p))
    }
    let proposal
    if (ap.length===1 && proposalLineage(admission)) proposal=admission
    else if (ap.length===2 && ap[0]===BASE_MAIN && proposalLineage(ap[1]) && tree(ap[1])===tree(admission)) proposal=ap[1]
    else return null
    if (!same(paths(PRODUCT,proposal),GOVERNANCE) || !same(paths(PRODUCT,admission),GOVERNANCE)) return null
    const recordBytes = blob(admission,RECORD), record = JSON.parse(recordBytes)
    if (!validRecord(record)) return null
    for (const [p,h] of Object.entries(record.governancePathsSha256)) if (hash(blob(admission,p)) !== h) return null
    const receipt = blob(admission,RECEIPT).toString()
    if (!receipt.includes(PRODUCT) || !receipt.includes('RELEASE APPROVED') || !receipt.includes('FIELD PENDING')) return null
    // Five compiler-only async-fixture casts preserve all eleven new dining
    // tests, every assertion and every runtime byte after TypeScript erasure.
    const beforeDining = blob(PRODUCT,'tests/dine-in-m1-contract.test.ts').toString()
    const afterDining = blob(admission,'tests/dine-in-m1-contract.test.ts').toString()
    if (afterDining.split('as unknown as').length - beforeDining.split('as unknown as').length !== 5 ||
      afterDining.replaceAll('as unknown as','as') !== beforeDining.replaceAll('as unknown as','as')) return null
    const oldScope = JSON.parse(blob(PRODUCT,SCOPE)), scope = JSON.parse(blob(trusted,SCOPE))
    const state = validScope(oldScope,scope,admission,Number(text('show','-s','--format=%ct',admission))*1000)
    if (!state) return null
    const later = text('rev-list','--first-parent','--reverse',admission+'..'+trusted).split('\n').filter(Boolean)
    let cursor=admission, closure=null, registration=null, approvedMain=trusted, registeredRelease=null, reconciliation=null
    for (const commit of later) {
      const changed=paths(cursor,commit)
      if (same(changed,[SCOPE]) && !closure && !registration) {
        if (!validRegistrationEnvelope({tip:commit,base:cursor,allowed:[SCOPE],parents,paths,tree})) return null
        const closed=validScope(oldScope,JSON.parse(blob(commit,SCOPE)),admission,Number(text('show','-s','--format=%ct',admission))*1000)
        if (!closed?.closed) return null
        closure=commit
      } else if (same(changed,RELEASE_DOCS) && closure && !registration) {
        if (!validRegistrationEnvelope({tip:commit,base:cursor,allowed:RELEASE_DOCS,parents,paths,tree})) return null
        const release=JSON.parse(blob(commit,RELEASE_DOCS.find(p=>p.startsWith('docs/releases/'+TASK))))
        if (release.releaseMode !== 'NORMAL' || release.productCandidateSha !== PRODUCT || release.baseProductionSha !== PRODUCTION ||
          release.sourceMainSha !== cursor || !/^[a-f0-9]{40}$/.test(release.releaseSha) ||
          parents(release.releaseSha).join(' ') !== PRODUCTION+' '+cursor || tree(release.releaseSha) !== tree(cursor) ||
          release.founderAuthorization?.approvedBy !== 'Founder' || release.founderAuthorization?.status !== 'APPROVED' ||
          release.migrationCount !== 0 || release.fieldVerified !== false) return null
        registration=commit; approvedMain=cursor; registeredRelease=release.releaseSha
      } else if (changed.length===0 && registration && !reconciliation &&
        validReleaseReconciliation({tip:commit,base:cursor,release:registeredRelease,parents,tree})) {
        reconciliation=commit
      } else return null
      cursor=commit
    }
    if (cursor!==trusted || state.closed !== Boolean(closure)) return null
    let snapshot=trusted, isRelease=false
    if (head!==trusted) {
      if (!state.closed || !['','release','codex/es-cross-device-pending-sale-01-release-candidate'].includes(branch) ||
        parents(head).join(' ') !== PRODUCTION+' '+approvedMain || tree(head)!==tree(approvedMain)) return null
      snapshot=approvedMain;isRelease=true
    } else if (!['','main'].includes(branch)) return null
    // Complete immutable product inventory plus exactly the reviewed governance
    // overlay, actual Scope closure, and optional four-file registration.
    const expected = new Map()
    function entries(ref) {
      return split(ref ? git('ls-tree','-r','-z',ref) : git('ls-files','--stage','-z')).map(line => {
        const m=ref?/^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(line):/^(100644|100755) ([a-f0-9]{40}) 0\t(.+)$/.exec(line)
        if (!m) throw Error('nonregular/mode/stage');return {mode:m[1],oid:m[2],path:m[3]}
      })
    }
    const originals=entries(PRODUCT),snap=entries(snapshot), allowed=new Set(GOVERNANCE.concat(SCOPE,registration && snapshot===trusted?RELEASE_DOCS:[]))
    const originalMap=new Map(originals.map(x=>[x.path,x]))
    if (!same(paths(PRODUCT,snapshot),[...GOVERNANCE,...(snapshot!==admission&&state.closed?[SCOPE]:[]),...(registration&&snapshot===trusted?RELEASE_DOCS:[])])) return null
    for (const e of snap) {
      if (!allowed.has(e.path) && (!originalMap.has(e.path) || !isDeepStrictEqual(e,originalMap.get(e.path)))) return null
      if (allowed.has(e.path) && e.mode!=='100644') return null
      expected.set(e.path,e)
    }
    if (originals.some(e=>!expected.has(e.path))) return null
    for (const ref of ['HEAD','']) {
      const got=entries(ref);if(got.length!==expected.size)return null
      for(const e of got) if(!isDeepStrictEqual(e,expected.get(e.path)))return null
    }
    const ids=[...new Set(snap.map(e=>e.oid))], wanted=new Map();
    // Hash raw immutable blobs in one length-framed Git batch (binary-safe).
    const batch=execFileSync('git',['--no-replace-objects','cat-file','--batch'],{cwd:root,env,input:ids.join('\n')+'\n',maxBuffer:256*1024*1024,timeout:10000});let offset=0
    for(const id of ids){const end=batch.indexOf(10,offset);if(end<0)return null;const m=/^([a-f0-9]{40}) blob (\d+)$/.exec(batch.subarray(offset,end).toString());if(!m||m[1]!==id)return null;const len=Number(m[2]);offset=end+1;const content=batch.subarray(offset,offset+len);if(content.length!==len||batch[offset+len]!==10)return null;wanted.set(id,hash(content));offset+=len+1}if(offset!==batch.length)return null
    for(const e of snap){const f=resolve(root,e.path),st=lstatSync(f);if(!st.isFile()||Boolean(st.mode&0o111)!==(e.mode==='100755')||hash(readFileSync(f))!==wanted.get(e.oid))return null}
    if(split(git('ls-files','--others','-z','--',':(top,exclude,literal)node_modules',':(top,exclude,literal).next',':(top,exclude,literal).task-state')).length)return null
    return {taskId:TASK,mainline:true,productCandidateSha:PRODUCT,admissionSha:admission,trustedMainSha:trusted,
      scopeClosed:state.closed,isRelease,corePaths:paths(trusted,head),cashierHash:hash(blob(PRODUCT,'app/cashier/page.tsx')),
      status:'EXACT_ACCEPTED_MAIN_OR_NORMAL_RELEASE_TEST_SUCCESSOR',releaseAuthority:false,productAccepted:true,fieldVerified:false}
  } catch {return null}
}
module.exports={readAcceptedMainSuccessor,validRecord,validScope,validRegistrationEnvelope,validReleaseReconciliation,TASK,PRODUCT,PRODUCT_TREE,BASE_MAIN,PRODUCTION,RECORD,SCOPE,SELF,RECEIPT,REVIEW,GOVERNANCE,RELEASE_DOCS}
