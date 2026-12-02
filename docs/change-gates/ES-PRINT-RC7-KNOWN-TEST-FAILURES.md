# ES-PRINT rc.7 Known Test Failure Baseline

> **本清单必须在每一次合并前校准。**
> 未出现在本清单中的失败一律视为新回归，阻塞合并。

## 规范状态与校准方法

- 本文件是 `TASK-PRINT-RC7-PREFLIGHT-01` Phase 0 的仓库 tracked 规范副本。`.task-state/KNOWN-TEST-FAILURES.md` 仅是原执行 worktree 的会话副本，不再承担持久化职责。
- 本基线记录 `a33b44c1c51223009326c4869526f7de6bd4a89d` 的一次完整首轮结果；它不把历史结果自动继承为未来 SHA 的测试结论。
- 每次合并前必须在当时的候选 SHA 上重新发现并执行适用全量测试，把每个失败精确到测试文件和用例，与本表逐条比对。
- 新失败、失败形态变化、证据失效或超过复核期限均阻塞合并。清单变更必须同时记录新的原始输出位置/哈希、事实归因、处置和复核期限，并接受适用的 Scope Guard 与独立审查。
- 原始 root full-suite 日志已有仓库受控的不可变副本；`/private/tmp` 仅保留为原执行位置，不再是长期唯一证据。后续复核以 `npm run test:full` 在 `test-results/test-evidence/root-full/<timestamp>-<HEAD>/` 产生的新日志和结构化 summary 为准；该目录已被 Git 忽略，需按候选交付要求另行保留，不得把临时日志无限累积进 Git 历史。
- KTF-20260912-01 已在 `ES-PRINT-LOCAL-FIRST-SHARED-CORE-01` Pilot blocker correction 中完成可复核的 deterministic harness 校准，并于 2026-09-23 在完整 root aggregate 中正式关闭。focused 证据位于 `docs/change-gates/evidence/ES-PRINT-LOCAL-FIRST-SHARED-CORE-01/ktf-20260912-01-focused-recalibration.log`，SHA-256 为 `a331933959ce9864edc86979baa3eabf45974af36522f3154a88e888de4815e5`；closure 证据位于同目录的 `ktf-20260912-01-closure.md`。

## 基线信息

- 基线源码：`a33b44c1c51223009326c4869526f7de6bd4a89d`
- 执行日期：2026-09-12（Asia/Phnom_Penh）
- Node.js：`v24.14.0`
- npm：`11.9.0`
- Prisma Client / CLI：`7.6.0`
- PostgreSQL：`18.3`，一次性本地集群 `127.0.0.1:65432/light_ops_test`
- 全量口径：仓库根 `tests/` 下 81 个 `*.test.ts` 与 1 个 `*.test.cjs`，顺序执行，共 82 个测试文件。
- 首轮结果：75 个测试文件 PASS，7 个测试文件 FAIL。
- 原始完整日志稳定位置：`docs/change-gates/evidence/TASK-PRINT-RC7-PREFLIGHT-01/root-full-suite.log`
- 原执行位置：`/private/tmp/TASK-PRINT-RC7-PREFLIGHT-01/root-full-suite.log`
- 原始完整日志 SHA-256：`103b2f581a87e611bc6a021017cbab0c18a46f51869addf89f49365dc8a8f06f`
- 打印数据库 E2E 专项日志位置：`/private/tmp/TASK-PRINT-RC7-PREFLIGHT-01/cashier-network-print-v01.log`
- 打印数据库 E2E 专项日志 SHA-256：`1d9fa5f05f6612e775ad24376f367150e4a08bcbba20f0f40460d2bfe22436c3`

## 失败清单

