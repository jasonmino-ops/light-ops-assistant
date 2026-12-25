# ES-DINE-IN-TABLE-TRANSFER-01 堂食转台

状态：候选实现，本地已验证；**未合并、未发布、未迁移**。
基线：`origin/main 13177f3a7`；Production `8cedd77cd`（ES-RELEASE-MANAGEMENT-01-P2-CLOUD，2026-12-25 读取）。

## 目标

把一桌未结账（OPEN）的整单转到另一张空桌：大厅↔大厅、大厅→包厢、包厢→大厅。标杆门店：大东北（FOOD）。

## ROUTE

```text
Task Level = L3（新增公共 HTTP 端点；订单桌台归属变化；改动冻结记录引用的文件）
UI Fast Path = NO
Protected Path = YES：lib/dine-in/commands.ts、app/desktop/dine-in/page.tsx、app/desktop/dine-in/components/DiningMealBill.tsx
Frozen Surface = 文件被 ES-TABLET-ORDER-01 后继冻结和 ES-FNB-PRE-BILL-01 冻结引用；改动不碰结账、核对单、平板接单范围
Path Exception = REQUIRED（按最终文件哈希，待 Founder 批准）
Readiness Gate = REQUIRED
Review = ES-ENG-001 CLAUDE REVIEW（候选解释：与工具无关的独立审查）
Real-World Validation = FORMAL_FIELD（大东北真机转台）
```

## INDUSTRY SCOPE

- 目标类别：FOOD；能力归属行业专属（`lib/dine-in/**`、`app/api/dine-in/**`、`app/desktop/dine-in/**`）。
- 非目标保护：零售收银、`/cashier`、`/desktop/pos`、交班不变；新端点沿用 `loadDiningStore` 和堂食准入。
- 跨类别回归：`cashier-retail-regression.spec.ts`、`tablet-order-ui.spec.ts`。

## RELEASE IMPACT

- 纯云端 Web + API，无 schema、migration、Desktop、Runtime、Add-on 或本地协议改动，不需要终端升级。
- 回滚目标 Production `8cedd77cd`。回滚后已转台的餐次仍是合法数据（`tableId` 指向新桌）；旧代码在销售记录里会把这类餐次的桌名显示为空。

## Founder 已确认的决策（2026-12-25，“按推荐方案确认”）

| # | 决策 |
|---|---|
| D1 | 只能转到空桌；不做并桌 |
| D2 | 只转 OPEN 餐次；结账锁定 → `CHECKOUT_LOCKED`，已付款 → `MEAL_NOT_OPEN`，有外部付款 → `EXTERNAL_PAYMENT_EXISTS` |
| D3 | 不新增打印。已出的厨房单保留原桌名，之后领取的单子印新桌名，账单号相同；界面提示口头通知后厨，厨房单状态不明时必须勾选确认 |
| D4 | STAFF 和 OWNER 都可转台，写审计 |
| D5 | 原桌或目标桌有待处理平板订单时拒绝；不改 `lib/tablet` |
| D6 | 销售记录和小票显示结账时所在的桌名 |
| D7 | 请求键 + 审计重放；锁餐次行，再按 id 顺序锁两张桌；部分唯一索引兜底；版本号加一 |

## 实现

- `transferMeal`（`lib/dine-in/commands.ts` 末尾追加）：锁餐次 → 按请求键查 `DINE_IN_TABLE_TRANSFER` 审计重放 → 新营业准入 → 状态、结账锁、版本、外部付款 → 按 id 顺序锁两张桌 → 目标桌启用且空闲 → 平板待处理 → 厨房状态不明需确认 → 只改 `tableId` 和 `version` → 写审计。
- `POST /api/dine-in/sessions/[id]/transfer`：`requireRecoveryGate`，新营业条件在命令内重放之后检查（与开台一致）。
- `lib/dine-in/history.ts`：销售记录桌名改为“最后一次转台的目标桌”；审计里的目标桌和餐次当前桌对不上时留空，不猜。
- 页面：账单操作行增加“转台”；`DiningTransferDialog.tsx` 按大厅/包厢列空桌，显示原桌→目标桌、已出单提示、状态不明确认、结果未知时同一请求重试。
- 文案：`lib/dine-in/transfer-i18n.ts`（中/英/柬），不改冻结的 `lib/dine-in/i18n.ts`。

## 偏差与残余风险

- 账单页不常驻显示“由 A01 转入”。`OperationLog` 没有 `targetId` 索引，账单视图是高频路径；改为成功提示条 + 审计留痕。
- R4：平板围栏的 `endedCount` 不感知转台。已用“有待处理平板订单就拒绝转台”覆盖已到达的订单。转台之后才到的订单：
  - 原桌平板仍以为桌上是这一餐：提交时 `observedMealId` 与桌上不符，返回 `TABLE_CONTEXT_CHANGED`，失败关闭（`lib/tablet/submission.ts`）；
  - 目标桌平板以为桌是空的：与“平板加载后员工手动开台”是同一种已有情形，订单带归属确认要求（`ownershipAckRequired`），由员工确认后才进账单。
- 已打印的厨房单仍是原桌名，靠口头通知和账单号对应（D3）。

## 证据

见 Obsidian `05-开发记录/开发日志/2026-12-25 ES-DINE-IN-TABLE-TRANSFER-01 堂食转台.md`。
