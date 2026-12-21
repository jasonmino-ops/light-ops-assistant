# Recovery plan — ES-RELEASE-MANAGEMENT-01-P2-CLOUD (preparation; nothing executed)

## Ordering constraint (hard)
**Migration before deploy.** Prisma Client selects every scalar column of `DesktopDevice`; if the candidate code is deployed before the four columns exist, every DesktopDevice read without an explicit `select` fails: Desktop verify/status (`lib/desktop-activation/auth.ts`), activation (`lib/desktop-activation/service.ts`), POS session (`app/api/pos-session/desktop`), print-relay device auth (`lib/es-tray-relay/device-auth.ts`), native-inventory desktop operator, `app/api/desktop/devices` and revoke, v3 print control plane, diamond recovery controller. In practice nearly all Desktop auth, activation, print-relay and POS-session paths would return 5xx until the migration runs. Old (current Production) code never reads or writes the new columns, so a migrated database with old code is safe in both directions.

## Execution order (each step a separate Founder authorization)
1. `DATABASE_URL=$DIRECT_URL prisma migrate deploy` from a checkout of release candidate `8cedd77cd29b4ecffba6faaf0d549e15e13da4bd` (or of main; the pending migration is only 20261205120000_es_release_management_01_p2_desktop_device_version). Expected output: exactly one migration applied. The ADD COLUMN is catalog-only but takes a brief ACCESS EXCLUSIVE lock on DesktopDevice (high-frequency lastSeenAt updates): run at low traffic. Verification: `prisma migrate status` → up to date; `information_schema.columns` shows four nullable columns on `DesktopDevice`.
2. Fast-forward `release` from `d43e83f51` to `8cedd77cd29b4ecffba6faaf0d549e15e13da4bd` through the protected selective-release process (validator PASS on the registered record). Vercel deploys Production.
3. Post-deploy checks (read-only): `GET /api/version` → `releaseId = ES-RELEASE-MANAGEMENT-01-P2-CLOUD`, `webSha = 8cedd77cd29b4ecffba6faaf0d549e15e13da4bd`, `components.desktop.rc = null`; `/ops/device-center` loads (ops role) and shows UNKNOWN versions until a Desktop with version headers reports; Desktop verify/status requests keep returning 200 for existing devices (no header → no write).
4. Resolve `deploymentId` / `productionSha` in the release record; closure lineage gate on the new Production SHA (expected STRICT or CONTENT_SUBSET PASS because `8cedd77cd29b4ecffba6faaf0d549e15e13da4bd` is connected to main by `021cc0c93cf3ffe0fafd55c9d9e65930371b86e3`).

## Rollback
- **Web**: redeploy / promote the previous Production deployment (`d43e83f51`). No code path in the old build touches the new columns.
- **Database**: keep the four nullable columns; no DROP. If a drop is ever required it is a separate authorized migration (`ALTER TABLE "DesktopDevice" DROP COLUMN ...`), never part of the rollback.
- **Desktop**: no Desktop release is part of this change; `components.desktop.rc` stays null so no store downloads anything.

## Store impact
No cashier, payment, printing or local-data path changes. The only runtime behavioural change is an extra conditional field set on the existing verify/status UPDATE when a Desktop sends version headers (none of the running store Desktops do yet).
