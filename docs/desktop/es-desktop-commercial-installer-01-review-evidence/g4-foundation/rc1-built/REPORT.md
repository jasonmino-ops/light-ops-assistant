> 本文是执行前历史检查点；当前结果已更新为全新安装FAIL，权威当前报告见../clean-install-phase1/REPORT.md。

# Desktop RC1 内部候选工程检查点

状态：完整 Windows x64 文件已生成并通过精确产物技术检查；V727 生命周期及 USB/TCP 实物验收尚未执行。工程目标尚未完成，不申请正式商业发布，不声明 Commercial READY、FIELD VERIFIED 或 CLOSED。

## 产物与来源

- 文件：`/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.1/E-Shop-Desktop-Setup-0.3.0-rc.1-win-x64.exe`
- 版本0.3.0-rc.1；310660008字节；Installer SHA-256：`2730b85d0e19a496c31d84bf5c090d57e3f36fbf1528c2275c8d87a613b61022`。
- Product：`9895dc64c7c2db2ef837bc35b7cbe7777c68e20f`；实际 Desktop Build：`d3af480ea94dc96b73456dc21d84dc785e9557c4`。证据提交7614bafc不是安装包构建源码提交。
- Desktop ASAR SHA：`05fa5f9b453242d6d5d01e99491526e2494c314f8fce3be150dea64435e9da68`；Desktop x64 EXE SHA：`5ddd2074409bc36df62974aac17922e43dda2fb98e8f97b9ec42c9e74b566061`；168个编译文件逐一匹配实际构建源码上下文中的 dist。dist 本身是 ignored 输出，检查不等于重新独立可复现构建。
- Provider0.1.0：源码`7785be145d5259991038d17839d322e2694e338c`，新克隆后按既有流程重新构建；33源码文件、79完整打包文件匹配已签输入，实际内嵌76文件匹配。完整打包映射SHA：`8a408f69e62a811ea4e8349148f46968c6519120e08e3f50bbd265ae00d1e3e1`。
- Add-on0.1.0-commercial-rc.10：实施源码`fadad0343ea5930c8dbce98da0a0f93c86909710`；EXE SHA：`0ffe545b77813c2f13f9ccd497baa460d3fed445d2e7ecd48e80853635c0046b`；原 Manifest SHA：`740041265923a26da17eabe746fa5195649bbfd1a5475dcc59b62f1f4a0f64c5`。兼容性 sourceCommit e4563bbf…与真实实施提交分别保留，未冒充同一提交。外层预检副本与资源副本字节相同。
- Electron33.4.11、electron-builder25.1.8、Node24.14.0、npm11.9.0；包及锁文件 SHA、嵌入 Manifest、组件文件 SHA 见同目录两份 Build JSON。依赖入口文件/锁文件追溯不等于完整 transitive 依赖逐文件证明。

## 精确 Foundation 签认与可信 main

Founder 亲自确认源码26dbd2c27264d961f91308dd31c2ec8bead15bda、payload725a4842be52a080cb1d329196d101fa32bd0787e5ffc2d76fb64d570676d6f9、冻结快照14b434860ab36968ef6935b0d07e48c1dbab897b3cddabf8ab08cd5a1448a462，仅 RC1 INTERNAL TEST ONLY。

独立 Codex 治理复审 PASS 后，按既有流程仅7个精确 Foundation/签认文件受控进入可信 main55b7dfff47a95f33ee6267dfd9137ef6444d918b，父提交5938499bfa582828ebfa3e7fb302940d6c3df462。没有合并产品分支。ACTIVE 签认记录 SHA：fda0f43bcec2964f4573b4e06cc62fb454c6d27e2ce258ed3b13f3a41d1f7333。构建前实际政策检查 PASS。正式 stable/pilot/Phase1/签名/Manifest/Scope 规则未放宽。

main准入前读到 Production b36c47e137693e067a7d26d40706df8f89610f29，干净治理工作区 lineage CONTENT_SUBSET PASS；STRICT ancestry不成立。CONTENT_SUBSET不证明语义等价，也不授权部署。此后仅执行受限治理 push，没有执行 Production deploy/migration。不得据此声称全仓CI或正式发布门禁已 PASS。

## 原构建命令及最小检查工具纠正

原可信命令完成 compile 和 electron-builder 封装，随后退出1：ADDON_INVALID_NSIS。旧检查器只支持 Add-on 外层，将 Desktop 内故意嵌入、精确 SHA 已批准的 Add-on 预检安装器误当卸载器，要求 flags1而实际合法 flags0。

未修改签过名的应用规则、产品源文件、原 Add-on 检查器或发布守卫。只读 Desktop 专用检查工具保留原 PE、CRC、压缩流、Manifest、血统及 Add-on 断言，识别唯一固定SHA预检副本；另核验唯一卸载器/应用归档、168 Desktop编译文件和76 Provider文件。原 verifier 断言体未改变，只替换4处导入/实际构建上下文定位。

独立 Codex 首轮 FAIL 发现截断头部识别遗漏；恢复原20字节识别阈值，增加20–27字节截断反例后，16测试全通过；第二轮精确源码/证据复审 PASS。首轮FAIL和原构建退出1均保留。证据及工具SHA在 `../validator-successor/`。该 PASS 仅是精确 SHA 产物的独立技术检查，不是把原命令、正式构建/发布、Windows或FIELD门禁改成PASS。签名、Release Manifest与正式发布状态仍独立受控。

