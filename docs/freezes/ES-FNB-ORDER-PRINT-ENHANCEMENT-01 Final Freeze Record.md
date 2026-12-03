# ES-FNB-ORDER-PRINT-ENHANCEMENT-01 Release Baseline 与最终冻结

## 已验收的生产基线

| 项目 | 值 |
| --- | --- |
| 风险等级 | L3 |
| 正式业务候选 | `b22debddc637ddd6be2da867229803861f416a4f` |
| 业务主线集成 | `7447d6112c34113c97e87a4ce6da46a1a292d0d2`，PR #104 |
| 生产 SHA 与 `origin/release` | `bec5fa46631f876d6dbc13bca4dbe36dcbfa1fa2` |
| Production Deployment | `dpl_2oLfmFbmvDtqeu2KB56azjnmpgjw`，`READY` |
| 上线时间 | 2026 年 12 月 3 日 11:05:20，柬埔寨时间 |
| 零内容血统归并 | `d5c1b8587b3bc84cffcc08b73ce495c391cd7af5` |
| 闭环归档前可信 main | `5fecf4a434f6ce6958e2ef47902889d568e6852f` |
| Release Lineage | `STRICT PASS`，Production 为可信 `origin/main` 祖先 |
| FIELD | 2026 年 12 月 3 日大东北真机合格，Founder 绑定上述生产对象确认 |

## 冻结范围

本基线覆盖发布记录锁定的 22 个路径及其精确内容，适用于通过服务端行业准入的餐饮商户。员工堂食覆盖临时菜名、恢复原名、制作备注、独立菜品行和堂食详情。门店厨房打印支持总单份数、自动单菜制作单和总单优先。加菜只输出本批新增菜品，待执行任务沿用已生成的打印意图。单菜及批次补打复用现有通知，菜单核对复用普通票据能力，历史补打批次保留审计身份。

V3、Local First、执行权、幂等、UNKNOWN 恢复及退菜继续适用原有合同。大单沿用现有传输上限，未出单部分按已验收版本的提示和人工补打路径处理。零售、平板受理及现有退菜流程沿用各自合同。生产对象排除 V727、其他并行改动和 Desktop Runtime。

获批增量 migration `20261202150000_es_fnb_order_print_enhancement_01` 在 PostgreSQL 单事务执行，核对八列、两条约束及原 Prisma 校验和。加密恢复点在断网 PostgreSQL 17 中实际恢复并读回关键表，范围为逻辑数据库。Diamond 历史迁移账本经核对保留。

## 验证与保留事实

- 实际 Scope Guard、正式 App、CORE 114/114、精确构建和发布后生产健康检查通过。匿名健康检查的认证上下文提示保留，失败项为零。独立审查、源对象和发布 App 的证据按各自执行身份保存。
- 历史完整 INTEGRATION 执行 32 项，17 PASS、15 FAIL，整体 `BLOCKED`。保留环境冲突、历史 Diamond phase2 形态、既有大购物车合同失败及未执行场景。隔离补证各自成立，原失败及未验证项仍按原结论保存。当前范围内未发现由本餐饮发布引入的稳定能力回归。
- 临时 Scope 例外已在 `5fecf4a434f6ce6958e2ef47902889d568e6852f` 关闭，闭环时实际尝试使用已关闭例外触及 schema 路径，正式守卫返回 `BLOCKED`。正式 App 一次性签发已到期。原授权包、发布签名和审查记录继续保留。

**FINAL FROZEN / CLOSED** 自本记录及验收记录进入可信 `origin/main` 生效。冻结范围为上述已接受的餐饮生产基线。

- [业务集成 PR #104](https://github.com/jasonmino-ops/light-ops-assistant/pull/104)
- [精确发布记录](https://github.com/jasonmino-ops/light-ops-assistant/blob/main/docs/releases/ES-FNB-ORDER-PRINT-ENHANCEMENT-01.json)
- [正式 App 与 CORE/构建证据](https://github.com/jasonmino-ops/light-ops-assistant/actions/runs/47031586814)
- [Founder FIELD 与闭环](https://github.com/jasonmino-ops/light-ops-assistant/blob/main/docs/acceptance/ES-FNB-ORDER-PRINT-ENHANCEMENT-01%20FIELD%20Evidence%20and%20Closure.md)
- [历史证据索引](https://github.com/jasonmino-ops/light-ops-assistant/blob/main/docs/releases/evidence/ES-FNB-ORDER-PRINT-ENHANCEMENT-01/evidence-index.json)
