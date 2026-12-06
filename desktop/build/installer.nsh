; E-Shop Desktop is a current-user installation. Upgrades must never replace
; files while the exact Desktop executable is running, and must never force
; terminate the application. The operator exits through the normal tray path.

; electron-builder expands this custom include before its standard NSIS
; includes. Load LogicLib here because the managed Add-on safe-exit function
; uses the fail-closed ${If}/${ElseIf} predicates during parsing.
!include LogicLib.nsh

; electron-builder 25 writes the embedded uninstaller and then patches its
; icon. Keep both icons byte-compatible so that patching cannot invalidate the
; embedded uninstaller's NSIS CRC.
!define /ifndef MUI_ICON "${NSISDIR}\Contrib\Graphics\Icons\modern-install.ico"
!define /ifndef MUI_UNICON "${MUI_ICON}"
!if "${MUI_ICON}" != "${MUI_UNICON}"
  !error "E-Shop Desktop requires matching installer/uninstaller icons"
!endif

!define ESHOP_DESKTOP_AUTOSTART_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define ESHOP_DESKTOP_AUTOSTART_VALUE "E-Shop Desktop"
!define ESHOP_NETWORK_ADDON_INSTALLER "$INSTDIR\resources\network-print-addon\E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
!define ESHOP_NETWORK_ADDON_ROOT "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
!define ESHOP_NETWORK_ADDON_UNINSTALLER "${ESHOP_NETWORK_ADDON_ROOT}\Uninstall-E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
!define ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY "Software\3b0d00d3-14c9-55d6-bef2-f6474bb2de71"
!define ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\3b0d00d3-14c9-55d6-bef2-f6474bb2de71"
!define ESHOP_NETWORK_ADDON_MARKER_KEY "Software\E-Shop\Desktop\NetworkPrintAddon"
!define ESHOP_NETWORK_ADDON_VERSION "0.1.0-commercial-rc.10"

; The Network Print Add-on is an optional, TEST ONLY component
; (scripts/single-installer-contract.mjs: testOnly true / releaseReady false;
; ES-RELEASE-MANAGEMENT-01 02 §"预留": 可选 Add-on 独立 exe, 不拆 Desktop 主包).
; Its payload is embedded only when the single-installer pipeline stages
; build/network-print-addon. Decide at compile time so that a package without
; the payload (the CI-built P2 rc line) installs Desktop only, never touches an
; existing Add-on, and never marks an Add-on it did not install. Required
; components (application package, Windows Provider) are still verified at
; install time and fail closed.
!if /FileExists "${BUILD_RESOURCES_DIR}/network-print-addon/E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
  !define ESHOP_NETWORK_ADDON_PAYLOAD_PRESENT
!endif

!ifndef BUILD_UNINSTALLER
Var /GLOBAL eshopDesktopInstallerPhase
Var /GLOBAL eshopPriorUninstallHandled

; The custom include is expanded before electron-builder's installUtil.nsh, so
; its GetInQuotes helper is not available to customInit. Keep a private,
; equivalent parser here to validate the registered predecessor path without
; weakening the fail-closed identity check.
Function eshopGetQuotedPath
  Exch $R0
  Push $R1
  Push $R2
  Push $R3

  StrCpy $R2 -1
  IntOp $R2 $R2 + 1
  StrCpy $R3 $R0 1 $R2
  StrCmp $R3 "" 0 +3
  StrCpy $R0 ""
  Goto eshopGetQuotedPathDone
  StrCmp $R3 '"' 0 -5

  IntOp $R2 $R2 + 1
  StrCpy $R0 $R0 "" $R2

  StrCpy $R2 0
  IntOp $R2 $R2 + 1
  StrCpy $R3 $R0 1 $R2
  StrCmp $R3 "" 0 +3
  StrCpy $R0 ""
  Goto eshopGetQuotedPathDone
  StrCmp $R3 '"' 0 -5

  StrCpy $R0 $R0 $R2
  eshopGetQuotedPathDone:

  Pop $R3
  Pop $R2
  Pop $R1
  Exch $R0
FunctionEnd

!macro eshopGetQuotedPath Var Str
  Push "${Str}"
  Call eshopGetQuotedPath
  Pop "${Var}"
!macroend