| 编号 | 测试文件 + 用例名 | 失败形态 | 归因 | 归因证据 | 处置 |
| --- | --- | --- | --- | --- | --- |
| KTF-20260912-01 | `tests/browser-print-readiness.test.ts` — `unstable layout reaches the bounded timeout without printing` | 历史 fake-frame 与 fallback timer 竞态曾产生 expected `blocked`, actual `printed`；后续校准又捕获同一计时竞态导致的其他 case 假失败 | 测试 harness 在两个真实 timer 之间竞争 fake frame；非 product contract failure | Pilot blocker correction 仅将 fake `requestAnimationFrame` 改为由 harness 确定性推进；生产断言、失败条件与 product source 未改。持久化校准 10/10 runs、180/180 cases PASS，证据 SHA-256 `a331933959ce9864edc86979baa3eabf45974af36522f3154a88e888de4815e5`。随后 `d7d88bc7f46c750ba79d4feff2a371b943a67061` 完整 root aggregate 100/100 collected/executed、new failures 0，目标文件 18/18 PASS。 | **CLOSED — 2026-09-23**；已从 active known failures 移除，closure evidence：`docs/change-gates/evidence/ES-PRINT-LOCAL-FIRST-SHARED-CORE-01/ktf-20260912-01-closure.md` |
| KTF-20260912-02 | `tests/dashboard-print-settings-mobile.test.ts` — `main`：打开 `/dashboard` 后「门店配置」按钮应可见 | 当前精确复现：`getByRole('button', { name: /门店配置/ })` 报 `Timeout 20000ms exceeded`；历史首轮另有 page.goto 对 3100 的 ECONNREFUSED，不属于当前 machine fingerprint | 测试环境/权限上下文不完整；Candidate causation = NO | Candidate 3100 与 baseline 3101 的 production-server 条件下均为相同 timeout/locator；`efcd1411d717` root Integration 再次复现，且同 SHA 在本地 `DEV_ROLE=OWNER` dev runtime 的 focused harness PASS。详见 durable evidence `candidate-root-integration-normalized.md` 与 `baseline-comparison-normalized.md`。 | **RETAIN OPEN / exact fingerprint recalibrated**；仅允许独立环境复现与 OWNER 上下文核验，不改 Candidate；下次复核截止 `2026-09-26` |
| KTF-20260912-03 | `tests/desktop-pos-write-fallback-runtime.test.ts` — `testAuthorizedRegressionPaths`：`authorized order status update must remain available` | 运行期异常：Next.js `after` / `next-dynamic-api-wrong-context`，未到达状态断言 | 测试本身直接调用 Next Route，未建立 request scope；Candidate causation = NO | 2026-09-19 Candidate 与 pre-Option-D baseline 在同条件下均于 `app/api/cashier/orders/[id]/route.ts:65` 复现同一错误。Candidate 合法修改 `app/api/cashier/sales/route.ts`，但失败 PATCH 路由与 direct-call harness 未变化；runtime behavior 仍需在 Cashier route semantics 变化时持续检查。 | **保留 OPEN**；后续修复仍属独立 `TEST-DESKTOP-POS-REQUEST-SCOPE-01`；下次复核截止 `2026-09-26` |
| KTF-20260912-04 | `tests/es-tray-desktop-launch-route.test.ts` — runtime 段：`Network FRONT_ONLY reuses the consumed binding session and opens exact cashier opt-in`（进入该段前置） | 环境缺失：`A12_LAUNCH_RUNTIME_BASE_URL is required` | 环境问题 | `tests/es-tray-desktop-launch-route.test.ts:15` 读取 URL，`:219` 明确断言必填；首轮在 12 个静态用例 PASS 后于该断言停止。设置 `A12_LAUNCH_RUNTIME_BASE_URL=http://127.0.0.1:3100`、Chrome 路径并启动本地 Next 服务后，复跑 26 cases PASS。复核日志：`/private/tmp/TASK-PRINT-RC7-PREFLIGHT-01/ui-runtime-rerun.log`，SHA-256 `03ea86096255a3413a218ff8bcd649820b90dc5c792a35c019f7af483f8145b3`。 | 已修（仅补齐测试运行环境），复跑 PASS；仓库文件未修改。 |
| KTF-20260912-05 | `tests/product-sales-browser.test.ts` — `main`：进入 `/product-sales` 并显示「商品销售查询」 | 环境缺失：`page.goto` 报 `net::ERR_CONNECTION_REFUSED`，目标 `http://127.0.0.1:3107/product-sales` | 环境问题 | 默认 URL 位于 `tests/product-sales-browser.test.ts:11`，实际导航位于 `:76`；首轮没有 3107 本地 UI 服务。设置 `PRODUCT_SALES_UI_BASE_URL=http://127.0.0.1:3100` 并启动本地 Next 服务后，复跑 PASS。复核日志及 SHA-256 同 KTF-20260912-04。 | 已修（仅补齐测试运行环境），复跑 PASS；仓库文件未修改。 |
| KTF-20260912-06 | `tests/product-sales-image-browser.test.ts` — `main`：进入 `/product-sales` 后执行 query/history PNG 流程 | 环境缺失：`page.goto` 报 `net::ERR_CONNECTION_REFUSED`，目标 `http://127.0.0.1:3107/product-sales` | 环境问题 | 默认 URL 位于 `tests/product-sales-image-browser.test.ts:13`，实际导航位于 `:76`；首轮没有 3107 本地 UI 服务。设置 `PRODUCT_SALES_UI_BASE_URL=http://127.0.0.1:3100` 并启动本地 Next 服务后，复跑输出完整 PNG/browser 流程 PASS。复核日志及 SHA-256 同 KTF-20260912-04。 | 已修（仅补齐测试运行环境），复跑 PASS；仓库文件未修改。 |
| KTF-20260912-07 | `tests/subscription-expiry-reminder.test.ts` — `testReminderApiIsolation`：OWNER response `displayState` 应为 `REMIND` | 断言失败：期望 `REMIND`，实际 `EXPIRED` | 测试 fixture 日期随日历失效；Candidate causation = NO | 2026-09-19 Candidate 与 pre-Option-D baseline 均复现同一 `EXPIRED` 输出；固定 `NOW = 2026-08-19T12:00:00.000Z` 已随当前日期失效，业务实现行为一致。 | **保留 OPEN**；保持 Candidate-independent classification；后续修复 `TEST-SUBSCRIPTION-REMINDER-CLOCK-01`；下次复核截止 `2026-09-26` |
| KTF-20261202-01 | `tests/v3-reprint-recovery.test.ts` — `merged shift report freeze successor does not match the checkout` | 断言失败：`merged shift report freeze successor does not match the checkout`（`notStrictEqual`） | 测试运行上下文（分支身份）问题；Candidate causation = NO | 2026-12-02 `ES-RESOURCE-EFFICIENCY-01` 校准：在**零改动**、直接从 `origin/main` `67434ac414e7bd6ee275dad692a0ff81e42018c3` 切出的普通分支上同样失败；同一提交以 detached `origin/main` 检出时 PASS。决定性读取器 `scripts/governance/es-cross-device-pending-sale-01-main.cjs`（L82、L151）仅在 detached 或 `main` 且 HEAD 等于 `origin/main` 时返回后继，普通特性分支上返回 null，测试随之回落到旧 checkout 断言（03/04）或 `es-shift-report-follow-front-print-01.cjs` 的 blocked 路径（01/02）。Candidate causation = NO（候选 `a6b393ce6` 合并 `67434ac41` 后形态一致，候选未触及相关文件）。 原始输出：`docs/change-gates/evidence/ES-RESOURCE-EFFICIENCY-01/core-branch-context/v3-reprint-recovery.zero-diff-branch.log`，SHA-256 `7ee3574e919d561d988dc63c3c1cb3b6b5e281e66d97629d499c3f210f6e3eaa`。  2026-12-02 合并前复核：独立只读审查在 `origin/main` `1f29aa5aade83e464f619ff51b75d7f32dcde855` 上复现（零改动分支失败、detached PASS），哈希核对一致；候选 `0c8cd7b3d` CORE 失败形态一致、New Failures 0。原始日志不含 HEAD/分支元数据，来源以本行为准。 | **保留 OPEN**；不改测试与业务代码；后续修复属独立治理/测试任务（分支上下文无关化）；下次复核截止 `2026-12-09` |
| KTF-20261202-02 | `tests/es-tray-device-print-contract.test.ts` — `merged shift report freeze successor does not match the checkout` | 断言失败：`merged shift report freeze successor does not match the checkout` | 测试运行上下文（分支身份）问题；Candidate causation = NO | 2026-12-02 `ES-RESOURCE-EFFICIENCY-01` 校准：在**零改动**、直接从 `origin/main` `67434ac414e7bd6ee275dad692a0ff81e42018c3` 切出的普通分支上同样失败；同一提交以 detached `origin/main` 检出时 PASS。决定性读取器 `scripts/governance/es-cross-device-pending-sale-01-main.cjs`（L82、L151）仅在 detached 或 `main` 且 HEAD 等于 `origin/main` 时返回后继，普通特性分支上返回 null，测试随之回落到旧 checkout 断言（03/04）或 `es-shift-report-follow-front-print-01.cjs` 的 blocked 路径（01/02）。Candidate causation = NO（候选 `a6b393ce6` 合并 `67434ac41` 后形态一致，候选未触及相关文件）。 原始输出：`docs/change-gates/evidence/ES-RESOURCE-EFFICIENCY-01/core-branch-context/es-tray-device-print-contract.zero-diff-branch.log`，SHA-256 `94bb8e02c6ab0c6c64f19ce25147becb0a6e0a34ff8878f8a4f92dd77513175a`。  2026-12-02 合并前复核：独立只读审查在 `origin/main` `1f29aa5aade83e464f619ff51b75d7f32dcde855` 上复现（零改动分支失败、detached PASS），哈希核对一致；候选 `0c8cd7b3d` CORE 失败形态一致、New Failures 0。原始日志不含 HEAD/分支元数据，来源以本行为准。 | **保留 OPEN**；不改测试与业务代码；后续修复属独立治理/测试任务（分支上下文无关化）；下次复核截止 `2026-12-09` |
| KTF-20261202-03 | `tests/cashier-realtime-integration.test.ts` — `app/api/orders/[orderNo]/checkout/route.ts: one notify` | 断言失败：`app/api/orders/[orderNo]/checkout/route.ts: one notify`，`0 !== 1` | 测试运行上下文（分支身份）问题；Candidate causation = NO | 2026-12-02 `ES-RESOURCE-EFFICIENCY-01` 校准：在**零改动**、直接从 `origin/main` `67434ac414e7bd6ee275dad692a0ff81e42018c3` 切出的普通分支上同样失败；同一提交以 detached `origin/main` 检出时 PASS。决定性读取器 `scripts/governance/es-cross-device-pending-sale-01-main.cjs`（L82、L151）仅在 detached 或 `main` 且 HEAD 等于 `origin/main` 时返回后继，普通特性分支上返回 null，测试随之回落到旧 checkout 断言（03/04）或 `es-shift-report-follow-front-print-01.cjs` 的 blocked 路径（01/02）。Candidate causation = NO（候选 `a6b393ce6` 合并 `67434ac41` 后形态一致，候选未触及相关文件）。 原始输出：`docs/change-gates/evidence/ES-RESOURCE-EFFICIENCY-01/core-branch-context/cashier-realtime-integration.zero-diff-branch.log`，SHA-256 `25658d2ff099f428d5d8ddea63d9494ec237680579b98f2ffa17255770d73dc6`。  2026-12-02 合并前复核：独立只读审查在 `origin/main` `1f29aa5aade83e464f619ff51b75d7f32dcde855` 上复现（零改动分支失败、detached PASS），哈希核对一致；候选 `0c8cd7b3d` CORE 失败形态一致、New Failures 0。原始日志不含 HEAD/分支元数据，来源以本行为准。 | **保留 OPEN**；不改测试与业务代码；后续修复属独立治理/测试任务（分支上下文无关化）；下次复核截止 `2026-12-09` |
| KTF-20261202-04 | `tests/dine-in-m1-contract.test.ts` — `boundary: the new tables store no money, the migration only adds, the legacy entries are guarded` | 断言失败：`DINING_CHECKOUT_REQUIRED` 位置断言 falsy（`The expression evaluated to a falsy value`） | 测试运行上下文（分支身份）问题；Candidate causation = NO | 2026-12-02 `ES-RESOURCE-EFFICIENCY-01` 校准：在**零改动**、直接从 `origin/main` `67434ac414e7bd6ee275dad692a0ff81e42018c3` 切出的普通分支上同样失败；同一提交以 detached `origin/main` 检出时 PASS。决定性读取器 `scripts/governance/es-cross-device-pending-sale-01-main.cjs`（L82、L151）仅在 detached 或 `main` 且 HEAD 等于 `origin/main` 时返回后继，普通特性分支上返回 null，测试随之回落到旧 checkout 断言（03/04）或 `es-shift-report-follow-front-print-01.cjs` 的 blocked 路径（01/02）。Candidate causation = NO（候选 `a6b393ce6` 合并 `67434ac41` 后形态一致，候选未触及相关文件）。 原始输出：`docs/change-gates/evidence/ES-RESOURCE-EFFICIENCY-01/core-branch-context/dine-in-m1-contract.zero-diff-branch.log`，SHA-256 `bf439e9f95abe9605dcbec95be8b7070734c58c31650fd0a31f2e1c17556302c`。  2026-12-02 合并前复核：独立只读审查在 `origin/main` `1f29aa5aade83e464f619ff51b75d7f32dcde855` 上复现（零改动分支失败、detached PASS），哈希核对一致；候选 `0c8cd7b3d` CORE 失败形态一致、New Failures 0。原始日志不含 HEAD/分支元数据，来源以本行为准。 | **保留 OPEN**；不改测试与业务代码；后续修复属独立治理/测试任务（分支上下文无关化）；下次复核截止 `2026-12-09` |

