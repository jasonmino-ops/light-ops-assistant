# ES-RELEASE-MANAGEMENT-01 P2 RC.2 Installer Fix — Candidate Evidence

## Governance

Governed by:

- ES-CONST-001 Store Operating System Constitution
- ES-STRAT-001 Store Operating System Strategy Baseline
- ES-ENG-001 Engineering Workflow Baseline
- ES-GOV-001 Level 0 Governance Baseline
- ES-RELEASE-MANAGEMENT-01 R2 frozen blueprint
- Successor review: `es-release-management-01-p2-rc2-installer-fix-successor-change-review.md`

## Candidate Identity

| Item | Value |
| --- | --- |
| Task | `ES-RELEASE-MANAGEMENT-01-P2-RC2-INSTALLER-FIX` |
| Branch | `codex/es-release-management-01-p2-rc2-installer-fix` |
| Risk | `L3` — FINAL FROZEN NSIS installer boundary |
| Successor review | `PASS` / `AUTHORIZED INSTALLER SECTION-RETURN CORRECTIVE SUCCESSOR CHANGE` |
| Starting `origin/main` | `27aedc3d0` |
| Production (Vercel `release`) | `1ae27fb02c18065fb376854ebafac8d75497de78` — unchanged by this task |
| Return→Goto commit | `f90f89884` |
| Scheme A + docs commits | `893576bf7`, `d04dca6fe`; PR #158 merged as `868ccafe3` |
| Production change | `NO` |
| Production migration (G3) | `NOT PERFORMED` |
| Store update | `NOT PERFORMED` |
| `FIELD VERIFIED` | `NOT CLAIMED` (VM evidence only; see §11 of `AGENTS.md`) |

## Implemented Scope

| File | Change |
| --- | --- |
| `desktop/build/installer.nsh` | `Return` → `Goto eshopNetworkAddonExitDone_*` in `eshopRequestManagedAddonExit` (both 603 paths) with end label; compile-time `ESHOP_NETWORK_ADDON_PAYLOAD_PRESENT` via `!if /FileExists` on `${BUILD_RESOURCES_DIR}/network-print-addon/<Add-on exe>`; `customCheckAppRunning` and `customInstall` gated on it; required-component check (`app.asar`, Windows Provider `dist/index.js`) → `SetErrorLevel 36`; Desktop-only branch performs no Add-on, registry-marker, process or delete operation; single HKCU `Run` autostart write hoisted after the branch |
| `desktop/tests/windows-installer-upgrade-lifecycle.test.ts` | 3 new regression tests (Section-`Return` ban + `Goto`/label + macro chain; Desktop-only gate contents and ordering; smoke step wiring) |
| `desktop/scripts/windows-installer-smoke.ps1` | New real silent-install smoke on the CI runner: install `/S`, verify exe / `app.asar` / uninstaller / HKCU `DisplayVersion` / provider / autostart; package-type-aware Add-on checks; quiet uninstall `/currentuser /S`; `RESULT=PASS` |
| `.github/workflows/desktop-windows-build.yml`, `desktop-release-pilot.yml` | "Silent install smoke (built installer must really install)" after the NSIS build, before release-foundation manifests |
| `desktop/package.json`, `package-lock.json`, `compat-matrix.json`, `tests/release-foundation.test.ts` | `0.4.0-rc.2` |

## Root-cause proof (rc.1)

- electron-builder 25.1.8 `templates/nsis/installSection.nsh` expands `customCheckAppRunning` (lines 33/36) and `customInstall` (~82) inside the single install `Section`; an NSIS `Return` there ends the Section.
- Published `0.4.0-rc.1` asset (`E-Shop-Desktop-Setup-0.4.0-rc.1.exe`, SHA-256 `2797264d…`): VM silent install exits 0 in < 2 s with no file installed (P2 09 §6.9).
- Local rebuild with only the `Goto` fix: files install; `customInstall` then exits `21` (optional payload absent) — the second defect scheme A corrects.
- Published rc.1 payload (`$PLUGINSDIR/app-64.7z`) contains no `resources/network-print-addon`, confirming the CI rc line is a Desktop-only package.

## Optional vs required component evidence

