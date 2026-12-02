# Business Continuity Protection — Founder 永久规则补充

批准来源：Founder 于 2026-12-02 的「E-Shop Engineering Skill 长期规则补充」明确批准。本文是现有 e-shop-engineering 的增补，不替代 Level 0、AGENTS、Workflow V2/V1、Scope Guard、Release Lineage、冻结、发布或 FIELD 规则，不建立新的治理体系、审批或风险等级。

## 1. 业态隔离回归

开发餐饮功能必须验证零售商户不受影响，反之亦然。检查功能入口、UI 渲染、后台轮询、API 请求及相关资源消耗；只隐藏 UI 不足以证明隔离。

复用现有统一商户业态和能力判断机制，例如当前 `lib/dine-in/eligibility.ts`、`/api/dine-in/eligibility` 和平板策略/恢复能力判断。不得通过指定商户 ID、storeCode 或商户名称硬编码隔离。测试可用匿名化代表性配置和合成标识，不能把生产商户标识写成产品放行条件。

保留已有业务恢复语义：新业务准入与已有订单恢复分别验证；关闭能力后不得把未处理业务藏掉，暂时网络 UNKNOWN 不等于已验证能力被撤销。隔离检查不能改变原权限或安全边界。

## 1A. INDUSTRY SCOPE 前置声明（2026-12-03 增补）

批准来源：Founder 于 2026-12-03 通过 ES-INDUSTRY-GOVERNANCE-001 调查报告并批准本增补。商户类别（`Store.businessType`：FOOD / RETAIL / SERVICE / GENERAL）是产品页面、功能模块和工程任务的统一分流依据；面向某一类别的专项开发，不得改变其他类别的既有页面、功能和正常营业流程。

新功能、优化和故障修复，在 Workflow V2 §2.1 现有 Preflight / 任务状态里写下面这段（同一记录，不另建表、不增加审批）：

```text
INDUSTRY SCOPE
目标类别 = FOOD / RETAIL / SERVICE / GENERAL / COMMON（公共核心）
标杆门店 = 大东北（FOOD）/ Diamond（RETAIL）/ N/A
能力归属 = 行业专属（写明模块路径）/ 公共共享（写明为什么各类别都需要）
非目标保护 = 不得改变的类别，以及受影响的入口、渲染、请求、轮询、运行任务
跨类别回归 = 按 §5 选定的测试和场景 / N/A 及理由
```

- **标杆门店只作开发与验收样板**：用其代表性配置和匿名化合成场景，不得把它的商户 ID、storeCode 或名称写成产品放行条件。服务、通用两类保持现有能力和兼容性，标杆填 N/A。
- **行业专属能力**：服务端按类别准入，前端按能力挂载入口，未启用时零请求、零轮询、零运行任务；以现有 `lib/dine-in/eligibility.ts`、`lib/tablet/*` 准入和 `useTabletSummary` 暂停逻辑为样板。复用现有类别判断（`lib/product-unit.ts` `isMultiUnitBusinessType`、堂食 eligibility）；在 `lib/business-type.ts` 获批实施前，不另造新的分散字面量判断。
- **公共共享能力**：目标类别写 COMMON；对所有适用类别保持行为一致，触及共享外壳时按 §5 选跨类别回归。**COMMON（公共核心及多类别共享能力）不等于 GENERAL 商户类别**；GENERAL 是合法的商户类别，不是"未分类"。
- **基础形态与能力开放分两层**：`Store.businessType` 决定行业基础产品形态；具体能力是否开放，仍叠加已有的行业适用性判断、能力开关、套餐、配置和权限。行业扩展挂在公共核心之上，不复制公共核心；隔离覆盖页面、功能模块、后端约束、运行任务和工程边界。
- **跨类别回归按风险比例选择**：沿用 L1/L2/L3、UI Fast Path 和里程碑 FIELD；低风险任务不要求全量测试或双门店 FIELD。声明本身不是 Gate，不改变任务等级。
- **类别是门店核心业务配置**（Founder 2026-12-03 最终决策）：由运营后台统一管理。现有商户锁定当前值，不重新选择、不批量迁移；新门店在运营创建或审批开通时选择。商户端不显示、不能修改类别，由后端强制；产品内部可读取可信类别做业务分流。运营变更须强身份校验、业务预检、二次确认、并发保护和审计；营业中、存在未完成堂食、待处理平板订单、受影响离线交易，或安全状态无法可靠确认（UNKNOWN）时禁止变更。类别变更与软件升级分开管理，不改写历史经营数据。开发任务不得新增或恢复商户端类别入口。现状差距与方案见 `docs/audits/ES-INDUSTRY-RISK-001 Business Type Switch Risk Register.md`。

