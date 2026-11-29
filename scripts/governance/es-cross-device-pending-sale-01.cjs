'use strict'

const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync, lstatSync, readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { isDeepStrictEqual } = require('node:util')

const TASK = 'ES-CROSS-DEVICE-PENDING-SALE-01'
const BASE = '239594acaf9a8236b74b4c5c6ce9e472cc3e1cb5'
const SOURCE = '718a33074800c4c934509d3691b42cdee6fefbf8'
const BOOTSTRAP = '3fd1ceacde11788c0dd0bb71ec3011df479dbffd'
const ADMITTED_BASELINE = 'c331047ef1a8686bdfeb96152168f67a97386e45'
const ADMITTED_BASELINE_INPUTS = {
  ".github/workflows/desktop-windows-build.yml": {
    "mode": "100644",
    "hash": "b459c32618d1d6f2e87b74622a372ae907034595b9d017618a89fcb1c4d9cea8"
  },
  "app/desktop/dine-in/page.tsx": {
    "mode": "100644",
    "hash": "c7b5f03addc54f5829c94e39420879cf72159f67acac8392e73a9784678dcdd3"
  },
  "app/desktop/dine-in/readRequests.ts": {
    "mode": "100644",
    "hash": "f15b9c88dd60af4903dd08924a72d4c40f3d0a6ddf916a34f8220e035ba4810d"
  },
  "desktop/scripts/rc6-foundation-policy.mjs": {
    "mode": "100644",
    "hash": "6457a1d6c3d1619563d7b1f4ea5ca1b9290db41af7047dada8a43df9fc5a0d1a"
  },
  "desktop/tests/rc6-foundation-policy.test.ts": {
    "mode": "100644",
    "hash": "8161f1ee0ebea3489fbc308ed8b168f7af559fe84b8476374ae0df25b4448ea3"
  },
  "docs/change-gates/exceptions/ES-LOCAL-FIRST-TRANSACTION-01-M1-F.json": {
    "mode": "100644",
    "hash": "feef51deb632d53db79cc24fc1ca3b4bb56fea9deff6fde73a87ec3341b7eb9f"
  },
  "docs/desktop/es-print-device-takeover-rc6-foundation-approval.json": {
    "mode": "100644",
    "hash": "370176beb63ef55a00bdb4b613a38176064f66f0308073774a1eda20305b86ed"
  },
  "docs/desktop/es-print-device-takeover-rc6-foundation-build-inputs.json": {
    "mode": "100644",
    "hash": "98cdc2323de06df00f252f0f7f58875a437f178cfb01e786ca4ca36e19150240"
  },
  "docs/desktop/es-print-device-takeover-rc6-foundation.json": {
    "mode": "100644",
    "hash": "825efb7459e05d107d0824f07150afe971ea6fe10534cec2ba6bce75afc8614b"
  },
  "docs/releases/ES-STD9E5497D-FIELD-STABILITY-01-B.json": {
    "mode": "100644",
    "hash": "7b2120ccd9cd3e3b2165c84c129560f8c157bad205ea2da6ee556ddbafdfcd08"
  },
  "docs/releases/evidence/ES-STD9E5497D-FIELD-STABILITY-01-B/controller-review.json": {
    "mode": "100644",
    "hash": "7067b7725fc4a65840e1fa6c270ec7c39439f12409da826a4cd11e72f09eb779"
  },
  "docs/releases/evidence/ES-STD9E5497D-FIELD-STABILITY-01-B/founder-release.md": {
    "mode": "100644",
    "hash": "9c3c473107919ada633e5b71a85d31dc64511b4b444b70e48a622ae1fc89a4a3"
  },
  "docs/releases/evidence/ES-STD9E5497D-FIELD-STABILITY-01-B/validation-evidence.json": {
    "mode": "100644",
    "hash": "3e8caba088995aac93da8809d78860814cb5db36f1846faaa6121b2bf7fb4f06"
  },
  "tests/dine-in-m1-contract.test.ts": {
    "mode": "100644",
    "hash": "62ae179399eef710cbcfe66ab061e4a961ef6ae9cd612582618017eb36e8fbaa"
  }
}
const ACCEPTED_PREDECESSOR = 'eb093decba549b53464cfd253b7e7d205ce2084f'
const ACCEPTED_PREDECESSOR_TREE = '6727ed0c4b7e9652295d590da501edf69d121942'
const PREDECESSOR_MAIN = 'a4f69dc5cd37751e86b21ee083408dbeed7f8026'
const RECONCILIATION = '82d170842acbd0e32a054de090408620869086aa'
const EXACT_PRODUCTION = 'b7776e703a770ea78632d38ac652d0bad6e7379f'
const EXACT_MAPPED_SOURCE = '0829858d04c0ea7a2528ab19fc74293a0d7df0ff'
const EXACT_RECONCILIATION_TREE = 'c967439c539a3a5dda1e280e9ab789bcd3c5c2e2'
const COMPATIBILITY_SCOPE_PATHS = [
  'prisma/schema.prisma',
  'prisma/migrations/20260531000000_customer_order_campaign/migration.sql',
  'prisma/migrations/20260531000001_creator_commission/migration.sql',
  'prisma/migrations/20260531000002_creator_dashboard_token/migration.sql',
  'prisma/migrations/20260531000003_creator_preferred_lang/migration.sql',
]
const BRANCH = 'codex/es-cross-device-pending-sale-01'
const BOOTSTRAP_RECORD = `docs/change-gates/${TASK}-FROZEN-SUCCESSOR.json`
const SCOPE = `docs/change-gates/exceptions/${TASK}.json`
const RECORD = `docs/change-gates/${TASK}-CONTRACT-SUCCESSOR.json`
const ARTIFACT_ROOT = 'docs/incidents/es-cross-device-pending-sale-01/admission-successor/'
const EXACT_GOVERNANCE_ADVANCE = { 'docs/change-gates/exceptions/ES-LOCAL-FIRST-TRANSACTION-01-M1-F.json': 'feef51deb632d53db79cc24fc1ca3b4bb56fea9deff6fde73a87ec3341b7eb9f' }
const VERIFIER = 'scripts/governance/es-cross-device-pending-sale-01.cjs'
const SEAL = 'docs/incidents/es-cross-device-pending-sale-01/SEALED-SOURCE-MANIFEST.json'
const PATCH = 'docs/incidents/es-cross-device-pending-sale-01/CANDIDATE-SEALED.patch'
const CONTRACT = [
  VERIFIER,
  'scripts/governance/es-cross-device-pending-sale-01.test.cjs',
  'tests/cashier-realtime-integration.test.ts',
  'tests/es-tray-device-print-contract.test.ts',
  'tests/v3-reprint-recovery.test.ts',
  'tests/browser-order-sync-static.test.ts',
  'tests/dine-in-m1-contract.test.ts',
  'tests/support/native-inventory-pilot-fixture.ts',
  'tests/support/native-inventory-payment-contract.cjs',
  'tests/support/cross-device-pending-sale-contract.cjs',
]
// Product successor contents are sealed separately from this contract proposal.
// This list is populated only from the reviewable correction pack before sealing.
const PRODUCT_CORRECTIONS = {
  "lib/cloud-deferred-sale.ts": "ec2a7ac9a9f2f855fbee1e1869526e59493b10c4f94b1e1faffe100936eb9bce",
  "lib/cloud-deferred-http.ts": "215bc9ee2262320f423c7590827c176c5eb67a9820740f68d61c51d49206266a",
  "app/components/CloudDeferredSalesPanel.tsx": "e897e8e5b7681a08257e8a96176817096700bd982bb171838b7cc9d193490fb8",
  "app/api/sales/route.ts": "582e8152b7194e583be526515e77886594a81db028d5596834a637430d92f5d5",
  "lib/i18n/zh.ts": "bc62f9e27b4023e35984efedeea64e6a09bdede66fe9e0087f5a6c0b8ac07527",
  "lib/i18n/en.ts": "6a5b94c683f5e4005f5e11f67356eb8e34a3745c24070613a68f0fae17defc78",
  "lib/i18n/km.ts": "fd0410bbbae2e71520d3f879053d4e5ab013a3304010ca1fc26b489d0ef6e44b",
  "app/components/useCloudDeferredOutcomeLock.ts": "ed06af837492690d20027a2da2adb3c928b4dd5c01f09b93b722d14763607487",
  "app/components/CheckoutSheet.tsx": "0e90b4c72f50d57e81bb6d35e6360de394e603ec9767d4d57c12a24100a15c43",
  "app/components/KhqrSheet.tsx": "f43d5c5fb769bae2b7a968fa554ac22cd2162c4421c374296a1ceaa5375867fc",
  "app/api/payments/[paymentId]/confirm/route.ts": "1c054260a47d231823faaa518fea5e72e6f3b681afc7896ada9a78f61e8778d8",
  "app/api/payments/[paymentId]/cancel/route.ts": "05bf730497e54e4c9d57f33c2bcc000bcec7cea72a93fbd6a5be38578b18dbe3",
  "app/api/orders/[orderNo]/cancel/route.ts": "594b59ca002a85dff644c547d3ab8b7449e99ac5a30afca7f81e350652457ee6",
  "app/components/OrderDetailSheet.tsx": "5d540b32ce1dc4d97c602cd5a6e721e36643bf5e94c30384f8e5496f1b62f1a8",
  "tests/cloud-deferred-sale-postgres.test.ts": "613e379b58e6ff54da50f8a7ca18b61b5884d183042c43735f46fcb133cf0e43",
  "tests/cloud-deferred-sale/browser.mjs": "1231b8874c1d4d53077f8217c067f0717399524336f3fef4e2f0e008c0a44a49",
  "prisma/schema.prisma": "41a795c2c0757fe56baf630dfc511fec1a651ffe99921dda4c6f4ee85c2f406b",
  "prisma/migrations/20260531000000_customer_order_campaign/migration.sql": "01d249b304fdb2db962b6131a88e742079bf1c70d1466cf37dca62228c328722",
  "prisma/migrations/20260531000001_creator_commission/migration.sql": "63a3ad9a77ee691de3a2bc9695bc7d790adbb7e07c1ebb55f44f40d3c4e8aa47",
  "prisma/migrations/20260531000002_creator_dashboard_token/migration.sql": "b8513187edbcf69f0d114bae7b0241545acd2d0aaf94b3f016adb64e1c45d417",
  "prisma/migrations/20260531000003_creator_preferred_lang/migration.sql": "453e5669efc59ed2b792df5002634676cb73f957ff66414281f9532234c39998",
  "tests/dine-in-m1-db.test.ts": "1f140011fe53649771561b154ca317e781f7818972b8c48b1faf46e3ee55dae5",
  "tests/native-inventory-browser.test.ts": "91983a71e6ede63973f427dde28d76ef874ab84dbe944c60ba34f36627ef5466",
  "tests/native-inventory-currency-http.test.ts": "e32a2764d56c722f6c9f400ec68801b45afc5a776afff3b7b276b6e92fad07e4",
  "tests/native-inventory-postgres.test.ts": "48f7a93591f2c2e86faa3a66226ed0df540a7040e58cd174bf315e8e9c05c4d8",
  "tests/native-inventory-sales-rollout.test.ts": "31a6978797524af7ec179576c5812425165936e9b00f1502c91826ce577a02e2"
}
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const split = bytes => bytes.toString('utf8').split('\0').filter(Boolean)
const same = (left, right) => left.length === right.length && new Set(left).size === left.length && left.every(path => right.includes(path))
const digestMap = object => object && typeof object === 'object' && !Array.isArray(object) &&
  Object.entries(object).every(([path, hash]) => /^[a-zA-Z0-9_[\].\/-]+$/.test(path) && /^[a-f0-9]{64}$/.test(hash))

