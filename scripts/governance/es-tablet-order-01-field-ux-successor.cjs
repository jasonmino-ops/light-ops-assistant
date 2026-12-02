'use strict'

// This reader recognizes exact test inputs. It never authorizes Git writes,
// release, device activation, business effects, or physical acceptance.
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync, lstatSync, readFileSync } = require('node:fs')
const { dirname, resolve } = require('node:path')

const TASK = 'ES-TABLET-ORDER-01-FIELD-UX'
const BASE = '73ea8aedcea0a8a45976db45cab3b0c356e7c067'
const BASE_TREE = 'bae5b29d8aec921e085d2fc3edd720c69f0b01a7'
const PRODUCTION = 'eb258e0f857a2241574f3ed707ef4968916d0dd0'
const PRODUCT_TREE = '359849915ff7550f246664faeaecef4a36fb465e'
const PRODUCT_MANIFEST = '192a73bc1a2630ab8e58bb20f48d7c3f2837a9e32b8c9b270951f945caca8feb'
const BRANCH = 'codex/es-tablet-order-01-field-ux'
const OLD = 'scripts/governance/es-tablet-order-01-core-env-successor.cjs'
const SELF = 'scripts/governance/es-tablet-order-01-field-ux-successor.cjs'
const TEST = 'scripts/governance/es-tablet-order-01-field-ux-successor.test.cjs'
const RECORD = 'docs/freezes/ES-TABLET-ORDER-01-FIELD-UX-EXACT-SUCCESSOR.json'
const SCOPE = 'docs/change-gates/exceptions/ES-TABLET-ORDER-01-FIELD-UX.json'
const AUTH = 'docs/releases/evidence/ES-TABLET-ORDER-01/field-ux-successor-authorization.md'
const REVIEW = 'docs/releases/evidence/ES-TABLET-ORDER-01/field-ux-successor-review.json'
const PATHS = [OLD, SELF, TEST, RECORD, SCOPE, AUTH, REVIEW].sort()
const CASHIER = 'app/cashier/page.tsx'
const DISPATCH = " if(existsSync(resolve(root,'" + RECORD + "')))return require('./es-tablet-order-01-field-ux-successor.cjs').readFieldUxSuccessor(root)\n"
const CLOSURE_REASON = 'Close only the exact Field UX cashier Scope after product admission. No release or FIELD authority.'
const PRODUCT = {
    "app/cashier/page.tsx": {
        "before": "6e041dd785b90a466d33175518fc238866edab79a9f8fc93ad710e8c0d117936",
        "after": "23b424df6b22e394649b299f529d89edfa240711ef27a4d616b2e8793c246c21"
    },
    "app/desktop/dine-in/page.tsx": {
        "before": "72d19c2106661ff3b9239d8d5b5b308cd48ee359d6e0e8be905b00fbfbadf0e4",
        "after": "13168ad2b1c937271e43b6b34887a88739c71222884bf6d9e8c7757040fe6ab3"
    },
    "app/desktop/pos/TabletPendingReminder.tsx": {
        "before": "be1bc9e9c44625525460d80a27b111ea112f17a72cb6ced5ae1af2d1fae71b23",
        "after": "15c175cbadc330af42bf6bca022d9425c11124ab924d647f9ab1d8d5ef46cecd"
    },
    "app/desktop/pos/page.tsx": {
        "before": "870d29016ce1209cf922aa9c34e04c511c480340172cdd4d3a8ec14d2f666414",
        "after": "bff0f9d316bdd19fc1a9e9bf61a0291b2b9dfb2f877b3755239212d6a800968a"
    },
    "app/desktop/tablet/TabletDeviceManager.tsx": {
        "before": "7798f934db743598adb22fe1358f0660bde4d80c11257f4d9e157977c9d5d00e",
        "after": "fe67491b03398dfaa509b7f61788ae85a7062c8e1293a6d6a02f3710634b187b"
    },
    "app/desktop/tablet/TabletPendingPanel.tsx": {
        "before": "054dc2ffdba51ac4bf865e7492b405332c552272279049d400426b5bce68f5a0",
        "after": "ac766f4ebf78b618dc133138f7ef5aa069cde49641bd73a1c5d6f7ffc974ea67"
    },
    "app/desktop/tablet/staff-ledger.ts": {
        "before": "5800f2ade398ab3c0047d3560de0ccdfd2e3c7189adc3eb434245a32b3802bb1",
        "after": "4f27f9bde8e90c933b8448b0ecba6bfb2b9f8713f296d8b7750234b827702092"
    },
    "app/home/computer-client/page.tsx": {
        "before": "790d7363b8a7eb9252dfe4023397a20b13697b6163ed12d364d9ea3a0bc60b16",
        "after": "aa7ab1fa00cac515cfb525c58c39be165bafc53f6759669ed41df4b0604d65a8"
    },
    "lib/tablet/queries.ts": {
        "before": "d259c3c625b8fe95e197a23e5697dd0d0d6dbd1e23160ceae38d3d1920ba818b",
        "after": "9e0eb20fa2a2d3d6c9aed5145e87d6f36e72830aa63ab9c726ed4c7a8771f528"
    },
    "tests/tablet-order-ui.spec.ts": {
        "before": "131a5bb0b60c87786b51a3de0d8eb2be355f3b4adc78111fdb882312264059ca",
        "after": "a04c05f3d919e7b3b2aa5d7632e7620ba811b2a9b6a9cc61b0d1a0151223d971"
    }
}
const SUBJECT = 'EXACT_FIELD_UX_ADMISSION_APPROVAL'
const TIMESTAMP_MEANING = 'PROPOSED_GIT_METADATA_ACTUAL_AUTHORITY_AND_EXECUTION_RECORDED_EXTERNALLY'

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

