# ES-DESKTOP-COMMERCIAL-INSTALLER-01 · G4 Current-User 源码候选报告

**状态：已实现限定源码候选 / 独立源码审查 UNKNOWN / 构建准入 BLOCKED。** 未构建、签名、发布或安装商业安装包。

## 1. 候选与修改范围

Product：`9895dc64c7c2db2ef837bc35b7cbe7777c68e20f`。直接 G3 Product：`e6da0c2870b65f07312d3286db4c172d74eef1f0`；开工 Evidence：`6230d40bbe6595e0eeb0744622a0fd66cc32887b`。继续原独立分支/worktree，开工干净。当前任务 L3；Founder G4 明确授权最小调整、测试、证据和本地提交，禁止设备安装/打印及外部写操作。

实际产品仅5个文件：

- `desktop/electron-builder.yml`：明确禁用 allowElevation、machine default、elevate helper，保留 perMachine:false、x64 和 AppData 保留。
- `desktop/build/installer.nsh`：原生 AMD64、非提权/非 inner instance、禁止 allusers 参数、显式 CurrentUser 上下文；在初始化/模式页/安装与卸载效果入口校验。HKLM Desktop/Add-on/owner 共5种键均查32/64视图；存在、空/部分记录、访问失败或无法确认均拒绝，只接受不存在状态，不覆盖/卸载/迁移。
- `desktop/build/current-user-mode.nsh`：通过既有 customHeader 晚期替换机器模式初始化，解决正常卸载中 initMultiUser 早于 customUnInit 可能提权的问题。保留既有 per-user 初始化，不修改 builder 模板。模式页强制走既有 current-user 分支；不声称上游模板中全部 UAC 字节消失，要求所有受支持入口不可达这些提权分支。
- `desktop/tests/windows-installer-current-user.test.ts`、`desktop/tests/windows-installer-user-recovery.test.ts`：新增安全边界验证，并修正测试解释器精确宏名边界，避免 customInstall 被新 customInstallMode 前缀误匹配；按真实 StdUtils 字符串 true/false 语义测试。

G3 确认后首个卸载段、配置保留、精确安装器 SHA/path/mode/version 恢复绑定和失败停止继续保留。all-users 及其完整 owner 写入/清理闭环已由 Founder G4 明确排除，不再作为本版应实现能力；遇到旧机器级安装只安全拒绝。

## 2. 独立源码审查

**UNKNOWN。** 一次全新 Claude CLI SOURCE 审查，覆盖 G3 新增安全差异及 G4 限定；无工具、无持久会话、不继承原对话、不修改候选。240.05秒超时，stdout/stderr均0，无 Reviewer Declaration 或有效结论。客户端已结束；未用116项测试 PASS 或历史P2接受代替源码 PASS。

同一精确独立 Markdown：`SOURCE-REVIEW-PACK.md`，104830bytes，SHA256 `b59fb8b6927871096d1ae20771673106397f0d64c413b7e36c1af7830fed1b28`。含完整当前源码、G3/G4源码差异及锁定 builder 必要上下文。Claude Desktop/Code 的绝对路径和只读审查提示位于 `CLAUDE-REVIEW-STATUS.md`。未收到人工审查结果，没有虚构新增审查发现。

## 3. 测试与不退化证据

| 检查 | 实际结果 |
| --- | --- |
| 安装器针对性回归 | **116/116 PASS**；含安装、取消、失败、部分恢复、重复操作、卸载与配置/Run保留；OS/plugin效果模拟，非 Windows FIELD |
| 完整 Desktop | **590 PASS /2 FAIL /1 SKIP，593 total**；干净 Product 执行 |
| 对照 G3 |558 PASS /2 FAIL /1 SKIP；失败身份和诊断一致，新增32项，无新增失败身份 |
| typecheck / JS compile |PASS；没有正式安装器构建 |
| NSIS dummy compile |安装/卸载2项PASS；新增模式钩子大小写/晚期宏替换编译证明PASS；均未执行，未引用可交付真实依赖，保留未使用夹具函数等警告 |
| V2 冻结不变量 |3/3 PASS |
| P1/P3与保护边界 |8项保护源码/测试+9项守卫哈希保持；desktop/src、整个e-shop-tray、app、lib、prisma 相对G3无diff |
| Golden Provider |providerSupervisor/namedPipeClient 两文件当前字节仍等于 Diamond Golden 源码ad4db0f476a574e7c60def0cca4fbfd624af181d |

完整套件复用校验过的缓存 Electron33.4.11，仅通过临时目录环境路径解析导入；运行时二进制未启动，依赖/锁文件未改。G3对照证据的源码、环境、依赖、守卫和可信main绑定核验后复用，未重复执行无变化的基线。

两项 Foundation 失败仍为 unique Desktop version source / exact authorized frozen-boundary successor，诊断为历史 main startup/Prisma/Payment/Scanner/cashier/customer/mobile 冻结组变化。**匹配既有最先失败的检查不等于G4新NSIS/config已获得冻结准入**；新精确签认仍独立待办，未放宽任何断言。

