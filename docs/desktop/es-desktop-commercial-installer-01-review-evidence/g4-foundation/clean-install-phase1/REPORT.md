# E-Shop Desktop RC1：全新商户单包安装与0.4.7能力对照

**当前结论：V727全新安装FAIL。RC1已包含新的激活、授权和POS启动会话链路，但单包首次安装尚未收口，不能宣布已完整替代0.4.7。第二阶段未启动。**

本报告遵循Founder最新要求：使用V727现有Windows账户；不新建账户，不改UAC/远程服务/系统权限；优先全新安装。旧版本升级、迁移、卸载、回滚和实体打印不作为本阶段前置。对0.4.7只做实际安装包和源码只读核验，未执行或嵌套旧安装器。发现缺口后先报告差异与最小整合方向，尚未修改产品源码。

## 1. 唯一实际RC1产物

- 真实路径：`/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.1/E-Shop-Desktop-Setup-0.3.0-rc.1-win-x64.exe`
- 版本：0.3.0-rc.1；Windows x64/current-user；310660008字节。
- Installer SHA-256：`2730b85d0e19a496c31d84bf5c090d57e3f36fbf1528c2275c8d87a613b61022`。
- Product：9895dc64c7c2db2ef837bc35b7cbe7777c68e20f；实际Desktop Build：d3af480ea94dc96b73456dc21d84dc785e9557c4。原包保留，不覆盖、不修改。
- Desktop ASAR：05fa5f9b453242d6d5d01e99491526e2494c314f8fce3be150dea64435e9da68；x64 EXE：5ddd2074409bc36df62974aac17922e43dda2fb98e8f97b9ec42c9e74b566061。
- Provider0.1.0：源码7785be145d5259991038d17839d322e2694e338c；33源码/79完整打包文件匹配已签清单，实际内嵌76文件逐项匹配；完整产物映射SHA8a408f69e62a811ea4e8349148f46968c6519120e08e3f50bbd265ae00d1e3e1。
- Print Add-on0.1.0-commercial-rc.10：实施源码fadad0343ea5930c8dbce98da0a0f93c86909710；EXE SHA0ffe545b77813c2f13f9ccd497baa460d3fed445d2e7ecd48e80853635c0046b；ASAR SHAc3e19d94cba36c060deec41af0e48d0f726466b0dc984a48edc8e447f535c9e7。
- 完整来源/依赖/组件文件SHA：归档RC1-BUILD-MANIFEST.json、同级rc1-built/BUILD-PROVENANCE-v2.json与validator-successor/TECHNICAL-REPORT.json。来源中的兼容性sourceCommit和真实implementationCommit分别保留。

文件已完整封装、内部组件技术检查通过；原构建命令仍保留退出1/ADDON_INVALID_NSIS（旧Add-on专用检查器误判已批准预检安装器），没有改记PASS。只读Desktop专用检查工具保留原断言，经首轮FAIL纠正后16测试PASS、独立Codex复审PASS，仅资格化这个精确SHA的产物检查；不替代正式签名、发布或Windows验收。Windows读取实际签名=NotSigned，仅INTERNAL TEST ONLY。

## 2. 0.4.7实际包核验

只读源文件：`/Users/jason/Downloads/E-Shop-Network-Print-Verification-20260910/E-Shop-DianXiaoEr-Setup-0.4.7-x64.exe`。

实际82577944字节，SHA-256：`491183f2c65852af808107c1439b72591112aa14df6e24852977db6912abefa5`；ASAR SHA：4beac8f04234545a5fef2007dfc0254d2fd31eb65c296643a96a2634ef57ced0。实际package=eshop-desktop-prototype0.4.7，入口src/main/main.js。提取25文件，其中24源码文件匹配旧仓库提交56ac1ddc4a12693ebb951223e128494f49f565f3和aef8309e91808ac85c51b207a0f1b7a382ee890f。唯一Build Commit/Release记录仍UNKNOWN，不能把当前旧仓库HEADfa69915c冒充本包来源。

包描述虽然写“本地沙盒”，实际代码的正式打包模式只允许Cloud/HTTPS；本地backend仅显式开发模式。不能仅凭产品描述或版本号判断其真实能力。

## 3. 能力是否包含或等效替代

