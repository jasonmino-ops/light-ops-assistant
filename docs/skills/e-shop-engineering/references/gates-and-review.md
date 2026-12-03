# Gates and review — Founder Gates, authorization fields, independent review

See the package VERSION. This release reference contains pointers only; the authorities hold the rules. The recorded independent review conditions are closed.

Authorities used here:

- **Current entry** — `docs/workflows/E_SHOP_FOUNDER_GATED_AGENT_DEVELOPMENT_WORKFLOW_V2.md` (V2.1 and applicable approved amendments).
- **Inherited Workflow V1 clauses** — `docs/workflows/E_SHOP_FOUNDER_GATED_AGENT_DEVELOPMENT_WORKFLOW_V1.md` (§5 review, §6 gates, §7 reporting, §11 stop point)
- **ES-ENG-001** — `docs/governance/ES-ENG-001 Engineering Workflow Baseline V1.0 FINAL.md`
- **STORE_ASSISTANT workflow** — `docs/workflows/STORE_ASSISTANT_DEV_WORKFLOW_SKILL_V1.md` (§7 must-review-first, §8 must-pause)
- **AGENTS** — `AGENTS.md` §3, §8

## 1. What a Founder Gate is

The agent stops **only** at the conditions in Workflow V1 §6.1, in union with the lists it names: the ES-ENG-001 Founder Approval list, the ES-ENG-001 "Readiness is mandatory" triggers, and STORE_ASSISTANT workflow §8. Nothing else is a gate.

Group expected gates by lifecycle stage so future gates are not presented as immediate:

| Stage | Gates (all from Workflow V1 §6.1 unless noted) |
|---|---|
| START | Path Exception; Readiness / start authorization |
| IMPLEMENTATION | Tripwires only: scope expansion, database change, frozen capability or public contract change, lowering safety / reliability / governance, new external permission or destructive operation, review finding that cannot be fixed inside the approved scope |
| RELEASE | Merge main; migration; Preview / Production deploy; formal installer or release; entering merge without a true independent review (§5.4) |
| ACCEPTANCE / CLOSURE | Founder real-world acceptance where real-world validation is called for; freeze / closure decision (AGENTS §11) |

Authorization rules (Workflow V1 §6.2):

- Authorization written item by item in the task instruction counts and is not asked for again.
- That does **not** cover Level 0 assets, FINAL / Freeze assets or Scope Guard forbidden paths. Those need their formal records.
- Merge main, migration, Preview / Production deploy and installer / release: restate the authorization text before each action. It must be for this task and this action.
- A branch push that triggers an automatic Preview needs Preview authorization too.
- Tool or connector availability is not authorization. Unclear means not authorized.

When a decision is needed, output only the existing `FOUNDER DECISION REQUIRED` block (Workflow V1 §7.2) and the `STOP POINT` declaration (§11). This skill does not define its own formats.

## 2. Path Exception and Readiness Gate are different things

Keep them in separate ROUTE fields and never merge them.

**Path Exception** — required when Protected Path = YES.

- A Founder-approved `ACTIVE` exception with exact paths and content SHA-256 (AGENTS §8; Workflow V1 §6.1, §6.2).
- Batch the mechanical evidence (file list, hashes) into one exception draft. The Founder approves the exception, not each file.
- After the feature merges, the record is set to `CLOSED`.

**Readiness Gate** — required when an ES-ENG-001 "Readiness is mandatory before work" trigger is hit by the planned diff (Workflow V1 §3.3 last bullet for L2; §3.4 step 2 for L3). The start authorization is then itself a Founder Gate.

- **FR-4 (FOUNDER RULING — SKILL CANDIDATE), a Candidate interpretation, not a modification of ES-ENG-001:** for routing efficiency, a presentation-only change is not assumed to trigger Production Readiness **solely because the file is deployed to Production**. The skill avoids speculative over-triggering; it does not redefine the authority.
  - Pure copy / CSS / layout / presentation-only → treat Readiness as `NOT_REQUIRED`, unless another Readiness trigger is hit.
  - Changed business behavior on a live selling or operating path (new lookup behavior, new business arithmetic in the cash flow, auth-session handling) → `REQUIRED`.
  - L3 Production / runtime / schema / payment tasks follow their existing triggers.
  - **Boundary:** if literal application of ES-ENG-001 "Production paths are affected" could require Readiness, **report the tension** in the ROUTE note, do not claim the higher authority has been narrowed, and let the Founder or authoritative governance resolve the conflict. The skill may avoid over-triggering; it may not override Level 0 governance.
- `UNKNOWN` only when the planned diff cannot be characterized.
- When both fields are REQUIRED, they can go to the Founder in one START decision.

## 3. Independent review

Definition (Workflow V1 §5.1): a read-only review by a fresh-context reviewer that does not share the implementer's conversation, given only the stated materials: goal, scope and non-scope, frozen boundary, baseline SHA and full diff, task state record, relevant governance assets.

| Level | Requirement |
|---|---|
| L1 | Independent review **not required by default**. Separately triggered authority requirements still apply |
| L2 | Fresh-context read-only review (§5). In-scope findings are fixed by the main agent and re-reviewed if needed |
| L3 | **ES-ENG-001 CLAUDE REVIEW**, with its request template and output, where its mandatory list applies (§5.3). Apply the formal term currently in force under ES-ENG-001 |

- Output has the eight fixed parts of §5.2, including the Reviewer Declaration.
- Self-review, a same-context sub-agent, a re-prompt, a summary-only review, or a reviewer who edited code is "仅自审" (§5.4). An independent reviewer is read-only and must not modify the Candidate, commit, push, merge, deploy, migrate or perform real FIELD operations. If no fresh-context reviewer is available, record "独立审查：未执行（仅自审）" and treat it as a Founder Gate before merge.
- UI Fast Path does not remove the review the level requires (UI-FAST-PATH-01 §3).

Review depth and the two-pass brief are CANDIDATE practice; see `candidate-experience.md`. They can deepen a review. They cannot lower the minimum above or add a gate.

## 4. No citation, no gate

- Every stop, gate or required record in a ROUTE cites an active authority clause or a FOUNDER RULING — SKILL CANDIDATE. Remove any that has no citation.
- CANDIDATE experience never becomes a gate, a status or a required record.
- "I am not sure" is a reason to read more code or more authority. It is not a reason to add a gate.
- Do not invent Founder Gates. Do not bypass a protected-path or frozen requirement either: the guard cuts both ways.
- If a cited requirement costs clearly more than the change, flag `OVER-GOVERNANCE? = YES` and ask one Founder decision with options. The skill cannot waive the requirement.
- A legacy defect is separated from a defect the current candidate caused. Record the legacy item; it blocks only when shown to affect this task (frozen source: ES-LEGACY-REGISTER-001).