function authorityReceipt(authorization) {
    return [
        '# Founder Exact Field UX Admission',
        '',
        SUBJECT,
        TASK,
        BASE,
        PRODUCTION,
        PRODUCT_TREE,
        PRODUCT_MANIFEST,
        authorization.approvedAt,
        authorization.validUntil,
        TIMESTAMP_MEANING,
        'NO_TEST_WAIVER',
        '',
        'This text is prepared for exact approval. Authority requires actual Founder approval of the separately sealed admission manifest and trusted main registration.',
        'Actual approval and execution times are kept in the external journal. Product release, production changes and FIELD are excluded.',
        '',
    ].join('\n')
}

function verifyRegistration(g, registration) {
    assert.deepEqual(g.parents(registration), [BASE])
    same(g.paths(BASE, registration), PATHS)
    const record = JSON.parse(g.blob(registration, RECORD))
    same(Object.keys(record), [
        'schemaVersion', 'taskId', 'status', 'baseMain', 'baseTree', 'baseProduction', 'productTree', 'productManifestSha256',
        'productPaths', 'registeredPathsSha256', 'authorization', 'reviewPath', 'migrationCount', 'releaseAuthority', 'fieldVerified',
    ])
    assert.deepEqual({
        schemaVersion: record.schemaVersion, taskId: record.taskId, status: record.status, baseMain: record.baseMain,
        baseTree: record.baseTree, baseProduction: record.baseProduction, productTree: record.productTree, productManifestSha256: record.productManifestSha256,
        productPaths: record.productPaths, reviewPath: record.reviewPath, migrationCount: record.migrationCount,
        releaseAuthority: record.releaseAuthority, fieldVerified: record.fieldVerified,
    }, {
        schemaVersion: 1, taskId: TASK, status: 'EXACT_TEST_INPUT_SUCCESSOR_FIELD_PENDING', baseMain: BASE,
        baseTree: BASE_TREE, baseProduction: PRODUCTION, productTree: PRODUCT_TREE, productManifestSha256: PRODUCT_MANIFEST,
        productPaths: PRODUCT, reviewPath: REVIEW, migrationCount: 0, releaseAuthority: false, fieldVerified: false,
    })
    same(Object.keys(record.registeredPathsSha256), PATHS.filter(path => path !== RECORD))
    for (const path of PATHS) assert.match(g.text('ls-tree', registration, '--', path), /^100644 blob /)
    for (const [path, digest] of Object.entries(record.registeredPathsSha256)) {
        assert.match(digest, /^[0-9a-f]{64}$/)
        assert.equal(sha(g.blob(registration, path)), digest)
    }
    const prior = g.blob(BASE, OLD)
    const before = prior.toString()
    const call = 'function readCoreEnvSuccessor(root){\n'
    assert(before.includes(call))
    assert.deepEqual(g.blob(registration, OLD), Buffer.from(before.replace(call, call + DISPATCH)))

    const authorization = record.authorization
    same(Object.keys(authorization), ['approvedBy', 'status', 'receipt', 'approvedAt', 'validUntil', 'revokedAt', 'timestampMeaning'])
    assert.equal(authorization.approvedBy, 'Founder')
    assert.equal(authorization.status, 'APPROVED')
    assert.equal(authorization.receipt, AUTH)
    assert.equal(authorization.revokedAt, null)
    assert.equal(authorization.timestampMeaning, TIMESTAMP_MEANING)
    const start = boundedDate(authorization.approvedAt), expiry = boundedDate(authorization.validUntil)
    assert(start <= g.time(registration) && g.time(registration) < expiry && g.time(registration) >= g.time(BASE))
    assert.deepEqual(g.blob(registration, AUTH), Buffer.from(authorityReceipt(authorization)))

    const review = JSON.parse(g.blob(registration, REVIEW))
    same(Object.keys(review), ['schemaVersion', 'verdict', 'readOnly', 'freshContext', 'reviewer', 'sourceMain', 'production', 'productTree', 'reviewedCodeSha256', 'reviewResultSha256', 'fieldVerified'])
    assert.equal(review.schemaVersion, 1)
    assert.equal(review.verdict, 'PASS')
    assert.equal(review.readOnly, true)
    assert.equal(review.freshContext, true)
    assert.equal(review.sourceMain, BASE)
    assert.equal(review.production, PRODUCTION)
    assert.equal(review.productTree, PRODUCT_TREE)
    assert.equal(review.fieldVerified, false)
    assert.equal(typeof review.reviewer, 'string')
    assert(review.reviewer.trim().length > 0)
    assert.match(review.reviewResultSha256, /^[0-9a-f]{64}$/)
    assert.deepEqual(review.reviewedCodeSha256, Object.fromEntries([OLD, SELF, TEST].map(path => [path, record.registeredPathsSha256[path]])))

    const scope = JSON.parse(g.blob(registration, SCOPE))
    assert.deepEqual(scope, {
        version: 1, taskId: TASK, featureBranch: BRANCH, lineageMode: 'PRE_COMMIT_CONTENT_SHA256',
        baseOriginMainSha: BASE, authorizationType: 'FOUNDER_APPROVED_TASK_SCOPED_EXCEPTION', trustedRef: 'origin/main',
        status: 'ACTIVE', authorizedPaths: [CASHIER], authorizedPathSha256: { [CASHIER]: PRODUCT[CASHIER].after },
        approvedBy: 'Founder', createdAt: authorization.approvedAt, approvedAt: authorization.approvedAt, closeAfter: 'FEATURE_MERGE',
        reason: 'Exact Field UX cashier content only. Requires actual Founder approval of the bound admission package.',
    })
    return { scope, start, expiry }
}

