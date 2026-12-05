/**
 * E-Shop Desktop — ES-RELEASE-MANAGEMENT-01 P2 ⑦⑧: update discovery + background download (no install).
 *
 * Discovery: ONE `GET <cloud>/api/version` per check. A check runs once per launch (when the authorized
 * runtime reaches the tray stage) or when the operator clicks the tray item. No periodic timer, no new
 * cloud endpoint, no database write on the cloud side (the endpoint is static, see lib/release/version.ts).
 *
 * Download: electron-updater `generic` provider pointed at the GitHub Release of the exact target tag
 * (`…/releases/download/desktop-v<version>/latest.yml`). electron-updater enforces sha512, tries a
 * differential (blockmap) download first and falls back to the full installer on its own, and caches the
 * downloaded installer (re-validated by sha512 on the next check, so an already downloaded version is not
 * downloaded again).
 *
 * P2 never installs: `autoInstallOnAppQuit = false`, `quitAndInstall` is never called. The installed version
 * only changes through the existing visible NSIS installer (P3 scope).
 *
 * `paused` semantics (cloud `lib/release/current-release.json`): an entry `desktop` pauses every Desktop
 * update, `desktop:<rc|stable>` pauses one source channel, `desktop@<version>` pauses one target version.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { logger } from '../logger'
import { updateHealth, type UpdaterHealth } from '../runtimeHealth'

export const DESKTOP_RELEASE_DOWNLOAD_BASE = 'https://github.com/jasonmino-ops/light-ops-assistant/releases/download'
export const DESKTOP_RELEASE_TAG_PREFIX = 'desktop-v'
export const UPDATER_CACHE_DIR_NAME = 'eshop-desktop-updater'
export const UPDATER_CHANNEL_FILE = 'latest'
export const DISABLE_UPDATER_ENV = 'ESHOP_DESKTOP_DISABLE_UPDATER'
export const UPDATE_STATE_FILE_NAME = 'update-state.json'

const VERSION_ENDPOINT = '/api/version'
const DEFAULT_TIMEOUT_MS = 10_000
const MAX_RESPONSE_CHARS = 64 * 1024
const MAX_ERROR_CHARS = 300

export type UpdaterState =
  | 'DISABLED'
  | 'IDLE'
  | 'CHECKING'
  | 'UP_TO_DATE'
  | 'PAUSED'
  | 'AVAILABLE'
  | 'DOWNLOADING'
  | 'DOWNLOADED'
  | 'ERROR'

export type UpdateChannel = 'pilot' | 'rc' | 'stable' | 'unknown'

export type UpdaterSnapshot = {
  state: UpdaterState
  currentVersion: string
  channel: UpdateChannel
  targetVersion: string | null
  targetSource: 'rc' | 'stable' | null
  feedUrl: string | null
  downloadedFile: string | null
  belowMinimum: boolean
  lastCheckedAt: string | null
  lastTrigger: 'startup' | 'manual' | null
  lastError: string | null
  updatedAt: string
}

export type UpdateCheckTrigger = 'startup' | 'manual'

// ---------------------------------------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------------------------------------

const SEMVER_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/

export type ParsedVersion = { major: number; minor: number; patch: number; prerelease: string[] }

export function parseVersion(value: unknown): ParsedVersion | null {
  if (typeof value !== 'string') return null
  const match = SEMVER_PATTERN.exec(value.trim())
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  }
}

function compareIdentifiers(a: string, b: string): number {
  const aNum = /^\d+$/.test(a)
  const bNum = /^\d+$/.test(b)
  if (aNum && bNum) return Math.sign(Number(a) - Number(b))
  if (aNum) return -1
  if (bNum) return 1
  return a < b ? -1 : a > b ? 1 : 0
}

/** Semver precedence (https://semver.org §11); returns <0, 0, >0. */
export function compareVersions(a: ParsedVersion, b: ParsedVersion): number {
  if (a.major !== b.major) return Math.sign(a.major - b.major)
  if (a.minor !== b.minor) return Math.sign(a.minor - b.minor)
  if (a.patch !== b.patch) return Math.sign(a.patch - b.patch)
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0
  if (a.prerelease.length === 0) return 1
  if (b.prerelease.length === 0) return -1
  const length = Math.max(a.prerelease.length, b.prerelease.length)
  for (let index = 0; index < length; index += 1) {
    const left = a.prerelease[index]
    const right = b.prerelease[index]
    if (left === undefined) return -1
    if (right === undefined) return 1
    const result = compareIdentifiers(left, right)
    if (result !== 0) return result
  }
  return 0
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const a = parseVersion(candidate)
  const b = parseVersion(current)
  if (!a || !b) return false
  return compareVersions(a, b) > 0
}

