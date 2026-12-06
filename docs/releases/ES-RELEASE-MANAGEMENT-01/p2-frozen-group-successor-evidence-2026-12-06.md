# P2 五个冻结组合法后继证据登记（2026-12-06）

状态：只读证据；**不改变** `p2-rc-frozen-boundary-admission.json` 的 `PENDING_FOUNDER_ADMISSION`；不以"已合入 main"作为自动准入依据。本表供 Founder 在 RELEASE 阶段做 G1（0.4.0-rc 冻结组准入）决定时逐条核对。

## 方法

- 仓库状态：`origin/main a5c49780f`（PR #154 合入后）；基线 freeze tag `0d5e221aa`。
- 每组从 `release-foundation.mjs` 已登记的**最新**后继快照起（`FROZEN_BOUNDARY_SUCCESSORS` / `SOFTWARE_CLOSURE_FOUNDATION_SUCCESSORS` 中日期最新者），列出 `git log <后继>..origin/main -- <组路径>` 的全部 commit。
- "落 main 方式"：该 commit 位于 main first-parent 线上记为"direct on main"/merge；否则记为把它带入 main 的首个 first-parent merge（PR 号取自 merge 标题）。
- "仓库内引用该 SHA 的记录"：在 `docs/change-gates/**`（exception / FROZEN-SUCCESSOR / 其他治理 JSON 与 md）、`docs/freezes/*.md`、`docs/desktop/*.json` 内搜索完整 SHA 或 9 位前缀；JSON 记录附其 `status`。**无** = 仓库内没有任何治理记录引用该 commit（授权可能存在于 PR 审查或 Obsidian，但不在 `release-foundation.mjs` 的后继登记链路中）。
- "ACTIVE exception"：`docs/change-gates/exceptions/*.json` 中 `status: ACTIVE` 且 `authorizedPaths` 落在本组路径内的任务；它们在准入后仍可能让本组再次漂移。
- 生成脚本只读运行 git 与文件系统；数据与 `09 §6.3` 的差别在于起点取最新登记后继、且记录搜索范围更宽，因此计数不同，结论一致。

## 汇总

| 组 | 登记后继之后 commit | 其中仓库内无记录引用 | 最新 commit = 准入记录快照 | 仍授权本组的 ACTIVE exception 数 |
|---|---|---|---|---|
| main startup gate | 1 | 1 | 一致 `2f981274e` | 2 |
| Prisma | 15 | 6 | 一致 `dd093408b` | 5 |
| Payment | 3 | 0 | 一致 `be93d30f7` | 2 |
| Scanner | 2 | 0 | 一致 `eb093decb` | 3 |
| cashier/customer/mobile business | 18 | 7 | 一致 `59d4ea20b` | 9 |

截至 2026-12-06 origin/main `a5c49780f`，五组自准入记录签发（2026-12-05）后**未再漂移**。

## 判定（供 G1）

1. 五组漂移全部来自已合入 main 的业务/治理任务；没有来源不明的改动。
2. 其中 14 个 commit 的 SHA 未被任何仓库治理记录引用（见各表 **无**）。按 Founder 第三指令已逐条核验（下节）：14/14 均对应 Founder 批准的 exception / frozen-successor 记录或 Founder 合入的治理 PR，差异均在任务范围内；"未引用 SHA"是登记方式差异而非授权缺口。
3. 既有"每任务精确后继"机制（FROZEN_BOUNDARY_SUCCESSORS / SOFTWARE_CLOSURE / usb / unified / lf01a）没有登记 2026-11 之后任何 commit；这是 `release-foundation.mjs policy` 在 main 上持续 FAIL 的直接原因，与 P2 代码无关。
4. 准入后风险：main startup gate 与 cashier 组各有多条 ACTIVE exception 仍授权其路径；任何一条再合入都会使准入记录失效，需重新签发快照。
5. 本会话不置 ADMITTED。

## 14 个未登记 commit 逐条核验与一次性后继准入结论（2026-12-06，Founder 第三指令）

方法：对每条 commit 取 `git diff <first-parent> <commit> -- <本组路径>` 的实际差异（merge commit 以第一父为基）；来源以 PR / 落 main 的治理 merge 为准；"仓库记录"指 `docs/change-gates/exceptions/*.json` 或 `docs/change-gates/*-FROZEN-SUCCESSOR.json` 中 Founder 批准的记录（按 `featureBranch` / `featureMergeCommitSha` / `base` / 精确文件路径对应，而不是按 SHA 字串搜索）；兼容性以本会话可机械验证的事实为限（`prisma validate`、main 上 CI run 47602516642 的 Type check PASS、PR #155 cloud build PASS、字段/函数存在性）。本节不置 ADMITTED。

