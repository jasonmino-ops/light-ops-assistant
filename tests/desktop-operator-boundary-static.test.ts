import assert from 'node:assert/strict'
import fs from 'node:fs'

const auth = fs.readFileSync('lib/desktop-pos-auth.ts', 'utf8')
const client = fs.readFileSync('lib/desktop-pos-client.ts', 'utf8')
const desktopPage = fs.readFileSync('app/desktop/pos/page.tsx', 'utf8')
const boundaryRoute = fs.readFileSync('app/api/operator-boundary/route.ts', 'utf8')

assert.match(auth, /DESKTOP_OPERATOR_BOUNDARY_ENABLED !== '0'/)
assert.match(auth, /operatorSource === 'ACCOUNT'\) return accountAuth/)
assert.match(auth, /operatorSource === 'DEVICE'\) return null/)
assert.match(auth, /options\?\.ignoreOperatorBoundary/)
assert.match(client, /'x-pos-operator-source': operatorSelection \?\? 'DEVICE'/)
assert.match(client, /sessionStorage\.getItem\(`\$\{DESKTOP_OPERATOR_SELECTION_PREFIX\}/)
assert.match(desktopPage, /OperatorBoundary/)
assert.match(desktopPage, /选择本次操作人/)
assert.match(desktopPage, /离线 CASH 继续沿用现有能力/)
assert.match(boundaryRoute, /authorizeDesktopPosAccount\(req, expected, \{ ignoreOperatorBoundary: true \}\)/)
assert.match(boundaryRoute, /verifyPosDeviceRequest\(req, expected, \{ ignoreOperatorBoundary: true \}\)/)
assert.match(boundaryRoute, /isDesktopOperatorBoundaryEnabled\(\)/)

// ── ES-DESKTOP-OPERATOR-AUTOSELECT-01 ─────────────────────────────────────────
const autoselectSource = fs.readFileSync('app/desktop/pos/operator-autoselect.ts', 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '')

// Route: read-only boolean, existing three authorizations unchanged, Diamond-listed auth lib reused.
assert.match(boundaryRoute, /authorizeDesktopPosRequest\(req, expected, \{ allowStoreCodeFallback: false \}\)/)
assert.match(boundaryRoute, /authorizeDesktopPosDevice\(req, expected\)/)
assert.match(boundaryRoute, /getContext\(req\)/)
assert.match(boundaryRoute, /role: 'OWNER',\s*status: 'ACTIVE',\s*\},\s*select: \{ userId: true \},\s*take: 2,/)
assert.match(boundaryRoute, /isSameDesktopOperator\(/)
assert.match(boundaryRoute, /\} catch \{\s*return false\s*\}/)
assert.match(boundaryRoute, /    sameAsDevice,\n  \}, \{ headers: \{ 'Cache-Control': 'no-store' \} \}\)/)
const boundaryResponse = boundaryRoute.match(/return NextResponse\.json\(\{\n    enabled: true,[\s\S]*?\n  \}, \{ headers/)?.[0] ?? ''
assert.ok(boundaryResponse.includes('sameAsDevice,'), 'response carries the boolean')
assert.doesNotMatch(boundaryResponse, /userId|operatorUserId|sameAsDevice: /, 'response must not expose user ids')

// Pure module: no I/O, no ACCOUNT auto-selection.
assert.doesNotMatch(autoselectSource, /sessionStorage|localStorage|fetch\(|prisma|window\.|document\./)
assert.doesNotMatch(autoselectSource, /return 'ACCOUNT'/)
assert.match(autoselectSource, /export type AutoSelectableOperator = 'DEVICE'\n/)

// Page: original dialog and copy unchanged; auto path DEVICE-only, gated by the handoff.
assert.match(desktopPage, /<CashierPage \/>\s*<OperatorBoundary \/>\s*<UsbCustomerDisplayBridge \/>\s*<DesktopOwnerWebSession \/>/)
assert.match(desktopPage, /这是本次 Desktop 会话的明确边界。浏览器账号不会自动覆盖本机授权身份。/)
assert.match(desktopPage, /OWNER · 本机授权/)
assert.match(desktopPage, /当前操作人 · OWNER（本机授权）/)
assert.match(desktopPage, /resolveStartupAutoSelection\(body\)/)
assert.match(desktopPage, /saveDesktopOperatorSelection\(storeCode, autoSelection\)/)
assert.doesNotMatch(desktopPage, /saveDesktopOperatorSelection\(storeCode, 'ACCOUNT'\)/)
assert.match(desktopPage, /if \(!existing && handoff !== 'settled' && handoff !== 'timed_out'\) return/)
assert.match(desktopPage, /const autoSelectAllowed = !existing && handoff === 'settled' && !isAutoselectSpent\(storeCode\)/)
assert.match(desktopPage, /runtime\?\.isDesktop === true && runtime\.windowRole === 'employee'/)
assert.match(desktopPage, /\}, \[handoff, online, retryNonce, storeCode\]\)/)
assert.match(desktopPage, /if \(!online \|\| !storeCode\) return\n    const existing = getDesktopOperatorSelection\(storeCode\)/)
assert.match(desktopPage, /sessionStorage\.removeItem\(`cashier:desktopOperatorSelection:\$\{storeCode\}`\)/)
assert.doesNotMatch(desktopPage, /lib\/desktop-pos-auth|getContext|prisma/)

async function autoselectMatrix() {
  const {
    DESKTOP_SESSION_HANDOFF_WAIT_MS,
    fingerprintToken,
    isSameDesktopOperator,
    parseSessionHandoffMarker,
    resolveSessionHandoff,
    resolveStartupAutoSelection,
  } = await import('../app/desktop/pos/operator-autoselect')

  // resolveStartupAutoSelection
  const deviceActive = { source: 'DEVICE', role: 'OWNER' }
  const base = { enabled: true, selectedSource: 'DEVICE', deviceAvailable: true, active: deviceActive }
  assert.equal(resolveStartupAutoSelection({ ...base, account: null }), 'DEVICE', '(a) device, no account')
  assert.equal(resolveStartupAutoSelection({ ...base, account: { role: 'OWNER' }, sameAsDevice: true }), 'DEVICE', '(b) same OWNER')
  for (const [label, body] of [
    ['STAFF account', { ...base, account: { role: 'STAFF' }, sameAsDevice: false }],
    ['STAFF account even if flagged', { ...base, account: { role: 'STAFF' }, sameAsDevice: true }],
    ['different OWNER', { ...base, account: { role: 'OWNER' }, sameAsDevice: false }],
    ['OWNER without sameAsDevice', { ...base, account: { role: 'OWNER' } }],
    ['OWNER with non-boolean flag', { ...base, account: { role: 'OWNER' }, sameAsDevice: 'true' }],
    ['account missing', { ...base }],
    ['account only', { ...base, deviceAvailable: false, active: { source: 'ACCOUNT', role: 'OWNER' }, account: { role: 'OWNER' }, sameAsDevice: true }],
    ['device unavailable', { ...base, deviceAvailable: false, account: null }],
    ['boundary disabled', { ...base, enabled: false, account: null }],
    ['no active authority', { ...base, active: null, account: null }],
    ['active is ACCOUNT', { ...base, active: { source: 'ACCOUNT', role: 'OWNER' }, account: null }],
    ['active is STORE_CODE', { ...base, active: { source: 'STORE_CODE', role: 'OWNER' }, account: null }],
    ['active STAFF', { ...base, active: { source: 'DEVICE', role: 'STAFF' }, account: null }],
    ['header was ACCOUNT', { ...base, selectedSource: 'ACCOUNT', account: null }],
    ['header missing', { ...base, selectedSource: undefined, account: null }],
  ] as const) {
    assert.equal(resolveStartupAutoSelection(body as never), null, label)
  }
  assert.equal(resolveStartupAutoSelection(null), null)
  assert.equal(resolveStartupAutoSelection(undefined), null)
  // Exhaustive: no combination ever yields anything except DEVICE or null.
  for (const enabled of [true, false, undefined])
    for (const deviceAvailable of [true, false, undefined])
      for (const selectedSource of ['DEVICE', 'ACCOUNT', undefined])
        for (const active of [null, deviceActive, { source: 'ACCOUNT', role: 'STAFF' }, { source: 'ACCOUNT', role: 'OWNER' }])
          for (const account of [null, undefined, { role: 'OWNER' }, { role: 'STAFF' }])
            for (const sameAsDevice of [true, false, undefined]) {
              const result = resolveStartupAutoSelection({ enabled, deviceAvailable, selectedSource, active, account, sameAsDevice })
              assert.ok(result === null || result === 'DEVICE')
              if (result === 'DEVICE') {
                assert.equal(enabled, true); assert.equal(deviceAvailable, true); assert.equal(active, deviceActive)
                assert.ok(account === null || (account?.role === 'OWNER' && sameAsDevice === true))
              }
            }

  // isSameDesktopOperator: same person, same store, same role, single ACTIVE OWNER
  const same = {
    tenantId: 't1', storeId: 's1',
    account: { userId: 'u1', role: 'OWNER' as const, contextUserId: 'u1', contextTenantId: 't1', contextStoreId: 's1', contextRole: 'OWNER' },
    device: { userId: 'u1', role: 'OWNER' as const },
    activeOwnerUserIds: ['u1'],
  }
  assert.equal(isSameDesktopOperator(same), true)
  for (const [label, input] of [
    ['different OWNER', { ...same, device: { userId: 'u2', role: 'OWNER' as const }, activeOwnerUserIds: ['u2'] }],
    ['account is STAFF', { ...same, account: { ...same.account, role: 'STAFF' as const, contextRole: 'STAFF' } }],
    ['context role STAFF', { ...same, account: { ...same.account, contextRole: 'STAFF' } }],
    ['account session in another store', { ...same, account: { ...same.account, contextStoreId: 's2' } }],
    ['account session in another tenant', { ...same, account: { ...same.account, contextTenantId: 't2' } }],
    ['context user differs', { ...same, account: { ...same.account, contextUserId: 'u9' } }],
    ['no context', { ...same, account: { ...same.account, contextUserId: null, contextTenantId: null, contextStoreId: null, contextRole: null } }],
    ['device invalid', { ...same, device: null }],
    ['device resolves STAFF', { ...same, device: { userId: 'u1', role: 'STAFF' as const } }],
    ['two ACTIVE OWNERs', { ...same, activeOwnerUserIds: ['u1', 'u2'] }],
    ['no ACTIVE OWNER', { ...same, activeOwnerUserIds: [] }],
    ['single OWNER is someone else', { ...same, activeOwnerUserIds: ['u2'] }],
    ['empty ids', { ...same, account: { ...same.account, userId: '', contextUserId: '' }, device: { userId: '', role: 'OWNER' as const }, activeOwnerUserIds: [''] }],
    ['empty store', { ...same, storeId: '', account: { ...same.account, contextStoreId: '' } }],
  ] as const) {
    assert.equal(isSameDesktopOperator(input), false, label)
  }

  // resolveSessionHandoff
  const wait = DESKTOP_SESSION_HANDOFF_WAIT_MS
  assert.equal(wait, 10_000)
  const fpOld = fingerprintToken('old-token')
  const fpNew = fingerprintToken('new-token')
  const at = 1_000_000
  const handoff = (overrides: Partial<Parameters<typeof resolveSessionHandoff>[0]>) => resolveSessionHandoff({
    isDesktopEmployeeWindow: true, navigationType: 'navigate', marker: null, fingerprint: fpOld, now: at, ...overrides,
  })
  assert.deepEqual(handoff({ isDesktopEmployeeWindow: false }), { phase: 'settled', marker: null, remainingMs: 0 })
  const first = handoff({})
  assert.equal(first.phase, 'awaiting')
  assert.deepEqual(first.marker, { v: 1, state: 'awaiting', fingerprint: fpOld, firstSeenAt: at })
  assert.equal(first.remainingMs, wait)
  const awaiting = first.marker!
  assert.equal(handoff({ navigationType: 'reload' }).phase, 'settled', 'reload before the first load recorded anything')
  assert.equal(handoff({ marker: awaiting, navigationType: 'reload', fingerprint: fpNew, now: at + 400 }).phase, 'settled')
  assert.equal(handoff({ marker: awaiting, navigationType: 'reload', fingerprint: fpOld, now: at + 400 }).phase, 'settled')
  assert.equal(handoff({ marker: awaiting, fingerprint: fpNew, now: at + 400 }).phase, 'settled', 'token changed in place')
  assert.deepEqual(handoff({ marker: awaiting, now: at + 4_000 }), { phase: 'awaiting', marker: null, remainingMs: wait - 4_000 })
  const timedOut = handoff({ marker: awaiting, now: at + wait })
  assert.equal(timedOut.phase, 'timed_out')
  assert.equal(timedOut.marker?.state, 'timed_out')
  assert.equal(handoff({ marker: awaiting, fingerprint: '', now: at + wait + 1 }).phase, 'timed_out', 'token removed is not a handoff')
  // A timed-out window never auto-selects again with the same unconfirmed token, reload or not.
  assert.equal(handoff({ marker: timedOut.marker, navigationType: 'reload', now: at + wait + 5_000 }).phase, 'timed_out')
  assert.equal(handoff({ marker: timedOut.marker, now: at + wait + 5_000 }).phase, 'timed_out')
  assert.equal(handoff({ marker: timedOut.marker, navigationType: 'reload', fingerprint: fpNew, now: at + wait + 5_000 }).phase, 'settled', 'late handoff')
  const settledMarker = { v: 1 as const, state: 'settled' as const, fingerprint: fpNew, firstSeenAt: at }
  assert.deepEqual(handoff({ marker: settledMarker, fingerprint: fpNew, now: at + 60_000 }), { phase: 'settled', marker: null, remainingMs: 0 })
  assert.equal(handoff({ marker: { ...awaiting, firstSeenAt: at + 50_000 }, now: at }).phase, 'awaiting', 'clock skew never ends the wait early')

  assert.deepEqual(parseSessionHandoffMarker(JSON.stringify(awaiting)), awaiting)
  for (const raw of [null, '', 'x', '{}', JSON.stringify({ ...awaiting, v: 2 }), JSON.stringify({ ...awaiting, state: 'done' }), JSON.stringify({ ...awaiting, firstSeenAt: 'x' })])
    assert.equal(parseSessionHandoffMarker(raw), null)

  assert.equal(fingerprintToken(''), '')
  assert.equal(fingerprintToken('abc.def'), fingerprintToken('abc.def'))
  assert.notEqual(fpOld, fpNew)
  assert.ok(!fingerprintToken('secret-token-value').includes('secret'))
}

autoselectMatrix().then(() => {
  console.log('PASS Desktop operator boundary static contract')
}).catch((error) => {
  console.error(error)
  process.exit(1)
})
