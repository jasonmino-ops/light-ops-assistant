import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { ChildProcessWithoutNullStreams, spawn } from 'node:child_process'

export interface ProviderEntryResolutionOptions {
  env?: NodeJS.ProcessEnv
  resourcesPath?: string
  cwd?: string
}

export interface ProviderEntryResolution {
  entryPath: string | null
  source: 'env-entry' | 'env-dir' | 'resources' | 'dev-artifact' | 'missing'
}

export interface SpawnWindowsProviderOptions {
  entryPath: string
  pipeName: string
  supervisorToken: string
  parentPid?: number
  executablePath?: string
  env?: NodeJS.ProcessEnv
}

export function generateSupervisorToken(): string {
  return randomBytes(32).toString('base64url')
}

export function resolveWindowsProviderEntry(options: ProviderEntryResolutionOptions = {}): ProviderEntryResolution {
  const env = options.env ?? process.env
  const cwd = options.cwd ?? process.cwd()
  const resourcesPath = options.resourcesPath ?? process.resourcesPath
  const explicitEntry = env.ESHOP_WINDOWS_PROVIDER_ENTRY
  if (explicitEntry) return existsSync(explicitEntry) ? { entryPath: explicitEntry, source: 'env-entry' } : { entryPath: null, source: 'missing' }

  const explicitDir = env.ESHOP_WINDOWS_PROVIDER_DIR
  if (explicitDir) {
    const entryPath = join(explicitDir, 'dist', 'index.js')
    return existsSync(entryPath) ? { entryPath, source: 'env-dir' } : { entryPath: null, source: 'missing' }
  }

  const resourceEntry = join(resourcesPath, 'eshop-windows-provider', 'dist', 'index.js')
  if (existsSync(resourceEntry)) return { entryPath: resourceEntry, source: 'resources' }

  const devEntry = resolve(cwd, '..', 'eshop-windows-provider', 'artifacts', 'eshop-windows-provider', 'dist', 'index.js')
  if (existsSync(devEntry)) return { entryPath: devEntry, source: 'dev-artifact' }

  return { entryPath: null, source: 'missing' }
}

/**
 * ES-RELEASE-MANAGEMENT-01 P2 ⑤: the packaged Provider version is the `version` field of the
 * package.json that sits next to `dist/index.js` (extraResources copies `package.json` with `dist/**`).
 * Returns null when the entry is missing, the file is unreadable or the value is not a plain version string.
 */
export const PACKAGED_VERSION_PATTERN = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/

export function readPackagedProviderVersion(entryPath: string | null | undefined): string | null {
  if (!entryPath) return null
  try {
    const packageJsonPath = resolve(dirname(entryPath), '..', 'package.json')
    const parsed: unknown = JSON.parse(readFileSync(packageJsonPath, 'utf8'))
    const version = parsed && typeof parsed === 'object' ? (parsed as { version?: unknown }).version : undefined
    return typeof version === 'string' && PACKAGED_VERSION_PATTERN.test(version.trim()) ? version.trim() : null
  } catch {
    return null
  }
}

export function spawnWindowsProvider(options: SpawnWindowsProviderOptions): ChildProcessWithoutNullStreams {
  return spawn(options.executablePath ?? process.execPath, [options.entryPath], {
    cwd: dirname(options.entryPath),
    detached: false,
    windowsHide: true,
    env: {
      ...process.env,
      ...options.env,
      ELECTRON_RUN_AS_NODE: '1',
      ESHOP_PROVIDER_PIPE_NAME: options.pipeName,
      ESHOP_PROVIDER_SUPERVISOR_TOKEN: options.supervisorToken,
      ESHOP_PROVIDER_PARENT_PID: String(options.parentPid ?? process.pid),
    },
  })
}
