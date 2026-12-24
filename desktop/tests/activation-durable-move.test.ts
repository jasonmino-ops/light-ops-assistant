import { mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const helper = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ execFile: helper }))
vi.mock('../src/main/logger', () => ({ logger: { warn: vi.fn() } }))

import { CredentialStore } from '../src/main/activation/credentialStore'
import { durableMove } from '../src/main/activation/durableMove'
import { logger } from '../src/main/logger'

const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
let dir: string

// Simulates Windows policy or antivirus stopping the PowerShell helper. The file operations are real.
describe('activation file move when the Windows helper cannot run', () => {
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'activation-move-'))
    Object.defineProperty(process, 'platform', { value: 'win32' })
    vi.stubEnv('SystemRoot', 'C:\\Windows')
    vi.clearAllMocks()
    helper.mockImplementation((...args: unknown[]) => { (args.at(-1) as (error: Error) => void)(Object.assign(new Error('blocked'), { code: 'EACCES' })) })
    await writeFile(join(dir, 'next'), 'new')
  })
  afterEach(() => { Object.defineProperty(process, 'platform', platform); vi.unstubAllEnvs() })

  it('replaces the target and leaves a warning', async () => {
    await writeFile(join(dir, 'current'), 'old')
    await durableMove(join(dir, 'next'), join(dir, 'current'))
    expect(await readFile(join(dir, 'current'), 'utf8')).toBe('new')
    expect(await readdir(dir)).toEqual(['current'])
    expect(logger.warn).toHaveBeenCalledWith('activation.durable-move-fallback', { reason: 'EACCES' })
  })

  it('never overwrites when replacement is not allowed', async () => {
    await writeFile(join(dir, 'current'), 'old')
    await expect(durableMove(join(dir, 'next'), join(dir, 'current'), false)).rejects.toMatchObject({ code: 'EEXIST' })
    expect(await readFile(join(dir, 'current'), 'utf8')).toBe('old')
    await durableMove(join(dir, 'next'), join(dir, 'other'), false)
    expect((await readdir(dir)).sort()).toEqual(['current', 'other'])
  })

  it('accepts no fallback for a strict caller', async () => {
    await expect(durableMove(join(dir, 'next'), join(dir, 'current'), true, true)).rejects.toThrow('WINDOWS_DURABLE_MOVE_FAILED')
    expect(await readdir(dir)).toEqual(['next'])
  })

  it('never writes the offline cash refusal through the fallback', async () => {
    await mkdir(join(dir, 'activation'))
    await writeFile(join(dir, 'activation', 'metadata.json'), '{"schemaVersion":1}')
    const store = new CredentialStore(dir, {} as never)
    await expect(store.setOfflineBlocked(true)).rejects.toThrow('WINDOWS_DURABLE_MOVE_FAILED')
    expect(await store.readMetadata()).toEqual({ schemaVersion: 1 })
  })

  it('uses only the helper while it works', async () => {
    helper.mockImplementation((...args: unknown[]) => { (args.at(-1) as (error: null) => void)(null) })
    await durableMove(join(dir, 'next'), join(dir, 'current'))
    expect(await readdir(dir)).toEqual(['next'])
    expect(logger.warn).not.toHaveBeenCalled()
  })
})
