# ES-DINE-IN-FLOORPLAN-01 餐饮可视化桌台布局 — 任务记录

状态：实现完成，测试候选待 Founder 验收。未合并、未迁移生产库、未发布。
基线：`origin/main` `8fe6fe37c96a628b89ca604d03f962537a004d8b`。分支：`claude/es-dine-in-floorplan-01`。

## ROUTE

```text
Task Level = L3（新增数据库表与迁移）
UI Fast Path = NO（新增 API 与持久化）
Protected Path = YES（prisma/schema.prisma、prisma/migrations/；Scope Guard 实测，其余 12 个文件 ALLOWED）
Frozen Surface = NO（DiningTableOverview.tsx 无冻结/验收记录引用；page.tsx 被冻结记录引用但未修改；schema 仅新增独立模型，不改冻结范围内任何模型）
Path Exception = REQUIRED（仅 2 个路径，见下方提案）
Readiness Gate = REQUIRED（生产迁移与发布前）
Review = FRESH-CONTEXT 独立审查（ES-ENG-001 CLAUDE REVIEW 语义）
Real-World Validation = PILOT（Founder 在测试候选上验收桌面与触屏）
FIELD Aggregation = MILESTONE
Founder Gates Expected =
  START: 无（任务授权已覆盖实现）
  IMPLEMENTATION: 无触发
  RELEASE: Path Exception 批准；生产迁移；生产发布
  ACCEPTANCE / CLOSURE: Founder 测试候选验收
```

## INDUSTRY SCOPE

```text
目标类别 = FOOD
标杆门店 = 大东北（FOOD），仅作验收样板，代码无任何门店 ID / storeCode 判断
能力归属 = 行业专属：app/desktop/dine-in/components/DiningFloorPlan.tsx、lib/dine-in/floor-layout*.ts、app/api/dine-in/floor-layout
非目标保护 = RETAIL / SERVICE / GENERAL：平面图只在 /desktop/dine-in 桌台总览内挂载，该页由既有 eligibility 准入；零售门店不加载该组件，零请求、零轮询
跨类别回归 = cashier-retail-regression.spec.ts + tablet-order-ui.spec.ts（触及 app/desktop/dine-in/**、app/api/dine-in/**）
```

## RELEASE IMPACT

```text
目标行业稳定基线 = 当前 Production SHA 未在本任务核验（UNKNOWN）；Desktop/Runtime/Add-on 无改动
受影响类别 = 仅 FOOD 的 Web 堂食页；Desktop 从云端加载页面，无需升级客户端
是否需要升级 = 不需要 Desktop / Runtime / Add-on 升级
兼容性 = 迁移只新增表；代码可先于迁移部署：表不存在时 GET 返回 storage=UNAVAILABLE，界面保持卡片视图，保存返回 FLOOR_LAYOUT_STORAGE_UNAVAILABLE
回归与回滚 = 代码回滚到上一 Production deployment 即恢复原样；数据回滚 DROP TABLE "DiningFloorLayout"（不影响任何营业数据）
```

## 设计要点

- 数据：新表 `DiningFloorLayout`（每店一行，`(storeId, tenantId)` 唯一，复合外键到 Store），`layout` 为 JSON，`version` 乐观锁。与 DiningTable / DiningMeal / SaleRecord 完全解耦。
- 坐标：网格单位 + 固定画布比例（默认 48×30），不同屏幕宽度显示一致。
- 权限：读取沿用桌台列表的 `requireRecoveryGate`；保存沿用桌台维护的 `requireNewBusinessGate + requireOwner`。
- 并发：基于 version 的乐观锁；同内容重发视为成功（网络未知后可安全重试）；两个首存竞争只有一个成功。
- 审计：每次保存写一条 `OperationLog`（`DINE_IN_FLOOR_LAYOUT_SAVED`）。
- 资源：桌台总览打开时 GET 一次，进入编辑前 GET 一次，保存 POST 一次；无轮询、无后台任务。