## 测试与不退化证据

| 检查 | 实际结果 |
|---|---|
| Foundation精确规则 | 59/59 PASS |
| Desktop完整自动化 | 652断言：642 PASS、9 FAIL、1 SKIP，非全通过 |
| 原593断言对照 | 每项状态保持一致；未删除/放宽原断言 |
| 原Phase1产物断言 | 当前实现+原测试字节在隔离pilot元数据fixture中7/7 PASS；不是RC实机验收 |
| 两项历史冻结正例 | FAIL保留；历史精确授权血统/时效问题，未伪造历史main或调系统时钟 |
| Provider | 类型检查/打包成功；21 PASS、5 Windows专项SKIP |
| Desktop专用产物检查工具 | 16/16 PASS，独立Codex第二轮PASS；不是Claude结果 |
| Runtime/NSIS源码保持 | 相对Product9895，86个实际跟踪的desktop/src及两个NSIS文件逐字节相同，见SOURCE-PRESERVATION JSON |
| Root CORE | 既有cashier-large-cart-query清单遗漏仍未纠正，不记PASS；未触碰冻结守卫 |

9项既有失败分类和历史原始日志仍在相邻 autonomous 目录：7项原Phase1元数据上下文问题、2项历史冻结血统正例。没有证明新增Runtime缺陷，也没有据此宣布完整回归通过。P1恢复、P2/P3、V3 Ledger/Outbox、Owner/Lease/Fence和UNKNOWN的源码没有在本轮改动。Diamond Golden Reference 未被安装、配置或接触；源码保持不能代替新包实机行为不退化。

## V727 实际结果与当前阻断

Founder 已确认V727退出营业、专用于隔离测试。只读核验 PC-20260119FZUI /100.108.88.51、Windows10Pro18363原生x64。精确 EXE 已传至唯一验证目录，Windows端 SHA/字节数/ProductVersion/FileVersion一致；Authenticode=NotSigned。当前不存在查到的E-Shop安装注册、目标目录或运行进程。

当前交互桌面为内置Administrator SID500/session1/HighIL/TokenElevation1；SSH为同SID/session0/HighIL/TokenElevation1。不能将其当普通收银用户。既有AnyDesk CUA入口多次超时。只启动诊断用受限令牌探针；Windows在CreateProcessAsUser返回1314（所需权限未持有），子进程未创建、安装器未执行。没有为此增加系统权限、启用RDP、改变UAC、伪造Shell/SID或修改安装器检查。

独立Codex对“同真实账户降低权限”的探针原则作有限PASS，但明确不覆盖真实标准用户、普通UAC令牌及普通用户ACL；实际源代码/执行令牌未获得安装用途资格。因1314未继续。最小外部前提已请求：实际登录专用普通用户，并提供可用的既有安全交互入口；不需要重新批准普通安装工程，也不应发送密码。

| 实机项目 | 状态 |
|---|---|
| 原生x64/主机身份/文件SHA | 已核验 |
| 安装/取消/失败恢复/重复安装 | NOT RUN |
| 启动/配置/升级 | NOT RUN |
| 取消卸载/卸载/配置保留/回滚 | NOT RUN |
| USB真实纸张与终态 | NOT RUN；USB001离线，Rongta身份/准备状态未确认 |
| TCP真实纸张与终态 | NOT RUN；仅读到配置192.168.18.53:9100，隔离归属/观察者未确认 |

V727变更仅是创建唯一scratch目录、传输测试EXE/诊断文件及尝试令牌诊断；没有账户创建、安装、启动Desktop、认证、配置修改、卸载、打印或生产访问。纸张未知不等于未打印；本轮未发送任何打印请求。之后必须分别记录真实纸张、终态及UNKNOWN不可自动重发。

## 下一步

先补齐真实普通用户交互会话和安全控制入口；之后沿已授权测试计划执行安装/取消/失败/重复/卸载/保留/回滚。打印前确认具体隔离USB/TCP设备及纸张观察者；认证使用合法隔离身份和测试数据，不能复制Diamond凭据或写Production。

本检查点不请求商业发布。完整实机结果、未解决的CORE/历史测试、正式签名/Manifest与最终Commercial Release仍有独立未满足项。当前工程收口保持OPEN/BLOCKED于真实执行环境前提；不是“已完成、只差商业批准”。

## Founder 后续优先级调整（本检查点原状态之后）

第一阶段只做V727现有账户的非提权干净安装、首次启动/初始配置入口、无打印机运行、身份未预置核验。不得新建账户。若当前Administrator能在真实受限令牌中执行，可记录该账户覆盖，普通用户场景NOT VERIFIED。升级/迁移/卸载/回滚/真实USB/TCP/纸张观察不作为第一阶段前置。原安全停止状态保留为历史；已开始对原生InteractiveToken任务+自身令牌限制探针进行最小验证，未改变UAC/权限/会话ID。诊断源码及清理归属问题经独立Codex复审修正后PASS，实际运行结果将另附；不能将原则/源码PASS视为实机结果。
