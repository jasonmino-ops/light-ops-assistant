# ES-INDUSTRY-CATEGORY-OPS-01 商户类别收归运营管理：生产现场验收、冻结与关闭状态

登记日期：2026-12-05。适用：ES-GOV-001 / ES-ENG-001、AGENTS.md §11、Founder-Gated Workflow V1/V2、`STORE_ASSISTANT_DEV_WORKFLOW_SKILL_V1` §4.9 / §13、ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01。任务等级 L2。本记录只登记状态，不授权任何产品改动、部署、迁移或生产数据变更。

## 1. 状态总览

| 维度 | 状态 | 依据 |
| --- | --- | --- |
| 产品交付 | **已交付**：原功能与运营后台可见性补缺均已进入 `origin/main` 并上线 Production | 原功能 PR #108 / 源准入 PR #134；补缺 PR #140（main `12eb43d0b`）；Production `e11656ed9` |
| FIELD VERIFIED | **YES**（Founder 2026-12-05 确认 Telegram 手机端现场验收通过） | [Founder 回执](../releases/evidence/ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX/founder-field-acceptance.txt) |
| 冻结（FINAL FROZEN） | **HOLD** | 冻结条件含“Release Closure Lineage Check 已通过”，当前未通过 |
| 归档 | **完成**：发布记录、证据、验收与状态记录入库；真实 Obsidian Vault 已同步 | 见 §5 |
| Release Lineage | **BLOCKED / SOURCE_ORDER_MISMATCH**（既有跨任务问题） | [post-release-lineage.log](../releases/evidence/ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX/post-release-lineage.log) |
| 正式 CLOSED | **HOLD** | AGENTS.md §11 要求 Production 与 main 血统一致；门禁未通过 |
| 剩余阻塞责任专项 | **ES-RELEASE-MANAGEMENT-01**（统一版本与发布机制） | Founder 2026-12-05 裁决移交 |

## 2. 现场验收（FIELD VERIFIED = YES）

- **验收人与环境**：Founder，真实手机，Production `elifekh.com` 的 Telegram Mini App 运营后台。
- **验收内容**：按交付的 [Telegram 手机端验收清单](../releases/evidence/ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX/telegram-acceptance-checklist.md) 进行：
  - 商户列表显示类别标签（大东北“餐饮”，Diamond“零售”）；
  - 商户详情首屏“产品档次”下方显示“商户类别”卡片；
  - 点击“调整类别”时才执行预检，营业中门店显示“不允许变更”及原因，没有提交按钮；
  - 门店列表保留类别标签，没有第二个调整入口；
  - 没有改动任何门店类别，收银、支付、打印及营业正常。
- **结论**：Founder 确认通过。这是汇总确认，未提供逐项记录、截图或精确时间。
- **未在现场执行**：
  - 没有真实变更任何门店类别（营业门店受保护，本轮未授权修改生产数据）；
  - 本轮未在现场演练运营开通或审批时选择类别。
- **首轮现场验收**：发现类别入口只在页面底部门店行，商户列表也不显示类别。已由 PR #140 补缺并发布，见 §3。

## 3. 产品版本与发布

| 发布 | Production | 部署 | 记录 |
| --- | --- | --- | --- |
| 原功能（13 个路径） | `eea0d72746c6312a71f6873f1d72e54b78da4b49`（基线 `a8afeaa5a`） | `dpl_HqyBzKSbXrxTPMVqFCPxkaRUA9Gw` | [ES-INDUSTRY-CATEGORY-OPS-01.json](../releases/ES-INDUSTRY-CATEGORY-OPS-01.json) |
| 可见性补缺（4 个路径） | `e11656ed9c4cd7a206b54193252983a118f87d62`（基线 `2a7ae427c`） | `dpl_oKAcp6xUYjsrZr9PyjQqTEuezeD4`，READY | [ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX.json](../releases/ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX.json) |

- **当前 Production**：`e11656ed9`，回滚目标为 `dpl_6NRfy7id8f7xpF4PoJzwVDU8mBLL`（`2a7ae427c`）。
- **补缺发布方式**：两个产品提交以 `cherry-pick -x` 投影，逐字节与 main 一致。
  - `check-selective-release.sh`：AUTHORIZED_SELECTIVE_RELEASE: PASS。
  - App 5590705 签发状态 `60727988373`。
  - `release` 快进推送。
- **补缺测试证据**：
  - build：PASS。
  - 类别静态测试：PASS。
  - 逐文件 CORE：110 项执行、106 项通过；4 项失败与 Production 基线相同，无新增失败。
  - 独立审查两轮 PASS，沿用未重复。
