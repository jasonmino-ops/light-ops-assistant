import { test, expect, devices, request as playwrightRequest, type Page, type Route, type Locator } from '@playwright/test';
import { build } from 'esbuild';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { createHash } from 'node:crypto';
import { canonical, submissionBody } from '../lib/tablet/contracts';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import QRCode from 'react-qr-code';
// Isolated component/ledger harness only. This does not stand in for frozen-root integration or FIELD.
const origin = 'http://127.0.0.1:55472';
let js = '', css = '';
test.use({ baseURL: origin, extraHTTPHeaders: {}, viewport: { width: 1280, height: 800 } });
test.beforeAll(async () => { const root = process.cwd(), out = join(mkdtempSync(join(tmpdir(), 'tablet-browser-')), 'harness.js'); await build({ absWorkingDir: root, nodePaths: [join(root, 'node_modules')], stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import * as ledger from ${JSON.stringify(resolve('app/tablet/client-ledger.ts'))}; import App from ${JSON.stringify(resolve('app/tablet/TabletApp.tsx'))}; import styles from ${JSON.stringify(resolve('app/tablet/tablet.module.css'))}; import Reminder from ${JSON.stringify(resolve('app/desktop/pos/TabletPendingReminder.tsx'))};import Panel from ${JSON.stringify(resolve('app/desktop/tablet/TabletPendingPanel.tsx'))};import Devices from ${JSON.stringify(resolve('app/desktop/tablet/TabletDeviceManager.tsx'))};import * as staffLedger from ${JSON.stringify(resolve('app/desktop/tablet/staff-ledger.ts'))};window.tabletStaffLedger=staffLedger;window.tabletTest=ledger;const mode=new URLSearchParams(location.search).get('mode')??(location.pathname==='/tablet'?'app':null);if(mode==='app'){document.documentElement.className=styles.document;document.body.className=styles.document;createRoot(document.getElementById('root')).render(<App/>);}if(mode==='panel'){const params=new URLSearchParams(location.search); const vacant=params.has('vacant');window.tabletCallbacks=0;const root=createRoot(document.getElementById('root'));window.tabletUnmount=()=>root.unmount();const draw=(open, hasMeal=!vacant)=>root.render(<Panel autoSelect={params.has('next')} open={open} onActivity={({count,hasUnresolved,enabled})=>{window.tabletActivity={count,unresolved:hasUnresolved};window.tabletEnabled=enabled;}} effectGuardProtocol={1} storeCode="TEST" tables={[{id:'table',name:'1',areaKind:'HALL',isActive:true,sortOrder:0,meal:hasMeal?{mealId:'meal',state:'OPEN',billNo:'BILL',guestCount:2,openedAt:'2026-11-30',unpaidAmount:'0.00',batchCount:0,pendingNoticeCount:0}:null}]} onAccepted={(_batch,guard)=>{window.tabletCallbacks++;window.tabletEffectGuard=guard;}} onOpenMeal={()=>{}} onNotice={()=>{}}/>);window.tabletSetOpen=draw;draw(true);}if(mode==='summary'){const root=createRoot(document.getElementById('root'));window.tabletUnmount=()=>root.unmount();root.render(<Reminder storeCode="TEST" onOpen={()=>window.tabletOpened=true}/>);}if(mode==='devices'){function Switch(){const [scope,setScope]=React.useState('TEST');return <><button onClick={()=>setScope('OTHER')}>Switch store</button><Devices key={scope} storeCode={scope} surface="management"/></>};createRoot(document.getElementById('root')).render(<Switch/>);}`, resolveDir: root, loader: 'tsx' }, bundle: true, platform: 'browser', jsx: 'automatic', define: { 'process.env.NODE_ENV': '"development"' }, outfile: out, logLevel: 'silent' }); js = readFileSync(out, 'utf8'); css = readFileSync(out.replace('.js', '.css'), 'utf8'); });
async function harness(page: Page, api?: (r: Route) => Promise<void>) { await page.route('**/*', async (r) => { const u = new URL(r.request().url()); if (u.origin !== origin)
    return r.abort(); if (u.pathname === '/harness.js')
    return r.fulfill({ contentType: 'text/javascript', body: js }); if (u.pathname === '/harness.css')
    return r.fulfill({ contentType: 'text/css', body: css }); if (u.pathname.startsWith('/api/'))
    return api ? api(r) : r.abort(); return r.fulfill({ contentType: 'text/html', body: '<!doctype html><html><head><link rel="stylesheet" href="/harness.css"/></head><body data-tablet-document="true"><div id="root"></div><script src="/harness.js"></script></body></html>' }); }); await page.goto('/'); await page.waitForFunction(() => !!(window as any).tabletTest); }
const pairingHandle = '01234567-89ab-4def-8123-456789abcdef';
const pairingCode = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const pairingQuery = new URLSearchParams({ handle: pairingHandle, code: pairingCode }).toString();
const pairingLink = `${origin}/tablet#${pairingQuery}`;

function pairingEnvelope(data: unknown, outcome = 'OK') {
    return { protocol: 1, outcome, data, operationId: 'synthetic', serverNow: new Date().toISOString() };
}

function qrSvg(value: string) {
    return renderToStaticMarkup(createElement(QRCode, { value, size: 320 }));
}

function cameraQr(value: string) {
    const svg = qrSvg(value);
    const size = Number(svg.match(/viewBox="0 0 (\d+) \d+"/)?.[1]) * 6;
    return Buffer.from(svg.replace('height="320"', `height="${size}"`).replace('width="320"', `width="${size}"`)).toString('base64');
}

async function mockQrCamera(page: Page, value: string, delay = false) {
    const svg = cameraQr(value);
    await page.addInitScript(({ svg, delay }) => {
        const camera = { opens: 0, tracks: [] as MediaStreamTrack[], release: undefined as (() => void) | undefined,
            svg, deny: false, delay };
        (window as any).fixtureCamera = camera;
        Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
            configurable: true,
            value: async () => {
                camera.opens++;
                if (camera.deny) throw new DOMException('Permission denied', 'NotAllowedError');
                if (camera.delay) await new Promise<void>(resolve => { camera.release = resolve; });
                const image = new Image();
                image.src = 'data:image/svg+xml;base64,' + camera.svg;
                await image.decode();
                const canvas = document.createElement('canvas');
                canvas.width = 384;
                canvas.height = 384;
                const context = canvas.getContext('2d')!;
                function frame() {
                    context.fillStyle = '#fff';
                    context.fillRect(0, 0, 384, 384);
                    const position = Math.floor((384 - image.naturalWidth) / 2);
                    context.drawImage(image, position, position);
                }
                frame();
                const stream = canvas.captureStream(15);
                const [track] = stream.getVideoTracks();
                camera.tracks.push(track);
                const timer = window.setInterval(() => {
                    if (track.readyState === 'ended') window.clearInterval(timer);
                    else frame();
                }, 65);
                return stream;
            },
        });
    }, { svg, delay });
}

async function setupGuestPairing(page: Page, received: unknown[]) {
    await harness(page, async route => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/api/tablet/bootstrap') {
            return received.length
                ? route.fulfill({ json: pairingEnvelope({ deviceId: pairingHandle, name: 'Synthetic Tablet', status: 'APPROVAL_PENDING', fingerprint: 'ABC123' }) })
                : route.fulfill({ status: 403, json: pairingEnvelope({ code: 'DEVICE_UNAUTHORIZED' }, 'UNKNOWN') });
        }
        if (pathname === '/api/tablet/pair' && route.request().method() === 'GET') return route.fulfill({ json: pairingEnvelope({ ready: true }) });
        if (pathname === '/api/tablet/pair') {
            received.push(route.request().postDataJSON());
            return route.fulfill({ status: 201, json: pairingEnvelope({}, 'APPROVAL_PENDING') });
        }
        return route.abort();
    });
}

test.describe('Android Chrome landscape profile', () => {
    const { viewport, userAgent, isMobile, hasTouch, deviceScaleFactor } = devices['Pixel 7 landscape'];
    test.use({ viewport, userAgent, isMobile, hasTouch, deviceScaleFactor });
    test('pairing camera decodes the invitation, stops, and only submits after confirmation', async ({ page }) => {
        const requests: unknown[] = [];
        const messages: string[] = [];
        page.on('console', message => messages.push(message.text()));
        await mockQrCamera(page, pairingLink);
        await setupGuestPairing(page, requests);
        await page.goto('/tablet?mode=app');
        await page.getByRole('button', { name: '扫码配对', exact: true }).click();
        await expect(page.getByLabel('配对标识', { exact: true })).toHaveValue(pairingHandle);
        await expect(page.getByLabel('配对码', { exact: true })).toHaveValue(pairingCode);
        await expect(page.getByLabel('配对码', { exact: true })).toBeHidden();
        await expect(page.getByRole('dialog', { name: '扫码配对' })).toHaveCount(0);
        await expect.poll(() => page.evaluate(() => (window as any).fixtureCamera.tracks[0]?.readyState)).toBe('ended');
        expect(requests).toEqual([]);
        await page.getByRole('button', { name: '设备配对', exact: true }).click();
        await expect(page.getByText('等待负责人核对指纹并批准')).toBeVisible();
        expect(requests).toEqual([{ handle: pairingHandle, code: pairingCode }]);
        expect(messages.join('\n')).not.toContain(pairingHandle);
        expect(messages.join('\n')).not.toContain(pairingCode);
    });
});

test('table, external and malformed QR codes leave pairing untouched', async ({ page }) => {
    const requests: unknown[] = [];
    await mockQrCamera(page, pairingLink);
    await setupGuestPairing(page, requests);
    await page.goto('/tablet');
    for (const invalid of [
        `${origin}/menu?code=DEMO&table=1`,
        `https://example.invalid/tablet#${pairingQuery}`,
        `${origin}/tablet#${pairingQuery}&code=ABCDE`,
        `${origin}/tablet#handle=${pairingHandle}&code=bad`,
    ]) {
        const svg = cameraQr(invalid);
        await page.evaluate(svg => { (window as any).fixtureCamera.svg = svg; }, svg);
        await page.getByRole('button', { name: '扫码配对', exact: true }).click();
        await expect(page.getByRole('alert')).toHaveText('请扫描店小二平板设备管理页面生成的配对二维码。');
        await expect(page.getByRole('dialog', { name: '扫码配对' })).toHaveCount(0);
        await expect(page.getByLabel('配对标识', { exact: true })).toHaveValue('');
        await expect(page.getByLabel('配对码', { exact: true })).toHaveValue('');
    }
    expect(requests).toEqual([]);
    expect(await page.evaluate(() => (window as any).fixtureCamera.tracks.map((track: MediaStreamTrack) => track.readyState)))
        .toEqual(['ended', 'ended', 'ended', 'ended']);
    await page.goto(pairingLink);
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expect(page.getByLabel('配对标识', { exact: true })).toHaveValue(pairingHandle);
    expect(requests).toEqual([]);
});

test('closing the scanner releases late camera access and denial retains manual pairing', async ({ page }) => {
    const requests: unknown[] = [];
    await mockQrCamera(page, pairingLink, true);
    await setupGuestPairing(page, requests);
    await page.goto('/tablet?mode=app');
    await page.getByRole('button', { name: '扫码配对', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as any).fixtureCamera.opens)).toBe(1);
    const scan = page.getByRole('dialog', { name: '扫码配对' });
    await scan.getByRole('button', { name: '关闭', exact: true }).click();
    await page.evaluate(() => (window as any).fixtureCamera.release());
    await expect.poll(() => page.evaluate(() => (window as any).fixtureCamera.tracks[0]?.readyState)).toBe('ended');
    await expect(page.getByLabel('配对标识', { exact: true })).toHaveValue('');
    await page.evaluate(() => { (window as any).fixtureCamera.deny = true; });
    await page.getByRole('button', { name: '扫码配对', exact: true }).click();
    await expect(scan.getByRole('alert')).toHaveText('无法开启相机，可输入门店码或打开老板分享的配对链接。');
    await scan.getByRole('button', { name: '改用门店码' }).click();
    await expect(page.getByLabel('门店码', { exact: true })).toBeFocused();
    await page.getByText('手动输入配对信息', { exact: true }).click();
    await page.getByLabel('配对标识', { exact: true }).fill(pairingHandle);
    await page.getByLabel('配对码', { exact: true }).fill(pairingCode);
    await page.getByRole('button', { name: '设备配对', exact: true }).click();
    await expect(page.getByText('等待负责人核对指纹并批准')).toBeVisible();
    expect(requests).toEqual([{ handle: pairingHandle, code: pairingCode }]);
});

