# ES-ENGINEERING-SKILL-OPTIMIZATION-01 工程治理优化 Addendum 候选

状态 **CANDIDATE · 待新上下文独审及 Founder 正式裁决**。按 ES-GOV-001 Evolution Rule 提交。现行 ES-GOV-001、ES-ENG-001 及 FINAL/Freeze 原件继续保留。待批准条款只在批准记录指明的精确候选、阶段及范围内生效。修改者不得批准本候选生效。现行正式权限、迁移、恢复、发布、FIELD 和验收要求继续适用。

Level 0 V1.0 使用指定工具的审查术语，正式工程包生命周期合写验收与冻结。本候选拟补充 ES-ENG-001 的 Claude Review、Merge、Freeze 和 Final Output Checklist 条款，并用 V2.1 §§5–6 承接日常执行。历史批准、现有冻结及正式 EP 冻结要求保持效力。

## 1. 范围、候选与复用

沿用 Workflow V2.1、原任务授权、现有 Task State 和证据包。原授权记录业务目标、允许动作、精确路径、风险上限、可信起点、有效期、撤销及允许的精确文档前进。锁定最终候选的 commit、tree、父链、完整差异和验收证据。隔离内普通字节迭代沿用同一有效许可，按新候选重跑受影响的检查。无关文档前进仅按 V2.1 §5.5 在证明许可与输入未变时复用证据。

到期、撤销、扩大作用面或风险升级时收紧受影响动作。冻结、禁止路径和 L3 继续使用现有精确授权、独立审查及验收。撤销或历史 CLOSED 不产生新权限。路径准入由可信 Scope Guard 执行，Cashier 回归测试负责当前业务合同。

## 2. 隔离集成、main 与 release

正式授权可委托非 admin 工程主体提交任务分支并开 PR。main 通过原生 Ruleset 执行 PR、独立有效审批、Code Owners、可信 Scope Guard 和 cloud-ci。获准的独立执行主体在发起本次 PR 更新前读回原批准、截止时间、精确 head 与 merge 对象、必需检查及工作范围。没有有效委托时沿现行当次授权。高风险规则、控制代码、依赖、冻结及发布行为仍由有权的独立方审批。普通任务的审查可由获授权独立审查者执行。

工程主体持有的凭据不能审批治理生效、修改规则、伪造可信检查、进入受保护控制入口或写入 release。main 的入口由另一个获准执行身份持有。第一阶段先实证原生规则集 A 以及身份和凭据隔离，规则集 B 与独立集成 App 延后。Cashier 白名单退出前，`Scope Guard` 必须是 `main` 的必需检查，可信 base 的 CODEOWNERS 审批必须强制执行，两项保护须在切换时持续生效。Update branch 对已有审批的影响，以保持旧审批失效规则开启的隔离 PR 实测为准。详见 [候选的身份与分阶段启用](ES-ENGINEERING-SKILL-OPTIMIZATION-01-CANDIDATE.md)。

Production 保留独立 Founder 授权、可信 Lineage、Normal/Selective validator、经审查候选、适用迁移、恢复和必要 FIELD。release 的新委托需要在实际 ref 更新边界执行有效期和精确旧/新 ref 检查。缺少该能力时，新 release 委托保持 BLOCKED，沿用现行正式发布流程。

## 3. 工具中立的独立审查和 Freeze

批准后将 ES-ENG-001 的正式 `CLAUDE REVIEW` 执行语义统一为工具中立的 **独立工程审查**。保留触发条件、范围、模板与证据。审查者使用新上下文、只读候选，独立于全部实现者和本次受控批准。旧签认保留原审查名称和效力。

Closure 按 AGENTS §11 分别核对可信 main、实际 Production、血统、适用回归和真实验收。原授权、ES-ENG-001 正式 EP、里程碑或治理决定指定的能力依其适用规则冻结。其他任务按已有 Closure 依据收口。所有既有冻结、后继准入、物理 UNKNOWN 和数据恢复要求保持。

## 4. 验证及重复失败

沿用现有比例验证、CORE/INTEGRATION、专项测试、原始失败和证据复用规则。同输入同阶段的稳定失败签名第三次复现，或同一授权第二次因相同原因重做，停止重复动作并记录原始日志、输入、已尝试办法及待证明因果。已授权的其他工作继续。写库测试和 seed 使用明确的隔离数据库，浏览器普通验证用隔离目标，公开生产 smoke 单独使用只读入口。
