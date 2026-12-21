# ES-RELEASE-MANAGEMENT-01 · E-Shop 统一版本、更新与发布机制（调查与设计）

状态：**DESIGN FROZEN R2（2026-12-05）→ P1 CLOSED（2026-12-05，PR #145）→ P2 实施中：Gate (a)(b)(c) 已批准；①–⑤ 已入 main（#147 → #148 → #152 → #149 → #151，2026-12-05）；⑦–⑩ 已入 main（#153，2026-12-06）；RELEASE Readiness 完成（Windows VM 实测 ①②③ 通过、冻结组漂移来源清单、Windows Build 根因）；Founder 第四指令（2026-12-06）后：**G1 ADMITTED 已登记（#156 → main `7600d627c`）、0.4.0-rc.1 已发布为 GitHub pre-release 且资产核验一致、VM 更新发现/下载 PASS；RC 安装包在 VM 上不可安装（`installer.nsh` 根因），G2 在安装验证处 BLOCKED**，见 09 §6.9；Founder 第五/第六指令（2026-12-06）后：**`installer.nsh` 最小纠正 + 方案 A 已入 main（#158 → `868ccafe3`），0.4.0-rc.2 已发布为 pre-release 且资产核验一致，VM 安装/覆盖升级/Add-on 保留/启动/更新发现与下载全部 PASS，CI 新增真实安装冒烟；G2 验证完成，G3 结论已提交、未执行**，见 09 §6.10。冻结记录见 04；P1 任务状态与证据见 06；P2 开线与 Preflight 见 08；P2 任务状态与证据见 09。→ **2026-12-21 专项调整后继续**：PR #161 合入；云端 G3 以最小选择性发布候选准备（PR #231，未发布、未执行生产 migration）；Desktop 收敛准备（M1 + 激活修复试整合）。→ **2026-12-22**：生产 migration 执行；P2-CLOUD 发布到 Production（`8cedd77cd`，`dpl_86oagGV8EMUNaAXHBtz99F5kNk6j`），发布阶段收口；**P2 待现场验收**（并入下一次 Desktop 里程碑）；RC5 及其合法后继为唯一 Desktop 交付线，rc.3 建议作废；移交见 11。
基线：`origin/main d2febddc2`（2026-12-05）；全部证据只读读取自 origin/main；R2 仅补录两项最小核查（release/main 分叉内容、差量更新配置）。

