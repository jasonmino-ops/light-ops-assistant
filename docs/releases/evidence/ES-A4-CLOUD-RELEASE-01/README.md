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

## 发布执行与发布后证据（2026-12-26 回填）

- `status-issuance.txt` — 控制提交 ffef6c6b0、工作流 51991468374、App 状态 `eshop/selective-release-validator` 签发细节。
- `release-push.log` — 推送前复核、`00089637e..f8002badf` 快进推送、线上 `/api/version` 切换时间线。
- `live-vercel-deployment.json` — 生产部署 dpl_D6CTVuSTPx4f46sB42BDC1qEjYUH（READY 2026-12-26T18:45:07Z）与回滚目标。
- `control-manifest.es-a4-cloud-release-exact-selective.json` — 控制分支 manifest 副本（sha256 6f879956…）。
- `post-release-smoke-f8002badf.log` — `npm run test:smoke:prod`：2 过 / 3 失败，失败集与 P1、FIELD-FIX 历史一致（匿名登录门）。
- `post-release-http-matrix-f8002badf.log` — 匿名只读 HTTP 矩阵。
- `benchmark-store-readonly-f8002badf.log` — Diamond / 大东北 / Mino 匿名只读检查（仅 GET）。
- `post-release-lineage-f8002badf.log` — 发布后血统门 STRICT PASS。
