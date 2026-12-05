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

FOUNDER / CTO APPROVED（2026-12-05，「批准并实施」+「正式启动 L3 实施」）：批准 PR #142 的 R2 纠正规则及 Readiness 实施范围，严格限定在 Exact paths 的三个文件。本 Readiness 由 P1 发布线作者起草。

## Independent Review Record

- 第一轮（2026-12-05，fresh-context，只读）：**READINESS REVIEW FAIL（针对设计文本）**。无 BLOCKER。§2.1 三态规则通过可进 Founder Gate。SHOULD-FIX-1：§2.2 模拟与真实闭环 gate 不等价（未做 STRICT 短路、未处理 FNB policy），导致已 CLOSED 的 FNB record 复验回归、FNB 例外被静默废止；SHOULD-FIX-2：同路径用例因 cherry-pick 冲突未调用模块，`INDEPENDENT_SOURCE_PATH_OVERLAP` 零覆盖。NIT：test 文件 CODEOWNERS 应为 @jasonmino-ops；trusted main 读回时点；错误码遮蔽措辞；该测试套件不在 CI lane。
- 作者处置（r2）：§2.2 改为 STRICT 短路 + CONTENT_SUBSET 模拟、FNB policy record 不模拟；重构同路径用例并新增已 reconcile record 复验用例（6/6）；FNB record 复验 PASS；CODEOWNERS、时点、措辞、CI 事实均已修正。
- 增量复审（2026-12-05，同一 fresh-context 审查方，只读）：**READINESS REVIEW PASS WITH NITS（设计，非实施）**。SHOULD-FIX-1/2 与全部 NIT 经独立复现确认已处置：diff 应用后与原型字节一致；既有套件 24/24；新增用例 6/6；FNB 已 CLOSED record 复验 PASS；真实拓扑 PASS；STRICT 短路不掩盖逐条校验（候选已入 main 但内容与源不一致仍 `FINGERPRINT_MISMATCH`）。残余 NIT（实施时处理）：代码注释中"would also surface as FINGERPRINT_MISMATCH"措辞改为"多数情形先抛 FINGERPRINT_MISMATCH，本码覆盖巧合情形"；Non-Scope 与 Scope 对 FNB 例外的表述略重复。结论：可进入 Founder Gate；实施 PR 须本地运行 `scripts/test/selective-release-governance.test.mjs` 并登记输出（CI 不执行该套件）。

## Exact paths

- `scripts/lib/release-provenance.mjs`（MODIFY）
- `scripts/test/selective-release-governance.test.mjs`（MODIFY）
- `docs/governance/ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01.md`（MODIFY，§2 / §5 各一条）

## Implementation Record (L3)