- **生产只读冒烟**：版本端点 SHA 一致；运营页跳转登录；运营接口 403；商户页 200。
  - Playwright 冒烟中有 3 项软断言失败，原因是匿名访问遇到登录门，与 ES-RELEASE-MANAGEMENT-01 P1 基线一致，不计回归。
- **未执行**：数据库迁移、Desktop 升级、生产数据修改。

## 4. 冻结与关闭核验（按现行规则）

```text
Production SHA: e11656ed9c4cd7a206b54193252983a118f87d62
origin/main HEAD (lineage run): ea1a576b4e61f0b1812ed131276e2dd4025a5294
Release Lineage / authorized selective mapping: BLOCKED (CONTENT_SUBSET, SOURCE_ORDER_MISMATCH, Safe Development Base: NO)
  - selective mapping for this release: AUTHORIZED_SELECTIVE_RELEASE: PASS (4f3875f9f->cbfca6e70, b4a93b610->e11656ed9)
  - the same BLOCKED result already held for the previous Production 2a7ae427c before this release
Capability Field Verification: PASS (Founder, 2026-12-05)
Known Regression: NO
Final Status: HOLD (FINAL FROZEN = HOLD, CLOSED = HOLD)
```

- **冻结条件**：`STORE_ASSISTANT_DEV_WORKFLOW_SKILL_V1` §4.9 要求“Release Closure Lineage Check 已通过”。其余条件均满足：
  - build、smoke 适用部分、Vercel READY；
  - 无迁移；
  - 现场验收通过；
  - Obsidian 已同步；
  - 禁止事项未违反。
- **CLOSED 条件**：AGENTS.md §11 要求 Production 与 main 血统一致。selective 映射本身 PASS，但闭环门禁 BLOCKED。
- **处置**：按 Founder 裁决，FINAL FROZEN 与 CLOSED 保持 HOLD。
  - 不为关闭本任务执行 main → release 整体发布。
  - 不修改、放宽或绕过 Lineage 门禁。
- **解除条件**：ES-RELEASE-MANAGEMENT-01 处置 SOURCE_ORDER_MISMATCH 后，对当时的 Production 复跑 `./scripts/check-release-lineage.sh`。结果为 PASS，且 Production 仍包含本任务两个发布的内容时，再登记 FINAL FROZEN 与 CLOSED。
  - 届时不需要重复现场验收，除非相关路径再次变化。
- **冻结范围**（生效后）：
  - 运营端商户类别管理：详情卡片、列表标签、预检与变更流程；
  - 老板端类别隐藏与写入拒绝；
  - 运营开通或审批时必须选择类别。
  - 生效后，除严重缺陷外不继续优化。

## 5. 归档位置

- **发布记录**：
  - `docs/releases/ES-INDUSTRY-CATEGORY-OPS-01.json`
  - `docs/releases/ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX.json`
- **证据**：
  - `docs/releases/evidence/ES-INDUSTRY-CATEGORY-OPS-01/`
  - `docs/releases/evidence/ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX/`
  - 每份证据的 sha256 记在发布记录的 `evidenceSha256` 字段。
- **候选与过程记录**：`docs/audits/ES-INDUSTRY-CATEGORY-OPS-01 Candidate Record.md`。
- **行业基线**：`docs/architecture/ES-INDUSTRY-RELEASE-BASELINE-001 Industry Stable Baseline Register.md`。
- **Obsidian（真实 Vault）**：`05-开发记录/开发日志/2026-12-05 ES-INDUSTRY-CATEGORY-OPS-01 发布准备与独立发布候选.md`。
  - 界面截图在 `05-开发记录/开发日志/附件/ES-INDUSTRY-CATEGORY-OPS-01/field-fix-2026-12-05/`，未入库。

## 6. 剩余阻塞与责任专项

以下两项都移交 **ES-RELEASE-MANAGEMENT-01** 处理，并登记在 `docs/releases/ES-RELEASE-MANAGEMENT-01/07-发布机制优化输入.md` §6 与 §7。

1. **Release Lineage SOURCE_ORDER_MISMATCH**：阻塞本任务的 FINAL FROZEN 与 CLOSED。
2. **releaseId/summary 不一致**：`/api/version` 的 `releaseId`/`summary` 仍为 ES-RELEASE-MANAGEMENT-01-P1，`webSha` 正确。
   - 统一发布机制处理，不单独为此再次部署。

本任务已停止进一步工程开发，等待以上阻塞解决。
