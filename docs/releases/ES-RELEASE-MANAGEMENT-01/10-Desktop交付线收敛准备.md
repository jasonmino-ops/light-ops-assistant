# 10 · Desktop 交付线收敛准备（2026-12-21，仅准备，未发布；2026-12-22 Founder 裁决后结论更新，见 §7）

授权：Founder 2026-12-21 指令——"同步推进 Desktop 交付线收敛准备，原则上以 Local-first M1 为基础整合激活修复，保留 P2 成果，避免与其他专项重复开发，新候选不得沿用 rc.2 版本号。保持自动更新关闭，P3 后置。" 本文件只登记事实、试整合结果与待 Founder 决定事项；不改版本号、不改 compat-matrix、不改准入记录、不发布、不推门店。

## 1. 起点事实（origin/main `1c36a2543`）

| 线 | 提交 | 日期 | 版本串 | 含 P2 ⑤/⑦–⑩ | 相对 main 的 Desktop 改动 |
|---|---|---|---|---|---|
| GitHub pre-release `desktop-v0.4.0-rc.2` | `868ccafe3` | 2026-12-06 | 0.4.0-rc.2 | 是 | — |
| Local-first M1 最终安全后继（隔离未签名包，未发布） | `5275324a0` | 2026-12-12 | 0.4.0-rc.2 | 是（原样继承） | `main.ts`、`package.json`（better-sqlite3、compile 脚本）、`electron-builder.yml`、local-engine、m1-retail-cash renderer、两条 Prisma migration；exception `ES-STORE-OS-LOCAL-FIRST-01-M1` ACTIVE |
| 激活修复候选 | `ea51a7f80` | 2026-12-21 | 0.4.0-rc.2 | 是（原样继承） | main 后 5 个提交：`40ce1456e` → `d1141262c` → `2523eaa48` → `4fbc1d145` → `ea51a7f80`，改 ActivationRuntime / CredentialStore / main.ts / windowManager / activationRenderer，新增 durableMove.ts |

`desktop/` 在 main 上自 `868ccafe3` 起零提交；两条线都未进入 main；三个二进制同号 `0.4.0-rc.2`。2026-12-21 Vault 核查记录已建议以 M1 为唯一交付目标并移入激活修复（Vault `05-开发记录/验收记录/2026-12-21 Local-first M1 与 Desktop 激活修复候选版本关系核查.md`）。

## 2. 试整合结果（本地，未推 PR）

- 方法：以 M1 `5275324a0` 为基，按顺序 cherry-pick 5 个激活修复提交 → 线性后继。结果分支 `claude/es-desktop-unified-candidate-prep`，HEAD **`fd52d5b18afee5a195b57105b9bec4b5644e5ca2`**（已推送到 origin 仅作留存，无 PR）。新 SHA 链：`3ae1366d9` ← 40ce1456e、`1e3158c50` ← d1141262c、`458ae692e` ← 2523eaa48、`22c8ca8da` ← 4fbc1d145、`fd52d5b18` ← ea51a7f80。
- 忠实性：`git diff 0c0e483fe ea51a7f80`（修复在 main 上的累计差异）与 `git diff 5275324a0 fd52d5b18`（修复在 M1 上的累计差异）除行号偏移和 main.ts 一处冲突区外逐行一致；累计 11 文件 +607/−160，与 Vault 记录列出的文件集一致。
- 唯一冲突：`desktop/src/main/main.ts` `await activationRuntime.initialize()` 之后的启动窗口选择块（仅第 1 个 cherry-pick 产生）。保留结果：外层条件取修复侧 `!quitting && !activationRuntime.isAuthorized()`；内部完整保留 M1 的离线零售收银窗口尝试（`retailCashDesktop.openOffline` + `opened` 判定）；仅在 `!opened` 分支加入修复侧 `logger.info('activation.window-focus', …)` 后 `activationWindowController.show()`。三条 M1 行为保持：网络失败可先开离线收银窗；离线资格判定期间不提前开激活窗；二次启动经修复侧 `focusForCurrentState()` 选择窗口。
- 验证（desktop/）：`npm run typecheck` PASS；`npx vitest run` 61 文件 / 601 用例：598 通过、1 跳过、2 失败。两处失败均为 `tests/release-foundation.test.ts` 的 `policy` 子进程——冻结组门禁按设计 fail closed（见 §3）；修复直接覆盖的 activation-credential-store 16 / activation-gate 4 / activation-state-machine 18 全部通过；M1 自有 retail-cash-custody / cash-transaction-store / retail-cash-clock 全部通过。环境性：rc1–rc6 fixture 6 个文件因本机缺 Provider 兄弟仓库在收集阶段失败（CI 下 skip），与集成无关。
- 未做：`compile`/打包、Windows 实测、版本号修改。

## 3. 冻结组漂移（集成 HEAD vs origin/main；准入记录 `p2-rc-frozen-boundary-admission.json` ADMITTED 2026-12-06）

