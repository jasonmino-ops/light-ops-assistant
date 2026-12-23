'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { dirname, join } = require('node:path');
const test = require('node:test');
const { checkPullRequest } = require('./check-pr-scope.js');
const guardSource = readFileSync(join(__dirname, 'check-pr-scope.js'), 'utf8');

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
    save(`docs/change-gates/exceptions/${record.taskId}.json`, JSON.stringify(record));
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

// The bytes the M2-0A WP-B rule admits, written out again so that a change to either list fails here.
const displayBranch = 'claude/es-local-first-m2-0a-wpb';
const displayTask = 'ES-LOCAL-FIRST-M2-0A';
const displayHashes = {
  'lib/customer-display-products.ts': 'db62aa73a8ecb96bfecaf13dec97c9973f46217f63e76bbce965210224243147',
  'lib/customer-display-realtime-channel.ts': '5fcf7227ed65130633471632930eca95acb8f599ba623e5ae077707e549c318d',
  'tests/customer-display-local-first/config-runtime.test.ts': '4d0ee1062c8a646d80d185527807a5e8a4b148cde97b9dcace46d279030c7edd',
  'tests/customer-display-realtime-channel.test.ts': '0cfc9297a570f036ee50e9844a8f46552b9281e217265e3a3abe57775f203da1',
  'tests/customer-display-session-current-static.test.ts': 'a7876a05e36e6861357ca47ed5b084fe7e6bc54f2a20e380f31c534954cdd1f0',
};
const displayFiles = Object.keys(displayHashes);
const hash = contents => createHash('sha256').update(contents).digest('hex');
const reviewed = file => `reviewed ${file}`;

