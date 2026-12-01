# ES-RESOURCE-EFFICIENCY-01 — Engineering Candidate Review Brief

Level L3 (forbidden path + KHQR display + HTTP response + desktop auth write path). Base `origin/main` e8b1580e1,
Production `5e0597b4` (Release Lineage CONTENT_SUBSET PASS). No schema, migration, deploy, merge or production data.

## Changes

| # | Files | Change |
|---|---|---|
| P1 | `lib/merchant-config.ts`, `app/api/pos/session/current/route.ts`, `app/desktop/display/page.tsx` | Static KHQR version handshake. `findKhqrConfigVersion` uses the identical where/priority as `findKhqrConfig` but selects only `id, updatedAt`. Response adds `storeKhqrVersion`; when the client sends a matching `khqrV`, `storeKhqrImageUrl` is omitted and `storeKhqrImageUnchanged: true` is returned. Clients without `khqrV` get exactly the previous fields. The display caches the image by version and forces a full refresh every 10 min. |
| P2 | `lib/desktop-activation/auth.ts` | `lastSeenAt / tokenLastUsedAt` written at most once per 60 s per device via conditional `updateMany`. Every revocation / expiry / tenant / store / subscription check still runs on every request. Response values unchanged. |
| P3 | `app/api/pos/session/update/route.ts`, `app/api/pos/session/current/route.ts` | When the phone mirrors a KHQR image byte-identical to the store's current static code, PosSession stores `null` instead of a second copy. `/current` falls back to the same static code, so `session.khqrImageUrl` returned to clients is unchanged. Different images are stored as before. |

Governance: `docs/change-gates/exceptions/ES-RESOURCE-EFFICIENCY-01.json` (exact display page digest, Founder statement quoted).

## Measured results (local isolated PostgreSQL; baseline = origin/main code, same DB and scripts)

| Metric | Baseline | Candidate |
|---|---:|---:|
| `/current` response per poll, idle | 120,736 B | 242 B |
| `/current` response per poll, active CASH | 121,102 B | 608 B |
| DB→app wire bytes per poll, idle | 122,378 B | 932 B |
| Polls carrying the image (of 200) | 200 | 0 |
| Config change visible on next poll | yes | yes |
| DesktopDevice row updates per 200 protected requests | 200 | 1 |
| WAL for those 200 requests | 56,264 B | 1,456 B |
| Revoked device rejected on next request | yes | yes |
| WAL per KHQR PosSession update (route level) | 132,346 B | 587 B |
| Stored PosSession image copy | 120,022 B | 0 B |
| `session.khqrImageUrl` returned by `/current` | static code | static code (identical) |
| Browser `/desktop/display` steady poll | — | 232 B (first load 120,246 B) |
| Browser: new config shown after change | — | 508 ms |

## Reviewer focus

1. P1 version equality: `id:updatedAt`; all MerchantPaymentConfig writers are Prisma (`app/api/webhook/merchant/route.ts`), so `@updatedAt` advances. Out-of-band SQL edits are bounded by the 10-min forced refresh.
2. P1 `needsStoreImageForSession` forces a full config read whenever a KHQR session has no stored image, so the fallback is always the current static code.
3. P3 edge: if the store replaces its static code mid-payment, the display shows the new code (previously the old copy). Same as the persistent static panel already does.
4. P2: no authorization result is cached; only the activity timestamp write is throttled. Readers of `lastSeenAt`: `app/api/desktop/devices/route.ts` (display only).

## Not changed (deliberately)

- `app/desktop/pos/UsbCustomerDisplayBridge.tsx` — LEG-DSP-001 contained legacy ("禁止扩展，仅安全修复").
- `app/api/cashier/display-session/route.ts` — Scope Guard forbidden (`app/api/cashier`); still writes its own image copy.
- V3 Lease / batch cadence, batch retention, clean-start query, pending orders — retained or deferred per the route review.

## Tests

- `npm run build`: PASS.
- `tests/resource-efficiency-01/runtime.test.ts` (task-scoped, real DB, `RESOURCE_EFFICIENCY_TEST_DATABASE=1`): PASS on candidate, FAILS on origin/main (negative control).
- `tests/desktop-activation-runtime.test.ts` (real DB): PASS.
- Updated `tests/customer-display-session-current-static.test.ts` and the related display/activation static tests: PASS.
- `npm run test:core`: see final report. 4 failures reproduce identically on a clean origin/main worktree:
  dine-in-m1-contract, cashier-realtime-integration, es-tray-device-print-contract, v3-reprint-recovery.
