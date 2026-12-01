# ES-RESOURCE-EFFICIENCY-01 measurement evidence

Environment: local isolated PostgreSQL 18.3 (scratch cluster, schema via `prisma db push`), synthetic tenant/store data only.
Baseline = `origin/main` e8b1580e1 code (`git archive`), Candidate = this branch. Same DB, same scripts.

- `scripts/proxy.mjs` counts PostgreSQL wire bytes (DB→app / app→DB).
- `scripts/measure.ts` 200 polls of `GET /api/pos/session/current` (idle, active CASH), config-change freshness,
  200 protected desktop requests (`getDesktopDeviceContext(updateLastSeen)`), WAL per PosSession upsert shape.
  DesktopDevice row updates are counted by a local-only AFTER UPDATE trigger; WAL by `pg_current_wal_lsn()` diff.
- `scripts/p3-route.ts` real `POST /api/pos/session/update` → `GET /api/pos/session/current` round trip.
- `browser-display-check.json` real `/desktop/display` page in a browser (Resource Timing).

Absolute numbers are local measurements (PG18, synthetic 120 KB inline image = audit average); production PG17 values
will differ in absolute size, not in the removed duplication.

To re-run: copy `scripts/*.ts.txt` to a scratch folder as `.ts`, symlink the repo `node_modules` next to them, start
`proxy.mjs <counterFile>` (55433 → 55432), then `tsx measure.ts <LABEL> <repoRoot> <counterFile>` and
`tsx p3-route.ts <LABEL> <repoRoot>` with `DATABASE_URL`, `NODE_ENV=development` and desktop test secrets set.
Run once with repoRoot = candidate checkout and once with an `origin/main` export to reproduce both columns.
