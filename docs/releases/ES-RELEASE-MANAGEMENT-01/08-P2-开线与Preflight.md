# ES-RELEASE-MANAGEMENT-01 · P2 开线与 Preflight

- 阶段：P2 统一终端安装包、版本上报、更新发现与下载（Design Freeze R2，蓝图 03 §P2）
- 线路：`codex/es-release-management-01-p2-preflight`，worktree `/Users/jason/light-ops-assistant/.claude/worktrees/keen-liskov-1ce6a0`，基线自干净 `origin/main bfcaee840`（P1 CLOSED 合入点，PR #145）开线
- 执行语义：execution_mode（Skill V2.1.0）。Founder/CTO 指令："P1 CLOSED 后，直接按冻结的 R2 蓝图及 Skill 推进 P2，仅在必要的 Founder Gate 处暂停。不扩大治理优化范围，不增加额外审批。"
- 本文件性质：**docs-only Preflight 记录**。本次提交不改 schema、不生成 migration、不改受保护路径、不改 workflow、不发布任何产物。P2 的实现在本文件 §9 列出的 Founder Gate 决定后才开始。
- 日期：2026-12-05

## 1. 开线前检查（AGENTS §5）

| 项 | 结果 | 证据 |
|---|---|---|
| `git fetch origin` | 完成 | `origin/main = bfcaee840a674d7b8649716052daaded5e3c9136` |
| Production SHA | `e11656ed9c4cd7a206b54193252983a118f87d62`（`webShaShort e11656ed9`，`webRef release`，`environment production`） | `GET https://elifekh.com/api/version` 2026-12-05 只读读回；`releaseId` 仍为 `ES-RELEASE-MANAGEMENT-01-P1`（07 §7 已登记的未同步问题，见本文 §8） |
| Release Lineage Gate | `Lineage Mode: STRICT` · `Production ancestor of origin/main: YES` · `Working tree: CLEAN` · `Safe Development Base: YES` · **`RESULT: PASS` · `REASON: NONE`** | `./scripts/check-release-lineage.sh e11656ed9c4cd7a206b54193252983a118f87d62`，在本 worktree 干净 `origin/main bfcaee840` 上执行 |
| 工作区 | CLEAN（`git status --short` 0 行） | 新分支自 `origin/main` 建立 |
| 原 checkout | 未触碰（`/Users/jason/light-ops-assistant` 脏树，本线路不读不写） | — |
| worktree 原分支 | `claude/keen-liskov-1ce6a0` 停在 `c43213682`（M3 single-installer 线，领先 `origin/main` 9 个提交，不是其祖先）；未改动、未删除，本线路另建 `codex/*` 分支 | `git rev-list --count origin/main..c43213682 = 9` |
| AGENTS §6 docs-only 例外 | **未使用**。虽然本次 diff 为纯文档，仍按普通流程取得 Production SHA 并执行 lineage gate（STRICT PASS） | 上表 |

开线结论：**lineage STRICT PASS 已登记，P2 线路可开**。

## 2. ROUTE（P2 整体，按计划 diff 与影响面分类）

```text
ROUTE
Task Level = L3
UI Fast Path = NO
Protected Path = YES（prisma/schema.prisma：Scope Guard absolute 命中；prisma/migrations/：glob 命中；其余计划路径 ALLOWED，见 §5）
Frozen Surface = YES（release-foundation FROZEN_BOUNDARY_GROUPS "Prisma" = prisma/；"main startup gate" / "ActivationRuntime" 为 ⑤ 的避让对象；desktop-release-pilot.yml 为 EP-MB3-07A Phase 1 Release Foundation 正式冻结登记的发布机制资产）
Path Exception = REQUIRED（仅 ①：prisma/schema.prisma + 新 migration 文件；AGENTS §8，Workflow V1 §6.2）
Readiness Gate = REQUIRED（ES-ENG-001 "Readiness is mandatory before work: Database schema changes / Production paths are affected"；Workflow V1 §3.4 步骤 2）
Review = ES-ENG-001 CLAUDE REVIEW
  (candidate interpretation: tool-neutral independent review)
Real-World Validation = PILOT（装 rc 的试点机只读版本读回 + 更新器发现/下载实测；蓝图明示 P2 不要求 FIELD VERIFIED，FIELD 与 P3 合并）
FIELD Aggregation = MILESTONE（并入 P3 FIELD；蓝图 03 §P2 退出条件）
Founder Gates Expected =
  START: [(a) prisma/schema.prisma + migration 的 Path Exception（ACTIVE 记录）与 Readiness / 开工授权；见 §9]
  IMPLEMENTATION: [tripwire：⑤ 若必须改 desktop/src/main/main.ts 或 activation/activationRuntime.ts（冻结边界）→ successor 登记 + Founder；tripwire：若 ② 需要新增周期心跳（ActivationRuntime 行为变化 / 新轮询）→ 停；tripwire：若 ⑥ spike 结论要求改 desktop/scripts/release-foundation.mjs 的 tag / channel 规则（发布机制 L3 资产）→ 停；tripwire：新增 npm 依赖 electron-updater（Workflow V1 §6.1 "新依赖"）→ 随 ⑦ 一次授权]
  RELEASE: [合并 main（每个 PR）；migration 执行；Production 部署；(b) 解除 desktop-release-pilot.yml `--publish never` 并向 GitHub Release 发布 rc（正式发布产物 + 发布用 workflow 文件 = L3，Workflow V1 §3.4）]
  ACCEPTANCE / CLOSURE: [两家标杆门店只读版本读回写入 RELEASE-BASELINE-001（现场规则）；rc 试点机 ≥ 1 营业日；spike 结论明确；CLOSED 由 Founder 决定（AGENTS §11）]
OVER-GOVERNANCE? = NO
UNDER-GOVERNANCE? = NO
Fresh Evidence Requirements = [本文件 §1 lineage 输出；§5 Scope Guard 实际输出与 Frozen 查找；§6 ①–④ 设计与 migration 草案；§7 spike 调查初稿；实施阶段：tests/desktop-activation-runtime.test.ts 新增用例（cloud-ci DB 车道）、desktop/tests/activation-api-client.test.ts 新增请求头断言、desktop/tests 全量、release:foundation:policy、npm run build、tsc；INDUSTRY SCOPE / RELEASE IMPACT 见 §3 §4]
```

