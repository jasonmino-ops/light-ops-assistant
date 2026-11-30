# ES-REMOTE-SETUP-V2-01 candidate.2 交付记录

## Governance

沿用 ES-CONST-001 / ES-STRAT-001 / ES-ENG-001 / ES-GOV-001及仓库现行工作流；不修改这些资产，不新增流程。

## Founder 最新决定与授权

当前任务原文：“暂停隔离 Windows 11 VM 的 FIELD 验收计划”“不再为了本轮发布候选专门搭建测试环境或执行故障注入”“复用现有 candidate.2，不重新开发安装器”“在现有授权范围内完成必要的 Git commit、push 和工程归档，不合并 main，不部署 Production”。

按 Founder 指定交付标签：**RELEASE CANDIDATE READY / FIELD DEFERRED**。该标签仅表示既有candidate.2的候选交付已准备；不声称原正式发布/FIELD门禁已通过。FIELD计划暂停，尚未验证的场景保留，下一台真实Windows首次接入按最小验收说明记录。无 FIELD VERIFIED / FINAL FROZEN / CLOSED，无 main merge / Production deployment / GitHub Release / tag。

## 固定产品与依赖

`releases/E-Shop-Remote-Setup-v2.0.0-candidate.2.zip`，SHA256 `1f1a8b967853b9a108e3a9ed207e411bbf0d792af5b06eec3d10055c79c46f6a`；14文件、13条包内摘要逐项核对通过。Install/Repair/Diagnose及所有PowerShell模块、Recovery和Mac验证工具齐备；使用Windows内置模块，不需Windows端npm/Node/Python。Tailscale MSI按需联网下载并校验，不包含离线安装器。OpenSSH Server和AnyDesk须由Founder提前独立安装。

已审查的tools/windows/remote-ops与tests/remote-ops共19个文件摘要全部匹配，产品/测试及内包README/FIELD清单不改。原始说明中隔离FIELD的待办作为历史保留，由当前Founder决定及next-PC说明补充；不改写Claude结论。

## 证据复用与验证

保留原始82项交接摘要、旧包910断言、candidate.2的568不同PowerShell断言、Python7测试、原生PS5.1内存516及TEMP/NTFS/SDDL7、全部失败/修正记录与Claude两轮独审。Round2 PASS仅隔离FIELD准备度，并非已验证真实部署。仅核对相同字节与最终打包，不重跑环境或故障注入。根Next构建历史exit127（next缺失）仍为BLOCKED，不改写PASS，不安装无关依赖；独立安装包归档/解包/manifest验证PASS。

最新fetch的origin/main仍为 `c73d7c8922a65b5fadbb0ccf720deddeb42ed706`；原开线Production `8df770088ef130ddf8d2d09adcc02566e5c77523` STRICT PASS证据保留，本次不读写或发布Production，不用docs-only exception替代原混合实现门禁。

## Git与归档

仅当前分支 `codex/es-remote-setup-v2-01`：产品/测试提交与文档/交付归档分开；不修改其他worktree。实际提交与远端读回将在最终交付的GIT-DELIVERY.json记录；本记录不虚构自身commit或未发生的push。

本分支Vercel部署由原vercel.json禁用（仅release启用）；现有GitHub自动工作流的branch/path不匹配本次tools/tests/remote-ops/docs路径，未dispatch或建PR。push只发送任务分支，不触碰main/release。

## 尚未验证的风险

新设备安装与真实SYSTEM完整恢复、独立未授权来源拒绝、Windows/Tailscale重启恢复、账户Match路径及激活时新会话竞态仍未FIELD。保留固定管理Mac及tailnet、主机服务隔离边界和ARM_CLEANUP_FAILED诊断文案的非阻断限制。下一台真实电脑最小验收见 `ES-REMOTE-SETUP-V2-01-next-PC.zh-CN.md`；不把验收延后写成测试通过。

产品/测试归档 commit：`6631e243af747f79a1ffcb1e0a5141a4bd8b1734`。已将19个Git blob逐一与独审摘要核对，全部一致，CRLF/BOM未被Git转换；本次源码未重新开发。文档归档治理头及push实际结果见最终GIT-DELIVERY.json。
