/**
 * E-Shop Desktop — process-level wiring for the P2 updater (Electron-dependent half).
 *
 * Kept apart from `desktopUpdater.ts` so the decision logic stays unit-testable without Electron.
 * The single instance is created on first use from `app` facts and the loaded Desktop config and lives
 * for the process lifetime. Startup trigger: the tray stage of the authorized runtime calls
 * `scheduleStartupUpdateCheck` exactly once; no timer repeats.
 */

import { app } from 'electron'
import { join } from 'node:path'
import { getConfig } from '../config'
import { logger } from '../logger'
import { DesktopUpdater, UPDATE_STATE_FILE_NAME } from './desktopUpdater'

/** Delay before the once-per-launch check so cashier windows and Provider start first. */
export const STARTUP_UPDATE_CHECK_DELAY_MS = 20_000

let instance: DesktopUpdater | null = null
let startupScheduled = false

export function getDesktopUpdater(): DesktopUpdater {
  if (instance) return instance
  instance = new DesktopUpdater({
    currentVersion: app.getVersion(),
    cloudBaseUrl: getConfig().baseUrl,
    isPackaged: app.isPackaged,
    stateFilePath: join(app.getPath('userData'), UPDATE_STATE_FILE_NAME),
  })
  return instance
}

export function scheduleStartupUpdateCheck(delayMs = STARTUP_UPDATE_CHECK_DELAY_MS): void {
  if (startupScheduled) return
  startupScheduled = true
  const updater = getDesktopUpdater()
  const timer = setTimeout(() => {
    updater.check('startup').catch((error) => {
      logger.warn('updater.startup-check-failed', { message: String(error).slice(0, 300) })
    })
  }, delayMs)
  timer.unref?.()
}