Root CORE 只读清单审计仍129个文件，对应104 CORE+24 INTEGRATION=128，遗漏 cashier-large-cart-query.test.cjs。沿用已提出的 PostgreSQL依赖→INTEGRATION24→25最小分类建议；未修改清单、未执行该数据库用例或宣称CORE通过。

USB/TCP、V3 Durable Ledger/Outbox、Owner/Lease/Fence、UNKNOWN防重复语义源码未变。非提权账户的 USB设备ACL、驱动/Provider权限和实际冷启动/恢复尚未实机验证；上述字节/测试证据不能替代实体出纸及终态FIELD证据。Diamond 运行环境未访问或改动。

## 4. V727 Windows x64 只读 Preflight

Founder 在本轮指定 V727 /100.108.88.51。设备目录与严格既有 SSH host-key 通道读回一致：PC-20260119FZUI，FUJITSU FARV04001Z，Windows10Pro10.0.18363，64位/CPUArchitecture9 AMD64。不是把历史记录当当前结果。

当前 SSH 查询和交互登录账户均为 Administrator，查询SID末尾500、令牌具备管理员权限；EnableLUA1、FilterAdministratorToken0。未指定/验证合适的非提权固定收银会话。精确 Desktop GUID 由锁定 builder 的UUIDv5规则计算并与实际库读回交叉验证：be247cb9-f9cd-575f-b032-177e26afd518。32/64视图共10个 Desktop/Add-on/owner 目标HKLM键均不存在且可读取；未发现匹配应用注册项/相关进程。

**业务隔离已由Founder确认**：2026-11-23回复“是，已退出营业并专用于隔离测试”，见FOUNDER-TARGET-ISOLATION-CONFIRMATION.md。这是用途隔离确认；不把没有进程/安装记录等同于非营业，不据此声称网络/快照/非提权会话技术条件已验证。首次查询返回编码无法本地解码；仅设置 PowerShell进程UTF8后只读重查。没有读取商户配置/密钥/交易数据库，没有创建账户、改UAC、配置/服务、快照、安装或打印。这里的“系统设置未改”不排除SSH/系统自身正常访问日志。

后续最小用例及安装前条件见 `WINDOWS-CURRENTUSER-MINIMUM-PLAN.md`。G4不授权安装，目标就绪也不能自动执行。准备或切换专用账户、快照、驱动及实际安装/打印如需状态变更，应各按后续明确授权处理。

## 5. 合法签名、可信构建及唯一安装包准入

**BLOCKED / 未构建。** 当前唯一绑定的是源码 Product，不是可交付安装包；版本仍0.2.0-pilot.2，没有新安装器文件名或SHA。NSIS/config/include文件SHA不是安装包SHA。

合法组织签名人/证书可用性UNKNOWN；未读取/输出证书私钥或凭据。现有正式构建源仍未配置合法签名路线和可信精确 Release Manifest；签名变量名未出现不证明组织没有证书。相关守卫保持原字节。

单安装器资源/合同仍指向原TEST ONLY RC.10；没有通过改名或改标志把它变为商业依赖。需按正式后继流程取得合法非TEST组件及完整来源/签名/Manifest绑定。精确冻结后继材料在 `FROZEN-SUCCESSOR-BINDING-DRAFT.md`，**DRAFT/INACTIVE**。`BUILD-ADMISSION-PLAN.md` 给出最小依赖顺序，不授权实施新的受控动作。

## 6. 下一项 Founder Gate 与安全停止点

current-user范围已由G4决定，无需再次批准同一范围或普通工程步骤。先取得有效 Claude 源码审查结论；只有实际PASS且必需证据满足，才进入绑定本Product及三个安装器构件哈希的正式冻结后继签认/构建准入。CORE/Foundation处置、合法signer/非TEST组件/Manifest仍按各自流程完成，不以本报告替代。

设备方面，V727 已退出营业、专用于隔离测试已获Founder明确确认；仍需指定/核验非提权固定收银账户及恢复条件。对精确签名候选的 Windows安装/覆盖/卸载/回滚，仍需Founder后续单独授权；本轮不申请绕过前置条件直接安装。

Git：本地Product9895dc64c7c2db2ef837bc35b7cbe7777c68e20f，证据后继单独记录。源码差异/保护哈希及Scope校验如附件；原始审查包/patch保留其必要空白，不在发出后静默改写。没有Push、main/release Merge、Deploy、Migration或Release。Diamond/Production未改；V727仅上述只读查询。Commercial READY / FIELD VERIFIED / CLOSED：均未声明。Obsidian同步未执行，仓库内仅技术证据。停止在构建准入前，等待Founder决策。

最终证据校验：产品diff空白校验PASS；Scope Guard 49路径PASS；产品5文件、保护17文件与Claude输入/输出绑定核验PASS。源码之后仅新增证据，未改变审查目标。独立审查仍UNKNOWN，未将这些校验视为SOURCE PASS。
