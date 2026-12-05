/**
 * E-Shop Desktop — ES-RELEASE-MANAGEMENT-01 P2 ⑤: running-version report headers.
 *
 * The terminal reports what it is actually running by attaching three plain request headers to the
 * cloud activation requests it already sends (startup verify). No new endpoint, no new poll.
 * A value that is unknown is simply not sent; the cloud never clears a stored value for a missing header.
 *
 * Sources (read-only, local):
 * - desktop:  runtimeHealth.version (set from app.getVersion() in main.ts before the API client exists)
 * - provider: package.json next to the packaged Provider entry (resources/eshop-windows-provider/package.json)
 * - addon:    resources/network-print-addon/network-print-addon-manifest.json `version`
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { getHealthSnapshot, updateHealth } from './runtimeHealth'
import { PACKAGED_VERSION_PATTERN, readPackagedProviderVersion, resolveWindowsProviderEntry } from './provider/providerProcess'

export const DESKTOP_VERSION_HEADER_NAMES = {
  desktop: 'x-es-desktop-version',
  provider: 'x-es-provider-version',
  addon: 'x-es-addon-version',
} as const

export type DesktopVersionSources = {
  desktopVersion: string | null | undefined
  providerVersion: string | null | undefined
  addonVersion: string | null | undefined
}

/** `0.0.0` is the runtimeHealth placeholder before app.ready; never report it as a real version. */
const UNSET_DESKTOP_VERSION = '0.0.0'

export function normalizeReportableVersion(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? ''
  if (!trimmed || trimmed === UNSET_DESKTOP_VERSION) return null
  return PACKAGED_VERSION_PATTERN.test(trimmed) ? trimmed : null
}

/** Pure: builds only the headers whose value is a reportable version string. */
export function buildDesktopVersionHeaders(sources: DesktopVersionSources): Record<string, string> {
  const headers: Record<string, string> = {}
  const desktop = normalizeReportableVersion(sources.desktopVersion)
  const provider = normalizeReportableVersion(sources.providerVersion)
  const addon = normalizeReportableVersion(sources.addonVersion)
  if (desktop) headers[DESKTOP_VERSION_HEADER_NAMES.desktop] = desktop
  if (provider) headers[DESKTOP_VERSION_HEADER_NAMES.provider] = provider
  if (addon) headers[DESKTOP_VERSION_HEADER_NAMES.addon] = addon
  return headers
}

export const ADDON_MANIFEST_RESOURCE_PATH = ['network-print-addon', 'network-print-addon-manifest.json'] as const

/** Reads the packaged Add-on manifest version; null when the resource is absent or malformed. */
export function readPackagedAddonVersion(resourcesPath: string | null | undefined): string | null {
  if (!resourcesPath) return null
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(resourcesPath, ...ADDON_MANIFEST_RESOURCE_PATH), 'utf8'))
    const version = parsed && typeof parsed === 'object' ? (parsed as { version?: unknown }).version : undefined
    return normalizeReportableVersion(typeof version === 'string' ? version : null)
  } catch {
    return null
  }
}

let componentVersionsResolved = false

/**
 * Fills runtimeHealth.componentVersions from packaged resources so the first startup verify already
 * carries Provider / Add-on versions (the Provider process itself starts only after authorization).
 * Resources are static for the lifetime of an installation: once both are known no further lookup
 * happens; while one is still unknown the (cheap, once-per-startup-request) lookup is retried.
 * An explicit `ESHOP_WINDOWS_PROVIDER_ENTRY` override (dev only) has no trustworthy package.json
 * next to it, so no Provider version is reported from that source.
 */
export function resolvePackagedComponentVersions(options: { resourcesPath?: string | null; env?: NodeJS.ProcessEnv } = {}): void {
  if (componentVersionsResolved) return
  const current = getHealthSnapshot().componentVersions
  const resourcesPath = options.resourcesPath ?? process.resourcesPath ?? null
  let provider = current.provider
  let addon = current.addon
  try {
    if (!provider) {
      const entry = resolveWindowsProviderEntry({ env: options.env, ...(resourcesPath ? { resourcesPath } : {}) })
      if (entry.source !== 'env-entry') provider = readPackagedProviderVersion(entry.entryPath)
    }
  } catch {
    provider = current.provider
  }
  if (!addon) addon = readPackagedAddonVersion(resourcesPath)
  if (provider && addon) componentVersionsResolved = true
  if (provider !== current.provider || addon !== current.addon) {
    updateHealth({ componentVersions: { provider, addon } }, 'component-versions.resolved')
  }
}

/** Default header source for the activation API client: runtimeHealth snapshot plus a one-time resource lookup. */
export function collectDesktopVersionHeaders(): Record<string, string> {
  try {
    resolvePackagedComponentVersions()
    const health = getHealthSnapshot()
    return buildDesktopVersionHeaders({
      desktopVersion: health.version,
      providerVersion: health.componentVersions.provider,
      addonVersion: health.componentVersions.addon,
    })
  } catch {
    return {}
  }
}