test('shared tablet scanner sends table codes only to the existing table resolution route', async ({ page }) => {
    const tableQr = `${origin}/menu?code=TEST&table=1`;
    const received: unknown[] = [];
    let started = false, pairs = 0;
    await mockQrCamera(page, tableQr);
    await harness(page, async route => {
        switch (new URL(route.request().url()).pathname) {
            case '/api/tablet/bootstrap':
                return route.fulfill({ json: pairingEnvelope({ deviceId: pairingHandle, status: 'ACTIVE', storeName: 'TEST',
                    sessionId: pairingHandle, seq: '1', sessionState: started ? 'IN_USE' : 'IDLE', preboundTableId: null,
                    bindingVersion: '1', entryEnabled: true, csrfToken: 'synthetic', currentSubmission: null }) });
            case '/api/tablet/session/start':
                started = true;
                return route.fulfill({ json: pairingEnvelope({ sessionId: pairingHandle, seq: '1' }) });
            case '/api/tablet/menu':
                return route.fulfill({ json: pairingEnvelope({ catalogRevision: 'test', categories: [{ id: 'cat', name: '菜单', products: [{
                    id: 'dish', name: 'TEST DISH', description: '', spec: null, imageUrl: null, unitPrice: '12.35', state: 'AVAILABLE', quoteToken: 'synthetic',
                }] }] }) });
            case '/api/tablet/table-resolution':
                received.push(route.request().postDataJSON());
                return route.fulfill({ json: pairingEnvelope({ table: { id: 'table-test', name: '1', areaKind: 'HALL' },
                    context: Buffer.from(JSON.stringify({ value: { observedMealId: null, endedCount: '0' } })).toString('base64url') + '.synthetic' }) });
            case '/api/tablet/pair':
                pairs++;
                return route.abort();
            default:
                return route.abort();
        }
    });
    await page.goto('/tablet?mode=app');
    await page.getByRole('button', { name: '开始点餐', exact: true }).click();
    await page.getByRole('button', { name: '+ TEST DISH', exact: true }).click();
    await page.getByRole('button', { name: '核对订单', exact: true }).click();
    await page.getByRole('button', { name: '扫描桌台二维码', exact: true }).click();
    await expect(page.getByRole('button', { name: '提交到 1', exact: true })).toBeEnabled();
    expect(received).toEqual([{ rawQr: tableQr }]);
    expect(pairs).toBe(0);
    await expect.poll(() => page.evaluate(() => (window as any).fixtureCamera.tracks[0]?.readyState)).toBe('ended');
});

test('owner copies the same pairing URL as the QR and can select it when clipboard is denied', async ({ page }) => {
    let creates = 0;
    const messages: string[] = [];
    page.on('console', message => messages.push(message.text()));
    await page.addInitScript(() => {
        const calls: string[] = [];
        (window as any).fixtureClipboard = { calls, deny: false };
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
            writeText: async (text: string) => {
                if ((window as any).fixtureClipboard.deny) throw new DOMException('Clipboard denied', 'NotAllowedError');
                calls.push(text);
            },
        } });
    });
    await harness(page, async route => {
        const request = route.request(), { pathname } = new URL(request.url());
        if (pathname === '/api/tablet-staff/devices' && request.method() === 'POST') {
            creates++;
            return route.fulfill({ json: pairingEnvelope({ deviceId: pairingHandle, handle: pairingHandle, code: pairingCode, expiresInSeconds: 600 }, 'DEVICE_CREATED') });
        }
        if (pathname === '/api/tablet-staff/devices')
            return route.fulfill({ json: pairingEnvelope({ devices: [], role: 'OWNER', operatorSource: 'ACCOUNT', csrfToken: 'synthetic' }) });
        if (pathname === '/api/tablet-staff/policy')
            return route.fulfill({ json: pairingEnvelope({ entryEnabled: false, acceptanceEnabled: false, hasCode: false, codeVersion: 0, version: '1', productOverrides: {} }) });
        return route.abort();
    });
    await page.goto('/?mode=devices');
    await page.getByRole('button', { name: '添加平板', exact: true }).click();
    await page.getByLabel('平板名称').fill('Synthetic');
    await page.getByRole('button', { name: '生成配对码', exact: true }).click();
    const copy = page.getByRole('button', { name: '复制配对链接', exact: true });
    await copy.click();
    await expect(page.getByRole('status')).toHaveText('已复制配对链接');
    const [copied] = await page.evaluate(() => (window as any).fixtureClipboard.calls);
    expect(copied).toBe(pairingLink);
    const expectedPaths = Array.from(qrSvg(copied).matchAll(/<path[^>]*\sd="([^"]+)"/g), match => match[1]);
    expect(expectedPaths.length).toBeGreaterThan(0);
    expect(await page.locator('svg path').evaluateAll(paths => paths.map(path => path.getAttribute('d')))).toEqual(expectedPaths);
    await page.evaluate(() => { (window as any).fixtureClipboard.deny = true; });
    await copy.click();
    await expect(page.getByRole('textbox', { name: '配对链接' })).toHaveValue(pairingLink);
    expect(creates).toBe(1);
    expect(messages.join('\n')).not.toContain(pairingHandle);
    expect(messages.join('\n')).not.toContain(pairingCode);
});

test('new fragment links and existing query links prefill without a pairing POST', async ({ page }) => {
    const requests: unknown[] = [];
    await setupGuestPairing(page, requests);
    for (const path of [`/tablet?${pairingQuery}`, `/tablet#${pairingQuery}`]) {
        await page.goto(path);
        await expect(page.getByLabel('配对标识', { exact: true })).toHaveValue(pairingHandle);
        await expect(page.getByLabel('配对码', { exact: true })).toHaveValue(pairingCode);
        await expect(page).toHaveURL(`${origin}/tablet`);
    }
    expect(requests).toEqual([]);
});

test('strict ledger CAS prevents stale second-tab DRAFT from replacing SEND_STARTED, including stale clear', async ({ page }) => {
    await harness(page);
    const other = await page.context().newPage();
    await harness(other);
    const j = await page.evaluate(async () => { const l = (window as any).tabletTest; return l.saveJournal({ id: 'device:session', deviceId: 'device', sessionId: 'session', seq: '1', stage: 'DRAFT', cart: [], table: null }); });
    const stale = await other.evaluate(async () => ((window as any).tabletTest.loadJournal('device:session')));
    const sent = await page.evaluate(async (j) => (window as any).tabletTest.saveJournal({ ...j, stage: 'SEND_STARTED', payloadHash: 'fixed', body: { key: 'original-key' } }), j);
    const conflict = await other.evaluate(async (old) => { try {
        await (window as any).tabletTest.saveJournal({ ...old, stage: 'DRAFT' });
        return false;
    }
    catch {
        return true;
    } }, stale);
    expect(conflict).toBe(true);
    expect(await other.evaluate(async (j) => { try {
        await (window as any).tabletTest.clearJournal(j.id, j.revision);
        return false;
    }
    catch {
        return true;
    } }, stale)).toBe(true);
    await other.reload();
    await other.waitForFunction(() => !!(window as any).tabletTest);
    const restored = await other.evaluate(async () => ((window as any).tabletTest.loadJournal('device:session')));
    expect(restored.stage).toBe('SEND_STARTED');
    expect(restored.body.key).toBe('original-key');
    expect(restored.revision).toBe(sent.revision);
    await other.close();
});
test('component harness: lost submit response survives reload and recovers by GET with zero repeat POST', async ({ page }) => {
    let started = false, saved: any = null, posts = 0, lookupReady = false;
    const sid = '01234567-89ab-4def-8123-456789abcdef', did = '11234567-89ab-4def-8123-456789abcdef';
    const envelope = (data: unknown, outcome = 'OK') => ({ protocol: 1, outcome, data, operationId: 'synthetic', serverNow: new Date().toISOString() });
    await harness(page, async (r) => {
        const req = r.request(), p = new URL(req.url()).pathname;
        if (p === '/api/tablet/bootstrap')
            return r.fulfill({ json: envelope({ deviceId: did, name: 'SYNTHETIC', status: 'ACTIVE', storeName: 'TEST', sessionId: sid, seq: '1', sessionState: started ? 'IN_USE' : 'IDLE', preboundTableId: 'table-test', bindingVersion: '1', entryEnabled: true, csrfToken: 'test', currentSubmission: saved ? { submissionKey: saved.key, payloadHash: saved.payloadHash } : null }) });
        if (p === '/api/tablet/session/start') {
            started = true;
            return r.fulfill({ json: envelope({ sessionId: sid, seq: '1' }) });
        }
        if (p === '/api/tablet/menu')
            return r.fulfill({ json: envelope({ catalogRevision: 'test', categories: [{ id: 'cat', name: '菜单', products: [{ id: 'dish', name: 'TEST DISH', description: 'TEST', spec: null, imageUrl: null, unitPrice: '12.35', state: 'AVAILABLE', quoteToken: 'synthetic' }] }] }) });
        if (p === '/api/tablet/table-resolution')
            return r.fulfill({ json: envelope({ table: { id: 'table-test', name: '1', areaKind: 'HALL' }, context: Buffer.from(JSON.stringify({ value: { observedMealId: null, endedCount: '0' } })).toString('base64url') + '.synthetic' }) });
        if (p === '/api/tablet/submissions' && req.method() === 'POST') {
            posts++;
            const body = submissionBody(req.postDataJSON());
            saved = { id: 'submission-test', key: body.key, payloadHash: createHash('sha256').update(canonical(body)).digest('hex'), state: 'PENDING', tableName: '1', areaKind: 'HALL', quote: { total: '12.35', lines: [{ displayName: 'TEST DISH', spec: null, unitPrice: '12.35', quantity: 1, lineAmount: '12.35' }] } };
            return r.abort('failed');
        }
        if (p.startsWith('/api/tablet/submissions/'))
            return r.fulfill({ json: envelope(lookupReady ? saved : null, lookupReady ? 'RECEIVED' : 'MISSING') });
        return r.abort();
    });
    await page.goto('/?mode=app');
    await page.getByRole('button', { name: '开始点餐', exact: true }).click();
    await page.getByRole('button', { name: '+ TEST DISH', exact: true }).click();
    await expect(page.getByRole('button',{name:/核对订单/})).toBeEnabled();
    await page.screenshot({path:test.info().outputPath('tablet-menu.png')});
    await page.getByRole('button', { name: /核对订单/ }).click();
    await expect(page.getByRole('button',{name:'提交到 1',exact:true})).toBeEnabled();
    await page.screenshot({path:test.info().outputPath('tablet-review.png')});
    await page.getByRole('button', { name: '提交到 1', exact: true }).click();
    await expect(page.getByText('暂时无法确认结果', { exact: true })).toBeVisible();
    expect(posts).toBe(1);
    await page.reload();
    await expect(page.getByText('暂时无法确认结果', { exact: true })).toBeVisible();
    lookupReady = true;
    await page.getByRole('button', { name: '查询原提交', exact: true }).click();
    await expect(page.getByText('点餐已送达', { exact: true })).toBeVisible();
    expect(posts).toBe(1);
});
test('reminder preserves last count when manual refresh fails', async ({ page }) => {
    let fail = false;
    await harness(page, async (r) => { if (fail)
        return r.abort('failed'); return r.fulfill({ json: { protocol: 1, outcome: 'OK', data: { pendingCount: 3, overdueCount: 1, noticeUnsentCount: 1, noticeAttentionCount: 0, revision: 'three', configured: true, csrfToken: 'test', serverNow: new Date().toISOString(), oldestReceivedAt: null } } }); });
    await page.goto('/?mode=summary');
    await page.getByText('平板点餐 · 4', { exact: true }).click();
    await expect(page.getByRole('status')).toContainText('待确认 3');
    await page.getByRole('button', { name: '打开待确认区' }).click();
    expect(await page.evaluate(() => (window as any).tabletOpened)).toBe(true);
    fail = true;
    await page.getByRole('button', { name: '刷新', exact: true }).click();
    await expect(page.getByText('提醒数据可能过期，请刷新或进入待确认区核对。')).toBeVisible();
    await expect(page.getByText('平板点餐 · 4', { exact: true })).toBeVisible();
});
test('same-store ACCOUNT identity change suppresses an old fresh-accept print callback', async ({ page }) => {
    let operator = 'actor-A', accepted = false, acceptPosts = 0, afterAcceptReads = 0;
    const row = { id: 'request', key: 'key', payloadHash: 'fixed-hash', state: 'PENDING', tableId: 'table', tableName: '1', deviceId: 'device', deviceName: 'SYNTHETIC', deviceStatus: 'ACTIVE', ownershipAckRequired: false, observedMealId: 'meal', receivedAt: new Date().toISOString(), overdueAt: new Date(Date.now() + 900000).toISOString(), mealId: null, batchId: null, quote: { total: '12.35', lines: [{ displayName: 'TEST DISH', spec: null, quantity: 1, unitPrice: '12.35', lineAmount: '12.35' }] } };
    const envelope = (data: unknown, outcome = 'OK') => ({ protocol: 1, outcome, data });
    await harness(page, async (r) => {
        const u = new URL(r.request().url()), p = u.pathname;
        if (u.searchParams.get('view') === 'summary') {
            if (accepted)
                afterAcceptReads++;
            return r.fulfill({ json: envelope({ pendingCount: accepted ? 0 : 1, overdueCount: 0, noticeUnsentCount: accepted ? 1 : 0, noticeAttentionCount: 0, revision: 'test', configured: true, csrfToken: 'test', operatorContext: operator, serverNow: new Date().toISOString(), oldestReceivedAt: null }) });
        }
        if (p === '/api/tablet-staff/submissions/request/accept') {
            acceptPosts++;
            accepted = true;
            operator = 'actor-B';
            const body = r.request().postDataJSON();
            return r.fulfill({ json: envelope({ attemptId: body.attemptId, operatorContext: operator, receipt: { id: 'request', tableId: 'table', payloadHash: 'fixed-hash', mealId: 'meal', batchId: 'batch' }, batch: { batchId: 'batch', seq: 1, replayed: false, meal: { mealId: 'meal', table: { id: 'table' } } } }, 'ACCEPTED') });
        }
        if (p === '/api/tablet-staff/submissions/request')
            return r.fulfill({ json: envelope(row) });
        if (p === '/api/tablet-staff/submissions')
            return r.fulfill({ json: envelope({ items: accepted ? [] : [row], nextCursor: null }) });
        return r.abort();
    });
    await page.goto('/?mode=panel');
    await page.getByRole('button', { name: /1 · 12.35 USD/ }).click();
    await expect(page.getByRole('checkbox')).toHaveCount(0);
    await page.getByRole('button', { name: '确认整单接单', exact: true }).click();
    await expect.poll(() => afterAcceptReads).toBeGreaterThan(0);
    expect(acceptPosts).toBe(1);
    expect(await page.evaluate(() => (window as any).tabletCallbacks)).toBe(0);
});