推断与张力说明：

- **按子项分级**：① schema + migration = L3（数据库）；⑨ workflow = L3（发布用 GitHub Actions workflow 文件、正式发布产物）；⑥⑦⑧⑤ Desktop 更新器与心跳 = L2 实现 + L3 "安装包 / 更新机制" 边界（UI-FAST-PATH-01 §9 "installer or update mechanism" 明确退出 Fast Path；更新器只做发现 + 下载不安装，但其产物进入正式 Release 即为 L3）；②③④ 云端 API / ops 页 / docs = L2。整体取最高 = L3（Workflow V1 §3.1）。
- **Readiness 张力**：② 只在既有 `getDesktopDeviceContext` 的 `updateLastSeen` 分支增加三列写入，不改认证、不改合同响应体。按 FR-4 单看 ② 可不触发 Readiness；但 ① 的 schema 变更按 ES-ENG-001 字面必须 Readiness，故整体 `REQUIRED`，与 ① 的 Path Exception 合为一次 START 决策。
- **"心跳"的实际含义（已核实，非推断）**：Desktop 当前**没有周期心跳**。`ActivationRuntime.verifyCredentialInternal`（`desktop/src/main/activation/activationRuntime.ts:415-425`）只在启动 / 激活 / 恢复凭据时调用一次 `POST /api/desktop/auth/verify`；`GET /api/desktop/device/status` 在 `desktop/src` 中**没有调用方**。因此 P2 的"复用心跳上报"= **随启动 verify 上报**。版本在 Desktop 每次启动后到达云端；营业中不重启则不会刷新。这满足蓝图验收"装 rc 的试点机在一次心跳后 ops 页显示正确版本"，但若要"运行中定期刷新"，需要新增周期调用（ActivationRuntime 冻结边界或新模块 + 新轮询），列为实施阶段 tripwire，不在本 Preflight 预设。
- **蓝图验收"版本不变时心跳不产生 UPDATE"的精确化**：现有 verify 已在每次调用时 `UPDATE DesktopDevice SET tokenLastUsedAt, lastSeenAt`（`lib/desktop-activation/auth.ts:188-195`）。P2 不新增任何 UPDATE 语句；版本三列与 `versionReportedAt` 只在值变化时并入这同一条 UPDATE。验收口径改写为："版本不变时 `versionReportedAt` 不变、版本三列不写（DB 日志中 UPDATE 的 SET 子句不含版本列）"。
- **FR-X**：Review 字段保留 Level 0 术语 `ES-ENG-001 CLAUDE REVIEW`，执行时按任务授权指定的独立审查代理（tool-neutral）。

## 3. INDUSTRY SCOPE

```text
INDUSTRY SCOPE
目标类别 = COMMON（公共核心）
标杆门店 = 大东北（FOOD）/ Diamond（RETAIL）仅作 P2 退出条件的只读版本读回样板，不写入产品代码
能力归属 = 公共共享：版本上报、ops 设备版本展示、更新发现与下载对所有类别一致；不读不写 Store.businessType（02 §5.1）
非目标保护 = 不触及 app/cashier、app/desktop/pos、app/desktop/tablet、lib/dine-in、lib/tablet、lib/product-unit、任何类别判断函数；无营业入口 / 渲染 / 轮询变化（Desktop 侧版本随既有 verify 发送，零新增请求；更新器发现为新增后台定时拉取 latest.yml —— 这是蓝图批准的新增运行任务，与类别无关，离线静默）
跨类别回归 = N/A（未触及 §5 选取表路径）；更新器下载不改变营业行为；两店只读读回按现场规则各一台
```

## 4. RELEASE IMPACT

```text
RELEASE IMPACT
目标行业稳定基线 = Production e11656ed9（共用）；大东北 Desktop 签认 0.3.0-rc.6（实际安装 UNKNOWN）、Diamond Desktop 记录 0.2.0.0（实际安装 UNKNOWN）；Runtime / Add-on 两店 UNKNOWN（RELEASE-BASELINE-001 §2）—— P2 ① ② ⑤ 落地后才有可信值
受影响类别与运行版本 = 全部类别共用云端；云端 ①–③ 到达所有 Desktop 版本；⑤⑦⑧ 仅随新 rc 到达安装该 rc 的机器
是否需要升级 = 不需要（Upgrade 判定：① 含 migration → 按 02 §3.1 属 Upgrade，但采用"云端双支持"三步法：云端先兼容旧终端（不带版本头的 verify 行为不变），终端后发布；不启用 min 阻断）
兼容性 = 云端 API：verify / device/status 对不带版本头的旧客户端行为与响应体完全不变（新增可空列，不改合同响应）；DB：新增 4 个可空列，无回填、无约束，旧代码路径不感知；本地协议：不改 @eshop/hrt-contract / Tray / Add-on schemaVersion；更新器：只发现 + 下载 + 校验，不安装，不改营业流程
回归与回滚 = 云端：tests/desktop-activation-*（cloud-ci DB 车道）、api-version 测试、build、CORE lane；Desktop：desktop/tests 全量 + release:foundation:policy；可信回滚目标 = 当前 Production e11656ed9（Vercel rollback）；migration 回滚 = DROP COLUMN ×4（无数据依赖，见 §6.1）
```

