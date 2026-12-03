'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const test = require('node:test');
const { checkPullRequest } = require('./check-pr-scope.js');

const configPath = 'docs/change-gates/gate-config.json';
const config = readFileSync(join(__dirname, '../..', configPath));
const protectedPath = 'app/api/cashier/sales/route.ts';
const excludedPath = 'app/api/cashier/orders/route.ts';
const ordinaryPath = 'docs/engineering.md';
const sealedInputPath = 'app/products/page.tsx';
const branch = 'codex/scope-proof';

function setup(t, grant, { alreadySealed = false, overlapping = false } = {}) {
  const repo = mkdtempSync(join(tmpdir(), 'eshop-pr-scope-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', repo, ...args],
    { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' }).trim();
  const save = (file, contents) => {
    mkdirSync(dirname(join(repo, file)), { recursive: true });
    writeFileSync(join(repo, file), contents);
  };
  const commit = message => {
    git('add', '-A');
    git('commit', '-m', message);
    return git('rev-parse', 'HEAD');
  };

  git('init', '-b', 'main');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.invalid');
  save(configPath, config);
  save(protectedPath, 'base');
  save(sealedInputPath, alreadySealed ? 'reviewed' : 'base');
  const initial = commit('base');
  if (grant) {
    const record = {
      version: 1, taskId: 'ES-SCOPE-PROOF', featureBranch: branch, baseOriginMainSha: initial,
      lineageMode: 'PRE_COMMIT_CONTENT_SHA256', trustedRef: 'origin/main',
      authorizationType: 'FOUNDER_APPROVED_TASK_SCOPED_EXCEPTION',
      status: 'ACTIVE', approvedBy: 'Founder', closeAfter: 'FEATURE_MERGE',
      reason: 'synthetic test record', createdAt: '2026-12-03T00:00:00.000Z',
      approvedAt: '2026-12-03T00:00:00.000Z',
      authorizedPaths: [protectedPath, sealedInputPath],
      authorizedPathSha256: Object.fromEntries([protectedPath, sealedInputPath].map(file => [
        file, createHash('sha256').update('reviewed').digest('hex'),
      ])),
      ...grant,
    };
    save('docs/change-gates/exceptions/ES-SCOPE-PROOF.json', JSON.stringify(record));
    if (overlapping) {
      save('docs/change-gates/exceptions/ES-SCOPE-SECOND.json',
        JSON.stringify({ ...record, taskId: 'ES-SCOPE-SECOND' }));
    }
    commit('trusted exact registration');
  }
  const base = git('rev-parse', 'main');

  function candidate(change, source = branch, prBase = base) {
    git('switch', '-C', 'fixture-change', prBase);
    change({ git, save, repo });
    const head = commit('candidate');
    git('switch', '--detach', prBase);
    const merge = git('commit-tree', git('rev-parse', `${head}^{tree}`), '-p', prBase, '-p', head, '-m', 'GitHub merge fixture');
    return [repo, prBase, head, source, merge];
  }
  return { git, candidate };
}

test('an ordinary PR can pass only its independently reviewed task paths at preflight', t => {
  const { candidate } = setup(t);
  const pr = candidate(({ save }) => { save(ordinaryPath, 'authorized'); save('app/unrelated.tsx', 'foreign'); });
  assert.throws(() => checkPullRequest(...pr, [ordinaryPath]), /outside the independently approved task scope/);
  assert.deepEqual(checkPullRequest(...pr, [ordinaryPath, 'app/unrelated.tsx']), ['app/unrelated.tsx', ordinaryPath]);
});

test('replacement rejects the legacy whole-diff Cashier, display, session and migration exclusions', t => {
  const { candidate } = setup(t);
  for (const file of [
    protectedPath, excludedPath, 'app/api/cashier/pending-orders/route.ts', 'app/sale/page.tsx',
    'app/example/customer-display-slot.tsx', 'app/api/pos/session/update/route.ts',
    'prisma/migrations/fixture/migration.sql', 'app/api/payments/[id]/confirm/route.ts',
    'lib/cloud-deferred-sale.ts',
  ]) {
    const pr = candidate(({ save }) => save(file, 'unauthorized'));
    assert.throws(() => checkPullRequest(...pr, [file]), /forbidden_paths|frozen exclusion/);
  }
});

test('CODEOWNERS routes print and migration files and their nested paths to the owner', t => {
  const repo = mkdtempSync(join(tmpdir(), 'eshop-codeowners-'));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', repo, ...args]);
  git('init', '-q');
  git('config', 'core.ignoreCase', 'false');
  const rules = readFileSync(join(__dirname, '../../.github/CODEOWNERS'), 'utf8').split('\n')
    .map(line => line.trim()).filter(line => line && !line.startsWith('#'))
    .map(line => line.split(/\s+/));
  // GitHub CODEOWNERS uses gitignore-style wildcards for these patterns.
  writeFileSync(join(repo, '.gitignore'), rules.map(([pattern]) => pattern).join('\n') + '\n');
  const ownerPaths = [
    'print.ts', 'lib/v3-print-job-adapter.ts', 'lib/v3-print-execution-start.ts', 'lib/v3-print-reprint.ts',
    'app/api/es-tray-02/print-jobs/nested/route.ts', 'app/api/desktop/v3-print-jobs/route.ts',
    'app/api/desktop/v3-print-control-plane/route.ts', 'scripts/prepare-migration.ts',
    'prisma/schema.prisma', 'feature-migration/nested/runtime.ts', 'app/management/PrintSettingsPanel.tsx',
  ];
  const input = [...ownerPaths, 'app/products/page.tsx'].join('\0') + '\0';
  const result = execFileSync('git', ['-C', repo, '-c', 'core.excludesFile=/dev/null',
    'check-ignore', '--no-index', '-z', '-v', '-n', '--stdin'], { input, encoding: 'utf8' }).split('\0');
  for (let i = 0; i < ownerPaths.length; i++) {
    assert.equal(result[i * 4 + 3], ownerPaths[i]);
    assert.ok(rules[Number(result[i * 4 + 1]) - 1]?.includes('@jasonmino-ops'), ownerPaths[i]);
  }
  assert.deepEqual(result.slice(ownerPaths.length * 4), ['', '', '', 'app/products/page.tsx', '']);
});

test('existing base registration still binds branch, bytes and regular modes for every listed file', t => {
  const { candidate } = setup(t, {});
  assert.throws(() => checkPullRequest(...candidate(({ save }) => save(protectedPath, 'reviewed'))), /incomplete exact package/);
  assert.deepEqual(checkPullRequest(...candidate(({ save }) => {
    save(protectedPath, 'reviewed');
    save(sealedInputPath, 'reviewed');
  })), [protectedPath, sealedInputPath]);
  assert.throws(() => checkPullRequest(...candidate(({ save }) => save(protectedPath, 'different'))), /SHA-256 mismatch/);
  assert.throws(() => checkPullRequest(...candidate(({ save }) => save(protectedPath, 'reviewed'), 'codex/wrong')), /forbidden_paths/);
  assert.throws(() => checkPullRequest(...candidate(({ save }) => save(sealedInputPath, 'different'))), /SHA-256 mismatch/);
  assert.throws(() => checkPullRequest(...candidate(({ save }) => save('tests/new-sibling.ts', 'extra'))), /outside the exact task-scoped/);
  for (const controlFile of [configPath, 'docs/change-gates/exceptions/ES-SCOPE-PROOF.json']) {
    const pr = candidate(({ save }) => {
      save(protectedPath, 'reviewed');
      save(sealedInputPath, 'reviewed');
      save(controlFile, '{}');
    });
    assert.throws(() => checkPullRequest(...pr), /cannot change the policy or authorization registry/);
  }
  assert.throws(() => checkPullRequest(...candidate(({ save, repo }) => {
    save(protectedPath, 'reviewed');
    require('node:fs').chmodSync(join(repo, protectedPath), 0o755);
  })), /expected regular file/);
});

test('an unrelated branch may edit an ordinary sealed input, but its changed bytes block the sealed package', t => {
  const { candidate } = setup(t, {}, { alreadySealed: true });
  const unrelated = candidate(({ save }) => save(sealedInputPath, 'another task'), 'codex/unrelated-task');
  assert.deepEqual(checkPullRequest(...unrelated), [sealedInputPath]);

  const rebasedPackage = candidate(({ save }) => save(protectedPath, 'reviewed'), branch, unrelated[4]);
  assert.throws(() => checkPullRequest(...rebasedPackage),
    /app\/products\/page\.tsx: incomplete exact package SHA-256 mismatch/);
});

test('trusted base can supply an unchanged sealed input but concurrent active grants cannot be combined', t => {
  const { candidate } = setup(t, {}, { alreadySealed: true });
  assert.deepEqual(checkPullRequest(...candidate(({ save }) => save(protectedPath, 'reviewed'))), [protectedPath]);
  const overlap = setup(t, {}, { alreadySealed: true, overlapping: true });
  assert.throws(() => checkPullRequest(...overlap.candidate(({ save }) => save(protectedPath, 'reviewed'))),
    /single independently approved successor package/);
});

test('an exact ordinary registration cannot waive the old unconditional Cashier exclusion', t => {
  const { candidate } = setup(t, {
    authorizedPaths: [excludedPath],
    authorizedPathSha256: { [excludedPath]: createHash('sha256').update('reviewed').digest('hex') },
  });
  assert.throws(() => checkPullRequest(...candidate(({ save }) => save(excludedPath, 'reviewed'))), /frozen exclusion/);
});

test('a CLOSED grant, candidate policy edit, rename or symlink cannot authorize frozen edits', t => {
  const closed = setup(t, {
    status: 'CLOSED', closedAt: '2026-12-03T01:00:00.000Z', featureMergeCommitSha: 'a'.repeat(40),
  });
  assert.throws(() => checkPullRequest(...closed.candidate(({ save }) => save(protectedPath, 'reviewed'))), /not ACTIVE/);
  const { candidate } = setup(t);
  assert.throws(() => checkPullRequest(...candidate(({ save }) => {
    save(configPath, '{}');
    save(protectedPath, 'unauthorized');
  })), /forbidden_paths/);
  assert.throws(() => checkPullRequest(...candidate(({ git }) => git('mv', protectedPath, ordinaryPath))), /forbidden_paths/);
  assert.throws(() => checkPullRequest(...candidate(({ repo }) => symlinkSync('/etc/passwd', join(repo, 'link')))), /unsupported PR path or mode/);
});
