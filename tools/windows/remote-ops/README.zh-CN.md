# E-Shop Remote Setup v2.0 候选版

状态：开发候选，须经 Claude 独立审查及统一 FIELD。不是正式发布。仅用于 Founder 批准的同一管理域；管理来源为 `100.90.209.71`，tailnet 为 `tail87a6cf.ts.net`。不把主机防火墙等同商户间完整隔离。

## 三个入口

先把整个 ZIP 解压到本地目录。Founder 提前独立安装 OpenSSH Server 和 AnyDesk，并使 AnyDesk 服务运行、自动启动。保留本机管理员账户。

- **Install.cmd**：双击，允许 UAC。检查前置条件，安装缺失的 Tailscale，必要时完成浏览器登录，配置 SSH 和安全规则。
- **Repair.cmd**：同一收敛流程。登录超时、MSI 要求重启、旧安装中断后继续；不会重装或升级 OpenSSH／AnyDesk。已武装的安装会提示等待远程确认，截止后先恢复再续装。
- **Diagnose.cmd**：管理员只读诊断，JSON 显示在窗口。不会写文件、安装、启动/停止服务、改 ACL、防火墙或 Tailscale。可自行复制窗口中的公开报告；不提供私钥。

Tailscale 登录最多等待 10 分钟。超时状态为 `WAITING_TAILSCALE_LOGIN`，SSH 配置／服务尚未改变，已有防护规则保留。账户授权完成后双击 Repair。MSI 返回 3010 时先重启，再 Repair。新设备不会创建额外 Windows 账户、索取密码、复制管理端私钥或修改全局 tailnet ACL。

## 本机通过与远程确认

本机通过输出 `LOCAL_PASS_REMOTE_PENDING`（退出码 2），公开信息保存在 `C:\ProgramData\EShop-RemoteOps\connection.txt`。把设备名、IPv4、SSH 用户名、ED25519 主机指纹、Transaction 和截止时间交给当前 Mac 的 Codex。不要发送 host 私钥或 Tailscale 状态文件。

安装会武装**一次性 SYSTEM 恢复任务**。15 分钟内须由批准 Mac 建立新 SSH 会话、校验设备身份及安全策略并确认。超时会恢复原 SSH 文件、ACL 和运行／启动状态，保留防护规则。未确认不等于成功；`LOCAL_PASS_REMOTE_PENDING` 不等于 FIELD VERIFIED。

Mac 上使用已有授权私钥，由 Codex 运行（替换尖括号）：

```sh
python3 verify-remote.py --host <IPv4> --user <SSH用户> --identity ~/.ssh/id_ed25519 --fingerprint 'SHA256:<Windows显示值>' --transaction tx-<ID> --computer <设备名> --confirm
```

指纹必须来自 Windows 显示的独立可信信息。工具先核对指纹，然后严格校验主机身份、公钥新会话、命令、仅公钥方法、转发拒绝；全部通过才执行窄范围确认。默认不传 `--confirm` 时仅验证。确认只记录 SSH 可用并移除本事务任务，其他 FIELD 场景仍待验。旧任务的通过记录不继承。

## 修复与保护行为

保留真实 sshd 的默认／旧包专用配置路径、主机密钥和全部原公钥行／选项，仅在有效 AuthorizedKeysFile 追加缺失公钥。使用 SID ACL，避免中文组名差异；明确禁用密码、交互认证和 SSH 全部转发。管理员 shell 仍是强权限，不是网络沙箱。

独立 `EShop-RemoteOps-*` 持久规则覆盖 TCP22 来源／目标的 IPv4 补集和所有 IPv6，保留 peer 隔离及 MagicDNS 例外。不编辑 Tailscale 自动规则、不关闭防火墙。旧 SetupLock 只在新安全规则和 SSH 检查全部通过后禁用，保留记录且不会重新启用。

在开工及激活前两次检查活动 SSH 会话，发现时安全停止，避免重启切断连接；请在本机或 AnyDesk 确认可以暂时关闭该 SSH 会话后重试。不会为通过检查主动断开现有会话。检查至服务重启仍存在很短的新会话竞态窗口，须在隔离 FIELD 评估；本候选不得在现有健康设备上直接执行。

## 备份、失败及回滚

每次运行的报告／原有自有防火墙快照位于 `run-*` 保护目录。SSH 事务目录 `tx-*` 保存原配置、公钥内容和 SDDL、服务快照、SHA256、SYSTEM 就绪证据、候选策略和恢复脚本；不备份／导出私有主机密钥。

激活异常立即恢复；断电、终端退出、未确认由一次性 SYSTEM 任务到期恢复，允许电池运行、延迟启动和失败重试。恢复失败不会记为通过；任务和备份保留，应通过本机控制台／AnyDesk处理。不要删除 pending、commit、快照或修改恢复任务来绕过状态。

恢复边界：完整恢复 **SSH** 原文件／ACL／服务状态；保留本次建立的来源／目标 Block 与 peer 安全底线，不自动回开 LAN／其他 peer，不启用无例外 SetupLock。Tailscale 安装／首次授权／自启／unattended 的必要设置保持，主机新生成密钥保持。原状态可能允许密码／转发，恢复后须由本机检查后再 Repair；不要把回滚当作已完成安全安装。需要撤销安全规则或卸载 Tailscale 是单独授权运维，不属于自动恢复。

## 当前兼容与限制

- Windows 10/11、本地管理员、Windows PowerShell 5.1，原包的 amd64/arm64/x86 Tailscale MSI 固定版本与 SHA256／官方签名校验。安装器不升级已有 Tailscale。
- 仅支持微软原生 `System32\OpenSSH\sshd.exe`、默认配置或原包专用配置；自定义服务账户、`-o`、多配置、活动 Include、自定义 AllowGroups／Deny 策略或不匹配的 AllowUsers、多个有效 key 文件、非标准 key 路径、Microsoft／Entra／域账户、非 ASCII 或含空格用户名均安全停止并保留，不自动接管。
- OpenSSH 必须支持配置专用 `-G -T -C`。不支持时拒绝修改；升级由 Founder 独立处理。
- GPO／防火墙关闭、本地规则禁用、IPsec block-override、未知或 inactive-only enforcement 均停止，不修改企业策略。
- 本候选尚未执行安装全流程、真实 SYSTEM 恢复、重启、独立未授权设备阻断及客户硬件 FIELD；自动化和只读测试不替代这些结果。详见 FIELD 清单和自动测试报告。

技术依据：[微软 OpenSSH 配置](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh-server-configuration)、[公钥 ACL](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh_keymanagement)、[防火墙 Block Override](https://learn.microsoft.com/en-us/powershell/module/netsecurity/set-netfirewallrule)、[Tailscale unattended](https://tailscale.com/docs/how-to/run-unattended)。