## 5. 受保护 / 冻结路径核对（机械证据）

Scope Guard：`node scripts/guards/check-change-scope.js --files <计划清单>`，在 `origin/main bfcaee840` 执行。

| 计划路径 | 蓝图项 | Scope Guard | FROZEN_BOUNDARY_GROUPS（release-foundation.mjs:41-90） | docs/freezes + docs/acceptance 精确路径查找 | Obsidian 03-冻结文档 精确路径查找 | 结论 |
|---|---|---|---|---|---|---|
| `prisma/schema.prisma` | ① | **BLOCKED**（absolute） | **Prisma** 组命中（successor `cb55c5a9e`） | 7 条记录含该路径（Dev-Gate-01A、BETA 灾备、ES-PRINT-USB-BASELINE-01、ES-TABLET-ORDER-01 等）；均为"受保护路径登记"而非对 DesktopDevice 字段集的冻结 | 5 文件（Dev-Gate-01A 冻结、ES-RELEASE-MANAGEMENT-01 01 等） | Protected = YES，Frozen = YES → **Path Exception + migration 授权 = Founder Gate (a)** |
| `prisma/migrations/<new>/migration.sql` | ① | **BLOCKED**（glob `prisma/migrations/`） | Prisma 组 | 同上 | 同上 | 同上，同一 exception 记录 |
| `lib/desktop-activation/auth.ts` | ② | ALLOWED | 无 | 无 | 无 | 可改；cloud-ci 白名单路径 `lib/desktop-activation/**` |
| `app/api/desktop/auth/verify/route.ts`、`app/api/desktop/device/status/route.ts` | ② | ALLOWED | 无 | 无 | 无 | 预计**无需改动**（版本读取放在共享 `getDesktopDeviceContext`）；cloud-ci 白名单 `app/api/desktop/**` |
| `app/api/ops/desktop-devices/route.ts`（新） | ③ | ALLOWED | 无 | 无 | 无 | 新增 ops API（L2）；沿用 `checkOpsAuth` + `hasOpsRole(…,'OPS_ADMIN')` |
| `app/ops/device-center/page.tsx`（新）、`app/ops/page.tsx`（加入口链接） | ③ | ALLOWED | 无 | 无 | `app/ops/page.tsx` 仅出现在现状报告 | 新增页面 + 导航入口 |
| `docs/architecture/ES-INDUSTRY-RELEASE-BASELINE-001 …md` | ④ | ALLOWED | 无 | 无 | 无 | docs |
| `desktop/src/main/activation/activationApiClient.ts` | ⑤ | ALLOWED | 无（ActivationRuntime 组只含 activationRuntime.ts） | 无 | 无 | 可改；有现成单测 `desktop/tests/activation-api-client.test.ts` |
| `desktop/src/main/runtimeHealth.ts` | ⑤ | ALLOWED | 无 | 无 | 无 | 可改 |
| `desktop/src/main/provider/providerProcess.ts` | ⑤ | ALLOWED | 无（Runtime Core 组为 `desktop/src/main/hrt`） | 无 | 无 | 可改 |
| `desktop/src/main/main.ts`、`activation/activationRuntime.ts` | ⑤ 避让 | ALLOWED | **main startup gate / ActivationRuntime 组命中** | main.ts 见 ES-PRINT-UNIFIED-INTEGRATION-01、ES-LEGACY-REGISTER-001 | — | **不改**；§6.5 方案证明零改动可行 |
| `.github/workflows/desktop-release-pilot.yml` | ⑨ | ALLOWED（Scope Guard 不管 workflow） | 无（但 release-foundation.mjs:472-507 对其内容做正则策略校验） | 无精确路径记录；EP-MB3-07A Phase 1 Release Foundation 正式冻结（Obsidian `01-正式冻结/EP-MB3-07A…Acceptance Record`）登记其为发布机制资产 | 4 文件 | Workflow V1 §3.4 L3（发布用 workflow）→ **Founder Gate (b)** |
| `desktop/scripts/release-foundation.mjs` | ⑥⑨ 可能 | ALLOWED | 自身定义冻结组 | EP-MB3-07A Evidence Pack | 2 文件 | 发布机制 L3 资产，P1 已登记为 tripwire；⑥ 若结论要求改 tag / channel 规则则停 |
| `desktop/compat-matrix.json`（新）、`lib/release/current-release.json` | ⑩、§8 | ALLOWED | 无 | 无 | 无 | 新增 / 人工维护 JSON |
| 本 PR：`docs/releases/ES-RELEASE-MANAGEMENT-01/08-…md`、`README.md` | — | **PASS**（ALLOWED） | 无 | 无 | 无 | docs-only |