| # | commit | 组 | 组内实际差异 | 来源 | 仓库内 Founder 批准记录 | 兼容性 | 结论 |
|---|---|---|---|---|---|---|---|
| 1 | `2f981274e` | main startup gate | `main.ts` +1：向 V3 打印运行时传入 `storeCode: context.device.storeCode`（运行时选项 `storeCode?: string`，用于 `PRINT_SETTINGS_STORE_MISMATCH` 校验） | Codex 2026-11-09 "Draft device-bound Desktop V3 print settings"，经 `304c03695` 落 main | `ES-SHIFT-REPORT-DIRECT-PRINT-01-FROZEN-SUCCESSOR.json`（ACTIVE，Founder）`base = 304c03695`；`release-foundation.mjs readDirectShiftSuccessor` 已把该 base 作为 main startup gate 的 `EXACT_STARTUP_GATE` 后继 | 可选字段、单行；Type check PASS | 合法后继 |
| 2 | `dd093408b` | Prisma | +migration `20261205120000_…desktop_device_version`（4 列 nullable `ADD COLUMN`）+ `schema.prisma` 6 行 | PR #148（P2 ①） | `ES-RELEASE-MANAGEMENT-01-P2.json` CLOSED，两文件 SHA-256 登记一致，`featureMergeCommitSha d26422b8f` | null 兼容；`prisma validate` PASS | 合法后继（即 G3 的 migration 对象） |
| 3 | `f59042d92` | Prisma | 仅 `seed.ts`：注释 + 以 `../scripts/test/require-test-database.cjs` 替代 `dotenv/config`（强制一次性测试库） | PR #114（ES-ENGINEERING-SKILL-OPTIMIZATION-01） | 治理 PR，Founder 合入；无 exception（seed 脚本非 Scope Guard 保护路径） | 不改 schema / migration / 运行时 | 合法后继（治理） |
| 4 | `c914b1ea1` | Prisma | `schema.prisma` 3 处声明对齐（`@updatedAt` 去掉冗余 `@default(now())`；两处 `@@index` 显式 `map:` 取 PostgreSQL 63 字符截断名）；4 个 2026-05-31 历史 migration 删除自写 `_prisma_migrations` 账本尾部 | PR #69（ES-CROSS-DEVICE-PENDING-SALE-01） | `ES-CROSS-DEVICE-PENDING-SALE-01.json` CLOSED，5 文件逐一登记 SHA-256 | 无 DDL 变化；`prisma validate` PASS | 合法后继 |
| 5 | `50d47a1e9` | Prisma | +7 migration（`bootstrap_missing_*`×2、`add_native_inventory`、`bind_inventory_order_and_payment_currency`、`authorize_native_inventory_runtime`、`isolate_native_inventory_capability`、`separate_native_inventory_sales`）+ `schema.prisma` 9 个 `NativeInventory*` model/enum | jasonmino 2026-11-15，经 `f415fbf02` "Reconcile Production ancestry"（Production 为第二父、树逐字节相同）落 main | `ES-NATIVE-INVENTORY-V1.json` CLOSED（登记前 5 个 migration SHA-256）、`ES-NATIVE-INVENTORY-DIAMOND-PHASE1-B.json` CLOSED、`ES-NATIVE-INVENTORY-V1-SALES-ROLLOUT-01.json` CLOSED | Production 实际血统；`add_native_inventory` 与 #6 逐字节相同；main 中每个 migration 目录仅一份 | 合法后继（Production 血统 reconcile） |
| 6 | `d4ee52df7` | Prisma | +`add_native_inventory` migration + 同一组 9 个 model（与 #5 同内容、另一血统） | jasonmino 2026-11-12，经 `2d0f0ecb3` "Merge exact M1 governance registration" 落 main | 同 #5 `ES-NATIVE-INVENTORY-V1.json` | 同 #5 | 合法后继 |
| 7 | `720a7f0a8` | Prisma | merge commit：+`20261101090000_add_retail_multi_unit` migration + `schema.prisma` 11 行 | ES-RETAIL-MULTI-UNIT-01 发布 merge，经 `754866c95` CF1 corrective 落 main | `ES-RETAIL-MULTI-UNIT-01.json` ACTIVE（登记该 migration 与 schema） | 2026-11-01 起已在 Production 运行 | 合法后继 |
| 8 | `59d4ea20b` | cashier | `app/cashier/page.tsx` +7/−4：目录名称本地化显示 | PR #125 | `ES-PRODUCT-DATA-SYNC-01-LF-01-A-NAME-HOTFIX.json` CLOSED，`featureMergeCommitSha f611e3718` | cloud build PASS | 合法后继 |
| 9 | `a11777ba2` | cashier | `app/cashier/page.tsx` +63/−154：目录同步逻辑抽到 `lib/cashier-catalog.ts` | PR #118 | `ES-PRODUCT-DATA-SYNC-01.json` CLOSED，`featureMergeCommitSha a06473f67` | cloud build PASS | 合法后继 |
| 10 | `dc68a052b` | cashier | `app/cashier/page.tsx` +25/−13：恢复班次入口、隔离平板提醒 | merge `97eb9f9f7` "admit approved cashier regression candidate dc68a052"（merge 消息直接点名该 SHA） | `ES-CASHIER-REGRESSION-01.json` CLOSED，`featureMergeCommitSha 97eb9f9f7` | cloud build PASS | 合法后继 |
| 11 | `863c1f176` | cashier | `app/cashier/page.tsx` +39/−1、`app/home/computer-client/page.tsx` +26 | merge `32782430d` "admit exact tablet FIELD UX product" | `ES-TABLET-ORDER-01-FIELD-UX.json` CLOSED，`featureMergeCommitSha 32782430d` | cloud build PASS | 合法后继 |
| 12 | `4452b0218` | cashier | +`app/cashier/components/DiamondRecoveryAction.tsx` 111 行、`page.tsx` +5 | merge `47e257f2e` "non-deploying admission"，`exactCandidateCommit 28862dfdd` | `ES-DIAMOND-WHOLE-ORDER-RECOVERY-01.json` ACTIVE（恰好登记这两条路径） | 门控能力、非部署准入；cloud build PASS | 合法后继 |
| 13 | `dd02c7d49` | cashier | `app/cashier/page.tsx` +7/−2：班次报表经授权 Desktop 队列打印 | Codex 2026-11-10，经 `f415fbf02` Production 血统 reconcile 落 main | `ES-SHIFT-REPORT-FOLLOW-FRONT-PRINT-01.json` ACTIVE（登记 `app/cashier/page.tsx` 与 `ShiftReportPrint.tsx` SHA-256） | cloud build PASS | 合法后继 |
| 14 | `c28b13de3` | cashier | `app/cashier/page.tsx` +7/−6：在既有 Desktop 窗口打印班次报表 | Codex 2026-11-09，经 `304c03695` 落 main | `ES-SHIFT-REPORT-DIRECT-PRINT-01-FROZEN-SUCCESSOR.json` `base = 304c03695`（ACTIVE，Founder） | cloud build PASS | 合法后继 |

