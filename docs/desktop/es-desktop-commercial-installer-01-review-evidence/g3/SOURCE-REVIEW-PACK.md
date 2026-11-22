# G3 independent SOURCE review request

Target product commit e6da0c2870b65f07312d3286db4c172d74eef1f0; parent product 03491093338d69d13dec694f51f9839e7f60ac30. Fresh context, independent read-only reviewer. Do not edit, invoke system effects or install/build/publish anything. You did not implement these changes. Review exact SOURCE semantics, not merely test quality. Give one SOURCE PASS / FAIL / UNKNOWN, reviewer declaration, blocking/nonblocking findings with exact file/line and evidence, minimum correction, boundary violations, missing evidence, architecture risks and acceptance recommendation. PASS must name its limited scope, not commercial or Windows approval. If material is insufficient choose UNKNOWN. No prior reviewer verdict or chat provided.

Authorized G3: minimum reliable owner-SID protection for HKLM/all-users; no Add-on/Run removal before uninstall confirmation; review elevated PLUGINSDIR/LOCALAPPDATA trust boundaries; targeted tests. No P1/P3, ledger/outbox/fence, guards/dependencies/templates changed. Founder allowed risk correction but no new architecture, Windows install, release or deployment.

Important limitation to evaluate candidly: this implementation adds SID/path read enforcement but does NOT write/provision/cleanup machine owner records. Unknown legacy machine ownership is blocked. All elevated combined lifecycle executions are blocked before child effects; new all-users and even verified owner machine maintenance are NOT supported/declared safe. Does this constitute acceptable partial fail-closed safety disposition, or a blocking gap against G3's requested owner lifecycle? Report unmet functional requirements distinctly from a security vulnerability. Do not assume a fabricated owner record is real migration evidence. Existing async StdUtils helper does not return child exit status; no broker or false async PASS was added.

The confirmed uninstall uses supported customHeader -> first uninstaller Section, before builder's un.install section. customUnInit only queries user/process/registry. Verify actual builder include/section/confirmation order, silent and --updated semantics, whether cancel can still execute child effects, owner checks in each entry, SID capture cleanup, elevated bypass/TOCTOU paths. Prior P2 safe-exit, dependency-before-predecessor, exact retry binding and uncertainty remain required. OS/plugin fault-injection tests are not native Windows evidence.

