import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium, devices } from '@playwright/test'
import pg from 'pg'
const base = 'http://127.0.0.1:3109'
if (process.env.CLOUD_DEFER_LOCAL_TEST !== '1' || process.env.DATABASE_URL !== 'postgresql://jason@127.0.0.1:55479/cross_device_defer_test') throw new Error('DISPOSABLE_LOOPBACK_REQUIRED')
const fixture = JSON.parse(fs.readFileSync('/private/tmp/es-cross-device-browser-fixture.json', 'utf8'))
const browser = await chromium.launch({headless:true})
const results=[]
const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect()
try {
 const phone=await browser.newContext({...devices['iPhone 13']})
 await phone.addCookies([{name:'auth-session',value:fixture.cookie,url:base}])
 const page=await phone.newPage();page.setDefaultTimeout(12000);page.on('dialog',d=>d.accept())
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('response',async r=>{if(r.url().includes('/api/cloud-deferred-sales')){const b=await r.json().catch(()=>({}));console.log('cloud API',r.request().method(),r.status(),b.error??b.state??b.status??'list')}})
 await page.goto(base+'/sale');console.log('phone opened');await page.getByRole('button',{name:'手动输入商品码 / 条码 ▼',exact:true}).click()
 await page.getByPlaceholder('商品条码 / 名称').fill('08992696529823')
 await page.getByPlaceholder('商品条码 / 名称').press('Enter')
 const draftMirror=page.waitForResponse(r=>r.url().endsWith('/api/pos/session/update')&&r.request().method()==='POST');await page.getByRole('button',{name:'+ 加入本单',exact:true}).click();assert.equal((await draftMirror).status(),200)
 const createdResponse=page.waitForResponse(r=>r.url().endsWith('/api/sales')&&r.request().method()==='POST');await page.getByRole('button',{name:'先挂单',exact:true}).click();const cr=await createdResponse;assert.equal(cr.status(),201);const first=(await cr.json()).orderNo;console.log('phone DEFER created')
 await page.getByRole('button',{name:'立即结账',exact:true}).click();console.log('immediate panel opened')
 const immediate=page.locator('section').filter({hasText:first}).last()
 const completedMirror=page.waitForResponse(r=>r.url().endsWith('/api/pos/session/complete')&&r.request().method()==='POST');await immediate.getByRole('button',{name:'现金收款',exact:true}).click();assert.equal((await completedMirror).status(),200);await page.screenshot({path:'/private/tmp/es-cross-device-phone-debug.png',fullPage:true});console.log('phone action text',await immediate.innerText())
 await page.getByText('前台小票已入队，请核对实体出纸',{exact:true}).waitFor()
 assert.equal(await page.getByText('已挂单',{exact:true}).count(),0);await page.screenshot({path:'/private/tmp/es-cross-device-phone.png',fullPage:true})
 const mirror=await db.query('SELECT status,"orderNo","paymentMethod" FROM "PosSession" WHERE "storeId"=$1',[fixture.storeId])
 assert.equal(mirror.rows[0].status,'COMPLETED');assert.equal(mirror.rows[0].orderNo,first);assert.equal(mirror.rows[0].paymentMethod,'CASH')
 results.push('phone UI creates AUX DEFER; immediate checkout reaches shared payment; original FRONT queued; customer-display mirror completed')
 const repeated=await phone.request.post(base+'/api/orders/'+encodeURIComponent(first)+'/checkout',{data:{paymentMethod:'CASH',displayedCurrency:'USD'}})
 assert.equal(repeated.status(),409);assert.equal((await repeated.json()).error,'ALREADY_CHECKED_OUT')
 const next=await phone.request.post(base+'/api/sales',{data:{saleType:'SALE',paymentMethod:'DEFER',displayedCurrency:'USD',items:[{barcode:'08992696529823',quantity:1}]}})
 assert.equal(next.status(),201);const second=(await next.json()).orderNo
 const desktop=await browser.newContext({viewport:{width:1440,height:1000}})
 await desktop.addCookies([{name:'auth-session',value:fixture.cookie,url:base}])
 await desktop.addInitScript(code=>sessionStorage.setItem('cashier:desktopOperatorSelection:'+code,'ACCOUNT'),fixture.storeCode)
 const pc=await desktop.newPage();pc.setDefaultTimeout(12000);pc.on('dialog',d=>d.accept());pc.on('pageerror',e=>errors.push(e.message))
 await pc.goto(base+'/desktop/pos?mode=pos&storeCode='+encodeURIComponent(fixture.storeCode));console.log('desktop opened')
 const short='#'+second.split('-').at(-1)
 const label=pc.getByText(short,{exact:true}).first();await label.waitFor({timeout:15000})
 await label.locator('..').locator('..').getByRole('button').click()
 const panel=pc.locator('section').filter({hasText:second}).last()
 await panel.getByRole('button',{name:'现金收款',exact:true}).click()
 await pc.getByText('前台小票已入队，请核对实体出纸',{exact:true}).waitFor()
 assert.equal(await pc.getByText('待收款',{exact:true}).count(),0);await pc.screenshot({path:'/private/tmp/es-cross-device-desktop.png',fullPage:true})
 results.push('desktop original hold detail uses same settlement and FRONT; no cart restoration')
 for(const orderNo of [first,second]){
  const rows=await db.query('SELECT s.status,s.quantity,s."sellingQuantity",p.status AS payment,p.amount FROM "SaleRecord" s JOIN "PaymentIntent" p ON p."orderNo"=s."orderNo" WHERE s."orderNo"=$1',[orderNo])
  assert.equal(rows.rows.length,1);assert.equal(rows.rows[0].status,'COMPLETED');assert.equal(rows.rows[0].payment,'PAID');assert.equal(Number(rows.rows[0].quantity),30);assert.equal(Number(rows.rows[0].sellingQuantity),1);assert.equal(Number(rows.rows[0].amount),15)
  const jobs=await db.query('SELECT count(*)::int AS n FROM "EshopTrayPrintJob" WHERE "storeId"=$1 AND payload::text LIKE $2',[fixture.storeId,'%'+orderNo+'%']);assert.equal(jobs.rows[0].n,1)
 }
 const forged=await browser.newContext();const denial=await forged.request.get(base+'/api/cloud-deferred-sales?storeCode='+fixture.storeCode,{headers:{'x-tenant-id':fixture.tenantId,'x-user-id':fixture.userId,'x-store-id':fixture.storeId,'x-role':'OWNER'}})
 assert.equal(denial.status(),401);results.push('production-mode dev-header forgery denied')

 const evil=await phone.request.post(base+'/api/cloud-deferred-sales',{headers:{origin:'https://untrusted.example'},data:{action:'checkout',orderNo:first,paymentMethod:'CASH'}})
 assert.equal(evil.status(),403);results.push('cross-origin mutation denied')
 const thirdResponse=await phone.request.post(base+'/api/sales',{data:{saleType:'SALE',paymentMethod:'DEFER',displayedCurrency:'USD',items:[{barcode:'08992696529823',quantity:1}]}})
 assert.equal(thirdResponse.status(),201);const third=(await thirdResponse.json()).orderNo
 await page.goto(base+'/sale');await page.getByRole('button',{name:'待收款挂单',exact:true}).click()
 await page.locator('section input').fill(third);await page.getByRole('button',{name:'核对原单状态',exact:true}).click()
 await page.route('**/api/cloud-deferred-sales?*',async route=>{if(route.request().method()==='POST')await route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({error:'OUTCOME_UNKNOWN',reconcileRequired:true})});else await route.continue()})
 await page.getByRole('button',{name:'现金收款',exact:true}).click()
 await page.getByText('结果尚未确认，请先核对原订单，勿重复收款或提交',{exact:true}).waitFor()
 await page.getByRole('button',{name:'核对原单状态',exact:true}).click()
 assert.equal(await page.getByRole('button',{name:'现金收款',exact:true}).isDisabled(),true)
 await page.unroute('**/api/cloud-deferred-sales?*');await page.reload()
 await page.getByRole('button',{name:'待收款挂单',exact:true}).click();await page.locator('section input').fill(third)
 await page.getByRole('button',{name:'核对原单状态',exact:true}).click();await page.getByText('结果尚未确认，请先核对原订单，勿重复收款或提交',{exact:true}).waitFor()
 assert.equal(await page.getByRole('button',{name:'现金收款',exact:true}).isDisabled(),true)
 const unknown=await db.query('SELECT count(*)::int AS n FROM "PaymentIntent" WHERE "orderNo"=$1',[third]);assert.equal(unknown.rows[0].n,0)
 results.push('UNKNOWN nonterminal reconciliation and same-session remount preserve write lock')

 // Exercise the actual Records -> OrderDetail -> legacy CheckoutSheet entry.
 const detailCreated=await phone.request.post(base+'/api/sales',{data:{saleType:'SALE',paymentMethod:'DEFER',displayedCurrency:'USD',items:[{barcode:'08992696529823',quantity:1}]}})
 assert.equal(detailCreated.status(),201);const fourth=(await detailCreated.json()).orderNo
 await page.goto(base+'/records');await page.getByText(fourth,{exact:true}).click()
 const proofPattern='**/api/cloud-deferred-sales?*orderNo='+encodeURIComponent(fourth)+'*'
 await page.route(proofPattern,async route=>{
  const original=await route.fetch();const body=await original.json()
  await route.fulfill({response:original,json:{...body,currencyCode:null,currencyReview:true}})
 })
 await page.getByText('订单详情',{exact:true}).locator('..').locator('..').getByRole('button',{name:'结账',exact:true}).click()
 await page.getByRole('alert').filter({hasText:'原单币种证据缺失'}).waitFor()
 assert.equal(await page.getByText('选择收款方式',{exact:true}).locator('..').getByRole('button',{name:/现金收款/}).isDisabled(),true)
 assert.equal((await db.query('SELECT count(*)::int AS n FROM "PaymentIntent" WHERE "orderNo"=$1',[fourth])).rows[0].n,0)
 await page.unroute(proofPattern);await page.goto(base+'/records');await page.getByText(fourth,{exact:true}).click()
 const originalProof=page.waitForResponse(r=>r.request().method()==='GET'&&r.url().includes('/api/cloud-deferred-sales?orderNo='+encodeURIComponent(fourth)))
 await page.getByText('订单详情',{exact:true}).locator('..').locator('..').getByRole('button',{name:'结账',exact:true}).click();const proof=await originalProof
 assert.equal((await proof.json()).currencyCode,'USD')
 const detailCheckout=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/orders/'+encodeURIComponent(fourth)+'/checkout'))
 await page.getByText('选择收款方式',{exact:true}).locator('..').getByRole('button',{name:/现金收款/}).click();const detailPaid=await detailCheckout
 assert.deepEqual(detailPaid.request().postDataJSON(),{paymentMethod:'CASH',displayedCurrency:'USD'});assert.equal(detailPaid.status(),201)
 const detailState=await db.query('SELECT s.status,p.status AS payment FROM "SaleRecord" s JOIN "PaymentIntent" p ON p."orderNo"=s."orderNo" WHERE s."orderNo"=$1',[fourth])
 assert.deepEqual(detailState.rows,[{status:'COMPLETED',payment:'PAID'}])
 const detailJobs=await db.query('SELECT count(*)::int AS n FROM "EshopTrayPrintJob" WHERE "storeId"=$1 AND payload::text LIKE $2',[fixture.storeId,'%'+fourth+'%']);assert.equal(detailJobs.rows[0].n,1)
 results.push('actual Records/detail legacy checkout resolves original currency via GET, refuses missing proof without PI, and settles original order with one FRONT')
 // The legacy detail sums JS numbers; preserve valid 0.10 + 0.20 originals.
 for(const [suffix,price] of [['10',0.1],['20',0.2]]) await db.query('INSERT INTO "Product" (id,"tenantId",barcode,name,"sellPrice","updatedAt") VALUES ($1,$2,$3,$4,$5,now())',[fixture.tenantId+'-cent-'+suffix,fixture.tenantId,'LOCAL-CENT-'+suffix,'Local cent '+suffix,price])
 const decimalCreated=await phone.request.post(base+'/api/sales',{data:{saleType:'SALE',paymentMethod:'DEFER',displayedCurrency:'USD',items:[{barcode:'LOCAL-CENT-10',quantity:1},{barcode:'LOCAL-CENT-20',quantity:1}]}})
 assert.equal(decimalCreated.status(),201);const fifth=(await decimalCreated.json()).orderNo
 const legacyDecimal=await phone.request.get(base+'/api/orders/'+encodeURIComponent(fifth));assert.equal((await legacyDecimal.json()).totalAmount,0.1+0.2)
 await page.goto(base+'/records');await page.getByText(fifth,{exact:true}).click()
 await page.getByText('订单详情',{exact:true}).locator('..').locator('..').getByRole('button',{name:'结账',exact:true}).click()
 const decimalCheckout=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/api/orders/'+encodeURIComponent(fifth)+'/checkout'))
 await page.getByText('选择收款方式',{exact:true}).locator('..').getByRole('button',{name:/现金收款/}).click();assert.equal((await decimalCheckout).status(),201)
 const decimalState=await db.query('SELECT s.status,p.status AS payment,p.amount FROM "SaleRecord" s JOIN "PaymentIntent" p ON p."orderNo"=s."orderNo" WHERE s."orderNo"=$1',[fifth]);assert.equal(decimalState.rows.length,2);assert.ok(decimalState.rows.every(r=>r.status==='COMPLETED'&&r.payment==='PAID'&&Number(r.amount)===0.3))
 assert.equal((await db.query('SELECT count(*)::int AS n FROM "PaymentIntent" WHERE "orderNo"=$1',[fifth])).rows[0].n,1)
 assert.equal((await db.query('SELECT count(*)::int AS n FROM "EshopTrayPrintJob" WHERE "storeId"=$1 AND payload::text LIKE $2',[fixture.storeId,'%'+fifth+'%'])).rows[0].n,1)
 results.push('actual legacy detail 0.10+0.20 floating-point sum retains trusted USD0.30, one original payment and FRONT')
 assert.deepEqual(errors,[])
 fs.writeFileSync('/private/tmp/es-cross-device-browser-result.json',JSON.stringify({status:'PASS',results,physicalPrint:'NOT_PERFORMED',production:'NOT_ACCESSED'},null,2))
 console.log(JSON.stringify({status:'PASS',results}))
} finally {await browser.close();await db.end()}
