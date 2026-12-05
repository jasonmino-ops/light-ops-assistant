# ES-RELEASE-MANAGEMENT-01 P1 选择性发布包 — 独立审查（fresh-context，reviewer_mode，只读）

审查对象：候选 `d0c422413466eed750687ade65cdf532a63fb5cd`（Production `a8afeaa5a` + cherry-pick -x `f181ab1e9`），控制件草稿，记录草稿，证据包。审查方在自建 detached worktree 中重算全部事实，声明未做任何编辑、提交、推送、部署或 GitHub 写操作。

## 结论摘要

- 投影精确性：14 路径逐字节一致（R2 / main / candidate），全部为 Production 中不存在的新增；候选父 = Production；重放 cherry-pick 得到同一树 `9e9bccd28`；指纹 `df26f501…` 与声明相等。
- 校验器：`AUTHORIZED_SELECTIVE_RELEASE: PASS`，映射 `f181ab1e9->d0c422413`。
- main 树：`tree(2af56f33b) == tree(f433117a2) == tree(194abda89) == 0609fedbe`；相对 PR #137 树仅 `lib/release/current-release.json` 两行；`prisma/`、`desktop/`、`scripts/lib/release-provenance.mjs` 自 `8d7bb0751` 起无改动。
- 控制件：与 `lf01a-exact-selective.*` 前例逐行比对，App token、issueOnce、ruleset、request 隔离、网络目的地、workflow 触发与环境均未改变；PR #139 与两个 CI run 的断言全部成立。
- 授权：Founder 指令文本 sha256 `2d4de770…` 与记录一致；包内无迁移、无 Desktop、无 reconciliation、仅 P1 产品提交；"合并 #137 → revert → #139 精确重落地"内容等价，未越界，需在闭环记录保留说明。

## Findings（审查时点）

- BLOCKER 1：`binding.main = 2af56f33b` 已过时，远端 main 为 `194abda89`（PR #134 零文件合并，树不变）；按原样提交 preflight 在 `verifyRefs` 失败。
- BLOCKER 2：审查时 `manifest-run-{candidate,production}.json` 尚未产出，`candidateOnlyFailures = []` 未核验；控制 manifest 未写入。
- SHOULD-FIX 3：须标注 manifest-run 不执行 `tests/api-version.test.ts`；其执行证据为 PR #139 cloud-ci run 47463025241（同一 blob），建议在候选树直接运行一次并附日志。
- SHOULD-FIX 4：`candidate-build.log` 应自证构建对象（HEAD / tree / status）。
- SHOULD-FIX 5：记录 `approvedAt` 占位须填入。
- NIT 6：测试文件缺少 lf01a 的 `validUntil` 用例。NIT 7：`docs/releases/evidence/ES-RELEASE-MANAGEMENT-01-P1/` 闭环时创建。

## 证据等级判断（审查方原话要旨）

官方 CORE runner 在候选树不可运行（`ADDED_UNASSIGNED_TEST` → collection BLOCKED）属实；按 Production manifest 逐文件对照可证明"P1 新增文件未破坏既有 CORE 用例"，但不执行新端点测试；只要如实写明两层证据，对于 WEB-only、纯新增、不触 DB 的变更，这是可接受的发布证据，不构成降标。

## Verdict（审查时点）：FAIL（范围狭窄、可快速修复）；修正 BLOCKER 1–2 并落实 SHOULD-FIX 3–5 后可复审为 PASS WITH NITS。

## 作者处置（2026-12-05，复审前）

