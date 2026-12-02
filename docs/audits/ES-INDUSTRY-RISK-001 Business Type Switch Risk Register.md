# ES-INDUSTRY-RISK-001 商户类别切换安全风险登记

状态：**OPEN — 已登记，未实施修复**。来源：ES-INDUSTRY-GOVERNANCE-001 调查。基线 `origin/main 6e34b076705450f30317ef029c4fd5412c7782ee`。
产品规则：Founder 2026-12-03 决策（商户类别为门店核心业务配置，见 §4）。修复方案见 `docs/architecture/ES-INDUSTRY-ROUTING-01 Business Type Routing and Cross-Category Regression Plan.md` §5。

证据分级：**已确认**＝基线源码可直接读出；**待验证**＝由源码推导，未运行测试或真实环境验证。

---

## 1. 已确认事实

| # | 事实 | 证据 |
| --- | --- | --- |
| F1 | 新开店（运营建租户、申请审批）都不设置类别，默认 `GENERAL` | `app/api/ops/tenants/route.ts:169-171`；`app/api/ops/applications/[id]/approve/route.ts:83-85`；`prisma/schema.prisma:278` |
| F2 | 老板可随时修改类别：后端只校验 `role === 'OWNER'` 和四值白名单 | `app/api/store/settings/route.ts:26,70-72,85-91` |
| F3 | 老板端有两个修改入口：`/dashboard` 店铺类别卡片（点击即保存，无二次确认）和 `/settings` 下拉 | `app/dashboard/page.tsx:1461-1497,558`；`app/settings/page.tsx:43,231` |
| F4 | 修改不写任何审计记录 | `app/api/store/settings/route.ts`（无 OperationLog 写入） |
| F5 | 运营后台只读显示类别，没有修改入口；运营 PATCH 只能改租户 tier/status | `app/ops/[tenantId]/page.tsx:368`；`app/api/ops/tenants/[tenantId]/route.ts:357-385` |
| F6 | 平板 5 处服务端检查要求 `FOOD`：切出 FOOD 后平板配对、会话、接单立即被拒（`STORE_UNAVAILABLE`/`OWNER_REQUIRED`） | `lib/tablet/auth.ts:41,56`；`pairing.ts:10`；`acceptance.ts:63`；`queries.ts:83` |
| F7 | 收银台在原因含 `BUSINESS_TYPE_NOT_FOOD` 时不挂载平板待处理提醒 | `app/cashier/page.tsx:2185,5268` |
| F8 | 堂食新业务要求 `FOOD`；已有账单的恢复入口与类别无关（只看门店 ACTIVE） | `lib/dine-in/eligibility.ts:62`；`app/api/dine-in/eligibility/route.ts:18-23` |
| F9 | 多单位/辅条码只对 RETAIL（含 ECOMMERCE）生效，按**当前**类别解析 | `lib/product-unit.ts:22-24,54-66` |
| F10 | Desktop 离线销售补同步时用**同步时刻**的门店类别解析商品单位 | `app/api/cashier/offline-sync/route.ts:194,259-264` |
| F11 | 修改类别不改写任何历史销售、商品或订单数据（只更新 `Store.businessType` 一列） | `app/api/store/settings/route.ts:159-166` |

## 2. 待验证风险

| # | 风险 | 推导依据 | 等级 |
| --- | --- | --- | --- |
| R1 | 餐饮店切出 FOOD 后，已提交未接单的平板订单在收银台**不可见**且**不可接单**；顾客已下单但厨房收不到 | F6 + F7。拒单 `rejectSubmission`（`lib/tablet/acceptance.ts:124`）未见类别检查，可能仍可拒单，未验证 | **高**（真实营业中断） |
| R2 | 餐饮店切出 FOOD 后，已在桌上的堂食账单仍可通过 RECOVERY 入口处理，但不能加菜、开新桌 | F8 | 中 |
| R3 | 零售店切出 RETAIL 后，扫辅条码返回 `PRODUCT_NOT_FOUND`，按箱/按件销售中断（商品数据保留） | F9 | 中 |
| R4 | 零售店切出 RETAIL 时，Desktop 尚未同步的离线辅条码销售同步失败，进入失败/人工处理 | F10 + F9 | **高**（已收款销售可能无法入账） |
| R5 | 老板在概览页误点即切换，无确认、无审计，事后无法追溯是谁、何时改的 | F3 + F4 | 中 |
| R6 | 新门店默认 GENERAL，若开通时未设置，餐饮/零售专属能力均不可用，门店需自行摸索修改 | F1 | 低 |
| R7 | 多门店租户内各门店类别不同时，批量导入多单位判断与销售判断不一致 | `lib/product-bulk-import/confirm.ts:222-227` vs F9 | 低 |

R1、R4 需在修复任务中用测试或安全代表性环境验证后才能定性为已确认。

## 3. 现状下的临时运营建议（不改代码）

- 运营告知 Diamond、大东北及其他营业门店：**不要在概览页或设置页修改店铺类别**；需要改时联系运营。
- 运营如需协助改类别，先人工确认：无待处理平板订单、无在桌堂食账单、Desktop 离线队列已清空。

## 4. 产品规则（Founder 2026-12-03 决策）

1. 类别原则上在门店创建或首次开通时确定。
2. 正式开通后，老板端概览中的店铺类别只读显示，商户不能自行切换。
3. 之后如需变更，由运营后台有权限的管理员处理。
4. 变更前必须检查受影响的未完成业务（堂食、平板订单等）。
5. 变更需二次确认并记录审计。
6. 不删除、不改写历史经营数据。
7. 必须有后端权限约束，不能只靠前端隐藏或禁用控件。

## 5. 关闭条件

本登记在以下全部满足后才可关闭：修复任务获 Founder 授权并实施；§5 方案中的后端约束、预检、审计上线；R1、R4 有测试或环境证据；合入 `origin/main` 且 Production 包含该变更（AGENTS §11）。
