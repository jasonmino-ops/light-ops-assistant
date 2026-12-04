---
name: e-shop-engineering
description: Risk router and implementation-governance model for E-Shop (店小二 / light-ops-assistant), covering authorized engineering work, independent review, audit, release and FIELD governance. Classify risk, name the authority, and continue through evidence, review and closure without authorizing external mutation.
---

# E-Shop Engineering — Risk Router + Authority Index

Status: **V2.1.0 RELEASE — accepted canonical E-Shop engineering Skill baseline**. This release remains below repository authority and does not modify Level 0 governance.

**Build-time provenance:** the authority pointers in this package were verified against the E-Shop repository at `origin/main 1b64504979136a150a8de215f273fbfeee0fc02b` when the package was built (CANDIDATE BUILD-TIME AUTHORITY VERIFICATION PROVENANCE). That SHA is not a trusted baseline, a development baseline, a pinned `origin/main`, or a release baseline. At runtime the agent determines the current trusted baseline from the authoritative E-Shop governance and Release Lineage rules; the build SHA only records the repository state these pointers were checked against.

```text
Governance by path.
Validation by actual risk.
FIELD by real-world impact.

DO NOT CHOOSE WORKFLOW BEFORE CLASSIFYING ACTUAL RISK.
```

The first three lines are UI-FAST-PATH-01 §1. This skill is a **router plus an execution model and authority index**. It decides how much governance a task needs, which existing workflow applies, and whether the next action is an autonomous continuation, a visible checkpoint, or a real hard gate. It adds no authority, cannot lower a requirement, and cannot authorize external mutation. It may draft checkpoints, evidence matrices, closure records and review packages; authoritative records still require the existing governance process.

## V2 operating constitution

V2 is an additive operating layer over the authority hierarchy below. It preserves the existing L1/L2/L3 router, exact-path authorization, Scope Guard, trusted baseline, STRICT Release Lineage, deterministic candidate/manifest binding, independent review, separate migration/deploy/FIELD gates, fail-closed physical truth, formal FIELD, freeze and closure. It changes execution behavior only inside already-approved scope:

1. Continue by default; report checkpoints without treating them as stops.
2. Stop only at a cited real hard gate, safety failure, new P0/P1, or an authorization boundary.
3. Founder decides goals, boundaries, hard gates and irreplaceable physical judgment; Founder is not the terminal for routine evidence collection.
4. Restore and verify the real architecture before diagnosing a component.
5. Trace FIELD failures through the actual effect boundary, not only through unit-test state.
6. Close candidates relative to both their parent and the trusted baseline.
7. Keep Product Candidate SHA and Governance Head SHA distinct.
8. Treat unknown physical truth as fail-closed; never equate unknown with not crossed.
9. Require both physical output evidence and terminal system evidence for FIELD.
10. Quarantine is an auditable disposition, never success, retry, deletion or ACK fabrication.

The deterministic node model, checkpoint contract, autonomy order, test-truth model, target-host gate, quarantine flow, FIELD evidence and closure preflight are defined in `references/v2-execution.md`. That reference is subordinate to the authorities in section 1 and is the V2 operating default after the recorded independent review conditions were closed.

## V2.1.0 RELEASE — actor and mode contract

Actor identity does not determine role. The current task authorization assigns the role and mode; Claude, Codex, or another authorized agent may enter either mode.

`execution_mode` means:

- continue by default inside the authorized scope;
- implement routine work without step-by-step Founder confirmation;
- escalate only at a cited tripwire, hard gate, safety failure, new P0/P1, or authorization boundary;
- never cross Scope, Frozen Surface, Release Lineage, Production, migration, deploy, FIELD, merge or closure authority.

`reviewer_mode` means:

- default read-only, fresh-context evidence and semantics review;
- no candidate edits, commit, push, merge, deploy, migration or real FIELD operation;
- if the reviewer edits the Candidate, that round is not an independent review;
- independent review checks scope, authority, evidence, replay results and semantic preservation.

The authoritative current term remains **ES-ENG-001 CLAUDE REVIEW**. The Candidate interpretation is **tool-neutral independent review semantics**: the task authorization may assign the review role to an authorized agent without changing the Level 0 wording. This is an unresolved authority tension, not an authority replacement or a historical-only alias.

