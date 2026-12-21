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
const [draft, connection, trial, registered, feature, sync, old, release] =
  'draft connection trial registration topic update old projection'.split(' ').map(s => sha('unit:' + s).slice(0, 40))

function check(head, options = {}) {
  const main = options.bootstrap ? base : registered
  const parents = new Map([[draft, base], [connection, draft + ' ' + source], [trial, base + ' ' + connection],
    [registered, base + ' ' + connection], [sync, old + ' ' + registered], [old, base], [feature, registered],
    [release, production]])
  const paths = [REG, ...Object.keys(record.mainFiles)]
  const topic = options.topic || 'app/ordinary.ts'
  const target = options.blob || bytes
  const git = (...args) => {
    const [command, , a, b] = args
    if (command === '--literal-pathspecs' && args[2] === '-z') {
      const ref = args[3]
      if (ref === release || ref === source) return real(...args.slice(0, 3), source, ...args.slice(4))
      return Buffer.from(args.slice(5).map(path =>
        '100644 blob ' + (ref === options.drift ? old : draft) + '\t' + path + '\0').join(''))
    }
    if (command === 'merge-base' && args[1] === '--is-ancestor' && b === registered) {
      if (a === b) return Buffer.alloc(0)
      if (parents.has(a) && a !== registered && ![draft, connection].includes(a)) throw Object.assign(new Error(), { status: 1 })
      return real(command, '--is-ancestor', a, a === source ? source : base)
    }
    if (command === 'merge-base' && args[1] === '--is-ancestor' && parents.has(b)) return Buffer.alloc(0)
    if (command === 'diff-tree') {
      const tip = args.at(-2)
      if (tip === release) return options.wrongPatch ? Buffer.from('bad') : real(...args.slice(0, -2), source, '--')
      if (tip === sync || tip === old) return Buffer.from(options.syncEdit && tip === sync ? 'edit' : 'same')
    }
    return real(...args)
  }
  const text = (...args) => {
    const last = args.at(-1)
    if (args[0] === 'for-each-ref') return options.unfetched ? '' :
      'refs/eshop/pull/1/head ' + (options.stale ? feature : connection) + '\nrefs/eshop/pull/1/merge ' + trial
    if (args[0] === 'ls-tree') return main === registered ? 'registered' : ''
    if (args[0] === 'log') return registered
    if (args[0] === 'rev-parse' && args[1] === '--verify') return options.live ?? production
    if (args[0] === 'rev-list') return last.split('..')[1]
    if (args[0] === 'merge-base' && args[1] === '--all') return base
    if (args[0] === '--literal-pathspecs' && parents.has(args[2])) return '100644 blob ' + draft + '\t' + last
    if (args[0] === 'show' && last === release) return 'unit\n(cherry picked from commit ' + source + ')' + (options.extra || '')
    return real(...args).toString().trim()
  }
  return proof({ main, current: head, git, text, sha,
    tree: id => parents.has(id) ? (options.wrongTree && id === trial ? old : draft) : text('rev-parse', id + '^{tree}'),
    parents: id => parents.get(id) || text('show', '-s', '--format=%P', id),
    changed: (a, b) => b === draft ? [...paths, ...(options.extraPaths || [])] : b === old || b === feature ? [topic]
      : real('diff', '--no-renames', '--name-only', '-z', a, b === release ? source : b, '--').toString().split('\0').filter(Boolean),
    blob: (id, path) => path === REG ? target : parents.has(id) ? readFileSync(path) : real('cat-file', 'blob', id + ':' + path),
    matches: (path, digest) => path !== options.dirty && (head === release
      ? sha(real('cat-file', 'blob', source + ':' + path)) : sha(readFileSync(path))) === digest,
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
  for (const id of [registered, feature, sync]) assert.equal(check(id).previous, record.previousMainReader)
  for (const topic of [...record.inputs, REG, ...Object.keys(record.receipts)])
    assert.throws(() => check(feature, { topic }), /protected path/)
  assert.throws(() => check(registered, { drift: registered }), /landed main/)
  assert.throws(() => check(feature, { drift: feature }), /checkout input/)
  assert.throws(() => check(sync, { syncEdit: true }), /sync edits/)
  assert.throws(() => check(registered, { dirty: REG }))
})

test('release rechecks historical objects, exact predecessor, mapping and terminal replacement set', () => {
  assert.equal(check(release).anchor, anchor)
  assert.deepEqual([...check(release).replacements.keys()].sort(), [...new Set([
    'tests/support/fnb-sales-records-frozen-successor.cjs', ...history.flatMap(s => s.frozenChanges)])].sort())
  assert.throws(() => check(release, { extra: '\n(cherry picked from commit ' + source + ')' }), /ambiguous source/)
  assert.throws(() => check(release, { wrongPatch: true }), /different object/)
  assert.throws(() => check(release, { bootstrap: true }))
  assert.throws(() => check(release, { drift: registered }), /landed main/)
  assert.throws(() => check(release, { live: anchor }), /stale production/)
})