// The product bytes are not on this branch. Run the real guard source with only its five hashes
// replaced by those of the fixture files; every replacement must hit exactly once.
function displayGuard(t) {
  const dir = mkdtempSync(join(tmpdir(), 'eshop-pr-guard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  let source = guardSource;
  for (const file of displayFiles) {
    assert.equal(source.split(displayHashes[file]).length, 2, file);
    source = source.replace(displayHashes[file], hash(reviewed(file)));
  }
  writeFileSync(join(dir, 'check-pr-scope.js'), source);
  writeFileSync(join(dir, 'check-change-scope.js'), readFileSync(join(__dirname, 'check-change-scope.js')));
  return require(join(dir, 'check-pr-scope.js')).checkPullRequest;
}

const displayGrant = (extra = {}, files = displayFiles) => ({
  taskId: displayTask, featureBranch: displayBranch, authorizedPaths: files,
  authorizedPathSha256: Object.fromEntries(files.map(file => [file, hash(reviewed(file))])), ...extra,
});
const saveDisplay = (save, change = {}) => {
  for (const file of displayFiles) save(file, change[file] ?? reviewed(file));
};

test('the M2-0A WP-B rule names exactly five files and leaves the exclusion pattern alone', () => {
  const table = /const localDisplayFiles = new Map\(\[\n([\s\S]*?)\n\]\)/.exec(guardSource)[1];
  const entries = [...table.matchAll(/\['([^']+)', '([0-9a-f]{64})'\]/g)].map(match => [match[1], match[2]]);
  assert.equal(table.split('\n').length, 5);
  assert.deepEqual(Object.fromEntries(entries), displayHashes);
  assert.ok(guardSource.includes(String.raw`/(?:^app\/api\/cashier\/(?:orders|pending-orders)\/route\.ts$|customer-display|pos\/session\/update)/i`));
});

test('the five registered customer display files pass together from their own branch and grant', t => {
  const { candidate } = setup(t, displayGrant());
  const pr = candidate(({ save }) => saveDisplay(save), displayBranch);
  assert.deepEqual(displayGuard(t)(...pr), [...displayFiles].sort());
  // The unmodified guard knows only the reviewed product bytes, so the fixture stays blocked there.
  assert.throws(() => checkPullRequest(...pr), /frozen exclusion/);
});

test('one different byte in any of the five files blocks the pull request', t => {
  const guard = displayGuard(t);
  const { candidate } = setup(t, displayGrant());
  for (const file of displayFiles) {
    const pr = candidate(({ save }) => saveDisplay(save, { [file]: `${reviewed(file)}.` }), displayBranch);
    assert.throws(() => guard(...pr), /frozen exclusion/, file);
  }
  // Registering the different bytes as well does not help: the rule carries its own hashes.
  const [file] = displayFiles;
  const other = `${reviewed(file)}.`;
  const grant = displayGrant();
  grant.authorizedPathSha256 = { ...grant.authorizedPathSha256, [file]: hash(other) };
  const registered = setup(t, grant);
  assert.throws(() => guard(...registered.candidate(({ save }) => saveDisplay(save, { [file]: other }), displayBranch)),
    /frozen exclusion/);
  // Nor do the reviewed bytes pass on a registration of other bytes.
  assert.throws(() => guard(...registered.candidate(({ save }) => saveDisplay(save), displayBranch)), /frozen exclusion/);
  // Neither does leaving one of the five out.
  assert.throws(() => guard(...candidate(({ save }) => displayFiles.slice(1).forEach(path => save(path, reviewed(path))),
    displayBranch)), /expected regular file|frozen exclusion/);
  const four = displayFiles.slice(1);
  const partial = setup(t, displayGrant({}, four));
  assert.throws(() => guard(...partial.candidate(({ save }) => four.forEach(path => save(path, reviewed(path))),
    displayBranch)), /frozen exclusion/);
});

test('another branch or another task cannot use the five hashes', t => {
  const guard = displayGuard(t);
  const { candidate } = setup(t, displayGrant());
  for (const source of ['codex/other', `${displayBranch}-2`, displayBranch.toUpperCase()]) {
    assert.throws(() => guard(...candidate(({ save }) => saveDisplay(save), source)), /frozen exclusion/, source);
  }
  for (const source of ['codex/other', `${displayBranch}-2`]) {
    const otherBranch = setup(t, displayGrant({ featureBranch: source }));
    assert.throws(() => guard(...otherBranch.candidate(({ save }) => saveDisplay(save), source)), /frozen exclusion/, source);
  }
  const otherTask = setup(t, displayGrant({ taskId: 'ES-LOCAL-FIRST-M2-0B' }));
  assert.throws(() => guard(...otherTask.candidate(({ save }) => saveDisplay(save), displayBranch)), /frozen exclusion/);
});

test('a missing, draft or closed registration keeps the five files blocked', t => {
  const guard = displayGuard(t);
  const missing = setup(t);
  assert.throws(() => guard(...missing.candidate(({ save }) => saveDisplay(save), displayBranch)), /frozen exclusion/);
  const draft = setup(t, displayGrant({ status: 'DRAFT_NOT_APPROVED', approvedBy: null, approvedAt: null }));
  assert.throws(() => guard(...draft.candidate(({ save }) => saveDisplay(save), displayBranch)),
    /status must be ACTIVE or CLOSED/);
  const closed = setup(t, displayGrant({
    status: 'CLOSED', closedAt: '2026-12-03T01:00:00.000Z', featureMergeCommitSha: 'a'.repeat(40),
  }));
  assert.throws(() => guard(...closed.candidate(({ save }) => saveDisplay(save), displayBranch)), /not ACTIVE/);
  // A registration that arrives with the change itself is not one: only the protected base counts.
  assert.throws(() => guard(...missing.candidate(({ save }) => {
    saveDisplay(save);
    save(`docs/change-gates/exceptions/${displayTask}.json`, JSON.stringify(displayGrant()));
  }, displayBranch)), /frozen exclusion/);
});

test('no sixth customer display path passes, registered or not', t => {
  const guard = displayGuard(t);
  const { candidate } = setup(t, displayGrant());
  const extra = 'lib/customer-display-extra.ts';
  assert.throws(() => guard(...candidate(({ save }) => { saveDisplay(save); save(extra, reviewed(extra)); }, displayBranch)),
    /outside the exact task-scoped/);
  for (const path of [extra, 'app/api/pos/session/update/route.ts', excludedPath]) {
    const registered = setup(t, displayGrant({}, [...displayFiles, path]));
    assert.throws(() => guard(...registered.candidate(({ save }) => { saveDisplay(save); save(path, reviewed(path)); },
      displayBranch)), new RegExp(`${path}: frozen exclusion`), path);
  }
});
