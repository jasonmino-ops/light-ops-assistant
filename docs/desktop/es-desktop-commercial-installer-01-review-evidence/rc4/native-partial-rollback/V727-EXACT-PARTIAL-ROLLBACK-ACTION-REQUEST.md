# 一次性 V727 精确 partial rollback 动作请求

**状态：待 Founder 明确批准，当前未执行任何 BEGIN/UPGRADE/UNINSTALL/RETIRE。** 不是产品功能、商户依赖或正式发布；不修改原安装器 exact-original 恢复守卫。

## 精确来源与目标

- Task：ES-DESKTOP-COMMERCIAL-INSTALLER-01。
- 源清单 SHA-256：`8d8c3a54e30ab5162f9db7fd973d197bb78ecbbf2b6f53c3620d6c4ef780bd42`。
- 工具内部审计 Source Binding：`93f62a9665986650a40d1082dd178de38a9307d92caadb441b501d759f08a5c7`；定义为清单所列core/native/map/两份既有C#及固定目标和原outerSHA的canonical JSON SHA，不是自授权凭据。调用包装器另由完整源清单封印。
- 仅 V727 / 100.108.88.51 / PC-20260119FZUI。
- SID：S-1-5-21-2940716421-1445443513-1004396770-500；既有Administrator账户；交互console1，实际新私有受限Medium令牌。真实普通账户仍NOT VERIFIED。
- 失败原outer：`e00b391db1a1561e0765985864901b6ed608b6fc742b71b13ebfcf7e5410166b`；原件保留。
- rc12部分组件：合法RC3组成；EXE/ASAR/uninstaller及全部73文件精确绑定，两版本map共146文件从可信归档独立复核。
- 修复维护组件：rc13 installer `84fd2606c4d176c6fe392fbd690994d08c302964d6331c066913df9b105124c2`，来自原可信builder，仅TEST ONLY。
- 固定任务目录：`C:\Users\Administrator\AppData\Local\E-Shop-RC4-Partial-Rollback-20261123`。实际动作前才暂存源码与该可信组件；先校验所有字节，拒绝未知既有内容/阶段证据，不覆盖失败记录。

## 请求一次批准的四个明确动作

每次仅显式选择一个Phase；没有自动串行、后台触发或自动重试。原生方法与实际Phase目前均未执行。源清单只是可审阅候选，批准后才可使用。

1. **BEGIN**：只读核对目标、令牌/真实shell账户、所有安装上下文、原outer、组件、四份加密身份、全部历史及无打印状态；建立create-only/hash-chain、固定Source Binding的自身审计。无组件或Pending变化。
2. **UPGRADE**：仅当原事务、已写intent及完整状态证明成立，通过rc13官方安装器 `/S /desktop-prerequisite` 更新部分Add-on，以正常 `--updated` 生命周期保留旧历史；不安装Desktop，不启动身份/打印Runtime。原Pending四项保持原值；核验完整rc13组件/登记/无运行进程及身份/历史保留。
3. **UNINSTALL**：复制已核验rc13官方卸载器到自身审计目录，使用正常 `/S /currentuser _?=固定Addon目录`，不嵌套旧0.4.7、不强杀。确认所有程序/登记/Run/新托管快捷方式消失，旧加密身份与完整原历史字节保留；原Pending仍保留。
4. **RETIRE**：仅在完整卸载/无进程、无端点/ledger/outbox/profile/journal、四身份原哈希、历史原字节和本工具UNINSTALLED审计均证明后，先写RETIRE_INTENT，再仅删除HKCU `Software\E-Shop\Desktop\NetworkPrintAddon` 下以下4个精确旧事务值（不删整个key、不触其他值）：PendingVersion、PendingDesktopPath、PendingMode、PendingInstallerSha256。每次写前重读全部前置及原值；完成后再验证和写COMPLETE。部分删除或UNKNOWN不追认成功、不盲重试。

该动作表示显式取消并退役已完全回滚的旧失败事务，**不把旧Pending版本/SHA改成新包，也不改变原守卫、自动接管或清理任何打印任务**。源码若无法证明状态则失败停止；不靠手工删marker使安装通过。

## 保全与停止条件

四文件精确原SHA：activation/installation.json aa6e857b...、credential.json1dc9ff0a...、metadata.json491af66f...、managed-print-child.bin fe786e30...；完整值在core源中。只哈希，不解密、复制给其他商户或写回。快捷方式events/备份/captured旧前缀全部原样保留，合法维护新增证据仅追加。所有结果及首轮失败、未知staging保留。

双视图HKLM安装/未知登记、不同SID/非当前shell、高权限或令牌检查失败、实际产品/旧新installer/NSIS进程、未知/混合组件、打印端点/待回报状态、身份/历史/Pending漂移、超时/非0退出、审计损坏/既有同phase证据均停止。无强杀、无账号/UAC/RDP/ExecutionPolicy改动。只复用此前已批准、字节未改的新私有token default DACL机制，不修改原token或系统/profileACL。

不鉴权、不创建POS Session、不恢复或重新绑定PrintChild、不连接/扫描/启用打印机、不销售、不打印、不领取/回报/清理/重放原7条PENDING，不写订单/付款/库存/商户配置。Diamond及Production不变。

## 证据与适用限制

独立Codex源码安全审查PASS（不是Claude）。PS5核心纯内存22/22PASS、实际journal回调仅新合成目录IO3/3PASS；包装器PS解析及未改C#编译PASS，无方法调用。A13/9、B18/4夹具失败原记录保留。**这些不是实际Medium回滚、安装成功或FIELD证据**；实际4Phase仍NOT RUN。

工具只解决隔离测试机这一个旧事务。新的完整RC4安装/门店验证仍需其独立Foundation精确本人签认、实际构建/检查及重新Preflight，不能由本动作批准自动替代。现有商户身份/POS正常运行写入沿用已批准范围，执行前仍须重新确认控制面/无待回报记录/独占窗口，不扩大Owner/Fence权限。

## 源文件清单

| 运行文件 | SHA-256 |
| --- | --- |
| parent.ps1 | `9d73a93f04073be62ee549fbdd19893bd0c455624e274f4f96a2038b574b0ed9` |
| broker.ps1 | `cb098ea302ec521d5644e94fa904f64eab0ab77ac232e2a8b1c9462372ce17cb` |
| child.ps1 | `7a622afc4ac2aa2446c581df6f67db44045d3302b64fbba16e0c4da925a37c6c` |
| core.ps1 | `6e1227b60fb8e5d99ee93504e7adcd45d0a713472471bb398c014ececccc42a6` |
| native.ps1 | `a8191f3b827cd33e32389f981556dc64d27655af5c6dee26fc747ded3d3e0040` |
| component-hashes.json | `49c4601bf46165ebfdeda827676b293757e343334c5f70425e5446f16ebae4fb` |
| harness.cs | `da20638cc8d26f65eff35b96831f2f5c768e9ffbec3350252483514b63f95842` |
| token-access.cs | `5bfc065a330f96fe914823d1d4f475d4fb146100c35e0ccc77874a5513240122` |

依据：AGENTS§3受控动作与Workflow V1§6.1–6.2；本工具只是精确源码候选，不自行产生权限。请将本请求与RC4冻结签认作为同一次Gate的两项独立决定，普通阶段读回不重复请求相同权限。
