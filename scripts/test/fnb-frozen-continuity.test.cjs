'use strict'
// Isolated unit graphs only. No ref writes, no approval or deployment fixtures.
// Real preimages, release history and records come from Git, never a simulated remote.
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { proof } = require('../../tests/support/fnb-frozen-continuity.cjs')
const REG = 'docs/change-gates/FNB-FROZEN-CONTINUITY-V1.json'
const bytes = readFileSync(REG)
const record = JSON.parse(bytes)
const { base, production, source, anchor, history } = record
const sha = b => createHash('sha256').update(b).digest('hex')
const cache = new Map()
function real(...args) {
  const key = JSON.stringify(args)
  if (!cache.has(key)) cache.set(key, execFileSync('git', ['--no-replace-objects', ...args]))
  return cache.get(key)
}
// The protected merge that admitted the V1 record; its files are the frozen preimages.
const V1 = '5a13350be965efa74ddd24dc691e5505aa5899ae'
const CASHIER = 'app/cashier/page.tsx'
const MOVED = [CASHIER, 'tests/support/fnb-sales-records-frozen-successor.cjs', 'tests/support/fnb-frozen-continuity.cjs']
// The first successor is real: its registration and landing merges are on main and its bytes come from there.
const FIRST = { granted: '70e53ff6490f0ff254ac3cbdae5ca78424d8d666', landed: '6b67f8c860a02d930d4d495bcfde18608bf12483',
  record: 'docs/change-gates/ES-DESKTOP-POS-SESSION-CLEAR-01-FROZEN-SUCCESSOR.json',
  scope: 'docs/change-gates/exceptions/ES-DESKTOP-POS-SESSION-CLEAR-01.json' }
// The second is the one these files belong to. Every graph below varies it on top of the real first.
const NEXT = 'docs/change-gates/ES-LOCAL-FIRST-M2-0A-FROZEN-SUCCESSOR.json'
const SCOPE = 'docs/change-gates/exceptions/ES-LOCAL-FIRST-M2-0A.json'
const v1File = path => real('cat-file', 'blob', V1 + ':' + path)
const before = path => real('cat-file', 'blob', FIRST.landed + ':' + path)
const hashes = read => Object.fromEntries(MOVED.map(path => [path, sha(read(path))]))
const scope = { taskId: 'ES-LOCAL-FIRST-M2-0A', status: 'ACTIVE', approvedBy: 'Founder',
  authorizedPaths: [...MOVED, 'tests/ordinary.spec.ts'],
  authorizedPathSha256: { ...hashes(path => readFileSync(path)), 'tests/ordinary.spec.ts': sha('x') } }
const successor = { taskId: scope.taskId, status: 'APPROVED', approvedBy: 'Founder', releaseAuthority: false,
  fieldVerified: false, predecessorSha256: hashes(before), successorSha256: hashes(path => readFileSync(path)) }
const ids = ('draft connection trial registration projection grant granted early fix linear landed topic late sync ' +
  'candidate part partial touch back slip firstGrant firstGranted firstFix firstLanded detour returned').split(' ')
const [draft, connection, trial, registered, release, grant, granted, early, fix, linearFix, landed, feature, late, sync,
  candidate, part, partial, touch, back, slip, firstGrant, firstGranted, firstFix, firstLanded, detour, returned] = ids.map(s => sha('unit:' + s).slice(0, 40))

