# ES-INDUSTRY-CATEGORY-OPS-01 — 商户类别收归运营管理：候选记录

状态：**CANDIDATE — 等待 Founder Production Gate**（未部署、未合入 main）
日期：2026-12-03
分支：`codex/es-industry-category-ops-01`（基于 `origin/main` `ed023983c2f6ff576444c48c9e43b79e7d3cd579`）
提交：`0d438edb5`（类别收归运营）、`e90df0293`（并发保护）；老板端总览隐藏待例外记录进入 `origin/main` 后提交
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
| 对其他门店的运行期影响 | 仅在“尚未营业门店的类别变更真正执行”的那一刻：`PaymentIntent`、`CustomerOrder`、`PosSession` 三张表被加 SHARE 表锁，持锁期间只执行 3 条语句（复核、更新、审计），其他门店对这三张表的写入会等待这几毫秒；销售主记录 `SaleRecord` 不受影响。锁全部 NOWAIT，变更请求从不排队；已营业门店的请求不加任何锁。事务内设 3 秒语句超时、5 秒空闲超时兜底 |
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
| `app/dashboard/page.tsx`（**禁区路径，未提交，见下**） | 删除老板端总览的店铺类别卡片（纯删除 89 行） |

## 运营变更规则

只对**尚未营业**的门店开放。以下任一存在即阻断，任一检查无法完成（UNKNOWN）同样阻断，没有强制放行参数，也不使用“多久没有交易”作为条件：

销售记录、收银提交记录、已上送离线单、收款记录、顾客订单、堂食就餐、平板点单、已绑定平板、收银台进行中订单、**已激活的 Desktop / Browser POS 终端**（终端本地可能有服务端看不到的离线单）。

变更本身：真实且 ACTIVE 的 OPS_ADMIN / SUPER_ADMIN（legacy 运营身份、BD 不可）→ 输入门店编号确认 → `expectedFrom` 并发校验 → 预检 → 加锁复核 → 只更新 `businessType` 一列 → 同事务写 `OperationLog`（`OPS_STORE_BUSINESS_TYPE_CHANGE`，含前后值、原因、操作人、预检结果）。审计写入失败则整体回滚。

### 并发保护（2026-12-03 第二轮）

目标：预检通过与提交之间不能出现新的经营记录；做不到确认就拒绝。

1. **无锁预检**：已营业门店在这里被拒，不加任何锁——Diamond、大东北这类门店的行和表永远不会被本功能锁住。
2. **门店行 `FOR UPDATE NOWAIT`**：有 `Store` 外键的表（`SaleRecord`、`CashierSaleIdempotency`、`OfflineSaleSyncMap`、`DiningMeal`、`TabletDevice`、`DesktopDevice`、`BrowserPosDevice`）写入新行时外键检查需要 `FOR KEY SHARE`，与 `FOR UPDATE` 互斥，新行只能在变更提交后写入；`TabletSubmission` 必须引用已存在的平板，而平板本身已是阻断项。
3. **三张无外键表 `SHARE MODE NOWAIT` 表锁**：`PaymentIntent`、`CustomerOrder`、`PosSession`。
4. **持锁复核**：一条 SQL、一个快照覆盖全部预检条件，通过后才更新。
5. 任何一把锁不能立刻拿到（说明此刻有未提交的写入）→ `409 BUSINESS_TYPE_CHANGE_BUSY`，不改数据，运营稍后重试。

生产库只读核对（2026-12-03）：上述外键分布与测试库一致；应用数据库角色对三张表和 `Store` 具备加锁所需权限；隔离级别 read committed。

未侵入销售核心：`app/api/sales`、`app/api/cashier`、`app/api/orders`、`app/api/public/orders` 等写入方代码均未改动。

## 测试证据（2026-12-03，本地）

