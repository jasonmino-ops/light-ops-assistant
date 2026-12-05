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

- `scripts/lib/release-provenance.mjs`：`assertSourceOrder()`（ordered / reversed / independent-disjoint）替换链式顺序循环；`validateSelectiveRelease()` 末尾增加闭环 gate 镜像（STRICT 短路，否则 `validateContentSubset(releaseSha, trustedMain)`；FNB schema 例外不模拟），失败码 `LINEAGE_AFTER_RELEASE_<code>`。
- `scripts/test/selective-release-governance.test.mjs`：增加 6 类用例（该套件不在 CI lane 中，实施 PR 须本地运行并登记输出）。
- `docs/governance/ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01.md`：§2 CONTENT_SUBSET 增加源顺序三态规则；§5 增加"发布后 lineage 模拟"一条。

## Non-Scope

- 不改 shell 脚本、GitHub App 控制件、ruleset、record 结构、FNB 例外、normal release。
- 不改生产业务代码、`release`、Production；不做 reconciliation；不改 Scope Guard 配置；不新增 Founder 审批点。

## Risk Assessment

- 放宽面：仅"互不为祖先且路径无交集"的源对。同路径依赖缺失仍由指纹旧 blob 拦截；后代先于祖先仍拒绝。
- 收紧面：validator 新增闭环 gate 镜像。对尚未进入 main 的候选，它把 validator 可见的闭环失败原因提前拒绝；对已进入 main 的 record（审计复验）走 STRICT 短路，与 V1 结论相同；FNB schema 例外 record 不模拟。它不会放行此前被拒的候选。
- 回归：既有 24 个用例在原型 r2 上全部通过；已 CLOSED 的 FNB record 复验 PASS（r1 曾回归，已修正）。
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

## Independent Review Record

- 第一轮（2026-12-05，fresh-context，只读）：**READINESS REVIEW FAIL（针对设计文本）**。无 BLOCKER。§2.1 三态规则通过可进 Founder Gate。SHOULD-FIX-1：§2.2 模拟与真实闭环 gate 不等价（未做 STRICT 短路、未处理 FNB policy），导致已 CLOSED 的 FNB record 复验回归、FNB 例外被静默废止；SHOULD-FIX-2：同路径用例因 cherry-pick 冲突未调用模块，`INDEPENDENT_SOURCE_PATH_OVERLAP` 零覆盖。NIT：test 文件 CODEOWNERS 应为 @jasonmino-ops；trusted main 读回时点；错误码遮蔽措辞；该测试套件不在 CI lane。
- 作者处置（r2）：§2.2 改为 STRICT 短路 + CONTENT_SUBSET 模拟、FNB policy record 不模拟；重构同路径用例并新增已 reconcile record 复验用例（6/6）；FNB record 复验 PASS；CODEOWNERS、时点、措辞、CI 事实均已修正。
- 增量复审（2026-12-05，同一 fresh-context 审查方，只读）：**READINESS REVIEW PASS WITH NITS（设计，非实施）**。SHOULD-FIX-1/2 与全部 NIT 经独立复现确认已处置：diff 应用后与原型字节一致；既有套件 24/24；新增用例 6/6；FNB 已 CLOSED record 复验 PASS；真实拓扑 PASS；STRICT 短路不掩盖逐条校验（候选已入 main 但内容与源不一致仍 `FINGERPRINT_MISMATCH`）。残余 NIT（实施时处理）：代码注释中"would also surface as FINGERPRINT_MISMATCH"措辞改为"多数情形先抛 FINGERPRINT_MISMATCH，本码覆盖巧合情形"；Non-Scope 与 Scope 对 FNB 例外的表述略重复。结论：可进入 Founder Gate；实施 PR 须本地运行 `scripts/test/selective-release-governance.test.mjs` 并登记输出（CI 不执行该套件）。

## Exact paths

- `scripts/lib/release-provenance.mjs`（MODIFY）
- `scripts/test/selective-release-governance.test.mjs`（MODIFY）
- `docs/governance/ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01.md`（MODIFY，§2 / §5 各一条）