## 1B. RELEASE IMPACT 前置声明（2026-12-03 增补）

批准来源同 §1A。保持统一代码主线、统一产品架构和统一云端 Production；不同类别、不同门店可在受支持的兼容范围内运行不同 Desktop 稳定版本，不因无关行业的新功能强制升级已稳定营业的商户。同一 Release 可被多个类别复用，不建行业长期分支或独立版本体系。

触及云端页面、API、数据库、Desktop / Runtime / Add-on 或本地协议的任务，在同一 Preflight 里写：

```text
RELEASE IMPACT
目标行业稳定基线 = 当前 Production SHA；标杆门店 Desktop / Runtime / Add-on / Installer 版本及其 FIELD 状态（未知写 UNKNOWN）
受影响类别及现有运行版本 = 每个类别 + 已知运行版本 / UNKNOWN
是否需要升级 = 不需要 / Desktop / Runtime / Add-on（写明原因）
兼容性 = 云端页面、API、数据库、本地协议对受支持旧客户端是否向后兼容
回归与回滚 = 按 §5 选取的回归；可信回滚目标（Production deployment / 安装包）
```

- Desktop 员工窗口从云端加载 `/desktop/pos`（`desktop/src/main/config.ts:106`），所以**云端 Web 发布会同时到达所有类别、所有 Desktop 版本**；不能依赖固定 Desktop 版本来隔离 Web 改动，必须依赖 §1A 的类别分流和跨类别回归。
- 公共核心和数据库变更优先保持对受支持客户端的向后兼容。
- 每个 Release 对各类别的验证状态和适用范围，记在现有 Release / Acceptance 证据中（例如注明"FOOD 已验证 / RETAIL 已回归 / SERVICE、GENERAL 不适用"），不另建版本平台。当前各类别稳定基线汇总见 `docs/architecture/ES-INDUSTRY-RELEASE-BASELINE-001 Industry Stable Baseline Register.md`。
- 只描述云端无关、纯文档或纯文案的 L1 任务写 N/A 即可。声明不是 Gate，不改变 L1/L2/L3、Release Lineage 或 FIELD 规则。

## 2. 核心营业操作保护

收银、扫码、支付、挂单、接单、交班、打印、顾客屏等关键营业操作，即使没有修改业务核心代码，也必须保证入口可见性、可达性及完整操作链路。

涉及这些操作的页面布局、组件、折叠、分类或尺寸变化，验证从入口发现、点击/键盘/扫码触发到操作结果的受影响链路；覆盖代表性分类/商品数量、滚动、默认折叠、实际屏幕尺寸，不能只检查 DOM 存在或 handler 未变。既有关键能力不得因这些展示因素而不可用。

## 3. 真实商户发布保护

公共收银页面或共享营业能力变更，发布前必须覆盖现有营业商户的代表性使用场景。按实际影响面选择零售、餐饮、Browser、Desktop、Local First、实际屏幕尺寸及相关硬件链路；每项注明覆盖理由或 N/A 理由，不要求每次任务覆盖所有组合。

优先复用可重复自动化及已有代表性测试环境，使用合成交易/模拟硬件验证软件边界；不得制造虚假生产交易、提前结束真实班次或用重复交易验证打印。依赖现场设备、真实屏幕或硬件的未验证结果，如实记为待验，沿用原里程碑/Release/FIELD 规则处理。自动化、HTTP 200、ACK 或部署 READY 不能产生 FIELD VERIFIED。

## 4. 嵌入现有执行机制

