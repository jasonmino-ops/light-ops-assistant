# ES-INDUSTRY-CATEGORY-OPS-01 — 商户类别收归运营管理：候选记录

状态（2026-12-05 更新）：**已上线 Production `e11656ed9`；FIELD VERIFIED = YES；FINAL FROZEN；CLOSED**（Release Lineage STRICT PASS）。详见 [生产现场验收、冻结与关闭状态](../acceptance/ES-INDUSTRY-CATEGORY-OPS-01%20Production%20FIELD,%20Freeze%20and%20Closure%20Status.md)。以下为候选阶段原始记录，保留不改。
原候选状态：CANDIDATE — 等待 Founder Production Gate（未部署、未合入 main）
日期：2026-12-03
分支：`codex/es-industry-category-ops-01`（基于 `origin/main` `68a4a112e`，含例外登记 #107）
提交：`f229e458c`（类别收归运营）、`10a560ea1` + `465c7332e`（并发保护，最终方案见下）、`22638dfbd`（老板端总览隐藏）
前序：`docs/architecture/ES-INDUSTRY-ROUTING-01 …` §4、`docs/audits/ES-INDUSTRY-RISK-001 …`

## INDUSTRY SCOPE

- 开发归属：**CORE / COMMON**（不是 GENERAL 类别专属）。
- 目标类别：无单一目标；保护 FOOD、RETAIL、SERVICE、GENERAL 全部四类。
- 标杆门店（Diamond=RETAIL、大东北=FOOD）只作验收样板，产品代码中没有任何门店编号或名称。
- 行业专属代码：未改动。历史 39 个类别判断文件、公共收银页面、订单/销售/支付/打印链路均未触碰。

## RELEASE IMPACT

| 项 | 结论 |
|---|---|
| 发布面 | 仅 Web（Vercel `release`）。无 schema 变更、无 migration、无新环境变量 |
| Desktop / Runtime / Add-on | 不需要升级；现有各版本 Desktop 从云端加载页面，不依赖本次改动的任何接口 |
| 现有门店数据 | 不修改任何门店的 `businessType`；不批量迁移 |
| 向后兼容 | 旧客户端若在保存设置时回传**当前**类别，后端忽略该字段并正常保存其他资料；只有试图改成**不同**类别才返回 403 |
| 行为变化 | ① 商户端不能再改类别 ② 运营建店 / 审批必须选类别（此前默认 GENERAL）③ 新增运营变更入口 |
| 对其他门店的运行期影响 | **无**。类别变更只锁目标门店自己的一行（`Store` 行 `FOR UPDATE NOWAIT`），不锁任何公共业务表；其他门店的销售、收款、顾客订单、收银会话、设置保存均不等待（有测试）。已营业门店的请求在无锁预检阶段被拒，不加任何锁 |
| 回滚目标 | Production `3ca8ea73610d1e5e00a53fc49832e8fa47447470` / `dpl_HrDUzCuEoHAFjGYqqbTz7M5sh13N`；回滚后新写入的 `OperationLog` 行无害，无需清理 |

## 实际修改范围

| 文件 | 改动 |
|---|---|
| `lib/business-type.ts`（新） | 四个类别取值与严格校验 |
| `lib/ops-business-type.ts`（新） | 预检、行锁变更、审计 |
| `app/api/ops/stores/[storeId]/business-type/route.ts`（新） | GET 预检 / POST 变更 |
| `app/api/store/settings/route.ts` | 商户改类别 → 403 `BUSINESS_TYPE_OPS_MANAGED`，在任何写入之前判断 |
| `app/api/ops/tenants/route.ts`、`app/api/ops/applications/[id]/approve/route.ts` | 类别必填，缺失时不创建任何数据；同事务写审计 |
| `app/settings/page.tsx` | 移除类别下拉与提交字段 |
| `app/ops/page.tsx` | 建店表单与审批均须先选类别 |
| `app/ops/[tenantId]/page.tsx` | 门店行新增“调整类别”面板 |
| `tests/business-type-ops/*` | 保护测试 |
| `app/dashboard/page.tsx`（禁区路径，凭任务级例外提交） | 删除老板端总览的店铺类别卡片（纯删除 89 行） |

## 运营变更规则

只对**尚未营业**的门店开放。以下任一存在即阻断，任一检查无法完成（UNKNOWN）同样阻断，没有强制放行参数，也不使用“多久没有交易”作为条件：

