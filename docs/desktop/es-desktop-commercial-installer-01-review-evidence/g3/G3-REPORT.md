# ES-DESKTOP-COMMERCIAL-INSTALLER-01 · G3 lifecycle safety report

Status: **PARTIAL / BUILD ADMISSION BLOCKED**. L3 installer safety successor. This report is engineering evidence, not Acceptance, Freeze, FIELD, or Commercial READY.

## Candidate and authority

Founder G3 accepts the prior bounded P2 static-source PASS and authorizes only minimum lifecycle corrections/tests/local commits/fresh Claude review. The prior G2-R automatic UNKNOWN record remains unchanged. Existing isolated branch/worktree retained; no architecture reset. Product candidate `e6da0c2870b65f07312d3286db4c172d74eef1f0`, parent Product `03491093338d69d13dec694f51f9839e7f60ac30`. Prior untracked G2-R artifacts were checksum-verified and archived unchanged in `7907480e`; their historical embedded-source trailing whitespace was intentionally retained, not silently normalized.

Fresh trusted main `ce7df582dbbd3b8ac9d776b95c06011f8153dcec`; fresh scoped Production readback `b36c47e137693e067a7d26d40706df8f89610f29`, READY/PROMOTED, `dpl_Enq3R1v2BezAHNh7G1mW6KYdj53g`. Connector403/404 and sandbox network failure were resolved using the same authorized project/team CLI fallback. Actual clean Lineage PASS CONTENT_SUBSET, STRICT ancestry NO. No Docs-only Exception, release or deployment authority inferred.

## Three risks and exact disposition

| Risk | Disposition | Limits |
| --- | --- | --- |
| Another logged-in administrator maintains an HKLM install owned by a different cashier | Read-only HKLM OwnerSid/DesktopPath enforcement; SID is derived from verified token/shell equality. Unknown legacy owner, partial/mismatched owner/path rejected42. No HKCU-derived adoption | **Full owner lifecycle NOT IMPLEMENTED**: no owner writer/provisioning/cleanup. All-users creation and elevated maintenance BLOCKED. Artificial mock owner values are not actual installation evidence |
| Cancel uninstall after customUnInit has already removed Add-on | **Source correction + automated regression PASS**: customUnInit read-only; supported customHeader adds first uninstall section, after confirmation and before builder Desktop removal; --updated retains dependency | Native Windows Cancel/close, silent, section order, locked files/partial recovery NOT RUN |
| Elevated ExecWait of LOCALAPPDATA or temporary staged helper | **Fail-closed safety correction**43 at section/direct helper paths before child execution and per-user writes; existing synchronous result/uncertainty checks retained | Usable elevated combined maintenance is blocked; no new de-elevation broker or async/stale-state success. Upstream NSIS bootstrap/private-temp ACL/reparse/DLL trust still needs native validation |

The source is intentionally more restrictive for elevated/all-users installation than G2. This is not represented as universal P2 compatibility or completion of the requested successful all-users owner lifecycle. A safely blocking path addresses immediate unsafe execution but does not deliver that missing capability. Minimum remaining correction requires a reviewed synchronous unelevated child route and complete machine-owner reservation/commit/cleanup/recovery semantics; none is expanded into this task automatically.

Only product paths changed: `desktop/build/installer.nsh`, `desktop/tests/windows-installer-user-recovery.test.ts`, `desktop/tests/windows-installer-allusers.test.ts`, `desktop/tests/single-installer-packaging.test.ts`. No dependency, builder template, release flag, config or admission guard modification. Exact delta and hashes: G3-PRODUCT-DELTA.patch / CANDIDATE-BINDING.json.

## Tests and preserved behavior

