# ES-INDUSTRY-RELEASE-BASELINE-001 行业稳定基线登记

用途：为 Business Continuity §1B RELEASE IMPACT 提供"目标行业当前稳定基线"的查找入口。本文只汇总现有 Release / Acceptance / Desktop 记录，**不替代**它们，不是新的版本平台，也不授权任何发布、升级或 FIELD 状态变更。

核查时间：2026-12-03。仓库基线 `origin/main 6e34b076705450f30317ef029c4fd5412c7782ee`。未读取生产数据库或门店电脑；无法核实的项写 **UNKNOWN**。

证据来源分级：**[平台]** Vercel 只读查询；**[仓库]** 仓库记录；**[Vault]** Obsidian 开发记录（二手）；**[推断]** 由代码约束推导。

---

## 1. 统一云端 Production

| 项 | 值 | 证据 |
| --- | --- | --- |
| Production SHA | `3ca8ea73610d1e5e00a53fc49832e8fa47447470`（`release` 分支，最新 READY production 部署 `dpl_HrDUzCuEoHAFjGYqqbTz7M5sh13N`） | [平台] Vercel `list_deployments target=production state=READY` |
| 与 main 血统 | `./scripts/check-release-lineage.sh 3ca8ea73…` → STRICT PASS，Safe Development Base = YES | [仓库] 2026-12-03 执行 |
| 自动部署 | `vercel.json` `git.deploymentEnabled`: `main=false`、`release=true`；合入 main 不会部署 Production | [仓库] `vercel.json` |
| 对应 Release 记录 | `docs/releases/ES-CASHIER-REGRESSION-01.json`：`DEPLOYED_READY_FIELD_PENDING`，`fieldVerified=false` | [仓库] |
| 包含的行业改动 | 平板点餐 `ed4b92306`、平板 FIELD UX `863c1f176`、零售回归修复 `dc68a052b` 均为 Production 祖先 | [仓库] `git merge-base --is-ancestor` |

Desktop 员工窗口从云端加载 `/desktop/pos`（`desktop/src/main/config.ts:25,106`；`windowManager.ts:220`）。**所有类别、所有 Desktop 版本共用同一个 Web Production**；Desktop 版本固定只隔离壳层、本地 Runtime 和打印，不隔离 Web 收银页面。

## 2. 标杆门店运行基线

| 项 | 大东北（FOOD，`STD9E5497D`） | Diamond（RETAIL，`ST883DC00C`） |
| --- | --- | --- |
| 商户类别（生产值） | UNKNOWN（未读生产库）；[推断] FOOD，因为堂食/平板上线要求 `FOOD` | UNKNOWN（未读生产库）；[仓库] 记载为 RETAIL/USD/DIRECT_PAYMENT/MULTI_STORE（`docs/skills/e-shop-engineering/2026-12-02-coverage-audit.md:11`） |
| 云端页面版本 | Production `3ca8ea73`（共用） | Production `3ca8ea73`（共用） |
| Desktop 版本 | [仓库] 2026-11-28 签认要求"保留原版 RC6"（`0.3.0-rc.6`，`docs/releases/evidence/ES-STD9E5497D-FIELD-STABILITY-01-B/founder-release.md:28,86`；RC6 构建记录 `docs/desktop/es-print-device-takeover-rc6-foundation.json`）。**当前实际安装：UNKNOWN**（之后未重新读回） | [Vault] 2026-11-10 记录"仍为已验收 Desktop 0.2.0.0"；[Vault] 2026-11-28 记录"Diamond 当前实时安装未知"。**当前实际安装：UNKNOWN** |
| Runtime / Add-on | UNKNOWN（本地打印运行在 V3 Local First 下；[推断] 堂食新业务要求 `V3_ACTIVE`，`lib/dine-in/eligibility.ts:63-69`） | UNKNOWN（[仓库] Diamond V3 打印验收记录见 `docs/diamond/`） |
| Installer | RC6 构建记录见上；RC7 `0.3.0-rc.7` 仅登记为 pre-build admission，`installerBuildExecutionAuthorized=false`（`docs/desktop/es-desktop-print-candidate-consolidation-01-rc7-foundation-approval.json`），**未安装** | UNKNOWN |
| 源码提交 | RC6 `productCommit e1a72d49d2dffee30840d501592440491f44576b`（构建记录） | UNKNOWN |
| FIELD 状态 | 平板 `ES-TABLET-ORDER-01`：`DEPLOYED_READY_FIELD_PENDING`；大东北平板 FIELD "not run"（`docs/tablet/ES-TABLET-ORDER-01 Acceptance Plan.md:57`）；堂食 B 性能发布 `ES-STD9E5497D-FIELD-STABILITY-01-B` 无 FIELD VERIFIED 记录 | `ES-CASHIER-REGRESSION-01`：`DEPLOYED_READY_FIELD_PENDING`；扫码入库 `ES-INVENTORY-SCAN-RECEIVING-01` **FIELD VERIFIED = YES**（`docs/acceptance/ES-INVENTORY-SCAN-RECEIVING-01 Final Closure Record.md:16`，手机 Mini App） |

**解读**：两家门店都运行在同一 Production 上；Desktop 实际版本两家都需要现场只读读回才能确认。读回方式应复用现有电脑客户端管理（`ComputerBinding.agentVersion`、`/api/computer-client/terminals`、`/api/desktop/devices` 的 `lastSeenAt`），不新建平台。

## 3. Release 对各类别的验证状态（现有记录未分类别字段）

现有 `docs/releases/*.json` 没有按类别记录验证状态。从本文起，新 Release 在其现有证据包中写一行类别适用范围（Business Continuity §1B）；历史记录不追溯改写。下表为本次按现有记录整理的近期状态：

| Release | 主要类别 | 状态 | 对其他类别 |
| --- | --- | --- | --- |
| `ES-CASHIER-REGRESSION-01`（Production `3ca8ea73`） | RETAIL 修复（公共收银外壳） | DEPLOYED_READY_FIELD_PENDING | FOOD：`cashier-retail-regression.spec.ts` 含餐饮启停场景（软件证据，非 FIELD） |
| `ES-TABLET-ORDER-01`（`eb258e0f`） | FOOD | DEPLOYED_READY_FIELD_PENDING | RETAIL：当时无零售回归，后由 `ES-CASHIER-REGRESSION-01` 补齐 |
| `ES-STD9E5497D-FIELD-STABILITY-01-B` | FOOD（大东北堂食性能） | 已签认发布，无 FIELD VERIFIED 记录 | 未记录 |
| SERVICE / GENERAL | — | 无专属 Release；随公共核心发布 | — |

## 4. 维护方式

- 不定期全面更新本文；任务在 RELEASE IMPACT 中引用本文，若发现本文过期，在该任务证据里写最新读回值，并顺带更新本表对应行。
- 标杆门店实际版本读回属于只读现场动作，按现有 FIELD / 现场规则执行，不得为读回而升级、重启或制造交易。
