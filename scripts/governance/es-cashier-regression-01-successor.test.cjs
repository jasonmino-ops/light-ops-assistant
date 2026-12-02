'use strict'

const assert = require('node:assert/strict')
const { execFileSync, spawnSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { mkdtempSync, readFileSync, realpathSync, writeFileSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const test = require('node:test')

const reader = 'scripts/governance/es-cashier-regression-01-successor.cjs'
const recordPath = 'docs/freezes/ES-CASHIER-REGRESSION-01-EXACT-SUCCESSOR.json'
const authPath = 'docs/releases/evidence/ES-CASHIER-REGRESSION-01/founder-authorization.md'
const reviewPath = 'docs/releases/evidence/ES-CASHIER-REGRESSION-01/successor-review.json'
const cashier = 'app/cashier/page.tsx'
const ref = 'refs/remotes/origin/main'

test('exact cashier regression registration, feature, merge and closure keep frozen checks fail closed', async t => {
    const graphPath = process.env.ES_CASHIER_REGRESSION_REHEARSAL_GRAPH
    assert(graphPath, 'A local exact-admission rehearsal graph must be supplied')
    const graph = JSON.parse(readFileSync(graphPath, 'utf8'))
    assert.equal(graph.externalAuthority, false)
    assert.equal(graph.releaseAuthority, false)
    const { G, P, M, C } = graph.objects
    const temp = realpathSync(mkdtempSync(join(tmpdir(), 'cashier-regression-admission-')))
    const root = join(temp, 'repo')
    t.after(() => rmSync(temp, { recursive: true, force: true }))
    const env = {
        PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
        GIT_AUTHOR_NAME: 'Synthetic Test', GIT_AUTHOR_EMAIL: 'test@eshop.invalid',
        GIT_COMMITTER_NAME: 'Synthetic Test', GIT_COMMITTER_EMAIL: 'test@eshop.invalid',
        GIT_AUTHOR_DATE: M.commitTimeMetadata, GIT_COMMITTER_DATE: M.commitTimeMetadata,
    }
    const git = (...args) => execFileSync('git', ['--no-replace-objects', ...args], {
        cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'],
    }).toString().trim()
    execFileSync('git', ['clone', '--no-local', '--no-checkout', graph.repo, root], { env, stdio: 'pipe' })
    execFileSync('git', ['unpack-objects', '-q'], { cwd: root, env, input: readFileSync(graph.objectPack), stdio: ['pipe', 'pipe', 'pipe'] })
    git('remote', 'set-url', 'origin', 'https://github.com/jasonmino-ops/light-ops-assistant.git')
    git('remote', 'set-url', '--push', 'origin', join(temp, 'NO-PUSH'))
    const go = (head, trusted, branch = 'main') => {
        git('checkout', '--quiet', '-f', '-B', branch, head)
        git('update-ref', ref, trusted)
    }
    go(G.sha, G.sha)
    const read = () => require(join(root, reader)).readCashierRegressionSuccessor(root)
    const guard = (...files) => spawnSync(process.execPath, ['scripts/guards/check-change-scope.js', '--task-id',
        graph.subject, '--files', files.join(',')], { cwd: root, env, encoding: 'utf8' })
    const change = (path, value) => writeFileSync(join(root, path), JSON.stringify(value, null, 2) + '\n')
    const json = path => JSON.parse(readFileSync(join(root, path), 'utf8'))
    const commit = (tree, ...parents) => git('commit-tree', tree, ...parents.flatMap(value => ['-p', value]), '-m', 'SYNTHETIC ADVERSARIAL INPUT')
    const commitWorking = (...parents) => {
        git('add', '-A')
        return commit(git('write-tree'), ...parents)
    }
    const checksum = bytes => createHash('sha256').update(bytes).digest('hex')
    const withClock = (at, execute) => {
        const previous = Date.now
        Date.now = () => Date.parse(at)
        try { execute() } finally { Date.now = previous }
    }

    await t.test('registration is inert before trusted main and recognizes original cashier only after registration', () => {
        go(G.sha, graph.sourceMain)
        assert.equal(read(), null)
        go(G.sha, G.sha)
        const valid = read()
        assert.equal(valid?.mode, 'REGISTERED_BASE')
        assert.deepEqual(valid.corePaths, [])
        assert.equal(valid.cashierHash, checksum(readFileSync(join(root, cashier))))
        assert.equal(valid.releaseAuthority, false)
        assert.equal(valid.fieldVerified, false)
    })

    await t.test('exact branch, overlay and actual original Scope Guard', () => {
        go(P.sha, G.sha, graph.branch)
        withClock(P.commitTimeMetadata, () => {
            assert.equal(read()?.mode, 'REGISTERED_PRODUCT')
            assert.equal(read()?.mainline, false)
            assert.equal(read()?.corePaths.length, 4)
        })
        assert.equal(spawnSync(process.execPath, ['scripts/guards/check-change-scope.js', '--files', cashier], { cwd: root, env, encoding: 'utf8' }).status, 1)
        assert.equal(guard(cashier).status, 0)
        assert.match(guard(cashier).stdout, /exception: ES-CASHIER-REGRESSION-01/)
        assert.equal(guard('app/cashier/launch/page.tsx').status, 1)
        assert.equal(guard('prisma/schema.prisma').status, 1)
        for (const file of ['app/api/sales/route.ts', 'lib/session.ts', 'app/api/print/jobs/route.ts']) assert.equal(guard(file).status, 1)
        go(P.sha, G.sha, 'another-branch')
        assert.equal(read(), null)
        assert.equal(guard(cashier).status, 1)
    })

    await t.test('draft, unexpected or corrupt checkout has no access to the recognized contracts', () => {
        go(P.sha, G.sha, graph.branch)
        const product = readFileSync(join(root, cashier))
        writeFileSync(join(root, cashier), Buffer.concat([product, Buffer.from('\n// synthetic drift')]))
        assert.equal(read(), null)
        assert.equal(guard(cashier).status, 1)
        git('add', cashier)
        assert.equal(read(), null)
        go(P.sha, G.sha, graph.branch)
        git('update-index', '--assume-unchanged', cashier)
        assert.equal(read(), null)
        git('update-index', '--no-assume-unchanged', cashier)
        writeFileSync(join(root, 'unsigned-scope.json'), '{}')
        assert.equal(read(), null)
        rmSync(join(root, 'unsigned-scope.json'))
        writeFileSync(join(root, 'app/desktop/tablet/useTabletSummary.ts'), 'unsigned polling bypass\n')
        assert.equal(read(), null)
        go(P.sha, G.sha, graph.branch)
        git('config', 'filter.synthetic.clean', 'cat')
        assert.equal(read(), null)
        git('config', '--remove-section', 'filter.synthetic')
        process.env.GIT_CONFIG_COUNT = '0'
        try { assert.equal(read(), null) } finally { delete process.env.GIT_CONFIG_COUNT }
    })

    await t.test('a forged scope, weakened policy, review or receipt does not register even when its hash is updated', () => {
        const revoke = v => { v.authorization.revokedAt = G.commitTimeMetadata }
        const widenedScope = v => {
            v.authorizedPaths.push('prisma/schema.prisma')
            v.authorizedPathSha256['prisma/schema.prisma'] = 'a'.repeat(64)
        }
        const failedReview = v => { v.verdict = 'FAIL' }
        for (const [path, transform] of [[recordPath, revoke], [graph.scopePath, widenedScope], [reviewPath, failedReview]]) {
            go(G.sha, G.sha)
            const value = json(path)
            transform(value)
            change(path, value)
            if (path !== recordPath) {
                const outer = json(recordPath)
                outer.registeredPathsSha256[path] = checksum(readFileSync(join(root, path)))
                change(recordPath, outer)
            }
            const bad = commitWorking(graph.sourceMain)
            go(bad, bad)
            assert.equal(read(), null)
        }
        go(G.sha, G.sha)
        const receipt = readFileSync(join(root, authPath), 'utf8') + 'Authorization was denied.\n'
        writeFileSync(join(root, authPath), receipt)
        const outer = json(recordPath)
        outer.registeredPathsSha256[authPath] = checksum(Buffer.from(receipt))
        change(recordPath, outer)
        const bad = commitWorking(graph.sourceMain)
        go(bad, bad)
        assert.equal(read(), null)
    })

    await t.test('fast forward, incorrect parent order, product drift and early closure are rejected', () => {
        go(P.sha, P.sha)
        assert.equal(read(), null)
        go(M.sha, M.sha)
        assert.equal(read()?.mode, 'MERGED_PRODUCT_SCOPE_ACTIVE')
        const reversed = commit(M.tree, P.sha, G.sha)
        go(reversed, reversed)
        assert.equal(read(), null)
        const wrongTree = commit(G.tree, G.sha, P.sha)
        go(wrongTree, wrongTree)
        assert.equal(read(), null)
        const earlyClosure = commit(C.tree, G.sha)
        go(earlyClosure, earlyClosure)
        assert.equal(read(), null)
        go(M.sha, M.sha)
        const cashierBytes = readFileSync(join(root, cashier))
        writeFileSync(join(root, cashier), Buffer.concat([cashierBytes, Buffer.from('\n// different product')]))
        const product = commitWorking(G.sha)
        const merge = commit(git('rev-parse', product + '^{tree}'), G.sha, product)
        go(merge, merge)
        assert.equal(read(), null)
    })

    await t.test('closure verifies the exact merge, closure path, and stable historical access after expiry', () => {
        const { startNotBefore, endExclusive } = graph.executorWindowProposal
        go(P.sha, G.sha, graph.branch)
        withClock(endExclusive, () => assert.equal(read(), null))
        withClock(new Date(Date.parse(startNotBefore) - 1000).toISOString(), () => assert.equal(read(), null))
        go(G.sha, G.sha)
        withClock(endExclusive, () => assert.equal(read()?.mode, 'REGISTERED_BASE'))
        go(M.sha, M.sha)
        withClock(endExclusive, () => assert.equal(read()?.mode, 'MERGED_PRODUCT_SCOPE_ACTIVE'))
        go(C.sha, C.sha)
        assert.equal(read()?.mode, 'MERGED_PRODUCT_SCOPE_CLOSED')
        withClock(endExclusive, () => assert.equal(read()?.mode, 'MERGED_PRODUCT_SCOPE_CLOSED'))
        go(C.sha, C.sha, graph.branch)
        assert.equal(guard(cashier).status, 1)
        assert.match(guard(cashier).stdout, /not ACTIVE/)
        go(C.sha, C.sha)
        const closed = json(graph.scopePath)
        closed.featureMergeCommitSha = P.sha
        change(graph.scopePath, closed)
        const incorrect = commitWorking(M.sha)
        go(incorrect, incorrect)
        assert.equal(read(), null)
    })
})
