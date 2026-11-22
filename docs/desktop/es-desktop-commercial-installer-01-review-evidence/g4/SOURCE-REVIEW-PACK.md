# G4 independent SOURCE review: G3 safety changes + G4 current-user restriction

Target Product 9895dc64c7c2db2ef837bc35b7cbe7777c68e20f; direct G3 Product e6da0c2870b65f07312d3286db4c172d74eef1f0; pre-G3 Product 03491093338d69d13dec694f51f9839e7f60ac30. Branch codex/es-desktop-commercial-installer-01. You are a fresh read-only independent reviewer; you did not implement this candidate and receive no original chat, implementer reasoning or prior review verdict. No tools, edits, builds, Windows connection, install, print or deployment. Scope is SOURCE semantics, not merely test quality. Review contract/scope first then engineering correctness. Give one SOURCE PASS / FAIL / UNKNOWN, specific blocking/nonblocking fileline evidence + minimum correction, boundary violations, missing evidence, architecture risks, acceptance recommendation, and Reviewer Declaration (actual material received/context/files edited). Explicitly distinguish source acceptance from missing Windows/FIELD/signing/commercial evidence. If evidence insufficient choose UNKNOWN, do not fabricate PASS.

Founder G4: first commercial candidate Windows nativeAMD64/x64, current-user, unelevated, single fixed cashier account. all-users, cross-account upgrades/admin-required installation excluded; stop rather than cover/uninstall/migrate an HKLM install. Keep P1/P3/V3/owner-fence/UNKNOWN runtime behavior. G3 requires confirmation before component uninstall and no elevated ExecWait of user-writable code. Existing P2 recovery and interactive SID/shell checks must remain; no new architecture or release guard weakening. No actual Windows install/print or commercial build is authorized. No machine owner writer/cleanup is required for this explicitly current-user-only scope, and none is claimed.

Assess especially: preInit vs initMultiUser ordering; normal/silent uninstall startup before customUnInit; late machine-mode macro override through customHeader; mode page callback force-current flag and rejection before its UAC branches; CLI flags + StdUtils boolean strings; machine presence/access errors in both registry views; nativeAMD64 check; exact current context; fail-safe cancellation/partial/repeat/--updated. Builder templates are UNCHANGED; copied excerpts/full relevant templates follow. Source may retain unreachable legacy all-mode code; verify reachability rather than claiming every shipped upstream UAC byte is removed. Single cashier account is an operational prerequisite and SID/HKCU isolation, not a fabricated global OS account lock.

Evidence: focused116/116 passed, typecheck/JS compile passed, dummy NSIS installer/uninstaller fixtures with late override passed (NOT executed; not real installers). Full suite remains subject to Foundation/CORE governance; no acceptance requested beyond scoped source. V727 has only read-only OS/identity preflight; Windows lifecycle NOT RUN. Signing/Release Manifest unconfigured. Protected runtime/guard bytes preserved, no P1/P3 changes.


## G3 exact NSIS delta
```diff
diff --git a/desktop/build/installer.nsh b/desktop/build/installer.nsh
index d09ad8e2..3af3aebe 100644
--- a/desktop/build/installer.nsh
+++ b/desktop/build/installer.nsh
@@ -26,8 +26,12 @@
 !define ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\3b0d00d3-14c9-55d6-bef2-f6474bb2de71"
 !define ESHOP_NETWORK_ADDON_MARKER_KEY "Software\E-Shop\Desktop\NetworkPrintAddon"
 !define ESHOP_NETWORK_ADDON_VERSION "0.1.0-commercial-rc.10"
+; Separate from builder's registration: --updated removes that registration
+; before replacement, but must not release ownership of the per-user effects.
+!define ESHOP_DESKTOP_OWNER_KEY "Software\E-Shop\Desktop\LifecycleOwner"
 
 Var /GLOBAL eshopInteractiveUserVerified
+Var /GLOBAL eshopInteractiveUserSid
 
 ; A shell-context switch does not change HKCU or the process token. Only the
 ; actual interactive user's token may own the per-user Add-on and Run value.
@@ -36,6 +40,7 @@ Var /GLOBAL eshopInteractiveUserVerified
 Function ${prefix}eshopCheckInteractiveUser
   System::Store S
   StrCpy $eshopInteractiveUserVerified "0"
+  StrCpy $eshopInteractiveUserSid ""
   StrCpy $0 0
   StrCpy $1 0
   StrCpy $2 0
@@ -80,6 +85,14 @@ Function ${prefix}eshopCheckInteractiveUser
   StrCmp $8 0 eshopUserDone
   System::Call 'advapi32::EqualSid(p r6, p r7) i.r8'
   StrCmp $8 0 eshopUserDone
+  StrCpy $9 0
+  System::Call 'advapi32::ConvertSidToStringSidW(p r7, *p.r9) i.r8'
+  StrCmp $8 0 eshopUserDone
+  StrCmp $9 0 eshopUserDone
+  System::Call '*$9(&w${NSIS_MAX_STRLEN}.r8)'
+  StrCpy $eshopInteractiveUserSid $8
+  System::Call 'kernel32::LocalFree(p r9)'
+  StrCmp $eshopInteractiveUserSid "" eshopUserDone
   StrCpy $eshopInteractiveUserVerified "1"
   eshopUserDone:
   ${If} $5 != 0
@@ -115,6 +128,44 @@ FunctionEnd
   ${EndIf}
 !macroend
 
+!macro eshopVerifyMachineOwner
+  ; No adoption of historical machine installs with unknown per-user owner.
+  ; HKLM is administrator-controlled, never populated from an HKCU marker.
+  ReadRegStr $R0 HKLM "${ESHOP_DESKTOP_OWNER_KEY}" OwnerSid
+  ReadRegStr $R3 HKLM "${ESHOP_DESKTOP_OWNER_KEY}" DesktopPath
+  ${If} $R0 != ""
+  ${OrIf} $R3 != ""
+    ${If} $installMode != "all"
+    ${OrIf} $R0 != "$eshopInteractiveUserSid"
+    ${OrIf} $R3 != "$INSTDIR"
+      DetailPrint "The machine Desktop belongs to another or unverifiable Windows owner. Stopping."
+      SetErrorLevel 42
+      Quit
+    ${EndIf}
+  ${ElseIf} $installMode == "all"
+    ReadRegStr $R0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
+    ReadRegStr $R3 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
+    ${If} $R0 != ""
+    ${OrIf} $R3 != ""
+      DetailPrint "This legacy machine Desktop has no verified owner SID. Explicit recovery review is required."
+      SetErrorLevel 42
+      Quit
+    ${EndIf}
+  ${EndIf}
+!macroend
+
+!macro eshopRequireUnelevatedLifecycle
+  ; ExecWait inherits this token. Neither matching SID, Managed=true, CRC,
+  ; version nor a user-writable path proves code is safe to run elevated.
+  ; The existing async ExecShellAsUser helper cannot supply child exit status.
+  ; Until a separately reviewed synchronous route exists, fail BEFORE effects.
+  ${If} ${UAC_IsAdmin}
+    DetailPrint "Elevated combined Desktop/Add-on maintenance is blocked. Run current-user maintenance without elevation."
+    SetErrorLevel 43
+    Quit
+  ${EndIf}
+!macroend
+
 !macro eshopRestoreDesktopContext
   ${If} $installMode == "all"
     SetShellVarContext all
@@ -195,6 +246,7 @@ FunctionEnd
     SetErrorLevel 6
     Quit
   ${EndIf}
+  !insertmacro eshopVerifyMachineOwner
   ClearErrors
 !macroend
 
@@ -249,6 +301,7 @@ FunctionEnd
 !macroend
 
 !macro eshopUninstallPriorVersion
+  !insertmacro eshopRequireUnelevatedLifecycle
   StrCpy $eshopPriorUninstallHandled "1"
 
   ; Do not execute the registered predecessor uninstaller. A predecessor built
@@ -308,6 +361,7 @@ FunctionEnd
 !endif
 
 !macro eshopRequestManagedAddonExit id
+  !insertmacro eshopRequireUnelevatedLifecycle
   !define ESHOP_MANAGED_ADDON_EXIT_ID ${id}
   ; The only permitted process replacement path is the Add-on's existing
   ; Electron safeExit/stopAndWait lifecycle. Unknown or unverifiable installs
@@ -466,6 +520,7 @@ FunctionEnd
 !macroend
 
 !macro eshopPrepareManagedAddonUninstall
+  !insertmacro eshopRequireUnelevatedLifecycle
   ReadRegStr $R0 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
   ${If} $R0 == "true"
     ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Version
@@ -562,6 +617,7 @@ FunctionEnd
     ; result from terminating the bootstrap before a window is available.
     ${If} $eshopDesktopInstallerPhase == "install"
       !insertmacro eshopVerifyInstallContext
+      !insertmacro eshopRequireUnelevatedLifecycle
       SetShellVarContext current
       !insertmacro eshopCheckNetworkAddonInstallState
       ${If} $eshopAddonPrepared != "1"
@@ -602,18 +658,37 @@ FunctionEnd
     Quit
   ${EndIf}
   !insertmacro customCheckAppRunning
-  ; Desktop predecessor handoff must not uninstall the Add-on during upgrade;
-  ; the new Desktop installer upgrades it in place and preserves its state.
-  ${IfNot} ${isUpdated}
-    !insertmacro eshopUninstallCurrentUserAddon
-  ${EndIf}
+  ; Read-only initialization. Assisted uninstall has not been confirmed yet.
   ; The prior-version uninstaller is copied to the installer's temporary
   ; plugin directory. Release $INSTDIR as the working directory before the
   ; ordinary electron-builder uninstall/removal path runs.
   SetOutPath "$TEMP"
 !macroend
 
+; Supported builder hook precedes its ordinary un.install section. Sections
+; execute only after confirmation (or an explicit /S), unlike customUnInit.
+; Do not replace builder's file-removal implementation or confirmation pages.
+!macro customHeader
+  !ifdef BUILD_UNINSTALLER
+    Section "un.-E-Shop lifecycle"
+      !insertmacro eshopConfirmedUninstall
+    SectionEnd
+  !endif
+!macroend
+
+!macro eshopConfirmedUninstall
+  !insertmacro eshopVerifyInstallContext
+  !insertmacro eshopRequireUnelevatedLifecycle
+  !insertmacro customCheckAppRunning
+  ; The verified --updated handoff must retain dependency/configuration.
+  ${IfNot} ${isUpdated}
+    !insertmacro eshopUninstallCurrentUserAddon
+  ${EndIf}
+  SetOutPath "$TEMP"
+!macroend
+
 !macro eshopPrepareNetworkAddon
+  !insertmacro eshopRequireUnelevatedLifecycle
   SetShellVarContext current
   ; All fallible Add-on work precedes the Desktop predecessor handoff. The
   ; existing Desktop and its user data are retained on any dependency failure.
@@ -678,6 +753,7 @@ FunctionEnd
 
 !macro customInstall
   !insertmacro eshopVerifyInteractiveUser
+  !insertmacro eshopRequireUnelevatedLifecycle
   ${If} $eshopAddonPrepared != "1"
     DetailPrint "The pre-removal Add-on preparation was not completed. Stopping."
     SetErrorLevel 38
@@ -700,8 +776,10 @@ FunctionEnd
 !macroend
 
 !macro customUnInstall
+  !insertmacro eshopVerifyInteractiveUser
+  !insertmacro eshopRequireUnelevatedLifecycle
   SetShellVarContext current
-  ; Managed Add-on removal has already completed in customUnInit, before
+  ; Managed Add-on removal has completed in the confirmed section, before
   ; Desktop files and registration are removed. Independent Add-ons are
   ; intentionally preserved because this marker is absent.
   ${IfNot} ${isUpdated}

```