test('idle operations require a fresh positive tablet summary flag', async ({ page }) => {
    let availability: boolean | undefined;
    let fail = false;
    await harness(page, async route => {
        if (new URL(route.request().url()).searchParams.get('view') !== 'summary')
            return route.fulfill({ json: { protocol: 1, outcome: 'OK', data: { items: [], nextCursor: null } } });
        if (fail) return route.abort('failed');
        return route.fulfill({ json: { protocol: 1, outcome: 'OK', data: {
            configured: true, tabletOrderingEnabled: availability, pendingCount: 0,
            overdueCount: 0, noticeUnsentCount: 0, noticeAttentionCount: 0, revision: 'empty',
        } } });
    });
    await page.goto('/?mode=panel');
    const enabled = () => page.evaluate(() => (window as any).tabletEnabled);
    const focus = () => page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect.poll(enabled).toBe(false);
    availability = true;
    await focus();
    await expect.poll(enabled).toBe(true);
    fail = true;
    await focus();
    await expect.poll(enabled).toBe(false);
    fail = false;
    availability = false;
    await focus();
    await expect(page.getByRole('status')).not.toContainText('提醒连接中断');
    await expect.poll(enabled).toBe(false);
});

test('assigned STAFF can prebind an idle tablet only while the restaurant exposes tablet operations', async ({ browser }) => {
    const fixture = process.env.TABLET_RUNTIME_FIXTURE;
    test.skip(!fixture, 'requires explicit local synthetic runtime fixture and loopback Next server');
    const f = JSON.parse(readFileSync(fixture!, 'utf8'));
    expect(f.tenantId).toMatch(/^browser-/);
    expect(f.staffCookie).toBeTruthy();
    const disabled = f.otherStores.find((store: { storeCode: string }) => store.storeCode.startsWith('FOOD'));
    const runtime = 'https://elifekh.com';
    const transport = 'http://127.0.0.1:55474';
    const context = await browser.newContext({ extraHTTPHeaders: {} });
    const account = (cookie: string) => playwrightRequest.newContext({ baseURL: transport, extraHTTPHeaders: {
        host: 'elifekh.com', 'x-forwarded-proto': 'https', origin: runtime,
        'sec-fetch-site': 'same-origin', 'x-lightops-client': 'desktop-pos',
        'x-pos-operator-source': 'ACCOUNT', cookie: 'auth-session=' + cookie,
    } });
    const staffApi = await account(f.staffCookie);
    const ownerApi = await account(f.ownerCookie);
    const disabledApi = await account(disabled.staffCookie);
    const endpoint = (resource: string, store = f.storeCode) =>
        '/api/tablet-staff/' + resource + (resource.includes('?') ? '&' : '?') + 'storeCode=' + encodeURIComponent(store);
    const summaryPath = endpoint('submissions?view=summary');
    const allowlistedFields = [
        'pendingCount', 'overdueCount', 'oldestReceivedAt', 'noticeUnsentCount', 'noticeAttentionCount',
        'revision', 'serverNow', 'configured', 'tabletOrderingEnabled', 'csrfToken', 'operatorContext',
    ].sort();
    let originalPolicy: { version: string; entryEnabled: boolean; acceptanceEnabled: boolean; csrfToken: string } | undefined;
    let pausedPolicy = false;
    try {
        const summary = await staffApi.get(summaryPath);
        expect(summary.status()).toBe(200);
        const { data } = await summary.json();
        expect(Object.keys(data).sort()).toEqual(allowlistedFields);
        expect(data).toMatchObject({ configured: true, tabletOrderingEnabled: true, pendingCount: 0, noticeUnsentCount: 0, noticeAttentionCount: 0 });
        expect((await staffApi.get(endpoint('policy'))).status()).toBe(403);
        expect((await staffApi.get(endpoint('submissions?view=summary', disabled.storeCode))).status()).toBe(403);
        const disabledSummary = await (await disabledApi.get(endpoint('submissions?view=summary', disabled.storeCode))).json();
        expect(disabledSummary.data).toMatchObject({ configured: true, tabletOrderingEnabled: false, pendingCount: 0 });

        await context.addCookies([{ name: 'auth-session', value: f.staffCookie, url: runtime, httpOnly: true, sameSite: 'Strict' }]);
        const page = await context.newPage();
        await page.addInitScript((storeCode) => {
            localStorage.setItem('lang', 'zh');
            sessionStorage.setItem('cashier:desktopOperatorSelection:' + storeCode, 'ACCOUNT');
            (window as any).eshopDesktopRuntime = { isDesktop: true };
        }, f.storeCode);
        let deviceWrites = 0;
        let browserPolicyReads = 0;
        page.on('dialog', async dialog => { expect(dialog.type()).toBe('confirm'); await dialog.accept(); });
        await page.route('**/*', async route => {
            const request = route.request();
            const url = new URL(request.url());
            if (url.origin !== runtime) return route.abort();
            if (url.pathname === '/api/tablet-staff/policy') browserPolicyReads++;
            if (url.pathname.endsWith('/actions') && request.method() === 'POST') deviceWrites++;
            return route.fulfill({ response: await route.fetch({
                url: transport + url.pathname + url.search,
                headers: { ...await request.allHeaders(), host: 'elifekh.com', 'x-forwarded-proto': 'https', 'sec-fetch-site': 'same-origin' },
            }) });
        });
        await page.goto(runtime + '/desktop/dine-in?from=desktop&storeCode=' + encodeURIComponent(f.storeCode));
        const entry = page.getByRole('button', { name: '平板待确认', exact: true });
        await entry.click();
        const work = page.getByRole('dialog', { name: '平板待确认', exact: true });
        await expect(work).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(work.getByRole('button', { name: '桌台预绑定与异常会话', exact: true })).toBeFocused();
        await page.getByRole('button', { name: '桌台预绑定与异常会话', exact: true }).click();
        await expect(page.getByRole('button', { name: '添加平板', exact: true })).toHaveCount(0);
        const table = page.getByLabel('SYNTHETIC IDLE预绑定桌台');
        for (const [value, action] of [[f.tableId, 'PREBIND'], ['', 'UNBIND']]) {
            const response = page.waitForResponse(r => new URL(r.url()).pathname.endsWith('/actions') && r.request().method() === 'POST');
            await table.selectOption(value);
            const reply = await response;
            expect(reply.status()).toBe(200);
            expect((await reply.json()).data.action).toBe(action);
            await expect(table).toHaveValue(value);
        }
        expect(deviceWrites).toBe(2);
        expect(browserPolicyReads).toBe(0);
        const ownerPolicyPath = endpoint('policy');
        const policy = (await (await ownerApi.get(ownerPolicyPath)).json()).data;
        originalPolicy = policy;
        const update = await ownerApi.patch(ownerPolicyPath, { headers: { 'x-tablet-csrf': policy.csrfToken },
            data: { expectedVersion: policy.version, entryEnabled: false, acceptanceEnabled: false } });
        expect(update.status()).toBe(200);
        pausedPolicy = true;
        await page.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect(entry).toHaveCount(0);
        await expect(page.getByRole('dialog', { name: '平板待确认', exact: true })).toHaveCount(0);
        expect(deviceWrites).toBe(2);
    } finally {
        if (pausedPolicy && originalPolicy) {
            const path = endpoint('policy');
            const latest = (await (await ownerApi.get(path)).json()).data;
            const restore = await ownerApi.patch(path, { headers: { 'x-tablet-csrf': latest.csrfToken }, data: {
                expectedVersion: latest.version,
                entryEnabled: originalPolicy.entryEnabled, acceptanceEnabled: originalPolicy.acceptanceEnabled,
            } });
            expect(restore.status()).toBe(200);
        }
        await Promise.all([staffApi.dispose(), ownerApi.dispose(), disabledApi.dispose(), context.close()]);
    }
});

