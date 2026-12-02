'use strict'
// Exact NORMAL release continuation only. No writes or FIELD authority.
const assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{createHash}=require('node:crypto')
const {existsSync,lstatSync,readFileSync}=require('node:fs'),{dirname,resolve}=require('node:path')
const BASE='bcc9663154a12afc2f4886f199528fbf3d516762',BASE_TREE='017e1d8ee82d1b9146729a39d57f8c81385a91fd'
const PRODUCT='dc68a052b71718344dc2f335560dfdefd9a299b8',PRODUCT_TREE='803c9d373dcfcc1ba9af2f841f640e57caba03b1'
const PRODUCTION='eb258e0f857a2241574f3ed707ef4968916d0dd0',TASK='ES-CASHIER-REGRESSION-01'
const OLD='scripts/governance/es-cashier-regression-01-successor.cjs',SELF='scripts/governance/es-cashier-regression-01-release-successor.cjs',TEST='scripts/governance/es-cashier-regression-01-release-successor.test.cjs'
const RECORD='docs/freezes/ES-CASHIER-REGRESSION-01-RELEASE-SUCCESSOR.json',DIR='docs/releases/evidence/ES-CASHIER-REGRESSION-01/'
const SOURCE=DIR+'release-founder-source.md',REVIEW=DIR+'release-successor-review.json',REVIEW_TEXT=DIR+'release-successor-review.md'
const PATHS=[OLD,SELF,TEST,RECORD,SOURCE,REVIEW,REVIEW_TEXT].sort()
const RELEASE_RECORD='docs/releases/ES-CASHIER-REGRESSION-01.json',AUTH=DIR+'release-authorization.md',CONTROL_REVIEW=DIR+'controller-review.json',VALIDATION=DIR+'validation-evidence.json',RELEASE_PATHS=[RELEASE_RECORD,AUTH,CONTROL_REVIEW,VALIDATION].sort()
const DISPATCH="    if (existsSync(resolve(root, '"+RECORD+"'))) return require('./es-cashier-regression-01-release-successor.cjs').readCashierReleaseSuccessor(root)\n"
const SOURCE_SHA='047752422d41ea290c8e47d35f30990127d7721968f051245dc3e18371d90ac4'
const sha = data => createHash('sha256').update(data).digest('hex')
const split = data => data.toString().split('\0').filter(Boolean)
const same = (left, right) => assert.deepEqual([...left].sort(), [...right].sort())
const boundedDate = value => {
    assert.match(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    const result = Date.parse(value)
    assert(Number.isFinite(result))
    assert.equal(new Date(result).toISOString(), value.replace(/Z$/, '.000Z'))
    return result
}

function gitInputs(root) {
    assert.equal(resolve(root, SELF), __filename)
    assert(!Object.keys(process.env).some(key =>
        /^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|NAMESPACE|GRAFT_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG(?:_|$)|REPLACE_REF_BASE|SHALLOW_FILE)/.test(key)))
    const env = {
        PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
        GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0',
    }
    const git = (...args) => execFileSync('git', ['--no-replace-objects', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args],
        { cwd: root, env, timeout: 15000, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
    const text = (...args) => git(...args).toString().trim()
    assert.equal(resolve(text('rev-parse', '--show-toplevel')), resolve(root))
    assert(['https://github.com/jasonmino-ops/light-ops-assistant.git', 'git@github.com:jasonmino-ops/light-ops-assistant.git']
        .includes(text('remote', 'get-url', 'origin')))
    assert.equal(text('rev-parse', '--is-shallow-repository'), 'false')
    assert.equal(text('replace', '-l'), '')
    assert(!/^[a-zS] /m.test(text('ls-files', '-v')))
    for (const path of ['info/grafts', 'info/attributes', 'objects/info/alternates'])
        assert(!existsSync(resolve(root, text('rev-parse', '--git-path', path))))
    assert(!text('config', '--name-only', '--list').split('\n').some(key =>
        /^(filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..+\.(?:promisor|partialclonefilter)$|diff\.|core\.attributesfile$)/i.test(key)))
    return {
        git, text,
        blob: (revision, path) => git('show', revision + ':' + path),
        paths: (before, after) => split(git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', before, after)),
        parents: revision => text('show', '-s', '--format=%P', revision).split(' ').filter(Boolean),
        tree: revision => text('rev-parse', revision + '^{tree}'),
        time: revision => Number(text('show', '-s', '--format=%ct', revision)) * 1000,
    }
}

function verifyCheckout(g, root, head) {
    const index = split(g.git('ls-files', '--stage', '-z'))
    const entries = split(g.git('ls-tree', '-r', '-z', head))
    assert.equal(index.length, entries.length)
    const directories = new Set()
    for (const [i, line] of entries.entries()) {
        const entry = /^(100644|100755) blob ([0-9a-f]{40})\t(.+)$/.exec(line)
        assert(entry)
        const [, mode, oid, path] = entry
        assert.equal(index[i], mode + ' ' + oid + ' 0\t' + path)
        const file = resolve(root, path)
        for (let parent = dirname(file); parent !== root && !directories.has(parent); parent = dirname(parent)) {
            const directory = lstatSync(parent)
            assert(directory.isDirectory() && !directory.isSymbolicLink())
            directories.add(parent)
        }
        const st = lstatSync(file)
        assert(st.isFile() && !st.isSymbolicLink())
        assert.equal(Boolean(st.mode & 0o111), mode === '100755')
        const bytes = readFileSync(file)
        assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), oid)
    }
    const localOutputs = ['node_modules', '.next', '.task-state', 'test-results', 'playwright-report', 'tsconfig.tsbuildinfo']
    assert.equal(split(g.git('ls-files', '--others', '-z', ...localOutputs.map(path => ':(top,exclude,literal)' + path))).length, 0)
}



function readCashierReleaseSuccessor(root){
 try{
  root=resolve(root);const g=gitInputs(root),head=g.text('rev-parse','HEAD'),trusted=g.text('rev-parse','refs/remotes/origin/main'),branch=g.text('branch','--show-current')
  assert.equal(g.tree(BASE),BASE_TREE);assert.equal(g.tree(PRODUCT),PRODUCT_TREE);g.git('merge-base','--is-ancestor',PRODUCT,BASE);g.git('merge-base','--is-ancestor',PRODUCTION,BASE);g.git('merge-base','--is-ancestor',BASE,trusted)
  const chain=g.text('rev-list','--first-parent','--reverse',BASE+'..'+trusted).split('\n').filter(Boolean);assert(chain.length>=1&&chain.length<=4)
  const [S,J,Q,T]=chain;assert.deepEqual(g.parents(S),[BASE]);same(g.paths(BASE,S),PATHS)
  const record=JSON.parse(g.blob(S,RECORD));same(Object.keys(record),['schemaVersion','taskId','baseMain','baseTree','production','productCandidateSha','productTree','registeredPathsSha256','authorizationSource','authorizationSourceSha256','reviewPath','releaseAuthority','fieldVerified'])
  assert.equal(record.schemaVersion,1);assert.equal(record.taskId,TASK);assert.equal(record.baseMain,BASE);assert.equal(record.baseTree,BASE_TREE);assert.equal(record.production,PRODUCTION);assert.equal(record.productCandidateSha,PRODUCT);assert.equal(record.productTree,PRODUCT_TREE);assert.equal(record.releaseAuthority,false);assert.equal(record.fieldVerified,false);assert.equal(record.authorizationSource,SOURCE);assert.equal(record.authorizationSourceSha256,SOURCE_SHA);assert.equal(record.reviewPath,REVIEW)
  same(Object.keys(record.registeredPathsSha256),PATHS.filter(p=>p!==RECORD));for(const p of PATHS)assert.match(g.text('ls-tree',S,'--',p),/^100644 blob /)
  for(const[p,h]of Object.entries(record.registeredPathsSha256))assert.equal(sha(g.blob(S,p)),h)
  assert.equal(sha(g.blob(S,SOURCE)),SOURCE_SHA)
  const call='function readCashierRegressionSuccessor(root) {\n';const prior=g.blob(BASE,OLD).toString();assert(prior.includes(call));assert.deepEqual(g.blob(S,OLD),Buffer.from(prior.replace(call,call+DISPATCH)))
  const review=JSON.parse(g.blob(S,REVIEW));assert.equal(review.verdict,'PASS');assert.equal(review.readOnly,true);assert.equal(review.freshContext,true);assert.equal(review.sourceMain,BASE);assert.equal(review.productCandidateSha,PRODUCT);assert.equal(review.production,PRODUCTION);assert.equal(review.fieldVerified,false);assert.equal(review.reviewResultSha256,sha(g.blob(S,REVIEW_TEXT)));assert.deepEqual(review.reviewedCodeSha256,Object.fromEntries([OLD,SELF,TEST].map(p=>[p,record.registeredPathsSha256[p]])))
  let R=null,mode='ADMITTED_RELEASE_BASELINE'
  if(J){
   assert.deepEqual(g.parents(J),[S]);same(g.paths(S,J),RELEASE_PATHS);for(const p of RELEASE_PATHS)assert.match(g.text('ls-tree',J,'--',p),/^100644 blob /)
   const a=JSON.parse(g.blob(J,RELEASE_RECORD));assert.equal(a.releaseId,TASK);assert.equal(a.releaseMode,'NORMAL');assert.equal(a.sourceMainSha,S);assert.equal(a.baseProductionSha,PRODUCTION);assert.equal(a.productCandidateSha,PRODUCT);assert.equal(a.migrationCount,0);assert.equal(a.fieldVerified,false);assert.equal(a.productionSha,'PENDING');assert.equal(a.deploymentId,'PENDING');assert.equal(a.status,'AUTHORIZED_FIELD_PENDING');assert(!Object.hasOwn(a,'postDeployment'));R=a.releaseSha;assert.match(R,/^[a-f0-9]{40}$/);assert.deepEqual(g.parents(R),[PRODUCTION,S]);assert.equal(g.tree(R),g.tree(S));assert.equal(a.releaseTree,g.tree(S));
   const authorization=a.founderAuthorization;assert.equal(authorization.approvedBy,'Founder');assert.equal(authorization.status,'APPROVED');assert.equal(authorization.receipt,AUTH);assert.equal(authorization.revokedAt,null);const begin=Date.parse(authorization.approvedAt),end=Date.parse(authorization.validUntil);assert(Number.isFinite(begin)&&begin<=g.time(J)&&g.time(J)<end);assert.equal(a.expiresAt,authorization.validUntil)
   same(Object.keys(a.evidenceSha256),[AUTH,CONTROL_REVIEW,VALIDATION]);for(const[p,h]of Object.entries(a.evidenceSha256))assert.equal(sha(g.blob(J,p)),h)
   const receipt=g.blob(J,AUTH).toString();for(const term of [TASK,PRODUCT,PRODUCTION,S,R,a.control,a.manifestSha256,'EXACT_CASHIER_NORMAL_RELEASE_APPROVED','NO_DATABASE_MUTATION','FIELD PENDING'])assert(receipt.includes(term))
   for(const p of [CONTROL_REVIEW,VALIDATION]){const v=JSON.parse(g.blob(J,p));assert.equal(v.verdict,'PASS');assert.equal(v.productCandidateSha,PRODUCT);assert.equal(v.releaseSha,R);assert.equal(v.sourceMainSha,S);assert.equal(v.fieldVerified,false);if(p===CONTROL_REVIEW){assert.equal(v.readOnly,true);assert.equal(v.freshContext,true)}}
   mode='RELEASE_REGISTERED_MAIN'
  }
  if(Q){assert(J&&R);assert.deepEqual(g.parents(Q),[J,R]);assert.equal(g.tree(Q),g.tree(J));assert.equal(g.paths(J,Q).length,0);mode='RECONCILED_MAIN'}
  if(T){assert(Q);assert.deepEqual(g.parents(T),[Q]);same(g.paths(Q,T),[RELEASE_RECORD]);const before=JSON.parse(g.blob(Q,RELEASE_RECORD)),after=JSON.parse(g.blob(T,RELEASE_RECORD));for(const k of new Set([...Object.keys(before),...Object.keys(after)]))if(!['productionSha','deploymentId','postDeployment','status'].includes(k))assert.deepEqual(after[k],before[k]);assert.equal(after.productionSha,R);assert.match(after.deploymentId,/^dpl_[A-Za-z0-9]+$/);assert.equal(after.status,'DEPLOYED_READY_FIELD_PENDING');assert.deepEqual(after.postDeployment,{readyState:'READY',deployedSha:R,lineage:'STRICT_PASS',smoke:'PASS_READ_ONLY',fieldVerified:false});mode='DEPLOYED_MAIN_FIELD_PENDING'}
  if(head===trusted)assert(['','main'].includes(branch));else{assert(R&&head===R);assert(['','release'].includes(branch));mode='NORMAL_RELEASE_CANDIDATE'}
  verifyCheckout(g,root,head)
  return{taskId:TASK,mainline:true,mode,trustedMainSha:trusted,registrationSha:S,productCandidateSha:PRODUCT,releaseCandidateSha:R,corePaths:g.paths(trusted,head),cashierHash:sha(g.blob(PRODUCT,'app/cashier/page.tsx')),recordsHash:sha(g.blob(PRODUCT,'app/records/page.tsx')),releaseAuthority:false,fieldVerified:false}
 }catch{return null}
}
module.exports={readCashierReleaseSuccessor,BASE,BASE_TREE,PRODUCT,PRODUCT_TREE,PRODUCTION,TASK,OLD,SELF,TEST,RECORD,SOURCE,REVIEW,REVIEW_TEXT,PATHS,RELEASE_RECORD,AUTH,CONTROL_REVIEW,VALIDATION,RELEASE_PATHS,DISPATCH}
