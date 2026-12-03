import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const root = fileURLToPath(new URL('../../', import.meta.url))
const source = path.join(root, 'docs/skills/e-shop-engineering')

function files(root) {
  return readdirSync(root, { recursive: true }).filter(file => {
    const stat = lstatSync(path.join(root, file))
    assert.ok(stat.isFile() || stat.isDirectory(), file)
    return stat.isFile() && file !== 'manifest.sha256'
  }).sort()
}

test('both simulated client locations receive the complete same Git Skill and shared rule entry', t => {
  const work = mkdtempSync(path.join(tmpdir(), 'eshop-context-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const manifest = readFileSync(path.join(source, 'manifest.sha256'), 'utf8').trim().split('\n')
  const listed = new Map(manifest.map(line => {
    const match = /^([a-f0-9]{64})  ([a-zA-Z0-9._/-]+)$/.exec(line)
    assert.ok(match, line)
    return [match[2], match[1]]
  }))
  assert.equal(listed.size, manifest.length)
  for (const location of ['.agents', '.claude', 'claude-desktop-plugin']) {
    const target = path.join(work, location, 'skills', 'e-shop-engineering')
    mkdirSync(path.dirname(target), { recursive: true })
    cpSync(source, target, { recursive: true })
    assert.deepEqual(files(target), [...listed.keys()].sort())
    for (const [file, hash] of listed) {
      assert.equal(createHash('sha256').update(readFileSync(path.join(target, file))).digest('hex'), hash, file)
    }
    assert.match(readFileSync(path.join(target, 'VERSION'), 'utf8'), /^2\.2\.0-rc\.2\s*$/)
    const entry = readFileSync(path.join(target, 'SKILL.md'), 'utf8')
    for (const [, link] of entry.matchAll(/\]\(([^)]+)\)/g)) assert.ok(listed.has(link), link)
  }
  assert.match(readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), /^@AGENTS\.md$/m)
  const instructions = readFileSync(path.join(root, 'AGENTS.md'), 'utf8')
  assert.match(instructions, /Development Workflow V2\.1/)
  assert.match(instructions, /E_SHOP_FOUNDER_GATED_AGENT_DEVELOPMENT_WORKFLOW_V2\.md/)
})
