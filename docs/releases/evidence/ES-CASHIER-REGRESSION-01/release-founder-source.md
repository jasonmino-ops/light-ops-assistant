# Actual Founder Production Release authorization

Source: current conversation, 2026-12-02. Verbatim source; execution-window metadata are executor restrictions, not a fabricated personal timestamp/signature.

Founder 批准 ES-CASHIER-REGRESSION-01 进入 Production Release。

批准候选：
dc68a052b71718344dc2f335560dfdefd9a299b8

最高优先级：恢复 Diamond 正常营业，尤其是交班统计及交班打印。

沿用现有 engineering skill 和发布治理流程，自主完成：

1. 核验候选业务准入、最新生产基线及受保护 release，确认不存在无关变更混入。
2. 确认四项未执行的旧集成用例不构成本次发布阻塞，不得绕过强制守卫。
3. 完成 Production 发布，读回实际生产 SHA、READY 状态及 Release Lineage。
4. 验证 Diamond 实际收银页面：
    * 左侧交班入口固定可见。
    * 交班报表及销售金额正常。
    * 交班打印正常实体出纸。
    * 不再显示餐饮平板点餐相关界面。
    * 不影响正常收银及小票打印。
5. 确认餐饮平板点餐及已有订单恢复能力未受影响。

不得中断正在进行的交易，不得为测试制造虚假生产交易或提前结束真实班次。

本次授权不包含数据库迁移、生产数据修改、无关功能开发或其他候选发布。

如发布或验证失败，按既有治理规则执行安全止损，必要时回退至本次发布前可信生产基线。

现场验收通过后，完成 main、release、Production 血统核对、Release Baseline、冻结记录及真实 Obsidian Vault 同步，正式 CLOSED。

无需重复申请中间授权。仅在出现新的风险、超出授权边界或需要人工现场验收时停下来。