## G4 exact executable/build delta
```diff
diff --git a/desktop/build/current-user-mode.nsh b/desktop/build/current-user-mode.nsh
new file mode 100644
index 00000000..5639dfa7
--- /dev/null
+++ b/desktop/build/current-user-mode.nsh
@@ -0,0 +1,7 @@
+; Loaded by customHeader after assistedInstaller defines initMultiUser, and
+; before the installer/uninstaller expands that macro. No machine fallback.
+!macro setInstallModePerAllUsers
+  DetailPrint "Machine installation is unsupported by this current-user package. Stopping."
+  SetErrorLevel 44
+  Quit
+!macroend
diff --git a/desktop/build/installer.nsh b/desktop/build/installer.nsh
index 3af3aebe..843acc05 100644
--- a/desktop/build/installer.nsh
+++ b/desktop/build/installer.nsh
@@ -7,6 +7,7 @@
 ; includes. Load LogicLib here because the managed Add-on safe-exit function
 ; uses the fail-closed ${If}/${ElseIf} predicates during parsing.
 !include LogicLib.nsh
+!include x64.nsh
 
 ; electron-builder 25 writes the embedded uninstaller and then patches its
 ; icon. Keep both icons byte-compatible so that patching cannot invalidate the
@@ -32,6 +33,69 @@
 
 Var /GLOBAL eshopInteractiveUserVerified
 Var /GLOBAL eshopInteractiveUserSid
+Var /GLOBAL eshopMachineKeyStatus
+
+; Reject presence AND unreadable state, including partial/empty registrations.
+; Both registry views matter even though this package itself is native x64.
+!macro eshopRejectMachineKey key view
+  System::Store S
+  StrCpy $0 0
+  StrCpy $1 -1
+  System::Call 'advapi32::RegOpenKeyExW(p 0x80000002, w "${key}", i 0, i ${view}, *p.r0) i.r1'
+  StrCpy $eshopMachineKeyStatus $1
+  ${If} $1 == 0
+  ${AndIf} $0 != 0
+    System::Call 'advapi32::RegCloseKey(p r0)'
+  ${EndIf}
+  System::Store L
+  ${If} $eshopMachineKeyStatus != 2
+  ${AndIf} $eshopMachineKeyStatus != 3
+    DetailPrint "A machine-wide installation or unreadable registration is incompatible with this current-user package. Nothing was replaced."
+    SetErrorLevel 46
+    Quit
+  ${EndIf}
+!macroend
+
+!macro eshopVerifyCurrentUserScope
+  ${IfNot} ${IsNativeAMD64}
+    DetailPrint "This package requires native Windows x64. Stopping."
+    SetErrorLevel 45
+    Quit
+  ${EndIf}
+  ${If} ${UAC_IsInnerInstance}
+    SetErrorLevel 37
+    Quit
+  ${EndIf}
+  !insertmacro eshopRequireUnelevatedLifecycle
+  ; Use the same parameter parser as the builder's isForAllUsers predicate.
+  ${StdUtils.TestParameter} $R0 "allusers"
+  ${If} $R0 != "false"
+    DetailPrint "This package supports current-user installation only. Stopping."
+    SetErrorLevel 44
+    Quit
+  ${EndIf}
+  !insertmacro eshopRejectMachineKey "${INSTALL_REGISTRY_KEY}" 0x20119
+  !insertmacro eshopRejectMachineKey "${UNINSTALL_REGISTRY_KEY}" 0x20119
+  !insertmacro eshopRejectMachineKey "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" 0x20119
+  !insertmacro eshopRejectMachineKey "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" 0x20119
+  !insertmacro eshopRejectMachineKey "${ESHOP_DESKTOP_OWNER_KEY}" 0x20119
+  !insertmacro eshopRejectMachineKey "${INSTALL_REGISTRY_KEY}" 0x20219
+  !insertmacro eshopRejectMachineKey "${UNINSTALL_REGISTRY_KEY}" 0x20219
+  !insertmacro eshopRejectMachineKey "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" 0x20219
+  !insertmacro eshopRejectMachineKey "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" 0x20219
+  !insertmacro eshopRejectMachineKey "${ESHOP_DESKTOP_OWNER_KEY}" 0x20219
+!macroend
+
+!macro preInit
+  !ifndef BUILD_UNINSTALLER
+    !insertmacro eshopVerifyCurrentUserScope
+  !endif
+!macroend
+
+!macro customInstallMode
+  !insertmacro eshopVerifyCurrentUserScope
+  StrCpy $isForceCurrentInstall "1"
+!macroend
 
 ; A shell-context switch does not change HKCU or the process token. Only the
 ; actual interactive user's token may own the per-user Add-on and Run value.
@@ -178,6 +242,12 @@ FunctionEnd
 !macroend
 
 !macro eshopVerifyInstallContext
+  !insertmacro eshopVerifyCurrentUserScope
+  ${If} $installMode != "CurrentUser"
+    DetailPrint "An unsupported Desktop installation context was selected. Stopping."
+    SetErrorLevel 44
+    Quit
+  ${EndIf}
   !insertmacro eshopVerifyInteractiveUser
   ; initMultiUser owns mode selection and normal Windows elevation. Never
   ; migrate an existing installation to another hive, even via CLI switches.
@@ -593,6 +663,9 @@ FunctionEnd
 !macroend
 
 !macro customCheckAppRunning
+  ; Also runs before initMultiUser in a silent uninstaller. Do not let the
+  ; builder's machine-mode initialization elevate before customUnInit.
+  !insertmacro eshopVerifyCurrentUserScope
   ; This macro replaces electron-builder's tasklist/find + taskkill fallback.
   ; nsProcess result 0 means running and 603 means verified absence. Any other
   ; result fails closed rather than risking an in-use upgrade.
@@ -669,6 +742,13 @@ FunctionEnd
 ; execute only after confirmation (or an explicit /S), unlike customUnInit.
 ; Do not replace builder's file-removal implementation or confirmation pages.
 !macro customHeader
+  ; Assisted builder initialization may elevate an HKLM uninstaller before
+  ; customUnInit. Replace only its machine-mode initializer at this supported
+  ; late hook; retain the existing current-user initializer and builder files.
+  !ifmacrodef setInstallModePerAllUsers
+    !macroundef setInstallModePerAllUsers
+  !endif
+  !include "${BUILD_RESOURCES_DIR}\current-user-mode.nsh"
   !ifdef BUILD_UNINSTALLER
     Section "un.-E-Shop lifecycle"
       !insertmacro eshopConfirmedUninstall
@@ -752,6 +832,7 @@ FunctionEnd
 !macroend
 
 !macro customInstall
+  !insertmacro eshopVerifyCurrentUserScope
   !insertmacro eshopVerifyInteractiveUser
   !insertmacro eshopRequireUnelevatedLifecycle
   ${If} $eshopAddonPrepared != "1"
@@ -776,6 +857,7 @@ FunctionEnd
 !macroend
 
 !macro customUnInstall
+  !insertmacro eshopVerifyCurrentUserScope
   !insertmacro eshopVerifyInteractiveUser
   !insertmacro eshopRequireUnelevatedLifecycle
   SetShellVarContext current
diff --git a/desktop/electron-builder.yml b/desktop/electron-builder.yml
index 32841b0e..24f734c7 100644
--- a/desktop/electron-builder.yml
+++ b/desktop/electron-builder.yml
@@ -45,6 +45,9 @@ win:
 nsis:
   oneClick: false
   perMachine: false
+  selectPerMachineByDefault: false
+  allowElevation: false
+  packElevateHelper: false
   allowToChangeInstallationDirectory: true
   include: build/installer.nsh
   createDesktopShortcut: true

```

