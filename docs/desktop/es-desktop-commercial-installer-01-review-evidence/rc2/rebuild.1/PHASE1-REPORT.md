# RC2 rebuild.1 第一阶段全新安装验收报告

2026-11-23；任务 ES-DESKTOP-COMMERCIAL-INSTALLER-01。L3 安装器限定修复、内部测试构建及 V727 隔离验证。第一阶段有限 PASS；不构成商业发布、FIELD VERIFIED 或 CLOSED。

## 候选及可信来源

完整安装包：`/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.2/rebuild.1/E-Shop-Desktop-Setup-0.3.0-rc.2-win-x64.exe`

版本0.3.0-rc.2；buildRevision=rebuild.1；310,662,314 bytes。

SHA-256：`f9a198ec7e8302e4b93cc5b3672a1ef2d38a9e2026d4eb4ca55d6ba490cc5990`。

| 绑定 | 实际值 |
|---|---|
| Product | 3323419217cccd614a40b01976dbf6b27f29c6fe |
| Build | 049105f5faaa98361726583082c10dff44f25c0e |
| 精确冻结后继 source | 7d51667f3ebe81f3878d14ab9d16f6585bb8db13 |
| 精确规则可信 main | e79ac5b6d76445063850b63a6752df13b1c258a3 |
| Provider | 0.1.0 / 7785be145d5259991038d17839d322e2694e338c |
| Add-on | 0.1.0-commercial-rc.11 / f06fd26cb2075accb92d5e1e664dfd89e840b74e |
| Add-on compatibility contract | e4563bbf0dd0e61606dcd6bcb37cc83862abdb30（非实际构建源码） |
| Add-on installer SHA | f2a38860b570e9be7b6ddc9357310cfb4727a83ea43cf1bc135c24dd6f22c25b |
| Add-on build manifest SHA | 49ca5ced8bd676539a6b32f9814391b2b9bbb1c9d8dfd2dbc1283873596c5947 |
| Desktop installed EXE SHA | c5e7504cbd7e6d33a3e9b8fcd1939b655c9404034c13bf534146f72d687a1a59 |
| Desktop installed ASAR SHA | 602b483e61ec15c61a11bb17b73a75bc444417398d893fd33009b10e41a33184 |
| Add-on installed EXE SHA | fc66094cad38881685da3d3847af86ec6a15734d496daf5e8ebf7627d16bd639 |
| Add-on installed ASAR SHA | cbe672c9f245dd77b2d3a1d7a0cb8753f0a64494be65293d6c7e7e6fcc6fdebb |

完整 Build Manifest、三份 dependency lock SHA、Provider33源码/76嵌入文件映射及来源79产物映射、实际77项 Add-on 产物核验记录见归档及本目录 JSON。Provider 固定源码重新构建，33/79逐字匹配；76个实际安装文件路径集合及 SHA 全部匹配。另记录两个原生卸载器 SHA：Desktop a92d67758867db93583182b85fd6f3056a572bd644ab59e8a1dc999eb7fcec11（现场观测，尚无独立预期 pin），Add-on873a15a3f9e33ecd1199ad2288ed3d0cdf5b43bb17251f8c2dc6983b61fa0764（与实际构建 manifest 比对通过）。不能把六项现场哈希都称为独立预期比对。

Desktop实际启动 Electron33.4.11。Add-on构建recipe Electron44.3.0；原manifest的runtimeVersionVerified=false保留，没有将类型定义33.4.11误作运行时版本。

## 实际修复与原失败保全

首个 RC2 完整包 ccbe2ebd122078ec4d900f7d7c97099133ee4e94842974b319303e17cec4205a 原位保留；V727 F原生安装Exit34/83.228s，Desktop未安装。真实 Add-on 把入口写入“店小二\管理与维护”，外层NSIS三处检查少一层。Product332只纠正这三处路径及其测试，并新增执行真实 shortcutManager/ShortcutLifecycle 的跨组件合同测试。先RED2FAIL，再GREEN93PASS；没有移除检查或修改Owner/身份/失败时序。

原H卸载Exit0，但10秒内目录仍存在，记录FAILED_OR_UNKNOWN，不改写为成功。后续只读证实目录已消失；H2绑定原始结果与备份SHA，未重跑卸载、不删除目录，仅原子保留无身份/打印状态的本次测试userdata并清理精确CCBE Pending叶子，326ms后cleanBaselineVerified=true，任务删除读回通过。

截图G原480×620发生验证器DPI裁切；G2只暂时改变截图进程自己的线程DPI上下文并finally恢复，捕获720×930完整自有窗口，不改产品或系统显示设置。两图及原日志均保留。

## V727 原生验收

V727/100.108.88.51/PC-20260119FZUI，Windows10Pro10.0.18363 AMD64，已由Founder确认退出营业并专用于测试。使用既有Administrator/SID500/console1；未新建账户、改UAC、开RDP或增系统权限。当前Explorer为高权限；经精确获批并审查的私有受限token启动验证进程。实际控制器/安装器/应用主进程均Medium/elev0，管理员deny-only，仅ChangeNotify保留，HKLM双视图写请求被拒绝。真实普通非管理员账户场景仍NOT VERIFIED，不能混称完整标准账户验收。

