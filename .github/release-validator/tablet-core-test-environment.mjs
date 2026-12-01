import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { delimiter, isAbsolute, resolve } from 'node:path'

const fixtureDatabase = 'postgresql://fixture@127.0.0.1:9/unused'
const shellQuote = value => "'" + value.replace(/'/g, "'\\''") + "'"

export function prepareCoreTestEnvironment(scratch) {
  const inheritedPath = process.env.PATH
  assert(inheritedPath, 'Runner PATH is required')
  const git = execFileSync('/bin/sh', ['-c', 'command -v git'], {
    env: { PATH: inheritedPath }, encoding: 'utf8', timeout: 5000,
  }).trim()
  assert(isAbsolute(git), 'Git must be an explicit runner executable')
  const gitExecutable = realpathSync(git)
  const bin = resolve(scratch, 'core-git-bin')
  mkdirSync(bin)
  writeFileSync(resolve(bin, 'git'), [
    '#!/bin/sh',
    '# Keep isolation on Git itself, outside the Node test input environment.',
    'GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=/dev/null GIT_NO_REPLACE_OBJECTS=1 exec ' + shellQuote(gitExecutable) + ' "$@"',
    '',
  ].join('\n'), { mode: 0o700, flag: 'wx' })

  return {
    PATH: bin + delimiter + inheritedPath,
    ...(process.env.HOME ? { HOME: process.env.HOME } : {}),
    LC_ALL: 'C',
    TZ: 'Asia/Phnom_Penh',
    NODE_ENV: 'test',
    DATABASE_URL: fixtureDatabase,
    DIRECT_URL: fixtureDatabase,
  }
}
