# ES-RELEASE-LINEAGE-PARALLEL-SELECTIVE-01 · 并行 selective 发布的 lineage 判定最小纠正（CANDIDATE）

## Status

- Version: V1 CANDIDATE r2（设计与 Readiness，未实施；治理规则正式修改待 Founder Gate）。r2 = 按第一轮独立审查（READINESS REVIEW FAIL，针对 §2.2 与用例）修订
- Task level: L3 governance（修改 Release Lineage 与 selective validator 判定逻辑）
- 触发：ES-RELEASE-MANAGEMENT-01 P1 发布后闭环 lineage gate `BLOCKED / SOURCE_ORDER_MISMATCH`
- Founder / CTO 裁决（2026-12-05）：原则同意修正并行 selective release 的 lineage 判定机制；不同意立即执行 main → release 整体 reconciliation；不同意绕过现有 Gate；不修改生产业务代码；不扩大为全面治理重构。
- 上位文档：`docs/governance/ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01.md`（V1）、AGENTS §5 / §11、ES-ENG-001。本文件为其增补提案，不替代。

## 1. 调查结论（只读）

### 1.1 真实拓扑（2026-12-05 03:00Z 读回；此后 main 因 PR #141 合入推进到 `ea1a576b4`，Production 未变，结论不受影响）

| 对象 | 值 |
|---|---|
| Production（`refs/heads/release`） | `2a7ae427caf6a0c569fcb2266be20706695c56a9`（Vercel `dpl_6NRfy7id8f7xpF4PoJzwVDU8mBLL` READY） |
| Production 链（main 之外的提交） | `eea0d7274` ← 源 `939c492e5`（ES-INDUSTRY-CATEGORY-OPS-01）；`2a7ae427c` ← 源 `f181ab1e9`（ES-RELEASE-MANAGEMENT-01 P1）。更早的 `a8afeaa5a` ← `ef31bc552` 已随零文件 merge 进入 main 祖先 |
| trusted `origin/main`（读回时点） | `12eb43d0b4dc365d5804d8f6f17c95e1075a7a2a`（03:00Z）；r2 复核时 `ea1a576b4e61f0b1812ed131276e2dd4025a5294` |
| 两个源提交的关系 | `939c492e5` 与 `f181ab1e9` 均在 main 祖先中；`merge-base --is-ancestor` 两方向均为 no（从 main 的不同分叉点并行产生） |
| 两个源提交的路径 | 13 个 vs 14 个，交集为 0 |

### 1.2 现行判定逻辑

- `scripts/lib/release-provenance.mjs` `validateContentSubset()`：对 `main..production` 的每个提交证明唯一 `cherry-pick -x` 映射、源在 main 祖先中、路径级字节指纹一致（含旧/新 blob sha256 与模式）；最后要求**按 Production 顺序，前一源提交必须是后一源提交的祖先**（`SOURCE_ORDER_MISMATCH`）。
- `validateSelectiveRelease()`：只校验本次 record 的 `includedSourceCommits` 与 `baseProductionSha..releaseSha` 的映射、顺序与指纹，**不**对"发布后的整条 Production 线"重跑 CONTENT_SUBSET。
- `scripts/check-release-lineage.sh` 与 `scripts/check-selective-release.sh` 只是薄封装，无独立判定。

### 1.3 不一致的根因

1. 链式顺序规则把"两条合法并行线"与"依赖顺序错误"混为同一错误码：只要两源互不为祖先就 BLOCKED，与发布先后、路径是否相交无关。
2. 发布前 validator 不模拟发布后的 lineage gate，因此可以"允许发布却无法闭环"。
3. 指纹已包含每个路径的**旧 blob sha256**：若两源触及同一路径而 Production 缺少前者，后者在 Production 上的旧 blob 必然不同于其源的旧 blob，`FINGERPRINT_MISMATCH` 已经拦截同路径依赖缺失；链式顺序规则对同路径场景没有额外贡献，它只对"跨路径语义依赖"提供弱证据（后者在前者之上开发）。治理 §2 已声明 CONTENT_SUBSET 不是语义等价证明。