Frozen Surface 查找按 FR-5 五步完成（实际路径 → docs/freezes → docs/acceptance → Obsidian 03-冻结文档 → 能力名二次发现），全部来源可搜索，无 UNKNOWN。`docs/change-gates/exceptions/` 20 条记录中无 `prisma/` 或 `app/api/desktop/` 的 ACTIVE 例外，只作发现索引。

## 6. 云端 ①–④ 与终端 ⑤ 精确设计（不含实现）

### 6.1 ① `DesktopDevice` 版本字段与 migration 草案

字段定义（`prisma/schema.prisma` `model DesktopDevice`，1730 行起，紧随 `lastSeenAt`）：

```prisma
  desktopVersion     String?             @db.VarChar(64)
  providerVersion    String?             @db.VarChar(64)
  addonVersion       String?             @db.VarChar(64)
  versionReportedAt  DateTime?
```

语义：

- 全部可空；`null` 在 ops 显示为 `UNKNOWN`（旧版本 Desktop 不带版本头 → 永远为 null，符合蓝图验收"旧版本显示 UNKNOWN"）。
- `desktopVersion` = 终端 `app.getVersion()`（即 `desktop/package.json` 打包版本）；`providerVersion` = 打入 `resources/eshop-windows-provider/package.json` 的 Provider 版本；`addonVersion` = `resources/network-print-addon/network-print-addon-manifest.json` 中的 Add-on 版本（若资源不存在则 null）。
- `versionReportedAt` = **当前存储的版本三元组首次被上报的时间**（只在三列任一值变化时更新）。"最近一次心跳"继续由既有 `lastSeenAt` 表达，不重复。
- 不加索引（ops 查询按 tenant/store 已有索引；版本列只展示）。不加 CHECK 约束（长度由应用层校验，列宽 64 作兜底）。

migration 草案文本（**仅设计文本，未生成文件**；目录名按 `prisma/migrations/` 现有 `YYYYMMDDHHMMSS_<slug>` 约定，在授权后由 `npx prisma migrate dev --name es_release_management_01_p2_desktop_device_version` 生成并与此对照）：

```sql
-- ES-RELEASE-MANAGEMENT-01 P2 ①: DesktopDevice nullable version report columns
ALTER TABLE "DesktopDevice"
  ADD COLUMN "desktopVersion" VARCHAR(64),
  ADD COLUMN "providerVersion" VARCHAR(64),
  ADD COLUMN "addonVersion" VARCHAR(64),
  ADD COLUMN "versionReportedAt" TIMESTAMP(3);
```

回滚：`ALTER TABLE "DesktopDevice" DROP COLUMN "desktopVersion", DROP COLUMN "providerVersion", DROP COLUMN "addonVersion", DROP COLUMN "versionReportedAt";` 无数据依赖、无外键、无回填，可逆。

兼容：新增可空列对 Production 现有代码零影响（Prisma Client 不选择未知列）；按 02 §3.1 三步法，**云端先部署（含 migration），终端 rc 后发布**。

### 6.2 ② 心跳 / token 刷新读取版本，值变化才写

读取位置：`lib/desktop-activation/auth.ts` `getDesktopDeviceContext(req, { updateLastSeen })`，现有 `if (options.updateLastSeen)` 分支（第 188–195 行）。两个调用方 `POST /api/desktop/auth/verify` 与 `GET /api/desktop/device/status` 都传 `updateLastSeen: true`，因此两条路由**无需改动**即可同时获得版本上报能力。

请求头（02 §5.1 示例前缀 `x-es-`）：

| 头 | 值 | 校验 |
|---|---|---|
| `x-es-desktop-version` | 终端 `app.getVersion()` | 非空、≤ 64 字符、匹配 `^[0-9A-Za-z][0-9A-Za-z.+-]*$`；不合法 → 视为未上报（不写、不报错） |
| `x-es-provider-version` | Provider package 版本 | 同上 |
| `x-es-addon-version` | Add-on manifest 版本 | 同上 |

"值变化才写"判定（伪码，落在同一条已有 UPDATE 内）：

```ts
const reported = readVersionHeaders(req)            // 三个值各为 string | undefined（undefined = 未上报 / 不合法）
const patch: Prisma.DesktopDeviceUpdateInput = { tokenLastUsedAt: now, lastSeenAt: now }
let changed = false
for (const key of ['desktopVersion', 'providerVersion', 'addonVersion'] as const) {
  const next = reported[key]
  if (next !== undefined && next !== device[key]) { patch[key] = next; changed = true }
}
if (changed) patch.versionReportedAt = now
await prisma.desktopDevice.update({ where: { id: device.id }, data: patch })
```

- 未上报的头**不清空**已有值（旧客户端或缺头请求不会把已知版本抹成 null）。
- 不新增 UPDATE、不新增 SELECT（`device` 行已在同一函数内按 tokenHash 读出，需把三列加入该 select）。
- 不改 `serializePublicDesktopDeviceIdentity` 响应体（合同不变）；`serializeDesktopDevice` 内部类型可加三列供 ops 复用。
- 测试：`tests/desktop-activation-runtime.test.ts`（真实 DB，cloud-ci）新增：首次带头 verify 写入三列 + `versionReportedAt`；同值再 verify 不改 `versionReportedAt`；仅 Provider 变化只写该列并刷新 `versionReportedAt`；不合法头忽略；无头不清空。`tests/desktop-activation-security-static.test.ts` 若有合同断言需同步确认不受影响。

### 6.3 ③ ops 展示

