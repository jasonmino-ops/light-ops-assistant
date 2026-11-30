# 版本记录

## 2.0.0-candidate.2 · ES-REMOTE-SETUP-V2-01

以交接 ZIP SHA256 `98a2f7c85ef387c03d611757d88fb2a447f638a7659108090f80349be100c3ba` 为内容基线。旧包没有可核验 SemVer／源 Git SHA，保持 UNKNOWN。

复用 IPv4 补集、peer 隔离、防火墙写入及 enforcement 验证、SID ACL、签名及哈希固定 MSI、UTF8 JSON 和路径安全检查；复用 v3 公钥保留式 merge。原入口被阶段收敛、真实服务发现和事务恢复替换。新增三个入口、只读诊断、JSON 模式检查、SYSTEM 就绪及到期恢复、严格主机指纹远程验证。

删除 OpenSSH 安装职责；AnyDesk 仅检查；不以收窄 Tailscale 自动规则作为长期安全方案。不添加业务能力、常驻服务或全局 tailnet ACL。

### candidate.2 审查修订

增加额外 SSH 端口拒绝、实际地址诊断、父目录写权限检查、原子事务标记、未改事务取消、孤立事务可见性和激活前会话复查。新增真实 PS5.1 TEMP 文件/NTFS ACL/恢复验证；真实服务及 SYSTEM/FIELD 仍待验。

### candidate.1 历史

初始实现与本地验证；Claude 第一轮只读审查 PASS（仅隔离 FIELD 准备度），不继承到后续不同字节。历史快照保留于交付 history。
