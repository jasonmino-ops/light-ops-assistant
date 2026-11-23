# ES-DESKTOP-FNB-HYBRID-PRINT-01 · USB身份兼容修复与Owner交接准备

日期2026-11-23，Asia/Phnom_Penh。类型L3限定工程实现/隔离只读验证；状态 **SOURCE REVIEW PASS / 未安装 / 未打印 / Owner交接NO-GO**。

## 修改结果

Product `b3a9520d31ba761301f45ce743afc320c7c7b666`，分支codex/es-desktop-fnb-hybrid-print-01。仅7个文件：共享windowsUsbIdentityScript，发现和spooler两个消费者，Windows身份用例及两份内存fixture，USB配置说明。无新依赖/服务/凭据；未修改Ledger/Outbox/SharedCore/Owner/Lease/Fence/UNKNOWN/Provider/PIN/POS/Print Child及安装器行为。

旧USB Monitor映射仍可使用；兼容原生USBPRINT PortName+直接物理USB父实例。全量核对原生父设备/端口元组，拒绝旧映射与当前端口冲突、同实体跨端口、重复/异常/缺失/不可读记录及非直接父链。保存的是完整实体USB实例，端口仅是必须匹配的当前路由，不自动改队列或跟随端口变化。发现与独立提交前worker使用相同规则并重新读取。原5000ms探测、10000ms提交、队列唯一/在线/非共享/非默认/空闲、一次GO和UNKNOWN边界均保留。

独立初审发现“旧登记A掩盖A已移到另一原生端口”的遗漏。纯内存复现READY/expectedFAILED，已保留初始FAIL；修正跨端口对照后原反例拒绝，独立源码复审PASS。初始32/32+9/9不冒充修正后证据。

## 验证

| 检查 | 实际结果 |
| --- | --- |
| 修正版V727 PowerShell5身份语义 | 34/34 PASS，全部内存读桩，无真实配置/打印 |
| 未改写的完整worker probe与发现消费者 | 10/10 PASS，包括旧端口冲突/错队列/离线/拔线/替换设备；全内存桩 |
| 针对性USB/V3/TCP/账本/Owner/P1/P3回归 | 201 PASS / 0 FAIL / 2 Windows平台SKIP；对应PS5语义另有真实执行记录，不谎称Mac执行Windows单测 |
| Typecheck / compile / Scope / source diff check | PASS；本地编译不是安装包构建 |
| 实机只读解析 | 最终修正版778ms识别USB003的物理实例；未修改队列 |
| 实机只读worker probe | 短stdin传输返回FAILED，符合当前USB001错队列应拒绝的断言；含SSH1597ms。没有进入OpenPrinter/GO/Submit，无打印字节 |
| 原长命令probe | exit1/空输出，保留FAIL/UNKNOWN；不推断唯一原因。短传输是单独新证据，不改写原结果 |
| 完整Desktop回归 | 621 PASS / 12 FAIL / 282 SKIP，整体FAIL |
| 同依赖未修改RC4对照 | 620 PASS / 12 FAIL / 280 SKIP；既有全部测试状态不变，12失败ID完全一致；本轮只新增1PASS+2平台SKIP，不用waiver变绿 |
| CORE | 只调用canonical runner的只读清单审计，发现cashier-large-cart-query未分配，BLOCKED；没有执行会访问DB的CORE测试或改清单 |
| 冻结核心/P1/P3/安装器 | 17个明确关键文件与e000逐字一致；不泛称所有USB冻结引用未变，两个消费者变更仍为待正式后继准入的封存候选 |

新解析器保守拒绝无法证明的其他原生USBPRINT记录和不支持的父链；多厂商/多设备与正确新队列的实际READY/持续打印需后续FIELD。当前V727仍旧RC4二进制，未装本修复；原进程/配置/身份没有因本轮测试而更新。当前“前台”和旧测试队列仍USB001/offline，USB003实体在场，队列任务0。源码修复通过不等于现场已恢复。

## 双角色配置与业务开关

已有V3 schema和SharedCore支持FRONT USB+KITCHEN TCP，无需新架构或合同。已准备非应用JSON：FRONT前台/USB003/USB VID0483 PID5743 serial1C7D118C0000；KITCHEN192.168.18.229:9100；精确绑定ST04C05602/storecmqjgcn05000204jo83w65tja/devicecmwsu4zip001s08l4a3464hkt。revision1仅基于原端点文件缺失，执行前重读，禁止覆盖漂移。Windows活动队列改到真实端口尚未执行。

Production网页仍旧网络Addon入口，不会把USB队列保存为V3角色。已有设备绑定CLI可准备隔离配置，不把Production网页部署列为必经；配置保存不等于Owner/USB执行通过。门店厨房flag=false，API元数据->cashier开关->厨房Ticket/角色生产，Runtime端点独立；本轮不打开真实厨房业务。详DUAL-ROLE-CONFIGURATION-PLAN及单字段PATCH待批范围。

## 旧Owner与历史任务

最新限定SELECT见FINAL-CLOUD-READONLY，13:51:18Z（本地20:51:18）：oldOwnercmv7pcvbz000206lat4q50o87，epoch1/state4744/V3_ACTIVE，lease早已过期，有效batch0，7PENDING/1未过期/claims0/attempts0，kitchenfalse。没有领取/回报/重放/删除/改状态或触碰Ledger/Outbox。

**当前不具备完整受控交接并恢复打印条件。** 旧Owner真实停机/隔离、操作者OWNER会话仍未证明；7旧票物理结果UNKNOWN。现有两阶段handoff可封存为“保持BLOCKED_UNKNOWN”的精确草案，未获执行批准。即使交接完成，Ops FINALIZE仍按7条PENDING阻断（没有TTL过滤），等待过期不能绕过。Owner归属交接、执行激活、旧任务处置和厨房开关是独立动作；不直接调用内部函数/SQL绕过Ops守卫。

OWNER-HANDOFF-CHANGE-PLAN给出目标、CAS4744->4745->4746、相同confirmationId、旧batch集合封存、quarantine、审计、FAIL/UNKNOWN停止及禁止自动重发。需要Founder另批云端变更且历史任务准入问题先有合法独立决定；当前不建议批准执行或激活。

## 后继安装包准备与下一步

构建准备清单SUCCESSOR-BUILD-PREPARATION绑定本Product和3锁文件、未改Provider7785/Addonrc13来源、拟议0.3.0-rc.5。**没有生成新EXE或Installer SHA**；当前源码元数据仍rc4，不拿修复后字节冒充原RC4包。新版本元数据与精确Foundation/冻结后继尚需准备、独立审查、Founder本人签认及正式登记，不能继承原RC4签名，也不修改现有守卫。

后续最小事项：完成受控新包准入和获准V727队列/安装验证；独立解决旧Owner隔离及历史7票安全准入决定；取得单独Owner/必要厨房开关写入许可。只有上述条件通过，才准备每角色一张全新TEST/NO SALE诊断，分别记录系统终态和现场纸票，同一请求精确关联；UNKNOWN停止不重复发，不用真实销售/订单/付款/库存模拟。本轮不自动进入真实打印。

独立源码/计划审查均为Codex，非Claude，不宣称FIELD VERIFIED/Commercial READY/CLOSED。未Push/Merge/Deploy/Migration/正式Release；Diamond未连接或修改。Production前读b36/READY保持原部署，现场正常鉴权审计不等同本轮主动业务写入。工程证据本地提交，真实Vault另附最终索引；未使用Docs-only lineage例外，沿用本次新鲜CONTENT_SUBSET provenance PASS、STRICT ancestryNO。