**一次性后继准入结论（供 Founder 对 G1 决定，本会话不置 ADMITTED）**

1. 14/14 条 commit 均可追溯到 Founder 批准的治理记录（exception CLOSED/ACTIVE 或 Founder 批准的 frozen-successor 记录）或 Founder 合入的治理 PR；没有来源不明、作者不明或绕过 PR/治理 merge 直接写 main 的改动。"仓库记录未引用其 SHA"是**登记方式差异**（记录按分支 / merge commit / 文件 SHA-256 登记，而非按每条 commit SHA），不是授权缺口。
2. 每条 commit 在冻结组路径内的实际差异都在其所属任务的批准范围内（#1 单行可选字段；#2 P2 自身；#3 仅种子脚本；#4 声明对齐无 DDL；#5–#7 均为已登记 migration/schema；#8–#14 均为 `app/cashier/page.tsx` 及其登记的伴随文件）。
3. 兼容性：`prisma validate` PASS；main 上 Desktop Type check PASS；PR #155 cloud build PASS；`main.ts` 新增字段在 `v3PrintingRuntime` 为既有可选项。本会话未发现与 P2 ①–⑩ 或 EP-MB3-07A 冻结语义冲突的改动。未做的事：未在 Windows 真机运行这些 commit 构成的 rc 包，未执行任何 migration。
4. 因此 `p2-rc-frozen-boundary-admission.json` 当前五个快照（`2f981274e` / `dd093408b` / `be93d30f7` / `eb093decb` / `59d4ea20b`）可作为**一次性**合法后继整体准入；是否置 ADMITTED 由 Founder 在 RELEASE 阶段决定。准入后任一组再合入即失效，须重签快照。
5. 登记缺口（不在本次 Scope 内处理，仅记录）：多条已合入 feature 的 exception 仍为 ACTIVE（`ES-DIAMOND-WHOLE-ORDER-RECOVERY-01`、`ES-RETAIL-MULTI-UNIT-01`、`ES-SHIFT-REPORT-FOLLOW-FRONT-PRINT-01`、`TASK-DIAMOND-SHIFT-01`、`ES-LOCAL-FIRST-TRANSACTION-01-M1-F`、`ES-RESOURCE-EFFICIENCY-01` 等），按 AGENTS.md §8 应在 feature 合并后改为 CLOSED；这些 ACTIVE 记录是准入后再漂移的通道。

