# ES-RESOURCE-EFFICIENCY-01 — Engineering Candidate Review Brief (Round 2)

Level L3 (forbidden path + KHQR display + HTTP response + desktop auth write path).
Exception base `origin/main` e8b1580e1; candidate merged with `origin/main` 67434ac41 (governance-only tablet
release records). Production `5e0597b4` — Release Lineage CONTENT_SUBSET PASS. No schema, migration, deploy or main merge.

## Round 2 changes (Codex REQUEST CHANGES)

| Finding | Resolution | Commit |
|---|---|---|
| Withdraw P3 | `app/api/pos/session/update/route.ts` is byte-identical to origin/main again. `/current` active KHQR session returns only its own `session.khqrImageUrl` (no static fallback); `needsStoreImageForSession` is back to the original non-active-only condition. | a6b393ce6 |
| Duplicate lookup when no KHQR is configured | When the version lookup returns null, `/current` returns `storeKhqrImageUrl: null, storeKhqrVersion: null` without a second full lookup. Runtime test counts `merchantPaymentConfig.findFirst`: 2 calls (store + tenant), previously 4. | a6b393ce6 |
| CORE failures | The 4 failures (dine-in-m1-contract, cashier-realtime-integration, es-tray-device-print-contract, v3-reprint-recovery) also fail on a zero-diff branch cut from origin/main 67434ac41 and pass only on detached origin/main: the frozen-successor readers depend on branch identity. Candidate causation = NO. Registered as KTF-20261202-01..04 in `docs/change-gates/ES-PRINT-RC7-KNOWN-TEST-FAILURES.md` per its calibration rule (raw outputs + SHA-256, attribution, disposition RETAIN OPEN, review by 2026-12-09). origin/main 67434ac41 also merged into the candidate. | 24d8bd140, f02eeeba4 |
| Exception registration | Governance-only branch `codex/es-resource-efficiency-01-exception-registration` (d7f26ac32, on top of 67434ac41) adds only the exception JSON. Simulated with that commit as origin/main: Scope Guard `--task-id ES-RESOURCE-EFFICIENCY-01` → PASS; without task id → BLOCKED (expected). | d7f26ac32 |

## Retained changes

| # | Files | Change |
|---|---|---|
| P1 | `lib/merchant-config.ts`, `app/api/pos/session/current/route.ts`, `app/desktop/display/page.tsx` | Static KHQR version handshake. `findKhqrConfigVersion` uses the identical where/priority as `findKhqrConfig`, selecting only `id, updatedAt`. Matching `khqrV` → `storeKhqrImageUnchanged: true`, image omitted. Clients without `khqrV` get the previous fields. Display caches by version; forced full refresh every 10 min. |
| P2 | `lib/desktop-activation/auth.ts` | `lastSeenAt / tokenLastUsedAt` written at most once per 60 s per device (conditional `updateMany`). All revocation / expiry / tenant / store / subscription checks still run on every request; response values unchanged. |

## Measured results (local isolated PostgreSQL; baseline = origin/main code; same DB and scripts)

| Metric | Baseline | Candidate R2 |
|---|---:|---:|
| `/current` response per poll, idle | 120,736 B | 242 B |
| `/current` response per poll, active CASH | 121,102 B | 608 B |
| DB→app wire bytes per poll, idle | 122,378 B | 932 B |
| Polls carrying the image (of 200) | 200 | 0 |
| Config change visible on next poll | yes | yes |
| DesktopDevice row updates per 200 protected requests | 200 | 1 |
| WAL for those 200 requests | 56,264 B | 1,488 B |
| Revoked device rejected on next request | yes | yes |
| Pending KHQR PosSession: stored image / WAL per update | 120,022 B / 132,346 B | 120,022 B / 133,105 B (contract restored, same as baseline) |
| Browser `/desktop/display` steady poll (round 1, display page unchanged in R2) | — | 232 B |

`measure-candidate.json` `p3_wal_*` rows measure storage cost of the row shape only (direct Prisma upserts), not candidate code.

## Tests (round 2)

- `npm run build`: PASS.
- `tests/resource-efficiency-01/runtime.test.ts` (task-scoped real DB, `RESOURCE_EFFICIENCY_TEST_DATABASE=1`): PASS.
  Negative controls: FAILS on origin/main (no P1) and on round-1 candidate 798783a7a (duplicate lookup, 4 ≠ 2).
- `tests/desktop-activation-runtime.test.ts` (real DB): PASS.
- `tests/customer-display-session-current-static.test.ts` (asserts P3 withdrawal and update route unchanged): PASS.
- `npm run test:core` on f02eeeba4 (after registering KTF-20261202-01..04): Collected/Executed 110, Passed 106, Known 4, **New Failures 0, Blocking Reasons NONE**, exit 0 (`core-branch-context/candidate-core-summary.json`).

## Not changed (deliberately)

- `app/desktop/pos/UsbCustomerDisplayBridge.tsx` — LEG-DSP-001 contained legacy ("禁止扩展，仅安全修复").
- `app/api/cashier/display-session/route.ts` — Scope Guard forbidden.
- V3 Lease / batch cadence, batch retention, clean-start query, pending orders.

## Release readiness (R3, 2026-12-02)

See `release-readiness/FOUNDER-AUTHORIZATION-PACKAGE.md`: main 1f29aa5aa merged, build PASS, CORE New Failures 0, KTF independently confirmed VALID, Scope exception registration b7b7b53a0 pushed (simulated guard PASS), Release Lineage STRICT PASS vs production eb258e0f.