/** The channel a running build belongs to is read from its own version string (release-foundation convention). */
export function inferUpdateChannel(version: string): UpdateChannel {
  const parsed = parseVersion(version)
  if (!parsed) return 'unknown'
  if (parsed.prerelease.length === 0) return 'stable'
  if (parsed.prerelease[0] === 'pilot') return 'pilot'
  if (parsed.prerelease[0] === 'rc') return 'rc'
  return 'unknown'
}

export function buildFeedUrl(targetVersion: string): string {
  return `${DESKTOP_RELEASE_DOWNLOAD_BASE}/${DESKTOP_RELEASE_TAG_PREFIX}${targetVersion}/`
}

export type VersionPayloadLike = {
  schemaVersion: 1
  desktop: { stable: string | null; rc: string | null }
  minDesktop: string | null
  paused: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function optionalVersionString(value: unknown): string | null | undefined {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return undefined
  return parseVersion(value) ? value.trim() : undefined
}

/** Reads only the fields the updater needs from GET /api/version; null when the shape is not usable. */
export function parseVersionPayload(body: unknown): VersionPayloadLike | null {
  if (!isRecord(body) || body.schemaVersion !== 1) return null
  const components = isRecord(body.components) ? body.components : null
  const desktop = components && isRecord(components.desktop) ? components.desktop : {}
  const stable = optionalVersionString(desktop.stable)
  const rc = optionalVersionString(desktop.rc)
  if (stable === undefined || rc === undefined) return null
  const min = isRecord(body.min) ? body.min : {}
  const minDesktop = optionalVersionString(min.desktop)
  if (minDesktop === undefined) return null
  if (!Array.isArray(body.paused) || !body.paused.every((entry) => typeof entry === 'string')) return null
  return { schemaVersion: 1, desktop: { stable, rc }, minDesktop, paused: [...(body.paused as string[])] }
}

export type UpdateDecision =
  | { kind: 'DISABLED'; reason: 'UNKNOWN_CHANNEL' }
  | { kind: 'UP_TO_DATE'; belowMinimum: boolean }
  | { kind: 'PAUSED'; targetVersion: string; targetSource: 'rc' | 'stable'; belowMinimum: boolean }
  | { kind: 'AVAILABLE'; targetVersion: string; targetSource: 'rc' | 'stable'; belowMinimum: boolean }

export function isPaused(paused: string[], targetVersion: string, targetSource: 'rc' | 'stable'): boolean {
  return paused.includes('desktop') || paused.includes(`desktop:${targetSource}`) || paused.includes(`desktop@${targetVersion}`)
}

/**
 * pilot / rc builds follow the rc line and fall through to stable; stable builds follow stable only.
 * The highest released version newer than the running one wins; nothing is ever downgraded.
 */
export function resolveUpdateTarget(currentVersion: string, payload: VersionPayloadLike): UpdateDecision {
  const channel = inferUpdateChannel(currentVersion)
  if (channel === 'unknown') return { kind: 'DISABLED', reason: 'UNKNOWN_CHANNEL' }
  const belowMinimum = payload.minDesktop ? isNewerVersion(payload.minDesktop, currentVersion) : false
  const sources: Array<'rc' | 'stable'> = channel === 'stable' ? ['stable'] : ['rc', 'stable']
  let best: { version: string; source: 'rc' | 'stable' } | null = null
  for (const source of sources) {
    const candidate = payload.desktop[source]
    if (!candidate || !isNewerVersion(candidate, currentVersion)) continue
    if (!best || isNewerVersion(candidate, best.version)) best = { version: candidate, source }
  }
  if (!best) return { kind: 'UP_TO_DATE', belowMinimum }
  if (isPaused(payload.paused, best.version, best.source)) {
    return { kind: 'PAUSED', targetVersion: best.version, targetSource: best.source, belowMinimum }
  }
  return { kind: 'AVAILABLE', targetVersion: best.version, targetSource: best.source, belowMinimum }
}

/** Chinese-only operator-facing text for the tray menu item. */
export function describeUpdaterForTray(snapshot: UpdaterSnapshot): string {
  switch (snapshot.state) {
    case 'DISABLED':
      return '更新器未启用（非打包运行）'
    case 'IDLE':
      return '检查更新'
    case 'CHECKING':
      return '正在检查更新…'
    case 'UP_TO_DATE':
      return `已是最新版本 v${snapshot.currentVersion}（点击重新检查）`
    case 'PAUSED':
      return `更新已由云端暂停（目标 v${snapshot.targetVersion ?? '?'}）`
    case 'AVAILABLE':
      return `发现新版本 v${snapshot.targetVersion ?? '?'}，准备下载…`
    case 'DOWNLOADING':
      return `正在后台下载 v${snapshot.targetVersion ?? '?'}…`
    case 'DOWNLOADED':
      return `v${snapshot.targetVersion ?? '?'} 已下载并校验，等待人工安装`
    case 'ERROR':
      return '检查更新失败（点击重试）'
  }
}

// ---------------------------------------------------------------------------------------------------------
// Updater
// ---------------------------------------------------------------------------------------------------------

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>

/** The subset of electron-updater's NsisUpdater this module relies on (injectable for tests). */
export type NsisUpdaterLike = {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  allowDowngrade: boolean
  allowPrerelease: boolean
  logger: { info(message?: unknown): void; warn(message?: unknown): void; error(message?: unknown): void } | null
  setFeedURL(options: { provider: 'generic'; url: string; channel: string; updaterCacheDirName: string; useMultipleRangeRequest: boolean }): void
  checkForUpdates(): Promise<{ isUpdateAvailable: boolean; updateInfo: { version: string } } | null>
  downloadUpdate(): Promise<string[]>
  on(event: string, handler: (...args: unknown[]) => void): unknown
}

export type DesktopUpdaterOptions = {
  currentVersion: string
  cloudBaseUrl: string
  isPackaged: boolean
  stateFilePath?: string | null
  env?: NodeJS.ProcessEnv
  fetchImpl?: FetchLike
  timeoutMs?: number
  createUpdater?: () => NsisUpdaterLike
  now?: () => Date
  fileExists?: (path: string) => boolean
}

type PersistedState = {
  schemaVersion: 1
  state: UpdaterState
  currentVersion: string
  targetVersion: string | null
  downloadedFile: string | null
  lastCheckedAt: string | null
  updatedAt: string
}

function truncateError(error: unknown): string {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  return message.replace(/\s+/g, ' ').slice(0, MAX_ERROR_CHARS)
}

function defaultCreateUpdater(): NsisUpdaterLike {
  // Loaded lazily so unit tests (and non-Electron processes) never touch electron-updater.
  const electronUpdater = require('electron-updater') as typeof import('electron-updater')
  return new electronUpdater.NsisUpdater() as unknown as NsisUpdaterLike
}

export class DesktopUpdater {
  private readonly options: DesktopUpdaterOptions
  private readonly fetchImpl: FetchLike
  private readonly timeoutMs: number
  private readonly now: () => Date
  private readonly fileExists: (path: string) => boolean
  private readonly listeners = new Set<(snapshot: UpdaterSnapshot) => void>()
  private snapshot: UpdaterSnapshot
  private inFlight: Promise<UpdaterSnapshot> | null = null
  private updater: NsisUpdaterLike | null = null
  private updaterFeedUrl: string | null = null

  constructor(options: DesktopUpdaterOptions) {
    this.options = options
    this.fetchImpl = options.fetchImpl ?? fetch
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.now = options.now ?? (() => new Date())
    this.fileExists = options.fileExists ?? existsSync
    const disabled = !options.isPackaged || (options.env ?? process.env)[DISABLE_UPDATER_ENV] === '1'
    const persisted = disabled ? null : this.readPersisted()
    const restoredDownload =
      persisted &&
      persisted.state === 'DOWNLOADED' &&
      persisted.targetVersion &&
      persisted.downloadedFile &&
      isNewerVersion(persisted.targetVersion, options.currentVersion) &&
      this.fileExists(persisted.downloadedFile)
        ? persisted
        : null
    this.snapshot = {
      state: disabled ? 'DISABLED' : restoredDownload ? 'DOWNLOADED' : 'IDLE',
      currentVersion: options.currentVersion,
      channel: inferUpdateChannel(options.currentVersion),
      targetVersion: restoredDownload?.targetVersion ?? null,
      targetSource: null,
      feedUrl: restoredDownload?.targetVersion ? buildFeedUrl(restoredDownload.targetVersion) : null,
      downloadedFile: restoredDownload?.downloadedFile ?? null,
      belowMinimum: false,
      lastCheckedAt: persisted?.lastCheckedAt ?? null,
      lastTrigger: null,
      lastError: null,
      updatedAt: this.now().toISOString(),
    }
    this.publish('updater.initialized')
  }

  getSnapshot(): UpdaterSnapshot {
    return { ...this.snapshot }
  }

  onChange(listener: (snapshot: UpdaterSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Discovery + download. Concurrent callers share the in-flight run; never more than one cloud request per run. */
  check(trigger: UpdateCheckTrigger): Promise<UpdaterSnapshot> {
    if (this.snapshot.state === 'DISABLED') return Promise.resolve(this.getSnapshot())
    if (this.inFlight) return this.inFlight
    this.inFlight = this.run(trigger).finally(() => { this.inFlight = null })
    return this.inFlight
  }

  private async run(trigger: UpdateCheckTrigger): Promise<UpdaterSnapshot> {
    const previous = this.getSnapshot()
    this.transition({ state: 'CHECKING', lastTrigger: trigger, lastError: null }, 'updater.check.started')
    try {
      const payload = await this.fetchVersionPayload()
      const checkedAt = this.now().toISOString()
      const decision = resolveUpdateTarget(this.snapshot.currentVersion, payload)
      if (decision.kind === 'DISABLED') {
        this.transition({ state: 'DISABLED', lastCheckedAt: checkedAt }, 'updater.disabled')
        return this.getSnapshot()
      }
      if (decision.kind === 'UP_TO_DATE') {
        this.transition({
          state: 'UP_TO_DATE', targetVersion: null, targetSource: null, feedUrl: null, downloadedFile: null,
          belowMinimum: decision.belowMinimum, lastCheckedAt: checkedAt,
        }, 'updater.up-to-date')
        return this.getSnapshot()
      }
      const feedUrl = buildFeedUrl(decision.targetVersion)
      if (decision.kind === 'PAUSED') {
        this.transition({
          state: 'PAUSED', targetVersion: decision.targetVersion, targetSource: decision.targetSource, feedUrl,
          belowMinimum: decision.belowMinimum, lastCheckedAt: checkedAt,
        }, 'updater.paused')
        return this.getSnapshot()
      }
      if (
        previous.state === 'DOWNLOADED' &&
        previous.targetVersion === decision.targetVersion &&
        previous.downloadedFile &&
        this.fileExists(previous.downloadedFile)
      ) {
        // Same target already downloaded and still on disk. P2 only displays this fact; nothing re-hashes the file here.
        // P3 MUST NOT install from snapshot.downloadedFile directly — it has to go back through
        // checkForUpdates()/downloadUpdate(), whose cache path re-validates sha512 before reuse.
        this.transition({
          state: 'DOWNLOADED', targetVersion: decision.targetVersion, targetSource: decision.targetSource, feedUrl,
          downloadedFile: previous.downloadedFile, belowMinimum: decision.belowMinimum, lastCheckedAt: checkedAt,
        }, 'updater.already-downloaded')
        return this.getSnapshot()
      }
      this.transition({
        state: 'AVAILABLE', targetVersion: decision.targetVersion, targetSource: decision.targetSource, feedUrl,
        downloadedFile: null, belowMinimum: decision.belowMinimum, lastCheckedAt: checkedAt,
      }, 'updater.available')
      await this.download(decision.targetVersion, feedUrl)
      return this.getSnapshot()
    } catch (error) {
      this.transition({ state: 'ERROR', lastError: truncateError(error) }, 'updater.error')
      return this.getSnapshot()
    }
  }

  private async fetchVersionPayload(): Promise<VersionPayloadLike> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      const response = await this.fetchImpl(`${this.options.cloudBaseUrl.replace(/\/+$/, '')}${VERSION_ENDPOINT}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`VERSION_ENDPOINT_HTTP_${response.status}`)
      const text = await response.text()
      if (text.length > MAX_RESPONSE_CHARS) throw new Error('VERSION_ENDPOINT_TOO_LARGE')
      const payload = parseVersionPayload(JSON.parse(text))
      if (!payload) throw new Error('VERSION_ENDPOINT_MALFORMED')
      return payload
    } finally {
      clearTimeout(timer)
    }
  }

  private getUpdater(feedUrl: string): NsisUpdaterLike {
    if (this.updater && this.updaterFeedUrl === feedUrl) return this.updater
    const updater = (this.options.createUpdater ?? defaultCreateUpdater)()
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = false
    updater.allowDowngrade = false
    updater.allowPrerelease = true
    updater.logger = {
      info: (message) => logger.info('updater.engine', { message: String(message).slice(0, MAX_ERROR_CHARS) }),
      warn: (message) => logger.warn('updater.engine', { message: String(message).slice(0, MAX_ERROR_CHARS) }),
      error: (message) => logger.error('updater.engine', { message: String(message).slice(0, MAX_ERROR_CHARS) }),
    }
    // useMultipleRangeRequest=false: GitHub release assets do not honour multipart Range requests (electron-updater's own
    // GitHubProvider hardcodes this); without it the differential path always throws and falls back to the full installer.
    // updaterCacheDirName is informational here: at runtime electron-updater reads it from app-update.yml, which
    // electron-builder writes from electron-builder.yml `publish:` (keep that block even with --publish never).
    updater.setFeedURL({
      provider: 'generic', url: feedUrl, channel: UPDATER_CHANNEL_FILE,
      updaterCacheDirName: UPDATER_CACHE_DIR_NAME, useMultipleRangeRequest: false,
    })
    updater.on('error', (error) => logger.warn('updater.engine.error', { message: truncateError(error) }))
    this.updater = updater
    this.updaterFeedUrl = feedUrl
    return updater
  }

  private async download(targetVersion: string, feedUrl: string): Promise<void> {
    const updater = this.getUpdater(feedUrl)
    const result = await updater.checkForUpdates()
    if (!result) throw new Error('UPDATER_INACTIVE')
    if (result.updateInfo.version !== targetVersion) {
      throw new Error(`FEED_VERSION_MISMATCH:${result.updateInfo.version}`)
    }
    if (!result.isUpdateAvailable) throw new Error('FEED_NOT_NEWER')
    this.transition({ state: 'DOWNLOADING' }, 'updater.downloading')
    const files = await updater.downloadUpdate()
    const downloadedFile = files.find((file) => typeof file === 'string' && file.length > 0) ?? null
    if (!downloadedFile) throw new Error('DOWNLOAD_EMPTY_RESULT')
    this.transition({ state: 'DOWNLOADED', downloadedFile }, 'updater.downloaded')
  }

  private transition(patch: Partial<UpdaterSnapshot>, event: string): void {
    this.snapshot = { ...this.snapshot, ...patch, updatedAt: this.now().toISOString() }
    this.publish(event)
  }

  private publish(event: string): void {
    const health: UpdaterHealth = {
      state: this.snapshot.state,
      channel: this.snapshot.channel,
      targetVersion: this.snapshot.targetVersion,
      downloadedFile: this.snapshot.downloadedFile,
      belowMinimum: this.snapshot.belowMinimum,
      lastCheckedAt: this.snapshot.lastCheckedAt,
      lastError: this.snapshot.lastError,
    }
    updateHealth({ updater: health }, event)
    this.writePersisted()
    for (const listener of this.listeners) {
      try { listener(this.getSnapshot()) } catch (error) { logger.warn('updater.listener-failed', { message: truncateError(error) }) }
    }
  }

  private readPersisted(): PersistedState | null {
    const path = this.options.stateFilePath
    if (!path) return null
    try {
      if (!this.fileExists(path)) return null
      const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
      if (!isRecord(parsed) || parsed.schemaVersion !== 1 || typeof parsed.state !== 'string') return null
      return {
        schemaVersion: 1,
        state: parsed.state as UpdaterState,
        currentVersion: typeof parsed.currentVersion === 'string' ? parsed.currentVersion : '',
        targetVersion: typeof parsed.targetVersion === 'string' ? parsed.targetVersion : null,
        downloadedFile: typeof parsed.downloadedFile === 'string' ? parsed.downloadedFile : null,
        lastCheckedAt: typeof parsed.lastCheckedAt === 'string' ? parsed.lastCheckedAt : null,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      }
    } catch {
      return null
    }
  }

  private writePersisted(): void {
    const path = this.options.stateFilePath
    if (!path || this.snapshot.state === 'DISABLED') return
    const persisted: PersistedState = {
      schemaVersion: 1,
      state: this.snapshot.state === 'CHECKING' || this.snapshot.state === 'DOWNLOADING' || this.snapshot.state === 'AVAILABLE'
        ? 'IDLE'
        : this.snapshot.state,
      currentVersion: this.snapshot.currentVersion,
      targetVersion: this.snapshot.state === 'DOWNLOADED' ? this.snapshot.targetVersion : null,
      downloadedFile: this.snapshot.state === 'DOWNLOADED' ? this.snapshot.downloadedFile : null,
      lastCheckedAt: this.snapshot.lastCheckedAt,
      updatedAt: this.snapshot.updatedAt,
    }
    try {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, `${JSON.stringify(persisted, null, 2)}\n`, 'utf8')
    } catch (error) {
      logger.warn('updater.state-write-failed', { message: truncateError(error) })
    }
  }
}
