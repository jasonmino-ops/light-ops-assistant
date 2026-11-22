# ES-DESKTOP-COMMERCIAL-INSTALLER-01 · Founder G2 handoff

状态：P2有限源码纠正已本地提交；**构建准入仍BLOCKED**。安装器实现提交08dba13a；后续03491093仅增强测试断言，实现字节未变。本轮L3，未安装、未打印、未生成可交付商业安装包。Product `03491093338d69d13dec694f51f9839e7f60ac30`；输入G1 `cc0ef52a42aa193284260c072c8d470a27ba4c73`；原Product `37eb28fdbc9fcd483aa7aea1b8c9fbd9cf47cf99`。分支/工作区保持Founder指定值。未使用Docs-only Exception；可信main未变，真实Lineage通过CONTENT_SUBSET，STRICT ancestry并未通过，不推定发布权。

## 1 · P2前后差异

| 之前 | 本候选源码行为 |
|---|---|
| SetShellVarContext current不能证明HKCU属于实际收银用户 | 在用户写入前核验当前进程/交互shell的TokenUser SID及active-console session；不同账户、RDP独立会话、无shell/查询失败均安全拒绝；不复制配置或冒充用户 |
| UAC inner实例会跳过builder section前检查 | 明确拒绝inner安装路径；同一当前交互用户预先正常提升的allusers及普通currentuser保留。非管理员收银用户走currentuser；不授予其管理员权，不新增提权手段 |
| 前驱Desktop已卸载后才执行Add-on安装/快捷方式/验收，失败留下不完整安装 | 全部Add-on依赖工作改在前驱Desktop handoff前进行；失败停止并保留前驱Desktop，禁止未经准备的customInstall提交 |
| 部分失败后无法区分本次恢复与不相关安装 | 持久pending绑定**实际外层安装器SHA256、Desktop路径、模式、Addon版本**；只允许同一文件重试，不执行注册表任意命令、不绕过子安装器自己的拒绝规则；完成后清理pending |
| 宏标签可能在同函数重复，IntCmp小于预算时进入超时分支 | 改显式唯一展开标识，修正120×250ms安全退出等待分支，仍不强杀 |

用户AppData、门店身份、打印配置不复制/迁移/重建；注册保持所选HKLM/HKCU上下文；Run仍是实际同用户的一条HKCU值。未更改P4配方、版本、TEST标志或签名/Manifest Guard。

恢复边界：本轮针对已确认的“Addon失败发生在前驱移除之后”改为前置失败与同包修复重试。**没有实现或声称任意OS/磁盘/断电失败的原子回滚**。当Desktop handoff已开始，异常仍须安全停止、保全现场并用封存合法前驱/Windows验证的恢复流程处理；不能从NSIS mock测试推出实际降级/回滚PASS。子安装器拒绝未知残缺状态时本候选也停止，不手动改注册表/删状态伪造恢复。

## 2 · 关键验证真实结果

| 检查 | 结果与限制 |
|---|---|
| P2针对性NSIS控制流+既有结构/打包约束 | 64/64 PASS；其中38个新故障注入用例；执行实际NSIS宏控制流，OS/plugin效果为mock |
| 干净Product全量Desktop | 497项：494PASS / 2FAIL / 1SKIP；两FAIL与G1同名Foundation阻断 |
| Desktop typecheck / compile | PASS；最后一次typecheck针对Product精确字节 |
| NSIS installer / uninstaller钩子编译链接 | 两组fixture PASS，含un.用户检查和StdUtils链接；一条fixture installMode未使用警告；假payload、从未执行，不能交付 |
| V2冻结不变量 | 3/3 PASS |
| Windows原生安装、覆盖、卸载、配置保留、DPAPI、故障恢复/回滚、出纸 | NOT RUN |
| Root CORE | 原runner audit仍BLOCKED；未执行数据库测试 |

原始初轮全量报告（dirty worktree）保留：4FAIL中两项为同一历史Foundation，另外两项是clean-worktree前置错误；在本地提交后重跑，后两项消失，未改其断言。没有将运行中的草稿结果替换为伪造绿灯。

