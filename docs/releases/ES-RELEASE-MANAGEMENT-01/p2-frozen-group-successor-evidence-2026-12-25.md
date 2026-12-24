# P2 冻结组后继证据登记：2026-12-25 重发（8 组）

状态：只读证据，配合同一 PR 内 `p2-rc-frozen-boundary-admission.json` 的重发。依据 Founder 2026-12-25 指令（批准重发冻结边界准入记录，作为 0.4.0-rc 线下一次 Desktop 发布的前置条件）。本记录**不授权**发布、部署、数据库迁移或任何生产操作。

## 方法

- 仓库状态：`origin/main 85e321837`（PR #249 合入后）；基线 freeze tag `0d5e221aa` 不变。
- 每组取 `git log -1 -- <组路径>` 的最新 commit 作为新快照；逐组核对：该 commit 是 HEAD 祖先，且 `git diff --name-only <快照> -- <组路径>` 为空（无漂移）。
- "自 2026-12-06 快照起改动的文件"：`git diff --name-only <旧快照> <新快照> -- <组路径>`；三个 Desktop 组此前没有 rc 准入快照，列出的是相对 EP-MB3-07A 基线机制的首次纳入。
- "落 main 方式"：commit 在 main first-parent 线上，或把它带入 main 的首个 first-parent merge。
- 重发后 `release-foundation.mjs policy` 12 组全部 PASS（本地验证，见 PR）。`release-foundation.mjs` 本身未改。

## 汇总

| 组 | 2026-12-06 快照 | 本次快照 | 快照日期 | 自旧快照起改动的文件 | 落 main 方式 |
|---|---|---|---|---|---|
| main startup gate | 2f981274e | `93081d87b` | 2026-12-24 | desktop/src/main/main.ts | ae29cd54a Merge pull request #247 from jasonmino-ops/claude/es-m1-desktop-main-01 |
| Prisma | dd093408b | `482be82d1` | 2026-12-14 | prisma/migrations/20261213090000_es_fnb_settlement_01/migration.sql<br>prisma/migrations/20261214120000_es_dine_in_floorplan_01/migration.sql<br>prisma/schema.prisma | 499b784ad Merge pull request #217 from jasonmino-ops/claude/es-dine-in-floorplan-01 |
| Payment | be93d30f7 | `e5c9210c5` | 2026-12-13 | app/api/orders/[orderNo]/route.ts<br>app/api/sales/lookup/route.ts<br>app/api/sales/route.ts | 9bfce3b84 Merge pull request #203 from jasonmino-ops/codex/es-fnb-settlement-01-final-sour |
| Scanner | eb093decb | `eb093decb` | 2026-11-29 |  | 48e0172bb Merge pull request #69 from jasonmino-ops/codex/es-cross-device-pending-sale-01 |
| cashier/customer/mobile business | 59d4ea20b | `4c740f1ed` | 2026-12-23 | app/cashier/page.tsx<br>app/home/computer-client/deviceStyles.ts<br>app/home/computer-client/page.tsx<br>app/records/page.tsx | 232887fdb Merge pull request #245 from jasonmino-ops/claude/es-local-first-m2-0a-wpb |
| ActivationRuntime | （无，首次纳入） | `81421b8e8` | 2026-12-24 | (no previous rc admission) | ae29cd54a Merge pull request #247 from jasonmino-ops/claude/es-m1-desktop-main-01 |
| CredentialStore | （无，首次纳入） | `81421b8e8` | 2026-12-24 | (no previous rc admission) | ae29cd54a Merge pull request #247 from jasonmino-ops/claude/es-m1-desktop-main-01 |
| WindowManager | （无，首次纳入） | `93081d87b` | 2026-12-24 | (no previous rc admission) | ae29cd54a Merge pull request #247 from jasonmino-ops/claude/es-m1-desktop-main-01 |

## 各组快照的 commit

- **main startup gate**：`93081d87b5c18fb49bfd09c74c5ef4ac0743788a` 2026-12-24 feat(desktop): bring the M1 Desktop line into main with offline cash off
- **Prisma**：`482be82d1efafc1939573ecf681b55998af3217f` 2026-12-14 fix(dine-in): harden the floor layout table against browser roles (ES-DINE-IN-FLOORPLAN-01)
- **Payment**：`e5c9210c5e297817196ac5fd2f4f4a21e1975b40` 2026-12-13 ES-FNB-SETTLEMENT-01 exact Production projection
- **Scanner**：`eb093decba549b53464cfd253b7e7d205ce2084f` 2026-11-29 feat(sales): settle original cloud DEFER orders across devices
- **cashier/customer/mobile business**：`4c740f1ed196d8e8965974dc110d8498bb6003f4` 2026-12-23 fix(customer-display): keep the held-order window as on main and harden the dormant local source
- **ActivationRuntime**：`81421b8e896a5dd937c68bd37ee73923619fc355` 2026-12-24 fix(desktop): close two remaining activation lock-outs found in the delta review
- **CredentialStore**：`81421b8e896a5dd937c68bd37ee73923619fc355` 2026-12-24 fix(desktop): close two remaining activation lock-outs found in the delta review
- **WindowManager**：`93081d87b5c18fb49bfd09c74c5ef4ac0743788a` 2026-12-24 feat(desktop): bring the M1 Desktop line into main with offline cash off

## 判定

1. 七组漂移全部来自已按治理流程合入 main 的任务：Prisma / Payment 来自 ES-FNB-SETTLEMENT-01（PR #203）与 ES-DINE-IN-FLOORPLAN-01（PR #217）；cashier 组最新来自 M2-0A WP-B（PR #245，含 #238/#239 之后的收银页改动）；四个 Desktop 组来自 M1 Desktop 线合入 main（PR #247）。Scanner 自 2026-11-29 起未再改动，快照不变。
2. 没有来源不明的改动；每个快照都是对应组路径上的最新 commit，签发时无漂移。
3. 三个 Desktop 组（ActivationRuntime、CredentialStore、WindowManager）此前只靠 `release-foundation.mjs` 内置的固定后继表，表中没有 2026-12 之后的任何 commit，CredentialStore 甚至没有条目；`10-Desktop交付线收敛准备.md` §3 既定方案就是把它们作为新增条目写入本记录，本次照此执行，未改脚本。
4. 记录只让 policy 对**这些确切字节**放行；任一组再改动，policy 立即重新失败，须再次重发。
5. 本次不升版本号（desktop/package.json 仍为 0.4.0-rc.2），不改 compat-matrix；下一次 Desktop 发布的版本号、候选、证据与授权另行提交。