!macro eshopUninstallPriorVersion
  StrCpy $eshopPriorUninstallHandled "1"

  ; Do not execute the registered predecessor uninstaller. A predecessor built
  ; before this lifecycle fix can have an invalid embedded CRC and still be
  ; registered successfully. Use this Candidate's CRC-verified uninstaller for
  ; the same appId instead, while retaining AppData through --updated.
  ClearErrors
  ReadRegStr $R1 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $R2 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ${If} $R1 != ""
  ${OrIf} $R2 != ""
    !insertmacro eshopGetQuotedPath $R3 "$R2"
    ${If} $R1 == ""
    ${OrIf} $R2 == ""
    ${OrIf} $R3 != "$R1\${UNINSTALL_FILENAME}"
    ${OrIfNot} ${FileExists} "$R1\${APP_EXECUTABLE_FILENAME}"
    ${OrIfNot} ${FileExists} "$R3"
      DetailPrint "The prior E-Shop Desktop installation cannot be verified. Stopping."
      SetErrorLevel 4
      Quit
    ${EndIf}

    InitPluginsDir
    SetOutPath "$PLUGINSDIR"
    File /oname=eshop-current-uninstaller.exe "${UNINSTALLER_OUT_FILE}"
    SetOutPath "$TEMP"
    ExecWait '"$PLUGINSDIR\eshop-current-uninstaller.exe" /S /KEEP_APP_DATA /currentuser --keep-shortcuts --updated _?=$R1' $R0
    ${If} $R0 != 0
      DetailPrint "The verified prior-version uninstall handoff failed with exit code $R0."
      SetErrorLevel 5
      Quit
    ${EndIf}

    ReadRegStr $R4 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $R4 != ""
      DetailPrint "The prior E-Shop Desktop installation remained registered. Stopping."
      SetErrorLevel 5
      Quit
    ${EndIf}
  ${EndIf}
!macroend
!endif

!macro eshopRequestManagedAddonExit id
  !define ESHOP_MANAGED_ADDON_EXIT_ID ${id}
  ; The only permitted process replacement path is the Add-on's existing
  ; Electron safeExit/stopAndWait lifecycle. Unknown or unverifiable installs
  ; remain fail-closed and are never sent a maintenance command.
  ; This macro is expanded inside electron-builder's install Section (via
  ; customCheckAppRunning / customInstall) as well as inside un.onInit. An NSIS
  ; `Return` there would end the whole Section before any file is installed
  ; (0.4.0-rc.1 regression), so the verified-absent path must `Goto` the
  ; macro's own end label instead.
  nsProcess::_FindProcess /NOUNLOAD "E-Shop-Network-Print-Addon.exe"
  Pop $R0
  ${If} $R0 == 603
    Goto eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}
  ${ElseIf} $R0 != 0
    DetailPrint "Unable to verify whether E-Shop Network Print Add-on is running. Stopping."
    SetErrorLevel 27
    Quit
  ${EndIf}
  ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
  ${If} $R1 != "true"
    DetailPrint "A running unmanaged Network Print Add-on cannot be safely replaced. Stopping."
    IfSilent +2 0
      MessageBox MB_OK|MB_ICONSTOP "The Network Print Add-on is running but is not verified as Desktop-managed. Nothing was replaced."
    SetErrorLevel 26
    Quit
  ${EndIf}
  IfFileExists "${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" 0 eshopNetworkAddonExitMissing_${ESHOP_MANAGED_ADDON_EXIT_ID}
  ClearErrors
  ExecWait '"${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" --installer-upgrade' $R2
  ${If} ${Errors}
  ${OrIf} $R2 != 0
    DetailPrint "The managed Network Print Add-on did not accept the safe-exit request. Stopping."
    SetErrorLevel 27
    Quit
  ${EndIf}
  StrCpy $R3 0
  eshopNetworkAddonExitWait_${ESHOP_MANAGED_ADDON_EXIT_ID}:
    nsProcess::_FindProcess /NOUNLOAD "E-Shop-Network-Print-Addon.exe"
    Pop $R0
    ${If} $R0 == 603
      Goto eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}
    ${ElseIf} $R0 != 0
      DetailPrint "Unable to verify Network Print Add-on exit. Stopping."
      SetErrorLevel 27
      Quit
    ${EndIf}
    IntCmp $R3 120 eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitSleep_${ESHOP_MANAGED_ADDON_EXIT_ID}
  eshopNetworkAddonExitSleep_${ESHOP_MANAGED_ADDON_EXIT_ID}:
    Sleep 250
    IntOp $R3 $R3 + 1
    Goto eshopNetworkAddonExitWait_${ESHOP_MANAGED_ADDON_EXIT_ID}
  eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID}:
    DetailPrint "The managed Network Print Add-on did not exit safely before timeout. Stopping."
    IfSilent +2 0
      MessageBox MB_OK|MB_ICONSTOP "The Network Print Add-on could not finish safely. Nothing was replaced."
    SetErrorLevel 27
    Quit
  eshopNetworkAddonExitMissing_${ESHOP_MANAGED_ADDON_EXIT_ID}:
    DetailPrint "The managed Network Print Add-on executable is missing. Stopping."
    SetErrorLevel 31
    Quit
  eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}:
  !undef ESHOP_MANAGED_ADDON_EXIT_ID