## 当前仍为已知失败

- `KTF-20260912-02`：Dashboard browser harness 当前再次复现 OWNER/路由上下文相关 timeout。
- `KTF-20260912-03`：缺失 Next.js request scope 的直接 Route 测试。
- `KTF-20260912-07`：固定日期 fixture 已过期。
- `KTF-20261202-01`：V3 reprint recovery 冻结后继读取依赖分支身份。
- `KTF-20261202-02`：ES Tray device print contract 冻结后继读取依赖分支身份。
- `KTF-20261202-03`：Cashier realtime integration 冻结后继读取在特性分支返回 null 后回落旧 checkout 断言，依赖分支身份。
- `KTF-20261202-04`：Dine-in M1 contract 冻结后继读取在特性分支返回 null 后回落旧 checkout 断言，依赖分支身份。

## 疑似真实回归

NONE。当前 7 条首轮失败中，4 条已通过补齐本地测试运行环境复跑为 PASS；其余 3 条均有可复核的测试 harness / fixture 证据，未发现指向业务实现错误的断言证据。

## 第 0 步打印链路确认

`tests/cashier-network-print-v01.test.ts` 已在新建的一次性 PostgreSQL 集群上真正进入并完成 25 个用例，最终输出 `Network V0.1 database integration PASS (25)`。没有为了测试结果修改任何业务代码、测试断言、schema 或 migration。
