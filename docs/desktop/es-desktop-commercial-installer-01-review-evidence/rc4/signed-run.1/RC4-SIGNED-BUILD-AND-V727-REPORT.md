# ES-DESKTOP-COMMERCIAL-INSTALLER-01 · RC4 签认、构建与 V727 验证报告

状态：INTERNAL TEST ONLY，非打印软件验证阶段报告。当前完整安装状态、正常启动、Print Child handoff/POS 复用有限 PASS；原安装测试 UNKNOWN、启动外层记录器 FAIL 保留。Founder 回报可返回原收银台；自动化未独立观察该点击，不据此宣称完整 UI 或 FIELD 验收通过。

## 安装包与来源

- 完整文件：`/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.4/E-Shop-Desktop-Setup-0.3.0-rc.4-win-x64.exe`，310668112 bytes。
- Installer SHA-256：`6ecccf96cfceb01d59c7cd8ad6054f0771750f65cd168b87fd2a7cf14e134ee9`。
- Product：`b1998289ecd852f411d3e7acc5168385c8dbb5ba`；Build：`59040d052027d1f3e5b28786291064554f5795ce`；可信规则 main：`ecac43a5187ca23e336e3e114928568294a2f70a`。
- Desktop 0.3.0-rc.4：EXE `3bcb85b628004c4fe2727077c5a3978ce5a91a082683a0cce57e1ef73b24a510`；ASAR `e9bc9ca24f5f14405da613aa94f380867ec61482eabff073bbf0a389249aa78a`。
- Add-on 0.1.0-commercial-rc.13：实际 implementation/build `dc9124f75e3f59991d344b4eaa04f2cbf2586176`，内嵌 installer `84fd2606c4d176c6fe392fbd690994d08c302964d6331c066913df9b105124c2`；原 manifest `70a2148dc28ed6dca241858e3822f3c93463575883ced678244064a972b6b236`。兼容元数据 sourceCommit=e456 不是实现源码。
- Provider 0.1.0：source `7785be145d5259991038d17839d322e2694e338c`，tree `8996d7e44e74a4264d0655c7860103ce4b2c238f`；33源文件、79原始artifact逐项封印，实际嵌入76预期文件，三个provenance/lock/vendor文件按既有流程不嵌入。entry dist/index.js SHA `f47efcbef47ca28250509cd07dbf9c33d4b75734784eadf7a3ecd7a539796361`；完整映射见 BUILD-MANIFEST。
- 最终 BUILD-MANIFEST SHA `1617f47c6e1503d658cb95bf073dec887f9c80b3fca17b708c34675c9cff2b65`；Desktop source bundle `f6e3bad1561b51ae08caa93d40c0465eae0fe1cc15404efc2e41f8009a27800d`；Provider source archive `3803465320665aa620662879b1e80b13e6bb26ad9943374b84537d85cb43d943`。三锁文件与完整依赖/源码清单均归档。

## 实际签认与治理

Founder本人实际回复call_54964f74f44947a49d10cc7eb47decee item0正式签认 Productb199/后继19f8/payload4078/snapshot14b，精确RC4/current-user/非提权/内部测试。独立receipt审查PASS后，严格8路径受控登记main ecac43，可信远端读回字节一致；未合并产品分支。item1另行批准manifest8d8c/sourcebinding93f的一次性旧事务四阶段。

开工真实Production为b36c47e137693e067a7d26d40706df8f89610f29/dpl_Enq3R1v2BezAHNh7G1mW6KYdj53g/READY/release。CONTENT_SUBSET provenance PASS，STRICT ancestry NO；非语义等价或部署授权。main有效保护/requiredchecks为空的读回不代表CI PASS；无匹配CI结果保持UNKNOWN。未执行Productiondeploy/migration/正式Release。

## 构建、测试与独立审查

原可信完整构建及 verifySingleInstaller PASS。实际NSIS/AMD64Desktop/Addon、76 Provider文件及内嵌rc13包独立解包/hash/来源审查limitedPASS。asInvoker/uiAccess=false、证书表为空：unsigned TEST ONLY；无既有商户身份/config/profile/journal及回滚工具混入。

