# ES-INDUSTRY-ROUTING-01 商户类别统一分流与跨类别回归保护方案

状态：**PLAN ONLY — 未实施**。依据：ES-INDUSTRY-GOVERNANCE-001 调查报告（Founder 2026-12-03 通过）。调查基线 `origin/main 6e34b076705450f30317ef029c4fd5412c7782ee`。

本方案只描述最小实施路径。任何一步实施都须由 Founder 另行授权，并按当时的 L1/L2/L3、Scope Guard 和 Release 规则执行。不集中迁移现有 39 个读取 `businessType` 的文件，不重构 `/cashier`，不新增类别，不改 schema，不拆版本。

---

## 1. 现状（已确认）

| 项 | 现状 | 证据 |
| --- | --- | --- |
| 唯一类别数据源 | `Store.businessType` 字符串，默认 `GENERAL` | `prisma/schema.prisma:278` |
| 写入白名单 | `['FOOD','RETAIL','SERVICE','GENERAL']` | `app/api/store/settings/route.ts:26` |
| 已有判断 | 餐饮：`lib/dine-in/eligibility.ts:62`、`lib/tablet/*` 5 处；零售：`lib/product-unit.ts:22` `isMultiUnitBusinessType`（含白名单外 `ECOMMERCE`） | 调查报告 §2 |
| 范式 | `lib/tier.ts` 是套餐档位的单一事实来源，禁止调用方手写字面量 | `lib/tier.ts:1-13` |
| 前端全局上下文 | `/api/me` 不返回类别 | `app/api/me/route.ts:14-30` |
| 前端餐饮判断 | 解析堂食接口原因串 `BUSINESS_TYPE_NOT_FOOD` | `app/cashier/page.tsx:2185`、`app/home/computer-client/page.tsx:167` |

---

## 2. 统一类别识别与能力判断入口（最小设计）

### 2.1 新增一个纯函数模块 `lib/business-type.ts`（照搬 `lib/tier.ts` 范式）

```ts
// 草案，未实施
export const BUSINESS_TYPES = { FOOD: 'FOOD', RETAIL: 'RETAIL', SERVICE: 'SERVICE', GENERAL: 'GENERAL' } as const
export type BusinessType = typeof BUSINESS_TYPES[keyof typeof BUSINESS_TYPES]

/** 未知值 → GENERAL；'ECOMMERCE' 视作 RETAIL（兼容 lib/product-unit.ts 现有语义）。 */
export function normalizeBusinessType(v: string | null | undefined): BusinessType

/** 行业能力：只描述"类别是否允许"，不替代各模块自己的开关与准入。 */
export type IndustryCapability = 'DINE_IN' | 'TABLET_ORDERING' | 'MULTI_UNIT'
export function businessTypeAllows(type: string | null | undefined, cap: IndustryCapability): boolean
//   DINE_IN / TABLET_ORDERING → FOOD
//   MULTI_UNIT                → RETAIL（含 ECOMMERCE）

export function isFoodStore(type: string | null | undefined): boolean
export function isRetailStore(type: string | null | undefined): boolean
```

设计约束：

- **只管"类别是否允许"**。真正启用仍由已有开关叠加决定：堂食 = 类别 + `V3PrintControlPlane.mode` + Desktop；平板 = 类别 + USD + `TabletStorePolicy`；多单位 = 类别。厨房单、Local First、库存、支付等公共能力**不进入**本模块。
- **无 I/O、无 Prisma 依赖**，前后端共用，可被 Desktop/Electron 端引用。
- **不改 schema、不加 DB 约束**；白名单仍以 `app/api/store/settings/route.ts` 为写入边界（实施时改为引用本模块常量）。
- `isMultiUnitBusinessType` 保留导出，内部改为调用 `businessTypeAllows(..., 'MULTI_UNIT')`，行为不变。

### 2.2 前端读取入口