// Explicit opt-in, loopback-only actual Next + PostgreSQL integration. Never use
// the production smoke base URL or inject merchant identity into the guest.
test('actual Next root and HTTP chain: pairing, one lost-response request, employee batch and reusable handoff',async({browser})=>{
 const fixturePath=process.env.TABLET_RUNTIME_FIXTURE;
 test.skip(!fixturePath,'requires explicit local synthetic runtime fixture and loopback Next server');
 const runtime='https://elifekh.com',transport='http://127.0.0.1:55474',f=JSON.parse(readFileSync(fixturePath!,'utf8'));
 expect(f.tenantId).toMatch(/^browser-/);
 const guest=await browser.newContext({baseURL:runtime,viewport:{width:1280,height:800},extraHTTPHeaders:{}}),staff=await browser.newContext({baseURL:runtime,extraHTTPHeaders:{}});
 const apiForCookie=(cookie:string)=>playwrightRequest.newContext({baseURL:transport,extraHTTPHeaders:{host:'elifekh.com','x-forwarded-proto':'https',cookie:'auth-session='+cookie,'x-lightops-client':'desktop-pos','x-pos-operator-source':'ACCOUNT',origin:runtime,'sec-fetch-site':'same-origin'}});
 let operatorApi=await apiForCookie(f.ownerCookie);
 await staff.addCookies([{name:'auth-session',value:f.ownerCookie,url:runtime,httpOnly:true,sameSite:'Strict'}]);
 const page=await guest.newPage(),outside:string[]=[],errors:string[]=[];
 const forward=async(r:Route)=>r.fetch({url:transport+new URL(r.request().url()).pathname+new URL(r.request().url()).search,headers:{...await r.request().allHeaders(),host:'elifekh.com','x-forwarded-proto':'https','sec-fetch-site':'same-origin'}});
 await page.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==runtime)return r.abort();return r.fulfill({response:await forward(r)})});
 page.on('request',r=>{if(!r.url().startsWith(runtime)&&!r.url().startsWith('data:'))outside.push(r.url())});page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.goto(runtime+'/tablet?handle='+f.pair.handle+'&code='+f.pair.code);
  await expect(page.locator('body')).toHaveAttribute('data-tablet-document','true');
  expect(await page.evaluate(()=>window.isSecureContext)).toBe(true);
  expect(await guest.cookies()).not.toEqual(expect.arrayContaining([expect.objectContaining({name:'auth-session'})]));
  const pairReply=page.waitForResponse(r=>r.url().endsWith('/api/tablet/pair')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'设备配对',exact:true}).click();const paired=await(await pairReply).json();expect(paired.outcome).toBe('APPROVAL_PENDING');
  await expect(page.getByText('等待负责人核对指纹并批准',{exact:true})).toBeVisible();
  const devGet=await operatorApi.get('/api/tablet-staff/devices?storeCode='+f.storeCode);expect(devGet.status()).toBe(200);const ds=(await devGet.json()).data,d=ds.devices.find((v:any)=>v.id===f.pair.deviceId);
  const approval=await operatorApi.post('/api/tablet-staff/devices/'+d.id+'/actions?storeCode='+f.storeCode,{headers:{'x-tablet-csrf':ds.csrfToken,'sec-fetch-site':'same-origin'},data:{action:'APPROVE',actionKey:crypto.randomUUID(),expectedVersion:d.version,fingerprint:paired.data.fingerprint}});expect(approval.status()).toBe(200);
  const secure=(await guest.cookies()).find(c=>c.name==='__Secure-eshop-tablet')!;expect(secure.httpOnly).toBe(true);expect(secure.secure).toBe(true);expect(secure.path).toBe('/api/tablet');
  await page.reload();await page.getByRole('button',{name:'开始点餐',exact:true}).click();await page.getByRole('button',{name:'+ LIVE TEST DISH',exact:true}).first().click();await page.getByRole('button',{name:'核对订单',exact:true}).click();
  await page.getByRole('button',{name:'选择桌台 / 包厢',exact:true}).click();await page.getByRole('button',{name:'LIVE TABLE 1',exact:true}).click();
  let posts=0,saved:any;await page.route('**/api/tablet/submissions',async r=>{posts++;const response=await forward(r);expect(response.status()).toBe(201);saved=(await response.json()).data;await r.abort('failed')});
  await page.getByRole('button',{name:'提交到 LIVE TABLE 1',exact:true}).click();await expect(page.getByText('暂时无法确认结果',{exact:true})).toBeVisible();expect(posts).toBe(1);
  await page.reload();await expect(page.getByText('暂时无法确认结果',{exact:true})).toBeVisible();await page.getByRole('button',{name:'查询原提交',exact:true}).click();await expect(page.getByText('点餐已送达',{exact:true})).toBeVisible();expect(posts).toBe(1);
  const open=await operatorApi.post('/api/dine-in/sessions?storeCode='+f.storeCode,{data:{tableId:f.tableId,guestCount:2,requestKey:crypto.randomUUID()}});expect(open.status()).toBe(201);const meal=await open.json();
  const summary=await(await operatorApi.get('/api/tablet-staff/submissions?view=summary&storeCode='+f.storeCode)).json();expect(summary.data.pendingCount).toBe(1);
  const row=saved,employee=await staff.newPage();
  await employee.addInitScript(({storeCode})=>{localStorage.setItem('lang','zh');sessionStorage.setItem('cashier:desktopOperatorSelection:'+storeCode,'ACCOUNT');(window as any).tabletBridgeCalls=[];(window as any).eshopDesktopRuntime={isDesktop:true};(window as any).eshopV3Printing={submit:async(intent:unknown)=>{(window as any).tabletBridgeCalls.push(intent);return{status:'CROSSING_UNKNOWN'}}};},{storeCode:f.storeCode});
  await employee.route('**/*',async r=>{const u=new URL(r.request().url());if(u.origin!==runtime)return r.fulfill({status:200,contentType:u.hostname.includes('fonts')?'text/css':'application/javascript',body:''});return r.fulfill({response:await forward(r)})});
  let releaseClaim:()=>void=()=>{},claimed=false;const claimBarrier=new Promise<void>(r=>releaseClaim=r);
  await employee.route('**/kitchen/claim?*',async r=>{const response=await forward(r);expect(response.status()).toBe(200);claimed=true;await claimBarrier;await r.fulfill({response})});
  await employee.goto(runtime+'/desktop/dine-in?storeCode='+f.storeCode+'&from=desktop&tablet=pending');
  await employee.getByRole('button',{name:/LIVE TABLE 1 · 12.35 USD/}).click();const confirm=employee.getByRole('dialog',{name:'核对平板请求'});await confirm.getByRole('checkbox').check();await confirm.getByRole('button',{name:'确认整单接单',exact:true}).click();await expect.poll(()=>claimed).toBe(true);
  // The real server has committed acceptance AND claim. Only the final native
  // bridge is inert; a changed real account must prevent that invocation.
  const cookieB='auth-session='+f.ownerCookie2;await staff.addCookies([{name:'auth-session',value:f.ownerCookie2,url:runtime,httpOnly:true,sameSite:'Strict'}]);await operatorApi.dispose();operatorApi=await apiForCookie(f.ownerCookie2);const finalRead=employee.waitForResponse(r=>r.url().includes('/api/tablet-staff/submissions?view=summary')&&r.status()===200);releaseClaim();await finalRead;await employee.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await expect.poll(async()=>{const x=await operatorApi.get('/api/tablet-staff/submissions/'+row.id+'?storeCode='+f.storeCode);return(await x.json()).data.state}).toBe('ACCEPTED');
  const current=await(await operatorApi.get('/api/tablet-staff/submissions/'+row.id+'?storeCode='+f.storeCode)).json();expect(current.data.mealId).toBe(meal.mealId);
  await expect.poll(()=>employee.evaluate(()=>(window as any).tabletBridgeCalls.length)).toBe(0);
  const after=await(await operatorApi.get('/api/tablet-staff/submissions?view=summary&storeCode='+f.storeCode)).json();expect(after.data.pendingCount).toBe(0);expect(after.data.noticeAttentionCount).toBe(1);
  const notices=await(await operatorApi.get('/api/tablet-staff/submissions?view=accepted-notice&storeCode='+f.storeCode)).json();expect(notices.data.items[0].batchId).toBe(current.data.batchId);
  await employee.reload();await expect(employee.getByRole('heading',{name:'平板待确认 / Tablet requests',exact:true})).toBeVisible();expect(await employee.evaluate(()=>(window as any).tabletBridgeCalls.length)).toBe(0);await employee.close();
  await page.getByRole('main').getByRole('button',{name:'服务员交接',exact:true}).click();await page.getByLabel('门店交接码',{exact:true}).fill('38290574');await page.getByRole('checkbox').check();await page.getByRole('button',{name:'确认结束本次会话',exact:true}).click();await expect(page.getByRole('button',{name:'开始点餐',exact:true})).toBeEnabled();
  const persisted=await(await operatorApi.get('/api/tablet-staff/submissions/'+row.id+'?storeCode='+f.storeCode)).json();expect(persisted.data.state).toBe('ACCEPTED');expect(posts).toBe(1);
  // A second guest on the same reusable tablet adds a distinct batch. A fresh
  // employee confirmation invokes the inert bridge once; UNKNOWN never retries.
  await page.unroute('**/api/tablet/submissions');await page.getByRole('button',{name:'开始点餐',exact:true}).click();await page.getByRole('button',{name:'+ LIVE TEST DISH',exact:true}).first().click();await page.getByRole('button',{name:'核对订单',exact:true}).click();await page.getByRole('button',{name:'选择桌台 / 包厢',exact:true}).click();await page.getByRole('button',{name:'LIVE TABLE 1',exact:true}).click();await page.getByRole('button',{name:'提交到 LIVE TABLE 1',exact:true}).click();await expect(page.getByText('点餐已送达',{exact:true})).toBeVisible();
  const fresh=await staff.newPage();await fresh.addInitScript(({storeCode})=>{localStorage.setItem('lang','zh');sessionStorage.setItem('cashier:desktopOperatorSelection:'+storeCode,'ACCOUNT');(window as any).tabletBridgeCalls=[];(window as any).eshopDesktopRuntime={isDesktop:true};(window as any).eshopV3Printing={submit:async(intent:unknown)=>{(window as any).tabletBridgeCalls.push(intent);return{status:'CROSSING_UNKNOWN'}}};},{storeCode:f.storeCode});await fresh.route('**/*',async r=>{if(new URL(r.request().url()).origin!==runtime)return r.fulfill({status:200,contentType:'application/javascript',body:''});return r.fulfill({response:await forward(r)})});await fresh.goto(runtime+'/desktop/dine-in?storeCode='+f.storeCode+'&from=desktop&tablet=pending');await fresh.getByRole('button',{name:/LIVE TABLE 1 · 12.35 USD/}).click();const second=fresh.getByRole('dialog',{name:'核对平板请求'});await second.getByRole('button',{name:'确认整单接单',exact:true}).click();await expect.poll(()=>fresh.evaluate(()=>(window as any).tabletBridgeCalls.length),{timeout:15000}).toBe(1);
  await expect.poll(async()=>{const {meal:bill}=await(await operatorApi.get('/api/dine-in/sessions/'+meal.mealId+'?storeCode='+f.storeCode)).json();return bill.batches.at(-1).notice.reportedOutcome}).toBe('CROSSING_UNKNOWN');const {meal:bill}=await(await operatorApi.get('/api/dine-in/sessions/'+meal.mealId+'?storeCode='+f.storeCode)).json();expect(bill.unpaidAmount).toBe('24.70');expect(bill.batches.filter((x:any)=>x.kind==='ORDER').map((x:any)=>x.seq)).toEqual([1,2]);expect(bill.batches[0].notice.reportedOutcome).toBe(null);expect(bill.batches[0].notice.status).toBe('UNKNOWN');await fresh.reload();await expect(fresh.getByRole('heading',{name:'平板待确认 / Tablet requests',exact:true})).toBeVisible();expect(await fresh.evaluate(()=>(window as any).tabletBridgeCalls.length)).toBe(0);await fresh.close();
  await page.screenshot({path:test.info().outputPath('actual-tablet-next-root.png')});expect(errors).toEqual([]);expect(outside).toEqual([]);
 }finally{await guest.close();await staff.close();await operatorApi.dispose()}
});


test('V2 store-code setup recovers a saved approval after response loss and serializes browser tabs', async ({ browser }) => {
    const fixture = process.env.TABLET_RUNTIME_FIXTURE;
    test.skip(!fixture, 'requires explicit local synthetic runtime fixture and loopback Next server');
    const f = JSON.parse(readFileSync(fixture!, 'utf8'));
    expect(f.tenantId).toMatch(/^browser-/);
    const runtime = 'https://elifekh.com', transport = 'http://127.0.0.1:55474';
    const guest = await browser.newContext({ extraHTTPHeaders: {} });
    const operator = await playwrightRequest.newContext({ baseURL: transport, extraHTTPHeaders: {
        host: 'elifekh.com', 'x-forwarded-proto': 'https', origin: runtime, 'sec-fetch-site': 'same-origin',
        cookie: 'auth-session=' + f.ownerCookie, 'x-pos-operator-source': 'ACCOUNT',
    } });
    let release = () => {};
    const pause = new Promise<void>(resolve => { release = resolve; });
    const replies: { deviceId: string; fingerprint: string }[] = [];
    try {
        await guest.route('**/*', async route => {
            const request = route.request(), url = new URL(request.url());
            if (url.origin !== runtime) return route.abort();
            const response = await route.fetch({ url: transport + url.pathname + url.search, headers: {
                ...await request.allHeaders(), host: 'elifekh.com', 'x-forwarded-proto': 'https', 'sec-fetch-site': 'same-origin',
            } });
            if (url.pathname === '/api/tablet/pair' && request.method() === 'POST' && 'storeCode' in request.postDataJSON()) {
                expect(response.status()).toBe(201);
                replies.push((await response.json()).data);
                if (replies.length === 1) { await pause; return route.abort(); }
            }
            await route.fulfill({ response });
        });
        const scoped = '?storeCode=' + encodeURIComponent(f.storeCode);
        const deviceList = await (await operator.get('/api/tablet-staff/devices' + scoped)).json();
        const invitation = await operator.post('/api/tablet-staff/devices' + scoped, {
            headers: { 'x-tablet-csrf': deviceList.data.csrfToken }, data: { name: 'SYNTHETIC MIXED ENTRY' },
        });
        expect(invitation.status()).toBe(201);
        const { handle, code } = (await invitation.json()).data;
        const first = await guest.newPage(), second = await guest.newPage();
        await Promise.all([first.goto(runtime + '/tablet'), second.goto(runtime + '/tablet#' + new URLSearchParams({ handle, code }))]);
        await first.getByLabel('门店码').fill(f.storeCode);
        await second.getByLabel('门店码').fill(f.storeCode);
        await first.getByRole('button', { name: '申请绑定' }).click();
        await expect.poll(() => replies.length).toBe(1);
        await second.getByRole('button', { name: '设备配对', exact: true }).click();
        await expect(second.getByRole('alert').filter({ hasText: '另一个标签页正在申请配对' })).toBeVisible();
        expect(replies).toHaveLength(1);
        release();
        await expect(first.getByRole('alert').filter({ hasText: /无法|未知|核对/ })).toBeVisible();
        const blockedInvite = second.waitForResponse(response => response.url().endsWith('/api/tablet/pair') && response.status() === 409);
        await second.getByRole('button', { name: '设备配对', exact: true }).click();
        expect((await (await blockedInvite).json()).data.code).toBe('PAIRING_ALREADY_BOUND');
        await second.getByRole('button', { name: '申请绑定' }).click();
        await expect(second.getByText(replies[0].fingerprint, { exact: true })).toBeVisible();
        expect(replies).toEqual([replies[0], replies[0]]);

        const path = '/api/tablet-staff/devices?storeCode=' + encodeURIComponent(f.storeCode);
        const devices = await (await operator.get(path)).json();
        const pending = devices.data.devices.filter((device: { id: string; claimFingerprint: string }) => device.claimFingerprint === replies[0].fingerprint);
        expect(pending).toHaveLength(1);
        expect(pending[0]).toMatchObject({ id: replies[0].deviceId, status: 'APPROVAL_PENDING' });
        const approval = await operator.post('/api/tablet-staff/devices/' + pending[0].id + '/actions?storeCode=' + encodeURIComponent(f.storeCode), {
            headers: { 'x-tablet-csrf': devices.data.csrfToken }, data: {
                actionKey: crypto.randomUUID(), action: 'APPROVE', expectedVersion: pending[0].version, fingerprint: replies[0].fingerprint,
            },
        });
        expect(approval.status()).toBe(200);
        await first.close();
        await second.reload();
        await second.getByRole('button', { name: '开始点餐', exact: true }).click();
        await expect(second.getByRole('button', { name: '+ LIVE TEST DISH', exact: true }).first()).toBeVisible();
    } finally {
        release();
        await guest.close();
        await operator.dispose();
    }
});