已绑定自动化：Add-on748PASS/1既有SKIP/0FAIL；shortcut97、Windowsreader29、maintenance62、Desktop针对性120、类型/编译PASS；Foundation四代279/279PASS。独立源码/治理审查CodexPASS，不冒称Claude。原Desktop9失败、CORE unassigned cashier-large-cart-query阻断及原全量620PASS/12FAIL/132pending保留；不声称全部回归绿。此次原生instrument静态失败候选均保留NOT_EXECUTED，修正版各有独立审查/PS5证据，详 INDEPENDENT-INSTRUMENT-REVIEWS。

P1/P3 desktop/src+tray/src101文件与11b字节一致，12冻结组snapshot不变；无V3 Ledger/Outbox、Owner/Lease/Fence、UNKNOWN语义修改。这是代码不退化证据，不替代实体打印FIELD。

## V727 真实旧事务退役

仅PC-20260119FZUI/100.108.88.51/既有SID500。先保全73个rc12组件及28份历史并逐项解压验字节；四份身份不导出。实际BEGIN→UPGRADE→UNINSTALL→RETIRE逐阶段PASS及独立读回PASS，PID6596/7452/3660/3536均Medium/elevated0/AdminDenyOnly，仅ChangeNotify；HKLM写打开拒绝。无自动重试/强杀/UAC、账户、系统权限、profileACL、原token修改。

旧4 Pending值仅在组件/登记/Run/托管入口消失且身份历史保留后退役；空key保留。原28历史在42项中逐字保留，四身份原SHA未变。七事件链终点 `c1d7217ff5de8ba97f753376da128a6b82b84b8678a45e08a8d124d7c8f15ea6`。SOURCE/AUTHORITY/ACTUAL独立limitedPASS。该结论不等于新版安装/升级/FIELD通过。

## RC4 一次安装测试与当前状态分开

11:36:06.797Z开始唯一一次RC4程序安装，controller7444/installer6468，SID500/session1/Medium。原观察器191530ms后返回InstallerRunningUnknown、ExitCode=null、installerResumed=true；Task1并正常清理。原测试严格保留UNKNOWN，不重跑、不强杀、不清新Pending。该分支没有执行Exit0-only安装后检查，preserved列表只是基线。

只读观察证明原安装器继续进入快捷方式助手，11:44:30仍运行；11:45:13已自然退出，退出码未取回，既有Security4689不可用且未改审计策略。无法据消失推断Exit0。

11:46:21独立当前状态回读SHA `f7e31f5f8ec46bc0eed865053e1ff9ea3868a445960a35a0d4bca27787060cd1`：Desktop152、Addon73及Provider76逐项匹配，Desktop卸载器 `21efb9544ba361de4ac7c98a3b386a76a1c9985cd4959b3f3d707d925ec50837` 与独立解包一致；HKCU两view版本和Managed2值正确、新Pending已由官方安装器完成清除；Run正确；四身份与42份历史前缀保留，当前54；无产品/NSIS进程及六打印状态文件。11:50:56补充验证HKCU InstallLocation、owner不存在及HKLM指定产品GUID/marker/owner/Run无冲突。limitedPASS只证明当前完整状态，不能改写原安装UNKNOWN。

本次是保留ST04既有身份的全新程序安装，未预装/嵌套执行0.4.7；不是空白身份首次注册验收。真正普通Windows账户场景NOT VERIFIED；实际覆盖既有管理员账户的受限非提权Medium流程。

## 后续验证范围与边界

独立治理审查确认现有Founder item0允许新的“已核验当前状态后正常启动”测试；原Exit0-gated startupA不执行、不弱化。新的StartupB须复核精确组件、登记、身份历史、进程退出、无打印状态及新鲜foreignOwner/7PENDING控制面，结果只证明该次启动。

最后读取控制面11:24:38Z仍V3_ACTIVE/foreignOwner cmv7pcvbz000206lat4q50o87/epoch1/state4744/jobs7PENDING7/runtimeTasks0/bindings0/printKitchenTicket=false。七条物理结果UNKNOWN，未领取/回报/清理/重放。新启动前另取即时证据；本段不是未来状态保证。

该时点尚未完成软件UI、PrintChild一次性交接、POS与打印设置互不干扰验证；后续真实结果见以下章节，不改写该时点的原始状态。真实FRONT USB/KITCHEN TCP设备未确认，不发现/连接/启用或发送任务。正式签名、完整商业回归及CORE、普通账户/双屏/实体FIELD和最终CommercialReleaseGate仍未完成。Diamond不连接不变。

## 实际正常启动、记录器缺陷与身份交接进展

