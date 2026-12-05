# ES-INDUSTRY-RELEASE-BASELINE-001 行业稳定基线登记

用途：为 Business Continuity §1B RELEASE IMPACT 提供"目标行业当前稳定基线"的查找入口。本文只汇总现有 Release / Acceptance / Desktop 记录，**不替代**它们，不是新的版本平台，也不授权任何发布、升级或 FIELD 状态变更。

核查日期为 2026-12-03。餐饮增强闭环前可信 `origin/main` 为 `5fecf4a434f6ce6958e2ef47902889d568e6852f`。生产读回见本次发布凭据。Desktop 实际安装版本沿用表内已有证据。

证据来源分级：**[平台]** Vercel 只读查询；**[仓库]** 仓库记录；**[Vault]** Obsidian 开发记录（二手）；**[推断]** 由代码约束推导。

---

## 1. 统一云端 Production

| 项 | 值 | 证据 |
| --- | --- | --- |
| Production SHA | `e11656ed9c4cd7a206b54193252983a118f87d62`（`release`，READY 部署 `dpl_oKAcp6xUYjsrZr9PyjQqTEuezeD4`，2026-12-05 03:03Z 读回；父链 `cbfca6e70` → `2a7ae427c`，为 ES-INDUSTRY-CATEGORY-OPS-01 可见性补缺 selective 发布）。此前登记值 `2a7ae427c` 已过期 | [平台] Vercel `list_deployments` 只读 + `GET https://elifekh.com/api/version` 回传 `webSha` 相同（`docs/releases/ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX.json`） |
| 与 main 血统 | `./scripts/check-release-lineage.sh e11656ed9…`（干净 `origin/main` `5d4ed6e28`）→ **STRICT PASS**（`docs/releases/evidence/ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX/closure-lineage-5d4ed6e28.log`）。此前在 `ea1a576b4` 上为 BLOCKED / SOURCE_ORDER_MISMATCH，由 PR #143（ES-RESOURCE-EFFICIENCY-02 血统对账）解除；机制问题仍归 ES-RELEASE-MANAGEMENT-01（`07-发布机制优化输入.md` §6） | [仓库] 2026-12-05 执行 |
| 自动部署 | `vercel.json` `git.deploymentEnabled`: `main=false`、`release=true`；合入 main 不会部署 Production | [仓库] `vercel.json` |
| 对应 Release 记录 | `docs/releases/ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX.json`（当前 Production head）；其祖先依次为 `ES-RELEASE-MANAGEMENT-01-P1.json`（`2a7ae427c`）、`ES-INDUSTRY-CATEGORY-OPS-01.json`（`eea0d7274`）及更早的 `ES-FNB-ORDER-PRINT-ENHANCEMENT-01.json` 等记录 | [仓库] |
| 包含的行业改动 | 平板点餐 `ed4b92306`、平板 FIELD UX `863c1f176`、零售回归修复 `dc68a052b` 均为 Production 祖先 | [仓库] `git merge-base --is-ancestor` |

Desktop 员工窗口从云端加载 `/desktop/pos`（`desktop/src/main/config.ts:25,106`；`windowManager.ts:220`）。**所有类别、所有 Desktop 版本共用同一个 Web Production**；Desktop 版本固定只隔离壳层、本地 Runtime 和打印，不隔离 Web 收银页面。

## 2. 标杆门店运行基线

