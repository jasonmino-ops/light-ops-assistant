# RC3 build and V727 installation evidence — 2026-11-23

Task: ES-DESKTOP-COMMERCIAL-INSTALLER-01. L3 installer/identity engineering; no docs-only exception. Existing autonomous engineering and precise RC3 frozen-signature authority apply. No commercial release authority.

## Immutable built candidate

- Product: `11b268d436da12015c97390dc38ab97230db3607`; Build: `8788de8c14b69d37e8c40eaf2b2c2118b6530eaa`.
- Trusted main after exact signed eight-path rules admission: `10c058f4b3ef07a49287fc34b92b14e7de021f4c`. Product branch was not merged or pushed.
- Installer: `/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.3/E-Shop-Desktop-Setup-0.3.0-rc.3-win-x64.exe`.
- SHA-256: `e00b391db1a1561e0765985864901b6ed608b6fc742b71b13ebfcf7e5410166b`; 310667817 bytes; INTERNAL TEST ONLY; Windows NotSigned, commercial signing NOT satisfied.
- Desktop ASAR `c2e8807213e8e4e04e9c2bdd280c38f6feb942169b37dc5730c84634dc9ac036`; EXE `e661f6883097a3aef4fbb62c02d7d3c92a21d54d9a139c496b39155ef9030447`.
- Provider 0.1.0/source `7785be145d5259991038d17839d322e2694e338c`; source/artifact/embedded comparisons recorded in results/RC3-COMPONENT-INTEGRITY.json.
- Add-on 0.1.0-commercial-rc.12/source `b692180349b60bf595aeaa6fd6e2fd757762690e`; installer `bf8f36baac4290a75045fdd91136cf74b5566af8f1b650107d79a48fab9f365f`; ASAR `e80dcc5cf5b735e5f7c296eab320ecac5c038a59b016eb067f8bc365611ce51b`.
- BUILD-MANIFEST SHA `683ad4b2cd7b8ee58b9c16d14a271ee55c170a1fa6271c4dc76e4d04a32df354`. Original installer, source bundle and checksum index preserved.

## Actual V727 result: FAIL / Exit20

- Target PC-20260119FZUI / V727 / 100.108.88.51, existing SID500 Administrator. Own private restricted Medium token; elevated=false, administrator deny-only, only ChangeNotify, HKLM write denied. This does not verify a genuine nonadministrator account.
- Old Desktop quit normally. Old Add-on exited via its actual File/Exit accessibility action; no force kill. K and M failed/unknown outcomes remain historical failures.
- Y normal original uninstaller: Exit0 but bounded 32.049-second test FAILED_OR_UNKNOWN. Later read-only AF independently observed both program directories/registrations absent, protected state unchanged. Exact cleanup completion time UNKNOWN; Y is not rewritten PASS.
- Actual RC3 installer Z resumed 2026-11-23T09:46:05.4325189Z, elapsed 36.292 seconds, native Exit20. Desktop first launch NOT EXECUTED. Add-on rc12 partially installed. Pending installer binding retained; no manual cleanup or blind retry.
- 10:02Z readback: Desktop absent, Add-on ASAR matches RC3 embedded component, no Desktop/Add-on processes. Existing Desktop credential and encrypted Print Child hashes unchanged; local ledger/outbox/endpoints/Add-on profile/journal absent. No authenticated app start/POS session/handoff validation occurred.
- Supabase bounded SELECT: V3_ACTIVE, foreign Owner unchanged, epoch1/stateVersion4744, 7 jobs/7PENDING. Physical outcomes UNKNOWN; no claim/report/clear/replay. No printer discovery/connection, printing, orders/payment/stock/config writes or Production deployment/migration.

## Confirmed defects and minimal successor scope

1. Candidate regression: shortcutLifecycle.parseRegistration accepts only current rc3 even when parsing preserved history. V727 contains 16 preserved RC2 events; read-only chain/decision/backup-hash verification is recorded in results/RC3-HISTORICAL-CHAIN-READONLY.json. The records include, including completed APPLIED removals; its rc2 registration is deterministically rejected before new prerequisite shortcuts. This is a confirmed blocker, not proof that no other helper failure exists. Keep historical bytes/backups/hash-chain and all identity/path checks. Permit exact known closed historical records only, without authorizing old active/pending ownership. Live registry acceptance stays current-version strict. Never delete historical records to pass.
2. Existing maintenance defect in rc11 and rc12: cold installer-upgrade parser assumes argv.slice(2), rejecting packaged [exe,flag] before single-instance forwarding. Synthetic source reproduction confirms parser defect; the earlier M native helper exit is not captured and is not asserted as its sole cause. Use exact packaged/development argument handling and the same strict parser for resident requests; reject extras/duplicates without stopping a live resident or invoking auth/polling.

Readiness: independent Codex phase2_binding_readiness_review PASS for this minimal L3 successor scope; no P1/P3 business/V3 semantics change. A new candidate requires new source/test review, exact component authorization and precise frozen successor signature. Old RC3 personal signature cannot be inherited. Current partial installation is preserved pending a legal recovery path.

## Test truth and remaining Gates

- Existing focused Desktop27/Add-on115, affected Desktop224, Foundation policies204 PASS; full Add-on713 PASS/1 existing SKIP/0FAIL.
- Original full Desktop: 620PASS/12FAIL/132pending. Nine legacy failures reproduced on baseline; dirty-state/parser/fixture findings have separate disposition, not blanket PASS. Clean legacy15:5PASS/9FAIL/1SKIP. CORE BLOCKED: unassigned tests/cashier-large-cart-query.test.cjs; no full CORE PASS.
- Source/static independent review is not native installation, actual Print Child recovery, POS session validation or physical print FIELD.
- FRONT USB/KITCHEN TCP physical FIELD NOT EXECUTED; cross-version overwrite, actual standard-user account and full rollback NOT VERIFIED. No Commercial READY, FIELD VERIFIED or CLOSED declaration.

Independent reviewers are authorized Codex channels, not Claude. No Diamond changes, Production deployment, database migration or formal Release. Latest exact main admission changed governance rules only. Obsidian synchronization tracked separately.
