# ES-RECORDS-VOIDED-LINES-01 — release evidence

Selective release of the one reviewed fix commit a7ac81a8065d7a48a3a05958ce4d476f124872e1 (PR #253, merge bde9e0e87) onto Production 8cedd77cd29b4ecffba6faaf0d549e15e13da4bd as candidate 2d776de50a4ac5cffc52aaf7a489a79c637bca69 (`git cherry-pick -x`; branch `candidate/es-records-voided-lines-01-production`).

| File | What it proves |
|---|---|
| founder-release-instruction.txt | Founder release instruction 「发布上线到门店」 as read back by the agent (receipt hash in the record) |
| live-vercel-baseline.json | Production deployment and `/api/version` read before the release (webSha 8cedd77cd) |
| pre-release-lineage-8cedd77cd.log | `check-release-lineage.sh 8cedd77cd` STRICT PASS on clean origin/main ac1488905 |
| pre-release-smoke-8cedd77cd.log | Anonymous read-only HTTP matrix on Production before the release |
| candidate-build.log | `npm run build` on the candidate tree, exit 0 |
| candidate-core.log / baseline-core.log | `npm run test:core` on candidate and on Production baseline: 104 pass / 7 fail each, identical failures (no candidate-only failure) |
| independent-review.md | Fresh-context read-only independent review, VERDICT: PASS |
| selective-rehearsal.log | `check-selective-release.sh` AUTHORIZED_SELECTIVE_RELEASE: PASS on the committed record |

## Post-release (backfill)

| File | What it proves |
|---|---|
| status-issuance.txt | The one App status on the candidate (id 62555221322, e-shop-release-validator[bot], run 51825201385) |
| control-manifest.es-records-voided-lines-exact-selective.json | Manifest bound on codex/release-validator-control 0a3bcf071 (sha256 5e56b29e…) |
| release-push.log | Precondition re-read and fast-forward 8cedd77cd..2d776de50 at 2026-12-25T17:56:06Z |
| release-result.json | Vercel deployment dpl_6HSP4p7x5KecsMgNVi9esx1oBgCG READY, `/api/version` webSha 2d776de50 on elifekh.com and www |
| post-release-smoke-2d776de50.log | Anonymous read-only HTTP matrix after the release |
| post-release-lineage-2d776de50.log | `check-release-lineage.sh 2d776de50`: STRICT diverged, CONTENT_SUBSET PASS; reconciliation merge not done here |
| closure-lineage-3bc740893.log | After the #259 connect merge: `check-release-lineage.sh 2d776de50` STRICT PASS on clean origin/main 3bc740893 |
