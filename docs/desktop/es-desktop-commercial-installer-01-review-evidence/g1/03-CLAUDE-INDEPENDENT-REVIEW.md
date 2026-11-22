# G1 · Claude 独立审查结论

Product Candidate `37eb28fdbc9fcd483aa7aea1b8c9fbd9cf47cf99`；基线 `ce7df582dbbd3b8ac9d776b95c06011f8153dcec`。前轮两次超时仍保留为历史UNKNOWN；本轮以下结论是新证据，不回写旧轮结果。

## 真实调用与结论

本轮通过现有Claude CLI，每批新进程 `--bare --print --no-session-persistence --permission-mode plan --tools ''`，只给绑定SHA的源码、精确差异、冻结限制和测试证据，不传聊天历史，不给执行/编辑工具。实际返回含Reviewer Declaration。审查是独立静态源码审查；测试数字来自执行者证据，Claude没有执行测试。不能据此声称独立重跑通过或全候选通过。

| 批次 | 材料范围 | 耗时 | 实际结果 |
|---|---|---|---|
| P1 | 两Provider完整源码及diff，测试名称/哈希 | 140.48s | PASS（仅该源码子集），无证明的代码阻断；真实Windows pipe行为UNKNOWN |
| P2 | 完整NSIS、差异及结构测试摘要 | 150.03s | 超时、无结果，UNKNOWN |
| P3 | writer/consumer完整源码及diff、两测试源和caller摘录 | 130.30s | PASS（仅该源码子集），无阻断；真实DPAPI/ACL/冷启动UNKNOWN |
| P2b | 进一步缩小为完整NSIS+精确diff，要求短答 | 124.44s | **FAIL（all-users/per-user Add-on 子集）**；完整installer验证未通过 |

原始报告见 `evidence/P1-CLAUDE-REVIEW.md`、`P3-CLAUDE-REVIEW.md`、`P2b-CLAUDE-REVIEW.md`；输入原字节/哈希、输出哈希、退出码、耗时均保留。输入中的原始diff包含必要的空格上下文，故以 `*-review-input.txt.json` 的base64字段无损封存，解码后SHA匹配metadata；不清洗或篡改审查输入。所有调用已退出，无超时任务仍后台运行。

## P2发现的源码核对（执行者triage，不冒充Claude复审）

1. **高风险，保留阻断：跨账户UAC的per-user归属。** `installer.nsh` 的 `customInstall` 使用 `$LOCALAPPDATA`、HKCU及 `SetShellVarContext current`；该指令只切shell目录语境，不证明回到原交互用户。另账户管理员提升时，没有原用户令牌交接/绑定核验，Add-on、marker、autorun可能落在提升管理员账户；卸载同样不能证明清理正确用户。P2组合新增all-users Desktop支持，使该已有per-user路径必须补交叉账户策略和验证。实际Windows效果未执行，不编造结果。
2. **高风险，保留阻断：失败后可恢复性缺证据。** 前驱卸载先于 `customInstall` 的Addon安装；Addon失败路径是Quit，没有显式恢复前驱。这个顺序及无恢复性质在旧统一安装生命周期亦存在，属于商业化必须补齐的既有缺口。**修正原审查中的细节：**锁定25.1.8的 `installSection.nsh:66–82` 先安装新文件、登记安装信息，再调用customInstall。因此不能照抄“新Desktop尚未注册”的判断；真实失败可能留下新Desktop已登记、Addon不完整的状态。仍不等于可安全回滚，需故障注入验证与受支持恢复流程。
3. **原审查的未知前置条件已由源码排除：**25.1.8 `installer.nsi:70–73` 明确先 `initMultiUser`，后 `customInit`；`multiUser.nsh` 明确两种值为 `all`、`CurrentUser`。因此“customInit可能先于initMultiUser导致所有安装失败”不能列为已证实缺陷。模板原字节/哈希已附。未据此把P2 FAIL改成PASS；其余阻断仍在，NSIS完整编译/Windows行为仍待验。

非阻断重点：P1非ENOENT pipe错误及取消句柄需nativeWindows；不因审查建议扩大Golden重试集合。P3真实DPAPI跨用户拒绝、目录ACL、AV/file-lock、60秒handoff冷启动窗口需实测；同进程串行不证明跨进程行为。日志/临时文件与schema维护建议不在G1搭车实施。

## 汇总结论

**独立审查已取得部分PASS和P2 FAIL；全候选不得进入Acceptance或Commercial Gate。** G1仅授权证据，不修P2、不重做P1/P3、不改守卫。P2纠正后必须对新精确字节重新独立审查；这些SOURCE REVIEW不转为FIELD、FINAL/FROZEN或商业批准。