独立新StartupB1 manifestd869、两项CodexSOURCEPASS、PS5编译及19/19纯分类回归PASS后，12:04:44正常启动一次。子结果12:05:08 CURRENT_STATE_STARTUP_OBSERVED，controller5840/Desktop3144同SID500/session1/Medium；renderer Untrusted、GPU Low，无禁用沙箱参数。实际任务Exit0，但外层parent使用默认ANSI读取无BOM UTF-8中文标题JSON导致解析失败/sshExit1。原外层FAIL保留；严格UTF-8只读回取结果/context/observer绑定通过，独立有限启动观察PASS。没有重跑parent或重启应用。最小未来读取补丁9207a3…已独立SOURCEPASS，三个纯内存Unicode回归PASS，未应用或重跑原sealedparent。

12:09:36白名单运行日志：Desktop0.3.0-rc.4/Electron33.4.11、门店ST04C05602/devicecmwsu4zip001s08l4a3464hkt；唯一Provider7836，三次50/100/200ms受控连接重试后约400ms握手，version0.1.0/stateok，七启动阶段PASS，V3 FENCED。重试原因未在该白名单记录直接给出，ENOENT只能结合源码契约作推断；不把选定日志无error当完整历史无故障。截图显示商品/在线/操作人选择框，但DPI裁剪，不能作为全视口或handoff证明。

12:06:29和12:26:56云端仍foreignOwner/epoch1/state4744/7PENDING、0Runtime任务/0打印机绑定。PrintKitchenTicket=false。父设备正常鉴权/POS Session续建产生真实服务端写入：新session df19b10e-4702-4df9-87b4-35994844ad52/issued12:04:54.073，旧508d…撤销；现有OwnerWebSession自动链DENIED(POS_SESSION_INVALID)12:04:55.543→SUCCESS12:04:57.414。历史同设备06:02/07:01有相同模式。独立权限评估将其解释为已授权正常启动中现有身份会话续建，无新持久UserStoreRole/PIN/账号授权；限定清单未逐字列该审计名，故明确解释依据，历史模式不单独产生授权。不得声称Production零DB写入；未手工写库、部署、migration。既有12小时Owner cookie不随设备撤销即时失效的安全限制不在本轮修改。

Mac锁屏由Founder手动解锁后，AnyDesk自动化仍连续timeoutReached(-10005)；置前实际V727会话并重建CUA会话后仍失败。未绕过会话隔离、开RDP/UAC或新增远程服务。Founder按可见正常路径手动选择DEVICE→管理中心→打印设置，回报“setting only pending”；不是Codex自动点击。

12:29:19.492服务器记录已有Child cmwsu93r4000508jor1amjqfc 的SUCCESS/IDEMPOTENT_RECOVERY，parent仍cmwsu4zip…、APPROVED/ACTIVE/secretVersion1未变；12:31:00 POS仍df19…/issued12:04:54.073 ACTIVE，说明打印设置未替换收银会话。12:31:06 Addon7232为Desktop3144子进程/--settings-only；一次性交接文件和consumed残留均无，profile.sealed已初始化，execution-journal记录数为0（未解密profile内容）；两份父端installation.json与credential.json哈希未变；运行后metadata.json SHA变为d4275189f5d9d3ead77d139f79973b1c456db9f5ffc0a5dd4dd201acdab95f08。managed-print-child.bin因正常atomicEncryptedWrite重新加密由fe786…变a676…，不能宣称运行后密文SHA未变，也不能据此推断设备身份改变；服务器id和secretVersion未变。

12:32:38独立Inspect只读实测Desktop3144、Provider7836、Addon7232均sameSID/session1/Medium/elevated0/uiAccess0；执行journal schema1/records0。SETTINGS_ONLY_PENDING在实际rc13源码中于resolveBinding成功、profile初始化后设置，且managed路径没有legacy身份回退；结合成功幂等恢复和单次文件消费支持身份交接成功的限定结论。后续Founder回报见以下终点矩阵；未点击启用/保存/搜索/测试。

## Production 网页发布依赖

独立Git比对实际Production b36与Build590：OperatorBoundary、desktop-pos-client和OwnerWebSession源字节相同；Production management仍直接调用eshopDesktopPrintSettings.open打开Addon。仓库/候选有更新的V3 PrintSettingsPanel，但Production源没有该文件或V3 bridge消费者。Desktop EXE仅装本地组件并加载远端网页，不会部署management更新。