现状：**仓库中不存在 `app/ops/device-center`**。`app/ops/` 现有 overview / health / release-status / stores / sales 等；`/api/desktop/devices` 是商户 OWNER 范围（`getContext` + tenantId），不是 ops 跨租户接口。因此 ③ = 新增：

- `app/api/ops/desktop-devices/route.ts`（GET）：`checkOpsAuth` + `hasOpsRole(role, 'OPS_ADMIN')`（与 `app/api/ops/release-status/route.ts` 同模式）；查询 `prisma.desktopDevice.findMany` 跨租户，select `id, status, lastSeenAt, activatedAt, revokedAt, desktopVersion, providerVersion, addonVersion, versionReportedAt, store{code,name}, tenant{name}`；可选 `?storeCode=`；`take 500`，按 `lastSeenAt desc`；`Cache-Control: private, no-store`。不读 `businessType`。
- `app/ops/device-center/page.tsx`（client）：沿用 `app/ops/release-status/page.tsx` 的鉴权与加载骨架；表格列：门店（code / name）、设备 ID 短码、状态、Desktop / Provider / Add-on 版本（null → `UNKNOWN`）、版本上报时间、最近在线、激活时间；顶部显示 `/api/version` 的 `components.desktop.{stable,rc}` 作对照（复用 P1 端点，不另建）。
- `app/ops/page.tsx`：在"版本与待发布"旁加入口"设备版本"（桌面侧栏第 306 行附近与移动"更多"菜单第 346 行附近各一处）。
- 不做任何写操作、不做远程指令。

### 6.4 ④ RELEASE-BASELINE-001 §2 改引上报字段（docs）

将 §2 表中"Desktop 版本"与"Runtime / Add-on"行的读取来源改写为："以 ops 设备版本页（`DesktopDevice.desktopVersion / providerVersion / addonVersion`，`versionReportedAt`）为唯一来源；安装记录、签认 RC 号与 release-provenance 只作历史参考，不再推断实际运行版本（R2 决策 5）"。两店实际值仍写 UNKNOWN，直到 P2 退出条件的只读读回完成。同时把 §2 下方"解读"里 `ComputerBinding.agentVersion / computer-client/terminals` 的读回建议改为"电脑客户端（子终端）版本仍由 ComputerBinding 表达；Desktop 主机版本改由 DesktopDevice 上报"。

### 6.5 ⑤ Desktop 心跳附带版本（避开冻结边界）

已核实的启动顺序（`desktop/src/main/main.ts:202-227`，只读）：`updateHealth({ app:'ok', version: app.getVersion() }, 'app.ready')` 在 `new ActivationApiClient({ baseUrl })` 之前执行。因此：

- `activationApiClient.postJson` 增加默认请求头：从 `../runtimeHealth` 的 `getHealthSnapshot()` 读 `version` → `x-es-desktop-version`；读新增的 `componentVersions.provider / addon` → 另两头。**不改 main.ts，不改 ActivationRuntime，不改构造参数**。`ActivationApiClientOptions` 增加可选 `versionHeaders?: () => Record<string,string>` 仅供单测注入，默认走 runtimeHealth。
- `runtimeHealth.ts` `RuntimeHealthSnapshot` 增加 `componentVersions: { provider: string | null; addon: string | null }`，初值 null。
- `desktop/src/main/provider/providerProcess.ts`（非冻结）在解析 `resourceEntry` 时同目录读取 `package.json`，`updateHealth({ componentVersions: { ...prev, provider } })`；Add-on 由读取 `resources/network-print-addon/network-print-addon-manifest.json` 的位置填 `addon`（当前仓库 `desktop/build/network-print-addon/` 不存在、pilot workflow 也不暂存该资源，所以 P2 rc 构建中 Add-on 资源可能缺失 → `addonVersion` 为 null，如实显示 UNKNOWN；这是蓝图风险 (d)(e) 的延伸，不在 P2 内修复 Add-on 打包）。
- 时序：Provider 启动在 `startAuthorizedRuntime` 之后，即**首次 verify 时 `providerVersion` 多半仍为 null**；第二次启动起才带上。P2 验收以"Desktop 版本正确"为必须，Provider / Add-on 以"一次重启后正确"为口径。若要求首次即带，需要在 verify 前先读资源文件（可在 `providerProcess` 导出纯函数 `readPackagedProviderVersion(resourcesPath)` 由 `activationApiClient` 懒调用，仍不触及冻结文件）。实施时择一，属阶段内决策。
- 测试：`desktop/tests/activation-api-client.test.ts` 新增"verify 带三头 / 缺 Provider 版本时不发该头"断言；`release:foundation:policy` 的 FROZEN_BOUNDARY 检查应保持 PASS（计划路径均不在冻结组）。

## 7. ⑥ updater spike 只读调查初稿

### 7.1 已核实事实（origin/main bfcaee840 + GitHub 只读读回）