test('V2 actual cashier defers the reminder during search and auto-opens the original vacant table', async ({ browser }) => {
    const fixture = process.env.TABLET_V2_FEATURE_FIXTURE;
    test.skip(!fixture, 'requires a separate synthetic FOOD store on the local Next/PG fixture');
    const f = JSON.parse(readFileSync(fixture!, 'utf8'));
    expect(f.tenantId).toMatch(/^browser-/);
    const runtime = 'https://elifekh.com', transport = 'http://127.0.0.1:55474';
    const staff = await browser.newContext({ extraHTTPHeaders: {} });
    const guest = await browser.newContext({ extraHTTPHeaders: {} });
    const operator = await playwrightRequest.newContext({ baseURL: transport, extraHTTPHeaders: {
        host: 'elifekh.com', 'x-forwarded-proto': 'https', origin: runtime, 'sec-fetch-site': 'same-origin',
        cookie: 'auth-session=' + f.ownerCookie, 'x-lightops-client': 'desktop-pos', 'x-pos-operator-source': 'ACCOUNT',
    } });
    const scoped = '?storeCode=' + encodeURIComponent(f.storeCode);
    const forward = async (route: Route) => {
        const request = route.request(), url = new URL(request.url());
        if (url.origin !== runtime) return route.abort();
        await route.fulfill({ response: await route.fetch({ url: transport + url.pathname + url.search, headers: {
            ...await request.allHeaders(), host: 'elifekh.com', 'x-forwarded-proto': 'https', 'sec-fetch-site': 'same-origin',
        } }) });
    };
    try {
        await staff.addCookies([{ name: 'auth-session', value: f.ownerCookie, url: runtime, httpOnly: true, sameSite: 'Strict' }]);
        const cashier = await staff.newPage();
        await cashier.addInitScript(storeCode => {
            localStorage.setItem('lang', 'zh');
            sessionStorage.setItem('cashier:desktopOperatorSelection:' + storeCode, 'ACCOUNT');
            const bridge = window as any;
            bridge.eshopDesktopRuntime = { isDesktop: true, windowRole: 'employee' };
            bridge.tabletPrintCalls = [];
            bridge.eshopV3Printing = { submit: async (intent: unknown) => {
                bridge.tabletPrintCalls.push(intent);
                return { status: 'CROSSING_UNKNOWN' };
            } };
        }, f.storeCode);
        await cashier.route('**/*', forward);
        await cashier.goto(runtime + '/products');
        await cashier.getByRole('button', { name: /最近添加商品.*查看全部商品/ }).click();
        await cashier.getByRole('button', { name: '本店平板点餐', exact: true }).click();
        const productRule = cashier.getByRole('combobox', { name: 'LIVE TEST DISH平板点餐' });
        await expect(productRule).toHaveValue('AVAILABLE');
        await productRule.selectOption('SOLD_OUT');
        await cashier.getByRole('button', { name: '保存平板点餐设置' }).click();
        await expect(cashier.getByRole('status').filter({ hasText: '已保存本店平板点餐设置' })).toBeVisible();
        const saved = await (await operator.get('/api/tablet-staff/policy' + scoped)).json();
        expect(Object.values(saved.data.productOverrides)).toEqual(['SOLD_OUT']);
        await productRule.selectOption('AVAILABLE');
        const reset = cashier.waitForResponse(response => response.url().includes('/api/tablet-staff/policy') && response.request().method() === 'PATCH');
        await cashier.getByRole('button', { name: '保存平板点餐设置' }).click();
        expect((await reset).ok()).toBe(true);

        await cashier.goto(runtime + '/desktop/pos?mode=pos&lang=zh&storeCode=' + encodeURIComponent(f.storeCode));
        const search = cashier.getByPlaceholder(/按 \/ 快速聚焦/);
        await search.fill('TEST');
        const page = await guest.newPage();
        await page.route('**/*', forward);
        await page.goto(runtime + '/tablet#' + new URLSearchParams({ handle: f.pair.handle, code: f.pair.code }));
        const claimed = page.waitForResponse(response => response.url().endsWith('/api/tablet/pair') && response.status() === 201);
        await page.getByRole('button', { name: '设备配对', exact: true }).click();
        const claim = (await (await claimed).json()).data;
        const devices = await (await operator.get('/api/tablet-staff/devices' + scoped)).json();
        const pending = devices.data.devices.find((device: { id: string }) => device.id === f.pair.deviceId);
        expect(pending).toMatchObject({ status: 'APPROVAL_PENDING', claimFingerprint: claim.fingerprint });
        const approval = await operator.post('/api/tablet-staff/devices/' + pending.id + '/actions' + scoped, {
            headers: { 'x-tablet-csrf': devices.data.csrfToken }, data: {
                actionKey: crypto.randomUUID(), action: 'APPROVE', expectedVersion: pending.version, fingerprint: pending.claimFingerprint,
            },
        });
        expect(approval.ok()).toBe(true);
        await page.getByRole('button', { name: '开始点餐', exact: true }).click();
        await page.getByRole('button', { name: '+ LIVE TEST DISH', exact: true }).first().click();
        await page.getByRole('button', { name: '核对订单', exact: true }).click();
        await page.getByRole('button', { name: '选择桌台 / 包厢', exact: true }).click();
        await page.getByRole('button', { name: 'LIVE TABLE 1', exact: true }).click();
        const received = page.waitForResponse(response => response.url().endsWith('/api/tablet/submissions') && response.status() === 201);
        await page.getByRole('button', { name: '提交到 LIVE TABLE 1', exact: true }).click();
        const order = (await (await received).json()).data;

        await cashier.bringToFront();
        const card = cashier.getByRole('dialog', { name: '核对平板请求', exact: true });
        const badge = cashier.locator('details[aria-label="平板点餐"]');
        await expect(badge).toBeVisible();
        await expect(search).toBeFocused();
        await expect(card).toHaveCount(0);
        await search.blur();
        await cashier.evaluate(() => window.dispatchEvent(new Event('focus')));
        await expect(card.getByRole('spinbutton', { name: '开台人数' })).toHaveValue('2');
        await expect(cashier.locator('[inert] input[aria-label="Scanner input"]')).toHaveCount(1);
        await cashier.keyboard.press('/');
        await expect(search).not.toBeFocused();
        const acceptedResponse = cashier.waitForResponse(response => response.url().includes('/accept?') && response.status() === 200);
        await card.getByRole('button', { name: '确认整单接单', exact: true }).click();
        const accepted = await (await acceptedResponse).json();
        expect(accepted.outcome).toBe('ACCEPTED');
        expect(accepted.data.receipt).toMatchObject({ id: order.id, tableId: f.tableId });
        expect(accepted.data.batch.meal.guestCount).toBe(2);
        await expect.poll(() => cashier.evaluate(() => (window as any).tabletPrintCalls.length)).toBe(1);
        const persisted = await (await operator.get('/api/tablet-staff/submissions/' + order.id + scoped)).json();
        expect(persisted.data).toMatchObject({ state: 'ACCEPTED', mealId: accepted.data.receipt.mealId, batchId: accepted.data.receipt.batchId });
    } finally {
        await staff.close();
        await guest.close();
        await operator.dispose();
    }
});

test('V2 selects the oldest new order and opens a vacant table with one confirmation', async ({ page }) => {
    const row = { id: 'first', tableId: 'table', tableName: '1', deviceId: 'device', deviceName: 'TABLET', deviceStatus: 'ACTIVE',
        observedMealId: null, ownershipAckRequired: true, state: 'PENDING', payloadHash: 'fixed',
        receivedAt: new Date().toISOString(), overdueAt: new Date(Date.now() + 900000).toISOString(),
        quote: { total: '12.35', lines: [{ displayName: 'TEST DISH', quantity: 1, lineAmount: '12.35' }] } };
    let sent: Record<string, unknown> | undefined;
    let returns = 0, returnReason = '';
    await harness(page, async route => {
        const url = new URL(route.request().url());
        if (url.searchParams.get('view') === 'summary') return route.fulfill({ json: pairingEnvelope({
            pendingCount: 2, configured: true, tabletOrderingEnabled: true, operatorContext: 'owner',
            csrfToken: 'test', serverNow: new Date().toISOString(), oldestReceivedAt: row.receivedAt,
        }) });
        if (url.pathname.endsWith('/accept')) {
            sent = route.request().postDataJSON();
            return route.fulfill({ json: pairingEnvelope({
                attemptId: sent?.attemptId, operatorContext: 'owner',
                receipt: { id: row.id, payloadHash: row.payloadHash, tableId: row.tableId, mealId: 'opened', batchId: 'batch' },
                batch: { batchId: 'batch', replayed: false, meal: { mealId: 'opened', table: { id: 'table' } } },
            }, 'ACCEPTED') });
        }
        if (url.pathname.endsWith('/second/reject')) {
            returns++;
            returnReason = route.request().postDataJSON().reason;
            return route.fulfill({ json: pairingEnvelope({ id: 'second' }, 'REJECTED') });
        }
        if (url.pathname.endsWith('/first')) return route.fulfill({ json: pairingEnvelope(row) });
        if (url.pathname.endsWith('/second')) return route.fulfill({ json: pairingEnvelope({ ...row, id: 'second', tableName: '2' }) });
        return route.fulfill({ json: pairingEnvelope({ items: [row, { ...row, id: 'second', tableName: '2' }], nextCursor: null }) });
    });
    await page.goto('/?mode=panel&vacant=1&next=1');
    const popup = page.getByRole('dialog', { name: '核对平板请求' });
    await expect(popup.getByText('1 · TABLET', { exact: true })).toBeVisible();
    const bounds = (await popup.boundingBox())!;
    expect(bounds.width).toBeLessThanOrEqual(540);
    expect(bounds.x + bounds.width / 2).toBeCloseTo(page.viewportSize()!.width / 2, 0);
    await popup.screenshot({ path: test.info().outputPath('tablet-order-card.png') });
    await page.keyboard.press('Shift+Tab');
    await expect(popup.getByRole('button', { name: '确认整单接单' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(popup.getByRole('spinbutton', { name: '开台人数' })).toBeFocused();
    await expect(popup.getByText('TEST DISH')).toBeVisible();
    await expect(popup.getByText('× 1')).toBeVisible();
    await expect(popup.getByLabel('退回原因')).toHaveCount(0);
    await popup.getByRole('button', { name: '退回', exact: true }).click();
    await expect(popup.getByLabel('退回原因')).toBeFocused();
    await expect(popup.getByRole('button', { name: '整单退回' })).toBeDisabled();
    await popup.getByRole('button', { name: '返回', exact: true }).click();
    await expect(popup.getByLabel('退回原因')).toHaveCount(0);
    await popup.getByRole('button', { name: '稍后处理', exact: true }).click();
    await expect(popup).toHaveCount(0);
    expect(sent).toBeUndefined();
    await page.getByRole('button', { name: /^1 · 12.35 USD/ }).click();
    await expect(popup.getByRole('spinbutton', { name: '开台人数' })).toHaveValue('2');
    await expect(popup.getByRole('checkbox')).toHaveCount(0);
    await popup.getByRole('button', { name: '确认整单接单' }).click();
    await expect.poll(() => sent?.autoOpen).toEqual({ tableId: 'table', guestCount: 2 });
    await expect.poll(() => page.evaluate(() => (window as any).tabletCallbacks)).toBe(1);
    await page.getByRole('button', { name: /^2 · 12.35 USD/ }).click();
    await popup.getByRole('button', { name: '退回', exact: true }).click();
    const reason = popup.getByLabel('退回原因');
    await reason.fill('菜品售罄\n和顾客确认');
    const reasonText = await reason.inputValue();
    expect(reasonText).not.toContain('\n');
    await popup.getByRole('button', { name: '整单退回' }).click();
    await expect(popup).toHaveCount(0);
    expect(returns).toBe(1);
    expect(returnReason).toBe(reasonText);
    expect(await page.evaluate(() => (window as any).tabletCallbacks)).toBe(1);
});

test('owner only reconciles matching committed device receipts, never resends an action', async ({ page }) => {
    const sources = [pairingHandle, '11234567-89ab-4def-8123-456789abcdef', '21234567-89ab-4def-8123-456789abcdef'];
    const replies = new Map<string, object>();
    const lookedUp = new Set<string>();
    let releaseReceipts = () => {};
    const receiptBarrier = new Promise<void>(resolve => { releaseReceipts = resolve; });
    let writes = 0;
    let deviceReads = 0;
    await harness(page, async route => {
        const uri = new URL(route.request().url());
        if (route.request().method() !== 'GET') {
            writes++;
            return route.abort();
        }
        if (uri.pathname.endsWith('/devices')) {
            deviceReads++;
            return route.fulfill({ json: pairingEnvelope({
            devices: sources.map((id, index) => ({ id, name: '平板 ' + index,
                status: index === 0 && lookedUp.size === 0 ? 'APPROVAL_PENDING' : 'ACTIVE', pendingCount: 0,
                currentSessionId: id, sessionSeq: '1', sessionState: 'IDLE', credentialExpiresAt: '2099-01-01',
                version: lookedUp.size === 0 ? 'before' : 'after' })),
            role: 'OWNER', operatorSource: 'ACCOUNT', csrfToken: 'test',
        }) });
        }
        if (uri.pathname.endsWith('/policy')) return route.fulfill({ json: pairingEnvelope({
            entryEnabled: true, acceptanceEnabled: true, codeVersion: 0, hasCode: false, version: '1',
        }) });
        const key = uri.searchParams.get('receiptKey') ?? '';
        lookedUp.add(key);
        await receiptBarrier;
        const receipt = replies.get(key);
        return route.fulfill({ json: pairingEnvelope(receipt ?? null, receipt ? 'RECEIPT' : 'MISSING') });
    });
    const pending = await page.evaluate(async ids => {
        const ledger = (window as any).tabletStaffLedger;
        return Promise.all(ids.map(async target => {
            const body = { actionKey: crypto.randomUUID(), action: 'APPROVE', expectedVersion: 'fixture', fingerprint: 'ABC' };
            const intent = { ...ledger.newIntent('TEST', target, `devices/${target}/actions`, 'DEVICE_ACTION', body), phase: 'UNKNOWN' };
            await ledger.persistIntent(intent);
            return { body, target };
        }));
    }, sources);
    pending.slice(0, 2).forEach(({ body, target }, i) => replies.set(body.actionKey, {
        kind: 'DEVICE_ACTION', deviceId: target, targetId: target, action: body.action, actionKey: body.actionKey,
        resolutionRequestHash: createHash('sha256').update(canonical(i ? { ...body, fingerprint: 'MISMATCH' } : body)).digest('hex'),
    }));
    await page.goto('/?mode=devices');
    await expect.poll(() => lookedUp.size).toBe(3);
    await page.getByRole('button', { name: '核对并批准' }).click();
    await page.getByLabel('平板上显示的指纹').fill('ABC');
    releaseReceipts();
    const phases = () => page.evaluate(async () => Object.fromEntries(
        (await (window as any).tabletStaffLedger.intents('TEST')).map((intent: any) => [intent.target, intent.phase])));
    await expect.poll(phases).toEqual({ [sources[0]]: 'DONE', [sources[1]]: 'UNKNOWN', [sources[2]]: 'UNKNOWN' });
    expect(deviceReads).toBe(2);
    await expect(page.getByRole('heading', { name: '平板 0 已绑定' })).toBeVisible();
    await page.getByRole('button', { name: '批准平板', exact: true }).click();
    await expect(page.getByText('设备状态已变化，请核对列表再操作。')).toHaveCount(1);
    const todo = page.getByText('有平板操作需要核对 · 查看待办', { exact: true });
    await expect(todo).toBeVisible();
    await expect(page.getByText('平板 0 · 设备操作待核对')).toHaveCount(0);
    await todo.click();
    await expect(page.getByText('平板 1 · 设备操作待核对')).toBeVisible();
    await expect(page.getByText('平板 2 · 设备操作待核对')).toBeVisible();
    await expect(page.getByText(new RegExp('DEVICE_ACTION.*' + sources[1]))).toBeHidden();
    await page.getByText('平板 1 · 设备操作待核对').locator('..').getByText('技术详情', { exact: true }).click();
    await expect(page.getByText(new RegExp('DEVICE_ACTION.*' + sources[1]))).toBeVisible();
    expect(writes).toBe(0);
});

test('V2 automatic card recovers a failed detail read and advances when the first request leaves the queue', async ({ page }) => {
    const receivedAt = new Date().toISOString();
    const first = { id: 'first', tableId: 'table', tableName: 'First', state: 'PENDING', receivedAt, quote: { total: '2.00', lines: [] } };
    const second = { ...first, id: 'second', tableName: 'Second' };
    let rows = [first, second], reads = 0;
    await harness(page, async route => {
        const url = new URL(route.request().url());
        if (url.searchParams.get('view') === 'summary') return route.fulfill({ json: pairingEnvelope({
            pendingCount: rows.length, revision: rows.map(row => row.id).join(','), configured: true,
            tabletOrderingEnabled: true, operatorContext: 'owner', csrfToken: 'test', serverNow: receivedAt, oldestReceivedAt: receivedAt,
        }) });
        if (url.pathname.endsWith('/first')) {
            if (++reads === 1) return route.fulfill({ status: 503, json: pairingEnvelope({ code: 'UNKNOWN' }, 'UNKNOWN') });
            return route.fulfill({ json: pairingEnvelope(first) });
        }
        if (url.pathname.endsWith('/second')) return route.fulfill({ json: pairingEnvelope(second) });
        return route.fulfill({ json: pairingEnvelope({ items: rows, nextCursor: null }) });
    });
    await page.goto('/?mode=panel&next=1');
    const popup = page.getByRole('dialog', { name: '核对平板请求' });
    await expect(page.getByRole('alert')).toBeVisible();
    await page.getByRole('button', { name: '刷新', exact: true }).click();
    await expect(popup.getByRole('heading')).toHaveText('First · 点餐平板');
    rows = [second];
    await expect(popup.getByRole('heading')).toHaveText('Second · 点餐平板', { timeout: 20000 });
});

test('staff strict ledger prevents a second window from resending an UNKNOWN acceptance',async({page})=>{
 let posts=0;const api=async(r:Route)=>{if(r.request().method()==='POST')posts++;await r.abort('failed')};await harness(page,api);const other=await page.context().newPage();await harness(other,api);
 const first=await page.evaluate(async()=>{const l=(window as any).tabletStaffLedger,i=l.newIntent('TEST','original-request','submissions/original-request/accept','ACCEPT',{attemptId:crypto.randomUUID(),payloadHash:'same',mealId:'same'});try{await l.withStaffLock('TEST',()=>l.sendIntent(i,'synthetic'))}catch{}return (await l.intents('TEST')).find((x:any)=>x.id===i.id).phase});expect(first).toBe('UNKNOWN');
 const blocked=await other.evaluate(async()=>{const l=(window as any).tabletStaffLedger;try{await l.withStaffLock('TEST',()=>l.sendIntent(l.newIntent('TEST','original-request','submissions/original-request/accept','ACCEPT',{attemptId:crypto.randomUUID(),payloadHash:'same',mealId:'same'}),'synthetic'));return false}catch{return true}});expect(blocked).toBe(true);expect(posts).toBe(1);await other.close();
});
test('late pairing response from a previous store is never displayed in the current store', async ({ page }) => {
    let release = () => {};
    let created = false;
    const barrier = new Promise<void>(resolve => { release = resolve; });
    await harness(page, async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.pathname.endsWith('/devices') && request.method() === 'POST') {
            expect(request.headers()['x-tablet-csrf']).toBe('synthetic');
            expect(request.headers()['x-pos-device-token']).toBeUndefined();
            expect(request.headers()['x-lightops-client']).toBeUndefined();
            expect(request.postDataJSON()).toEqual({ name: 'SYNTHETIC' });
            created = true;
            await barrier;
            return route.fulfill({ json: { protocol: 1, outcome: 'DEVICE_CREATED', data: { deviceId: pairingHandle, handle: 'SENSITIVE-OLD-STORE', code: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' } } });
        }
        if (url.pathname.endsWith('/devices'))
            return route.fulfill({ json: { protocol: 1, outcome: 'OK', data: { devices: [], role: 'OWNER', operatorSource: 'ACCOUNT', csrfToken: 'synthetic', products: [] } } });
        return route.fulfill({ json: { protocol: 1, outcome: 'OK', data: { entryEnabled: true, acceptanceEnabled: true, hasCode: true, codeVersion: 1, version: '1', productOverrides: {} } } });
    });
    await page.addInitScript(() => localStorage.setItem('cashier:posDeviceToken:TEST', 'must-not-be-sent'));
    await page.goto('/?mode=devices');
    await page.getByRole('button', { name: '添加平板', exact: true }).click();
    await page.getByLabel('平板名称').fill('SYNTHETIC');
    await page.getByRole('button', { name: '生成配对码' }).click();
    await expect.poll(() => created).toBe(true);
    await page.getByRole('button', { name: 'Switch store' }).click();
    const sent = page.waitForResponse(response => response.request().method() === 'POST');
    release();
    await sent;
    await expect(page.getByRole('button', { name: '添加平板' })).toBeVisible();
    await expect(page.getByText(/SENSITIVE-OLD-STORE|ABCDEFGHIJKLMNOPQRSTUVWXYZ/)).toHaveCount(0);
});

test('configured with zero work stays out of cashier; new work appears and clears after resolution', async ({ page }) => {
    let pendingCount = 0;
    let reads = 0;
    await harness(page, async route => {
        reads++;
        return route.fulfill({ json: { protocol: 1, outcome: 'OK', data: {
            configured: true, pendingCount, overdueCount: 0, noticeUnsentCount: 0, noticeAttentionCount: 0,
            revision: String(pendingCount), csrfToken: 'synthetic',
        } } });
    });
    await page.goto('/?mode=summary');
    await expect.poll(() => reads).toBeGreaterThan(0);
    await expect(page.locator('summary')).toHaveCount(0);
    pendingCount = 2;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByText('平板点餐 · 2')).toBeVisible();
    pendingCount = 0;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(page.getByText('平板点餐 · 2')).toHaveCount(0);
});

test('summary background interval, failure backoff and unmount cancellation follow the read-only contract',async({page})=>{
 const clockStart=new Date();await page.clock.install({time:clockStart});await page.clock.pauseAt(new Date(clockStart.getTime()+1000));let reads=0,fail=false;await harness(page,async r=>{reads++;if(fail)return r.abort('failed');return r.fulfill({json:{protocol:1,outcome:'OK',data:{pendingCount:2,overdueCount:0,noticeUnsentCount:0,noticeAttentionCount:0,revision:'two',configured:true,csrfToken:'synthetic',serverNow:new Date().toISOString(),oldestReceivedAt:null}}})});await page.goto('/?mode=summary');await page.getByText('平板点餐 · 2', { exact: true }).click();const initial=reads;
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))});await page.clock.runFor(14999);expect(reads).toBe(initial);await page.clock.runFor(1);await expect.poll(()=>reads).toBe(initial+1);fail=true;await page.clock.runFor(15000);await expect.poll(()=>reads).toBe(initial+2);await expect(page.getByText('提醒数据可能过期，请刷新或进入待确认区核对。')).toBeVisible();await expect(page.getByText('平板点餐 · 2')).toBeVisible();await page.clock.runFor(29999);expect(reads).toBe(initial+2);await page.clock.runFor(1);await expect.poll(()=>reads).toBe(initial+3);
 await page.evaluate(()=>(window as any).tabletUnmount());const stopped=reads;await page.clock.runFor(120000);expect(reads).toBe(stopped)
});