| 能力 | 实际0.4.7 | RC1实际源码/打包能力 | 当前判定 |
|---|---|---|---|
| 本机设备身份 | identity.js本机生成installationId/claimSecret/deviceSecret，原子落盘identity.json，损坏时fail closed | CredentialStore生成新installationId；DesktopDevice token用Electron safeStorage加密，启动先验证 | 初次设备身份已有独立替代；不是复制/迁移旧identity；V727端到端NOT VERIFIED |
| 门店绑定与授权 | ComputerBinding申请、OWNER审批、自绑定确认、Cloud状态检查 | ActivationApiClient走/api/desktop/activate和/auth/verify；门店码+合法OWNER PIN，设备/门店/订阅检查后才启动正式Runtime | 新商户激活有替代实现；审批/撤回/重申请等旧管理操作未逐项等价移植，不宣称完整旧工作流兼容 |
| Launch Ticket | 长期deviceSecret仅进header；申请一次性ecl_v1票据，fragment送/cashier/launch，再服务端consume | PosSessionBridge从main内Desktop凭据申请/api/pos-session/desktop，派生受限POS会话；同源员工窗口一次性交接并写既有POS存储 | 营业启动目的已有替代；派生POS会话可在有效期多次使用，不能称为旧一次性Launch Ticket的相同安全机制 |
| Desktop/POS启动 | Electron绑定管理UI；经同源校验后打开外部浏览器营业接力页 | 激活成功后启动员工/顾客窗口、IPC、Provider/V3；员工preload接收派生会话，Owner网页会话由现有服务端交换 | 有完整源码链，V727首次启动/登录入口因安装失败未验证 |
| Print Add-on身份 | 旧Addon明确依赖0.4.7 ComputerBinding identity | P3 managed settings-only走独立受管Print Child加密handoff与/api/desktop/print-child，不回退旧身份；受管child无权申请收银Launch Ticket | 受管打印身份有替代；保留P3边界，不能给print-only child补收银权限 |
| 安装与快捷入口 | 旧prototype注册及--admin入口 | 当前Addon安装helper仍要求旧0.4.7 desktop-binding快捷角色；Desktop尚未安装时先要求Addon全部4角色ready | **真实缺口，未等效收口**；新商户不应预装旧版来满足它 |
| 必要组件 | 旧绑定程序不等于当前统一Runtime包 | 单EXE包含Desktop、Provider与完整Addon副本 | 组件已打包；V727仅Addon部分落盘，整体安装FAIL，不要求商户手动补装Addon |
| USB/TCP、V3、双屏 | 旧绑定/外部浏览器路径不能代表新Runtime验收 | 当前V3 USB/TCP、Durable/Outbox、Owner/Lease/Fence、UNKNOWN、P1恢复及员工/顾客屏代码保留 | 本轮源码不变；新包实机行为未通过，不新增FIELD结论 |

RC1使用的激活、POS会话、OWNER PIN入口、Print Child与相关页面共14个服务端文件，与本任务已读回Production SHA b36c47e137693e067a7d26d40706df8f89610f29的Git对象相同，见两份SERVER-CONTRACT-PARITY JSON。这是记录部署提交的代码比对，不是本轮真实请求/激活/订阅或数据库运行验证；Production未改变。

## 4. V727真实安装过程

V727=PC-20260119FZUI/100.108.88.51，Windows10Pro18363原生x64。安装前24个精确Desktop/Addon/Owner注册项在HKLM/HKCU两个视图均不存在；已检查的相关程序/用户配置目录不存在；首次前置目录清单未使用Addon精确userdata拼写，不能扩称完整用户数据清理证明。事后该精确目录为空，相关凭据/状态文件不存在。包在Windows端大小、SHA、ProductVersion/FileVersion均匹配。

账户为现有内置Administrator SID500，实际shell/session1为HighIL。直接SSH/session0和借用shell token的早期探针失败1314，未启动安装器。随后使用Windows原生InteractiveToken临时任务，在当前真实console内从调用者自身token生成受限子进程。未改UAC、账户、ACL或系统权限；未伪造session/SID。独立子进程/观察者确认medium、Elevation0、UIAccess0、管理员deny-only、仅保留ChangeNotify、两个HKLM保护键写打开均拒绝后，才尝试安装。此覆盖是“现有SID500受限令牌”，标准用户/普通UAC过滤令牌仍NOT VERIFIED。