## V2.1.0 RELEASE — role and mode inference

Role and mode are inferred from the current task authorization and allowed actions; a task does not need to declare a mode field. Agent identity never assigns the role.

- A task that only asks to review, audit, verify, inspect or evaluate, without mutation authorization, uses reviewer semantics.
- A task that asks to implement, fix, change, edit or create, with explicit mutation authorization, uses execution semantics.
- A mixed task such as “review and fix” or “audit and repair” is staged: establish the current role first; once the Candidate is modified, independent-review status ends. Any later independent review must be performed by a fresh-context reviewer who did not participate in the modification.

This inference rule adds no Founder Gate and does not require every task to declare a mode.

## V2.1.0 RELEASE — official Skill coexistence

Repository governance and Founder authority take precedence over every general-purpose Skill. This Skill routes E-Shop work; it does not replace another Skill's implementation guidance or authorize external mutation.

- Anthropic Engineering may guide architecture quality, code-review quality and debugging methodology. Its approval is not Founder approval, merge authorization, deploy authorization, Production readiness or `FIELD VERIFIED`.
- Design may guide UX, interaction, accessibility, visual hierarchy and design-system decisions. Design recommendations do not expand task scope.
- Productivity is personal planning assistance only. Unless the current task has explicit Founder or repository authorization, it must not create or modify `TASKS.md`, `CLAUDE.md`, `memory/` or `dashboard.html` in the E-Shop repository/worktree, and it is not an engineering fact source.
- Plugin Management does not enter POS, order, payment or printing core transaction governance. Its future scope is external plugin execution such as Mino, MCP or digital-worker integrations.
- `skill-creator` may maintain a Skill Candidate but cannot promote it to ACTIVE.

These coexistence rules add no Founder Gate and do not replace the repository's authority hierarchy.

## 1. Authority hierarchy

1. ES-GOV-001 / ES-ENG-001 (Level 0)
2. `AGENTS.md` (root, then nested)
3. Founder-Gated Agent Development Workflow V1 ("Workflow V1")
4. ES-ENGINEERING-RISK-BASED-DELIVERY-01 / ES-ENGINEERING-UI-FAST-PATH-01
5. Scoped Acceptance / Freeze / Scope / Lineage / Release records
6. Obsidian frozen experience, within its declared scope

This skill sits **below all six**. On conflict the authority wins and the conflict is reported, never silently resolved. Read authorities from an `origin/main`-based checkout; a stale checkout gives stale rules. If a pointed section no longer exists, report a stale pointer and follow the document.

Every rule here is one of three kinds, and is labelled:

- **pointer** — doc + section of an active authority;
- **FOUNDER RULING — SKILL CANDIDATE** — a Founder interpretation recorded only in this Candidate, not in the repo, and subordinate to every authority above (section 5);
- **CANDIDATE** — experience that may shape how work is done but can never become a gate.

Not E-Shop authority: Mino-WF-STD-002 (Digital Workforce scope) and any "Blueprint-first" L3 sequence.

## 2. Load order (progressive disclosure)

The pre-work reads that Workflow V1 §2 requires of the executing agent (AGENTS.md chain, Workflow V1, task state record) always apply; this skill does not replace them. For routing, load in this order and **stop as soon as every ROUTE field is resolved with evidence**:

1. Workflow V1 §3 — task level traits
2. UI-FAST-PATH-01 — eligibility §2, exits §9
3. `docs/change-gates/gate-config.json` — Scope Guard forbidden paths
4. Only on a concrete trigger:
   - ES-ENG-001 — a Readiness / ES-ENG-001 CLAUDE REVIEW / Founder Approval item is still plausible, or the task is L3
   - Freeze / Acceptance records — through the path lookup in `references/lanes.md`
   - Lineage and release rules — the task is at release stage → `references/release-and-field.md`
   - RISK-BASED-DELIVERY-01 and FIELD rules — real hardware, L3, or FIELD debt in play
   - Payment / printing / migration authorities — only when that capability is in the planned diff

A presentation-only task should resolve with the first three. Do not open ES-ENG-001 merely because a page is deployed to Production.

## 3. Route once; ROUTE contract

