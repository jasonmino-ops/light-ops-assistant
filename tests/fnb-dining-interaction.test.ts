import assert from 'node:assert/strict'
import test from 'node:test'
import { build } from 'esbuild'
import { chromium } from 'playwright'

// Real Chromium interaction with the actual billing component. Callbacks are
// observed locally; this does not claim a Desktop or physical-printer test.
test('cross-batch void recovery and total-segment actions remain clickable', async () => {
  const entry = `
    import React from 'react'; import { createRoot } from 'react-dom/client';
    import Bill from './app/desktop/dine-in/components/DiningMealBill'; import { diningText } from './lib/dine-in/i18n';
    window.React=React; const root=createRoot(document.getElementById('root')); window.calls=[];
    const baseNotice={required:true,status:'PENDING_SUBMIT',claimedAt:null,reportedOutcome:null,planIncomplete:false,planOmitted:null,canClaim:true,canRenotify:false,duplicateRisk:false};
    const line=(id,name,status='PENDING_PAYMENT')=>({saleRecordId:id,name,spec:null,preparationNote:'加辣',quantity:1,unitPrice:'1',lineAmount:'1',status,kitchen:true});
    const batch=(id,seq,lines)=>({id,seq,kind:'ORDER',createdAt:'2026-01-01T00:00:00Z',operatorName:null,reason:null,refSeq:null,lines,notice:{...baseNotice,canClaim:false}});
    const a=batch('a',1,[line('sa','Rice')]), b=batch('b',2,[line('sb','Noodle')]);
    const v={...batch('v',3,[line('sa','Rice','CANCELLED'),line('sb','Noodle','CANCELLED')]),kind:'VOID',reason:'cancelled together',notice:baseNotice};
    const r={...batch('r',4,[]),kind:'RENOTIFY',refSeq:3,reason:'recover void',notice:baseNotice};
    const v2={...v,id:'v2',seq:5,reason:'manual void reprint',notice:{...baseNotice,status:'UNKNOWN',canClaim:false,canRenotify:true,duplicateRisk:true}};
    const meal=(state,batches)=>({mealId:'meal',state,version:1,table:{id:'t',name:'A',areaKind:'HALL'},guestCount:2,note:null,billNo:'bill',openedAt:'2026-01-01T00:00:00Z',endedAt:null,unpaidAmount:'2',unpaidLineCount:2,payment:null,externalPaymentStatus:null,pendingNoticeSeqs:[],noSendEvidence:{orderSeqs:[],voidSeqs:[3]},batches});
    const noop=()=>{}; window.showFixture=(mode)=>{const active=mode==='open'||mode==='progress'||mode==='sentPlan'||mode==='long'; const x=active?{...a,lines:[mode==='long'?{...a.lines[0],spec:'X'.repeat(1000)}:a.lines[0],{...line('drink','Drink'),kitchen:false}],noticeLineIds:['sa'],notice:{...a.notice,status:mode==='sentPlan'?'SENT':mode==='progress'?'UNKNOWN':a.notice.status,planIncomplete:true,planOmitted:{missingCopies:2,missingLineIds:['sa'],ifSent:{missingCopies:1,missingLineIds:['sa']}}}}:a;
      const done={...r,id:'done',seq:6,refSeq:1,reason:'总单分段补打 2/2 份，第 1/1 段',reprintLineIds:['sa'],notice:{...baseNotice,status:'UNKNOWN',canClaim:false}};
      const oversizedVoid={...v,noticeLineIds:['sa','sb'],notice:{...v.notice,planIncomplete:true,planOmitted:{missingCopies:1,missingLineIds:[]}}};
      root.render(React.createElement(Bill,{t:diningText('zh'),lang:'zh',meal:meal(active?'OPEN':'CLOSED',[x,b,mode==='voidparts'?oversizedVoid:v,r,v2,...(mode==='progress'||mode==='sentPlan'?[done]:[])]),currencyCode:'USD',isOwner:true,online:true,canAdd:true,submittingNotices:new Set(),receiptMessage:null,receiptBusy:false,onBack:noop,onAdd:noop,onPrintMenu:noop,onVoidLine:noop,onCheckout:noop,onClear:noop,onVoidMeal:noop,onPrintReceipt:noop,onSubmitNotice:x=>window.calls.push(['submit',x.id]),onRenotify:x=>window.calls.push(['renotify',x.id]),onReprintSegment:(x,y,z)=>window.calls.push(['segment',x.id,y.saleRecordId,z])}));}; window.showFixture('closed');`
  const output = await build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, platform: 'browser', format: 'iife', alias: { '@': process.cwd() }, define: { 'process.env.NODE_ENV': '"production"' } })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setContent('<div id="root"></div>')
    await page.addScriptTag({ content: output.outputFiles[0].text })
    await page.locator('article').first().waitFor({ timeout: 5000 }).catch(async () => { throw new Error(`render failed: ${errors.join('; ')} ${await page.locator('body').innerText()}`) })
    assert.equal(await page.locator('article').count(), 2)
    await page.getByRole('button', { name: '提交厨房通知' }).first().click()
    await page.getByRole('button', { name: '补发厨房通知' }).first().click()
    await page.getByRole('button', { name: '提交厨房通知' }).nth(1).click()
    assert.deepEqual(await page.evaluate(() => (window as any).calls), [['submit', 'v'], ['renotify', 'v2'], ['submit', 'r']])
    await page.evaluate(() => (window as any).showFixture('open'))
    await page.getByRole('button', { name: '总单第 2 份分段补打' }).click()
    const calls = await page.evaluate(() => (window as any).calls)
    assert.deepEqual(calls.at(-1), ['segment', 'a', 'sa', '总单分段补打 2/2 份，第 1/1 段'])
    assert.equal(await page.getByRole('button', { name: '总单第 2 份分段补打' }).count(), 1)
    await page.evaluate(() => (window as any).showFixture('progress'))
    await page.waitForFunction(() => document.body.innerText.includes('#6'))
    assert.equal(await page.getByRole('button', { name: '总单第 2 份分段补打' }).isDisabled(), false)
    assert.match(await page.locator('article').first().innerText(), /#6/)
    await page.getByRole('button', { name: '总单第 2 份分段补打' }).click()
    assert.deepEqual((await page.evaluate(() => (window as any).calls)).at(-1), ['segment', 'a', 'sa', '总单分段补打 2/2 份，第 1/1 段'])
    await page.evaluate(() => (window as any).showFixture('sentPlan'))
    await page.waitForFunction(() => ![...document.querySelectorAll('button')].some((button) => button.textContent === '总单第 1 份分段补打'))
    assert.match(await page.locator('article').first().innerText(), /#6/)
    await page.evaluate(() => (window as any).showFixture('voidparts'))
    await page.waitForFunction(() => document.querySelectorAll('button').length > 0 && [...document.querySelectorAll('button')].filter((button) => button.textContent === '总单第 1 份分段补打').length === 2)
    assert.equal(await page.getByRole('button', { name: '总单第 1 份分段补打' }).count(), 2)
    await page.getByRole('button', { name: '总单第 1 份分段补打' }).nth(1).click()
    assert.deepEqual((await page.evaluate(() => (window as any).calls)).at(-1), ['segment', 'v', 'sb', '总单分段补打 1/1 份，第 2/2 段'])
    await page.evaluate(() => (window as any).showFixture('long'))
    await page.getByText('X'.repeat(1000), { exact: true }).waitFor()
    assert.match(await page.locator('article').first().innerText(), /菜品行编号: sa/)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
  } finally { await browser.close() }
})

