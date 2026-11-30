# ES-REMOTE-SETUP-V2-01 · v2 候选设计及实施边界

## Governance

Governed by ES-CONST-001、ES-STRAT-001、ES-ENG-001、ES-GOV-001、当前 AGENTS 和 Founder-Gated Workflow V2（含 V1）。状态：IMPLEMENTED / NOT ACCEPTED / NOT FROZEN，待精确候选独审。

## Readiness / Authorization

目标与授权来源为本任务 Founder 原文：“先核验交接材料和原包基线，然后直接开始授权范围内的开发”；允许基线核验、最小设计、源码、自动测试、故障模拟、候选包及审查交接。不含 main merge、push/PR、部署、生产 migration、正式发布或现有健康设备上的危险测试。L3：安装包、安全边界和回滚。不存在 80–90% 准入 shortcut。

隔离分支 `codex/es-remote-setup-v2-01`，起点/main `c73d7c8922a65b5fadbb0ccf720deddeb42ed706`；Production `8df770088ef130ddf8d2d09adcc02566e5c77523`，部署 `dpl_849ENxujP48UurdcnVCCEXfGtP72` READY；STRICT ancestor YES、CLEAN、Safe Base YES。docs-only exception 未使用。本包独立于 E-Shop 业务和生产发布树。

原交接 manifest 82/82 条校验 PASS。原 ZIP SHA256 `98a2f7c85ef387c03d611757d88fb2a447f638a7659108090f80349be100c3ba`，5 个解包源文件逐字节一致。旧包来源 Git SHA / SemVer 缺失，保留 UNKNOWN，不能据旧设备 CLOSED 推定新版 FIELD 或发布。源码按精确 digest 导入，不声称已在 main。

## 最小方案与复用

旧 Core、SID ACL、路径安全、签名/哈希固定 MSI、防火墙写入/有效策略检查、UTF8 JSON 保留，v3 key merge 保留全部旧行及选项。只替换旧总入口的阶段顺序，加入服务发现、结构化状态及短 `-File` SYSTEM 恢复。没有业务状态源、第二控制平面、新服务或依赖。保护业务、数据库、CI、生产、冻结资产、现有主机身份；新文件路径不命中 Scope forbidden，repo Freeze/Acceptance 与真实 Vault 冻结路径检索无相关记录。

## 模块和执行链

- Core：纯 IPv4/SSH/key/JSON 策略；无机器写操作。
- Windows：复用 OS adapter、前置条件、签名与状态读取、安全报告。
- Transaction：备份/摘要、真实 SYSTEM readiness 及任务注册读回、窄范围远程确认。
- Recovery：保护目录内自包含一次性脚本，核对机器 UUID、路径、ACL、SHA；串行恢复。
- Entry：Install/Repair 同一收敛顺序；Diagnose 在首个写入前返回。
- verify-remote.py：批准管理机上独立主机指纹核对、新会话、命令、仅公钥、转发拒绝，显式 `--confirm` 后才记录 SSH 确认。

流程：管理员/原生 PS → OpenSSH 与 AnyDesk前置条件 → 活动 SSH 会话安全停止 → 安全底线 → 缺失 TS 的固定 MSI → 首次授权/超时可续 → tailnet/peer/路由偏好检查 → 完整持久规则 → 真实默认/专用配置和有效 key 路径 → 候选全账户 Match 验证 → 备份/任务/SYSTEM readiness → key/ACL/config → 语法/有效/服务/监听/连续性 → 禁用旧 SetupLock → 本机报告 → 新 SSH远程确认 → 删除一次性任务。

## 安全不变量

只允许管理 Mac IPv4 与目标 Tailscale IPv4 组合的 TCP22；所有 IPv6 SSH 拒绝。两条独立 Block 不依赖 Tailscale 自动 Allow 的来源范围。peer host-service 隔离保留 manager/MagicDNS 例外，不是 tailnet 原生 Taildrop/peerAPI/TSMP 的全局隔离证明。不编辑自动 Tailscale 规则或全局 ACL。强权限 shell 不是沙箱。

实际 SSH 服务可为默认或旧包专用；不改服务 PathName，不猜管理员 key 文件。不支持的 Include/服务参数/路径/GPO/认证模型安全停止。启用本机公钥、密码/交互 off、DisableForwarding yes。公钥不替换现有行；重复执行无新规则名或重复 key。

## 事务和恢复语义

登录等待不写 SSH 配置或切换 sshd，但保留预置的自有安全底线。Tailscale安装、授权及必要 unattended/startup 属环境准备，失败不自动卸载/注销。

每次 SSH 激活前备份配置、key 原字节与 ACL、服务状态，机器/事务/恢复代码摘要绑定；先实际 SYSTEM Ready，再读回到期任务后才写 SSH。激活和确认与恢复用同一系统 mutex 防竞态。15 分钟内未确认或激活失败走完整 SSH 恢复；恢复失败不记通过，保持备份及重试任务。恢复只重建原 SSH，保留 firewall 安全底线和主机新身份；不把历史广泛 Allow 或 SetupLock 重新开放/启用。安全规则撤销单独授权。

任务只负责一次事务到期恢复，成功或确认后删除；不是 watchdog 或周期后台管理。Windows关闭/休眠/Task Scheduler故障仍可能使恢复延后或失败，必须 FIELD 故障注入；任何软件恢复不能代替本机/AnyDesk保底通道。

## 验证及剩余门槛

原始输出在 review-evidence。纯函数/实际 adapter mock、真实临时文件的恢复函数模拟、登录超时/续装和源语法已验证。目标 PS5.1 内存纯函数/全部 mock 防火墙 516 项通过；另在随机 TEMP 目录执行 7 项真实原子写入、NTFS SID ACL、字节/SDDL 恢复测试，服务操作全部 mock，目录已清理，真实 SSH／防火墙／服务配置未改变。安装、实际服务/ACL/SYSTEM、真实网络拒绝、重启和完整恢复现场尚未执行。

不修改现有正常 Windows设备进行危险测试。候选无正式发布资格，待 Claude 精确候选独审与 Founder 统一 FIELD。