!macroend

!macro eshopCheckNetworkAddonProcess
  ; Run before any Desktop predecessor handoff or Desktop file removal. A
  ; verified managed resident is asked to drain and exit; every other process
  ; state fails closed before files or registrations can be replaced.
  !insertmacro eshopRequestManagedAddonExit ${__LINE__}
!macroend

!macro eshopCheckNetworkAddonInstallState
  !insertmacro eshopCheckNetworkAddonProcess
  ; Mirror the Add-on installer's fail-closed identity checks before the
  ; Desktop predecessor can be removed. An unrelated machine-wide install or
  ; malformed current-user install must never be silently replaced.
  ReadRegStr $R4 HKLM "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $R4 != ""
    DetailPrint "A machine-wide Network Print Add-on installation is incompatible. Stopping."
    SetErrorLevel 28
    Quit
  ${EndIf}
  ReadRegStr $R4 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $R5 HKCU "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" UninstallString
  ReadRegStr $R6 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
  ${If} $R4 != ""
  ${OrIf} $R5 != ""
    ${If} $R6 != "true"
      ; A separately installed Add-on is never silently adopted by Desktop.
      ; The merchant must remove that legacy surface before retrying the
      ; single-installer package; this preserves explicit lifecycle ownership.
      DetailPrint "An independently installed Network Print Add-on cannot be adopted. Stopping."
      SetErrorLevel 32
      Quit
    ${EndIf}
    ${If} $R4 != "${ESHOP_NETWORK_ADDON_ROOT}"
    ${OrIf} $R5 == ""
      DetailPrint "The existing Network Print Add-on installation cannot be verified. Stopping."
      SetErrorLevel 29
      Quit
    ${EndIf}
    ReadRegStr $R6 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" KeepShortcuts
    ${If} $R6 != "true"
      DetailPrint "Existing Network Print Add-on shortcut ownership cannot be preserved. Stopping."
      SetErrorLevel 30
      Quit
    ${EndIf}
    IfFileExists "${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" 0 eshopNetworkAddonProgramMissing
  ${ElseIf} $R6 == "true"
    DetailPrint "The Desktop Add-on ownership marker has no matching installation. Stopping."
    SetErrorLevel 33
    Quit
  ${EndIf}
  Goto eshopNetworkAddonStateChecked
  eshopNetworkAddonProgramMissing:
    DetailPrint "The existing Network Print Add-on program is missing. Stopping."
    SetErrorLevel 31
    Quit
  eshopNetworkAddonStateChecked:
!macroend

!macro eshopPrepareManagedAddonUninstall
  ReadRegStr $R0 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
  ${If} $R0 == "true"
    ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Version
    ${If} $R1 != "${ESHOP_NETWORK_ADDON_VERSION}"
      DetailPrint "The managed Network Print Add-on version is not compatible. Stopping."
      SetErrorLevel 25
      Quit
    ${EndIf}
    !insertmacro eshopCheckNetworkAddonProcess
    IfFileExists "${ESHOP_NETWORK_ADDON_UNINSTALLER}" 0 eshopNetworkAddonUninstallerMissingPreflight
    ClearErrors
    ExecWait '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /S' $R2
    ${If} ${Errors}
    ${OrIf} $R2 != 0
      DetailPrint "The managed Network Print Add-on uninstall failed with exit code $R2. Stopping."
      SetErrorLevel 22
      Quit
    ${EndIf}
    DeleteRegKey HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}"
    Goto eshopNetworkAddonUninstallPrepared
    eshopNetworkAddonUninstallerMissingPreflight:
      DetailPrint "The managed Network Print Add-on uninstaller is missing. Stopping."
      SetErrorLevel 23
      Quit
  ${EndIf}
  eshopNetworkAddonUninstallPrepared:
