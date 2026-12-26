# 执行方案与模式对比（ES-A4-CLOUD-RELEASE-01）

生成 2026-12-25T01:30:38Z。本文只规划，不执行；每一步的生产动作都要 Founder 的命名授权，且由对应账号操作。

## 1. 两种模式对比

| 项 | SELECTIVE（精确投影） | NORMAL（整体合并） |
|---|---|---|
| 进入 Production 的内容 | 13 个产品文件 + `lib/release/current-release.json`（14 路径） | main 全树：上述内容 + PR #103 三文件（Ops 打印控制面 Local-first 恢复，12-02 合入 main、从未进 Production、无独立发布授权与真机证据）+ `package.json` 脚本 + `prisma/seed.ts` + 全部非部署文件 |
| 候选构造 | S（父 = Production）→ R = cherry-pick -x → 三父连接合并 C 进 main（merge commit PR，不得 squash / rebase） | 先 PR 更新 `current-release.json` 进 main → `git checkout release && git merge --no-ff <main>` |
| 验证器 | `check-selective-release.sh --record … --production 8cedd77cd --trusted-ref origin/main --release-ref R`；**演练 PASS** | `--mode normal --release-base 8cedd77cd --approved-main <main> --result <merge>`；**演练 PASS**（此模式不检查 prisma、不读记录） |
| 控制分支 5 文件集 | 以 P2-CLOUD 集为模板改常量 / 哈希 | 以 local-first-recovery-normal 集为模板；其 `git diff --name-only base main -- prisma` 为空的断言会因 `prisma/seed.ts` 失败，需收窄到 schema + migrations（偏离先例） |
| 需 Owner / Founder 账号的动作 | 记录与连接合并 PR 的审批合并（CODEOWNERS 路由 `docs/releases/` 到 jasonmino-ops；P2-CLOUD 控制器还钉 PR 作者 = 合并者 = jasonmino-ops）、控制提交推送、release 推送、回填 PR | 清单 PR 与记录 PR 的审批合并、控制提交推送、release 推送、回填 PR |
| 风险 | 步骤多、手工构造多，但发布面最小且每步都有 P2-CLOUD 先例 | 步骤少，但首次把 #103 三文件推上 Production，且要解释 prisma 断言偏离 |

**建议：SELECTIVE。** 发布面只含四个已验证 PR 的内容；不夹带 #103；不需要削弱先例控制器的 prisma 断言；依赖核对 13/13 一致，演练全部 PASS。代价是多一次连接合并 PR 和更多 Owner 操作。

## 2. 执行顺序（SELECTIVE，获授权后）

0. 前置：PR #250 与冻结准入记录 PR 合入 main 后重新读取 `origin/main`，确认 release..main 的产品路径差异仍只有 13 + 5 个文件；以新 main 重跑 `candidates.md` 的构造与 `validator-rehearsal.log` 的四项检查。
1. 工程账号（eshop-engineer）：在 `8cedd77cd` 上构造 S（`git checkout origin/main -- <13 paths>` + 写入 `current-release.json`，见 `current-release.proposed.json`），R = `git cherry-pick -x S` 到 `8cedd77cd`；推送分支 `claude/es-a4-cloud-release-source` 与 `claude/es-a4-cloud-release-candidate`。
2. 连接合并 C = `git merge -s ours --no-ff S R`（在 main 上，树 == main 树）+ 记录 `docs/releases/ES-A4-CLOUD-RELEASE-01.json`（founderAuthorization APPROVED、授权 ID、approvedAt、includedSourceCommits = [S]、deploymentId / productionSha = PENDING）+ 本证据目录 → PR 到 main，**merge commit** 合并。作者 / 合并者按控制器钉定（建议 jasonmino-ops，与 P2-CLOUD 一致；FLOORPLAN 先例用的是 eshop-engineer）。
3. 在真实 main 上：验证器 PASS；`check-release-lineage.sh 8cedd77cd` 与 `… R` PASS；治理测试 30/30；发布前 Production 检查（`/api/version` webSha == 8cedd77cd、`git ls-remote` 候选与 release、只读 DB 探针、Vercel 运行时错误、营业窗口评估：避开 Diamond 营业高峰）。
4. 控制分支：写 manifest / controller / test / receipt（Founder 授权原文）/ workflow 5 文件，本地 `node --test` 通过；Founder 账号单次 fast-forward 推送到 `codex/release-validator-control` → 工作流在 `eshop-release-validator` 环境发布状态 `eshop/selective-release-validator`（45 分钟内有效）。
5. Founder 账号 `git push origin R:release`（fast-forward）→ Vercel 部署 → `/api/version` webSha == R、releaseId == ES-A4-CLOUD-RELEASE-01。
6. 发布后：`npm run test:smoke:prod`；标杆门店只读核验；V727 台架四场景复验（默认 baseUrl 即 Production，无需改配置）；回填 PR（deploymentId / productionSha / releaseExecution / postRelease）。Diamond 营业中不操作。

## 3. 执行顺序（NORMAL，若 Founder 选此模式）

1. PR 更新 `lib/release/current-release.json`（releaseId / summary）进 main（CODEOWNERS 不覆盖该路径，但仍需现行 PR 审批）。
2. `git checkout 8cedd77cd && git merge --no-ff <approved main>`，树必须 == main 树；`--mode normal` PASS。
3. 记录 JSON 按 ES-CASHIER-REGRESSION-01 形态；控制器以 local-first-recovery-normal 为模板，prisma 断言收窄并在 Founder 授权原文中声明。
4. 其后同 SELECTIVE 第 3–6 步。

## 4. 本准备包已完成 / 未完成
- 已完成：基线核对、13 路径依赖核对、两种模式本地候选与连接合并演练、验证器 / 血统门 / 治理测试演练、候选构建、离线与数据库用例、恢复方案、真机取证方案、授权草案、记录骨架、`current-release.json` 拟议内容。
- 未完成（按边界不做）：任何推送到 `release`、部署、迁移、控制提交、`current-release.json` 实际修改、连接合并进 main、记录 JSON 正式登记、Founder 授权。
- 待 Founder 决定：模式；R-1′ 与 Windows 组合证据两处缺口的处置；连接合并 PR 的作者 / 合并者账号。