## Full target desktop/build/installer.nsh
```text
1: ; E-Shop Desktop preserves its detected current-user or all-users context.
2: ; Upgrades must never replace
3: ; files while the exact Desktop executable is running, and must never force
4: ; terminate the application. The operator exits through the normal tray path.
5:
6: ; electron-builder expands this custom include before its standard NSIS
7: ; includes. Load LogicLib here because the managed Add-on safe-exit function
8: ; uses the fail-closed ${If}/${ElseIf} predicates during parsing.
9: !include LogicLib.nsh
10: !include x64.nsh
11:
12: ; electron-builder 25 writes the embedded uninstaller and then patches its
13: ; icon. Keep both icons byte-compatible so that patching cannot invalidate the
14: ; embedded uninstaller's NSIS CRC.
15: !define /ifndef MUI_ICON "${NSISDIR}\Contrib\Graphics\Icons\modern-install.ico"
16: !define /ifndef MUI_UNICON "${MUI_ICON}"
17: !if "${MUI_ICON}" != "${MUI_UNICON}"
18:   !error "E-Shop Desktop requires matching installer/uninstaller icons"
19: !endif
20:
21: !define ESHOP_DESKTOP_AUTOSTART_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
22: !define ESHOP_DESKTOP_AUTOSTART_VALUE "E-Shop Desktop"
23: !define ESHOP_NETWORK_ADDON_INSTALLER "$INSTDIR\resources\network-print-addon\E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
24: !define ESHOP_NETWORK_ADDON_ROOT "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
25: !define ESHOP_NETWORK_ADDON_UNINSTALLER "${ESHOP_NETWORK_ADDON_ROOT}\Uninstall-E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
26: !define ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY "Software\3b0d00d3-14c9-55d6-bef2-f6474bb2de71"
27: !define ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\3b0d00d3-14c9-55d6-bef2-f6474bb2de71"
28: !define ESHOP_NETWORK_ADDON_MARKER_KEY "Software\E-Shop\Desktop\NetworkPrintAddon"
29: !define ESHOP_NETWORK_ADDON_VERSION "0.1.0-commercial-rc.10"
30: ; Separate from builder's registration: --updated removes that registration
31: ; before replacement, but must not release ownership of the per-user effects.
32: !define ESHOP_DESKTOP_OWNER_KEY "Software\E-Shop\Desktop\LifecycleOwner"
33:
34: Var /GLOBAL eshopInteractiveUserVerified
35: Var /GLOBAL eshopInteractiveUserSid
36: Var /GLOBAL eshopMachineKeyStatus
37:
38: ; Reject presence AND unreadable state, including partial/empty registrations.
39: ; Both registry views matter even though this package itself is native x64.
40: !macro eshopRejectMachineKey key view
41:   System::Store S
42:   StrCpy $0 0
43:   StrCpy $1 -1
44:   System::Call 'advapi32::RegOpenKeyExW(p 0x80000002, w "${key}", i 0, i ${view}, *p.r0) i.r1'
45:   StrCpy $eshopMachineKeyStatus $1
46:   ${If} $1 == 0
47:   ${AndIf} $0 != 0
48:     System::Call 'advapi32::RegCloseKey(p r0)'
49:   ${EndIf}
50:   System::Store L
51:   ${If} $eshopMachineKeyStatus != 2
52:   ${AndIf} $eshopMachineKeyStatus != 3
53:     DetailPrint "A machine-wide installation or unreadable registration is incompatible with this current-user package. Nothing was replaced."
54:     SetErrorLevel 46
55:     Quit
56:   ${EndIf}
57: !macroend
58:
59: !macro eshopVerifyCurrentUserScope
60:   ${IfNot} ${IsNativeAMD64}
61:     DetailPrint "This package requires native Windows x64. Stopping."
62:     SetErrorLevel 45
63:     Quit
64:   ${EndIf}
65:   ${If} ${UAC_IsInnerInstance}
66:     SetErrorLevel 37
67:     Quit
68:   ${EndIf}
69:   !insertmacro eshopRequireUnelevatedLifecycle
70:   ; Use the same parameter parser as the builder's isForAllUsers predicate.
71:   ${StdUtils.TestParameter} $R0 "allusers"
72:   ${If} $R0 != "false"
73:     DetailPrint "This package supports current-user installation only. Stopping."
74:     SetErrorLevel 44
75:     Quit
76:   ${EndIf}
77:   !insertmacro eshopRejectMachineKey "${INSTALL_REGISTRY_KEY}" 0x20119
78:   !insertmacro eshopRejectMachineKey "${UNINSTALL_REGISTRY_KEY}" 0x20119
79:   !insertmacro eshopRejectMachineKey "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" 0x20119
80:   !insertmacro eshopRejectMachineKey "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" 0x20119
81:   !insertmacro eshopRejectMachineKey "${ESHOP_DESKTOP_OWNER_KEY}" 0x20119
82:   !insertmacro eshopRejectMachineKey "${INSTALL_REGISTRY_KEY}" 0x20219
83:   !insertmacro eshopRejectMachineKey "${UNINSTALL_REGISTRY_KEY}" 0x20219
84:   !insertmacro eshopRejectMachineKey "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" 0x20219
85:   !insertmacro eshopRejectMachineKey "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" 0x20219
86:   !insertmacro eshopRejectMachineKey "${ESHOP_DESKTOP_OWNER_KEY}" 0x20219
87: !macroend
88:
89: !macro preInit
90:   !ifndef BUILD_UNINSTALLER
91:     !insertmacro eshopVerifyCurrentUserScope
92:   !endif
93: !macroend
94:
95: !macro customInstallMode
96:   !insertmacro eshopVerifyCurrentUserScope
97:   StrCpy $isForceCurrentInstall "1"
98: !macroend
99:
100: ; A shell-context switch does not change HKCU or the process token. Only the
101: ; actual interactive user's token may own the per-user Add-on and Run value.
102: ; Refuse missing shells, another session, another account and unreadable tokens.
103: !macro eshopInteractiveUserFunction prefix
104: Function ${prefix}eshopCheckInteractiveUser
105:   System::Store S
106:   StrCpy $eshopInteractiveUserVerified "0"
107:   StrCpy $eshopInteractiveUserSid ""
108:   StrCpy $0 0
109:   StrCpy $1 0
110:   StrCpy $2 0
111:   StrCpy $3 0
112:   StrCpy $5 0
113:   System::Call 'user32::GetShellWindow() p.r6'
114:   StrCmp $6 0 eshopUserDone
115:   System::Call 'user32::GetWindowThreadProcessId(p r6, *i.r7) i.r8'
116:   StrCmp $8 0 eshopUserDone
117:   StrCmp $7 0 eshopUserDone
118:   System::Call 'kernel32::ProcessIdToSessionId(i r7, *i.r4) i.r8'
119:   StrCmp $8 0 eshopUserDone
120:   System::Call 'kernel32::GetCurrentProcessId() i.r8'
121:   System::Call 'kernel32::ProcessIdToSessionId(i r8, *i.r9) i.r8'
122:   StrCmp $8 0 eshopUserDone
123:   StrCmp $4 $9 0 eshopUserDone
124:   System::Call 'kernel32::WTSGetActiveConsoleSessionId() i.r8'
125:   StrCmp $8 -1 eshopUserDone
126:   StrCmp $4 $8 0 eshopUserDone
127:   System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r7) p.r0'
128:   StrCmp $0 0 eshopUserDone
129:   System::Call 'advapi32::OpenProcessToken(p r0, i 8, *p.r1) i.r8'
130:   StrCmp $8 0 eshopUserDone
131:   System::Alloc 256
132:   Pop $2
133:   StrCmp $2 0 eshopUserDone
134:   System::Alloc 256
135:   Pop $3
136:   StrCmp $3 0 eshopUserDone
137:   System::Call 'advapi32::GetTokenInformation(p r1, i 1, p r2, i 256, *i.r9) i.r8'
138:   StrCmp $8 0 eshopUserDone
139:   System::Call 'kernel32::GetCurrentProcess() p.r4'
140:   System::Call 'advapi32::OpenProcessToken(p r4, i 8, *p.r5) i.r8'
141:   StrCmp $8 0 eshopUserDone
142:   System::Call 'advapi32::GetTokenInformation(p r5, i 1, p r3, i 256, *i.r9) i.r8'
143:   StrCmp $8 0 eshopUserDone
144:   System::Call '*$2(p.r6)'
145:   System::Call '*$3(p.r7)'
146:   System::Call 'advapi32::IsValidSid(p r6) i.r8'
147:   StrCmp $8 0 eshopUserDone
148:   System::Call 'advapi32::IsValidSid(p r7) i.r8'
149:   StrCmp $8 0 eshopUserDone
150:   System::Call 'advapi32::EqualSid(p r6, p r7) i.r8'
151:   StrCmp $8 0 eshopUserDone
152:   StrCpy $9 0
153:   System::Call 'advapi32::ConvertSidToStringSidW(p r7, *p.r9) i.r8'
154:   StrCmp $8 0 eshopUserDone
155:   StrCmp $9 0 eshopUserDone
156:   System::Call '*$9(&w${NSIS_MAX_STRLEN}.r8)'
157:   StrCpy $eshopInteractiveUserSid $8
158:   System::Call 'kernel32::LocalFree(p r9)'
159:   StrCmp $eshopInteractiveUserSid "" eshopUserDone
160:   StrCpy $eshopInteractiveUserVerified "1"
161:   eshopUserDone:
162:   ${If} $5 != 0
163:     System::Call 'kernel32::CloseHandle(p r5)'
164:   ${EndIf}
165:   ${If} $1 != 0
166:     System::Call 'kernel32::CloseHandle(p r1)'
167:   ${EndIf}
168:   ${If} $0 != 0
169:     System::Call 'kernel32::CloseHandle(p r0)'
170:   ${EndIf}
171:   System::Free $2
172:   System::Free $3
173:   System::Store L
174: FunctionEnd
175: !macroend
176: !ifdef BUILD_UNINSTALLER
177:   !insertmacro eshopInteractiveUserFunction "un."
178: !else
179:   !insertmacro eshopInteractiveUserFunction ""
180: !endif
181:
182: !macro eshopVerifyInteractiveUser
183:   !ifdef BUILD_UNINSTALLER
184:     Call un.eshopCheckInteractiveUser
185:   !else
186:     Call eshopCheckInteractiveUser
187:   !endif
188:   ${If} $eshopInteractiveUserVerified != "1"
189:     DetailPrint "Installer account must match the interactive Windows user. Installation stopped."
190:     SetErrorLevel 36
191:     Quit
192:   ${EndIf}
193: !macroend
194:
195: !macro eshopVerifyMachineOwner
196:   ; No adoption of historical machine installs with unknown per-user owner.
197:   ; HKLM is administrator-controlled, never populated from an HKCU marker.
198:   ReadRegStr $R0 HKLM "${ESHOP_DESKTOP_OWNER_KEY}" OwnerSid
199:   ReadRegStr $R3 HKLM "${ESHOP_DESKTOP_OWNER_KEY}" DesktopPath
200:   ${If} $R0 != ""
201:   ${OrIf} $R3 != ""
202:     ${If} $installMode != "all"
203:     ${OrIf} $R0 != "$eshopInteractiveUserSid"
204:     ${OrIf} $R3 != "$INSTDIR"
205:       DetailPrint "The machine Desktop belongs to another or unverifiable Windows owner. Stopping."
206:       SetErrorLevel 42
207:       Quit
208:     ${EndIf}
209:   ${ElseIf} $installMode == "all"
210:     ReadRegStr $R0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
211:     ReadRegStr $R3 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
212:     ${If} $R0 != ""
213:     ${OrIf} $R3 != ""
214:       DetailPrint "This legacy machine Desktop has no verified owner SID. Explicit recovery review is required."
215:       SetErrorLevel 42
216:       Quit
217:     ${EndIf}
218:   ${EndIf}
219: !macroend
220:
221: !macro eshopRequireUnelevatedLifecycle
222:   ; ExecWait inherits this token. Neither matching SID, Managed=true, CRC,
223:   ; version nor a user-writable path proves code is safe to run elevated.
224:   ; The existing async ExecShellAsUser helper cannot supply child exit status.
225:   ; Until a separately reviewed synchronous route exists, fail BEFORE effects.
226:   ${If} ${UAC_IsAdmin}
227:     DetailPrint "Elevated combined Desktop/Add-on maintenance is blocked. Run current-user maintenance without elevation."
228:     SetErrorLevel 43
229:     Quit
230:   ${EndIf}
231: !macroend
232:
233: !macro eshopRestoreDesktopContext
234:   ${If} $installMode == "all"
235:     SetShellVarContext all
236:   ${ElseIf} $installMode == "CurrentUser"
237:     SetShellVarContext current
238:   ${Else}
239:     SetErrorLevel 7
240:     Quit
241:   ${EndIf}
242: !macroend
243:
244: !macro eshopVerifyInstallContext
245:   !insertmacro eshopVerifyCurrentUserScope
246:   ${If} $installMode != "CurrentUser"
247:     DetailPrint "An unsupported Desktop installation context was selected. Stopping."
248:     SetErrorLevel 44
249:     Quit
250:   ${EndIf}
251:   !insertmacro eshopVerifyInteractiveUser
252:   ; initMultiUser owns mode selection and normal Windows elevation. Never
253:   ; migrate an existing installation to another hive, even via CLI switches.
254:   ReadRegStr $R5 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
255:   ReadRegStr $R6 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
256:   ReadRegStr $R7 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
257:   ReadRegStr $R8 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
258:   ${If} $R5 != ""
259:   ${OrIf} $R6 != ""
260:     ${If} $R7 != ""
261:     ${OrIf} $R8 != ""
262:       DetailPrint "Conflicting E-Shop Desktop installation registrations. Stopping."
263:       SetErrorLevel 6
264:       Quit
265:     ${EndIf}
266:   ${EndIf}
267:
268:   ${If} $installMode == "all"
269:     ${IfNot} ${UAC_IsAdmin}
270:       DetailPrint "Start this installer already elevated as the same interactive Windows account."
271:       SetErrorLevel 8
272:       Quit
273:     ${EndIf}
274:     SetShellVarContext all
275:     ${If} $R5 != ""
276:     ${OrIf} $R6 != ""
277:       DetailPrint "The registered Desktop installation is current-user. Stopping."
278:       SetErrorLevel 7
279:       Quit
280:     ${EndIf}
281:   ${ElseIf} $installMode == "CurrentUser"
282:     SetShellVarContext current
283:     ${If} $R7 != ""
284:     ${OrIf} $R8 != ""
285:       DetailPrint "The registered Desktop installation is all-users. Stopping."
286:       SetErrorLevel 7
287:       Quit
288:     ${EndIf}
289:   ${Else}
290:     DetailPrint "The Desktop installation context is unknown. Stopping."
291:     SetErrorLevel 7
292:     Quit
293:   ${EndIf}
294:
295:   ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
296:   ReadRegStr $R2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
297:   ${If} $R1 != ""
298:   ${OrIf} $R2 != ""
299:     ${If} $R1 == ""
300:     ${OrIf} $R2 == ""
301:     ${OrIf} $R1 != "$INSTDIR"
302:       DetailPrint "The existing Desktop context or installation path cannot be preserved. Stopping."
303:       SetErrorLevel 4
304:       Quit
305:     ${EndIf}
306:   ${ElseIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
307:     DetailPrint "An unregistered Desktop installation already occupies this path. Stopping."
308:     SetErrorLevel 4
309:     Quit
310:   ${EndIf}
311:
312:   ; The frozen lifecycle owns one HKCU Run value, never a second machine Run.
313:   ReadRegStr $R9 HKLM "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"
314:   ${If} $R9 != ""
315:     DetailPrint "An unexpected machine Desktop auto-start entry requires review. Stopping."
316:     SetErrorLevel 6
317:     Quit
318:   ${EndIf}
319:   !insertmacro eshopVerifyMachineOwner
320:   ClearErrors
321: !macroend
322:
323: !ifndef BUILD_UNINSTALLER
324: Var /GLOBAL eshopDesktopInstallerPhase
325: Var /GLOBAL eshopPriorUninstallHandled
326: Var /GLOBAL eshopAddonPrepared
327: Var /GLOBAL eshopInstallerSha256
328:
329: ; The custom include is expanded before electron-builder's installUtil.nsh, so
330: ; its GetInQuotes helper is not available to customInit. Keep a private,
331: ; equivalent parser here to validate the registered predecessor path without
332: ; weakening the fail-closed identity check.
333: Function eshopGetQuotedPath
334:   Exch $R0
335:   Push $R1
336:   Push $R2
337:   Push $R3
338:
339:   StrCpy $R2 -1
340:   IntOp $R2 $R2 + 1
341:   StrCpy $R3 $R0 1 $R2
342:   StrCmp $R3 "" 0 +3
343:   StrCpy $R0 ""
344:   Goto eshopGetQuotedPathDone
345:   StrCmp $R3 '"' 0 -5
346:
347:   IntOp $R2 $R2 + 1
348:   StrCpy $R0 $R0 "" $R2
349:
350:   StrCpy $R2 0
351:   IntOp $R2 $R2 + 1
352:   StrCpy $R3 $R0 1 $R2
353:   StrCmp $R3 "" 0 +3
354:   StrCpy $R0 ""
355:   Goto eshopGetQuotedPathDone
356:   StrCmp $R3 '"' 0 -5
357:
358:   StrCpy $R0 $R0 $R2
359:   eshopGetQuotedPathDone:
360:
361:   Pop $R3
362:   Pop $R2
363:   Pop $R1
364:   Exch $R0
365: FunctionEnd
366:
367: !macro eshopGetQuotedPath Var Str
368:   Push "${Str}"
369:   Call eshopGetQuotedPath
370:   Pop "${Var}"
371: !macroend
372:
373: !macro eshopUninstallPriorVersion
374:   !insertmacro eshopRequireUnelevatedLifecycle
375:   StrCpy $eshopPriorUninstallHandled "1"
376:
377:   ; Do not execute the registered predecessor uninstaller. A predecessor built
378:   ; before this lifecycle fix can have an invalid embedded CRC and still be
379:   ; registered successfully. Use this Candidate's CRC-verified uninstaller for
380:   ; the same appId instead, while retaining AppData through --updated.
381:   ClearErrors
382:   ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
383:   ReadRegStr $R2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
384:   ${If} $R1 != ""
385:   ${OrIf} $R2 != ""
386:     !insertmacro eshopGetQuotedPath $R3 "$R2"
387:     ${If} $R1 == ""
388:     ${OrIf} $R2 == ""
389:     ${OrIf} $R3 != "$R1\${UNINSTALL_FILENAME}"
390:     ${OrIfNot} ${FileExists} "$R1\${APP_EXECUTABLE_FILENAME}"
391:     ${OrIfNot} ${FileExists} "$R3"
392:       DetailPrint "The prior E-Shop Desktop installation cannot be verified. Stopping."
393:       SetErrorLevel 4
394:       Quit
395:     ${EndIf}
396:
397:     ${If} $installMode == "all"
398:       ${IfNot} ${UAC_IsAdmin}
399:         DetailPrint "A machine Desktop upgrade requires normal administrator elevation. Stopping."
400:         SetErrorLevel 8
401:         Quit
402:       ${EndIf}
403:       StrCpy $R6 "/allusers"
404:     ${Else}
405:       StrCpy $R6 "/currentuser"
406:     ${EndIf}
407:
408:     InitPluginsDir
409:     SetOutPath "$PLUGINSDIR"
410:     File /oname=eshop-current-uninstaller.exe "${UNINSTALLER_OUT_FILE}"
411:     SetOutPath "$TEMP"
412:     ExecWait '"$PLUGINSDIR\eshop-current-uninstaller.exe" /S /KEEP_APP_DATA $R6 --keep-shortcuts --updated _?=$R1' $R0
413:     ${If} $R0 != 0
414:       DetailPrint "The verified prior-version uninstall handoff failed with exit code $R0."
415:       SetErrorLevel 5
416:       Quit
417:     ${EndIf}
418:
419:     ReadRegStr $R4 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
420:     ReadRegStr $R5 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
421:     ${If} $R4 != ""
422:     ${OrIf} $R5 != ""
423:       DetailPrint "The prior E-Shop Desktop installation remained registered. Stopping."
424:       SetErrorLevel 5
425:       Quit
426:     ${EndIf}
427:   ${EndIf}
428:   ; Generic builder fallback must see no competing or recreated registration.
429:   !insertmacro eshopVerifyInstallContext
430: !macroend
431: !endif
432:
433: !macro eshopRequestManagedAddonExit id
434:   !insertmacro eshopRequireUnelevatedLifecycle
435:   !define ESHOP_MANAGED_ADDON_EXIT_ID ${id}
436:   ; The only permitted process replacement path is the Add-on's existing
437:   ; Electron safeExit/stopAndWait lifecycle. Unknown or unverifiable installs
438:   ; remain fail-closed and are never sent a maintenance command.
439:   nsProcess::_FindProcess /NOUNLOAD "E-Shop-Network-Print-Addon.exe"
440:   Pop $R0
441:   ${If} $R0 == 603
442:     Goto eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}
443:   ${ElseIf} $R0 != 0
444:     DetailPrint "Unable to verify whether E-Shop Network Print Add-on is running. Stopping."
445:     SetErrorLevel 27
446:     Quit
447:   ${EndIf}
448:   ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
449:   ${If} $R1 != "true"
450:     DetailPrint "A running unmanaged Network Print Add-on cannot be safely replaced. Stopping."
451:     IfSilent +2 0
452:       MessageBox MB_OK|MB_ICONSTOP "The Network Print Add-on is running but is not verified as Desktop-managed. Nothing was replaced."
453:     SetErrorLevel 26
454:     Quit
455:   ${EndIf}
456:   IfFileExists "${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" 0 eshopNetworkAddonExitMissing_${ESHOP_MANAGED_ADDON_EXIT_ID}
457:   ClearErrors
458:   ExecWait '"${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" --installer-upgrade' $R2
459:   ${If} ${Errors}
460:   ${OrIf} $R2 != 0
461:     DetailPrint "The managed Network Print Add-on did not accept the safe-exit request. Stopping."
462:     SetErrorLevel 27
463:     Quit
464:   ${EndIf}
465:   StrCpy $R3 0
466:   eshopNetworkAddonExitWait_${ESHOP_MANAGED_ADDON_EXIT_ID}:
467:     nsProcess::_FindProcess /NOUNLOAD "E-Shop-Network-Print-Addon.exe"
468:     Pop $R0
469:     ${If} $R0 == 603
470:       Goto eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}
471:     ${ElseIf} $R0 != 0
472:       DetailPrint "Unable to verify Network Print Add-on exit. Stopping."
473:       SetErrorLevel 27
474:       Quit
475:     ${EndIf}
476:     IntCmp $R3 120 eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitSleep_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID}
477:   eshopNetworkAddonExitSleep_${ESHOP_MANAGED_ADDON_EXIT_ID}:
478:     Sleep 250
479:     IntOp $R3 $R3 + 1
480:     Goto eshopNetworkAddonExitWait_${ESHOP_MANAGED_ADDON_EXIT_ID}
481:   eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID}:
482:     DetailPrint "The managed Network Print Add-on did not exit safely before timeout. Stopping."
483:     IfSilent +2 0
484:       MessageBox MB_OK|MB_ICONSTOP "The Network Print Add-on could not finish safely. Nothing was replaced."
485:     SetErrorLevel 27
486:     Quit
487:   eshopNetworkAddonExitMissing_${ESHOP_MANAGED_ADDON_EXIT_ID}:
488:     DetailPrint "The managed Network Print Add-on executable is missing. Stopping."
489:     SetErrorLevel 31
490:     Quit
491:   eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}:
492:   !undef ESHOP_MANAGED_ADDON_EXIT_ID
493: !macroend
494:
495: !macro eshopCheckNetworkAddonProcess id
496:   ; Run before any Desktop predecessor handoff or Desktop file removal. A
497:   ; verified managed resident is asked to drain and exit; every other process
498:   ; state fails closed before files or registrations can be replaced.
499:   !insertmacro eshopRequestManagedAddonExit ${id}
500: !macroend
501:
502: !macro eshopCheckNetworkAddonInstallState
503:   ; Recovery belongs to these exact outer installer bytes, including its
504:   ; embedded dependency, not merely a reused version string or local marker.
505:   ${StdUtils.HashFile} $eshopInstallerSha256 "SHA2-256" "$EXEPATH"
506:   StrLen $R7 $eshopInstallerSha256
507:   ${If} $R7 != 64
508:     DetailPrint "The installer recovery identity could not be verified. Stopping."
509:     SetErrorLevel 41
510:     Quit
511:   ${EndIf}
512:   !insertmacro eshopCheckNetworkAddonProcess state
513:   ; Mirror the Add-on installer's fail-closed identity checks before the
514:   ; Desktop predecessor can be removed. An unrelated machine-wide install or
515:   ; malformed current-user install must never be silently replaced.
516:   ReadRegStr $R4 HKLM "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" InstallLocation
517:   ${If} $R4 != ""
518:     DetailPrint "A machine-wide Network Print Add-on installation is incompatible. Stopping."
519:     SetErrorLevel 28
520:     Quit
521:   ${EndIf}
522:   ReadRegStr $R4 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" InstallLocation
523:   ReadRegStr $R5 HKCU "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" UninstallString
524:   ReadRegStr $R6 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
525:   ReadRegStr $R7 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion
526:   ${If} $R7 != ""
527:     ReadRegStr $R8 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath
528:     ReadRegStr $R9 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode
529:     ${If} $R7 != "${ESHOP_NETWORK_ADDON_VERSION}"
530:     ${OrIf} $R8 != "$INSTDIR"
531:     ${OrIf} $R9 != "$installMode"
532:       DetailPrint "A different installer recovery is pending. Nothing was replaced."
533:       SetErrorLevel 40
534:       Quit
535:     ${EndIf}
536:     ReadRegStr $R8 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256
537:     ${If} $R8 != "$eshopInstallerSha256"
538:       DetailPrint "Recovery requires the exact original installer file. Nothing was replaced."
539:       SetErrorLevel 40
540:       Quit
541:     ${EndIf}
542:     ; Retry only our fixed embedded installer, never an arbitrary registered
543:     ; command. Its own fail-closed partial-install checks remain authoritative.
544:     ${If} $R4 != ""
545:     ${AndIf} $R4 != "${ESHOP_NETWORK_ADDON_ROOT}"
546:       SetErrorLevel 29
547:       Quit
548:     ${EndIf}
549:     ${If} $R5 != ""
550:     ${AndIf} $R5 != '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /currentuser'
551:       SetErrorLevel 29
552:       Quit
553:     ${EndIf}
554:     Goto eshopNetworkAddonStateChecked
555:   ${EndIf}
556:   ${If} $R4 != ""
557:   ${OrIf} $R5 != ""
558:     ${If} $R6 != "true"
559:       ; A separately installed Add-on is never silently adopted by Desktop.
560:       ; The merchant must remove that legacy surface before retrying the
561:       ; single-installer package; this preserves explicit lifecycle ownership.
562:       DetailPrint "An independently installed Network Print Add-on cannot be adopted. Stopping."
563:       SetErrorLevel 32
564:       Quit
565:     ${EndIf}
566:     ${If} $R4 != "${ESHOP_NETWORK_ADDON_ROOT}"
567:     ${OrIf} $R5 == ""
568:       DetailPrint "The existing Network Print Add-on installation cannot be verified. Stopping."
569:       SetErrorLevel 29
570:       Quit
571:     ${EndIf}
572:     ReadRegStr $R6 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" KeepShortcuts
573:     ${If} $R6 != "true"
574:       DetailPrint "Existing Network Print Add-on shortcut ownership cannot be preserved. Stopping."
575:       SetErrorLevel 30
576:       Quit
577:     ${EndIf}
578:     IfFileExists "${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" 0 eshopNetworkAddonProgramMissing
579:   ${ElseIf} $R6 == "true"
580:     DetailPrint "The Desktop Add-on ownership marker has no matching installation. Stopping."
581:     SetErrorLevel 33
582:     Quit
583:   ${EndIf}
584:   Goto eshopNetworkAddonStateChecked
585:   eshopNetworkAddonProgramMissing:
586:     DetailPrint "The existing Network Print Add-on program is missing. Stopping."
587:     SetErrorLevel 31
588:     Quit
589:   eshopNetworkAddonStateChecked:
590: !macroend
591:
592: !macro eshopPrepareManagedAddonUninstall
593:   !insertmacro eshopRequireUnelevatedLifecycle
594:   ReadRegStr $R0 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
595:   ${If} $R0 == "true"
596:     ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Version
597:     ${If} $R1 != "${ESHOP_NETWORK_ADDON_VERSION}"
598:       DetailPrint "The managed Network Print Add-on version is not compatible. Stopping."
599:       SetErrorLevel 25
600:       Quit
601:     ${EndIf}
602:     !insertmacro eshopCheckNetworkAddonProcess uninstall
603:     IfFileExists "${ESHOP_NETWORK_ADDON_UNINSTALLER}" 0 eshopNetworkAddonUninstallerMissingPreflight
604:     ClearErrors
605:     ExecWait '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /S' $R2
606:     ${If} ${Errors}
607:     ${OrIf} $R2 != 0
608:       DetailPrint "The managed Network Print Add-on uninstall failed with exit code $R2. Stopping."
609:       SetErrorLevel 22
610:       Quit
611:     ${EndIf}
612:     DeleteRegKey HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}"
613:     Goto eshopNetworkAddonUninstallPrepared
614:     eshopNetworkAddonUninstallerMissingPreflight:
615:       DetailPrint "The managed Network Print Add-on uninstaller is missing. Stopping."
616:       SetErrorLevel 23
617:       Quit
618:   ${EndIf}
619:   eshopNetworkAddonUninstallPrepared:
620: !macroend
621:
622: !macro eshopVerifyManagedAddonLifecycle
623:   ; ExecWait success only proves that the bundled helper process returned 0.
624:   ; The managed marker is written only after the existing Add-on installer
625:   ; contract is observable on disk and in the current-user registrations.
626:   ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" InstallLocation
627:   ReadRegStr $R2 HKCU "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" UninstallString
628:   ReadRegStr $R3 HKCU "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" DisplayVersion
629:   ReadRegStr $R4 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" KeepShortcuts
630:   ReadRegStr $R5 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" ShortcutName
631:   ${If} $R1 != "${ESHOP_NETWORK_ADDON_ROOT}"
632:   ${OrIf} $R2 != '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /currentuser'
633:   ${OrIf} $R3 != "${ESHOP_NETWORK_ADDON_VERSION}"
634:   ${OrIf} $R4 != "true"
635:     DetailPrint "The managed Network Print Add-on registration is incomplete. Stopping."
636:     SetErrorLevel 34
637:     Quit
638:   ${EndIf}
639:   StrCmp $R5 "E-Shop Network Print Add-on" eshopNetworkAddonLifecycleShortcutNameOk
640:   StrCmp $R5 "E-Shop Network Print Add-on (TEST ONLY)" eshopNetworkAddonLifecycleShortcutNameOk 0
641:     DetailPrint "The managed Network Print Add-on registration is not an official product entry. Stopping."
642:     SetErrorLevel 34
643:     Quit
644:   eshopNetworkAddonLifecycleShortcutNameOk:
645:   IfFileExists "${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" 0 eshopNetworkAddonLifecycleMissing
646:   IfFileExists "${ESHOP_NETWORK_ADDON_UNINSTALLER}" 0 eshopNetworkAddonLifecycleMissing
647:   IfFileExists "$DESKTOP\店小二收银.lnk" 0 eshopNetworkAddonLifecycleMissing
648:   IfFileExists "$SMPROGRAMS\店小二\管理与维护\Network 打印设置.lnk" 0 eshopNetworkAddonLifecycleMissing
649:   IfFileExists "$SMPROGRAMS\店小二\Desktop 门店绑定.lnk" 0 eshopNetworkAddonLifecycleMissing
650:   IfFileExists "$SMPROGRAMS\店小二\卸载 Network Print.lnk" 0 eshopNetworkAddonLifecycleMissing
651:   Goto eshopNetworkAddonLifecycleVerified
652:   eshopNetworkAddonLifecycleMissing:
653:     DetailPrint "The managed Network Print Add-on lifecycle artifacts are incomplete. Stopping."
654:     SetErrorLevel 34
655:     Quit
656:   eshopNetworkAddonLifecycleVerified:
657: !macroend
658:
659: !macro eshopUninstallCurrentUserAddon
660:   SetShellVarContext current
661:   !insertmacro eshopPrepareManagedAddonUninstall
662:   !insertmacro eshopRestoreDesktopContext
663: !macroend
664:
665: !macro customCheckAppRunning
666:   ; Also runs before initMultiUser in a silent uninstaller. Do not let the
667:   ; builder's machine-mode initialization elevate before customUnInit.
668:   !insertmacro eshopVerifyCurrentUserScope
669:   ; This macro replaces electron-builder's tasklist/find + taskkill fallback.
670:   ; nsProcess result 0 means running and 603 means verified absence. Any other
671:   ; result fails closed rather than risking an in-use upgrade.
672:   nsProcess::_FindProcess /NOUNLOAD "${APP_EXECUTABLE_FILENAME}"
673:   Pop $R0
674:   ${If} $R0 == 0
675:     DetailPrint "Exit E-Shop Desktop safely before continuing."
676:     IfSilent +2 0
677:       MessageBox MB_OK|MB_ICONSTOP "Exit E-Shop Desktop from its tray menu, then retry the installer."
678:     SetErrorLevel 2
679:     Quit
680:   ${ElseIf} $R0 != 603
681:     DetailPrint "Unable to verify whether E-Shop Desktop is running. Stopping."
682:     SetErrorLevel 3
683:     Quit
684:   ${EndIf}
685:
686:   !ifndef BUILD_UNINSTALLER
687:     ; Run the Add-on preflight after the assisted installer has entered its
688:     ; visible install flow, but before any prior Desktop handoff or removal.
689:     ; Keeping this out of customInit prevents an unexpected process/plugin
690:     ; result from terminating the bootstrap before a window is available.
691:     ${If} $eshopDesktopInstallerPhase == "install"
692:       !insertmacro eshopVerifyInstallContext
693:       !insertmacro eshopRequireUnelevatedLifecycle
694:       SetShellVarContext current
695:       !insertmacro eshopCheckNetworkAddonInstallState
696:       ${If} $eshopAddonPrepared != "1"
697:         !insertmacro eshopPrepareNetworkAddon
698:       ${EndIf}
699:       !insertmacro eshopRestoreDesktopContext
700:     ${EndIf}
701:     ${If} $eshopDesktopInstallerPhase == "install"
702:     ${AndIf} $eshopPriorUninstallHandled != "1"
703:       !insertmacro eshopUninstallPriorVersion
704:     ${EndIf}
705:   !endif
706: !macroend
707:
708: !macro customInit
709:   ; Builder skips the section process/predecessor check in an elevated inner
710:   ; instance. Do not let that path bypass our pre-removal dependency gate.
711:   ${If} ${UAC_IsInnerInstance}
712:     DetailPrint "Restart the installer already elevated as the same interactive Windows account."
713:     SetErrorLevel 37
714:     Quit
715:   ${EndIf}
716:   !insertmacro eshopVerifyInstallContext
717:   StrCpy $eshopDesktopInstallerPhase "init"
718:   !insertmacro customCheckAppRunning
719:   StrCpy $eshopDesktopInstallerPhase "install"
720: !macroend
721:
722: !macro customUnInit
723:   !insertmacro eshopVerifyInstallContext
724:   ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
725:   ReadRegStr $R2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
726:   ${If} $R1 == ""
727:   ${OrIf} $R2 == ""
728:   ${OrIf} $R1 != "$INSTDIR"
729:     DetailPrint "The Desktop uninstall registration cannot be verified. Stopping."
730:     SetErrorLevel 4
731:     Quit
732:   ${EndIf}
733:   !insertmacro customCheckAppRunning
734:   ; Read-only initialization. Assisted uninstall has not been confirmed yet.
735:   ; The prior-version uninstaller is copied to the installer's temporary
736:   ; plugin directory. Release $INSTDIR as the working directory before the
737:   ; ordinary electron-builder uninstall/removal path runs.
738:   SetOutPath "$TEMP"
739: !macroend
740:
741: ; Supported builder hook precedes its ordinary un.install section. Sections
742: ; execute only after confirmation (or an explicit /S), unlike customUnInit.
743: ; Do not replace builder's file-removal implementation or confirmation pages.
744: !macro customHeader
745:   ; Assisted builder initialization may elevate an HKLM uninstaller before
746:   ; customUnInit. Replace only its machine-mode initializer at this supported
747:   ; late hook; retain the existing current-user initializer and builder files.
748:   !ifmacrodef setInstallModePerAllUsers
749:     !macroundef setInstallModePerAllUsers
750:   !endif
751:   !include "${BUILD_RESOURCES_DIR}\current-user-mode.nsh"
752:   !ifdef BUILD_UNINSTALLER
753:     Section "un.-E-Shop lifecycle"
754:       !insertmacro eshopConfirmedUninstall
755:     SectionEnd
756:   !endif
757: !macroend
758:
759: !macro eshopConfirmedUninstall
760:   !insertmacro eshopVerifyInstallContext
761:   !insertmacro eshopRequireUnelevatedLifecycle
762:   !insertmacro customCheckAppRunning
763:   ; The verified --updated handoff must retain dependency/configuration.
764:   ${IfNot} ${isUpdated}
765:     !insertmacro eshopUninstallCurrentUserAddon
766:   ${EndIf}
767:   SetOutPath "$TEMP"
768: !macroend
769:
770: !macro eshopPrepareNetworkAddon
771:   !insertmacro eshopRequireUnelevatedLifecycle
772:   SetShellVarContext current
773:   ; All fallible Add-on work precedes the Desktop predecessor handoff. The
774:   ; existing Desktop and its user data are retained on any dependency failure.
775:   ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed"
776:   ReadRegStr $R2 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Version"
777:   ${If} $R1 == "true"
778:   ${AndIf} $R2 != "${ESHOP_NETWORK_ADDON_VERSION}"
779:     DetailPrint "The installed Network Print Add-on version is not compatible. Stopping."
780:     SetErrorLevel 24
781:     Quit
782:   ${EndIf}
783:   InitPluginsDir
784:   SetOutPath "$PLUGINSDIR"
785:   File /oname=eshop-network-addon-preflight.exe "${BUILD_RESOURCES_DIR}\network-print-addon\E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
786:   SetOutPath "$TEMP"
787:   ClearErrors
788:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion "${ESHOP_NETWORK_ADDON_VERSION}"
789:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath "$INSTDIR"
790:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode "$installMode"
791:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256 "$eshopInstallerSha256"
792:   ${If} ${Errors}
793:     SetErrorLevel 39
794:     Quit
795:   ${EndIf}
796:   ClearErrors
797:   ExecWait '"$PLUGINSDIR\eshop-network-addon-preflight.exe" /S' $R0
798:   ${If} ${Errors}
799:   ${OrIf} $R0 != 0
800:     DetailPrint "The Add-on install failed. Desktop was not replaced. Retry this same installer to repair the dependency before using Desktop."
801:     SetErrorLevel 20
802:     Quit
803:   ${EndIf}
804:   ; Re-run the Add-on's authoritative shortcut lifecycle even when the
805:   ; version is unchanged. Its helper performs native ShellLink semantic
806:   ; validation/repair and returns non-zero when the four managed entries are
807:   ; not safely established. File existence alone is not an ownership proof.
808:   ClearErrors
809:   ExecWait '"${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts' $R6
810:   ${If} ${Errors}
811:   ${OrIf} $R6 != 0
812:     DetailPrint "The managed Network Print Add-on shortcut contract could not be verified or repaired. Stopping."
813:     SetErrorLevel 35
814:     Quit
815:   ${EndIf}
816:   ; /S must leave no resident process behind. Re-check the same managed
817:   ; lifecycle boundary before accepting registration and runtime artifacts.
818:   !insertmacro eshopCheckNetworkAddonProcess prepared
819:   !insertmacro eshopVerifyManagedAddonLifecycle
820:   ClearErrors
821:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Version" "${ESHOP_NETWORK_ADDON_VERSION}"
822:   ${If} ${Errors}
823:     SetErrorLevel 39
824:     Quit
825:   ${EndIf}
826:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed" "true"
827:   ${If} ${Errors}
828:     SetErrorLevel 39
829:     Quit
830:   ${EndIf}
831:   StrCpy $eshopAddonPrepared "1"
832: !macroend
833:
834: !macro customInstall
835:   !insertmacro eshopVerifyCurrentUserScope
836:   !insertmacro eshopVerifyInteractiveUser
837:   !insertmacro eshopRequireUnelevatedLifecycle
838:   ${If} $eshopAddonPrepared != "1"
839:     DetailPrint "The pre-removal Add-on preparation was not completed. Stopping."
840:     SetErrorLevel 38
841:     Quit
842:   ${EndIf}
843:   SetShellVarContext current
844:   ClearErrors
845:   WriteRegStr HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
846:   ${If} ${Errors}
847:     ; Pending recovery is retained: an installer retry must verify the same
848:     ; dependency before another predecessor handoff, never a success flag.
849:     SetErrorLevel 39
850:     Quit
851:   ${EndIf}
852:   DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion
853:   DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath
854:   DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode
855:   DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256
856:   !insertmacro eshopRestoreDesktopContext
857: !macroend
858:
859: !macro customUnInstall
860:   !insertmacro eshopVerifyCurrentUserScope
861:   !insertmacro eshopVerifyInteractiveUser
862:   !insertmacro eshopRequireUnelevatedLifecycle
863:   SetShellVarContext current
864:   ; Managed Add-on removal has completed in the confirmed section, before
865:   ; Desktop files and registration are removed. Independent Add-ons are
866:   ; intentionally preserved because this marker is absent.
867:   ${IfNot} ${isUpdated}
868:     DeleteRegKey HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}"
869:   ${EndIf}
870:   DeleteRegValue HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"
871:   !insertmacro eshopRestoreDesktopContext
872: !macroend
```