test('historical oversized fields produce bounded and identifiable kitchen and menu bitmaps', async () => {
  const entry = `import { renderDiningKitchenNoticeHtml } from './lib/dine-in/ticket-renderer';
    import { renderTicketHtmlToEscPosRaw } from './lib/qzHtmlBitmapRenderer';
    window.renderDiningKitchenNoticeHtml=renderDiningKitchenNoticeHtml; window.renderTicketHtmlToEscPosRaw=renderTicketHtmlToEscPosRaw;`
  const output = await build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'ts' }, bundle: true, write: false, platform: 'browser', format: 'iife' })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.setContent('<!doctype html><html><body></body></html>')
    await page.addScriptTag({ content: output.outputFiles[0].text })
    const result = await page.evaluate(async () => {
      const api = window as any
      const line = { saleRecordId: 'sale-history-123', name: '菜'.repeat(60000), spec: '<&>'.repeat(30000), preparationNote: '辣'.repeat(5000), quantity: 2 }
      const content = { kind: 'RENOTIFY', subject: 'ORDER', seq: 3, refSeq: 1, billNo: 'S1', tableName: 'A', areaKind: 'HALL', guestCount: 2, createdAt: '2026-01-01T00:00:00Z', lines: [line] }
      const before = JSON.stringify(content)
      const results = []
      for (const mode of ['TOTAL', 'MENU']) {
        const html = api.renderDiningKitchenNoticeHtml({ ...content, ticketMode: mode }, 'Store', 'zh')
        const doc = new DOMParser().parseFromString(html, 'text/html')
        const bytes = await api.renderTicketHtmlToEscPosRaw(html)
        results.push({ text: doc.body.textContent, htmlLength: html.length, bytes: bytes.length })
      }
      return { unchanged: before === JSON.stringify(content), results }
    })
    assert.equal(result.unchanged, true)
    for (const ticket of result.results) {
      assert.match(ticket.text ?? '', /内容过长，票据已截短/)
      assert.match(ticket.text ?? '', /sale-history-123/)
      assert.match(ticket.text ?? '', /数量：2/)
      assert.ok(ticket.htmlLength < 10000)
      assert.ok(ticket.bytes > 0 && ticket.bytes <= 3 * 1024 * 1024)
    }
  } finally { await browser.close() }
})

