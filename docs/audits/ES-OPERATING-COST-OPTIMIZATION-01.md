# ES-OPERATING-COST-OPTIMIZATION-01 运营成本审计

2026-12-13，Asia/Phnom_Penh。项目工程治理记录。详细对账、原始平台读回、计量数值及验证证据保存在现有 Obsidian 成本基线及其内部证据目录。

## 审计结论

- 以供应商已付发票、同期项目用量、最近部署及生产只读指标对账。已付账款、未结算用量和预测分别记入内部账本。Supabase 重点核对计算抵扣、实例、出网、磁盘和备份。Vercel 重点核对回源传输、函数、观测、构建、边缘请求及 CDN 档位。GitHub Actions、域名和订阅使用各自付款周期核销。
- 继承 Web 顾客屏版本命中、省略重复大图，以及打印异常回执收敛的原有工程成果。用完整生产日复测单位请求双向回源字节和打印回执冲突次数。Desktop P2 与 Resource Efficiency 03 沿用原任务的兼容、验收和发布计划。
- 保留生产 Supabase Micro、共用 Staging 及仍有 Native Inventory 依赖的 Pooler。退役先复用原隔离测试入口核对受限角色与回退能力，验证备份可恢复，再由原任务解除审批与消费者依赖。资源动作仍受对应授权。
- 保留 v0 历史项目。付费工作区最近 90 日没有观测到生成活动，正式 E-Shop 项目由 GitHub 与 Vercel 交付。Founder 已批准停订。仅存 v0 的可复用源文件先归档，停订生效日、自动续订和下一期应付额由实际账务读回确定。

## 已实施的非生产优化

仅在三个历史测试项目上设置 Ignored Build Step。Preview、GitHub、ref 为 release 全部匹配时跳过构建步骤。其他情况沿用现有项目配置。手动复用 release 元数据时可以使用供应商的 redeploy 覆盖选项；整项回退恢复原 Automatic。三项目的配置读回通过，正式项目、域名与 READY 部署已核对一致。

不专门发起构建或发布。下一次自然且已授权的 release 由现有运营复核确认三个历史项目的状态及正式项目的 READY 结果。取消构建仍可能消耗部署配额与并发槽，账单节省按真实 CPU 分钟、计费取整和抵扣核销。配置读回完成时，本次优化尚无已实现现金节省。 [Vercel Ignored Build Step](https://vercel.com/docs/project-configuration/project-settings#ignored-build-step)

## 单店成本与持续复核

沿用现有成本基线，保留 5、10、20、50、100 店情景。用同一观察窗的生产 CDN 请求、函数调用及活跃店数或设备在线小时归一化，合并数据库用量和可归属的固定、变动费用。以团队 CDN 档位、费区、峰值容量、抵扣与 PAYGO 敏感性复核扩店成本。发布后用原量纲复测，现金节省由终账确认。现有运营复核跟踪 v0 后续账单及下一次自然发布结果，两者单独核销。 [Vercel CDN 套餐规则](https://vercel.com/changelog/flat-rate-cdn-is-now-ga-for-pro-teams)

本记录只有说明性内容，仓库变更不涉及应用、CI、部署、数据库或冻结资产。实地验收不适用于本记录。实际结算、账单核销和自然发布结果按各自原证据闭环。