## Full target desktop/build/current-user-mode.nsh
```text
1: ; Loaded by customHeader after assistedInstaller defines initMultiUser, and
2: ; before the installer/uninstaller expands that macro. No machine fallback.
3: !macro setInstallModePerAllUsers
4:   DetailPrint "Machine installation is unsupported by this current-user package. Stopping."
5:   SetErrorLevel 44
6:   Quit
7: !macroend
```

## Full target desktop/electron-builder.yml
```text
1: # E-Shop Desktop — Windows 打包配置（Milestone A）
2: #
3: # 说明：
4: # - NSIS 安装包（非一键安装，允许用户选择安装目录）
5: # - 按用户安装（perMachine: false），无需管理员权限
6: # - 用户数据目录：%APPDATA%/eshop-desktop（config.json / logs / window-state.json）
7: # - Phase 1 只建立 GitHub Releases / update metadata 基础；
8: #   updater runtime、quitAndInstall 与商业签名 Gate 不在本阶段实现。
9: # - 未配置代码签名：本阶段只能生成 unsigned-internal pilot build，
10: #   不得标记为 signed-commercial 或 store pilot / commercial-ready。
11: # - 普通 CI 必须使用 --publish never；正式 Release 由受控 workflow 上传。
12:
13: appId: com.eshop.desktop
14: productName: E-Shop Desktop
15: copyright: "Copyright © 2026 E-Shop (店小二)"
16:
17: directories:
18:   output: release
19:   buildResources: build
20:
21: files:
22:   - dist/**
23:   - package.json
24:
25: extraResources:
26:   - from: ../../eshop-windows-provider/artifacts/eshop-windows-provider
27:     to: eshop-windows-provider
28:     filter:
29:       - dist/**
30:       - package.json
31:       - node_modules/@eshop/hrt-contract/**
32:   - from: build/network-print-addon
33:     to: network-print-addon
34:     filter:
35:       - E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe
36:       - network-print-addon-manifest.json
37:
38: win:
39:   target:
40:     - target: nsis
41:       arch:
42:         - x64
43:   artifactName: "E-Shop-Desktop-Setup-${version}.${ext}"
44:
45: nsis:
46:   oneClick: false
47:   perMachine: false
48:   selectPerMachineByDefault: false
49:   allowElevation: false
50:   packElevateHelper: false
51:   allowToChangeInstallationDirectory: true
52:   include: build/installer.nsh
53:   createDesktopShortcut: true
54:   createStartMenuShortcut: true
55:   shortcutName: "E-Shop Desktop"
56:   deleteAppDataOnUninstall: false
57:
58: publish:
59:   provider: github
60:   owner: jasonmino-ops
61:   repo: light-ops-assistant
```

