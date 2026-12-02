# ES-RESOURCE-EFFICIENCY-01 — 发布准入结果与 Founder 集中授权包

日期：2026-12-02。级别：L3。依据：Workflow V2.1，Founder 已接受 R2 工程修正，复用既有审查和测试证据。

## 1. 发布准入检查（均已完成，未合并 main，未部署）

| 检查项 | 结果 | 证据 |
|---|---|---|
| 同步最新主线 | 已合入 `origin/main` `1f29aa5aa`，没有文件重叠和冲突；顾客屏页面摘要不变（`05561e39…7f94`） | 合并提交 `0c8cd7b3d` |
| Build | PASS | `npm run build`（`0c8cd7b3d`） |
| CORE（合并前校准） | 110/110 执行，106 通过；Known 4（KTF-20261202-01..04）；**New Failures 0，Blocking NONE**，exit 0。存量 KTF-20260912-07 本次通过，记为 Recovered，不阻塞，也不属本任务范围 | `core-summary-0c8cd7b3d.json`；原始日志 SHA-256 `636cf1e5…332a` |
| KTF 登记有效性 | 全新上下文的独立只读审查结论：四条均 **VALID**。已在 `1f29aa5aa` 上复现（零改动分支失败，detached 状态通过），哈希一致，可被 runner 正确解析。按审查建议修正了措辞：指明决定性读取器，补记复核用的 SHA | `ES-PRINT-RC7-KNOWN-TEST-FAILURES.md` |
| KTF 计数固定值 | `scripts/test/run-root-full-suite.test.mjs` 把当前已知失败条数写死为 3。登记 4 条后为 7，已同步修改（只改这一行），自检 32/32 通过。该测试未接入 CI 或 npm 脚本，不在保护路径或冻结清单内 | 同文件 |
| Scope 例外 | 治理登记分支 `codex/es-resource-efficiency-01-exception-registration` 已改到 `1f29aa5aa` 之上（`b7b7b53a0`，只含例外 JSON），**已推送**。模拟该登记已进入主线：带任务号 **PASS**；不带任务号时顾客屏页面被拦截（BLOCKED，符合预期） | `scope-guard-sim-*.log` |
| Release Lineage | 生产为 `eb258e0f`（`dpl_CU3pWA7Zpg8MobDu2ERZYsTsBgmc`，平板发布，状态 DEPLOYED_READY_FIELD_PENDING）。对照 `origin/main` `1f29aa5aa` 检查：**STRICT PASS**；生产也是候选 HEAD 的祖先 | `release-lineage-eb258e0f.log` |
| Schema、迁移、环境变量 | 均无 | — |

## 2. 需要 Founder 一次性授权的事项

请对以下全部事项一并答复（同意、不同意或调整），按顺序执行：

1. **合并治理登记**：把 `codex/es-resource-efficiency-01-exception-registration`（`b7b7b53a0`）合并到 `main`，这是对 `1f29aa5aa` 的快进合并，使例外在主线上生效（ACTIVE）。必须在第 2 项之前完成，否则 Scope Guard 会拦截。
2. **合并候选**：把 `codex/es-resource-efficiency-01` 的推送 HEAD（精确 SHA 见交接消息）合并到 `main`。合并后 Scope Guard 按任务号复核，若 main 又有新提交则先重做 Lineage 检查。
3. **发布到生产**：发布内容为当前生产 `eb258e0f`，加上本任务的 4 个业务文件（`lib/merchant-config.ts`、`app/api/pos/session/current/route.ts`、`app/desktop/display/page.tsx`、`lib/desktop-activation/auth.ts`）和测试、证据。按 Selective Lineage 规则，发布候选必须与 Founder 批准的内容集完全一致。
4. **发布时机**（需要 Founder 选择）：平板发布 `eb258e0f` 的 FIELD 尚未完成。本任务不涉及平板文件，但同时发布会让两个变更的现场观察窗口叠在一起。
   - **建议**：等平板 FIELD 确认后再发布，或选在非营业时段。
   - **回滚目标**：`eb258e0f`（`dpl_CU3pWA7Zpg8MobDu2ERZYsTsBgmc`）。回滚只撤销本任务，保留平板发布。
5. **发布后验证**（现场验证，作为本次授权的一部分）：
   - **门店真机顾客屏**：空闲时显示静态 KHQR；KHQR 待付款时显示订单码；现金结账不显示订单码；更换收款码后，下一次轮询或 10 分钟内生效。
   - **桌面设备**：活跃时间每 60 秒更新一次；撤销设备后立即失效。
   - **资源复测**：24 至 48 小时后对比 Supabase Egress 和 Vercel 流量。

## 3. 不在本次授权范围

- **P3**（PosSession 去重）已撤回，不发布。
- 已知失败的根因修复（让这些测试与分支上下文无关）属于独立任务，复核期限 2026-12-09。
- KTF-20260912-07 已恢复，是否关闭由其原任务处理。
