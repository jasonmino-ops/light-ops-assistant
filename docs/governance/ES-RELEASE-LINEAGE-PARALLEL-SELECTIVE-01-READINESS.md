# ES-RELEASE-LINEAGE-PARALLEL-SELECTIVE-01 Readiness Review V1.0

## Governance

ES-GOV-001 / ES-ENG-001 → AGENTS.md §5 §11 → Founder-Gated Workflow V1 → ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01（V1）。本 Readiness 不授权合并、发布或 Production 变更。

## Goal

修正 CONTENT_SUBSET 对合法并行 selective 发布的误拦截，并使发布前 validator 与闭环 lineage gate 使用同一判定，使 P1 可闭环、后续开发线可开线，同时保留全部既有拦截能力。

## Current State

- Production `2a7ae427c`（P1）READY；`check-release-lineage.sh 2a7ae427c` 从干净 `origin/main` → BLOCKED / SOURCE_ORDER_MISMATCH。
- 两个并行源 `939c492e5`、`f181ab1e9` 互不为祖先、路径无交集；发布前 validator 对 P1 PASS。
- 方案原型已在 scratchpad 验证：既有套件 24/24、新增 5/5、真实拓扑 PASS（见 CANDIDATE §3）。

## Prerequisites

- Founder 对 CANDIDATE §2 规则的批准（治理规则正式修改 Gate）。
- fresh-context 独立审查对 CANDIDATE 与提议 diff 的结论。

## Scope

- `scripts/lib/release-provenance.mjs`：`assertSourceOrder()`（ordered / reversed / independent-disjoint）替换链式顺序循环；`validateSelectiveRelease()` 末尾增加 `validateContentSubset(releaseSha, trustedMain)` 模拟，失败码 `LINEAGE_AFTER_RELEASE_<code>`。
- `scripts/test/selective-release-governance.test.mjs`：增加 5 类用例。
- `docs/governance/ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01.md`：§2 CONTENT_SUBSET 增加源顺序三态规则；§5 增加"发布后 lineage 模拟"一条。

## Non-Scope

- 不改 shell 脚本、GitHub App 控制件、ruleset、record 结构、FNB 例外、normal release。
- 不改生产业务代码、`release`、Production；不做 reconciliation；不改 Scope Guard 配置；不新增 Founder 审批点。

## Risk Assessment

- 放宽面：仅"互不为祖先且路径无交集"的源对。同路径依赖缺失仍由指纹旧 blob 拦截；后代先于祖先仍拒绝。
- 收紧面：validator 新增发布后 lineage 模拟，只会把"本来会在闭环失败"的候选提前拒绝，不会放行此前被拒的候选。
- 回归：既有 24 个用例在原型上全部通过。
- 残余：跨路径语义依赖不被证明（与 V1 相同）。

## Production Impact

无。纯校验逻辑与治理文本；不触发部署。

## Runtime / Contract / Provider Impact

无。

## Required Review

fresh-context 独立审查（reviewer_mode，只读）：核对拓扑事实、规则表、拦截矩阵、原型 diff 与测试结果。结论记录于本文件"Decision"下方。

## Required Founder Approval

需要。L3 governance：批准 CANDIDATE §2 规则并授权按 §4 文件清单实施（一个 PR，Scope Guard + cloud CI）。

## Decision

PENDING FOUNDER APPROVAL。本 Readiness 由 P1 发布线作者起草。

## Exact paths

- `scripts/lib/release-provenance.mjs`（MODIFY）
- `scripts/test/selective-release-governance.test.mjs`（MODIFY）
- `docs/governance/ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01.md`（MODIFY，§2 / §5 各一条）