test('print effect capability is rechecked after callback handoff and is denied after actor change or unmount',async({page})=>{
 let actor='A',accepted=false;const row={id:'effect-request',key:'effect-key',payloadHash:'effect-hash',state:'PENDING',tableId:'table',tableName:'1',deviceId:'device',deviceName:'SYNTHETIC',deviceStatus:'ACTIVE',ownershipAckRequired:false,observedMealId:'meal',receivedAt:new Date().toISOString(),overdueAt:new Date(Date.now()+900000).toISOString(),mealId:null,batchId:null,quote:{total:'12.35',lines:[{displayName:'TEST DISH',spec:null,quantity:1,unitPrice:'12.35',lineAmount:'12.35'}]}};
 const envelope=(data:unknown,outcome='OK')=>({protocol:1,outcome,data});
 await harness(page,async r=>{const u=new URL(r.request().url()),p=u.pathname;if(u.searchParams.get('view')==='summary')return r.fulfill({json:envelope({pendingCount:accepted?0:1,overdueCount:0,noticeUnsentCount:accepted?1:0,noticeAttentionCount:0,revision:'effect',configured:true,csrfToken:'synthetic',operatorContext:actor,serverNow:new Date().toISOString(),oldestReceivedAt:null})});if(p.endsWith('/accept')){accepted=true;const body=r.request().postDataJSON();return r.fulfill({json:envelope({attemptId:body.attemptId,operatorContext:actor,receipt:{id:'effect-request',tableId:'table',payloadHash:'effect-hash',mealId:'meal',batchId:'batch'},batch:{batchId:'batch',seq:1,replayed:false,meal:{mealId:'meal',table:{id:'table'}}}},'ACCEPTED')})}if(p.endsWith('/effect-request'))return r.fulfill({json:envelope(row)});return r.fulfill({json:envelope({items:accepted?[]:[row],nextCursor:null})})});
 await page.goto('/?mode=panel');await page.getByRole('button',{name:/1 · 12.35 USD/}).click();await expect(page.getByRole('checkbox')).toHaveCount(0);await page.getByRole('button',{name:'确认整单接单',exact:true}).click();await expect.poll(()=>page.evaluate(()=>(window as any).tabletCallbacks)).toBe(1);
 expect(await page.evaluate(()=>(window as any).tabletEffectGuard())).toBe(true);
 await page.getByRole('button', { name: '厨房恢复', exact: true }).click();
 expect(await page.evaluate(()=>(window as any).tabletEffectGuard())).toBe(true);
 actor='B';expect(await page.evaluate(()=>(window as any).tabletEffectGuard())).toBe(false);actor='A';
 await page.evaluate(()=>(window as any).tabletSetOpen(false));
 await expect.poll(() => page.evaluate(()=>(window as any).tabletEffectGuard())).toBe(false);
 await page.evaluate(()=>(window as any).tabletUnmount());
 expect(await page.evaluate(()=>(window as any).tabletEffectGuard())).toBe(false);
});

async function longMenuApi(preboundTableId: string | null = null) {
 let started=false,session='01234567-89ab-4def-8123-456789abcdef',seq='1';const envelope=(data:unknown,outcome='OK')=>({protocol:1,outcome,data});
 return async(r:Route)=>{const p=new URL(r.request().url()).pathname;
  if(p==='/api/tablet/bootstrap')return r.fulfill({json:envelope({deviceId:'11234567-89ab-4def-8123-456789abcdef',name:'SYNTHETIC',status:'ACTIVE',storeName:'TEST',sessionId:session,seq,sessionState:started?'IN_USE':'IDLE',preboundTableId,bindingVersion:'1',entryEnabled:true,csrfToken:'test',currentSubmission:null})});
  if(p==='/api/tablet/session/start'){started=true;return r.fulfill({json:envelope({sessionId:session,seq})})}
  if(p==='/api/tablet/menu')return r.fulfill({json:envelope({catalogRevision:'long-menu',categories:Array.from({length:16},(_,c)=>({id:'c'+c,name:'Category '+c,products:Array.from({length:8},(_,i)=>({id:'dish-'+c+'-'+i,name:'DISH '+c+'-'+i,description:'SYNTHETIC',spec:null,imageUrl:null,unitPrice:'12.35',state:'AVAILABLE',quoteToken:'synthetic'}))}))})});
  if(p==='/api/tablet/tables')return r.fulfill({json:envelope({tables:[{id:'hall',name:'HALL TABLE',areaKind:'HALL'},{id:'room',name:'ROOM TABLE',areaKind:'ROOM'}],locked:false})});
  if(p==='/api/tablet/table-resolution'){const room=r.request().postDataJSON().tableId==='room';return r.fulfill({json:envelope({table:{id:room?'room':'hall',name:room?'ROOM TABLE':'HALL TABLE',areaKind:room?'ROOM':'HALL'},context:Buffer.from(JSON.stringify({value:{observedMealId:null,endedCount:'0'}})).toString('base64url')+'.synthetic'})})}
  if(p==='/api/tablet/handoff/verify')return r.fulfill({json:envelope({expiresInSeconds:60})});
  if(p==='/api/tablet/session/end'){const body=r.request().postDataJSON();started=false;session='21234567-89ab-4def-8123-456789abcdef';seq='2';return r.fulfill({json:envelope({oldSessionId:body.sessionId,resolutionKey:body.resolutionKey},'SESSION_ENDED')})}
  return r.abort();
 }
}