| 项 | 事实 | 来源 |
|---|---|---|
| 打包器 | electron-builder `^25.1.8`（lock：builder-util-runtime 9.2.10）；Electron `^33.3.0`；`electron-updater` **未引入** | `desktop/package.json`、`package-lock.json` |
| publish 配置 | `publish: { provider: github, owner: jasonmino-ops, repo: light-ops-assistant }`；NSIS x64，`oneClick:false`，`perMachine:false`，`differentialPackage` 未关闭 | `desktop/electron-builder.yml` |
| 仓库可见性 | **PUBLIC** → electron-updater GitHub provider 无需 token；资产可匿名下载 | `gh repo view --json isPrivate` |
| 现有 Release | `desktop-v0.2.0-pilot.1`、`desktop-v0.2.0-pilot.2`（均 pre-release，6 个资产：Setup.exe 81.8 MB、.blockmap 86 KB、latest.yml 380 B、SHA256SUMS.txt、provenance、release-notes） | `gh release list / view` |
| `latest.yml` 实际内容（pilot.2） | `version: 0.2.0-pilot.2` / `files: [{ url, sha512, size }]` / `path` / `sha512` / `releaseDate` —— **无 `blockMapSize`** | GitHub Release 资产只读读取 |
| `latest.yml` 由谁生成 | **electron-builder 生成**（因 publish 配置存在，`--publish never` 仍写 update metadata）；`release-foundation.mjs` 只 `assertExists` 并纳入 SHA256SUMS（`listReleaseFiles`，698-706 行），**不自生成**。蓝图 03 P2 风险 (b) 与 02 §4.3 "由 release-foundation 自生成"表述需更正为"由 electron-builder 生成、release-foundation 校验与登记" | `desktop/scripts/release-foundation.mjs` |
| tag 约定 | `expectedTag = desktop-v<version>`（release-foundation 强制，workflow 同） | `release-foundation.mjs:183`、pilot workflow |
| 渠道命名 | `inferReleaseChannel`：无 prerelease → `stable`，`pilot.*` → `pilot`，**其他（含 `rc`）抛错**；`0.3.0-rc.1…rc.6` 由 `rcN-foundation-policy.mjs` 单独分派 | `release-foundation.mjs:169-181, 426-440` |
| pilot workflow | `workflow_dispatch` 手动；build job `--publish never`；`publish-prerelease` job 在 `pilot-release` environment 下用 `gh release create --prerelease` 上传 6 个白名单资产并下载回验 → **已经是"受控发布到 GitHub Release"的雏形**，蓝图 ⑨ 的差异在于：版本 / 渠道校验只接受 `-pilot.`、Provider commit 硬编码、无 rc 渠道、release-foundation policy 对 workflow 文本有正则约束 | `.github/workflows/desktop-release-pilot.yml`、`release-foundation.mjs:472-507` |

### 7.2 与 electron-updater 期望逐项对照（基于 electron-updater 6.x 行为，待实测项标 ◻）

| 期望 | 现状 | 结论 |
|---|---|---|
| `latest.yml.files[].sha512 / size / url` | 有 | 兼容（下载后 sha512 校验必过/必拒） |
| `files[].blockMapSize` | 无 | 兼容：electron-updater 在无 `blockMapSize` 时改为 GET `<installer url>.blockmap`（独立资产，已上传）；`blockMapSize` 仅用于"blockmap 追加在安装包尾部"的读取路径 |
| `releaseDate`、`path`、`sha512` | 有 | 兼容 |
| 渠道文件名 | `latest.yml`（pilot 版本也用此名） | 兼容：`allowPrerelease=true` 时 GitHub provider 先尝试 `<prereleaseId>.yml`（如 `pilot.yml` / `rc.yml`）再回退 `latest.yml` ◻ 待实测回退路径 |
| **GitHub provider 的 tag 解析** | tag 为 `desktop-v0.2.0-pilot.2` | **不兼容**：GitHubProvider 从 releases atom 取 tag，去掉可选 `v` 前缀后按 semver 解析；`desktop-v…` 解析失败 → "No published versions on GitHub"。这是本次调查新发现，蓝图未列 |
| 差量下载的旧 blockmap 来源 | 由新版本 URL 把版本串替换为本机版本得到旧 `.blockmap` URL | tag 含版本串时可行；但本机若是人工安装的 RC6（不在 GitHub Release）或 `0.2.0.0`，旧 blockmap 404 → 回退完整包（蓝图风险 (e)，预期行为） ◻ |
| 未签名 Windows | `electron-builder.yml` 无 `publisherName` | electron-updater `NsisUpdater.verifySignature` 在 `publisherName` 为空时**跳过签名校验**（仅记录），sha512 仍强制；P2 不执行 `quitAndInstall` ◻ 下载 / 差量 / 校验行为待 Windows 实测 |
| 安装形态 | NSIS per-user，非 portable | electron-updater 要求 NSIS 安装（非 portable）且 `resources/app-update.yml` 存在；electron-builder 在有 publish 配置时写入该文件 ◻ 待在 CI 产物 `release/win-unpacked/resources/app-update.yml` 核实 |

### 7.3 选型倾向（spike 结论待实测后定稿；按 02 §6 属工程决策，不需 Founder）

1. **内核：引入 `electron-updater`**（与 electron-builder 同源，blockmap 差量、sha512 校验、下载缓存成熟）。新增 npm 依赖按 Workflow V1 §6.1 "新依赖" 随 ⑦ 一次授权（并入 Gate (b) 同批，不单独停）。
2. **发现层：自定义 Provider**（electron-updater 支持 `setFeedURL` 传自定义 `Provider` 子类）：读取 GitHub Releases API（公共仓库匿名），按 `desktop-v` 前缀 + 渠道（pilot / rc / stable）筛选，返回对应 tag 下的 `latest.yml` 与资产 URL。这样**不改 tag 约定、不改 release-foundation、不新增云端 API**；`paused` 从既有 `GET /api/version` 读取，在 Provider 层短路（⑧）。
   - 备选 B：`generic` provider 指向 `releases/latest/download/`（GitHub 自动解析"最新非 pre-release"）—— 仅 stable 渠道可用，rc 阶段不可用。
   - 备选 C：改 tag 为 `v<version>` —— 触及 release-foundation / workflow（L3）且与仓库其他 Release 混淆，不倾向。