- `/api/me` 增加 `businessType`（已归一化）与 `industryCapabilities: IndustryCapability[]`（只按类别计算，不含运行开关）。只增不删字段，旧客户端无影响。
- `WorkModeProvider` 暴露 `businessType`，与 `tier` 并列。页面、导航、功能入口按它分流。
- 收银台与 `/home/computer-client` 在实施时改为读取显式字段（eligibility 响应增加 `businessType` 或 `capabilities`），不再解析 `BUSINESS_TYPE_NOT_FOOD` 原因串。原因串保留以兼容旧版 Desktop。
- 非 FOOD 门店不再请求 `/api/dine-in/eligibility`，**但**仍需保留遗留堂食账单的恢复入口：恢复判断改为只在 `hasActiveMeals` 可能为真时查询（细节在实施任务中设计并测试）。

### 2.3 收编策略（不集中迁移）

| 时机 | 动作 |
| --- | --- |
| 第一步（独立小任务，L2） | 新增 `lib/business-type.ts` + 单元测试；`lib/product-unit.ts`、`lib/dine-in/eligibility.ts`、`app/api/store/settings/route.ts` 三处改为引用（行为不变）；`/api/me` 增字段。 |
| 之后 | 任何任务触碰到某个读取 `businessType` 的文件时，顺带改为引用新模块（Boy Scout 规则，只限已在 Scope 内的文件）。 |
| 禁止 | 为收编而单独打开其他文件；顺带改动收银台结构。 |

`lib/tablet/*` 的 SQL 内联判断（`auth.ts`、`acceptance.ts`）位于冻结的平板 L3 范围，**不纳入第一步**；仅在平板后续授权任务中再评估。

### 2.4 涉及的受保护/冻结路径（实施时）

- `lib/product-unit.ts`、`lib/dine-in/**`、`app/api/store/settings/**`、`app/api/me/**`：不在 `gate-config.json` forbidden_paths；需做 Frozen Surface 路径核查（平板/堂食/库存冻结记录）。
- `app/cashier/page.tsx`、`app/api/cashier/**`、`app/dashboard`：在 forbidden_paths，需 task-scoped exception + Founder 授权，因此**放到第二步以后**、随具体收银台任务处理。

---

## 3. 跨类别回归保护方案

### 3.1 复用的现有测试

| 测试 | 证明什么 | 运行方式 / 限制 |
| --- | --- | --- |
| `tests/cashier-retail-regression.spec.ts`（14 场景） | 零售收银零平板 summary 请求；餐饮启停、积压恢复、UNKNOWN；交班入口在 80 分类、1024×600 / 1366×768 / 1920×1080 下可达 | `npx playwright test tests/cashier-retail-regression.spec.ts --project=chromium --workers=1`；全部 HTTP 被拦截，无生产请求；macOS 沙箱内可能因 MachPort 启动失败，须如实记录 |
| `tests/tablet-order-ui.spec.ts` | 零售和关闭的餐饮工作区无平板控件（`:539`）；轮询退避与卸载清理；平板主链路 | 部分用例需一次性 loopback PostgreSQL/HTTP；缺环境不能记 PASS |
| 多单位相关测试（`tests/product-sku-search.test.ts`、`tests/cashier-large-cart-query.test.cjs` 等） | 零售辅条码、多单位解析 | `npx tsx` / node |

### 3.2 接入现有工作流（已在本轮治理收口中落地为文字规则）

1. **Preflight**：INDUSTRY SCOPE 声明写明"跨类别回归"一项（Business Continuity §1A）。
2. **选取**：按 Business Continuity §5「跨类别回归选取」表——触及行业交叉路径时两条 Playwright 为必选；其他任务按影响面选或写 N/A。
3. **Release Gate**：结果写入既有 Release/Acceptance 证据包，由原审查和 Release Gate 核对（SOP §4.5）。必选项 FAIL / 未运行 / 环境 UNKNOWN 不得放行。
4. **比例**：L1 文档、文案、无关路径任务不受约束；不要求双门店 FIELD。真实设备与纸样仍走里程碑 FIELD。

### 3.3 接入 CI（建议，未实施，需单独授权）

现状：`.github/workflows/cloud-ci.yml` 不运行 Playwright，root runner 不收集 `*.spec.ts`。