## 分组明细

#### main startup gate

路径：`desktop/src/main/main.ts`；最新登记后继：`227146b9e`（2026-10-12）；登记后继之后 commit 数：1；最新 commit：`2f981274e`；准入记录快照：`2f981274e` → 一致；仍授权本组路径的 ACTIVE exception：ES-LOCAL-FIRST-TRANSACTION-01-M1-F, ES-RESOURCE-EFFICIENCY-01

| # | commit | 日期 | 作者 | 标题 | 落 main 方式 | 本组改动文件 | 仓库内引用该 SHA 的记录 |
|---|---|---|---|---|---|---|---|
| 1 | `2f981274e` | 2026-11-09 | Codex | Draft device-bound Desktop V3 print settings | merge Rehearse exact registered resumption wit | 1：main.ts | **无** |

#### Prisma

路径：`prisma`；最新登记后继：`52bdd9836`（2026-11-01）；登记后继之后 commit 数：15；最新 commit：`dd093408b`；准入记录快照：`dd093408b` → 一致；仍授权本组路径的 ACTIVE exception：ES-NATIVE-INVENTORY-AUTO-DEDUCTION-CONTROL-01, ES-NATIVE-INVENTORY-DIAMOND-AB, ES-NATIVE-INVENTORY-V1-SUPABASE-STAGING-01, ES-PRODUCT-SALES-REPORT-01, ES-RETAIL-MULTI-UNIT-01