3. **差量**：首个 rc 必然完整包（旧版本不在 GitHub Release）；差量命中率实测放在 rc.N → rc.N+1。

### 7.4 待实测项（对应 02 §4.3 六问）

| 问 | 内容 | 需要什么 | 可否不发布就测 |
|---|---|---|---|
| ① | 未签名 Windows 下 electron-updater 的下载 / 差量 / 校验行为 | Windows 机 + 本地打包的低版本 Desktop（`npm run dist:win`，不发布）+ 以**现有公开资产 `desktop-v0.2.0-pilot.2`** 作"新版本" | **可以**：不需要新发布任何产物，只需 Windows 机运行本地构建；`quitAndInstall` 不测（P3） |
| ② | `latest.yml` 可否原样消费 | 同上；另在 CI 产物核实 `app-update.yml` | 可以 |
| ③ | 差量命中率（Add-on exe 不变的两次构建） | 两个相邻版本均在 GitHub Release（或本地 http 服务模拟 generic provider） | 本地 http 服务可测；GitHub 实测需 Gate (b) 之后 |
| ④⑤⑥ | 覆盖安装时 Provider 关停顺序、Add-on 变化处理、可见安装器与状态机衔接 | 属安装（P3） | P2 只登记 |

Windows 实测宿主：开发用 Windows 机 / VM 即可完成 ①②③（本地）；**不需要**也**不应**使用门店试点机（V727 等）做 spike —— 门店机只在 rc 发布后按蓝图"试点机运行 ≥ 1 营业日"使用。这是 §9 Gate (c) 的决策点。

## 8. 07 §7 `current-release.json` releaseId / summary 同步 → 纳入 P2

- 现状：Production `e11656ed9` 的 `/api/version` 仍报 `releaseId = ES-RELEASE-MANAGEMENT-01-P1`，`summary` 为 P1 文案；`components.desktop.rc = null`。
- P2 方案：
  1. **随 P2 云端首次发布同步**（① ② ③ 进 Production 的那次 NORMAL 或 selective 发布）：`releaseId = ES-RELEASE-MANAGEMENT-01-P2-CLOUD`，`summary` 描述版本上报与 ops 设备版本；同批把 `tests/api-version.test.ts` 登记进 Production manifest（07 §4 / P1 闭环遗留）。
  2. rc 发布后（Gate (b) 之后）再同步 `components.desktop.rc = <rc 版本>`，使更新器与 ops 对照同源。
  3. 中期（07 §3 方向）：由 `release-candidates.mjs` 后继脚本从 release record 生成 `current-release.json` 的 releaseId / summary，并在 selective validator 中校验"发布路径含 `lib/release/current-release.json` 时其 releaseId 与 record 一致"—— 属发布机制优化，**本 P2 只登记为待办，不实施**（Founder 指令：不扩大治理优化范围）。
- 不为此单独部署（Founder 裁决，07 §7）。

## 9. Founder Gate 清单与所需授权文本

**STOP POINT：** 以下三项任一未决，P2 不改 schema、不生成 migration、不改 workflow、不发布任何产物。Gate (a) 之外的云端 ②③④ 代码虽然路径 ALLOWED，但 ② 依赖 ① 的列、③ 依赖 ②，故在 (a) 决定前**不开始实现**；可先做的只有 §7.4 的本地 spike（受 (c) 约束）。

### (a) ① schema + migration：Path Exception + migration 授权 + Readiness / 开工授权

依据：AGENTS §8；Workflow V1 §3.4 步骤 2、4，§6.1 "修改数据库 / 修改冻结能力"；ES-ENG-001 "Readiness is mandatory: Database schema changes"。

所需 Founder 决定：

1. 批准 task-scoped exception（草案字段，`docs/change-gates/exceptions/ES-RELEASE-MANAGEMENT-01-P2.json`）：
   - `taskId: ES-RELEASE-MANAGEMENT-01-P2`，`featureBranch: codex/es-release-management-01-p2`，`lineageMode: PRE_COMMIT_CONTENT_SHA256`，`baseOriginMainSha: <开线时 origin/main>`，`trustedRef: origin/main`，`status: ACTIVE`
   - `authorizedPaths: ["prisma/schema.prisma", "prisma/migrations/<YYYYMMDDHHMMSS>_es_release_management_01_p2_desktop_device_version/migration.sql"]`，`authorizedPathSha256` 在 sealed draft 时按实际内容计算
   - `approvalSource.statement` 草案："Founder authorized ES-RELEASE-MANAGEMENT-01-P2 on codex/es-release-management-01-p2 to modify exactly prisma/schema.prisma (add four nullable columns desktopVersion / providerVersion / addonVersion / versionReportedAt to model DesktopDevice, nothing else) and to add exactly one migration file with the corresponding ALTER TABLE ADD COLUMN statements. No other model, index, constraint or data change is authorized."
   - `closeAfter: FEATURE_MERGE`
2. 批准 Readiness / 开工授权：P2 云端 ①–④ 按本文件 §6 设计实施（ES-ENG-001 Readiness 记录以本文件 §2–§6 为内容，实施线路另开 `codex/es-release-management-01-p2`）。
3. migration 在 Production 的执行授权属 RELEASE 阶段，另行按 AGENTS §10 逐项授权（本次不请求）。

