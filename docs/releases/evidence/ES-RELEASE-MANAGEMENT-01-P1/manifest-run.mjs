// Run every test file listed in the tree's own CORE manifest exactly as scripts/test/run-root-full-suite.mjs does
// (node node_modules/tsx/dist/cli.mjs <file>, NODE_ENV=test, cwd = tree root); emit JSON {file: {exit, firstAssertion}}.
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
const [root, out] = process.argv.slice(2)
const manifest = JSON.parse(readFileSync(root + '/scripts/test/manifests/root-core-tests.json', 'utf8'))
const results = {}
let pass = 0, fail = 0
for (const entry of manifest.tests) {
  const tsxCli = root + '/node_modules/tsx/dist/cli.mjs'
  const args = entry.file.endsWith('.test.ts') ? [tsxCli, root + '/' + entry.file] : [root + '/' + entry.file]
  const r = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024, env: { ...process.env, NODE_ENV: 'test' } })
  const text = (r.stdout || '') + (r.stderr || '')
  const first = (text.match(/AssertionError[^\n]*|Error: [^\n]*/) || [''])[0].slice(0, 200)
  results[entry.file] = { exit: r.status, firstAssertion: r.status === 0 ? '' : first }
  r.status === 0 ? pass++ : fail++
}
const summary = { root, head: execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), expected: manifest.expectedCount, executed: manifest.tests.length, pass, fail, failures: Object.fromEntries(Object.entries(results).filter(([, v]) => v.exit !== 0)) }
writeFileSync(out, JSON.stringify({ summary, results }, null, 2))
console.log(JSON.stringify(summary))
