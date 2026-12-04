# Candidate experience

V0.1 CANDIDATE. Everything in this file is **CANDIDATE experience**: useful practice that has not been frozen in any E-Shop authority.

Ground rules for the whole file:

- None of this is a Founder Gate, a status, or a required record. It must never silently become one.
- It may shape how work is done and how a claim is supported. It may not change when an agent stops.
- Where an item overlaps a frozen rule, the frozen rule is named and it governs.
- To promote an item, the Founder records it in a repo authority. Until then it stays here.

Two origins:

- **External patterns (P1, P2, P3, P5)** — principles distilled from general engineering practice. No external text is copied.
- **Pilot lessons** — from one real Development Console Pilot. Proven once, not frozen.

---

## P1 — Fresh evidence before completion

A PASS / DONE / FIXED claim rests on evidence produced after the last change, of a kind that fits the claim.

- "Tests pass" → the actual test output from the current state.
- "Build passes" → the actual build output.
- "Fixed" → the original failure re-checked and no longer occurring, not only new tests passing.
- An agent's own statement, or a result inherited from an earlier state, is not evidence.

Frozen floor it sits on: AGENTS §9 (failed, unrun or blocked checks are never PASS) and §10 (no deployed / migrated / rolled-back claim without evidence). P1 adds the freshness expectation only.

## P2 — Root cause before fix

For bugs, incidents, unexplained test failures and unexpected behavior:

```text
observe → reproduce / gather evidence → trace the failing boundary
→ establish cause → minimal hypothesis → minimal fix → verify the original symptom
```

- Not for L1 copy or style work.
- Repeated failed fixes → stop patching symptoms and question the design or architecture. No numeric threshold is set.
- If the better design needs wider scope, that is the existing scope-expansion Founder Gate (Workflow V1 §6.1), not a new one.
- This is a working method. It does not override Builder autonomy (Workflow V1 §4).

## P3 — Two-pass review brief

Ask the fresh-context reviewer for two passes inside one review:

1. **Contract and scope** — does the change satisfy the approved goal, and did it stay in scope?
2. **Engineering quality** — correctness, security, maintainability, regression risk.

The review output stays the eight fixed parts of Workflow V1 §5.2. Pass 1 findings land in Boundary Violations and Blocking Issues; pass 2 findings in Blocking, Non-Blocking and Architecture Risks. One review, not two ceremonies.

## P5 — Risk-adaptive review depth

Scale review depth with: auth and security, money or value transfer, irreversible side effects, public contracts, data integrity, blast radius, Production or hardware impact.

- An L1 UI change does not get L3 security depth by default.
- High-risk changes get more context, history and blast-radius analysis.
- Depth can go above the frozen minimum for the level (Workflow V1 §5, authoritative ES-ENG-001 CLAUDE REVIEW list). Candidate interpretation: tool-neutral independent review semantics. It never goes below it.

(P4, replay evaluation of the skill itself, is an evaluation method, not runtime behavior. See `../evals/replay-cases.md`.)

---

## Pilot-First

When an already frozen surface changes, especially a mobile page merchants use, do not expose the change to every merchant by default:

```text
Candidate → named tenant / store Pilot → real phone, real account, real data
→ PASS → progressive rollout → all
```

No per-tenant rollout mechanism is assumed to exist. If one is needed, building it is its own task with its own level.

## Rollback-Ready

Before changing a frozen surface, write down:

- current trusted Production SHA;
- candidate SHA;
- rollback target;
- schema compatibility;
- whether an application-only rollback is possible;
- whether any database effect is irreversible.

Frozen floor: AGENTS §10 (build and migration separate; explicit authorization; no rollback claim without evidence).

## Frozen Surface Change

Frozen does not mean never changed. It means:

- before the change, know where the trusted old version is (record and hash);
- after the change, Pilot first;
- on failure, recover quickly.

Frozen floor: Workflow V1 §6.2 and ES-ENG-001 "Exception to a frozen baseline" decide authorization. This item only describes preparation.

## Production Preflight

For anything involving a migration, prove these first, before analyzing the migration in depth:

- Production database identity;
- connectivity;
- migration state;
- recovery point.

The lesson: do not spend the analysis effort and then discover the Production database cannot be reached.

Frozen floor: STORE_ASSISTANT workflow §4.6 and §9 list the conditions for running a production migration. Preflight is an ordering of checks, not an authorization.

---

## Not in this file

- **Legacy / Grandfathered** is frozen authority (ES-LEGACY-REGISTER-001), not candidate experience.
- **FOUNDER RULING — SKILL CANDIDATE** items FR-1 to FR-5 are Founder interpretations, listed in `../SKILL.md` section 5 and applied in the other references.
