# 下一台真实 Windows 电脑：最小安装与验收

交付状态：**RELEASE CANDIDATE READY / FIELD DEFERRED**。Founder 已暂停隔离 VM 计划；本轮不搭建环境、不注入故障、不修改现有健康设备。只在下一台获准接入的真实电脑首次使用时记录实际结果。本说明补充原 candidate.2 README，不改变安装器或原始审查结论。

## 1. 安装前

Founder **提前独立安装 OpenSSH Server 和 AnyDesk**，使 AnyDesk 服务运行且开机自动启动。安装包不下载、安装或升级它们。OpenSSH 需支持 `sshd -G -T -C`；不支持时由 Founder 独立处理，不能通过放宽检查继续。

使用现有本地 Windows 管理员账户、Windows PowerShell 5.1、受支持的 ASCII 用户名；保持供电和本机控制台／AnyDesk保底。批准 Mac、tailnet、公钥沿用既有授权：管理来源 `100.90.209.71`、`tail87a6cf.ts.net`，不适用于另一管理域。

包内包含三个 CMD 入口、全部 PowerShell模块、恢复脚本、远程验证工具、版本记录和 manifest；无需 npm、Node、Python 在 Windows 上运行安装。缺失 Tailscale 时由包下载固定官方 MSI并校验 SHA256与签名，需要网络；不含离线 MSI。Mac 远程验收工具使用已有 Python 3和OpenSSH客户端，不新增第三方依赖。

下载 `E-Shop-Remote-Setup-v2.0.0-candidate.2.zip` 后核对：

```powershell
Get-FileHash .\E-Shop-Remote-Setup-v2.0.0-candidate.2.zip -Algorithm SHA256
```

必须等于：

```text
1f1a8b967853b9a108e3a9ed207e411bbf0d792af5b06eec3d10055c79c46f6a
```

## 2. 一次安装／必要续装

将整个 ZIP 解压到本地目录，双击 **Install.cmd**，允许 UAC；按需完成 Tailscale 首次浏览器登录／设备授权。

登录超时后先完成授权，再双击 **Repair.cmd** 继续。安装器要求重启时按提示重启后 Repair；本轮不专门进行重启故障测试。已有活动SSH时停止安装，保留连接；不强制断开。遇到前置条件／GPO／自定义配置冲突，保留报告停止，不关闭防火墙或削弱认证。

**Diagnose.cmd** 随时提供只读 JSON；不安装、不改配置。只有 `LOCAL_PASS_REMOTE_PENDING` 表示本机检查通过、等待远程确认，退出码2不是最终成功。

## 3. 立即交给 Codex 完成新 SSH 确认

把 `C:\ProgramData\EShop-RemoteOps\connection.txt` 中的设备名、Tailscale IPv4、SSH 用户、公有 ED25519 主机指纹、Transaction 和截止时间交给批准 Mac 的 Codex，不发送私钥或 Tailscale状态文件。

**15分钟内**，由该 Mac 使用已有授权私钥运行包内 `verify-remote.py`：独立对照 Windows显示的指纹，校验新SSH公钥会话、设备身份、命令、仅publickey认证和转发拒绝，再以 `--confirm` 确认。超时未确认会按设计恢复原SSH文件/ACL/服务状态；不可将未确认当成成功。恢复仍需真实环境验证，AnyDesk／本机控制台应保持可用。

```sh
python3 verify-remote.py --host <IPv4> --user <SSH用户> --identity ~/.ssh/id_ed25519 --fingerprint 'SHA256:<Windows显示值>' --transaction tx-<ID> --computer <设备名> --confirm
```

## 4. 本次最小验收记录

保存以下实际结果及该 ZIP SHA256：

- Install／必要时Repair的结构化结果；新SSH公钥认证和远程命令成功，主机身份正确；确认完成且本事务到期任务已清理。
- Diagnose报告：实际公钥路径/Owner/DACL正确，密码及交互认证关闭、DisableForwarding生效；Codex核对自有持久规则和当前有效规则、SetupLock状态及原有隔离策略。
- Tailscale在线，AnyDesk和本机使用正常；只读Diagnose无配置改变。只记录本次确实观察到的范围。

不为这次候选交付专门执行非授权设备发包、Windows/Tailscale重启恢复或SSH故障注入。上述项目仍 **DEFERRED / NOT_TESTED**，不得由本次新SSH成功代替，也不得声明整体 FIELD VERIFIED、FINAL FROZEN 或 CLOSED。

## 已知风险与恢复边界

真实安装全流程、SYSTEM到期恢复、重启恢复、独立未授权设备阻断及激活期间新会话竞态尚未完成FIELD。固定单Mac拓扑；host-service隔离不包含Taildrop/peerAPI/TSMP。自定义服务/Include/账户策略或企业防火墙冲突会安全停止。

失败时保留受保护 `run-*` / `tx-*` 报告和备份，按原README从本机／AnyDesk处理。恢复只恢复原SSH字节、ACL和服务状态，保留独立防火墙安全底线、Tailscale准备状态和新主机身份；不要手工删除事务标记、重新启用无例外SetupLock或撤销安全规则。
