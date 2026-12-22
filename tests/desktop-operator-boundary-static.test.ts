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
assert.match(boundaryRoute, /const NO_ACCOUNT_MATCH = \{ sameAsDevice: false, accountIsSoleOwner: false \}/)
assert.match(boundaryRoute, /\} catch \{\s*return NO_ACCOUNT_MATCH\s*\}/)
assert.match(boundaryRoute, /const ctx = await getContext\(req\)\s*return \{ present: ctx !== null, ctx \}\s*\} catch \{\s*return \{ present: true, ctx: null \}/)
assert.match(boundaryRoute, /    sameAsDevice: accountMatch\.sameAsDevice,\n    accountPresent: accountContext\.present,\n    accountIsSoleOwner: accountMatch\.accountIsSoleOwner,\n    desktopSessionAgeMs: desktopSessionAgeMs\(deviceAuth\),\n  \}, \{ headers: \{ 'Cache-Control': 'no-store' \} \}\)/)
const boundaryResponse = boundaryRoute.match(/return NextResponse\.json\(\{\n    enabled: true,[\s\S]*?\n  \}, \{ headers/)?.[0] ?? ''
assert.doesNotMatch(boundaryResponse, /userId|operatorUserId|ctx/, 'response must not expose user ids or the context')

// The session age is reported only for sessions the Desktop route issues, under the issuer it signs.
assert.match(boundaryRoute, /const DESKTOP_SESSION_ISSUER = 'DESKTOP_DEVICE'/)
assert.match(fs.readFileSync('app/api/pos-session/desktop/route.ts', 'utf8'), /issuedBy: 'DESKTOP_DEVICE'/)
assert.match(boundaryRoute, /device\.issuedBy !== DESKTOP_SESSION_ISSUER \|\| !device\.browserPosSessionId\) return null/)
// The startup rule rests on how the Desktop shell hands the session over: requested by the
// employee preload (never earlier), once per run, written and followed by a reload at once.
const preload = fs.readFileSync('desktop/src/preload/employeePreload.ts', 'utf8')
const sessionBridge = fs.readFileSync('desktop/src/main/posSessionBridge.ts', 'utf8')
assert.match(preload, /localStorage\.setItem\(tokenKey, value\.token\)\n(?:\s*\/\/[^\n]*\n)*\s*window\.location\.reload\(\)/)
assert.match(sessionBridge, /if \(this\.delivered\) return null\s*const payload = await this\.prepare\(\)/)
// A failed request is not repeated in the same run either, so a reopened window has nothing to wait for.
assert.match(sessionBridge, /if \(!this\.pending\) this\.pending = this\.requestSession\(\)\s*return this\.pending/)
assert.equal(fs.readFileSync('desktop/src/main/ipcRouter.ts', 'utf8').match(/posSessionBridge\.(?:take|prepare)\(/g)?.length, 1)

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
assert.match(desktopPage, /if \(!chosen && session\.state === 'confirmed' && !isAutoselectSpent\(storeCode\)\) \{/)
// During the handoff wait a held answer is only kept: nothing is saved from it, and no other answer is held.
assert.match(desktopPage, /if \(!chosen && session\.state === 'pending' && isHeldDuringHandoff\(body, navigationType\)\) \{\n\s*heldAnswer\.current = body\n[^{}]*askAgainIn\(ASK_AGAIN_MS\)\n\s*return\n\s*\}\n\s*heldAnswer\.current = null\n\s*setState\(body\)/)
// The end of the wait opens the dialog by itself; it does not depend on another request succeeding.
assert.match(desktopPage, /writeRunSessionRecord\(waitedRecordFor\(firstCredential\)\)\n\s*if \(getDesktopOperatorSelection\(storeCode\)\) return\n\s*setState\(held\)\n\s*setOpen\(true\)\n\s*\}, Math\.max\(0, DESKTOP_SESSION_HANDOFF_WAIT_MS - performance\.now\(\)\)\)/)
assert.equal(desktopPage.match(/saveDesktopOperatorSelection\(/g)?.length, 2, 'the auto path and the explicit click only')
// The owner web session replaces whoever is signed in: only after the boundary found nobody else
// signed in, or the operator has chosen (now, or before a reload of this window).
assert.match(desktopPage, /return settled \? <OwnerWebSessionExchange \/> : null/)
assert.equal(desktopPage.match(/<OwnerWebSessionExchange \/>/g)?.length, 1)
assert.match(desktopPage, /\n        if \(!body\.enabled \|\| body\.accountPresent === false \|\| body\.accountIsSoleOwner === true\) settleAccount\(\)\n/)
assert.match(desktopPage, /if \(existing\) \{\n\s*markAutoselectSpent\(storeCode\)\n\s*settleAccount\(\)\n\s*\}/)
assert.match(desktopPage, /saveDesktopOperatorSelection\(storeCode, next\)[^}]*settleAccount\(\)/)
assert.equal(desktopPage.match(/settleAccount\(\)/g)?.length, 4, 'its definition and the three cases above only')
// The end of the wait is measured from the credential this page asked with first, across its later requests.
assert.match(desktopPage, /const firstCredential = firstAskedWith\.current \?\?= askedWith\n/)
assert.match(desktopPage, /runtime\?\.isDesktop === true && runtime\.windowRole === 'employee'/)
assert.match(desktopPage, /\}, \[online, retryNonce, storeCode\]\)/)
assert.match(desktopPage, /if \(!online \|\| !storeCode\) return\n    const existing = getDesktopOperatorSelection\(storeCode\)/)
assert.match(desktopPage, /sessionStorage\.removeItem\(`cashier:desktopOperatorSelection:\$\{storeCode\}`\)/)
assert.match(desktopPage, /sessionAgeMs: body\.desktopSessionAgeMs/)
assert.match(desktopPage, /const askedWith = readCredentialFingerprint\(storeCode\)\s*const askedAtMs = performance\.now\(\)/)
// The app-run record has no expiry (it must end with the app) and never leaves /desktop/pos.
const runCookie = desktopPage.match(/document\.cookie = `[^`]*`/)?.[0] ?? ''
assert.match(runCookie, /path=\/desktop\/pos; SameSite=Strict/)
assert.doesNotMatch(desktopPage, /max-age|expires=/i)
assert.doesNotMatch(desktopPage, /Date\.now/, 'the startup rule never reads the device clock')
assert.match(desktopPage, /return fingerprintHandoffCredential\(deviceId, getPosDeviceToken\(storeCode\)\)/)
assert.doesNotMatch(desktopPage, /lib\/desktop-pos-auth|getContext|prisma/)

async function autoselectMatrix() {
  const {
    DESKTOP_RUN_SESSION_EARLIER_PREFIX,
    DESKTOP_RUN_SESSION_STARTED,
    DESKTOP_RUN_SESSION_WAITED_PREFIX,
    DESKTOP_SERVER_CLOCK_TOLERANCE_MS,
    DESKTOP_SESSION_HANDOFF_LEAD_MS,
    DESKTOP_SESSION_HANDOFF_WAIT_MS,
    fingerprintHandoffCredential,
    fingerprintToken,
    isHeldDuringHandoff,
    isSameDesktopOperator,
    isSoleOwnerAccount,
    resolveStartupAutoSelection,
    resolveStartupSession,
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

  // isHeldDuringHandoff: only answers whose every choice belongs to the same OWNER.
  const replaced = { enabled: true, selectedSource: 'DEVICE', deviceAvailable: false, active: null, account: { role: 'OWNER' }, sameAsDevice: false, accountPresent: true, accountIsSoleOwner: true }
  for (const type of ['navigate', 'reload', null]) {
    assert.equal(isHeldDuringHandoff({ ...base, account: null, accountPresent: false }, type), true, 'would auto-select')
    assert.equal(isHeldDuringHandoff(replaced, type), type === 'navigate', 'replaced device credential, sole OWNER')
    for (const [label, body] of [
      ['another OWNER or several', { ...replaced, accountIsSoleOwner: false }],
      ['older server', { ...replaced, accountIsSoleOwner: undefined }],
      ['not a boolean', { ...replaced, accountIsSoleOwner: 'true' }],
      ['STAFF', { ...replaced, account: { role: 'STAFF' }, accountIsSoleOwner: false }],
      ['device works, STAFF', { ...base, account: { role: 'STAFF' }, sameAsDevice: false, accountPresent: true, accountIsSoleOwner: false }],
      ['device works, not the same', { ...base, account: { role: 'OWNER' }, sameAsDevice: false, accountPresent: true, accountIsSoleOwner: true }],
      ['device state missing', { ...replaced, deviceAvailable: undefined }],
      ['disabled', { ...replaced, enabled: false }],
      ['nothing', null],
    ] as const) assert.equal(isHeldDuringHandoff(body, type), false, label)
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
    // Without its device part the same input is a sole OWNER only where the device alone was wrong.
    const { device: _device, ...accountOnly } = input
    assert.equal(isSoleOwnerAccount(accountOnly), label === 'device invalid' || label === 'device resolves STAFF', label)
  }
  assert.equal(isSoleOwnerAccount(same), true)

  // resolveStartupSession
  const wait = DESKTOP_SESSION_HANDOFF_WAIT_MS
  const lead = DESKTOP_SESSION_HANDOFF_LEAD_MS
  assert.equal(wait, 10_000)
  assert.equal(lead, 5_000)
  const fpOld = fingerprintHandoffCredential('desktop-d1', 'old-token')
  const fpNew = fingerprintHandoffCredential('desktop-d1', 'new-token')
  type Input = Parameters<typeof resolveStartupSession>[0]
  const ask = (overrides: Partial<Input>) => resolveStartupSession({
    isDesktopEmployeeWindow: true, isReopenedWindow: false, navigationType: 'navigate', firstAskedWith: fpNew, askedWith: fpNew, current: fpNew, runRecord: null,
    sessionAgeMs: 900, askedAtMs: 400, answeredAtMs: 600, ...overrides,
  })
  const waited = (fingerprint: string) => DESKTOP_RUN_SESSION_WAITED_PREFIX + fingerprint
  const started = DESKTOP_RUN_SESSION_STARTED
  const earlier = (fingerprint: string) => DESKTOP_RUN_SESSION_EARLIER_PREFIX + fingerprint
  const known = { state: 'confirmed', remainingMs: 0, record: null }
  const confirmed = { state: 'confirmed', remainingMs: 0, record: fpNew }
  const pending = { state: 'pending', remainingMs: wait - 600, record: null }
  const pendingEarlier = { ...pending, record: earlier(fpNew) }
  const unconfirmed = { state: 'unconfirmed', remainingMs: 0, record: null }
  const waitEnds = { ...unconfirmed, record: waited(fpNew) }
  const reload = { navigationType: 'reload' }
  const tolerance = DESKTOP_SERVER_CLOCK_TOLERANCE_MS
  for (const [label, overrides, expected] of [
    ['handoff reload', reload, confirmed],
    ['issued exactly the lead before this page', { ...reload, sessionAgeMs: lead + 400 }, confirmed],
    ['issued earlier than the lead', { ...reload, sessionAgeMs: lead + 401 }, pending],
    ['manual reload with an earlier run\'s session', { ...reload, sessionAgeMs: 60_000 }, pending],
    ['manual reload with a browser authorization', { ...reload, sessionAgeMs: null }, pending],
    ['reload, older server', { ...reload, sessionAgeMs: undefined }, pending],
    ['reload, age not a number', { ...reload, sessionAgeMs: '900' }, pending],
    ['reload, age NaN', { ...reload, sessionAgeMs: Number.NaN }, pending],
    ['reload, negative age', { ...reload, sessionAgeMs: -1 }, pending],
    ['reload, unknown ask time', { ...reload, askedAtMs: Number.NaN }, pending],
    ['credential replaced while asking', { ...reload, current: fpOld }, pending],
    ['no credential', { ...reload, askedWith: '', current: '' }, pending],
    // The run's first page: this run's session is younger than the page, an earlier one is older.
    ['handoff reload after the first page', { ...reload, runRecord: started }, confirmed],
    ['first page, only started', { sessionAgeMs: 300, runRecord: started }, pending],
    ['first page, only started, older session', { sessionAgeMs: 60_000, runRecord: started }, pendingEarlier],
    ['first page, session issued after it started', { sessionAgeMs: 300 }, pending],
    ['first page, within the server clock tolerance', { sessionAgeMs: 600 + tolerance }, pending],
    ['first page, session older than the page', { sessionAgeMs: 600 + tolerance + 1 }, pendingEarlier],
    ['first page, session hours old', { sessionAgeMs: 3 * 3_600_000 }, pendingEarlier],
    ['first page, older credential already replaced', { sessionAgeMs: 60_000, current: fpOld }, pending],
    ['first page, browser authorization', { sessionAgeMs: null }, pending],
    ['navigation type unknown', { navigationType: null, sessionAgeMs: 60_000 }, pending],
    ['back/forward navigation', { navigationType: 'back_forward', sessionAgeMs: 60_000 }, pending],
    ['reload within seconds, but the first page found it already there', { ...reload, runRecord: earlier(fpNew) }, pending],
    ['handoff replaced the earlier session', { ...reload, runRecord: earlier(fpOld) }, confirmed],
    ['earlier session, wait elapses', { runRecord: earlier(fpNew), sessionAgeMs: 60_000, answeredAtMs: wait }, waitEnds],
    ['reopened window, only started', { isReopenedWindow: true, runRecord: started }, unconfirmed],
    ['reopened window, earlier session', { isReopenedWindow: true, runRecord: earlier(fpNew), sessionAgeMs: 60_000 }, unconfirmed],
    ['reopened window, manual reload within seconds', { ...reload, isReopenedWindow: true, runRecord: started }, unconfirmed],
    ['reopened window, confirmed session', { isReopenedWindow: true, runRecord: fpNew, sessionAgeMs: 8 * 3_600_000 }, known],
    ['window reopened in the same run', { runRecord: fpNew, sessionAgeMs: 8 * 3_600_000, answeredAtMs: 60_000 }, known],
    ['run confirmed another credential', { runRecord: fpOld, sessionAgeMs: null }, unconfirmed],
    ['run record does not cover a credential replaced while asking', { runRecord: fpNew, current: fpOld }, unconfirmed],
    ['wait already over in this run', { runRecord: waited(fpNew), sessionAgeMs: 60_000 }, unconfirmed],
    ['wait over in this run, manual reload', { ...reload, runRecord: waited(fpNew), sessionAgeMs: 60_000 }, unconfirmed],
    ['waited in vain with this credential, however recent it is', { ...reload, runRecord: waited(fpNew) }, unconfirmed],
    ['wait over in this run, no credential', { runRecord: waited(''), askedWith: '', current: '' }, unconfirmed],
    ['late handoff after the wait', { ...reload, runRecord: waited(fpOld) }, confirmed],
    ['wait elapses in this page', { sessionAgeMs: 60_000, answeredAtMs: wait }, waitEnds],
    ['wait elapses while the session is being replaced', { firstAskedWith: fpOld, sessionAgeMs: 900, answeredAtMs: wait }, { ...unconfirmed, record: waited(fpOld) }],
    ['answer time unknown', { sessionAgeMs: 60_000, answeredAtMs: Number.NaN }, waitEnds],
    ['not the Desktop employee window', { isDesktopEmployeeWindow: false, sessionAgeMs: null }, known],
  ] as const) assert.deepEqual(ask(overrides), expected, label)
  assert.ok(![waited(''), started, earlier('')].some((record) => record === fpNew || fpNew.startsWith(record)))
  // Exhaustive: in the Desktop window a session is confirmed only by this run's record or the handoff reload.
  for (const navigationType of ['navigate', 'reload', null])
    for (const askedWith of ['', fpOld, fpNew])
      for (const current of ['', fpOld, fpNew])
        for (const runRecord of [null, started, fpOld, fpNew, waited(''), waited(fpOld), waited(fpNew), earlier(fpOld), earlier(fpNew)])
         for (const firstAskedWith of ['', fpOld, fpNew])
          for (const sessionAgeMs of [null, undefined, 0, 900, lead + 401, 60_000, Number.NaN])
            for (const [answeredAtMs, isReopenedWindow] of [[600, false], [600, true], [wait - 1, false], [wait, false], [60_000, true]] as const) {
              const result = ask({ isReopenedWindow, firstAskedWith, navigationType, askedWith, current, runRecord, sessionAgeMs, answeredAtMs })
              if (result.state === 'confirmed') {
                assert.ok(askedWith !== '' && askedWith === current && runRecord !== earlier(askedWith) && runRecord !== waited(askedWith))
                assert.ok(runRecord === askedWith || (navigationType === 'reload' && !isReopenedWindow && (sessionAgeMs === 0 || sessionAgeMs === 900)))
                assert.equal(result.record, runRecord === askedWith ? null : askedWith)
              }
              if (result.state === 'pending') {
                assert.ok(!isReopenedWindow)
                assert.ok(runRecord === null || runRecord === started || runRecord.startsWith(DESKTOP_RUN_SESSION_EARLIER_PREFIX))
                assert.ok(result.remainingMs > 0 && result.remainingMs <= wait)
              }
              if (result.state === 'unconfirmed') assert.ok(result.record === null || result.record === waited(firstAskedWith))
            }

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