| Component | Classification | Source |
| --- | --- | --- |
| `resources/app.asar` | Required | electron-builder `files`; CI asset verification |
| `resources/eshop-windows-provider/dist/index.js` | Required | `electron-builder.yml` `extraResources`; CI "verify provider resource" |
| `resources/network-print-addon/*.exe` | Optional, TEST ONLY | `scripts/single-installer-contract.mjs` (`testOnly: true`, `releaseReady: false`); 02 §"预留"; 08 §⑤; `runtimeHealth.componentVersions.addon` / `readPackagedAddonVersion` return `null` when absent |

## Validation Evidence (local, 2026-12-06)

| Check | Result |
| --- | --- |
| `vitest` `windows-installer-upgrade-lifecycle` + `release-foundation` + `desktop-updater` (3 files) | 49 passed, 1 skipped (on the committed tree; the 2 source-policy tests fail by design on a dirty worktree) |
| `npm test` (full) | `f90f89884`: 58 files / 1008 passed, 1 skipped; `893576bf7`: 58 files / 1009 passed, 1 skipped |
| `npm run typecheck` | PASS |
| `release-foundation.mjs policy` / `compat` | PASS / PASS (`0.4.0-rc.2` entry) |
| Scope Guard `check-change-scope.js` (no `--task-id`) | PASS |
| Local Desktop-only build (`npm run dist:win`, no `build/network-print-addon`) | compiled; `resources/` = `app.asar`, `eshop-windows-provider`; installer SHA-256 `8822dacda6e132fb0459973f2c12654dfc08d83046029ebe85adb39c44571803` (82,356,191 B) |
| Local unified build (Add-on `0ffe545b…` staged locally, never committed) | compiled with payload define; `resources/network-print-addon/` present; installer SHA-256 `f0ef35c501e143cc63dd7b1b7e56fc209e2624da358a643dc79c901c2cb0144d` (196,696,739 B) |

## Windows 11 VM Evidence (Parallels, ARM64 build 26300, interactive user `jason`, silent `/S`)

| # | Scenario | Result |
| --- | --- | --- |
| A | First install, Desktop-only rc.2 on a clean machine | exit `0` (9 s); exe `0.4.0.0`, `app.asar`, provider present; HKCU uninstall `E-Shop Desktop 0.4.0-rc.2`; autostart written; no Add-on marker; no `resources/network-print-addon` |
| A-launch | Start installed app with `ESHOP_DESKTOP_BASE_URL` → mock cloud | 4 processes alive after 35 s; log `app.start` / `app.ready` `0.4.0-rc.2` / `config.loaded` (existing `config.json`) / `activation-window.created` |
| B | Quiet uninstall rc.2 → install `0.2.0-pilot.1` → seed probe file → overwrite-upgrade with Desktop-only rc.2 | upgrade exit `0` (5 s); registration `0.4.0-rc.2`; `config.json` SHA-256 `1e430d5c…` identical before/after; probe file preserved; autostart written; no marker |
| C1 | Unified build (bundled Add-on) over rc.2 | payload-present path executed unchanged: Add-on's own `/S` installer ran (227 s) and returned non-zero → Desktop installer failed closed with exit `20` as designed; Add-on files + its uninstall entry present; no marker written. The Add-on installer result is a TEST ONLY Add-on behaviour on this VM, outside P2 scope (08 §⑤); it does not involve the Desktop-only path |
| C2 | Desktop-only rc.2 over the machine with the independent Add-on present (marker absent) | exit `0`; Add-on exe timestamp, uninstall entry unchanged; marker still absent; autostart written |
| C3 | Same with a managed marker present (`Managed=true`, `Version=0.1.0-commercial-rc.10`) | exit `0` (6 s); marker, Add-on exe, uninstall entry unchanged; app launches (`app.ready 0.4.0-rc.2`) |
| D | Quiet uninstall of Desktop (marker absent) | exit `0`; Desktop exe/registration/autostart removed; independent Add-on preserved; `config.json` and probe preserved (`deleteAppDataOnUninstall: false`) |

Not exercised on the VM: a non-updated uninstall with `Managed=true` present, which by unchanged `origin/main` logic runs the managed Add-on's own uninstaller (see successor review, Authorized Design item 5).

