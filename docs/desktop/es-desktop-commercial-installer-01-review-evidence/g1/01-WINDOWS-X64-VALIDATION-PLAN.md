# G1 · Windows x64 环境与执行方案

状态：DRAFT / HOST NOT QUALIFIED / INSTALLATION NOT AUTHORIZED。2026-11-22 06:19:22 UTC 只读清单。Product `37eb28fdbc9fcd483aa7aea1b8c9fbd9cf47cf99`；前轮证据 `46cd44f479be7dad5b062060815022dde3abd770`。本轮未连接任何 Windows 节点、未启动 VM、未安装或打印。

## 已发现环境

| 身份 | 新鲜证据 | 资格结论 |
|---|---|---|
| 本机 Parallels Windows 11，UUID `932132fd-2d78-429c-ba3f-1f7565b365f2` | stopped；CPU type arm / mode64；A64 Windows ISO；桥接 Wi-Fi；共享 Desktop/Documents/Downloads | ARM64，非原生 x64；隔离条件不符，不能直接执行计划；未改变设置 |
| `DESKTOP-N39GSA4` | Tailscale Windows online；Vault 明确映射 Diamond | 营业保护目标，排除；无远程连接 |
| `PC-20260119FZUI` | Tailscale Windows online；仓库 FIELD 与 Vault 映射 V727，存在营业恢复记录 | 不视为闲置测试机；架构、当日用途、隔离均未新核验，排除自动测试 |
| `PC-202510221653` | Tailscale Windows online；本轮 repo/Vault 精确主机名检索无映射 | 用途、负责人、架构、授权管理通道、隔离 UNKNOWN；仅候选线索，不连接、不安装 |
| `DESKTOP-E475FJ4` | Tailscale Windows offline；Vault 有真实 FIELD 设备记录 | 当前不可用；非营业/x64/隔离 UNKNOWN，不重用旧 FIELD 授权 |
| GitHub `desktop-windows-build` 的 `windows-latest` | 已有工作流配置事实 | 可考虑临时构建/安装实验；不是已分配主机，不替代交互用户、USB、顾客屏 FIELD；未 dispatch |

本机另有 stopped Ubuntu ARM64，不适用。Tailscale online 只证明清单在线状态，不证明可登录、非营业或可测试。没有发现**已经满足条件**的非营业 Windows x64 目标；这不是断言所有组织资源均不存在。没有网络扫描、端口探测、凭据尝试或购买资源。

## 目标资格与动作确认（安装前）

Founder 指定非营业目标及负责人后，先在既有授权管理渠道读取 hostname、Windows build、OS/CPU architecture、用户 SID/会话、安装 hive/路径、活动 Desktop/Provider/Add-on/installer、打印机、磁盘、共享目录、网络路由与备份能力。可用只读 PowerShell：

```powershell
hostname
Get-CimInstance Win32_OperatingSystem | Select-Object Caption,Version,BuildNumber,OSArchitecture
Get-CimInstance Win32_Processor | Select-Object Name,Architecture
whoami /user
Get-Process | Where-Object ProcessName -Match 'E-Shop|provider|installer|setup'
Get-Printer | Select-Object Name,DriverName,PortName
```

资格门槛：原生 AMD64/x64（不可用 ARM64 的 x64 仿真替代）；非营业、无真实门店身份/订单；专用本地普通用户与管理员账户；无共享商户 AppData/凭据；生产域名、LAN 打印机与营业子网不可达。仅在签名验证阶段允许经批准 TSA/证书链服务；初始安装生命周期可离线。正式身份与云合同测试仅连接已经批准的非生产目标；当前该目标可用性 UNKNOWN，不创建库/租户、不修改生产地址来绕过验证。

读回目标身份、隔离、基线状态和下列动作矩阵后，向 Founder 提交目标绑定的安装测试确认。**G1 不允许开始安装、修改隔离设置、创建账户/快照、重启或触发打印。**

## 获确认后按顺序执行的矩阵

每个用例从可恢复的独立干净镜像开始，记录镜像/快照 ID；状态修改仅在后续明确批准范围内进行。包必须来自同一封存商业候选，先在 Windows 计算 SHA-256，验证真实发布者/时间戳/签名链及 NSIS 外层和内嵌卸载器 CRC，再运行。不能拿现有 TEST ONLY 包代替该候选。

| 用例 | 操作与必须保留的证据 |
|---|---|
| 干净安装 | 普通用户 current-user、同用户提升的 all-users 各一镜像；选择路径含空格；记录 HKCU/HKLM、路径、卸载器、快捷方式、自动启动、单一 Desktop/Provider/Add-on |
| 覆盖升级 | 在测试机从合法前驱安装并生成该测试机自己的配置；同版/跨版、HKCU→HKCU、HKLM→HKLM；配置升级前后逐文件哈希、身份仍属于该测试主体、无重复实例 |
| 冲突拒绝 | 双 hive、残缺注册、不匹配路径/模式、current-user↔all-users 越界；要求安全拒绝，原配置/注册不被半修改 |
| UAC 跨账户 | 分别原管理员、普通用户使用另一管理员凭据提升；检验 Desktop 与 per-user Add-on 实际 SID/AppData/快捷方式归属；若错误用户上下文，必须拒绝，不能靠搬运 DPAPI 配置解决 |
| 卸载/保留 | 先正常退出；卸载及升级 handoff 不强杀；用户配置保持、无他人 autorun 被删、进程与安装注册符合预期；验证嵌套卸载器 CRC |
| 回滚 | 固定已验证前驱包 SHA，正常退出后走受支持安装流程；恢复同测试账户备份；若配置不兼容则回到封存镜像，不覆盖身份文件；旧程序须能读取旧配置且不处理未知任务；若安装器拒绝降级或缺少受支持恢复流程，记录回滚BLOCKED，不绕过版本守卫；镜像还原不计为安装器回滚PASS |
| Provider | 原生 named pipe 冷启动、5s ENOENT 预算、取消、晚到事件、一次启动；测 EBUSY/PIPE_CLOSED 等失败的安全停止与人工恢复，不擅自扩大重试错误集 |
| Print Child | 同用户真实 DPAPI round-trip；异用户拒绝；重复消费/过期/损坏/跨门店/撤销拒绝；低配冷启动与 AV 延迟测量覆盖 60s handoff 窗口；不得放宽认证 |

真实 USB FRONT、TCP FRONT/KITCHEN、断线/冷启动/UNKNOWN 防重复、收银与顾客屏另列设备 FIELD：需要专用打印机、测试业务主体、明确真实出纸授权及真人纸样+终态证据。安装实验/模拟器 PASS 不转移为 FIELD VERIFIED；UNKNOWN 停止重放。

回滚用 Golden installer SHA `275c5d87ce1a4912b5b8b309834f98953219b369642a41ab8015a49ae715b994` 仅为已知基准。本轮本地 E-Shop-FIELD 目录仅发现旧统一包，未取得 Golden 原始安装文件的新鲜可用性证明；合法前驱包保全是安装测试前条件。绝不从 Diamond 复制配置或身份。
