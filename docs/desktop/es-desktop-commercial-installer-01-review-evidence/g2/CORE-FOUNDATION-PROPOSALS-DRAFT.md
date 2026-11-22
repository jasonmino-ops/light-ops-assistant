# G2 · CORE/Foundation minimal proposals — DRAFT ONLY

No runner, manifest, assertion or frozen admission code changed. Raw checks remain BLOCKED.

## Root discovery blocker

Fresh original runner audit: CORE104 + INTEGRATION24 =128 entries; discovered129; only unassigned file `tests/cashier-large-cart-query.test.cjs`. Test file, runner and both manifests are byte-identical to G1/trusted main.

Actual dependency classification matters: the file includes pure query-worker assertions but also connects to disposable loopback PostgreSQL127.0.0.1:56431, creates test databases from a template, seeds Prisma fixtures, and runs transaction paths. Therefore the minimal proposal is **INTEGRATION membership**, not adding a DB-dependent file to dependency-free CORE. G2 did not execute it or create/modify any database.

Proposed only: one existing-path entry in root-integration-tests.json, lane INTEGRATION, dependencyType identifying disposable local PostgreSQL/Prisma, evidence pointing to this test's integration fixture; expectedCount24→25, CORE104 unchanged, union129. Keep every test/fixture/assertion and all manifest-integrity/discovery checks. Review applicable integrity bindings and re-run the canonical original runner after separately authorized implementation; a count edit alone is not verification. Do not use production connection strings or treat local fixture availability as proven.

## Foundation historical exact-lineage blocker

Two original tests both fail in `release-foundation.mjs policy` before their intended version/successor assertions. Failed groups: main startup gate, Prisma, Payment, Scanner, cashier/customer/mobile business. Current main and G1 already fail identically. New clean G2 full run: same2failures; no new failures. Unchanged checker9paths proof and full raw report retained.

Old USB/Unified/DirectShift grants recognize restricted exact parent/merge graphs and bytes, not every descendant. Proposed only: a separately governed candidate-bound successor disposition with explicit5group path/digest/provenance mapping, trusted source/parent graph, reviewer, Founder record, validity and negative cases. Preserve old grants/closed records and unknown-future-byte rejection. Never allow currentHEAD or arbitrary descendant by default, delete a group, widen a blanket hash allowlist, or borrow NSIS/G2 approval for these groups.

Founder G2 explicitly requires separate formal signature for frozen admission-rule changes. No proposed checker text is activated here. Required original regression/guard runs remain necessary after any authorized correction; baseline reproduction is attribution only, not PASS or waiver.
