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
assert.match(boundaryRoute, /const ctx = await getContext\(req\)\s*return \{ present: ctx !== null, ctx \}\s*\} catch \{\s*return \{ present: true, ctx: null \}/)
assert.match(boundaryRoute, /    sameAsDevice,\n    accountPresent: accountContext\.present,\n  \}, \{ headers: \{ 'Cache-Control': 'no-store' \} \}\)/)
const boundaryResponse = boundaryRoute.match(/return NextResponse\.json\(\{\n    enabled: true,[\s\S]*?\n  \}, \{ headers/)?.[0] ?? ''
assert.ok(boundaryResponse.includes('sameAsDevice,'), 'response carries the boolean')
assert.doesNotMatch(boundaryResponse, /userId|operatorUserId|sameAsDevice: |ctx/, 'response must not expose user ids or the context')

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
assert.match(desktopPage, /if \(!existing && handoff === null\) return/)
assert.match(desktopPage, /const awaitingHandoff = !existing && handoff === 'awaiting'/)
// During the handoff wait only an answer that would auto-select is held back; nothing is saved from it.
assert.match(desktopPage, /if \(!response\.ok \|\| !body \|\| cancelled\) return\n\s*if \(awaitingHandoff && resolveStartupAutoSelection\(body\)\) return\n\s*setState\(body\)/)
assert.match(desktopPage, /const autoSelectAllowed = !existing && handoff === 'settled' && !isAutoselectSpent\(storeCode\)/)
assert.match(desktopPage, /runtime\?\.isDesktop === true && runtime\.windowRole === 'employee'/)
assert.match(desktopPage, /\}, \[handoff, online, retryNonce, storeCode\]\)/)
assert.match(desktopPage, /if \(!online \|\| !storeCode\) return\n    const existing = getDesktopOperatorSelection\(storeCode\)/)
assert.match(desktopPage, /sessionStorage\.removeItem\(`cashier:desktopOperatorSelection:\$\{storeCode\}`\)/)
assert.match(desktopPage, /lastSeenFingerprint: readLastSeenFingerprint\(storeCode\)/)
assert.match(desktopPage, /fingerprint: readCredentialFingerprint\(storeCode\)/)
assert.match(desktopPage, /sessionStorage\.setItem\(key, JSON\.stringify\(result\.marker\)\)\s*\} catch \{[^}]*setHandoff\('timed_out'\)\s*return/)
assert.match(desktopPage, /window\.addEventListener\('pagehide', onPageHide\)/)
assert.match(desktopPage, /return fingerprintHandoffCredential\(deviceId, getPosDeviceToken\(storeCode\)\)/)
assert.doesNotMatch(desktopPage, /lib\/desktop-pos-auth|getContext|prisma/)

