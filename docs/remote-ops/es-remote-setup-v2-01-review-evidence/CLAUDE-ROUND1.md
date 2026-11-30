The Write tool isn't available in this session, so I'll present the review directly here rather than via a plan file — this is a read-only review task with no implementation to approve.

# Claude Review — ES-REMOTE-SETUP-V2-01 (Windows Remote Setup v2.0 candidate)

Reviewer mode: fresh context, read-only (Read/Grep/Glob only). No files modified, no installers executed, no host/remote mutation, no commit/push/deploy.

## 1. PASS / FAIL

**PASS** — candidate is internally ready for isolated FIELD testing on a Founder-approved disposable/isolated target (not formal release, not Acceptance, not FIELD VERIFIED, not CLOSED).

No implementation defect was found that would make isolated FIELD testing unsafe or the logic incorrect on its face. The remaining gaps are either (a) things the candidate's own evidence already and correctly labels `PENDING`/`NOT_TESTED` (real installation, SYSTEM scheduled-task execution, reboot, independent-device traffic, Tailscale login), or (b) minor governance/documentation nits that don't affect runtime safety.

## 2. Blocking Issues

None found that block *isolated* FIELD.

## 3. Non-Blocking Issues

1. **Orphaned `tx-*` directories on arm failure.** `RemoteOps.Transaction.ps1:2-64` (`New-SshTransaction`) creates the protected `tx-*` directory and snapshot before registering the SYSTEM readiness/rollback tasks. If registration or readback fails (lines 38, 44, 51), the catch block (54-62) unregisters the scheduled tasks but never removes the `tx-*` directory, and `pending.json` is only written on full success (line 52) — so the orphan is invisible to the resume logic in `E-Shop-Remote-Setup.ps1:46-61` and to `Diagnose` (`Get-LocalReport` never enumerates `tx-*`). Repeated failed Install/Repair attempts accumulate orphaned protected folders under `%ProgramData%\EShop-RemoteOps` indefinitely. Not a security issue (still Admin/SYSTEM-only ACL'd), but unbounded local state growth with no visibility. Minimum fix: delete the `tx-*` directory in the same catch block, or have `Get-LocalReport` surface orphaned `tx-*` folders lacking a terminal state file.

2. **Fallback config hardcodes `administrators_authorized_keys` with no `Match Group` gate.** `E-Shop-Remote-Setup.ps1:106` — only reachable when `sshd` exists but the resolved config file is missing and the service isn't pointed at the dedicated path. Functionally safe today because the script already requires the running identity's token to hold the Administrator role (`E-Shop-Remote-Setup.ps1:20`), but it's an untested degenerate edge case worth a one-line comment recording that invariant.

3. **Evidence pack filename deviates from governance naming** — see Boundary Violations.

## 4. Boundary Violations

1. **ES-ENG-001 Evidence Pack naming**: `ES-ENG-001 Engineering Workflow Baseline V1.0 FINAL.md` (§Evidence Pack) requires a file literally named `CHECKSUMS.md`. The pack ships `PRODUCT-SHA256.txt` instead — content-equivalent (verified 64-hex-char SHA-256 per file), but the filename doesn't match the FINAL FROZEN baseline's required list. Rename or add `CHECKSUMS.md` before formal Acceptance.
2. No other boundary violation found. Scope is confined to `tools/windows/remote-ops/*`, `tests/remote-ops/*`, `docs/remote-ops/*` exactly as declared in `SCOPE-INITIAL.txt` (18/18 `ALLOWED`, final `PASS`); no app/business/database/CI/dependency/frozen-asset files touched; no commit exists to audit (this directory isn't a git repo, consistent with "uncommitted exact source").

## 5. Missing Evidence

1. **No built ZIP artifact present** anywhere in the reviewed tree (`Glob **/*.zip` → none), so I could not independently reproduce/hash-check the candidate or source-and-review ZIPs that `build-candidate.py` produces, despite its internal self-verification.
2. **`CHECKSUMS.md` absent** (see Boundary Violations #1).
3. **Scope Guard final full-list check not yet run** — `SCOPE-BOUNDARY-AUDIT.md` itself states this is required after review fixes; only the initial pass exists.
4. All real-target FIELD evidence already marked `PENDING` in `ES-REMOTE-SETUP-V2-01-FIELD.md` (actual Tailscale install/login, SYSTEM task execution/readback, full rollback on deadline, reboot/service-restart continuity, independent-device traffic denial, end-to-end `verify-remote.py` confirmation) — correctly scoped as FIELD work, not overstated as done.

## 6. Architecture Risks

1. **Single hardcoded admin-device topology.** `100.90.209.71` / `tail87a6cf.ts.net` are hardcoded across `RemoteOps.Core.ps1:29,50,63,69,74,81`, `RemoteOps.Windows.ps1:175,303-305`, `verify-remote.py:59`. Consistent with the stated single-admin-device design; any Tailscale re-registration on the manager Mac requires a new build, not a config change.
2. **Host-service isolation explicitly excludes Taildrop/peerAPI/TSMP** — honestly documented in `KNOWN-RISKS.md` and the live report field `TailnetIsolation` (`E-Shop-Remote-Setup.ps1:17`). Real gap relative to "full isolation," not a bug, and not fixable from PowerShell alone.
3. **Administrators-group key routing correctness is unverified by any test.** `Get-KeyPath` (`RemoteOps.Windows.ps1:174-178`) relies on real `sshd.exe -G -T -C` Match-Group evaluation to route admin accounts to `administrators_authorized_keys` rather than per-user `authorized_keys`. No test invokes real `sshd.exe`. If this assumption is ever wrong (atypical sshd_config without the expected `Match Group administrators` stanza), the script could write a working-looking key to a path sshd never reads — a **silent auth failure**, but one that fails closed (remote confirmation won't succeed, SYSTEM rollback fires). Watch for this specifically on the first isolated FIELD Install.
4. **Point-in-time `ACTIVE_SSH_SESSION` check has a TOCTOU window.** `E-Shop-Remote-Setup.ps1:44` checks once early; a session established before `Restart-Service sshd -Force` (line 147) would still be cut. Inherent to a single point-in-time check — recommend adding this exact race as a named FIELD scenario (current checklist only covers safe-stop at start, not mid-run arrival).

## 7. Acceptance Recommendation

Not Accepted/FROZEN yet. Recommended path:
1. Close the two Non-Blocking items or explicitly carry them into `KNOWN-RISKS.md`.
2. Add/rename evidence to satisfy ES-ENG-001's `CHECKSUMS.md` requirement.
3. Re-run Scope Guard full-list check after any fixes.
4. Proceed to the single isolated-target FIELD run already defined in the FIELD doc, watching specifically for Architecture Risk #3.
5. Only after FIELD rows move from `PENDING` to recorded pass/fail with real evidence should an Acceptance Record be drafted — this review alone is not Acceptance, FIELD VERIFIED, or CLOSED.

## 8. Reviewer Declaration

- Received/read: AGENTS.md, Workflow V2 (+ inlined V1 content), ES-ENG-001, design doc, FIELD doc, full evidence pack, all product source (12 files), all 3 test suites.
- No implementation conversation context — review used only files present in this working directory.
- No file changes — zero writes; only Read/Grep/Glob were used.
- Checks not executed by me = `UNKNOWN`: I did not run PowerShell/Python, did not execute `build-candidate.py`, did not recompute SHA-256 digests (only confirmed hash-string *shape*, 64 hex chars, via regex), and did not reproduce the candidate ZIP. The 514/538/530 → 554-unique assertion arithmetic is internally consistent across `PS51-READONLY.json`, `RECOVERY-RAW.txt`, and `LOGIN-RAW.txt`, but I did not independently re-run the suites.
