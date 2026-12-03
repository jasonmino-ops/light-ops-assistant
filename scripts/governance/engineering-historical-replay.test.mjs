import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { tree, validateContentSubset, validateNormalRelease, validateSelectiveRelease } from '../lib/release-provenance.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const historicalMain = 'a7c19a47fad7e607e2d90a74ed3c78af9d6d06e5'
const git = (...args) => execFileSync('git', ['--no-replace-objects', '-C', root, ...args], { encoding: 'utf8' }).trim()
const historical = file => git('show', `${historicalMain}:${file}`)
test('Tablet Normal release preserves both parents, exact tree and FIELD PENDING', () => {
  const record = JSON.parse(historical('docs/releases/ES-TABLET-ORDER-01.json'))
  const { baseProductionSha, sourceMainSha, releaseSha, releaseTree } = record
  const result = validateNormalRelease(root, baseProductionSha, sourceMainSha, releaseSha)
  assert.equal(result.result, releaseSha)
  assert.equal(tree(root, releaseSha), releaseTree)
  assert.equal(record.postDeployment.fieldVerified, false)
  assert.equal(record.status, 'DEPLOYED_READY_FIELD_PENDING')
})

test('Inventory Selective release has only the approved path and retains freeze assessment', () => {
  const file = 'docs/acceptance/ES-INVENTORY-SCAN-RECEIVING-01 Selective Release Record.json'
  const record = JSON.parse(historical(file))
  assert.equal(readFileSync(resolve(root, file), 'utf8').trim(), historical(file))
  const result = validateSelectiveRelease(root, resolve(root, file), record.baseProductionSha, historicalMain, record.releaseSha)
  assert.equal(result.releaseSha, record.releaseSha)
  assert.equal(git('diff', '--name-only', record.baseProductionSha, record.releaseSha), 'app/inventory/page.tsx')
  assert.ok(validateContentSubset(root, record.releaseSha, record.sourceMainSha).mappings.length)
  assert.match(historical('docs/acceptance/ES-INVENTORY-SCAN-RECEIVING-01 Final Closure Record.md'),
    /Founder Confirmed PASS/)

})

test('H5 preserves its exact high-risk migration and publication prerequisites', () => {
  const approval = JSON.parse(historical('docs/change-gates/exceptions/ES-H5-ORDER-FULFILLMENT-IMPLEMENTATION-01.json'))
  assert.ok(approval.authorizedPaths.some(file => file.startsWith('prisma/migrations/')))
  const readiness = historical('docs/governance/ES-H5-ORDER-FULFILLMENT-IMPLEMENTATION-01-READINESS.md')
  assert.match(readiness, /all53 hashes/)
  assert.match(readiness, /生产仍BLOCKED/)
  assert.match(readiness, /真实应用\/迁移身份与池模式/)

})

test('Dine-in separates corrective source evidence from production and physical settlement', () => {
  const evidence = historical('docs/acceptance/ES-DINE-IN-01 M1 Final Closure Record.md')
  assert.match(evidence, /Targeted real-device FIELD on V727: PASS/)
  assert.match(evidence, /KHQR settlement, FRONT receipt and clear-table recovery: PASS/)
  assert.match(evidence, /no migration was executed for the corrective release/)
  assert.match(evidence, /origin\/main.*, Production contains the exact corrective SHA/)
})

test('V727 RC8 device acceptance is bounded to its TEST installer and endpoint', () => {
  const evidence = historical('docs/acceptance/ES-PRINT-NETWORK-RC8-V727-FIELD-CLOSURE-V1.0.md')
  assert.match(evidence, /FIELD VERIFIED: \*\*YES/)
  assert.match(evidence, /unsigned TEST installer/)
  assert.match(evidence, /does not claim that Production contains the Endpoint Continuity change/)
  assert.match(evidence, /bounded to this Candidate, device, confirmed endpoint and protocol/)
})

test('UI Fast Path still protects the actual cashier file and requires relevant runtime evidence', () => {
  const evidence = historical('docs/acceptance/ES-CASHIER-PRODUCT-CARD-COLLAPSE-01 Final Closure Record.md')
  const candidate = evidence.match(/Product corrective commit \| `([a-f0-9]{40})`/)[1]
  const base = git('rev-parse', `${candidate}^1`)
  assert.ok(git('diff', '--name-only', base, candidate).split('\n').includes('app/cashier/page.tsx'))
  assert.match(evidence, /Fixture-only validation produced a false/)
  assert.match(evidence, /runtime acceptance, not printer or Runtime FIELD/)
})