function parseBlobBatch(output, requested) {
  const hashes = new Map()
  let cursor = 0
  for (const objectId of requested) {
    const end = output.indexOf(10, cursor)
    if (end < cursor) throw new Error('truncated Git blob header')
    const match = /^([a-f0-9]{40}) blob (\d+)$/.exec(output.subarray(cursor, end).toString('ascii'))
    if (!match || match[1] !== objectId) throw new Error('unexpected Git blob identity/type')
    const size = Number(match[2]), start = end + 1
    if (!Number.isSafeInteger(size) || size < 0 || start + size >= output.length || output[start + size] !== 10) throw new Error('truncated Git blob body')
    hashes.set(objectId, sha(output.subarray(start, start + size)))
    cursor = start + size + 1
  }
  if (cursor !== output.length) throw new Error('unexpected Git batch suffix')
  return hashes
}

function validPreparation(preparation) {
  return same(Object.keys(preparation ?? {}), ['commitSha', 'pathsSha256']) &&
    typeof preparation.commitSha === 'string' && /^[a-f0-9]{40}$/.test(preparation.commitSha) &&
    digestMap(preparation.pathsSha256) && Object.keys(preparation.pathsSha256).length > 0 &&
    Object.keys(preparation.pathsSha256).every(path => path.startsWith(ARTIFACT_ROOT) &&
      !path.split('/').some(part => !part || part === '.' || part === '..') && /\.(md|json|log|txt|patch|png)$/.test(path))
}

