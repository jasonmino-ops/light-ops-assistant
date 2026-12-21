# Evidence — ES-RELEASE-MANAGEMENT-01-P2-CLOUD (selective release preparation, 2026-12-21)

| File | What it proves |
|---|---|
| founder-preparation-instruction.txt | Founder authorization text for preparation (no migration / release / store upgrade) |
| dependency-check.md | Eight product paths: Production bytes == pre-P2 main bytes, main bytes == #149, no later change; hidden-dependency review; overlap report reading |
| selective-rehearsal.log | `check-selective-release.sh` PASS in a scratch clone whose trusted main is this branch (record + admission registered, release ref 8cedd77cd29b4ecffba6faaf0d549e15e13da4bd) |
| migration-baseline-replay.log | Isolated PostgreSQL 17 built from the release-branch migration set as a non-superuser owner: 84 migrations applied (Production-equivalent) |
| migration-p2-out-of-order.log | `prisma migrate deploy` applies only 20261205120000_es_release_management_01_p2_desktop_device_version after the later 20261213/20261214 migrations; status up to date; `migrate diff` empty; four nullable columns |
| candidate-build.log | `npm run build` on the candidate tree: exit 0, `/api/ops/desktop-devices` and `/ops/device-center` emitted |
| candidate-tests.log | api-version ok; ops-desktop-devices-auth PASS; desktop-activation-runtime real-DB suite passed (incl. change-only version write) |
| recovery-plan.md | Migration-before-deploy ordering, execution order, post-deploy checks, rollback (redeploy d43e83f51, keep columns) |
| production-migration-founder-authorization.txt | Founder authorization (2026-12-22) for this migration only |
| production-migration-prechecks.log | Read-only pre-checks: baseline, migrate status (incl. DB-only Diamond migration assessment), structural diff, timeout mechanism tests, low-traffic window |
| production-migration-apply.log | The exact transactional apply (lock_timeout 5s / statement_timeout 60s) and migrate resolve --applied, 17:18:07–17:18:11Z |
| production-migration-verify.log | Post-apply: migrate status up to date, diffs vs candidate and vs Production schema, columns, migration row, heartbeat/sales/payment probes |
| production-web-health.log | Production endpoints 200 after apply; Vercel runtime errors unchanged |
| release-execution.log | Founder release authorization, pre-release gates on real main, window, protected App status (run 50860688480), release fast-forward, Vercel deployment dpl_86oagGV8 |
| post-release-verification.log | Version on both hosts, pages and auth boundaries, Desktop endpoints, heartbeat/version DB probe, runtime errors, lineage after release |
| founder-handover-ruling.txt | Founder 2026-12-22 ruling: P2-CLOUD release stage closed, P2 FIELD pending, RC5 sole Desktop line, handover to Desktop Owner |
| independent-review.md | Fresh-context read-only independent review (2026-12-21): ADMISSIBLE, 0 blocking, 9 non-blocking findings; items 2–6 fixed in this directory |

Commits: Production-bound base `57cca5b23c7aa081264b142736a844053eab14c4` → exact source `4edf288ff201762a0fde12bc8d7a92ad85336319` → release projection `8cedd77cd29b4ecffba6faaf0d549e15e13da4bd` (tree 7fc3f7476); connect merge on main `021cc0c93cf3ffe0fafd55c9d9e65930371b86e3`.