| # | commit | 日期 | 作者 | 标题 | 落 main 方式 | 本组改动文件 | 仓库内引用该 SHA 的记录 |
|---|---|---|---|---|---|---|---|
| 1 | `dd093408b` | 2026-12-05 | jasonmino | feat(schema): ES-RELEASE-MANAGEMENT-01 P2 DesktopDevice version report | PR #148 | 2：migration.sql, schema.prisma | **无** |
| 2 | `f59042d92` | 2026-12-04 | Codex | chore(governance): integrate reviewed E-Shop engineering controls | PR #114 | 1：seed.ts | **无** |
| 3 | `fc7ee844b` | 2026-12-03 | jasonmino | feat(dining): enhance order editing and kitchen printing | merge merge: accept ES-FNB-ORDER-PRINT-ENHANCE | 2：migration.sql, schema.prisma | ES-FNB-ORDER-PRINT-ENHANCEMENT-01.json[CLOSED] |
| 4 | `ed4b92306` | 2026-11-30 | jasonmino | feat(tablet): prepare L3 targeted correction candidate | merge merge: accept ES-TABLET-ORDER-01 product | 2：migration.sql, schema.prisma | ES-H5-RESPONSIVE-01-authorization.md |
| 5 | `c914b1ea1` | 2026-11-29 | jasonmino | fix(db): align schema declarations and remove migration self-ledger ta | PR #69 | 5：migration.sql, migration.sql, migration.sql… | **无** |
| 6 | `fc4f5e9f0` | 2026-11-26 | jasonmino | merge(pos): admit exact current Production baseline | PR #54 | 1：migration.sql | ES-POS-CHECKOUT-LATENCY-01 CORE Admission Disposition.md |
| 7 | `1f4e3acb8` | 2026-11-25 | jasonmino | feat(inventory): add owner sales deduction control and safe POS revers | PR #54 | 1：migration.sql | ES-POS-CHECKOUT-LATENCY-01 Minimal Conflict Resolution Gate.json[DRAFT_NOT_APPROVED_NOT_ACTIVE], ES-PRINT-DEVICE-TAKEOVER.json[CLOSED], ES-POS-CHECKOUT-LATENCY-01 CORE Admission Disposition.md |
| 8 | `b0aa38a1d` | 2026-11-16 | jasonmino | Release Diamond native inventory performance and phase 2 | merge Reconcile Production ancestry for Diamon | 1：migration.sql | ES-NATIVE-INVENTORY-DIAMOND-AB.json[APPROVED], ES-NATIVE-INVENTORY-AUTO-DEDUCTION-CONTROL-01.json[ACTIVE], ES-DIAMOND-WHOLE-ORDER-RECOVERY-01.json[ACTIVE], ES-POS-CHECKOUT-LATENCY-01.json[CLOSED], ES-DIAMOND-NORMAL-CASH-QUERY-FIX-01.json[ACTIVE], ES-POS-CHECKOUT-LATENCY-01 CORE Admission Disposition.md |
| 9 | `86edad14b` | 2026-11-15 | jasonmino | Converge reviewed Diamond Supabase migration bytes | direct on main | 1：migration.sql | ES-NATIVE-INVENTORY-DIAMOND-PHASE1-B-ADMISSION.json[APPROVED], ES-NATIVE-INVENTORY-DIAMOND-PHASE1-B.json[CLOSED] |
| 10 | `50d47a1e9` | 2026-11-15 | jasonmino | Prepare Diamond manual inventory rollout without checkout changes | merge Reconcile Production ancestry for Diamon | 8：migration.sql, migration.sql, migration.sql… | **无** |
| 11 | `3243b3cad` | 2026-11-15 | jasonmino | Integrate the sealed native inventory sales rollout candidate | direct on main | 2：migration.sql, schema.prisma | ES-NATIVE-INVENTORY-V1-SALES-ROLLOUT-01.json[CLOSED] |
| 12 | `cf2e1888e` | 2026-11-12 | jasonmino | Complete sealed M1 inventory runtime role successor | direct on main | 1：migration.sql | ES-NATIVE-INVENTORY-V1-M1-MAIN-SUCCESSOR.json[CONDITIONAL], ES-NATIVE-INVENTORY-V1.json[CLOSED] |
| 13 | `0d58dbd28` | 2026-11-12 | jasonmino | Complete sealed non-production native inventory M1 candidate | direct on main | 4：migration.sql, migration.sql, migration.sql… | ES-NATIVE-INVENTORY-V1-M1-RUNTIME-SIGNATURE.json |
| 14 | `d4ee52df7` | 2026-11-12 | jasonmino | Connect approved inventory UI to native receiving and sales | direct on main | 2：migration.sql, schema.prisma | **无** |
| 15 | `720a7f0a8` | 2026-11-01 | jasonmino | merge: release ES-RETAIL-MULTI-UNIT-01 multi-unit sales | merge chore(governance): reconcile release lin | 2：migration.sql, schema.prisma | **无** |

#### Payment

路径：`app/api/payments`, `app/api/sales`, `app/api/orders`；最新登记后继：`52bdd9836`（2026-11-01）；登记后继之后 commit 数：3；最新 commit：`be93d30f7`；准入记录快照：`be93d30f7` → 一致；仍授权本组路径的 ACTIVE exception：ES-NATIVE-INVENTORY-DIAMOND-AB, ES-RETAIL-MULTI-UNIT-01

| # | commit | 日期 | 作者 | 标题 | 落 main 方式 | 本组改动文件 | 仓库内引用该 SHA 的记录 |
|---|---|---|---|---|---|---|---|
| 1 | `be93d30f7` | 2026-11-29 | jasonmino | fix(sales): close cross-device deferred checkout compatibility | PR #69 | 1：route.ts | ES-CROSS-DEVICE-PENDING-SALE-01-MAIN-SUCCESSOR.json[SOURCE_ACCEPTED_RELEASE_APPROVED_FIELD_PENDING], ES-CROSS-DEVICE-PENDING-SALE-01-MAIN-REVIEW.md |
| 2 | `eb093decb` | 2026-11-29 | jasonmino | feat(sales): settle original cloud DEFER orders across devices | PR #69 | 5：route.ts, route.ts, route.ts… | ES-CROSS-DEVICE-PENDING-SALE-01.json[CLOSED] |
| 3 | `0d58dbd28` | 2026-11-12 | jasonmino | Complete sealed non-production native inventory M1 candidate | direct on main | 5：route.ts, route.ts, route.ts… | ES-NATIVE-INVENTORY-V1-M1-RUNTIME-SIGNATURE.json |