## 2. 最小纠正方案

### 2.1 判定规则（替换链式顺序规则）

对 Production 顺序中的每一对源提交 `(prior, later)`（later 之前的所有 prior 两两检查）：

| 关系 | 判定 | 错误码 |
|---|---|---|
| ordered：prior 是 later 的祖先 | 接受（V1 原规则） | — |
| reversed：later 是 prior 的祖先 | 拒绝（后代先于祖先投影 = 依赖顺序错误） | `SOURCE_ORDER_MISMATCH` |
| independent：互不为祖先 | 仅当两者指纹路径集合**无交集**时接受 | `INDEPENDENT_SOURCE_PATH_OVERLAP` |

两两检查覆盖 ordered 与 independent 混合的传递情形。

### 2.2 发布前与闭环判定对齐（r2 修订）

`validateSelectiveRelease()` 在完成本次 record 的全部既有校验后，以候选 `releaseSha` 代替 Production **镜像闭环 gate `check-release-lineage.sh` 的两步判定**：

1. STRICT：若 `releaseSha` 已是 trusted main 的祖先（例如 reconciliation 之后对已 CLOSED record 的审计复验），直接通过，不做模拟；
2. 否则调用 `validateContentSubset(repoRoot, releaseSha, trustedMain)`，任何失败以 `LINEAGE_AFTER_RELEASE_<原错误码>` 拒绝。

FNB schema 例外（`fnbSchemaPolicy` 非空的唯一历史 record）无法表达在 `validateContentSubset` 中，因此该 record 不做模拟，保持 V1 行为。

效果：对尚未进入 main 的候选，闭环 gate 与发布前 validator 使用同一函数、同一规则，"允许发布却无法闭环"的原因中凡 validator 可见者都在发布前被拒；对已 reconcile 的 record，审计复验结果与 V1 相同（第一轮审查发现的 `LINEAGE_AFTER_RELEASE_NO_PRODUCTION_ONLY_COMMITS` 回归已消除）。闭环 gate 仍可能因 **validator 不可见的后续变化**（发布后 Production 又被另一条线推进）而给出不同结论；这不是本方案要消除的情形。

### 2.3 不改的部分

- 两个 shell 脚本、GitHub App 控制件模式、ruleset、record 九字段结构、normal release 校验：不改。FNB schema 例外的既有校验路径不改，且按 2.2 不进入发布后模拟。
- 生产业务代码、Production、`release` 分支：不改。
- 治理文本仅在 §2 CONTENT_SUBSET 与 §5 校验规则各增一条，记录上表与 2.2。

### 2.4 拦截能力保留矩阵

| 威胁 | 现行拦截 | 纠正后 |
|---|---|---|
| 未授权内容 / 未映射提交 | `SOURCE_MAPPING_UNKNOWN`、record 授权精确覆盖 | 不变 |
| 来源缺失（源不在 trusted main） | `SOURCE_NON_ANCESTOR` | 不变 |
| 内容篡改（字节、路径、模式、二进制、schema、migration、合并提交） | 指纹与 fail-closed 各项 | 不变 |
| 同路径依赖缺失 | 指纹旧 blob 不等 → `FINGERPRINT_MISMATCH` | 不变；残余巧合情形（后者源的旧 blob 恰等于前者的新 blob）由 `INDEPENDENT_SOURCE_PATH_OVERLAP` 保守拒绝 |
| 依赖顺序错误（后代先于祖先） | `SOURCE_ORDER_MISMATCH` | 保留 |
| 合法并行线（互不为祖先、路径无交集） | 误拦截 | 接受 |
| 跨路径语义依赖 | 不证明（§2 声明） | 不证明；由候选树 build/测试与独立审查承担（§5 既有要求），本方案不降低也不新增 |
| 允许发布却无法闭环（validator 可见的原因） | 未覆盖 | `LINEAGE_AFTER_RELEASE_*`（STRICT 短路 + CONTENT_SUBSET 模拟） |

## 3. 验证证据（scratchpad 原型 r2，未改仓库）

