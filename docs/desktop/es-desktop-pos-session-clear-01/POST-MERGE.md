# ES-DESKTOP-POS-SESSION-CLEAR-01 合并后记录

日期：2026-12-22　任务等级：L3
状态：**代码已进入 main，合并后检查全部通过。** 未发布到 Production，未做 FIELD 验收，未宣布任务 CLOSED。

登记文件里的 `CLOSED` 只表示这次文件例外已经用完、不能再用，不代表任务结项。

## 合并记录

| 阶段 | PR | 审批针对的提交 | 合并提交 | 时间（UTC） |
| --- | --- | --- | --- | --- |
| 登记 | #237 | `ea51b7815f495e534927b77a21ab277393603c9c` | `70e53ff6490f0ff254ac3cbdae5ca78424d8d666` | 2026-12-22 13:23:29 |
| 修复 | #239 | `6651a9526f02115462b48cf91f7d4546d694d8de` | `6b67f8c860a02d930d4d495bcfde18608bf12483` | 2026-12-22 14:59:08 |

两个 PR 都由 eshop-engineer 建立并合并，由 jasonmino-ops 审批。`Scope Guard` 和 `cloud` 均成功。

修复 PR 的核对结果：

- 合并提交的两个父提交是 `70e53ff64…` 和审批的 `6651a9526…`，合并后的文件树 `6f8cd0455640a1c2ddcca79c6357e2f6d1299270` 与审批的候选相同。
- 相对登记后的 main 只有 5 个文件变化，SHA-256 与登记逐一一致。收银页是 `2fff20a3ebb7b55cb40a7cf1494745154139a341f96f8211bff4955ba756f6b1`。

## 合并后检查

都在合并提交 `6b67f8c86…` 的干净检出上运行。main 上没有自动触发 CI，下面是本机结果。

| 检查 | 结果 |
| --- | --- |
| CORE | 117/117，0 失败，0 跳过 |
| 冻结连续性读取器，直接以真实 main 为准 | 通过 |
| 冻结连续性单元测试 | 5/5 |
| 四个消费测试 | 全部通过 |
| 从登记后的 main 重放 PR Scope Guard | 通过，5 个文件 |
| `desktop-pos-session-clear.spec.ts` | 18/18 |
| `cashier-retail-regression.spec.ts` | 22/22 |
| `tablet-order-ui.spec.ts` | 25 通过、6 跳过，与修复前的 main 相同 |
| 类型检查、生产构建 | 通过 |
| Release Lineage（Production `8cedd77cd…`） | 通过 |

CORE 摘要里的 `recoveredFailures = 1` 是历史已知失败清单中的 `KTF-20260912-07`，现在能通过。修复前的 main 也是 1，与本次改动无关，也不是重试。

## V727 证据

沿用 `MERGE-GATE.md` 中最终修复代码的验收：75 次重启全部进入收银页，新会话 0 次被误清除。main 上的收银页与验收时逐字节相同，所以合并后没有重测。

那次验收使用隔离数据和模拟延迟，**不是 FIELD**，真实门店的发生率仍然未知。

## 尚未进行

- 生产发布、数据库迁移、Desktop 安装包：都未进行，也不在本次授权内。修复目前只在 main，生产环境的 Desktop 重启仍可能遇到原来的问题。
- 发布前需要单独的 release 侧登记，并与 RC5 现场验收错开，见 `MERGE-GATE.md`「合并后的影响」。
- FIELD VERIFIED 和 CLOSED：由实际验收人决定。

已知限制没有变化，见 `MERGE-GATE.md`。