Update discovery / download from an installed Desktop requires an activated runtime (the startup check is scheduled from the tray stage of the authorized runtime, `desktopUpdaterRuntime.ts`), so it is exercised with the existing updater harness against the published RC.2 pre-release in the release section below.

## Boundary Audit

- Diff limited to the authorized files; `desktop/build/network-print-addon/` excluded from git (local only).
- Payload-present `customInstall` body identical to `origin/main` apart from the hoisted autostart write; `customUnInit` / `customUnInstall` untouched.
- No change under `docs/change-gates/**`; stale `ES-PRINT-NEW-STORE-NETWORK-ONBOARDING-01` closure recorded as a governance follow-up.
- No runtime, provider, updater, Add-on or cloud code changed; no Production, migration, store or P3 action.

## Independent Review Gate

Fresh-context, read-only reviewer (2026-12-06) on `893576bf7` vs `origin/main`: **PASS WITH NOTES**, no blocking findings. Should-fix items and their disposition:

| # | Finding | Disposition |
| --- | --- | --- |
| 1 | `windows-installer-smoke.ps1` quiet uninstall without `_?=` returns immediately (uninstaller copies itself to `%TEMP%`), making `-Wait`/exit code meaningless and the post-checks racy (false negatives only) | Fixed: uninstall runs in place with `_?=<installDir>`, exit code verified, leftover directory removed after checks; test re-pinned |
| 2 | Non-updated uninstall of a Desktop-only build on a machine with `Managed=true` still removes the managed Add-on (pre-existing ownership semantics) | Recorded in the successor review for Founder acknowledgement; no code change |
| 3 | Doc inaccuracies (electron-builder templates do not use `!if /FileExists`; test count; review-status wording) | Corrected |
| 4 (nit) | Add-on exe basename pinned in three places | Recorded; mitigated by the smoke's payload-without-marker check |
| 5 (nit) | Exit 36 fires after files/registration are written, like pre-existing codes | Recorded |

Reviewer confirmations: every `Return` outside `Function…FunctionEnd` is gone (`origin/main` had two); `Goto` labels unique per expansion via `${__LINE__}`; `BUILD_RESOURCES_DIR` is defined for both compile passes; uninstaller pass compiles unchanged; Desktop-only branches contain only `DetailPrint`; payload-present body differs only by `Return→Goto`, the `!ifdef` wrap and the hoisted autostart line, with autostart still written only after the marker on bundled packages; the three new tests fail on `origin/main`'s installer; smoke step blocks manifests, artifacts and the pre-release in both workflows; version pins consistent.

## Release Evidence (RC.2)

- CI silent-install smoke `RESULT=PASS` on the reviewed-environment run 47638252976 (Founder-approved), the main push run 47646853931 and the `desktop-release-pilot` run 47646913153 build job.
- `desktop-release-pilot` run 47646913153 (version `0.4.0-rc.2`, provider `7785be145`; `pilot-release` approved by the Founder) published pre-release `desktop-v0.4.0-rc.2` (target `868ccafe3`, 2026-12-06T15:32:40Z). Local `shasum -c SHA256SUMS.txt` all OK; `release-foundation.mjs verify` PASS. Installer SHA-256 `095987e0c686ad47d111a75e13b9dd889347e58aa46732d676f4bc55941d5f19` (82,285,675 B).
- VM with the published asset: silent install exit 0 (10 s), registration `0.4.0-rc.2`, autostart, independent Add-on untouched, config preserved; app launch `app.ready 0.4.0-rc.2` with the Activation window visible; updater harness pilot.1 → rc.2 `DOWNLOADED`, downloaded SHA-256 equals the release asset. Raw record: `docs/releases/ES-RELEASE-MANAGEMENT-01/p2-rc2-vm-install-verification-2026-12-06.md`.
- `0.4.0-rc.1` remains marked UNUSABLE; no Production migration, cloud release pointer update, store rollout or P3 action was performed.

## Candidate Stop State

This record is a local Candidate. It is not an Acceptance, merge, Production deployment, migration, `FIELD VERIFIED` or `CLOSED` claim.