!macroend

!macro eshopVerifyManagedAddonLifecycle
  ; ExecWait success only proves that the bundled helper process returned 0.
  ; The managed marker is written only after the existing Add-on installer
  ; contract is observable on disk and in the current-user registrations.
  ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $R2 HKCU "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" UninstallString
  ReadRegStr $R3 HKCU "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" DisplayVersion
  ReadRegStr $R4 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" KeepShortcuts
  ReadRegStr $R5 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" ShortcutName
  ${If} $R1 != "${ESHOP_NETWORK_ADDON_ROOT}"
  ${OrIf} $R2 != '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /currentuser'
  ${OrIf} $R3 != "${ESHOP_NETWORK_ADDON_VERSION}"
  ${OrIf} $R4 != "true"
    DetailPrint "The managed Network Print Add-on registration is incomplete. Stopping."
    SetErrorLevel 34
    Quit
  ${EndIf}
  StrCmp $R5 "E-Shop Network Print Add-on" eshopNetworkAddonLifecycleShortcutNameOk
  StrCmp $R5 "E-Shop Network Print Add-on (TEST ONLY)" eshopNetworkAddonLifecycleShortcutNameOk 0
    DetailPrint "The managed Network Print Add-on registration is not an official product entry. Stopping."
    SetErrorLevel 34
    Quit
  eshopNetworkAddonLifecycleShortcutNameOk:
  IfFileExists "${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" 0 eshopNetworkAddonLifecycleMissing
  IfFileExists "${ESHOP_NETWORK_ADDON_UNINSTALLER}" 0 eshopNetworkAddonLifecycleMissing
  IfFileExists "$DESKTOP\店小二收银.lnk" 0 eshopNetworkAddonLifecycleMissing
  IfFileExists "$SMPROGRAMS\店小二\管理与维护\Network 打印设置.lnk" 0 eshopNetworkAddonLifecycleMissing
  IfFileExists "$SMPROGRAMS\店小二\Desktop 门店绑定.lnk" 0 eshopNetworkAddonLifecycleMissing
  IfFileExists "$SMPROGRAMS\店小二\卸载 Network Print.lnk" 0 eshopNetworkAddonLifecycleMissing
  Goto eshopNetworkAddonLifecycleVerified
  eshopNetworkAddonLifecycleMissing:
    DetailPrint "The managed Network Print Add-on lifecycle artifacts are incomplete. Stopping."
    SetErrorLevel 34
    Quit
  eshopNetworkAddonLifecycleVerified:
!macroend

!macro customCheckAppRunning
  ; This macro replaces electron-builder's tasklist/find + taskkill fallback.
  ; nsProcess result 0 means running and 603 means verified absence. Any other
  ; result fails closed rather than risking an in-use upgrade.
  nsProcess::_FindProcess /NOUNLOAD "${APP_EXECUTABLE_FILENAME}"
  Pop $R0
  ${If} $R0 == 0
    DetailPrint "Exit E-Shop Desktop safely before continuing."
    IfSilent +2 0
      MessageBox MB_OK|MB_ICONSTOP "Exit E-Shop Desktop from its tray menu, then retry the installer."
    SetErrorLevel 2
    Quit
  ${ElseIf} $R0 != 603
    DetailPrint "Unable to verify whether E-Shop Desktop is running. Stopping."
    SetErrorLevel 3
    Quit
  ${EndIf}

  !ifndef BUILD_UNINSTALLER
    ; Run the Add-on preflight after the assisted installer has entered its
    ; visible install flow, but before any prior Desktop handoff or removal.
    ; Keeping this out of customInit prevents an unexpected process/plugin
    ; result from terminating the bootstrap before a window is available.
    ${If} $eshopDesktopInstallerPhase == "install"
      !ifdef ESHOP_NETWORK_ADDON_PAYLOAD_PRESENT
        !insertmacro eshopCheckNetworkAddonInstallState
      !else
        DetailPrint "Desktop-only package: no Network Print Add-on payload is bundled; an existing Add-on is left untouched."
      !endif
    ${EndIf}
    ${If} $eshopDesktopInstallerPhase == "install"
    ${AndIf} $eshopPriorUninstallHandled != "1"
      !insertmacro eshopUninstallPriorVersion
    ${EndIf}
  !endif
!macroend