function check(head, options = {}) {
  const main = options.bootstrap ? base : options.main ?? landed
  const open = options.slip ? slip : options.detour ? returned : options.firstOpen ? firstGranted : firstLanded
  const parents = new Map([[draft, base], [connection, draft + ' ' + source], [trial, base + ' ' + connection],
    [registered, base + ' ' + connection], [release, production], [slip, firstLanded], [grant, open],
    [firstGrant, registered], [firstGranted, registered + ' ' + firstGrant], [firstFix, firstGranted],
    [firstLanded, firstGranted + ' ' + firstFix], [detour, firstLanded], [returned, detour],
    [granted, options.squash ? open : open + ' ' + grant], [early, firstLanded],
    [part, granted], [partial, granted + ' ' + part], [fix, options.split ? partial : early + ' ' + granted],
    [linearFix, granted], [landed, options.squashFix ? granted : (options.split ? partial : granted) + ' ' + fix],
    [touch, landed], [back, touch], [feature, landed], [late, granted], [sync, late + ' ' + landed],
    [candidate, main + ' ' + fix]])
  // Files of each unit commit, as a delta from the real base commit.
  const file = (path, value) => [path, Buffer.isBuffer(value) ? value : Buffer.from(value)]
  const v1 = new Map([file(REG, options.blob || bytes), ...Object.keys(record.mainFiles).map(p => file(p, v1File(p)))])
  const firstScope = options.firstScope || real('cat-file', 'blob', FIRST.granted + ':' + FIRST.scope)
  const firstRecord = options.firstRecord || real('cat-file', 'blob', FIRST.granted + ':' + FIRST.record)
  const firstNext = new Map([...v1, file(FIRST.scope, firstScope), file(FIRST.record, firstRecord)])
  const firstDone = new Map([...firstNext, ...MOVED.map(path => file(path, before(path))), ...(options.firstExtra || []).map(p => file(p, 'x'))])
  const old = options.slip ? new Map([...firstDone, file(CASHIER, 'slip')]) : options.firstOpen ? firstNext : firstDone
  const scopeBytes = JSON.stringify({ ...scope, ...options.scope })
  const next = new Map([...old, file(SCOPE, scopeBytes), file(NEXT, JSON.stringify(
    { ...successor, scopeSha256: sha(scopeBytes), ...options.successor })), ...(options.grantExtra || []).map(p => file(p, 'x'))])
  const moved = (options.moved || MOVED).map(path => file(path, path === CASHIER && options.page || readFileSync(path)))
  const done = new Map([...next, ...moved, ...(options.fixExtra || []).map(p => file(p, 'x'))])
  const topic = file(options.topic || 'app/ordinary.ts', 'topic')
  const files = new Map([[base, new Map()], [draft, new Map([...v1, ...(options.extraPaths || []).map(p => file(p, 'x'))])],
    [registered, v1], [firstGrant, firstNext], [firstGranted, firstNext], [firstFix, firstDone], [firstLanded, firstDone],
    [detour, new Map([...firstDone, file(options.detour || CASHIER, 'detour')])], [returned, firstDone],
    [slip, old], [grant, next], [part, new Map([...next, moved[0]])], [partial, new Map([...next, moved[0]])],
    [touch, new Map([...done, file(options.touch || CASHIER, 'touch')])], [back, done], [granted, next], [early, new Map([...firstDone, ...moved])], [fix, done], [linearFix, done],
    [landed, options.landedEdit ? new Map([...done, file('app/other.ts', 'edit')]) : done], [feature, new Map([...done, topic])], [late, new Map([...next, topic])],
    [sync, new Map([...done, topic, ...(options.syncEdit ? [file('app/other.ts', 'edit')] : [])])], [candidate, done]])
  files.set(connection, files.get(draft))
  files.set(trial, options.wrongTree ? v1 : files.get(draft))
  if (options.wrongTree) files.set(connection, new Map([...v1, file('app/other.ts', 'x')]))
  if (options.drift) files.set(options.drift, new Map([...files.get(options.drift) ?? v1, file(record.inputs[0], 'drift')]))
  if (options.rewrite) files.set(landed, new Map([...done, file(NEXT, JSON.stringify(successor))]))
  if (options.firstRewrite) files.set(landed, new Map([...done, file(FIRST.record, firstRecord + '\n')]))

  const unit = id => files.has(id)
  const at = (id, path) => files.get(id).get(path) ??
    (real('ls-tree', base, '--', path).length ? real('cat-file', 'blob', base + ':' + path) : null)
  const row = (id, path) => at(id, path) && '100644 blob ' + sha(at(id, path)).slice(0, 40) + '\t' + path
  const delta = (a, b) => [...new Set([...files.get(a).keys(), ...files.get(b).keys()])]
    .filter(path => row(a, path) !== row(b, path))
  const list = id => (parents.get(id) || '').split(' ').filter(Boolean)
  const reach = (id, seen = new Set()) => {
    if (!seen.has(id)) { seen.add(id); list(id).forEach(parent => reach(parent, seen)) }
    return seen
  }
  const ancestor = (a, b) => {
    if (!parents.has(b)) return !parents.has(a) && !!real('merge-base', '--is-ancestor', a, b)
    if (parents.has(a)) return reach(b).has(a)
    return [...reach(b)].filter(id => !parents.has(id)).some(id => {
      try { real('merge-base', '--is-ancestor', a, id); return true } catch { return false }
    })
  }
  const git = (...args) => {
    const [command, , a, b] = args
    if (command === '--literal-pathspecs' && args[2] === '-z') {
      const ref = args[3]
      if (ref === release || ref === source) return real(...args.slice(0, 3), source, ...args.slice(4))
      return Buffer.from(args.slice(5).map(path => row(ref, path) + '\0').join(''))
    }
    if (command === 'merge-base' && args[1] === '--is-ancestor') {
      if (!ancestor(a, b)) throw Object.assign(new Error(), { status: 1 })
      return Buffer.alloc(0)
    }
    if (command === 'diff-tree') {
      const [from, tip] = args.slice(-3)
      if (tip === release) return options.wrongPatch ? Buffer.from('bad') : real(...args.slice(0, -2), source, '--')
      if (unit(tip)) return Buffer.from(delta(from, tip).map(path => row(from, path) + '>' + row(tip, path)).sort().join('\0'))
    }
    return real(...args)
  }
  const text = (...args) => {
    const last = args.at(-1)
    if (args[0] === 'for-each-ref') return options.unfetched ? '' :
      'refs/eshop/pull/1/head ' + (options.stale ? feature : options.bootstrap ? connection : fix) +
      '\nrefs/eshop/pull/1/merge ' + (options.bootstrap ? trial : candidate)
    if (args[0] === 'ls-tree') return row(args[1], last) || ''
    if (args[0] === 'log') {
      const [from, to] = args[4].split('..')
      const found = []
      for (let id = to; id !== from; id = list(id)[0]) if (delta(list(id)[0], id).includes(last)) found.unshift(id)
      return found.join('\n')
    }
    if (args[0] === 'rev-parse' && args[1] === '--verify') return options.live ?? production
    if (args[0] === 'rev-list') {
      const [from, to] = last.split('..'), found = []
      for (let id = to; id !== from; id = list(id)[0]) found.unshift(id)
      return found.join('\n')
    }
    if (args[0] === 'merge-base' && args[1] === '--all') return list(list(head)[0])[0]
    if (args[0] === '--literal-pathspecs' && unit(args[2])) return row(args[2], last)
    if (args[0] === 'show' && last === release) return 'unit\n(cherry picked from commit ' + source + ')' + (options.extra || '')
    return real(...args).toString().trim()
  }
  return proof({ main, current: head, git, text, sha,
    tree: id => unit(id) ? sha([...files.get(id).keys()].sort().map(path => row(id, path)).join('\n')) : text('rev-parse', id + '^{tree}'),
    parents: id => parents.get(id) || text('show', '-s', '--format=%P', id),
    changed: (a, b) => unit(a) && unit(b) ? delta(a, b)
      : real('diff', '--no-renames', '--name-only', '-z', a, b === release ? source : b, '--').toString().split('\0').filter(Boolean),
    blob: (id, path) => {
      const value = unit(id) ? at(id, path) : real('cat-file', 'blob', id + ':' + path)
      if (!value) throw new Error('missing ' + path)
      return value
    },
    matches: (path, expected) => path !== options.dirty && (head === release
      ? sha(real('cat-file', 'blob', source + ':' + path)) : sha(at(head, path))) === expected,
  }, head === release)
}

