# G3 independent TEST EVIDENCE review only
Target e6da0c2870b65f07312d3286db4c172d74eef1f0; base 03491093338d69d13dec694f51f9839e7f60ac30. Fresh context, read-only. Do not edit or run installer/print/build/deploy. Give PASS/FAIL/UNKNOWN for test quality with specific filelines, defects and minimum corrections. This does NOT substitute for source review. Check changed tests for lost assertions, mock fidelity, false all-users support, cancelled uninstall, failure/partial/repeated behavior. Test fullsource is included. Prior G2 tests are immutable reference, exact delta follows. Product safety blocks elevated combined lifecycle; full all-users ownership writer is NOT implemented or claimed. Native Windows NOT RUN.

## Source under test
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

## Exact test delta
```diff
diff --git a/desktop/tests/single-installer-packaging.test.ts b/desktop/tests/single-installer-packaging.test.ts
index 9b38eba6..642f6bd9 100644
--- a/desktop/tests/single-installer-packaging.test.ts
+++ b/desktop/tests/single-installer-packaging.test.ts
@@ -49,7 +49,7 @@ describe('single installer packaging contract', () => {
     expect(installer).toContain('${IfNot} ${isUpdated}')
     const init = installer.split('!macro customInit\n')[1].split('!macroend')[0]
     const running = installer.split('!macro customCheckAppRunning\n')[1].split('!macroend')[0]
-    const uninit = installer.split('!macro customUnInit\n')[1].split('!macroend')[0]
+    const uninit = installer.split('!macro eshopConfirmedUninstall\n')[1].split('!macroend')[0]
     expect(init).not.toContain('!insertmacro eshopCheckNetworkAddonInstallState')
     expect(running.indexOf('!insertmacro eshopCheckNetworkAddonInstallState')).toBeGreaterThan(
       running.indexOf('!insertmacro eshopCheckNetworkAddonProcess'),
diff --git a/desktop/tests/windows-installer-allusers.test.ts b/desktop/tests/windows-installer-allusers.test.ts
index 2b2d893f..cb097376 100644
--- a/desktop/tests/windows-installer-allusers.test.ts
+++ b/desktop/tests/windows-installer-allusers.test.ts
@@ -100,7 +100,8 @@ describe('ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract', () =>
     const cleanup = body('eshopUninstallCurrentUserAddon')
     expect(cleanup.indexOf('SetShellVarContext current')).toBeLessThan(cleanup.indexOf('!insertmacro eshopPrepareManagedAddonUninstall'))
     expect(cleanup.indexOf('!insertmacro eshopPrepareManagedAddonUninstall')).toBeLessThan(cleanup.indexOf('!insertmacro eshopRestoreDesktopContext'))
-    expect(body('customUnInit')).toContain('!insertmacro eshopUninstallCurrentUserAddon')
+    expect(body('customUnInit')).not.toContain('!insertmacro eshopUninstallCurrentUserAddon')
+    expect(body('eshopConfirmedUninstall')).toContain('!insertmacro eshopUninstallCurrentUserAddon')
     expect(body('customInstall')).toContain('!insertmacro eshopRestoreDesktopContext')
     expect(body('customUnInstall')).toContain('!insertmacro eshopRestoreDesktopContext')
     expect(body('eshopRestoreDesktopContext')).toContain('${If} $installMode == "all"')
@@ -113,4 +114,31 @@ describe('ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract', () =>
     expect(exit.match(/Goto eshopNetworkAddonExitDone_/g)).toHaveLength(2)
     expect(exit).toContain('eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}:')
   })
+  it('runs dependency removal only in a confirmed uninstall section before builder file deletion', () => {
+    expect(installer.indexOf('!insertmacro customHeader')).toBeLessThan(installer.indexOf('!include "uninstaller.nsh"'))
+    expect(body('customHeader')).toContain('!ifdef BUILD_UNINSTALLER')
+    expect(body('customHeader')).toContain('Section "un.-E-Shop lifecycle"')
+    expect(body('customHeader')).toContain('!insertmacro eshopConfirmedUninstall')
+    expect(body('customUnInit')).not.toMatch(/eshopUninstallCurrentUserAddon|eshopPrepareManagedAddonUninstall|ExecWait|DeleteReg/)
+    expect(body('eshopConfirmedUninstall')).toContain('!insertmacro eshopVerifyInstallContext')
+    expect(body('eshopConfirmedUninstall')).toContain('${IfNot} ${isUpdated}')
+    expect(uninstaller.indexOf('Section "un.install"')).toBeLessThan(uninstaller.indexOf('# delete the installed files'))
+  })
+
+  it('blocks elevated ExecWait paths rather than treating user-writable paths or async shell launch as trusted', () => {
+    for (const macro of ['eshopUninstallPriorVersion', 'eshopRequestManagedAddonExit', 'eshopPrepareManagedAddonUninstall', 'eshopPrepareNetworkAddon']) {
+      const instructions = body(macro)
+      expect(instructions).toContain('!insertmacro eshopRequireUnelevatedLifecycle')
+      expect(instructions.indexOf('!insertmacro eshopRequireUnelevatedLifecycle')).toBeLessThan(instructions.indexOf('ExecWait'))
+    }
+    expect(body('eshopRequireUnelevatedLifecycle')).toMatch(/\$\{If\} \$\{UAC_IsAdmin\}[\s\S]*SetErrorLevel 43[\s\S]*Quit/)
+    expect(source.split('\n').filter(line => !line.trimStart().startsWith(';')).join('\n')).not.toMatch(/ExecShellAsUser|ExecShell|UAC::Exec|DuplicateToken/)
+    expect(body('eshopVerifyMachineOwner')).toContain('ReadRegStr $R0 HKLM "${ESHOP_DESKTOP_OWNER_KEY}" OwnerSid')
+    expect(body('eshopVerifyMachineOwner')).toContain('$R0 != "$eshopInteractiveUserSid"')
+    expect(body('eshopVerifyMachineOwner')).toContain('$R3 != "$INSTDIR"')
+    expect(body('eshopVerifyMachineOwner')).toContain('SetErrorLevel 42')
+    // This safety successor does NOT claim a usable machine-install writer.
+    expect(source).not.toMatch(/WriteReg\w* HKLM/)
+  })
+
 })
diff --git a/desktop/tests/windows-installer-user-recovery.test.ts b/desktop/tests/windows-installer-user-recovery.test.ts
index 48d70cf5..bca1b939 100644
--- a/desktop/tests/windows-installer-user-recovery.test.ts
+++ b/desktop/tests/windows-installer-user-recovery.test.ts
@@ -128,7 +128,9 @@ class Installer {
     else if (text.includes('*$3')) this.vars['7'] = this.user
     else if (text.includes('IsValidSid')) this.vars['8'] = '1'
     else if (text.includes('EqualSid')) this.vars['8'] = this.vars['6'] === this.vars['7'] ? '1' : '0'
-    else if (!text.includes('CloseHandle')) throw new Error(`unmodelled API ${text}`)
+    else if (text.includes('ConvertSidToStringSidW')) { this.vars['9'] = '1003'; this.vars['8'] = '1' }
+    else if (text.includes('*$9(&w')) this.vars['8'] = this.user
+    else if (!text.includes('CloseHandle') && !text.includes('LocalFree')) throw new Error(`unmodelled API ${text}`)
     if (this.nativeFailure && text.includes(this.nativeFailure)) {
       const result = text.match(/[ip]\.r(\d)'$/)?.[1]; if (result) this.vars[result] = '0'
     }
@@ -168,6 +170,7 @@ class Installer {
         const m = t.match(/^WriteRegStr (\w+) "([^"]+)" ("[^"]+"|\S+) (.+)$/)!; this.events.push('registry-write:' + this.value(m[3])); this.errors = this.failAt === 'registry'
         if (!this.errors) this.setReg(m[1], m[2], m[3], m[4])
       } else if (t.startsWith('DeleteRegValue ')) { const m = t.match(/^DeleteRegValue (\w+) "([^"]+)" (.+)$/)!; this.registry.delete(this.key(m[1], m[2], m[3])) }
+      else if (t.startsWith('DeleteRegKey ')) { const m = t.match(/^DeleteRegKey (\w+) "([^"]+)"$/)!; const prefix = this.key(m[1], m[2], ''); for (const key of this.registry.keys()) if (key.startsWith(prefix)) this.registry.delete(key) }
       else if (t.startsWith('IfFileExists ')) { const m = t.match(/^IfFileExists "([^"]+)" (\S+) (\S+)$/)!; next = jump(this.files.has(this.value(m[1])) ? m[2] : m[3], pc) }
       else if (t.startsWith('nsProcess::')) this.stack.push(String(this.processResults.shift() ?? 603))
       else if (t.startsWith('Pop ')) this.vars[t.slice(5)] = this.stack.pop() ?? ''
@@ -176,7 +179,7 @@ class Installer {
       else if (t.startsWith('System::Store') || t.startsWith('System::Free')) this.events.push(t)
       else if (t.startsWith('!insertmacro eshopGetQuotedPath')) this.vars.R3 = this.vars.R2.match(/"([^"]+)"/)?.[1] ?? ''
       else if (t.startsWith('ExecWait ')) {
-        const event = t.includes('preflight.exe') ? 'addon-install' : t.includes('--install-shortcuts') ? 'shortcuts' : t.includes('eshop-current-uninstaller') ? 'desktop-remove' : 'safe-exit'
+        const event = t.includes('preflight.exe') ? 'addon-install' : t.includes('--install-shortcuts') ? 'shortcuts' : t.includes('eshop-current-uninstaller') ? 'desktop-remove' : t.includes('${ESHOP_NETWORK_ADDON_UNINSTALLER}') ? 'addon-uninstall' : 'safe-exit'
         this.events.push(event); const fail = this.failAt === event; this.errors = false; this.vars[t.match(/\$(R\d)$/)![1]] = fail ? '5' : '0'
         if (event === 'addon-install') { this.addonAttempts++; if (!fail) this.installAddon() }
         if (event === 'desktop-remove' && !fail) { this.oldDesktop = false; this.registry.delete(this.key('SHELL_CONTEXT', '${INSTALL_REGISTRY_KEY}', 'InstallLocation')); this.registry.delete(this.key('SHELL_CONTEXT', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString')); this.files.delete(this.value('$INSTDIR\\${APP_EXECUTABLE_FILENAME}')) }
@@ -205,7 +208,7 @@ describe('G2 actual NSIS user and recovery control flow (mocked OS effects)', ()
   it('rejects the elevating administrator when the actual cashier is another account before any write', () => {
     const vm = new Installer(); vm.user = 'administrator'; expect(() => vm.run('customInit')).toThrow('QUIT:36'); expect(vm.events.some(e => e.startsWith('registry-write:'))).toBe(false); expect(vm.oldDesktop).toBe(true)
   })
-  it.each(['GetWindowThreadProcessId', 'ProcessIdToSessionId', 'OpenProcess(', 'OpenProcessToken', 'GetTokenInformation', 'IsValidSid', 'EqualSid'])('fails closed on native query failure: %s', api => {
+  it.each(['GetWindowThreadProcessId', 'ProcessIdToSessionId', 'OpenProcess(', 'OpenProcessToken', 'GetTokenInformation', 'IsValidSid', 'EqualSid', 'ConvertSidToStringSidW'])('fails closed on native query failure: %s', api => {
     const vm = new Installer(); vm.nativeFailure = api; expect(() => vm.run('eshopVerifyInteractiveUser')).toThrow('QUIT:36'); expect(vm.events).not.toContain('addon-install')
   })
   it.each(['no-shell', 'other-session', 'remote-admin-session', 'console-unknown'])('rejects unverifiable interactive ownership: %s', failure => {
@@ -230,8 +233,8 @@ describe('G2 actual NSIS user and recovery control flow (mocked OS effects)', ()
     if (failure === 'forced-mode') { vm.registry.clear(); vm.setReg('HKLM', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR') }
     expect(() => vm.prepare()).toThrow('QUIT:' + ({ 'dual-hive': 6, 'wrong-path': 4, 'forced-mode': 7 })[failure]); expect(vm.addonAttempts).toBe(0); expect(vm.oldDesktop).toBe(true)
   })
-  it.each(['CurrentUser', 'all'])('prepares dependency before the same-hive Desktop handoff: %s', mode => {
-    const vm = new Installer(); if (mode === 'all') { vm.registry.clear(); vm.vars.installMode = 'all'; vm.context = 'all'; vm.admin = true; vm.setReg('SHELL_CONTEXT', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR'); vm.setReg('SHELL_CONTEXT', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString', "'\"$INSTDIR\\${UNINSTALL_FILENAME}\"'") }
+  it.each(['CurrentUser'])('prepares dependency before the same-hive Desktop handoff: %s', mode => {
+    const vm = new Installer()
     vm.prepare(); expect(vm.events.indexOf('addon-install')).toBeLessThan(vm.events.indexOf('desktop-remove')); expect(vm.vars.eshopAddonPrepared).toBe('1'); expect(vm.context).toBe(mode === 'all' ? 'all' : 'current')
     vm.prepare(); expect(vm.events.filter(e => e === 'desktop-remove')).toHaveLength(1)
     vm.run('customInstall'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'PendingVersion')).toBe(''); expect(vm.events.filter(e => e === 'addon-install')).toHaveLength(1)
@@ -255,7 +258,7 @@ describe('G2 actual NSIS user and recovery control flow (mocked OS effects)', ()
   it('cannot commit without the pre-removal dependency gate', () => { const vm = new Installer(); expect(() => vm.run('customInstall')).toThrow('QUIT:38') })
   it('an updated Desktop uninstaller retains the managed dependency and its configuration', () => {
     const vm = new Installer(); vm.installAddon(); vm.updated = true; vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true')
-    vm.run('customUnInit'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed')).toBe('true'); expect(vm.events).not.toContain('safe-exit'); expect(vm.oldDesktop).toBe(true)
+    vm.run('customUnInit'); vm.run('eshopConfirmedUninstall'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed')).toBe('true'); expect(vm.events).not.toContain('safe-exit'); expect(vm.oldDesktop).toBe(true)
   })
   it('does not claim automatic rollback after a generic builder/OS failure', () => {
     const vm = new Installer(); vm.prepare(); expect(vm.oldDesktop).toBe(false); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'PendingVersion')).not.toBe(''); expect(vm.events).not.toContain('rollback-success')
@@ -271,3 +274,71 @@ describe('G2 actual NSIS user and recovery control flow (mocked OS effects)', ()
     expect(() => vm.run('eshopCheckNetworkAddonInstallState')).toThrow('QUIT:27'); expect(vm.events.filter(e => e === 'sleep:250')).toHaveLength(120); expect(vm.oldDesktop).toBe(true)
   })
 })
+
+
+describe('G3 lifecycle safety, actual source with mocked OS effects', () => {
+  function machine(owner = 'cashier', path = '$INSTDIR') {
+    const vm = new Installer(); vm.registry.clear(); vm.vars.installMode = 'all'; vm.context = 'all'; vm.admin = true
+    vm.setReg('HKLM', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR')
+    vm.setReg('HKLM', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString', '\"$INSTDIR\\${UNINSTALL_FILENAME}\"')
+    vm.setReg('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'OwnerSid', owner)
+    vm.setReg('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'DesktopPath', path)
+    return vm
+  }
+  it('rejects a different logged-in administrator even when token and shell match', () => {
+    const vm = machine(); vm.user = vm.shellUser = 'other-admin'
+    for (const entry of ['customInit', 'customUnInit', 'eshopConfirmedUninstall']) expect(() => vm.run(entry)).toThrow('QUIT:42')
+    expect(vm.events).not.toContain('addon-uninstall'); expect(vm.addonAttempts).toBe(0); expect(vm.oldDesktop).toBe(true)
+  })
+  it.each(['missing-SID', 'missing-path', 'wrong-path', 'legacy-unowned'])('never adopts uncertain machine ownership: %s', state => {
+    const vm = machine(); if (state === 'missing-SID' || state === 'legacy-unowned') vm.setReg('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'OwnerSid', '')
+    if (state === 'missing-path' || state === 'legacy-unowned') vm.setReg('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'DesktopPath', '')
+    if (state === 'wrong-path') vm.setReg('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'DesktopPath', 'C:\\Other')
+    expect(() => vm.run('customInit')).toThrow('QUIT:42'); expect(vm.addonAttempts).toBe(0)
+  })
+  it('retains the owner reservation across a missing builder registration; another user cannot retry/adopt it', () => {
+    const vm = machine(); vm.registry.delete(vm.key('HKLM', '${INSTALL_REGISTRY_KEY}', 'InstallLocation')); vm.registry.delete(vm.key('HKLM', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString'))
+    vm.files.clear(); vm.user = vm.shellUser = 'other-admin'; expect(() => vm.run('customInit')).toThrow('QUIT:42')
+    expect(vm.registry.get(vm.key('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'OwnerSid'))).toBe('cashier')
+  })
+  it('blocks even the verified machine owner before any elevated dependency execution or write', () => {
+    const vm = machine(); vm.run('customInit'); const before = new Map(vm.registry)
+    expect(() => vm.prepare()).toThrow('QUIT:43'); expect(() => vm.run('eshopConfirmedUninstall')).toThrow('QUIT:43')
+    expect(vm.registry).toEqual(before); expect(vm.addonAttempts).toBe(0); expect(vm.oldDesktop).toBe(true)
+  })
+  it.each(['eshopPrepareNetworkAddon', 'eshopPrepareManagedAddonUninstall', 'eshopUninstallPriorVersion', 'eshopRequestManagedAddonExit'])('direct helper cannot execute elevated: %s', helper => {
+    const vm = new Installer(); vm.admin = true
+    expect(() => vm.run(helper)).toThrow('QUIT:43'); expect(vm.events.filter(e => ['addon-install', 'addon-uninstall', 'shortcuts', 'safe-exit', 'desktop-remove'].includes(e))).toEqual([])
+  })
+  it.each(['cancel', 'close-window'])('uninstall initialization leaves the managed Add-on/Run untouched on %s', () => {
+    const vm = new Installer(); vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); vm.setReg('HKCU', '${ESHOP_DESKTOP_AUTOSTART_KEY}', '${ESHOP_DESKTOP_AUTOSTART_VALUE}', 'original')
+    const before = new Map(vm.registry); vm.processResults = [603]; vm.run('customUnInit')
+    expect(vm.registry).toEqual(before); expect(vm.events).not.toContain('addon-uninstall'); expect(vm.events).not.toContain('safe-exit'); expect(vm.oldDesktop).toBe(true)
+  })
+  it('confirmed dependency uninstall failure stops before the builder Desktop removal section and retains Run/marker', () => {
+    const vm = new Installer(); vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Version', '${ESHOP_NETWORK_ADDON_VERSION}')
+    vm.setReg('HKCU', '${ESHOP_DESKTOP_AUTOSTART_KEY}', '${ESHOP_DESKTOP_AUTOSTART_VALUE}', 'original'); vm.failAt = 'addon-uninstall'
+    expect(() => vm.run('eshopConfirmedUninstall')).toThrow('QUIT:22'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed')).toBe('true'); expect(vm.oldDesktop).toBe(true)
+    expect(vm.reg('${ESHOP_DESKTOP_AUTOSTART_KEY}', '${ESHOP_DESKTOP_AUTOSTART_VALUE}')).toBe('original')
+    vm.failAt = ''; vm.run('eshopConfirmedUninstall'); expect(vm.events.filter(e => e === 'addon-uninstall')).toHaveLength(2)
+    vm.run('eshopConfirmedUninstall'); expect(vm.events.filter(e => e === 'addon-uninstall')).toHaveLength(2)
+  })
+  it('keeps dependency and owner binding during --updated without inventing rollback success', () => {
+    const vm = new Installer(); vm.updated = true; vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); const before = new Map(vm.registry)
+    vm.run('customUnInit'); vm.run('eshopConfirmedUninstall'); expect(vm.registry).toEqual(before); expect(vm.events).not.toContain('addon-uninstall'); expect(vm.events).not.toContain('rollback-success')
+  })
+  it('does not provision a fresh all-users installation while the elevated child route is blocked', () => {
+    const vm = new Installer(); vm.registry.clear(); vm.files.clear(); vm.context = 'all'; vm.vars.installMode = 'all'; vm.admin = true
+    vm.run('customInit'); expect(() => vm.prepare()).toThrow('QUIT:43'); expect(vm.registry.size).toBe(0); expect(vm.addonAttempts).toBe(0)
+  })
+  it('rejects a partial dependency removal without deleting Run or pretending a repair succeeded', () => {
+    const vm = new Installer(); vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Version', '${ESHOP_NETWORK_ADDON_VERSION}')
+    vm.files.delete(vm.value('${ESHOP_NETWORK_ADDON_UNINSTALLER}'))
+    expect(() => vm.run('eshopConfirmedUninstall')).toThrow('QUIT:23'); expect(vm.oldDesktop).toBe(true); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed')).toBe('true')
+  })
+  it('repeated uninstall after builder registration removal stops before dependency execution', () => {
+    const vm = new Installer(); vm.registry.clear(); vm.files.clear(); vm.oldDesktop = false
+    expect(() => vm.run('customUnInit')).toThrow('QUIT:4'); expect(vm.events).not.toContain('addon-uninstall')
+  })
+
+})

```

