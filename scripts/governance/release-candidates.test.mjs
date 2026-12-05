import assert from 'node:assert/strict'
import test from 'node:test'
import { classifyPaths, isProtectedPath, parseArgs, renderMarkdown } from './release-candidates.mjs'

const gate = {
  forbidden_paths: {
    absolute: ['app/api/sales', 'app/cashier/page.tsx', 'prisma/schema.prisma'],
    glob_patterns: ['prisma/migrations/', 'app/api/print/**'],
  },
}

test('docs-only commits are classified as NONE delivery', () => {
  const r = classifyPaths(['docs/releases/x.json', 'AGENTS.md'], gate)
  assert.equal(r.docsOnly, true)
  assert.equal(r.deliveryClass, 'NONE')
  assert.deepEqual(r.industryHint, ['COMMON'])
})

test('web-only code is WEB and desktop-only is DESKTOP_SHELL, both together is MIXED', () => {
  assert.equal(classifyPaths(['app/api/version/route.ts'], gate).deliveryClass, 'WEB')
  assert.equal(classifyPaths(['desktop/src/main/tray.ts'], gate).deliveryClass, 'DESKTOP_SHELL')
  assert.equal(classifyPaths(['desktop/src/main/tray.ts', 'lib/x.ts'], gate).deliveryClass, 'MIXED')
})

test('migration and protected paths are detected', () => {
  const r = classifyPaths(['prisma/migrations/2026_x/migration.sql', 'app/api/sales/route.ts', 'app/api/print/x/route.ts'], gate)
  assert.equal(r.migration, true)
  assert.deepEqual(r.protectedPaths, ['prisma/migrations/2026_x/migration.sql', 'app/api/sales/route.ts', 'app/api/print/x/route.ts'])
  assert.equal(isProtectedPath('app/api/salesx/route.ts', gate), false)
})

test('industry hints follow ES-INDUSTRY-ROUTING-01 paths', () => {
  assert.deepEqual(classifyPaths(['lib/dine-in/commands.ts', 'lib/product-unit.ts'], gate).industryHint, ['FOOD', 'RETAIL'])
  assert.deepEqual(classifyPaths(['app/cashier/page.tsx'], gate).industryHint, ['COMMON'])
})

test('parseArgs defaults and rejects unknown flags', () => {
  assert.deepEqual(parseArgs([]), { releaseRef: 'origin/release', mainRef: 'origin/main', format: 'md' })
  assert.throws(() => parseArgs(['--bogus']), /unknown argument/)
  assert.throws(() => parseArgs(['--format', 'xml']), /unsupported --format/)
})

test('renderMarkdown emits a table and a draft block without claiming authorization', () => {
  const md = renderMarkdown({
    generatedAt: '2026-12-05T00:00:00.000Z', releaseRef: 'origin/release', releaseSha: 'a'.repeat(40), mainRef: 'origin/main', mainSha: 'b'.repeat(40), mergeBase: 'c'.repeat(40),
    counts: { total: 1, docsOnly: 0, code: 1, migration: 0 },
    items: [{ short: 'abc1234', date: '2026-12-01', subject: 'fix | thing', docsOnly: false, deliveryClass: 'WEB', migration: false, protectedPaths: [], industryHint: ['COMMON'] }],
    recordDraft: { summary: null, industryScope: ['COMMON'], components: {} },
  })
  assert.match(md, /\| `abc1234` \| 2026-12-01 \| fix \\\| thing \| WEB \| 否 \| — \| COMMON \|/)
  assert.match(md, /不构成就绪判定或发布授权/)
})

test('parseArgs rejects option-like, empty or whitespace refs (no git option injection)', () => {
  assert.throws(() => parseArgs(['--release-ref', '--upload-pack=x']), /invalid --release-ref/)
  assert.throws(() => parseArgs(['--main-ref', '']), /invalid --main-ref/)
  assert.throws(() => parseArgs(['--main-ref', 'origin/main extra']), /invalid --main-ref/)
  assert.throws(() => parseArgs(['--release-ref']), /invalid --release-ref/)
  assert.deepEqual(parseArgs(['--release-ref', 'origin/release', '--main-ref', 'origin/main']).mainRef, 'origin/main')
})