test('bootstrap requires paired trial refs, exact tree, exact scope and history', () => {
  const bootstrap = { bootstrap: true }
  assert.equal(check(trial, bootstrap).previous, record.previousMainReader)
  for (const option of [{ unfetched: true }, { stale: true }, { wrongTree: true }, { extraPaths: ['lib/more.ts'] }])
    assert.throws(() => check(trial, { ...bootstrap, ...option }))
  assert.equal(check(connection, bootstrap).previous, record.previousMainReader)
  assert.throws(() => check(connection, { ...bootstrap, unfetched: true }))
  assert.throws(() => check(connection, { ...bootstrap, live: base }))
  for (const override of [{ releaseAuthority: true }, { history: history.slice(1) }, { inputs: [] }])
    assert.throws(() => check(trial, { ...bootstrap, blob: Buffer.from(JSON.stringify({ ...record, ...override })) }))
})

test('admitted main, linear topic and clean sync preserve the original protected bytes', () => {
  for (const id of [landed, feature, sync]) {
    assert.equal(check(id).previous, record.previousMainReader)
    assert.equal(check(id).cashierHash, sha(readFileSync(CASHIER)))
  }
  for (const topic of [...record.inputs, REG, FIRST.record, NEXT, ...MOVED, ...Object.keys(record.receipts)])
    assert.throws(() => check(feature, { topic }), topic)
  assert.throws(() => check(feature, { topic: Object.keys(record.receipts)[0] }), /protected path/)
  // A later main commit that changes any protected file, the admitted ones included, is refused.
  for (const topic of [record.inputs.find(path => !MOVED.includes(path)), ...MOVED])
    assert.throws(() => check(feature, { main: feature, topic }), /landed main|verification files/)
  assert.throws(() => check(feature, { drift: feature }), /checkout input/)
  assert.throws(() => check(sync, { syncEdit: true }), /sync edits/)
  for (const dirty of [REG, FIRST.record, NEXT, ...MOVED.slice(1)]) assert.throws(() => check(landed, { dirty }))
})

