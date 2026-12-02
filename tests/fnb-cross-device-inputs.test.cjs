'use strict'
const assert = require('node:assert/strict')
const { test } = require('node:test')
const { execFileSync } = require('node:child_process')
const { mkdtempSync, readFileSync, writeFileSync, rmSync, realpathSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { readFnbCrossDeviceInputs } = require('./support/fnb-cross-device-inputs.cjs')

// A separate disposable clone proves this test-only reader fails closed on
// changed inputs, including staged changes concealed by restoring the worktree.
test('FNB cross-device input identity preserves trusted payment bytes and rejects tampering', { timeout: 120000 }, () => {
  const root = process.cwd(), dir = realpathSync(mkdtempSync(join(tmpdir(), 'fnb-inputs-test-')))
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' })
  const base = 'e4e60ca82ddce4eeb0a3a50c036c8febdd3c8fa7'
  try {
    execFileSync('git', ['clone', '--shared', '--no-checkout', root, dir], { stdio: 'pipe' })
    git('checkout', '--detach', base)
    git('update-ref', 'refs/remotes/origin/main', base)
    assert.equal(readFnbCrossDeviceInputs(dir)?.currentPaymentContractKind, 'CROSS_DEVICE_V1')
    const file = 'app/api/orders/[orderNo]/checkout/route.ts', absolute = join(dir, file)
    const original = readFileSync(absolute)
    writeFileSync(absolute, Buffer.concat([original, Buffer.from('\n// tampered\n')]))
    assert.equal(readFnbCrossDeviceInputs(dir), null)
    git('add', '--', file)
    writeFileSync(absolute, original)
    assert.equal(readFnbCrossDeviceInputs(dir), null, 'restored worktree must not hide a staged edit')
    git('reset', '--', file)
    assert.equal(readFnbCrossDeviceInputs(dir)?.currentPaymentContractKind, 'CROSS_DEVICE_V1')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