function verifyProduct(g, registration, product, expiry) {
    assert.deepEqual(g.parents(product), [registration])
    assert(g.time(product) >= g.time(registration) && g.time(product) < expiry)
    same(g.paths(registration, product), Object.keys(PRODUCT))
    for (const [path, digest] of Object.entries(PRODUCT)) {
        assert.match(g.text('ls-tree', product, '--', path), /^100644 blob /)
        assert.equal(sha(g.blob(BASE, path)), digest.before)
        assert.equal(sha(g.blob(product, path)), digest.after)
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

function readFieldUxSuccessor(root) {
    if (existsSync(resolve(root, 'docs/freezes/ES-CASHIER-REGRESSION-01-EXACT-SUCCESSOR.json'))) return require('./es-cashier-regression-01-successor.cjs').readCashierRegressionSuccessor(root)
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
            const mergeParents = g.parents(merged)
            assert.equal(mergeParents.length, 2)
            assert.equal(mergeParents[0], registration)
            product = mergeParents[1]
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
            productCandidateSha: product, sourceProductTree: PRODUCT_TREE,
            corePaths: g.paths(trusted, head), cashierHash: sha(g.blob(head, CASHIER)),
            recordsHash: sha(g.blob(BASE, 'app/records/page.tsx')),
            status: 'EXACT_FIELD_UX_TEST_INPUT_SUCCESSOR', releaseAuthority: false, fieldVerified: false,
        }
    } catch {
        return null
    }
}

module.exports = { readFieldUxSuccessor }