**Route once** when the task begins, inside the first report Workflow V1 §2 already requires. Do **not** rerun the full ROUTE merely because a test finished, a build completed, evidence was generated, the agent is about to say PASS, or the task moved to another ordinary implementation step. Re-route only when:

- scope materially changes;
- a new risk surface is discovered;
- a tripwire changes the risk classification (an L1/L2 task reveals an L3 trait);
- a release / migration / FIELD phase introduces a genuinely new routing decision.

At completion, apply the Evidence-before-completion rule (`references/candidate-experience.md` P1) **without** recreating the ROUTE unless risk or scope changed. Continue through ordinary implementation, test, evidence, review-preparation and read-only verification nodes when already authorized; emit a checkpoint rather than pausing at each node.

Emit exactly one block, one value per field; every Basis cites doc + section, a FOUNDER RULING, or stated evidence.

```text
ROUTE
Task Level = L1 / L2 / L3
UI Fast Path = YES / NO / EXITED
Protected Path = YES / NO / UNKNOWN
Frozen Surface = YES / NO / UNKNOWN
Path Exception = NOT_REQUIRED / REQUIRED
Readiness Gate = NOT_REQUIRED / REQUIRED / UNKNOWN
Review = NOT REQUIRED BY DEFAULT / FRESH-CONTEXT / ES-ENG-001 CLAUDE REVIEW
  (candidate interpretation: tool-neutral independent review)
Real-World Validation = NONE / VISUAL_RUNTIME_ACCEPTANCE / PILOT / FORMAL_FIELD
FIELD Aggregation = NOT_APPLICABLE / MILESTONE / STANDALONE
Founder Gates Expected =
  START: [...]
  IMPLEMENTATION: [tripwires only]
  RELEASE: [...]
  ACCEPTANCE / CLOSURE: [...]
OVER-GOVERNANCE? = YES / NO
UNDER-GOVERNANCE? = YES / NO
Fresh Evidence Requirements = [...]
```

Under the block, state in a few lines: what was inferred rather than verified, and any tension between a FOUNDER RULING and literal authority text.

## 4. Risk router

Classify from the **planned diff and impact surface**, never from the task title. Details and pointers: `references/lanes.md`.

- **Task Level** — any L3 trait → L3; else any L2 trait or L1 auto-upgrade trigger → L2; else L1 (Workflow V1 §3). Upgrade is automatic; downgrade needs the Founder (§3.1). L2 does not imply the L3 workflow.
- **UI Fast Path** — a validation profile, not a level and not a bypass. YES only for presentation-only changes that reuse existing handlers, state, APIs and persistence; EXITED when a §9 condition is hit; NO when never eligible.
- **Protected Path** — decided mechanically against gate-config. A hit is an upgrade trigger to at least L2 and requires a Path Exception; it is not by itself L3.
- **Frozen Surface** — decided by path-centric lookup of Freeze / Acceptance records, never by filename search alone.
- **Path Exception / Readiness Gate** — two separate fields; see `references/gates-and-review.md`.
- **Real-World Validation / FIELD Aggregation** — see `references/release-and-field.md`.

## Business Continuity Protection — Founder-approved permanent supplement (2026-12-02)

**FOUNDER-APPROVED SUPPLEMENT**, distinct from the historical Candidate rulings below. Authority: the Founder's explicit 2026-12-02 instruction “E-Shop Engineering Skill 长期规则补充”. This is an additive instruction under the existing authority hierarchy, not a version promotion or Level 0 amendment.

For retail/dining functionality, shared cashier/operating capabilities, or changes to their presentation, load [references/business-continuity-protection.md](references/business-continuity-protection.md) during the existing Preflight. Apply its three permanent rules: bidirectional business-type regression (entries, rendering, polling, APIs and resources, using existing capability predicates without merchant-ID hardcoding); visibility, reachability and complete affected operation chains for core business operations even when core handlers are unchanged; representative current-merchant scenarios before shared-capability release, proportionate to business type, Browser/Desktop/Local First, real screen dimensions and affected hardware.

Record selected coverage and gaps in existing task/Readiness and Release/Acceptance evidence. Reuse tests before adding missing assertions; no fake Production transactions. CORE/build do not prove uncollected browser scenarios or physical output. Preserve L1/L2/L3, milestone FIELD, exact authorization and existing gates; no extra approval, universal low-risk full-device test, retroactive candidate mutation, Diamond FIELD_PENDING transition or deployment authority.

