# v2 统一 FIELD 验收清单（全部 PENDING）

在 Claude 对精确候选审查 PASS、Founder 指定目标/批准窗口与风险操作后执行。目标记录 hostname、型号/UUID、Windows/PS/OpenSSH/TS版本、tailnet/IP、候选 ZIP SHA、现场负责人、AnyDesk保底、供电与回滚时间。不得借旧任务 CLOSED 代签。

| 场景 | 执行动作与必须保留证据 | 当前 |
|---|---|---|
| 全新安装 | Founder 独立预装 OpenSSH/AnyDesk；Install一次，确认 source/target/peer rules，主机公钥和 SID ACL，新会话与远程命令 | PENDING |
| 登录超时续装 | 未完成首次 TS授权等到 timeout；确认 SSH未变/底线仍在；授权后 Repair 完成且无重复规则/key | PENDING |
| 旧包遗留 | 专用配置/公钥缺失、SetupLock启用、默认sshdRunning；Repair保留实际默认授权路径且最后安全禁用SetupLock | PENDING |
| 默认/专用与幂等 | 管理员/非管理员 Match、已有keys/options、中文Windows；重复两次同key/服务path/host fingerprint/规则，活动会话时安全停止 | PENDING |
| 独立未授权设备 | 第二台获准测试设备从其他tailnetpeer/LAN发起TCP22，IPv4拒绝；IPv6拒绝。可用条件下测公网，不作端口映射。保留发包端与目标证据 | PENDING（旧债） |
| 自动规则共存 | 保持Tailscale自动Any Allow；验证自有Block在PersistentStore/ActiveStore及实际拒绝，禁止收窄自动规则代替 | PENDING |
| 激活期间新会话竞态 | 启动后、激活前建立合法SSH，确认第二次检查取消未改事务；评估检查至服务重启的残余窗口，不在健康设备注入 | PENDING |
| Windows重启 | 仅在批准窗口重启；sshd Auto、新SSH/命令、AnyDesk、TS、持久规则/peer隔离均恢复，无多余任务 | PENDING（旧债） |
| Tailscale重启/规则重建 | 批准窗口重启服务；自动规则重建后自有规则无漂移，新SSH通过、独立peer拒绝；版本升级须另有批准 | PENDING（旧债） |
| 完整SSH恢复 | 隔离测试目标武装后不确认让任务真实到期；验证旧字节/SDDL/StartMode/State恢复、新SSH恢复、保留安全底线、任务清除 | PENDING（旧债） |
| 故障注入恢复 | 仅隔离目标：语法错误、sshd启动失败、TaskScheduler注册/运行失败、ACL不可写、备份篡改、断终端、重启跨deadline/低电池 | PENDING |
| 只读诊断 | 前后比较文件hash/ACL/服务PID与start/规则/TS偏好，Diagnose无改变且无private key/AuthURL输出 | PENDING |
| 营业连续性 | 安装/Repair期间E-Shop、AnyDesk既有会话/服务、Tailscale正常；未授权设备无法访问受保护主机服务 | PENDING |

验收记录须区分观察者、物理/目标/管理端原始结果、时间和 SHA。失败不重复危险步骤，先用本机/AnyDesk安全恢复、保全证据。远程确认只证明该次新 SSH，不等于上表全通过。不自行宣告 FIELD VERIFIED、CLOSED 或商业可推广。