- Focused installer: **84/84 PASS**. Existing current-user context/controlled retry/child-failure boundaries retained; cross-console account owner mismatch, owner uncertainty, deliberate all-users rejection, elevated helper rejection, uninstall cancel/close, confirmed uninstall failure/partial/repeat, --updated covered. The previous all-users success assertion is replaced by explicit unsupported-path checks; not reported PASS-compatible.
- Desktop typecheck / compile: PASS, actual commands completed with exit0 before candidate commit. Compile only JS/assets, not a formal installer.
- Actual NSIS compiler: dummy install/uninstall fixture compile PASS, customHeader included. No fixture execution, real Add-on package or merchant installer. One unused fixture-variable warning retained.
- Original default full suite: 514 assertion PASS /2 FAIL /1 SKIP, **plus4 suite-load errors** from missing npm Electron runtime path. Earlier G2 full JSON had the same4 load errors; prior shorthand494/2/1 did not mean every file had executed. Original raw output retained.
- Corrected isolated test environment: cached Electron33.4.11 archive checksum matched installed package; extracted only under/private/tmp and supplied via ELECTRON_OVERRIDE_DIST_PATH. No Electron executable launched, dependency upgrade or repository node_modules mutation. Candidate **558 PASS /2 FAIL /1 SKIP** (561 total); exact clean G2 baseline **538 PASS /2 FAIL /1 SKIP** (541 total), identical2 failed identities/diagnostics. Baseline initial extra2 clean-worktree failures from dependency symlink mounts retained; only fixture-local mount exclusions corrected, no guard/assertion edits. Raw overall status remains BLOCKED.
- Foundation2: historical frozen-boundary group mismatch, reproduced exact G2; no guard loosening. Root manifest read-only audit still129 files vs104CORE+24INTEGRATION, missing cashier-large-cart-query.test.cjs; CORE not executed, no database action or manifest change.
- **8 P1/P3 protected source/test hashes unchanged**. Entire desktop/src, e-shop-tray/src, lib, app and prisma trees identical toG2; nine protected guard/config hashes preserved. V2 invariants3/3 PASS. This proves source/automated preservation, not physical printing, DPAPI or Windows FIELD.

## Independent Claude review

**SOURCE UNKNOWN; test-quality UNKNOWN.** Initial automatic requests failed due DNS/keychain-helper access. Same exact fresh no-tool/no-persistence inputs were retried through the existing authorized CLI channel: SOURCE240.02s timeout with0output; tests240.02s timeout with0output. No Reviewer Declaration/verdict or new reviewer findings received. Both bounded processes ended. Actual raw channel errors/timeouts and exact input hashes retained in CLAUDE-REVIEW-STATUS.md. No test-quality or self-review substituted for SOURCE PASS. Standalone direct-read Markdown packages and absolute-path handoff prepared; no manual review result claimed.

## Windows, signing and next Gate

Current read-only inventory: local Windows11 VM remains stopped/ARM64/bridged; not qualified native-x64. Diamond and V727 are protected/excluded regardless of online state. Two other Windows directory nodes offline; purpose/x64/isolation UNKNOWN. No qualified non-business native x64 host identified; no connection, VM start, install or print. Native list in WINDOWS-X64-MINIMUM-PLAN.md, **NOT RUN**.

Legal organization signer/certificate availability UNKNOWN; formal signing and trusted exact Release Manifest route remains unconfigured in unchanged source. No signing variable names observed is not proof no organization certificate exists. No key/certificate provisioned, no guard bypass or TEST-only commercial delivery. No new installer filename/version/SHA.

Build admission remains **NO/BLOCKED**: full all-users ownership/elevated route unresolved, independent review as recorded above, frozen exact successor formal signature, Foundation/CORE disposition, legitimate signer/trusted manifest and full non-TEST dependency contract, qualified native-x64 verification. NSIS-SUCCESSOR-BINDING-DRAFT.md is INACTIVE, not FINAL/FROZEN. Do not sign the G2 output binding for this changed G3 source.

The next minimum Founder scope decision is whether the commercial source candidate may be explicitly limited to unelevated current-user installation, leaving all-users unavailable; if all-users is required, authorize a narrowly reviewed synchronous de-elevation/owner lifecycle successor before build admission. Neither choice grants Windows install, signing, build/release or deployment automatically. Current G3 permission needs no renewal for routine evidence work.

Git: local Product candidate above; evidence-only follow-up recorded separately. No Push, main/release Merge, Deploy, Migration, formal Release, Diamond/V727/Production/config/database mutation. FIELD VERIFIED/Commercial READY/CLOSED: NO. Obsidian sync: not performed; repository technical evidence only. Stop before building/admitting a commercial installer, wait for Founder decision.

Evidence integrity: source diff whitespace check PASS; exact numbered review-package quotations retain original whitespace and are not normalized after being sent. Scope Guard PASS for all 64 delivery paths; input/output hashes and original G2-R checksums verified. Evidence-only local follow-up does not change the Product.
