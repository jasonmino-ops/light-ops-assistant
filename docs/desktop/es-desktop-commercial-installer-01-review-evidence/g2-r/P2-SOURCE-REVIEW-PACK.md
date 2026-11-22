# Claude Independent P2 SOURCE Review — ES-DESKTOP-COMMERCIAL-INSTALLER-01 G2-R

This is a standalone review package. Read this entire file; all changed P2 source, exact diff, necessary locked-builder/dependency context and all64 regression cases are below. No original implementer conversation or previous reviewer verdicts are supplied.

## Goal / authority / non-scope

Founder authorizes independent SOURCE review only of Product `03491093338d69d13dec694f51f9839e7f60ac30`, G2 engineering delta relative to `cc0ef52a42aa193284260c072c8d470a27ba4c73`. Original P1–P3 Product `37eb28fdbc9fcd483aa7aea1b8c9fbd9cf47cf99`; current evidence HEAD `87812fc4da5ede532e2d21735c9413a516edb775`. Branch `codex/es-desktop-commercial-installer-01`, worktree `/Users/jason/.codex/worktrees/99a3/light-ops-assistant`. Fresh live trusted main readback `ce7df582dbbd3b8ac9d776b95c06011f8153dcec`. The product is local, not in a Release and not commercially accepted.

Review role: fresh context, read-only, did not implement or edit this candidate. No tools/commands/edits, no Windows/merchant connection, no installation, print, build, deploy, database access or remote write. P1/P3, V3 Ledger/Outbox/Owner/Lease/Fence/UNKNOWN/USB probing, cashier/customer screen, Production/Diamond/V727 must remain unchanged. If FAIL, propose only a minimal P2 correction, do not implement it. Missing native validation must remain UNKNOWN/NOT RUN. Test-quality PASS is NOT SOURCE PASS.

Governance pointers: AGENTS§§3/9/11; WorkflowV1§5.1–5.3 reviewer independence/declaration, WorkflowV2§6 candidate-bound frozen successor signature, ES-ENG-001 Claude Review/Acceptance; historical MilestoneA and P1A freezes govern NSIS. No Source PASS can itself approve frozen successor, build admission, FIELD or Release. FINAL/Freeze assets and all admission/signature guards are unchanged. Current successor is DRAFT/INACTIVE.

## Required final output

Give exactly ONE final `source_verdict`: PASS / FAIL / UNKNOWN for this bounded SOURCE review, with declaration of actual materials and independence. Do not list speculative blockers and retract them while leaving multiple conflicting verdicts. PASS is permitted only if no substantiated in-scope source blocker is found; it is never implied by64tests. FAIL must cite exact file/line, concrete source/flow evidence, risk and smallest correction. UNKNOWN must identify a precise missing fact/context. Separately list blocking/nonblocking findings, boundary violations, missing runtime evidence, architecture/L3 risks, acceptance recommendation. Do not demand a runtime result before distinguishing static code findings from subsequent Windows gates; never fabricate runtime success.

Scope questions (not presupposed answers):
- Does process/shell TokenUser SID and active console-session comparison actually prevent cross-account UAC/HKCU misattribution? Are allocation, handles, failures and unavailable identity fail-closed?
- Does rejecting inner elevation preserve the intended bounded same-account current-user/pre-elevated all-users paths, including the builder's actual hook ordering and uninstall/updated flags? Can an unsupported path mutate another user's state?
- Is HKLM/HKCU configuration/handoff preserved without importing identities, deleting AppData, or forced termination?
- Are all fallible Add-on effects before Desktop predecessor removal? Can an unsuccessful/partial child installer be retried safely, without falsely trusting a pending marker or running a foreign command? Compare the actual CHILD installer in this package, not only test mocks.
- Are exact-outer-SHA/path/mode/version recovery and marker lifecycle correct for successful/repeated/cancelled/failed installs? Identify remaining rollback gaps by source and do not equate retaining Desktop with atomic whole-product rollback.
- Are NSIS macro labels, register/stack/flags, compile branches, external program calls and stable scopes sound?

## Evidence applicability

Codex-generated evidence, not independently run by you: final clean Product fullDesktop497 =494PASS /2FAIL /1SKIP; targeted64/64PASS; typecheck/compilePASS; actual NSIS hook compile/link fixture install+uninstall PASS, fake child payload, never executed. One unused-fixture-variable warning. No real Windows/SID/DPAPI/install/upgrade/rollback/FIELD/signing validation.

The2 full-suite failures are existing Foundation policy admission failures (`keeps desktop/package.json as the unique Desktop version source`; `accepts only the exact authorized frozen-boundary successor bytes`). Both reach the same `frozen boundary changed: main startup gate, Prisma, Payment, Scanner, cashier/customer/mobile business`. They reproduce on clean trusted main and originalProduct; the exact historic parent-graph authorizations do not apply to later main. They stay BLOCKED, not waived; no guard was edited. Root runner is also BLOCKED before execution because1 existing DB-dependent test is absent from both manifests. G2 proposed INTEGRATION classification only; no database test executed. These are distinct from the bounded P2 source verdict and still block admission.

No generic post-handoff disk/OS/power-failure atomic rollback is claimed. Legitimate predecessor package availability and actual supported recovery remain Windows/build gates. A pre-handoff dependency failure must be assessed against both parent and child code below.


## Complete Product file: desktop/build/installer.nsh
Raw SHA-256 `20206065d5ad5f893f9a1283119dce34ee0ff8d95cbdeb2727a60d966d37ffab`.

```nsis
; E-Shop Desktop preserves its detected current-user or all-users context.
; Upgrades must never replace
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

Var /GLOBAL eshopInteractiveUserVerified

; A shell-context switch does not change HKCU or the process token. Only the
; actual interactive user's token may own the per-user Add-on and Run value.
; Refuse missing shells, another session, another account and unreadable tokens.
!macro eshopInteractiveUserFunction prefix
Function ${prefix}eshopCheckInteractiveUser
  System::Store S
  StrCpy $eshopInteractiveUserVerified "0"
  StrCpy $0 0
  StrCpy $1 0
  StrCpy $2 0
  StrCpy $3 0
  StrCpy $5 0
  System::Call 'user32::GetShellWindow() p.r6'
  StrCmp $6 0 eshopUserDone
  System::Call 'user32::GetWindowThreadProcessId(p r6, *i.r7) i.r8'
  StrCmp $8 0 eshopUserDone
  StrCmp $7 0 eshopUserDone
  System::Call 'kernel32::ProcessIdToSessionId(i r7, *i.r4) i.r8'
  StrCmp $8 0 eshopUserDone
  System::Call 'kernel32::GetCurrentProcessId() i.r8'
  System::Call 'kernel32::ProcessIdToSessionId(i r8, *i.r9) i.r8'
  StrCmp $8 0 eshopUserDone
  StrCmp $4 $9 0 eshopUserDone
  System::Call 'kernel32::WTSGetActiveConsoleSessionId() i.r8'
  StrCmp $8 -1 eshopUserDone
  StrCmp $4 $8 0 eshopUserDone
  System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r7) p.r0'
  StrCmp $0 0 eshopUserDone
  System::Call 'advapi32::OpenProcessToken(p r0, i 8, *p.r1) i.r8'
  StrCmp $8 0 eshopUserDone
  System::Alloc 256
  Pop $2
  StrCmp $2 0 eshopUserDone
  System::Alloc 256
  Pop $3
  StrCmp $3 0 eshopUserDone
  System::Call 'advapi32::GetTokenInformation(p r1, i 1, p r2, i 256, *i.r9) i.r8'
  StrCmp $8 0 eshopUserDone
  System::Call 'kernel32::GetCurrentProcess() p.r4'
  System::Call 'advapi32::OpenProcessToken(p r4, i 8, *p.r5) i.r8'
  StrCmp $8 0 eshopUserDone
  System::Call 'advapi32::GetTokenInformation(p r5, i 1, p r3, i 256, *i.r9) i.r8'
  StrCmp $8 0 eshopUserDone
  System::Call '*$2(p.r6)'
  System::Call '*$3(p.r7)'
  System::Call 'advapi32::IsValidSid(p r6) i.r8'
  StrCmp $8 0 eshopUserDone
  System::Call 'advapi32::IsValidSid(p r7) i.r8'
  StrCmp $8 0 eshopUserDone
  System::Call 'advapi32::EqualSid(p r6, p r7) i.r8'
  StrCmp $8 0 eshopUserDone
  StrCpy $eshopInteractiveUserVerified "1"
  eshopUserDone:
  ${If} $5 != 0
    System::Call 'kernel32::CloseHandle(p r5)'
  ${EndIf}
  ${If} $1 != 0
    System::Call 'kernel32::CloseHandle(p r1)'
  ${EndIf}
  ${If} $0 != 0
    System::Call 'kernel32::CloseHandle(p r0)'
  ${EndIf}
  System::Free $2
  System::Free $3
  System::Store L
FunctionEnd
!macroend
!ifdef BUILD_UNINSTALLER
  !insertmacro eshopInteractiveUserFunction "un."
!else
  !insertmacro eshopInteractiveUserFunction ""
!endif

!macro eshopVerifyInteractiveUser
  !ifdef BUILD_UNINSTALLER
    Call un.eshopCheckInteractiveUser
  !else
    Call eshopCheckInteractiveUser
  !endif
  ${If} $eshopInteractiveUserVerified != "1"
    DetailPrint "Installer account must match the interactive Windows user. Installation stopped."
    SetErrorLevel 36
    Quit
  ${EndIf}
!macroend

!macro eshopRestoreDesktopContext
  ${If} $installMode == "all"
    SetShellVarContext all
  ${ElseIf} $installMode == "CurrentUser"
    SetShellVarContext current
  ${Else}
    SetErrorLevel 7
    Quit
  ${EndIf}
!macroend

!macro eshopVerifyInstallContext
  !insertmacro eshopVerifyInteractiveUser
  ; initMultiUser owns mode selection and normal Windows elevation. Never
  ; migrate an existing installation to another hive, even via CLI switches.
  ReadRegStr $R5 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $R6 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ReadRegStr $R7 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $R8 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ${If} $R5 != ""
  ${OrIf} $R6 != ""
    ${If} $R7 != ""
    ${OrIf} $R8 != ""
      DetailPrint "Conflicting E-Shop Desktop installation registrations. Stopping."
      SetErrorLevel 6
      Quit
    ${EndIf}
  ${EndIf}

  ${If} $installMode == "all"
    ${IfNot} ${UAC_IsAdmin}
      DetailPrint "Start this installer already elevated as the same interactive Windows account."
      SetErrorLevel 8
      Quit
    ${EndIf}
    SetShellVarContext all
    ${If} $R5 != ""
    ${OrIf} $R6 != ""
      DetailPrint "The registered Desktop installation is current-user. Stopping."
      SetErrorLevel 7
      Quit
    ${EndIf}
  ${ElseIf} $installMode == "CurrentUser"
    SetShellVarContext current
    ${If} $R7 != ""
    ${OrIf} $R8 != ""
      DetailPrint "The registered Desktop installation is all-users. Stopping."
      SetErrorLevel 7
      Quit
    ${EndIf}
  ${Else}
    DetailPrint "The Desktop installation context is unknown. Stopping."
    SetErrorLevel 7
    Quit
  ${EndIf}

  ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $R2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ${If} $R1 != ""
  ${OrIf} $R2 != ""
    ${If} $R1 == ""
    ${OrIf} $R2 == ""
    ${OrIf} $R1 != "$INSTDIR"
      DetailPrint "The existing Desktop context or installation path cannot be preserved. Stopping."
      SetErrorLevel 4
      Quit
    ${EndIf}
  ${ElseIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    DetailPrint "An unregistered Desktop installation already occupies this path. Stopping."
    SetErrorLevel 4
    Quit
  ${EndIf}

  ; The frozen lifecycle owns one HKCU Run value, never a second machine Run.
  ReadRegStr $R9 HKLM "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"
  ${If} $R9 != ""
    DetailPrint "An unexpected machine Desktop auto-start entry requires review. Stopping."
    SetErrorLevel 6
    Quit
  ${EndIf}
  ClearErrors
!macroend

!ifndef BUILD_UNINSTALLER
Var /GLOBAL eshopDesktopInstallerPhase
Var /GLOBAL eshopPriorUninstallHandled
Var /GLOBAL eshopAddonPrepared
Var /GLOBAL eshopInstallerSha256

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
  ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $R2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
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

    ${If} $installMode == "all"
      ${IfNot} ${UAC_IsAdmin}
        DetailPrint "A machine Desktop upgrade requires normal administrator elevation. Stopping."
        SetErrorLevel 8
        Quit
      ${EndIf}
      StrCpy $R6 "/allusers"
    ${Else}
      StrCpy $R6 "/currentuser"
    ${EndIf}

    InitPluginsDir
    SetOutPath "$PLUGINSDIR"
    File /oname=eshop-current-uninstaller.exe "${UNINSTALLER_OUT_FILE}"
    SetOutPath "$TEMP"
    ExecWait '"$PLUGINSDIR\eshop-current-uninstaller.exe" /S /KEEP_APP_DATA $R6 --keep-shortcuts --updated _?=$R1' $R0
    ${If} $R0 != 0
      DetailPrint "The verified prior-version uninstall handoff failed with exit code $R0."
      SetErrorLevel 5
      Quit
    ${EndIf}

    ReadRegStr $R4 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ReadRegStr $R5 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
    ${If} $R4 != ""
    ${OrIf} $R5 != ""
      DetailPrint "The prior E-Shop Desktop installation remained registered. Stopping."
      SetErrorLevel 5
      Quit
    ${EndIf}
  ${EndIf}
  ; Generic builder fallback must see no competing or recreated registration.
  !insertmacro eshopVerifyInstallContext
!macroend
!endif

!macro eshopRequestManagedAddonExit id
  !define ESHOP_MANAGED_ADDON_EXIT_ID ${id}
  ; The only permitted process replacement path is the Add-on's existing
  ; Electron safeExit/stopAndWait lifecycle. Unknown or unverifiable installs
  ; remain fail-closed and are never sent a maintenance command.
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
    IntCmp $R3 120 eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitSleep_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID}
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

!macro eshopCheckNetworkAddonProcess id
  ; Run before any Desktop predecessor handoff or Desktop file removal. A
  ; verified managed resident is asked to drain and exit; every other process
  ; state fails closed before files or registrations can be replaced.
  !insertmacro eshopRequestManagedAddonExit ${id}
!macroend

!macro eshopCheckNetworkAddonInstallState
  ; Recovery belongs to these exact outer installer bytes, including its
  ; embedded dependency, not merely a reused version string or local marker.
  ${StdUtils.HashFile} $eshopInstallerSha256 "SHA2-256" "$EXEPATH"
  StrLen $R7 $eshopInstallerSha256
  ${If} $R7 != 64
    DetailPrint "The installer recovery identity could not be verified. Stopping."
    SetErrorLevel 41
    Quit
  ${EndIf}
  !insertmacro eshopCheckNetworkAddonProcess state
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
  ReadRegStr $R7 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion
  ${If} $R7 != ""
    ReadRegStr $R8 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath
    ReadRegStr $R9 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode
    ${If} $R7 != "${ESHOP_NETWORK_ADDON_VERSION}"
    ${OrIf} $R8 != "$INSTDIR"
    ${OrIf} $R9 != "$installMode"
      DetailPrint "A different installer recovery is pending. Nothing was replaced."
      SetErrorLevel 40
      Quit
    ${EndIf}
    ReadRegStr $R8 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256
    ${If} $R8 != "$eshopInstallerSha256"
      DetailPrint "Recovery requires the exact original installer file. Nothing was replaced."
      SetErrorLevel 40
      Quit
    ${EndIf}
    ; Retry only our fixed embedded installer, never an arbitrary registered
    ; command. Its own fail-closed partial-install checks remain authoritative.
    ${If} $R4 != ""
    ${AndIf} $R4 != "${ESHOP_NETWORK_ADDON_ROOT}"
      SetErrorLevel 29
      Quit
    ${EndIf}
    ${If} $R5 != ""
    ${AndIf} $R5 != '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /currentuser'
      SetErrorLevel 29
      Quit
    ${EndIf}
    Goto eshopNetworkAddonStateChecked
  ${EndIf}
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
    !insertmacro eshopCheckNetworkAddonProcess uninstall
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

!macro eshopUninstallCurrentUserAddon
  SetShellVarContext current
  !insertmacro eshopPrepareManagedAddonUninstall
  !insertmacro eshopRestoreDesktopContext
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
      !insertmacro eshopVerifyInstallContext
      SetShellVarContext current
      !insertmacro eshopCheckNetworkAddonInstallState
      ${If} $eshopAddonPrepared != "1"
        !insertmacro eshopPrepareNetworkAddon
      ${EndIf}
      !insertmacro eshopRestoreDesktopContext
    ${EndIf}
    ${If} $eshopDesktopInstallerPhase == "install"
    ${AndIf} $eshopPriorUninstallHandled != "1"
      !insertmacro eshopUninstallPriorVersion
    ${EndIf}
  !endif
!macroend

!macro customInit
  ; Builder skips the section process/predecessor check in an elevated inner
  ; instance. Do not let that path bypass our pre-removal dependency gate.
  ${If} ${UAC_IsInnerInstance}
    DetailPrint "Restart the installer already elevated as the same interactive Windows account."
    SetErrorLevel 37
    Quit
  ${EndIf}
  !insertmacro eshopVerifyInstallContext
  StrCpy $eshopDesktopInstallerPhase "init"
  !insertmacro customCheckAppRunning
  StrCpy $eshopDesktopInstallerPhase "install"
!macroend

!macro customUnInit
  !insertmacro eshopVerifyInstallContext
  ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
  ReadRegStr $R2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ${If} $R1 == ""
  ${OrIf} $R2 == ""
  ${OrIf} $R1 != "$INSTDIR"
    DetailPrint "The Desktop uninstall registration cannot be verified. Stopping."
    SetErrorLevel 4
    Quit
  ${EndIf}
  !insertmacro customCheckAppRunning
  ; Desktop predecessor handoff must not uninstall the Add-on during upgrade;
  ; the new Desktop installer upgrades it in place and preserves its state.
  ${IfNot} ${isUpdated}
    !insertmacro eshopUninstallCurrentUserAddon
  ${EndIf}
  ; The prior-version uninstaller is copied to the installer's temporary
  ; plugin directory. Release $INSTDIR as the working directory before the
  ; ordinary electron-builder uninstall/removal path runs.
  SetOutPath "$TEMP"
!macroend

!macro eshopPrepareNetworkAddon
  SetShellVarContext current
  ; All fallible Add-on work precedes the Desktop predecessor handoff. The
  ; existing Desktop and its user data are retained on any dependency failure.
  ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed"
  ReadRegStr $R2 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Version"
  ${If} $R1 == "true"
  ${AndIf} $R2 != "${ESHOP_NETWORK_ADDON_VERSION}"
    DetailPrint "The installed Network Print Add-on version is not compatible. Stopping."
    SetErrorLevel 24
    Quit
  ${EndIf}
  InitPluginsDir
  SetOutPath "$PLUGINSDIR"
  File /oname=eshop-network-addon-preflight.exe "${BUILD_RESOURCES_DIR}\network-print-addon\E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
  SetOutPath "$TEMP"
  ClearErrors
  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion "${ESHOP_NETWORK_ADDON_VERSION}"
  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath "$INSTDIR"
  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode "$installMode"
  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256 "$eshopInstallerSha256"
  ${If} ${Errors}
    SetErrorLevel 39
    Quit
  ${EndIf}
  ClearErrors
  ExecWait '"$PLUGINSDIR\eshop-network-addon-preflight.exe" /S' $R0
  ${If} ${Errors}
  ${OrIf} $R0 != 0
    DetailPrint "The Add-on install failed. Desktop was not replaced. Retry this same installer to repair the dependency before using Desktop."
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
  !insertmacro eshopCheckNetworkAddonProcess prepared
  !insertmacro eshopVerifyManagedAddonLifecycle
  ClearErrors
  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Version" "${ESHOP_NETWORK_ADDON_VERSION}"
  ${If} ${Errors}
    SetErrorLevel 39
    Quit
  ${EndIf}
  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed" "true"
  ${If} ${Errors}
    SetErrorLevel 39
    Quit
  ${EndIf}
  StrCpy $eshopAddonPrepared "1"
!macroend

!macro customInstall
  !insertmacro eshopVerifyInteractiveUser
  ${If} $eshopAddonPrepared != "1"
    DetailPrint "The pre-removal Add-on preparation was not completed. Stopping."
    SetErrorLevel 38
    Quit
  ${EndIf}
  SetShellVarContext current
  ClearErrors
  WriteRegStr HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
  ${If} ${Errors}
    ; Pending recovery is retained: an installer retry must verify the same
    ; dependency before another predecessor handoff, never a success flag.
    SetErrorLevel 39
    Quit
  ${EndIf}
  DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion
  DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath
  DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode
  DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256
  !insertmacro eshopRestoreDesktopContext
!macroend

!macro customUnInstall
  SetShellVarContext current
  ; Managed Add-on removal has already completed in customUnInit, before
  ; Desktop files and registration are removed. Independent Add-ons are
  ; intentionally preserved because this marker is absent.
  ${IfNot} ${isUpdated}
    DeleteRegKey HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}"
  ${EndIf}
  DeleteRegValue HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"
  !insertmacro eshopRestoreDesktopContext
!macroend
```