- **Preflight**：在现有 Readiness 或任务状态中写明受影响业态、关键入口/链路、代表性场景、可复用测试及缺口；按当前 L1/L2/L3 判级和 UI Fast Path 规则执行。不为本规则另建审批表。未改核心逻辑不免除入口与链路验证。
- **实现/回归**：先发现现有测试，补实际缺失且与影响面有关的断言；核对 UI 和网络请求/轮询次数、禁用与卸载清理等资源行为。需要时补资源测量，不能把请求数当成完整 CPU/内存性能证明。修餐饮时验证零售，修零售时验证餐饮；共用入口同时检查适用业态。
- **原 Release Gate**：将所选场景、命令、精确候选 SHA/tree、环境、结果、原始证据和未验项写入已有 Release/Acceptance 证据包，由原独立审查及发布门禁核对。相关必需测试 FAIL、未执行或必要证据 UNKNOWN 时不得称通过或发布；按既有规则处理。CORE、build 或 CI 绿灯不代表另行运行的浏览器/硬件场景通过。
- **比例与里程碑**：沿用 L1/L2/L3 和 Milestone FIELD，不要求所有低风险任务全量真机验收，不因本补充自动升级风险或增加审批。L3、冻结、精确授权和相关发布前必须清偿的 FIELD 债务仍按原规则。已有里程碑聚合许可不被取消。
- **边界**：不追溯重签、改写或激活既有精确候选；不改变 Diamond 当前 FIELD_PENDING 验收与闭环；不授权 Production、merge、迁移、真实交易或硬件操作。

## 5. 现有机制的查找入口

在当前可信 checkout 中核对实际文件与命令，不把此列表当作永久测试全集：

| 影响面 | 现有机制 | 证据边界 |
| --- | --- | --- |
| 零售/餐饮收银、轮询、交班入口 | `tests/cashier-retail-regression.spec.ts` | 实际 React 组件 + 合成 HTTP/Desktop bridge；80 分类，1024×600、1366×768、1920×1080；不是实体出纸或完整收款验收 |
| 平板接单、禁用/恢复、卸载与轮询 | `tests/tablet-order-ui.spec.ts`、`tests/tablet-order-postgres.test.ts` | 部分用例需要一次性 loopback PostgreSQL/HTTP；缺环境不能记 PASS |
| 已有 CORE / Integration | `npm run test:core`、`npm run test:integration`、`scripts/test/manifests/` | 由当前清单/runner 决定覆盖；root runner 不收集 Playwright `*.spec.ts` |
| 顾客屏、支付/挂单、扫码、Local First、打印 | 从 `tests/`、`desktop/tests/`、当前冻结与 Acceptance 中发现专项测试 | 依影响面选取，不用静态文案/源码匹配替代完整受影响操作链 |
| Preflight / Release / FIELD | Workflow V2 §2.1、§5.5、§9.1；STORE_ASSISTANT 工作流 §4.5；UI Fast Path §§4–7；Risk-Based Delivery | 在既有记录和审批节点内执行；不新增 Gate |

**跨类别回归选取（§1A 用）**：计划 diff 触及下列行业交叉点时，上表前两行的 Playwright 测试为必选，结果写入现有 Release/Acceptance 证据；未触及时按影响面自选或写 N/A 理由。

| 触及路径 | 必选 |
| --- | --- |
| `app/cashier/page.tsx`、`app/desktop/pos/**`、`app/home/computer-client/**` | `cashier-retail-regression.spec.ts` + `tablet-order-ui.spec.ts` |
| `app/desktop/tablet/**`、`app/desktop/dine-in/**`、`lib/tablet/**`、`lib/dine-in/**`、`app/api/tablet*/**`、`app/api/dine-in/**` | `cashier-retail-regression.spec.ts`（证明零售不受影响）+ `tablet-order-ui.spec.ts` |
| `lib/product-unit.ts`、`app/api/cashier/store/**`、多单位/辅条码相关商品与销售接口 | 现有多单位相关测试（`tests/product-sku-search.test.ts`、`tests/cashier-large-cart-query.test.cjs` 等）+ `cashier-retail-regression.spec.ts` |
| 读写 `Store.businessType` 或类别判断函数 | 上述三行中受影响的全部 |

这只是选取规则，不是新 Gate；L1 文档/文案任务、未触及上述路径的任务不受此表约束。

本补充由 Skill 入口按影响面加载；仓库 SOP 接入在获准合入可信 main 后生效。安装的 Skill 补充直接依据本次 Founder 明确批准执行，不能据此声称仓库已合并或机器门禁已自动接入。
