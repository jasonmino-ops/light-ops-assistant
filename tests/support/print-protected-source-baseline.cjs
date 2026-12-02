'use strict'

// Evidence for two unchanged protected inputs only. No task, CORE path,
// implementation, merge, release or FIELD authorization is returned.
const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { existsSync, lstatSync, readFileSync } = require('node:fs')
const { dirname, resolve } = require('node:path')

const PRINT_SOURCE_BASELINE = '96d2ab61f17a383df82019c09746db67dcea6b14'
const HASHES = Object.freeze({
  'app/cashier/page.tsx': '6a78856f1f686bb713e599e8727abcb82a32c2d26567aa83081d8c5a13e3e692',
  'app/records/page.tsx': 'ea5d384ef42d51668e4641a2f6be5e0dfd17f0a8c6f407f420bc9390b9ed664a',
})
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

function readPrintProtectedSourceBaseline(root) {
  try {
    if (Object.keys(process.env).some(key =>
      /^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|NAMESPACE|GRAFT_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG(?:_|$)|REPLACE_REF_BASE|SHALLOW_FILE)/.test(key))) return null
    root = resolve(root)
    const git = (...args) => execFileSync('git', ['--no-replace-objects',
      '-c', 'core.fsmonitor=false', '-c', 'core.untrackedCache=false', ...args], {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'], timeout: 10000,
      env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1',
        GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0' },
    })
    const text = (...args) => git(...args).toString('utf8').trim()
    if (resolve(text('rev-parse', '--show-toplevel')) !== root ||
        text('rev-parse', '--is-shallow-repository') !== 'false' ||
        text('for-each-ref', '--format=%(refname)', 'refs/replace/') ||
        /^[a-zS] /m.test(text('ls-files', '-v')) ||
        text('config', '--name-only', '--list').split('\n').some(key =>
          /^(filter\.|include(?:if)?\.|extensions\.partialclone$|remote\..+\.(?:promisor|partialclonefilter)$|diff\.|core\.attributesfile$)/i.test(key))) return null
    for (const path of ['info/grafts', 'info/attributes'])
      if (existsSync(resolve(root, text('rev-parse', '--git-path', path)))) return null
    const main = text('rev-parse', '--verify', 'refs/remotes/origin/main')
    git('merge-base', '--is-ancestor', PRINT_SOURCE_BASELINE, main)
    git('merge-base', '--is-ancestor', PRINT_SOURCE_BASELINE, 'HEAD')
    for (const [path, expected] of Object.entries(HASHES)) {
      for (const ref of [PRINT_SOURCE_BASELINE, 'HEAD']) {
        if (!/^100644 blob [a-f0-9]{40}\t/.test(text('ls-tree', ref, '--', path)) ||
            sha(git('show', ref + ':' + path)) !== expected) return null
      }
      if (!/^100644 [a-f0-9]{40} 0\t/.test(text('ls-files', '--stage', '--', path)) ||
          sha(git('show', ':' + path)) !== expected) return null
      const file = resolve(root, path)
      for (let parent = dirname(file); parent !== root; parent = dirname(parent))
        if (!lstatSync(parent).isDirectory() || lstatSync(parent).isSymbolicLink()) return null
      const stat = lstatSync(file)
      if (!stat.isFile() || stat.isSymbolicLink() || (stat.mode & 0o111) || sha(readFileSync(file)) !== expected) return null
    }
    return { baseline: PRINT_SOURCE_BASELINE, protectedInputStatus: 'UNCHANGED_PINNED_BLOBS',
      cashierHash: HASHES['app/cashier/page.tsx'], recordsHash: HASHES['app/records/page.tsx'] }
  } catch { return null }
}

module.exports = { PRINT_SOURCE_BASELINE, readPrintProtectedSourceBaseline }
