# 候选定义与本地演练（两种模式）

当前 Production：`8cedd77cd29b4ecffba6faaf0d549e15e13da4bd`（= `docs/releases/ES-RELEASE-MANAGEMENT-01-P2-CLOUD.json` 的 productionSha，部署 dpl_86oagGV8EMUNaAXHBtz99F5kNk6j）。
可信 main：`85e321837df66610fc10e9ee99f4641b1c52137c`（PR #249 合入后；之后若 PR #250 与准入记录 PR 合入，只改 `desktop/` 与治理文件，不改任何云端运行时路径，候选需按授权时的 main 重新生成并重跑演练）。
release 是 main 的祖先（STRICT lineage 成立）。release 与 main 之间没有 Prisma 迁移差异（`prisma/` 只差 `seed.ts`），本次 `migrationCount = 0`。

## 模式 A：SELECTIVE（精确投影）

- 来源提交（演练）：`458e333a7cb6212a7336c54e778118214538866d`，父提交 = Production `8cedd77cd`，内容 = 13 个产品文件在 main 上的最终字节（+1300 / −187）。构造命令：`git checkout -b src origin/release && git checkout origin/main -- <13 paths> && git commit`。
- 投影提交（演练）：`b4f51dff308fb5f47b4c38c95e5f135336e32fc4` = `git cherry-pick -x 458e333a7` 到 `origin/release`，带 `(cherry picked from commit …)` 尾注；树 = 来源树 `6a212e102991e8dd0147846eb526636871a56b5e`。
- 投影后与 main 的产品路径差异只剩 5 个文件（即模式 B 多带的内容，见下）。
- 连接合并（演练）：`50792c8fa41e461ece53862819d64762666b310a` = `git merge -s ours --no-ff 458e333a7 b4f51dff3` 于 main `85e321837`，三父，树 == main 树；验证器以其为 trusted ref 时 PASS（见 validator-rehearsal.log）。
- 正式执行时来源提交还须加入 `lib/release/current-release.json` 的 releaseId / summary 更新（版本政策 §3 第 5 条；P2-CLOUD 先例把它放在来源提交内），即 14 路径；演练的 13 路径来源提交未含此文件，正式 S 的 SHA 会不同。
- 正式执行时：来源提交须先经 “Connect … without content changes” 三父合并成为 main 的祖先（先例 `021cc0c93`，由 Founder 账号操作），验证器才接受 `includedSourceCommits`。
- 构建：候选树 `npm run build` 通过（Next 15，225 个静态页）。

## 模式 B：NORMAL（整体合并）

- 候选（演练）：`8eda76f93fff21e01b2fd3dbf2c9928acd27e899` = `git merge --no-ff origin/main` 于 `origin/release`，父提交 `8cedd77cd` + `85e321837`；树 `9cec6d27440b20c6209411cf9ee65a838ca9dc38` 与 main 树完全相等（验证器 NORMAL 规则）。
- 构建：树 = main 树，`npm run build` 通过（225 个静态页）。
- 相比四个 PR 多带的云端运行时内容（5 个文件）：
  - `app/api/ops/tenants/[tenantId]/stores/[storeId]/v3-print-control-plane/route.ts`、同目录 `finalization.ts`、`lib/v3-legacy-seven/clean-start.ts`：PR #103（2026-12-02，“restore generic Local First recovery with trusted test provenance”，Ops 端打印控制面的 Local-first 恢复）；自 P1 起一直在待发布清单上。
  - `package.json`：仅 `test:smoke:prod` 脚本改为读取 `playwright.prod-smoke.config.ts`（不影响运行时）。
  - `prisma/seed.ts`：种子脚本，Vercel 构建与运行时不执行。
  - 另有 `playwright.config.ts` / `playwright.prod-smoke.config.ts` / `scripts/**` / `docs/**` / `tests/**` / `desktop/**` 等非部署内容。

## 四个 PR 的云端文件（候选唯一的功能内容）

| PR | 合并提交 | 云端运行时文件 |
|---|---|---|
| #239 收银页保留较新 POS 会话 | `6b67f8c86` | `app/cashier/page.tsx` |
| #238 收银台启动免选操作员 | `45fd26a2a` | `app/api/operator-boundary/route.ts`、`app/desktop/pos/operator-autoselect.ts`（新）、`app/desktop/pos/page.tsx` |
| #242 M2-0A WP-A 心跳写入节流 | `f29e7ff6b` | `lib/desktop-activation/auth.ts`、`lib/v3-print-job-adapter.ts` |
| #245 M2-0A WP-B 休眠态同机客显 | `232887fdb` | `app/api/desktop/display-config/route.ts`（新）、`app/api/pos/session/current/route.ts`、`app/cashier/page.tsx`、`app/components/CloudDeferredSalesPanel.tsx`、`app/desktop/display/page.tsx`、`lib/customer-display-products.ts`（新）、`lib/customer-display-realtime-channel.ts`、`lib/merchant-config.ts` |

