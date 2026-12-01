import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
const base = 'ddb70b5fa2cac1c9fa3d7c5b47e4d77356e22d1e';
const source = (p: string) => readFileSync(resolve(process.env.TABLET_EXACT_CANDIDATES ?? '.', p), 'utf8');
test('tablet document delegates before merchant cookies, has no merchant SDK/provider and guards client navigation', () => {
    const root = source('app/layout.tsx'), doc = readFileSync('app/tablet/TabletDocument.tsx', 'utf8'), boundary = readFileSync('app/tablet/TabletBoundary.tsx', 'utf8');
    assert.ok(root.indexOf("pathname === '/tablet'") > 0);
    assert.ok(root.indexOf("pathname === '/tablet'") < root.indexOf('const cookieStore'));
    assert.doesNotMatch(doc, /Telegram|TikTok|BottomNav|LangProvider|WorkModeProvider|verifySession|auth-session/);
    assert.match(doc, /data-tablet-document="true"/);
    assert.match(boundary, /window\.location\.replace/);
    assert.match(boundary, /usePathname/);
});
test('security headers are scoped and allow only formal image origins, not arbitrary HTTPS', () => {
    const config = source('next.config.ts');
    for (const p of ['/tablet/:path*', '/api/tablet/:path*', '/api/tablet-staff/:path*'])
        assert.ok(config.includes(p));
    assert.match(config, /camera=\(self\)/);
    assert.match(config, /frame-ancestors 'none'/);
    assert.doesNotMatch(config, /img-src[^;]*https:;|Access-Control-Allow-Origin/);
});
test('old test entries are preserved verbatim as objects and new tests are accurately registered', () => {
    for (const [p, count] of [['scripts/test/manifests/root-core-tests.json', 110], ['scripts/test/manifests/root-integration-tests.json', 31]] as const) {
        const old = JSON.parse(execFileSync('git', ['show', `${base}:${p}`], { encoding: 'utf8' })), next = JSON.parse(source(p));
        assert.deepEqual(next.tests.slice(0, old.tests.length), old.tests);
        // New signed release-baseline successor accepts exactly the current31 manifest; no entries removed or weakened.
        const accepted = JSON.parse(execFileSync('git', ['show', `054b00b75c9776febf029f3026697a0938ed53d7:${p}`], { encoding: 'utf8' }));
        assert.deepEqual(next, accepted);
        assert.equal(next.expectedCount, count);
        assert.equal(next.tests.length, count);
        assert.equal(new Set(next.tests.map((x: {
            file: string;
        }) => x.file)).size, count);
    }
});
test('frozen integration preserves physical bridge count, old local cart identities and sole successor dispatch', () => {
    const old = (p: string) => execFileSync('git', ['show', `${base}:${p}`], { encoding: 'utf8' }), page = source('app/desktop/dine-in/page.tsx');
    for (const pattern of [/bridge\.submit\(/g, /cartKey\.current = ''/g, /newKey\(\)/g])
        assert.equal([...page.matchAll(pattern)].length, [...old('app/desktop/dine-in/page.tsx').matchAll(pattern)].length);
    const p = 'scripts/governance/es-product-category-sort-01-successor.cjs', dispatch = "    if (existsSync(resolve(root, 'docs/freezes/ES-TABLET-ORDER-01-EXACT-SUCCESSOR.json'))) return require('./es-tablet-order-01-successor.cjs').readTabletOrderSuccessor(root)\n";
    assert.equal(source(p).replace(dispatch, ''), old(p));
    const pos = source('app/desktop/pos/page.tsx');
    assert.match(pos, /<UsbCustomerDisplayBridge \/>\s*<DesktopOwnerWebSession \/>/);
});