test('disabled handoff shows owner instructions and preserves the guest draft without ending the session', async ({ page }) => {
    const fallback = await longMenuApi('hall');
    let verifications = 0, ends = 0;
    await harness(page, async route => {
        const path = new URL(route.request().url()).pathname;
        if (path.endsWith('/handoff/verify')) {
            verifications++;
            return route.fulfill({ status: 403, json: pairingEnvelope({ code: 'HANDOFF_UNAVAILABLE' }, 'UNKNOWN') });
        }
        if (path.endsWith('/session/end')) ends++;
        return fallback(route);
    });
    await page.goto('/tablet');
    await page.getByRole('button', { name: '开始点餐' }).click();
    await page.getByRole('button', { name: '+ DISH 0-0', exact: true }).first().click();
    await page.getByRole('button', { name: '服务员交接', exact: true }).click();
    const handoff = page.getByRole('dialog', { name: '服务员交接', exact: true });
    await expect(handoff.getByText('服务员已锁定桌台；请在收银端修改。')).toBeVisible();
    const confirm = handoff.getByRole('button', { name: '确认结束本次会话' });
    await handoff.getByLabel('门店交接码').fill('000');
    await expect(confirm).toBeDisabled();
    await handoff.getByRole('checkbox').check();
    await confirm.click();
    await expect(handoff.getByRole('alert')).toHaveText('交接已停用，请联系老板在平板设备管理中设置新交接码。');
    await handoff.screenshot({ path: test.info().outputPath('tablet-handoff-disabled.png') });
    expect(verifications).toBe(1);
    expect(ends).toBe(0);
    await handoff.getByRole('button', { name: '关闭' }).click();
    await expect(page.getByRole('button', { name: '核对订单' })).toBeEnabled();
});
for(const viewport of [{width:1024,height:600},{width:1920,height:1200}])test(`V2.3 ${viewport.width}x${viewport.height}: 16 categories, picker reset, rotation and new-session scroll reset`,async({page})=>{
 await page.setViewportSize(viewport);await harness(page,await longMenuApi());await page.goto('/?mode=app');await page.getByRole('button',{name:'开始点餐',exact:true}).click();const nav=page.getByRole('navigation',{name:'菜单',exact:true});await nav.getByRole('button',{name:'Category 15',exact:true}).click();const catalog=page.locator('[class*="catalog"]').first();await expect.poll(()=>catalog.evaluate(e=>e.scrollTop)).toBeGreaterThan(0);const footer=page.getByRole('button',{name:'核对订单',exact:true});const box=await footer.boundingBox();expect(box!.y+box!.height).toBeLessThanOrEqual(viewport.height);
 await nav.getByRole('button',{name:'Category 0',exact:true}).click();await page.getByRole('button',{name:'+ DISH 0-0',exact:true}).first().click();await footer.click();await page.getByRole('button',{name:'选择桌台 / 包厢',exact:true}).click();let dialog=page.getByRole('dialog',{name:'选择桌台 / 包厢',exact:true});await dialog.getByRole('button',{name:'包厢',exact:true}).click();await dialog.getByRole('button',{name:'关闭',exact:true}).click();await page.getByRole('button',{name:'选择桌台 / 包厢',exact:true}).click();dialog=page.getByRole('dialog',{name:'选择桌台 / 包厢',exact:true});await expect(dialog.getByRole('button',{name:'大厅',exact:true})).toHaveClass(/selected/);await dialog.getByRole('button',{name:'HALL TABLE',exact:true}).click();const submit=page.getByRole('button',{name:'提交到 HALL TABLE',exact:true});await expect(submit).toBeEnabled();const submitBox=await submit.boundingBox();expect(submitBox!.y+submitBox!.height).toBeLessThanOrEqual(viewport.height);
 await page.setViewportSize({width:600,height:1024});await expect(page.getByText('请横向使用平板；当前点餐内容已保留。',{exact:true})).toBeVisible();await page.setViewportSize(viewport);await expect(submit).toBeEnabled();await expect(page.getByText('$12.35',{exact:true}).first()).toBeVisible();await page.getByRole('button',{name:'返回菜单',exact:true}).click();await nav.getByRole('button',{name:'Category 15',exact:true}).click();await expect.poll(()=>catalog.evaluate(e=>e.scrollTop)).toBeGreaterThan(0);
 await page.getByRole('banner').getByRole('button',{name:'服务员交接',exact:true}).click();await page.getByLabel('门店交接码',{exact:true}).fill('38290574');await page.getByRole('checkbox').check();await page.getByRole('button',{name:'确认结束本次会话',exact:true}).click();await page.getByRole('button',{name:'开始点餐',exact:true}).click();await expect.poll(()=>catalog.evaluate(e=>e.scrollTop)).toBe(0);expect(await nav.evaluate(e=>e.scrollTop)).toBe(0);await expect(page.getByText('请先选择菜品',{exact:true})).toBeVisible();await page.screenshot({path:test.info().outputPath('long-menu-'+viewport.width+'.png')});
});
test('strict IndexedDB write failure disables guest business writes',async({page})=>{
 let posts=0;await page.addInitScript(()=>{const previous=IDBDatabase.prototype.transaction;(IDBDatabase.prototype as any).transaction=function(...args:any[]){if(args[1]==='readwrite')throw new DOMException('SYNTHETIC storage denied','QuotaExceededError');return (previous as any).apply(this,args)}});const api=await longMenuApi();await harness(page,async r=>{if(r.request().method()==='POST')posts++;await api(r)});await page.goto('/?mode=app');await expect(page.getByText('本机安全存储不可用，暂不能提交',{exact:true}).first()).toBeVisible();expect(posts).toBe(0);
});

test('B-1 actual UI/HTTP/PG: staff selects replaced sessions, sees original requests and safely recovers shared tablets',async({browser})=>{
 test.setTimeout(150000);const fixture=process.env.TABLET_RUNTIME_FIXTURE;test.skip(!fixture,'requires explicit local synthetic runtime fixture and loopback Next server');
 const f=JSON.parse(readFileSync(fixture!,'utf8')),runtime='https://elifekh.com',transport='http://127.0.0.1:55474';expect(f.tenantId).toMatch(/^browser-/);
 const staff=await browser.newContext({baseURL:runtime,extraHTTPHeaders:{}});await staff.addCookies([{name:'auth-session',value:f.ownerCookie,url:runtime,httpOnly:true,sameSite:'Strict'}]);
 const employee=await staff.newPage(),operatorApi=await playwrightRequest.newContext({baseURL:transport,extraHTTPHeaders:{host:'elifekh.com','x-forwarded-proto':'https',cookie:'auth-session='+f.ownerCookie,'x-lightops-client':'desktop-pos','x-pos-operator-source':'ACCOUNT',origin:runtime,'sec-fetch-site':'same-origin'}});
 const forward=(r:Route)=>r.fetch({url:transport+new URL(r.request().url()).pathname+new URL(r.request().url()).search,headers:{...r.request().headers(),host:'elifekh.com','x-forwarded-proto':'https','sec-fetch-site':'same-origin'}});
 employee.on('pageerror', error => { throw error; });
 await employee.addInitScript(({storeCode})=>{localStorage.setItem('lang','zh');sessionStorage.setItem('cashier:desktopOperatorSelection:'+storeCode,'ACCOUNT');(window as any).tabletBridgeCalls=[];(window as any).eshopDesktopRuntime={isDesktop:true};(window as any).eshopV3Printing={submit:async()=>{(window as any).tabletBridgeCalls.push('unexpected');return{status:'CROSSING_UNKNOWN'}}}},{storeCode:f.storeCode});
 await employee.route('**/*',async r=>new URL(r.request().url()).origin===runtime?r.fulfill({response:await forward(r)}):r.fulfill({status:200,contentType:'application/javascript',body:''}));
 employee.on('dialog', async dialog => {
  expect(dialog.type()).toBe('confirm');
  await dialog.accept();
 });
 const managerLink = runtime + '/home/computer-client';
 const manager = employee.getByRole('region', { name: '平板点餐设备', exact: true });
 const dineLink = runtime + '/desktop/dine-in?storeCode=' + f.storeCode + '&from=desktop&tablet=pending';
 async function openManager() {
  await employee.goto(managerLink);
  await expect(manager.getByRole('button', { name: '添加平板', exact: true })).toBeEnabled();
 }
 async function add(name: string) {
  if (!employee.url().endsWith('/home/computer-client')) await openManager();
  const response = employee.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/tablet-staff/devices');
  await manager.getByRole('button', { name: '添加平板', exact: true }).click();
  await manager.getByLabel('平板名称').fill(name);
  await manager.getByRole('button', { name: '生成配对码', exact: true }).click();
  const r = await response;
  expect(r.status()).toBe(201);
  await expect(manager.getByText('一次性配对 · 10 分钟有效')).toBeVisible();
  return (await r.json()).data;
 }
 const row = (name: string) => employee.locator('article').filter({ has: employee.getByRole('heading', { name: new RegExp('^' + name + ' (待配对|待审批|已绑定|已停用|已撤销)$') }) });
 async function openAdvanced(scope: Locator) {
  const summary = scope.getByText('高级管理', { exact: true });
  const expanded = await summary.evaluate(element => element.parentElement instanceof HTMLDetailsElement && element.parentElement.open);
  if (!expanded) await summary.click();
 }
 async function approve(pair: any, fingerprint: string) {
  const x = await (await operatorApi.get('/api/tablet-staff/devices?storeCode=' + f.storeCode)).json();
  const device = x.data.devices.find((value: any) => value.id === pair.deviceId);
  const name = device.name as string;
  await manager.getByRole('button', { name: '刷新设备', exact: true }).click();
  await row(name).getByRole('button', { name: '核对并批准', exact: true }).click();
  await manager.getByLabel('平板上显示的指纹').fill(fingerprint);
  await manager.getByRole('button', { name: '批准平板', exact: true }).click();
  await expect(row(name).getByRole('heading', { name: name + ' 已绑定', exact: true })).toBeVisible();
 }
 async function pairGuest(page:Page,pair:any){await page.goto(runtime+'/tablet?handle='+pair.handle+'&code='+pair.code);const reply=page.waitForResponse(r=>r.url().endsWith('/api/tablet/pair')&&r.request().method()==='POST');await page.getByRole('button',{name:'设备配对',exact:true}).click();const claim=await(await reply).json();await approve(pair,claim.data.fingerprint);await page.reload()}
 const readJournal=(page:Page)=>page.evaluate(async()=>new Promise<any>((resolve,reject)=>{const q=indexedDB.open('eshop-tablet-v1',1);q.onsuccess=()=>{const db=q.result,r=db.transaction('journal','readonly').objectStore('journal').get(localStorage.getItem('eshop-tablet-journal')!);r.onsuccess=()=>{resolve(r.result);db.close()};r.onerror=()=>reject(Error('journal read'))}}));
 try{
  await openManager();
  for(const scenario of ['DISABLE_ENABLE_SAVED','DISABLE_ENABLE_END_NOT_SENT','REVOKE_SAVED','DISABLE_ENABLE_REVOKE_REPAIRED','REVOKE_AFTER_LOST_END_REPLY']){
   if (!employee.url().endsWith('/home/computer-client')) await openManager();
   const guest=await browser.newContext({baseURL:runtime,extraHTTPHeaders:{}}),page=await guest.newPage(),name='B1-'+scenario+'-'+crypto.randomUUID().slice(0,8),pair=await add(name);let posts=0,saved:any,blockBootstrapAfterEnd=false;
   await page.route('**/*',async r=>new URL(r.request().url()).origin===runtime?(blockBootstrapAfterEnd&&new URL(r.request().url()).pathname==='/api/tablet/bootstrap'?r.abort():r.fulfill({response:await forward(r)})):r.abort());
   try{
    await pairGuest(page,pair);await page.getByRole('button',{name:'开始点餐',exact:true}).click();
    if(scenario==='DISABLE_ENABLE_END_NOT_SENT'){
     await page.route('**/api/tablet/session/end',async r=>r.abort());await page.getByRole('banner').getByRole('button',{name:'服务员交接',exact:true}).click();await page.getByLabel('门店交接码',{exact:true}).fill('38290574');await page.getByRole('checkbox').check();await page.getByRole('button',{name:'确认结束本次会话',exact:true}).click();await expect(page.getByText('暂时无法确认结果',{exact:true})).toBeVisible();
    }else{
     // Persist the real server request, lose its reply, and hold result queries
     // until the real device barrier has replaced this exact original session.
     await page.route('**/api/tablet/submissions/*',r=>r.abort());await page.route('**/api/tablet/submissions',async r=>{posts++;const response=await forward(r);expect(response.status()).toBe(201);saved=(await response.json()).data;if(scenario==='REVOKE_AFTER_LOST_END_REPLY')await r.fulfill({response});else await r.abort()});
     await page.getByRole('button',{name:'+ LIVE TEST DISH',exact:true}).first().click();await page.getByRole('button',{name:'核对订单',exact:true}).click();await page.getByRole('button',{name:'选择桌台 / 包厢',exact:true}).click();await page.getByRole('button',{name:'LIVE TABLE 1',exact:true}).click();await page.getByRole('button',{name:'提交到 LIVE TABLE 1',exact:true}).click();
     if(scenario==='REVOKE_AFTER_LOST_END_REPLY'){
      await expect(page.getByText('点餐已送达',{exact:true})).toBeVisible();await page.route('**/api/tablet/session/end',async r=>{const response=await forward(r);expect(response.status()).toBe(200);blockBootstrapAfterEnd=true;await r.abort()});
      await page.getByRole('main').getByRole('button',{name:'服务员交接',exact:true}).click();await page.getByLabel('门店交接码',{exact:true}).fill('38290574');await page.getByRole('checkbox').check();await page.getByRole('button',{name:'确认结束本次会话',exact:true}).click();
     }
     await expect(page.getByText('暂时无法确认结果',{exact:true})).toBeVisible();
    }
    const original=await readJournal(page);expect(original.deviceId).toBe(pair.deviceId);expect(original.stage==='UNKNOWN'||original.stage==='SEND_STARTED'||!!original.endIntent).toBe(true);
    if(!['REVOKE_SAVED','REVOKE_AFTER_LOST_END_REPLY'].includes(scenario)){
     await row(name).getByRole('button',{name:'停用',exact:true}).click();
     const disabled = manager.getByText(/^已停用设备/);
     await expect(disabled).toBeVisible();
     if (!(await disabled.evaluate(element => (element.parentElement as HTMLDetailsElement).open))) await disabled.click();
     await row(name).getByRole('button',{name:'启用',exact:true}).click();
     await expect(row(name).getByRole('button',{name:'停用',exact:true})).toBeVisible();
    }
    if(scenario==='REVOKE_AFTER_LOST_END_REPLY'){
     // The successful server END rotated updatedAt. Read the current employee
     // device snapshot before a new revocation; never retry a stale action.
     await manager.getByRole('button',{name:'刷新设备',exact:true}).click();
     await row(name).getByText('高级选项',{exact:true}).click();
     await expect(row(name).getByLabel(name+'核定会话',{exact:true})).not.toHaveValue(original.sessionId+':'+original.seq);
    }
    if(scenario.includes('REVOKE')){
     if (!(await row(name).getByRole('button',{name:'撤销平板',exact:true}).isVisible())) await row(name).getByText('高级选项',{exact:true}).click();
     await row(name).getByRole('button',{name:'撤销平板',exact:true}).click();
     await openAdvanced(manager);
     await expect(row(name).getByRole('heading',{name:name+' 已撤销',exact:true})).toBeVisible();
    }
    let replacement:any;
    if(scenario.endsWith('REPAIRED')){replacement=await add(name+'-replacement');await pairGuest(page,replacement);await expect(page.getByText('暂时无法确认结果',{exact:true})).toBeVisible();expect((await readJournal(page)).sessionId).toBe(original.sessionId);
     const summary=await(await operatorApi.get('/api/tablet-staff/submissions?view=summary&storeCode='+f.storeCode)).json();const rejected=await operatorApi.post('/api/tablet-staff/submissions/'+saved.id+'/reject?storeCode='+f.storeCode,{headers:{'x-tablet-csrf':summary.data.csrfToken},data:{reason:'SYNTHETIC returned while old tablet session unresolved'}});expect(rejected.status()).toBe(200);expect((await rejected.json()).data.state).toBe('REJECTED');expect((await readJournal(page)).sessionId).toBe(original.sessionId)}
    await employee.goto(dineLink);
    const tabletWork = employee.getByRole('dialog', { name: '平板待确认', exact: true });
    const operations = tabletWork.getByRole('button', { name: '桌台预绑定与异常会话', exact: true });
    await operations.click();
    await expect(tabletWork.getByRole('region', { name: '平板待确认', exact: true })).toHaveCount(1);
    await expect(employee.getByRole('button', { name: '添加平板', exact: true })).toHaveCount(0);
    if (!(await row(name).getByLabel(name+'核定会话',{exact:true}).isVisible())) {
     if (scenario.includes('REVOKE')) await openAdvanced(tabletWork);
     else await row(name).getByText('高级选项',{exact:true}).click();
    }
    await row(name).getByLabel(name+'核定会话',{exact:true}).selectOption(original.sessionId+':'+original.seq);
    const reply=employee.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/tablet-staff/devices/'+pair.deviceId+'/resolve-session');await row(name).getByRole('button',{name:'核对并解除异常会话',exact:true}).click();await employee.getByLabel('解除原因').fill('SYNTHETIC verified old session');await employee.getByRole('button',{name:'确认解除会话',exact:true}).click();const receipt=(await(await reply).json()).data;expect(receipt.outcome).toBe('ALREADY_FENCED');expect(receipt.oldSessionId).toBe(original.sessionId);expect(receipt.savedRequests.length).toBe(saved?1:0);
    const visible=employee.getByRole('status',{name:'会话核定回执'}).filter({hasText:original.sessionId.slice(0,8)});await expect(visible).toBeVisible();await expect(visible).toContainText('不要据此重新下同一份菜');if(saved)await expect(visible).toContainText(saved.key);else await expect(visible).toContainText('原会话无已存请求');
    if(scenario.includes('REVOKE')){
     if(replacement){await page.getByRole('button',{name:'重新读取会话',exact:true}).click();await expect(page.getByRole('button',{name:'确认结束本次会话',exact:true})).toHaveCount(0);expect((await readJournal(page)).sessionId).toBe(original.sessionId);await openManager();await row(name+'-replacement').getByText('高级选项',{exact:true}).click();await row(name+'-replacement').getByRole('button',{name:'撤销平板',exact:true}).click();await openAdvanced(manager);await expect(row(name+'-replacement').getByRole('heading',{name:name+'-replacement 已撤销',exact:true})).toBeVisible()}
     // Authorized staff physical browser cleanup occurs ONLY AFTER the exact
     // old-session receipt and preserved requests were inspected above. It is
     // not a product bypass, automatic clearing or a replay of the old order.
     await page.goto('about:blank');blockBootstrapAfterEnd=false;await guest.clearCookies();const cdp=await guest.newCDPSession(page);await cdp.send('Storage.clearDataForOrigin',{origin:runtime,storageTypes:'indexeddb,local_storage'});await cdp.detach();const fresh=await add(name+'-fresh');await pairGuest(page,fresh);await expect(page.getByRole('button',{name:'开始点餐',exact:true})).toBeEnabled();
    }else{
     await page.getByRole('button',{name:'重新读取会话',exact:true}).click();await expect(page.getByText('员工已核定旧会话 / Session reconciled',{exact:true})).toBeVisible();await page.getByRole('button',{name:'确认结束本次会话',exact:true}).click();await expect(page.getByRole('button',{name:'开始点餐',exact:true})).toBeEnabled();
    }
    expect(posts).toBe(saved?1:0);if(saved){const r=await(await operatorApi.get('/api/tablet-staff/submissions/'+saved.id+'?storeCode='+f.storeCode)).json();expect(r.data.state).toBe(scenario.endsWith('REPAIRED')?'REJECTED':'PENDING');expect(r.data.key).toBe(saved.key)}expect(await employee.evaluate(()=>(window as any).tabletBridgeCalls.length)).toBe(0);
   }finally{await guest.close()}
  }
  await employee.screenshot({path:test.info().outputPath('B1-old-session-receipts.png')});
 }finally{await staff.close();await operatorApi.dispose()}
});

