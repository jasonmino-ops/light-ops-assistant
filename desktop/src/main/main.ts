/**
 * E-Shop Desktop — 主进程入口（Milestone A: Desktop Shell）
 *
 * 生命周期：单实例锁 → app ready → 日志/配置/健康初始化 → IPC 注册
 * → 员工窗口（主屏）→ 顾客窗口（副屏，存在时）→ Tray → 屏幕监听。
 *
 * 架构基线：Cloud is Business / Desktop is Runtime。
 * 本进程不包含任何业务逻辑，仅加载现有云端页面并提供本地 Runtime 能力。
 */

import { app, BrowserWindow } from 'electron'
import { randomUUID } from 'node:crypto'
import { initLogger, logger, getLogPaths } from './logger'
import { getConfig, loadConfig } from './config'
import { registerIpcHandlers, setV3PrintingRuntimeProvider } from './ipcRouter'
import { windowManager } from './windowManager'
import { createTray, destroyTray } from './tray'
import { updateHealth, recordHealthError, getHealthSnapshot } from './runtimeHealth'
import { createDefaultHardwareManager } from './hardware/hardwareManager'
import { WindowsProviderSupervisor } from './provider/providerSupervisor'
import { ActivationApiClient } from './activation/activationApiClient'
import { CredentialStore } from './activation/credentialStore'
import {
  ActivationRuntime,
  AuthorizedRuntimeStartupStageRunner,
  createAuthorizedRuntimeStartupDiagnostics,
} from './activation/activationRuntime'
import { ActivationWindowController } from './activation/activationWindowController'
import { registerActivationIpcHandlers } from './activation/activationIpc'
import type { ActivationPublicState, AuthorizedDesktopContext } from './activation/activationTypes'
import { V3ControlPlaneClient } from './printing/controlPlaneClient'
import { V3ControlPlaneRuntime } from './printing/controlPlaneRuntime'
import { V3PrintingRuntime } from './printing/v3PrintingRuntime'
import { V3PrintJobClient } from './printing/v3PrintJobClient'
import { RetailCashDesktop } from './local-engine/retailCashDesktop'
import { applyAuthorizedEndpointProvisioning } from './printing/localEndpointProvisioning'