#### Scanner

路径：`app/sale`, `app/components/Scanner`, `desktop/src/main/hardware`；最新登记后继：`5211e38dd`（2026-11-04）；登记后继之后 commit 数：2；最新 commit：`eb093decb`；准入记录快照：`eb093decb` → 一致；仍授权本组路径的 ACTIVE exception：ES-NATIVE-INVENTORY-DIAMOND-AB, ES-PRODUCT-COUNT-LIMIT-01, ES-RETAIL-MULTI-UNIT-01

| # | commit | 日期 | 作者 | 标题 | 落 main 方式 | 本组改动文件 | 仓库内引用该 SHA 的记录 |
|---|---|---|---|---|---|---|---|
| 1 | `eb093decb` | 2026-11-29 | jasonmino | feat(sales): settle original cloud DEFER orders across devices | PR #69 | 1：page.tsx | ES-CROSS-DEVICE-PENDING-SALE-01.json[CLOSED] |
| 2 | `0d58dbd28` | 2026-11-12 | jasonmino | Complete sealed non-production native inventory M1 candidate | direct on main | 1：page.tsx | ES-NATIVE-INVENTORY-V1-M1-RUNTIME-SIGNATURE.json |

#### cashier/customer/mobile business

路径：`app/cashier`, `app/menu`, `app/m`, `app/home`, `app/invite`, `app/table-qrcodes`, `app/records`；最新登记后继：`5211e38dd`（2026-11-04）；登记后继之后 commit 数：18；最新 commit：`59d4ea20b`；准入记录快照：`59d4ea20b` → 一致；仍授权本组路径的 ACTIVE exception：ES-DIAMOND-WHOLE-ORDER-RECOVERY-01, ES-LOCAL-FIRST-TRANSACTION-01-M1-F, ES-NATIVE-INVENTORY-DIAMOND-AB, ES-PRODUCT-COUNT-LIMIT-01, ES-RESOURCE-EFFICIENCY-01, ES-RETAIL-MULTI-UNIT-01, ES-SHIFT-REPORT-FOLLOW-FRONT-PRINT-01, ES-SHIFT-REPORT-FOLLOW-FRONT-PRINT-01-RELEASE-SCOPE-01, TASK-DIAMOND-SHIFT-01