// This pure proof checks one immutable passive preparation commit. It never
// grants test/runtime admission and never reads or rewrites an origin ref.
function verifyPreparationArtifacts({ git, text, blob, paths, preparation }) {
  try {
    if (!validPreparation(preparation)) return null
    const { commitSha, pathsSha256 } = preparation
    git('merge-base', '--is-ancestor', BOOTSTRAP, commitSha)
    if (!same(paths(BOOTSTRAP, commitSha), Object.keys(pathsSha256))) return null
    for (const [path, digest] of Object.entries(pathsSha256)) {
      if (!text('ls-tree', commitSha, '--', path).startsWith('100644 blob ') || sha(blob(commitSha, path)) !== digest) return null
    }
    const envelope = new Set()
    for (const item of text('rev-list', '--parents', `${BOOTSTRAP}..${commitSha}`).split('\n').filter(Boolean)) {
      const [commit, parent] = item.split(' ')
      if (!parent) return null
      for (const path of paths(parent, commit)) {
        if (!Object.hasOwn(pathsSha256, path) || !text('ls-tree', commit, '--', path).startsWith('100644 blob ')) return null
      }
      envelope.add(commit)
    }
    return { commitSha, pathsSha256, envelope }
  } catch { return null }
}

// The already-existing feature merge inherited only the exact initial Gov6.
// Pin both parents and compare every inherited blob; arbitrary history is refused.
function verifyInitialFeatureGovernanceMerge({ parents, paths, blob }) {
  const allowed = [VERIFIER, 'scripts/governance/es-cross-device-pending-sale-01.test.cjs',
    'tests/support/native-inventory-pilot-fixture.ts', RECORD, SCOPE, `docs/freezes/${TASK}-CONTRACT-REVIEW.md`]
  const cases = [
    ['13ed7a994f002995303a61aaa16f2015f69e7049', ACCEPTED_PREDECESSOR, 'cf0f094cf835c05fce8d31b90e368a699d33acd0', allowed],
    ['caeb98aeffbf7e507736418f04897e3d9a584945', '13ed7a994f002995303a61aaa16f2015f69e7049', 'eb956652c60789b0e5381de33a9c4b1bdb1daacd', allowed.filter(path => path !== 'tests/support/native-inventory-pilot-fixture.ts')],
  ]
  return cases.every(([tip, base, registration, files]) => parents(tip).join(' ') === `${base} ${registration}` &&
    same(paths(base, tip), files) && files.every(path => blob(tip, path).equals(blob(registration, path))))
}

