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

Post-release files (deployment, `/api/version`, smoke, release push) are added by the backfill change after the release.