| # | commit | 日期 | 作者 | 标题 | 落 main 方式 | 本组改动文件 | 仓库内引用该 SHA 的记录 |
|---|---|---|---|---|---|---|---|
| 1 | `59d4ea20b` | 2026-12-04 | jasonmino | fix(pos): use localized catalog names for cashier and dining display | PR #125 | 1：page.tsx | **无** |
| 2 | `a11777ba2` | 2026-12-04 | jasonmino | fix(cashier): synchronize product catalog across desktop sessions | PR #118 | 1：page.tsx | **无** |
| 3 | `dc68a052b` | 2026-12-02 | jasonmino | fix(cashier): restore shift access and isolate tablet reminders | merge merge: admit approved cashier regression | 1：page.tsx | **无** |
| 4 | `863c1f176` | 2026-12-01 | E-Shop Candidate Preparation | fix: restore tablet FIELD UX for hospitality staff | merge merge: admit exact tablet FIELD UX produ | 2：page.tsx, page.tsx | **无** |
| 5 | `faf75a042` | 2026-12-01 | jasonmino | fix(h5): refine responsive menu viewing and fullscreen | PR #91 | 1：page.tsx | known-failures.json[INACTIVE_EXACT_SOURCE_AND_PROJECTION_DISPOSITION_DRAFT_REQUIRES_FOUNDER_SIGNATURE], ES-H5-RESPONSIVE-01.json[CLOSED], ES-H5-RESPONSIVE-01 CORE Admission Disposition.md, ES-H5-RESPONSIVE-01-authorization.md, ES-H5-RESPONSIVE-01 Final Freeze Record.md |
| 6 | `c276d50bc` | 2026-12-01 | jasonmino | feat(customer): adapt H5 layouts across screen sizes | PR #84 | 3：PrivateLandingShell.tsx, page.tsx, page.tsx | ES-H5-RESPONSIVE-01.json[CLOSED], ES-H5-RESPONSIVE-01 CORE Admission Disposition.md, ES-H5-RESPONSIVE-01-authorization.md, ES-H5-RESPONSIVE-01 Final Freeze Record.md |
| 7 | `eb093decb` | 2026-11-29 | jasonmino | feat(sales): settle original cloud DEFER orders across devices | PR #69 | 1：page.tsx | ES-CROSS-DEVICE-PENDING-SALE-01.json[CLOSED] |
| 8 | `47e257f2e` | 2026-11-21 | jasonmino | Merge reviewed Diamond whole-order recovery source for non-deploying a | merge Merge reviewed Diamond whole-order recovery source for non-deploying admission | 2：DiamondRecoveryAction.tsx, page.tsx | ES-DIAMOND-WHOLE-ORDER-RECOVERY-01.json[ACTIVE] |
| 9 | `28862dfdd` | 2026-11-21 | jasonmino | fix(cashier): bind Diamond reheld cart to original recovery case | merge Merge reviewed Diamond whole-order recov | 1：DiamondRecoveryAction.tsx | ES-DIAMOND-WHOLE-ORDER-RECOVERY-01.json[ACTIVE] |
| 10 | `4452b0218` | 2026-11-21 | jasonmino | feat(cashier): add gated Diamond whole-order recovery candidate | merge Merge reviewed Diamond whole-order recov | 2：DiamondRecoveryAction.tsx, page.tsx | **无** |
| 11 | `b0aa38a1d` | 2026-11-16 | jasonmino | Release Diamond native inventory performance and phase 2 | merge Reconcile Production ancestry for Diamon | 1：page.tsx | ES-NATIVE-INVENTORY-DIAMOND-AB.json[APPROVED], ES-NATIVE-INVENTORY-AUTO-DEDUCTION-CONTROL-01.json[ACTIVE], ES-DIAMOND-WHOLE-ORDER-RECOVERY-01.json[ACTIVE], ES-POS-CHECKOUT-LATENCY-01.json[CLOSED], ES-DIAMOND-NORMAL-CASH-QUERY-FIX-01.json[ACTIVE], ES-POS-CHECKOUT-LATENCY-01 CORE Admission Disposition.md |
| 12 | `fd4b626ba` | 2026-11-15 | jasonmino | Improve Diamond inventory navigation and unregistered product lookup | merge Reconcile Production ancestry for Diamon | 1：layout.tsx | ES-NATIVE-INVENTORY-DIAMOND-AB.json[APPROVED], ES-NATIVE-INVENTORY-DIAMOND-FIELD-FIX-01.json[APPROVED], ES-NATIVE-INVENTORY-DIAMOND-AB.json[ACTIVE] |
| 13 | `cf2e1888e` | 2026-11-12 | jasonmino | Complete sealed M1 inventory runtime role successor | direct on main | 1：page.tsx | ES-NATIVE-INVENTORY-V1-M1-MAIN-SUCCESSOR.json[CONDITIONAL], ES-NATIVE-INVENTORY-V1.json[CLOSED] |
| 14 | `0d58dbd28` | 2026-11-12 | jasonmino | Complete sealed non-production native inventory M1 candidate | direct on main | 3：page.tsx, page.tsx, page.tsx | ES-NATIVE-INVENTORY-V1-M1-RUNTIME-SIGNATURE.json |
| 15 | `dd02c7d49` | 2026-11-10 | Codex | Print Diamond shift reports through the authorized Desktop queue | merge Reconcile Production ancestry for Diamon | 1：page.tsx | **无** |
| 16 | `1a84f3539` | 2026-11-10 | Codex | Print Diamond shift reports through the authorized Desktop queue | direct on main | 1：page.tsx | ES-SHIFT-REPORT-DIRECT-PRINT-01.json[CLOSED] |
| 17 | `40a054aeb` | 2026-11-09 | Codex | fix(cashier): print shift report in the existing Desktop window | merge Reconcile Production ancestry for Diamon | 1：page.tsx | ES-SHIFT-REPORT-FOLLOW-FRONT-PRINT-01-RELEASE-SCOPE-01.json[ACTIVE] |
| 18 | `c28b13de3` | 2026-11-09 | Codex | fix(cashier): print shift report in the existing Desktop window | direct on main | 1：page.tsx | **无** |