| 项 | 大东北（FOOD，`STD9E5497D`） | Diamond（RETAIL，`ST883DC00C`） |
| --- | --- | --- |
| 商户类别（生产值） | `FOOD`；2026-12-05 Founder 在运营后台现场确认显示“餐饮”且受保护不可变更（ES-INDUSTRY-CATEGORY-OPS-01） | `RETAIL`；2026-12-05 Founder 在运营后台现场确认显示“零售”且受保护不可变更（同上） |
| 云端页面版本 | Production `e11656ed9`（共用） | Production `e11656ed9`（共用） |
| Desktop 版本（**读取来源：终端上报** `DesktopDevice.desktopVersion`，ops「设备版本」页 `/ops/device-center`；R2 决策 5） | 上报值：**UNKNOWN**（该店 Desktop 尚未运行带版本上报的版本，或尚未启动一次）。历史参考（不再作为运行版本依据）：[仓库] 2026-11-28 签认要求"保留原版 RC6"（`0.3.0-rc.6`，`docs/releases/evidence/ES-STD9E5497D-FIELD-STABILITY-01-B/founder-release.md:28,86`；RC6 构建记录 `docs/desktop/es-print-device-takeover-rc6-foundation.json`） | 上报值：**UNKNOWN**。历史参考：[Vault] 2026-11-10 记录"仍为已验收 Desktop 0.2.0.0"；[Vault] 2026-11-28 记录"Diamond 当前实时安装未知" |
| Runtime / Add-on（**读取来源：终端上报** `DesktopDevice.providerVersion` / `addonVersion`，同上页） | 上报值：**UNKNOWN**（本地打印运行在 V3 Local First 下；[推断] 堂食新业务要求 `V3_ACTIVE`，`lib/dine-in/eligibility.ts:63-69`） | 上报值：**UNKNOWN**（[仓库] Diamond V3 打印验收记录见 `docs/diamond/`） |
| Installer | RC6 构建记录见上；RC7 `0.3.0-rc.7` 仅登记为 pre-build admission，`installerBuildExecutionAuthorized=false`（`docs/desktop/es-desktop-print-candidate-consolidation-01-rc7-foundation-approval.json`），**未安装** | UNKNOWN |
| 源码提交 | RC6 `productCommit e1a72d49d2dffee30840d501592440491f44576b`（构建记录） | UNKNOWN |
| FIELD 状态 | 本次餐饮增强 `FIELD VERIFIED`，大东北经 Founder 确认。平板 `ES-TABLET-ORDER-01`：`DEPLOYED_READY_FIELD_PENDING`；大东北平板 FIELD "not run"（`docs/tablet/ES-TABLET-ORDER-01 Acceptance Plan.md:57`）；堂食 B 性能发布 `ES-STD9E5497D-FIELD-STABILITY-01-B` 无 FIELD VERIFIED 记录 | `ES-CASHIER-REGRESSION-01`：`DEPLOYED_READY_FIELD_PENDING`；扫码入库 `ES-INVENTORY-SCAN-RECEIVING-01` **FIELD VERIFIED = YES**（`docs/acceptance/ES-INVENTORY-SCAN-RECEIVING-01 Final Closure Record.md:16`，手机 Mini App） |

**解读**：两家门店都运行在同一 Production 上。自 ES-RELEASE-MANAGEMENT-01 P2 起，Desktop 主机的实际运行版本**只以终端上报为准**：Desktop 在启动 verify 请求上附带 `x-es-desktop-version` / `x-es-provider-version` / `x-es-addon-version`，云端写入 `DesktopDevice` 四个可空列（值变化才写），ops「设备版本」页展示；安装记录、签认 RC 号与 `release-provenance` 只证明"安装包里装了什么"，不再用于推断运行版本（R2 决策 5）。上报为空即登记 UNKNOWN，不以推断填补。电脑客户端（子终端）版本仍由 `ComputerBinding.agentVersion` / `/api/computer-client/terminals` 表达，与 Desktop 主机版本分开。

## 3. Release 对各类别的验证状态（现有记录未分类别字段）

现有 `docs/releases/*.json` 没有按类别记录验证状态。从本文起，新 Release 在其现有证据包中写一行类别适用范围（Business Continuity §1B）；历史记录不追溯改写。下表为本次按现有记录整理的近期状态：

| Release | 主要类别 | 状态 | 对其他类别 |
| --- | --- | --- | --- |
| `ES-INDUSTRY-CATEGORY-OPS-01`（Production `eea0d7274`）+ 可见性补缺（Production `e11656ed9`） | COMMON（运营端类别管理；老板端隐藏类别） | `FIELD VERIFIED`（Founder 2026-12-05，Telegram 运营后台）；FINAL FROZEN、CLOSED（2026-12-05，Lineage STRICT PASS） | 大东北（FOOD）与 Diamond（RETAIL）均现场确认类别显示与营业门店保护；未改任何门店类别 |
| `ES-FNB-ORDER-PRINT-ENHANCEMENT-01`（Production `bec5fa46`） | FOOD 餐饮点餐与厨房打印 | `FIELD VERIFIED`，大东北真机通过 | Diamond 行业隔离与上线后自然 CASH 销售经只读验证。详见本任务 Release Baseline |
| `ES-CASHIER-REGRESSION-01`（Production `3ca8ea73`） | RETAIL 修复（公共收银外壳） | DEPLOYED_READY_FIELD_PENDING | FOOD：`cashier-retail-regression.spec.ts` 含餐饮启停场景（软件证据，非 FIELD） |
| `ES-TABLET-ORDER-01`（`eb258e0f`） | FOOD | DEPLOYED_READY_FIELD_PENDING | RETAIL：当时无零售回归，后由 `ES-CASHIER-REGRESSION-01` 补齐 |
| `ES-STD9E5497D-FIELD-STABILITY-01-B` | FOOD（大东北堂食性能） | 已签认发布，无 FIELD VERIFIED 记录 | 未记录 |
| SERVICE / GENERAL | — | 无专属 Release；随公共核心发布 | — |

## 4. 维护方式

- 不定期全面更新本文；任务在 RELEASE IMPACT 中引用本文，若发现本文过期，在该任务证据里写最新读回值，并顺带更新本表对应行。
- 标杆门店实际版本读回属于只读现场动作，按现有 FIELD / 现场规则执行，不得为读回而升级、重启或制造交易。
