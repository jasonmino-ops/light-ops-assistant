# Founder authorization — ES-CASHIER-REGRESSION-01

Source: actual Founder message in the current Codex conversation on 2026-12-02.
This is a verbatim source transcription, not agent-generated approval.

## Original message

Founder 批准 ES-CASHIER-REGRESSION-01 本轮精确路径授权登记及最小修复。

以已封存的四文件修复包为授权边界，按现有 engineering skill 和仓库治理规则，自主完成 ACTIVE 精确授权登记、候选修复、测试及提交。

目标：

1. 最高优先级恢复 Diamond 交班入口、销售统计及交班打印完整链路。
2. 交班入口固定于左栏底部，不受商品分类数量及窗口尺寸影响。
3. 零售商户彻底隔离平板点餐界面及相关无效轮询。
4. 保留餐饮平板点餐及已有订单恢复能力。

不得破坏原有收银、支付、打印、交班统计口径及权限，不扩大修复范围。

完成标准：

* CORE 全部通过，不得绕过冻结守卫。
* 已有 14 项浏览器回归测试全部通过。
* Build、Scope Guard、Release Lineage 通过。
* 完成交班打印链路的可执行验证。
* 形成可信、可发布的候选 commit。

不回滚昨天的平板点餐版本，不修改生产数据，不扩展功能。

授权范围不包含 Production 发布。

无需逐步向我申请中间操作授权，自主推进至 Production Release Gate，仅汇报最终结果、剩余风险及发布方案。

## Binding and action interpretation

Product manifest SHA-256: 603b6020b6f620ff472fd5b37b44a39a7e0a647174c13c754275f3572ea7a709.
Development main: 1f29aa5aade83e464f619ff51b75d7f32dcde855.
Production: eb258e0f857a2241574f3ed707ef4968916d0dd0.
Scope is the four exact product postimages in product-manifest.json.
Only necessary task-specific governance registration, existing-reader exact dispatch and independent adversarial tests are additive.
The requested ACTIVE registration is interpreted under AGENTS §8 as a governance-only trusted-main bootstrap; product main merge, release-ref mutation, deployment, migration, business data writes and physical effects are excluded.
No old tests, original Scope Guard, lane manifests or freeze assertions are weakened. No CLOSED exception is reused.
