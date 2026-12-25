import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
const CORE_ADDITIONS = [
  {
    "file": "tests/fnb-known-oversized.test.ts",
    "lane": "CORE",
    "reason": "Deterministic local coverage for dining print size limits or manual menu request recovery; no database, browser or external service.",
    "dependencyType": "NONE",
    "evidence": "tests/fnb-known-oversized.test.ts:1"
  },
  {
    "file": "tests/fnb-menu-draft.test.ts",
    "lane": "CORE",
    "reason": "Deterministic local coverage for dining print size limits or manual menu request recovery; no database, browser or external service.",
    "dependencyType": "NONE",
    "evidence": "tests/fnb-menu-draft.test.ts:1"
  },
  {
    "file": "tests/fnb-order-ui.test.ts",
    "lane": "CORE",
    "reason": "Exercises dining bill projection, ticket escaping, print ordering and per-dish bundle content with in-process synthetic inputs.",
    "dependencyType": "NONE",
    "evidence": "tests/fnb-order-ui.test.ts:1"
  },
  {
    "file": "tests/fnb-cross-device-inputs.test.cjs",
    "lane": "CORE",
    "reason": "Checks trusted merged cross-device inputs and rejects working-tree and staged tampering using an isolated Git fixture.",
    "dependencyType": "NONE",
    "evidence": "tests/fnb-cross-device-inputs.test.cjs:1"
  },
  {
    "file": "tests/api-version.test.ts",
    "lane": "CORE",
    "reason": "GET /api/version builds its payload from VERCEL env and lib/release/current-release.json only; the test covers SHA normalization, fail-closed file validation, P1 min=null constraint, no-store headers and the no-database static boundary.",
    "dependencyType": "NONE",
    "evidence": "tests/api-version.test.ts:1"
  },
  {
    "file": "tests/dine-in-floor-layout.test.ts",
    "lane": "CORE",
    "reason": "Pure floor plan validation, default layout, wording completeness and read-only source boundaries of ES-DINE-IN-FLOORPLAN-01; no database, browser or external service.",
    "dependencyType": "NONE",
    "evidence": "tests/dine-in-floor-layout.test.ts:1-20"
  }
];
const INTEGRATION_ADDITIONS = [
  {
    "file": "tests/fnb-dining-interaction.test.ts",
    "lane": "INTEGRATION",
    "reason": "Uses an isolated local Chromium instance to exercise dining bill and print recovery interactions with synthetic data.",
    "dependencyType": "LOCAL_RUNTIME_BROWSER",
    "evidence": "tests/fnb-dining-interaction.test.ts:1"
  },
  {
    "file": "tests/dine-in-floor-layout-db.test.ts",
    "lane": "INTEGRATION",
    "reason": "Requires an explicitly disposable loopback PostgreSQL database named dine_in_test_* carrying the ES-DINE-IN-FLOORPLAN-01 migration; exercises the floor layout store and route with concurrent connections.",
    "dependencyType": "POSTGRESQL",
    "evidence": "tests/dine-in-floor-layout-db.test.ts:1-40"
  }
];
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
    const corePath = 'scripts/test/manifests/root-core-tests.json';
    const opsRegistration = '4878b76c7e9007edeb1dc0d1677a116c09df5cef';
    const opsFile = 'tests/ops-desktop-devices-auth.test.ts';
    execFileSync('git', ['merge-base', '--is-ancestor', opsRegistration, 'HEAD']);
    const registered = JSON.parse(execFileSync('git', ['show', `${opsRegistration}:${corePath}`], { encoding: 'utf8' }));
    const preRegistration = JSON.parse(execFileSync('git', ['show', `${opsRegistration}^:${corePath}`], { encoding: 'utf8' }));
    const opsIndex = registered.tests.findIndex((entry: { file: string }) => entry.file === opsFile);
    assert.ok(opsIndex >= 0);
    assert.equal(registered.expectedCount, preRegistration.expectedCount + 1);
    assert.deepEqual({ ...registered, expectedCount: preRegistration.expectedCount,
        tests: registered.tests.filter((entry: { file: string }) => entry.file !== opsFile) }, preRegistration);

    for (const [p, count] of [[corePath, 117], ['scripts/test/manifests/root-integration-tests.json', 33]] as const) {
        const old = JSON.parse(execFileSync('git', ['show', `${base}:${p}`], { encoding: 'utf8' })), next = JSON.parse(source(p));
        const isCore = p === corePath;
        const historicalOrder = isCore ? next.tests.filter((entry: { file: string }) => entry.file !== opsFile) : next.tests;
        assert.deepEqual(historicalOrder.slice(0, old.tests.length), old.tests);
        // Preserve the complete signed release-baseline entries and check the exact new registrations.
        const accepted = JSON.parse(execFileSync('git', ['show', `054b00b75c9776febf029f3026697a0938ed53d7:${p}`], { encoding: 'utf8' }));
        const expectedTests = [...accepted.tests, ...(isCore ? CORE_ADDITIONS : INTEGRATION_ADDITIONS)];
        if (isCore) expectedTests.splice(opsIndex, 0, registered.tests[opsIndex]);
        assert.deepEqual(next, { ...accepted, expectedCount: count, tests: expectedTests });
        assert.equal(next.expectedCount, count);
        assert.equal(next.tests.length, count);
        assert.equal(new Set(next.tests.map((x: {
            file: string;
        }) => x.file)).size, count);
    }
});
test('frozen integration preserves physical bridge count, old local cart identities and sole successor dispatch', () => {
    const old = (p: string) => execFileSync('git', ['show', `${base}:${p}`], { encoding: 'utf8' }), page = source('app/desktop/dine-in/page.tsx');
    for (const pattern of [/bridge\.submit\(/g, /cartKey\.current = ''/g])
        assert.equal([...page.matchAll(pattern)].length, [...old('app/desktop/dine-in/page.tsx').matchAll(pattern)].length);
    assert.equal([...page.matchAll(/newKey\(\)/g)].length, [...old('app/desktop/dine-in/page.tsx').matchAll(/newKey\(\)/g)].length + 3); // ES-DINE-IN-TABLE-TRANSFER-01: one key for the transfer intent
    for (const pattern of [
        /function newKey\(\)/g,
        /cartKey\.current \?\?= newKey\(\)/g,
        /onOpenRequest=.*key: newKey\(\)/g,
        /setDialog\(\{ kind: 'void'.*key: newKey\(\)/g,
        /onCheckout=.*key: newKey\(\)/g,
        /onClear=.*key: newKey\(\)/g,
        /onVoidMeal=.*key: newKey\(\)/g,
        /onRenotify=.*key: newKey\(\)/g,
        /id: newKey\(\), barcode, quantity: 1/g,
        /onReprintSegment=.*key: newKey\(\)/g,
        /setDialog\(\{ kind: 'transfer'.*key: newKey\(\)/g,
    ]) assert.equal([...page.matchAll(pattern)].length, 1);
    const p = 'scripts/governance/es-product-category-sort-01-successor.cjs', dispatch = "    if (existsSync(resolve(root, 'docs/freezes/ES-TABLET-ORDER-01-EXACT-SUCCESSOR.json'))) return require('./es-tablet-order-01-successor.cjs').readTabletOrderSuccessor(root)\n";
    assert.equal(source(p).replace(dispatch, ''), old(p));
    const pos = source('app/desktop/pos/page.tsx');
    assert.match(pos, /<UsbCustomerDisplayBridge \/>\s*<DesktopOwnerWebSession \/>/);
});