// ── 单实例（A4）────────────────────────────────────────────────────────────
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  // 已有实例运行：本实例直接退出；日志由已有实例的 second-instance 事件记录
  app.quit()
} else {
  const startupId = randomUUID()
  let focusPending = false
  let selectingWindow = true
  function focusForCurrentState() {
    const state = activationRuntime?.getPublicState()
    if (quitting || state?.kind === 'QUITTING') return
    if (selectingWindow || !state || state.isBusy) {
      focusPending = true
      return
    }
    focusPending = false
    if (state.kind === 'AUTHORIZED_RUNNING') windowManager.focusEmployeeWindow()
    else if (!retailCashDesktop?.focusOfflineWindow()) {
      logger.info('activation.window-focus', { startupId, reason: 'second-instance', kind: state.kind })
      activationWindowController?.focus()
    }
  }
  app.on('second-instance', () => {
    logger.warn('single-instance.conflict', { startupId, pid: process.pid, state: activationRuntime?.getPublicState().kind ?? 'BOOTING' })
    focusForCurrentState()
  })

  let quitting = false
  let providerSupervisor: WindowsProviderSupervisor | null = null
  let activationRuntime: ActivationRuntime | null = null
  let activationWindowController: ActivationWindowController | null = null
  let authorizedRuntimeStarted = false
  let authorizedRuntimeStartPromise: Promise<void> | null = null
  let hardwareRuntime: ReturnType<typeof createDefaultHardwareManager> | null = null
  let ipcRegistrationAttempted = false
  let ipcRegistered = false
  let providerStartAttempted = false
  let v3RuntimeStarted = false
  let credentialStore: CredentialStore | null = null
  let retailCashDesktop: RetailCashDesktop | null = null
  let retailCashTimer: ReturnType<typeof setInterval> | undefined
  let v3ControlPlaneRuntime: V3ControlPlaneRuntime | null = null
  let v3PrintingRuntime: V3PrintingRuntime | null = null
  const authorizedRuntimeStages = new AuthorizedRuntimeStartupStageRunner(
    createAuthorizedRuntimeStartupDiagnostics(),
  )

  async function quitApp() {
    if (quitting) return
    quitting = true
    if (retailCashTimer) clearInterval(retailCashTimer)
    activationRuntime?.markQuitting()
    windowManager.setQuitting()
    try { await providerSupervisor?.stop() } catch (error) {
      recordHealthError('provider', `provider stop failed: ${String(error)}`)
    }
    try { await v3PrintingRuntime?.close() } catch (error) {
      recordHealthError('v3-printing', `printing runtime close failed: ${String(error)}`)
    }
    try { await v3ControlPlaneRuntime?.stop() } catch (error) {
      recordHealthError('v3-control-plane', `control-plane stop failed: ${String(error)}`)
    }
    destroyTray()
    activationWindowController?.destroy()
    logger.info('app.quit', { uptimeSeconds: getHealthSnapshot().uptimeSeconds })
    for (const win of BrowserWindow.getAllWindows()) {
      try { win.destroy() } catch { /* 已销毁 */ }
    }
    app.quit()
  }

  // ── 全局异常（A8）──────────────────────────────────────────────────────────
  process.on('uncaughtException', (error) => {
    recordHealthError('process', `uncaughtException: ${error.stack ?? error.message}`)
  })
  process.on('unhandledRejection', (reason) => {
    recordHealthError('process', `unhandledRejection: ${String(reason)}`)
  })

  async function startAuthorizedDesktopRuntime(context: AuthorizedDesktopContext): Promise<void> {
    if (authorizedRuntimeStarted) return
    if (authorizedRuntimeStartPromise) return authorizedRuntimeStartPromise
    authorizedRuntimeStartPromise = (async () => {
      const correlationId = randomUUID()
      windowManager.setAuthorizedLaunchContext({ storeCode: context.device.storeCode })
      windowManager.setFormalRuntimeGuard(() => activationRuntime?.isAuthorized() === true)

      // Hardware Runtime 基础框架（A9）：仅注册占位设备
      await authorizedRuntimeStages.run('hardware', correlationId, async () => {
        if (!hardwareRuntime) hardwareRuntime = createDefaultHardwareManager()
        updateHealth({ hardwareRuntime: 'ok' }, 'hardware.registered')
        logger.info('hardware.status', hardwareRuntime.getStatusSummary())
      })

      await authorizedRuntimeStages.run('ipc', correlationId, async () => {
        if (ipcRegistered) return
        if (ipcRegistrationAttempted) {
          throw new Error('IPC startup previously failed; restart required')
        }
        ipcRegistrationAttempted = true
        setV3PrintingRuntimeProvider(() => v3PrintingRuntime)
        registerIpcHandlers(windowManager)
        ipcRegistered = true
      })

      await authorizedRuntimeStages.run('employee-window', correlationId, async () => {
        if (!windowManager.getEmployeeWindow() || windowManager.getEmployeeWindow()?.isDestroyed()) {
          windowManager.createEmployeeWindow()
        }
      })

      await authorizedRuntimeStages.run('customer-window', correlationId, async () => {
        if (!windowManager.getCustomerWindow() || windowManager.getCustomerWindow()?.isDestroyed()) {
          windowManager.ensureCustomerWindow('startup')
        }
      })

      await authorizedRuntimeStages.run('display-watch', correlationId, async () => {
        windowManager.watchDisplays()
      })

      if (!providerStartAttempted) {
        providerStartAttempted = true
        providerSupervisor = new WindowsProviderSupervisor()
        providerSupervisor.start().catch((error) => {
          recordHealthError('provider', `provider start failed: ${String(error)}`)
        })
      }

      await authorizedRuntimeStages.run('v3-runtime', correlationId, async () => {
        if (v3RuntimeStarted) return
        const credential = await credentialStore?.readCredential()
        if (!credential?.ok) {
          recordHealthError('v3-control-plane', 'authorized runtime has no readable credential')
          v3RuntimeStarted = true
          return
        }
        try {
          v3ControlPlaneRuntime = new V3ControlPlaneRuntime(
            new V3ControlPlaneClient(getConfig().baseUrl, credential.credential.deviceToken),
            context.device.deviceId,
          )
          await v3ControlPlaneRuntime.start()
          v3PrintingRuntime = await V3PrintingRuntime.open({
            userDataPath: app.getPath('userData'),
            controlPlane: v3ControlPlaneRuntime,
            storeId: context.device.storeId,
            deviceId: context.device.deviceId,
            storeCode: context.device.storeCode,
            cloud: new V3PrintJobClient(getConfig().baseUrl, credential.credential.deviceToken),
          })
          await applyAuthorizedEndpointProvisioning(v3PrintingRuntime, {
            storeId: context.device.storeId,
            deviceId: context.device.deviceId,
          })
          await v3PrintingRuntime.start()
          v3RuntimeStarted = true
          logger.info('v3-control-plane.reconciled', { status: v3ControlPlaneRuntime.current().status })
        } catch (error) {
          try { await v3PrintingRuntime?.close() } catch (closeError) {
            recordHealthError('v3-printing', `partial startup cleanup failed: ${String(closeError)}`)
          }
          try { await v3ControlPlaneRuntime?.stop() } catch (stopError) {
            recordHealthError('v3-control-plane', `partial startup cleanup failed: ${String(stopError)}`)
          }
          v3PrintingRuntime = null
          v3ControlPlaneRuntime = null
          throw error
        }
      })

      await authorizedRuntimeStages.run('tray', correlationId, async () => {
        createTray(windowManager, () => { void quitApp() })
      })
      authorizedRuntimeStarted = true
      const cashierWindow = windowManager.getEmployeeWindow()
      if (retailCashDesktop && cashierWindow) {
        const tryCashProvision = () => {
          if (cashierWindow.isDestroyed() || !cashierWindow.webContents.getURL()) return
          const current = new URL(cashierWindow.webContents.getURL())
          if ((current.pathname === '/desktop/pos' || current.pathname === '/cashier') &&
              current.origin === new URL(getConfig().baseUrl).origin) {
            void (async () => {
              const input = await cashierWindow.webContents.executeJavaScript(
                `(() => ({ origin: location.origin, pathname: location.pathname,
                  rate: localStorage.getItem('cashier:usdKhrRate'),
                  shiftStart: localStorage.getItem(${JSON.stringify('cashier:shiftStart:' + context.device.storeCode)}) }))()`,
              )
              if (input?.origin !== current.origin || input.pathname !== current.pathname) return
              if (typeof input.shiftStart !== 'string') {
                await retailCashDesktop?.provisionAndSync(context.device)
                return
              }
              const candidateRate = Number(input.rate)
              const rate = Number.isFinite(candidateRate) && candidateRate >= 1000 && candidateRate <= 10_000
                ? Math.round(candidateRate) : 4100
              const endpoint = await v3PrintingRuntime?.onlineRetailFrontEndpoint()
              await retailCashDesktop?.provisionAndSync(context.device, { rate, shiftStart: input.shiftStart }, endpoint)
            })().catch(() => {
              recordHealthError('retail-cash', 'isolated retail enrollment or sync was unavailable')
            })
          }
        }
        cashierWindow.webContents.on('did-finish-load', tryCashProvision)
        tryCashProvision()
        retailCashTimer = setInterval(tryCashProvision, 60_000)
        cashierWindow.once('closed', () => { if (retailCashTimer) clearInterval(retailCashTimer) })
      }
    })().catch((error) => {
      authorizedRuntimeStartPromise = null
      throw error
    })
    return authorizedRuntimeStartPromise
  }

  async function initializeApplication(): Promise<void> {
    initLogger(app.getPath('userData'))
    logger.info('app.start', {
      version: app.getVersion(),
      electron: process.versions.electron,
      platform: process.platform,
      osVersion: process.getSystemVersion?.() ?? 'unknown',
      logFile: getLogPaths().logFile,
    })
    updateHealth({ app: 'ok', version: app.getVersion() }, 'app.ready')

    const config = loadConfig(app.getPath('userData'))
    windowManager.setFormalRuntimeGuard(() => activationRuntime?.isAuthorized() === true)

    activationWindowController = new ActivationWindowController({
      isAuthorized: () => activationRuntime?.isAuthorized() === true,
      onClosedBeforeAuthorization: () => { void quitApp() },
    })

    credentialStore = new CredentialStore(app.getPath('userData'))
    try { retailCashDesktop = RetailCashDesktop.fromPackagedPolicy(config.baseUrl, credentialStore) }
    catch { recordHealthError('retail-cash', 'isolated package policy was invalid') }
    activationRuntime = new ActivationRuntime({
      startupId,
      credentialStore,
      protectOfflineGrant: Boolean(retailCashDesktop),
      restartForStorage: () => {
        const marker = '--eshop-storage-restarted'
        if (quitting || process.argv.includes(marker)) return
        app.relaunch({ args: [...process.argv.slice(1), marker] })
        void quitApp()
      },
      apiClient: new ActivationApiClient({ baseUrl: config.baseUrl }),
      initialStoreCodeHint: config.storeCode || undefined,
      startAuthorizedRuntime: startAuthorizedDesktopRuntime,
    })

    const runtime = activationRuntime
    const activationWindow = activationWindowController
    let selection: Promise<ActivationPublicState> | null = null
    function selectWindow(initial = false): Promise<ActivationPublicState> {
      if (selection) return selection
      selectingWindow = true
      selection = (async () => {
        const state = await (initial ? runtime.initialize() : runtime.retryVerification())
        if (quitting || runtime.isAuthorized()) return state
        if (state.kind === 'NETWORK_ERROR' && retailCashDesktop) {
          try {
            const opened = await retailCashDesktop.openOffline(() => { void quitApp() }, () => {
              void selectWindow().catch(() => recordHealthError('retail-cash', 'online verification could not finish'))
            })
            if (opened) {
              activationWindow.closeForCashier()
              return state
            }
          } catch { recordHealthError('retail-cash', 'isolated offline checkout could not prove readiness') }
        }
        if (!quitting) activationWindow.show()
        return state
      })().finally(() => {
        selection = null
        selectingWindow = false
        if (focusPending) focusForCurrentState()
      })
      return selection
    }

    registerActivationIpcHandlers({
      runtime: activationRuntime,
      windowController: activationWindowController,
      retryVerification: () => selectWindow(),
      onQuit: () => { void quitApp() },
    })

    activationRuntime.onStateChanged((state) => {
      logger.info('activation.state', { startupId, pid: process.pid, kind: state.kind })
      activationWindowController?.sendState(state)
      if (state.kind === 'AUTHORIZED_RUNNING') activationWindowController?.closeForCashier()
      if (focusPending && !state.isBusy) focusForCurrentState()
    })

    await selectWindow(true)
  }

  app.whenReady().then(() => initializeApplication()).catch((error) => {
    recordHealthError('app', `whenReady failed: ${String(error)}`)
  })

  // 所有窗口关闭时不退出（Tray 常驻，误关闭保护）
  app.on('window-all-closed', () => {
    logger.info('app.all-windows-closed', { note: 'runtime stays in tray' })
  })

  app.on('render-process-gone', (_event, webContents, details) => {
    recordHealthError('renderer', `render-process-gone id=${webContents.id} reason=${details.reason}`)
  })

  app.on('child-process-gone', (_event, details) => {
    if (details.type !== 'GPU') {
      recordHealthError('child-process', `${details.type} gone: ${details.reason}`)
    }
  })

  app.on('before-quit', () => {
    quitting = true
    activationRuntime?.markQuitting()
    windowManager.setQuitting()
  })
}
