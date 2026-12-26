# Evidence — ES-A4-CLOUD-RELEASE-01 (selective cloud release, prepared 2026-12-25, rebuilt 2026-12-26 on Production 00089637e)

| File | What it shows |
|---|---|
| founder-authorization.txt / .sha256 | Re-issued Founder authorization FA-ES-A4-CLOUD-RELEASE-01-20261226 (SELECTIVE, projection f8002badf on Production 00089637e), approved 2026-12-26T10:19:24Z with the reply “批准重签”; sha256 in the .sha256 file and in docs/releases/ES-A4-CLOUD-RELEASE-01.json |
| founder-authorization-20261225T161726Z-superseded.txt / .sha256 | Founder authorization of 2026-12-25 (SELECTIVE, candidate 901aede61 on Production 8cedd77cd); superseded because Production advanced before execution |
| founder-authorization-draft.md | The two mode variants offered to the Founder, the filled SELECTIVE draft (版本 A) and the re-issue draft (版本 B) that became founder-authorization.txt |
| dependency-check.md | Production bytes vs trusted main for the 13 product paths, re-checked against Production 00089637e (13/13 unchanged) |
| candidates.md | 2026-12-26 rebuild: source 64b7d9328, projection f8002badf, connect 5427c3bc2 on main 3b1ac44b9 (Production 00089637e); earlier builds on 13177f3a7 / 85e321837 kept for history |
| validator-rehearsal.log | check-selective-release.sh PASS, lineage gate PASS, governance tests 30/30 for each build, latest with trusted ref = 5427c3bc2 and release ref = f8002badf |
| candidate-tests.log | Candidate tree tests from the first rehearsal |
| device-evidence-plan.md / device-evidence-results.md | V727 bench plan and results: #238/#239/#242/#245 scenarios PASS, R-1′ reproduced and registered (bench re-verification, not FIELD VERIFIED) |
| recovery-plan.md | Rollback: Vercel redeploy of 00089637e (dpl_UNPb1topeQzcjVqZMRfxCR3Pb3Ed); no migration |
| release-execution-plan.md | The SELECTIVE execution steps and who performs each |
| record-draft.json / current-release.proposed.json | Working drafts; the formal record is docs/releases/ES-A4-CLOUD-RELEASE-01.json and current-release.proposed.json equals lib/release/current-release.json in source commit 64b7d9328 |