async function autoselectMatrix() {
  const {
    DESKTOP_SESSION_HANDOFF_WAIT_MS,
    fingerprintHandoffCredential,
    fingerprintToken,
    isSameDesktopOperator,
    parseSessionHandoffMarker,
    resolveSessionHandoff,
    resolveStartupAutoSelection,
  } = await import('../app/desktop/pos/operator-autoselect')

  // resolveStartupAutoSelection
  const deviceActive = { source: 'DEVICE', role: 'OWNER' }
  const base = { enabled: true, selectedSource: 'DEVICE', deviceAvailable: true, active: deviceActive }
  assert.equal(resolveStartupAutoSelection({ ...base, account: null, accountPresent: false }), 'DEVICE', '(a) device, no identity')
  assert.equal(resolveStartupAutoSelection({ ...base, account: { role: 'OWNER' }, sameAsDevice: true, accountPresent: true }), 'DEVICE', '(b) same OWNER')
  for (const [label, body] of [
    ['identity present but unusable here', { ...base, account: null, accountPresent: true }],
    ['identity presence unknown', { ...base, account: null }],
    ['identity presence not a boolean', { ...base, account: null, accountPresent: 'false' }],
    ['same OWNER but presence contradicts', { ...base, account: { role: 'OWNER' }, sameAsDevice: true, accountPresent: false }],
    ['same OWNER without presence', { ...base, account: { role: 'OWNER' }, sameAsDevice: true }],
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
            for (const sameAsDevice of [true, false, undefined])
              for (const accountPresent of [true, false, undefined]) {
                const result = resolveStartupAutoSelection({ enabled, deviceAvailable, selectedSource, active, account, sameAsDevice, accountPresent })
                assert.ok(result === null || result === 'DEVICE')
                if (result === 'DEVICE') {
                  assert.equal(enabled, true); assert.equal(deviceAvailable, true); assert.equal(active, deviceActive)
                  assert.ok((account === null && accountPresent === false) ||
                    (account?.role === 'OWNER' && sameAsDevice === true && accountPresent === true))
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
  const fpOld = fingerprintHandoffCredential('desktop-d1', 'old-token')
  const fpNew = fingerprintHandoffCredential('desktop-d1', 'new-token')
  const at = 1_000_000
  const handoff = (overrides: Partial<Parameters<typeof resolveSessionHandoff>[0]>) => resolveSessionHandoff({
    isDesktopEmployeeWindow: true, navigationType: 'navigate', marker: null, fingerprint: fpOld, lastSeenFingerprint: fpOld, now: at, ...overrides,
  })
  assert.deepEqual(handoff({ isDesktopEmployeeWindow: false }), { phase: 'settled', marker: null, remainingMs: 0 })

  // Slow handoff: the first load still holds the credential this device saw last.
  const first = handoff({})
  assert.equal(first.phase, 'awaiting')
  assert.deepEqual(first.marker, { v: 2, state: 'awaiting', fingerprint: fpOld, fresh: false, firstSeenAt: at })
  assert.equal(first.remainingMs, wait)
  const stale = first.marker!
  assert.equal(handoff({ marker: stale, navigationType: 'reload', fingerprint: fpNew, now: at + 400 }).phase, 'settled', 'handoff reload with the new credential')
  assert.equal(handoff({ marker: stale, fingerprint: fpNew, now: at + 400 }).phase, 'settled', 'credential changed in place')
  // P1-1: a manual reload with the same credential proves nothing.
  assert.deepEqual(handoff({ marker: stale, navigationType: 'reload', now: at + 3_000 }), { phase: 'awaiting', marker: null, remainingMs: wait - 3_000 })
  assert.equal(handoff({ marker: stale, navigationType: 'reload', now: at + wait }).phase, 'timed_out')
  // A reload before anything was recorded proves nothing either, unless the credential is provably new.
  assert.equal(handoff({ navigationType: 'reload' }).phase, 'awaiting', 'reload, credential seen before')
  assert.equal(handoff({ navigationType: 'reload', lastSeenFingerprint: null, fingerprint: fpNew }).phase, 'awaiting', 'reload, nothing seen before')
  assert.equal(handoff({ navigationType: 'reload', fingerprint: '' }).phase, 'awaiting', 'reload, no credential')
  const early = handoff({ navigationType: 'reload', fingerprint: fpNew })
  assert.equal(early.phase, 'settled', 'handoff reload that landed before the first load mounted')
  assert.deepEqual(early.marker, { v: 2, state: 'settled', fingerprint: fpNew, fresh: true, firstSeenAt: at })

  // Fast handoff: the first load already holds this run's credential, then the preload reloads.
  const fastFirst = handoff({ fingerprint: fpNew })
  assert.equal(fastFirst.phase, 'awaiting')
  assert.equal(fastFirst.marker?.fresh, true)
  assert.equal(handoff({ marker: fastFirst.marker, fingerprint: fpNew, navigationType: 'reload', now: at + 300 }).phase, 'settled')
  assert.equal(handoff({ marker: fastFirst.marker, fingerprint: fpNew, now: at + 300 }).phase, 'awaiting', 'no reload yet')
  // Without an earlier observation on this device nothing is fresh (first run after install or upgrade).
  const unknownFirst = handoff({ fingerprint: fpNew, lastSeenFingerprint: null })
  assert.equal(unknownFirst.marker?.fresh, false)
  assert.equal(handoff({ marker: unknownFirst.marker, fingerprint: fpNew, navigationType: 'reload', now: at + 300 }).phase, 'awaiting')
  assert.equal(handoff({ fingerprint: '', lastSeenFingerprint: fpOld }).marker?.fresh, false, 'no credential is never fresh')
  // First activation: no credential at first load, the handoff writes one.
  const empty = handoff({ fingerprint: '', lastSeenFingerprint: null })
  assert.equal(handoff({ marker: empty.marker, fingerprint: fpNew, navigationType: 'reload', now: at + 900 }).phase, 'settled')
  // Same token with another device id is a different credential.
  assert.equal(handoff({ marker: stale, fingerprint: fingerprintHandoffCredential('desktop-d2', 'old-token'), now: at + 400 }).phase, 'settled')

  // Timeout, clock and token removal.
  const timedOut = handoff({ marker: stale, now: at + wait })
  assert.equal(timedOut.phase, 'timed_out')
  assert.deepEqual(timedOut.marker, { ...stale, state: 'timed_out' })
  assert.equal(handoff({ marker: stale, fingerprint: '', now: at + wait + 1 }).phase, 'timed_out', 'token removed is not a handoff')
  assert.equal(handoff({ marker: stale, fingerprint: '', now: at + 200 }).phase, 'awaiting')
  assert.equal(handoff({ marker: timedOut.marker, navigationType: 'reload', now: at + wait + 5_000 }).phase, 'timed_out')
  assert.equal(handoff({ marker: timedOut.marker, now: at + wait + 5_000 }).phase, 'timed_out')
  assert.equal(handoff({ marker: { ...timedOut.marker!, fresh: true }, navigationType: 'reload', now: at + wait + 5_000 }).phase, 'timed_out',
    'a timed-out wait is not revived by a reload')
  assert.equal(handoff({ marker: timedOut.marker, navigationType: 'reload', fingerprint: fpNew, now: at + wait + 5_000 }).phase, 'settled', 'late handoff')
  const rolledBack = handoff({ marker: stale, now: at - 1 })
  assert.equal(rolledBack.phase, 'timed_out', 'clock moved backwards ends the wait without auto-selection')
  assert.equal(rolledBack.marker?.state, 'timed_out')
  assert.equal(handoff({ marker: stale, now: Number.NaN }).phase, 'timed_out')
  const settledMarker = { v: 2 as const, state: 'settled' as const, fingerprint: fpNew, fresh: true, firstSeenAt: at }
  assert.deepEqual(handoff({ marker: settledMarker, fingerprint: fpNew, now: at + 60_000 }), { phase: 'settled', marker: null, remainingMs: 0 })
  // Exhaustive: settling always has a reason.
  for (const navigationType of ['navigate', 'reload', null])
    for (const fingerprint of ['', fpOld, fpNew])
      for (const lastSeenFingerprint of [null, fpOld, fpNew])
        for (const marker of [null, stale, fastFirst.marker, timedOut.marker, unknownFirst.marker])
          for (const now of [at - 1, at, at + 500, at + wait, Number.NaN]) {
            const result = handoff({ navigationType, fingerprint, lastSeenFingerprint, marker, now })
            if (result.phase !== 'settled') continue
            const changed = marker !== null && fingerprint !== '' && fingerprint !== marker.fingerprint
            const provenReload = navigationType === 'reload' && (marker === null
              ? lastSeenFingerprint !== null && fingerprint !== '' && fingerprint !== lastSeenFingerprint
              : marker.state === 'awaiting' && marker.fresh)
            assert.ok(changed || provenReload, JSON.stringify({ navigationType, fingerprint, lastSeenFingerprint, marker, now }))
          }

  assert.deepEqual(parseSessionHandoffMarker(JSON.stringify(stale)), stale)
  for (const raw of [null, '', 'x', '{}', JSON.stringify({ ...stale, v: 1 }), JSON.stringify({ ...stale, state: 'done' }),
    JSON.stringify({ ...stale, firstSeenAt: 'x' }), JSON.stringify({ ...stale, fresh: 'true' }), JSON.stringify({ v: 2, state: 'awaiting', fingerprint: fpOld, firstSeenAt: at })])
    assert.equal(parseSessionHandoffMarker(raw), null)

  assert.equal(fingerprintToken(''), '')
  assert.equal(fingerprintToken('abc.def'), fingerprintToken('abc.def'))
  assert.equal(fingerprintHandoffCredential('desktop-d1', ''), '')
  assert.notEqual(fpOld, fpNew)
  assert.ok(!fingerprintHandoffCredential('desktop-d1', 'secret-token-value').includes('secret'))
}

autoselectMatrix().then(() => {
  console.log('PASS Desktop operator boundary static contract')
}).catch((error) => {
  console.error(error)
  process.exit(1)
})