## desktop/tests/windows-installer-user-recovery.test.ts
```text
1: import { readFileSync } from 'node:fs'
2: import { join } from 'node:path'
3: import { describe, expect, it } from 'vitest'
4: 
5: const source = readFileSync(join(__dirname, '../build/installer.nsh'), 'utf8')
6: // Execute the actual NSIS control flow, replacing only OS/plugin effects.
7: // This is fault injection, NOT Windows/DPAPI/installer FIELD evidence.
8: type Op = { text: string; target?: number; conditions?: string[] }
9: class Installer {
10:   vars: Record<string, string> = { INSTDIR: 'C:\\Desktop', LOCALAPPDATA: 'C:\\User',
11:     PLUGINSDIR: 'C:\\Private', TEMP: 'C:\\Temp', DESKTOP: 'C:\\Links', SMPROGRAMS: 'C:\\Menu', installMode: 'CurrentUser' }
12:   registry = new Map<string, string>()
13:   files = new Set<string>()
14:   events: string[] = []
15:   stack: string[] = []
16:   context = 'current'
17:   errors = false
18:   exit = 0
19:   user = 'cashier'
20:   shellUser = 'cashier'
21:   shellSession = '1'
22:   session = '1'
23:   consoleSession = '1'
24:   shell = true
25:   admin = false
26:   inner = false
27:   updated = false
28:   nativeFailure = ''
29:   failAt = ''
30:   processResults: number[] = []
31:   oldDesktop = true
32:   addonAttempts = 0
33:   installerHash = 'a'.repeat(64)
34:   allocations = 0
35:   constructor() {
36:     this.setReg('SHELL_CONTEXT', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR')
37:     this.setReg('SHELL_CONTEXT', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString', "'\"$INSTDIR\\${UNINSTALL_FILENAME}\"'")
38:     this.files.add(this.value('$INSTDIR\\${APP_EXECUTABLE_FILENAME}'))
39:     this.files.add(this.value('$INSTDIR\\${UNINSTALL_FILENAME}'))
40:   }
41:   value(s: string): string {
42:     if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) s = s.slice(1, -1)
43:     for (let i = 0; i < 5; i++) s = s.replace(/\$\{(ESHOP_\w+)\}/g, (raw, key) => {
44:       const m = source.match(new RegExp(`!define ${key} "([^"\\n]*)"`)); return m?.[1] ?? raw
45:     }).replace(/\$(R?\d|[a-zA-Z]\w*)/g, (_, key) => this.vars[key] ?? '')
46:     return s
47:   }
48:   key(hive: string, path: string, name: string): string {
49:     return `${hive === 'SHELL_CONTEXT' ? (this.context === 'all' ? 'HKLM' : 'HKCU') : hive}|${this.value(path)}|${this.value(name)}`
50:   }
51:   setReg(h: string, p: string, n: string, v: string) { this.registry.set(this.key(h, p, n), this.value(v)) }
52:   reg(p: string, n: string) { return this.registry.get(this.key('HKCU', p, n)) ?? '' }
53:   body(name: string): string {
54:     if (name === 'eshopCheckInteractiveUser' || name === 'un.eshopCheckInteractiveUser') {
55:       return source.match(/Function \$\{prefix\}eshopCheckInteractiveUser\n([\s\S]*?)FunctionEnd/)![1]
56:     }
57:     const m = source.match(new RegExp(`!macro ${name}([^\\n]*)\\n([\\s\\S]*?)!macroend`))
58:     if (!m) throw new Error(`unknown source macro ${name}`)
59:     return m[2]
60:   }
61:   expand(name: string, args: string[] = []): string[] {
62:     let text = this.body(name)
63:     const params = source.match(new RegExp(`!macro ${name}([^\\n]*)`))?.[1].trim().split(/\s+/) ?? []
64:     params.forEach((p, i) => { if (p && args[i]) text = text.replaceAll('${' + p + '}', args[i]) })
65:     const lines: string[] = []; const included = [true]
66:     for (let line of text.split('\n')) {
67:       line = line.trim(); if (!line || line.startsWith(';')) continue
68:       const ifdef = line.match(/^!(ifn?def) BUILD_UNINSTALLER/)
69:       if (ifdef) { included.push(included.at(-1)! && ifdef[1] === 'ifndef'); continue }
70:       if (line === '!else') { const old = included.pop(); included.push(included.at(-1)! && !old); continue }
71:       if (line === '!endif') { included.pop(); continue }
72:       if (!included.at(-1)) continue
73:       if (line.startsWith('!define ESHOP_MANAGED_ADDON_EXIT_ID')) continue
74:       if (line.startsWith('!undef ')) continue
75:       line = line.replaceAll('${ESHOP_MANAGED_ADDON_EXIT_ID}', args[0] ?? '')
76:       const macro = line.match(/^!insertmacro (\w+)(.*)$/)
77:       if (macro && macro[1] !== 'eshopGetQuotedPath') lines.push(...this.expand(macro[1], macro[2].trim().split(/\s+/)))
78:       else lines.push(line)
79:     }
80:     return lines
81:   }
82:   condition(s: string): boolean {
83:     if (s === '${Errors}') return this.errors
84:     if (s === '${UAC_IsAdmin}') return this.admin
85:     if (s === '${UAC_IsInnerInstance}') return this.inner
86:     if (s === '${isUpdated}') return this.updated
87:     const file = s.match(/^\$\{FileExists\} (.+)$/)
88:     if (file) return this.files.has(this.value(file[1]))
89:     const m = s.match(/^(\S+) (==|!=) (.+)$/)
90:     if (!m) throw new Error(`unmodelled source condition ${s}`)
91:     return (this.value(m[1]) === this.value(m[3])) === (m[2] === '==')
92:   }
93:   compile(lines: string[]): Op[] {
94:     const ops: Op[] = []; let i = 0
95:     const block = () => {
96:       while (i < lines.length && !/^\$\{(?:Else|ElseIf|EndIf)/.test(lines[i])) {
97:         const start = lines[i++].match(/^\$\{(If|IfNot)\} (.*)$/)
98:         if (!start) { ops.push({ text: lines[i - 1] }); continue }
99:         const exits: Op[] = []; let condition = (start[1] === 'IfNot' ? '!' : '') + start[2]
100:         while (true) {
101:           const conditions = [condition]
102:           while (i < lines.length && /^\$\{(?:AndIf|OrIf)/.test(lines[i])) conditions.push(lines[i++])
103:           const branch: Op = { text: '@if', conditions }; ops.push(branch); block()
104:           const exit: Op = { text: '@goto' }; ops.push(exit); exits.push(exit); branch.target = ops.length
105:           const next = lines[i++]
106:           if (next?.startsWith('${ElseIf} ')) { condition = next.slice(10); continue }
107:           if (next === '${Else}') { block(); if (lines[i++] !== '${EndIf}') throw new Error('unbalanced else') }
108:           else if (next !== '${EndIf}') throw new Error(`unbalanced if ${next}`)
109:           exits.forEach(op => { op.target = ops.length }); break
110:         }
111:       }
112:     }
113:     block(); return ops
114:   }
115:   native(text: string) {
116:     this.events.push(text)
117:     if (text.includes('GetShellWindow')) this.vars['6'] = this.shell ? '100' : '0'
118:     else if (text.includes('GetWindowThreadProcessId')) { this.vars['7'] = '101'; this.vars['8'] = '1' }
119:     else if (text.includes('GetCurrentProcessId')) this.vars['8'] = '202'
120:     else if (text.includes('ProcessIdToSessionId(i r7')) { this.vars['4'] = this.shellSession; this.vars['8'] = '1' }
121:     else if (text.includes('ProcessIdToSessionId(i r8')) { this.vars['9'] = this.session; this.vars['8'] = '1' }
122:     else if (text.includes('WTSGetActiveConsoleSessionId')) this.vars['8'] = this.consoleSession
123:     else if (text.includes('::OpenProcess(')) this.vars['0'] = '1001'
124:     else if (text.includes('OpenProcessToken')) { this.vars[text.includes('p r0') ? '1' : '5'] = '1002'; this.vars['8'] = '1' }
125:     else if (text.includes('GetTokenInformation')) this.vars['8'] = '1'
126:     else if (text.includes('GetCurrentProcess()')) this.vars['4'] = '-1'
127:     else if (text.includes('*$2')) this.vars['6'] = this.shellUser
128:     else if (text.includes('*$3')) this.vars['7'] = this.user
129:     else if (text.includes('IsValidSid')) this.vars['8'] = '1'
130:     else if (text.includes('EqualSid')) this.vars['8'] = this.vars['6'] === this.vars['7'] ? '1' : '0'
131:     else if (text.includes('ConvertSidToStringSidW')) { this.vars['9'] = '1003'; this.vars['8'] = '1' }
132:     else if (text.includes('*$9(&w')) this.vars['8'] = this.user
133:     else if (!text.includes('CloseHandle') && !text.includes('LocalFree')) throw new Error(`unmodelled API ${text}`)
134:     if (this.nativeFailure && text.includes(this.nativeFailure)) {
135:       const result = text.match(/[ip]\.r(\d)'$/)?.[1]; if (result) this.vars[result] = '0'
136:     }
137:   }
138:   run(name: string) {
139:     const ops = this.compile(this.expand(name)); const labels = new Map<string, number>()
140:     ops.forEach((o, i) => {
141:       if (o.text.endsWith(':')) {
142:         const label = o.text.slice(0, -1)
143:         if (labels.has(label)) throw new Error(`duplicate source label ${label}`)
144:         labels.set(label, i)
145:       }
146:     })
147:     const jump = (target: string, pc: number) => target === '0' ? pc + 1 : labels.get(target) ?? (() => { throw new Error(`unknown jump ${target}`) })()
148:     for (let pc = 0, budget = 10000; pc < ops.length; budget--) {
149:       if (!budget) throw new Error('source loop budget')
150:       const op = ops[pc], t = op.text; let next = pc + 1
151:       if (t === '@goto') next = op.target!
152:       else if (t === '@if') {
153:         let yes = op.conditions![0].startsWith('!') ? !this.condition(op.conditions![0].slice(1)) : this.condition(op.conditions![0])
154:         for (const term of op.conditions!.slice(1)) {
155:           const m = term.match(/^\$\{(AndIf|OrIf)(Not)?\} (.*)$/)!; const v = this.condition(m[3]) !== Boolean(m[2]); yes = m[1] === 'AndIf' ? yes && v : yes || v
156:         }
157:         if (!yes) next = op.target!
158:       } else if (t.startsWith('StrCpy ')) { const m = t.match(/^StrCpy \$(\w+) (.+)$/)!; this.vars[m[1]] = this.value(m[2]) }
159:       else if (t.startsWith('StrLen ')) { const m = t.split(' '); this.vars[m[1].slice(1)] = String(this.value(m[2]).length) }
160:       else if (t.startsWith('${StdUtils.HashFile} ')) this.vars.eshopInstallerSha256 = this.installerHash
161:       else if (t.startsWith('StrCmp ')) { const m = t.match(/'[^']*'|"[^"]*"|\S+/g)!; next = jump(this.value(m[1]) === this.value(m[2]) ? m[3] : m[4] ?? '0', pc) }
162:       else if (t.startsWith('Goto ')) next = jump(t.slice(5), pc)
163:       else if (t.startsWith('Call ')) this.run(t.slice(5))
164:       else if (t === 'Quit') throw new Error(`QUIT:${this.exit}`)
165:       else if (t.startsWith('SetErrorLevel ')) this.exit = Number(t.slice(14))
166:       else if (t === 'ClearErrors') this.errors = false
167:       else if (t.startsWith('SetShellVarContext ')) this.context = t.slice(19)
168:       else if (t.startsWith('ReadRegStr ')) { const m = t.match(/^ReadRegStr \$(\w+) (\w+) "([^"]+)" (.+)$/)!; this.vars[m[1]] = this.registry.get(this.key(m[2], m[3], m[4])) ?? '' }
169:       else if (t.startsWith('WriteRegStr ')) {
170:         const m = t.match(/^WriteRegStr (\w+) "([^"]+)" ("[^"]+"|\S+) (.+)$/)!; this.events.push('registry-write:' + this.value(m[3])); this.errors = this.failAt === 'registry'
171:         if (!this.errors) this.setReg(m[1], m[2], m[3], m[4])
172:       } else if (t.startsWith('DeleteRegValue ')) { const m = t.match(/^DeleteRegValue (\w+) "([^"]+)" (.+)$/)!; this.registry.delete(this.key(m[1], m[2], m[3])) }
173:       else if (t.startsWith('DeleteRegKey ')) { const m = t.match(/^DeleteRegKey (\w+) "([^"]+)"$/)!; const prefix = this.key(m[1], m[2], ''); for (const key of this.registry.keys()) if (key.startsWith(prefix)) this.registry.delete(key) }
174:       else if (t.startsWith('IfFileExists ')) { const m = t.match(/^IfFileExists "([^"]+)" (\S+) (\S+)$/)!; next = jump(this.files.has(this.value(m[1])) ? m[2] : m[3], pc) }
175:       else if (t.startsWith('nsProcess::')) this.stack.push(String(this.processResults.shift() ?? 603))
176:       else if (t.startsWith('Pop ')) this.vars[t.slice(5)] = this.stack.pop() ?? ''
177:       else if (t.startsWith('System::Alloc')) this.stack.push(String(++this.allocations))
178:       else if (t.startsWith('System::Call')) this.native(t)
179:       else if (t.startsWith('System::Store') || t.startsWith('System::Free')) this.events.push(t)
180:       else if (t.startsWith('!insertmacro eshopGetQuotedPath')) this.vars.R3 = this.vars.R2.match(/"([^"]+)"/)?.[1] ?? ''
181:       else if (t.startsWith('ExecWait ')) {
182:         const event = t.includes('preflight.exe') ? 'addon-install' : t.includes('--install-shortcuts') ? 'shortcuts' : t.includes('eshop-current-uninstaller') ? 'desktop-remove' : t.includes('${ESHOP_NETWORK_ADDON_UNINSTALLER}') ? 'addon-uninstall' : 'safe-exit'
183:         this.events.push(event); const fail = this.failAt === event; this.errors = false; this.vars[t.match(/\$(R\d)$/)![1]] = fail ? '5' : '0'
184:         if (event === 'addon-install') { this.addonAttempts++; if (!fail) this.installAddon() }
185:         if (event === 'desktop-remove' && !fail) { this.oldDesktop = false; this.registry.delete(this.key('SHELL_CONTEXT', '${INSTALL_REGISTRY_KEY}', 'InstallLocation')); this.registry.delete(this.key('SHELL_CONTEXT', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString')); this.files.delete(this.value('$INSTDIR\\${APP_EXECUTABLE_FILENAME}')) }
186:       } else if (t === 'IntOp $R3 $R3 + 1') this.vars.R3 = String(Number(this.vars.R3) + 1)
187:       else if (t.startsWith('IntCmp ')) { const m = t.split(' '); next = jump(m[Number(this.value(m[1])) === Number(m[2]) ? 3 : Number(this.value(m[1])) < Number(m[2]) ? 4 : 5], pc) }
188:       else if (t.startsWith('Sleep ')) this.events.push('sleep:' + t.slice(6))
189:       else if (t === 'IfSilent +2 0' || /^MessageBox MB_OK\|MB_ICONSTOP "/.test(t)) { /* diagnostic-only OK dialog */ }
190:       else if (!/^(DetailPrint|InitPluginsDir|SetOutPath|File |[\w$\{\}-]+:)/.test(t)) throw new Error(`unmodelled instruction ${t}`)
191:       pc = next
192:     }
193:   }
194:   installAddon() {
195:     for (const [key, value] of [['InstallLocation', '${ESHOP_NETWORK_ADDON_ROOT}'], ['KeepShortcuts', 'true'], ['ShortcutName', 'E-Shop Network Print Add-on']]) this.setReg('HKCU', '${ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY}', key, value)
196:     this.setReg('HKCU', '${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}', 'UninstallString', '"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /currentuser')
197:     this.setReg('HKCU', '${ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY}', 'DisplayVersion', '${ESHOP_NETWORK_ADDON_VERSION}')
198:     for (const f of ['${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe', '${ESHOP_NETWORK_ADDON_UNINSTALLER}', '$DESKTOP\\店小二收银.lnk', '$SMPROGRAMS\\店小二\\管理与维护\\Network 打印设置.lnk', '$SMPROGRAMS\\店小二\\Desktop 门店绑定.lnk', '$SMPROGRAMS\\店小二\\卸载 Network Print.lnk']) this.files.add(this.value(f))
199:   }
200:   prepare() { this.vars.eshopDesktopInstallerPhase = 'install'; this.run('customCheckAppRunning') }
201: }
202: 
203: describe('G2 actual NSIS user and recovery control flow (mocked OS effects)', () => {
204:   it.each(['cashier', 'administrator'])('permits only the same interactive SID: %s', user => {
205:     const vm = new Installer(); vm.user = vm.shellUser = user; vm.run('eshopVerifyInteractiveUser'); expect(vm.vars.eshopInteractiveUserVerified).toBe('1')
206:     expect(vm.events.filter(e => e.includes('CloseHandle'))).toHaveLength(3)
207:   })
208:   it('rejects the elevating administrator when the actual cashier is another account before any write', () => {
209:     const vm = new Installer(); vm.user = 'administrator'; expect(() => vm.run('customInit')).toThrow('QUIT:36'); expect(vm.events.some(e => e.startsWith('registry-write:'))).toBe(false); expect(vm.oldDesktop).toBe(true)
210:   })
211:   it.each(['GetWindowThreadProcessId', 'ProcessIdToSessionId', 'OpenProcess(', 'OpenProcessToken', 'GetTokenInformation', 'IsValidSid', 'EqualSid', 'ConvertSidToStringSidW'])('fails closed on native query failure: %s', api => {
212:     const vm = new Installer(); vm.nativeFailure = api; expect(() => vm.run('eshopVerifyInteractiveUser')).toThrow('QUIT:36'); expect(vm.events).not.toContain('addon-install')
213:   })
214:   it.each(['no-shell', 'other-session', 'remote-admin-session', 'console-unknown'])('rejects unverifiable interactive ownership: %s', failure => {
215:     const vm = new Installer(); if (failure === 'no-shell') vm.shell = false; else if (failure === 'other-session') vm.shellSession = '2'; else vm.consoleSession = failure === 'console-unknown' ? '-1' : '2'; expect(() => vm.run('customInit')).toThrow('QUIT:36')
216:   })
217:   it('stops an inner elevation instance before the builder can skip the section preflight', () => {
218:     const vm = new Installer(); vm.inner = true; expect(() => vm.run('customInit')).toThrow('QUIT:37'); expect(vm.events).toEqual([])
219:   })
220:   it('cancellation before the install section has no installer side effects', () => {
221:     const vm = new Installer(); vm.run('customInit'); expect(vm.events).not.toContain('addon-install'); expect(vm.oldDesktop).toBe(true); expect(vm.addonAttempts).toBe(0)
222:   })
223:   it('refuses machine installation without pre-existing same-account elevation', () => {
224:     const vm = new Installer(); vm.vars.installMode = 'all'; expect(() => vm.run('customInit')).toThrow('QUIT:8'); expect(vm.oldDesktop).toBe(true); expect(vm.addonAttempts).toBe(0)
225:   })
226:   it('rejects cross-account uninstall before removing the actual cashier Add-on', () => {
227:     const vm = new Installer(); vm.user = 'another-admin'; expect(() => vm.run('customUnInit')).toThrow('QUIT:36'); expect(vm.events).not.toContain('safe-exit'); expect(vm.oldDesktop).toBe(true)
228:   })
229:   it.each(['dual-hive', 'wrong-path', 'forced-mode'])('rejects unsafe HKLM/HKCU handoff before dependency changes: %s', failure => {
230:     const vm = new Installer()
231:     if (failure === 'dual-hive') vm.setReg('HKLM', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR')
232:     if (failure === 'wrong-path') vm.setReg('HKCU', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', 'C:\\Other')
233:     if (failure === 'forced-mode') { vm.registry.clear(); vm.setReg('HKLM', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR') }
234:     expect(() => vm.prepare()).toThrow('QUIT:' + ({ 'dual-hive': 6, 'wrong-path': 4, 'forced-mode': 7 })[failure]); expect(vm.addonAttempts).toBe(0); expect(vm.oldDesktop).toBe(true)
235:   })
236:   it.each(['CurrentUser'])('prepares dependency before the same-hive Desktop handoff: %s', mode => {
237:     const vm = new Installer()
238:     vm.prepare(); expect(vm.events.indexOf('addon-install')).toBeLessThan(vm.events.indexOf('desktop-remove')); expect(vm.vars.eshopAddonPrepared).toBe('1'); expect(vm.context).toBe(mode === 'all' ? 'all' : 'current')
239:     vm.prepare(); expect(vm.events.filter(e => e === 'desktop-remove')).toHaveLength(1)
240:     vm.run('customInstall'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'PendingVersion')).toBe(''); expect(vm.events.filter(e => e === 'addon-install')).toHaveLength(1)
241:   })
242:   it.each(['addon-install', 'shortcuts', 'registry'])('dependency failure preserves the predecessor and stops before Desktop replacement: %s', failure => {
243:     const vm = new Installer(); vm.failAt = failure; expect(() => vm.prepare()).toThrow(/QUIT:/); expect(vm.oldDesktop).toBe(true); expect(vm.events).not.toContain('desktop-remove'); expect(vm.vars.eshopAddonPrepared).not.toBe('1')
244:   })
245:   it('retries only the same bound dependency after a failed attempt; no arbitrary adoption', () => {
246:     const vm = new Installer(); vm.failAt = 'addon-install'; expect(() => vm.prepare()).toThrow('QUIT:20'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed')).toBe('')
247:     vm.failAt = ''; vm.prepare(); expect(vm.oldDesktop).toBe(false); expect(vm.addonAttempts).toBe(2); expect(vm.vars.eshopAddonPrepared).toBe('1')
248:   })
249:   it.each(['PendingVersion', 'PendingDesktopPath', 'PendingMode', 'PendingInstallerSha256'])('rejects a recovery binding mismatch: %s', field => {
250:     const vm = new Installer(); vm.failAt = 'addon-install'; expect(() => vm.prepare()).toThrow('QUIT:20'); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', field, 'another'); vm.failAt = ''; expect(() => vm.prepare()).toThrow('QUIT:40'); expect(vm.addonAttempts).toBe(1); expect(vm.oldDesktop).toBe(true)
251:   })
252:   it('cannot mutate a dependency when the running installer file cannot be hashed', () => {
253:     const vm = new Installer(); vm.installerHash = 'error'; expect(() => vm.prepare()).toThrow('QUIT:41'); expect(vm.addonAttempts).toBe(0); expect(vm.oldDesktop).toBe(true)
254:   })
255:   it('preserves pending recovery if predecessor removal fails; never reports completed install', () => {
256:     const vm = new Installer(); vm.failAt = 'desktop-remove'; expect(() => vm.prepare()).toThrow('QUIT:5'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'PendingVersion')).not.toBe(''); expect(vm.events.some(e => e === 'registry-write:E-Shop Desktop')).toBe(false)
257:   })
258:   it('cannot commit without the pre-removal dependency gate', () => { const vm = new Installer(); expect(() => vm.run('customInstall')).toThrow('QUIT:38') })
259:   it('an updated Desktop uninstaller retains the managed dependency and its configuration', () => {
260:     const vm = new Installer(); vm.installAddon(); vm.updated = true; vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true')
261:     vm.run('customUnInit'); vm.run('eshopConfirmedUninstall'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed')).toBe('true'); expect(vm.events).not.toContain('safe-exit'); expect(vm.oldDesktop).toBe(true)
262:   })
263:   it('does not claim automatic rollback after a generic builder/OS failure', () => {
264:     const vm = new Installer(); vm.prepare(); expect(vm.oldDesktop).toBe(false); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'PendingVersion')).not.toBe(''); expect(vm.events).not.toContain('rollback-success')
265:   })
266:   it('uses unique inline labels and a bounded safe-exit wait, without killing a process', () => {
267:     const vm = new Installer(); vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); vm.processResults = [0, 0, 603]; vm.run('eshopCheckNetworkAddonInstallState'); expect(vm.events).toContain('safe-exit')
268:     expect(source.split('\n').filter(line => !line.trimStart().startsWith(';')).join('\n')).not.toMatch(/taskkill|_KillProcess|SetTokenInformation|DuplicateTokenEx/)
269:     const ids = [...source.matchAll(/!insertmacro eshopCheckNetworkAddonProcess (\w+)/g)].map(m => m[1])
270:     expect(ids).toEqual(['state', 'uninstall', 'prepared']); expect(new Set(ids).size).toBe(ids.length)
271:   })
272:   it('waits at most 120 polls before refusing a managed process that did not exit', () => {
273:     const vm = new Installer(); vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); vm.processResults = Array(122).fill(0)
274:     expect(() => vm.run('eshopCheckNetworkAddonInstallState')).toThrow('QUIT:27'); expect(vm.events.filter(e => e === 'sleep:250')).toHaveLength(120); expect(vm.oldDesktop).toBe(true)
275:   })
276: })
277: 
278: 
279: describe('G3 lifecycle safety, actual source with mocked OS effects', () => {
280:   function machine(owner = 'cashier', path = '$INSTDIR') {
281:     const vm = new Installer(); vm.registry.clear(); vm.vars.installMode = 'all'; vm.context = 'all'; vm.admin = true
282:     vm.setReg('HKLM', '${INSTALL_REGISTRY_KEY}', 'InstallLocation', '$INSTDIR')
283:     vm.setReg('HKLM', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString', '\"$INSTDIR\\${UNINSTALL_FILENAME}\"')
284:     vm.setReg('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'OwnerSid', owner)
285:     vm.setReg('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'DesktopPath', path)
286:     return vm
287:   }
288:   it('rejects a different logged-in administrator even when token and shell match', () => {
289:     const vm = machine(); vm.user = vm.shellUser = 'other-admin'
290:     for (const entry of ['customInit', 'customUnInit', 'eshopConfirmedUninstall']) expect(() => vm.run(entry)).toThrow('QUIT:42')
291:     expect(vm.events).not.toContain('addon-uninstall'); expect(vm.addonAttempts).toBe(0); expect(vm.oldDesktop).toBe(true)
292:   })
293:   it.each(['missing-SID', 'missing-path', 'wrong-path', 'legacy-unowned'])('never adopts uncertain machine ownership: %s', state => {
294:     const vm = machine(); if (state === 'missing-SID' || state === 'legacy-unowned') vm.setReg('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'OwnerSid', '')
295:     if (state === 'missing-path' || state === 'legacy-unowned') vm.setReg('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'DesktopPath', '')
296:     if (state === 'wrong-path') vm.setReg('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'DesktopPath', 'C:\\Other')
297:     expect(() => vm.run('customInit')).toThrow('QUIT:42'); expect(vm.addonAttempts).toBe(0)
298:   })
299:   it('retains the owner reservation across a missing builder registration; another user cannot retry/adopt it', () => {
300:     const vm = machine(); vm.registry.delete(vm.key('HKLM', '${INSTALL_REGISTRY_KEY}', 'InstallLocation')); vm.registry.delete(vm.key('HKLM', '${UNINSTALL_REGISTRY_KEY}', 'UninstallString'))
301:     vm.files.clear(); vm.user = vm.shellUser = 'other-admin'; expect(() => vm.run('customInit')).toThrow('QUIT:42')
302:     expect(vm.registry.get(vm.key('HKLM', '${ESHOP_DESKTOP_OWNER_KEY}', 'OwnerSid'))).toBe('cashier')
303:   })
304:   it('blocks even the verified machine owner before any elevated dependency execution or write', () => {
305:     const vm = machine(); vm.run('customInit'); const before = new Map(vm.registry)
306:     expect(() => vm.prepare()).toThrow('QUIT:43'); expect(() => vm.run('eshopConfirmedUninstall')).toThrow('QUIT:43')
307:     expect(vm.registry).toEqual(before); expect(vm.addonAttempts).toBe(0); expect(vm.oldDesktop).toBe(true)
308:   })
309:   it.each(['eshopPrepareNetworkAddon', 'eshopPrepareManagedAddonUninstall', 'eshopUninstallPriorVersion', 'eshopRequestManagedAddonExit'])('direct helper cannot execute elevated: %s', helper => {
310:     const vm = new Installer(); vm.admin = true
311:     expect(() => vm.run(helper)).toThrow('QUIT:43'); expect(vm.events.filter(e => ['addon-install', 'addon-uninstall', 'shortcuts', 'safe-exit', 'desktop-remove'].includes(e))).toEqual([])
312:   })
313:   it.each(['cancel', 'close-window'])('uninstall initialization leaves the managed Add-on/Run untouched on %s', () => {
314:     const vm = new Installer(); vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); vm.setReg('HKCU', '${ESHOP_DESKTOP_AUTOSTART_KEY}', '${ESHOP_DESKTOP_AUTOSTART_VALUE}', 'original')
315:     const before = new Map(vm.registry); vm.processResults = [603]; vm.run('customUnInit')
316:     expect(vm.registry).toEqual(before); expect(vm.events).not.toContain('addon-uninstall'); expect(vm.events).not.toContain('safe-exit'); expect(vm.oldDesktop).toBe(true)
317:   })
318:   it('confirmed dependency uninstall failure stops before the builder Desktop removal section and retains Run/marker', () => {
319:     const vm = new Installer(); vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Version', '${ESHOP_NETWORK_ADDON_VERSION}')
320:     vm.setReg('HKCU', '${ESHOP_DESKTOP_AUTOSTART_KEY}', '${ESHOP_DESKTOP_AUTOSTART_VALUE}', 'original'); vm.failAt = 'addon-uninstall'
321:     expect(() => vm.run('eshopConfirmedUninstall')).toThrow('QUIT:22'); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed')).toBe('true'); expect(vm.oldDesktop).toBe(true)
322:     expect(vm.reg('${ESHOP_DESKTOP_AUTOSTART_KEY}', '${ESHOP_DESKTOP_AUTOSTART_VALUE}')).toBe('original')
323:     vm.failAt = ''; vm.run('eshopConfirmedUninstall'); expect(vm.events.filter(e => e === 'addon-uninstall')).toHaveLength(2)
324:     vm.run('eshopConfirmedUninstall'); expect(vm.events.filter(e => e === 'addon-uninstall')).toHaveLength(2)
325:   })
326:   it('keeps dependency and owner binding during --updated without inventing rollback success', () => {
327:     const vm = new Installer(); vm.updated = true; vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); const before = new Map(vm.registry)
328:     vm.run('customUnInit'); vm.run('eshopConfirmedUninstall'); expect(vm.registry).toEqual(before); expect(vm.events).not.toContain('addon-uninstall'); expect(vm.events).not.toContain('rollback-success')
329:   })
330:   it('does not provision a fresh all-users installation while the elevated child route is blocked', () => {
331:     const vm = new Installer(); vm.registry.clear(); vm.files.clear(); vm.context = 'all'; vm.vars.installMode = 'all'; vm.admin = true
332:     vm.run('customInit'); expect(() => vm.prepare()).toThrow('QUIT:43'); expect(vm.registry.size).toBe(0); expect(vm.addonAttempts).toBe(0)
333:   })
334:   it('rejects a partial dependency removal without deleting Run or pretending a repair succeeded', () => {
335:     const vm = new Installer(); vm.installAddon(); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed', 'true'); vm.setReg('HKCU', '${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Version', '${ESHOP_NETWORK_ADDON_VERSION}')
336:     vm.files.delete(vm.value('${ESHOP_NETWORK_ADDON_UNINSTALLER}'))
337:     expect(() => vm.run('eshopConfirmedUninstall')).toThrow('QUIT:23'); expect(vm.oldDesktop).toBe(true); expect(vm.reg('${ESHOP_NETWORK_ADDON_MARKER_KEY}', 'Managed')).toBe('true')
338:   })
339:   it('repeated uninstall after builder registration removal stops before dependency execution', () => {
340:     const vm = new Installer(); vm.registry.clear(); vm.files.clear(); vm.oldDesktop = false
341:     expect(() => vm.run('customUnInit')).toThrow('QUIT:4'); expect(vm.events).not.toContain('addon-uninstall')
342:   })
343: 
344: })
```

## desktop/tests/windows-installer-allusers.test.ts
```text
1: import { readFileSync } from 'node:fs'
2: import { join } from 'node:path'
3: import { describe, expect, it } from 'vitest'
4: 
5: const root = join(__dirname, '..')
6: const source = readFileSync(join(root, 'build/installer.nsh'), 'utf8')
7: const templates = join(root, 'node_modules/app-builder-lib/templates/nsis')
8: const installer = readFileSync(join(templates, 'installer.nsi'), 'utf8')
9: const uninstaller = readFileSync(join(templates, 'uninstaller.nsh'), 'utf8')
10: const section = readFileSync(join(templates, 'installSection.nsh'), 'utf8')
11: const assisted = readFileSync(join(templates, 'assistedInstaller.nsh'), 'utf8')
12: const body = (name: string) => {
13:   const result = source.match(new RegExp(`!macro ${name}\\b([\\s\\S]*?)!macroend`))
14:   if (!result) throw new Error(`Missing macro ${name}`)
15:   return result[1]
16: }
17: 
18: describe('ES-DIAMOND-V3-PROVIDER-INSTALLER-ALLUSERS-01 context contract', () => {
19:   it('validates after real multi-user initialization, without overriding the detected mode', () => {
20:     expect(installer.indexOf('!insertmacro initMultiUser')).toBeLessThan(installer.indexOf('!insertmacro customInit'))
21:     expect(uninstaller.indexOf('!insertmacro initMultiUser')).toBeLessThan(uninstaller.indexOf('!insertmacro customUnInit'))
22:     for (const hook of ['customInit', 'customUnInit']) {
23:       expect(body(hook)).toContain('!insertmacro eshopVerifyInstallContext')
24:       expect(body(hook)).not.toContain('SetShellVarContext current')
25:     }
26:     const guard = body('eshopVerifyInstallContext')
27:     expect(guard).toMatch(/\$installMode == "all"[\s\S]*?\$\{IfNot\} \$\{UAC_IsAdmin\}[\s\S]*?SetErrorLevel 8[\s\S]*?SetShellVarContext all/)
28:     expect(guard).toContain('${ElseIf} $installMode == "CurrentUser"\n    SetShellVarContext current')
29:     expect(guard).not.toMatch(/StrCpy\s+\$installMode|WriteReg|DeleteReg/)
30:   })
31: 
32:   it('checks both actual registry hives rather than trusting forced mode flags', () => {
33:     const guard = body('eshopVerifyInstallContext')
34:     for (const hive of ['HKCU', 'HKLM']) {
35:       expect(guard).toContain(`${hive} "\${INSTALL_REGISTRY_KEY}" InstallLocation`)
36:       expect(guard).toContain(`${hive} "\${UNINSTALL_REGISTRY_KEY}" UninstallString`)
37:     }
38:     expect(guard).toContain('Conflicting E-Shop Desktop installation registrations')
39:     expect(guard).toContain('The registered Desktop installation is current-user')
40:     expect(guard).toContain('The registered Desktop installation is all-users')
41:     expect(guard).toContain('The Desktop installation context is unknown')
42:     expect(guard).toContain('SetErrorLevel 6')
43:     expect(guard).toContain('SetErrorLevel 7')
44:     expect(guard).not.toContain('GetOptions')
45:   })
46: 
47:   it('rejects partial registrations, path redirection and unregistered file collisions', () => {
48:     const guard = body('eshopVerifyInstallContext')
49:     expect(guard).toContain('${If} $R1 == ""')
50:     expect(guard).toContain('${OrIf} $R2 == ""')
51:     expect(guard).toContain('${OrIf} $R1 != "$INSTDIR"')
52:     expect(guard).toContain('${ElseIf} ${FileExists} "$INSTDIR\\${APP_EXECUTABLE_FILENAME}"')
53:     expect(guard).toContain('SetErrorLevel 4')
54:     expect(body('customUnInit')).toContain('The Desktop uninstall registration cannot be verified')
55:   })
56: 
57:   it('binds the verified successor handoff and cleanup to the same selected context', () => {
58:     const handoff = body('eshopUninstallPriorVersion')
59:     expect(handoff).toContain('ReadRegStr $R1 SHELL_CONTEXT')
60:     expect(handoff).toContain('ReadRegStr $R2 SHELL_CONTEXT')
61:     expect(handoff).toContain('StrCpy $R6 "/allusers"')
62:     expect(handoff).toContain('StrCpy $R6 "/currentuser"')
63:     expect(handoff).toContain('File /oname=eshop-current-uninstaller.exe "${UNINSTALLER_OUT_FILE}"')
64:     expect(handoff).toContain('ReadRegStr $R4 SHELL_CONTEXT')
65:     expect(handoff).toContain('ReadRegStr $R5 SHELL_CONTEXT')
66:     expect(handoff).toContain('${OrIf} $R5 != ""')
67:     expect(handoff).not.toMatch(/ReadRegStr\s+\$R[1245]\s+HKCU|ExecWait[^\n]*\$R[23]/)
68:     expect(source).not.toContain('old-uninstaller.exe')
69:   })
70: 
71:   it('rechecks context after the mode/directory pages and before generic predecessor fallback', () => {
72:     expect(section.indexOf('!insertmacro CHECK_APP_RUNNING')).toBeLessThan(section.indexOf('!insertmacro uninstallOldVersion'))
73:     const check = body('customCheckAppRunning')
74:     expect(check.indexOf('!insertmacro eshopVerifyInstallContext')).toBeLessThan(check.indexOf('!insertmacro eshopUninstallPriorVersion'))
75:     expect(check).toContain('$eshopDesktopInstallerPhase == "install"')
76:     // The first silent-uninstaller process check occurs before initMultiUser.
77:     // Its context validation remains in customUnInit, after mode selection.
78:     expect(check).toContain('!ifndef BUILD_UNINSTALLER')
79:   })
80: 
81:   it('retains normal Windows elevation instead of manufacturing administrator rights', () => {
82:     expect(installer).toContain('!insertmacro UAC_RunElevated')
83:     expect(body('eshopUninstallPriorVersion')).toContain('${IfNot} ${UAC_IsAdmin}')
84:     expect(body('eshopUninstallPriorVersion')).toContain('SetErrorLevel 8')
85:     expect(assisted).toContain('ReadRegStr $perMachineInstallationFolder HKLM')
86:     expect(source).not.toMatch(/runas|schtasks|powershell|ExecutionPolicy|DisableUAC/i)
87:   })
88: 
89:   it('keeps the sole HKCU autorun lifecycle and refuses an existing machine autorun duplicate', () => {
90:     expect(source.match(/^\s*WriteRegStr HKCU \"\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}/gm)).toHaveLength(1)
91:     expect(source.match(/^\s*DeleteRegValue HKCU "\$\{ESHOP_DESKTOP_AUTOSTART_KEY\}"/gm)).toHaveLength(1)
92:     expect(source.match(/^\s*DeleteRegValue HKCU /gm)).toHaveLength(5)
93:     expect(body('eshopVerifyInstallContext')).toContain('ReadRegStr $R9 HKLM "${ESHOP_DESKTOP_AUTOSTART_KEY}"')
94:     expect(source).not.toMatch(/(?:WriteReg\w*|DeleteReg\w*)\s+HKLM\b/i)
95:     const instructions = source.split('\n').filter((line) => !line.trimStart().startsWith(';')).join('\n')
96:     expect(instructions).not.toMatch(/RMDir\s+\/r.*\$APPDATA|--delete-app-data|taskkill|_KillProcess/i)
97:   })
98: 
99:   it('returns from Add-on user-context work to the selected Desktop context', () => {
100:     const cleanup = body('eshopUninstallCurrentUserAddon')
101:     expect(cleanup.indexOf('SetShellVarContext current')).toBeLessThan(cleanup.indexOf('!insertmacro eshopPrepareManagedAddonUninstall'))
102:     expect(cleanup.indexOf('!insertmacro eshopPrepareManagedAddonUninstall')).toBeLessThan(cleanup.indexOf('!insertmacro eshopRestoreDesktopContext'))
103:     expect(body('customUnInit')).not.toContain('!insertmacro eshopUninstallCurrentUserAddon')
104:     expect(body('eshopConfirmedUninstall')).toContain('!insertmacro eshopUninstallCurrentUserAddon')
105:     expect(body('customInstall')).toContain('!insertmacro eshopRestoreDesktopContext')
106:     expect(body('customUnInstall')).toContain('!insertmacro eshopRestoreDesktopContext')
107:     expect(body('eshopRestoreDesktopContext')).toContain('${If} $installMode == "all"')
108:     expect(body('eshopRestoreDesktopContext')).toContain('SetShellVarContext all')
109:   })
110: 
111:   it('continues the installer after confirming no Add-on process instead of returning from its caller', () => {
112:     const exit = body('eshopRequestManagedAddonExit')
113:     expect(exit).not.toMatch(/^\s*Return\s*$/m)
114:     expect(exit.match(/Goto eshopNetworkAddonExitDone_/g)).toHaveLength(2)
115:     expect(exit).toContain('eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}:')
116:   })
117:   it('runs dependency removal only in a confirmed uninstall section before builder file deletion', () => {
118:     expect(installer.indexOf('!insertmacro customHeader')).toBeLessThan(installer.indexOf('!include "uninstaller.nsh"'))
119:     expect(body('customHeader')).toContain('!ifdef BUILD_UNINSTALLER')
120:     expect(body('customHeader')).toContain('Section "un.-E-Shop lifecycle"')
121:     expect(body('customHeader')).toContain('!insertmacro eshopConfirmedUninstall')
122:     expect(body('customUnInit')).not.toMatch(/eshopUninstallCurrentUserAddon|eshopPrepareManagedAddonUninstall|ExecWait|DeleteReg/)
123:     expect(body('eshopConfirmedUninstall')).toContain('!insertmacro eshopVerifyInstallContext')
124:     expect(body('eshopConfirmedUninstall')).toContain('${IfNot} ${isUpdated}')
125:     expect(uninstaller.indexOf('Section "un.install"')).toBeLessThan(uninstaller.indexOf('# delete the installed files'))
126:   })
127: 
128:   it('blocks elevated ExecWait paths rather than treating user-writable paths or async shell launch as trusted', () => {
129:     for (const macro of ['eshopUninstallPriorVersion', 'eshopRequestManagedAddonExit', 'eshopPrepareManagedAddonUninstall', 'eshopPrepareNetworkAddon']) {
130:       const instructions = body(macro)
131:       expect(instructions).toContain('!insertmacro eshopRequireUnelevatedLifecycle')
132:       expect(instructions.indexOf('!insertmacro eshopRequireUnelevatedLifecycle')).toBeLessThan(instructions.indexOf('ExecWait'))
133:     }
134:     expect(body('eshopRequireUnelevatedLifecycle')).toMatch(/\$\{If\} \$\{UAC_IsAdmin\}[\s\S]*SetErrorLevel 43[\s\S]*Quit/)
135:     expect(source.split('\n').filter(line => !line.trimStart().startsWith(';')).join('\n')).not.toMatch(/ExecShellAsUser|ExecShell|UAC::Exec|DuplicateToken/)
136:     expect(body('eshopVerifyMachineOwner')).toContain('ReadRegStr $R0 HKLM "${ESHOP_DESKTOP_OWNER_KEY}" OwnerSid')
137:     expect(body('eshopVerifyMachineOwner')).toContain('$R0 != "$eshopInteractiveUserSid"')
138:     expect(body('eshopVerifyMachineOwner')).toContain('$R3 != "$INSTDIR"')
139:     expect(body('eshopVerifyMachineOwner')).toContain('SetErrorLevel 42')
140:     // This safety successor does NOT claim a usable machine-install writer.
141:     expect(source).not.toMatch(/WriteReg\w* HKLM/)
142:   })
143: 
144: })
```

## desktop/tests/single-installer-packaging.test.ts
```text
1: import { readFileSync } from 'node:fs'
2: import { join } from 'node:path'
3: import { describe, expect, it } from 'vitest'
4: 
5: const root = join(__dirname, '..')
6: const read = (file: string) => readFileSync(join(root, file), 'utf8')
7: 
8: describe('single installer packaging contract', () => {
9:   it('embeds the exact Add-on payload and keeps merchant delivery single-package', () => {
10:     const config = read('electron-builder.yml')
11:     const installer = read('build/installer.nsh')
12:     const contract = read('scripts/single-installer-contract.mjs')
13:     expect(config).toContain('to: network-print-addon')
14:     expect(config).toContain('E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe')
15:     expect(installer).toContain('ExecWait \'"$PLUGINSDIR\\eshop-network-addon-preflight.exe" /S\' $R0')
16:     expect(installer).toContain('ExecWait \'"${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts\' $R6')
17:     expect(installer).toContain('The managed Network Print Add-on shortcut contract could not be verified or repaired. Stopping.')
18:     expect(installer).toContain('SetErrorLevel 35')
19:     expect(installer).toContain('!insertmacro eshopVerifyManagedAddonLifecycle')
20:     expect(installer).toContain('The managed Network Print Add-on lifecycle artifacts are incomplete. Stopping.')
21:     expect(installer).toContain('$DESKTOP\\店小二收银.lnk')
22:     expect(installer).toContain('$SMPROGRAMS\\店小二\\管理与维护\\Network 打印设置.lnk')
23:     expect(installer).toContain('$SMPROGRAMS\\店小二\\Desktop 门店绑定.lnk')
24:     expect(installer).toContain('$SMPROGRAMS\\店小二\\卸载 Network Print.lnk')
25:     expect(installer).toContain('ESHOP_NETWORK_ADDON_MARKER_KEY')
26:     expect(installer).toContain('ESHOP_NETWORK_ADDON_INSTALL_REGISTRY_KEY')
27:     expect(installer).toContain('ESHOP_NETWORK_ADDON_UNINSTALL_REGISTRY_KEY')
28:     expect(installer).toContain('ESHOP_NETWORK_ADDON_VERSION')
29:     expect(installer).toContain('The installed Network Print Add-on version is not compatible. Stopping.')
30:     expect(installer).toContain('An independently installed Network Print Add-on cannot be adopted. Stopping.')
31:     expect(installer).toContain('ESHOP_NETWORK_ADDON_UNINSTALLER')
32:     expect(installer).toContain('ExecWait \'"${ESHOP_NETWORK_ADDON_UNINSTALLER}" /S\' $R2')
33:     expect(installer).toContain('!insertmacro eshopRequestManagedAddonExit ${id}')
34:     expect(installer).toContain('The managed Network Print Add-on did not exit safely before timeout. Stopping.')
35:     expect(installer).toContain('The managed Network Print Add-on executable is missing. Stopping.')
36:     const install = installer.split('!macro eshopPrepareNetworkAddon\n')[1].split('!macroend')[0]
37:     expect(install.indexOf('!insertmacro eshopVerifyManagedAddonLifecycle')).toBeGreaterThan(
38:       install.indexOf('ExecWait \'"$PLUGINSDIR\\eshop-network-addon-preflight.exe" /S\' $R0'),
39:     )
40:     expect(install.indexOf('ExecWait \'"${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts\' $R6')).toBeGreaterThan(
41:       install.indexOf('ExecWait \'"$PLUGINSDIR\\eshop-network-addon-preflight.exe" /S\' $R0'),
42:     )
43:     expect(install.indexOf('ExecWait \'"${ESHOP_NETWORK_ADDON_ROOT}\\E-Shop-Network-Print-Addon.exe" --install-shortcuts --silent-shortcuts\' $R6')).toBeLessThan(
44:       install.indexOf('!insertmacro eshopVerifyManagedAddonLifecycle'),
45:     )
46:     expect(install.indexOf('!insertmacro eshopVerifyManagedAddonLifecycle')).toBeLessThan(
47:       install.indexOf('WriteRegStr HKCU "${ESHOP_NETWORK_ADDON_MARKER_KEY}" "Managed" "true"'),
48:     )
49:     expect(installer).toContain('${IfNot} ${isUpdated}')
50:     const init = installer.split('!macro customInit\n')[1].split('!macroend')[0]
51:     const running = installer.split('!macro customCheckAppRunning\n')[1].split('!macroend')[0]
52:     const uninit = installer.split('!macro eshopConfirmedUninstall\n')[1].split('!macroend')[0]
53:     expect(init).not.toContain('!insertmacro eshopCheckNetworkAddonInstallState')
54:     expect(running.indexOf('!insertmacro eshopCheckNetworkAddonInstallState')).toBeGreaterThan(
55:       running.indexOf('!insertmacro eshopCheckNetworkAddonProcess'),
56:     )
57:     expect(running.indexOf('!insertmacro eshopCheckNetworkAddonInstallState')).toBeGreaterThan(
58:       running.indexOf('  ${EndIf}\n\n  !ifndef BUILD_UNINSTALLER'),
59:     )
60:     expect(running.indexOf('!insertmacro eshopCheckNetworkAddonInstallState')).toBeLessThan(
61:       running.indexOf('!insertmacro eshopUninstallPriorVersion'),
62:     )
63:     expect(running).toContain('${If} $eshopDesktopInstallerPhase == "install"')
64:     expect(uninit.indexOf('!insertmacro eshopUninstallCurrentUserAddon')).toBeLessThan(
65:       uninit.indexOf('SetOutPath "$TEMP"'),
66:     )
67:     expect(installer).toMatch(/\$\{IfNot\} \$\{isUpdated\}[\s\S]*?DeleteRegKey HKCU "\$\{ESHOP_NETWORK_ADDON_MARKER_KEY\}"/)
68:     expect(contract).not.toContain('adc273c99a823d6dd640aa40bca6e385d0f651c7a10248e7471d508fadbf5456')
69:     expect(contract).not.toContain('304a341f43fa633ce70699917c12bade0ff9aa19')
70:     expect(contract).toContain("merchantDelivery: 'single-desktop-installer'")
71:     expect(contract).toContain("PRODUCT_CANDIDATE_COMMIT = '60209a74ab036bddeaf6279c062a769a4ea2db77'")
72:     expect(contract).toContain("GOVERNANCE_HEAD_COMMIT = 'e4563bbf0dd0e61606dcd6bcb37cc83862abdb30'")
73:   })
74: 
75:   it('fails closed for independent merchant Add-on delivery claims', () => {
76:     const contract = read('scripts/single-installer-contract.mjs')
77:     const verifier = read('scripts/verify-single-installer.mjs')
78:     expect(contract).toContain("releaseReady: false")
79:     expect(verifier).toContain('SINGLE_INSTALLER_EMBEDDED_ADDON_HASH_MISMATCH')
80:     expect(verifier).toContain('SINGLE_INSTALLER_ADDON_RESOURCE_MISSING')
81:     expect(verifier).toContain('embedded.desktopSourceCommit !== sourceCommit')
82:     expect(verifier).toContain('SINGLE_INSTALLER_BINDING_REQUIRED')
83:     expect(verifier).toContain('SINGLE_INSTALLER_BINDING_MISMATCH')
84:     expect(verifier).toContain('embedded.addon?.sourceCommit !== GOVERNANCE_HEAD_COMMIT')
85:     expect(verifier).toContain('embedded.productCandidateCommit !== PRODUCT_CANDIDATE_COMMIT')
86:     expect(verifier).toContain('embedded.governanceHeadCommit !== GOVERNANCE_HEAD_COMMIT')
87:     expect(contract).toContain('SINGLE_INSTALLER_GOVERNANCE_SOURCE_MISMATCH')
88:   })
89: })
```
