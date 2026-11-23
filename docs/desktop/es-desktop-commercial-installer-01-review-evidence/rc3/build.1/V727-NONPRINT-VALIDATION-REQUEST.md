# RC3 V727 无打印验证：最小运行写入授权澄清

已具备：完整RC3内部包，原可信流程及Foundation/NSIS/组件校验PASS。Founder精确冻结签认已生效于规则main10c058f4；本材料不请求重复签认或商业发布。

- 安装包：/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.3/E-Shop-Desktop-Setup-0.3.0-rc.3-win-x64.exe
- SHA-256：e00b391db1a1561e0765985864901b6ed608b6fc742b71b13ebfcf7e5410166b
- Product11b268d436da12015c97390dc38ab97230db3607；Build8788de8c14b69d37e8c40eaf2b2c2118b6530eaa；Addonrc12/b692；Provider7785。
- 目标：V727/100.108.88.51/PC-20260119FZUI，既有SID S-1-5-21-2940716421-1445443513-1004396770-500。只用既有Medium非提权流程，不新建账号或改变UAC/RDP/系统权限。当前门店ST04C05602；既有DesktopDevice cmwsu4zip001s08l4a3464hkt，PrintChild cmwsu93r4000508jor1amjqfc；执行前必须重新比对实际身份，禁止重绑定。

## 需要澄清的权限

最新Conditional§7明确要求V727身份/POS/设置入口验证，同时保留Production不变；前次Phase2明确禁止Production数据库写入。已签冻结材料也把真实身份刷新列为独立边界。正常启动并非只读，不能把构建批准解释为上述写入豁免。

请求仅允许本次、该目标当前绑定身份的正常RC3流程写入：

1. 鉴权与相应API的DesktopDevice/PrintChild lastSeenAt、tokenLastUsedAt等正常运行时间字段。
2. 正常启动所需的该设备POS Session创建/替换及既有BrowserPosDevice元数据；验证打印设置入口不再重复签发或撤销该Session。
3. 已有PrintChild的正常服务器幂等恢复/验证及绑定审计；不撤销、不重新绑定、不导出或跨商户复用身份。
4. 本地当前用户的正常安装文件/登记、既有凭据保留、加密handoff和Add-on首次本地profile初始化。不得改云端商户打印配置。

V3仅允许读取现有控制面（包括该API正常鉴权时间更新），保持当前FENCED异机Owner边界。**不批准V3控制面ACQUIRE、RENEW、RECOVER、RELEASE、ISSUE_BATCH、模式切换或手工Owner/Lease/Fence操作。** 不直接执行SQL写入或用脚本调用持有真实token的API。

## 已知真实状态与停止条件

07:16Z只读V727汇总：Desktop ledger/outbox/endpoints、Add-on profile/journal均不存在。尚无已配置打印端点、未消费或待回报本地记录。RC3只暂存于V727专用目录，实际安装/启动尚未执行。

本轮Supabase SELECT只读结果：ST04C05602控制面V3_ACTIVE，owner cmv7pcvbz000206lat4q50o87（不是当前V727设备），ownerEpoch1/stateVersion4744，租约到期2026-10-20；共有7条PENDING打印任务，终态/物理边界字段未记录，实际物理结果UNKNOWN；runtime任务数0。过期不等于可抢占，PENDING不等于失败/可重放。本轮不修改或清理这7条任务。

执行前重查目标、当前身份、控制面状态、端点/ledger/outbox/journal。出现未知或已配置端点、待回报记录、未知执行/UNKNOWN、控制面Owner/模式变化、非当前设备身份时停止实际联网启动，保留证据。源码对异机Owner直接FENCED返回，不取得batch；本地outbox为空是必要前置，不能仅以无打印机判断无回报副作用。 上述保证依赖状态持续不变，不是API拒绝规则或永久零写入保证。验证窗口必须确认没有其他客户端或人员并发操作该门店的打印控制面；Runtime每30秒重读，其他人清空/转移Owner后可能在观察器发现前进入既有自动生命周期。无法确认独占验证窗口则不启动，保持NOT VERIFIED；不得为此修改V3核心或临时绕过网络/身份守卫。

## 具体验证顺序

1. 源码/receipt/manifest/安装包SHA及已暂存包读回；复核上述前置状态。只对隔离V727操作。
2. 使用现有安全退出路径及原安装器维护流程，保留凭据/配置及原RC2安装包，不强杀或清理Ledger/Outbox。以已验证的当前SID500 Medium受限令牌进行current-user安装；若无法安全退出或保持非提权则停止，不绕过会话隔离。
3. 正常启动RC3，不传端点provision、强制恢复、身份覆盖或启用打印参数。读取正常登录/已绑定状态；不重新PIN激活。
4. 经正常Desktop入口打开打印设置；验证Add-on识别ST04C05602、rc12、就绪但未启用/无端点，Provider已连接。重复打开仅检查UI及会话一致性，不点重新绑定、扫描发现、保存打印地址、Enable、TEST、补打或恢复按钮。
5. 用只读元数据/日志及数据库身份字段核对同一POS Session在设置打开前后保持有效，handoff一次性消费、无泄露错误；不记录cookie、token或deviceSecret。
6. 只读前后比较Owner/epoch/mode、7条打印任务计数/状态及本地queue。任何任务领取/回报或Owner状态改变不算PASS，立即停止进一步操作并报告；不通过重放/改key“恢复”。

不得执行真实/模拟销售或写订单、付款、库存；不得连接或探测未经确认的打印机；不得启用自动打印，不修改Production部署/schema/权限/商户配置/冻结代码或真实任务。Diamond不动。不对外分发或发布。

## 验收范围

仅验证V727软件安装、正常身份交接、门店识别、收银与打印设置入口解耦；不是实体打印FIELD、普通非管理员账户覆盖、升级回滚总验收或商业READY。FRONT USB + KITCHEN TCP仍需确认设备归属、物理观察及单独实际打印许可，并处理既有Owner/任务边界；本轮不自动进入。
