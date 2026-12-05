/**
 * E-Shop Desktop — Runtime Health 基础版
 *
 * 内存态健康模型；变更即写日志。Milestone A 通过日志与 Tray「查看运行状态」
 * 查看，不做完整运营 UI。
 */

import { logger } from './logger'

export type ComponentStatus = 'unknown' | 'starting' | 'ok' | 'degraded' | 'error' | 'closed'

/** ES-RELEASE-MANAGEMENT-01 P2 ⑦⑧: updater state mirrored for the tray health dialog (plain facts, no tokens). */
export type UpdaterHealth = {
  state: string
  channel: string
  targetVersion: string | null
  downloadedFile: string | null
  belowMinimum: boolean
  lastCheckedAt: string | null
  lastError: string | null
}

export type RuntimeHealthSnapshot = {
  app: ComponentStatus
  employeeWindow: ComponentStatus
  customerWindow: ComponentStatus
  ipc: ComponentStatus
  displays: { count: number; primaryId: number | null; externalIds: number[] }
  network: ComponentStatus
  cloudReachability: ComponentStatus
  hardwareRuntime: ComponentStatus
  providerRuntime: {
    state: ComponentStatus
    pid: number | null
    providerId?: string
    providerInstanceId?: string
    pipeNameHash?: string
    lastError: string | null
    restartAttempts?: number
  }
  version: string
  /** ES-RELEASE-MANAGEMENT-01 P2 ⑤: packaged component versions read from local resources; null = not found yet. */
  componentVersions: { provider: string | null; addon: string | null }
  updater: UpdaterHealth | null
  uptimeSeconds: number
  lastError: { at: string; scope: string; message: string } | null
  lastCartSequence: number | null
  customerRecovery: { attempts: number; exhausted: boolean }
  updatedAt: string
}

const startedAtMs = Date.now()

const state: RuntimeHealthSnapshot = {
  app: 'starting',
  employeeWindow: 'unknown',
  customerWindow: 'unknown',
  ipc: 'unknown',
  displays: { count: 0, primaryId: null, externalIds: [] },
  network: 'unknown',
  cloudReachability: 'unknown',
  hardwareRuntime: 'unknown',
  providerRuntime: { state: 'unknown', pid: null, lastError: null },
  version: '0.0.0',
  componentVersions: { provider: null, addon: null },
  updater: null,
  uptimeSeconds: 0,
  lastError: null,
  lastCartSequence: null,
  customerRecovery: { attempts: 0, exhausted: false },
  updatedAt: new Date().toISOString(),
}

export function updateHealth(patch: Partial<RuntimeHealthSnapshot>, logEvent = 'health.updated') {
  Object.assign(state, patch)
  state.updatedAt = new Date().toISOString()
  logger.info(logEvent, patch)
}

export function recordHealthError(scope: string, message: string) {
  state.lastError = { at: new Date().toISOString(), scope, message: message.slice(0, 500) }
  state.updatedAt = new Date().toISOString()
  logger.error('health.error', { scope, message: message.slice(0, 500) })
}

export function getHealthSnapshot(): RuntimeHealthSnapshot {
  return {
    ...state,
    displays: { ...state.displays, externalIds: [...state.displays.externalIds] },
    providerRuntime: { ...state.providerRuntime },
    componentVersions: { ...state.componentVersions },
    updater: state.updater ? { ...state.updater } : null,
    uptimeSeconds: Math.round((Date.now() - startedAtMs) / 1000),
  }
}