!macro customInit
  SetShellVarContext current
  StrCpy $eshopDesktopInstallerPhase "init"
  !insertmacro customCheckAppRunning
  StrCpy $eshopDesktopInstallerPhase "install"
!macroend

!macro customUnInit
  SetShellVarContext current
  !insertmacro customCheckAppRunning
  ; Desktop predecessor handoff must not uninstall the Add-on during upgrade;
  ; the new Desktop installer upgrades it in place and preserves its state.
  ${IfNot} ${isUpdated}
    !insertmacro eshopPrepareManagedAddonUninstall
  ${EndIf}
  ; The prior-version uninstaller is copied to the installer's temporary
  ; plugin directory. Release $INSTDIR as the working directory before the
  ; ordinary electron-builder uninstall/removal path runs.
  SetOutPath "$TEMP"
!macroend

!macro customInstall
  ; Required components are verified on disk regardless of package type: the
  ; application package and the Windows Provider resource. A package missing
  ; either is never accepted as a Desktop install.
  ${IfNot} ${FileExists} "$INSTDIR\resources\app.asar"
  ${OrIfNot} ${FileExists} "$INSTDIR\resources\eshop-windows-provider\dist\index.js"
    DetailPrint "A required Desktop component (application package or Windows Provider) is missing. Stopping."
    SetErrorLevel 36
    Quit
  ${EndIf}
  !ifdef ESHOP_NETWORK_ADDON_PAYLOAD_PRESENT
  ; The merchant-facing package owns the Add-on install. The Add-on remains a
  ; separate runtime process and retains its own state/lifecycle implementation.
  ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed"
  ReadRegStr $R2 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Version"
  ${If} $R1 == "true"
  ${AndIf} $R2 != "${ESHOP_NETWORK_ADDON_VERSION}"
    DetailPrint "The installed Network Print Add-on version is not compatible. Stopping."
    SetErrorLevel 24
    Quit
  ${EndIf}
  IfFileExists "${ESHOP_NETWORK_ADDON_INSTALLER}" 0 eshopNetworkAddonInstallerMissing
  ClearErrors
  ExecWait '"${ESHOP_NETWORK_ADDON_INSTALLER}" /S' $R0
  ${If} ${Errors}
  ${OrIf} $R0 != 0
    DetailPrint "The bundled Network Print Add-on installer failed with exit code $R0. Stopping."
    SetErrorLevel 20
    Quit
  ${EndIf}
  ; Re-run the Add-on's authoritative shortcut lifecycle even when the
  ; version is unchanged. Its helper performs native ShellLink semantic
  ; validation/repair and returns non-zero when the four managed entries are
  ; not safely established. File existence alone is not an ownership proof.
  ClearErrors
  ExecWait '"${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts' $R6
  ${If} ${Errors}
  ${OrIf} $R6 != 0
    DetailPrint "The managed Network Print Add-on shortcut contract could not be verified or repaired. Stopping."
    SetErrorLevel 35
    Quit
  ${EndIf}
  ; /S must leave no resident process behind. Re-check the same managed
  ; lifecycle boundary before accepting registration and runtime artifacts.
  !insertmacro eshopCheckNetworkAddonProcess
  !insertmacro eshopVerifyManagedAddonLifecycle
  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed" "true"
  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Version" "${ESHOP_NETWORK_ADDON_VERSION}"
  Goto eshopNetworkAddonInstallDone
  eshopNetworkAddonInstallerMissing:
    DetailPrint "The bundled Network Print Add-on payload is missing. Stopping."
    SetErrorLevel 21
    Quit
  eshopNetworkAddonInstallDone:
  !else
  ; Desktop-only package: the optional Add-on is not bundled. Install nothing
  ; for it, do not read or write its marker, and leave any existing Add-on,
  ; its registrations, shortcuts and print settings exactly as they are.
  DetailPrint "Desktop-only package: the optional Network Print Add-on is not bundled and is not marked as installed."
  !endif
  ; One HKCU Run value for both package types (ES-DESKTOP-AUTOSTART-01); for a
  ; bundled-Add-on package this still runs only after the managed marker is set.
  WriteRegStr HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
!macroend

!macro customUnInstall
  ; Managed Add-on removal has already completed in customUnInit, before
  ; Desktop files and registration are removed. Independent Add-ons are
  ; intentionally preserved because this marker is absent.
  ${IfNot} ${isUpdated}
    DeleteRegKey HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}"
  ${EndIf}
  DeleteRegValue HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"
!macroend