销售记录、收银提交记录、已上送离线单、收款记录、顾客订单、堂食就餐、平板点单、已绑定平板、收银台进行中订单、**已激活的 Desktop / Browser POS 终端**（终端本地可能有服务端看不到的离线单）。

变更本身：真实且 ACTIVE 的 OPS_ADMIN / SUPER_ADMIN（legacy 运营身份、BD 不可）→ 输入门店编号确认 → `expectedFrom` 并发校验 → 预检 → 加锁复核 → 只更新 `businessType` 一列 → 同事务写 `OperationLog`（`OPS_STORE_BUSINESS_TYPE_CHANGE`，含前后值、原因、操作人、预检结果）。审计写入失败则整体回滚。

### 并发保护（2026-12-03 最终方案）

原则：优先保护其他商户正常营业；宁可限制低频的类别变更能力，也不给公共交易链路增加风险。

1. **无锁预检**：已营业门店在这里被拒，不加任何锁——Diamond、大东北这类门店的行永远不会被本功能锁住。
2. **只锁目标门店自己的一行**（`FOR UPDATE NOWAIT`）：有 `Store` 外键的表（`SaleRecord`、`CashierSaleIdempotency`、`OfflineSaleSyncMap`、`DiningMeal`、`TabletDevice`、`DesktopDevice`、`BrowserPosDevice`）写入新行时外键检查需要 `FOR KEY SHARE`，与 `FOR UPDATE` 互斥，这些记录只能在变更提交后写入；`TabletSubmission` 必须引用已存在的平板，而平板本身已是阻断项。
3. **持锁复核**：一条 SQL、一个快照覆盖全部预检条件，通过后才更新。
4. 门店行此刻被占用（例如首笔销售正在提交）→ `409 BUSINESS_TYPE_CHANGE_BUSY`，不改数据、不排队，运营稍后重试。

**复核后撤回的方案**：第二轮曾对 `PaymentIntent`、`CustomerOrder`、`PosSession` 三张无 `Store` 外键的表加 SHARE 表锁以彻底关闭窗口。复核结论是它不属于最小必要方案——这三张表是所有门店共用的交易表，为一个低频运营操作去锁它们，风险与收益不相称——已移除，并用测试钉住“变更事务只持有 `Store` 上的行级锁”。

生产库只读核对（2026-12-03）：外键分布与测试库一致；隔离级别 read committed。

未侵入销售核心：`app/api/sales`、`app/api/cashier`、`app/api/orders`、`app/api/public/orders` 等写入方代码均未改动。

## 测试证据（2026-12-03，本地）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | 通过 |
| `npm run build` | 通过（exit 0） |
| `tests/business-type-ops/db.test.ts`（真实 PostgreSQL、真实路由、双连接池） | 41 / 41 通过，连续 3 次 |
| `tests/business-type-ops/static.test.cjs`、`dashboard-hidden.static.test.cjs` | 通过 |
| `tests/settings-center-static.test.cjs` | 通过 |
| `npm run test:core` | 110 项：108 通过，2 失败（`cashier-realtime-integration`、`dine-in-m1-contract`）。这 2 项在干净的 `origin/main`（`ed023983`）上同样失败，断言针对未改动的 `app/api/orders/[orderNo]/checkout/route.ts`，与本次改动无关 |
| 跨类别必选回归 `cashier-retail-regression.spec.ts` + `tablet-order-ui.spec.ts` | 28 通过，4 跳过（`tablet-order-ui` 中 4 个需要专用 `TABLET_RUNTIME_FIXTURE` 运行环境的用例，未执行，不记 PASS） |
| `settings-center-browser.spec.ts`（本地 dev 服务） | 5 / 5 通过 |
| `customer-responsive.spec.ts`（顾客端 FOOD / RETAIL） | 50 / 50 通过 |
| 浏览器端到端（本地 `next start` + 一次性数据库，Chromium） | 9 / 9 通过：运营预检/确认/变更/审计、已营业门店被拒、建店与审批必选类别、老板端 `/settings` 与 `/dashboard` 无类别入口且店名仍可保存、老板会话直接调接口 403 |

并发用例：未提交的首笔销售让变更立即退回（BUSY），提交后变为阻断；变更持锁期间该门店的销售、离线单、终端激活写不进去，而另一家门店的销售、收款、顾客订单、收银会话、设置保存全部照常写入；变更事务只持有 `Store:RowShareLock`；已营业门店在有销售正在提交时被拒且不抢锁、在途销售不受干扰；门店行被占用时变更 2 秒内失败而不是排队；三张无外键表的已提交记录会阻断，未提交记录既不阻断也不被延迟（残余，见下）；锁覆盖范围按数据库外键目录核对。

