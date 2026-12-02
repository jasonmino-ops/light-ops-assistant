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
- **不改 schema、不加 DB 约束**；类别写入边界改为运营后台接口（见 §4），校验引用本模块常量；商户端接口不再接受类别变更。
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

最小建议：在 `cloud-ci.yml` 新增一个**按路径触发**的 job，只在 PR diff 命中 Business Continuity §5「跨类别回归选取」表中路径时运行 `cashier-retail-regression.spec.ts` 和 `tablet-order-ui.spec.ts` 中不依赖 PostgreSQL 的用例。理由：把已发生过的零售回归（ES-CASHIER-REGRESSION-01）从"规则要求"升级为"机器强制"。

风险：CI 是工作流资产（AGENTS §6 不适用 Docs-only 例外），需按普通 Release Lineage Gate、Scope Guard（`scripts/guards` / `docs/change-gates` 相关）和 Founder 授权执行；需先确认 CI 运行器能启动 Chromium。

---

## 4. 类别管理收归运营后台（Founder 2026-12-03 最终决策）

本节替代此前尚未执行的"老板端改只读"方案。规则原文见 `docs/audits/ES-INDUSTRY-RISK-001 Business Type Switch Risk Register.md` §4。**未实施。**

### 4.1 现有机制核查与复用

| 环节 | 现状 | 复用 / 最小改动 |
| --- | --- | --- |
| 运营建租户 | `POST /api/ops/tenants` 建店不设类别，默认 GENERAL（`app/api/ops/tenants/route.ts:164-171`） | 请求增加**必填** `businessType`（运营后台表单必选，接口对缺省返回 400；GENERAL 是合法选项） |
| 申请审批开店 | `POST /api/ops/applications/[id]/approve` 不设类别（`approve/route.ts:83-85`） | 同上，运营审批时必选；`StoreApplication` 不加字段 |
| 现有门店 | 类别值已存在于 `Store.businessType` | **全部锁定当前值**：不重新选择、不批量迁移、不改数据；"锁定"即"商户端不可写"，不加锁定字段、不做 migration |
| 老板端 | `/dashboard` 店铺类别卡片（`app/dashboard/page.tsx:558,1461-1497`）、`/settings` 类别下拉（`app/settings/page.tsx:43,231`）、`PATCH /api/store/settings`（`route.ts:85-91`） | 前端**整项隐藏**；后端拒绝商户写入 |
| 运营权限 | `OpsRole` 分级 + `getFkBackedOpsAdminIdentity` 强身份（`lib/ops-auth.ts:30,124-147`） | 设置/变更要求 OPS_ADMIN 及以上且为真实在职 OpsAdmin |
| 运营门店级写接口样板 | `PATCH /api/ops/stores/[storeId]/e-life-featured` | 同目录新增 `business-type` 路由 |
| 审计 | `OperationLog`（`schema.prisma:860-885`），运营写接口已记 before/after（`app/api/ops/stores/[storeId]/customers/[telegramId]/route.ts:69-86`） | 复用，不加新表 |
| 业务状态 | 堂食 `hasActiveMeals`（`lib/dine-in/commands.ts:681`）、平板汇总（`lib/tablet/queries.ts:70-85`）、`PosSession.status`（`schema.prisma:1701`）、`OfflineSaleSyncMap` PENDING/FAILED（运营健康页已在用，`app/api/ops/health/route.ts:312-316`）、设备 `lastSeenAt`（`DesktopDevice`/`BrowserPosDevice`） | 预检直接调用这些现有查询 |
| 运营门店详情 | `app/ops/[tenantId]/page.tsx:368` 只读显示类别 | 增加"变更类别"操作 |

### 4.2 后端约束（不依赖前端隐藏）

