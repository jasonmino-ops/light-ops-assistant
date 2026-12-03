# ES-ENGINEERING-SKILL-OPTIMIZATION-01 修订候选

L3 治理控制候选。可信基线 `a7c19a47fad7e607e2d90a74ed3c78af9d6d06e5`，F3 修订起点 `d4136cab586fc00044fcdf8518fb73d009181009`。原候选开工从 Vercel 读回 READY Production `bec5fa466`，刷新远端后 STRICT PASS。D1–D6、P0-A/P0-B 及 F1、F2 原始验证保留。本轮落实 Founder 批准的 FNB 冻结范围澄清。正式生效按 [Addendum](ES-ENGINEERING-SKILL-OPTIMIZATION-01-ADDENDUM.md) 及现行规则办理。

## Claude 审查逐项处置

| 问题 | 修订 |
| --- | --- |
| D1 自批回执与 admin 绕过 | 删除候选自建准入、影子入口、release 控制器及回执格式。权限前提改为独立的非 admin 工程写入身份和独立的 main 执行凭据。 |
| D2 原生 main 准入及期限 | PR + 独立审批、Codeowners、Scope Guard 和现有 cloud-ci。main 允许可信执行者发起前检查期限。release 需实际更新点执法。 |
| D3 冻结与风险来自自报字段 | 删除 `freeze=CLEAR`、`level=L2` 回执通道。现有 Scope Guard 从 base Git 对象读规则、精确登记与候选字节。嵌套包、锁文件、环境、CI、安装器、Desktop、Tray、Cloudflare 等由 protected base 的 Codeowners 覆盖。完整授权范围由独立审查与受控写入前检查核对。 |
| D4 Cashier CORE 全分支白名单 | 先运行新旧 Scope Guard 的替代证明，再移除 Cashier 路径准入分支。测试运行可信 main 的当前支付、唤醒和回滚合同，保持真实业务断言。历史测试与专项后继记录可由原提交重现。 |
| D5 Claude Desktop 插件 RC2 | 批准版本由同一 Git 包制成交付构建物。新增 Desktop/Cowork 识别、停用账户或组织分发 RC2、唯一发现项核验及回退步骤。暂存验证不替代两端实际新会话验证。 |
| D6 直接测试及浏览器隔离 | 写库项在 Prisma/pg 导入前加载共用隔离策略，覆盖已确认的直接入口、Tablet 专用连接、Native Inventory owner 连接、测试 seed 和绑定脚本。普通 Playwright 只收集浏览器 spec，默认环回且拒绝远程 base。生产 smoke 使用单独配置并拦截写入方法。 |

## Cashier 冻结后继的保护证据

Scope Guard 接管不相干 diff、可信路径和精确授权三种检查。PR Scope 检查在唯一可信 base 执行，读取 GitHub 预期 merge 对象并校验双父与已更新的 head。禁用 rename 检测，完整枚举新增、修改和删除，拒绝无法解释的文件对象。Scope Guard 按可信 base 的配置、登记及现有 matcher 验证候选字节。精确授权仍校验来源分支、状态和 Git 血统，候选必须包含完整封存包，包外路径及同时修改策略或登记均被拒绝。可信 base 已存在且字节相同的封存输入可以原样继承。

可信基线上有七个分支各有多条 ACTIVE 记录，涉及 Diamond 和打印专项。新 required check 覆盖所有进入 main 的 PR，会拒绝拼接多条记录。生产仓库启用前，须逐个确认这些分支是否仍需使用。仍需使用的分支先经独立审查，将原有额外血统及封存条件一并纳入单一 Founder 批准的后继包。保留原记录与证据。本阶段可在隔离仓库试点普通工程，生产仓库仍沿用现行正式权限和冻结流程。

