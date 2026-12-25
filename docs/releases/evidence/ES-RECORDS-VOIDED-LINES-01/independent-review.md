# ES-RECORDS-VOIDED-LINES-01 release candidate 2d776de50 — independent review (fresh-context, read-only)

Reviewer: a fresh-context Claude subagent that did not author the fix or the candidate; read-only git access to the repository, no edits, no npm. Reviewed on 2026-12-25 (UTC) before the release decision. Tool-neutral independent review semantics (E-Shop Engineering Skill V2.1.0 reviewer_mode); not an ES-ENG-001 Founder approval.

## 1. Shape checks (all PASS)
1. Parent of 2d776de50 is Production 8cedd77cd29b4ecffba6faaf0d549e15e13da4bd.
2. Commit message carries `(cherry picked from commit a7ac81a8065d7a48a3a05958ce4d476f124872e1)`.
3. `git diff --stat 8cedd77cd 2d776de50`: `app/api/orders/[orderNo]/route.ts` (+7/-3) and `app/records/page.tsx` (+11); 2 files, 18 insertions, 3 deletions.
4. `git diff a7ac81a^ a7ac81a` and `git diff 8cedd77cd 2d776de50` are the same patch (diff of the two diffs is empty).
5. Both files at 2d776de50 are blob-identical to origin/main; a7ac81a is an ancestor of origin/main.
6. No change under prisma, lib, app/api/records, app/api/sales, app/dine-in, app/cashier.
7. The release tree's `/api/records` list already returns `status` per item (app/api/records/route.ts:303, identical on 8cedd77cd and the candidate), so the page-side filter has its input.

## 2. Semantic review
Void semantics confirmed in lib/dine-in/commands.ts on the candidate tree: a full-line void sets `status: 'CANCELLED'` and keeps quantity/lineAmount/diningBatchId/orderNo; a partial void shrinks quantity/lineAmount and stays PENDING_PAYMENT; only PENDING_PAYMENT lines can be voided; settlement turns PENDING_PAYMENT into COMPLETED and leaves CANCELLED rows; the dine-in bill counts only PENDING_PAYMENT SALE lines. The fix therefore aligns /records and GET /api/orders/[orderNo] with the bill.

No P0 / P1.

- P2-1 (pre-existing, not a regression): on /records the OrderCard derives "pending" from paymentMethod/paymentStatus, not from `status`, so a fully voided, still-open meal is still listed as 待收款 with a collect button; "fully voided shows as cancelled" holds in the detail sheet's `saleStatus`. Same before and after the fix; the collect path (lib/cloud-deferred-http.ts) is limited to rows with `diningBatchId: null`, so dine-in rows cannot be settled from there. No money risk.
- P2-2 (pre-existing): the list-side `liveDiningMeals` set is computed from the already loaded pages; unsettled meals are paged per row, so if the first page holds only voided rows of a meal the group briefly shows the voided total until "load more" fetches the live rows, then self-corrects. Cross-page splitting existed before the fix.
- P2-3 (pre-existing): the list-side filter needs `diningMealId`, which /api/records only emits when `canReadDiningHistory`; the desktop records view that falls back to STORE_CODE authorization has no meal grouping and keeps summing voided rows (existing degraded view). The detail-endpoint fix still applies there.

Confirmed unaffected: non-dining / retail / desktop cashier orders (no diningBatchId / diningMealId), REFUND rows (`saleType === 'SALE'` guard; refundAmount still computed from all rows), fully voided meals (rows kept; `billRows = liveRows.length > 0 ? liveRows : records`; `saleStatus` CANCELLED), `billRows` never empty (empty `records` already returns on the CustomerOrder branch), `diningDetailProjection` still receives all rows so settled-meal projection and `settlementMismatch` are unchanged, TypeScript shape unchanged.

## 3. Verdict
VERDICT: PASS — 2d776de50 is the exact single cherry-pick of a7ac81a onto 8cedd77cd; it only excludes whole-line voided dine-in dishes (SALE + CANCELLED + meal present) at the read/display layer, consistent with the void write semantics and the dine-in bill; zero impact on retail, refunds, desktop cashier, settlement and database; the three P2 items are pre-fix behaviour, not regressions of this release.
