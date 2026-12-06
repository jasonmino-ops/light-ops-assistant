# ES-RELEASE-MANAGEMENT-01 P2 RC.2 Installer Fix — Minimal Successor-Change Review

## Governance

Governed by:

- ES-CONST-001 Store Operating System Constitution
- ES-STRAT-001 Store Operating System Strategy Baseline
- ES-ENG-001 Engineering Workflow Baseline
- ES-GOV-001 Level 0 Governance Baseline
- ES-RELEASE-MANAGEMENT-01 R2 frozen blueprint (`docs/releases/ES-RELEASE-MANAGEMENT-01/`)
- E-Shop Engineering Skill V2.1.0 (router / execution model; below every authority above)

## Record Identity

| Item | Value |
| --- | --- |
| Task | `ES-RELEASE-MANAGEMENT-01-P2-RC2-INSTALLER-FIX` |
| Branch | `codex/es-release-management-01-p2-rc2-installer-fix` |
| Risk | `L3` — `FINAL FROZEN` NSIS installer boundary (`desktop/build/installer.nsh`) |
| Founder authorization #5 | 2026-12-06 — minimal correction of the RC.1 installer defect and RC.2 test release; regression test; real silent-install smoke; RC.1 marked unusable; VM verification; stop before G3 Production migration |
| Founder authorization #6 | 2026-12-06 — scheme A approved: Desktop-only install when the Add-on payload is absent, under the boundaries recorded below |
| Starting `origin/main` | `27aedc3d0` (PR #157 merged: RC.1 VM install evidence) |
| Production (Vercel `release`) | `1ae27fb02c18065fb376854ebafac8d75497de78`; Release Lineage Gate `PASS CONTENT_SUBSET_PROVENANCE` (recorded in P2 09 §6.3) |
| Predecessor installer content on `origin/main` | `desktop/build/installer.nsh` SHA-256 `297e3300727abc0ba564e2fd9632470859c5b070a2f33ab648eb56c09c25e46e` |
| Historical reuse classification | `A — REUSE EXISTING PATTERN` |
| Review decision | `PASS WITH NOTES` — fresh-context independent review (read-only reviewer, 2026-12-06) recorded in the candidate evidence; author's own review is not the gate |
| Authorized successor classification | `AUTHORIZED INSTALLER SECTION-RETURN CORRECTIVE SUCCESSOR CHANGE` |

This review authorizes only the smallest E-Shop Desktop NSIS corrective described below. It does not authorize Production migration, store updates, P3, Add-on distribution, exception-record closure, or any change to Desktop runtime behaviour.

## Frozen Boundary and Necessity

`desktop/build/installer.nsh` sits inside the frozen Windows CI / NSIS build chain (`docs/desktop/milestone-a-freeze-record.md`, `docs/desktop/es-desktop-ux-01-p1a-final-freeze-record.md`). The freeze reopens for a formal successor review only on a Windows-machine-proven installer blocker.

That blocker exists. `0.4.0-rc.1` (G1 ADMITTED, pre-release published) exits immediately on a clean Windows 11 VM without installing any file (`docs/releases/ES-RELEASE-MANAGEMENT-01/p2-rc1-vm-install-verification-2026-12-06.md`). Root cause, proven by reading electron-builder 25.1.8 `templates/nsis/installSection.nsh` and by a local rebuild: the macro `eshopRequestManagedAddonExit` executes `Return` when `nsProcess::_FindProcess` reports `603` (Add-on not running). That macro is expanded through `customCheckAppRunning` and `customInstall` directly inside the NSIS install `Section`, where `Return` ends the Section before `installApplicationFiles` runs. In the Add-on's own `un.onInit` context the same `Return` was harmless, which is why the defect was not seen when the pattern was first accepted.

A second, independent defect was exposed once the Section no longer returned early: the CI-built P2 rc line does not stage `desktop/build/network-print-addon`, so `customInstall` stopped with `SetErrorLevel 21` ("bundled Add-on payload missing"). The frozen architecture classifies the Network Print Add-on as an optional, TEST ONLY component (`desktop/scripts/single-installer-contract.mjs`: `testOnly: true`, `releaseReady: false`; ES-RELEASE-MANAGEMENT-01 02 "预留": 可选 Add-on 独立 exe 分发，不拆 Desktop 主包; 08 §⑤: pilot workflow does not stage the Add-on and P2 does not repair Add-on packaging). Treating the absent optional payload as a fatal error therefore contradicts the frozen contract. Both defects must be corrected for an installer that really installs; neither correction touches Desktop runtime code.

## Historical Reuse Basis

- `ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01` — successor-change-review / candidate-evidence pattern for a frozen NSIS corrective; exact-process checks and fail-closed `SetErrorLevel` + `Quit` exits.
- `M4-ADDON-UPGRADE-LIFECYCLE-26` (ACTIVE additional authorization under `ES-PRINT-NEW-STORE-NETWORK-ONBOARDING-01`) — origin of `eshopRequestManagedAddonExit`; its safeExit / stopAndWait lifecycle, error levels 27/29/31 and verify steps are preserved unchanged on the payload-present path.
- `ES-DESKTOP-AUTOSTART-01` — exactly one HKCU `Run` write in `customInstall`; preserved as a single write for both package types.
- NSIS `!if /FileExists` compile-time gating is standard NSIS 3 syntax (NSIS 3.0.4.1 is the binary bundled by electron-builder 25.1.8); `BUILD_RESOURCES_DIR` is passed by electron-builder as `-DBUILD_RESOURCES_DIR=<abs path>` for both the uninstaller and installer compile passes, and the custom `include` script is read in the shared header where the define is in scope.

## Relationship with the existing ACTIVE path exception

`docs/change-gates/exceptions/ES-PRINT-NEW-STORE-NETWORK-ONBOARDING-01.json` is `ACTIVE` and its additional authorization `M4-SHORTCUT-LIFECYCLE-CORRECTIVE-26` pins `desktop/build/installer.nsh` at SHA-256 `297e3300…`, which is exactly the `origin/main` content this task starts from. That corrective has merged (`closeAfter: FEATURE_MERGE`), so under `AGENTS.md` §8 the record should be moved to `CLOSED`; `docs/change-gates/**` is a Scope Guard forbidden path and the closure needs its own Founder-approved governance PR (precedent PR #147 / #152). This task:

- does **not** rely on, extend or invoke that exception (`check-change-scope.js` is run without `--task-id`; `desktop/**`, `.github/workflows/*` and `docs/**` are ALLOWED paths → `PASS`);
- does **not** modify `docs/change-gates/**`;
- records the stale-exception closure as a governance follow-up, not as part of this change.

The legal successor authorization for the frozen boundary is this review plus Founder authorizations #5 and #6, in the same form as `ES-DESKTOP-INSTALLER-UPGRADE-LIFECYCLE-FIX-01`.

## Alternatives Reviewed

| Option | Consequence | Decision |
| --- | --- | --- |
| Replace `Return` with `Goto` only | Files install, but `customInstall` exits `21` on every CI-built package because the optional payload is absent (VM-proven) | Insufficient alone |
| Stage the 114 MB Add-on installer into the CI rc build | New distribution mechanism, repairs Add-on packaging inside P2, contradicts 08 §⑤ and Founder #6 | Rejected |
| Remove the Add-on logic from `installer.nsh` | Installer refactor; destroys the unified single-installer path the contract reserves | Rejected (Founder #5: no refactor) |
| Mark the Add-on marker on Desktop-only installs | Would falsely claim an Add-on is installed | Prohibited (Founder #6) |
| Treat every missing payload as acceptable | Would let a package without `app.asar` / Windows Provider install | Prohibited (Founder #6: required vs optional must be distinguished) |
| **Scheme A**: `Goto` fix + compile-time payload detection; Desktop-only branch when absent; required components verified at install time; payload-present path unchanged | Smallest change satisfying the frozen contract and all Founder boundaries | **Selected** |

## Authorized Design

1. `eshopRequestManagedAddonExit`: both `$R0 == 603` paths `Goto eshopNetworkAddonExitDone_${ESHOP_MANAGED_ADDON_EXIT_ID}`; the label is placed after the last `SetErrorLevel 31 / Quit`, before `!undef`. No other instruction of the macro changes.
2. Compile-time detection: `!if /FileExists "${BUILD_RESOURCES_DIR}/network-print-addon/<Add-on exe>"` → `!define ESHOP_NETWORK_ADDON_PAYLOAD_PRESENT`. electron-builder's `extraResources` copies the same directory into `resources/network-print-addon`, so compile-time presence equals install-time presence.
3. `customCheckAppRunning` (install phase): payload present → unchanged `eshopCheckNetworkAddonInstallState`; absent → one `DetailPrint`, no process check, no registry access.
4. `customInstall`: first verify the required components `$INSTDIR\resources\app.asar` and `$INSTDIR\resources\eshop-windows-provider\dist\index.js`; missing → `SetErrorLevel 36`, `Quit`. Then, payload present → the original managed-Add-on body unchanged (ExecWait `/S`, verify, marker `Managed=true` / `Version`, error level 21 when the staged payload is unexpectedly missing); absent → one `DetailPrint`, no read/write of `ESHOP_NETWORK_ADDON_MARKER_KEY`, no `Delete`/`RMDir`/`DeleteRegKey`, no process operation. Finally the single HKCU `Run` autostart write, hoisted out of the branch.
5. `customUnInit` / `customUnInstall` are not changed. During an overwrite upgrade the prior uninstaller runs with `--updated`, so `eshopPrepareManagedAddonUninstall` and the marker `DeleteRegKey` are skipped and only `$INSTDIR` is replaced: an existing Add-on is untouched by the Desktop-only install whether or not a `Managed=true` marker exists. A Desktop-only install never writes the marker, so an independent Add-on (marker absent) also survives a later full uninstall. Pre-existing ownership semantics remain: a later **non-updated** uninstall of Desktop on a machine whose marker says `Managed=true` (set earlier by a bundled package) still runs the managed Add-on's own `/S` uninstaller and deletes the marker, inheriting the existing exit 23/25 blocks. This is unchanged `origin/main` behaviour, not a path this change adds; it is recorded here for Founder acknowledgement against boundary #6.

## Authorized Files

| File | Scope |
| --- | --- |
| `desktop/build/installer.nsh` | Items 1–4 above only |
| `desktop/tests/windows-installer-upgrade-lifecycle.test.ts` | Regression tests: no `Return` outside `Function…FunctionEnd`; `Goto` targets and label; Desktop-only branch contents; required-component check order; single autostart write; smoke step wiring |
| `desktop/scripts/windows-installer-smoke.ps1` | New: real silent install of the built installer on the CI runner, package-type-aware checks, quiet uninstall, `RESULT=PASS` |
| `.github/workflows/desktop-windows-build.yml`, `.github/workflows/desktop-release-pilot.yml` | One step "Silent install smoke" after "Build Windows installer (NSIS, unsigned)", before "Generate release foundation manifests" |
| `desktop/package.json`, `desktop/package-lock.json` | `0.4.0-rc.2` |
| `desktop/compat-matrix.json` | New `0.4.0-rc.2` entry, same values as rc.1 |
| `desktop/tests/release-foundation.test.ts` | Re-pin `RELEASED_DESKTOP_VERSION` to `0.4.0-rc.2`; next unknown version still throws |
| `docs/desktop/es-release-management-01-p2-rc2-installer-fix-*.md`, `docs/releases/ES-RELEASE-MANAGEMENT-01/*` | Governance / evidence records |

## Explicit Non-Scope

- No Desktop runtime, renderer, updater, provider or Add-on code change.
- No Add-on payload distribution; `desktop/build/network-print-addon/` is never committed (local unified test build only).
- No change to `docs/change-gates/**`; stale exception closure is a separate governance PR.
- No Production migration, store update, P3 work, or reconciliation.
- No modification of the published RC.1 assets (release marked UNUSABLE by title/notes only).

## Security / Reliability / Compatibility Review

- Fail-closed preserved: unknown process state (27), unsafe exit (29), missing managed exe (31), missing staged payload on a bundled package (21), missing required component (36) all still `Quit` with distinct error levels; the smoke script treats "exit 0 but not installed" as failure, closing the RC.1 class of defect in CI.
- Desktop-only path performs no deletion, no registry write other than the install registration electron-builder itself writes and the autostart value, and no process operation, so an existing Add-on, its print settings, shortcuts and device binding cannot be affected by it.
- Known note (independent review): the required-component exit 36 fires inside `customInstall`, i.e. after files, registration and shortcuts were written, like the pre-existing codes 20/21/24/34/35; a rejected package leaves a registered partial install that the smoke/uninstall path removes. The Add-on exe basename is pinned in three places (`installer.nsh` lines for `ESHOP_NETWORK_ADDON_INSTALLER` and the `!if /FileExists` gate, `electron-builder.yml`); a future Add-on version bump must update all three, and the smoke fails if an unpacked payload is present without a written marker.
- Payload-present path is byte-for-byte the previous logic apart from the `Goto` substitution and the hoisted autostart write, which runs at the same point in the success path (after the marker is written).
- Compile-time detection cannot drift from the packaged contents because both read `build/network-print-addon`.

## Required Candidate Evidence

1. `vitest` installer / release-foundation / updater suites green; full `npm test` green on the committed tree.
2. `release-foundation.mjs policy` and `compat` PASS; Scope Guard PASS.
3. Local Desktop-only build compiles with the `!if /FileExists` gate; local unified build (Add-on staged, not committed) compiles with the gate defined.
4. Windows 11 VM, interactive user session: (a) first install of Desktop-only rc.2 → exit 0, files, registration `0.4.0-rc.2`, autostart, no Add-on marker, no Add-on resources; app starts; (b) overwrite upgrade from an earlier Desktop over seeded `%APPDATA%\eshop-desktop` → config preserved; (c) unified build installs the Add-on, then Desktop-only rc.2 over it → Add-on exe, marker, shortcuts untouched; (d) quiet uninstall cleans Desktop registration.
5. CI: new smoke step PASS in `desktop-windows-build`; later in `desktop-release-pilot` for the RC.2 pre-release; released asset re-verified on the VM (install, version, launch, update discovery, download).

## Decision

`PASS WITH NOTES` — the change is the minimal corrective for a Windows-proven installer blocker on a frozen surface, reuses accepted installer patterns, honours the frozen optional-Add-on contract, and introduces no runtime or distribution change. Candidate evidence is recorded in `es-release-management-01-p2-rc2-installer-fix-candidate-evidence.md`.