| 项 | 结果 |
|---|---|
| `npx tsc --noEmit` | 通过 |
| `npm run build` | 通过（exit 0） |
| `tests/business-type-ops/db.test.ts`（真实 PostgreSQL、真实路由、双连接池） | 37 / 37 通过，连续 3 次 |
| `tests/business-type-ops/static.test.cjs`、`dashboard-hidden.static.test.cjs` | 通过 |
| `tests/settings-center-static.test.cjs` | 通过 |
| `npm run test:core` | 110 项：108 通过，2 失败（`cashier-realtime-integration`、`dine-in-m1-contract`）。这 2 项在干净的 `origin/main`（`ed023983`）上同样失败，断言针对未改动的 `app/api/orders/[orderNo]/checkout/route.ts`，与本次改动无关 |
| 跨类别必选回归 `cashier-retail-regression.spec.ts` + `tablet-order-ui.spec.ts` | 28 通过，4 跳过（`tablet-order-ui` 中 4 个需要专用 `TABLET_RUNTIME_FIXTURE` 运行环境的用例，未执行，不记 PASS） |
| `settings-center-browser.spec.ts`（本地 dev 服务） | 5 / 5 通过 |
| `customer-responsive.spec.ts`（顾客端 FOOD / RETAIL） | 50 / 50 通过 |
| 浏览器端到端（本地 `next start` + 一次性数据库，Chromium） | 9 / 9 通过：运营预检/确认/变更/审计、已营业门店被拒、建店与审批必选类别、老板端 `/settings` 与 `/dashboard` 无类别入口且店名仍可保存、老板会话直接调接口 403 |

并发用例：未提交的首笔销售 / 顾客订单 / 收款 / 收银会话都会让变更立即退回（BUSY），提交后变为阻断；变更持锁期间该门店的销售、离线单、终端激活、顾客订单、收银会话都写不进去，而另一家门店的销售照常写入；已营业门店在有销售正在提交时被拒且不抢锁、在途销售不受干扰；门店行被占用时变更 2 秒内失败而不是排队；锁覆盖范围按数据库外键目录核对。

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

- **数据库层面的窗口已关闭**：变更提交时，该门店不存在任何已提交的经营记录，这一点由锁保证并有测试。
- **仍然存在、且无法在不改销售核心的前提下消除的情况**：顾客或员工在变更前已经打开页面（页面按旧类别渲染），变更后才提交第一笔业务。这与并发无关——任何加锁都拦不住一个早已打开的页面——所以本功能只对尚未营业、无激活终端的门店开放，把影响面压到最小。
- 高峰期三张表上几乎总有在途写入时，NOWAIT 可能多次返回“请稍后重试”；这是有意的取舍（宁可让运营重试，也不让收银等待）。
- `app/dashboard/page.tsx` 未随本候选提交前，老板端总览仍显示类别卡片，点击会得到 403 提示并恢复原值——安全但不符合“隐藏”。**必须连同该文件一起发布。**
- R1、R4 保持 OPEN 登记：本次只做到“无法确认就禁止”，没有解决已营业门店的类别转换。

## `app/dashboard/page.tsx` 任务级例外

- Founder 于 2026-12-03 批准“经营总览相关路径的最小必要修改例外”。
- 例外记录：`docs/change-gates/exceptions/ES-INDUSTRY-CATEGORY-OPS-01.json`，`ACTIVE`，`PRE_COMMIT_CONTENT_SHA256`，精确路径 `app/dashboard/page.tsx`，内容 SHA-256 `c6fcb1794174d8d15775e8679718c63a102ec44d8415879a7043cdc7448e8f80`，基线 `056efc6ee162323d92666ba69da38e7de9337c72`；记录自身 SHA-256 `df14cb28863cd15bfc3ecc4608ce10491b205a109c5bfcce792b3de075918cd5`。
- 登记 PR：`jasonmino-ops/light-ops-assistant#107`（仅此一个 JSON 文件，Scope Guard PASS）。**尚未合入 main**：自动合并被当前会话的权限策略拦下，需要 Founder 合并或授权。
- 合入后的剩余步骤：分支接上新的 `origin/main` → `check-change-scope.js --task-id ES-INDUSTRY-CATEGORY-OPS-01` → 提交 `app/dashboard/page.tsx` 与 `tests/business-type-ops/dashboard-hidden.static.test.cjs`。两者的改动已在工作区，并已包含在上面全部测试与 build 之中。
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

1. 合入例外登记 PR #107 → 提交 `app/dashboard/page.tsx` 与其静态测试 → 三个提交作为一个发布单元。
2. 走现有发布准入；上线后先用一个新建测试门店验证“建店选类别 → 调整类别 → 审计”，再让 Diamond、大东北各做一次日常收银冒烟（类别应不变、设置页可正常保存）。
3. 上线前通知运营：建店和审批从此必须选类别。