- 原型文件 sha256：`6b2ba822178cc52ec36cf3aae7e9c39a86364000825f87cdf0ed734617aa2d83`；提议 diff sha256：`0ae3c69a31738ae9616abcb17c14e9f30ba2bfc33443d804e3c381223f6afa32`（`docs/governance/evidence/ES-RELEASE-LINEAGE-PARALLEL-SELECTIVE-01/release-provenance.proposed.diff`，53 行增删，无 shell 脚本改动）。
- 真实拓扑：现行模块 `content-subset --production 2a7ae427c --main origin/main` → `SOURCE_ORDER_MISMATCH`；原型 → `CONTENT_SUBSET: PASS`，映射 `eea0d7274->939c492e5, 2a7ae427c->f181ab1e9`。
- P1 record 发布前状态（`--production eea0d7274 --release-ref 2a7ae427c`）：原型 `AUTHORIZED_SELECTIVE_RELEASE: PASS`（含发布后 lineage 模拟）。
- 已 CLOSED 的 FNB record（`docs/releases/ES-FNB-ORDER-PRINT-ENHANCEMENT-01.json`，releaseSha 已在 main 祖先中）审计复验：现行 PASS，原型 r2 PASS（r1 曾回归为 `LINEAGE_AFTER_RELEASE_NO_PRODUCTION_ONLY_COMMITS`，已修正）。
- 既有套件 `scripts/test/selective-release-governance.test.mjs` 在镜像目录对原型 r2 运行：24/24 通过（无回归）。
- 新增用例（`evidence/.../proposed-cases.test.mjs.txt`，6/6）：独立无交集两线任一顺序 PASS；有序链 PASS、反序拒绝 `SOURCE_ORDER_MISMATCH`；独立线同路径且旧 blob 巧合相等时精确命中 `INDEPENDENT_SOURCE_PATH_OVERLAP`（r1 用例因 cherry-pick 冲突未真正调用模块，已重构）；已 reconcile record 复验 PASS；validator 拒绝"发布后 lineage 必失败"的候选（`LINEAGE_AFTER_RELEASE_SOURCE_MAPPING_UNKNOWN`）；两条独立线先后 selective 发布均 PASS 且可闭环。
- CI 覆盖事实：`scripts/test/selective-release-governance.test.mjs` 不在 `package.json` 的 lane manifest 中，`cloud-ci.yml` 也不执行它；实施 PR 必须在本地运行该套件并把输出登记为证据（不在本提案中改 CI）。

## 4. 实施范围与 Gate（待批准后执行）

| 文件 | 改动 | Scope Guard | CODEOWNERS |
|---|---|---|---|
| `scripts/lib/release-provenance.mjs` | 2.1 + 2.2 | 非 forbidden path | @jasonmino-ops |
| `scripts/test/selective-release-governance.test.mjs` | 增加上述 6 类用例 | 非 forbidden path | @jasonmino-ops（`/scripts/test/`） |
| `docs/governance/ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01.md` | §2、§5 各增一条 | 非 forbidden path | @jasonmino-ops |

- 级别：L3 governance（AGENTS §5 与治理 V1 判定逻辑变更）。需要：Readiness（本提案配套 `-READINESS.md`）→ fresh-context 独立审查 → **Founder 批准**（治理规则正式修改的 Gate）→ PR（Scope Guard + cloud CI）→ 合并。
- 合并后：对当前 Production `2a7ae427c` 重跑 `check-release-lineage.sh` 预期 PASS（CONTENT_SUBSET），据此关闭 P1（CLOSED），P2 开线。
- 不需要：部署、迁移、Desktop、Production 变更、reconciliation、新增 Founder 审批点。

## 5. 残余风险与登记

- 跨路径语义依赖的并行线仍只靠候选树 build/测试与独立审查，与 V1 一致；本方案不把它伪装成证明。
- `INFORMATIONAL OVERLAP REPORT` 继续供审查方判断依赖风险，不变。
- 本提案由 P1 发布线作者起草（非独立）；独立审查记录见 Readiness（第一轮 FAIL → r2 修订 → 增量复审）。
