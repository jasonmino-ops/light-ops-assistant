# Founder 发布授权草案（ES-A4-CLOUD-RELEASE-01）

> 状态：PENDING。本文为草案，不是授权。Founder 选定模式并填入尖括号内容后，原文粘贴为授权；控制提交把原文 sha256 钉入 receipt 文件。
> 参照：docs/releases/evidence/ES-RELEASE-MANAGEMENT-01-P2-CLOUD/release-execution.log §"Founder authorization"。

## 版本 A：SELECTIVE（建议）

```text
Founder 发布授权 — ES-A4-CLOUD-RELEASE-01
授权 ID：FA-ES-A4-CLOUD-RELEASE-01-<YYYYMMDD>
发布模式：SELECTIVE（精确投影）
基线 Production：8cedd77cd29b4ecffba6faaf0d549e15e13da4bd（Vercel dpl_86oagGV8EMUNaAXHBtz99F5kNk6j）
可信 main：<授权时 origin/main 完整 SHA>
来源提交（按序）：<S 完整 SHA>（父提交 = 基线 Production；内容 = 13 个产品文件 + lib/release/current-release.json）
候选（release 目标）：<R 完整 SHA>（= git cherry-pick -x <S> 到基线 Production）
连接合并：<C 完整 SHA>（三父，无内容变化，已由 merge commit PR 进入 main）
包含 PR：#239、#238、#242、#245 的云端运行时文件；#243 / #244 / #246 为治理登记，不进入部署
发布内容：收银台启动免选操作员；收银页保留较新 POS 会话；Desktop 心跳写入节流（M2-0A WP-A）；休眠态同机客显（M2-0A WP-B）。仅云端代码，无 Desktop 安装包，无数据库迁移。
完成标准：GET /api/version webSha == <R>，webRef release，environment production，releaseId ES-A4-CLOUD-RELEASE-01，components.desktop.rc null；npm run test:smoke:prod 通过；标杆门店只读核验无回归；V727 台架四场景复验记录归档。
回滚：Vercel 回滚至 dpl_86oagGV8EMUNaAXHBtz99F5kNk6j（8cedd77cd）；无迁移、无数据回填。
回填：记录 deploymentId / productionSha / releaseExecution / postRelease，PR 到 main。
排除：本次不授权 Desktop 发布、门店升级、数据库迁移、生产数据 / 配置 / 信任变更、Diamond 操作；不授权 PR #103 内容及 prisma/seed.ts、package.json 变更进入 Production。
已知缺口接受：<R-1′ 接受 / 不接受>；<Windows 组合证据：以台架复验补齐 / 接受仅 macOS 证据>
授权人：Founder   时间：<ISO 8601>
```

## 版本 B：NORMAL（整体合并）

```text
Founder 发布授权 — ES-A4-CLOUD-RELEASE-01
授权 ID：FA-ES-A4-CLOUD-RELEASE-01-<YYYYMMDD>
发布模式：NORMAL（release 与已批准 main 的双父合并，树 == main 树）
基线 Production：8cedd77cd29b4ecffba6faaf0d549e15e13da4bd（Vercel dpl_86oagGV8EMUNaAXHBtz99F5kNk6j）
已批准 main：<origin/main 完整 SHA，其中已含 lib/release/current-release.json 的 releaseId 更新>
候选（release 目标）：<merge 完整 SHA>（父 = 基线 Production + 已批准 main）
包含内容：#239、#238、#242、#245 的云端运行时文件；另随 main 全树带入 PR #103 的三个 Ops 打印控制面文件、package.json 的 test:smoke:prod 脚本、prisma/seed.ts 以及所有非部署文件
完成标准 / 回滚 / 回填：同版本 A
控制器偏离：先例 NORMAL 控制器要求 release 与 main 之间 prisma/ 目录零差异；本次 prisma/seed.ts 有差异，控制器断言收窄为 prisma/schema.prisma 与 prisma/migrations/ 零差异 —— <Founder 知情并接受 / 不接受>
排除：本次不授权 Desktop 发布、门店升级、数据库迁移、生产数据 / 配置 / 信任变更、Diamond 操作
已知缺口接受：同版本 A
授权人：Founder   时间：<ISO 8601>
```

## 版本 A 填充稿（2026-12-25，Founder 已选 SELECTIVE；V727 台架复验已完成，见 device-evidence-results.md；待 Founder 批复）