错误码补充：36=用户/console身份不可证明；37=拒绝inner elevation，要求同用户预先提升；38=依赖前置未完成；39=恢复标记/autorun登记失败；40=恢复绑定不符；41=本安装文件哈希不可读。8仍表示allusers缺正常管理员上下文。返回非零不授权自动再执行真实打印任务。

## 3 · Claude独立复审

参见CLAUDE-REVIEW-STATUS.md与完整原始报告/输入绑定。每次均新上下文、无工具、无持久会话、只读文本材料。首份源码报告最终UNKNOWN（其前面的FAIL假设均在报告内撤回，不能采作PASS）；后补精确干净测试及安装/卸载编译链接证据，但该调用180s超时；源码仍UNKNOWN。最终测试质量复核在03491093上返回有限PASS，逐项确认补强，但不等于P2源码通过。任何超时均记UNKNOWN，G2不会用自审替代独立结论。源码/测试静态审查也不等于实际Windows验收。

## 4 · P1/P3不退化证据

8个既有Provider及PrintChild源码/测试文件SHA与37eb28fd逐字一致，证据见evidence/p1-p3-preservation.json。新全量中Provider恢复与Desktop端handoff回归通过；Add-on consumer源码/依赖不变，未重复全量Add-on测试。Ledger/Outbox、Owner/Lease/Fence、UNKNOWN、USB探测、收银/顾客屏、Web/API/DB无diff。该证明只限源码和已执行测试，旧Diamond FIELD不转移到新安装器。

## 5 · CORE/Foundation剩余阻断

只提出最小纠正，未执行。CORE discovery唯一漏项实际包含本地PostgreSQL建库/事务测试，应归INTEGRATION24→25，CORE104不变，不应为过CORE而塞入依赖免费通道；详见CORE-FOUNDATION-PROPOSALS-DRAFT.md。Foundation五组历史精确血统需要独立正式后继处置/签认，NSIS G2授权不包含它。所有9个相关Guard/config/manifest路径哈希保持原字节。两项失败与Root未执行状态均不豁免。

## 6 · Windows x64与签名准备

本轮只读清单：唯一Windows VM仍ARM64/stopped/bridged/sharedProfile，不合格；Diamond online但排除，V727本轮offline且排除；PC-202510221653在线，但用途/架构/隔离/管理授权UNKNOWN；其余历史FIELD设备offline，未连接任何Windows。未发现已具备条件的非营业原生x64目标，不等价于断言组织没有其他机器。

正式Add-on signer与可信Release Manifest路径仍未配置；组织可用发布者/私钥权限UNKNOWN，未读取凭据或创建服务/证书。本轮仅复核现有配置和变量名，不反复执行已知必败release命令。外层仍只接受旧TEST配方；这轮没有修改P4，没有Installer filename/version/SHA可交付。

## 7 · 下一项真正Gate与停止点

先取得可采纳的Claude P2精确复审结论；再按NSIS-SUCCESSOR-BINDING-DRAFT.md及原规则完成该候选的正式后继签认/必需失败处置。**当前缺审查与真实Windows证据时，不建议Founder签验收或商业READY。** 可并行由Founder指定专用原生Windows x64及负责人、合法签名责任方。目标资格读回后，提交目标/包SHA/动作矩阵供确认；不沿用G2工程授权执行安装。

随后才能申请有限P4签名/可信Manifest/完整配方构建准入；如需可信main登记，另获精确push/merge授权。唯一签名完整候选生成后再进行获确认的Windows生命周期及独立设备FIELD，正式Release最后单独决定。无需重新批准普通P2测试或重新实现P1/P3。

本轮停止在构建准入前：无push/merge/deploy/migration/Release；Diamond/V727/Production无改动；无真实订单/打印；无FIELD VERIFIED、Commercial READY或CLOSED；其他既有worktree未改；Obsidian无同步写入。只保留本地Product与证据提交。