最小建议：在 `cloud-ci.yml` 新增一个**按路径触发**的 job，只在 PR diff 命中 §5 表中路径时运行 `cashier-retail-regression.spec.ts` 和 `tablet-order-ui.spec.ts` 中不依赖 PostgreSQL 的用例。理由：把已发生过的零售回归（ES-CASHIER-REGRESSION-01）从"规则要求"升级为"机器强制"。

风险：CI 是工作流资产（AGENTS §6 不适用 Docs-only 例外），需按普通 Release Lineage Gate、Scope Guard（`scripts/guards` / `docs/change-gates` 相关）和 Founder 授权执行；需先确认 CI 运行器能启动 Chromium。

---

## 4. 实施顺序建议

| 序 | 内容 | 等级（预估） | 是否需要 Founder 新授权 |
| --- | --- | --- | --- |
| 1 | `lib/business-type.ts` + 单测 + 三处引用 + `/api/me` 增字段 | L2 | 是 |
| 2 | CI 路径触发跨类别回归 job | L2 | 是 |
| 3 | 收银台改读显式能力字段、非 FOOD 跳过 eligibility（保留恢复） | L2，触 forbidden path | 是（含 exception） |
| 4 | 类别变更收归运营后台（§5，风险见 ES-INDUSTRY-RISK-001）。R1/R4 风险最高，**建议排在第 1 位之前或与之同批** | L2，触 forbidden path `app/dashboard` | 是（含 exception） |
| — | 其余 39 文件 | 随相关任务逐步收编 | 随原任务 |

---

## 5. 类别变更收归运营后台（Founder 2026-12-03 决策）

规则原文见 `docs/audits/ES-INDUSTRY-RISK-001 Business Type Switch Risk Register.md` §4。以下为最小实施方案，**未实施**。

### 5.1 现有机制核查与复用

| 环节 | 现状 | 复用 |
| --- | --- | --- |
| 运营建租户 | `POST /api/ops/tenants` 建店不设类别（`app/api/ops/tenants/route.ts:164-171`） | 在同一请求加可选 `businessType` |
| 申请审批开店 | `POST /api/ops/applications/[id]/approve` 建店不设类别（`approve/route.ts:83-85`） | 同上，由运营在审批时选择；`StoreApplication` **不加字段** |
| 老板端修改 | `PATCH /api/store/settings`（`route.ts:85-91`）；`/dashboard` 卡片、`/settings` 下拉 | 后端拒绝变更；前端改只读 |
| 运营权限 | `OpsRole = SUPER_ADMIN / OPS_ADMIN / BD`，`hasOpsRole` 分级（`lib/ops-auth.ts:30,124-127`）；高风险写入用 `getFkBackedOpsAdminIdentity`，要求真实在职 OpsAdmin（`lib/ops-auth.ts:134-147`） | 类别变更要求 `OPS_ADMIN` 及以上 + 真实 OpsAdmin 身份 |
| 运营门店级写接口样板 | `PATCH /api/ops/stores/[storeId]/e-life-featured`（`route.ts:12-17`） | 同目录新增 `business-type` 路由 |
| 审计 | `OperationLog`（`schema.prisma:860-885`）已被运营写接口使用，`payloadSnapshot` 记 before/after（`app/api/ops/stores/[storeId]/customers/[telegramId]/route.ts:69-86`） | 复用，**不加新表** |
| 未完成业务查询 | 堂食 `hasActiveMeals`（`lib/dine-in/commands.ts`，eligibility 已调用）；平板 summary 的 `pendingCount` 等（`lib/tablet/queries.ts:70-85`） | 预检直接调用，不复制 SQL |
| 运营门店详情 | `app/ops/[tenantId]/page.tsx:368` 已只读显示类别 | 在旁边加"变更类别"按钮 |

### 5.2 后端约束（规则 2、3、7）

