# ES-DINE-IN-TABLE-TRANSFER-01 — release evidence

This is a selective release of the reviewed release-projection source commit 1b052a6982c55b62801c726c05beb3cdd08d2bf7 (PR #262, merge e2be8b35b). It is applied onto Production 2d776de50a4ac5cffc52aaf7a489a79c637bca69 as candidate 00089637ecc2349ed250d6f7b19fa792e3fdd1ba, by `git cherry-pick -x` on branch `candidate/es-dine-in-table-transfer-01-production`.

| File | What it proves |
|---|---|
| founder-release-instruction.txt | The Founder instruction 「后续由你直接完成本次开发任务并完成上线…」 as read back by the agent. Its receipt hash is in the record. |
| live-vercel-baseline.json | The Production deployment and `/api/version` read before the release (webSha 2d776de50). |
| pre-release-lineage-2d776de50.log | `check-release-lineage.sh 2d776de50` gives STRICT PASS on clean origin/main e2be8b35b. |
| pre-release-smoke-2d776de50.log | Anonymous, read-only HTTP checks on Production before the release. The transfer route is 404 before the release. |
| candidate-build.log | `npm run build` on the candidate tree exits 0. |
| candidate-core.log / baseline-core.log | `npm run test:core` on the candidate and on the Production baseline. Each run is 104 pass / 7 fail, with the same failing files. |
| core-subtest-diff.txt | Lists two extra failing subtests inside two files that already fail on the baseline. The cause is the release line's pre-transfer test bytes; see the record's `coreEvidence.note`. |
| independent-review.md | A fresh-context, read-only independent review. VERDICT: PASS, no P0/P1. |
| selective-rehearsal.log | `check-selective-release.sh` gives AUTHORIZED_SELECTIVE_RELEASE: PASS on the committed record. |

## Post-release (backfill)

| File | What it proves |
|---|---|
| status-issuance.txt | The one App status on the candidate (id 62558254338, e-shop-release-validator[bot], run 51835009518). |
| control-manifest.es-dine-in-table-transfer-exact-selective.json | The manifest bound on codex/release-validator-control (sha256 356ffc78…). |
| release-push.log | The preconditions re-read, then the fast-forward 2d776de50..00089637e at 2026-12-25T19:18:05Z. |
| release-result.json | Vercel deployment dpl_UNPb1topeQzcjVqZMRfxCR3Pb3Ed READY, and `/api/version` webSha 00089637e on elifekh.com and www. |
| post-release-smoke-00089637e.log | Anonymous, read-only HTTP checks after the release. The transfer route is now gated (400 MISSING_STORE_CODE). |
| post-release-lineage-00089637e.log | `check-release-lineage.sh 00089637e` gives CONTENT_SUBSET PASS. STRICT diverges until a main←release connect merge, which needs a separate Founder decision. |

## FIELD

| File | What it proves |
|---|---|
| founder-field-acceptance.txt | The Founder confirmed on 2026-12-26 that the table transfer passed store acceptance. It is one aggregate confirmation with no per-item detail. |
