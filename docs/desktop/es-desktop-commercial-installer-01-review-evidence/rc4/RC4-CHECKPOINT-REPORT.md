# RC3 实装失败与 RC4 精确后继：Founder Gate 交接

任务类型：L3 安装器/身份工程与隔离验证；延续同一已授权任务，不使用Docs-only例外。当前停止点是本人精确冻结签认与新受控现场动作，不是普通工程等待。未完成商业候选目标，不声明READY/FIELD/CLOSED。

## 实际结果

| 对象 | 事实 |
| --- | --- |
| 完整Desktop RC3 | 构建PASS；/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.3/E-Shop-Desktop-Setup-0.3.0-rc.3-win-x64.exe；SHA e00b391db1a1561e0765985864901b6ed608b6fc742b71b13ebfcf7e5410166b；310667817bytes；Product11b268d4/Build8788de8c；unsigned INTERNAL TEST ONLY |
| V727 RC3实际安装 | FAIL，09:46:05.432开始/36.292秒/Exit20。10:51–10:52现场仍Desktop absent/Add-onrc12partial/原Pending绑定e00b，四份身份SHA原样；无产品进程，无本地ledger/outbox/endpoints/profile/journal。尚未执行首次启动/真实身份交接/POS或打印设置验收 |
| RC4 Product | b1998289ecd852f411d3e7acc5168385c8dbb5ba；两个最小安装生命周期修复及版本metadata。严格保留旧历史/live身份边界，cold/resident维护argv解析修正；无P1/P3业务或V3语义改动 |
| RC4 Foundation源码候选 | 19f8b36edab7f9de5016631e98b6207e79dd0990，payload4078abdc9bf46652e5d732e389f503ea6ea4c77c6f1ebc8a153323b9decd2b12；snapshot14b434860ab36968ef6935b0d07e48c1dbab897b3cddabf8ab08cd5a1448a462；真实receipt仍PENDING/null，未登记冻结规则 |
| Add-onrc13已构建 | 原可信流程PASS；implementation/Builddc9124f75e3f59991d344b4eaa04f2cbf2586176；installerSHA84fd2606c4d176c6fe392fbd690994d08c302964d6331c066913df9b105124c2；manifestSHA70a2148dc28ed6dca241858e3822f3c93463575883ced678244064a972b6b236；归档rc.4/partial-add-on，全部原始checksum验证。这不是完整DesktopRC4或商户额外安装前置 |
| Provider | source7785be145d5259991038d17839d322e2694e338c/0.1.0，33source/79artifact精确绑定。原目录14额外旧输出未纳入；后续实际构建使用干净可信独立layout |
| 完整Desktop RC4 | 尚未生成；干净候选上重跑原完整命令，实际在staging/compile前以RC4_TRUSTED_RECORD_NOT_REGISTERED拒绝；未获新本人冻结签认，不能沿用RC3签名或冒称可安装 |

## 原因、修复与证据

RC3在读取旧RC2快捷方式历史时用当前rc3版本校验，确定拒绝已闭合历史；16记录原始链/decision/归档SHA只读验证保留。该确定源码阻断与实际Exit20相符，仍不把静态复现当已捕获nativehelperExit8或唯一现场原因。另一已确认rc11/rc12维护parser默认slice2拒绝packaged[exe,flag]，coldforward失败；resident此前宽接受额外参数。

RC4只接受精确已闭合rc2/rc3托管Desktop历史作为可读证据，旧active/pending ownership及损坏/跨版本关闭拒绝，历史不变成当前删除权限；live登记必须rc4。维护参数共用packaged/dev严格parser；非法resident只诊断不退出/激活/重试身份。NSIS只3个版本引用。desktop/src+e-shop-tray/src101文件与11b字节一致，12冻结组snapshot未变。原RC3完整包与所有失败证据保留，不清历史/手改marker。

最终自动化：Addon748PASS/1既有SKIP/0FAIL；shortcut97/Windowsreader29/maintenance62/Desktop相关120PASS；typecheck/compilePASS；四代精确Foundation279/279PASS/零SKIP。独立Codex源码与治理复审PASS，非Claude。旧Desktop9失败/CORE unassigned cashier-large-cart-query阻断保留；原全量620PASS/12FAIL/132pending不追改PASS。TCP沙箱/夹具作用域/Provider布局初始失败与纠正后结果分开保留。