// A separately reviewed compatibility repair changes only these two product
// bindings, the verifier/tests and review digest. Scope/payment policy is fixed.
function verifyDetailCurrencySuccessor(before, after) {
  const product = ['app/components/CheckoutSheet.tsx', 'tests/cloud-deferred-sale/browser.mjs']
  const expected = { ...before,
    productCorrectionsSha256: { ...before.productCorrectionsSha256, ...Object.fromEntries(product.map(path => [path, PRODUCT_CORRECTIONS[path]])) },
    contractPathsSha256: { ...before.contractPathsSha256, [VERIFIER]: after.contractPathsSha256[VERIFIER],
      ['scripts/governance/es-cross-device-pending-sale-01.test.cjs']: after.contractPathsSha256['scripts/governance/es-cross-device-pending-sale-01.test.cjs'] },
    review: { ...before.review, evidenceSha256: after.review.evidenceSha256 } }
  return isDeepStrictEqual(after, expected)
}

// Exactly one correction of the initial registration: add the missing Scope
// approval receipt timestamp. All source bindings and safety policy are preserved.
function verifyScopeMetadataCorrection(beforeRecord, afterRecord, beforeScope, afterScope) {
  const expectedScope = { ...beforeScope, approvedAt: '2026-11-29T05:43:18Z' }
  const expectedRecord = { ...beforeRecord, scopeSuccessorSha256: afterRecord.scopeSuccessorSha256,
    contractPathsSha256: { ...beforeRecord.contractPathsSha256,
      [VERIFIER]: afterRecord.contractPathsSha256[VERIFIER],
      ['scripts/governance/es-cross-device-pending-sale-01.test.cjs']: afterRecord.contractPathsSha256['scripts/governance/es-cross-device-pending-sale-01.test.cjs'] },
    review: { ...beforeRecord.review, evidenceSha256: afterRecord.review.evidenceSha256 } }
  return isDeepStrictEqual(afterScope, expectedScope) && isDeepStrictEqual(afterRecord, expectedRecord)
}

// Pure record contract; this is not a grant and does not establish trusted Git.
function validateContractRecord(record, original, bootstrap) {
  const keys = ['schemaVersion', 'taskId', 'status', 'approvedBy', 'bootstrapCommitSha', 'sourceCandidateSha',
    'sourceManifestSha256', 'sourcePatchSha256', 'preparationArtifacts', 'approvalSource', 'review', 'contractPathsSha256',
    'productCorrectionsSha256', 'approvedGovernanceAdvanceSha256', 'scopeSuccessorSha256', 'deadlineExclusive', 'prohibitedActions']
  return same(Object.keys(record ?? {}), keys) && record.schemaVersion === 1 && record.taskId === TASK &&
    record.status === 'ACTIVE' && record.approvedBy === 'Founder' && record.bootstrapCommitSha === BOOTSTRAP &&
    record.sourceCandidateSha === SOURCE && record.sourceManifestSha256 === '13d298728b4afc1b9b06b0234a47a52c4b735bb5209065c0420f9f0f5e27a8c5' &&
    record.sourcePatchSha256 === '3567c2eee3e63bb6f7887c8e21af5a6c079594ec6e0c3161a1f051485d166a48' &&
    validPreparation(record.preparationArtifacts) &&
    digestMap(record.contractPathsSha256) && same(Object.keys(record.contractPathsSha256), CONTRACT) &&
    isDeepStrictEqual(record.productCorrectionsSha256, PRODUCT_CORRECTIONS) &&
    digestMap(record.approvedGovernanceAdvanceSha256) && Object.entries(record.approvedGovernanceAdvanceSha256).every(([path, hash]) =>
      path === 'docs/incidents/es-cross-device-pending-sale-01/CONTRACT-RECOGNITION-STATUS.md' || EXACT_GOVERNANCE_ADVANCE[path] === hash) &&
    same(Object.keys(record.approvalSource ?? {}), ['kind', 'taskId', 'statement', 'recordedAt']) &&
    record.approvalSource.kind === 'FOUNDER_EXACT_CONTRACT_AND_PRODUCT_SUCCESSOR' && record.approvalSource.taskId === TASK &&
    typeof record.approvalSource.statement === 'string' && record.approvalSource.statement.trim().length > 0 &&
    Number.isFinite(Date.parse(record.approvalSource.recordedAt)) &&
    same(Object.keys(record.review ?? {}), ['kind', 'result', 'reviewer', 'evidencePath', 'evidenceSha256']) &&
    record.review.kind === 'INDEPENDENT_READ_ONLY' && record.review.result === 'PASS' &&
    typeof record.review.reviewer === 'string' && record.review.reviewer.trim().length > 0 &&
    record.review.evidencePath === `docs/freezes/${TASK}-CONTRACT-REVIEW.md` && /^[a-f0-9]{64}$/.test(record.review.evidenceSha256) &&
    /^[a-f0-9]{64}$/.test(record.scopeSuccessorSha256) &&
    typeof record.deadlineExclusive === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(record.deadlineExclusive) &&
    Number.isFinite(Date.parse(record.deadlineExclusive)) && Date.parse(record.deadlineExclusive) > Date.now() &&
    isDeepStrictEqual(record.prohibitedActions, ['MAIN_MERGE', 'DEPLOY', 'PRODUCTION_DATA_WRITE', 'MIGRATION', 'DESKTOP_RELEASE', 'FIELD_CLAIM', 'TEST_WAIVER']) &&
    original.taskId === TASK && bootstrap.taskId === TASK && bootstrap.approvalSource.candidate === SOURCE
}


