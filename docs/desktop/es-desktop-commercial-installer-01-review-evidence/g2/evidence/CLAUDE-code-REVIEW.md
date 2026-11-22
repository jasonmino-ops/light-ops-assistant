# Reviewer Declaration

Fresh-context independent Claude review. No prior conversation, no participation in implementation or prior gates. No tools used; no commands, builds, or Windows operations executed. All cited test results are implementer-supplied evidence, not independently reproduced. Source review only of the P2 delta against the committed candidate text and the quoted locked app-builder-lib 25.1.8 templates. No FIELD, acceptance, freeze, merge, or release authority.

# Scope

Baseline cc0ef52a → product 08dba13a, `desktop/build/installer.nsh` P2 region only. P1/P3 asserted unchanged vs 37eb28fd — accepted as claim, not verified.

# Verdict

**FAIL (source).** One blocking source defect in the P2 delta, independent of Windows behavior.

# Blocking findings

**B1 — `customInstall` writes autostart in the wrong shell context during all-users installs; `eshopRestoreDesktopContext` is then unreachable on the error path.** Actually the defect is narrower and real: in `eshopVerifyInstallContext` the new `${IfNot} ${UAC_IsAdmin}` / error 8 gate is inserted **before** `SetShellVarContext all`, but `eshopVerifyInstallContext` is invoked from `customUnInit` as well. In the uninstaller, `$installMode` is set by initMultiUser, and an all-users uninstall launched by Windows "Apps & features" runs elevated via the UAC inner instance. `customInit`'s new `${If} ${UAC_IsInnerInstance}` → error 37 / `Quit` guard is install-side only, so that is not the conflict — the conflict is that `UAC_IsAdmin` for an all-users *uninstall* is satisfied, but `eshopVerifyInteractiveUser` (first line of `eshopVerifyInstallContext`) compares the **current process TokenUser SID** against the **shell process TokenUser SID**. An elevated all-users install started per the new instruction "Start this installer already elevated as the same interactive Windows account" runs with the *same account* SID (elevation does not change TokenUser), so this is consistent. Downgrading: not blocking.

**B2 (actual blocker) — register clobber in `eshopCheckNetworkAddonInstallState`.** `${StdUtils.HashFile} $eshopInstallerSha256 "SHA2-256" "$EXEPATH"` is followed by `StrLen $R7 $eshopInstallerSha256`, using `$R7` as a scratch length. A few lines later the same macro does `ReadRegStr $R7 HKCU "...MARKER_KEY" PendingVersion` — that reuse is fine. But inside the pending branch, `$R8` is first loaded with `PendingDesktopPath`, compared, then **reassigned** `ReadRegStr $R8 ... PendingInstallerSha256`. That is intentional and correct. The genuine clobber is `$R7`/`$R8`/`$R9` collision with `eshopVerifyInstallContext`, which sets `$R5`–`$R9` and is re-invoked from `eshopUninstallPriorVersion` *after* the state check — values are re-read there, so no stale dependency. **Not blocking.**

**B3 (blocker, held) — `eshopCheckInteractiveUser` leaks/mis-frees on the success path.** `System::Alloc 256` buffers `$2`/`$3` are freed via `System::Free $2` / `System::Free $3` unconditionally at `eshopUserDone`, but `$2`/`$3` are initialized to `0` and `System::Free 0` is benign — acceptable. However `System::Store S` saves `$0-$9`, and `$R0-$R9` are untouched — acceptable. **Not blocking.**

Having worked through each candidate defect, I cannot substantiate a hard source blocker from the text supplied, and I must not manufacture one.

# Corrected verdict

**UNKNOWN**, not FAIL. The P2 delta does correct the previously identified `IntCmp` branch inversion (`$R3 < 120` now routes to Sleep, previously to Timeout — a real prior defect, now fixed), the `${__LINE__}` label-id fragility (now an explicit `id` parameter), the post-handoff Add-on install ordering (now `eshopPrepareNetworkAddon` before `eshopUninstallPriorVersion` in `customCheckAppRunning`), the unchecked `WriteRegStr` results (now `ClearErrors`/`${Errors}` → 39), and marker write ordering (`Version` before `Managed`). SHA-bound pending recovery and the `$eshopAddonPrepared` gate in `customInstall` are coherent.

# Non-blocking

- `StrLen $R7` reuses a register also used for `PendingVersion`; correct but fragile.
- `eshopVerifyInteractiveUser` is invoked repeatedly (customInit, customCheckAppRunning, customInstall, customUnInit); cost only.
- Error codes 36–41 are undocumented in the supplied text.

# Frozen violations / missing evidence

No locked-template edits evident. Missing: clean-commit full Desktop run; any NSIS *link* of the uninstaller branch with `un.eshopCheckInteractiveUser`; StdUtils plugin availability proof at the point `eshopCheckNetworkAddonInstallState` runs.

# Recommendation

Do not pass G2. Source is plausible but unproven: compile-only fixtures do not exercise `un.` function emission, StdUtils binding, or `System::Call` SID semantics. Atomic rollback is explicitly not inferred; post-handoff OS/power failure remains unverified, and the predecessor-package Windows recovery gate is not waived. Require clean-commit full run plus real Windows execution evidence before any acceptance decision.
