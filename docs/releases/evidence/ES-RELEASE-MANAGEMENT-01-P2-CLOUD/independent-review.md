# Independent review — PR #231 (fresh-context, read-only, 2026-12-21)

Reviewer: fresh-context agent in reviewer_mode (no edits, commits, pushes; git reads from a detached worktree; tests in a temporary worktree removed afterwards). Object: PR #231 head `397ec2435`, base main `1c36a2543`; Production `d43e83f51`.

## Per-item results

1. **Connect merge C=021cc0c93 — PASS.** Parents 1c36a2543 / 4edf288ff / 8cedd77cd; `git diff 1c36a2543 C --stat` empty; trees equal (c00b8c8aa).
2. **B / S / R structure — PASS.** B differs from dbd1b8d30 in exactly the 8 paths and every blob equals d43e83f51 (added files absent on both). S (single parent B) differs in the same 8 paths and every blob equals origin/main. R has one parent = d43e83f51, same 8 paths, blobs equal S, message carries `cherry picked from 4edf288ff`. `git patch-id --stable` of `diff d43e83f51 R` == `diff B S` (2265c9ff…). Branch `claude/es-release-management-01-p2-cloud-release-candidate` points at R.
3. **Admission hashes — PASS.** All 8 productFiles sha256 equal `git show R:<path> | shasum -a 256`; schema.old 92afabe5… equals Production; migration old = sha256 of empty string (status A, floorplan convention); releaseTree 7fc3f7476 equals `R^{tree}`.
4. **Release record — PASS.** 9 required V1 fields present; includedSourceCommits consistent; deploymentId/productionSha PENDING; migrationAuthorized / releaseExecutionAuthorized / terminalMutationAuthorized false; founderAuthorization scope says preparation only; approvedAt labelled as agent record time. No claim of migration or release authorization.
5. **release-provenance.mjs — PASS.** `releaseManagementP2SchemaPolicy` is line-for-line isomorphic to `floorplanSchemaPolicy` with constants replaced; chained after floorplan only when trusted-ref is `origin/main`; RM01_P2_TASK added to schemaTasks (fail closed on AUTHORIZATION_SCOPE_MISMATCH). Default SCHEMA_OR_MIGRATION rejection, isForbiddenPath, validateRecord and other policies untouched. `node --test scripts/test/selective-release-governance.test.mjs` on PR head: 30/30 pass.
6. **8 paths after #149 (merge c331675) — PASS with qualification.** Only `prisma/schema.prisma` changed on main afterwards (1cf008059 floorplan, 0ad132183 / e5c9210c5 settlement), none on this branch; the Production↔main difference on that path has the same patch-id as the P2 hunk, so the substance holds. Other 7 paths: no main commits.
7. **Evidence directory — PASS with non-blocking defects** (listed below).
8. **Scope — PASS.** PR touches only docs/change-gates, docs/releases, docs/releases/evidence and scripts/lib/release-provenance.mjs. Scope Guard and cloud checks green. Side effect after merge: main's ancestor set gains B, S, R and the 10 release-only commits (tree unchanged), same pattern as the #219 precedent.
9. **Semantic risk.** Delta = 4 nullable columns, one ALTER TABLE ADD COLUMN ×4, header parsing + change-only write in auth.ts, read-only ops API/page, two nav links, current-release.json releaseId/summary. Deploy-before-migration would break every DesktopDevice read without explicit select (auth.ts, activation service, pos-session/desktop, es-tray-relay device-auth, native-inventory desktop-operator, desktop/devices + revoke, v3 print control plane, diamond-recovery controller) — i.e. nearly all Desktop auth/activation/print-relay/POS-session paths; migration-first hard constraint covers it. Old code against migrated schema: no risk. ADD COLUMN takes a brief ACCESS EXCLUSIVE lock on a table with frequent lastSeenAt updates: run at low traffic.

## Verdict

**ADMISSIBLE FOR MERGE TO MAIN AS GOVERNANCE/DOCS CHANGE: YES.** Blocking findings: none.

## Non-blocking findings and disposition

1. Merge must be a merge commit (not squash/rebase) so C/S/R become main ancestors; otherwise the validator rejects with SOURCE_MAIN_NOT_TRUSTED / SOURCE_NON_ANCESTOR. → Applied at merge time.
2. dependency-check.md wording on schema.prisma ("changed on main after #149: no", "Production blob equals pre-P2 main blob") literally false; substance holds. → Fixed.
3. README referenced a non-existent independent-review.md. → This file added.
4. recordedAt/approvedAt (17:05Z) later than the commit carrying them (16:36Z). → Set to 16:30Z.
5. migration-p2-out-of-order.log contained two failed `migrate diff` invocations (help text). → Removed.
6. deployOrderReason / recovery plan under-listed the deploy-before-migration blast radius. → Expanded.
7. No dedicated unit test for the new policy (same as floorplan precedent). → Left as is.
8. `release` branch: no classic protection; active ruleset 26426184 (deletion, non_fast_forward, required check `eshop/selective-release-validator` integration 5590705, no bypass actors). Whether that integration actually publishes the check was not verified; governance §11 "SELECTIVE RELEASE ENABLED: NO until confirmed" unchanged by this PR. → Carried to the Founder decision list.
9. After merge `check-release-lineage.sh d43e83f51` reports STRICT through C; B/S appear in product-path history with zero tree change (precedent-consistent). → Note only.

## Not verified by the reviewer

Verbatim Founder instruction (only the agent's paste); re-running build / candidate tests / PG17 replay / validator rehearsal (log consistency reviewed, governance unit tests re-run); behaviour of integration 5590705; runtime semantics of the P2 code beyond reading the diff; Vercel deploy/rollback mechanics.
