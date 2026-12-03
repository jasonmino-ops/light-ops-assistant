# Lanes — task level, UI Fast Path, protected and frozen dimensions

See the package VERSION. This release file routes; the authorities decide. Paths are relative to the E-Shop repo root on `origin/main`.

Authorities used here:

- **Workflow V1** — `docs/workflows/E_SHOP_FOUNDER_GATED_AGENT_DEVELOPMENT_WORKFLOW_V1.md`
- **UI-FAST-PATH-01** — `docs/governance/ES-ENGINEERING-UI-FAST-PATH-01.md`
- **RISK-BASED-DELIVERY-01** — `docs/governance/ES-ENGINEERING-RISK-BASED-DELIVERY-01.md`
- **gate-config** — `docs/change-gates/gate-config.json`
- **AGENTS** — `AGENTS.md`

## 1. Task level

Read Workflow V1 §3 for the trait lists; do not rely on this summary for edge cases.

| Level | Shape (pointer) | What it asks for |
|---|---|---|
| L1 | Copy, translation, style and layout tweaks, doc typos, small low-risk bug that hits no forbidden path (§3.2) | Minimal change, directly relevant checks, independent review not required by default, task state optional. Branch, worktree, lineage and Scope Guard still apply |
| L2 | New page, new API or non-contract API change, multi-file business flow, page / endpoint permission checks inside the existing model, governance or SOP docs (§3.3) | Autonomous loop, fresh-context review, task state record, Scope Guard PASS, lineage. May accumulate to a Milestone |
| L3 | Database, payment, printing, installer, identity / permission model, multi-tenant isolation, public contract, Production, irreversible effects, FINAL / Freeze assets, Scope Guard config, CI or release workflow files (§3.4) | Workflow V1 §3.4 steps plus the ES-ENG-001 lifecycle |

Rules:

- Classify by diff and impact surface, not by title, estimate or the requester's label (§3.1). A level named in the task instruction is a floor, not a ceiling.
- Several traits → the highest level. Discovering a higher trait mid-task upgrades immediately, without Founder approval; **downgrade needs the Founder** (§3.1).
- L1 auto-upgrade triggers are listed in §3.2 (database, payment, permissions, printing, installer, Production, forbidden paths or frozen assets, public contract).
- **FR-1 (FOUNDER RULING — SKILL CANDIDATE):** a Scope Guard forbidden-path hit lifts the task to at least L2. It does not make it L3; only an actual L3 trait does. L2 here means a fresh-context review and a task state record, not the L3 lifecycle.
- A narrow framing ("/home only", "reuse only") limits the surface, not the risk class. If the planned behavior creates print jobs, records payment, or changes auth-session handling, the trait is hit.

## 2. UI Fast Path

A validation profile for presentation-only work. It is not a task level and not a governance bypass (UI-FAST-PATH-01 §2, §3).

- **YES** — presentation-only: CSS, layout, spacing, copy, show / hide, reorganizing existing entries, conditional rendering, composition that keeps reusing existing handlers, state, APIs and persistence (§2).
- **EXITED** — the task looked visual but hits an exit condition (§9): business logic, order state, payment semantics, authorization or security, API contract, database, persistence semantics, printing, Runtime lifecycle, Customer Display, QZ / Runtime adapter, installer or update mechanism, irreversible external side effects. After exit, classify by actual impact.
- **NO** — never eligible.
- **FR-2 (FOUNDER RULING — SKILL CANDIDATE):** new business-facing arithmetic exits UI Fast Path even when API and persistence are unchanged — currency conversion, rounding, change calculation, tax, discount, settlement amount, inventory quantity math. Pure keypad layout or styling stays in.
- Fast Path does not by itself require a separate installer, Production deployment, standalone FIELD round or new environment (§4). It also removes nothing: forbidden-path rules, exact authorization, independent review where the level requires it, and lineage all remain (§3).
- Carrying an existing role condition unchanged is presentation; editing the role check is an exit ("authorization or security").

## 3. Protected Path

Decided mechanically against `forbidden_paths` in gate-config, by Scope Guard (`scripts/guards/check-change-scope.js`) on the real file list. Not a judgment call.

- A hit requires a Path Exception: a Founder-approved `ACTIVE` record in `docs/change-gates/exceptions/` on `origin/main`, with exact file paths and content SHA-256, no directories or wildcards (AGENTS §8; Workflow V1 §6.2).
- **Certainty (SKILL CANDIDATE rule):** `NO` requires evidence. With no explicit file list: `YES` if a known path provably hits Scope Guard; otherwise `UNKNOWN`. Never infer `NO` from the task description. Resolve `UNKNOWN` before implementation: actual file list → gate-config / Scope Guard.
- Plan the whole file list. A "move" touches the source file and the destination file. Logic that is "reused" may live in a forbidden file even when the new entry point does not.
- Path protection is independent of how small the change looks (UI-FAST-PATH-01 §1, §3).

## 4. Frozen Surface

Is a FINAL / Freeze asset touched? If yes, the change follows that asset's formal governance flow; a task instruction or chat confirmation is not authorization (Workflow V1 §6.2).

**FR-5 (FOUNDER RULING — SKILL CANDIDATE) — path-centric lookup.** A lookup rule, not a gate. Order:

1. Take the actual or planned changed path(s).
2. Repo FINAL / FROZEN records: search `docs/freezes/` for the exact path string.
3. Repo Acceptance records: search `docs/acceptance/` for the exact path string.
4. Obsidian `03-冻结文档/` (read-only): content search for the exact path string.
5. Capability-name or task-name search, only as secondary discovery.

Example for steps 2–3 (read-only): `git grep -lF -- "app/cashier/page.tsx" origin/main -- docs/freezes docs/acceptance`.

For each record found, read its declared frozen scope and any trusted hash for the file before deciding. A record can hash-bind a file under a task name that has nothing to do with the current change.

- A frozen hash is the trusted content at freeze time. Later authorized changes move the file on, so a mismatch with current `origin/main` is expected; what must stay intact is the record's frozen scope.
- **Certainty (SKILL CANDIDATE rule):** `NO` requires the lookup to be completed across all of steps 2–4. If a required source cannot be searched, the answer is `UNKNOWN`. "Not found by filename" is not `NO`.
- `docs/change-gates/exceptions/` may be used as a **discovery index** to find earlier protected-path activity and related records. It is not frozen authority and cannot by itself establish `YES`.
- When `YES`: keep the frozen capability intact, re-run its existing regression, and treat a real departure from the frozen scope as a Founder Gate (Workflow V1 §6.1 "修改冻结能力或公共合同"; ES-ENG-001 Founder Approval "Exception to a frozen baseline").
- Legacy / Grandfathered items: `docs/freezes/legacy-register/ES-LEGACY-REGISTER-001 Legacy Grandfathered Register V1.0 FINAL FROZEN.md` is the frozen source. They are protected current state, recorded honestly, and block only when shown to affect the task.

## 5. Builder autonomy

Pointer: Workflow V1 §4. The main agent owns progress to the next real Founder Gate.

- Not stop reasons: stage or batch numbers, ordinary test / type / build / lint failures fixable in scope, in-scope review findings, needing to read more, tool availability changes.
- An environment block is not a Founder Gate, but it is reported as "未验证" with the reason, never as PASS.
- Stay inside the authorized scope; check `git diff` as you go; no side refactors (AGENTS §3, §8).
