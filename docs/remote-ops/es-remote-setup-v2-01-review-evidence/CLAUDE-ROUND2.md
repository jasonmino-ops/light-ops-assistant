The Write tool isn't available in this session, so I'll present the review directly here rather than via a plan file — this is a read-only review task with no implementation to approve.

# Claude Review — ES-REMOTE-SETUP-V2-01 (Windows Remote Setup v2.0 candidate.2, Round 2)

Reviewer mode: fresh context, read-only (Read/Grep/Glob + `shasum`/`unzip -l` only). No files modified, no installers executed, no host/remote mutation, no commit/push/deploy. Round-1 PASS is **not** inherited; this review is based solely on the actual candidate.2 bytes present in this working directory.

## 0. Checksum / Artifact Verification (performed this session)

- `docs/remote-ops/es-remote-setup-v2-01-review-evidence/PRODUCT-SHA256.txt` — all 19 listed source/test files: **OK**, byte-for-byte match via `shasum -a 256`.
- `artifacts/SHA256SUMS.txt` — both `E-Shop-Remote-Setup-v2.0.0-candidate.2.zip` and `ES-REMOTE-SETUP-V2-01-source-and-review.zip`: **OK**.
- `artifact-extracted/MANIFEST.sha256` (13 entries, from inside the candidate ZIP) — all **OK** against the extracted files.
- `unzip -l` on both artifact ZIPs: candidate.2 ZIP contains the expected 14 product files; source-and-review ZIP contains the expected 50 files (full source + full evidence pack).
- `artifact-extracted/FIELD-CHECKLIST.zh-CN.md` is byte-identical (`diff` empty) to `docs/remote-ops/ES-REMOTE-SETUP-V2-01-FIELD.md`.
- `CHECKSUMS.md` (ES-ENG-001-required filename) is present and content-matches `PRODUCT-SHA256.txt` — resolves Round-1 Boundary Violation #1.
- `CLAUDE-ROUND1-SOURCE-SHA256.txt` hashes differ from current `PRODUCT-SHA256.txt` for every shared filename — confirms this is genuinely new candidate.2 source, not a relabeled round-1 artifact.

## 1. PASS / FAIL

**PASS** — candidate.2 is internally ready for isolated FIELD testing on a Founder-approved disposable/isolated target (not formal release, not Acceptance, not FIELD VERIFIED, not CLOSED).

All Round-1 Non-Blocking Issues and Boundary Violations have genuine, verifiable code-level fixes, traced below to exact lines and cross-checked against the test suites that exercise them. No new blocking defect was introduced in candidate.2.

## 2. Blocking Issues

None found that block *isolated* FIELD.

## 3. Non-Blocking Issues

1. **Scheduled-task cleanup failure still masks the original arm error.** `RemoteOps.Transaction.ps1:54-62` — if arming fails and the subsequent `Unregister-ScheduledTask` in the catch block also fails, the thrown message becomes `'ARM_CLEANUP_FAILED: ...'` (line 59), discarding the original `$failure`. Diagnostic-quality only; the `tx-*` directory is still preserved and now surfaced by `Get-LocalReport`'s orphan detection (`RemoteOps.Windows.ps1:303-310`), so no state is lost. Minimum fix: include `$failure` in the `ARM_CLEANUP_FAILED` message.
2. **`HANDOFF-HASH-VERIFICATION.json` still references `E-Shop-Remote-Setup-v2.0.0-candidate.1.zip`**, not candidate.2. This is stale Round-1 provenance evidence for the *original* 82-file handoff import, carried forward unchanged; it does not misrepresent candidate.2's own build (independently covered by `artifacts/SHA256SUMS.txt`, verified directly in §0). Cosmetic only.
3. **Administrators-group key routing correctness is still unverified against real `sshd.exe`** (carried from Round 1, `RemoteOps.Windows.ps1:174-178` `Get-KeyPath`), now exercised more thoroughly by the new per-account/per-source Match-context probe loop at `E-Shop-Remote-Setup.ps1:127-133` — but that loop still only runs `sshd -G -T` dry-run, never live auth. Unchanged risk level from Round 1; correctly flagged as a first-FIELD watch item.

## 4. Boundary Violations

None found. Scope is confined to `tools/windows/remote-ops/*`, `tests/remote-ops/*`, `docs/remote-ops/*` exactly as declared in `SCOPE-FINAL.txt` (38/38 `ALLOWED`, final `PASS`) — this resolves Round-1 Missing Evidence #3 (the final full-list Scope Guard check was pending; it now exists and passes). No app/business/database/CI/dependency/frozen-asset files touched. No commit exists to audit (directory is not a git repo; `GIT-STATUS.txt` shows only the 38 new untracked files).

## 5. Missing Evidence

All items that were "Missing Evidence" in Round 1 are now resolved (built ZIPs present and hash-verified, `CHECKSUMS.md` present, Scope Guard full-list `PASS`). Remaining gaps are all explicitly marked `PENDING`/`NOT_TESTED` and correctly scoped as FIELD work, not overstated: real Tailscale install/login, real SYSTEM scheduled-task execution/readback, full rollback at a real deadline, reboot/service-restart continuity, independent-device traffic denial, end-to-end `verify-remote.py --confirm` against a live host, and the mid-run new-session race (`E-Shop-Remote-Setup.ps1:158` → `Restart-Service sshd -Force` at line 167).

