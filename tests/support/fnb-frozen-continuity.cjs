'use strict'

// Test-input provenance only. This never issues an approval, status check or release.
// git/text/blob etc. come from the reader after its repository integrity preflight.
const { ok, strictEqual: eq, deepStrictEqual: same } = require('node:assert')
const REG = 'docs/change-gates/FNB-FROZEN-CONTINUITY-V1.json'
const READER = 'tests/support/fnb-sales-records-frozen-successor.cjs'
const PROOF = 'tests/support/fnb-frozen-continuity.cjs'
const VERIFY = [READER, PROOF]
const BOOT = [...VERIFY, REG, 'scripts/test/fnb-frozen-continuity.test.cjs',
  'docs/skills/e-shop-engineering/references/release-and-field.md', 'docs/skills/e-shop-engineering/manifest.sha256']
// One registered successor of one frozen page. The admitted V1 record and its history stay as they are.
const CASHIER = 'app/cashier/page.tsx'
const MOVED = [CASHIER, READER, PROOF]
const NEXT = {
  task: 'ES-DESKTOP-POS-SESSION-CLEAR-01',
  record: 'docs/change-gates/ES-DESKTOP-POS-SESSION-CLEAR-01-FROZEN-SUCCESSOR.json',
  scope: 'docs/change-gates/exceptions/ES-DESKTOP-POS-SESSION-CLEAR-01.json',
  before: '402d66d591337c7092192ba1a5d61966361cfd27926a354892ecdb152f039511',
  after: '2fff20a3ebb7b55cb40a7cf1494745154139a341f96f8211bff4955ba756f6b1',
}
const oid = x => typeof x === 'string' && /^[0-9a-f]{40}$/.test(x)
const digest = x => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x)
const exact = (a, b) => same([...a].sort(), [...b].sort())

