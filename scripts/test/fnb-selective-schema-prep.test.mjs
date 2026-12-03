import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {execFileSync,spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,appendFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import test from 'node:test'
const root=process.cwd(), script=path.join(root,'scripts/check-selective-release.sh')
const task='ES-FNB-ORDER-PRINT-ENHANCEMENT-01'
const schema='prisma/schema.prisma', migration='prisma/migrations/20261202150000_es_fnb_order_print_enhancement_01/migration.sql'
const productPaths=[
 'app/api/dine-in/sessions/[id]/batches/[batchId]/renotify/route.ts', 'app/api/dine-in/sessions/[id]/kitchen/menu/route.ts',
 'app/api/dine-in/sessions/[id]/kitchen/report/route.ts','app/api/me/route.ts','app/api/store/settings/route.ts','app/components/WorkModeProvider.tsx',
 'app/desktop/dine-in/components/DiningMealBill.tsx','app/desktop/dine-in/components/DiningProductPicker.tsx','app/desktop/dine-in/page.tsx',
 'app/management/DiningKitchenSettings.tsx','app/management/PrintSettingsPanel.tsx','lib/dine-in/commands.ts','lib/dine-in/i18n.ts',
 'lib/dine-in/menu-print-draft.ts','lib/dine-in/ticket-bundle.ts','lib/dine-in/ticket-renderer.ts','lib/i18n/en.ts','lib/i18n/km.ts','lib/i18n/zh.ts',
 'lib/tablet/queries.ts',migration,schema,
]
const sha=b=>createHash('sha256').update(b).digest('hex')
const declaration={
  [schema]:{status:'M',old:'a018e6aa43f517e02467423475812bf37e315da5faa322b5aa544683cb1da14b',next:'ab67ea654a22661f042c3b0af6d7975f6600c590e6284e27861f7eab8314e01e'},
  [migration]:{status:'A',old:'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',next:'45ee779129aca7bf3a641609837bd69c03c9522ace1c7b35bc7e352ea98acda7'},
}
const git=(r,...args)=>execFileSync('git',['-C',r,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()
const blob=(ref,p)=>execFileSync('git',['-C',root,'show',`${ref}:${p}`])
function write(r,p,b){const target=path.join(r,p);mkdirSync(path.dirname(target),{recursive:true});writeFileSync(target,b)}
function fixture(change='none'){
 const r=mkdtempSync(path.join(tmpdir(),'fnb-release-prep-'))
 git(r,'init','-q','-b','main');git(r,'config','user.name','Synthetic');git(r,'config','user.email','fixture@example.invalid')
 appendFileSync(path.join(r,'.git/info/exclude'),'external-record.json\n')
 write(r,schema,blob('6e34b076705450f30317ef029c4fd5412c7782ee',schema));git(r,'add','--all');git(r,'commit','-qm','base');const base=git(r,'rev-parse','HEAD')
 let next=blob('fc7ee844b7acc7046629a38148785360bc24ae3e',schema);if(change==='schema')next=Buffer.concat([next,Buffer.from('\n// altered\n')]);if(change!=='no-schema')write(r,schema,next)
 if(change!=='missing'&&change!=='no-schema'){let sql=blob('fc7ee844b7acc7046629a38148785360bc24ae3e',migration);if(change==='migration')sql=Buffer.concat([sql,Buffer.from('\n-- altered\n')]);write(r,migration,sql)}
 if(change==='extra')write(r,'prisma/migrations/20990101000000_unapproved/migration.sql','SELECT 1;\n')
 for(const p of productPaths.filter(p=>p!==schema&&p!==migration))write(r,p,`synthetic ${p}\n`)
 if(change==='v727')write(r,'lib/v3-legacy-seven/clean-start.ts','unapproved\n')
 git(r,'add','--all');git(r,'commit','-qm','source');const source=git(r,'rev-parse','HEAD')
 git(r,'checkout','-qb','release',base);git(r,'cherry-pick','-x',source);const release=git(r,'rev-parse','HEAD')
 git(r,'checkout','-q','main')
 const productFiles=Object.fromEntries(productPaths.map(p=>[p,p===migration&&(change==='missing'||change==='no-schema')?declaration[migration].next:sha(readFileSync(path.join(r,p)))]))
 const rec={releaseId:task,taskIds:[task],baseProductionSha:base,sourceMainSha:source,includedSourceCommits:[source],founderAuthorization:{authorizationId:'synthetic-only',approvedBy:'Founder',status:'APPROVED',approvedAt:'2026-12-03T00:00:00Z',includedSourceCommits:[source],fnbSchemaAuthorization:{taskId:task,status:'APPROVED',paths:structuredClone(declaration),productFiles}},releaseSha:release,deploymentId:'PENDING',productionSha:'PENDING'}
 const raw=JSON.stringify(rec,null,2)+'\n';write(r,`docs/releases/${task}.json`,raw);git(r,'add','--all');git(r,'commit','-qm','synthetic registration');git(r,'update-ref','refs/remotes/origin/main',git(r,'rev-parse','HEAD'))
 const record=path.join(r,'external-record.json');writeFileSync(record,raw)
 return {r,base,source,release,record,rec}
}
function check(f,ref='origin/main'){
 const x=spawnSync(script,['--record',f.record,'--production',f.base,'--trusted-ref',ref,'--release-ref',f.release],{cwd:f.r,encoding:'utf8'})
 return {status:x.status,output:(x.stdout||'')+(x.stderr||'')}
}
for(const [change,expected] of [['none','PASS'],['schema','SCHEMA_OR_MIGRATION'],['migration','SCHEMA_OR_MIGRATION'],['extra','SCHEMA_OR_MIGRATION'],['missing','AUTHORIZATION_SCOPE_MISMATCH'],['no-schema','AUTHORIZATION_SCOPE_MISMATCH'],['v727','AUTHORIZATION_SCOPE_MISMATCH']]){
 test(`exact task-only FNB schema policy: ${change}`,()=>{const f=fixture(change);try{const x=check(f);if(expected==='PASS'){assert.equal(x.status,0,x.output);assert.match(x.output,/AUTHORIZED_SELECTIVE_RELEASE: PASS/)}else{assert.notEqual(x.status,0);assert.match(x.output,new RegExp(expected))}}finally{rmSync(f.r,{recursive:true,force:true})}})
}
test('untrusted altered local record and arbitrary ref cannot grant schema permission',()=>{const f=fixture();try{assert.notEqual(check(f,'main').status,0);f.rec.founderAuthorization.authorizationId='changed';writeFileSync(f.record,JSON.stringify(f.rec,null,2)+'\n');const x=check(f);assert.notEqual(x.status,0);assert.match(x.output,/AUTHORIZATION_SCOPE_MISMATCH/)}finally{rmSync(f.r,{recursive:true,force:true})}})
test('default fingerprint never accepts the FNB migration',async()=>{const f=fixture();try{const {fingerprintCommit}=await import('../lib/release-provenance.mjs');assert.throws(()=>fingerprintCommit(f.r,f.source),e=>e.code==='SCHEMA_OR_MIGRATION')}finally{rmSync(f.r,{recursive:true,force:true})}})
function replaceTrustedRecord(f,edit){
 edit(f.rec);const raw=JSON.stringify(f.rec,null,2)+'\n'
 write(f.r,`docs/releases/${task}.json`,raw);git(f.r,'add','--all');git(f.r,'commit','--amend','--no-edit','-q');git(f.r,'update-ref','refs/remotes/origin/main',git(f.r,'rev-parse','HEAD'));writeFileSync(f.record,raw)
}
for(const [name,edit] of [
 ['other task',r=>{r.taskIds=['OTHER-TASK']}],
 ['mixed task set',r=>{r.taskIds=[task,'OTHER-TASK']}],
 ['multiple source commits',r=>{r.includedSourceCommits.push('f'.repeat(40));r.founderAuthorization.includedSourceCommits.push('f'.repeat(40))}],
 ['unapproved authorization',r=>{r.founderAuthorization.status='PENDING'}],
 ['missing task-specific authorization',r=>{delete r.founderAuthorization.fnbSchemaAuthorization}],
 ['wildcard migration path',r=>{r.founderAuthorization.fnbSchemaAuthorization.paths['prisma/migrations/*']=r.founderAuthorization.fnbSchemaAuthorization.paths[migration];delete r.founderAuthorization.fnbSchemaAuthorization.paths[migration]}],
 ['changed schema afterimage',r=>{r.founderAuthorization.fnbSchemaAuthorization.paths[schema].next='0'.repeat(64)}],
 ['changed product afterimage',r=>{r.founderAuthorization.fnbSchemaAuthorization.productFiles['app/api/me/route.ts']='0'.repeat(64)}],
]) test(`trusted record cannot expand FNB schema scope: ${name}`,()=>{const f=fixture();try{replaceTrustedRecord(f,edit);const x=check(f);assert.notEqual(x.status,0,x.output)}finally{rmSync(f.r,{recursive:true,force:true})}})
test('development CONTENT_SUBSET retains schema rejection even with FNB record',()=>{const f=fixture();try{const x=spawnSync(path.join(root,'scripts/check-release-lineage.sh'),[f.release],{cwd:f.r,encoding:'utf8'});const output=(x.stdout||'')+(x.stderr||'');assert.notEqual(x.status,0,output);assert.match(output,/SCHEMA_OR_MIGRATION/)}finally{rmSync(f.r,{recursive:true,force:true})}})