**INDUSTRY SCOPE (Founder-approved 2026-12-03, ES-INDUSTRY-GOVERNANCE-001).** Merchant category (`Store.businessType`: FOOD / RETAIL / SERVICE / GENERAL) is the routing basis for pages, modules and engineering tasks; category-targeted work must not change other categories' existing pages, functions or operating flows. For every feature, optimization or bug fix, write the `INDUSTRY SCOPE` block from reference §1A (target category or COMMON; benchmark store — 大东北 for FOOD, Diamond for RETAIL, N/A for SERVICE/GENERAL; industry-specific vs shared; non-target protection; cross-category regression) inside the existing Preflight / task state, and list it under Fresh Evidence Requirements in the ROUTE note. Benchmark stores are acceptance samples only, never release conditions in product code. When the planned diff touches a path in reference §5 "跨类别回归选取", the listed Playwright regressions are required evidence; otherwise select by impact or record N/A. COMMON (shared core) is not the GENERAL category; GENERAL is a valid category. `businessType` sets the base industry form; actual capability still layers existing applicability, switches, tier, configuration and permissions. Merchant category is core store configuration managed only in Ops: existing stores keep their current value (no re-selection or bulk migration); new stores choose it at Ops creation/approval; the merchant UI hides it and the backend rejects merchant writes without affecting other store-profile edits; Ops changes need strong identity, business preflight, double confirmation, concurrency protection and audit, and are refused while trading, with open dine-in, pending tablet orders, affected offline sales, or any UNKNOWN safety state. Never add or restore a merchant-side category switch.

**RELEASE IMPACT (same approval).** One mainline, one product architecture, one cloud Production; different categories/stores may run different supported Desktop stable versions, and unrelated industry features must not force upgrades. For tasks touching cloud pages, APIs, database, Desktop/Runtime/Add-on or local protocols, write the reference §1B `RELEASE IMPACT` block (target-industry stable baseline, affected categories and running versions, upgrade need, backward compatibility, regression and trusted rollback target) in the same Preflight. Desktop loads the cashier from cloud Production, so web releases reach every category at once — isolate by category routing and cross-category regression, not by pinned Desktop versions. Category change is managed separately from software upgrade. No industry branches, channels or extra version platform. The declarations are not gates and never change L1/L2/L3.

## 5. FOUNDER RULING — SKILL CANDIDATE

These six interpretations were given by the Founder for this Candidate. They are **not repository authority** and are **subordinate to every authority in section 1**. A Candidate ruling can never downgrade an authoritative classification. Apply them, label them, and where literal higher-authority text reads differently, report the tension and let the Founder or authoritative governance resolve it — never silently choose the lower level.

| ID | Ruling (SKILL CANDIDATE) | Authority boundary / tension |
|---|---|---|
| FR-1 | A Scope Guard forbidden-path hit lifts a task to at least L2 (reading Workflow V1 §3.2). L2 + UI Fast Path = YES is valid | An upgrade, never a downgrade; RISK-BASED-DELIVERY-01 L1 text speaks of an L1 task keeping its protected-path authorization |
| FR-2 | New business-facing arithmetic exits UI Fast Path even if API and persistence are unchanged (conversion, rounding, change, tax, discount, settlement, inventory math) | Interprets UI-FAST-PATH-01 §9 "business logic"; exiting Fast Path only raises validation, never lowers a level |
| FR-3 | Financially consequential arithmetic is **not by itself** an extra L3 trait; for a case where **no** authoritative L3 trait is hit it only (a) exits UI Fast Path and (b) requires stronger real-world validation | **If the planned diff hits any payment / CASH / settlement / financial-core L3 trait in Workflow V1 §3.4, the authoritative L3 classification wins.** Candidate experience cannot downgrade it. If ambiguous, report the tension |
| FR-4 | For routing efficiency, a presentation-only change is not assumed to trigger Production Readiness solely because the file is deployed to Production | A Candidate interpretation, **not a modification of ES-ENG-001**. If literal ES-ENG-001 could require Readiness, report the tension and do not claim the authority was narrowed; the Founder / authoritative governance resolves it |
| FR-5 | Frozen Surface is resolved by path-centric lookup (a lookup rule, not a gate) | None found |
| FR-X | Where Level 0 uses `ES-ENG-001 CLAUDE REVIEW`, this Candidate may explain the intended behavior as tool-neutral independent review semantics and allow the current task authorization to determine the reviewer agent | **UNRESOLVED:** the authority wording is brand-specific while the Candidate execution model is actor-neutral; this requires a future governance addendum / V2 authority update. The Candidate preserves the authority term and does not silently replace it |