- 干净安装开始UTC：2026-11-23T03:10:58.3285523Z。
- 精确安装器/S/currentuser；安装器在suspended状态先核验真实token，通过后resume。
- 实际耗时30317ms；退出20；Addon前置安装未成功完成。Desktop未安装、Provider未落入正式安装路径、没有Desktop首次启动。
- 独立进程观察到外层Desktop安装器、Addon预检安装器及Addon helper均session1/medium/Elevation0。
- 失败现场保留：Addon程序与HKCU注册已落盘；Desktop PendingVersion/PendingMode/PendingInstallerSha256存在，未伪造Managed/Version成功标记。没有删除或重装掩盖失败。
- 后续精确EXE/ASAR pin的快捷入口维护诊断捕获到9次GPU子进程启动error_code49，随后Chromium FATAL Goodbye；Programs KnownFolder存在。该诊断会尝试维护本产品快捷入口，属于已授权的有界维护，不是只读。
- 诊断记录finished=true、316ms，但helper exitCode=null；保持UNKNOWN。控制器ChildExit0和任务0不能代替helper成功，父脚本最终返回失败。
- Chromium[原始枚举源码](https://chromium.googlesource.com/chromium/src/+/6240fbaf13cc1c414162e13953df49b0f0fd6b23/sandbox/win/src/sandbox_types.h)将sandbox结果49定义为无法创建受限令牌。只支持“该诊断出现子进程沙箱启动失败”；未证明GPU硬件故障，也未证明原安装失败就是同一原因，更不能泛化为标准用户必然失败。未使用--no-sandbox/关闭GPU沙箱/权限扩大来获得PASS。
- 最终三个临时任务均不存在，没有E-Shop测试进程；Desktop目录和数据目录不存在；Addon目录和空用户数据目录保留。没有强杀已resume的安装器或helper。

## 5. 已证实源码缺口与最小整合方向

**L3缺口A：旧Desktop绑定入口与安装顺序耦合。** Addon main.ts要求cashier/manage/desktop-binding/uninstall四角色全部ready，而desktop-binding只认可prototype GUID1acbd…、0.4.7、eshop-desktop-prototype及E-Shop 店小二.exe。全新机器没有它，而且统一安装器在安装Desktop前就要求Addon全角色ready。因此即使解决GPU启动问题，干净安装仍无法按此源码闭环。独立审查确认这是能力阻断；并未将其冒充本次退出20的已证实直接原因。

最小方向：保留单安装器；将“依赖落盘/可维护预检”和“安装后完整入口验收”作为明确的先后阶段。先执行非提权Addon前置准备，不能提前宣布完整ready；Desktop落盘且真实注册/EXE/ASAR可验证后，完成指向新Desktop激活入口的绑定/管理快捷契约，再执行完整最终验收才返回整体成功。保留独立legacy入口/历史归属解析，不全局替换旧GUID、伪造0.4.7注册或直接跳过第四角色。新Desktop自己的PIN/安全存储/POS会话/P3身份链复用现有实现，不嵌套旧安装器、不复制旧身份。

**L3缺口B：安装后卸载器名称契约错误。** Desktop NSIS预期Uninstall-E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.10-x64.exe；真正安装的文件和HKCU UninstallString是Uninstall E-Shop-Network-Print-Addon.exe。导出的构建清单文件名不是安装后文件名。即使前置helper通过，后续生命周期/恢复核验仍会拒绝。最小方向是精确对齐实际安装命令、文件名、路径、版本和注册证明，保留当前用户/Owner/进程/安全退出/错误恢复检查，不能重命名现场文件骗过守卫。

**环境限制C：Chromium子进程在本次自定义受限令牌上下文失败。** 保持沙箱与不提权要求，独立定位合法同账户非提权上下文；不把任意关闭沙箱开关作为修复。实际标准用户未测试。旧0.4.7也不能作为绕过该环境问题的启动器。

以上是待审阅最小整合方向，未实施产品修复。实际修改会改变Addon43路径授权映射、Desktop安装器和Foundation精确源/组件绑定，必须产生自己的测试、独立审查与适用签认，不能继承旧精确签名来构建新字节。Workflow V2 §6：“新L3冻结后继须取得绑定该候选的本人正式签认，旧签认不可承继。”本报告未把工程自主许可伪装成未来SHA的个人签认。

当前NSIS配置oneClick=false（有界面向导），/S用于本次自动化尝试。本轮按Founder明确的“一个包、不预装旧版/Addon”目标审计；若还要求普通交互零步骤，需要在后继封装元数据中明确，不能将现有向导标为已实现零点击。合法商户激活授权始终保留。

## 6. 阶段一结果与安全状态

| 验收项 | 结果 |
|---|---|
| 完整RC1文件/组件来源/SHA | 已生成、可追溯；INTERNAL TEST ONLY |
| V727非提权全新安装 | **FAIL，退出20，30.317秒** |
| Desktop首次启动/登录或初始配置入口 | NOT RUN |
| Provider | 已打包；未完成安装/启动 |
| Addon | 已部分安装；helper失败，完整ready未成立 |
| 未配置打印机时Desktop正常运行 | NOT VERIFIED，不能从源码或未运行推断PASS |
| 未携带商户身份/配置 | 打包文件清单未含credential/identity/config用户数据；现场相关身份/handoff/profile均不存在，仅做存在性核验未读密钥。中文旧身份路径以UTF16重查为准，早期代码页误读保留 |
| 进入模拟新店开业 | **NO**，第一阶段未通过 |

59专项PASS、完整Desktop642PASS/9FAIL/1SKIP、Provider21PASS/5WindowsSKIP保留；本轮只复用同字节激活/POS桥/P3相关已有测试，不重标为实机PASS。当前阶段安装/诊断/产物检查工具获独立Codex限定复审，不冒称Claude。产品安装能力审查为FAIL。Runtime/NSIS86文件相对Product9895逐字节不变；未改变V3冻结语义、P1/P3、Diamond或Production。当前签认仅RC1 INTERNAL TEST ONLY，NotSigned，未正式Release、无商户交付、无FIELD VERIFIED/Commercial READY/CLOSED。

本轮只新增精确Founder签认治理文件的受控main登记（main55b7dfff…，独立审查PASS），没有产品分支merge/push、部署、migration或正式Release。企业记录更新至真实Obsidian进度日志，保持“未完成”。

证据索引：本目录原始JSON/log/只读工具源码副本；RAW-SHA256.json为原始收集批次；后续REPORT/审查/检查清单另有最终SHA清单。相邻rc1-built保留早期未执行检查点，若与本报告状态不同，以本报告及实际执行JSON为准。
