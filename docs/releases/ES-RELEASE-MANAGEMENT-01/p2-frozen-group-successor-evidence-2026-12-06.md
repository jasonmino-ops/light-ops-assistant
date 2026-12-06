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
2. 其中 14 个 commit 在仓库治理记录中没有任何引用（见各表 **无**），最显著的是 main startup gate 唯一漂移 `2f981274e`（V3 打印设置草稿，直接随 merge 落 main）与 cashier 组最新两条 `59d4ea20b`（PR #125）、`a11777ba2`（PR #118）。这些 commit 的合法性只能由 Founder 以 PR 审查 / Obsidian 记录确认，仓库自身无法机械证明。
3. 既有"每任务精确后继"机制（FROZEN_BOUNDARY_SUCCESSORS / SOFTWARE_CLOSURE / usb / unified / lf01a）没有登记 2026-11 之后任何 commit；这是 `release-foundation.mjs policy` 在 main 上持续 FAIL 的直接原因，与 P2 代码无关。
4. 准入后风险：main startup gate 与 cashier 组各有多条 ACTIVE exception 仍授权其路径；任何一条再合入都会使准入记录失效，需重新签发快照。
5. 本会话不置 ADMITTED。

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