1. **商户端** `PATCH /api/store/settings`：请求含 `businessType` 且与当前值不同 → `403 { error: 'BUSINESS_TYPE_OPS_MANAGED' }`；与当前值相同 → 忽略。前端隐藏后正常不会再提交该字段，此规则同时兼容旧缓存页面，且**不影响店名、币种、联系方式等其他资料修改**。`GET` 仍返回 `businessType`，供产品内部分流读取（不在商户界面展示设置项）。
2. **运营端** `app/api/ops/stores/[storeId]/business-type/route.ts`：
   - `GET`：只读预检，返回 `from`、阻断项、UNKNOWN 项。
   - `POST { to, expectedFrom, reason, confirmText }`：
     - 强身份：`getFkBackedOpsAdminIdentity(req, 'OPS_ADMIN')`，否则 403。
     - 二次确认：`confirmText` 必须等于门店 storeCode（与前端二次确认弹窗配套，防误点）。
     - 并发保护：事务内锁门店行；`businessType !== expectedFrom` → `409 BUSINESS_TYPE_CHANGED`。
     - 事务内重新预检：任一阻断或 UNKNOWN → `409 BUSINESS_TYPE_CHANGE_BLOCKED` + 清单。**没有"确认后放行"的提示项**：UNKNOWN 不视为安全。
     - 只更新 `Store.businessType` 一列；同一事务写 `OperationLog`（`actionType='OPS_STORE_BUSINESS_TYPE_CHANGE'`，`payloadSnapshot={ from, to, reason, opsAdminId, opsAdminRole, preflight }`）；审计失败整体回滚。
3. **建店/审批**：`businessType` 必填并校验；同事务写 `OperationLog`（`OPS_STORE_BUSINESS_TYPE_SET`）。

### 4.3 业务预检（营业安全）

服务端没有"营业会话/开班"模型（交班只是客户端报表），因此"营业中"用可观察信号判定，任一为真即阻断；任一查询失败即 UNKNOWN，同样阻断。

| 检查 | 阻断条件 | 数据来源 |
| --- | --- | --- |
| 近期营业 | 最近 N 分钟有销售（N 实施时定，建议 30） | `SaleRecord.createdAt` |
| 终端在线 | 门店任一 Desktop / Browser POS 设备最近 N 分钟有心跳 | `DesktopDevice.lastSeenAt`、`BrowserPosDevice.lastSeenAt` |
| 收银进行中 | `PosSession.status` 为 DRAFT / AWAITING_PAYMENT | `PosSession` |
| 待支付 | 未完成的挂单 / KHQR 待支付 / 未完结顾客订单 | 现有订单与支付状态 |
| 堂食 | `hasActiveMeals` 为 true **或 null** | `lib/dine-in/commands.ts:681` |
| 平板 | 待接单、已接单未通知、活动平板会话 > 0 | `lib/tablet/queries.ts` 汇总 |
| 已上送离线单 | `OfflineSaleSyncMap` 存在 PENDING / FAILED | 同运营健康页 |
| 终端本地离线队列 | **服务端目前不可见 → UNKNOWN → 阻断** | 见 4.4 |

### 4.4 终端本地离线队列（R4）与终端一致性

- **现状**：Desktop / Browser 收银的离线单存在终端本地（`lib/cashier-offline-db.ts`），同步按钮在收银页（`app/cashier/page.tsx:3450,5018`）。服务端在单据上送前看不到它，因此按决策应视为 UNKNOWN。
- **最小方案（不改 schema）**：收银页在线时，在已有的设备鉴权请求里附带本地待同步数量，服务端把最新一次上报写入 `OperationLog`（`actionType='TERMINAL_OFFLINE_QUEUE_REPORT'`，`payloadSnapshot={ deviceId, pendingCount, reportedAt }`）。预检要求：该门店近 30 天出现过的每台终端，在门店最后一笔销售之后都有一次 `pendingCount=0` 的上报；否则 UNKNOWN 阻断。
- **类别变更与离线单时序（R4 延伸）**：变更前离线收款、变更后才上送的单据，`offline-sync` 按同步时刻类别解析（`app/api/cashier/offline-sync/route.ts:259-264`），可能失败。预检保证变更时无待上送单；实施阶段另需验证"变更后终端仍持有旧商品缓存"是否会产生新离线单——由"变更只在门店停业、终端离线时进行，下次开机重新加载"约束，并在 R4 针对性测试中覆盖。
- **Browser / Desktop / Local First 配置刷新**：服务端判断每次请求都读数据库当前值（权威）；收银页在加载时读取门店信息、在聚焦/操作员变化时重新查询堂食资格（`app/cashier/page.tsx:2148-2201`）。由于变更只在终端离线时允许，下次启动即一致；Local First 本地打印不读取类别（打印按 `printKitchenTicket` 和 V3 模式），不受影响。实施时须实测确认，未测前记 UNKNOWN。

### 4.5 前端