test('the registered successor admits its exact files once and nothing else', () => {
  const open = { main: granted }
  for (const id of [fix, linearFix, candidate]) {
    assert.equal(check(id, open).cashierHash, sha(readFileSync(CASHIER)))
    // Without its own record on main, the same bytes stay blocked.
    for (const main of [registered, firstLanded]) assert.throws(() => check(id, { main }), /missing/)
  }
  // The page, the reader and the proof move together or not at all.
  for (const path of MOVED) assert.throws(() => check(linearFix, { ...open, moved: MOVED.filter(p => p !== path) }))
  const other = record.inputs.find(path => !MOVED.includes(path))
  for (const id of [fix, linearFix]) assert.throws(() => check(id, { ...open, fixExtra: [other] }), /checkout input/)
  assert.throws(() => check(landed, { fixExtra: [Object.keys(record.receipts)[0]] }))
  assert.throws(() => check(landed, { fixExtra: [other] }))
  // They land by one exact protected merge: no squash, no edit in the merge, no separate steps.
  for (const option of [{ squashFix: true }, { landedEdit: true }])
    assert.throws(() => check(landed, option), /exact protected merge/)
  assert.throws(() => check(landed, { split: true }), /deep-equal/)
  // Registered after main had already moved away from the admitted bytes.
  assert.throws(() => check(landed, { slip: true }), /strictly equal/)
  assert.throws(() => check(landed, { slip: true, successor: { predecessorSha256: { ...successor.predecessorSha256,
    [CASHIER]: sha('slip') } } }), /deep-equal/)
  // Another page, even with a record and a scope that agree with it.
  const page = { [CASHIER]: sha('page') }
  assert.throws(() => check(landed, { page: 'page', successor: { successorSha256: { ...successor.successorSha256, ...page } },
    scope: { authorizedPathSha256: { ...scope.authorizedPathSha256, ...page } } }), /strictly equal/)
  // After landing, a change that is undone again is still a change.
  for (const touch of [CASHIER, REG, FIRST.record, NEXT]) assert.throws(() => check(back, { touch }), /protected path/)
})