function proof({ git, text, blob, parents, tree, changed, sha, main, current, matches }, release) {
  const ancestor = (a, b) => {
    try { git('merge-base', '--is-ancestor', a, b); return true }
    catch (error) { if (error.status === 1) return false; throw error }
  }
  const raw = (a, b) => git('diff-tree', '--no-renames', '-r', '--raw', '-z', '--no-abbrev', '--no-commit-id', a, b, '--')
  const regular = (ref, path) => {
    ok(/^100644 blob [a-f0-9]{40}\t/.test(text('--literal-pathspecs', 'ls-tree', ref, '--', path)))
    return sha(blob(ref, path))
  }
  function linear(base, tip, visit) {
    ok(ancestor(base, tip), 'unrelated base')
    let previous = base
    for (const commit of text('rev-list', '--reverse', base + '..' + tip).split('\n').filter(Boolean)) {
      eq(parents(commit), previous, 'non-linear delta')
      visit(previous, commit)
      previous = commit
    }
    eq(previous, tip)
  }
  function picked(base, commit) {
    eq(parents(commit), base)
    const message = text('show', '-s', '--format=%B', commit)
    const source = message.match(/\n\(cherry picked from commit ([a-f0-9]{40})\)$/)?.[1]
    ok(oid(source) && message.split('cherry picked from commit').length === 2, 'ambiguous source')
    const parent = parents(source)
    ok(oid(parent) && ancestor(source, main), 'untrusted source')
    const patch = raw(base, commit)
    ok(patch.length && patch.equals(raw(parent, source)), 'different object, mode or path')
    return { source, patch }
  }

  // A trial is the actual fetched pair, never an arbitrary two-parent local merge.
  // The operator separately checks freshness against the platform at each admission.
  const refs = text('for-each-ref', '--format=%(refname) %(objectname)', 'refs/eshop/pull/')
    .split('\n').filter(Boolean)
  function trial(commit) {
    const [first, second, ...more] = parents(commit).split(' ')
    if (first !== main || !second || more.length) return null
    const row = refs.find(r => /^refs\/eshop\/pull\/[1-9][0-9]*\/merge /.test(r) && r.endsWith(' ' + commit))
    if (!row) return null
    ok(refs.includes(row.split('/merge ')[0] + '/head ' + second), 'stale trial')
    eq(tree(commit), tree(second))
    return second
  }

  // A paired proposal can exercise the assertion before approval; it cannot
  // activate this registration. Only the protected first-parent merge does so.
  function bootstrap() {
    const child = trial(current)
    if (child) return child
    const head = refs.find(r => /^refs\/eshop\/pull\/[1-9][0-9]*\/head /.test(r) && r.endsWith(' ' + current))
    if (!head) return null
    const merge = refs.find(r => r.startsWith(head.split('/head ')[0] + '/merge '))?.split(' ')[1]
    return oid(merge) && trial(merge) === current ? current : null
  }
  const registered = !!text('ls-tree', main, '--', REG)
  const proposal = !registered && bootstrap()
  if (!registered) ok(!release && proposal, 'registration requires a fetched trial')
  const authority = registered ? main : proposal
  const bytes = blob(authority, REG)
  const r = JSON.parse(bytes)
  // The observed historical proof is immutable. Candidate/file identities are bound
  // separately by the exact registration graph and GitHub's protected merge.
  const { mainFiles, projectionReader, source: projection, ...history } = r
  eq(sha(JSON.stringify(history)), '4ecc58cf21e4144a5080eb56b0bd8d5e327271f39e5c58c7e53a15b8c11c4783')
  eq(r.version, 1)
  eq(r.purpose, 'TEST_INPUTS_ONLY')
  eq(r.releaseAuthority, false)
  eq(r.fieldVerified, false)
  const { base, production, anchor, inputs, receipts } = history
  const source = projection
  ok([base, production, source, anchor].every(oid))
  ok(ancestor(production, base) && ancestor(base, main))
  let connection = proposal
  if (registered) {
    const first = text('log', '--reverse', '--first-parent', '--format=%H', base + '..' + main, '--', REG).split('\n')[0]
    ok(oid(first))
    const [parent, feature, ...extra] = parents(first).split(' ')
    ok(parent === base && oid(feature) && !extra.length && tree(first) === tree(feature))
    ok(bytes.equals(blob(first, REG)), 'registration rewritten')
    ok(ancestor(source, main))
    connection = feature
  } else {
    eq(main, base)
    eq(text('rev-parse', '--verify', 'refs/remotes/origin/release'), production)
  }
  const [draft, boundSource, ...extra] = parents(connection).split(' ')
  ok(oid(draft) && !extra.length && boundSource === source)
  eq(parents(draft), base)
  eq(tree(connection), tree(draft))
  exact(changed(base, draft), BOOT)
  eq(parents(source), production)
  exact(changed(production, source), VERIFY)
  exact(Object.keys(mainFiles), BOOT.filter(p => p !== REG))
  for (const [path, expected] of Object.entries(mainFiles)) eq(regular(draft, path), expected)
  eq(regular(source, PROOF), mainFiles[PROOF])
  eq(regular(source, READER), projectionReader)
  eq(regular(base, READER), r.previousMainReader)
  eq(regular(production, READER), r.previousProductionReader)
  eq(regular(connection, REG), sha(bytes))
  ok(digest(r.inventory) && sha(JSON.stringify(inputs)) === r.inventory)
  const locked = new Set([...inputs, ...Object.keys(receipts), PROOF, REG, NEXT.record])
  // Main side only. A release needs its own registration and stays blocked once main has moved.
  const next = registered && !release ? successor() : null
  const files = next?.files ?? mainFiles
  const expectedReader = release ? projectionReader : files[READER]
  ok(matches(PROOF, files[PROOF]) && matches(READER, expectedReader), 'verification files')
  for (const [path, expected] of Object.entries(receipts)) {
    eq(regular(base, path), expected)
    eq(regular(main, path), expected)
  }

  // The exact bytes must already be registered on main by their own protected merge,
  // and the page, reader and proof may land only together, once.
  function successor() {
    const record = blob(main, NEXT.record)
    const s = JSON.parse(record)
    same([s.taskId, s.status, s.approvedBy, s.releaseAuthority, s.fieldVerified],
      [NEXT.task, 'APPROVED', 'Founder', false, false])
    exact(Object.keys(s.successorSha256), MOVED)
    ok(Object.values(s.successorSha256).every(digest))
    eq(s.successorSha256[CASHIER], NEXT.after)
    exact(Object.keys(s.predecessorSha256), MOVED)
    same(MOVED.map(p => s.predecessorSha256[p]), [NEXT.before, mainFiles[READER], mainFiles[PROOF]])
    const landed = (from, path) => {
      const commit = text('log', '--reverse', '--first-parent', '--format=%H', from + '..' + main, '--', path).split('\n')[0]
      if (!commit) return null
      const [parent, feature, ...extra] = parents(commit).split(' ')
      ok(oid(parent) && oid(feature) && !extra.length && tree(commit) === tree(feature), 'not an exact protected merge')
      return { commit, paths: changed(parent, commit) }
    }
    const registration = landed(base, NEXT.record)
    exact(registration.paths, [NEXT.record, NEXT.scope])
    ok(record.equals(blob(registration.commit, NEXT.record)), 'successor rewritten')
    const grantBytes = blob(registration.commit, NEXT.scope)
    eq(sha(grantBytes), s.scopeSha256)
    const grant = JSON.parse(grantBytes)
    same([grant.taskId, grant.status, grant.approvedBy], [NEXT.task, 'ACTIVE', 'Founder'])
    // The PR Scope Guard needs every file of the pull request sealed there. Of the frozen ones, only these three.
    exact(grant.authorizedPaths.filter(p => locked.has(p)), MOVED)
    exact(Object.keys(grant.authorizedPathSha256), grant.authorizedPaths)
    for (const path of MOVED) eq(grant.authorizedPathSha256[path], s.successorSha256[path])
    for (const path of MOVED) eq(regular(registration.commit, path), s.predecessorSha256[path])
    const admission = landed(registration.commit, CASHIER)
    if (admission) exact(admission.paths.filter(p => locked.has(p)), MOVED)
    return { record, files: s.successorSha256, admitted: !!admission }
  }

  function inventory(ref) {
    const list = git('--literal-pathspecs', 'ls-tree', '-z', ref, '--', ...inputs, PROOF)
    const rows = list.toString().split('\0').filter(Boolean)
    eq(rows.length, inputs.length + 1, 'missing frozen path')
    ok(rows.every(row => /^100644 blob [a-f0-9]{40}\t/.test(row)), 'non-regular frozen path')
    return list
  }
  const admitted = inventory(draft)
  // Every other frozen path must still be the admitted object, mode and path.
  const others = list => list.toString().split('\0').filter(row => !MOVED.some(p => row.endsWith('\t' + p))).join('\0')
  const succeeded = ref => others(inventory(ref)) === others(admitted) && MOVED.every(p => regular(ref, p) === files[p])
  if (registered) ok(next?.admitted ? succeeded(main) : admitted.equals(inventory(main)), 'landed main input changed')
  if (!release) {
    ok(next ? succeeded(current) : admitted.equals(inventory(current)), 'checkout input changed')
    ok(matches(REG, sha(bytes)) && (!next || matches(NEXT.record, sha(next.record))))
    if (registered) {
      if (!ancestor(current, main)) {
        const head = trial(current) || current
        const check = (from, to) => {
          for (const path of changed(from, to)) {
            ok(!locked.has(path) || (!next.admitted && MOVED.includes(path)), 'protected path touched: ' + path)
          }
        }
        const [previous, updated, ...others] = parents(head).split(' ')
        if (updated) {
          // A normal PR branch update must preserve both the old feature patch and the new main.
          ok(!others.length && updated === main && !ancestor(previous, main), 'unexpected merge')
          const fork = text('merge-base', '--all', main, previous)
          ok(oid(fork) && fork !== main)
          linear(fork, previous, check)
          ok(raw(fork, previous).equals(raw(main, head)), 'manual sync edits')
        } else {
          linear(main, head, check)
        }
      }
    }
    if (registered) return { expectedReader, previous: r.previousMainReader, cashierHash: files[CASHIER] }
  }

  // Reconstruct the exact historical release. The original reader still proves
  // the handoff and every predecessor against the immutable anchor afterwards.
  const handoff = JSON.parse(blob(main, r.handoff))
  ok(receipts[r.handoff] && handoff.candidates.some(c => c.role === 'PRIMARY' &&
    c.releaseSha === anchor && c.releaseTree === tree(anchor) && c.readerSha256 === r.previousProductionReader))
  const replacements = new Map([[READER, expectedReader]])
  let before = anchor
  for (const step of r.history) {
    ok(oid(step.commit) && oid(step.source) && oid(step.tree) && step.base === before)
    const { source: original, patch } = picked(before, step.commit)
    eq(step.source, original)
    eq(tree(step.commit), step.tree)
    eq(sha(patch), step.rawSha256)
    ok(receipts[step.record])
    const record = JSON.parse(blob(main, step.record))
    eq(record.approvedBy, 'Founder')
    eq(record.taskId, step.task)
    let hashes
    const paths = changed(before, step.commit)
    if (record.status === 'ENGINEERING_ADMISSION_APPROVED') {
      const { release: admission } = record
      same([admission.base, admission.source, admission.commit, admission.tree], [before, original, step.commit, step.tree])
      hashes = admission.productFiles
      exact(Object.keys(hashes), paths)
    } else {
      eq(record.status, 'CLOSED')
      eq(record.approvalSource.workbenchProjectionTree, step.tree)
      ok(oid(record.featureMergeCommitSha) && ancestor(original, record.featureMergeCommitSha) &&
        ancestor(record.featureMergeCommitSha, main))
      hashes = record.authorizedPathSha256
    }
    exact(paths.filter(p => locked.has(p)), step.frozenChanges)
    for (const path of paths) eq(regular(step.commit, path), hashes[path])
    for (const path of step.frozenChanges) {
      ok(inputs.includes(path) && !VERIFY.includes(path))
      replacements.set(path, hashes[path])
    }
    before = step.commit
  }
  eq(before, production)
  if (!release) return { expectedReader, previous: r.previousMainReader }
  const live = text('rev-parse', '--verify', 'refs/remotes/origin/release')
  ok(oid(live) && ancestor(production, live) && ancestor(live, current), 'stale production lineage')
  ok(inventory(source).equals(inventory(current)), 'projection input changed')
  const seen = new Map()
  linear(production, current, (from, to) => {
    const { source: original } = picked(from, to)
    ok(!seen.has(original), 'duplicate source')
    const paths = changed(from, to)
    for (const [prior, files] of seen) {
      ok(!ancestor(original, prior), 'reversed order')
      if (!ancestor(prior, original)) ok(!paths.some(p => files.has(p)), 'parallel overlap')
    }
    if (original !== source) for (const path of paths) {
      ok(!locked.has(path) && !path.startsWith('prisma/'), 'requires new release registration')
    }
    seen.set(original, new Set(paths))
  })
  ok(seen.has(source), 'missing verification source')
  return { anchor, replacements }
}

module.exports = { proof }