- `/dashboard`：删除店铺类别卡片的挂载（整项隐藏）。`app/dashboard` 是 forbidden path，需 task-scoped exception。
- `/settings`：隐藏类别字段，保存请求不再携带 `businessType`。
- 运营后台：建租户、审批开店表单增加必选类别；门店详情增加"变更类别"：先显示预检结果 → 二次确认弹窗（门店名、from → to、原因、输入 storeCode）→ 提交。
- 新增文案 zh / km / en 同时添加。
- 顾客端按类别显示的标签和模板（`app/m/[storeCode]`、`/menu`、E-Life）属于产品内部读取类别做展示分流，不是设置项，**不改**。

### 4.6 数据与兼容

不改 schema、不做 migration、不改写任何历史经营数据；变更只影响之后的判断。不加锁定字段。现有门店类别值不变。

---

## 5. 发布与客户端兼容（Founder 决策 §4）

- Desktop 从云端加载 `/desktop/pos`（`desktop/src/main/config.ts:106`）：**本方案全部改动都是云端 Web/API 改动，不需要升级任何门店 Desktop、Runtime、Add-on 或 Installer**。
- 商户端接口变化向后兼容：旧页面仍提交原值 → 被忽略，不报错。
- 运营接口为新增，不影响现有客户端。
- 类别变更与软件升级分开：类别变更是运营数据操作，不随 Release 发生；Release 不改变任何门店类别值。
- 当前各类别稳定基线见 `docs/architecture/ES-INDUSTRY-RELEASE-BASELINE-001 Industry Stable Baseline Register.md`。

---

## 6. 下一阶段最小实施方案：顺序、测试与发布

| 序 | 内容 | INDUSTRY SCOPE | 等级（预估） | 主要测试 |
| --- | --- | --- | --- | --- |
| P1 | **类别管理收归运营**：商户端后端拒绝写入 + `/dashboard`、`/settings` 隐藏类别；运营建店/审批必选类别；运营变更接口（强身份、预检、二次确认、并发保护、审计）；终端离线队列上报 | COMMON（门店核心配置）；保护 FOOD/RETAIL/SERVICE/GENERAL 现有营业 | L2（权限/写接口，触 forbidden path `app/dashboard`、`app/api/cashier`） | 路由单测（商户 403/同值放行/改店名不受影响；BD 403；expectedFrom 409；每项阻断与 UNKNOWN；审计回滚）；`settings-center-*`、`dashboard-print-settings-mobile` 回归；`cashier-retail-regression.spec.ts`（收银页附带上报）；**R1、R4 针对性测试** |
| P2 | `lib/business-type.ts` + 单测；`lib/product-unit.ts`、`lib/dine-in/eligibility.ts`、`app/api/store/settings` 三处引用；`/api/me` 增加类别字段 | COMMON | L2 | 新单测；多单位、堂食资格现有测试；`cashier-retail-regression.spec.ts` + `tablet-order-ui.spec.ts` |
| P3 | CI 按路径触发跨类别 Playwright 回归 | COMMON（工程） | L2（CI 资产，不适用 Docs-only 例外） | CI 自测 |
| P4 | 收银台改读显式能力字段；非 FOOD 跳过堂食资格请求（保留恢复） | FOOD/RETAIL 交叉 | L2（触 `app/cashier/page.tsx`） | 两条 Playwright 必选 |
| — | 其余 39 个文件 | 随相关任务顺带收编 | 随原任务 | 随原任务 |

**发布顺序**：每项单独候选、单独 Release；P1 先行（直接降低真实门店误操作风险）。每项按现有 Release Lineage、Release/Acceptance 证据包和独立审查执行；在门店空闲时段发布；发布后只读核验 Diamond、大东北收银页可用，不做真实交易或类别切换试验。P1 发布后 FIELD 只需确认商户端看不到类别设置、运营端可见且预检能阻断，不需要双门店完整 FIELD。

**回滚**：P1–P4 都是 Web 改动，可信回滚目标为发布前的 Production deployment（当前 `dpl_HrDUzCuEoHAFjGYqqbTz7M5sh13N` / `3ca8ea73`）。

---

## 7. 不做的事

不新增类别；不改 `Store.businessType` 类型或默认值；不加锁定字段、DB 约束或 migration；不批量修改现有类别；不整体重构 `/cashier`；不建能力管理中心；不移动平板/堂食模块；不改动 Diamond 店级恢复件（另作 Legacy 登记）；不为 SERVICE/GENERAL 增加能力；不升级门店客户端；不建行业分支或行业版本体系。