## Complete Product file: desktop/tests/windows-installer-user-recovery.test.ts
Raw SHA-256 `103324674632739c8729c53759873d7c3ebb7fc52ab72ea62284634e9cdd24b9`.

```typescript
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(join(__dirname, '../build/installer.nsh'), 'utf8')
// Execute the actual NSIS control flow, replacing only OS/plugin effects.
// This is fault injection, NOT Windows/DPAPI/installer FIELD evidence.
type Op = { text: string; target?: number; conditions?: string[] }
class Installer {
  vars: Record<string, string> = { INSTDIR: 'C:\\Desktop', LOCALAPPDATA: 'C:\\User',
    PLUGINSDIR: 'C:\\Private', TEMP: 'C:\\Temp', DESKTOP: 'C:\\Links', SMPROGRAMS: 'C:\\Menu', installMode: 'CurrentUser' }
  registry = new Map<string, string>()
  files = new Set<string>()
  events: string[] = []
  stack: string[] = []
  context = 'current'
  errors = false
  exit = 0
  user = 'cashier'
  shellUser = 'cashier'
  shellSession = '1'
  session = '1'
  consoleSession = '1'
  shell = true
  admin = false
  inner = false
  updated = false
  nativeFailure = ''
  failAt = ''
  processResults: number[] = []
  oldDesktop = true
  addonAttempts = 0
  installerHash = 'a'.repeat(64)
  allocations = 0
  constructor() {
    this.setReg('SHELL_CONTEXT', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR')
    this.setReg('SHELL_CONTEXT', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString', "'\"$INSTDIR\\${UNINSTALL_FILENAME}\"'")
    this.files.add(this.value('$INSTDIR\\${APP_EXECUTABLE_FILENAME}'))
    this.files.add(this.value('$INSTDIR\\${UNINSTALL_FILENAME}'))
  }
  value(s: string): string {
    if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) s = s.slice(1, -1)
    for (let i = 0; i < 5; i++) s = s.replace(/\$\{(ESHOP_\w+)\}/g, (raw, key) => {
      const m = source.match(new RegExp(`!define ${key} "([^"\\n]*)"`)); return m?.[1] ?? raw
    }).replace(/\$(R?\d|[a-zA-Z]\w*)/g, (_, key) => this.vars[key] ?? '')
    return s
  }
  key(hive: string, path: string, name: string): string {
    return `${hive === 'SHELL_CONTEXT' ? (this.context === 'all' ? 'HKLM' : 'HKCU') : hive}|${this.value(path)}|${this.value(name)}`
  }
  setReg(h: string, p: string, n: string, v: string) { this.registry.set(this.key(h, p, n), this.value(v)) }
  reg(p: string, n: string) { return this.registry.get(this.key('HKCU', p, n)) ?? '' }
  body(name: string): string {
    if (name === 'eshopCheckInteractiveUser' || name === 'un.eshopCheckInteractiveUser') {
      return source.match(/Function \$\{prefix\}eshopCheckInteractiveUser\n([\s\S]*?)FunctionEnd/)![1]
    }
    const m = source.match(new RegExp(`!macro ${name}([^\\n]*)\\n([\\s\\S]*?)!macroend`))
    if (!m) throw new Error(`unknown source macro ${name}`)
    return m[2]
  }
  expand(name: string, args: string[] = []): string[] {
    let text = this.body(name)
    const params = source.match(new RegExp(`!macro ${name}([^\\n]*)`))?.[1].trim().split(/\s+/) ?? []
    params.forEach((p, i) => { if (p && args[i]) text = text.replaceAll('${' + p + '}', args[i]) })
    const lines: string[] = []; const included = [true]
    for (let line of text.split('\n')) {
      line = line.trim(); if (!line || line.startsWith(';')) continue
      const ifdef = line.match(/^!(ifn?def) BUILD_UNINSTALLER/)
      if (ifdef) { included.push(included.at(-1)! && ifdef[1] === 'ifndef'); continue }
      if (line === '!else') { const old = included.pop(); included.push(included.at(-1)! && !old); continue }
      if (line === '!endif') { included.pop(); continue }
      if (!included.at(-1)) continue
      if (line.startsWith('!define ESHOP_MANAGED_ADDON_EXIT_ID')) continue
      if (line.startsWith('!undef ')) continue
      line = line.replaceAll('${ESHOP_MANAGED_ADDON_EXIT_ID}', args[0] ?? '')
      const macro = line.match(/^!insertmacro (\w+)(.*)$/)
      if (macro && macro[1] !== 'eshopGetQuotedPath') lines.push(...this.expand(macro[1], macro[2].trim().split(/\s+/)))
      else lines.push(line)
    }
    return lines
  }
  condition(s: string): boolean {
    if (s === '${Errors}') return this.errors
    if (s === '${UAC_IsAdmin}') return this.admin
    if (s === '${UAC_IsInnerInstance}') return this.inner
    if (s === '${isUpdated}') return this.updated
    const file = s.match(/^\$\{FileExists\} (.+)$/)
    if (file) return this.files.has(this.value(file[1]))
    const m = s.match(/^(\S+) (==|!=) (.+)$/)
    if (!m) throw new Error(`unmodelled source condition ${s}`)
    return (this.value(m[1]) === this.value(m[3])) === (m[2] === '==')
  }
  compile(lines: string[]): Op[] {
    const ops: Op[] = []; let i = 0
    const block = () => {
      while (i < lines.length && !/^\$\{(?:Else|ElseIf|EndIf)/.test(lines[i])) {
        const start = lines[i++].match(/^\$\{(If|IfNot)\} (.*)$/)
        if (!start) { ops.push({ text: lines[i - 1] }); continue }
        const exits: Op[] = []; let condition = (start[1] === 'IfNot' ? '!' : '') + start[2]
        while (true) {
          const conditions = [condition]
          while (i < lines.length && /^\$\{(?:AndIf|OrIf)/.test(lines[i])) conditions.push(lines[i++])
          const branch: Op = { text: '@if', conditions }; ops.push(branch); block()
          const exit: Op = { text: '@goto' }; ops.push(exit); exits.push(exit); branch.target = ops.length
          const next = lines[i++]
          if (next?.startsWith('${ElseIf} ')) { condition = next.slice(10); continue }
          if (next === '${Else}') { block(); if (lines[i++] !== '${EndIf}') throw new Error('unbalanced else') }
          else if (next !== '${EndIf}') throw new Error(`unbalanced if ${next}`)
          exits.forEach(op => { op.target = ops.length }); break
        }
      }
    }
    block(); return ops
  }
  native(text: string) {
    this.events.push(text)
    if (text.includes('GetShellWindow')) this.vars['6'] = this.shell ? '100' : '0'
    else if (text.includes('GetWindowThreadProcessId')) { this.vars['7'] = '101'; this.vars['8'] = '1' }
    else if (text.includes('GetCurrentProcessId')) this.vars['8'] = '202'
    else if (text.includes('ProcessIdToSessionId(i r7')) { this.vars['4'] = this.shellSession; this.vars['8'] = '1' }
    else if (text.includes('ProcessIdToSessionId(i r8')) { this.vars['9'] = this.session; this.vars['8'] = '1' }
    else if (text.includes('WTSGetActiveConsoleSessionId')) this.vars['8'] = this.consoleSession
    else if (text.includes('::OpenProcess(')) this.vars['0'] = '1001'
    else if (text.includes('OpenProcessToken')) { this.vars[text.includes('p r0') ? '1' : '5'] = '1002'; this.vars['8'] = '1' }
    else if (text.includes('GetTokenInformation')) this.vars['8'] = '1'
    else if (text.includes('GetCurrentProcess()')) this.vars['4'] = '-1'
    else if (text.includes('*$2')) this.vars['6'] = this.shellUser
    else if (text.includes('*$3')) this.vars['7'] = this.user
    else if (text.includes('IsValidSid')) this.vars['8'] = '1'
    else if (text.includes('EqualSid')) this.vars['8'] = this.vars['6'] === this.vars['7'] ? '1' : '0'
    else if (!text.includes('CloseHandle')) throw new Error(`unmodelled API ${text}`)
    if (this.nativeFailure && text.includes(this.nativeFailure)) {
      const result = text.match(/[ip]\.r(\d)'$/)?.[1]; if (result) this.vars[result] = '0'
    }
  }
  run(name: string) {
    const ops = this.compile(this.expand(name)); const labels = new Map<string, number>()
    ops.forEach((o, i) => {
      if (o.text.endsWith(':')) {
        const label = o.text.slice(0, -1)
        if (labels.has(label)) throw new Error(`duplicate source label ${label}`)
        labels.set(label, i)
      }
    })
    const jump = (target: string, pc: number) => target === '0' ? pc + 1 : labels.get(target) ?? (() => { throw new Error(`unknown jump ${target}`) })()
    for (let pc = 0, budget = 10000; pc < ops.length; budget--) {
      if (!budget) throw new Error('source loop budget')
      const op = ops[pc], t = op.text; let next = pc + 1
      if (t === '@goto') next = op.target!
      else if (t === '@if') {
        let yes = op.conditions![0].startsWith('!') ? !this.condition(op.conditions![0].slice(1)) : this.condition(op.conditions![0])
        for (const term of op.conditions!.slice(1)) {
          const m = term.match(/^\$\{(AndIf|OrIf)(Not)?\} (.*)$/)!; const v = this.condition(m[3]) !== Boolean(m[2]); yes = m[1] === 'AndIf' ? yes && v : yes || v
        }
        if (!yes) next = op.target!
      } else if (t.startsWith('StrCpy ')) { const m = t.match(/^StrCpy \$(\w+) (.+)$/)!; this.vars[m[1]] = this.value(m[2]) }
      else if (t.startsWith('StrLen ')) { const m = t.split(' '); this.vars[m[1].slice(1)] = String(this.value(m[2]).length) }
      else if (t.startsWith('${StdUtils.HashFile} ')) this.vars.eshopInstallerSha256 = this.installerHash
      else if (t.startsWith('StrCmp ')) { const m = t.match(/'[^']*'|"[^"]*"|\S+/g)!; next = jump(this.value(m[1]) === this.value(m[2]) ? m[3] : m[4] ?? '0', pc) }
      else if (t.startsWith('Goto ')) next = jump(t.slice(5), pc)
      else if (t.startsWith('Call ')) this.run(t.slice(5))
      else if (t === 'Quit') throw new Error(`QUIT:${this.exit}`)
      else if (t.startsWith('SetErrorLevel ')) this.exit = Number(t.slice(14))
      else if (t === 'ClearErrors') this.errors = false
      else if (t.startsWith('SetShellVarContext ')) this.context = t.slice(19)
      else if (t.startsWith('ReadRegStr ')) { const m = t.match(/^ReadRegStr \$(\w+) (\w+) "([^"]+)" (.+)$/)!; this.vars[m[1]] = this.registry.get(this.key(m[2], m[3], m[4])) ?? '' }
      else if (t.startsWith('WriteRegStr ')) {
        const m = t.match(/^WriteRegStr (\w+) "([^"]+)" ("[^"]+"|\S+) (.+)$/)!; this.events.push('registry-write:' + this.value(m[3])); this.errors = this.failAt === 'registry'
        if (!this.errors) this.setReg(m[1], m[2], m[3], m[4])
      } else if (t.startsWith('DeleteRegValue ')) { const m = t.match(/^DeleteRegValue (\w+) "([^"]+)" (.+)$/)!; this.registry.delete(this.key(m[1], m[2], m[3])) }
      else if (t.startsWith('IfFileExists ')) { const m = t.match(/^IfFileExists "([^"]+)" (\S+) (\S+)$/)!; next = jump(this.files.has(this.value(m[1])) ? m[2] : m[3], pc) }
      else if (t.startsWith('nsProcess::')) this.stack.push(String(this.processResults.shift() ?? 603))
      else if (t.startsWith('Pop ')) this.vars[t.slice(5)] = this.stack.pop() ?? ''
      else if (t.startsWith('System::Alloc')) this.stack.push(String(++this.allocations))
      else if (t.startsWith('System::Call')) this.native(t)
      else if (t.startsWith('System::Store') || t.startsWith('System::Free')) this.events.push(t)
      else if (t.startsWith('!insertmacro eshopGetQuotedPath')) this.vars.R3 = this.vars.R2.match(/"([^"]+)"/)?.[1] ?? ''
      else if (t.startsWith('ExecWait ')) {
        const event = t.includes('preflight.exe') ? 'addon-install' : t.includes('--install-shortcuts') ? 'shortcuts' : t.includes('eshop-current-uninstaller') ? 'desktop-remove' : 'safe-exit'
        this.events.push(event); const fail = this.failAt === event; this.errors = false; this.vars[t.match(/\$(R\d)$/)![1]] = fail ? '5' : '0'
        if (event === 'addon-install') { this.addonAttempts++; if (!fail) this.installAddon() }
        if (event === 'desktop-remove' && !fail) { this.oldDesktop = false; this.registry.delete(this.key('SHELL_CONTEXT', '${INSTALL_REGISTRY_KEY}', 'InstallLocation')); this.registry.delete(this.key('SHELL_CONTEXT', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString')); this.files.delete(this.value('$INSTDIR\\${APP_EXECUTABLE_FILENAME}')) }
      } else if (t === 'IntOp $R3 $R3 + 1') this.vars.R3 = String(Number(this.vars.R3) + 1)
      else if (t.startsWith('IntCmp ')) { const m = t.split(' '); next = jump(m[Number(this.value(m[1])) === Number(m[2]) ? 3 : Number(this.value(m[1])) < Number(m[2]) ? 4 : 5], pc) }
      else if (t.startsWith('Sleep ')) this.events.push('sleep:' + t.slice(6))
      else if (t === 'IfSilent +2 0' || /^MessageBox MB_OK\|MB_ICONSTOP "/.test(t)) { /* diagnostic-only OK dialog */ }
      else if (!/^(DetailPrint|InitPluginsDir|SetOutPath|File |[\w$\{\}-]+:)/.test(t)) throw new Error(`unmodelled instruction ${t}`)
      pc = next
    }
  }
  installAddon() {
    for (const [key, value] of [['InstallLocation', '${ESHOP_NETWORK_ADDON_ROOT}'], ['KeepShortcuts', 'true'], ['ShortcutName', 'E-Shop Network Print Add-on']]) this.setReg('HKCU', '${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}', key, value)
    this.setReg('HKCU', '${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}', 'UninstallString', '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /currentuser')
    this.setReg('HKCU', '${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}', 'DisplayVersion', '${ESHOP_NETWORK_ADDON_VERSION}')
    for (const f of ['${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe', '${ESHOP_NETWORK_ADDON_UNINSTALLER}', '$DESKTOP\\店小二收银.lnk', '$SMPROGRAMS\\店小二\\管理与维护\\Network 打印设置.lnk', '$SMPROGRAMS\\店小二\\Desktop 门店绑定.lnk', '$SMPROGRAMS\\店小二\\卸载 Network Print.lnk']) this.files.add(this.value(f))
  }
  prepare() { this.vars.eshopDesktopInstallerPhase = 'install'; this.run('customCheckAppRunning') }
}

describe('G2 actual NSIS user and recovery control flow (mocked OS effects)', () => {
  it.each(['cashier', 'administrator'])('permits only the same interactive SID: %s', user => {
    const vm = new Installer(); vm.user = vm.shellUser = user; vm.run('eshopVerifyInteractiveUser'); expect(vm.vars.eshopInteractiveUserVerified).toBe('1')
    expect(vm.events.filter(e => e.includes('CloseHandle'))).toHaveLength(3)
  })
  it('rejects the elevating administrator when the actual cashier is another account before any write', () => {
    const vm = new Installer(); vm.user = 'administrator'; expect(() => vm.run('customInit')).toThrow('QUIT:36'); expect(vm.events.some(e => e.startsWith('registry-write:'))).toBe(false); expect(vm.oldDesktop).toBe(true)
  })
  it.each(['GetWindowThreadProcessId', 'ProcessIdToSessionId', 'OpenProcess(', 'OpenProcessToken', 'GetTokenInformation', 'IsValidSid', 'EqualSid'])('fails closed on native query failure: %s', api => {
    const vm = new Installer(); vm.nativeFailure = api; expect(() => vm.run('eshopVerifyInteractiveUser')).toThrow('QUIT:36'); expect(vm.events).not.toContain('addon-install')
  })
  it.each(['no-shell', 'other-session', 'remote-admin-session', 'console-unknown'])('rejects unverifiable interactive ownership: %s', failure => {
    const vm = new Installer(); if (failure === 'no-shell') vm.shell = false; else if (failure === 'other-session') vm.shellSession = '2'; else vm.consoleSession = failure === 'console-unknown' ? '-1' : '2'; expect(() => vm.run('customInit')).toThrow('QUIT:36')
  })
  it('stops an inner elevation instance before the builder can skip the section preflight', () => {
    const vm = new Installer(); vm.inner = true; expect(() => vm.run('customInit')).toThrow('QUIT:37'); expect(vm.events).toEqual([])
  })
  it('cancellation before the install section has no installer side effects', () => {
    const vm = new Installer(); vm.run('customInit'); expect(vm.events).not.toContain('addon-install'); expect(vm.oldDesktop).toBe(true); expect(vm.addonAttempts).toBe(0)
  })
  it('refuses machine installation without pre-existing same-account elevation', () => {
    const vm = new Installer(); vm.vars.installMode = 'all'; expect(() => vm.run('customInit')).toThrow('QUIT:8'); expect(vm.oldDesktop).toBe(true); expect(vm.addonAttempts).toBe(0)
  })
  it('rejects cross-account uninstall before removing the actual cashier Add-on', () => {
    const vm = new Installer(); vm.user = 'another-admin'; expect(() => vm.run('customUnInit')).toThrow('QUIT:36'); expect(vm.events).not.toContain('safe-exit'); expect(vm.oldDesktop).toBe(true)
  })
  it.each(['dual-hive', 'wrong-path', 'forced-mode'])('rejects unsafe HKLM/HKCU handoff before dependency changes: %s', failure => {
    const vm = new Installer()
    if (failure === 'dual-hive') vm.setReg('HKLM', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR')
    if (failure === 'wrong-path') vm.setReg('HKCU', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', 'C:\\Other')
    if (failure === 'forced-mode') { vm.registry.clear(); vm.setReg('HKLM', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR') }
    expect(() => vm.prepare()).toThrow('QUIT:' + ({ 'dual-hive': 6, 'wrong-path': 4, 'forced-mode': 7 })[failure]); expect(vm.addonAttempts).toBe(0); expect(vm.oldDesktop).toBe(true)
  })
  it.each(['CurrentUser', 'all'])('prepares dependency before the same-hive Desktop handoff: %s', mode => {
    const vm = new Installer(); if (mode === 'all') { vm.registry.clear(); vm.vars.installMode = 'all'; vm.context = 'all'; vm.admin = true; vm.setReg('SHELL_CONTEXT', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR'); vm.setReg('SHELL_CONTEXT', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString', "'\"$INSTDIR\\${UNINSTALL_FILENAME}\"'") }
    vm.prepare(); expect(vm.events.indexOf('addon-install')).toBeLessThan(vm.events.indexOf('desktop-remove')); expect(vm.vars.eshopAddonPrepared).toBe('1'); expect(vm.context).toBe(mode === 'all' ? 'all' : 'current')
    vm.prepare(); expect(vm.events.filter(e => e === 'desktop-remove')).toHaveLength(1)
    vm.run('customInstall'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'PendingVersion')).toBe(''); expect(vm.events.filter(e => e === 'addon-install')).toHaveLength(1)
  })
  it.each(['addon-install', 'shortcuts', 'registry'])('dependency failure preserves the predecessor and stops before Desktop replacement: %s', failure => {
    const vm = new Installer(); vm.failAt = failure; expect(() => vm.prepare()).toThrow(/QUIT:/); expect(vm.oldDesktop).toBe(true); expect(vm.events).not.toContain('desktop-remove'); expect(vm.vars.eshopAddonPrepared).not.toBe('1')
  })
  it('retries only the same bound dependency after a failed attempt; no arbitrary adoption', () => {
    const vm = new Installer(); vm.failAt = 'addon-install'; expect(() => vm.prepare()).toThrow('QUIT:20'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed')).toBe('')
    vm.failAt = ''; vm.prepare(); expect(vm.oldDesktop).toBe(false); expect(vm.addonAttempts).toBe(2); expect(vm.vars.eshopAddonPrepared).toBe('1')
  })
  it.each(['PendingVersion', 'PendingDesktopPath', 'PendingMode', 'PendingInstallerSha256'])('rejects a recovery binding mismatch: %s', field => {
    const vm = new Installer(); vm.failAt = 'addon-install'; expect(() => vm.prepare()).toThrow('QUIT:20'); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', field, 'another'); vm.failAt = ''; expect(() => vm.prepare()).toThrow('QUIT:40'); expect(vm.addonAttempts).toBe(1); expect(vm.oldDesktop).toBe(true)
  })
  it('cannot mutate a dependency when the running installer file cannot be hashed', () => {
    const vm = new Installer(); vm.installerHash = 'error'; expect(() => vm.prepare()).toThrow('QUIT:41'); expect(vm.addonAttempts).toBe(0); expect(vm.oldDesktop).toBe(true)
  })
  it('preserves pending recovery if predecessor removal fails; never reports completed install', () => {
    const vm = new Installer(); vm.failAt = 'desktop-remove'; expect(() => vm.prepare()).toThrow('QUIT:5'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'PendingVersion')).not.toBe(''); expect(vm.events.some(e => e === 'registry-write:E-Shop Desktop')).toBe(false)
  })
  it('cannot commit without the pre-removal dependency gate', () => { const vm = new Installer(); expect(() => vm.run('customInstall')).toThrow('QUIT:38') })
  it('an updated Desktop uninstaller retains the managed dependency and its configuration', () => {
    const vm = new Installer(); vm.installAddon(); vm.updated = true; vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true')
    vm.run('customUnInit'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed')).toBe('true'); expect(vm.events).not.toContain('safe-exit'); expect(vm.oldDesktop).toBe(true)
  })
  it('does not claim automatic rollback after a generic builder/OS failure', () => {
    const vm = new Installer(); vm.prepare(); expect(vm.oldDesktop).toBe(false); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'PendingVersion')).not.toBe(''); expect(vm.events).not.toContain('rollback-success')
  })
  it('uses unique inline labels and a bounded safe-exit wait, without killing a process', () => {
    const vm = new Installer(); vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); vm.processResults = [0, 0, 603]; vm.run('eshopCheckNetworkAddonInstallState'); expect(vm.events).toContain('safe-exit')
    expect(source.split('\n').filter(line => !line.trimStart().startsWith(';')).join('\n')).not.toMatch(/taskkill|_KillProcess|SetTokenInformation|DuplicateTokenEx/)
    const ids = [...source.matchAll(/!insertmacro eshopCheckNetworkAddonProcess (\w+)/g)].map(m => m[1])
    expect(ids).toEqual(['state', 'uninstall', 'prepared']); expect(new Set(ids).size).toBe(ids.length)
  })
  it('waits at most 120 polls before refusing a managed process that did not exit', () => {
    const vm = new Installer(); vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); vm.processResults = Array(122).fill(0)
    expect(() => vm.run('eshopCheckNetworkAddonInstallState')).toThrow('QUIT:27'); expect(vm.events.filter(e => e === 'sleep:250')).toHaveLength(120); expect(vm.oldDesktop).toBe(true)
  })
})
```


## Complete Product file: desktop/tests/windows-installer-allusers.test.ts
Raw SHA-256 `eac9080338cc61b12d4c2e198f210a860074e836c738bbf86cae23b07d24b119`.

```typescript
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..')
const source = readFileSync(join(root, 'build/installer.nsh'), 'utf8')
const templates = join(root, 'node_modules/app-builder-lib/templates/nsis')
const installer = readFileSync(join(templates, 'installer.nsi'), 'utf8')
const uninstaller = readFileSync(join(templates, 'uninstaller.nsh'), 'utf8')
const section = readFileSync(join(templates, 'installSection.nsh'), 'utf8')
const assisted = readFileSync(join(templates, 'assistedInstaller.nsh'), 'utf8')
const body = (name: string) => {
  const result = source.match(new RegExp(`!macro ${name}\\b([\\s\\S]*?)!macroend`))
  if (!result) throw new Error(`Missing macro ${name}`)
  return result[1]
}

describe('ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract', () => {
  it('validates after real multi-user initialization, without overriding the detected mode', () => {
    expect(installer.indexOf('!insertmacro initMultiUser')).toBeLessThan(installer.indexOf('!insertmacro customInit'))
    expect(uninstaller.indexOf('!insertmacro initMultiUser')).toBeLessThan(uninstaller.indexOf('!insertmacro customUnInit'))
    for (const hook of ['customInit', 'customUnInit']) {
      expect(body(hook)).toContain('!insertmacro eshopVerifyInstallContext')
      expect(body(hook)).not.toContain('SetShellVarContext current')
    }
    const guard = body('eshopVerifyInstallContext')
    expect(guard).toMatch(/\$installMode == "all"[\s\S]*?\$\{IfNot\} \$\{UAC_IsAdmin\}[\s\S]*?SetErrorLevel 8[\s\S]*?SetShellVarContext all/)
    expect(guard).toContain('${ElseIf} $installMode == "CurrentUser"\n    SetShellVarContext current')
    expect(guard).not.toMatch(/StrCpy\s+\$installMode|WriteReg|DeleteReg/)
  })

  it('checks both actual registry hives rather than trusting forced mode flags', () => {
    const guard = body('eshopVerifyInstallContext')
    for (const hive of ['HKCU', 'HKLM']) {
      expect(guard).toContain(`${hive} "\${INSTALL_REGISTRY_KEY}" InstallLocation`)
      expect(guard).toContain(`${hive} "\${UNINSTALL_REGISTRY_KEY}" UninstallString`)
    }
    expect(guard).toContain('Conflicting E-Shop Desktop installation registrations')
    expect(guard).toContain('The registered Desktop installation is current-user')
    expect(guard).toContain('The registered Desktop installation is all-users')
    expect(guard).toContain('The Desktop installation context is unknown')
    expect(guard).toContain('SetErrorLevel 6')
    expect(guard).toContain('SetErrorLevel 7')
    expect(guard).not.toContain('GetOptions')
  })

  it('rejects partial registrations, path redirection and unregistered file collisions', () => {
    const guard = body('eshopVerifyInstallContext')
    expect(guard).toContain('${If} $R1 == ""')
    expect(guard).toContain('${OrIf} $R2 == ""')
    expect(guard).toContain('${OrIf} $R1 != "$INSTDIR"')
    expect(guard).toContain('${ElseIf} ${FileExists} "$INSTDIR\\${APP_EXECUTABLE_FILENAME}"')
    expect(guard).toContain('SetErrorLevel 4')
    expect(body('customUnInit')).toContain('The Desktop uninstall registration cannot be verified')
  })

  it('binds the verified successor handoff and cleanup to the same selected context', () => {
    const handoff = body('eshopUninstallPriorVersion')
    expect(handoff).toContain('ReadRegStr $R1 SHELL_CONTEXT')
    expect(handoff).toContain('ReadRegStr $R2 SHELL_CONTEXT')
    expect(handoff).toContain('StrCpy $R6 "/allusers"')
    expect(handoff).toContain('StrCpy $R6 "/currentuser"')
    expect(handoff).toContain('File /oname=eshop-current-uninstaller.exe "${UNINSTALLER_OUT_FILE}"')
    expect(handoff).toContain('ReadRegStr $R4 SHELL_CONTEXT')
    expect(handoff).toContain('ReadRegStr $R5 SHELL_CONTEXT')
    expect(handoff).toContain('${OrIf} $R5 != ""')
    expect(handoff).not.toMatch(/ReadRegStr\s+\$R[1245]\s+HKCU|ExecWait[^\n]*\$R[23]/)
    expect(source).not.toContain('old-uninstaller.exe')
  })

  it('rechecks context after the mode/directory pages and before generic predecessor fallback', () => {
    expect(section.indexOf('!insertmacro CHECK_APP_RUNNING')).toBeLessThan(section.indexOf('!insertmacro uninstallOldVersion'))
    const check = body('customCheckAppRunning')
    expect(check.indexOf('!insertmacro eshopVerifyInstallContext')).toBeLessThan(check.indexOf('!insertmacro eshopUninstallPriorVersion'))
    expect(check).toContain('$eshopDesktopInstallerPhase == "install"')
    // The first silent-uninstaller process check occurs before initMultiUser.
    // Its context validation remains in customUnInit, after mode selection.
    expect(check).toContain('!ifndef BUILD_UNINSTALLER')
  })

  it('retains normal Windows elevation instead of manufacturing administrator rights', () => {
    expect(installer).toContain('!insertmacro UAC_RunElevated')
    expect(body('eshopUninstallPriorVersion')).toContain('${IfNot} ${UAC_IsAdmin}')
    expect(body('eshopUninstallPriorVersion')).toContain('SetErrorLevel 8')
    expect(assisted).toContain('ReadRegStr $perMachineInstallationFolder HKLM')
    expect(source).not.toMatch(/runas|schtasks|powershell|ExecutionPolicy|DisableUAC/i)
  })

  it('keeps the sole HKCU autorun lifecycle and refuses an existing machine autorun duplicate', () => {
    expect(source.match(/^\s*WriteRegStr HKCU \"\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}/gm)).toHaveLength(1)
    expect(source.match(/^\s*DeleteRegValue HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/gm)).toHaveLength(1)
    expect(source.match(/^\s*DeleteRegValue HKCU /gm)).toHaveLength(5)
    expect(body('eshopVerifyInstallContext')).toContain('ReadRegStr $R9 HKLM "${ESHOP_DESKTOP_AUTOSTART_KEY}"')
    expect(source).not.toMatch(/(?:WriteReg\w*|DeleteReg\w*)\s+HKLM\b/i)
    const instructions = source.split('\n').filter((line) => !line.trimStart().startsWith(';')).join('\n')
    expect(instructions).not.toMatch(/RMDir\s+\/r.*\$APPDATA|--delete-app-data|taskkill|_KillProcess/i)
  })

  it('returns from Add-on user-context work to the selected Desktop context', () => {
    const cleanup = body('eshopUninstallCurrentUserAddon')
    expect(cleanup.indexOf('SetShellVarContext current')).toBeLessThan(cleanup.indexOf('!insertmacro eshopPrepareManagedAddonUninstall'))
    expect(cleanup.indexOf('!insertmacro eshopPrepareManagedAddonUninstall')).toBeLessThan(cleanup.indexOf('!insertmacro eshopRestoreDesktopContext'))
    expect(body('customUnInit')).toContain('!insertmacro eshopUninstallCurrentUserAddon')
    expect(body('customInstall')).toContain('!insertmacro eshopRestoreDesktopContext')
    expect(body('customUnInstall')).toContain('!insertmacro eshopRestoreDesktopContext')
    expect(body('eshopRestoreDesktopContext')).toContain('${If} $installMode == "all"')
    expect(body('eshopRestoreDesktopContext')).toContain('SetShellVarContext all')
  })

  it('continues the installer after confirming no Add-on process instead of returning from its caller', () => {
    const exit = body('eshopRequestManagedAddonExit')
    expect(exit).not.toMatch(/^\s*Return\s*$/m)
    expect(exit.match(/Goto eshopNetworkAddonExitDone_/g)).toHaveLength(2)
    expect(exit).toContain('eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}:')
  })
})
```


## Complete Product file: desktop/tests/windows-autostart-installer.test.ts
Raw SHA-256 `5025ebff8d2815789fce4357d7e4ef3454d1f25abf977d369c2d4949bff29f7f`.

```typescript
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const desktopRoot = join(__dirname, '..')
const builderConfig = readFileSync(join(desktopRoot, 'electron-builder.yml'), 'utf8')
const installerInclude = readFileSync(join(desktopRoot, 'build', 'installer.nsh'), 'utf8')
const builderTemplateRoot = join(desktopRoot, 'node_modules', 'app-builder-lib', 'templates', 'nsis')
const installTemplate = readFileSync(join(builderTemplateRoot, 'installSection.nsh'), 'utf8')
const uninstallTemplate = readFileSync(join(builderTemplateRoot, 'uninstaller.nsh'), 'utf8')

const runKey = 'Software\\Microsoft\\Windows\\CurrentVersion\\Run'
const valueName = 'E-Shop Desktop'

function matchingLines(pattern: RegExp): string[] {
  return installerInclude
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => pattern.test(line))
}

function autostartWrites(): string[] {
  return matchingLines(/^WriteRegStr HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/)
}

describe('ES-DESKTOP-AUTOSTART-01 Windows installer registration', () => {
  it('loads the supported custom NSIS include from electron-builder', () => {
    expect(builderConfig).toMatch(/^\s*include:\s*build\/installer\.nsh\s*$/m)
    expect(builderConfig).toMatch(/^\s*perMachine:\s*false\s*$/m)
    expect(builderConfig).toMatch(/^\s*deleteAppDataOnUninstall:\s*false\s*$/m)
  })

  it('uses lifecycle hooks invoked by the installed electron-builder version', () => {
    expect(installTemplate).toMatch(/!ifmacrodef customInstall\s+!insertmacro customInstall/)
    expect(uninstallTemplate).toMatch(/!ifmacrodef customUnInstall\s+!insertmacro customUnInstall/)
  })

  it('writes exactly one current-user Run value for the normal packaged executable', () => {
    const writes = autostartWrites()

    expect(writes).toHaveLength(1)
    expect(writes[0]).toBe(
      'WriteRegStr HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}" \'"$INSTDIR\\${APP_EXECUTABLE_FILENAME}"\'',
    )
    expect(installerInclude).toContain(`!define ESHOP_DESKTOP_AUTOSTART_KEY "${runKey}"`)
    expect(installerInclude).toContain(`!define ESHOP_DESKTOP_AUTOSTART_VALUE "${valueName}"`)
  })

  it('uses same-name overwrite semantics so upgrades cannot add duplicate entries', () => {
    expect(autostartWrites()).toHaveLength(1)
    // Definition, the single write/delete, and a read-only HKLM collision check.
    expect(installerInclude.match(/ESHOP_DESKTOP_AUTOSTART_VALUE/g)).toHaveLength(4)
    expect(matchingLines(/^ReadRegStr \$R9 HKLM "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/)).toHaveLength(1)
    expect(installerInclude).not.toMatch(/WriteRegExpandStr|WriteRegBin|WriteRegDWORD/)
  })

  it('deletes the exact registration during uninstall', () => {
    const deletes = matchingLines(/^DeleteRegValue HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/)

    expect(deletes).toEqual([
      'DeleteRegValue HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"',
    ])
    expect(matchingLines(/^DeleteRegValue\b/)).toEqual([
      'DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion',
      'DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath',
      'DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode',
      'DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256',
      'DeleteRegValue HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"',
    ])
  })

  it('does not add an alternate startup system or Activation-bypass argument', () => {
    const writes = autostartWrites()

    expect(installerInclude).not.toMatch(/WriteRegStr HKLM|DeleteReg(?:Key|Value) HKLM|CurrentVersion\\RunOnce/i)
    expect(installerInclude).not.toMatch(/Startup|CreateShortCut|schtasks|Schedule|Service/i)
    expect(writes).toHaveLength(1)
    expect(writes[0]).not.toMatch(/--[A-Za-z]/)
    expect(installerInclude).not.toMatch(/activation|credential|fullscreen/i)
  })
})
```


## Complete Product file: desktop/tests/windows-installer-upgrade-lifecycle.test.ts
Raw SHA-256 `393c0e964f4f456e9eb4711e6cb8df94905d3a3b19680cf0a4c1ee0bd5729f38`.

```typescript
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

const desktopRoot = join(__dirname, '..')
const installerInclude = readFileSync(join(desktopRoot, 'build', 'installer.nsh'), 'utf8')
const verifierPath = join(desktopRoot, 'scripts', 'verify-nsis-installer.mjs')
const verifierSource = readFileSync(verifierPath, 'utf8')
const builderTemplateRoot = join(desktopRoot, 'node_modules', 'app-builder-lib', 'templates', 'nsis')
const installerTemplate = readFileSync(join(builderTemplateRoot, 'installer.nsi'), 'utf8')
const installSection = readFileSync(join(builderTemplateRoot, 'installSection.nsh'), 'utf8')
const uninstallerTemplate = readFileSync(join(builderTemplateRoot, 'uninstaller.nsh'), 'utf8')
const processTemplate = readFileSync(
  join(builderTemplateRoot, 'include', 'allowOnlyOneInstallerInstance.nsh'),
  'utf8',
)

type NsisVerifier = {
  crc32(bytes: Buffer): number
  inspectNsisInstaller(bytes: Buffer): {
    installer: { crc32: string; flags: number }
    uninstaller: { crc32: string; flags: number }
  }
}

function macroBody(name: string): string {
  const match = installerInclude.match(new RegExp(`!macro ${name}\\b([\\s\\S]*?)!macroend`))
  if (!match) throw new Error(`missing macro ${name}`)
  return match[1]
}

function instructionsOnly(source: string): string {
  return source
    .split('\n')
    .filter((line) => !line.trimStart().startsWith(';'))
    .join('\n')
}

function minimalPeStub(): Buffer {
  const stub = Buffer.alloc(1024)
  const pe = 0x80
  const optional = pe + 24
  const table = optional + 224
  stub.writeUInt16LE(0x5a4d, 0)
  stub.writeUInt32LE(pe, 60)
  stub.writeUInt32LE(0x4550, pe)
  stub.writeUInt16LE(0x14c, pe + 4)
  stub.writeUInt16LE(1, pe + 6)
  stub.writeUInt16LE(224, pe + 20)
  stub.writeUInt16LE(0x102, pe + 22)
  stub.writeUInt16LE(0x10b, optional)
  stub.writeUInt32LE(512, optional + 60)
  stub.writeUInt32LE(512, table + 16)
  stub.writeUInt32LE(512, table + 20)
  return stub
}

function createNsisBinary(
  crc32: (bytes: Buffer) => number,
  flags: 0 | 1,
  extraBlocks: Buffer[] = [],
): Buffer {
  const header = Buffer.alloc(68, flags === 1 ? 0x41 : 0x42)
  const blocks = [header, ...extraBlocks]
  const blockBytes = blocks.flatMap((block) => {
    const length = Buffer.alloc(4)
    length.writeUInt32LE(block.length)
    return [length, block]
  })
  const overlayLength = 28 + blockBytes.reduce((total, block) => total + block.length, 0) + 4
  const overlay = Buffer.alloc(28)
  overlay.writeUInt32LE(flags, 0)
  Buffer.from('efbeadde4e756c6c736f6674496e7374', 'hex').copy(overlay, 4)
  overlay.writeUInt32LE(header.length, 20)
  overlay.writeUInt32LE(overlayLength, 24)

  const withoutCrc = Buffer.concat([minimalPeStub(), overlay, ...blockBytes])
  const crc = Buffer.alloc(4)
  crc.writeUInt32LE(crc32(withoutCrc.subarray(512)))
  return Buffer.concat([withoutCrc, crc])
}

describe('ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01', () => {
  it('uses the existing safe-exit lifecycle instead of tasklist/taskkill replacement', () => {
    const body = macroBody('customCheckAppRunning')

    expect(processTemplate).toMatch(/!ifmacrodef customCheckAppRunning\s+!insertmacro customCheckAppRunning/)
    expect(body).toContain('!insertmacro eshopCheckNetworkAddonInstallState')
    expect(installerInclude).toContain('!macro eshopRequestManagedAddonExit id')
    expect(installerInclude).toContain('--installer-upgrade')
    expect(installerInclude).toContain('Sleep 250')
    expect(installerInclude).toContain('eshopNetworkAddonExitTimeout')
    expect(instructionsOnly(installerInclude)).not.toMatch(/tasklist|find\.exe|taskkill|_KillProcess/i)
  })

  it('fails closed on failed or timed-out Add-on exit and never force terminates it', () => {
    const body = macroBody('customCheckAppRunning')

    expect(body).toContain('Exit E-Shop Desktop from its tray menu')
    expect(body).toContain('SetErrorLevel 2')
    expect(body).toContain('SetErrorLevel 3')
    expect(body.match(/\bQuit\b/g)).toHaveLength(2)
    expect(installerInclude).toContain('The managed Network Print Add-on did not exit safely before timeout. Stopping.')
    expect(instructionsOnly(installerInclude)).not.toMatch(
      /nsExec|ExecShell|taskkill|_KillProcess|CloseWindow|SendMessage/i,
    )
  })

  it('runs the exact check before install and uninstaller lifecycle work', () => {
    expect(installerTemplate).toMatch(/!ifmacrodef customInit\s+!insertmacro customInit/)
    expect(uninstallerTemplate).toMatch(/!ifmacrodef customUnInit\s+!insertmacro customUnInit/)
    expect(installSection.indexOf('!insertmacro CHECK_APP_RUNNING')).toBeLessThan(
      installSection.indexOf('!insertmacro uninstallOldVersion'),
    )
    expect(macroBody('customInit')).toContain('!insertmacro customCheckAppRunning')
    expect(macroBody('customUnInit')).toContain('!insertmacro customCheckAppRunning')
  })

  it('uses the CRC-verified successor uninstaller for the first predecessor handoff', () => {
    const body = macroBody('eshopUninstallPriorVersion')
    const checkBody = macroBody('customCheckAppRunning')

    expect(body).toContain('File /oname=eshop-current-uninstaller.exe "${UNINSTALLER_OUT_FILE}"')
    expect(body).toContain(
      'ExecWait \'"$PLUGINSDIR\\eshop-current-uninstaller.exe" /S /KEEP_APP_DATA $R6 --keep-shortcuts --updated _?=$R1\'',
    )
    expect(body).not.toMatch(/ExecWait[^\n]*\$R2/)
    expect(body.indexOf('SetOutPath "$TEMP"')).toBeLessThan(body.indexOf('ExecWait'))
    expect(checkBody).toContain('!insertmacro eshopUninstallPriorVersion')
    expect(checkBody).toContain('$eshopDesktopInstallerPhase == "install"')
    expect(macroBody('customInit').indexOf('"init"')).toBeLessThan(
      macroBody('customInit').indexOf('!insertmacro customCheckAppRunning'),
    )
    expect(macroBody('customInit').indexOf('!insertmacro customCheckAppRunning')).toBeLessThan(
      macroBody('customInit').indexOf('"install"'),
    )
  })

  it('fails closed instead of executing an unverifiable prior installation', () => {
    const body = macroBody('eshopUninstallPriorVersion')

    expect(body).toContain('ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation')
    expect(body).toContain('ReadRegStr $R2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString')
    expect(installerInclude).toContain('Function eshopGetQuotedPath')
    expect(body).toContain('!insertmacro eshopGetQuotedPath $R3 "$R2"')
    expect(body).toContain('$R3 != "$R1\\${UNINSTALL_FILENAME}"')
    expect(body).toContain('${OrIfNot} ${FileExists} "$R1\\${APP_EXECUTABLE_FILENAME}"')
    expect(body).toContain('${OrIfNot} ${FileExists} "$R3"')
    expect(body).toContain('SetErrorLevel 4')
    expect(body).toContain('SetErrorLevel 5')
    expect(body).toContain('ReadRegStr $R4 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation')
    expect(body).not.toMatch(/\bReturn\b/)
  })

  it('moves the prior uninstaller working directory to TEMP without changing AppData semantics', () => {
    const body = macroBody('customUnInit')

    expect(body.indexOf('!insertmacro customCheckAppRunning')).toBeLessThan(body.indexOf('SetOutPath "$TEMP"'))
    expect(installerInclude).not.toMatch(/RMDir\s+\/r\s+"?\$APPDATA|--delete-app-data/i)
    expect(readFileSync(join(desktopRoot, 'electron-builder.yml'), 'utf8')).toMatch(
      /^\s*deleteAppDataOnUninstall:\s*false\s*$/m,
    )
  })

  it('protects embedded-uninstaller CRC and preserves the one HKCU Run lifecycle', () => {
    expect(installerInclude).toContain('!define /ifndef MUI_UNICON "${MUI_ICON}"')
    expect(installerInclude).toContain('!if "${MUI_ICON}" != "${MUI_UNICON}"')
    expect(installerInclude.match(/^\s*WriteRegStr HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/gm)).toHaveLength(1)
    expect(installerInclude.match(/^\s*DeleteRegValue HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/gm)).toHaveLength(1)
    expect(installerInclude.match(/^\s*DeleteRegValue HKCU /gm)).toHaveLength(5)
    expect(installerInclude.match(/^\s*DeleteRegValue HKCU "\$\{ESHOP_NETWORK_ADDON_MARKER_KEY\}" Pending\w+/gm)).toHaveLength(4)
    expect(installerInclude).toContain('"${ESHOP_DESKTOP_AUTOSTART_VALUE}"')
  })

  it('verifies outer and embedded NSIS CRCs and rejects mutations', async () => {
    const verifier = await import(pathToFileURL(resolve(verifierPath)).href) as NsisVerifier
    expect(verifier.crc32(Buffer.from('123456789'))).toBe(0xcbf43926)

    const uninstaller = createNsisBinary(verifier.crc32, 1)
    const installer = createNsisBinary(verifier.crc32, 0, [uninstaller])
    const inspected = verifier.inspectNsisInstaller(installer)
    expect(inspected.installer.flags).toBe(0)
    expect(inspected.uninstaller.flags).toBe(1)

    const corruptedOuter = Buffer.from(installer)
    corruptedOuter[corruptedOuter.length - 1] ^= 0xff
    expect(() => verifier.inspectNsisInstaller(corruptedOuter)).toThrow('DESKTOP_INSTALLER_NSIS_CRC_MISMATCH')

    const corruptedInner = Buffer.from(uninstaller)
    corruptedInner[corruptedInner.length - 1] ^= 0xff
    const installerWithCorruptedInner = createNsisBinary(verifier.crc32, 0, [corruptedInner])
    expect(() => verifier.inspectNsisInstaller(installerWithCorruptedInner)).toThrow(
      'DESKTOP_INSTALLER_NSIS_CRC_MISMATCH',
    )
  })

  it('keeps the integrity verifier read-only and specific to one embedded uninstaller', () => {
    expect(verifierSource).toMatch(/uninstallers\.length !== 1/)
    expect(verifierSource).toMatch(/DESKTOP_INSTALLER_NSIS_CRC_MISMATCH/)
    expect(verifierSource).not.toMatch(/writeFile|chmod|rename|unlink|rmSync|spawn|execFile|taskkill/i)
  })
})
```


## Complete Product file: desktop/tests/single-installer-packaging.test.ts
Raw SHA-256 `c0cab1647b9ee928d7bd4a032d4a22538c61e164fb4334f8584bfd0088f73d5b`.

```typescript
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..')
const read = (file: string) => readFileSync(join(root, file), 'utf8')

describe('single installer packaging contract', () => {
  it('embeds the exact Add-on payload and keeps merchant delivery single-package', () => {
    const config = read('electron-builder.yml')
    const installer = read('build/installer.nsh')
    const contract = read('scripts/single-installer-contract.mjs')
    expect(config).toContain('to: network-print-addon')
    expect(config).toContain('E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe')
    expect(installer).toContain('ExecWait \'"$PLUGINSDIR\\eshop-network-addon-preflight.exe" /S\' $R0')
    expect(installer).toContain('ExecWait \'"${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts\' $R6')
    expect(installer).toContain('The managed Network Print Add-on shortcut contract could not be verified or repaired. Stopping.')
    expect(installer).toContain('SetErrorLevel 35')
    expect(installer).toContain('!insertmacro eshopVerifyManagedAddonLifecycle')
    expect(installer).toContain('The managed Network Print Add-on lifecycle artifacts are incomplete. Stopping.')
    expect(installer).toContain('$DESKTOP\\店小二收银.lnk')
    expect(installer).toContain('$SMPROGRAMS\\店小二\\管理与维护\\Network 打印设置.lnk')
    expect(installer).toContain('$SMPROGRAMS\\店小二\\Desktop 门店绑定.lnk')
    expect(installer).toContain('$SMPROGRAMS\\店小二\\卸载 Network Print.lnk')
    expect(installer).toContain('ESHOP_NETWORK_ADDON_MARKER_KEY')
    expect(installer).toContain('ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY')
    expect(installer).toContain('ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY')
    expect(installer).toContain('ESHOP_NETWORK_ADDON_VERSION')
    expect(installer).toContain('The installed Network Print Add-on version is not compatible. Stopping.')
    expect(installer).toContain('An independently installed Network Print Add-on cannot be adopted. Stopping.')
    expect(installer).toContain('ESHOP_NETWORK_ADDON_UNINSTALLER')
    expect(installer).toContain('ExecWait \'"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /S\' $R2')
    expect(installer).toContain('!insertmacro eshopRequestManagedAddonExit ${id}')
    expect(installer).toContain('The managed Network Print Add-on did not exit safely before timeout. Stopping.')
    expect(installer).toContain('The managed Network Print Add-on executable is missing. Stopping.')
    const install = installer.split('!macro eshopPrepareNetworkAddon\n')[1].split('!macroend')[0]
    expect(install.indexOf('!insertmacro eshopVerifyManagedAddonLifecycle')).toBeGreaterThan(
      install.indexOf('ExecWait \'"$PLUGINSDIR\\eshop-network-addon-preflight.exe" /S\' $R0'),
    )
    expect(install.indexOf('ExecWait \'"${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts\' $R6')).toBeGreaterThan(
      install.indexOf('ExecWait \'"$PLUGINSDIR\\eshop-network-addon-preflight.exe" /S\' $R0'),
    )
    expect(install.indexOf('ExecWait \'"${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts\' $R6')).toBeLessThan(
      install.indexOf('!insertmacro eshopVerifyManagedAddonLifecycle'),
    )
    expect(install.indexOf('!insertmacro eshopVerifyManagedAddonLifecycle')).toBeLessThan(
      install.indexOf('WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed" "true"'),
    )
    expect(installer).toContain('${IfNot} ${isUpdated}')
    const init = installer.split('!macro customInit\n')[1].split('!macroend')[0]
    const running = installer.split('!macro customCheckAppRunning\n')[1].split('!macroend')[0]
    const uninit = installer.split('!macro customUnInit\n')[1].split('!macroend')[0]
    expect(init).not.toContain('!insertmacro eshopCheckNetworkAddonInstallState')
    expect(running.indexOf('!insertmacro eshopCheckNetworkAddonInstallState')).toBeGreaterThan(
      running.indexOf('!insertmacro eshopCheckNetworkAddonProcess'),
    )
    expect(running.indexOf('!insertmacro eshopCheckNetworkAddonInstallState')).toBeGreaterThan(
      running.indexOf('  ${EndIf}\n\n  !ifndef BUILD_UNINSTALLER'),
    )
    expect(running.indexOf('!insertmacro eshopCheckNetworkAddonInstallState')).toBeLessThan(
      running.indexOf('!insertmacro eshopUninstallPriorVersion'),
    )
    expect(running).toContain('${If} $eshopDesktopInstallerPhase == "install"')
    expect(uninit.indexOf('!insertmacro eshopUninstallCurrentUserAddon')).toBeLessThan(
      uninit.indexOf('SetOutPath "$TEMP"'),
    )
    expect(installer).toMatch(/\$\{IfNot\} \$\{isUpdated\}[\s\S]*?DeleteRegKey HKCU "\$\{ESHOP_NETWORK_ADDON_MARKER_KEY\}"/)
    expect(contract).not.toContain('adc273c99a823d6dd640aa40bca6e385d0f651c7a10248e7471d508fadbf5456')
    expect(contract).not.toContain('304a341f43fa633ce70699917c12bade0ff9aa19')
    expect(contract).toContain("merchantDelivery: 'single-desktop-installer'")
    expect(contract).toContain("PRODUCT_CANDIDATE_COMMIT = '60209a74ab036bddeaf6279c062a769a4ea2db77'")
    expect(contract).toContain("GOVERNANCE_HEAD_COMMIT = 'e4563bbf0dd0e61606dcd6bcb37cc83862abdb30'")
  })

  it('fails closed for independent merchant Add-on delivery claims', () => {
    const contract = read('scripts/single-installer-contract.mjs')
    const verifier = read('scripts/verify-single-installer.mjs')
    expect(contract).toContain("releaseReady: false")
    expect(verifier).toContain('SINGLE_INSTALLER_EMBEDDED_ADDON_HASH_MISMATCH')
    expect(verifier).toContain('SINGLE_INSTALLER_ADDON_RESOURCE_MISSING')
    expect(verifier).toContain('embedded.desktopSourceCommit !== sourceCommit')
    expect(verifier).toContain('SINGLE_INSTALLER_BINDING_REQUIRED')
    expect(verifier).toContain('SINGLE_INSTALLER_BINDING_MISMATCH')
    expect(verifier).toContain('embedded.addon?.sourceCommit !== GOVERNANCE_HEAD_COMMIT')
    expect(verifier).toContain('embedded.productCandidateCommit !== PRODUCT_CANDIDATE_COMMIT')
    expect(verifier).toContain('embedded.governanceHeadCommit !== GOVERNANCE_HEAD_COMMIT')
    expect(contract).toContain('SINGLE_INSTALLER_GOVERNANCE_SOURCE_MISMATCH')
  })
})
```


## Exact P2 implementation and test delta cc0ef52a42aa193284260c072c8d470a27ba4c73 → 03491093338d69d13dec694f51f9839e7f60ac30
The newly added windows-installer-user-recovery.test.ts has no baseline file: its complete source above is the entire addition. It is not duplicated below. This is the exact delta of all existing P2 source/tests.
Raw SHA256 `fe40ec50aaf4b486d0d8fa611f162a87bff77812c3010f48ce3af3f93573313a`.

```diff
diff --git a/desktop/build/installer.nsh b/desktop/build/installer.nsh
index ceefa13f34c961c6a1a4a5b562e03a034be61954..d09ad8e2b610ce0c09d893d9edd9871f7a5dbdda 100644
--- a/desktop/build/installer.nsh
+++ b/desktop/build/installer.nsh
@@ -27,6 +27,94 @@
 !define ESHOP_NETWORK_ADDON_MARKER_KEY "Software\E-Shop\Desktop\NetworkPrintAddon"
 !define ESHOP_NETWORK_ADDON_VERSION "0.1.0-commercial-rc.10"
 
+Var /GLOBAL eshopInteractiveUserVerified
+
+; A shell-context switch does not change HKCU or the process token. Only the
+; actual interactive user's token may own the per-user Add-on and Run value.
+; Refuse missing shells, another session, another account and unreadable tokens.
+!macro eshopInteractiveUserFunction prefix
+Function ${prefix}eshopCheckInteractiveUser
+  System::Store S
+  StrCpy $eshopInteractiveUserVerified "0"
+  StrCpy $0 0
+  StrCpy $1 0
+  StrCpy $2 0
+  StrCpy $3 0
+  StrCpy $5 0
+  System::Call 'user32::GetShellWindow() p.r6'
+  StrCmp $6 0 eshopUserDone
+  System::Call 'user32::GetWindowThreadProcessId(p r6, *i.r7) i.r8'
+  StrCmp $8 0 eshopUserDone
+  StrCmp $7 0 eshopUserDone
+  System::Call 'kernel32::ProcessIdToSessionId(i r7, *i.r4) i.r8'
+  StrCmp $8 0 eshopUserDone
+  System::Call 'kernel32::GetCurrentProcessId() i.r8'
+  System::Call 'kernel32::ProcessIdToSessionId(i r8, *i.r9) i.r8'
+  StrCmp $8 0 eshopUserDone
+  StrCmp $4 $9 0 eshopUserDone
+  System::Call 'kernel32::WTSGetActiveConsoleSessionId() i.r8'
+  StrCmp $8 -1 eshopUserDone
+  StrCmp $4 $8 0 eshopUserDone
+  System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r7) p.r0'
+  StrCmp $0 0 eshopUserDone
+  System::Call 'advapi32::OpenProcessToken(p r0, i 8, *p.r1) i.r8'
+  StrCmp $8 0 eshopUserDone
+  System::Alloc 256
+  Pop $2
+  StrCmp $2 0 eshopUserDone
+  System::Alloc 256
+  Pop $3
+  StrCmp $3 0 eshopUserDone
+  System::Call 'advapi32::GetTokenInformation(p r1, i 1, p r2, i 256, *i.r9) i.r8'
+  StrCmp $8 0 eshopUserDone
+  System::Call 'kernel32::GetCurrentProcess() p.r4'
+  System::Call 'advapi32::OpenProcessToken(p r4, i 8, *p.r5) i.r8'
+  StrCmp $8 0 eshopUserDone
+  System::Call 'advapi32::GetTokenInformation(p r5, i 1, p r3, i 256, *i.r9) i.r8'
+  StrCmp $8 0 eshopUserDone
+  System::Call '*$2(p.r6)'
+  System::Call '*$3(p.r7)'
+  System::Call 'advapi32::IsValidSid(p r6) i.r8'
+  StrCmp $8 0 eshopUserDone
+  System::Call 'advapi32::IsValidSid(p r7) i.r8'
+  StrCmp $8 0 eshopUserDone
+  System::Call 'advapi32::EqualSid(p r6, p r7) i.r8'
+  StrCmp $8 0 eshopUserDone
+  StrCpy $eshopInteractiveUserVerified "1"
+  eshopUserDone:
+  ${If} $5 != 0
+    System::Call 'kernel32::CloseHandle(p r5)'
+  ${EndIf}
+  ${If} $1 != 0
+    System::Call 'kernel32::CloseHandle(p r1)'
+  ${EndIf}
+  ${If} $0 != 0
+    System::Call 'kernel32::CloseHandle(p r0)'
+  ${EndIf}
+  System::Free $2
+  System::Free $3
+  System::Store L
+FunctionEnd
+!macroend
+!ifdef BUILD_UNINSTALLER
+  !insertmacro eshopInteractiveUserFunction "un."
+!else
+  !insertmacro eshopInteractiveUserFunction ""
+!endif
+
+!macro eshopVerifyInteractiveUser
+  !ifdef BUILD_UNINSTALLER
+    Call un.eshopCheckInteractiveUser
+  !else
+    Call eshopCheckInteractiveUser
+  !endif
+  ${If} $eshopInteractiveUserVerified != "1"
+    DetailPrint "Installer account must match the interactive Windows user. Installation stopped."
+    SetErrorLevel 36
+    Quit
+  ${EndIf}
+!macroend
+
 !macro eshopRestoreDesktopContext
   ${If} $installMode == "all"
     SetShellVarContext all
@@ -39,6 +127,7 @@
 !macroend
 
 !macro eshopVerifyInstallContext
+  !insertmacro eshopVerifyInteractiveUser
   ; initMultiUser owns mode selection and normal Windows elevation. Never
   ; migrate an existing installation to another hive, even via CLI switches.
   ReadRegStr $R5 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
@@ -56,6 +145,11 @@
   ${EndIf}
 
   ${If} $installMode == "all"
+    ${IfNot} ${UAC_IsAdmin}
+      DetailPrint "Start this installer already elevated as the same interactive Windows account."
+      SetErrorLevel 8
+      Quit
+    ${EndIf}
     SetShellVarContext all
     ${If} $R5 != ""
     ${OrIf} $R6 != ""
@@ -107,6 +201,8 @@
 !ifndef BUILD_UNINSTALLER
 Var /GLOBAL eshopDesktopInstallerPhase
 Var /GLOBAL eshopPriorUninstallHandled
+Var /GLOBAL eshopAddonPrepared
+Var /GLOBAL eshopInstallerSha256
 
 ; The custom include is expanded before electron-builder's installUtil.nsh, so
 ; its GetInQuotes helper is not available to customInit. Keep a private,
@@ -253,7 +349,7 @@ FunctionEnd
       SetErrorLevel 27
       Quit
     ${EndIf}
-    IntCmp $R3 120 eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitSleep_${ESHOP_MANAGED_ADDON_EXIT_ID}
+    IntCmp $R3 120 eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitSleep_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID}
   eshopNetworkAddonExitSleep_${ESHOP_MANAGED_ADDON_EXIT_ID}:
     Sleep 250
     IntOp $R3 $R3 + 1
@@ -272,15 +368,24 @@ FunctionEnd
   !undef ESHOP_MANAGED_ADDON_EXIT_ID
 !macroend
 
-!macro eshopCheckNetworkAddonProcess
+!macro eshopCheckNetworkAddonProcess id
   ; Run before any Desktop predecessor handoff or Desktop file removal. A
   ; verified managed resident is asked to drain and exit; every other process
   ; state fails closed before files or registrations can be replaced.
-  !insertmacro eshopRequestManagedAddonExit ${__LINE__}
+  !insertmacro eshopRequestManagedAddonExit ${id}
 !macroend
 
 !macro eshopCheckNetworkAddonInstallState
-  !insertmacro eshopCheckNetworkAddonProcess
+  ; Recovery belongs to these exact outer installer bytes, including its
+  ; embedded dependency, not merely a reused version string or local marker.
+  ${StdUtils.HashFile} $eshopInstallerSha256 "SHA2-256" "$EXEPATH"
+  StrLen $R7 $eshopInstallerSha256
+  ${If} $R7 != 64
+    DetailPrint "The installer recovery identity could not be verified. Stopping."
+    SetErrorLevel 41
+    Quit
+  ${EndIf}
+  !insertmacro eshopCheckNetworkAddonProcess state
   ; Mirror the Add-on installer's fail-closed identity checks before the
   ; Desktop predecessor can be removed. An unrelated machine-wide install or
   ; malformed current-user install must never be silently replaced.
@@ -293,6 +398,37 @@ FunctionEnd
   ReadRegStr $R4 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" InstallLocation
   ReadRegStr $R5 HKCU "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" UninstallString
   ReadRegStr $R6 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
+  ReadRegStr $R7 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion
+  ${If} $R7 != ""
+    ReadRegStr $R8 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath
+    ReadRegStr $R9 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode
+    ${If} $R7 != "${ESHOP_NETWORK_ADDON_VERSION}"
+    ${OrIf} $R8 != "$INSTDIR"
+    ${OrIf} $R9 != "$installMode"
+      DetailPrint "A different installer recovery is pending. Nothing was replaced."
+      SetErrorLevel 40
+      Quit
+    ${EndIf}
+    ReadRegStr $R8 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256
+    ${If} $R8 != "$eshopInstallerSha256"
+      DetailPrint "Recovery requires the exact original installer file. Nothing was replaced."
+      SetErrorLevel 40
+      Quit
+    ${EndIf}
+    ; Retry only our fixed embedded installer, never an arbitrary registered
+    ; command. Its own fail-closed partial-install checks remain authoritative.
+    ${If} $R4 != ""
+    ${AndIf} $R4 != "${ESHOP_NETWORK_ADDON_ROOT}"
+      SetErrorLevel 29
+      Quit
+    ${EndIf}
+    ${If} $R5 != ""
+    ${AndIf} $R5 != '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /currentuser'
+      SetErrorLevel 29
+      Quit
+    ${EndIf}
+    Goto eshopNetworkAddonStateChecked
+  ${EndIf}
   ${If} $R4 != ""
   ${OrIf} $R5 != ""
     ${If} $R6 != "true"
@@ -338,7 +474,7 @@ FunctionEnd
       SetErrorLevel 25
       Quit
     ${EndIf}
-    !insertmacro eshopCheckNetworkAddonProcess
+    !insertmacro eshopCheckNetworkAddonProcess uninstall
     IfFileExists "${ESHOP_NETWORK_ADDON_UNINSTALLER}" 0 eshopNetworkAddonUninstallerMissingPreflight
     ClearErrors
     ExecWait '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /S' $R2
@@ -428,6 +564,9 @@ FunctionEnd
       !insertmacro eshopVerifyInstallContext
       SetShellVarContext current
       !insertmacro eshopCheckNetworkAddonInstallState
+      ${If} $eshopAddonPrepared != "1"
+        !insertmacro eshopPrepareNetworkAddon
+      ${EndIf}
       !insertmacro eshopRestoreDesktopContext
     ${EndIf}
     ${If} $eshopDesktopInstallerPhase == "install"
@@ -438,6 +577,13 @@ FunctionEnd
 !macroend
 
 !macro customInit
+  ; Builder skips the section process/predecessor check in an elevated inner
+  ; instance. Do not let that path bypass our pre-removal dependency gate.
+  ${If} ${UAC_IsInnerInstance}
+    DetailPrint "Restart the installer already elevated as the same interactive Windows account."
+    SetErrorLevel 37
+    Quit
+  ${EndIf}
   !insertmacro eshopVerifyInstallContext
   StrCpy $eshopDesktopInstallerPhase "init"
   !insertmacro customCheckAppRunning
@@ -467,10 +613,10 @@ FunctionEnd
   SetOutPath "$TEMP"
 !macroend
 
-!macro customInstall
+!macro eshopPrepareNetworkAddon
   SetShellVarContext current
-  ; The merchant-facing package owns the Add-on install. The Add-on remains a
-  ; separate runtime process and retains its own state/lifecycle implementation.
+  ; All fallible Add-on work precedes the Desktop predecessor handoff. The
+  ; existing Desktop and its user data are retained on any dependency failure.
   ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed"
   ReadRegStr $R2 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Version"
   ${If} $R1 == "true"
@@ -479,12 +625,24 @@ FunctionEnd
     SetErrorLevel 24
     Quit
   ${EndIf}
-  IfFileExists "${ESHOP_NETWORK_ADDON_INSTALLER}" 0 eshopNetworkAddonInstallerMissing
+  InitPluginsDir
+  SetOutPath "$PLUGINSDIR"
+  File /oname=eshop-network-addon-preflight.exe "${BUILD_RESOURCES_DIR}\network-print-addon\E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
+  SetOutPath "$TEMP"
+  ClearErrors
+  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion "${ESHOP_NETWORK_ADDON_VERSION}"
+  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath "$INSTDIR"
+  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode "$installMode"
+  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256 "$eshopInstallerSha256"
+  ${If} ${Errors}
+    SetErrorLevel 39
+    Quit
+  ${EndIf}
   ClearErrors
-  ExecWait '"${ESHOP_NETWORK_ADDON_INSTALLER}" /S' $R0
+  ExecWait '"$PLUGINSDIR\eshop-network-addon-preflight.exe" /S' $R0
   ${If} ${Errors}
   ${OrIf} $R0 != 0
-    DetailPrint "The bundled Network Print Add-on installer failed with exit code $R0. Stopping."
+    DetailPrint "The Add-on install failed. Desktop was not replaced. Retry this same installer to repair the dependency before using Desktop."
     SetErrorLevel 20
     Quit
   ${EndIf}
@@ -502,17 +660,42 @@ FunctionEnd
   ${EndIf}
   ; /S must leave no resident process behind. Re-check the same managed
   ; lifecycle boundary before accepting registration and runtime artifacts.
-  !insertmacro eshopCheckNetworkAddonProcess
+  !insertmacro eshopCheckNetworkAddonProcess prepared
   !insertmacro eshopVerifyManagedAddonLifecycle
-  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed" "true"
+  ClearErrors
   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Version" "${ESHOP_NETWORK_ADDON_VERSION}"
+  ${If} ${Errors}
+    SetErrorLevel 39
+    Quit
+  ${EndIf}
+  WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed" "true"
+  ${If} ${Errors}
+    SetErrorLevel 39
+    Quit
+  ${EndIf}
+  StrCpy $eshopAddonPrepared "1"
+!macroend
+
+!macro customInstall
+  !insertmacro eshopVerifyInteractiveUser
+  ${If} $eshopAddonPrepared != "1"
+    DetailPrint "The pre-removal Add-on preparation was not completed. Stopping."
+    SetErrorLevel 38
+    Quit
+  ${EndIf}
+  SetShellVarContext current
+  ClearErrors
   WriteRegStr HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
-  Goto eshopNetworkAddonInstallDone
-  eshopNetworkAddonInstallerMissing:
-    DetailPrint "The bundled Network Print Add-on payload is missing. Stopping."
-    SetErrorLevel 21
+  ${If} ${Errors}
+    ; Pending recovery is retained: an installer retry must verify the same
+    ; dependency before another predecessor handoff, never a success flag.
+    SetErrorLevel 39
     Quit
-  eshopNetworkAddonInstallDone:
+  ${EndIf}
+  DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion
+  DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath
+  DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode
+  DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256
   !insertmacro eshopRestoreDesktopContext
 !macroend
 
diff --git a/desktop/tests/single-installer-packaging.test.ts b/desktop/tests/single-installer-packaging.test.ts
index 9b646fce3d4712913e17dcd4ded41757b7cb8548..9b38eba623408ba221aad99546c7806d6271f360 100644
--- a/desktop/tests/single-installer-packaging.test.ts
+++ b/desktop/tests/single-installer-packaging.test.ts
@@ -12,7 +12,7 @@ describe('single installer packaging contract', () => {
     const contract = read('scripts/single-installer-contract.mjs')
     expect(config).toContain('to: network-print-addon')
     expect(config).toContain('E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe')
-    expect(installer).toContain('ExecWait \'"${ESHOP_NETWORK_ADDON_INSTALLER}" /S\' $R0')
+    expect(installer).toContain('ExecWait \'"$PLUGINSDIR\\eshop-network-addon-preflight.exe" /S\' $R0')
     expect(installer).toContain('ExecWait \'"${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts\' $R6')
     expect(installer).toContain('The managed Network Print Add-on shortcut contract could not be verified or repaired. Stopping.')
     expect(installer).toContain('SetErrorLevel 35')
@@ -30,15 +30,15 @@ describe('single installer packaging contract', () => {
     expect(installer).toContain('An independently installed Network Print Add-on cannot be adopted. Stopping.')
     expect(installer).toContain('ESHOP_NETWORK_ADDON_UNINSTALLER')
     expect(installer).toContain('ExecWait \'"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /S\' $R2')
-    expect(installer).toContain('!insertmacro eshopRequestManagedAddonExit ${__LINE__}')
+    expect(installer).toContain('!insertmacro eshopRequestManagedAddonExit ${id}')
     expect(installer).toContain('The managed Network Print Add-on did not exit safely before timeout. Stopping.')
     expect(installer).toContain('The managed Network Print Add-on executable is missing. Stopping.')
-    const install = installer.split('!macro customInstall\n')[1].split('!macroend')[0]
+    const install = installer.split('!macro eshopPrepareNetworkAddon\n')[1].split('!macroend')[0]
     expect(install.indexOf('!insertmacro eshopVerifyManagedAddonLifecycle')).toBeGreaterThan(
-      install.indexOf('ExecWait \'"${ESHOP_NETWORK_ADDON_INSTALLER}" /S\' $R0'),
+      install.indexOf('ExecWait \'"$PLUGINSDIR\\eshop-network-addon-preflight.exe" /S\' $R0'),
     )
     expect(install.indexOf('ExecWait \'"${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts\' $R6')).toBeGreaterThan(
-      install.indexOf('ExecWait \'"${ESHOP_NETWORK_ADDON_INSTALLER}" /S\' $R0'),
+      install.indexOf('ExecWait \'"$PLUGINSDIR\\eshop-network-addon-preflight.exe" /S\' $R0'),
     )
     expect(install.indexOf('ExecWait \'"${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts\' $R6')).toBeLessThan(
       install.indexOf('!insertmacro eshopVerifyManagedAddonLifecycle'),
@@ -61,7 +61,7 @@ describe('single installer packaging contract', () => {
       running.indexOf('!insertmacro eshopUninstallPriorVersion'),
     )
     expect(running).toContain('${If} $eshopDesktopInstallerPhase == "install"')
-    expect(uninit.indexOf('!insertmacro eshopPrepareManagedAddonUninstall')).toBeLessThan(
+    expect(uninit.indexOf('!insertmacro eshopUninstallCurrentUserAddon')).toBeLessThan(
       uninit.indexOf('SetOutPath "$TEMP"'),
     )
     expect(installer).toMatch(/\$\{IfNot\} \$\{isUpdated\}[\s\S]*?DeleteRegKey HKCU "\$\{ESHOP_NETWORK_ADDON_MARKER_KEY\}"/)
diff --git a/desktop/tests/windows-autostart-installer.test.ts b/desktop/tests/windows-autostart-installer.test.ts
index ef6c30a41ccbd56cdc27022557e667b1d4a6e4a5..a30255056222cd6ebe18bd4901388eb91b18548f 100644
--- a/desktop/tests/windows-autostart-installer.test.ts
+++ b/desktop/tests/windows-autostart-installer.test.ts
@@ -55,11 +55,18 @@ describe('ES-DESKTOP-AUTOSTART-01 Windows installer registration', () => {
   })
 
   it('deletes the exact registration during uninstall', () => {
-    const deletes = matchingLines(/^DeleteRegValue\b/)
+    const deletes = matchingLines(/^DeleteRegValue HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/)
 
     expect(deletes).toEqual([
       'DeleteRegValue HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"',
     ])
+    expect(matchingLines(/^DeleteRegValue\b/)).toEqual([
+      'DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion',
+      'DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath',
+      'DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode',
+      'DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256',
+      'DeleteRegValue HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"',
+    ])
   })
 
   it('does not add an alternate startup system or Activation-bypass argument', () => {
diff --git a/desktop/tests/windows-installer-allusers.test.ts b/desktop/tests/windows-installer-allusers.test.ts
index 7b64b01f465922a7ac30af47a4955c6baaac9abd..2b2d893f9a9dd25fdd93f6e9236a28afe40bf739 100644
--- a/desktop/tests/windows-installer-allusers.test.ts
+++ b/desktop/tests/windows-installer-allusers.test.ts
@@ -24,7 +24,7 @@ describe('ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract', () =>
       expect(body(hook)).not.toContain('SetShellVarContext current')
     }
     const guard = body('eshopVerifyInstallContext')
-    expect(guard).toContain('${If} $installMode == "all"\n    SetShellVarContext all')
+    expect(guard).toMatch(/\$installMode == "all"[\s\S]*?\$\{IfNot\} \$\{UAC_IsAdmin\}[\s\S]*?SetErrorLevel 8[\s\S]*?SetShellVarContext all/)
     expect(guard).toContain('${ElseIf} $installMode == "CurrentUser"\n    SetShellVarContext current')
     expect(guard).not.toMatch(/StrCpy\s+\$installMode|WriteReg|DeleteReg/)
   })
@@ -88,7 +88,8 @@ describe('ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract', () =>
 
   it('keeps the sole HKCU autorun lifecycle and refuses an existing machine autorun duplicate', () => {
     expect(source.match(/^\s*WriteRegStr HKCU \"\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}/gm)).toHaveLength(1)
-    expect(source.match(/^\s*DeleteRegValue HKCU /gm)).toHaveLength(1)
+    expect(source.match(/^\s*DeleteRegValue HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/gm)).toHaveLength(1)
+    expect(source.match(/^\s*DeleteRegValue HKCU /gm)).toHaveLength(5)
     expect(body('eshopVerifyInstallContext')).toContain('ReadRegStr $R9 HKLM "${ESHOP_DESKTOP_AUTOSTART_KEY}"')
     expect(source).not.toMatch(/(?:WriteReg\w*|DeleteReg\w*)\s+HKLM\b/i)
     const instructions = source.split('\n').filter((line) => !line.trimStart().startsWith(';')).join('\n')
diff --git a/desktop/tests/windows-installer-upgrade-lifecycle.test.ts b/desktop/tests/windows-installer-upgrade-lifecycle.test.ts
index e3b9c99f5656a20687206c359186e1ac73e5266e..775491abcd772c88c9e0881cabd537b83c46971f 100644
--- a/desktop/tests/windows-installer-upgrade-lifecycle.test.ts
+++ b/desktop/tests/windows-installer-upgrade-lifecycle.test.ts
@@ -167,7 +167,9 @@ describe('ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01', () => {
     expect(installerInclude).toContain('!define /ifndef MUI_UNICON "${MUI_ICON}"')
     expect(installerInclude).toContain('!if "${MUI_ICON}" != "${MUI_UNICON}"')
     expect(installerInclude.match(/^\s*WriteRegStr HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/gm)).toHaveLength(1)
-    expect(installerInclude.match(/^\s*DeleteRegValue HKCU /gm)).toHaveLength(1)
+    expect(installerInclude.match(/^\s*DeleteRegValue HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/gm)).toHaveLength(1)
+    expect(installerInclude.match(/^\s*DeleteRegValue HKCU /gm)).toHaveLength(5)
+    expect(installerInclude.match(/^\s*DeleteRegValue HKCU "\$\{ESHOP_NETWORK_ADDON_MARKER_KEY\}" Pending\w+/gm)).toHaveLength(4)
     expect(installerInclude).toContain('"${ESHOP_DESKTOP_AUTOSTART_VALUE}"')
   })
 
```

## Unchanged child installer context: e-shop-tray/network-addon/installer.nsh
Raw SHA-256 `82d9505545ee64b819f62edb229063e44657a1999e532cf4aacfd0feb231c746`.

```nsis
; Independent current-user installation. Runtime state lives outside $INSTDIR:
; $APPDATA\E-Shop-Network-Print-Addon\state. Never remove or migrate that state.
; Manual installer updates only; the operator must first exit the Add-on safely.

!define /ifndef MUI_ICON "${NSISDIR}\Contrib\Graphics\Icons\modern-install.ico"
!define /ifndef MUI_UNICON "${MUI_ICON}"
!if "${MUI_ICON}" != "${MUI_UNICON}"
  !error "Network Add-on requires matching installer/uninstaller icons"
!endif

!macro customCheckAppRunning
  ; Also called by un.onInit, including silent upgrade/uninstall. Only 603 is
  ; verified absence; enumeration failure must never trigger file replacement.
  nsProcess::_FindProcess /NOUNLOAD "E-Shop-Network-Print-Addon.exe"
  Pop $R0
  ${If} $R0 == 0
    DetailPrint "Exit E-Shop Network Print Add-on safely before continuing."
    IfSilent +2 0
      MessageBox MB_OK|MB_ICONSTOP "Exit E-Shop Network Print Add-on safely, then retry."
    SetErrorLevel 2
    Quit
  ${ElseIf} $R0 != 603
    DetailPrint "Unable to verify whether the Add-on is running. Stopping."
    SetErrorLevel 3
    Quit
  ${EndIf}
!macroend

!macro addonCheckArguments
  ${If} ${isForAllUsers}
    SetErrorLevel 4
    Quit
  ${EndIf}
  ${If} ${isForceRun}
    SetErrorLevel 4
    Quit
  ${EndIf}
  ; Also reject the builder's explicit data-deletion override on uninstall.
  ${If} ${isDeleteAppData}
    SetErrorLevel 4
    Quit
  ${EndIf}
  ${StdUtils.GetParameter} $R0 "D" ""
  ${If} $R0 != ""
    SetErrorLevel 4
    Quit
  ${EndIf}
!macroend

!macro customInit
  !insertmacro addonCheckArguments
  SetShellVarContext current
  ReadRegStr $R0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $R0 != ""
    SetErrorLevel 4
    Quit
  ${EndIf}
  ReadRegStr $R0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
  ${If} $R0 != ""
  ${AndIf} $R0 != "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
    SetErrorLevel 4
    Quit
  ${EndIf}
  ; A legacy uninstaller must receive --keep-shortcuts before it runs. Do not
  ; invent missing registration or delete a same-name user link to repair it.
  ReadRegStr $R1 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
  ${If} $R0 != ""
  ${OrIf} $R1 != ""
    ReadRegStr $R2 HKCU "${INSTALL_REGISTRY_KEY}" KeepShortcuts
    ${If} $R0 != "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
    ${OrIf} $R1 == ""
    ${OrIf} $R2 != "true"
      DetailPrint "Existing shortcut ownership cannot be preserved. Installation stopped."
      IfSilent +2 0
        MessageBox MB_OK|MB_ICONSTOP "Existing shortcut ownership cannot be preserved. Installation stopped; keep all existing files and contact support."
      SetErrorLevel 5
      Quit
    ${EndIf}
    IfFileExists "$R0\E-Shop-Network-Print-Addon.exe" +6 0
      DetailPrint "Existing Network program is missing. Installation stopped."
      IfSilent +2 0
        MessageBox MB_OK|MB_ICONSTOP "Existing Network program is missing. Installation stopped to preserve shortcuts and history."
      SetErrorLevel 5
      Quit
  ${EndIf}
  StrCpy $installMode CurrentUser
  StrCpy $INSTDIR "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
  !insertmacro customCheckAppRunning
!macroend

!macro customUnInit
  !insertmacro addonCheckArguments
  SetShellVarContext current
  ${If} $INSTDIR != "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
    SetErrorLevel 4
    Quit
  ${EndIf}
  StrCpy $installMode CurrentUser
  !insertmacro customCheckAppRunning
  ; Run before builder removes $INSTDIR. This mode never initializes binding,
  ; a printing profile, journal, renderer or polling. Upgrades retain links.
  ${IfNot} ${isUpdated}
    ClearErrors
    ExecWait '"$INSTDIR\E-Shop-Network-Print-Addon.exe" --uninstall-shortcuts' $R0
    ${If} ${Errors}
    ${OrIf} $R0 != 0
      DetailPrint "Shortcut restore could not be verified. Uninstall stopped."
      IfSilent +2 0
        MessageBox MB_OK|MB_ICONSTOP "Shortcut restore could not be verified. Uninstall stopped; no print history was removed."
      SetErrorLevel 6
      Quit
    ${EndIf}
  ${EndIf}
  ; Release the install directory handle before builder's ordinary removal.
  SetOutPath "$TEMP"
!macroend

!macro customInstall
  ; Owned entry creation and per-object explicit legacy ownership confirmation.
  ; Silent installs retain unconfirmed files. No printing Agent starts here.
  ClearErrors
  ${If} ${Silent}
    ExecWait '"$INSTDIR\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts' $R0
  ${Else}
    ExecWait '"$INSTDIR\E-Shop-Network-Print-Addon.exe" --install-shortcuts' $R0
  ${EndIf}
  ${If} ${Errors}
  ${OrIf} $R0 != 0
    DetailPrint "Network Print installed; required entry setup incomplete."
    IfSilent +2 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "Network Print is installed, but a required entry is incomplete. Open E-Shop-Network-Print-Addon.exe from the installation folder if the Start Menu management entry is unavailable. Existing files and print history were preserved. The old public Desktop E-Shop shortcut is not changed automatically and is only an informational manual-cleanup item."
    SetErrorLevel 7
    ; builder's following quitSuccess resets the result to zero. Stop here so
    ; an incomplete shortcut setup cannot be reported as a successful install.
    Quit
  ${EndIf}
!macroend

!macro customUnInstall
  ; Upgrades retain login-start and all history. Ordinary uninstall removes
  ; only this product's optional login-start entry, never its durable state.
  ${IfNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "EShopNetworkPrintAddon"
  ${EndIf}
!macroend
```


## Locked app-builder-lib25.1.8: installer.nsi lines1–124
Raw SHA-256 `468de2e9587b9036b3b025719c2843745d5224758851b04a56d95d90ed768b6e`.

```nsis
1: Var newStartMenuLink
2: Var oldStartMenuLink
3: Var newDesktopLink
4: Var oldDesktopLink
5: Var oldShortcutName
6: Var oldMenuDirectory
7: 
8: !include "common.nsh"
9: !include "MUI2.nsh"
10: !include "multiUser.nsh"
11: !include "allowOnlyOneInstallerInstance.nsh"
12: 
13: !ifdef INSTALL_MODE_PER_ALL_USERS
14:   !ifdef BUILD_UNINSTALLER
15:     RequestExecutionLevel user
16:   !else
17:     RequestExecutionLevel admin
18:   !endif
19: !else
20:   RequestExecutionLevel user
21: !endif
22: 
23: !ifdef BUILD_UNINSTALLER
24:   SilentInstall silent
25: !else
26:   Var appExe
27:   Var launchLink
28: !endif
29: 
30: !ifdef ONE_CLICK
31:   !include "oneClick.nsh"
32: !else
33:   !include "assistedInstaller.nsh"
34: !endif
35: 
36: !insertmacro addLangs
37: 
38: !ifmacrodef customHeader
39:   !insertmacro customHeader
40: !endif
41: 
42: Function .onInit
43:   Call setInstallSectionSpaceRequired
44: 
45:   SetOutPath $INSTDIR
46:   ${LogSet} on
47: 
48:   !ifmacrodef preInit
49:     !insertmacro preInit
50:   !endif
51: 
52:   !ifdef DISPLAY_LANG_SELECTOR
53:     !insertmacro MUI_LANGDLL_DISPLAY
54:   !endif
55: 
56:   !ifdef BUILD_UNINSTALLER
57:     WriteUninstaller "${UNINSTALLER_OUT_FILE}"
58:     !insertmacro quitSuccess
59:   !else
60:     !insertmacro check64BitAndSetRegView
61: 
62:     !ifdef ONE_CLICK
63:       !insertmacro ALLOW_ONLY_ONE_INSTALLER_INSTANCE
64:     !else
65:       ${IfNot} ${UAC_IsInnerInstance}
66:         !insertmacro ALLOW_ONLY_ONE_INSTALLER_INSTANCE
67:       ${EndIf}
68:     !endif
69: 
70:     !insertmacro initMultiUser
71: 
72:     !ifmacrodef customInit
73:       !insertmacro customInit
74:     !endif
75: 
76:     !ifmacrodef addLicenseFiles
77:       InitPluginsDir
78:       !insertmacro addLicenseFiles
79:     !endif
80:   !endif
81: FunctionEnd
82: 
83: !ifndef BUILD_UNINSTALLER
84:   !include "installUtil.nsh"
85: !endif
86: 
87: Section "install" INSTALL_SECTION_ID
88:   !ifndef BUILD_UNINSTALLER
89:     # If we're running a silent upgrade of a per-machine installation, elevate so extracting the new app will succeed.
90:     # For a non-silent install, the elevation will be triggered when the install mode is selected in the UI,
91:     # but that won't be executed when silent.
92:     !ifndef INSTALL_MODE_PER_ALL_USERS
93:       !ifndef ONE_CLICK
94:           ${if} $hasPerMachineInstallation == "1" # set in onInit by initMultiUser
95:           ${andIf} ${Silent}
96:             ${ifNot} ${UAC_IsAdmin}
97:               ShowWindow $HWNDPARENT ${SW_HIDE}
98:               !insertmacro UAC_RunElevated
99:               ${Switch} $0
100:                 ${Case} 0
101:                   ${Break}
102:                 ${Case} 1223 ;user aborted
103:                   ${Break}
104:                 ${Default}
105:                   MessageBox mb_IconStop|mb_TopMost|mb_SetForeground "Unable to elevate, error $0"
106:                   ${Break}
107:               ${EndSwitch}
108:               Quit
109:             ${else}
110:               !insertmacro setInstallModePerAllUsers
111:             ${endIf}
112:           ${endIf}
113:       !endif
114:     !endif
115:     !include "installSection.nsh"
116:   !endif
117: SectionEnd
118: 
119: Function setInstallSectionSpaceRequired
120:   !insertmacro setSpaceRequired ${INSTALL_SECTION_ID}
121: FunctionEnd
122: 
123: !ifdef BUILD_UNINSTALLER
124:   !include "uninstaller.nsh"
```


## Locked app-builder-lib25.1.8: installSection.nsh lines1–110
Raw SHA-256 `74c4dbb4163cdd90ca4850b75d304e916235c882d6af7b5cdad63bffbc977072`.

```nsis
1: !include installer.nsh
2: 
3: InitPluginsDir
4: 
5: ${IfNot} ${Silent}
6:   SetDetailsPrint none
7: ${endif}
8: 
9: StrCpy $appExe "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
10: 
11: # must be called before uninstallOldVersion
12: !insertmacro setLinkVars
13: 
14: !ifdef ONE_CLICK
15:   !ifdef HEADER_ICO
16:     File /oname=$PLUGINSDIR\installerHeaderico.ico "${HEADER_ICO}"
17:   !endif
18:   ${IfNot} ${Silent}
19:     !ifdef HEADER_ICO
20:       SpiderBanner::Show /MODERN /ICON "$PLUGINSDIR\installerHeaderico.ico"
21:     !else
22:       SpiderBanner::Show /MODERN
23:     !endif
24: 
25:     FindWindow $0 "#32770" "" $hwndparent
26:     FindWindow $0 "#32770" "" $hwndparent $0
27:     GetDlgItem $0 $0 1000
28:     SendMessage $0 ${WM_SETTEXT} 0 "STR:$(installing)"
29: 
30:     StrCpy $1 $hwndparent
31: 		System::Call 'user32::ShutdownBlockReasonCreate(${SYSTYPE_PTR}r1, w "$(installing)")'
32:   ${endif}
33:   !insertmacro CHECK_APP_RUNNING
34: !else
35:   ${ifNot} ${UAC_IsInnerInstance}
36:     !insertmacro CHECK_APP_RUNNING
37:   ${endif}
38: !endif
39: 
40: Var /GLOBAL keepShortcuts
41: StrCpy $keepShortcuts "false"
42: !insertMacro setIsTryToKeepShortcuts
43: ${if} $isTryToKeepShortcuts == "true"
44:   ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KeepShortcuts
45: 
46:   ${if} $R1 == "true"
47:   ${andIf} ${FileExists} "$appExe"
48:     StrCpy $keepShortcuts "true"
49:   ${endIf}
50: ${endif}
51: 
52: !insertmacro uninstallOldVersion SHELL_CONTEXT
53: !insertmacro handleUninstallResult SHELL_CONTEXT
54: 
55: ${if} $installMode == "all"
56:   !insertmacro uninstallOldVersion HKEY_CURRENT_USER
57:   !insertmacro handleUninstallResult HKEY_CURRENT_USER
58: ${endIf}
59: 
60: SetOutPath $INSTDIR
61: 
62: !ifdef UNINSTALLER_ICON
63:   File /oname=uninstallerIcon.ico "${UNINSTALLER_ICON}"
64: !endif
65: 
66: !insertmacro installApplicationFiles
67: !insertmacro registryAddInstallInfo
68: !insertmacro addStartMenuLink $keepShortcuts
69: !insertmacro addDesktopLink $keepShortcuts
70: 
71: ${if} ${FileExists} "$newStartMenuLink"
72:   StrCpy $launchLink "$newStartMenuLink"
73: ${else}
74:   StrCpy $launchLink "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
75: ${endIf}
76: 
77: !ifmacrodef registerFileAssociations
78:   !insertmacro registerFileAssociations
79: !endif
80: 
81: !ifmacrodef customInstall
82:   !insertmacro customInstall
83: !endif
84: 
85: !macro doStartApp
86:   # otherwise app window will be in background
87:   HideWindow
88:   !insertmacro StartApp
89: !macroend
90: 
91: !ifdef ONE_CLICK
92:   # https://github.com/electron-userland/electron-builder/pull/3093#issuecomment-403734568
93:   !ifdef RUN_AFTER_FINISH
94:     ${ifNot} ${Silent}
95:     ${orIf} ${isForceRun}
96:       !insertmacro doStartApp
97:     ${endIf}
98:   !else
99:     ${if} ${isForceRun}
100:       !insertmacro doStartApp
101:     ${endIf}
102:   !endif
103:   !insertmacro quitSuccess
104: !else
105:   # for assisted installer run only if silent, because assisted installer has run after finish option
106:   ${if} ${isForceRun}
107:   ${andIf} ${Silent}
108:     !insertmacro doStartApp
109:   ${endIf}
110: !endif
```


## Locked app-builder-lib25.1.8: multiUser.nsh lines1–93
Raw SHA-256 `afa9046492317e72e79e022cdb1f42edba4687ea605300bfc01c002f3106201c`.

```nsis
1: !include FileFunc.nsh
2: !include UAC.nsh
3: 
4: !define FOLDERID_UserProgramFiles {5CD7AEE2-2219-4A67-B85D-6C9CE15660CB}
5: !define KF_FLAG_CREATE 0x00008000
6: 
7: # allow user to define own custom
8: !define /ifndef INSTALL_REGISTRY_KEY "Software\${APP_GUID}"
9: !define /ifndef UNINSTALL_REGISTRY_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}"
10: 
11: # current Install Mode ("all" or "CurrentUser")
12: Var installMode
13: 
14: !ifndef INSTALL_MODE_PER_ALL_USERS
15:   !ifndef ONE_CLICK
16:     Var hasPerUserInstallation
17:     Var hasPerMachineInstallation
18:   !endif
19:   Var PerUserInstallationFolder
20: 
21:   !macro setInstallModePerUser
22:     StrCpy $installMode CurrentUser
23:     SetShellVarContext current
24: 
25:     # сhecks registry for previous installation path
26:     ReadRegStr $perUserInstallationFolder HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
27:     ${if} $perUserInstallationFolder != ""
28:       StrCpy $INSTDIR $perUserInstallationFolder
29:     ${else}
30:       StrCpy $0 "$LocalAppData\Programs"
31:       System::Store S
32:       # Win7 has a per-user programfiles known folder and this can be a non-default location
33:       System::Call 'SHELL32::SHGetKnownFolderPath(g "${FOLDERID_UserProgramFiles}", i ${KF_FLAG_CREATE}, p 0, *p .r2)i.r1'
34:       ${If} $1 == 0
35:         System::Call '*$2(&w${NSIS_MAX_STRLEN} .s)'
36:         StrCpy $0 $1
37:         System::Call 'OLE32::CoTaskMemFree(p r2)'
38:       ${endif}
39:       System::Store L
40:       StrCpy $INSTDIR "$0\${APP_FILENAME}"
41:     ${endif}
42: 
43:     # allow /D switch to override installation path https://github.com/electron-userland/electron-builder/issues/1551
44:     ${StdUtils.GetParameter} $R0 "D" ""
45:     ${If} $R0 != ""
46:       StrCpy $INSTDIR $R0
47:     ${endif}
48: 
49:   !macroend
50: !endif
51: 
52: !ifdef INSTALL_MODE_PER_ALL_USERS_REQUIRED
53:   Var perMachineInstallationFolder
54: 
55:   !macro setInstallModePerAllUsers
56:     StrCpy $installMode all
57:     SetShellVarContext all
58: 
59:     !ifdef BUILD_UNINSTALLER
60:       ${IfNot} ${UAC_IsAdmin}
61:         ShowWindow $HWNDPARENT ${SW_HIDE}
62:         !insertmacro UAC_RunElevated
63:         Quit
64:       ${endif}
65:     !endif
66: 
67:     # сheck registry for previous installation path
68:     ReadRegStr $perMachineInstallationFolder HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
69:     ${if} $perMachineInstallationFolder != ""
70:       StrCpy $INSTDIR $perMachineInstallationFolder
71:     ${else}
72:       StrCpy $0 "$PROGRAMFILES"
73:       !ifdef APP_64
74:         ${if} ${RunningX64}
75:           StrCpy $0 "$PROGRAMFILES64"
76:         ${endif}
77:       !endif
78: 
79:       !ifdef MENU_FILENAME
80:         StrCpy $0 "$0\${MENU_FILENAME}"
81:       !endif
82: 
83:       StrCpy $INSTDIR "$0\${APP_FILENAME}"
84:     ${endif}
85: 
86:     # allow /D switch to override installation path https://github.com/electron-userland/electron-builder/issues/1551
87:     ${StdUtils.GetParameter} $R0 "D" ""
88:     ${If} $R0 != ""
89:       StrCpy $INSTDIR $R0
90:     ${endif}
91: 
92:   !macroend
93: !endif
```


## Locked app-builder-lib25.1.8: multiUserUi.nsh COMPLETE
Raw SHA256 `f7a4524244e68dc0782a759e076e5e55fadef0f22bbccf33100a4ab59d69c066`.

```nsis
1: !include nsDialogs.nsh
2: 
3: Var HasTwoAvailableOptions
4: Var RadioButtonLabel1
5: Var isForceMachineInstall
6: Var isForceCurrentInstall
7: 
8: !macro PAGE_INSTALL_MODE
9:   !insertmacro MUI_PAGE_INIT
10: 
11:   !insertmacro MUI_SET MULTIUSER_${MUI_PAGE_UNINSTALLER_PREFIX}INSTALLMODEPAGE ""
12:   Var MultiUser.InstallModePage
13:   Var MultiUser.InstallModePage.Text
14:   Var MultiUser.InstallModePage.AllUsers
15:   Var MultiUser.InstallModePage.CurrentUser
16:   Var MultiUser.InstallModePage.ReturnValue
17: 
18:   !ifndef BUILD_UNINSTALLER
19:     !insertmacro FUNCTION_INSTALL_MODE_PAGE_FUNCTION MultiUser.InstallModePre_${MUI_UNIQUEID} MultiUser.InstallModeLeave_${MUI_UNIQUEID} ""
20:     PageEx custom
21:       PageCallbacks MultiUser.InstallModePre_${MUI_UNIQUEID} MultiUser.InstallModeLeave_${MUI_UNIQUEID}
22:       Caption " "
23:     PageExEnd
24:   !else
25:     !insertmacro FUNCTION_INSTALL_MODE_PAGE_FUNCTION MultiUser.InstallModePre_${MUI_UNIQUEID} MultiUser.InstallModeLeave_${MUI_UNIQUEID} un.
26:     UninstPage custom un.multiUser.InstallModePre_${MUI_UNIQUEID} un.MultiUser.InstallModeLeave_${MUI_UNIQUEID}
27:   !endif
28: !macroend
29: 
30: !macro FUNCTION_INSTALL_MODE_PAGE_FUNCTION PRE LEAVE UNINSTALLER_FUNCPREFIX
31: 	Function "${UNINSTALLER_FUNCPREFIX}${PRE}"
32: 		${if} ${UAC_IsInnerInstance}
33: 		${andIf} ${UAC_IsAdmin}
34: 		  # inner Process (and Admin) - skip selection, inner process is always used for elevation (machine-wide)
35: 			!insertmacro setInstallModePerAllUsers
36: 			Abort
37: 		${endIf}
38: 
39: 		StrCpy $isForceMachineInstall "0"
40: 		StrCpy $isForceCurrentInstall "0"
41: 		!ifmacrodef customInstallmode
42: 		  !insertmacro customInstallMode
43: 		!endif
44: 
45:     ${if} $isForceMachineInstall == "1"
46:     ${OrIf} ${isForAllUsers}
47:       StrCpy $hasPerMachineInstallation "1"
48:       StrCpy $hasPerUserInstallation "0"
49:       ${ifNot} ${UAC_IsAdmin}
50:         ShowWindow $HWNDPARENT ${SW_HIDE}
51:         !insertmacro UAC_RunElevated
52:         Quit
53:       ${endIf}
54: 
55:       !insertmacro setInstallModePerAllUsers
56:       Abort
57:     ${endIf}
58: 
59:     ${if} $isForceCurrentInstall == "1"
60:     ${OrIf} ${isForCurrentUser}
61:       StrCpy $hasPerMachineInstallation "0"
62:       StrCpy $hasPerUserInstallation "1"
63:       !insertmacro setInstallModePerUser
64:       Abort
65:     ${endIf}
66: 
67: 		# If uninstalling, will check if there is both a per-user and per-machine installation. If there is only one, will skip the form.
68: 	  # If uninstallation was invoked from the "add/remove programs" Windows will automatically requests elevation (depending if uninstall keys are in HKLM or HKCU)
69: 		# so (for uninstallation) just checking UAC_IsAdmin would probably be enought to determine if it's a per-user or per-machine. However, user can run the uninstall.exe from the folder itself
70: 		!ifdef BUILD_UNINSTALLER
71: 			${if} $hasPerUserInstallation == "1"
72:       ${andif} $hasPerMachineInstallation == "0"
73: 				!insertmacro setInstallModePerUser
74: 				Abort
75: 			${elseIf} $hasPerUserInstallation == "0"
76:       ${andIf} $hasPerMachineInstallation == "1"
77: 				${IfNot} ${UAC_IsAdmin}
78:           ShowWindow $HWNDPARENT ${SW_HIDE}
79:           !insertmacro UAC_RunElevated
80:           Quit
81:         ${endIf}
82: 
83: 				!insertmacro setInstallModePerAllUsers
84: 				Abort
85: 			${endIf}
86: 
87:       !insertmacro MUI_HEADER_TEXT "$(chooseUninstallationOptions)" "$(whichInstallationShouldBeRemoved)"
88: 		!else
89:       !insertmacro MUI_HEADER_TEXT "$(chooseInstallationOptions)" "$(whoShouldThisApplicationBeInstalledFor)"
90: 		!endif
91: 
92:     !insertmacro MUI_PAGE_FUNCTION_CUSTOM PRE
93: 		nsDialogs::Create 1018
94: 		Pop $MultiUser.InstallModePage
95: 
96: 		!ifndef BUILD_UNINSTALLER
97: 			${NSD_CreateLabel} 0u 0u 300u 20u "$(selectUserMode)"
98: 			StrCpy $8 "$(forAll)"
99: 			StrCpy $9 "$(onlyForMe)"
100: 		!else
101: 			${NSD_CreateLabel} 0u 0u 300u 20u "$(whichInstallationRemove)"
102: 			StrCpy $8 "$(forAll)"
103: 			StrCpy $9 "$(onlyForMe)"
104: 		!endif
105: 		Pop $MultiUser.InstallModePage.Text
106: 
107: 		${NSD_CreateRadioButton} 10u 30u 280u 20u "$8"
108: 		Pop $MultiUser.InstallModePage.AllUsers
109: 		${IfNot} ${UAC_IsAdmin}
110: 			!ifdef MULTIUSER_INSTALLMODE_ALLOW_ELEVATION
111: 				StrCpy $HasTwoAvailableOptions 1
112: 			!else
113: 			  # since radio button is disabled, we add that comment to the disabled control itself
114: 				SendMessage $MultiUser.InstallModePage.AllUsers ${WM_SETTEXT} 0 "STR:$8 (must run as admin)"
115: 				EnableWindow $MultiUser.InstallModePage.AllUsers 0 # start out disabled
116: 				StrCpy $HasTwoAvailableOptions 0
117: 			!endif
118: 		${else}
119: 			StrCpy $HasTwoAvailableOptions 1
120: 		${endif}
121: 
122: 		System::Call "advapi32::GetUserName(t.r0,*i${NSIS_MAX_STRLEN})i"
123: 		${NSD_CreateRadioButton} 10u 50u 280u 20u "$9 ($0)"
124: 		Pop $MultiUser.InstallModePage.CurrentUser
125: 
126: 		nsDialogs::SetUserData $MultiUser.InstallModePage.AllUsers 1 ; Install for All Users (1, pra exibir o icone SHIELD de elevation)
127: 		nsDialogs::SetUserData $MultiUser.InstallModePage.CurrentUser 0	; Install for Single User (0 pra não exibir)
128: 
129: 		${if} $HasTwoAvailableOptions == "1" ; if there are 2 available options, bind to radiobutton change
130: 			${NSD_OnClick} $MultiUser.InstallModePage.CurrentUser ${UNINSTALLER_FUNCPREFIX}InstModeChange
131: 			${NSD_OnClick} $MultiUser.InstallModePage.AllUsers ${UNINSTALLER_FUNCPREFIX}InstModeChange
132: 		${endif}
133: 
134: 		${NSD_CreateLabel} 0u 110u 280u 50u ""
135: 		Pop $RadioButtonLabel1
136: 
137: 		${if} $installMode == "all"
138: 			SendMessage $MultiUser.InstallModePage.AllUsers ${BM_SETCHECK} ${BST_CHECKED} 0 ; set as default
139: 			SendMessage $MultiUser.InstallModePage.AllUsers ${BM_CLICK} 0 0 ; trigger click event
140: 		${else}
141: 			SendMessage $MultiUser.InstallModePage.CurrentUser ${BM_SETCHECK} ${BST_CHECKED} 0 ; set as default
142: 			SendMessage $MultiUser.InstallModePage.CurrentUser ${BM_CLICK} 0 0 ; trigger click event
143: 		${endif}
144: 
145: 		!insertmacro MUI_PAGE_FUNCTION_CUSTOM SHOW
146: 		nsDialogs::Show
147: 	FunctionEnd
148: 
149: 	Function "${UNINSTALLER_FUNCPREFIX}${LEAVE}"
150: 		SendMessage $MultiUser.InstallModePage.AllUsers ${BM_GETCHECK} 0 0 $MultiUser.InstallModePage.ReturnValue
151: 
152: 		${if} $MultiUser.InstallModePage.ReturnValue = ${BST_CHECKED}
153: 			${IfNot} ${UAC_IsAdmin}
154:         ShowWindow $HWNDPARENT ${SW_HIDE}
155:         !insertmacro UAC_RunElevated
156:         ${Switch} $0
157:           ${Case} 0
158:             ${If} $1 = 1
159:               Quit ;we are the outer process, the inner process has done its work (ExitCode is $2), we are done
160:             ${EndIf}
161:             ${If} $1 = 3 ;RunAs completed successfully, but with a non-admin user
162:             ${OrIf} $2 = 0x666666 ;our special return, the new process was not admin after all
163:               MessageBox mb_IconStop|mb_TopMost|mb_SetForeground "$(loginWithAdminAccount)"
164:             ${EndIf}
165:             ${Break}
166:           ${Case} 1223 ;user aborted
167:             ;MessageBox mb_IconStop|mb_TopMost|mb_SetForeground "This option requires admin privileges, aborting!"
168:             ;Quit ; instead of quit just abort going to the next page, and stay in the radiobuttons
169:             ${Break}
170:           ${Case} 1062
171:             MessageBox mb_IconStop|mb_TopMost|mb_SetForeground "Logon service not running, aborting!" ; "Unable to elevate, Secondary Logon service not running!"
172:             ;Quit ; instead of quit just abort going to the next page, and stay in the radiobuttons
173:             ${Break}
174:           ${Default}
175:             MessageBox mb_IconStop|mb_TopMost|mb_SetForeground "Unable to elevate, error $0"
176:             ;Quit ; instead of quit just abort going to the next page, and stay in the radiobuttons
177:             ${Break}
178:         ${EndSwitch}
179: 
180:         ShowWindow $HWNDPARENT ${SW_SHOW}
181:         BringToFront
182:         Abort
183:       ${else}
184:         !insertmacro setInstallModePerAllUsers
185: 			${endif}
186: 		${else}
187: 			!insertmacro setInstallModePerUser
188: 		${endif}
189: 
190: 		!insertmacro MUI_PAGE_FUNCTION_CUSTOM LEAVE
191: 	FunctionEnd
192: 
193: 	Function "${UNINSTALLER_FUNCPREFIX}InstModeChange"
194: 		pop $1
195: 		nsDialogs::GetUserData $1
196: 		pop $1
197: 		GetDlgItem $0 $hwndParent 1 ; get item 1 (next button) at parent window, store in $0 - (0 is back, 1 is next .. what about CANCEL? http://nsis.sourceforge.net/Buttons_Header )
198: 
199: 		StrCpy $7 ""
200: 		${if} "$1" == "0" ; current user
201: 			${if} $hasPerUserInstallation == "1"
202: 				!ifndef BUILD_UNINSTALLER
203: 					StrCpy $7 "$(perUserInstallExists)($perUserInstallationFolder)$\r$\n$(reinstallUpgrade)"
204: 				!else
205: 					StrCpy $7 "$(perUserInstall)($perUserInstallationFolder)$\r$\n$(uninstall)"
206: 				!endif
207: 			${else}
208: 				StrCpy $7 "$(freshInstallForCurrent)"
209: 			${endif}
210: 			SendMessage $0 ${BCM_SETSHIELD} 0 0 ; hide SHIELD
211: 		${else} ; all users
212: 			${if} $hasPerMachineInstallation == "1"
213: 				!ifndef BUILD_UNINSTALLER
214: 					StrCpy $7 "$(perMachineInstallExists)($perMachineInstallationFolder)$\r$\n$(reinstallUpgrade)"
215: 				!else
216: 					StrCpy $7 "$(perMachineInstall)($perMachineInstallationFolder)$\r$\n$(uninstall)"
217: 				!endif
218: 			${else}
219: 				StrCpy $7 "$(freshInstallForAll)"
220: 			${endif}
221: 			${ifNot} ${UAC_IsAdmin}
222: 				StrCpy $7 "$7"
223: 				SendMessage $0 ${BCM_SETSHIELD} 0 1 ; display SHIELD
224: 			${else}
225: 				SendMessage $0 ${BCM_SETSHIELD} 0 0 ; hide SHIELD
226: 			${endif}
227: 		${endif}
228: 		SendMessage $RadioButtonLabel1 ${WM_SETTEXT} 0 "STR:$7"
229: 	FunctionEnd
230: !macroend
```

## Locked app-builder-lib25.1.8: uninstaller.nsh COMPLETE
Raw SHA256 `cf22e42a863c186e281e208abd7574af2863c080f1fb6567fe6ee05c439c0f24`.

```nsis
1: Function un.checkAppRunning
2:   !insertmacro CHECK_APP_RUNNING
3: FunctionEnd
4: 
5: Function un.onInit
6:   SetOutPath $INSTDIR
7:   ${LogSet} on
8:   
9:   !insertmacro check64BitAndSetRegView
10: 
11:   ${If} ${Silent}
12:     call un.checkAppRunning
13:   ${else}
14:     !ifdef ONE_CLICK
15:       MessageBox MB_OKCANCEL "$(areYouSureToUninstall)" IDOK +2
16:       Quit
17: 
18:       # one-click installer executes uninstall section in the silent mode, but we must show message dialog if silent mode was not explicitly set by user (using /S flag)
19:       call un.checkAppRunning
20:       SetSilent silent
21:     !endif
22:   ${endIf}
23: 
24:   !insertmacro initMultiUser
25: 
26:   !ifmacrodef customUnInit
27:     !insertmacro customUnInit
28:   !endif
29: FunctionEnd
30: 
31: Function un.atomicRMDir
32:   Exch $R0
33:   Push $R1
34:   Push $R2
35:   Push $R3
36: 
37:   StrCpy $R3 "$INSTDIR$R0\*.*"
38:   FindFirst $R1 $R2 $R3
39: 
40:   loop:
41:     StrCmp $R2 "" break
42: 
43:     StrCmp $R2 "." continue
44:     StrCmp $R2 ".." continue
45: 
46:     IfFileExists "$INSTDIR$R0\$R2\*.*" isDir isNotDir
47: 
48:     isDir:
49:       CreateDirectory "$PLUGINSDIR\old-install$R0\$R2"
50: 
51:       Push "$R0\$R2"
52:       Call un.atomicRMDir
53:       Pop $R3
54: 
55:       ${if} $R3 != 0
56:         Goto done
57:       ${endIf}
58: 
59:       Goto continue
60: 
61:     isNotDir:
62:       ClearErrors
63:       Rename "$INSTDIR$R0\$R2" "$PLUGINSDIR\old-install$R0\$R2"
64: 
65:       # Ignore errors when renaming ourselves.
66:       StrCmp "$R0\$R2" "${UNINSTALL_FILENAME}" 0 +2
67:       ClearErrors
68: 
69:       IfErrors 0 +3
70:       StrCpy $R3 "$INSTDIR$R0\$R2"
71:       Goto done
72: 
73:     continue:
74:       FindNext $R1 $R2
75:       Goto loop
76: 
77:   break:
78:     StrCpy $R3 0
79: 
80:   done:
81:     FindClose $R1
82: 
83:     StrCpy $R0 $R3
84: 
85:     Pop $R3
86:     Pop $R2
87:     Pop $R1
88:     Exch $R0
89: FunctionEnd
90: 
91: Function un.restoreFiles
92:   Exch $R0
93:   Push $R1
94:   Push $R2
95:   Push $R3
96: 
97:   StrCpy $R3 "$PLUGINSDIR\old-install$R0\*.*"
98:   FindFirst $R1 $R2 $R3
99: 
100:   loop:
101:     StrCmp $R2 "" break
102: 
103:     StrCmp $R2 "." continue
104:     StrCmp $R2 ".." continue
105: 
106:     IfFileExists "$INSTDIR$R0\$R2\*.*" isDir isNotDir
107: 
108:     isDir:
109:       CreateDirectory "$INSTDIR$R0\$R2"
110: 
111:       Push "$R0\$R2"
112:       Call un.restoreFiles
113:       Pop $R3
114: 
115:       Goto continue
116: 
117:     isNotDir:
118:       Rename "$PLUGINSDIR\old-install$R0\$R2" "$INSTDIR$R0\$R2"
119: 
120:     continue:
121:       FindNext $R1 $R2
122:       Goto loop
123: 
124:   break:
125:     StrCpy $R0 0
126:     FindClose $R1
127: 
128:     Pop $R3
129:     Pop $R2
130:     Pop $R1
131:     Exch $R0
132: FunctionEnd
133: 
134: Section "un.install"
135:   # for assisted installer we check it here to show progress
136:   !ifndef ONE_CLICK
137:     ${IfNot} ${Silent}
138:       call un.checkAppRunning
139:     ${endIf}
140:   !endif
141: 
142:   !insertmacro setLinkVars
143: 
144:   # delete the installed files
145:   !ifmacrodef customRemoveFiles
146:     !insertmacro customRemoveFiles
147:   !else
148:     ${if} ${isUpdated}
149:       CreateDirectory "$PLUGINSDIR\old-install"
150: 
151:       Push ""
152:       Call un.atomicRMDir
153:       Pop $R0
154: 
155:       ${if} $R0 != 0
156:         DetailPrint "File is busy, aborting: $R0"
157: 
158:         # Attempt to restore previous directory
159:         Push ""
160:         Call un.restoreFiles
161:         Pop $R0
162: 
163:         Abort `Can't rename "$INSTDIR" to "$PLUGINSDIR\old-install".`
164:       ${endif}
165: 
166:     ${endif}
167: 
168:     # Remove all files (or remaining shallow directories from the block above)
169:     RMDir /r $INSTDIR
170:   !endif
171: 
172:   ${ifNot} ${isKeepShortcuts}
173:     WinShell::UninstAppUserModelId "${APP_ID}"
174: 
175:     !ifndef DO_NOT_CREATE_DESKTOP_SHORTCUT
176:       WinShell::UninstShortcut "$oldDesktopLink"
177:       Delete "$oldDesktopLink"
178:     !endif
179: 
180:     !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
181:       WinShell::UninstShortcut "$oldStartMenuLink"
182: 
183:       Delete "$oldStartMenuLink"
184:       ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" MenuDirectory
185:       ${ifNot} $R1 == ""
186:         RMDir "$SMPROGRAMS\$R1"
187:       ${endIf}
188:     !endif
189:   ${endIf}
190: 
191:   # refresh the desktop
192:   System::Call 'shell32::SHChangeNotify(i, i, i, i) v (0x08000000, 0, 0, 0)'
193: 
194:   !ifmacrodef unregisterFileAssociations
195:     !insertmacro unregisterFileAssociations
196:   !endif
197: 
198:   Var /GLOBAL isDeleteAppData
199:   StrCpy $isDeleteAppData "0"
200: 
201:   ClearErrors
202:   ${GetParameters} $R0
203:   ${GetOptions} $R0 "--delete-app-data" $R1
204:   ${if} ${Errors}
205:     !ifdef DELETE_APP_DATA_ON_UNINSTALL
206:       ${ifNot} ${isUpdated}
207:         StrCpy $isDeleteAppData "1"
208:       ${endif}
209:     !endif
210:   ${else}
211:     StrCpy $isDeleteAppData "1"
212:   ${endIf}
213: 
214:   ${if} $isDeleteAppData == "1"
215:     # electron always uses per user app data
216:     ${if} $installMode == "all"
217:       SetShellVarContext current
218:     ${endif}
219:     RMDir /r "$APPDATA\${APP_FILENAME}"
220:     !ifdef APP_PRODUCT_FILENAME
221:       RMDir /r "$APPDATA\${APP_PRODUCT_FILENAME}"
222:     !endif
223:     # electron use package.json name for cache,indexdb etc.
224:     !ifdef APP_PACKAGE_NAME
225:       RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
226:     !endif
227:     ${if} $installMode == "all"
228:       SetShellVarContext all
229:     ${endif}
230:   ${endif}
231: 
232:   DeleteRegKey SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}"
233:   !ifdef UNINSTALL_REGISTRY_KEY_2
234:     DeleteRegKey SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY_2}"
235:   !endif
236:   DeleteRegKey SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}"
237: 
238:   !ifmacrodef customUnInstall
239:     !insertmacro customUnInstall
240:   !endif
241: 
242:   !ifdef ONE_CLICK
243:     !insertmacro quitSuccess
244:   !endif
245: SectionEnd
```

## Locked app-builder-lib25.1.8: include/installUtil.nsh lines142–248
Raw SHA-256 `97bd546b5cd2aaf16b77bc9e2be8a18962dd74ab5c4d23b35b163ca89bf4dd2a`.

```nsis
142: Function uninstallOldVersion
143:   Var /GLOBAL uninstallerFileName
144:   Var /Global uninstallerFileNameTemp
145:   Var /GLOBAL installationDir
146:   Var /GLOBAL uninstallString
147:   Var /GLOBAL rootKey
148: 
149:   ClearErrors
150:   Exch $rootKey
151: 
152:   Push 0
153:   Pop $R0
154: 
155:   !insertmacro readReg $uninstallString "$rootKey" "${UNINSTALL_REGISTRY_KEY}" UninstallString
156:   ${if} $uninstallString == ""
157:     !ifdef UNINSTALL_REGISTRY_KEY_2
158:       !insertmacro readReg $uninstallString "$rootKey" "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
159:     !endif
160:     ${if} $uninstallString == ""
161:       ClearErrors
162:       Return
163:     ${endif}
164:   ${endif}
165: 
166:   # uninstaller should be copied out of app installation dir (because this dir will be deleted), so, extract uninstaller file name
167:   !insertmacro GetInQuotes $uninstallerFileName "$uninstallString"
168: 
169:   !insertmacro readReg $installationDir "$rootKey" "${INSTALL_REGISTRY_KEY}" InstallLocation
170:   ${if} $installationDir == ""
171:   ${andIf} $uninstallerFileName != ""
172:     # https://github.com/electron-userland/electron-builder/issues/735#issuecomment-246918567
173:     Push $uninstallerFileName
174:     Call GetFileParent
175:     Pop $installationDir
176:   ${endif}
177: 
178:   ${if} $installationDir == ""
179:   ${andIf} $uninstallerFileName == ""
180:     ClearErrors
181:     Return
182:   ${endif}
183: 
184:   ${if} $installMode == "CurrentUser"
185:   ${orIf} $rootKey == "HKEY_CURRENT_USER"
186:     StrCpy $0 "/currentuser"
187:   ${else}
188:     StrCpy $0 "/allusers"
189:   ${endif}
190: 
191:   !insertMacro setIsTryToKeepShortcuts
192: 
193:   ${if} $isTryToKeepShortcuts == "true"
194:     !insertmacro readReg $R5 "$rootKey" "${INSTALL_REGISTRY_KEY}" KeepShortcuts
195:     # if true, it means that old uninstaller supports --keep-shortcuts flag
196:     ${if} $R5 == "true"
197:     ${andIf} ${FileExists} "$appExe"
198:       StrCpy $0 "$0 --keep-shortcuts"
199:     ${endIf}
200:   ${endIf}
201: 
202:   ${if} ${isDeleteAppData}
203:     StrCpy $0 "$0 --delete-app-data"
204:   ${else}
205:     # always pass --updated flag - to ensure that if DELETE_APP_DATA_ON_UNINSTALL is defined, user data will be not removed
206:     StrCpy $0 "$0 --updated"
207:   ${endif}
208: 
209:   StrCpy $uninstallerFileNameTemp "$PLUGINSDIR\old-uninstaller.exe"
210:   !insertmacro copyFile "$uninstallerFileName" "$uninstallerFileNameTemp"
211: 
212:   # Retry counter
213:   StrCpy $R5 0
214: 
215:   UninstallLoop:
216:     IntOp $R5 $R5 + 1
217: 
218:     ${if} $R5 > 5
219:       MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDRETRY OneMoreAttempt
220:       Return
221:     ${endIf}
222: 
223:   OneMoreAttempt:
224:     ExecWait '"$uninstallerFileNameTemp" /S /KEEP_APP_DATA $0 _?=$installationDir' $R0
225:     ifErrors TryInPlace CheckResult
226: 
227:     TryInPlace:
228:       # the execution failed - might have been caused by some group policy restrictions
229:       # we try to execute the uninstaller in place
230:       ExecWait '"$uninstallerFileName" /S /KEEP_APP_DATA $0 _?=$installationDir' $R0
231:       ifErrors DoesNotExist
232: 
233:     CheckResult:
234:       ${if} $R0 == 0
235:         Return
236:       ${endIf}
237: 
238:     Sleep 1000
239:     Goto UninstallLoop
240: 
241:   DoesNotExist:
242:     SetErrors
243: FunctionEnd
244: 
245: !macro uninstallOldVersion ROOT_KEY
246:   Push "${ROOT_KEY}"
247:   Call uninstallOldVersion
248: !macroend
```


## Locked builder include order: NsisTarget.js lines520–560
Raw SHA-256 `6718c37bf31ed80a1ff7ecf5bda243bc3c7e4df7fb667ab3a2327c7617799146`.

```javascript
520:             // we use NSIS_CONFIG_CONST_DATA_PATH=no to build makensis on Linux, but in any case it doesn't use stubs as MacOS/Windows version, so, we explicitly set NSISDIR
521:             env: { ...process.env, NSISDIR: nsisPath },
522:             cwd: nsisUtil_1.nsisTemplatesDir,
523:         });
524:     }
525:     async computeCommonInstallerScriptHeader() {
526:         const packager = this.packager;
527:         const options = this.options;
528:         const scriptGenerator = new nsisScriptGenerator_1.NsisScriptGenerator();
529:         const langConfigurator = new nsisLang_1.LangConfigurator(options);
530:         scriptGenerator.include(path.join(nsisUtil_1.nsisTemplatesDir, "include", "StdUtils.nsh"));
531:         const includeDir = path.join(nsisUtil_1.nsisTemplatesDir, "include");
532:         scriptGenerator.addIncludeDir(includeDir);
533:         scriptGenerator.flags(["updated", "force-run", "keep-shortcuts", "no-desktop-shortcut", "delete-app-data", "allusers", "currentuser"]);
534:         (0, nsisLang_1.createAddLangsMacro)(scriptGenerator, langConfigurator);
535:         const taskManager = new builder_util_1.AsyncTaskManager(packager.info.cancellationToken);
536:         const pluginArch = this.isUnicodeEnabled ? "x86-unicode" : "x86-ansi";
537:         taskManager.add(async () => {
538:             scriptGenerator.addPluginDir(pluginArch, path.join(await nsisResourcePathPromise(), "plugins", pluginArch));
539:         });
540:         taskManager.add(async () => {
541:             const userPluginDir = path.join(packager.info.buildResourcesDir, pluginArch);
542:             const stat = await (0, builder_util_2.statOrNull)(userPluginDir);
543:             if (stat != null && stat.isDirectory()) {
544:                 scriptGenerator.addPluginDir(pluginArch, userPluginDir);
545:             }
546:         });
547:         taskManager.addTask((0, nsisLang_1.addCustomMessageFileInclude)("messages.yml", packager, scriptGenerator, langConfigurator));
548:         if (!this.isPortable) {
549:             if (options.oneClick === false) {
550:                 taskManager.addTask((0, nsisLang_1.addCustomMessageFileInclude)("assistedMessages.yml", packager, scriptGenerator, langConfigurator));
551:             }
552:             taskManager.add(async () => {
553:                 const customInclude = await packager.getResource(this.options.include, "installer.nsh");
554:                 if (customInclude != null) {
555:                     scriptGenerator.addIncludeDir(packager.info.buildResourcesDir);
556:                     scriptGenerator.include(customInclude);
557:                 }
558:             });
559:         }
560:         await taskManager.awaitTasks();
```


## Unchanged Add-on maintenance entry context: e-shop-tray/network-addon/main.ts
Raw SHA-256 `93a361fc2ea14b12a03da2eb2e9a6bcefdbf35276f09b01e2f3c5c0a4acab6fb`.

```typescript
250:     await assertReachableConfirmedPrinter(endpoint, confirmed, snapshot, {
251:       refresh: () => getWindowsEndpointContinuitySnapshot(endpoint, recordContinuityDiagnostic),
252:       reporter: recordContinuityDiagnostic,
253:     })
254:     checked.add(key)
255:   }
256: }
257: async function finishExit() {
258:   entry.markExiting()
259:   renderer?.dispose()
260:   quitting = true
261:   app.quit()
262: }
263: 
264: async function safeExitForInstallerUpgrade() {
265:   const operation = entry.exit(async () => {
266:     scanner?.abort()
267:     if (lifecycle) await lifecycle.safeExit()
268:     else { await poller?.stopAndWait(); await finishExit() }
269:   })
270:   let timer: NodeJS.Timeout | undefined
271:   try {
272:     await Promise.race([operation, new Promise<never>((_, reject) => {
273:       timer = setTimeout(() => reject(new Error('ADDON_SAFE_EXIT_TIMEOUT')), INSTALLER_UPGRADE_EXIT_TIMEOUT_MS)
274:     })])
275:   } finally {
276:     if (timer) clearTimeout(timer)
277:   }
278: }
279: 
280: async function initializeDependencies() {
281:   if (profile) throw new Error('ADDON_RESTART_REQUIRED')
282:   if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('ADDON_WINDOWS_X64_REQUIRED')
283:   if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0' || process.env.NODE_EXTRA_CA_CERTS) throw new Error('ADDON_CUSTOM_TLS_NOT_ALLOWED')
631: const helper = process.argv.filter(value => value === '--install-shortcuts' || value === '--uninstall-shortcuts')
632: const silentShortcutArgs = process.argv.filter(value => value === '--silent-shortcuts')
633: const installerUpgradeArgs = process.argv.slice(2).filter(value => value === '--installer-upgrade')
634: const installerUpgradeMode = installerUpgradeArgs.length === 1 && process.argv.slice(2).length === 1
635: const invalidInstallerUpgradeArgs = process.argv.includes('--installer-upgrade') && !installerUpgradeMode
636: const helperMode = helper.length === 1 && !process.argv.some(value => ['--cashier', '--manage', '--background', '--settings-only'].includes(value))
637:   && (silentShortcutArgs.length === 0 || (helper[0] === '--install-shortcuts' && silentShortcutArgs.length === 1))
638: // Reject conflicting cold-start intents before dependency initialization or
639: // runtime activation (and before requesting the resident instance lock).
640: let startupIntent: EntryIntent | undefined
641: if (!helperMode && !installerUpgradeMode) {
642:   try { startupIntent = entryIntent(process.argv) } catch { /* Fail closed below. */ }
643: }
644: if (invalidInstallerUpgradeArgs) app.exit(8)
645: else if (!helperMode && !installerUpgradeMode && !startupIntent) app.exit(8)
646: else if (!app.requestSingleInstanceLock()) { if (helperMode) app.exit(8); else app.quit() }
647: else if (installerUpgradeMode) {
648:   // A short-lived helper delivers this intent through Electron's existing
649:   // single-instance channel. If no resident owns the lock, exit cleanly so
650:   // the installer can verify process absence before replacing files.
651:   app.whenReady().then(() => app.exit(0)).catch(() => app.exit(8))
652: }
653: else if (helperMode) {
654:   // Deliberately separate from initialize(): no binding, print profile, journal,
655:   // polling, renderer, ticket or network discovery in installer maintenance.
656:   app.on('second-instance', () => { /* Installer owns this short-lived process. */ })
657:   app.whenReady().then(async () => {
658:     if (helper[0] === '--install-shortcuts') {
659:       await installShortcuts(silentShortcutArgs.length ? undefined : async item => {
660:         const name = item.subject === 'desktop' ? 'E-Shop.lnk' : item.subject === 'network-formal'
661:           ? 'E-Shop Network Print Add-on.lnk' : 'E-Shop Network Print Add-on (TEST ONLY).lnk'
662:         const result = await dialog.showMessageBox({ type: 'question', title: '店小二收银 · 整理旧桌面入口',
663:           message: `是否备份并收纳旧入口「${name}」？`,
664:           detail: `此文件的内容符合已安装产品的默认入口，但程序不能证明是谁创建的。只有你确认它由安装器创建、不是自建或修改时才能收纳。原文件会完整备份；程序、绑定与打印记录不会修改。\n当前文件 SHA-256：${item.sha256}`,
665:           checkboxLabel: '我确认此文件由产品安装器创建，不是用户自建或修改的入口', checkboxChecked: false,
666:           buttons: ['保留，稍后在管理与维护处理', '备份并收纳'], defaultId: 0, cancelId: 0, noLink: true })
667:         return result.response === 1 && result.checkboxChecked === true
668:       })
669:       // Upgrade only: preserve Windows' disabled/approved choice on an exact
670:       // existing product Run item. A missing item stays missing until opt-in.
671:       const login = currentLoginItem()
672:       if (login && !login.background) app.setLoginItemSettings({ name: 'EShopNetworkPrintAddon',
673:         path: process.execPath, args: ['--background'], openAtLogin: true, enabled: login.enabled })
674:       app.exit(shortcutCode === 'SHORTCUT_READY' ? 0 : 7)
675:     } else {
676:       await (await shortcutManager()).uninstall()
677:       app.exit(0)
678:     }
679:   }).catch(() => app.exit(8))
680: } else {
681:   app.on('second-instance', (_event, argv) => {
682:     if (argv.some(value => ['--install-shortcuts', '--uninstall-shortcuts'].includes(value))) return
683:     if (argv.includes('--installer-upgrade')) {
684:       void app.whenReady().then(async () => {
685:         try { await safeExitForInstallerUpgrade() }
686:         catch (error) { lastCode = error instanceof Error ? error.message : 'ADDON_SAFE_EXIT_FAILED'; showWindow() }
687:       })
688:       return
689:     }
```


## Toolchain provenance

```json
{
  "lockSHA256": "1d7d9ab7253821b99f0731796a167bd99d2819a4e96bc0184d62103ebd4aea2a",
  "builder": {
    "version": "25.1.8",
    "dev": true,
    "license": "MIT",
    "dependencies": {
      "@develar/schema-utils": "~2.6.5",
      "@electron/notarize": "2.5.0",
      "@electron/osx-sign": "1.3.1",
      "@electron/rebuild": "3.6.1",
      "@electron/universal": "2.0.1",
      "@malept/flatpak-bundler": "^0.4.0",
      "@types/fs-extra": "9.0.13",
      "async-exit-hook": "^2.0.1",
      "bluebird-lst": "^1.0.9",
      "builder-util": "25.1.7",
      "builder-util-runtime": "9.2.10",
      "chromium-pickle-js": "^0.2.0",
      "config-file-ts": "0.2.8-rc1",
      "debug": "^4.3.4",
      "dotenv": "^16.4.5",
      "dotenv-expand": "^11.0.6",
      "ejs": "^3.1.8",
      "electron-publish": "25.1.7",
      "form-data": "^4.0.0",
      "fs-extra": "^10.1.0",
      "hosted-git-info": "^4.1.0",
      "is-ci": "^3.0.0",
      "isbinaryfile": "^5.0.0",
      "js-yaml": "^4.1.0",
      "json5": "^2.2.3",
      "lazy-val": "^1.0.5",
      "minimatch": "^10.0.0",
      "resedit": "^1.7.0",
      "sanitize-filename": "^1.6.3",
      "semver": "^7.3.8",
      "tar": "^6.1.12",
      "temp-file": "^3.4.0"
    },
    "engines": {
      "node": ">=14.0.0"
    },
    "peerDependencies": {
      "dmg-builder": "25.1.8",
      "electron-builder-squirrel-windows": "25.1.8"
    }
  },
  "P1P3UnchangedHashes": {
    "desktop/src/main/provider/providerSupervisor.ts": {
      "sha256": "42d29a9e21fa6e386483fd11af7d3a894fa5c95db6469ed356b114735a2afe12",
      "equalsOriginalProduct": true
    },
    "desktop/src/main/provider/namedPipeClient.ts": {
      "sha256": "1c832268c329aacd18a021a1ca59efcc69a65f823b2356bef7d308bc03e3790d",
      "equalsOriginalProduct": true
    },
    "desktop/tests/provider-startup-retry.test.ts": {
      "sha256": "eac5149fc69be9bc5c62a57bb6fd96f26aa6bf9be845d0decd61fd21bf5fb72b",
      "equalsOriginalProduct": true
    },
    "desktop/src/main/managedPrintChildHandoff.ts": {
      "sha256": "c50eb45a757d410ed903418487da3a9d29927548855c6afe89235757325a7855",
      "equalsOriginalProduct": true
    },
    "desktop/tests/managed-print-child-handoff.test.ts": {
      "sha256": "7d730a411460bc4f21c3e55ae201b9f0aa6b2da36e4ee06ee98c6dbd353443b3",
      "equalsOriginalProduct": true
    },
    "e-shop-tray/src/managedPrintChildIdentity.ts": {
      "sha256": "faae75428bb3594164611a7b92ae40c7d24668d59d6475e273d35c73c78bfd99",
      "equalsOriginalProduct": true
    },
    "e-shop-tray/tests/managed-print-child-identity.test.ts": {
      "sha256": "15152a4adb29fdf51ea38ddec5bccf90f99d130ec6e059b2ab7a08ae7483db8c",
      "equalsOriginalProduct": true
    },
    "e-shop-tray/tests/network-addon-entry.test.ts": {
      "sha256": "bcb5bb23c1afa82f54a4939e90b85a631bc0d487507b9085a24c010f1954d118",
      "equalsOriginalProduct": true
    }
  }
}
```


## All64 regression results (mock/structural, original evidence)
Original result SHA256 `36aa197e5e2c824fd44fc8c1b0a47fbe5361f66b86f80d6adbc31f6111a72ff8`; all64 PASSED (mock/structural, not source acceptance/FIELD).

1. PASS single-installer-packaging.test.ts :: single installer packaging contract embeds the exact Add-on payload and keeps merchant delivery single-package
2. PASS single-installer-packaging.test.ts :: single installer packaging contract fails closed for independent merchant Add-on delivery claims
3. PASS windows-autostart-installer.test.ts :: ES-DESKTOP-AUTOSTART-01 Windows installer registration loads the supported custom NSIS include from electron-builder
4. PASS windows-autostart-installer.test.ts :: ES-DESKTOP-AUTOSTART-01 Windows installer registration uses lifecycle hooks invoked by the installed electron-builder version
5. PASS windows-autostart-installer.test.ts :: ES-DESKTOP-AUTOSTART-01 Windows installer registration writes exactly one current-user Run value for the normal packaged executable
6. PASS windows-autostart-installer.test.ts :: ES-DESKTOP-AUTOSTART-01 Windows installer registration uses same-name overwrite semantics so upgrades cannot add duplicate entries
7. PASS windows-autostart-installer.test.ts :: ES-DESKTOP-AUTOSTART-01 Windows installer registration deletes the exact registration during uninstall
8. PASS windows-autostart-installer.test.ts :: ES-DESKTOP-AUTOSTART-01 Windows installer registration does not add an alternate startup system or Activation-bypass argument
9. PASS windows-installer-allusers.test.ts :: ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract validates after real multi-user initialization, without overriding the detected mode
10. PASS windows-installer-allusers.test.ts :: ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract checks both actual registry hives rather than trusting forced mode flags
11. PASS windows-installer-allusers.test.ts :: ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract rejects partial registrations, path redirection and unregistered file collisions
12. PASS windows-installer-allusers.test.ts :: ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract binds the verified successor handoff and cleanup to the same selected context
13. PASS windows-installer-allusers.test.ts :: ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract rechecks context after the mode/directory pages and before generic predecessor fallback
14. PASS windows-installer-allusers.test.ts :: ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract retains normal Windows elevation instead of manufacturing administrator rights
15. PASS windows-installer-allusers.test.ts :: ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract keeps the sole HKCU autorun lifecycle and refuses an existing machine autorun duplicate
16. PASS windows-installer-allusers.test.ts :: ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract returns from Add-on user-context work to the selected Desktop context
17. PASS windows-installer-allusers.test.ts :: ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract continues the installer after confirming no Add-on process instead of returning from its caller
18. PASS windows-installer-upgrade-lifecycle.test.ts :: ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01 uses the existing safe-exit lifecycle instead of tasklist/taskkill replacement
19. PASS windows-installer-upgrade-lifecycle.test.ts :: ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01 fails closed on failed or timed-out Add-on exit and never force terminates it
20. PASS windows-installer-upgrade-lifecycle.test.ts :: ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01 runs the exact check before install and uninstaller lifecycle work
21. PASS windows-installer-upgrade-lifecycle.test.ts :: ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01 uses the CRC-verified successor uninstaller for the first predecessor handoff
22. PASS windows-installer-upgrade-lifecycle.test.ts :: ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01 fails closed instead of executing an unverifiable prior installation
23. PASS windows-installer-upgrade-lifecycle.test.ts :: ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01 moves the prior uninstaller working directory to TEMP without changing AppData semantics
24. PASS windows-installer-upgrade-lifecycle.test.ts :: ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01 protects embedded-uninstaller CRC and preserves the one HKCU Run lifecycle
25. PASS windows-installer-upgrade-lifecycle.test.ts :: ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01 verifies outer and embedded NSIS CRCs and rejects mutations
26. PASS windows-installer-upgrade-lifecycle.test.ts :: ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01 keeps the integrity verifier read-only and specific to one embedded uninstaller
27. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) permits only the same interactive SID: cashier
28. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) permits only the same interactive SID: administrator
29. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects the elevating administrator when the actual cashier is another account before any write
30. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) fails closed on native query failure: GetWindowThreadProcessId
31. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) fails closed on native query failure: ProcessIdToSessionId
32. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) fails closed on native query failure: OpenProcess(
33. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) fails closed on native query failure: OpenProcessToken
34. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) fails closed on native query failure: GetTokenInformation
35. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) fails closed on native query failure: IsValidSid
36. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) fails closed on native query failure: EqualSid
37. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects unverifiable interactive ownership: no-shell
38. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects unverifiable interactive ownership: other-session
39. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects unverifiable interactive ownership: remote-admin-session
40. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects unverifiable interactive ownership: console-unknown
41. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) stops an inner elevation instance before the builder can skip the section preflight
42. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) cancellation before the install section has no installer side effects
43. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) refuses machine installation without pre-existing same-account elevation
44. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects cross-account uninstall before removing the actual cashier Add-on
45. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects unsafe HKLM/HKCU handoff before dependency changes: dual-hive
46. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects unsafe HKLM/HKCU handoff before dependency changes: wrong-path
47. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects unsafe HKLM/HKCU handoff before dependency changes: forced-mode
48. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) prepares dependency before the same-hive Desktop handoff: CurrentUser
49. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) prepares dependency before the same-hive Desktop handoff: all
50. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) dependency failure preserves the predecessor and stops before Desktop replacement: addon-install
51. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) dependency failure preserves the predecessor and stops before Desktop replacement: shortcuts
52. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) dependency failure preserves the predecessor and stops before Desktop replacement: registry
53. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) retries only the same bound dependency after a failed attempt; no arbitrary adoption
54. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects a recovery binding mismatch: PendingVersion
55. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects a recovery binding mismatch: PendingDesktopPath
56. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects a recovery binding mismatch: PendingMode
57. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) rejects a recovery binding mismatch: PendingInstallerSha256
58. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) cannot mutate a dependency when the running installer file cannot be hashed
59. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) preserves pending recovery if predecessor removal fails; never reports completed install
60. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) cannot commit without the pre-removal dependency gate
61. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) an updated Desktop uninstaller retains the managed dependency and its configuration
62. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) does not claim automatic rollback after a generic builder/OS failure
63. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) uses unique inline labels and a bounded safe-exit wait, without killing a process
64. PASS windows-installer-user-recovery.test.ts :: G2 actual NSIS user and recovery control flow (mocked OS effects) waits at most 120 polls before refusing a managed process that did not exit

## Actual compile-only evidence: COMPILE-ONLY-install.nsi.txt
Raw SHA-256 `50e34bc811e9c425cd5a663996068c41fc3a575e548961cf69b621a333c82680`.

```text
Unicode true
RequestExecutionLevel user
Name "G2-COMPILE-ONLY-NOT-DEPLOYABLE"
!addincludedir "/Users/jason/.codex/worktrees/99a3/light-ops-assistant/desktop/node_modules/app-builder-lib/templates/nsis/include"
!addplugindir /x86-unicode "/Users/jason/Library/Caches/electron-builder/nsis/nsis-resources-3.4.1/plugins/x86-unicode"
!include LogicLib.nsh
!include FileFunc.nsh
!include UAC.nsh
!include StdUtils.nsh
!define INSTALL_REGISTRY_KEY "Software\G2CompileOnly"
!define UNINSTALL_REGISTRY_KEY "Software\G2CompileOnlyUninstall"
!define APP_EXECUTABLE_FILENAME "G2CompileOnly.exe"
!define UNINSTALL_FILENAME "G2CompileOnlyUninstall.exe"
!define UNINSTALLER_OUT_FILE "/private/tmp/es-g2-compile-only-vcs63ez2/dummy-uninstaller.bin"
!define BUILD_RESOURCES_DIR "/private/tmp/es-g2-compile-only-vcs63ez2"
!define isUpdated '1 == 0'
Var installMode
!include "/Users/jason/.codex/worktrees/99a3/light-ops-assistant/desktop/build/installer.nsh"
OutFile "/private/tmp/es-g2-compile-only-vcs63ez2/install-COMPILE-ONLY.exe"
Function .onInit
StrCpy $installMode "CurrentUser"
!insertmacro customInit
FunctionEnd
Section
!insertmacro customCheckAppRunning
!insertmacro customInstall
WriteUninstaller "$TEMP\G2CompileOnlyUninstall.exe"
SectionEnd
Section "Uninstall"
SectionEnd
```


## Actual compile-only evidence: COMPILE-ONLY-uninstall.nsi.txt
Raw SHA-256 `d57d6db21dd2f5abe671e2bc8d4a00d4afdc09b4056fd160d1b0c874c4566545`.

```text
!define BUILD_UNINSTALLER
Unicode true
RequestExecutionLevel user
Name "G2-COMPILE-ONLY-NOT-DEPLOYABLE"
!addincludedir "/Users/jason/.codex/worktrees/99a3/light-ops-assistant/desktop/node_modules/app-builder-lib/templates/nsis/include"
!addplugindir /x86-unicode "/Users/jason/Library/Caches/electron-builder/nsis/nsis-resources-3.4.1/plugins/x86-unicode"
!include LogicLib.nsh
!include FileFunc.nsh
!include UAC.nsh
!include StdUtils.nsh
!define INSTALL_REGISTRY_KEY "Software\G2CompileOnly"
!define UNINSTALL_REGISTRY_KEY "Software\G2CompileOnlyUninstall"
!define APP_EXECUTABLE_FILENAME "G2CompileOnly.exe"
!define UNINSTALL_FILENAME "G2CompileOnlyUninstall.exe"
!define UNINSTALLER_OUT_FILE "/private/tmp/es-g2-compile-only-vcs63ez2/dummy-uninstaller.bin"
!define BUILD_RESOURCES_DIR "/private/tmp/es-g2-compile-only-vcs63ez2"
!define isUpdated '1 == 0'
Var installMode
!include "/Users/jason/.codex/worktrees/99a3/light-ops-assistant/desktop/build/installer.nsh"
OutFile "/private/tmp/es-g2-compile-only-vcs63ez2/uninstall-COMPILE-ONLY.exe"
Section
WriteUninstaller "$TEMP\G2CompileOnlyUninstall.exe"
SectionEnd
Function un.onInit
!insertmacro customUnInit
FunctionEnd
Section "Uninstall"
!insertmacro customUnInstall
SectionEnd
```


## Actual compile-only evidence: compile-install.log
Raw SHA-256 `9ca0a9d54b0a513f9504aa2c8047391a91fe3916503f7997fd6bf673f59569c1`.

```text
MakeNSIS v3.04 - Copyright 1999-2018 Contributors
See the file COPYING for license details.
Credits can be found in the Users Manual.

Processing script file: "/private/tmp/es-g2-compile-only-vcs63ez2/install.nsi" (UTF8)

Processed 1 file, writing output (x86-unicode):

Output: "/private/tmp/es-g2-compile-only-vcs63ez2/install-COMPILE-ONLY.exe"
Install: 1 page (64 bytes), 1 section (32792 bytes), 1303 instructions (36484 bytes), 1080 strings (12920 bytes), 1 language table (198 bytes).
Uninstall: 1 page (128 bytes), 1 section (32792 bytes), 1 instruction (28 bytes), 192 strings (1228 bytes), 1 language table (194 bytes).
Datablock optimizer saved 93 bytes (~0.0%).

Using zlib compression.

EXE header size:               37888 / 39424 bytes
Install code:                   6764 / 66466 bytes
Install data:                  62693 / 134354 bytes
Uninstall code+data:            1084 / 1584 bytes
CRC (0x764D1441):                  4 / 4 bytes

Total size:                   108433 / 241832 bytes (44.8%)
```


## Actual compile-only evidence: compile-uninstall.log
Raw SHA-256 `2f6322077b3b7273665dc15991b45b7d7bcc9042fb7fdd8c9af60a1c0d978f43`.

```text
MakeNSIS v3.04 - Copyright 1999-2018 Contributors
See the file COPYING for license details.
Credits can be found in the Users Manual.

Processing script file: "/private/tmp/es-g2-compile-only-vcs63ez2/uninstall.nsi" (UTF8)

Processed 1 file, writing output (x86-unicode):
warning 6001: Variable "installMode" not referenced or never set, wasting memory!

Output: "/private/tmp/es-g2-compile-only-vcs63ez2/uninstall-COMPILE-ONLY.exe"
Install: 1 page (64 bytes), 1 section (32792 bytes), 2 instructions (56 bytes), 183 strings (1174 bytes), 1 language table (194 bytes).
Uninstall: 1 page (128 bytes), 1 section (32792 bytes), 376 instructions (10528 bytes), 729 strings (8270 bytes), 1 language table (198 bytes).

Using zlib compression.

EXE header size:               37888 / 39424 bytes
Install code:                    781 / 18288 bytes
Install data:                      0 / 8 bytes
Uninstall code+data:           20821 / 21340 bytes
CRC (0x0EEA6807):                  4 / 4 bytes

Total size:                    59494 / 79064 bytes (75.2%)

1 warning:
  6001: Variable "installMode" not referenced or never set, wasting memory!
```


## Actual compile-only evidence: COMPILE-ONLY-PROVENANCE.json
Raw SHA-256 `f8b3646ff92d09c55597de2baf7a9edce9486f747a0aed369497a86ebbff55d2`.

```text
{
  "meaning": "Syntax/link fixtures only; dummy child/uninstaller payloads; generated fixture exes NEVER EXECUTED; not a Desktop commercial installer",
  "nsisSourceSHA256": "20206065d5ad5f893f9a1283119dce34ee0ff8d95cbdeb2727a60d966d37ffab",
  "compilerSHA256": "f409ceaceb3a424c60f897d826a9bf894b6c6a67c7aae0b44c705c03c981fcb3",
  "pluginSHA256": {
    "StdUtils.dll": "b72e9013a6204e9f01076dc38dabbf30870d44dfc66962adbf73619d4331601e",
    "UAC.dll": "2f7f8fc05dc4fd0d5cda501b47e4433357e887bbfed7292c028d99c73b52dc08",
    "nsProcess.dll": "30c6c3dd3cc7fcea6e6081ce821adc7b2888542dae30bf00e881c0a105eb4d11"
  },
  "fixtureResults": [
    {
      "mode": "install",
      "exitCode": 0,
      "fixtureOnly": true,
      "executed": false,
      "directory": "/private/tmp/es-g2-compile-only-vcs63ez2"
    },
    {
      "mode": "uninstall",
      "exitCode": 0,
      "fixtureOnly": true,
      "executed": false,
      "directory": "/private/tmp/es-g2-compile-only-vcs63ez2"
    }
  ]
}
```


## Reviewer handoff

This is SOURCE review of an immutable local candidate, not a request to edit. If additional context beyond this package is essential, state its exact path/definition and why; return UNKNOWN rather than inventing it. Supply concrete findings even for FAIL. Native Windows evidence is explicitly absent; do not transfer source or test evidence to FIELD. The resulting review will be preserved verbatim and does not authorize implementation or publication.