| 第一阶段项目 | 实际结果 |
|---|---|
| 全新安装 | PASS，I以 `/S /currentuser` 原生Exit0，162010ms，2026-11-23T05:20:01.5868362Z开始 |
| 无旧0.4.7 | PASS，JIT确认旧程序目录/登记及已列明身份文件缺失；未安装或嵌套执行旧包 |
| 单包组件完整性 | PASS，Desktop、Provider、Add-on全部安装，无单独预装组件 |
| current-user/非提权 | PASS，实际令牌、HKCU登记及HKLM缺失读回；固定当前账户适用 |
| 最终配置入口 | PASS，Pending清除/Managed完成、四个快捷方式目标及参数核对 |
| Desktop首次启动 | PASS，显式无参启动PID4808，app.start/app.ready/config.loaded/activation-window.created四条info，无已记录error |
| PIN激活入口 | PASS_ENTRY_VISIBLE，两空输入框、激活及退出按钮完整可见；没有输入或提交PIN |
| 无打印机 | PASS_LIMITED，未激活入口正常，未配置profile，无Provider/Add-on resident；激活后收银路径未验 |
| 无跨商户身份残留 | PASS_LIMITED，安装前相关目录/注册缺失，首次配置storeCode为空，新本地installation文件，无credential/handoff/打印状态；未读写真实商户数据 |
| 安全运行 | 主进程Medium，rendererUntrusted；无no-sandbox/disable-gpu-sandbox标志；自有窗口截图，未点击输入 |

当前截图有横/竖滚动条；关键入口完整可见，不代表所有DPI/分辨率布局验收。Provider已安装且逐文件核验，但未激活前不应启动；Add-on完成安装与入口验收，未启动常驻打印Runtime。不得将这个有意的授权门禁状态写作Provider/USB/TCP运行FIELD PASS。

## 测试、独立审查与剩余阻断

- 精确修复五suite224/224PASS，0FAIL/0SKIP；独立政策重跑131/131PASS，其中RC1 59、RC2 72含旧签认/旧源码拒绝。
- Product路径纠正独立93/93PASS；Foundation技术及实际Founder收据复核PASS；I/G/G2仪器源码、原生语法和原生证据审计limitedPASS。均为独立只读Codex审查，未冒称Claude结果。
- Desktop类型检查PASS、canonical完整构建exit0、精确Foundation准入PASS、完整NSIS组合检查PASS；未修改或绕过正式签名、正式Release Manifest与Scope Guard规则。
- 原全量Desktop新跑750项：738PASS/11FAIL/1SKIP。清洁状态仅重跑受影响Foundation15项：5PASS/9FAIL/1SKIP，确认两项dirty-tree前置失败消失；没有重跑全750后伪称绿。当前九项均在既有失败集合中，Phase1精确历史授权/冻结血统问题未豁免。
- Root CORE仍因cashier-large-cart-query未归入清单BLOCKED；相关CORE执行未PASS，未删除测试或放宽断言。
- main CI45116751663实际FAIL（Unit tests），未作绿色发布声称。独立源对象/本地构件fixture可移植性及Phase1问题仍为正式发布前阻断。
- P1/P3/冻结核心476文件相对原参考逐字不变；本次修正相对首个RC2构建的Desktop/Tray runtime改动0。通用USB/TCP、Ledger/Outbox、Owner/Lease/Fence、UNKNOWN、双屏和Provider冷启动恢复未重写；本次不宣称完成其新实机回归。
- 真实普通用户、新版本覆盖升级、取消卸载/完整Desktop卸载回滚、激活后POS/Provider、USB/TCP实体打印及异常恢复NOT VERIFIED或按第一阶段授权暂缓。H/H2仅证明本次已知失败Add-on部分回收，不替代完整产品回滚测试。

## 治理、外部动作与下一步

Founder本轮原始精确签认call_9c800de637da405aa0f740a9a2faf47e/item0已准确记录，绑定source7d516、payload7dc8…53e2、snapshot14b…a462。独立复核PASS后仅将八个获批规则/记录路径登记可信main（实际五文件变更）e79ac5b6；产品分支/NSIS/runtime未合入或推送。原有签名、正式Release Manifest、Phase1和拒绝检查保留；只增加精确内部候选来源绑定。此次FINAL/FROZEN商业状态未被自行宣布。

当前Production仍READY/b36c47e137693e067a7d26d40706df8f89610f29/release，deployment dpl_Enq3R1v2BezAHNh7G1mW6KYdj53g；无Production部署、数据库Migration或Diamond操作。Lineage CONTENT_SUBSET PASS（STRICT ancestry NO），仅来源证明，无生产/选择性发布授权。执行了获批的精确规则main登记及V727内部测试，其他外部状态未扩大。

签名状态UNSIGNED_INTERNAL_TEST_ONLY；Commercial Release/外部分发NO-GO，FIELD VERIFIED未声明，CLOSED未声明。失败包及RC1保留；修正版独立目录不覆盖历史。

可以进入第二阶段的隔离测试准备。实际注册/激活须使用明确隔离测试身份与测试环境；不得把默认Production URL下真实商户写入当作模拟。实体USB/TCP打印前仍需Founder确认测试设备及真人观察条件。正式商业Gate继续要求合法签名与可信Release Manifest、CORE/Foundation/CI准入、适用标准账户/升级回滚及真实设备验收和最终Founder商业发布批准。