```text
Founder 发布授权 — ES-A4-CLOUD-RELEASE-01
授权 ID：FA-ES-A4-CLOUD-RELEASE-01-20261225
发布模式：SELECTIVE（精确投影）
基线 Production：8cedd77cd29b4ecffba6faaf0d549e15e13da4bd（Vercel dpl_86oagGV8EMUNaAXHBtz99F5kNk6j）
可信 main：13177f3a7646b0941159004cc9fe7b10f39d15b2（若连接 PR 前 main 变动，S/R/C 按新 main 重建并重发本文）
来源提交（按序）：6b001490d04385440163cd915f55c2ad706ad70b（父提交 = 基线 Production；内容 = 13 个产品文件 + lib/release/current-release.json）
候选（release 目标）：901aede6170cdbf997320494e024814e39a06973（= git cherry-pick -x 6b001490d 到基线 Production）
连接合并：d573f3704fbf9e429c794b0b52a0e35988bf645b（三父 13177f3a7 / 6b001490d / 901aede61，无内容变化；由 jasonmino-ops 以 merge commit PR 进入 main）
包含 PR：#239、#238、#242、#245 的云端运行时文件；#243 / #244 / #246 为治理登记，不进入部署
发布内容：收银台启动免选操作员；收银页保留较新 POS 会话；Desktop 心跳写入节流（M2-0A WP-A）；休眠态同机客显（M2-0A WP-B）。仅云端代码，无 Desktop 安装包，无数据库迁移。
完成标准：GET /api/version webSha == 901aede6170cdbf997320494e024814e39a06973，webRef release，environment production，releaseId ES-A4-CLOUD-RELEASE-01，components.desktop.rc null；npm run test:smoke:prod 通过；标杆门店只读核验无回归；V727 台架四场景复验记录归档。
回滚：Vercel 回滚至 dpl_86oagGV8EMUNaAXHBtz99F5kNk6j（8cedd77cd）；无迁移、无数据回填。
回填：记录 deploymentId / productionSha / releaseExecution / postRelease，PR 到 main；同一 PR 把 main 的 lib/release/current-release.json 同步为 A4 内容。
排除：本次不授权 Desktop 发布、门店升级、数据库迁移、生产数据 / 配置 / 信任变更、Diamond 操作；不授权 PR #103 内容及 prisma/seed.ts、package.json 变更进入 Production。
已知缺口接受：R-1′ 接受（随 A4 发布，登记为已知限制，修复另立任务并排在员工 PIN 之前）；Windows 组合证据：以 V727 台架复验补齐（发布前完成）
授权人：Founder   时间：<ISO 8601，Founder 回复时填>
```

## 版本 B 重签稿（2026-12-26，Production 推进到 00089637e 后重建；已于 2026-12-26T10:19:24Z 以“批准重签”批复，封存文本见 founder-authorization.txt）

与版本 A 的差异：仅基线 Production、可信 main、S / R / C 五个 SHA 与回滚目标；发布内容、包含 PR、已知缺口接受、排除项不变。版本 A 已于 2026-12-25T16:17:26Z 批准（封存文本见 founder-authorization-20261225T161726Z-superseded.txt），因基线失效不再可执行。

```text
Founder 发布授权 — ES-A4-CLOUD-RELEASE-01（重签）
授权 ID：FA-ES-A4-CLOUD-RELEASE-01-20261226
发布模式：SELECTIVE（精确投影）
基线 Production：00089637ecc2349ed250d6f7b19fa792e3fdd1ba（ES-DINE-IN-TABLE-TRANSFER-01，Vercel dpl_UNPb1topeQzcjVqZMRfxCR3Pb3Ed）
可信 main：3b1ac44b9124ea1a89e0f5765263a0759c48ada4
来源提交：64b7d93286a3f9ecad590ead6947d81a5a1b2052（父提交 = 基线 Production；内容 = 13 个产品文件 + lib/release/current-release.json，与 2026-12-25 版本 A 的来源 6b001490d 逐文件字节相同，仅 current-release.json 的 supersedes 文本不同）
候选（release 目标）：f8002badfb03699a5719b22d9c03a609cf406f18（= git cherry-pick -x 64b7d9328 到基线 Production）
连接合并：5427c3bc2c19c3728a4d6fee604910ca84d9927e（三父 3b1ac44b9 / 64b7d9328 / f8002badf，无内容变化；由 jasonmino-ops 以 merge commit PR #254 进入 main）
包含 PR：#239、#238、#242、#245 的云端运行时文件；#243 / #244 / #246 为治理登记，不进入部署
发布内容：收银台启动免选操作员；收银页保留较新 POS 会话；Desktop 心跳写入节流（M2-0A WP-A）；休眠态同机客显（M2-0A WP-B）。仅云端代码，无 Desktop 安装包，无数据库迁移。
完成标准：GET /api/version webSha == f8002badfb03699a5719b22d9c03a609cf406f18，webRef release，environment production，releaseId ES-A4-CLOUD-RELEASE-01；npm run test:smoke:prod 通过；标杆门店只读核验无回归；V727 台架四场景复验记录（采集于同内容候选 901aede61）归档。
回滚：Vercel 回滚至 dpl_UNPb1topeQzcjVqZMRfxCR3Pb3Ed（00089637e）；无迁移、无数据回填。
回填：记录 deploymentId / productionSha / releaseExecution / postRelease，PR 到 main；同一 PR 把 main 的 lib/release/current-release.json 同步为 A4 内容。
排除：本次不授权 Desktop 发布、门店升级、数据库迁移、生产数据 / 配置 / 信任变更、Diamond 操作；不授权 PR #103 内容及 prisma/seed.ts、package.json 变更进入 Production。
已知缺口接受：R-1′ 接受（随 A4 发布，登记为已知限制，修复另立任务并排在员工 PIN 之前）；Windows 组合证据：V727 台架复验已于 2026-12-25 在同内容候选上完成，沿用。
并行发布约束：自本授权起至 A4 回填完成，其它生产发布排在 A4 之后，避免基线再次失效。
授权人：Founder   时间：<ISO 8601，Founder 回复时填>
```