## Exact new NSIS delta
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
10: 
11: ; electron-builder 25 writes the embedded uninstaller and then patches its
12: ; icon. Keep both icons byte-compatible so that patching cannot invalidate the
13: ; embedded uninstaller's NSIS CRC.
14: !define /ifndef MUI_ICON "${NSISDIR}\Contrib\Graphics\Icons\modern-install.ico"
15: !define /ifndef MUI_UNICON "${MUI_ICON}"
16: !if "${MUI_ICON}" != "${MUI_UNICON}"
17:   !error "E-Shop Desktop requires matching installer/uninstaller icons"
18: !endif
19: 
20: !define ESHOP_DESKTOP_AUTOSTART_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
21: !define ESHOP_DESKTOP_AUTOSTART_VALUE "E-Shop Desktop"
22: !define ESHOP_NETWORK_ADDON_INSTALLER "$INSTDIR\resources\network-print-addon\E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
23: !define ESHOP_NETWORK_ADDON_ROOT "$LOCALAPPDATA\Programs\E-Shop-Network-Print-Addon"
24: !define ESHOP_NETWORK_ADDON_UNINSTALLER "${ESHOP_NETWORK_ADDON_ROOT}\Uninstall-E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
25: !define ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY "Software\3b0d00d3-14c9-55d6-bef2-f6474bb2de71"
26: !define ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\3b0d00d3-14c9-55d6-bef2-f6474bb2de71"
27: !define ESHOP_NETWORK_ADDON_MARKER_KEY "Software\E-Shop\Desktop\NetworkPrintAddon"
28: !define ESHOP_NETWORK_ADDON_VERSION "0.1.0-commercial-rc.10"
29: ; Separate from builder's registration: --updated removes that registration
30: ; before replacement, but must not release ownership of the per-user effects.
31: !define ESHOP_DESKTOP_OWNER_KEY "Software\E-Shop\Desktop\LifecycleOwner"
32: 
33: Var /GLOBAL eshopInteractiveUserVerified
34: Var /GLOBAL eshopInteractiveUserSid
35: 
36: ; A shell-context switch does not change HKCU or the process token. Only the
37: ; actual interactive user's token may own the per-user Add-on and Run value.
38: ; Refuse missing shells, another session, another account and unreadable tokens.
39: !macro eshopInteractiveUserFunction prefix
40: Function ${prefix}eshopCheckInteractiveUser
41:   System::Store S
42:   StrCpy $eshopInteractiveUserVerified "0"
43:   StrCpy $eshopInteractiveUserSid ""
44:   StrCpy $0 0
45:   StrCpy $1 0
46:   StrCpy $2 0
47:   StrCpy $3 0
48:   StrCpy $5 0
49:   System::Call 'user32::GetShellWindow() p.r6'
50:   StrCmp $6 0 eshopUserDone
51:   System::Call 'user32::GetWindowThreadProcessId(p r6, *i.r7) i.r8'
52:   StrCmp $8 0 eshopUserDone
53:   StrCmp $7 0 eshopUserDone
54:   System::Call 'kernel32::ProcessIdToSessionId(i r7, *i.r4) i.r8'
55:   StrCmp $8 0 eshopUserDone
56:   System::Call 'kernel32::GetCurrentProcessId() i.r8'
57:   System::Call 'kernel32::ProcessIdToSessionId(i r8, *i.r9) i.r8'
58:   StrCmp $8 0 eshopUserDone
59:   StrCmp $4 $9 0 eshopUserDone
60:   System::Call 'kernel32::WTSGetActiveConsoleSessionId() i.r8'
61:   StrCmp $8 -1 eshopUserDone
62:   StrCmp $4 $8 0 eshopUserDone
63:   System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r7) p.r0'
64:   StrCmp $0 0 eshopUserDone
65:   System::Call 'advapi32::OpenProcessToken(p r0, i 8, *p.r1) i.r8'
66:   StrCmp $8 0 eshopUserDone
67:   System::Alloc 256
68:   Pop $2
69:   StrCmp $2 0 eshopUserDone
70:   System::Alloc 256
71:   Pop $3
72:   StrCmp $3 0 eshopUserDone
73:   System::Call 'advapi32::GetTokenInformation(p r1, i 1, p r2, i 256, *i.r9) i.r8'
74:   StrCmp $8 0 eshopUserDone
75:   System::Call 'kernel32::GetCurrentProcess() p.r4'
76:   System::Call 'advapi32::OpenProcessToken(p r4, i 8, *p.r5) i.r8'
77:   StrCmp $8 0 eshopUserDone
78:   System::Call 'advapi32::GetTokenInformation(p r5, i 1, p r3, i 256, *i.r9) i.r8'
79:   StrCmp $8 0 eshopUserDone
80:   System::Call '*$2(p.r6)'
81:   System::Call '*$3(p.r7)'
82:   System::Call 'advapi32::IsValidSid(p r6) i.r8'
83:   StrCmp $8 0 eshopUserDone
84:   System::Call 'advapi32::IsValidSid(p r7) i.r8'
85:   StrCmp $8 0 eshopUserDone
86:   System::Call 'advapi32::EqualSid(p r6, p r7) i.r8'
87:   StrCmp $8 0 eshopUserDone
88:   StrCpy $9 0
89:   System::Call 'advapi32::ConvertSidToStringSidW(p r7, *p.r9) i.r8'
90:   StrCmp $8 0 eshopUserDone
91:   StrCmp $9 0 eshopUserDone
92:   System::Call '*$9(&w${NSIS_MAX_STRLEN}.r8)'
93:   StrCpy $eshopInteractiveUserSid $8
94:   System::Call 'kernel32::LocalFree(p r9)'
95:   StrCmp $eshopInteractiveUserSid "" eshopUserDone
96:   StrCpy $eshopInteractiveUserVerified "1"
97:   eshopUserDone:
98:   ${If} $5 != 0
99:     System::Call 'kernel32::CloseHandle(p r5)'
100:   ${EndIf}
101:   ${If} $1 != 0
102:     System::Call 'kernel32::CloseHandle(p r1)'
103:   ${EndIf}
104:   ${If} $0 != 0
105:     System::Call 'kernel32::CloseHandle(p r0)'
106:   ${EndIf}
107:   System::Free $2
108:   System::Free $3
109:   System::Store L
110: FunctionEnd
111: !macroend
112: !ifdef BUILD_UNINSTALLER
113:   !insertmacro eshopInteractiveUserFunction "un."
114: !else
115:   !insertmacro eshopInteractiveUserFunction ""
116: !endif
117: 
118: !macro eshopVerifyInteractiveUser
119:   !ifdef BUILD_UNINSTALLER
120:     Call un.eshopCheckInteractiveUser
121:   !else
122:     Call eshopCheckInteractiveUser
123:   !endif
124:   ${If} $eshopInteractiveUserVerified != "1"
125:     DetailPrint "Installer account must match the interactive Windows user. Installation stopped."
126:     SetErrorLevel 36
127:     Quit
128:   ${EndIf}
129: !macroend
130: 
131: !macro eshopVerifyMachineOwner
132:   ; No adoption of historical machine installs with unknown per-user owner.
133:   ; HKLM is administrator-controlled, never populated from an HKCU marker.
134:   ReadRegStr $R0 HKLM "${ESHOP_DESKTOP_OWNER_KEY}" OwnerSid
135:   ReadRegStr $R3 HKLM "${ESHOP_DESKTOP_OWNER_KEY}" DesktopPath
136:   ${If} $R0 != ""
137:   ${OrIf} $R3 != ""
138:     ${If} $installMode != "all"
139:     ${OrIf} $R0 != "$eshopInteractiveUserSid"
140:     ${OrIf} $R3 != "$INSTDIR"
141:       DetailPrint "The machine Desktop belongs to another or unverifiable Windows owner. Stopping."
142:       SetErrorLevel 42
143:       Quit
144:     ${EndIf}
145:   ${ElseIf} $installMode == "all"
146:     ReadRegStr $R0 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
147:     ReadRegStr $R3 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
148:     ${If} $R0 != ""
149:     ${OrIf} $R3 != ""
150:       DetailPrint "This legacy machine Desktop has no verified owner SID. Explicit recovery review is required."
151:       SetErrorLevel 42
152:       Quit
153:     ${EndIf}
154:   ${EndIf}
155: !macroend
156: 
157: !macro eshopRequireUnelevatedLifecycle
158:   ; ExecWait inherits this token. Neither matching SID, Managed=true, CRC,
159:   ; version nor a user-writable path proves code is safe to run elevated.
160:   ; The existing async ExecShellAsUser helper cannot supply child exit status.
161:   ; Until a separately reviewed synchronous route exists, fail BEFORE effects.
162:   ${If} ${UAC_IsAdmin}
163:     DetailPrint "Elevated combined Desktop/Add-on maintenance is blocked. Run current-user maintenance without elevation."
164:     SetErrorLevel 43
165:     Quit
166:   ${EndIf}
167: !macroend
168: 
169: !macro eshopRestoreDesktopContext
170:   ${If} $installMode == "all"
171:     SetShellVarContext all
172:   ${ElseIf} $installMode == "CurrentUser"
173:     SetShellVarContext current
174:   ${Else}
175:     SetErrorLevel 7
176:     Quit
177:   ${EndIf}
178: !macroend
179: 
180: !macro eshopVerifyInstallContext
181:   !insertmacro eshopVerifyInteractiveUser
182:   ; initMultiUser owns mode selection and normal Windows elevation. Never
183:   ; migrate an existing installation to another hive, even via CLI switches.
184:   ReadRegStr $R5 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
185:   ReadRegStr $R6 HKCU "${UNINSTALL_REGISTRY_KEY}" UninstallString
186:   ReadRegStr $R7 HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
187:   ReadRegStr $R8 HKLM "${UNINSTALL_REGISTRY_KEY}" UninstallString
188:   ${If} $R5 != ""
189:   ${OrIf} $R6 != ""
190:     ${If} $R7 != ""
191:     ${OrIf} $R8 != ""
192:       DetailPrint "Conflicting E-Shop Desktop installation registrations. Stopping."
193:       SetErrorLevel 6
194:       Quit
195:     ${EndIf}
196:   ${EndIf}
197: 
198:   ${If} $installMode == "all"
199:     ${IfNot} ${UAC_IsAdmin}
200:       DetailPrint "Start this installer already elevated as the same interactive Windows account."
201:       SetErrorLevel 8
202:       Quit
203:     ${EndIf}
204:     SetShellVarContext all
205:     ${If} $R5 != ""
206:     ${OrIf} $R6 != ""
207:       DetailPrint "The registered Desktop installation is current-user. Stopping."
208:       SetErrorLevel 7
209:       Quit
210:     ${EndIf}
211:   ${ElseIf} $installMode == "CurrentUser"
212:     SetShellVarContext current
213:     ${If} $R7 != ""
214:     ${OrIf} $R8 != ""
215:       DetailPrint "The registered Desktop installation is all-users. Stopping."
216:       SetErrorLevel 7
217:       Quit
218:     ${EndIf}
219:   ${Else}
220:     DetailPrint "The Desktop installation context is unknown. Stopping."
221:     SetErrorLevel 7
222:     Quit
223:   ${EndIf}
224: 
225:   ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
226:   ReadRegStr $R2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
227:   ${If} $R1 != ""
228:   ${OrIf} $R2 != ""
229:     ${If} $R1 == ""
230:     ${OrIf} $R2 == ""
231:     ${OrIf} $R1 != "$INSTDIR"
232:       DetailPrint "The existing Desktop context or installation path cannot be preserved. Stopping."
233:       SetErrorLevel 4
234:       Quit
235:     ${EndIf}
236:   ${ElseIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
237:     DetailPrint "An unregistered Desktop installation already occupies this path. Stopping."
238:     SetErrorLevel 4
239:     Quit
240:   ${EndIf}
241: 
242:   ; The frozen lifecycle owns one HKCU Run value, never a second machine Run.
243:   ReadRegStr $R9 HKLM "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"
244:   ${If} $R9 != ""
245:     DetailPrint "An unexpected machine Desktop auto-start entry requires review. Stopping."
246:     SetErrorLevel 6
247:     Quit
248:   ${EndIf}
249:   !insertmacro eshopVerifyMachineOwner
250:   ClearErrors
251: !macroend
252: 
253: !ifndef BUILD_UNINSTALLER
254: Var /GLOBAL eshopDesktopInstallerPhase
255: Var /GLOBAL eshopPriorUninstallHandled
256: Var /GLOBAL eshopAddonPrepared
257: Var /GLOBAL eshopInstallerSha256
258: 
259: ; The custom include is expanded before electron-builder's installUtil.nsh, so
260: ; its GetInQuotes helper is not available to customInit. Keep a private,
261: ; equivalent parser here to validate the registered predecessor path without
262: ; weakening the fail-closed identity check.
263: Function eshopGetQuotedPath
264:   Exch $R0
265:   Push $R1
266:   Push $R2
267:   Push $R3
268: 
269:   StrCpy $R2 -1
270:   IntOp $R2 $R2 + 1
271:   StrCpy $R3 $R0 1 $R2
272:   StrCmp $R3 "" 0 +3
273:   StrCpy $R0 ""
274:   Goto eshopGetQuotedPathDone
275:   StrCmp $R3 '"' 0 -5
276: 
277:   IntOp $R2 $R2 + 1
278:   StrCpy $R0 $R0 "" $R2
279: 
280:   StrCpy $R2 0
281:   IntOp $R2 $R2 + 1
282:   StrCpy $R3 $R0 1 $R2
283:   StrCmp $R3 "" 0 +3
284:   StrCpy $R0 ""
285:   Goto eshopGetQuotedPathDone
286:   StrCmp $R3 '"' 0 -5
287: 
288:   StrCpy $R0 $R0 $R2
289:   eshopGetQuotedPathDone:
290: 
291:   Pop $R3
292:   Pop $R2
293:   Pop $R1
294:   Exch $R0
295: FunctionEnd
296: 
297: !macro eshopGetQuotedPath Var Str
298:   Push "${Str}"
299:   Call eshopGetQuotedPath
300:   Pop "${Var}"
301: !macroend
302: 
303: !macro eshopUninstallPriorVersion
304:   !insertmacro eshopRequireUnelevatedLifecycle
305:   StrCpy $eshopPriorUninstallHandled "1"
306: 
307:   ; Do not execute the registered predecessor uninstaller. A predecessor built
308:   ; before this lifecycle fix can have an invalid embedded CRC and still be
309:   ; registered successfully. Use this Candidate's CRC-verified uninstaller for
310:   ; the same appId instead, while retaining AppData through --updated.
311:   ClearErrors
312:   ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
313:   ReadRegStr $R2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
314:   ${If} $R1 != ""
315:   ${OrIf} $R2 != ""
316:     !insertmacro eshopGetQuotedPath $R3 "$R2"
317:     ${If} $R1 == ""
318:     ${OrIf} $R2 == ""
319:     ${OrIf} $R3 != "$R1\${UNINSTALL_FILENAME}"
320:     ${OrIfNot} ${FileExists} "$R1\${APP_EXECUTABLE_FILENAME}"
321:     ${OrIfNot} ${FileExists} "$R3"
322:       DetailPrint "The prior E-Shop Desktop installation cannot be verified. Stopping."
323:       SetErrorLevel 4
324:       Quit
325:     ${EndIf}
326: 
327:     ${If} $installMode == "all"
328:       ${IfNot} ${UAC_IsAdmin}
329:         DetailPrint "A machine Desktop upgrade requires normal administrator elevation. Stopping."
330:         SetErrorLevel 8
331:         Quit
332:       ${EndIf}
333:       StrCpy $R6 "/allusers"
334:     ${Else}
335:       StrCpy $R6 "/currentuser"
336:     ${EndIf}
337: 
338:     InitPluginsDir
339:     SetOutPath "$PLUGINSDIR"
340:     File /oname=eshop-current-uninstaller.exe "${UNINSTALLER_OUT_FILE}"
341:     SetOutPath "$TEMP"
342:     ExecWait '"$PLUGINSDIR\eshop-current-uninstaller.exe" /S /KEEP_APP_DATA $R6 --keep-shortcuts --updated _?=$R1' $R0
343:     ${If} $R0 != 0
344:       DetailPrint "The verified prior-version uninstall handoff failed with exit code $R0."
345:       SetErrorLevel 5
346:       Quit
347:     ${EndIf}
348: 
349:     ReadRegStr $R4 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
350:     ReadRegStr $R5 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
351:     ${If} $R4 != ""
352:     ${OrIf} $R5 != ""
353:       DetailPrint "The prior E-Shop Desktop installation remained registered. Stopping."
354:       SetErrorLevel 5
355:       Quit
356:     ${EndIf}
357:   ${EndIf}
358:   ; Generic builder fallback must see no competing or recreated registration.
359:   !insertmacro eshopVerifyInstallContext
360: !macroend
361: !endif
362: 
363: !macro eshopRequestManagedAddonExit id
364:   !insertmacro eshopRequireUnelevatedLifecycle
365:   !define ESHOP_MANAGED_ADDON_EXIT_ID ${id}
366:   ; The only permitted process replacement path is the Add-on's existing
367:   ; Electron safeExit/stopAndWait lifecycle. Unknown or unverifiable installs
368:   ; remain fail-closed and are never sent a maintenance command.
369:   nsProcess::_FindProcess /NOUNLOAD "E-Shop-Network-Print-Addon.exe"
370:   Pop $R0
371:   ${If} $R0 == 603
372:     Goto eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}
373:   ${ElseIf} $R0 != 0
374:     DetailPrint "Unable to verify whether E-Shop Network Print Add-on is running. Stopping."
375:     SetErrorLevel 27
376:     Quit
377:   ${EndIf}
378:   ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
379:   ${If} $R1 != "true"
380:     DetailPrint "A running unmanaged Network Print Add-on cannot be safely replaced. Stopping."
381:     IfSilent +2 0
382:       MessageBox MB_OK|MB_ICONSTOP "The Network Print Add-on is running but is not verified as Desktop-managed. Nothing was replaced."
383:     SetErrorLevel 26
384:     Quit
385:   ${EndIf}
386:   IfFileExists "${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" 0 eshopNetworkAddonExitMissing_${ESHOP_MANAGED_ADDON_EXIT_ID}
387:   ClearErrors
388:   ExecWait '"${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" --installer-upgrade' $R2
389:   ${If} ${Errors}
390:   ${OrIf} $R2 != 0
391:     DetailPrint "The managed Network Print Add-on did not accept the safe-exit request. Stopping."
392:     SetErrorLevel 27
393:     Quit
394:   ${EndIf}
395:   StrCpy $R3 0
396:   eshopNetworkAddonExitWait_${ESHOP_MANAGED_ADDON_EXIT_ID}:
397:     nsProcess::_FindProcess /NOUNLOAD "E-Shop-Network-Print-Addon.exe"
398:     Pop $R0
399:     ${If} $R0 == 603
400:       Goto eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}
401:     ${ElseIf} $R0 != 0
402:       DetailPrint "Unable to verify Network Print Add-on exit. Stopping."
403:       SetErrorLevel 27
404:       Quit
405:     ${EndIf}
406:     IntCmp $R3 120 eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitSleep_${ESHOP_MANAGED_ADDON_EXIT_ID} eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID}
407:   eshopNetworkAddonExitSleep_${ESHOP_MANAGED_ADDON_EXIT_ID}:
408:     Sleep 250
409:     IntOp $R3 $R3 + 1
410:     Goto eshopNetworkAddonExitWait_${ESHOP_MANAGED_ADDON_EXIT_ID}
411:   eshopNetworkAddonExitTimeout_${ESHOP_MANAGED_ADDON_EXIT_ID}:
412:     DetailPrint "The managed Network Print Add-on did not exit safely before timeout. Stopping."
413:     IfSilent +2 0
414:       MessageBox MB_OK|MB_ICONSTOP "The Network Print Add-on could not finish safely. Nothing was replaced."
415:     SetErrorLevel 27
416:     Quit
417:   eshopNetworkAddonExitMissing_${ESHOP_MANAGED_ADDON_EXIT_ID}:
418:     DetailPrint "The managed Network Print Add-on executable is missing. Stopping."
419:     SetErrorLevel 31
420:     Quit
421:   eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}:
422:   !undef ESHOP_MANAGED_ADDON_EXIT_ID
423: !macroend
424: 
425: !macro eshopCheckNetworkAddonProcess id
426:   ; Run before any Desktop predecessor handoff or Desktop file removal. A
427:   ; verified managed resident is asked to drain and exit; every other process
428:   ; state fails closed before files or registrations can be replaced.
429:   !insertmacro eshopRequestManagedAddonExit ${id}
430: !macroend
431: 
432: !macro eshopCheckNetworkAddonInstallState
433:   ; Recovery belongs to these exact outer installer bytes, including its
434:   ; embedded dependency, not merely a reused version string or local marker.
435:   ${StdUtils.HashFile} $eshopInstallerSha256 "SHA2-256" "$EXEPATH"
436:   StrLen $R7 $eshopInstallerSha256
437:   ${If} $R7 != 64
438:     DetailPrint "The installer recovery identity could not be verified. Stopping."
439:     SetErrorLevel 41
440:     Quit
441:   ${EndIf}
442:   !insertmacro eshopCheckNetworkAddonProcess state
443:   ; Mirror the Add-on installer's fail-closed identity checks before the
444:   ; Desktop predecessor can be removed. An unrelated machine-wide install or
445:   ; malformed current-user install must never be silently replaced.
446:   ReadRegStr $R4 HKLM "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" InstallLocation
447:   ${If} $R4 != ""
448:     DetailPrint "A machine-wide Network Print Add-on installation is incompatible. Stopping."
449:     SetErrorLevel 28
450:     Quit
451:   ${EndIf}
452:   ReadRegStr $R4 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" InstallLocation
453:   ReadRegStr $R5 HKCU "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" UninstallString
454:   ReadRegStr $R6 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
455:   ReadRegStr $R7 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion
456:   ${If} $R7 != ""
457:     ReadRegStr $R8 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath
458:     ReadRegStr $R9 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode
459:     ${If} $R7 != "${ESHOP_NETWORK_ADDON_VERSION}"
460:     ${OrIf} $R8 != "$INSTDIR"
461:     ${OrIf} $R9 != "$installMode"
462:       DetailPrint "A different installer recovery is pending. Nothing was replaced."
463:       SetErrorLevel 40
464:       Quit
465:     ${EndIf}
466:     ReadRegStr $R8 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256
467:     ${If} $R8 != "$eshopInstallerSha256"
468:       DetailPrint "Recovery requires the exact original installer file. Nothing was replaced."
469:       SetErrorLevel 40
470:       Quit
471:     ${EndIf}
472:     ; Retry only our fixed embedded installer, never an arbitrary registered
473:     ; command. Its own fail-closed partial-install checks remain authoritative.
474:     ${If} $R4 != ""
475:     ${AndIf} $R4 != "${ESHOP_NETWORK_ADDON_ROOT}"
476:       SetErrorLevel 29
477:       Quit
478:     ${EndIf}
479:     ${If} $R5 != ""
480:     ${AndIf} $R5 != '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /currentuser'
481:       SetErrorLevel 29
482:       Quit
483:     ${EndIf}
484:     Goto eshopNetworkAddonStateChecked
485:   ${EndIf}
486:   ${If} $R4 != ""
487:   ${OrIf} $R5 != ""
488:     ${If} $R6 != "true"
489:       ; A separately installed Add-on is never silently adopted by Desktop.
490:       ; The merchant must remove that legacy surface before retrying the
491:       ; single-installer package; this preserves explicit lifecycle ownership.
492:       DetailPrint "An independently installed Network Print Add-on cannot be adopted. Stopping."
493:       SetErrorLevel 32
494:       Quit
495:     ${EndIf}
496:     ${If} $R4 != "${ESHOP_NETWORK_ADDON_ROOT}"
497:     ${OrIf} $R5 == ""
498:       DetailPrint "The existing Network Print Add-on installation cannot be verified. Stopping."
499:       SetErrorLevel 29
500:       Quit
501:     ${EndIf}
502:     ReadRegStr $R6 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" KeepShortcuts
503:     ${If} $R6 != "true"
504:       DetailPrint "Existing Network Print Add-on shortcut ownership cannot be preserved. Stopping."
505:       SetErrorLevel 30
506:       Quit
507:     ${EndIf}
508:     IfFileExists "${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" 0 eshopNetworkAddonProgramMissing
509:   ${ElseIf} $R6 == "true"
510:     DetailPrint "The Desktop Add-on ownership marker has no matching installation. Stopping."
511:     SetErrorLevel 33
512:     Quit
513:   ${EndIf}
514:   Goto eshopNetworkAddonStateChecked
515:   eshopNetworkAddonProgramMissing:
516:     DetailPrint "The existing Network Print Add-on program is missing. Stopping."
517:     SetErrorLevel 31
518:     Quit
519:   eshopNetworkAddonStateChecked:
520: !macroend
521: 
522: !macro eshopPrepareManagedAddonUninstall
523:   !insertmacro eshopRequireUnelevatedLifecycle
524:   ReadRegStr $R0 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Managed
525:   ${If} $R0 == "true"
526:     ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" Version
527:     ${If} $R1 != "${ESHOP_NETWORK_ADDON_VERSION}"
528:       DetailPrint "The managed Network Print Add-on version is not compatible. Stopping."
529:       SetErrorLevel 25
530:       Quit
531:     ${EndIf}
532:     !insertmacro eshopCheckNetworkAddonProcess uninstall
533:     IfFileExists "${ESHOP_NETWORK_ADDON_UNINSTALLER}" 0 eshopNetworkAddonUninstallerMissingPreflight
534:     ClearErrors
535:     ExecWait '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /S' $R2
536:     ${If} ${Errors}
537:     ${OrIf} $R2 != 0
538:       DetailPrint "The managed Network Print Add-on uninstall failed with exit code $R2. Stopping."
539:       SetErrorLevel 22
540:       Quit
541:     ${EndIf}
542:     DeleteRegKey HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}"
543:     Goto eshopNetworkAddonUninstallPrepared
544:     eshopNetworkAddonUninstallerMissingPreflight:
545:       DetailPrint "The managed Network Print Add-on uninstaller is missing. Stopping."
546:       SetErrorLevel 23
547:       Quit
548:   ${EndIf}
549:   eshopNetworkAddonUninstallPrepared:
550: !macroend
551: 
552: !macro eshopVerifyManagedAddonLifecycle
553:   ; ExecWait success only proves that the bundled helper process returned 0.
554:   ; The managed marker is written only after the existing Add-on installer
555:   ; contract is observable on disk and in the current-user registrations.
556:   ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" InstallLocation
557:   ReadRegStr $R2 HKCU "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" UninstallString
558:   ReadRegStr $R3 HKCU "${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}" DisplayVersion
559:   ReadRegStr $R4 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" KeepShortcuts
560:   ReadRegStr $R5 HKCU "${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}" ShortcutName
561:   ${If} $R1 != "${ESHOP_NETWORK_ADDON_ROOT}"
562:   ${OrIf} $R2 != '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /currentuser'
563:   ${OrIf} $R3 != "${ESHOP_NETWORK_ADDON_VERSION}"
564:   ${OrIf} $R4 != "true"
565:     DetailPrint "The managed Network Print Add-on registration is incomplete. Stopping."
566:     SetErrorLevel 34
567:     Quit
568:   ${EndIf}
569:   StrCmp $R5 "E-Shop Network Print Add-on" eshopNetworkAddonLifecycleShortcutNameOk
570:   StrCmp $R5 "E-Shop Network Print Add-on (TEST ONLY)" eshopNetworkAddonLifecycleShortcutNameOk 0
571:     DetailPrint "The managed Network Print Add-on registration is not an official product entry. Stopping."
572:     SetErrorLevel 34
573:     Quit
574:   eshopNetworkAddonLifecycleShortcutNameOk:
575:   IfFileExists "${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" 0 eshopNetworkAddonLifecycleMissing
576:   IfFileExists "${ESHOP_NETWORK_ADDON_UNINSTALLER}" 0 eshopNetworkAddonLifecycleMissing
577:   IfFileExists "$DESKTOP\店小二收银.lnk" 0 eshopNetworkAddonLifecycleMissing
578:   IfFileExists "$SMPROGRAMS\店小二\管理与维护\Network 打印设置.lnk" 0 eshopNetworkAddonLifecycleMissing
579:   IfFileExists "$SMPROGRAMS\店小二\Desktop 门店绑定.lnk" 0 eshopNetworkAddonLifecycleMissing
580:   IfFileExists "$SMPROGRAMS\店小二\卸载 Network Print.lnk" 0 eshopNetworkAddonLifecycleMissing
581:   Goto eshopNetworkAddonLifecycleVerified
582:   eshopNetworkAddonLifecycleMissing:
583:     DetailPrint "The managed Network Print Add-on lifecycle artifacts are incomplete. Stopping."
584:     SetErrorLevel 34
585:     Quit
586:   eshopNetworkAddonLifecycleVerified:
587: !macroend
588: 
589: !macro eshopUninstallCurrentUserAddon
590:   SetShellVarContext current
591:   !insertmacro eshopPrepareManagedAddonUninstall
592:   !insertmacro eshopRestoreDesktopContext
593: !macroend
594: 
595: !macro customCheckAppRunning
596:   ; This macro replaces electron-builder's tasklist/find + taskkill fallback.
597:   ; nsProcess result 0 means running and 603 means verified absence. Any other
598:   ; result fails closed rather than risking an in-use upgrade.
599:   nsProcess::_FindProcess /NOUNLOAD "${APP_EXECUTABLE_FILENAME}"
600:   Pop $R0
601:   ${If} $R0 == 0
602:     DetailPrint "Exit E-Shop Desktop safely before continuing."
603:     IfSilent +2 0
604:       MessageBox MB_OK|MB_ICONSTOP "Exit E-Shop Desktop from its tray menu, then retry the installer."
605:     SetErrorLevel 2
606:     Quit
607:   ${ElseIf} $R0 != 603
608:     DetailPrint "Unable to verify whether E-Shop Desktop is running. Stopping."
609:     SetErrorLevel 3
610:     Quit
611:   ${EndIf}
612: 
613:   !ifndef BUILD_UNINSTALLER
614:     ; Run the Add-on preflight after the assisted installer has entered its
615:     ; visible install flow, but before any prior Desktop handoff or removal.
616:     ; Keeping this out of customInit prevents an unexpected process/plugin
617:     ; result from terminating the bootstrap before a window is available.
618:     ${If} $eshopDesktopInstallerPhase == "install"
619:       !insertmacro eshopVerifyInstallContext
620:       !insertmacro eshopRequireUnelevatedLifecycle
621:       SetShellVarContext current
622:       !insertmacro eshopCheckNetworkAddonInstallState
623:       ${If} $eshopAddonPrepared != "1"
624:         !insertmacro eshopPrepareNetworkAddon
625:       ${EndIf}
626:       !insertmacro eshopRestoreDesktopContext
627:     ${EndIf}
628:     ${If} $eshopDesktopInstallerPhase == "install"
629:     ${AndIf} $eshopPriorUninstallHandled != "1"
630:       !insertmacro eshopUninstallPriorVersion
631:     ${EndIf}
632:   !endif
633: !macroend
634: 
635: !macro customInit
636:   ; Builder skips the section process/predecessor check in an elevated inner
637:   ; instance. Do not let that path bypass our pre-removal dependency gate.
638:   ${If} ${UAC_IsInnerInstance}
639:     DetailPrint "Restart the installer already elevated as the same interactive Windows account."
640:     SetErrorLevel 37
641:     Quit
642:   ${EndIf}
643:   !insertmacro eshopVerifyInstallContext
644:   StrCpy $eshopDesktopInstallerPhase "init"
645:   !insertmacro customCheckAppRunning
646:   StrCpy $eshopDesktopInstallerPhase "install"
647: !macroend
648: 
649: !macro customUnInit
650:   !insertmacro eshopVerifyInstallContext
651:   ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
652:   ReadRegStr $R2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
653:   ${If} $R1 == ""
654:   ${OrIf} $R2 == ""
655:   ${OrIf} $R1 != "$INSTDIR"
656:     DetailPrint "The Desktop uninstall registration cannot be verified. Stopping."
657:     SetErrorLevel 4
658:     Quit
659:   ${EndIf}
660:   !insertmacro customCheckAppRunning
661:   ; Read-only initialization. Assisted uninstall has not been confirmed yet.
662:   ; The prior-version uninstaller is copied to the installer's temporary
663:   ; plugin directory. Release $INSTDIR as the working directory before the
664:   ; ordinary electron-builder uninstall/removal path runs.
665:   SetOutPath "$TEMP"
666: !macroend
667: 
668: ; Supported builder hook precedes its ordinary un.install section. Sections
669: ; execute only after confirmation (or an explicit /S), unlike customUnInit.
670: ; Do not replace builder's file-removal implementation or confirmation pages.
671: !macro customHeader
672:   !ifdef BUILD_UNINSTALLER
673:     Section "un.-E-Shop lifecycle"
674:       !insertmacro eshopConfirmedUninstall
675:     SectionEnd
676:   !endif
677: !macroend
678: 
679: !macro eshopConfirmedUninstall
680:   !insertmacro eshopVerifyInstallContext
681:   !insertmacro eshopRequireUnelevatedLifecycle
682:   !insertmacro customCheckAppRunning
683:   ; The verified --updated handoff must retain dependency/configuration.
684:   ${IfNot} ${isUpdated}
685:     !insertmacro eshopUninstallCurrentUserAddon
686:   ${EndIf}
687:   SetOutPath "$TEMP"
688: !macroend
689: 
690: !macro eshopPrepareNetworkAddon
691:   !insertmacro eshopRequireUnelevatedLifecycle
692:   SetShellVarContext current
693:   ; All fallible Add-on work precedes the Desktop predecessor handoff. The
694:   ; existing Desktop and its user data are retained on any dependency failure.
695:   ReadRegStr $R1 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed"
696:   ReadRegStr $R2 HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Version"
697:   ${If} $R1 == "true"
698:   ${AndIf} $R2 != "${ESHOP_NETWORK_ADDON_VERSION}"
699:     DetailPrint "The installed Network Print Add-on version is not compatible. Stopping."
700:     SetErrorLevel 24
701:     Quit
702:   ${EndIf}
703:   InitPluginsDir
704:   SetOutPath "$PLUGINSDIR"
705:   File /oname=eshop-network-addon-preflight.exe "${BUILD_RESOURCES_DIR}\network-print-addon\E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe"
706:   SetOutPath "$TEMP"
707:   ClearErrors
708:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion "${ESHOP_NETWORK_ADDON_VERSION}"
709:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath "$INSTDIR"
710:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode "$installMode"
711:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256 "$eshopInstallerSha256"
712:   ${If} ${Errors}
713:     SetErrorLevel 39
714:     Quit
715:   ${EndIf}
716:   ClearErrors
717:   ExecWait '"$PLUGINSDIR\eshop-network-addon-preflight.exe" /S' $R0
718:   ${If} ${Errors}
719:   ${OrIf} $R0 != 0
720:     DetailPrint "The Add-on install failed. Desktop was not replaced. Retry this same installer to repair the dependency before using Desktop."
721:     SetErrorLevel 20
722:     Quit
723:   ${EndIf}
724:   ; Re-run the Add-on's authoritative shortcut lifecycle even when the
725:   ; version is unchanged. Its helper performs native ShellLink semantic
726:   ; validation/repair and returns non-zero when the four managed entries are
727:   ; not safely established. File existence alone is not an ownership proof.
728:   ClearErrors
729:   ExecWait '"${ESHOP_NETWORK_ADDON_ROOT}\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts' $R6
730:   ${If} ${Errors}
731:   ${OrIf} $R6 != 0
732:     DetailPrint "The managed Network Print Add-on shortcut contract could not be verified or repaired. Stopping."
733:     SetErrorLevel 35
734:     Quit
735:   ${EndIf}
736:   ; /S must leave no resident process behind. Re-check the same managed
737:   ; lifecycle boundary before accepting registration and runtime artifacts.
738:   !insertmacro eshopCheckNetworkAddonProcess prepared
739:   !insertmacro eshopVerifyManagedAddonLifecycle
740:   ClearErrors
741:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Version" "${ESHOP_NETWORK_ADDON_VERSION}"
742:   ${If} ${Errors}
743:     SetErrorLevel 39
744:     Quit
745:   ${EndIf}
746:   WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed" "true"
747:   ${If} ${Errors}
748:     SetErrorLevel 39
749:     Quit
750:   ${EndIf}
751:   StrCpy $eshopAddonPrepared "1"
752: !macroend
753: 
754: !macro customInstall
755:   !insertmacro eshopVerifyInteractiveUser
756:   !insertmacro eshopRequireUnelevatedLifecycle
757:   ${If} $eshopAddonPrepared != "1"
758:     DetailPrint "The pre-removal Add-on preparation was not completed. Stopping."
759:     SetErrorLevel 38
760:     Quit
761:   ${EndIf}
762:   SetShellVarContext current
763:   ClearErrors
764:   WriteRegStr HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}"'
765:   ${If} ${Errors}
766:     ; Pending recovery is retained: an installer retry must verify the same
767:     ; dependency before another predecessor handoff, never a success flag.
768:     SetErrorLevel 39
769:     Quit
770:   ${EndIf}
771:   DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingVersion
772:   DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingDesktopPath
773:   DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingMode
774:   DeleteRegValue HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" PendingInstallerSha256
775:   !insertmacro eshopRestoreDesktopContext
776: !macroend
777: 
778: !macro customUnInstall
779:   !insertmacro eshopVerifyInteractiveUser
780:   !insertmacro eshopRequireUnelevatedLifecycle
781:   SetShellVarContext current
782:   ; Managed Add-on removal has completed in the confirmed section, before
783:   ; Desktop files and registration are removed. Independent Add-ons are
784:   ; intentionally preserved because this marker is absent.
785:   ${IfNot} ${isUpdated}
786:     DeleteRegKey HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}"
787:   ${EndIf}
788:   DeleteRegValue HKCU "${ESHOP_DESKTOP_AUTOSTART_KEY}" "${ESHOP_DESKTOP_AUTOSTART_VALUE}"
789:   !insertmacro eshopRestoreDesktopContext
790: !macroend
```

## Locked installed electron-builder25.1.8 installer.nsi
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

## Locked installed electron-builder25.1.8 uninstaller.nsh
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

## Locked installed electron-builder25.1.8 assistedInstaller.nsh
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

## Unchanged child installer e-shop-tray/network-addon/installer.nsh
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

Focused regression 84/84 passing. Full suite not approved. Compiler fixture install/uninstall passed, never executed. Windows x64 and signing NOT VERIFIED. No commercial approval requested.