## Path Exception 提案（待 Founder 批准，非 ACTIVE）

```json
{
  "taskId": "ES-DINE-IN-FLOORPLAN-01",
  "authorizationType": "FOUNDER_APPROVED_TASK_SCOPED_EXCEPTION",
  "status": "PROPOSED",
  "authorizedPaths": [
    "prisma/schema.prisma",
    "prisma/migrations/20261214120000_es_dine_in_floorplan_01/migration.sql"
  ],
  "authorizedPathSha256": {
    "prisma/schema.prisma": "509598d2fa09d66e83be6629e3115e421381faaf144d56d65638a1f7328f7eef",
    "prisma/migrations/20261214120000_es_dine_in_floorplan_01/migration.sql": "38ccf4127674915bf21866a5db7fcc6d46fddc6523ffd51e96ac69a4074f8032"
  },
  "allowedPurposes": ["新增独立表 DiningFloorLayout 及其唯一索引与复合外键", "Store 增加反向关系字段（不产生 SQL）"],
  "prohibitedChanges": ["修改任何既有模型、列、索引或数据", "生产迁移与发布（需单独授权）"]
}
```

## 验证证据

| 项目 | 结果 |
|---|---|
| `tsc --noEmit` | 通过 |
| `tests/dine-in-floor-layout.test.ts`（CORE，纯函数/文案/边界） | 11/11 通过 |
| `tests/dine-in-floor-layout-db.test.ts`（INTEGRATION，一次性回环 PostgreSQL） | 8/8 通过（含迁移前回退、并发首存、门店/租户隔离、营业数据零变化、路由权限） |
| `tests/dine-in-floor-plan-ui.spec.ts`（真实页面 + 合成 HTTP，鼠标与 CDP 真实触摸） | 9/9 通过 |
| `tests/dine-in-m1-contract.test.ts`（登记第 13 个路由与两个布局命令） | 27/27 通过 |
| `cashier-retail-regression.spec.ts` + `tablet-order-ui.spec.ts` | 47 通过，0 失败，6 个需真实 PG/Next 环境按设计跳过 |
| `dine-in-manual-void-ui.spec.ts` | origin/main 上即因 CSS 模块打包失败（既有问题）；临时修正打包方式后在本改动上 3/3 通过，修正未提交 |
| 迁移 | 旧 schema 建库 → 执行本迁移 → 与新 schema 差异为空 |
| `tests/tablet-order-document.test.ts`（清单逐条锁定断言） | 按 ES-RELEASE-MANAGEMENT-01 先例，在 CORE_ADDITIONS / INTEGRATION_ADDITIONS 追加本任务两项登记并将计数改为 117 / 33；4/4 通过。该文件哈希仅见于已 CLOSED 的 ES-TABLET-ORDER-01-FIELD-UX-V2 例外记录，Scope Guard 判定 ALLOWED |
| `npm run test:core`（干净已提交工作树） | 见下方说明 |
| `npm run build` | 通过 |
| 独立审查（全新上下文，只读） | 无阻断；2 个重要问题与 6 个小问题已全部修复并补测试 |

未运行项：`tests/dine-in-m1-db.test.ts`（需按生产角色配置重放全部历史迁移，本地未搭建）；真实 Desktop 打印链路（本任务不触及打印）；真机触屏（以 CDP 真实触摸事件在 1024×600 触屏仿真中验证）。

`npm run test:core` 说明：`browser-print-readiness`、`es-tray-desktop-pos-entry`、`es-tray-device-print-contract`、`v3-reprint-recovery` 四项依赖 `tests/support/fnb-sales-records-frozen-successor.cjs`，该读取器要求 HEAD 已是 origin/main 的祖先；在干净的 origin/main 上追加一个空提交即同样返回 `{blocked:true}`，属于“未合并功能分支”的既有结构性结果，与本改动内容无关，合并进 main 后自然解除。
