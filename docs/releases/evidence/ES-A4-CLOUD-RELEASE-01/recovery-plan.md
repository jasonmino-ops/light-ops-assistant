# 恢复方案（ES-A4-CLOUD-RELEASE-01）

## 回滚目标
- Production 提交：`00089637ecc2349ed250d6f7b19fa792e3fdd1ba`（当前 release = ES-DINE-IN-TABLE-TRANSFER-01，`/api/version` webSha 已核对一致；2026-12-26 更新，此前为 8cedd77cd）。
- Vercel 部署：`dpl_UNPb1topeQzcjVqZMRfxCR3Pb3Ed`（ES-DINE-IN-TABLE-TRANSFER-01 记录的 deploymentId）。
- 数据库：无迁移、无 schema 变更（`prisma/schema.prisma` 与 `prisma/migrations/` 在 release 与 main 之间无差异）。回滚不涉及数据回填。

## 回滚方式
1. 首选：Vercel 部署层回滚，把 Production 别名指回 `dpl_UNPb1topeQzcjVqZMRfxCR3Pb3Ed`（Owner 在 Vercel 控制台或 `vercel rollback` 操作；需 Founder 授权）。`release` 分支受 ruleset 保护禁止非快进推送，因此不回拨分支指针。
2. 备选（需再走一次验证器/控制提交流程）：在 release 上以 revert 提交生成新候选，按同一发布治理推送。
3. 回滚后核验：`GET /api/version` webSha == `00089637e`、`npm run test:smoke:prod`、标杆门店只读核验。

## 触发条件（任一成立即回滚，先回滚后排查）
- `/api/version` 的 webSha / webRef / environment / releaseId 与候选不符，或 smoke 失败。
- 收银台（`/cashier`、`/desktop/pos`）无法进入、操作员免选把收银员带进错误身份、POS 会话被旧会话覆盖。
- 同机客显不再同步购物车 / KHQR，或 `display-config` 接口报错。
- Desktop 心跳节流导致激活 / 续期失败（观察 `DesktopDevice` 状态与 ops 设备中心）。
- Vercel 运行时错误明显上升；门店报告收银中断。

## 对门店与终端的影响
- Desktop 壳从云端 Production 加载 `/desktop/pos`，发布与回滚都即时作用于所有已安装终端，不需要新安装包，也不改设备绑定、DPAPI 凭据、离线账本、打印配置。
- 本次无本地协议 / schema 变更，离线账本与本地数据在发布前后兼容。
- WP-A（#242）只是减少心跳写入频率，回滚即恢复原频率，无数据影响。
- Diamond 营业中不操作；真机先在 V727 台架复验。

## 不在本方案内
- Desktop 安装包发布、门店升级、数据库迁移、生产配置 / 信任变更：均未授权，与本次云端发布无关。