以上结果均在最终提交 `22638dfbd` 的干净工作区上取得；Scope Guard（含 `--task-id` 例外）PASS，Release Lineage（Production `3ca8ea73`）PASS。

R1 / R4 保护用例：FOOD 门店有堂食与平板时任何目标类别都被拒且堂食数据不变；RETAIL 门店只要有已激活终端，即使服务端零销售、终端 30 天未上线也被拒。

运行数据库测试：

```bash
ES_BUSINESS_TYPE_TEST_DATABASE=1 ES_BUSINESS_TYPE_TEST_DISPOSABLE=1 ES_BUSINESS_TYPE_TEST_REQUIRED=1 ES_BUSINESS_TYPE_TEST_DATABASE_URL=postgresql://…@127.0.0.1:…/business_type_test_1 node node_modules/tsx/dist/cli.mjs tests/business-type-ops/db.test.ts
```

未覆盖 / 未验证：

- 未在 Telegram Mini App 真机、Desktop 实机上验证；`npm run test:integration` 未执行（依赖多套专用数据库环境，且不含本次改动的路径）。
- `TabletSubmission` 阻断项没有独立用例（创建它必须先有平板设备，而平板设备已单独阻断）。
- 新测试放在 `tests/business-type-ops/` 子目录，**未登记进 root core / integration 清单**：清单被 `tests/tablet-order-document.test.ts` 钉死为 110 / 31 项，登记需要走该冻结的 successor 流程，不在本次授权内。

## 已知残余风险

- **三张无外键表的毫秒级窗口（有意保留）**：持锁复核与提交之间，`CustomerOrder`、`PaymentIntent`、`PosSession` 仍可能写入该门店的第一条记录。前提是门店尚未营业且无激活终端；`PaymentIntent` 的写入方都与销售主记录同事务或依赖已存在的顾客订单/堂食；`PosSession` 只是购物车镜像。实际敞口是“顾客恰好在这几毫秒内向一家从未营业的门店提交第一张 H5 订单”，后果是该订单落在类别刚被纠正的门店里，不损坏数据，之后的变更会被它阻断。
- **变更前已打开的页面**：页面按旧类别渲染，变更后才提交第一笔业务。任何加锁都拦不住，靠“只对尚未营业、无激活终端的门店开放”压到最小。
- R1、R4 保持 OPEN 登记：本次只做到“无法确认就禁止”，没有解决已营业门店的类别转换。
- 未做 Telegram 真机与 Desktop 实机验证；`tablet-order-ui` 有 4 个用例因缺专用运行环境未执行。

## `app/dashboard/page.tsx` 任务级例外

- Founder 于 2026-12-03 批准“经营总览相关路径的最小必要修改例外”。
- 例外记录：`docs/change-gates/exceptions/ES-INDUSTRY-CATEGORY-OPS-01.json`，`ACTIVE`，`PRE_COMMIT_CONTENT_SHA256`，精确路径 `app/dashboard/page.tsx`，内容 SHA-256 `c6fcb1794174d8d15775e8679718c63a102ec44d8415879a7043cdc7448e8f80`，基线 `056efc6ee162323d92666ba69da38e7de9337c72`；记录自身 SHA-256 `df14cb28863cd15bfc3ecc4608ce10491b205a109c5bfcce792b3de075918cd5`。
- 登记 PR：`jasonmino-ops/light-ops-assistant#107`，经 Founder 同意于 2026-12-03 合入 main（`68a4a112e`）。
- `node scripts/guards/check-change-scope.js --task-id ES-INDUSTRY-CATEGORY-OPS-01` 对 `app/dashboard/page.tsx` 输出 `ALLOWED exception … PASS`；提交 `22638dfbd` 中该文件内容 SHA-256 与记录一致。
- feature 合并后将该记录改为 `CLOSED`。

## 标杆门店运行基线（只读核查，2026-12-03）