| 文件 | 内容 |
|---|---|
| [01-现状调查报告.md](./01-现状调查报告.md) | 工程基线、行业专项核查、Odoo 对标、12 项缺口、风险、ROUTE；R2 补录见 §1.2 / §1.3 / G6 |
| [02-MVP设计方案.md](./02-MVP设计方案.md) | §0 R2 修订摘要；一个底座 / 两个通道 / 多个行业形态；按需发布；完整包 vs 日常更新包；差量与统一更新器可行性；版本上报正式方案；更新安全状态机与恢复路径；最终 MVP 范围与非目标 |
| [04-设计冻结记录-R2.md](./04-设计冻结记录-R2.md) | 八项决策一致性核对、冻结范围与边界、DESIGN FROZEN 结论 |
| [05-P1-待发布内容候选清单.md](./05-P1-待发布内容候选清单.md) | `release-candidates.mjs` 生成的 origin/release → origin/main 候选清单，附已投影到 Production 的提交与 Upgrade 项标注 |
| [06-P1-任务状态与证据.md](./06-P1-任务状态与证据.md) | P1 ROUTE / INDUSTRY SCOPE / RELEASE IMPACT、开线前检查、实施对照、验证证据、阶段内决策、剩余风险与 Gate |
| [07-发布机制优化输入.md](./07-发布机制优化输入.md) | P1 发布暴露的机制问题登记（selective 投影冲突、重跑成本、并行 selective lineage、current-release.json 同步）；§7 作为 P2 输入 |
| [08-P2-开线与Preflight.md](./08-P2-开线与Preflight.md) | P2 开线 lineage STRICT PASS、ROUTE / INDUSTRY SCOPE / RELEASE IMPACT、受保护与冻结路径机械核对、云端 ①–④ 与终端 ⑤ 精确设计（migration 仅草案文本）、updater spike 只读调查初稿、Founder Gate 清单与授权文本 |
| [09-P2-任务状态与证据.md](./09-P2-任务状态与证据.md) | P2 Founder Gate 实际状态（(a)(b)(c) 已批准）、①–⑩ 子项状态与 PR/commit 证据、本地验证与独立审查结论、updater spike 事实与选型、待办、§5 发布准入结论、§6 RELEASE Readiness（基线、Windows 实测、漂移来源、Windows Build 根因、Provider 依赖、三项 Gate 申请）、§6.7 Windows Build 阻断纠正、§6.8 dispatch 实证、§6.9 Founder 第四指令执行（ADMITTED、0.4.0-rc.1 发布、RC 安装验证 BLOCKED 与 G1/G2/G3 结论）、§6.10 Founder 第五/第六指令执行（RC.2 安装器纠正、方案 A、测试发布、VM 验证与 G2/G3 结论） |
| [10-Desktop交付线收敛准备.md](./10-Desktop交付线收敛准备.md) | Desktop 三线起点事实、M1+激活修复试整合结果（`fd52d5b18`，现仅历史参考）、冻结组漂移表、版本规则（rc.3 建议已作废）、§7 Founder 2026-12-22 裁决与结论更新 |
| [11-P2-移交Desktop主线.md](./11-P2-移交Desktop主线.md) | P2 版本上报能力契约、兼容性要求、R1–R8 指针、P2 终端现场验收条件、接收方回执（2026-12-22） |
| [p2-gate-c-windows-spike-2026-12-06.md](./p2-gate-c-windows-spike-2026-12-06.md) | Gate (c) Windows VM 实测原始结果：七个场景的更新器快照与 electron-updater 引擎日志（差量 525.65 KB / 79,891.58 KB、完整包回退、sha512 篡改检测、paused） |
| [p2-rc2-vm-install-verification-2026-12-06.md](./p2-rc2-vm-install-verification-2026-12-06.md) | 0.4.0-rc.2 纠正后的 VM 验证原始记录：本地 Desktop-only / 统一包场景 A–D、已发布资产安装/启动/更新发现与下载、CI 冒烟实证 |
| [p2-rc1-vm-install-verification-2026-12-06.md](./p2-rc1-vm-install-verification-2026-12-06.md) | 0.4.0-rc.1 真实 RC 资产在开发 Windows VM 上的验证原始记录：更新发现/下载 PASS；安装 FAIL 的四种复现、pilot.1 对照、根因（`eshopRequestManagedAddonExit` 宏在 install Section 内 `Return`）与影响 |
| [p2-frozen-group-successor-evidence-2026-12-06.md](./p2-frozen-group-successor-evidence-2026-12-06.md) | G1 证据登记：五个冻结组自最新登记后继以来逐 commit 的落 main 方式、改动文件、仓库内引用记录及 status、仍授权该组的 ACTIVE exception；不改 PENDING |
| [03-分阶段开发蓝图.md](./03-分阶段开发蓝图.md) | P1 / P2 / P3 目标、范围、受保护路径、验收、退出条件、更简替代；预留能力与安全依赖；跨阶段真实技术风险 R1–R9；设计冻结条件评估 |

## R2 修订摘要（审查决策 → 落点）

1. 按需发布为主、批次为辅，无固定节律 → 02 §3.2
2. 差量下载与统一更新器评估；完整安装包 vs 日常更新包 → 02 §4.2–4.4
3. 版本上报采用 DesktopDevice 可空字段正式方案，复用心跳 → 02 §5.1
4. 不强制 N-1；`min` 阻断预留非 MVP → 02 §5.2
5. 行业基线登记读取来源改为终端上报；provenance 不等于运行版本 → 02 §5.1 / §7.4
6. 不立即 reconciliation；差异已核查（2 个 hotfix 投影 + 14 个待发布代码提交）→ 01 §1.2、02 §3.3
7. 更新安全：状态机、中断 / 卸载后失败 / 更新期间新交易 / 配置保留 / 恢复验证；未签名 ≠ 商业安全 → 02 §4.5 / §5.3
8. 选型由 spike 决定，成熟方案优先 → 02 §4.3

三阶段：P1 统一版本与云端发布路径 → P2 统一安装包、版本上报、发现与下载 → P3 最小安全更新、营业保护、安装与恢复闭环。预期 2 轮 Desktop FIELD、3 个放行 + 1 个 schema 授权。

**设计冻结条件：具备**（03 末节）。冻结后按 E-Shop Engineering Skill 2.1.0 从干净 `origin/main` 开线。
