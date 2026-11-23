# Founder authorization — exact conversation excerpts, not a new signature

Source: user messages in this task conversation. No new formal personal RC2 frozen-successor signature has been received. Original RC1 personal signature was exact RC1 only.

## Founder Authorization — Autonomous Engineering Completion (original relevant sections)

### 一、Founder 决策
Founder 正式授权 Codex 在本任务既定范围内，自主推进剩余工程工作，直到形成完整、可验证的 E-Shop Desktop 商业安装包候选。
不再要求每个中间 Gate 都暂停等待 Founder 批准。
Codex 负责自主实施、测试、修复、独立审查协调、构建、验证和工程收口。
Founder 只保留重大风险、生产变更和最终商业发布决策权。

### 三、自主执行范围
Codex 可以在既定工程边界内自主完成：
1. 关闭当前 Foundation 精确 RC1 准入阻断。
2. 对现有 9 项失败进行风险分类和必要的最小纠正。
3. 完成可信 Provider 构建及组件来源绑定。
4. 完成 Desktop、Provider、Add-on 的完整封装。
5. 完成 RC1 版本号、安装器元数据和构建清单一致性。
6. 完成必要的自动化测试及构建守卫验证。
7. 协调 Claude 或其他独立审查渠道，完成新增差异复审。
8. 生成唯一 RC1 内部测试安装包。
9. 在 V727 上执行经过 Preflight 的安装、启动、配置、卸载和回滚验证。
10. 使用隔离测试身份及测试数据验证 USB/TCP 打印。
11. 修复验证中发现的本任务范围内缺陷，必要时生成 `rc.2`、`rc.3` 等后继版本。
12. 完成工程证据、版本清单、测试报告和 Obsidian 记录整理。

### 四、工程自主权
以下操作不再需要逐项请求 Founder：
- 独立 worktree 内修改代码。
- 本地提交。
- 自动化测试。
- 合规的内部测试构建。
- 独立审查与复审。
- 测试版本迭代。
- V727 已确认隔离范围内的安装、卸载、配置和测试打印。
- 为本任务生成必要的证据与验收材料。
对于已明确批准、精确限定且通过独立审查的治理记录，可按既有正式流程执行受控合入。
不得借此授权扩大到无关业务代码或其他发布规则。

### 五、不可破坏的边界
以下事项仍需要 Founder 单独批准：
1. Production 部署或数据库 Migration。
2. Diamond 或其他营业门店的安装、升级、配置变更。
3. 正式商业 Release、对外分发或商户交付。
4. 修改 V3 Ledger/Outbox、Owner/Lease/Fence 等冻结核心语义。
5. 放宽、删除或绕过安全、签名、Release Manifest、Scope Guard。
6. 新增生产凭据、权限或涉及真实商户数据的操作。
7. 无法安全回滚的高风险变更。
本次授权仅适用于内部测试与商业候选工程收口，不等于正式商业发布授权。

### 六、执行原则
- 不重复已经完成的调查。
- 不重新设计现有架构。
- 不因普通测试失败反复请求 Founder。
- 不因 Claude 审查通道超时无限停滞；可使用独立 Codex 审查或其他可验证渠道。
- 既有失败必须分类，不得直接忽略。
- 修复范围以实际阻断为准，避免功能扩张。
- 对新增 L3 风险保留独立审查与实机验证。
- 测试结果、源码、安装器和 FIELD 证据必须精确绑定。
- 不得将 TEST ONLY 版本宣称为正式商业版本。

### 八、停止条件
只有出现以下情况才暂停并报告：
- 需要修改 Production 或营业设备。
- 需要改变冻结核心架构或安全边界。
- 需要采购、付费或提供新的外部凭据。
- 需要执行不可逆且无法安全回滚的操作。
- 需要正式商业发布授权。
- 现有授权无法合法解决的真实阻断。
除此之外，Codex 应自主完成剩余工程，不再因普通中间 Gate 停止。

## Latest user task — RC2 Clean Install Integration Fix (entire instruction)
Founder 决策：继续现有商业安装包工程，修复 RC1 全新安装失败问题。
目标：在 V727 上实现单一安装包、无需预装 0.4.7 的全新安装成功。
可信基线 RC1 Installer：2730b85d0e19a496c31d84bf5c090d57e3f36fbf1528c2275c8d87a613b61022。
RC1 现场结果：V727 安装 FAIL；Exit 20；安装耗时 30.317 秒；Add-on 部分安装；Desktop 未完成首次启动。
授权范围：
1. 修复 Add-on 对旧 0.4.7 绑定入口的前置依赖。
2. 调整安装生命周期，确保必要组件可以在新 Desktop 安装后完成最终验收。
3. 精确修正 Add-on 卸载器名称、路径及安装登记契约。
4. 保留新 PIN 激活、设备授权、POS 会话和 P3 安全 handoff。
5. 保留 V3 Ledger/Outbox、Owner/Lease/Fence 及 UNKNOWN 防重复执行。
6. 增加全新安装、失败恢复及无旧版 Desktop 场景的回归测试。
7. 完成独立审查及现有构建守卫。
8. 生成唯一 0.3.0-rc.2 INTERNAL TEST ONLY 安装包。
9. 在 V727 上验证全新安装、首次启动及无打印机运行。
版本及归档：E-Shop-Desktop-Setup-0.3.0-rc.2-win-x64.exe；/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.2/；保留 RC1 原文件及 SHA，不覆盖。
执行边界：不安装或嵌套执行 0.4.7；不修改 Diamond、Production；不修改 V3 冻结核心；不绕过签名、Manifest、Foundation 或 Scope Guard；不执行真实打印；不使用真实商户身份或订单；不创建正式 Release。
自主执行：Codex 在既有 Founder 工程授权内自主完成最小修复、测试、独立审查、构建及 V727 验证。
如构建规则仍精确绑定 RC1，必须按正式后继流程处理 RC2，不得修改版本号绕过守卫。
不要因为普通工程步骤反复暂停。
完成标准：RC2 安装器路径、SHA、组件来源明确；V727 无旧 0.4.7 的全新安装 PASS；Desktop 首次启动 PASS；PIN 激活入口正常；Provider / Add-on 安装及运行状态正确；无打印机时 Desktop 可正常运行；无跨商户身份或配置残留；失败恢复行为可验证。
完成后报告结果，再进入模拟新店开业阶段。
