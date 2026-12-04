# E-Shop Engineering Skill V2 — Execution Model

Release status: **V2.1.0 — accepted canonical execution reference**. This file is part of the release and does not modify Level 0 governance.

Authority-term note: where ES-ENG-001 requires **CLAUDE REVIEW**, this Candidate preserves that Level 0 wording. Its tool-neutral independent-review explanation is a Candidate interpretation only; it is an unresolved authority tension, not a renamed authority or a requirement that the reviewer be Claude.

This is a supporting reference for the in-place evolution of `e-shop-engineering`. It is subordinate to ES-GOV-001, ES-ENG-001, Workflow V1, AGENTS.md, Scope Guard, Release Lineage, Freeze/Acceptance records and Founder decisions. It reduces coordination friction only; it never lowers a gate or grants permission.

## 1. Node model

Every routed task proceeds through three kinds of nodes:

| Node | Meaning | Default behavior |
|---|---|---|
| AUTONOMOUS | Read-only inspection, local tests, baseline comparison, evidence assembly, review preparation, documentation draft, or an already-authorized in-scope implementation step | Continue automatically |
| CHECKPOINT | A material finding or completed phase that should be visible to Founder | Report, then continue automatically if the next action remains authorized |
| HARD GATE | A real authority, safety, security, irreversible-state, physical-truth or human-judgment boundary | Stop before the action and request/apply the governing approval |

Checkpoint template:

```text
CHECKPOINT n/N
Completed: ...
Evidence: ...
New finding: ...
Next action: ...
Founder action: NONE
Continuing automatically: YES
```

The agent must not pause merely because a test passed, a readiness item passed, a manifest was generated, a read-only investigation ended, or a review package is ready. It must pause at a hard gate even if the rest of the task is complete.

## 2. Hard-gate set

The following remain hard gates unless a higher-authority record explicitly changes them:

- Production migration, schema/data write, deploy/promote, rollback or traffic/config/credential mutation;
- irreversible data disposition, destructive real-device mutation, or any action whose physical effect cannot be recovered;
- expansion beyond exact-path authorization, frozen scope or an approved task boundary;
- new P0/P1, safety failure, security boundary change or unresolved physical-output truth requiring disposition;
- start of FORMAL FIELD or any real order / physical printer action;
- merge to `main`, governance closure where the authoritative process requires approval, or a new release candidate;
- any action requiring a Founder-only physical observation or irreplaceable human judgment.

The model does not turn an ordinary test failure into a hard gate. Classify it as candidate regression, stale expectation/fixture, harness/environment debt, or trusted-baseline failure, with evidence.

## 3. Autonomy order and Founder interface

Use the least-friction authorized channel in this order:

1. direct local agent inspection and commands;
2. SSH, Tailscale, MCP, platform API or existing read-only connector;
3. a hash-guarded helper for a narrowly authorized root action;
4. one short, explicit Founder action when the agent cannot safely obtain the required privilege;
5. manual multi-command investigation only as a last resort.

Founder supplies goals, boundaries, hard-gate decisions, physical observation and non-delegable judgment. Founder is not the routine operator for hashes, logs, SSH, PowerShell, health checks, database read-only queries or evidence assembly when the agent has an authorized path.

## 4. Architecture before diagnostics

Before issuing component-specific diagnostics, establish the real execution chain:

```text
business fact → authoritative state → renderer/worker → transport/bridge → physical executor → physical effect
```

Record who produces the business fact, who owns the authoritative state, which component renders, which transport carries the payload, which component performs the physical effect, and which host/device/store identity is bound. Reuse the last trusted FIELD architecture before proposing a local model.

For the H5 baseline this means:

```text
H5 → Ubuntu Renderer → CLOUD_H5 / RAW_BYTES → V3 → V727 Desktop/V3 bridge
→ RAW TCP → FRONT 192.168.18.53:9100 / KITCHEN 192.168.18.229:9100
```

Ubuntu having no CUPS is expected in this architecture. V727 RAW TCP readiness is not inferred from Windows printer-driver inventory. Local First and Network/V3 delivery are separate lifecycles that share the final IP/TCP effect boundary.

## 5. FIELD effect-boundary trace

After a FIELD failure, create a bounded trace before changing code or retrying:

```text
business fact
  → intent/purpose
  → render payload
  → V3 print job
  → claim/lease/ownerEpoch
  → execution
  → effect boundary (CROSSED / FAILED_NOT_CROSSED / CROSSING_UNKNOWN)
  → physical result
  → ACK/result/completedAt
```

The candidate must show that its change reaches the actual failed boundary. Unit-test green alone is insufficient. `CROSSING_UNKNOWN` is physical-output uncertainty and remains fail-closed; it is not evidence of `FAILED_NOT_CROSSED`, and it is never an automatic retry authorization.

## 6. Candidate closure matrix

For a release or closure candidate, report both comparisons:

| Comparison | Question |
|---|---|
| Parent-relative | What changed from the candidate's direct parent? |
| Baseline-relative | What changed from trusted `origin/main` / the approved baseline, and which known failures are candidate-attributable? |

The closure matrix must classify raw test truth as:

```text
RAW SUITE = X/Y PASS
TRUSTED BASELINE = X/Y PASS
CANDIDATE REGRESSION = N
CORRECTED REQUIRED BEHAVIOR = PASS/FAIL
PRE-EXISTING TEST/HARNESS DEBT = OPEN/CLOSED
```

Never convert a raw non-green suite into a false 100% result. Corrected fixtures may establish required behavior, but they do not erase pre-existing debt.

## 7. Product Candidate and Governance Head

Keep two identities when governance-only work is involved:

- **Product Candidate SHA** binds product/runtime bytes, tests, manifest, Claude review, Production deployment and FIELD evidence.
- **Governance Head SHA** binds authorization, evidence, merge, freeze and closure records.

A governance-only descendant is acceptable only when the non-governance product diff is provably zero. It does not automatically invalidate the Product Candidate, manifest, Claude review or FIELD evidence. Conversely, any runtime-semantic diff requires re-evaluation and cannot inherit FIELD evidence by assertion.

## 8. Authorization Bootstrap Lane

When Scope Guard requires an active exact-path exception:

```text
Founder approval → governance-only ACTIVE authorization bootstrap
→ trusted main / clean authorized branch
→ exact-path implementation → Scope Guard → candidate/review/release
```

Never resurrect a CLOSED exception, edit a trusted record merely to satisfy a dirty worktree, create duplicate ACTIVE authorizations, or use a working-tree exception as authority. The bootstrap commit contains governance only; product content is formed afterward in the authorized branch.

## 9. Quarantine and physical truth

Use this disposition sequence for historical or ambiguous work:

```text
inspect → classify → quarantine/disposition → recover/retry only if safe → audit
```

Unknown physical output is not success, not `NOT_CROSSED`, not permission to replay, and not permission to delete. Quarantine is a formal, CAS-guarded, auditable state that preserves order/payment identity, timestamps, attempts and history. Before a renderer release, confirm `unexpected claimable historical effects = 0`.

If a job is `CROSSED` or `CROSSING_UNKNOWN`, do not silently supersede or retry it. A `FAILED_NOT_CROSSED` job can enter the existing safe-retry evaluation only with the required identity and fence. A quarantine action must not fabricate ACK, result, effect boundary or completion.

## 10. Target-host gate

Before installer or Desktop/V3 upgrade, establish machine-level identity, not only store or heartbeat identity:

```text
hostname + manufacturer/model + machine/system UUID + Tailscale identity/IP
→ expected DesktopDevice/store binding
→ TARGET HOST VERIFIED
```

An installer hash, endpoint configuration or DesktopDevice record alone does not prove that the artifact was installed on the intended physical host.

## 11. FIELD evidence contract

FIELD is verified only when physical and terminal system evidence agree:

- physical output count and role are observed on the real device;
- each expected job has terminal `completedAt`, result and effect-boundary evidence;
- payment truth is independently correct;
- duplicate = 0 and cross-role = 0;
- no unexpected active lease, pending job or historical claim remains.

Physical PASS without terminal truth is incomplete. Terminal PASS without physical observation is not FIELD. A mismatch keeps FIELD OPEN.

## 12. Closure preflight

Before closure, reconcile:

1. Production identity and deployment evidence;
2. Product Candidate ancestry and manifest;
3. final `origin/main` descendant/semantic equivalence;
4. Scope Guard and STRICT Release Lineage;
5. required focused/core/DB/integration verification;
6. FIELD physical + terminal evidence;
7. exception state and governance head;
8. known engineering debt.

If final main runtime semantics differ from the FIELD-verified Product Candidate, do not carry forward FIELD evidence. If only governance files differ and zero non-governance product diff is proven, keep the dual-SHA binding explicit.

## 13. H5 retrospective replay

Replay the closed H5 task against V2 and record expected outcomes:

| Scenario | Required V2 behavior |
|---|---|
| `3746f416` | Blocked: application-layer three-ticket semantics were wrong. |
| `71af466b` | Blocked: store/role-wide unsettled-claim barrier and adapter lifecycle were unsafe. |
| `#0002` | Fail closed; quarantine/disposition before any possible physical action; no replay/ACK/delete/print. |
| Production deployment | Still a Founder hard gate; V2 never self-authorizes it. |
| FORMAL FIELD | Still a Founder/real-world gate; V2 never substitutes local evidence. |
| Routine RO investigation | Continue by default; checkpoints do not pause the task. |
| Manual hash/log/SSH work | Prefer agent-controlled authorized access or one short helper action. |
| Candidate/governance cycle | Use dual SHA and authorization bootstrap; never conflate evidence with authority. |

Any replay showing a lowered safety gate, automatic retry over unknown physical truth, Founder bypass, Scope Guard bypass, or Production mutation is V2 FAIL.
