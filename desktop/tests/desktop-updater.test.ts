import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  DesktopUpdater,
  buildFeedUrl,
  compareVersions,
  describeUpdaterForTray,
  inferUpdateChannel,
  isNewerVersion,
  parseVersion,
  parseVersionPayload,
  resolveUpdateTarget,
  type NsisUpdaterLike,
  type VersionPayloadLike,
} from '../src/main/update/desktopUpdater'
import { getHealthSnapshot } from '../src/main/runtimeHealth'

function payload(overrides: Partial<{ stable: string | null; rc: string | null; min: string | null; paused: string[] }> = {}) {
  return {
    schemaVersion: 1,
    webSha: null,
    releaseId: 'TEST',
    components: { desktop: { stable: overrides.stable ?? null, rc: overrides.rc ?? null }, tray: { stable: '0.1.3' } },
    min: { desktop: overrides.min ?? null, tray: '0.1.3', addon: null },
    paused: overrides.paused ?? [],
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

function fakeUpdater(feedVersion: string, options: { available?: boolean; files?: string[]; failDownload?: boolean } = {}) {
  const calls: string[] = []
  const updater: NsisUpdaterLike & { calls: string[]; feed: unknown } = {
    autoDownload: true,
    autoInstallOnAppQuit: true,
    allowDowngrade: true,
    allowPrerelease: false,
    logger: null,
    feed: null,
    calls,
    setFeedURL(feed) { this.feed = feed; calls.push('setFeedURL') },
    async checkForUpdates() {
      calls.push('checkForUpdates')
      return { isUpdateAvailable: options.available ?? true, updateInfo: { version: feedVersion } }
    },
    async downloadUpdate() {
      calls.push('downloadUpdate')
      if (options.failDownload) throw new Error('sha512 checksum mismatch')
      return options.files ?? ['C:\\cache\\E-Shop-Desktop-Setup-0.4.0-rc.1.exe']
    },
    on() { return this },
  }
  return updater
}

describe('version helpers', () => {
  it('parses and orders semver with prerelease identifiers', () => {
    expect(parseVersion('0.4.0-rc.1')).toEqual({ major: 0, minor: 4, patch: 0, prerelease: ['rc', '1'] })
    expect(parseVersion('v1.0.0')).toBeNull()
    expect(parseVersion('0.2.0.0')).toBeNull()
    const order = ['0.2.0-pilot.2', '0.3.0-rc.6', '0.4.0-rc.1', '0.4.0-rc.2', '0.4.0', '0.4.1']
    for (let index = 1; index < order.length; index += 1) {
      expect(isNewerVersion(order[index], order[index - 1]), `${order[index]} > ${order[index - 1]}`).toBe(true)
      expect(isNewerVersion(order[index - 1], order[index])).toBe(false)
    }
    expect(compareVersions(parseVersion('1.0.0')!, parseVersion('1.0.0')!)).toBe(0)
    expect(isNewerVersion('0.4.0-rc.10', '0.4.0-rc.9')).toBe(true)
  })

  it('infers the running channel from the version string only', () => {
    expect(inferUpdateChannel('0.2.0-pilot.2')).toBe('pilot')
    expect(inferUpdateChannel('0.4.0-rc.1')).toBe('rc')
    expect(inferUpdateChannel('0.4.0')).toBe('stable')
    expect(inferUpdateChannel('0.4.0-beta.1')).toBe('unknown')
    expect(inferUpdateChannel('0.0.0')).toBe('stable')
  })

  it('builds the exact GitHub Release tag feed URL (release-foundation tag convention)', () => {
    expect(buildFeedUrl('0.4.0-rc.1')).toBe('https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.4.0-rc.1/')
  })

  it('reads only what it needs from GET /api/version and rejects unusable shapes', () => {
    expect(parseVersionPayload(payload({ rc: '0.4.0-rc.1' }))).toEqual({
      schemaVersion: 1, desktop: { stable: null, rc: '0.4.0-rc.1' }, minDesktop: null, paused: [],
    })
    expect(parseVersionPayload({ ...payload(), schemaVersion: 2 })).toBeNull()
    expect(parseVersionPayload({ ...payload(), components: { desktop: { stable: 'latest', rc: null } } })).toBeNull()
    expect(parseVersionPayload({ ...payload(), paused: ['desktop', 1] })).toBeNull()
    expect(parseVersionPayload({ schemaVersion: 1, paused: [] })).toEqual({
      schemaVersion: 1, desktop: { stable: null, rc: null }, minDesktop: null, paused: [],
    })
  })
})

describe('resolveUpdateTarget', () => {
  const base: VersionPayloadLike = { schemaVersion: 1, desktop: { stable: null, rc: null }, minDesktop: null, paused: [] }

  it('is up to date when the cloud has nothing newer', () => {
    expect(resolveUpdateTarget('0.2.0-pilot.2', base)).toEqual({ kind: 'UP_TO_DATE', belowMinimum: false })
    expect(resolveUpdateTarget('0.4.0-rc.1', { ...base, desktop: { stable: null, rc: '0.4.0-rc.1' } })).toEqual({ kind: 'UP_TO_DATE', belowMinimum: false })
    expect(resolveUpdateTarget('0.5.0', { ...base, desktop: { stable: '0.4.0', rc: '0.4.0-rc.9' } })).toEqual({ kind: 'UP_TO_DATE', belowMinimum: false })
  })

  it('pilot and rc builds follow rc then stable; stable builds ignore rc', () => {
    const both = { ...base, desktop: { stable: '0.4.0', rc: '0.4.1-rc.1' } }
    expect(resolveUpdateTarget('0.2.0-pilot.2', both)).toMatchObject({ kind: 'AVAILABLE', targetVersion: '0.4.1-rc.1', targetSource: 'rc' })
    expect(resolveUpdateTarget('0.4.0-rc.1', both)).toMatchObject({ kind: 'AVAILABLE', targetVersion: '0.4.1-rc.1', targetSource: 'rc' })
    expect(resolveUpdateTarget('0.3.0', both)).toMatchObject({ kind: 'AVAILABLE', targetVersion: '0.4.0', targetSource: 'stable' })
    expect(resolveUpdateTarget('0.4.0-rc.1', { ...base, desktop: { stable: '0.4.0', rc: null } })).toMatchObject({ kind: 'AVAILABLE', targetVersion: '0.4.0', targetSource: 'stable' })
  })

  it('never downgrades and disables itself for unknown channels', () => {
    expect(resolveUpdateTarget('0.5.0-rc.1', { ...base, desktop: { stable: '0.4.0', rc: '0.4.9-rc.1' } })).toEqual({ kind: 'UP_TO_DATE', belowMinimum: false })
    expect(resolveUpdateTarget('0.4.0-beta.1', { ...base, desktop: { stable: '9.0.0', rc: null } })).toEqual({ kind: 'DISABLED', reason: 'UNKNOWN_CHANNEL' })
  })

  it('honours paused entries for all, one channel, or one version', () => {
    const rc = { ...base, desktop: { stable: null, rc: '0.4.0-rc.1' } }
    expect(resolveUpdateTarget('0.2.0-pilot.2', { ...rc, paused: ['desktop'] })).toMatchObject({ kind: 'PAUSED', targetVersion: '0.4.0-rc.1' })
    expect(resolveUpdateTarget('0.2.0-pilot.2', { ...rc, paused: ['desktop:rc'] })).toMatchObject({ kind: 'PAUSED' })
    expect(resolveUpdateTarget('0.2.0-pilot.2', { ...rc, paused: ['desktop@0.4.0-rc.1'] })).toMatchObject({ kind: 'PAUSED' })
    expect(resolveUpdateTarget('0.2.0-pilot.2', { ...rc, paused: ['desktop:stable', 'desktop@0.4.0-rc.2', 'tray'] })).toMatchObject({ kind: 'AVAILABLE' })
  })

  it('reports below-minimum without blocking (P2 shows, does not enforce)', () => {
    expect(resolveUpdateTarget('0.2.0-pilot.2', { ...base, minDesktop: '0.3.0' })).toEqual({ kind: 'UP_TO_DATE', belowMinimum: true })
  })
})

describe('DesktopUpdater', () => {
  it('is DISABLED outside a packaged build or when the env switch is set, and never touches the network', async () => {
    const fetchImpl = vi.fn()
    const dev = new DesktopUpdater({ currentVersion: '0.2.0-pilot.2', cloudBaseUrl: 'https://elifekh.com', isPackaged: false, fetchImpl })
    expect(dev.getSnapshot().state).toBe('DISABLED')
    expect((await dev.check('startup')).state).toBe('DISABLED')
    const switched = new DesktopUpdater({ currentVersion: '0.2.0-pilot.2', cloudBaseUrl: 'https://elifekh.com', isPackaged: true, env: { ESHOP_DESKTOP_DISABLE_UPDATER: '1' }, fetchImpl })
    expect((await switched.check('manual')).state).toBe('DISABLED')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('startup check: one GET /api/version, then generic feed of the exact tag, then download → DOWNLOADED', async () => {
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('https://elifekh.com/api/version')
      expect(init.method).toBe('GET')
      expect((init.headers as Record<string, string>).Accept).toBe('application/json')
      return jsonResponse(payload({ rc: '0.4.0-rc.1' }))
    })
    const engine = fakeUpdater('0.4.0-rc.1')
    const dir = mkdtempSync(join(tmpdir(), 'eshop-updater-'))
    const stateFile = join(dir, 'update-state.json')
    const states: string[] = []
    const updater = new DesktopUpdater({
      currentVersion: '0.2.0-pilot.2', cloudBaseUrl: 'https://elifekh.com/', isPackaged: true,
      fetchImpl, createUpdater: () => engine, stateFilePath: stateFile, env: {},
    })
    updater.onChange((snapshot) => states.push(snapshot.state))
    const result = await updater.check('startup')
    expect(result.state).toBe('DOWNLOADED')
    expect(result.targetVersion).toBe('0.4.0-rc.1')
    expect(result.feedUrl).toBe('https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.4.0-rc.1/')
    expect(result.downloadedFile).toMatch(/0\.4\.0-rc\.1\.exe$/)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect(engine.calls).toEqual(['setFeedURL', 'checkForUpdates', 'downloadUpdate'])
    expect(engine.feed).toEqual({ provider: 'generic', url: result.feedUrl, channel: 'latest', updaterCacheDirName: 'eshop-desktop-updater', useMultipleRangeRequest: false })
    // P2 never installs and never downgrades.
    expect(engine.autoDownload).toBe(false)
    expect(engine.autoInstallOnAppQuit).toBe(false)
    expect(engine.allowDowngrade).toBe(false)
    expect(states).toEqual(['CHECKING', 'AVAILABLE', 'DOWNLOADING', 'DOWNLOADED'])
    // runtimeHealth mirrors the state for the tray health dialog.
    expect(getHealthSnapshot().updater).toMatchObject({ state: 'DOWNLOADED', targetVersion: '0.4.0-rc.1' })
    // Persisted state survives a restart and is restored without re-downloading.
    const persisted = JSON.parse(readFileSync(stateFile, 'utf8'))
    expect(persisted).toMatchObject({ schemaVersion: 1, state: 'DOWNLOADED', targetVersion: '0.4.0-rc.1' })
    const restored = new DesktopUpdater({
      currentVersion: '0.2.0-pilot.2', cloudBaseUrl: 'https://elifekh.com', isPackaged: true, env: {},
      fetchImpl, createUpdater: () => { throw new Error('must not create an engine when already downloaded') },
      stateFilePath: stateFile, fileExists: () => true,
    })
    expect(restored.getSnapshot()).toMatchObject({ state: 'DOWNLOADED', targetVersion: '0.4.0-rc.1' })
    const again = await restored.check('manual')
    expect(again.state).toBe('DOWNLOADED')
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('once the running build is the downloaded version, the stale DOWNLOADED record is dropped', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eshop-updater-'))
    const stateFile = join(dir, 'update-state.json')
    writeFileSync(stateFile, JSON.stringify({ schemaVersion: 1, state: 'DOWNLOADED', currentVersion: '0.2.0-pilot.2', targetVersion: '0.4.0-rc.1', downloadedFile: 'C:\\x.exe', lastCheckedAt: null, updatedAt: '' }))
    const updater = new DesktopUpdater({ currentVersion: '0.4.0-rc.1', cloudBaseUrl: 'https://elifekh.com', isPackaged: true, env: {}, stateFilePath: stateFile, fileExists: () => true })
    expect(updater.getSnapshot()).toMatchObject({ state: 'IDLE', targetVersion: null, downloadedFile: null })
  })

  it('a persisted DOWNLOADED record whose file is gone is dropped (no blind trust in the state file)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eshop-updater-'))
    const stateFile = join(dir, 'update-state.json')
    writeFileSync(stateFile, JSON.stringify({ schemaVersion: 1, state: 'DOWNLOADED', currentVersion: '0.2.0-pilot.2', targetVersion: '0.4.0-rc.1', downloadedFile: 'C:\\gone.exe', lastCheckedAt: null, updatedAt: '' }))
    const updater = new DesktopUpdater({ currentVersion: '0.2.0-pilot.2', cloudBaseUrl: 'https://elifekh.com', isPackaged: true, env: {}, stateFilePath: stateFile, fileExists: () => false })
    expect(updater.getSnapshot()).toMatchObject({ state: 'IDLE', targetVersion: null, downloadedFile: null })
  })

  it('UP_TO_DATE and PAUSED never create the download engine', async () => {
    const createUpdater = vi.fn(() => fakeUpdater('0.4.0-rc.1'))
    const upToDate = new DesktopUpdater({ currentVersion: '0.4.0-rc.1', cloudBaseUrl: 'https://elifekh.com', isPackaged: true, env: {}, createUpdater, fetchImpl: async () => jsonResponse(payload({ rc: '0.4.0-rc.1', min: '0.4.0-rc.1' })) })
    expect((await upToDate.check('startup')).state).toBe('UP_TO_DATE')
    const paused = new DesktopUpdater({ currentVersion: '0.2.0-pilot.2', cloudBaseUrl: 'https://elifekh.com', isPackaged: true, env: {}, createUpdater, fetchImpl: async () => jsonResponse(payload({ rc: '0.4.0-rc.1', paused: ['desktop'] })) })
    expect(await paused.check('startup')).toMatchObject({ state: 'PAUSED', targetVersion: '0.4.0-rc.1' })
    expect(createUpdater).not.toHaveBeenCalled()
  })

  it('fails closed on cloud errors, malformed payloads, feed/target mismatch and download failures', async () => {
    const mk = (fetchImpl: () => Promise<Response>, engine?: NsisUpdaterLike) =>
      new DesktopUpdater({ currentVersion: '0.2.0-pilot.2', cloudBaseUrl: 'https://elifekh.com', isPackaged: true, env: {}, fetchImpl, createUpdater: () => engine ?? fakeUpdater('0.4.0-rc.1') })
    expect(await mk(async () => jsonResponse({ error: 'x' }, 503)).check('manual')).toMatchObject({ state: 'ERROR', lastError: expect.stringContaining('VERSION_ENDPOINT_HTTP_503') })
    expect(await mk(async () => new Response('{"schemaVersion":2}')).check('manual')).toMatchObject({ state: 'ERROR', lastError: expect.stringContaining('VERSION_ENDPOINT_MALFORMED') })
    expect(await mk(async () => new Response('not json')).check('manual')).toMatchObject({ state: 'ERROR' })
    const ok = async () => jsonResponse(payload({ rc: '0.4.0-rc.1' }))
    expect(await mk(ok, fakeUpdater('0.4.0-rc.2')).check('manual')).toMatchObject({ state: 'ERROR', lastError: expect.stringContaining('FEED_VERSION_MISMATCH') })
    expect(await mk(ok, fakeUpdater('0.4.0-rc.1', { available: false })).check('manual')).toMatchObject({ state: 'ERROR', lastError: expect.stringContaining('FEED_NOT_NEWER') })
    expect(await mk(ok, fakeUpdater('0.4.0-rc.1', { failDownload: true })).check('manual')).toMatchObject({ state: 'ERROR', lastError: expect.stringContaining('sha512') })
    expect(await mk(ok, fakeUpdater('0.4.0-rc.1', { files: [] })).check('manual')).toMatchObject({ state: 'ERROR', lastError: expect.stringContaining('DOWNLOAD_EMPTY_RESULT') })
  })

  it('shares one in-flight run between concurrent callers (one cloud request)', async () => {
    let resolveFetch: ((response: Response) => void) | null = null
    const fetchImpl = vi.fn(() => new Promise<Response>((resolve) => { resolveFetch = resolve }))
    const updater = new DesktopUpdater({ currentVersion: '0.4.0-rc.1', cloudBaseUrl: 'https://elifekh.com', isPackaged: true, env: {}, fetchImpl })
    const first = updater.check('startup')
    const second = updater.check('manual')
    expect(updater.getSnapshot().state).toBe('CHECKING')
    resolveFetch!(jsonResponse(payload({ rc: '0.4.0-rc.1' })))
    expect((await first).state).toBe('UP_TO_DATE')
    expect((await second).state).toBe('UP_TO_DATE')
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('tray text is Chinese and state specific', () => {
    const base = { currentVersion: '0.2.0-pilot.2', channel: 'pilot' as const, targetVersion: '0.4.0-rc.1', targetSource: 'rc' as const, feedUrl: null, downloadedFile: null, belowMinimum: false, lastCheckedAt: null, lastTrigger: null, lastError: null, updatedAt: '' }
    expect(describeUpdaterForTray({ ...base, state: 'IDLE' })).toBe('检查更新')
    expect(describeUpdaterForTray({ ...base, state: 'DOWNLOADED' })).toContain('等待人工安装')
    expect(describeUpdaterForTray({ ...base, state: 'PAUSED' })).toContain('暂停')
    expect(describeUpdaterForTray({ ...base, state: 'DISABLED' })).toContain('未启用')
  })
})
