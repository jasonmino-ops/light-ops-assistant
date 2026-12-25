# ES-DINE-IN-TABLE-TRANSFER-01 — independent review (fresh-context, read-only)

- **Reviewer:** a fresh-context Claude subagent that did not author the change.
- **Access:** read-only git (show, diff, ls-tree, blob sha256). The reviewer edited nothing.
- **Tests the reviewer ran:**
  - `node --import tsx --test tests/dine-in-m1-contract.test.ts`: 28/28
  - `node --test scripts/test/fnb-frozen-continuity.test.cjs`: 6/6
- **Not run:** the PostgreSQL DB tests and the Playwright spec. They were read only.
- **Reviewed:** 2026-12-26 (UTC), candidate df1172d5a, base 13177f3a7. The tree is e888a144, which is identical to the tree of the release source 1b052a698.
- **Status:** tool-neutral independent review semantics (E-Shop Engineering Skill V2.1.0, reviewer_mode). This is not a Founder approval.

## Shape checks (all PASS)
1. **Paths.** The diff touches exactly 15 paths, identical to `authorizedPaths` in the exception on the registration branch.
2. **Hashes.** All 15 `authorizedPathSha256` values equal the sha256 of the candidate blobs. The tree e888a1447 equals `candidateTree`.
3. **Successor record.** All 6 `predecessorSha256` values equal the base bytes, and all 6 `successorSha256` values equal the candidate bytes.
4. **Prohibited paths.** None is touched: prisma, lib/tablet, lib/dine-in/i18n.ts, app/cashier, app/api/orders, app/api/sales, desktop, print plane, docs/change-gates, scripts/guards. There is no schema or migration change.
5. **commands.ts.** The only change is that `transferMeal` is appended after `voidMeal` (lines 2300–2419). No existing command is edited.
6. **page.tsx and DiningMealBill.tsx.** Changes are additions only. The checkout, settle, print, void, pre-bill and tablet handlers are unchanged.
7. **Gate and blockers.** The route uses `requireRecoveryGate`, like its sibling routes. The new-business blockers are checked inside the command, after the replay lookup.
8. **Governance.** The changes only add hop 3. No assertion was removed and no condition was loosened for hops 1–2.
9. **Main sync.** The new main commits (up to 038e0ad4) touch none of the 15 files, so the sync leaves the sealed hashes unchanged.

## Semantic review

**Command order.**
- The meal is locked `FOR UPDATE`, scoped by tenant and store.
- Replay lookup runs next, then `requireNewBusiness`.
- Then, in order: OPEN only, `requireUnreserved`, version check, same-table check.
- Then the settlement advisory lock and the external payment / COMPLETED check.
- Both tables are locked in id order, `FOR UPDATE` and scoped.
- Then: active target, target free of OPEN or PAID meals, no PENDING tablet submission on either table, and acknowledgement of any UNKNOWN kitchen notice.

**The write.**
- Exactly one `diningMeal.update` (`tableId`, `version+1`), plus one audit row.
- No sale, batch, payment, print or tablet row is written.

**Free-table race.**
- Inserts need FK KEY SHARE on the table row, and the transfer holds FOR UPDATE on it.
- The partial unique index is the backstop: P2002 is retried, and the retry returns TABLE_OCCUPIED.
- No new deadlock cycle.
- Tablet acceptance after a move fails closed (`acceptance.ts:89/94`).

**Replay.**
- Same key with the same digest returns the stored result and writes nothing.
- A key reused with a different digest gets `REQUEST_KEY_REUSED`.
- Concurrent identical requests are serialized by the meal lock.

**UI.**
- Only free tables are offered, and the server re-checks.
- One key per dialog; an unknown result is retried with the same request.
- Confirm is disabled while submitting, while checkout is locked, offline, or while an UNKNOWN notice is unacknowledged.
- The page refreshes after success. A refusal goes through `afterRefusal`.
- zh, en and km wording is complete.

**history.ts (lines 121–185).**
- Only meals that were transferred read their label from the latest `DINE_IN_TABLE_TRANSFER` log, and only when that log names the current table (Founder decision D6).
- Meals that were never moved behave as before.

**Governance files.**
- The per-step `product` map generalises the old cashier pair.
- The moved-outside-merge check is now per path. This is equivalent or stricter.
- The open-step allowance is limited to the hop's own paths, which is stricter: the cashier page cannot ride along.
- New negative unit cases cover hop 3.

## Findings
No P0 / P1.

- **P2 — replay lookup across meals.** The replay lookup does not filter by `targetId`. If one key is reused on two meals at the same time, a later retry may get `REQUEST_KEY_REUSED`. Only a client that reuses keys can trigger this; the UI generates a UUID per dialog. No data corruption.
- **P2 — lost choice on refusal.** On a refusal the dialog closes and the chosen table and acknowledgement are lost. This fails safe and costs one extra click.
- **P2 — offline retry.** The unknown-phase retry button is not disabled while offline. Harmless.
- **P2 — deadlocks not retried (pre-existing).** `transact()` does not retry 40P01 deadlocks, so a deadlock would surface as a 500. No new lock cycle was found.
- **P2 — stale rollback target.** The design doc names Production 8cedd77cd as the rollback target. The release registration must name the current Production (2d776de50) instead.

## Verdict
VERDICT: PASS. The candidate matches the Founder-approved exception exactly:
- the command is correctly scoped, ordered, serialized and replay-safe;
- only `tableId` and `version`, plus one audit row, are written;
- the UI is safe;
- the one change outside the transfer path is justified;
- the governance edits do not weaken hops 1–2.

The P2 items do not block merge.
