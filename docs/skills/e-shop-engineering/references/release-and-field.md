# Release and FIELD — lineage, real-world validation, aggregation, closure

Release status: V2.1.0. Load this release reference only when release, real-world validation, FIELD or closure is in play. The authorities remain controlling.

Authorities used here:

- **AGENTS** — `AGENTS.md` §5 lineage, §6 docs-only exception, §9 verification, §10 release, §11 FIELD / CLOSED, §12 records
- **UI-FAST-PATH-01** — `docs/governance/ES-ENGINEERING-UI-FAST-PATH-01.md` §4–§8
- **RISK-BASED-DELIVERY-01** — `docs/governance/ES-ENGINEERING-RISK-BASED-DELIVERY-01.md`
- **Selective lineage** — `docs/governance/ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01.md`
- **Record sync rule** — Obsidian `04-SOP/E-Shop Development Record Sync & Closeout Rule V1.0.md`

## 1. Release Lineage

Pointer: AGENTS §5. Independent of task level.

- New work starts from a clean, current `origin/main`, in its own branch and isolated worktree. The current trusted baseline is determined at runtime from these rules, not from any SHA pinned in this skill.
- Before opening a line, get the current Production SHA and run `./scripts/check-release-lineage.sh <production_sha>`. Default mode is STRICT. Unknown, unreadable or failing state is BLOCKED.
- "origin/main is current" does not mean Production is in main's ancestry.
- Docs-only exception (AGENTS §6): only for a diff that is purely documentation in both plan and result, and it only waives the Production SHA / lineage step.
- CONTENT_SUBSET is a bounded provenance proof after a STRICT divergence on a clean worktree. It is not a semantic-equivalence proof and not a release authorization.
- Do not put the full release flow on an ordinary L1 implementation. Lineage at line-opening is required; release gates belong to the RELEASE stage.

### Frozen FNB test inputs

Use the [registration](../../../change-gates/FNB-FROZEN-CONTINUITY-V1.json) and the existing reader. Record the current protected base, production SHA and review identities separately. Verify the exact CODEOWNER approval and required checks on the sealed governance head before activating its registration by protected merge. A proposal cannot authorize its own merge. Reject changed inputs, withdrawn approval or ref drift.

- Before a PR run, fetch both live GitHub refs for that PR into `refs/eshop/pull/<number>/{head,merge}`. Independently match both against the live repository, protected main, release and Production. Confirm the source repository, ordered parents, unchanged tree, mandatory checks and independent engineering author. Local refs and diagnostic results supply no approval. For registration require a current, unrevoked owner review bound to that exact head under the trusted base CODEOWNERS. Recheck immediately before admission and stop on any unknown or drift. Run the original tests on the clean trial checkout. Only linear topic commits or a single exact patch-preserving update from current main qualify. Recheck the landed merge. Never move main to simulate admission.
- For independent release, use the registered production-side verification source once via `git cherry-pick -x` if the registered base still needs it. Verify the source on trusted main, exact preimages, mappings and scope. Never transplant the main reader onto another baseline. Later updates of a frozen input require their own scoped successor. Historical evidence does not grant release authority.
- Run `node --test scripts/test/fnb-frozen-continuity.test.cjs` on the governance line. Unit graphs never prove platform state. Preserve the four consumer results, actual CORE failures, separate release validation and FIELD evidence.

## 2. Status words stay distinct

Pointer: UI-FAST-PATH-01 §8; RISK-BASED-DELIVERY-01 "Acceptance States".

```text
IMPLEMENTED ON MAIN / RELEASED TO PRODUCTION / VISIBLE ON FIELD MACHINE
VISUAL ACCEPTANCE: PASS / FAIL / DEFERRED / NOT REQUIRED
FIELD VERIFIED: YES / NO / DEFERRED / NOT REQUIRED
```

- Merge is not Production delivery. Production delivery is not FIELD VERIFIED. `SOURCE ACCEPTED` is none of these.
- Agents never declare FIELD VERIFIED or CLOSED. They assemble evidence and list what is still unverified (AGENTS §11).
- Simulator, automated browser, Preview and local tests cannot produce FIELD VERIFIED.

## 3. Real-World Validation (ROUTE vocabulary)

These four values are this skill's routing vocabulary. They are not new governance statuses; report results in the authority's own words from section 2.