| 组 | 漂移来源 | 记录提交仍为最新？ | 处置 |
|---|---|---|---|
| main startup gate | M1（+53/−1）+ 修复（+27/−4） | 否（`2f981274e` 是祖先） | 重发记录：`3ae1366d9`（本工作树 SHA，rebase 后会变） |
| ActivationRuntime | 修复 +125/−86 | 未记录（现靠后继 227146b9e） | 新增条目 `22c8ca8da` |
| CredentialStore | 修复 +139/−49 | 未记录（现靠基线一致） | 新增条目 `22c8ca8da` |
| WindowManager | 修复 +7/−5 | 未记录（现靠后继 17c764427） | 新增条目 `3ae1366d9` |
| Prisma | M1 两条 migration + schema；main 侧 settlement / floorplan | 否（`dd093408b` 是祖先） | 重发记录；注意 M1 的两条 migration 尚未在 main，统一候选落 main 时 Prisma 组必须以届时 main 为准 |
| Payment / Scanner / cashier… | main 侧已漂移（Payment 2、cashier 7 提交），HEAD 侧无 | Payment/Scanner/cashier 记录与 HEAD 一致但与 main 不一致 | 以统一候选最终 rebase 到的 main 为准重发 |

结论：任何含这 5 个激活修复的候选（无论基于 M1 还是 main）都要求 Founder 在 RELEASE 阶段重发冻结组准入记录；这是设计内结果，不是集成缺陷。M1 中 `main.ts` 与 `package.json` 由 ACTIVE exception 以 SHA 钉住，统一候选形成后需重绑受影响文件（Vault 核查记录已指出）。

## 4. 版本号与 compat-matrix

- `release-foundation.mjs`：`P2_RC_VERSION_PATTERN = /^0\.4\.0-rc\.(0|[1-9]\d*)$/`，rc 渠道只接受 `0.4.0-rc.N`；pilot 只接受 `0.2.0-pilot.2`；stable 一律拒绝（Signed Distribution Gate 前）。不改 release-foundation 可用的新版本只有 `0.4.0-rc.N`。
- ~~建议：统一候选升版 `0.4.0-rc.3`~~ **已过时（2026-12-22 更正）**：`0.4.0-rc.3`–`0.4.0-rc.5` 已由 RC5 线（`claude/es-m1-activation-rc5-01`）在 compat-matrix 中使用。后续版本号由 Desktop Owner 根据实际发布记录确定，不得重复使用（Founder 2026-12-22 裁决第 4 条）。
- compat-matrix 草案条目（与 rc.1/rc.2 同形，三项事实与 main 相同，可直接通过 `compat` 校验）：

以下草案条目仅作历史记录，不再使用：

```json
"0.4.0-rc.3（作废）": {
  "channel": "rc",
  "cloudApiSchema": 1,
  "hrtContract": "0.1.0",
  "providerCommit": "7785be145d5259991038d17839d322e2694e338c",
  "addonVersion": "0.1.0-commercial-rc.10",
  "updater": "discover-download-only"
}
```

## 5. 风险与观察

1. 冻结组门禁在重发准入前必然失败（§3）。
2. 二次启动聚焦的既有缺口（M1 自带，非本次引入）：M1 离线收银窗已开且未授权时再次启动，`focusForCurrentState()` 走 `activationWindowController.focus()`，激活窗不存在时回退 `show()` 创建激活窗，而非聚焦离线收银窗。需 Founder/M1 专项确认是否接受或在 M1 线修正。
3. `better-sqlite3` 原生模块（M1 新增）在 `--ignore-scripts` 下未编译；现有单测不加载，打包/运行时需完整 `npm ci` 或 electron-rebuild；Windows 构建流水线需确认。
4. 自动更新保持关闭：云端 `components.desktop.rc` 维持 null（P2 云端发布记录亦不改它），更新器对所有机器返回 UP_TO_DATE。

## 6. 待 Founder 决定

1. 是否确认以 `fd52d5b18`（或其 rebase 等价物）为统一 Desktop 候选的工程起点，由 M1 专项/激活修复专项的 Owner 接手产品化（避免重复开发：本线不再推进 Desktop 代码）。
2. 版本号 `0.4.0-rc.3` 与 compat-matrix 条目。
3. 冻结组准入记录重发（RELEASE 阶段）。
4. §5 第 2 项聚焦行为是否接受。

## 7. Founder 裁决（2026-12-22）与结论更新

原文：`docs/releases/evidence/ES-RELEASE-MANAGEMENT-01-P2-CLOUD/founder-handover-ruling.txt`。

- §6 第 1 项：**不采用 `fd52d5b18`**。只读核对（2026-12-22）：RC5 线已以 M1 `5275324a0` 为基，在 `2f7e973bb` 整合激活修复（rc.3），之后 rc.4（Windows 配置持久化验证）、rc.5（`513f22e4`，隔离 QA 签发人冻结后继）；`fd52d5b18` 不是 RC5 的祖先，与 RC5 在激活相关 8 个文件上不同（+200/−39）。Founder 确认 **RC5 及其合法后继为唯一 Desktop 交付线**；`fd52d5b18`（分支 `claude/es-desktop-unified-candidate-prep`）仅作历史参考，不再开发或打包。
- §6 第 2 项：rc.3 建议作废，版本号由 Desktop Owner 决定，不得重复使用（§4）。
- §6 第 3、4 项及 §5 风险：与 P2 版本上报能力、R1–R8、兼容性要求和现场验收条件一并移交 Desktop 主线 Owner，见 `11-P2-移交Desktop主线.md`。
- 自动更新保持关闭，P3 后置。本专项不再推进 Desktop 代码。
