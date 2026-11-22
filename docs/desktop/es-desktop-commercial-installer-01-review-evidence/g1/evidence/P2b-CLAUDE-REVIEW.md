## Reviewer Declaration
Fresh-context, independent Claude reviewer. I did not implement this candidate, have no prior chat history, executed no tools/tests/builds, and made no edits. Findings derive solely from the supplied `desktop/build/installer.nsh` source and the ce7df58→37eb28f diff. No makensis, no Windows, no installer binary was available to me.

## Scope
`desktop/build/installer.nsh` only: install-mode/hive selection, allusers/currentuser predecessor handoff, per-user Add-on under alternate-account elevation, safe-exit `Return`→`Goto` change, config preservation/rollback. Bounded subset — this is **not** a whole-candidate verdict.

## Verdict (SOURCE REVIEW ONLY)
**FAIL** for the all-users/per-user Add-on subset; **UNKNOWN** for everything requiring NSIS compile or Windows runtime.

## Blocking findings
1. **High — proven source defect. Per-user Add-on + HKCU writes bound to the elevating account** (`customInstall`, `eshopCheckNetworkAddonInstallState`, `eshopUninstallCurrentUserAddon`; all `SetShellVarContext current` / `HKCU` sites). Under `$installMode == "all"` with alternate-account UAC, `$LOCALAPPDATA` and `HKCU` resolve to the *administrator's* profile. The Add-on, its marker key, `KeepShortcuts`, and the Run autostart value (`WriteRegStr HKCU ... ESHOP_DESKTOP_AUTOSTART_VALUE`) land in the admin hive; the merchant gets no Add-on and no autostart. No `GetRealUsername`/token-impersonation is present. Same defect inverts on uninstall: admin-run machine uninstall leaves the merchant's Add-on resident.
2. **High — proven ordering/rollback gap.** Predecessor Desktop removal (`eshopUninstallPriorVersion` via `customCheckAppRunning`) completes *before* `customInstall` runs the Add-on installer. Every subsequent failure path (`SetErrorLevel 20/21/24/34/35`) is a bare `Quit` with no restore: the machine is left with the predecessor removed and the new Desktop not registered. AppData is preserved by `/KEEP_APP_DATA --updated`, but installed-state rollback does not exist.
3. **High — unverifiable precondition.** `eshopVerifyInstallContext` now fails closed (`SetErrorLevel 7; Quit`) whenever `$installMode` is neither `"all"` nor `"CurrentUser"`. If electron-builder expands `customInit` before `initMultiUser`, `$installMode` is empty and **every install aborts**. Cannot be resolved from supplied material.

## Non-blocking
- `${__LINE__}` inside a macro body is constant per definition site, so the exit-label “uniqueness” is illusory; it only works because insertions land in distinct functions. `eshopNetworkAddonProgramMissing`/`eshopNetworkAddonStateChecked` are unparameterised.
- `eshopRestoreDesktopContext` can `Quit` after Desktop removal in `customUnInstall`.
- Dead inner `$R1 == ""` branch in `eshopVerifyInstallContext`.
- `$R1–$R9` are used unsaved across macros; currently safe, fragile.

## Frozen/security violations
None observed: V3 Ledger/Outbox, Owner/Lease/Fence, USB probe, cashier/Activation untouched. `Return`→`Goto` correctly removes premature function exit.

## Missing evidence
No makensis compile (possible off-Windows, not done) — label collisions, `${UAC_IsAdmin}`/UAC.nsh availability, and `$installMode` init order are all unproven. No Windows install/upgrade/uninstall, no alternate-account UAC run, no signing.

## Recommendation
Do not advance. Fix finding 1 (or restrict to currentuser), define rollback for finding 2, then produce makensis compile output plus matrix Windows evidence. No FIELD, acceptance, freeze, or release from this review.