function verifyPinnedReconciliation({ text, parents, paths }) {
  try {
    return parents(RECONCILIATION).join(' ') === `${PREDECESSOR_MAIN} ${EXACT_PRODUCTION}` &&
      text('rev-parse', `${RECONCILIATION}^{tree}`) === EXACT_RECONCILIATION_TREE &&
      text('rev-parse', `${PREDECESSOR_MAIN}^{tree}`) === EXACT_RECONCILIATION_TREE &&
      paths(PREDECESSOR_MAIN, RECONCILIATION).length === 0 &&
      text('rev-list', `${PREDECESSOR_MAIN}..${EXACT_PRODUCTION}`) === EXACT_PRODUCTION &&
      text('rev-parse', `${EXACT_PRODUCTION}^{tree}`) === text('rev-parse', `${EXACT_MAPPED_SOURCE}^{tree}`) &&
      text('merge-base', EXACT_MAPPED_SOURCE, PREDECESSOR_MAIN) === EXACT_MAPPED_SOURCE
  } catch { return false }
}

function readCrossDevicePendingSaleSuccessor(root) {
  if (['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_GRAFT_FILE'].some(key => process.env[key])) return null
  if (existsSync(resolve(root, 'docs/change-gates/ES-CROSS-DEVICE-PENDING-SALE-01-MAIN-SUCCESSOR.json'))) {
    return require('./es-cross-device-pending-sale-01-main.cjs').readAcceptedMainSuccessor(root)
  }
  try {
    const runGit = (args, input) => execFileSync('git', ['--no-replace-objects', '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args], {
      cwd: root, stdio: ['pipe', 'pipe', 'pipe'], timeout: 10000, input, maxBuffer: 256 * 1024 * 1024,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_NO_LAZY_FETCH: '1',
        GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
    })
    const git = (...args) => runGit(args)
    const objectHashes = new Map()
    const readBlobHashes = objectIds => {
      const missing = [...new Set(objectIds)].filter(id => !objectHashes.has(id))
      if (missing.length) for (const [id, digest] of parseBlobBatch(runGit(['cat-file', '--batch'], missing.join('\n') + '\n'), missing)) objectHashes.set(id, digest)
    }
    const text = (...args) => git(...args).toString('utf8').trim()
    const blob = (ref, path) => git('show', `${ref}:${path}`)
    const paths = (from, to) => split(git('diff', '--no-ext-diff', '--no-textconv', '--no-renames', '--name-only', '-z', from, to))
    const parents = ref => text('rev-list', '--parents', '-1', ref).split(' ').slice(1)
    const trusted = text('rev-parse', '--verify', 'refs/remotes/origin/main')
    const head = text('rev-parse', '--verify', 'HEAD')
    if (text('branch', '--show-current') !== BRANCH || resolve(root, VERIFIER) !== __filename ||
      !['git@github.com:jasonmino-ops/light-ops-assistant.git', 'https://github.com/jasonmino-ops/light-ops-assistant.git'].includes(text('remote', 'get-url', 'origin')) ||
      text('for-each-ref', '--format=%(refname)', 'refs/replace/') || /^[a-zS] /m.test(text('ls-files', '-v')) ||
      existsSync(resolve(root, text('rev-parse', '--git-path', 'info/grafts'))) ||
      existsSync(resolve(root, text('rev-parse', '--git-path', 'info/attributes'))) ||
      text('config', '--name-only', '--list').split('\n').some(key => /^(filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..+\.promisor$|diff\.|core\.attributesfile$)/i.test(key))) return null
    git('merge-base', '--is-ancestor', ADMITTED_BASELINE, trusted)
    git('merge-base', '--is-ancestor', PREDECESSOR_MAIN, trusted)
    git('merge-base', '--is-ancestor', ACCEPTED_PREDECESSOR, head)
    if (text('rev-parse', `${ACCEPTED_PREDECESSOR}^{tree}`) !== ACCEPTED_PREDECESSOR_TREE) return null
    git('merge-base', '--is-ancestor', RECONCILIATION, trusted)
    if (!verifyPinnedReconciliation({ text, parents, paths })) return null
    const acceptedHistory = new Set(text('rev-list', ACCEPTED_PREDECESSOR).split('\n').filter(Boolean))
    const priorMainHistory = new Set(text('rev-list', PREDECESSOR_MAIN).split('\n').filter(Boolean))
    if (!same(paths(BOOTSTRAP, ADMITTED_BASELINE), Object.keys(ADMITTED_BASELINE_INPUTS))) return null
    for (const [path, wanted] of Object.entries(ADMITTED_BASELINE_INPUTS)) {
      if (!text('ls-tree', ADMITTED_BASELINE, '--', path).startsWith(wanted.mode + ' blob ') || sha(blob(ADMITTED_BASELINE, path)) !== wanted.hash) return null
    }
    const inheritedBaselineHistory = new Set(text('rev-list', ADMITTED_BASELINE).split('\n').filter(Boolean))
    git('merge-base', '--is-ancestor', SOURCE, head)
    if (parents(BOOTSTRAP).join(' ') !== `${BASE} b2e270cf5fa2bcda699116fb7bc353bcfe308d78` ||
      !same(paths(BASE, BOOTSTRAP), [BOOTSTRAP_RECORD, SCOPE]) ||
      sha(blob(BOOTSTRAP, BOOTSTRAP_RECORD)) !== '0ab85b90ea62dd4809050063ea4e3a66350bc2c1618e4ca5f91bc7af835a4242' ||
      sha(blob(BOOTSTRAP, SCOPE)) !== 'd5cef7611fe62c97cca62edde8f7e514de0da3862f9ffabaaa8491e86d722304' ||
      sha(blob(SOURCE, SEAL)) !== '13d298728b4afc1b9b06b0234a47a52c4b735bb5209065c0420f9f0f5e27a8c5' ||
      sha(blob(SOURCE, PATCH)) !== '3567c2eee3e63bb6f7887c8e21af5a6c079594ec6e0c3161a1f051485d166a48') return null
    const sourceSeal = JSON.parse(blob(SOURCE, SEAL))
    const bootstrap = JSON.parse(blob(BOOTSTRAP, BOOTSTRAP_RECORD))
    const recordBytes = blob(trusted, RECORD)
    const record = JSON.parse(recordBytes)
    if (!validateContractRecord(record, sourceSeal, bootstrap)) return null
    const preparation = verifyPreparationArtifacts({ git, text, blob, paths, preparation: record.preparationArtifacts })
    if (!preparation) return null
    git('merge-base', '--is-ancestor', preparation.commitSha, head)
    const registrations = text('log', '--first-parent', '--format=%H', `${RECONCILIATION}..${trusted}`, '--', RECORD).split('\n').filter(Boolean)
    if (registrations.length !== 3 || registrations[1] !== 'eb956652c60789b0e5381de33a9c4b1bdb1daacd' || registrations[2] !== 'cf0f094cf835c05fce8d31b90e368a699d33acd0') return null
    const metadataRegistration = registrations[1]
    const metadataRecordBytes = blob(metadataRegistration, RECORD)
    if (sha(metadataRecordBytes) !== '31b96296d72d19b1899703f14aa3c6db8061478819c3058087ba37476ac737c0') return null
    const metadataRecord = JSON.parse(metadataRecordBytes)
    const initialRegistration = registrations[2]
    const initialRecordBytes = blob(initialRegistration, RECORD)
    if (sha(initialRecordBytes) !== 'ab6eccf9ca0a8051e70210f25f3cf4854905ff2183077d933da679492e8fb21d') return null
    const initialRecord = JSON.parse(initialRecordBytes)
    const registration = registrations[0]
    git('merge-base', '--is-ancestor', registration, head)
    const initialPaths = [VERIFIER, 'scripts/governance/es-cross-device-pending-sale-01.test.cjs',
      'tests/support/native-inventory-pilot-fixture.ts', RECORD, SCOPE, record.review.evidencePath]
    const registrationPaths = [VERIFIER, 'scripts/governance/es-cross-device-pending-sale-01.test.cjs', RECORD, SCOPE, record.review.evidencePath]
    const registrationEnvelope = new Set()
    for (const [tip, base, allowed] of [[initialRegistration, RECONCILIATION, initialPaths], [metadataRegistration, initialRegistration, registrationPaths],
      [registration, metadataRegistration, registrationPaths.filter(path => path !== SCOPE)]]) {
      const ps = parents(tip)
      if (![1, 2].includes(ps.length) || ps[0] !== base || !same(paths(base, tip), allowed)) return null
      registrationEnvelope.add(tip)
      if (ps.length === 2) {
        const proposal = ps[1]
        if (parents(proposal).join(' ') !== base || paths(proposal, tip).length || !same(paths(base, proposal), allowed)) return null
        registrationEnvelope.add(proposal)
      }
    }
    if (sha(blob(initialRegistration, SCOPE)) !== initialRecord.scopeSuccessorSha256 ||
      sha(blob(initialRegistration, initialRecord.review.evidencePath)) !== initialRecord.review.evidenceSha256) return null
    for (const [path, hash] of Object.entries(initialRecord.contractPathsSha256)) if (sha(blob(initialRegistration, path)) !== hash) return null
    if (!verifyScopeMetadataCorrection(initialRecord, metadataRecord, JSON.parse(blob(initialRegistration, SCOPE)), JSON.parse(blob(metadataRegistration, SCOPE)))) return null
    if (!verifyDetailCurrencySuccessor(metadataRecord, record) || !blob(metadataRegistration, SCOPE).equals(blob(registration, SCOPE))) return null
    for (const [path, hash] of Object.entries(metadataRecord.contractPathsSha256)) if (sha(blob(metadataRegistration, path)) !== hash) return null
    if (sha(blob(metadataRegistration, metadataRecord.review.evidencePath)) !== metadataRecord.review.evidenceSha256) return null
    if (sha(blob(registration, SCOPE)) !== record.scopeSuccessorSha256) return null
    const scope = JSON.parse(blob(registration, SCOPE))
    const previousScope = JSON.parse(blob(BOOTSTRAP, SCOPE))
    if (scope.taskId !== TASK || scope.featureBranch !== BRANCH || scope.status !== 'ACTIVE' || scope.approvedBy !== 'Founder' ||
      scope.baseOriginMainSha !== BASE || !same(scope.authorizedPaths, [...previousScope.authorizedPaths, 'app/api/sales/route.ts', ...COMPATIBILITY_SCOPE_PATHS]) ||
      !isDeepStrictEqual(scope.authorizedPathSha256, { ...Object.fromEntries(previousScope.authorizedPaths.map(path =>
        [path, PRODUCT_CORRECTIONS[path] ?? previousScope.authorizedPathSha256[path]])), 'app/api/sales/route.ts': PRODUCT_CORRECTIONS['app/api/sales/route.ts'],
        ...Object.fromEntries(COMPATIBILITY_SCOPE_PATHS.map(path => [path, PRODUCT_CORRECTIONS[path]])) })) return null
    if (!blob(registration, RECORD).equals(recordBytes) || sha(blob(registration, record.review.evidencePath)) !== record.review.evidenceSha256) return null
    for (const [path, hash] of Object.entries(record.contractPathsSha256)) if (sha(blob(registration, path)) !== hash) return null
    // A later main SHA is permitted only for an exact documentary advance
    // already sealed in this task's current approval, never a blanket prefix.
    for (const item of text('rev-list', '--parents', `${ADMITTED_BASELINE}..${trusted}`).split('\n').filter(Boolean)) {
      const [commit, parent] = item.split(' ')
      if (priorMainHistory.has(commit) || commit === RECONCILIATION || commit === EXACT_PRODUCTION) continue
      if (!registrationEnvelope.has(commit) && paths(parent, commit).some(path =>
        !Object.hasOwn(record.approvedGovernanceAdvanceSha256, path) ||
        sha(blob(commit, path)) !== record.approvedGovernanceAdvanceSha256[path])) return null
    }
    const approvedProduct = { ...bootstrap.exactWiringPathsSha256, ...bootstrap.unchangedNewSourcesSha256, ...PRODUCT_CORRECTIONS }
    const originalProduct = Object.fromEntries([...sourceSeal.targets.map(item => [item.path, item.proposedSha256]), ...sourceSeal.newUnwiredSources.map(item => [item.path, item.sha256])])
    if (!isDeepStrictEqual({ ...bootstrap.exactWiringPathsSha256, ...bootstrap.unchangedNewSourcesSha256 }, originalProduct)) return null
    const expected = new Map(), sourceHashes = new Map()
    const sourceEntries = split(git('ls-tree', '-r', '-z', SOURCE)).map(entry => /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry))
    if (sourceEntries.some(entry => !entry)) return null
    readBlobHashes(sourceEntries.map(entry => entry[2]))
    for (const [, mode, objectId, path] of sourceEntries) {
      const hash = objectHashes.get(objectId)
      expected.set(path, { mode, hash }); sourceHashes.set(path, hash)
    }
    const observedAdvance = Object.fromEntries(Object.entries(record.approvedGovernanceAdvanceSha256).filter(([path]) => text('ls-tree', trusted, '--', path)))
    const approved = { ...approvedProduct, ...record.contractPathsSha256,
      [BOOTSTRAP_RECORD]: sha(blob(BOOTSTRAP, BOOTSTRAP_RECORD)), [SCOPE]: record.scopeSuccessorSha256,
      [RECORD]: sha(recordBytes), [record.review.evidencePath]: record.review.evidenceSha256, ...observedAdvance, ...preparation.pathsSha256 }
    for (const [path, wanted] of Object.entries(ADMITTED_BASELINE_INPUTS)) expected.set(path, wanted)
    for (const [path, hash] of Object.entries(approved)) expected.set(path, { mode: '100644', hash })
    // HEAD, index and raw worktree are checked separately. Only exact
    // source-predecessor/approved bytes may exist in HEAD precommit; index
    // and raw working inputs must equal the approved successor in full.
    const sourceTracked = split(git('ls-tree', '-r', '--name-only', '-z', SOURCE))
    const predecessorPaths = new Set(split(git('ls-tree', '-r', '--name-only', '-z', ACCEPTED_PREDECESSOR)))
    const required = new Set([...sourceTracked, ...CONTRACT.filter(path => predecessorPaths.has(path)), BOOTSTRAP_RECORD, SCOPE, RECORD, record.review.evidencePath, ...Object.keys(observedAdvance), ...Object.keys(ADMITTED_BASELINE_INPUTS)])
    for (const ref of ['HEAD', '']) {
      const entries = split(ref ? git('ls-tree', '-r', '-z', ref) : git('ls-files', '--stage', '-z')).map(entry => ref
        ? /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry)
        : /^(100644|100755) ([a-f0-9]{40}) 0\t(.+)$/.exec(entry))
      if (entries.some(entry => !entry)) return null // symlink, gitlink, merge stage or unsupported mode
      readBlobHashes(entries.map(entry => entry[2]))
      const listed = new Set()
      for (const [, mode, objectId, path] of entries) {
        if (!expected.has(path) || listed.has(path) || mode !== expected.get(path).mode) return null
        listed.add(path)
        const hash = objectHashes.get(objectId), wanted = expected.get(path), prior = predecessorPaths.has(path) ? sha(blob(ACCEPTED_PREDECESSOR, path)) : sourceHashes.get(path)
        if (hash !== wanted.hash && (!ref || !Object.hasOwn(approvedProduct, path) || hash !== prior)) return null
      }
      if ([...required].some(path => !listed.has(path)) || (!ref && [...expected.keys()].some(path => !listed.has(path)))) return null
      // Every committed path must also remain staged; this catches a cached
      // deletion even if the raw working file has been restored afterward.
      for (const path of listed) required.add(path)
    }
    for (const [path, wanted] of expected) {
      const stat = lstatSync(resolve(root, path))
      if (!stat.isFile() || Boolean(stat.mode & 0o111) !== (wanted.mode === '100755') || sha(readFileSync(resolve(root, path))) !== wanted.hash) return null
    }
    if (split(git('ls-files', '--others', '-z', '--', ':(top,exclude,literal)node_modules', ':(top,exclude,literal).next', ':(top,exclude,literal).task-state')).some(path => !expected.has(path))) return null
    if (!verifyInitialFeatureGovernanceMerge({ parents, paths, blob })) return null
    const approvedDelta = new Set([...paths(SOURCE, registration), ...Object.keys(approvedProduct), ...Object.keys(observedAdvance), ...Object.keys(preparation.pathsSha256)])
    for (const item of text('rev-list', '--parents', `${SOURCE}..${head}`).split('\n').filter(Boolean)) {
      const [commit, first] = item.split(' ')
      if (acceptedHistory.has(commit) || commit === RECONCILIATION || commit === EXACT_PRODUCTION) continue // Exact reviewed inherited baseline, pinned above; not future main drift.
      if (registrationEnvelope.has(commit) || ['13ed7a994f002995303a61aaa16f2015f69e7049', 'caeb98aeffbf7e507736418f04897e3d9a584945'].includes(commit)) continue // exact historical governance envelopes proven above
      if (preparation.envelope.has(commit)) continue // already proven passive-only, exact immutable preparation history
      if (!first) return null
      for (const path of paths(first, commit)) {
        if (!approvedDelta.has(path) || !expected.has(path)) return null
        if (!text('ls-tree', commit, '--', path).startsWith(expected.get(path).mode + ' blob ')) return null
        const current = sha(blob(commit, path))
        const originalBootstrapScope = path === SCOPE && [BOOTSTRAP, 'b2e270cf5fa2bcda699116fb7bc353bcfe308d78'].includes(commit) &&
          current === 'd5cef7611fe62c97cca62edde8f7e514de0da3862f9ffabaaa8491e86d722304'
        if (current !== expected.get(path).hash && !originalBootstrapScope) return null
      }
    }
    const trustedEntries = split(git('ls-tree', '-r', '-z', trusted)).map(entry => /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(entry))
    if (trustedEntries.some(entry => !entry)) return null
    readBlobHashes(trustedEntries.map(entry => entry[2]))
    const trustedPaths = new Map(trustedEntries.map(([, mode, objectId, path]) => [path, { mode, hash: objectHashes.get(objectId) }]))
    const declaredDelta = new Set([...expected].filter(([path, wanted]) => {
      const current = trustedPaths.get(path)
      return !current || current.mode !== wanted.mode || current.hash !== wanted.hash
    }).map(([path]) => path))
    for (const path of trustedPaths.keys()) if (!expected.has(path)) declaredDelta.add(path)
    return { taskId: TASK, registrationSha: registration, bootstrapSha: BOOTSTRAP, trustedMainSha: trusted,
      sourceCandidateSha: SOURCE, cashierHash: approvedProduct['app/cashier/page.tsx'], corePaths: declaredDelta,
      status: 'EXACT_TEST_INPUT_SUCCESSOR_ONLY', inputState: 'EXACT_STAGED_AND_WORKING_TREE', releaseAuthority: false, productAccepted: false }
  } catch { return null }
}

module.exports = { readCrossDevicePendingSaleSuccessor, validateContractRecord, TASK, CONTRACT, RECORD, PRODUCT_CORRECTIONS, validPreparation, verifyPreparationArtifacts, parseBlobBatch, ADMITTED_BASELINE, ADMITTED_BASELINE_INPUTS, ACCEPTED_PREDECESSOR, RECONCILIATION, PREDECESSOR_MAIN, EXACT_PRODUCTION, verifyPinnedReconciliation, verifyScopeMetadataCorrection, verifyInitialFeatureGovernanceMerge, verifyDetailCurrencySuccessor }