原 `assertBoundary` 的 orders/pending-orders、customer-display、POS session 特殊排除继续由 Scope Guard 拒绝。`app/sale`、Prisma 迁移、schema、支付及 Cashier 路径保留既有精确保护。旧测试中的通用 `print`、`migration` 和 `prisma/` 路径限制，由原生 Code Owners 审查或已有 Scope Guard 路径保护承接。关键字规则覆盖含关键字的文件名及目录后代，另为大小写敏感的 `app/management/PrintSettingsPanel.tsx` 设置精确 Codeowner。已正式冻结的能力继续适用精确授权及冻结后继，Codeowner 审查只承担通用路径的 owner 审查。路径匹配依据 [GitHub CODEOWNERS 文档](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners#codeowners-syntax) 和 [Git 通配语法](https://git-scm.com/docs/gitignore#_pattern_format)。

ACTIVE 例外仅作用于其登记分支上的封存包。独立任务可按自己的权限修改普通路径，其他保护继续适用；若共享字节改变，封存包仍须通过当前候选整包 SHA-256 验证。普通路径由独审核对完整 PR 差异与原任务范围，可信集成人以同一范围复跑守卫。

Founder 已澄清，FNB 冻结覆盖已验收的餐饮点单、订单及打印业务能力、架构合同和安全行为。原 Release SHA、22 个路径、文件哈希和验收证据完整保留。本轮从 FNB 整文件禁止项移除 `lib/i18n/en.ts`、`lib/i18n/km.ts`、`lib/i18n/zh.ts`、`app/components/WorkModeProvider.tsx`、`app/api/me/route.ts`、`app/api/store/settings/route.ts` 和 `app/management/PrintSettingsPanel.tsx`。共享文件只允许在授权范围内进行不影响冻结能力的修改，仍按现有冻结查找和独审核对影响。打印设置继续要求 F1 Codeowner 审批。专属核心路径、其他既有精确保护和历史冻结记录继续适用。冻结能力实质变化仍须走正式冻结后继流程，适用性或证据为 UNKNOWN 时同样交正式流程处理。

候选的 Cashier 业务部分保留来源、租户、认证、终态、Gateway 不阻塞、唯一通知与回滚契约。对于当前 cross-device 产品链，总是运行现有 Cloud Deferred 适配器测试及带 cross-device 的 Native Inventory 支付契约，不根据分支、其他模块的 diff 或历史 fallback 选择较弱的旧断言。该重构属于正式冻结后继，须由 Founder 审核并批准精确候选后启用。

## 最小身份与平台启用顺序

1. **启动条件。** 核对仓库所有权和计划。在受控副本用现行门禁验证引导提交。切换前可先按现行授权引导可信 base 的 Scope Guard 工作流和 Codeowners，同时保留 Cashier 白名单。旧白名单退出前，`Scope Guard` 必须已经是 `main` 的 required check，可信 base 的 CODEOWNERS 必须已生效并强制要求 Codeowner 审批。两项保护须在同次切换中持续强制。若无法证明这一点，白名单继续生效。启用前先核对仍需使用的历史冻结分支准入。
2. **身份隔离。** 工程身份使用单独的非 admin 仓库 collaborator，凭据仅限本仓库。owner、工程执行、独立审查及集成主体的凭据须彼此不可读，且不得置于同一机器上的同一用户环境。实测核对 GitHub CLI 登录、SSH agent/钥匙、App 私钥及发布/Vercel/生产数据库凭据的隔离。独审用真实 GitHub 账号签认。敏感路径由受保护 base 的 Codeowners 指向 `@jasonmino-ops`。
3. **第一阶段。** 优先核验原生规则集 A，拟要求 PR、有效且独立的审批、旧审批失效、Code Owners、阻止非快进与删除、严格 required checks 及无绕过。规则集 B 和独立 GitHub App 延后。受控合入使用现行已获准且可独立核验的身份。先实证人员与凭据隔离、可信检查来源及实际权限，再申请启用。
4. **main 实际执行。** 受控集成人逐一发起原生 PR 合入，并与 Founder 协调冻结后继及其他 owner 写入的时间。受控集成人以原任务范围执行 `node scripts/guards/check-pr-scope.js BASE HEAD BRANCH MERGE REVIEWED_PATHS_JSON`。最后读取授权原件、有效期、撤销、适用独审、真实 mergeability、head/base 和 checks，确认 GitHub Actions 工作流、事件、有效 merge SHA 以及实际成功结果。立即执行 `gh pr merge --merge --match-head-commit <approved-head>` 或同等原生 API，禁用 auto-merge 和 admin bypass。GitHub API 可锁定 head，base 依赖原生严格检查与串行写入。须用隔离 PR 证明同一 head 遇到新 base 时不能沿用旧检查。来源或检查变化时重验新对象。GitHub required checks 取实际可见命名并限定期望来源。候选修改 workflow 或守卫仍需真实 Codeowner 审查，集成人确认可信 base 策略的实际运行后才发起写入。
5. **CI 凭据边界。** `scope-guard` 仅在 main PR 事件运行，读 base 对象。`cloud-ci` 运行提出的 merge 对象，只使用 PostgreSQL 16 临时服务且无持久化 checkout 凭据。生产与控制秘密必须置于受正确分支限制、可核验的环境或外部持有者中。Windows 分支 push 或手动构建使用的 Provider 凭据须先核对保管位置和限制，排除工程身份触发可读取凭据的运行，才可发放试点写入凭据。候选的同名 job、workflow 或日志均不构成可信审批。
6. **release 不降级。** 继续复用 `26426184`、现有 validator App `5590705`、当前精确 Normal/Selective 及 Founder 发布批准。GitHub.com 原生 required checks 能接受仍有效的 commit SUCCESS，无法依据自己的授权 JSON 在 ref 更新点执行墙钟截止时间。推送前检查、派发超时、定时取消及 App 事后撤销无法提供该原子保证。实际更新点具备可证实的截止时间及旧/新 ref 约束前，新的自主 release 路径保持 BLOCKED。没有迁移平台、改生产触发或启用新的签发渠道。

[GitHub 个人仓库权限](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/repository-access-and-collaboration/permission-levels-for-a-personal-account-repository) · [Ruleset 规则及来源](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets) · [CODEOWNERS 以 base 为准](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/about-code-owners) · [服务器接收钩子能力范围](https://docs.github.com/en/enterprise-server%403.22/admin/enforcing-policies/enforcing-policy-with-pre-receive-hooks/creating-a-pre-receive-hook-script)

## 试点、回滚与交付

隔离 PR 演练覆盖缺审批、同名检查、变更 Codeowners、错 head、base 前进、过期许可、冻结路径及非 admin 的 direct update。试点涉及写库测试时，先核对数据库隔离。若同时计划切换正式 Skill，在安装阶段验证双端真实加载。S4 另行实测 Update branch 前后 head 及审批的变化，保持旧审批失效规则开启。若证实产生重复审批，再凭实测证据裁决最小方案。备选方案为经单独批准关闭旧审批失效，由可信集成人使用 `--match-head-commit` 绑定已批准的 head，并按 V2.1 §5.5 核对产品增量及关键输入未变。本阶段未批准这一调整。

仅在实际规则及身份验证成功后开启普通 L1/L2 试点。用 Task State 记录自然迭代、重复 Founder 触点、审查、集成和返工用时；实际节省仍 UNKNOWN。试点异常时撤销委托及短时凭据，受保护规则和上一批准配置继续执行。Skill 可回退至上一已批准版本，写库验证只走可证隔离环境。

## 正式启用的集中授权事项

- **精确候选与切换。** 完成 ES-ENG-001 要求的正式 Claude Review 后，请 Founder 批准精确 commit/tree、Cashier 冻结后继、引导与合入范围及执行身份。移除旧白名单时，`main` 必须已强制执行可信的 Scope Guard 和 Codeowner 审批，两项保护在切换期间持续有效。
- **隔离演练与规则启用。** 先授权指定主体在隔离 PR 验证身份与凭据隔离、可信检查、规则集 A 及 S4。通过后再授权实际启用规则集 A，规则集 B 与独立集成 App 延后。旧审批失效保持开启，如实测产生重复审批，按证据另行裁决。若计划切换正式 Skill，独立批准精确包和实际双端加载。
- **历史例外。** 22 份含 ACTIVE 授权的例外登记仍由 Founder 决定如何批量处置。其中 18 份主授权为 ACTIVE，合计 44 条。仅将影响启用的历史分支协调列入切换条件，其余按原流程处理。

沿用六类历史回放和 FNB 独立留出。Windows、Vercel、实际门店、生产迁移和 FIELD 均使用各自原证据。本次只发布供审查的本地候选。正文批准、合入、平台启用及实际安装须走现行权限。