| 项 | Diamond `ST883DC00C` | 大东北 `STD9E5497D` | 依据 |
|---|---|---|---|
| 商户类别 | RETAIL | FOOD | 生产库只读事务 |
| 档次 / 结账 / 币种 | MULTI_STORE / DIRECT_PAYMENT / USD | 同左 | 同上 |
| 打印控制面 | V3_ACTIVE | V3_ACTIVE | 同上 |
| 厨房小票 | 关 | 开 | 同上 |
| 平板点单策略 | 无记录 | 无记录（未配置） | 同上 |
| Desktop 终端 | 1 台 ACTIVE，最后在线 2026-12-02 13:50Z | 1 台 ACTIVE，最后在线 2026-12-02 13:50Z | 同上 |
| Desktop 当前安装版本 | **UNKNOWN**（历史记录 `0.2.0.0`，2026-11-10） | **UNKNOWN**（历史记录 RC6 `0.3.0-rc.6`，2026-11-28） | 数据库不存版本；未接触终端 |
| Runtime / Add-on 实际版本、安装包基线 | **UNKNOWN** | **UNKNOWN** | 同上 |
| 云端 | Production `3ca8ea73`，READY，未变化 | 同左 | Vercel 只读 |
| FIELD | 扫码入库 FIELD VERIFIED = YES；收银回归 FIELD PENDING | 平板点单 FIELD 未执行；收银回归 FIELD PENDING | 既有记录 |

按本次规则，两家门店都有销售记录和已激活终端 → 运营后台对它们的类别变更一律被拒，类别保持不变。核查期间未重启、未更新、未修改任何终端或生产数据。

## 发布建议

1. 本分支全部提交作为一个发布单元（不可只发其中一部分）；feature 合入 main 后把例外记录改为 `CLOSED`。
2. 走现有发布准入；上线后先用一个新建测试门店验证“建店选类别 → 调整类别 → 审计”，再让 Diamond、大东北各做一次日常收银冒烟（类别应不变、设置页可正常保存）。
3. 上线前通知运营：建店和审批从此必须选类别。

## 现场验收补缺：运营后台类别可见性（2026-12-05）

**来源**：Founder 在 Telegram Mini App 运营后台验收时，大东北详情页首屏没有类别。只读调查结论：Production `eea0d7274` 已含类别功能，但入口只在页面底部“门店列表”的门店行里；`/ops` 商户列表不显示类别；不可调整的原因要点击后才出现。发布、缓存、权限都不是原因。Founder 授权按最小范围补缺（开发、测试、提交、PR、必要审查；发布另行决定）。

**ROUTE**：L2（运营列表接口增加只读字段）；UI Fast Path = EXITED（接口响应变化）；Protected Path = NO（Scope Guard PASS）；Frozen Surface = NO（`docs/freezes`、`docs/acceptance`、Obsidian `03-冻结文档` 按路径查找无冻结范围命中）；Path Exception / Readiness = NOT_REQUIRED；Review = FRESH-CONTEXT；Real-World Validation = VISUAL_RUNTIME_ACCEPTANCE（并入本任务 Founder 现场验收）。

**INDUSTRY SCOPE**：COMMON（运营后台，所有类别）。只读展示类别，不改变任何类别的商户端页面、收银、平板或打印路径；不调用类别判断函数。跨类别 Playwright 回归按 §5 选取表：触及 `Store.businessType` 读取，但三类行业交叉路径均未触及 → N/A。

**RELEASE IMPACT**：只影响云端运营页面与运营列表接口；不涉及 Desktop/Runtime/Add-on、数据库或商户端。接口新增字段向后兼容（前端对缺失字段按空处理）。四个改动路径在 `main` 与 Production `eea0d7274` 上逐字节一致，可按精确选择性发布投影。可信回滚目标：`dpl_HqyBzKSbXrxTPMVqFCPxkaRUA9Gw`（`eea0d7274`）。

**改动**（产品提交 `4f3875f9f`，父提交 `194abda89`）：

| 文件 | 改动 |
|---|---|
| `app/ops/[tenantId]/page.tsx` | “产品档次”下方新增“商户类别”卡片，复用 `BusinessTypePanel`；单店简洁显示，多店逐店显示；门店行保留类别标签、移除重复的调整入口 |
| `app/ops/page.tsx` | 商户卡片按类别显示标签 |
| `app/api/ops/tenants/route.ts` | 原有门店分组改为按商户 + 类别分组；`storeCount` 仍为营业门店总数；新增只读 `businessTypes` |
| `tests/business-type-ops/static.test.cjs` | 断言卡片位置、唯一入口、点击才预检（无自动/轮询）、阻断原因显示、列表接口只读且门店数口径不变 |

未改：数据库结构、权限、类别保护规则、预检/变更接口语义；没有加载时预检，也没有轮询。

**测试证据**（本地，候选 `4f3875f9f` 工作树）：