## Locked builder25.1.8 installer.nsi
```text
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
125: !endif
```

## Locked builder25.1.8 uninstaller.nsh
```text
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

## Locked builder25.1.8 assistedInstaller.nsh
```text
1: !include UAC.nsh
2:
3: !ifndef INSTALL_MODE_PER_ALL_USERS
4:   !include multiUserUi.nsh
5: !endif
6:
7: !ifndef BUILD_UNINSTALLER
8:
9:   !ifmacrodef customWelcomePage
10:     !insertmacro customWelcomePage
11:   !endif
12:
13:   !ifmacrodef licensePage
14:     !insertmacro skipPageIfUpdated
15:     !insertmacro licensePage
16:   !endif
17:
18:   !ifndef INSTALL_MODE_PER_ALL_USERS
19:     !insertmacro PAGE_INSTALL_MODE
20:   !endif
21:
22:   !ifdef allowToChangeInstallationDirectory
23:     !include StrContains.nsh
24:
25:     !insertmacro skipPageIfUpdated
26:     !insertmacro MUI_PAGE_DIRECTORY
27:
28:     # pageDirectory leave doesn't work (it seems because $INSTDIR is set after custom leave function)
29:     # so, we use instfiles pre
30:     !define MUI_PAGE_CUSTOMFUNCTION_PRE instFilesPre
31:
32:     # sanitize the MUI_PAGE_DIRECTORY result to make sure it has a application name sub-folder
33:     Function instFilesPre
34:       ${StrContains} $0 "${APP_FILENAME}" $INSTDIR
35:       ${If} $0 == ""
36:         StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
37:       ${endIf}
38:     FunctionEnd
39:   !endif
40:
41:   # after change installation directory and before install start, you can show custom page here.
42:   !ifmacrodef customPageAfterChangeDir
43:     !insertmacro customPageAfterChangeDir
44:   !endif
45:
46:   !insertmacro MUI_PAGE_INSTFILES
47:   !ifmacrodef customFinishPage
48:     !insertmacro customFinishPage
49:   !else
50:     !ifndef HIDE_RUN_AFTER_FINISH
51:       Function StartApp
52:         ${if} ${isUpdated}
53:           StrCpy $1 "--updated"
54:         ${else}
55:           StrCpy $1 ""
56:         ${endif}
57:         ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
58:       FunctionEnd
59:
60:       !define MUI_FINISHPAGE_RUN
61:       !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
62:     !endif
63:     !insertmacro MUI_PAGE_FINISH
64:   !endif
65: !else
66:   !ifndef removeDefaultUninstallWelcomePage
67:     !ifmacrodef customUnWelcomePage
68:       !insertmacro customUnWelcomePage
69:     !else
70:       !insertmacro MUI_UNPAGE_WELCOME
71:   !endif
72:
73:   !endif
74:   !ifndef INSTALL_MODE_PER_ALL_USERS
75:     !insertmacro PAGE_INSTALL_MODE
76:   !endif
77:   !insertmacro MUI_UNPAGE_INSTFILES
78:   !ifmacrodef customUninstallPage
79:     !insertmacro customUninstallPage
80:   !endif
81:   !insertmacro MUI_UNPAGE_FINISH
82: !endif
83:
84: !macro initMultiUser
85:   !ifdef INSTALL_MODE_PER_ALL_USERS
86:     !insertmacro setInstallModePerAllUsers
87:   !else
88:     ${If} ${UAC_IsInnerInstance}
89:     ${AndIfNot} ${UAC_IsAdmin}
90:       # special return value for outer instance so it knows we did not have admin rights
91:       SetErrorLevel 0x666666
92:       Quit
93:     ${endIf}
94:
95:     !ifndef MULTIUSER_INIT_TEXT_ADMINREQUIRED
96:       !define MULTIUSER_INIT_TEXT_ADMINREQUIRED "$(^Caption) requires administrator privileges."
97:     !endif
98:
99:     !ifndef MULTIUSER_INIT_TEXT_POWERREQUIRED
100:       !define MULTIUSER_INIT_TEXT_POWERREQUIRED "$(^Caption) requires at least Power User privileges."
101:     !endif
102:
103:     !ifndef MULTIUSER_INIT_TEXT_ALLUSERSNOTPOSSIBLE
104:       !define MULTIUSER_INIT_TEXT_ALLUSERSNOTPOSSIBLE "Your user account does not have sufficient privileges to install $(^Name) for all users of this computer."
105:     !endif
106:
107:     # checks registry for previous installation path (both for upgrading, reinstall, or uninstall)
108:     StrCpy $hasPerMachineInstallation "0"
109:     StrCpy $hasPerUserInstallation "0"
110:
111:     # set installation mode to setting from a previous installation
112:     ReadRegStr $perMachineInstallationFolder HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
113:     ${if} $perMachineInstallationFolder != ""
114:       StrCpy $hasPerMachineInstallation "1"
115:     ${endif}
116:
117:     ReadRegStr $perUserInstallationFolder HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
118:     ${if} $perUserInstallationFolder != ""
119:       StrCpy $hasPerUserInstallation "1"
120:     ${endif}
121:
122:     ${GetParameters} $R0
123:     ${GetOptions} $R0 "/allusers" $R1
124:     ${IfNot} ${Errors}
125:       StrCpy $hasPerMachineInstallation "1"
126:       StrCpy $hasPerUserInstallation "0"
127:     ${EndIf}
128:
129:     ${GetOptions} $R0 "/currentuser" $R1
130:     ${IfNot} ${Errors}
131:       StrCpy $hasPerMachineInstallation "0"
132:       StrCpy $hasPerUserInstallation "1"
133:     ${EndIf}
134:
135:     ${if} $hasPerUserInstallation == "1"
136:     ${andif} $hasPerMachineInstallation == "0"
137:       !insertmacro setInstallModePerUser
138:     ${elseif} $hasPerUserInstallation == "0"
139:       ${andif} $hasPerMachineInstallation == "1"
140:       !insertmacro setInstallModePerAllUsers
141:     ${else}
142:       # if there is no installation, or there is both per-user and per-machine
143:       !ifdef INSTALL_MODE_PER_ALL_USERS
144:         !insertmacro setInstallModePerAllUsers
145:       !else
146:         !ifdef INSTALL_MODE_PER_ALL_USERS_DEFAULT
147:           !insertmacro setInstallModePerAllUsers
148:         !else
149:           !insertmacro setInstallModePerUser
150:         !endif
151:       !endif
152:     ${endif}
153:   !endif
154: !macroend
```

## Locked builder25.1.8 multiUser.nsh
```text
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