| Value | Meaning | Reported as |
|---|---|---|
| NONE | Nothing depends on a real device, real data or real environment | — |
| VISUAL_RUNTIME_ACCEPTANCE | A look at the change on a real device or real runtime, using an existing authorized environment (UI-FAST-PATH-01 §5, §7). May be DEFERRED to a milestone | VISUAL ACCEPTANCE / VISIBLE ON FIELD MACHINE. Not FIELD VERIFIED |
| PILOT | Named tenant or store exposure before wider rollout. CANDIDATE practice; see `candidate-experience.md` | Pilot result, not FIELD VERIFIED |
| FORMAL_FIELD | Real device, identity, business data, network, hardware and an observable result, with a record. The only basis for FIELD VERIFIED (AGENTS §11) | FIELD record |

Choosing a value:

- Automation proves deterministic behavior: tests, types, build, scope, lineage, protocol. Do not repeat in FIELD what automation already proved.
- Automation does not replace real-world validation where behavior depends on real environment, data volume, device, hardware or money handling. A defect that only appears at real data volume needs a real-runtime look, even for a pure layout fix.
- L3 real-hardware or real-device behavior → FORMAL_FIELD (RISK-BASED-DELIVERY-01 L3: controlled candidate → real FIELD → acceptance).
- **FR-3 (FOUNDER RULING — SKILL CANDIDATE), subordinate to Workflow V1:** financially consequential arithmetic — amount due, amount paid, change, currency conversion, settlement amount, tax, discount, financial rounding — that users rely on in a real commercial transaction is **not by itself an additional L3 trait**. For a case where **no** authoritative L3 trait is actually hit, FR-3 does two things only: it exits UI Fast Path (FR-2), and it sets the default real-world validation to `FORMAL_FIELD` + `STANDALONE` before task-specific FINAL FROZEN / CLOSED, to verify the real cash flow and the displayed financial result on a real device in a merchant context.
  - **Authority wins on classification.** If the planned diff hits any payment / CASH / settlement / financial-core L3 trait defined by Workflow V1 §3.4 (persisted payment semantics, PaymentIntent / SaleRecord, payment-method behavior, schema, settlement contract, financial API contract), the authoritative **L3** classification wins. Candidate experience cannot downgrade it.
  - Not every numeric helper qualifies. Pure non-financial display math stays proportional.
  - **If classification is ambiguous, report the authority tension; do not silently choose the lower level.**

## 4. FIELD Aggregation

| Value | When |
|---|---|
| NOT_APPLICABLE | No formal FIELD is called for |
| MILESTONE | Permitted, not mandatory, for L1 / L2 low-real-world-risk work, with unverified behavior registered as FIELD debt (UI-FAST-PATH-01 §6; RISK-BASED-DELIVERY-01 L1 / L2) |
| STANDALONE | L3 real-hardware behavior; FR-3 money arithmetic where no authoritative L3 trait is hit; any task that is to be Frozen or CLOSED on its own |

- FIELD debt is recorded in `docs/governance/ES-ENGINEERING-RISK-BASED-DELIVERY-01-register.json`. Debt is never PASS, cannot roll indefinitely, and is cleared before a related commercial claim, Release or Freeze.
- Milestone accumulation must not present unverified L3 behavior as verified. HARD runtime dependencies fail closed.
- The default is not "every UI change → one installer → one deployment → one FIELD round" (UI-FAST-PATH-01 §6).

## 5. Release, migration and rollback

Pointer: AGENTS §10; STORE_ASSISTANT workflow §4.6, §9.

- Build and migration are separate. Production migration, resource or key changes, traffic switch, rollback and deploy each need explicit authorization.
- Before release, re-read the real target platform, commit, environment and lineage. After release, verify the deployed commit, health and the key paths this change touches.
- No reset, drop or `db push` on Production; these are must-pause conditions (STORE_ASSISTANT workflow §8).
- Pilot-First, Rollback-Ready, Frozen Surface Change and Production Preflight are CANDIDATE practice from one Pilot; see `candidate-experience.md`. They guide preparation and do not add gates.

## 6. Closure

Pointer: AGENTS §11, §12.

- `CLOSED` needs all of: acceptance passed; the change in `origin/main`; Production contains it with lineage consistent with main; required regression shows no known degradation. Any missing or `UNKNOWN` item keeps the task OPEN / BLOCKED.
- At closure, re-read GitHub and Production real state and run the applicable lineage check.
- Significant development lines also sync development, FIELD and freeze records to the real Obsidian vault before FINAL FROZEN (Record sync rule). A repository copy is not an Obsidian sync.
- Whether that sync rule applies to a small L1 change is an open question for the Founder; this skill does not decide it.