因此不得把仓库新版V3 USB/TCP面板当作现场已存在能力；这也不等于USB/TCP底层不可用。标准商业复制需要单独核验本地V3能力与实际网页配置入口的发布配套，属于L3 release/FIELD依赖OPEN。最小方向是复用已有面板的正式受控发布/验收流程；本轮不修改或部署Production，不另造架构、不绕过模式/Owner或配置守卫。

截至12:15:36重新只读Production target/commit仍原dplEnq…/b36/READY/release；trustedmain仍ecac43，已签认精确8路径逐字不变。


## 最终非打印软件验证与剩余 Gate

| 验证项 | 实际结论 | 证据与适用范围 |
| --- | --- | --- |
| 完整安装包与当前安装组件 | limited PASS | 源码、依赖、151+1 Desktop/73 Add-on/76 Provider文件和登记读回匹配；不等于安装过程 Exit0 |
| 唯一原安装过程 | UNKNOWN | 191530ms 后观察超时；后来进程自然退出但未取到退出码；无重装或强杀 |
| 正常启动、Provider | limited PASS | 一次启动；Desktop3144/Provider7836，握手正常，七阶段PASS；V3保持FENCED |
| StartupB1 记录器 | 外层 FAIL 保留 | 子结果/任务Exit0；外层ANSI误读中文JSON失败，严格UTF-8只读回取证成功；未来补丁纯内存3/3，未重跑原脚本 |
| Print Child / POS | limited PASS | 同一child幂等恢复、secretVersion1，单次handoff无残留，settings-only、空journal；原df19 POS issuedAt未替换 |
| 无打印机软件运行 | limited PASS | Desktop/Provider/Add-on存活，无打印机绑定、无任务领取；没有交易或付款验收 |
| 门店/版本完整UI及返回动作 | 人工反馈，自动化 NOT VERIFIED | Founder对确认ST04/rc13后返回收银台的结果请求回复“可以”；仅记“回报可返回原收银台”，门店/版本未逐字段转录。12:39日志未新增可独立证明返回点击的事件 |
| 普通非管理员 Windows 账户 | NOT VERIFIED | 本次是既有SID500的受限Medium令牌，不是普通账户 |
| FRONT USB / KITCHEN TCP实体出纸 | NOT RUN | 设备归属、观察窗口未确认，未发现/连接/启用/发送任务 |

最终本机只读12:35:43证据 SHA `0cabb2f952b4c8c780fe1802ad0d43b2e140f9fb0a9c4077cbb7148a70908528`。12:35:38控制面仍V3_ACTIVE/foreignOwner/epoch1/state4744/7PENDING，claimAttempt和attemptCount合计均0、runtimeTasks0、bindings0、printKitchenTicket=false。这些计数不能证明旧任务从未物理执行：旧7条物理结果仍UNKNOWN，全部不领取、不回报、不清理、不重放。

没有新产品源码修改，Product仍b199，完整构建仍59040；新增证据/隔离测试工具仅位于docs/desktop/.../rc4，未进入安装包。未使用Docs-only lineage豁免；沿用本轮真实CONTENT_SUBSET provenance结果，STRICT ancestry NO如实保留。独立审查为Codex，非Claude；不把测试质量或源码PASS代替安装退出码、UI、实体FIELD或商业批准。

下一步先由Founder确认测试打印机归属及现场观察条件，再准备精确FRONT USB/KITCHEN TCP隔离验收方案；当前foreignOwner/FENCED与7条UNKNOWN任务不得靠切模式/抢Owner/重放绕过。标准商业交付还受网页V3配置入口配套发布、正式签名/Manifest、CORE及原9项失败处置、完整生命周期与真实普通账户/双屏/打印回归约束。所需Production网页发布属于独立授权，当前不执行。下一家商户正式交付建议BLOCKED，不能使用本TEST ONLY包营业。

本轮外部操作限精确8路径治理main登记、V727批准的旧事务四阶段、一次程序安装、一次正常启动及既有身份正常鉴权/POS/Child审计写入；没有产品分支Push/Merge、Production deploy、migration、正式Release或实体打印。Diamond未连接或修改。FIELD VERIFIED、Commercial READY、CLOSED均未声明。真实Obsidian与独立归档在证据提交后追加最终索引；最终Git证据SHA由归档VALIDATION-MANIFEST绑定，避免报告自引用。
