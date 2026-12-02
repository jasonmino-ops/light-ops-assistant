# 2026-12-02 Business Continuity Protection 覆盖审计

任务：ES-BUSINESS-CONTINUITY-PROTECTION-01；L2 治理/SOP；Founder 当前明确批准三项永久规则补充及必要检查。可信开发基线：`6726d7dbc670ddea6b4d8aa3295508c0ee3248ed`。纯说明性文档及 Skill 指令变更，使用 AGENTS §6 Docs-only Exception；不改变可执行行为、依赖、CI、测试清单、冻结/发布登记或业务代码。不执行 push、main merge、Production 部署、迁移、交易或实体打印。

## 故障事实与经验

来源：可信仓库 `docs/releases/ES-CASHIER-REGRESSION-01.json` 及真实 Vault `05-开发记录/开发日志/2026-12-02-ES-CASHIER-REGRESSION-01.md`，并核对修复代码与测试。这里是历史证据审计，没有重新读取线上平台。

- `ed4b92306785ec07801f86a3f9824c654855e93b` 无条件挂载餐饮平板提醒，导致零售 UI 和轮询受影响。
- `8fdf9b310a9b23e1e3c9e02cf88ec2790a9f879c` 更早将交班卡片放入默认折叠且位于分类之后的工具区。核心交班处理函数未被删除，入口仍可因真实分类数量/尺寸不可用。两项回归不能归因到同一次提交。
- Diamond 代表性配置是 RETAIL/USD/DIRECT_PAYMENT/MULTI_STORE、24 分类；用可重复的合成配置覆盖，不把商户 ID 写进产品隔离逻辑。
- 事故修复候选 `dc68a052b71718344dc2f335560dfdefd9a299b8`；登记的 Production `3ca8ea73610d1e5e00a53fc49832e8fa47447470`。现有状态 `DEPLOYED_READY_FIELD_PENDING`、`fieldVerified=false`；本任务不更新该记录或取代现场验收。

## 覆盖、缺口及最小处理

| 保护项 | 已有覆盖 | 实际缺口 | 本次处理 |
| --- | --- | --- | --- |
| 业态入口/UI/请求/轮询 | cashier-retail 14 场景含零售零 summary 请求、餐饮启停、积压恢复、UNKNOWN；tablet UI 含真实页面隔离、退避及卸载清理 | 有专项测试，但长期 Preflight 未明确要求双向业态核验；请求数也不是 CPU/内存全量证明 | Skill/SOP 接入现有 Preflight，要求按影响面验证资源行为；不复制测试 |
| 关键营业入口完整链路 | cashier-retail 使用实际收银/报表组件，80 分类、1024×600/1366×768/1920×1080，点击到金额和 Desktop 打印桥、分页、权限失败、UNKNOWN 不回退 | handler 未改不能证明入口可达；现有 14 项也不是扫码/支付/顾客屏/Local First 所有链路的总验收 | 原发布检查要求受影响入口到结果；其他能力从现有专项测试发现，缺断言才补 |
| Preflight | Workflow V2 §2.1 已要求复用、最小方案及最终树，现有 Readiness/任务状态可承载 | 未显式列出业态、入口、真实分类/尺寸/运行方式 | 原 SOP §4.1 补入同一记录，不增加审批或新模板 |
| Release Gate | 原 SOP §4.5 要求相关 FIELD VERIFIED 能力回归，失败阻断；已有精确发布证据包能承载 browser、CORE 和打印边界证据 | 缺统一代表性场景选择/不适用理由与证据完整性检查 | 原 SOP §4.5 增补三项规则；沿用原独审和 Release Gate，必要项缺证/未跑不得放行 |
| 自动化收集 | `test:core` 110 / `test:integration` 31 是基线清单数；root runner 仅收集顶层 `*.test.ts`/`*.test.cjs`。cloud-ci 有专项测试/build | `*.spec.ts` 不在 root runner 中；cloud-ci 未自动运行 cashier-retail/平板 Playwright，也未由 cashier-only 路径保证触发 | 明确要求相关场景单独执行并在已有发布证据中核对；本次没有宣称 CI 自动强制，也不修改 CI/冻结 manifest |
| 实体设备/真实商户 | 事故证据包含软件及合成打印验证；真实屏幕、班次/实体纸样仍待验 | 自动化不能证明实体纸样、完整真实收款、全部硬件或 Local First 商户环境 | 保留原 FIELD_PENDING；按影响面沿用里程碑/正式 FIELD，禁止虚假生产交易 |

本次未新增测试文件：已证实的两项回归已有可重复断言；缺的是长期选取与执行要求，而非另一套相同测试。未修改 `gate-config.json`、exception、freeze、release validator、CORE/Integration manifest 或现有测试断言。未来产品改动如发现实际缺失场景，在其原授权范围内补已有测试，不能以本任务为额外业务授权。

## 本次新执行结果

- `npm run build`：**Build通过**，exit 0。使用拒绝连接的 loopback 占位数据库 URL，不读取生产配置/数据。仅文档变更，未运行 schema/migration。
- `npx playwright test tests/cashier-retail-regression.spec.ts --project=chromium --workers=1 --reporter=list`：**14/14 PASS**，0 skip。实际 React 组件，全部 HTTP 被测试拦截，合成 Desktop bridge，无生产请求/交易/实体输出。
- 首次受沙箱限制运行：14 个浏览器均在启动前因 macOS MachPort `Permission denied (1100)` 失败，业务断言未执行；原始日志保留。获准沙箱外运行同一命令后上述 14/14 通过，不能把首次结果改写为 PASS。
- Skill 官方 `quick_validate.py`：**Skill is valid!**；系统 Python 缺 PyYAML，使用 `/private/tmp` 独立 uv 工具缓存运行，未改项目或系统依赖。
- Scope Guard 对本次三个精确仓库文档路径：**PASS**；不使用 task exception。
- 历史 CORE110、平板18及合成报表打印仅作为既有覆盖证据，未在本次文档任务重跑或记为新候选验收。完整 FIELD 不适用于本次说明性变更。

原始日志（随后同步真实 Vault 案例附件）：

| 文件 | SHA-256 |
| --- | --- |
| `es-business-continuity-build.log` | `e0a61ba9466603a87b3e382931b7226a3d07e18612bcb4fa4197c1da2519ac47` |
| `es-business-continuity-cashier.log`（首次启动失败） | `eefa6fd788a3bc3e140c33ab402b48f6563d6f20d2f40f754d0eb5a3e3a0fa8b` |
| `es-business-continuity-cashier-unsandboxed.log` | `8e38d64864d911b475d7aac983429357c0ffcb3ccf5b95b8e9476f4f270fcf34` |

## 实际生效边界

1. 安装 Skill 的入口与配套引用依据 Founder 当前明确批准执行增补；保留 V2.1.0 及原 BASELINE，不以 skill-creator 权限自行晋升版本。
2. 仓库 SOP 的同一检查节点引用本补充；当前本地分支是待合入候选，须获准合入可信 main 才成为仓库默认规则。未 push、未 merge，不声称全代理已自动生效。
3. 执行机制是 Skill/Preflight 选取测试 → 已有测试提供软件证据 → 原独审/Release Gate 检查证据 → 原里程碑/FIELD 处理现场待验。不是新增机器 validator，也没有新增审批。
4. 新规则不追溯改变 Diamond 已签候选、发布记录、FIELD_PENDING、验收或闭环；没有要求其重新部署或全量重新验收。
