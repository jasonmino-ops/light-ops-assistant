# Phase 2 — Print Add-on Store Binding Investigation

任务类型：L3 身份交接与安装器构建后继修复。状态：最小源码修复及独立审查 PASS；真实门店恢复 NOT VERIFIED；完整 Desktop RC3 构建等待精确冻结后继本人签认。不是 Commercial READY、FIELD VERIFIED 或 CLOSED。

## 现场及根因证据

V727/100.108.88.51/PC-20260119FZUI，Windows10 x64，既有 Administrator SID500、真实应用为 Medium/elev0。只读采样时间2026-11-23T05:47:55Z。Desktop0.3.0-rc.2 与 Add-on0.1.0-commercial-rc.11 TEST ONLY 均匹配当前 RC2 rebuild.1 归档；rc11是合法组件，不是来源不明的旧版。当前完整安装器SHA f9a198ec7e8302e4b93cc5b3672a1ef2d38a9e2026d4eb4ca55d6ba490cc5990。Desktop ASAR602b483e61ec15c61a11bb17b73a75bc444417398d893fd33009b10e41a33184；AddonASARcbe672c9f245dd77b2d3a1d7a0cb8753f0a64494be65293d6c7e7e6fcc6fdebb。Provider源码7785be145d5259991038d17839d322e2694e338c（0.1.0），实际进程已完成连接、handshake、注册及health；未把缺少独立manifest文件误判为未安装。

Desktop已绑定ST04C05602，云端ACTIVE；PrintChild APPROVED/ACTIVE，创建及idempotent recovery审计均成功。不是未创建子身份或缺少云端API。Provider已启动。未发现本次启动Desktop日志error/warn，但日志不足不等于无故障。

Founder提供当前UI错误码PRINT_CHILD_HANDOFF_UNAVAILABLE。实际handoff文件已不存在，当前无Add-on持久profile；该码只证明当前无法消费handoff。旧reader会在解密/解析失败后删除claim，后续读取可能覆盖首次错误，因此历史第一次消费的具体异常仍UNKNOWN，不追认它必为解密异常。

**确定的源码缺陷及实机合成复现：** Desktop使用自己safeStorage加密，而Add-on在另一个Electron profile中解密。原生隔离B实验中33writer自身roundtrip成功，44reader自身roundtrip成功，但跨profile失败；同版本33不同profile也失败。故障来自跨profile加密合同，不能仅归咎33→44版本。实验使用固定合成文本、独立profile和官方已校验runtime，无真实身份/HTTP/打印。

**独立的收银会话缺陷：** 旧打印设置入口调用PosSessionBridge.issue重新请求/api/pos-session/desktop。只读数据库证据显示同设备原会话先后被SESSION_REPLACED撤销，与两次设置/PrintChild准备时序一致；源码直接证实该入口重新签发。managed收银入口还受Add-on身份/profile就绪路径阻挡。未配置打印机不应使Desktop入口不可用。

门店printKitchenTicket=false，对应FRONT_ONLY；Add-on没有已持久化profile，UI默认FRONT_ONLY仅一致性线索，不是同步成功证据。FRONT_ONLY/SHARED_PRINTER属于票据角色配置，与USB/TCP传输模式不同。未改云端设置或本地打印机配置。

## 最小修复

Product11b268d436da12015c97390dc38ab97230db3607，父d909a66d；25路径。两个相同Windows helper以受限管道调用固定系统PowerShell CurrentUser DPAPI，仅保护跨应用handoff。自身持久凭据仍各自safeStorage。保留服务器授权、门店/子身份校验、schema、60秒有效期、随机nonce、原子一次性claim和安全停止；不复制任何商户身份，不读取真实LocalState密钥。

boundAt在服务器确认后生成并持久复用；POSproof复用pending/valid会话，不再为设置入口轮换；managed收银通过原current-user注册/实体文件校验后无参数启动Desktop，不使用PrintChild权限获取收银身份、不启动打印poller。诊断保留首次错误，失败UI结束“正在启动”。两处严格版本识别及封装同步为Desktop0.3.0-rc.3/Addonrc12。

P1 Provider冷启动恢复、Provider源码及V3 Ledger/Outbox、Owner/Lease/Fence、UNKNOWN和打印执行/探测语义未改。历史476路径中473字节不变，3个身份/session修复文件有意改变；不能宣称全部P3字节不变。已有配置profile若绑定stamp不兼容将安全拒绝；本轮不改profile/journal以强行通过。

## 验证

