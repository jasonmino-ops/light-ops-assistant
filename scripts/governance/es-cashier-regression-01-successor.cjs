'use strict'

// Exact task input recognition only. No Git mutation, release or FIELD authority.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync, lstatSync, readFileSync } = require('node:fs')
const { dirname, resolve } = require('node:path')
const TASK = 'ES-CASHIER-REGRESSION-01'
const BASE = '1f29aa5aade83e464f619ff51b75d7f32dcde855'
const BASE_TREE = 'd65b3e1921bc8df28db93b1edbf145f0e2144adc'
const PRODUCTION = 'eb258e0f857a2241574f3ed707ef4968916d0dd0'
const BRANCH = 'codex/es-cashier-regression-01'
const OLD = 'scripts/governance/es-tablet-order-01-field-ux-successor.cjs'
const SELF = 'scripts/governance/es-cashier-regression-01-successor.cjs'
const TEST = 'scripts/governance/es-cashier-regression-01-successor.test.cjs'
const RECORD = 'docs/freezes/ES-CASHIER-REGRESSION-01-EXACT-SUCCESSOR.json'
const SCOPE = 'docs/change-gates/exceptions/ES-CASHIER-REGRESSION-01.json'
const EVIDENCE = 'docs/releases/evidence/ES-CASHIER-REGRESSION-01/'
const AUTH = EVIDENCE + 'founder-authorization.md'
const MANIFEST = EVIDENCE + 'product-manifest.json'
const REVIEW = EVIDENCE + 'successor-review.json'
const REVIEW_TEXT = EVIDENCE + 'successor-review.md'
const CASHIER = 'app/cashier/page.tsx'
const MANIFEST_SHA = '603b6020b6f620ff472fd5b37b44a39a7e0a647174c13c754275f3572ea7a709'
const AUTH_SHA = '901826b222b57fb1140eace67227cf53e5d12713480edab9aa006681bc23ed64'
const PATHS = [OLD, SELF, TEST, RECORD, SCOPE, AUTH, MANIFEST, REVIEW, REVIEW_TEXT].sort()
const DISPATCH = "    if (existsSync(resolve(root, '" + RECORD + "'))) return require('./es-cashier-regression-01-successor.cjs').readCashierRegressionSuccessor(root)\n"
const CLOSURE_REASON = 'Close only the exact cashier regression Scope after product merge; no Production or FIELD authority.'
const PRODUCT = {
  "app/cashier/page.tsx": {
    "before": "23b424df6b22e394649b299f529d89edfa240711ef27a4d616b2e8793c246c21",
    "after": "6a78856f1f686bb713e599e8727abcb82a32c2d26567aa83081d8c5a13e3e692"
  },
  "app/desktop/pos/TabletPendingReminder.tsx": {
    "before": "15c175cbadc330af42bf6bca022d9425c11124ab924d647f9ab1d8d5ef46cecd",
    "after": "7df792451377fa26c01db37e888be12c73d8c9194ac1d0dc0ffcb136381f6d7d"
  },
  "app/desktop/tablet/useTabletSummary.ts": {
    "before": "24098230a56f36947b28334875fa779cc9def6a6ba92aeea74642cc7cbef4f3b",
    "after": "02630945996141bfa1050027551bd6503b3151f8310322b089921f46638906ca"
  },
  "tests/cashier-retail-regression.spec.ts": {
    "before": null,
    "after": "8c8343cea31b403b4e5844398ae4747017f4c07086efa84322cfb71077946bb6"
  }
}
const sha = data => createHash('sha256').update(data).digest('hex')
const split = data => data.toString().split('\0').filter(Boolean)
const same = (left, right) => assert.deepEqual([...left].sort(), [...right].sort())
const boundedDate = value => {
    assert.match(value, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/)
    const result = Date.parse(value)
    assert(Number.isFinite(result))
    assert.equal(new Date(result).toISOString(), value.replace(/Z$/, '.000Z'))
    return result
}