- 实施提交：`702d7e36b6137397472ae7c578330dc2ad8ee255`（仅三个批准文件：模块、测试、治理文本）。模块与 r2 原型字节一致后，按复审 NIT 调整 `assertSourceOrder` 注释措辞（"多数情形先抛 FINGERPRINT_MISMATCH，本码覆盖残余巧合情形"；路径无交集只是 Git/内容事实，不等同业务语义独立）。
- 治理测试：`node --test scripts/test/selective-release-governance.test.mjs` 本地运行 **30/30 PASS**（原 24 + 新增 6），输出见 `evidence/ES-RELEASE-LINEAGE-PARALLEL-SELECTIVE-01/governance-suite-run.log`。CI 不运行该套件（cloud-ci / lane manifest 均未包含），故以本地记录为证据。
- 正向 / 负向：独立无交集源双向 PASS；有序链 PASS、后代先于祖先 `SOURCE_ORDER_MISMATCH`；独立源同路径 `INDEPENDENT_SOURCE_PATH_OVERLAP`；两条独立线顺序 selective 发布并闭环 PASS；闭环镜像拒绝 `LINEAGE_AFTER_RELEASE_SOURCE_MAPPING_UNKNOWN`；releaseSha 已入 trusted main 的 record 复验 PASS。
- 历史合法发布记录回归：`docs/releases/*.json` 中 13 条 selective record 以各自 `baseProductionSha` 对 origin/main 复验，现行模块与新模块逐条结论 **全部一致**（12 PASS，1 既有 `INVALID_RECORD` 保持不变；5 条 NORMAL / 无 includedSourceCommits 的 record 不适用）。见 `historical-records-regression.log`。覆盖事实：其中 12 条的 releaseSha 已在 origin/main 中，新模块的闭环镜像对它们走 STRICT 短路；镜像的 CONTENT_SUBSET 分支在真实历史上仅由 ES-V3-NEW-STORE-PRINT-CLOSEOUT（releaseSha `91c84d82b`，两模块均 PASS）与 P1 发布前重放实际执行。
- 发布前 / 发布后一致性：冻结的真实拓扑（trusted main `ea1a576b4`，Production `2a7ae427c`）上，现行模块 `SOURCE_ORDER_MISMATCH`，新模块 `CONTENT_SUBSET: PASS`（映射 eea0d7274→939c492e5、2a7ae427c→f181ab1e9）；同一 P1 record 的发布前 validator 为 PASS。即发布前与发布后判定在新模块下一致。见 `lineage-consistency.log`。
- 干净树 canonical gate：实施 + origin/main 合并后的干净树上，`./scripts/check-release-lineage.sh` 对 Production `e11656ed9` 与 P1 候选 `2a7ae427c` 均 **STRICT PASS**。见 `canonical-gate-clean-tree.log`。
- 环境事实（不属本 PR 范围）：实施期间 ES-RESOURCE-EFFICIENCY-02 已以 PR #143（`52b89c6b6`，release `e11656ed9` 并入 main，tree 与 main 完全一致）完成 ancestry reconciliation；当前 Production `/api/version` webSha=`e11656ed9`，已是 origin/main 祖先，canonical gate 走 STRICT。因此 P1 闭环不再依赖本纠正；本纠正的价值在于后续并行 selective 发布的发布前/闭环判定一致，并保留对未授权内容、缺失来源、内容篡改、依赖顺序错误、非法投影的拦截。
- 不改生产业务代码；不执行 reconciliation；不影响营业。

## Independent Implementation Review Record (L3)

- 实施复审（2026-12-05，fresh-context，只读，审查方未参与实施；审查对象 `177bedb96` 与合并 origin/main 后的 `c85454a29`，三规则文件无差异）：**PASS WITH NITS，无 BLOCKER**。
- 复现：范围 11 文件（3 规则文件 + CANDIDATE/READINESS + 6 证据），`702d7e36b` 仅 3 文件；套件 30/30；冻结拓扑 旧模块 `SOURCE_ORDER_MISMATCH` / 新模块 `CONTENT_SUBSET: PASS`；P1 record 发布前两模块均 PASS；历史 record 抽样两模块一致；干净树 canonical gate 对 `e11656ed9`、`2a7ae427c` STRICT PASS；proposed diff 与实际 diff 仅注释措辞不同。
- 对抗探针（临时仓库）：已入 main 的篡改候选仍 `FINGERPRINT_MISMATCH`（STRICT 短路不遮蔽）；有序链 + 独立源巧合同路径 → `INDEPENDENT_SOURCE_PATH_OVERLAP`（selective 下为 `LINEAGE_AFTER_RELEASE_INDEPENDENT_SOURCE_PATH_OVERLAP`）；把祖先投影到已含后代的 Production → `LINEAGE_AFTER_RELEASE_SOURCE_ORDER_MISMATCH`（旧 validator 不具备的跨 record 保护）；record 内反序对 → `SOURCE_ORDER_MISMATCH`；源不在 trusted main → `SOURCE_NON_ANCESTOR`；路径无交集但存在语义依赖 → PASS（设计内已登记的残余）。
- SHOULD-FIX（docs-only，已处置）：§5 镜像措辞由"exactly as the development gate"改为"同一 CONTENT_SUBSET 函数、不复现 gate-only 条件、trusted main 取 `--trusted-ref`"；本记录补充历史回归的镜像分支覆盖事实。
- NIT（登记，不改代码）：`prior === later` 仅在空提交重复 `-x` 映射下可达，属既有行为；`LINEAGE_AFTER_RELEASE_` 包装非 ProvenanceError 时丢失类型/栈（仍 fail-closed）；错误码出现顺序变化不减少保护；路径交集 O(n·m) 当前规模可忽略；治理套件不在 CI lane。
- 残余风险：跨路径语义依赖由候选 build/tests 与独立审查承担（与 V1 相同）；镜像以校验时的 trusted main 为准，之后 main/Production 推进仍可能使闭环结论不同；该模块无 CI 回归保护。

