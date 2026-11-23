# RC4 精确冻结后继签认材料

状态：独立源码/治理复审 PASS；279/279 Foundation 回归 PASS；receipt **PENDING_FOUNDER_SIGNATURE / formalApproval null**。尚未生成完整 Desktop RC4，不自行登记冻结规则。

- Task：ES-DESKTOP-COMMERCIAL-INSTALLER-01
- Product：b1998289ecd852f411d3e7acc5168385c8dbb5ba
- Exact frozen successor source：19f8b36edab7f9de5016631e98b6207e79dd0990
- Payload SHA-256：4078abdc9bf46652e5d732e389f503ea6ea4c77c6f1ebc8a153323b9decd2b12
- Frozen snapshot SHA-256：14b434860ab36968ef6935b0d07e48c1dbab897b3cddabf8ab08cd5a1448a462
- Input manifest SHA-256：daa61bcd930ccdd30cf05134a99c6dadbab607ed0f248a03be7b70bf1fca52cf
- 精确范围：0.3.0-rc.4 / Windows x64 / current-user / 非提权 / INTERNAL TEST ONLY。无商业发布、通用 RC 通道或 Product 分支合入。

## 待本人签认的动作

Workflow V2 §6：“新 L3 冻结后继须取得绑定该候选的本人正式签认，旧签认不可承继。”当前 RC3 签认不适用于本材料。请仅在本人正式签认后，按既有流程受控登记以下8路径到可信 main；执行者再读回来源和实际守卫，运行原 Desktop 完整构建命令，校验唯一完整 RC4 包。此材料本身不产生授权。

1. desktop/scripts/build-single-installer.mjs
2. desktop/scripts/release-foundation.mjs
3. desktop/scripts/rc4-foundation-policy.mjs
4. desktop/tests/rc3-foundation-policy.test.ts
5. desktop/tests/rc4-foundation-policy.test.ts
6. docs/desktop/es-desktop-commercial-installer-01-rc4-foundation.json
7. docs/desktop/es-desktop-commercial-installer-01-rc4-foundation-approval.json
8. docs/desktop/es-desktop-commercial-installer-01-rc4-foundation-build-inputs.json

## 精确差异与证据

只修复已确认的历史记录读取与维护参数缺陷：允许精确已闭合 RC2/RC3 托管 Desktop 快捷方式历史继续可读，保留原字节/备份/链与严格 live rc4 身份；拒绝旧 active/pending ownership、损坏归档和非字符串版本。cold/resident 共用 packaged/dev 严格维护参数校验，异常 resident 请求不退出、不启动身份恢复/打印。NSIS仅3处组件版本引用变化；原原始安装器 Pending 精确 SHA 归属语义保持。

P1/P3关键 desktop/src、e-shop-tray/src共101文件与11b268d4字节一致；12冻结组 snapshot未变。源代码独立审查由 Codex 新上下文完成（不是 Claude）。最终 Add-on全套748PASS/1既有SKIP/0FAIL；Desktop相关120PASS；shortcut97/Windowsreader29/maintenance62PASS；Foundation279PASS/0SKIP。原始9项Desktop历史失败、CORE清单阻断及此前环境失败记录保留，不称完整回归PASS。

## 已合法构建组件

- Add-on0.1.0-commercial-rc.13；实现/构建dc9124f75e3f59991d344b4eaa04f2cbf2586176（兼容sourceCommit字段e456不是实际实现）。
- InstallerSHA84fd2606c4d176c6fe392fbd690994d08c302964d6331c066913df9b105124c2；manifestSHA70a2148dc28ed6dca241858e3822f3c93463575883ced678244064a972b6b236。
- 原可信builder认可精确grant；可信main登记fcde7163ed48a76f4b73d4eaf26c743e8c660425仅增加该单条非Freeze授权，旧30条原字节不变；mapping acc9a6e5da9bfb43aded4d6ef4108b4c86d6224c9dd3688580801bb85ed23096。
- 归档 /Users/jason/E-Shop-Releases/desktop/0.3.0/rc.4/partial-add-on/，原checksum全部验证。
- Provider source7785be145d5259991038d17839d322e2694e338c；33源码/79可信产物绑定输入清单。原目录14无关旧输出未纳入。
- 正式签名/Commercial Release仍未配置或获批；仅unsigned INTERNAL TEST ONLY。

## V727 的独立现场边界

当前实际RC3安装FAIL/Exit20；Desktop不存在、rc12部分安装、Pending仍绑定原e00b。源代码及组件构建PASS不能代替现场恢复或PrintChild/POS/打印设置验证。

本次精确Product不新增通用回滚入口。一次性V727验证工具若用于退役该精确失败事务，须独立源码/模拟测试审查和精确受控动作授权；其来源与允许动作必须另外绑定，不能因本冻结签认就手工清Pending。它不是商户必装组件，也不嵌套旧0.4.7。工具独立源码复审、PS5核心22/22、实际journal隔离IO3/3和包装器解析/编译现已完成；实际各Phase仍NOT RUN。其源清单SHA8d8c3a54e30ab5162f9db7fd973d197bb78ecbbf2b6f53c3620d6c4ef780bd42，内部source binding93f62a9665986650a40d1082dd178de38a9307d92caadb441b501d759f08a5c7。须作为第二独立决定批准BEGIN/UPGRADE/UNINSTALL/RETIRE四个显式阶段；只在完成正常组件回滚、全量状态/身份/历史及自身审计证明后，退役HKCU同一旧事务的PendingVersion/PendingDesktopPath/PendingMode/PendingInstallerSha256四值。第一项冻结签认绝不隐含第二项动作许可。精确方案见native-partial-rollback/V727-EXACT-PARTIAL-ROLLBACK-ACTION-REQUEST.md。

Diamond及Production保持；无真实打印、订单/付款/库存或商户配置写入。FRONT USB/KITCHEN TCP实物FIELD、真实普通账户、完整升级/回滚与CommercialRelease均未验或未批准。