1. `binding.main` 与记录 `sourceMainSha` 更新为 `194abda89…`（`mainTree` 不变，`sourceMerge` 保持 `2af56f33b`）；推送控制提交前再次 `ls-remote` 确认。
2. 对照证据已产出：候选 106/110、Production 106/110，失败集合与断言签名完全相同（4 项：cashier-realtime-integration、es-tray-device-print-contract、v3-reprint-recovery、tablet-order-document），`candidateOnlyFailures = []`；官方 runner 在 Production 树同为 106/110 同 4 项。
3. 新增 `candidate-api-version-test.log`（候选树以 runner 等价调用执行 `tests/api-version.test.ts`：PASS），并在 manifest `coreEvidence.apiVersionTestNote` 标注两层证据。
4. `candidate-build.log` 重新生成，开头含 HEAD / tree / `status --porcelain`。
5. `approvedAt` 填入 `2026-12-05T01:43:28Z`（指令文本记录时间，非 Founder 签名）。
6. 恢复 `validUntil` 用例。

## 第三轮（2026-12-05，Production 推进后重投影，复审前状态）

- 触发：复审进行中 Production 由 `a8afeaa5a` 推进到 `eea0d7274`（ES-INDUSTRY-CATEGORY-OPS-01，13 个文件，与 P1 路径无交集），控制分支由 `2b96cd8b4` 推进到 `0e198af37`。首个候选 `d0c422413` 从未推送到 `release`。
- 重投影：`git cherry-pick -x f181ab1e9` 到 `eea0d7274` → 候选 `2a7ae427c`（tree `23ed03999`），14 个 add-only 路径，指纹不变 `df26f501…`。staging ref 已强制更新到新候选。
- 官方 validator：`AUTHORIZED_SELECTIVE_RELEASE: PASS`（`--production eea0d7274 --trusted-ref origin/main`），见 `selective-rehearsal.log`。
- 干净树证据：两树 `git status --porcelain --untracked-files=all` 为空（node_modules 改为真实目录）。候选树 build 通过；逐文件对照候选 106/110、基线 106/110，失败集合与首断言逐项相同；官方 runner 在基线树 CORE 106/110 同 4 项；候选树官方 runner 仍因 `tests/api-version.test.ts` 未入 manifest 而 BLOCKED（collected=0）；`tests/api-version.test.ts` 单独执行 PASS。
- 4 项共同失败定性：非 Git 状态伪失败，而是 Production selective 投影下测试资产与产品代码版本错位（路径与 P1 无交集），不由 P1 引入；trusted main 树 115/115。
- 记录/控制件：record 的 baseProductionSha / releaseSha / releaseTree / rollback / authorizedCandidate* 已随之更新，founder 授权仍为同一源提交 `f181ab1e9`、同一范围；第二条 Founder 指令已追加到 `founder-release-instruction.txt`。控制件提交已 rebase 到 `0e198af37`。
- 状态：等待 fresh-context 复审结论（本节在复审结论返回后补记 Verdict）。
- **Verdict（第三轮，2026-12-05 ≈02:35Z）：INDEPENDENT REVIEW PASS WITH NITS，无 BLOCKER。** 审查方独立确认：投影精确（14 blob 三处相同、重放 write-tree 相同、指纹相同）；validator 以草稿记录与 manifest 内嵌记录两种输入均 PASS；控制件相对上一版仅常量变化、7/7 自检、11 项证据哈希 HASH_OK、ruleset 复核 PASS；重投影在原授权范围内（授权对象是源提交 f181ab1e9 与 selective 路径，候选 sha 是其在当前 Production 上的确定性函数）；4 项共同失败在 trusted main 干净树上全部通过、且早已出现在 a8afeaa5a 时代的 lf01a manifest 中，确认为 Production 投影的测试资产错位而非 P1 引入；证据等级 PER_FILE_RUNNER_EQUIVALENT 标注如实、未降低标准。
- SHOULD-FIX 处置：① 草稿记录 approvedAt 已填为与 manifest 相同的 `2026-12-05T02:26:46Z`（第二轮处置中写的 01:43:28Z 已随重投影更新为此值）；② 本节补记后 amend 控制提交重绑 manifestSha256，推送前再做 ls-remote 四 ref 比对。
- NIT 登记（本轮不改）：readManifest 显式断言名单 7 项（整体已由 sha256 绑定）；官方 runner 在 Production 树上把 4 项既有失败记为 new=4（基线未登记），已并入 07 机制优化输入。