| 项目 | 真实结果及范围 |
| --- | --- |
| 相关Desktop测试 | 27/27PASS；独立重跑27PASS |
| 相关Add-on测试 | 115PASS；独立子集92/92PASS |
| 全量Add-on | 713PASS/1既有SKIP/0FAIL，fake TCP仅loopback；首次12个sandbox EPERM保留 |
| 类型与Desktop编译 | PASS；新规则后Desktop类型再次PASS |
| Windows候选源码C | 33→44两轮真实CurrentUser DPAPI消费PASS；一次性/身份/绑定时间稳定；四个实际源码模块SHA绑定Product；纯合成，无云端真实身份 |
| 受影响安装/Foundation子集 | 224/224PASS，精确Provider夹具恢复后 |
| 新RC3与旧RC2/RC1规则 | 204/204PASS：73/72/59，无SKIP；初始新夹具旧目录4FAIL保留 |
| 全量Desktop | 原始764项620PASS/12FAIL/132pending，NOT PASS；新版本匹配缺陷已改，脏树两项已干净复测，Provider缺失setup已恢复；9项旧Phase1断言FAIL仍保留 |
| Root CORE | 当前只读清单审计BLOCKED：cashier-large-cart-query.test.cjs未入两张清单；没有执行或假称PASS |
| 独立复审 | Product源码PASS、原生C限定PASS、精确grant纠正PASS、精确Foundation技术/治理PASS；均独立Codex而非Claude |

原始失败、复测结果、差异归因和审查范围均在同目录JSON/log/INDEPENDENT-REVIEWS.md；未删除测试、调整断言制造通过或改变发布守卫。

## 构建与授权状态

原Add-on构建器已生成唯一rc12 TEST ONLY；implementation/built sourceb692180349b60bf595aeaa6fd6e2fd757762690e；manifest保留原治理sourceCommite4563bbf0dd0e61606dcd6bcb37cc83862abdb30与独立implementation字段，不混淆。

- 安装包：/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.3/partial-add-on/artifacts/E-Shop-Network-Print-Addon-TEST-0.1.0-commercial-rc.12-x64.exe
- SHA-256：bf8f36baac4290a75045fdd91136cf74b5566af8f1b650107d79a48fab9f365f
- 原manifestSHA：b0616410b2f91ecf8ebb2fee883da8000defd02ce546fed0dade87be9f408504
- 精确44输入mapping：83e8bd9b7027269231f38e9fd4a9e1234974176c93aa52e311dfb04b0eb358cc
- Provider保持7785，输入清单记录33源码/79产物SHA；无未知二进制。

只有非Freeze的精确Add-on授权记录依法受控进入main：8049f88初始记录、3a0d97ad最小祖先字段纠正。原29记录保持不变。错误base导致原守卫拒绝的日志保留，纠正经独立复审；共同授权祖先为ce7，观察main与共同祖先不能混用。真实可信main读取与原ScopeGuard/原构建器均PASS。产品分支未推送、未合入main。 授权登记后再次只读确认Production仍为b36c47e137693e067a7d26d40706df8f89610f29/READY；截至该次查询未观察到main3a0d97ad的匹配workflow run，CI NOT VERIFIED/UNKNOWN，不是PASS。

完整Desktop0.3.0-rc.3安装包尚未生成，InstallerSHA=NOT GENERATED，不能用Add-onSHA替代。精确Foundation候选dbe1eef7ead383607c3415d678ac00880a984e1a；payload54d69f43f026365dc269e36686e4a70a45b8316a401fb6e4bf4e225679fe476d；snapshot14b434860ab36968ef6935b0d07e48c1dbab897b3cddabf8ab08cd5a1448a462。当前receiptPENDING/null，实际policy拒绝RC3_TRUSTED_RECORD_NOT_REGISTERED，未绕过。

## 下一项Gate与待验

WorkflowV2§6要求Founder本人精确签认新L3冻结后继，不能继承旧RC2签认。已提交同目录RC3-FROZEN-SUCCESSOR-SIGNING-REQUEST.md（8条精确规则/记录），获实际签认后方可receipt复审、可信登记和原完整构建。

随后实际V727恢复仍需区分权限：最新边界禁止Production数据库写入，而正常认证/POS Session/PrintChild准备会写运行状态、会话及审计。未为取证触发这些写入，未重新绑定/刷新真实身份或启动新包。构建后先提供限定当前设备的正常验证方案及实际API副作用，经适用授权后实施；不能制造handoff、放宽身份校验或改配置绕过。

ST04C05602实际识别、状态一致、配置页面、无打印机收银、RC3安装及重启恢复均NOT VERIFIED。固定C:/Windows PowerShell、普通非管理员/其他SID、已配置旧profile与Run后台启动范围尚待验证。USB/TCP实体打印、断线恢复、UNKNOWN和去重FIELD均NOT RUN；未连接打印机或发送任务。

本轮未修改Diamond/其他营业设备，未做Production部署、数据库写入、migration、正式Release。V727仅只读观察及隔离合成加密诊断；真实商户应用和凭据未改。当前工程OPEN/BLOCKED，等待必要的精确签认，不宣布FIELD/CommercialREADY/CLOSED。