#243 / #244 / #246 只含治理工具与登记，不进入部署。没有任何一个 PR 改 `desktop/`：Desktop 壳从云端加载 `/desktop/pos`，云端发布即时到达所有已安装桌面，不需要新安装包。

## 2026-12-25 重建（Founder 决定 SELECTIVE 后，可信 main = 13177f3a7）

前置核对：PR 250/251/252 合入后 main = `13177f3a7646b0941159004cc9fe7b10f39d15b2`，相对 85e321837 只改 6 个 desktop/ 与 docs/ 文件；13 个产品文件、`lib/release/current-release.json`、`prisma/` 未变；Production 仍 `8cedd77cd`（/api/version 实测 releaseId ES-RELEASE-MANAGEMENT-01-P2-CLOUD）。

- 来源提交 S：`6b001490d04385440163cd915f55c2ad706ad70b`，父 = Production `8cedd77cd`，14 路径（13 产品文件取 main 字节 + `lib/release/current-release.json` = current-release.proposed.json），+1318 / −194，树 `666b566891aa0ace1a737e73a5bb2cbc7c22704d`。
- 投影提交 R：`901aede6170cdbf997320494e024814e39a06973` = `git cherry-pick -x S` 于 `8cedd77cd`，尾注 `(cherry picked from commit 6b001490d…)`，树 = S 树。
- 连接合并演练 C：`d573f3704fbf9e429c794b0b52a0e35988bf645b` = `git merge -s ours --no-ff S R` 于 main `13177f3a7`，三父（13177f3a7, S, R），树 == main 树；S、R 均为 C 的祖先。
- R 相对 main 的部署相关差异：PR #103 三文件、`package.json` 脚本、`prisma/seed.ts`（与此前分析一致），以及 `lib/release/current-release.json`（main 仍为 P2-CLOUD 内容，拟由记录 PR 同步更新 main）。
- 本地分支：`tmp/a4b-source`、`tmp/a4b-candidate`、`tmp/a4b-connect`；构造工作树 `.claude/worktrees/a4b-build`。均未推送。

## 2026-12-26 二次重建（Production 推进到 00089637e）

触发：在 #254 合并前，其它任务按 Founder 单独授权完成两次 SELECTIVE 生产发布（ES-RECORDS-VOIDED-LINES-01 → 2d776de50，ES-DINE-IN-TABLE-TRANSFER-01 → 00089637e），其记录 PR #263 / #264 合入 main（main = `3b1ac44b9124ea1a89e0f5765263a0759c48ada4`）。旧候选 R 901aede61 的父提交 8cedd77cd 不再是 Production，无法快进到 release；版本 A 授权中的五个 SHA 失效。

核对：A4 的 13 个产品路径与 release 上新增的 11 个文件零重叠；在 main 上自 13177f3a7 起字节未变；新旧 Production 上这 13 路径的 blob 完全相同（见 dependency-check.md 复核表）。因此重建只换父提交，内容不变。

- 来源提交 S2：`64b7d93286a3f9ecad590ead6947d81a5a1b2052`，父 = Production `00089637e`，14 路径（13 产品文件取 main `3b1ac44b9` 字节，与 S 6b001490d 的 13 文件逐字节相同；`lib/release/current-release.json` 仅 supersedes 文本改为 ES-DINE-IN-TABLE-TRANSFER-01），+1318 / −194，树 `70ead8e8cb4982c40d127e9d4e21561027b2de0b`。
- 投影提交 R2：`f8002badfb03699a5719b22d9c03a609cf406f18` = `git cherry-pick -x S2` 于 `00089637e`，树 = S2 树。
- 连接合并 C2：`5427c3bc2c19c3728a4d6fee604910ca84d9927e` = `git merge -s ours --no-ff S2 R2` 于 main `3b1ac44b9`，三父，树 == main 树；S2、R2 均为 C2 的祖先。
- R2 相对 main 的部署相关差异（不变）：PR #103 三文件、`package.json` 脚本、`prisma/seed.ts`、`lib/release/current-release.json`（main 现为 ES-DINE-IN-TABLE-TRANSFER-01 内容，由回填 PR 同步）。prisma/schema 与 migrations 零差异。
- 旧候选 S / R / C（6b001490d / 901aede61 / d573f3704）与旧记录提交保留在远端分支 `claude/es-a4-cloud-release-source` / `-candidate` 与本地备份 ref，不再用于发布。