test('real dining page records a non-size renderer failure and never calls the bridge', async () => {
  const entry = `import React from 'react'; import { createRoot } from 'react-dom/client';
    import Page from './app/desktop/dine-in/page'; window.React=React;
    const line={saleRecordId:'s1',name:'Soup',spec:null,preparationNote:'辣',quantity:1,unitPrice:'1',lineAmount:'1',status:'PENDING_PAYMENT',kitchen:true};
    const notice={required:true,status:'PENDING_SUBMIT',claimedAt:null,reportedOutcome:null,planIncomplete:false,planOmitted:null,canClaim:true,canRenotify:false,duplicateRisk:false};
    const batch={id:'b',seq:1,kind:'ORDER',createdAt:'2026-01-01T00:00:00Z',operatorName:null,reason:null,refSeq:null,noticeLineIds:['s1'],lines:[line],notice};
    const meal={mealId:'m',state:'OPEN',version:1,table:{id:'t',name:'A',areaKind:'HALL'},guestCount:2,note:null,billNo:'bill',openedAt:'2026-01-01T00:00:00Z',endedAt:null,unpaidAmount:'1',unpaidLineCount:1,payment:null,externalPaymentStatus:null,pendingNoticeSeqs:[1],noSendEvidence:{orderSeqs:[],voidSeqs:[]},batches:[batch]};
    window.reports=[];window.bridgeCalls=0;window.eshopDesktopRuntime={isDesktop:true};window.eshopV3Printing={submit:async()=>{window.bridgeCalls++;return {status:'CROSSED'}}};
    window.fetch=async (input,opts={})=>{const url=String(input);let data;
      if(url.includes('/api/cashier/store')) data={products:[],categories:[]};
      else if(url.includes('/eligibility')) data={eligible:true,reasons:[],recoveryAvailable:true,hasActiveMeals:true,role:'OWNER',operatorSource:'STORE_CODE',store:{code:'TEST',name:'Store',currencyCode:'USD',printKitchenTicket:true}};
      else if(url.includes('/tables')) data={tables:[{id:'t',name:'A',areaKind:'HALL',isActive:true,sortOrder:0,meal:{mealId:'m',state:'OPEN',guestCount:2,openedAt:meal.openedAt,billNo:'bill',unpaidAmount:'1',batchCount:1,pendingNoticeCount:1}}],recoverable:{items:[],hasMore:false,nextCursor:null}};
      else if(url.includes('/kitchen/claim')) data={claimed:true,meal,notice:{batchId:'b',printOrderNo:'bill.1',printJobId:'job',role:'KITCHEN',expiresAt:'2099-01-01T00:00:00Z',content:{kind:'ORDER',subject:'ORDER',seq:1,refSeq:null,billNo:'bill',tableName:'A',areaKind:'HALL',guestCount:2,createdAt:batch.createdAt,kitchenTicketCopies:2,kitchenSingleItemEnabled:true,lines:[line]}}};
      else if(url.includes('/kitchen/report')){window.reports.push(JSON.parse(opts.body));data={recorded:true,meal};}
      else if(url.includes('/sessions/m')) data={meal}; else throw Error('unexpected '+url);
      return new Response(JSON.stringify(data),{status:200,headers:{'content-type':'application/json'}})};
    createRoot(document.getElementById('root')).render(React.createElement(Page));`
  const output = await build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, outdir: 'harness-output', platform: 'browser', format: 'iife', alias: { '@': process.cwd() }, define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'fixture', setup(build) {
    build.onResolve({ filter: /^(next\/navigation|@\/app\/components\/LangProvider|@\/lib\/qzHtmlBitmapRenderer)$/ }, (args) => ({ path: args.path, namespace: 'fixture' }))
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, (args) => ({ loader: 'js', contents: args.path === 'next/navigation' ? 'export function useRouter(){return {push(){}}}' : args.path.includes('LangProvider') ? 'export function useLocale(){return {lang:"zh"}}' : 'export async function renderTicketHtmlToEscPosRaw(){throw new Error("SYNTHETIC_RENDER_ERROR")}' }))
  }}] })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    await page.route('http://127.0.0.1:55472/**', (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><div id="root"></div>' }))
    await page.goto('http://127.0.0.1:55472/?storeCode=TEST')
    const css = output.outputFiles.find(file => file.path.endsWith('.css'))
    if (css) await page.addStyleTag({ content: css.text })
    await page.addScriptTag({ content: output.outputFiles.find(file => file.path.endsWith('.js'))!.text })
    await page.getByRole('button', { name: /A.*用餐中/ }).click()
    await page.getByRole('button', { name: '提交厨房通知' }).click()
    await page.waitForFunction(() => (window as any).reports.some((report: any) => report.outcome === 'RENDER_FAILED'))
    const evidence = await page.evaluate(() => ({ reports: (window as any).reports, bridgeCalls: (window as any).bridgeCalls }))
    assert.equal(evidence.bridgeCalls, 0)
    assert.deepEqual(evidence.reports[0].planOmitted, { missingCopies: 2, missingLineIds: ['s1'], lineIds: ['s1'], ifSent: { missingCopies: 2, missingLineIds: ['s1'] } })
    assert.equal(evidence.reports.at(-1).outcome, 'RENDER_FAILED')
    assert.deepEqual(evidence.reports.at(-1).planOmitted, evidence.reports[0].planOmitted)
  } finally { await browser.close() }
})