### (b) ⑨ 解除 `desktop-release-pilot.yml` 的 `--publish never` 并向 GitHub Release 发布 rc（外部可见）

依据：Workflow V1 §3.4 "安装包：正式发布产物、打包脚本与发布用的 GitHub Actions workflow 文件" = L3；§6.1 "正式安装包或发布"；EP-MB3-07A 冻结登记。

事实澄清：现有 workflow 的 build job 用 `--publish never`，但 `publish-prerelease` job 已通过 `gh release create --prerelease` 上传资产；"解除 `--publish never`"在工程上**不必要也不建议**（electron-builder 直发会绕过白名单与 `release-foundation verify`）。真正需要的改动是：

- workflow 接受 `rc` 渠道版本（当前只接受 `-pilot.`）、Provider commit 参数化、新增 compat-matrix 校验步骤；
- `release-foundation.mjs` 增加 `rc` 渠道（`inferReleaseChannel`）与对应 policy（发布机制 L3 资产）；
- `desktop/package.json` 版本号升到 P2 rc（当前 main 为 `0.2.0-pilot.2`，而门店签认线是 `0.3.0-rc.6`；P2 rc 版本号序列需在实施时与 RELEASE-BASELINE-001 对齐，建议 `0.4.0-rc.1`，属工程决策，在此登记供 Founder 知悉）。

所需 Founder 决定：批准修改 `.github/workflows/desktop-release-pilot.yml` 与 `desktop/scripts/release-foundation.mjs`（范围如上）；批准新增 npm 依赖 `electron-updater`；批准在实施完成、独立审查通过后，用该 workflow 向 GitHub Release 发布**首个 P2 rc（pre-release 标记，unsigned-internal）**。发布本身仍在 RELEASE 阶段逐次请求，本次只请求"可以进入该实现"。

### (c) ⑥ spike 的 Windows 实测授权

依据：Workflow V1 §6.1 "需要新的外部权限"（使用门店机属 FIELD 资源）；RISK-BASED-DELIVERY-01 真机规则。

所需 Founder 决定：spike ①②③ 的实测宿主用**开发 Windows 机 / VM**（不接触门店机、不发布产物、只使用已公开的 `desktop-v0.2.0-pilot.2` 资产与本地构建）—— 若 Founder 认可，这不需要门店资源，agent 可在 Gate (a) 之前并行进行；若要求在试点机上做，则需 Founder 指定机器与时间窗并按现场规则执行。

### 不需要 Founder 的阶段内决策（02 §6，登记备查）

updater 内核与 Provider 选型（§7.3）、请求头名称（§6.2）、`versionReportedAt` 语义（§6.1）、Provider 版本首次 verify 是否带（§6.5）、ops 页列与排序（§6.3）、rc 版本号序列（§9(b)）、compat-matrix 初版字段（⑩，建议：`desktopVersion → { cloudApiSchema: 1, hrtContract: <范围>, provider: <范围>, addon: <范围> }`，由 `release:foundation:policy` 校验存在性与自洽）。

## 10. 剩余风险（本 Preflight 新增或精确化）

| # | 风险 | 处置 |
|---|---|---|
| R-P2-1 | electron-updater GitHub provider 与 `desktop-v` tag 约定不兼容（§7.2） | 自定义 Provider（§7.3）；spike 实测确认 |
| R-P2-2 | Desktop 无周期心跳，版本只在启动时上报 | P2 以"启动上报"验收；是否加周期刷新列为实施 tripwire |
| R-P2-3 | Provider 版本首次 verify 时可能为 null；Add-on 资源在 pilot 构建中缺失 → `addonVersion` 长期 UNKNOWN | 如实显示 UNKNOWN；Add-on 打包不在 P2 修 |
| R-P2-4 | `release-foundation.mjs` 不支持 `rc` 渠道，P2 rc 构建必然触及该 L3 资产 | 并入 Gate (b) |
| R-P2-5 | 蓝图 / 02 关于 `latest.yml` 生成者的表述不准确 | 本文件 §7.1 更正；R2 冻结范围（设计与蓝图）不受影响，字段与实施细节属"不冻结实施细节" |
| R-P2-6 | 两条并行 selective 发布线仍会复现 SOURCE_ORDER_MISMATCH（07 §6 未决） | P2 云端发布前按 ES-RELEASE-LINEAGE-PARALLEL-SELECTIVE-01 预跑闭环 lineage 镜像；若 BLOCKED 则停 |
| R-P2-7 | `/api/version.releaseId` 与 Production 内容不一致持续到 P2 云端发布 | §8 方案 |

## 11. 完成定义对照（本 Preflight）

- [x] lineage STRICT PASS 已登记（§1）
- [x] ROUTE / INDUSTRY SCOPE / RELEASE IMPACT（§2–§4）
- [x] 受保护 / 冻结路径机械核对（§5）
- [x] 云端 ①–④ 与终端 ⑤ 精确设计，migration 草案仅文本（§6）
- [x] spike 只读调查初稿（§7）
- [x] 07 §7 纳入 P2（§8）
- [x] Founder Gate 清单与授权文本（§9）
- [ ] 本文件 PR 合入 main（docs-only；按任务授权 CI 通过后合并）
- [ ] Obsidian 同步（开发记录追加 + 冻结过程资料 15 号副本）
- [ ] Founder 对 §9 (a)(b)(c) 的决定 —— **当前 STOP POINT**
