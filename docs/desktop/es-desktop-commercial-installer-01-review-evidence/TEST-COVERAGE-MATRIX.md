# Test truth

| Check | Actual result |
|---|---|
| Desktop focused + security | 88/88 PASS |
| Add-on focused identity/entry | 42/42 PASS |
| Desktop full candidate | 456 PASS / 2 FAIL / 1 SKIP, 459 total |
| Desktop clean trusted main | 404 PASS / 2 FAIL / 1 SKIP, 407 total |
| Add-on full candidate, localhost allowed | 671 PASS / 0 FAIL / 1 SKIP, 672 total |
| Add-on full trusted main, localhost allowed | 663 PASS / 4 FAIL / 1 SKIP, 668 total |
| V2 frozen invariant groups | 3/3 PASS |
| Existing cloud Print Child lifecycle regression | PASS with fakeDb; no live database |
| Root CORE candidate and baseline | BLOCKED before execution: unassigned existing `tests/cashier-large-cart-query.test.cjs` |
| Native Windows lifecycle / physical FIELD / signed installer | NOT RUN / BLOCKED |

The two Desktop failures have the same assertion identities and frozen-boundary diagnostic on baseline and candidate. No new Desktop failure; raw suite stays BLOCKED. The four baseline Add-on failures were the extracted main-process fixture missing `managedPrintChild`; it now supplies the actual state and adds a negative capability check. No assertions were deleted. Initial sandbox EPERM TCP failures and an incorrect newly-added test error string were retained in local raw evidence; final runs above are authoritative.

See TEST-RESULTS.json for report hashes and failure identities. Source equality is not physical FIELD.