| 检查 | 结果 |
|---|---|
| `tests/business-type-ops/static.test.cjs`、`dashboard-hidden.static.test.cjs` | PASS；反向验证：把入口放回门店行后断言失败 |
| 读取改动文件的 5 个 CORE 测试（`v3-print-control-plane-contract`、`ops-release-status-static`、`sales-permission-closure`、`bd-ops-permission-closure`、`ops-subscription-renewal-summary`） | PASS（`tsx` 部分 11/11） |
| 列表接口行为核对（进程内 Prisma 桩，未提交） | PASS：混合类别商户 `storeCount` = 2+1 = 3，类别去重排序；无门店商户为 `[]` |
| 390×844 手机视口（`next dev` + 全部 `/api/**` 拦截，不连数据库，未提交） | 3/3 PASS：单店类别卡片与“调整类别”按钮在首屏内（y = 607–643）；打开页面时 0 次预检，点击后 1 次；阻断原因显示、无提交按钮；多店逐店显示；门店列表无调整入口；商户列表显示类别标签。浏览器控制台：Root layout `<html>` Telegram 视口变量水合警告（既有，与本改动无关）与未模拟接口的 404 |
| `npx tsc --noEmit --incremental false` | 0 错误 |
| `npm run build` | 通过（仅既有的 workspace root 推断提示） |

未执行：完整 CORE（交由 PR 必需检查）；`tests/business-type-ops/db.test.ts`（需要一次性测试库，且未覆盖本次改动路径）；Telegram 真机。

**验收建议**：Founder 在 Telegram 运营后台打开大东北详情页，确认首屏“产品档次”下方显示“餐饮”，点击“调整类别”后显示“不允许变更”及原因；打开 Diamond 详情确认显示“零售”；商户列表显示类别标签。不需要真实变更任何门店类别。

**独立审查**（新上下文、只读，审查 `4f3875f9f` + `90ca700d6`）：PASS，无 P0/P1。

- P2-1：“打开页面不预检”只在面板内断言，卡片层的加载预检拦不住。已修复（`b4a93b610`）：改为对整页断言预检调用只有 1 处、类别接口调用只有 2 处，并且卡片自身不含 effect 或 fetch。反向验证：在卡片层加入加载时预检会失败；在“产品档次”和“商户类别”之间插入其他分区也会失败。
- P2-2：门店数口径只有文本断言。保持现状：行为核对结果已登记，逻辑为对各组求和，风险低，不另加测试文件。
- Nit：组件更名为 `BusinessTypeSection`，避免与已删除的商户端卡片同名；类别排序改为分组后统一排一次。
- 其余 Nit 不改：
  - 列表 testid 跨商户重名，E2E 需先限定到具体卡片；
  - 展开态 testid 不带门店编号，这是原有问题；
  - INDUSTRY SCOPE 措辞偏宽。

**修正后复验**（`b4a93b610`）：两个类别静态测试 PASS；5 个相关 CORE 测试 PASS；列表接口行为核对 PASS；`tsc` 0 错误；`npm run build` 结果见 PR。

## 发布、现场验收与关闭状态（2026-12-05）

- **合入**：PR #140 合入 main `12eb43d0b`。并行 fork 候选核实无独有改动，已停止，未推送。
- **发布**：在 Production `2a7ae427c` 上 selective 发布，得到 Production `e11656ed9`（`dpl_oKAcp6xUYjsrZr9PyjQqTEuezeD4`，READY）。记录见 `docs/releases/ES-INDUSTRY-CATEGORY-OPS-01-FIELD-FIX.json`。原功能发布（`eea0d7274`）的记录同期归档为 `docs/releases/ES-INDUSTRY-CATEGORY-OPS-01.json`。
- **FIELD VERIFIED = YES**：Founder 2026-12-05 确认 Telegram 手机端现场验收通过（汇总确认，未改任何门店类别）。
- **FINAL FROZEN / CLOSED**：
  - 首次闭环门禁在 main `ea1a576b4` 上为 BLOCKED / SOURCE_ORDER_MISMATCH。按 Founder 裁决登记 HOLD，移交 ES-RELEASE-MANAGEMENT-01，不执行整体发布、不放宽门禁。
  - 随后 Founder 批准的 PR #143（ES-RESOURCE-EFFICIENCY-02，零内容血统对账）合入 main `5d4ed6e28`。复跑门禁为 STRICT PASS，据此登记 FINAL FROZEN 与 CLOSED。
- **releaseId/summary 不一致**：同样移交 ES-RELEASE-MANAGEMENT-01，不单独再次部署。
- 详见 `docs/acceptance/ES-INDUSTRY-CATEGORY-OPS-01 Production FIELD, Freeze and Closure Status.md`。本任务停止进一步工程开发。