test('actual pages keep retail and disabled restaurant workspaces free of tablet controls', async ({ browser }) => {
    const fixture = process.env.TABLET_RUNTIME_FIXTURE;
    test.skip(!fixture, 'requires explicit local synthetic runtime fixture and loopback Next server');
    const { otherStores, tenantId } = JSON.parse(readFileSync(fixture!, 'utf8'));
    expect(tenantId).toMatch(/^browser-/);
    expect(otherStores).toHaveLength(2);
    const runtime = 'https://elifekh.com';
    const transport = 'http://127.0.0.1:55474';
    for (const store of otherStores as { storeCode: string; cookie: string }[]) {
        const restaurant = store.storeCode.startsWith('FOOD');
        const context = await browser.newContext({ extraHTTPHeaders: {} });
        await context.addCookies([{ name: 'auth-session', value: store.cookie, url: runtime, httpOnly: true, sameSite: 'Strict' }]);
        try {
            const page = await context.newPage();
            const tabletReads: string[] = [];
            await page.addInitScript(storeCode => {
                localStorage.setItem('lang', 'zh');
                sessionStorage.setItem('cashier:desktopOperatorSelection:' + storeCode, 'ACCOUNT');
                (window as any).eshopDesktopRuntime = { isDesktop: true };
            }, store.storeCode);
            await page.route('**/*', async route => {
                const request = route.request();
                const url = new URL(request.url());
                if (url.origin !== runtime) return route.abort();
                if (url.pathname.startsWith('/api/tablet-staff/')) tabletReads.push(url.pathname + url.search);
                return route.fulfill({ response: await route.fetch({
                    url: transport + url.pathname + url.search,
                    headers: { ...await request.allHeaders(), host: 'elifekh.com', 'x-forwarded-proto': 'https', 'sec-fetch-site': 'same-origin' },
                }) });
            });

            const eligibility = page.waitForResponse(r => r.url().includes('/api/dine-in/eligibility') && r.ok());
            await page.goto(runtime + '/desktop/dine-in?from=desktop&tablet=pending&storeCode=' + encodeURIComponent(store.storeCode));
            await eligibility;
            await expect(page.locator('[data-dine-in-root]')).toBeVisible();
            if (restaurant) await expect.poll(() => tabletReads.some(path => path.includes('/devices'))).toBe(true);
            await expect(page.getByRole('button', { name: /^平板待确认/ })).toHaveCount(0);
            await expect(page.getByRole('dialog', { name: '平板待确认', exact: true })).toHaveCount(0);
            await expect(page.getByText('平板点餐设备', { exact: true })).toHaveCount(0);

            const cashierEligibility = page.waitForResponse(r => r.url().includes('/api/dine-in/eligibility') && r.ok(), { timeout: 10000 });
            await page.goto(runtime + '/desktop/pos?mode=pos&lang=zh&storeCode=' + encodeURIComponent(store.storeCode));
            await cashierEligibility;
            if (restaurant) await expect.poll(() => tabletReads.filter(path => path.includes('view=summary')).length).toBeGreaterThan(1);
            await expect(page.getByRole('group', { name: '平板点餐', exact: true })).toHaveCount(0);
            await expect(page.locator('details[aria-label="平板点餐"]')).toHaveCount(0);

            const managementEligibility = page.waitForResponse(r => r.url().includes('/api/dine-in/eligibility') && r.ok(), { timeout: 10000 });
            await page.goto(runtime + '/home/computer-client');
            await managementEligibility;
            await expect(page.locator('[data-desktop-activation-pin="owner-entry"]')).toBeVisible();
            if (restaurant) {
                await expect(page.getByRole('button', { name: '添加平板', exact: true })).toBeEnabled();
                await expect(page.getByRole('heading', { name: 'DORMANT TABLET 待配对', exact: true })).toBeVisible();
            } else {
                await expect(page.getByText('平板点餐设备', { exact: true })).toHaveCount(0);
                expect(tabletReads).toHaveLength(0);
            }
        } finally {
            await context.close();
        }
    }
});

test('owner confirmation is required to restore 000 and short custom handoff codes use the existing settings', async ({ page }) => {
    let policy = { entryEnabled: true, acceptanceEnabled: true, handoffMode: 'DISABLED', codeVersion: 1, hasCode: false, version: '4' };
    const writes: Record<string, unknown>[] = [];
    await harness(page, async route => {
        const url = new URL(route.request().url());
        if (url.pathname.endsWith('/devices')) return route.fulfill({ json: pairingEnvelope({
            devices: [], role: 'OWNER', operatorSource: 'ACCOUNT', csrfToken: 'test',
        }) });
        if (route.request().method() !== 'PATCH') return route.fulfill({ json: pairingEnvelope(policy) });
        const body = route.request().postDataJSON();
        writes.push(body);
        const mode = body.restoreDefaultHandoff ? 'DEFAULT' : body.code === null ? 'DISABLED' : 'CUSTOM';
        policy = { ...policy, handoffMode: mode, hasCode: mode !== 'DISABLED', codeVersion: policy.codeVersion + 1,
            version: String(Number(policy.version) + 1) };
        return route.fulfill({ json: pairingEnvelope({ updated: true }) });
    });
    await page.goto('/?mode=devices');
    await page.getByText('高级管理', { exact: true }).click();
    const restore = page.getByRole('button', { name: '恢复默认交接码 000' });
    page.once('dialog', dialog => dialog.dismiss());
    await restore.click();
    expect(writes).toEqual([]);
    page.once('dialog', dialog => dialog.accept());
    await restore.click();
    await expect(page.getByText('默认交接码 000。仅用于结束当前顾客会话。')).toBeVisible();
    expect(writes).toEqual([{ expectedVersion: '4', restoreDefaultHandoff: true }]);
    const code = page.getByLabel('新门店交接码');
    await code.fill('12');
    await expect(page.getByRole('button', { name: '保存设置' })).toBeDisabled();
    await code.fill('123');
    await page.getByRole('button', { name: '保存设置' }).click();
    await expect(page.getByText('已设置自定义交接码。仅用于结束当前顾客会话。')).toBeVisible();
    expect(writes[1]).toEqual({ expectedVersion: '5', entryEnabled: true, acceptanceEnabled: true, code: '123' });
});

test('device fence remains discoverable after UNKNOWN or unread confirmed receipt, including reload', async ({ page }) => {
    await harness(page, async route => {
        const summary = new URL(route.request().url()).searchParams.get('view') === 'summary';
        return route.fulfill({ json: { protocol: 1, outcome: 'OK', data: summary ? {
            configured: false, pendingCount: 0, overdueCount: 0, noticeUnsentCount: 0, noticeAttentionCount: 0,
            revision: 'empty', csrfToken: 'synthetic',
        } : { items: [], nextCursor: null } } });
    });
    await page.goto('/?mode=panel');
    const activity = () => page.evaluate(() => (window as any).tabletActivity);
    await expect.poll(activity).toEqual({ count: 0, unresolved: false });
    const original = await page.evaluate(async () => {
        const ledger = (window as any).tabletStaffLedger;
        const intent = ledger.newIntent('TEST', 'device', 'devices/device/resolve-session', 'SESSION_FENCE',
            { oldSessionId: 'original', seq: '1', resolutionKey: 'key', reason: 'synthetic', checked: true });
        await ledger.persistIntent({ ...intent, phase: 'UNKNOWN' });
        return intent;
    });
    await expect.poll(activity).toEqual({ count: 0, unresolved: true });
    await page.reload();
    await expect.poll(activity).toEqual({ count: 0, unresolved: true });
    const complete = { ...original, phase: 'DONE', result: { data: { oldSessionId: 'original', resolutionKey: 'key' } } };
    await page.evaluate(async row => (window as any).tabletStaffLedger.persistIntent(row), complete);
    await page.reload();
    await expect.poll(activity).toEqual({ count: 0, unresolved: true });
    await page.evaluate(async row => (window as any).tabletStaffLedger.persistIntent(row),
        { ...complete, receiptReviewedAt: new Date().toISOString() });
    await expect.poll(activity).toEqual({ count: 0, unresolved: false });
});