## Locked builder25.1.8 multiUserUi.nsh
```text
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

## Actual generated flag predicates
```text
1: "use strict";
2: Object.defineProperty(exports, "__esModule", { value: true });
3: exports.NsisScriptGenerator = void 0;
4: class NsisScriptGenerator {
5:     constructor() {
6:         this.lines = [];
7:     }
8:     addIncludeDir(file) {
9:         this.lines.push(`!addincludedir "${file}"`);
10:     }
11:     addPluginDir(pluginArch, dir) {
12:         this.lines.push(`!addplugindir /${pluginArch} "${dir}"`);
13:     }
14:     include(file) {
15:         this.lines.push(`!include "${file}"`);
16:     }
17:     macro(name, lines) {
18:         this.lines.push(`!macro ${name}`, `  ${(Array.isArray(lines) ? lines : lines.lines).join("\n  ")}`, `!macroend\n`);
19:     }
20:     file(outputName, file) {
21:         this.lines.push(`File${outputName == null ? "" : ` "/oname=${outputName}"`} "${file}"`);
22:     }
23:     insertMacro(name, parameters) {
24:         this.lines.push(`!insertmacro ${name} ${parameters}`);
25:     }
26:     // without -- !!!
27:     flags(flags) {
28:         for (const flagName of flags) {
29:             const variableName = getVarNameForFlag(flagName).replace(/[-]+(\w|$)/g, (m, p1) => p1.toUpperCase());
30:             this.lines.push(`!macro _${variableName} _a _b _t _f
31:   $\{StdUtils.TestParameter} $R9 "${flagName}"
32:   StrCmp "$R9" "true" \`$\{_t}\` \`$\{_f}\`
33: !macroend
34: !define ${variableName} \`"" ${variableName} ""\`
35: `);
36:         }
37:     }
38:     build() {
39:         return this.lines.join("\n") + "\n";
40:     }
41: }
42: exports.NsisScriptGenerator = NsisScriptGenerator;
43: function getVarNameForFlag(flagName) {
44:     if (flagName === "allusers") {
45:         return "isForAllUsers";
46:     }
47:     if (flagName === "currentuser") {
48:         return "isForCurrentUser";
49:     }
50:     return "is" + flagName[0].toUpperCase() + flagName.substring(1);
51: }
52: //# sourceMappingURL=nsisScriptGenerator.js.map
```

## desktop/node_modules/app-builder-lib/out/targets/nsis/NsisTarget.js lines400-425
```text
400:                     defines.MUI_HEADERIMAGE_BITMAP = installerHeader;
401:                 }
402:             });
403:             asyncTaskManager.add(async () => {
404:                 const bitmap = (await packager.getResource(options.installerSidebar, "installerSidebar.bmp")) || "${NSISDIR}\\Contrib\\Graphics\\Wizard\\nsis3-metro.bmp";
405:                 defines.MUI_WELCOMEFINISHPAGE_BITMAP = bitmap;
406:                 defines.MUI_UNWELCOMEFINISHPAGE_BITMAP = (await packager.getResource(options.uninstallerSidebar, "uninstallerSidebar.bmp")) || bitmap;
407:             });
408:             if (options.allowElevation !== false) {
409:                 defines.MULTIUSER_INSTALLMODE_ALLOW_ELEVATION = null;
410:             }
411:         }
412:         if (options.perMachine === true) {
413:             defines.INSTALL_MODE_PER_ALL_USERS = null;
414:         }
415:         if (options.selectPerMachineByDefault === true) {
416:             defines.INSTALL_MODE_PER_ALL_USERS_DEFAULT = null;
417:         }
418:         if (!oneClick || options.perMachine === true) {
419:             defines.INSTALL_MODE_PER_ALL_USERS_REQUIRED = null;
420:         }
421:         if (options.allowToChangeInstallationDirectory) {
422:             if (oneClick) {
423:                 throw new builder_util_1.InvalidConfigurationError("allowToChangeInstallationDirectory makes sense only for assisted installer (please set oneClick to false)");
424:             }
425:             defines.allowToChangeInstallationDirectory = null;
```

## desktop/node_modules/app-builder-lib/out/targets/nsis/nsisUtil.js lines83-117
```text
83: exports.AppPackageHelper = AppPackageHelper;
84: class CopyElevateHelper {
85:     constructor() {
86:         this.copied = new Map();
87:     }
88:     copy(appOutDir, target) {
89:         if (!target.packager.info.framework.isCopyElevateHelper) {
90:             return Promise.resolve();
91:         }
92:         let isPackElevateHelper = target.options.packElevateHelper;
93:         if (isPackElevateHelper === false && target.options.perMachine === true) {
94:             isPackElevateHelper = true;
95:             builder_util_1.log.warn("`packElevateHelper = false` is ignored, because `perMachine` is set to `true`");
96:         }
97:         if (isPackElevateHelper === false) {
98:             return Promise.resolve();
99:         }
100:         let promise = this.copied.get(appOutDir);
101:         if (promise != null) {
102:             return promise;
103:         }
104:         promise = (0, exports.NSIS_PATH)().then(it => {
105:             const outFile = path.join(appOutDir, "resources", "elevate.exe");
106:             const promise = (0, builder_util_2.copyFile)(path.join(it, "elevate.exe"), outFile, false);
107:             if (target.packager.platformSpecificBuildOptions.signAndEditExecutable !== false) {
108:                 return promise.then(() => target.packager.sign(outFile));
109:             }
110:             return promise;
111:         });
112:         this.copied.set(appOutDir, promise);
113:         return promise;
114:     }
115: }
116: exports.CopyElevateHelper = CopyElevateHelper;
117: class BinaryReader {
```

## Unchanged child installer needed for lifecycle semantics
```text
1: ; Independent current-user installation. Runtime state lives outside $INSTDIR:
2: ; $APPDATA\E-Shop-Network-Print-Addon\state. Never remove or migrate that state.
3: ; Manual installer updates only; the operator must first exit the Add-on safely.
4:
5: !define /ifndef MUI_ICON "${NSISDIR}\Contrib\Graphics\Icons\modern-install.ico"
6: !define /ifndef MUI_UNICON "${MUI_ICON}"
7: !if "${MUI_ICON}" != "${MUI_UNICON}"
8:   !error "Network Add-on requires matching installer/uninstaller icons"
9: !endif
10:
11: !macro customCheckAppRunning
12:   ; Also called by un.onInit, including silent upgrade/uninstall. Only 603 is
13:   ; verified absence; enumeration failure must never trigger file replacement.
14:   nsProcess::_FindProcess /NOUNLOAD "E-Shop-Network-Print-Addon.exe"
15:   Pop $R0
16:   ${If} $R0 == 0
17:     DetailPrint "Exit E-Shop Network Print Add-on safely before continuing."
18:     IfSilent +2 0
19:       MessageBox MB_OK|MB_ICONSTOP "Exit E-Shop Network Print Add-on safely, then retry."
20:     SetErrorLevel 2
21:     Quit
22:   ${ElseIf} $R0 != 603
23:     DetailPrint "Unable to verify whether the Add-on is running. Stopping."
24:     SetErrorLevel 3
25:     Quit
26:   ${EndIf}
27: !macroend
28:
29: !macro addonCheckArguments
30:   ${If} ${isForAllUsers}
31:     SetErrorLevel 4
32:     Quit
33:   ${EndIf}
34:   ${If} ${isForceRun}
35:     SetErrorLevel 4
36:     Quit
37:   ${EndIf}
38:   ; Also reject the builder's explicit data-deletion override on uninstall.
39:   ${If} ${isDeleteAppData}
40:     SetErrorLevel 4
41:     Quit
42:   ${EndIf}
43:   ${StdUtils.GetParameter} $R0 "D" ""
44:   ${If} $R0 != ""
45:     SetErrorLevel 4
46:     Quit
47:   ${EndIf}
48: !macroend
49:
50: !macro customInit
51:   !insertmacro addonCheckArguments
52:   SetShellVarContext current
53:   ReadRegStr $R0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
54:   ${If} $R0 != ""
55:     SetErrorLevel 4
56:     Quit
57:   ${EndIf}
58:   ReadRegStr $R0 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
59:   ${If} $R0 != ""
60:   ${AndIf} $R0 != "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
61:     SetErrorLevel 4
62:     Quit
63:   ${EndIf}
64:   ; A legacy uninstaller must receive --keep-shortcuts before it runs. Do not
65:   ; invent missing registration or delete a same-name user link to repair it.
66:   ReadRegStr $R1 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
67:   ${If} $R0 != ""
68:   ${OrIf} $R1 != ""
69:     ReadRegStr $R2 HKCU "${INSTALL_REGISTRY_KEY}" KeepShortcuts
70:     ${If} $R0 != "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
71:     ${OrIf} $R1 == ""
72:     ${OrIf} $R2 != "true"
73:       DetailPrint "Existing shortcut ownership cannot be preserved. Installation stopped."
74:       IfSilent +2 0
75:         MessageBox MB_OK|MB_ICONSTOP "Existing shortcut ownership cannot be preserved. Installation stopped; keep all existing files and contact support."
76:       SetErrorLevel 5
77:       Quit
78:     ${EndIf}
79:     IfFileExists "$R0\E-Shop-Network-Print-Addon.exe" +6 0
80:       DetailPrint "Existing Network program is missing. Installation stopped."
81:       IfSilent +2 0
82:         MessageBox MB_OK|MB_ICONSTOP "Existing Network program is missing. Installation stopped to preserve shortcuts and history."
83:       SetErrorLevel 5
84:       Quit
85:   ${EndIf}
86:   StrCpy $installMode CurrentUser
87:   StrCpy $INSTDIR "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
88:   !insertmacro customCheckAppRunning
89: !macroend
90:
91: !macro customUnInit
92:   !insertmacro addonCheckArguments
93:   SetShellVarContext current
94:   ${If} $INSTDIR != "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
95:     SetErrorLevel 4
96:     Quit
97:   ${EndIf}
98:   StrCpy $installMode CurrentUser
99:   !insertmacro customCheckAppRunning
100:   ; Run before builder removes $INSTDIR. This mode never initializes binding,
101:   ; a printing profile, journal, renderer or polling. Upgrades retain links.
102:   ${IfNot} ${isUpdated}
103:     ClearErrors
104:     ExecWait '"$INSTDIR\E-Shop-Network-Print-Addon.exe" --uninstall-shortcuts' $R0
105:     ${If} ${Errors}
106:     ${OrIf} $R0 != 0
107:       DetailPrint "Shortcut restore could not be verified. Uninstall stopped."
108:       IfSilent +2 0
109:         MessageBox MB_OK|MB_ICONSTOP "Shortcut restore could not be verified. Uninstall stopped; no print history was removed."
110:       SetErrorLevel 6
111:       Quit
112:     ${EndIf}
113:   ${EndIf}
114:   ; Release the install directory handle before builder's ordinary removal.
115:   SetOutPath "$TEMP"
116: !macroend
117:
118: !macro customInstall
119:   ; Owned entry creation and per-object explicit legacy ownership confirmation.
120:   ; Silent installs retain unconfirmed files. No printing Agent starts here.
121:   ClearErrors
122:   ${If} ${Silent}
123:     ExecWait '"$INSTDIR\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts' $R0
124:   ${Else}
125:     ExecWait '"$INSTDIR\E-Shop-Network-Print-Addon.exe" --install-shortcuts' $R0
126:   ${EndIf}
127:   ${If} ${Errors}
128:   ${OrIf} $R0 != 0
129:     DetailPrint "Network Print installed; required entry setup incomplete."
130:     IfSilent +2 0
131:       MessageBox MB_OK|MB_ICONEXCLAMATION "Network Print is installed, but a required entry is incomplete. Open E-Shop-Network-Print-Addon.exe from the installation folder if the Start Menu management entry is unavailable. Existing files and print history were preserved. The old public Desktop E-Shop shortcut is not changed automatically and is only an informational manual-cleanup item."
132:     SetErrorLevel 7
133:     ; builder's following quitSuccess resets the result to zero. Stop here so
134:     ; an incomplete shortcut setup cannot be reported as a successful install.
135:     Quit
136:   ${EndIf}
137: !macroend
138:
139: !macro customUnInstall
140:   ; Upgrades retain login-start and all history. Ordinary uninstall removes
141:   ; only this product's optional login-start entry, never its durable state.
142:   ${IfNot} ${isUpdated}
143:     DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "EShopNetworkPrintAddon"
144:   ${EndIf}
145: !macroend
```

## Full new regression assertions desktop/tests/windows-installer-current-user.test.ts
```text
1: import { readFileSync } from 'node:fs'
2: import { join } from 'node:path'
3: import { describe, expect, it } from 'vitest'
4:
5: const root = join(__dirname, '..')
6: const source = readFileSync(join(root, 'build/installer.nsh'), 'utf8')
7: const machineMode = readFileSync(join(root, 'build/current-user-mode.nsh'), 'utf8')
8: const config = readFileSync(join(root, 'electron-builder.yml'), 'utf8')
9: const builderRoot = join(root, 'node_modules/app-builder-lib')
10: const template = (file: string) => readFileSync(join(builderRoot, 'templates/nsis', file), 'utf8')
11: const installer = template('installer.nsi')
12: const uninstaller = template('uninstaller.nsh')
13: const assisted = template('assistedInstaller.nsh')
14: const ui = template('multiUserUi.nsh')
15: const target = readFileSync(join(builderRoot, 'out/targets/nsis/NsisTarget.js'), 'utf8')
16: const flags = readFileSync(join(builderRoot, 'out/targets/nsis/nsisScriptGenerator.js'), 'utf8')
17: const body = (name: string) => source.match(new RegExp(`^!macro ${name}\\b[^\\n]*\\n([\\s\\S]*?)!macroend`, 'm'))![1]
18: const code = (s: string) => s.split('\n').filter(line => !line.trimStart().startsWith(';')).join('\n')
19:
20: describe('G4 current-user package boundary against locked builder source', () => {
21:   it('disables assisted elevation, machine default and packed elevation helper explicitly', () => {
22:     const nsis = config.split('\nnsis:\n')[1].split('\npublish:')[0]
23:     for (const setting of ['oneClick: false', 'perMachine: false', 'selectPerMachineByDefault: false', 'allowElevation: false', 'packElevateHelper: false', 'deleteAppDataOnUninstall: false']) expect(nsis).toContain(setting)
24:     expect(config).toMatch(/arch:\s*\n\s*- x64/)
25:     expect(target).toContain('options.allowElevation !== false')
26:     expect(target).toContain('defines.MULTIUSER_INSTALLMODE_ALLOW_ELEVATION = null')
27:     // perMachine:false alone retains the assisted install-mode UI.
28:     expect(target).toContain('if (!oneClick || options.perMachine === true)')
29:     expect(target).toContain('defines.INSTALL_MODE_PER_ALL_USERS_REQUIRED = null')
30:   })
31:   it('guards installation before initMultiUser and forces the existing per-user page path', () => {
32:     expect(installer.indexOf('!insertmacro preInit')).toBeLessThan(installer.indexOf('!insertmacro initMultiUser'))
33:     expect(body('preInit')).toContain('!ifndef BUILD_UNINSTALLER')
34:     expect(body('preInit')).toContain('!insertmacro eshopVerifyCurrentUserScope')
35:     expect(body('customInstallMode')).toContain('!insertmacro eshopVerifyCurrentUserScope')
36:     expect(body('customInstallMode')).toContain('StrCpy $isForceCurrentInstall "1"')
37:     expect(ui.indexOf('!insertmacro customInstallMode')).toBeLessThan(ui.indexOf('${OrIf} ${isForAllUsers}'))
38:     expect(body('eshopVerifyInstallContext')).toContain('$installMode != "CurrentUser"')
39:   })
40:   it('blocks uninstaller machine initialization before its ordinary elevation path', () => {
41:     expect(uninstaller.indexOf('!insertmacro initMultiUser')).toBeLessThan(uninstaller.indexOf('!insertmacro customUnInit'))
42:     expect(assisted).toContain('!insertmacro setInstallModePerAllUsers')
43:     expect(installer.indexOf('!include "assistedInstaller.nsh"')).toBeLessThan(installer.indexOf('!insertmacro customHeader'))
44:     expect(installer.indexOf('!insertmacro customHeader')).toBeLessThan(installer.indexOf('!include "uninstaller.nsh"'))
45:     expect(body('customHeader')).toContain('!macroundef setInstallModePerAllUsers')
46:     expect(body('customHeader')).toContain('!include "${BUILD_RESOURCES_DIR}\\current-user-mode.nsh"')
47:     expect(code(machineMode)).toMatch(/!macro setInstallModePerAllUsers[\s\S]*SetErrorLevel 44[\s\S]*Quit/)
48:     expect(code(machineMode)).not.toMatch(/UAC_RunElevated|Exec|SetShellVarContext all|WriteReg|DeleteReg/)
49:     // Silent uninstaller checks process before initialization; that hook guards too.
50:     expect(uninstaller.indexOf('call un.checkAppRunning')).toBeLessThan(uninstaller.indexOf('!insertmacro initMultiUser'))
51:     expect(body('customCheckAppRunning').trimStart()).toMatch(/^[;\s\S]*?!insertmacro eshopVerifyCurrentUserScope/)
52:   })
53:   it('matches actual StdUtils flag boolean semantics and denies unknown values', () => {
54:     expect(flags).toContain('StdUtils.TestParameter')
55:     expect(flags).toContain('"true"')
56:     expect(body('eshopVerifyCurrentUserScope')).toContain('${StdUtils.TestParameter} $R0 "allusers"')
57:     expect(body('eshopVerifyCurrentUserScope')).toContain('${If} $R0 != "false"')
58:     expect(body('eshopVerifyCurrentUserScope')).toContain('${IfNot} ${IsNativeAMD64}')
59:   })
60:   it('checks every machine install/uninstall/owner key with explicit 32/64 view read access', () => {
61:     const scope = body('eshopVerifyCurrentUserScope')
62:     for (const key of ['INSTALL_REGISTRY_KEY', 'UNINSTALL_REGISTRY_KEY', 'ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY', 'ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY', 'ESHOP_DESKTOP_OWNER_KEY']) {
63:       for (const mask of ['0x20119', '0x20219']) expect(scope).toContain(`!insertmacro eshopRejectMachineKey "\${${key}}" ${mask}`)
64:     }
65:     const keyGuard = body('eshopRejectMachineKey')
66:     expect(keyGuard).toContain('StrCpy $1 -1')
67:     expect(keyGuard).toContain('RegOpenKeyExW')
68:     expect(keyGuard).toContain('RegCloseKey')
69:     expect(keyGuard).toContain('$eshopMachineKeyStatus != 2')
70:     expect(keyGuard).toContain('$eshopMachineKeyStatus != 3')
71:     expect(keyGuard).not.toMatch(/WriteReg|DeleteReg|RegCreate|RegSet|RegDelete/)
72:   })
73:   it('retains G3 confirmation ordering and exact dependency recovery instead of adding migration', () => {
74:     expect(body('customUnInit')).not.toMatch(/ExecWait|eshopUninstallCurrentUserAddon|DeleteReg/)
75:     expect(body('customHeader')).toContain('Section "un.-E-Shop lifecycle"')
76:     expect(body('eshopConfirmedUninstall')).toContain('${IfNot} ${isUpdated}')
77:     expect(source).toContain('PendingInstallerSha256')
78:     expect(source).toContain('Recovery requires the exact original installer file')
79:     expect(source).toContain('/KEEP_APP_DATA')
80:     expect(code(source)).not.toMatch(/taskkill|_KillProcess|SetTokenInformation|DuplicateTokenEx|RegCreate|RegDelete/)
81:   })
82: })
```

## Test evidence binding (not a substitute for SOURCE review)
desktop/tests/windows-installer-user-recovery.test.ts SHA256 826b84350b5e2db60a958977e3bdf28614a73d9112474d471642093bcbbbc37a
desktop/tests/windows-installer-current-user.test.ts SHA256 74836306a2dfe8434dba093a86368d2693cdd961f9caf6bb8d349902eba40928
Focused report116/116 PASS; exact tests are available at these paths for manual follow-up. Complete harness not included in automatic SOURCE request; do not claim an independent full test-quality PASS.
