'use strict'
const { test }=require('node:test'), assert=require('node:assert/strict')
const { readFileSync }=require('node:fs'), { resolve }=require('node:path'), { execFileSync }=require('node:child_process')
const m=require('./es-cross-device-pending-sale-01-main.cjs'), root=resolve(__dirname,'../..')
const fixture=()=>({schemaVersion:1,taskId:m.TASK,status:'SOURCE_ACCEPTED_RELEASE_APPROVED_FIELD_PENDING',
 productCandidate:m.PRODUCT,productTree:m.PRODUCT_TREE,baseMain:m.BASE_MAIN,production:m.PRODUCTION,
 governancePathsSha256:Object.fromEntries(m.GOVERNANCE.filter(p=>p!==m.RECORD).map(p=>[p,'a'.repeat(64)])),
 authorization:{approvedBy:'Founder',status:'RELEASE_APPROVED',acceptedProduct:m.PRODUCT,receiptPath:m.RECEIPT,
 timestampMeaning:'AGENT_RECEIPT_RECORDING_NOT_FOUNDER_SIGNATURE_TIME',recordedAt:'2026-11-29T00:00:00Z'},
 review:{result:'PASS',readOnly:true,freshContext:true,path:m.REVIEW,reviewer:'NON_AUTHORITATIVE_UNIT_FIXTURE'},migrationCount:0,businessRuntimeChange:false,fieldVerified:false})
test('accepted-main record cannot become another product, runtime grant, migration or FIELD claim',()=>{
 assert.equal(m.validRecord(fixture()),true)
 const changes=[r=>r.productCandidate='0'.repeat(40),r=>r.productTree='0'.repeat(40),r=>r.production='0'.repeat(40),
 r=>r.baseMain='0'.repeat(40),r=>r.status='FINAL_FROZEN',r=>r.businessRuntimeChange=true,r=>r.migrationCount=1,
 r=>r.fieldVerified=true,r=>r.authorization.approvedBy='Agent',r=>r.authorization.status='PENDING',
 r=>r.authorization.recordedAt='2099-01-01T00:00:00Z',r=>r.authorization.receiptPath='docs/other.md',
 r=>r.review.result='PENDING',r=>r.review.readOnly=false,r=>r.review.freshContext=false,
 r=>r.governancePathsSha256['app/home/page.tsx']='a'.repeat(64),r=>delete r.governancePathsSha256[m.SELF],
 r=>r.governancePathsSha256[m.SELF]='*',r=>r.extraPermission=true]
 for(const change of changes){const r=fixture();change(r);assert.equal(m.validRecord(r),false)}
})
test('Scope closure retains original exact authorization and requires actual feature admission/time',()=>{
 const before={status:'ACTIVE',approvedBy:'Founder',authorizedPaths:['exact'],authorizedPathSha256:{exact:'a'.repeat(64)}}
 assert.deepEqual(m.validScope(before,structuredClone(before),'admission',0),{closed:false})
 const closed={...before,status:'CLOSED',closedAt:'2026-11-29T00:00:01Z',featureMergeCommitSha:'admission'}
 assert.deepEqual(m.validScope(before,closed,'admission',Date.parse('2026-11-29T00:00:00Z')),{closed:true})
 for(const change of [x=>x.featureMergeCommitSha='fake',x=>x.closedAt='bad',x=>x.closedAt='2099-01-01T00:00:00Z',
 x=>x.authorizedPaths.push('other'),x=>x.approvedBy='Agent',x=>x.authorizedPathSha256.exact='b'.repeat(64)]){
 const x=structuredClone(closed);change(x);assert.equal(m.validScope(before,x,'admission',Date.parse('2026-11-29T00:00:00Z')),null)}
 assert.equal(m.validScope(before,closed,'admission',Date.parse('2026-11-29T00:00:02Z')),null)
})
test('later registration requires exact first parent, proposal parent, tree and finite path list',()=>{
 const p={tip:'merge',base:'base',allowed:['a','b'],parents:r=>r==='merge'?['base','proposal']:['base'],
 paths:()=>['a','b'],tree:()=> 'same'}
 assert.deepEqual(m.validRegistrationEnvelope(p),['merge','proposal'])
 assert.deepEqual(m.validRegistrationEnvelope({...p,parents:()=>['base']}),['merge'])
 assert.equal(m.validRegistrationEnvelope({...p,parents:()=>['wrong']}),null)
 assert.equal(m.validRegistrationEnvelope({...p,paths:()=>['a','b','app/extra.ts']}),null)
 assert.equal(m.validRegistrationEnvelope({...p,tree:r=>r}),null)
 assert.equal(m.validRegistrationEnvelope({...p,parents:r=>r==='merge'?['base','proposal']:['wrong']}),null)
})
test('all dining assertions and eleven added safety tests are preserved through exactly five erased casts',()=>{
 const before=execFileSync('git',['show',m.PRODUCT+':tests/dine-in-m1-contract.test.ts'],{cwd:root,encoding:'utf8'})
 const after=readFileSync(resolve(root,'tests/dine-in-m1-contract.test.ts'),'utf8')
 assert.equal(after.split('as unknown as').length-before.split('as unknown as').length,5)
 assert.equal(after.replaceAll('as unknown as','as'),before.replaceAll('as unknown as','as'))
})
test('no trusted registration or foreign Git identity cannot activate local draft',()=>{
 const env=process.env.GIT_INDEX_FILE;process.env.GIT_INDEX_FILE='/private/tmp/unauthorized-index'
 try{assert.equal(m.readAcceptedMainSuccessor(root),null)}finally{if(env===undefined)delete process.env.GIT_INDEX_FILE;else process.env.GIT_INDEX_FILE=env}
 const found=execFileSync('git',['ls-tree','origin/main','--',m.RECORD],{cwd:root,encoding:'utf8'}).trim()
 if(!found)assert.equal(m.readAcceptedMainSuccessor(root),null)
})

test('post-release STRICT reconciliation is only the exact registered release and identical main tree',()=>{
 const proof={tip:'reconciled',base:'registered-main',release:'registered-release',parents:()=>['registered-main','registered-release'],tree:()=> 'same'}
 assert.equal(m.validReleaseReconciliation(proof),true)
 assert.equal(m.validReleaseReconciliation({...proof,parents:()=>['registered-release','registered-main']}),false)
 assert.equal(m.validReleaseReconciliation({...proof,parents:()=>['registered-main','other']}),false)
 assert.equal(m.validReleaseReconciliation({...proof,parents:()=>['registered-main','registered-release','extra']}),false)
 assert.equal(m.validReleaseReconciliation({...proof,tree:x=>x}),false)
})