## 6. Architecture Risks

Carried forward from Round 1 (unchanged, not regressions):
1. **Single hardcoded admin-device topology** (`100.90.209.71` / `tail87a6cf.ts.net` across `RemoteOps.Core.ps1`, `RemoteOps.Windows.ps1`, `verify-remote.py`).
2. **Host-service isolation explicitly excludes Taildrop/peerAPI/TSMP** — honestly documented, not fixable from PowerShell alone.
3. **Administrators-group key routing unverified by real `sshd.exe`** (see Non-Blocking #3).
4. **Point-in-time `ACTIVE_SSH_SESSION` check still has a residual TOCTOU window** between the second check (`E-Shop-Remote-Setup.ps1:158`) and `Restart-Service sshd -Force` (line 167). Round 2 **narrowed** this window by adding a second check immediately before `$sshChanged=$true` — a genuine improvement, not a full fix — and the FIELD checklist's "激活期间新会话竞态" row explicitly carries the residual window to isolated FIELD rather than claiming it closed.

No new architecture risk was introduced by the candidate.2 changes.

## 7. Verification of Round-2 Self-Review Claims (traced to code + tests)

| Claim | Code | Test |
|---|---|---|
| Extra ports/listeners rejected | `RemoteOps.Core.ps1:164-167` | `remote-ops-v2.Tests.ps1:77-78` |
| Actual TS diagnostic laddr | `RemoteOps.Windows.ps1:266-273` | traced manually (Diagnose path) |
| Snapshot/task checksum binding at confirm | `RemoteOps.Transaction.ps1:85-90` | `recovery-v2.Tests.ps1:82` |
| Parent write-permission checks | `RemoteOps.Windows.ps1:155-168`, called at `E-Shop-Remote-Setup.ps1:106,121` | `native-safe-temp.py:33` (real NTFS) |
| Atomic marker writes | `RemoteOps.Recovery.ps1:21-27`, `RemoteOps.Windows.ps1:144-154` | `recovery-v2.Tests.ps1:90-102` |
| Unchanged-activation cancel instead of destructive recovery | `RemoteOps.Transaction.ps1:65-72`, invoked at `E-Shop-Remote-Setup.ps1:206` only when `$sshChanged -eq $false` | `recovery-v2.Tests.ps1:85-88` |
| Orphan transaction visibility | `RemoteOps.Windows.ps1:303-310` | no dedicated unit test (needs real `tx-*` dirs) |
| Standard Match admin fallback | `E-Shop-Remote-Setup.ps1:111` (`Match Group administrators`, replacing Round-1's flat path) | `remote-ops-v2.Tests.ps1:63,66-68` |
| Repeated pre-activation session check | `E-Shop-Remote-Setup.ps1:44` and `:158` | not unit-tested (needs live `Get-NetTCPConnection`); residual race correctly left as a named FIELD scenario |

No claim was found to be overstated relative to the actual diff.

## 8. Acceptance Recommendation

Not Accepted/FROZEN. Recommended path:
1. Treat the two Non-Blocking items (§3.1–3.2) as optional polish — neither affects runtime safety or correctness.
2. Proceed to the single isolated-target FIELD run already defined in `ES-REMOTE-SETUP-V2-01-FIELD.md`, watching specifically for the Match-context key-routing risk (§6.3) on the first Install, and treating the mid-run session-arrival race (§6.4) as its own named scenario.
3. Only after FIELD rows move from `PENDING` to recorded pass/fail with real evidence should an Acceptance Record be drafted — this review alone is not Acceptance, FIELD VERIFIED, or CLOSED.
4. No further Claude review round is required before FIELD unless the candidate bytes change again.

## 9. Reviewer Declaration

- Received/read: `AGENTS.md`, Workflow V2 (+ inlined V1 content), `ES-ENG-001`, design doc, FIELD doc, full evidence pack (all 24 files under `review-evidence/`), `CLAUDE-ROUND1.md`, all product source (12 files), all 6 test files, both artifact ZIP listings, `artifact-extracted/` contents.
- No implementation conversation context — review used only files present in this working directory plus this session's own `shasum`/`unzip -l` output.
- No file changes — zero writes/edits to the reviewed tree; only Read/Grep/Glob and the two permitted read-only Bash verbs were used.
- Checks not executed by me = `UNKNOWN`: I did not run PowerShell or Python, did not execute `build-candidate.py`, `verify-remote.py`, or any test suite, and did not interact with real Tailscale, OpenSSH, AnyDesk, or Task Scheduler. All assertion-count claims (516/552/532/568/7/7) in the evidence pack are taken as reported — cross-checked for internal consistency and correspondence with the test source (§7), not independently re-executed.
- Checksums I *did* independently recompute and verify this session (not `UNKNOWN`): `PRODUCT-SHA256.txt` (19/19), `artifacts/SHA256SUMS.txt` (2/2), `artifact-extracted/MANIFEST.sha256` (13/13), and a byte-level `diff` of the FIELD checklist copy — all directly observed `PASS` in this session's tool calls.