## 6. Evidence certainty

- **Protected Path = NO requires evidence.** Without an explicit planned or changed file list: YES if a known path provably hits Scope Guard, otherwise UNKNOWN. Never infer NO from a task description. Before protected-path-sensitive implementation starts, resolve UNKNOWN mechanically: actual file list → gate-config / Scope Guard. This is evidence discipline, not a Founder Gate.
- **Frozen Surface = NO requires a completed path-centric lookup** across every source in the lookup order (`references/lanes.md`): actual/planned path → repo FINAL / FROZEN → repo Acceptance → read-only Obsidian frozen records → capability / task-name discovery last. If a required source cannot be searched: UNKNOWN. "Not found by filename" is not NO. Distinguish *file is frozen-referenced* from *planned change modifies frozen scope*.
- `docs/change-gates/exceptions/` is a **discovery index** only. It can point to prior protected-path activity; it cannot by itself establish Frozen Surface = YES.
- UNKNOWN fails closed only where it affects start, migration, release or Closure (Workflow V1 §9). Elsewhere uncertainty means read more, not add a gate.
- Failed, unrun or blocked checks are never PASS (AGENTS §9). No deployed / migrated / rolled-back / FIELD VERIFIED / CLOSED claim without evidence (AGENTS §10, §11).

## 7. Over-governance guard

- **No citation, no gate.** Every stop or Founder Gate must cite an active authority clause or a FOUNDER RULING. One without a citation is dropped. CANDIDATE items never become gates.
- Stage numbers, ordinary test or build failures, in-scope review findings and further reading are not stop reasons (Workflow V1 §4).
- List implementation-stage items as tripwires, not as expected stops. Do not present future gates as immediate.
- A visually small change on a protected path at L2 is not over-governance (FR-1).
- If a cited requirement costs clearly more than the change itself, the skill cannot waive it. Set `OVER-GOVERNANCE? = YES` and raise one Founder decision using the existing `FOUNDER DECISION REQUIRED` block (Workflow V1 §7.2).
- The ROUTE block remains the classification contract. V2 may additionally emit a checkpoint, known-blocker closure matrix, candidate/governance dual-SHA binding, or independent-review package draft. These are evidence artifacts, not authority, and do not create permission to mutate Production, migrate, deploy, FIELD, merge, freeze or close.

## 8. Reference index

| Read | When |
|---|---|
| `references/lanes.md` | Always for routing: L1/L2/L3, UI Fast Path, auto-upgrade, Protected / Frozen lookup, Builder autonomy |
| `references/gates-and-review.md` | Before stopping for the Founder or arranging review: gate semantics, Path Exception vs Readiness, review depth |
| `references/release-and-field.md` | When real-world validation, release, lineage, FIELD or closure is in play |
| `references/candidate-experience.md` | For bugs and incidents, review briefs, frozen-surface changes, migrations, and the Evidence-before-completion rule. Candidate only |
| `references/v2-execution.md` | V2 constitution, hard-gate/checkpoint model, architecture-first diagnostics, effect-boundary tracing, dual SHA, authorization bootstrap, quarantine, target-host and FIELD/closure evidence |
| `evals/replay-cases.md` | Not for runtime. How this skill was tested and what is still unproven |

Legacy / Grandfathered classification is frozen authority: `docs/freezes/legacy-register/ES-LEGACY-REGISTER-001 Legacy Grandfathered Register V1.0 FINAL FROZEN.md`. Record legacy items honestly; they block only when shown to affect the current task.

Implementation-style guidance (for example React / Next.js best practices) is outside this skill: it decides how much governance, not how to write the code.
