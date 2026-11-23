# V727 双角色配置方案 — NOT APPLIED

目标ST04C05602/storecmqjgcn05000204jo83w65tja/devicecmwsu4zip001s08l4a3464hkt。只准备、不落盘、不调用运行中IPC、不更改队列或厨房开关。

| 层 | 当前/要求 | 最小适配 |
| --- | --- | --- |
| USB实体身份 | USB\VID_0483&PID_5743\1C7D118C0000，USBPRINT直接父链可证明 | 本轮共享解析器兼容已实现；端口只是当前路由条件，身份始终是完整物理实例 |
| Windows队列 | “前台”和旧测试队列均USB001/offline；实体PortName为USB003 | 后续单独验证后仅调整活动前台队列到USB003并在线、非共享/非默认/空闲/唯一。当前没有执行，旧测试队列/历史不删除 |
| V3 FRONT | windows-usb精确queueName/portName/deviceInstanceId | 已有schema支持，无需新合同或硬编码商户ID |
| V3 KITCHEN | TCP192.168.18.229:9100，Founder确认；最后13:04Z零字节连通和MAC009D858E7EE1 | 已有KITCHENTCP支持，未来执行前重新验证路由、MAC/实体归属，不继承旧.53或历史MAC |
| 配置保存 | 当前endpoints.json不存在 | 复用现有设备绑定CLI或已部署的V3面板；revision1仅是当前空配置的草案，不自动覆盖漂移 |
| Runtime执行 | 当前foreignOwner/FENCED，无有效batch | 配置落盘不等于执行获准，实际打印必须独立满足Owner/batch/USB提交前探测 |
| 商业厨房开关 | printKitchenTicket=false | 不更改；诊断票不等于真实厨房业务启用 |

`V727-HYBRID-ENDPOINTS-DRAFT-NOT-APPLIED.json`沿用现有--v3-endpoint-provision格式。CLI只校验身份/格式/加密/revision，不做Owner/readiness；提交前/执行期守卫仍必须完整通过。正常V3设置read/queues可展示受限状态，save/test还须执行准入。本轮没有运行任何保存或测试请求。

Productionb36的management只打开旧网络Addon，它接受TCP host/port，不能将USB队列保存为V3 FRONT；新版PrintSettingsPanel只在仓库候选。隔离配置准备可用已有CLI，不把Production网页发布作为前置；标准商户操作界面配套发布另走授权。旧Addon不承担USB执行，不通过运行V2 poller兜底。

真实依赖已按Production源码核验：/api/cashier/store返回printKitchenTicket；Productioncashier把它保存为isKitchenTicketEnabled；本地销售仅在其为true时构造kitchenTicket/FRONT+KITCHEN角色，再通过已有V3 bridge提交。云端Network路径还受门店开关与商品厨房属性/路由约束。Runtime端点配置自身不会打开这些业务开关；KITCHEN本机诊断和业务生产分别验收。

需要将真实厨房业务开关改变时，唯一拟议请求为同门店已登录OWNER的PATCH /api/store/settings，body仅{ "printKitchenTicket": true }；先GET+核验ctx.storeId/tenant，再确认当前false。禁止夹带名称/币种/业务类型等字段；发生漂移停止。该请求未获本轮执行授权、未发送；它不代替Owner/batch或端点配置，也不追溯打印历史任务。变回false只恢复未来业务配置，不是撤销已发生物理打印的回滚。
