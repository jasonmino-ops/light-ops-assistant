# Business Continuity Protection — Founder 永久规则补充

批准来源：Founder 于 2026-12-02 的「E-Shop Engineering Skill 长期规则补充」明确批准。本文是现有 e-shop-engineering 的增补，不替代 Level 0、AGENTS、Workflow V2/V1、Scope Guard、Release Lineage、冻结、发布或 FIELD 规则，不建立新的治理体系、审批或风险等级。

## 1. 业态隔离回归

开发餐饮功能必须验证零售商户不受影响，反之亦然。检查功能入口、UI 渲染、后台轮询、API 请求及相关资源消耗；只隐藏 UI 不足以证明隔离。

复用现有统一商户业态和能力判断机制，例如当前 `lib/dine-in/eligibility.ts`、`/api/dine-in/eligibility` 和平板策略/恢复能力判断。不得通过指定商户 ID、storeCode 或商户名称硬编码隔离。测试可用匿名化代表性配置和合成标识，不能把生产商户标识写成产品放行条件。

保留已有业务恢复语义：新业务准入与已有订单恢复分别验证；关闭能力后不得把未处理业务藏掉，暂时网络 UNKNOWN 不等于已验证能力被撤销。隔离检查不能改变原权限或安全边界。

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

本补充由 Skill 入口按影响面加载；仓库 SOP 接入在获准合入可信 main 后生效。安装的 Skill 补充直接依据本次 Founder 明确批准执行，不能据此声称仓库已合并或机器门禁已自动接入。