test('the first successor stays registered, exact and unchanged under the second', () => {
  const open = { main: granted }
  for (const [head, main] of [[fix, open], [landed, {}]]) assert.equal(check(head, main).cashierHash, sha(readFileSync(CASHIER)))
  // The second starts only from the landed first.
  assert.throws(() => check(fix, { ...open, firstOpen: true }), /has not landed/)
  const firstRecord = JSON.parse(real('cat-file', 'blob', FIRST.granted + ':' + FIRST.record))
  const firstScope = JSON.parse(real('cat-file', 'blob', FIRST.granted + ':' + FIRST.scope))
  for (const [head, main] of [[fix, open], [landed, {}]]) {
    for (const override of [{ status: 'DRAFT' }, { approvedBy: 'Claude' }, { releaseAuthority: true }, { scopeSha256: '0'.repeat(64) },
      { successorSha256: { ...firstRecord.successorSha256, [CASHIER]: '0'.repeat(64) } },
      { predecessorSha256: { ...firstRecord.predecessorSha256, [CASHIER]: '0'.repeat(64) } }])
      assert.throws(() => check(head, { ...main, firstRecord: JSON.stringify({ ...firstRecord, ...override }) }), JSON.stringify(override))
    assert.throws(() => check(head, { ...main, firstScope: JSON.stringify({ ...firstScope, status: 'CLOSED' }) }))
    assert.throws(() => check(head, { ...main, firstExtra: [record.inputs.find(path => !MOVED.includes(path))] }))
    // A frozen file that left the registered bytes between the two, and came back, was still changed.
    for (const detour of MOVED) assert.throws(() => check(head, { ...main, detour }), /moved outside/)
  }
  assert.throws(() => check(landed, { firstRewrite: true }), /rewritten|exact protected merge/)
  // The second record must continue from the first, not from the V1 page.
  assert.throws(() => check(fix, { ...open, successor: { predecessorSha256: { ...successor.predecessorSha256,
    [CASHIER]: sha(v1File(CASHIER)) } } }), /deep-equal/)
})

test('the successor record needs an exact Founder approval and its own protected merge', () => {
  const open = { main: granted }
  const wrong = path => ({ ...successor.successorSha256, [path]: '0'.repeat(64) })
  const { [MOVED[2]]: dropped, ...partial } = successor.successorSha256
  for (const override of [{ taskId: 'OTHER' }, { status: 'DRAFT' }, { approvedBy: 'Claude' }, { releaseAuthority: true },
    { fieldVerified: true }, { scopeSha256: '0'.repeat(64) }, { successorSha256: partial },
    { successorSha256: { ...successor.successorSha256, 'app/home/page.tsx': '0'.repeat(64) } },
    ...MOVED.map(path => ({ successorSha256: wrong(path) })), { predecessorSha256: successor.successorSha256 }])
    assert.throws(() => check(fix, { ...open, successor: override }), JSON.stringify(override))
  for (const override of [{ taskId: 'OTHER' }, { status: 'CLOSED' }, { approvedBy: 'Claude' },
    { authorizedPaths: [CASHIER], authorizedPathSha256: { [CASHIER]: scope.authorizedPathSha256[CASHIER] } },
    { authorizedPaths: [...scope.authorizedPaths, REG], authorizedPathSha256: { ...scope.authorizedPathSha256, [REG]: sha(bytes) } },
    { authorizedPaths: [...scope.authorizedPaths, 'app/home/page.tsx'] },
    ...MOVED.map(path => ({ authorizedPathSha256: { ...scope.authorizedPathSha256, [path]: '0'.repeat(64) } }))])
    assert.throws(() => check(fix, { ...open, scope: override }), JSON.stringify(override))
  assert.throws(() => check(fix, { ...open, squash: true }), /exact protected merge/)
  assert.throws(() => check(fix, { ...open, grantExtra: ['app/ordinary.ts'] }))
  assert.throws(() => check(landed, { rewrite: true }), /rewritten/)
})

test('release rechecks historical objects, exact predecessor, mapping and terminal replacement set', () => {
  const past = { main: registered }
  assert.equal(check(release, past).anchor, anchor)
  assert.deepEqual([...check(release, past).replacements.keys()].sort(), [...new Set([
    'tests/support/fnb-sales-records-frozen-successor.cjs', ...history.flatMap(s => s.frozenChanges)])].sort())
  assert.throws(() => check(release, { ...past, extra: '\n(cherry picked from commit ' + source + ')' }), /ambiguous source/)
  assert.throws(() => check(release, { ...past, wrongPatch: true }), /different object/)
  assert.throws(() => check(release, { bootstrap: true }))
  assert.throws(() => check(release, { main: early }), /landed main/)
  assert.throws(() => check(release, { ...past, live: anchor }), /stale production/)
  // Landing the successor on main does not admit it to a release.
  assert.throws(() => check(release), /landed main/)
})
