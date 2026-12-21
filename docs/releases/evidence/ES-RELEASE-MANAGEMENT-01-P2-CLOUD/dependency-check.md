# Dependency check — ES-RELEASE-MANAGEMENT-01-P2-CLOUD

Date: 2026-12-21. Production: `d43e83f5178950b93f7f138bfe73225379bdb0f6` (origin/release). Trusted main at check: `1c36a2543` (after PR #161).

## Selected content
P2 cloud product paths from PR #148 (schema + migration) and PR #149 (code), eight paths:

| Path | Status vs Production | Bytes equal main (#149) | Changed on main after #149 |
|---|---|---|---|
| prisma/schema.prisma | M (+6 lines: four nullable columns) | yes | yes, by settlement/floorplan commits (e5c9210c5, 0ad132183, 1cf008059) that are already in Production via their own selective releases; patch-id of `git diff d43e83f51 origin/main -- prisma/schema.prisma` == patch-id of the P2 schema hunk (dd093408b) |
| prisma/migrations/20261205120000_es_release_management_01_p2_desktop_device_version/migration.sql | A | yes | no |
| app/api/ops/desktop-devices/route.ts | A | yes | no |
| app/ops/device-center/page.tsx | A | yes | no |
| app/ops/page.tsx | M (+2) | yes | no |
| lib/desktop-activation/auth.ts | M | yes | no |
| lib/ops-desktop-devices.ts | A | yes | no |
| lib/release/current-release.json | M | yes | no |

Excluded (stay on main): tests/desktop-activation-runtime.test.ts, tests/ops-desktop-devices-auth.test.ts, scripts/test/manifests/root-core-tests.json, baseline-register doc, 09/README docs.

## Pre-image equality
For every modified path except `prisma/schema.prisma` the Production blob equals the pre-P2 main blob. For `prisma/schema.prisma` the Production blob (66898b28) differs from the pre-P2 main blob (a2ce3c66) because the settlement and floorplan schema changes reached Production through their own selective releases; the Production↔main difference on that path is exactly the P2 hunk (patch-id equal). The Production-bound base `57cca5b23c7aa081264b142736a844053eab14c4` sets the eight paths to Production bytes on top of main; the exact source `4edf288ff201762a0fde12bc8d7a92ad85336319` (single parent) carries the P2 delta; the cherry-pick -x onto origin/release gives `8cedd77cd29b4ecffba6faaf0d549e15e13da4bd`. `git diff` of source and projection are identical (patch-id equal, diff-of-diffs empty).

## Hidden dependencies
- `lib/desktop-activation/auth.ts` P2 delta only adds header parsing and a conditional patch to the existing `prisma.desktopDevice.update`; it does not reference any main-only module.
- `app/api/ops/desktop-devices/route.ts`, `lib/ops-desktop-devices.ts`, `app/ops/device-center/page.tsx` import only modules that exist identically on Production (verified by building the candidate tree: `candidate-build.log`, exit 0, routes `/api/ops/desktop-devices` and `/ops/device-center` emitted).
- `lib/release/current-release.json`: releaseId `ES-RELEASE-MANAGEMENT-01-P2-CLOUD`; `components`/`min`/`paused` unchanged, so `GET /api/version` keeps `components.desktop.rc = null` and no Desktop updater will download anything after this release.
- Schema: the P2 migration adds four nullable columns only; it is independent of the later Production migrations 20261213 (settlement) and 20261214 (floorplan). Out-of-order application verified in `migration-p2-out-of-order.log`.

## Overlap report (validator INFORMATIONAL)
The validator lists trusted-main commits touching the same paths; all are the P2 commits themselves (dd093408b, 26286e256, c74823447, …) or older history already in Production (app/ops/page.tsx edits, P1 current-release edits, settlement/floorplan schema edits). No main-only commit after #149 touches a selected path other than the schema.prisma settlement/floorplan hunks already in Production.