function gitInputs(root) {
    assert.equal(resolve(root, SELF), __filename)
    assert(!Object.keys(process.env).some(key =>
        /^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|NAMESPACE|GRAFT_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG(?:_|$)|REPLACE_REF_BASE|SHALLOW_FILE)/.test(key)))
    const env = {
        PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
        GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0',
    }
    const git = (...args) => execFileSync('git', ['--no-replace-objects', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args],
        { cwd: root, env, timeout: 15000, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
    const text = (...args) => git(...args).toString().trim()
    assert.equal(resolve(text('rev-parse', '--show-toplevel')), resolve(root))
    assert(['https://github.com/jasonmino-ops/light-ops-assistant.git', 'git@github.com:jasonmino-ops/light-ops-assistant.git']
        .includes(text('remote', 'get-url', 'origin')))
    assert.equal(text('rev-parse', '--is-shallow-repository'), 'false')
    assert.equal(text('replace', '-l'), '')
    assert(!/^[a-zS] /m.test(text('ls-files', '-v')))
    for (const path of ['info/grafts', 'info/attributes', 'objects/info/alternates'])
        assert(!existsSync(resolve(root, text('rev-parse', '--git-path', path))))
    assert(!text('config', '--name-only', '--list').split('\n').some(key =>
        /^(filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..+\.(?:promisor|partialclonefilter)$|diff\.|core\.attributesfile$)/i.test(key)))
    return {
        git, text,
        blob: (revision, path) => git('show', revision + ':' + path),
        paths: (before, after) => split(git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', before, after)),
        parents: revision => text('show', '-s', '--format=%P', revision).split(' ').filter(Boolean),
        tree: revision => text('rev-parse', revision + '^{tree}'),
        time: revision => Number(text('show', '-s', '--format=%ct', revision)) * 1000,
    }
}

function verifyCheckout(g, root, head) {
    const index = split(g.git('ls-files', '--stage', '-z'))
    const entries = split(g.git('ls-tree', '-r', '-z', head))
    assert.equal(index.length, entries.length)
    const directories = new Set()
    for (const [i, line] of entries.entries()) {
        const entry = /^(100644|100755) blob ([0-9a-f]{40})\t(.+)$/.exec(line)
        assert(entry)
        const [, mode, oid, path] = entry
        assert.equal(index[i], mode + ' ' + oid + ' 0\t' + path)
        const file = resolve(root, path)
        for (let parent = dirname(file); parent !== root && !directories.has(parent); parent = dirname(parent)) {
            const directory = lstatSync(parent)
            assert(directory.isDirectory() && !directory.isSymbolicLink())
            directories.add(parent)
        }
        const st = lstatSync(file)
        assert(st.isFile() && !st.isSymbolicLink())
        assert.equal(Boolean(st.mode & 0o111), mode === '100755')
        const bytes = readFileSync(file)
        assert.equal(createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex'), oid)
    }
    const localOutputs = ['node_modules', '.next', '.task-state', 'test-results', 'playwright-report', 'tsconfig.tsbuildinfo']
    assert.equal(split(g.git('ls-files', '--others', '-z', ...localOutputs.map(path => ':(top,exclude,literal)' + path))).length, 0)
}


function verifyRegistration(g, registration) {
    assert.deepEqual(g.parents(registration), [BASE])
    same(g.paths(BASE, registration), PATHS)
    const record = JSON.parse(g.blob(registration, RECORD))
    same(Object.keys(record), ['schemaVersion', 'taskId', 'status', 'baseMain', 'baseTree', 'baseProduction',
        'productManifestSha256', 'productPaths', 'registeredPathsSha256', 'authorization', 'reviewPath',
        'migrationCount', 'releaseAuthority', 'fieldVerified'])
    assert.equal(record.schemaVersion, 1)
    assert.equal(record.taskId, TASK)
    assert.equal(record.status, 'EXACT_CASHIER_REGRESSION_SUCCESSOR_FIELD_PENDING')
    assert.equal(record.baseMain, BASE)
    assert.equal(record.baseTree, BASE_TREE)
    assert.equal(record.baseProduction, PRODUCTION)
    assert.equal(record.productManifestSha256, MANIFEST_SHA)
    assert.deepEqual(record.productPaths, PRODUCT)
    assert.equal(record.reviewPath, REVIEW)
    assert.equal(record.migrationCount, 0)
    assert.equal(record.releaseAuthority, false)
    assert.equal(record.fieldVerified, false)
    same(Object.keys(record.registeredPathsSha256), PATHS.filter(path => path !== RECORD))
    for (const path of PATHS) assert.match(g.text('ls-tree', registration, '--', path), /^100644 blob /)
    for (const [path, digest] of Object.entries(record.registeredPathsSha256)) {
        assert.match(digest, /^[0-9a-f]{64}$/)
        assert.equal(sha(g.blob(registration, path)), digest)
    }
    const call = 'function readFieldUxSuccessor(root) {\n'
    const before = g.blob(BASE, OLD).toString()
    assert(before.includes(call))
    assert.deepEqual(g.blob(registration, OLD), Buffer.from(before.replace(call, call + DISPATCH)))
    assert.equal(sha(g.blob(registration, AUTH)), AUTH_SHA)
    assert.equal(sha(g.blob(registration, MANIFEST)), MANIFEST_SHA)
    const manifest = JSON.parse(g.blob(registration, MANIFEST))
    assert.equal(manifest.taskId, TASK)
    assert.equal(manifest.baseMain, BASE)
    assert.equal(manifest.production, PRODUCTION)
    assert.equal(manifest.branch, BRANCH)
    assert.deepEqual(manifest.paths, Object.fromEntries(Object.entries(PRODUCT).map(([p, v]) => [p, v.after])))
    const authorization = record.authorization
    same(Object.keys(authorization), ['approvedBy', 'status', 'receipt', 'approvedAt', 'validUntil', 'revokedAt'])
    assert.equal(authorization.approvedBy, 'Founder')
    assert.equal(authorization.status, 'APPROVED')
    assert.equal(authorization.receipt, AUTH)
    assert.equal(authorization.revokedAt, null)
    const start = boundedDate(authorization.approvedAt), expiry = boundedDate(authorization.validUntil)
    assert(start <= g.time(registration) && g.time(registration) < expiry && g.time(registration) >= g.time(BASE))
    const review = JSON.parse(g.blob(registration, REVIEW))
    same(Object.keys(review), ['schemaVersion', 'verdict', 'readOnly', 'freshContext', 'reviewer', 'sourceMain',
        'production', 'productManifestSha256', 'reviewedCodeSha256', 'reviewResultSha256', 'fieldVerified'])
    assert.equal(review.schemaVersion, 1)
    assert.equal(review.verdict, 'PASS')
    assert.equal(review.readOnly, true)
    assert.equal(review.freshContext, true)
    assert.equal(review.sourceMain, BASE)
    assert.equal(review.production, PRODUCTION)
    assert.equal(review.productManifestSha256, MANIFEST_SHA)
    assert.equal(review.fieldVerified, false)
    assert.equal(typeof review.reviewer, 'string')
    assert(review.reviewer.trim().length > 0)
    assert.equal(review.reviewResultSha256, sha(g.blob(registration, REVIEW_TEXT)))
    assert.deepEqual(review.reviewedCodeSha256, Object.fromEntries([OLD, SELF, TEST].map(path => [path, record.registeredPathsSha256[path]])))
    const scope = JSON.parse(g.blob(registration, SCOPE))
    assert.deepEqual(scope, {
        version: 1, taskId: TASK, featureBranch: BRANCH, lineageMode: 'PRE_COMMIT_CONTENT_SHA256',
        baseOriginMainSha: BASE, authorizationType: 'FOUNDER_APPROVED_TASK_SCOPED_EXCEPTION', trustedRef: 'origin/main',
        status: 'ACTIVE', authorizedPaths: [CASHIER], authorizedPathSha256: { [CASHIER]: PRODUCT[CASHIER].after },
        approvedBy: 'Founder', createdAt: authorization.approvedAt, approvedAt: authorization.approvedAt, closeAfter: 'FEATURE_MERGE',
        reason: 'Founder-approved sealed four-file cashier regression repair; exact cashier bytes only. Production release excluded.',
    })
    return { scope, start, expiry }
}

function verifyProduct(g, registration, product, expiry) {
    assert.deepEqual(g.parents(product), [registration])
    assert(g.time(product) >= g.time(registration) && g.time(product) < expiry)
    same(g.paths(registration, product), Object.keys(PRODUCT))
    for (const [path, digest] of Object.entries(PRODUCT)) {
        assert.match(g.text('ls-tree', product, '--', path), /^100644 blob /)
        if (digest.before === null) assert.equal(g.text('ls-tree', BASE, '--', path), '')
        else assert.equal(sha(g.blob(BASE, path)), digest.before)
        assert.equal(sha(g.blob(product, path)), digest.after)
    }
}

function readCashierRegressionSuccessor(root) {
    if (existsSync(resolve(root, 'docs/freezes/ES-CASHIER-REGRESSION-01-RELEASE-SUCCESSOR.json'))) return require('./es-cashier-regression-01-release-successor.cjs').readCashierReleaseSuccessor(root)
    try {
        root = resolve(root)
        const g = gitInputs(root)
        const head = g.text('rev-parse', 'HEAD')
        const trusted = g.text('rev-parse', '--verify', 'refs/remotes/origin/main')
        const branch = g.text('branch', '--show-current')
        assert.equal(g.tree(BASE), BASE_TREE)
        g.git('merge-base', '--is-ancestor', PRODUCTION, BASE)
        g.git('merge-base', '--is-ancestor', BASE, trusted)
        const chain = g.text('rev-list', '--first-parent', '--reverse', BASE + '..' + trusted).split('\n').filter(Boolean)
        assert(chain.length >= 1 && chain.length <= 3)
        const [registration, merged, closure] = chain
        const { scope, start, expiry } = verifyRegistration(g, registration)
        let product = null
        let mode = 'REGISTERED_BASE'
        if (merged) {
            const parents = g.parents(merged)
            assert.equal(parents.length, 2)
            assert.equal(parents[0], registration)
            product = parents[1]
            verifyProduct(g, registration, product, expiry)
            assert.equal(g.tree(merged), g.tree(product))
            assert(g.time(merged) >= g.time(product) && g.time(merged) < expiry)
            mode = 'MERGED_PRODUCT_SCOPE_ACTIVE'
        }
        if (closure) {
            assert.deepEqual(g.parents(closure), [merged])
            same(g.paths(merged, closure), [SCOPE])
            assert.match(g.text('ls-tree', closure, '--', SCOPE), /^100644 blob /)
            const closed = JSON.parse(g.blob(closure, SCOPE))
            const closedAt = boundedDate(closed.closedAt)
            assert(g.time(merged) <= closedAt && closedAt <= g.time(closure) && g.time(closure) < expiry)
            assert.deepEqual(closed, { ...scope, status: 'CLOSED', featureMergeCommitSha: merged, closedAt: closed.closedAt, closeReason: CLOSURE_REASON })
            mode = 'MERGED_PRODUCT_SCOPE_CLOSED'
        }
        const mainline = head === trusted
        if (mainline) assert(branch === '' || branch === 'main')
        else {
            assert(!merged && !closure && branch === BRANCH && trusted === registration)
            const now = Date.now()
            assert(start <= now && now < expiry)
            verifyProduct(g, registration, head, expiry)
            product = head
            mode = 'REGISTERED_PRODUCT'
        }
        verifyCheckout(g, root, head)
        return {
            taskId: TASK, mainline, mode, trustedMainSha: trusted, registrationSha: registration,
            productCandidateSha: product, corePaths: g.paths(trusted, head), cashierHash: sha(g.blob(head, CASHIER)),
            recordsHash: sha(g.blob(BASE, 'app/records/page.tsx')), status: 'EXACT_CASHIER_REGRESSION_TEST_INPUT_SUCCESSOR',
            releaseAuthority: false, fieldVerified: false,
        }
    } catch {
        return null
    }
}
module.exports = { readCashierRegressionSuccessor, TASK, BASE, BASE_TREE, PRODUCTION, BRANCH, OLD, SELF, TEST,
    RECORD, SCOPE, AUTH, MANIFEST, REVIEW, REVIEW_TEXT, CASHIER, PATHS, DISPATCH, CLOSURE_REASON, PRODUCT, MANIFEST_SHA }