test('kitchen policy is unreachable and causes no request for non-food stores', async () => {
  const entry = `import React from 'react'; import {createRoot} from 'react-dom/client';
    import {DiningKitchenSettings} from './app/management/DiningKitchenSettings';
    window.syntheticStore={storeCode:'S',businessType:'RETAIL'};
    function App(){const [,setValue]=React.useState(0);window.renderStore=()=>setValue(v=>v+1);return <DiningKitchenSettings storeCode='S'/>}
    createRoot(document.getElementById('root')).render(<App/>);`
  const output = await build({ stdin: { contents: entry, resolveDir: process.cwd(), loader: 'tsx' }, bundle: true, write: false, platform: 'browser', format: 'iife', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'workmode-fixture', setup(build) {
    build.onResolve({ filter: /^@\/app\/components\/(LangProvider|WorkModeProvider)$/ }, (args) => ({ path: args.path, namespace: 'fixture' }))
    build.onLoad({ filter: /.*/, namespace: 'fixture' }, (args) => ({ loader: 'js', contents: args.path.endsWith('LangProvider') ? 'export function useLocale(){return {t:k=>k,lang:"zh"}}' : 'export function useWorkMode(){return window.syntheticStore}' }))
  }}] })
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    let reads = 0
    await page.route('http://127.0.0.1:55472/**', (route) => {
      if (new URL(route.request().url()).pathname === '/api/store/settings') {
        reads++
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ storeCode: 'S', businessType: 'FOOD', kitchenTicketCopies: 2, kitchenSingleItemEnabled: false }) })
      }
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><div id="root"></div>' })
    })
    await page.goto('http://127.0.0.1:55472/')
    await page.addScriptTag({ content: output.outputFiles[0].text })
    for (const businessType of ['RETAIL', 'SERVICE', 'GENERAL']) {
      await page.evaluate((value) => { (window as any).syntheticStore = { storeCode: 'S', businessType: value }; (window as any).renderStore() }, businessType)
      await page.waitForTimeout(50)
      assert.equal(reads, 0)
      assert.equal(await page.locator('fieldset').count(), 0)
    }
    await page.evaluate(() => { (window as any).syntheticStore = { storeCode: 'S', businessType: 'FOOD' }; (window as any).renderStore() })
    await page.waitForFunction(() => document.querySelector('fieldset') !== null, null, { timeout: 5000 }).catch(async (error) => {
      throw new Error(`FOOD settings did not render; reads=${reads}; body=${await page.locator('body').innerText()}; ${String(error)}`)
    })
    assert.equal(reads, 1)
    assert.equal(await page.locator('select').inputValue(), '2')
    await page.evaluate(() => { (window as any).syntheticStore = { storeCode: 'T', businessType: 'FOOD' }; (window as any).renderStore() })
    await page.waitForTimeout(50)
    assert.equal(await page.locator('fieldset').count(), 0)
    assert.equal(reads, 1)
  } finally { await browser.close() }
})