## V727一次性旧事务回滚工具

现有正常路径无法结束Desktop未安装的旧outerPending：新包正确Exit40，原e00b只能重放旧rc12，Desktopuninstall无登记，Add-onuninstall无outerPending退役权。为避免扩大产品架构，仅准备独立一次性验收工具，不新增Product入口/安装器依赖，不改变exact-original恢复守卫。

工具manifest8d8c3a54e30ab5162f9db7fd973d197bb78ecbbf2b6f53c3620d6c4ef780bd42；八源码封印/sourcebinding93f62a9665986650a40d1082dd178de38a9307d92caadb441b501d759f08a5c7。仅V727/SID500、e00b/rc12原事务；固定rc13官方维护升级→正常复制卸载器uninstall→完整保全/消失证明后仅退役4原Pending值。BEGIN/UPGRADE/UNINSTALL/RETIRE每次显式单阶段，结果PID/SID/session/时间和C#observer绑定；同阶段旧证据/RUNONCE拒绝覆盖，UNKNOWN不自动重试或强杀。

独立source安全PASS；真实PS5核心fake22/22、仅新合成目录实际journalIO3/3、PS解析/既有C#编译PASS。最终三调用包装器报告字段精度修正后仅Parser重绑新hashPASS。**构造器/真实阶段未执行，不能称已回滚或安装恢复PASS。** 复用已批准且字节未变的新私有受限Mediumtoken/defaultDACL机制，不修改原token/账户/UAC/RDP/ExecutionPolicy/系统或profileACL。

## 真实外部状态与授权

本轮唯一main写入：在既有Founder自主授权及精确独立治理PASS后，仅新增一条非Freeze rc13授权，push治理commitfcde7163ed48a76f4b73d4eaf26c743e8c660425；旧30记录与primary原字节保留。Product分支及RC4冻结规则未Push/Merge。mainprotectedfalse/effectiveRules[]，未观察到匹配Actions运行，CI UNKNOWN，不称通过。

最终只读项目当前Production target仍dpl_Enq3R1v2BezAHNh7G1mW6KYdj53g / b36c47e137693e067a7d26d40706df8f89610f29 / release / READY。无Productiondeploy/migration或手工DB写入。Diamond未连接/变更。V727仅发生已有授权正常退出/原卸载/失败安装及独立测试目录数据与编译副作用；没有实际rollback阶段、打印、鉴权/POS/PrintChild恢复、商户配置或订单/付款/库存变更。10:51云端仍异机Owner/epoch1/stateVersion4744/V3_ACTIVE/7PENDING，物理结果UNKNOWN，不领取/回报/清理/重放。

Obsidian真实Vault已追加本轮里程碑；最终Gate证据另追加。正式签名/CommercialRelease、真实普通账户/双屏完整FIELD、FRONT USB/KITCHEN TCP实体打印、完整升级/回滚与商业READY均未完成。

## 两项独立Founder决定，一次呈交

1. 本人正式签认19f8/4078/14b精确0.3.0-rc.4/current-user/非提权/INTERNAL TEST ONLY冻结后继，允许仅8规则路径受控登记main，再运行原完整构建流程。详RC4-FROZEN-SUCCESSOR-SIGNING-REQUEST.md。WorkflowV2§6本人新候选签认不能继承或代签。
2. 批准manifest8d8c/sourcebinding93f所列一次性工具四阶段，仅在每步真实读回证明后推进，最终只退役该已完成回滚旧事务4值。详native-partial-rollback/V727-EXACT-PARTIAL-ROLLBACK-ACTION-REQUEST.md。AGENTS§3/WorkflowV1§6.1–6.2受控新动作，既有RC3运行写入许可不覆盖Pending退役，第一项签认也不隐含第二项。

取得两项明确决定后才依既有流程继续；任何新增安全边界、真实生产权限或商业发布仍独立处理，不将本次批准泛化。当前安全停止，无工具phase/完整RC4/真实打印/商业发布。