1. **老板端**：`PATCH /api/store/settings` 收到 `businessType` 且**与当前值不同** → `403 { error: 'BUSINESS_TYPE_OPS_MANAGED' }`；与当前值相同 → 忽略（`/settings` 表单保存时会连同原值一起提交，`app/settings/page.tsx:143`，不能因此让改店名失败）。GET 不变。
2. **运营端**：新增 `app/api/ops/stores/[storeId]/business-type/route.ts`
   - `GET` = 预检，只读：返回 `from`、阻断项、提示项。
   - `POST { to, expectedFrom, reason, acknowledgeWarnings }`：
     - 身份：`getFkBackedOpsAdminIdentity(req, 'OPS_ADMIN')`，否则 403；BD 不可变更。
     - 事务内 `SELECT ... FOR UPDATE` 门店行，`businessType !== expectedFrom` → `409 BUSINESS_TYPE_CHANGED`（防并发与过期页面）。
     - 事务内**重新预检**；有阻断项 → `409 BUSINESS_TYPE_CHANGE_BLOCKED` + 清单；有提示项而 `acknowledgeWarnings !== true` → `409 WARNINGS_NOT_ACKNOWLEDGED`。
     - 只更新 `Store.businessType`，同一事务写 `OperationLog`：`actionType='OPS_STORE_BUSINESS_TYPE_CHANGE'`，`payloadSnapshot = { from, to, reason, opsAdminId, opsAdminRole, preflight }`。审计写入失败则整体回滚（不同于 customers 路由的"不阻塞"写法）。
3. **建店/审批**：可选 `businessType`，经 `normalizeBusinessType` 校验；缺省仍为 `GENERAL`，与现状兼容。同一事务写 `OperationLog`（`OPS_STORE_BUSINESS_TYPE_SET`）。

### 5.3 预检内容（规则 4）

| 变更方向 | 阻断（必须先处理） | 提示（运营确认后可继续） |
| --- | --- | --- |
| 从 FOOD 切出 | 平板待接单/待处理提交 > 0（R1）；在桌堂食账单（`hasActiveMeals`） | 已配对平板设备将失效；平板策略保留但不可用 |
| 从 RETAIL 切出 | — | 启用辅条码的商品数（R3）；**运营须确认该门店 Desktop 离线队列已清空**（R4：服务端看不到 Desktop 本地队列，只能人工确认） |
| 切入 FOOD / RETAIL | — | 专属能力仍需各自开关（V3、TabletStorePolicy 等）单独启用 |
| GENERAL ↔ SERVICE | — | — |

预检只读，不自动关闭、取消或改写任何订单；阻断项须门店按现有流程处理完。

### 5.4 前端（规则 2、5）

- `/dashboard` 店铺类别卡片改为只读显示 + "如需变更请联系运营"（`app/dashboard` 是 forbidden path，需 task-scoped exception）。
- `/settings` 类别下拉改为只读文本。
- 运营门店详情：点"变更类别" → 调 GET 预检展示结果 → 二次确认弹窗（显示门店名、from → to、提示项勾选、填写原因）→ POST。
- 新增 i18n key 须 zh / km / en 同时添加。

### 5.5 数据与兼容（规则 6）

- 不改 schema、不加 migration、不改写 `SaleRecord`、`Product`、堂食/平板历史记录；变更只影响**之后**的能力判断。
- 现有门店类别值保持不变；默认值仍是 `GENERAL`。
- 已发布 Desktop 客户端通过 Web 收银页工作，不受影响。

### 5.6 验证（实施时）

- 单测/路由测试：老板改不同值 403、改相同值成功、改店名不受影响；运营 BD 403、OPS_ADMIN 成功；`expectedFrom` 不符 409；阻断/提示分支；审计记录内容；审计失败回滚。
- 现有 `tests/settings-center-static.test.cjs`、`tests/settings-center-browser.spec.ts`、`tests/dashboard-print-settings-mobile.test.ts` 回归（均引用 businessType）。
- R1、R4 用测试或安全代表性环境验证后更新风险登记。
- 不在 Diamond、大东北做真实切换试验。

### 5.7 等级与授权（预估）

L2：权限与写入接口变化、触 `app/dashboard` forbidden path；不涉及支付、schema、migration。需 Founder 实施授权、task-scoped exception（`app/dashboard`）和 Frozen Surface 路径核查。

## 6. 不做的事

不新增类别；不改 `Store.businessType` 类型或默认值；不加 DB 约束；不整体重构 `/cashier`；不移动平板/堂食模块；不改动 Diamond 店级恢复件（另作 Legacy 登记）；不为 SERVICE/GENERAL 增加能力。
