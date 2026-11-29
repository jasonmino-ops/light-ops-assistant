# ES-CROSS-DEVICE-PENDING-SALE-01 — Bootstrap结果与完整后继方案

状态：Bootstrap已生效；本包为独立审查通过的被动后继草案，尚无新增精确授权，不是正式业务候选或FIELD准入。风险：L3／高。

## 已执行的授权动作

- PR [#63](https://github.com/jasonmino-ops/light-ops-assistant/pull/63) 已于2026-11-28T11:35:17Z合入真实main，merge SHA `3fd1ceacde11788c0dd0bb71ec3011df479dbffd`。相对授权基线239594ac只有b2e270cf中的两份治理JSON，全部原始字节哈希一致。没有业务代码夹带。
- 合入前实际检查：main无有效rules/classic protection；精确两文件独审、Scope、schema、hash、diff通过。Vercel实际Production Branch=release，版本配置禁止main和非release部署，deploy hooks为空。GitHub连接器403后以已认证CLI完成获批PR动作。
- 合入后原seal五个受保护路径实际Scope PASS。四个未变路径继续有效；本包需要替换取消接口哈希，新增销售接口，故最终六路径在当前真实登记下正确BLOCKED两项。
- main checks/actions未触发，未记为PASS。release仍65a23a780d16d607a0f8f818289e96c886eb1a60，正式域名仍指向dpl_EraxN49WoWBSJfKKMJL3ecFPMfNk。
- 在干净3fd基线实测Lineage：CONTENT_SUBSET PASS，STRICT ancestry NO；这只是开发provenance，不能宣布发布准入。

## 本次只申请新增差异

[精确33项输入清单](SEALED-CONTRACT-PROPOSAL-MANIFEST.json)与[26项实际新增/替换差异、前后哈希及目的](NEW-DELTA-PATHS.json)集中承载全部剩余内容；7项原批准输入保持不变并引用source718，不重复复制。

- Source manifest SHA256：`ffdf27beeceff1b5615136dc37a79f5252f3b97f525ecc46e91a22ab60c53f70`
- 完整源码补丁 SHA256：`6ecd33ddc3d46060c8956acc7a01e002c159cc0d1f745e035ccc23f82ddf6cbe`
- Contract/fixture补丁 SHA256：`406ca44714baf3af7546fe733ac0d5a9ba6ffe84d69d8bcfdf66968b2b491e8b`
- 最终验证记录 SHA256：`7460a1e6ee406997710e517159761e5ff66b6f154c21e8314cebba5495f2e2da`

| 新增/替换范围 | 必要性与边界 |
|---|---|
| 原单service、HTTP、3个旧写入口 | 创建201／已存在PI409／云端200重放；真实提交变化才通知；混合来源、状态、门店、创建人必须整单验证，不绕回旧弱分支 |
| `/api/sales` DEFER事务 | 唯一新增第6个Scope路径；原创建事务内记录原币种与完整行快照，不新增模型、schema或交易体系，不补写旧单 |
| 3个旧UI、Panel、共享UNKNOWN hook | 发送前写入同原单/操作的共享标记；存储失败不发送；跨入口、重挂载及await期间守卫；旧H5/BOTH/Relay顺序和key保留不变 |
| zh/en/km、PG/browser fixtures | 对应人工核对文案与真实证明fixture、取消矛盾/原币种/PI证明负例；不删除既有隔离、竞态、回滚和打印保护 |
| 专属strict verifier与负例 | 独立精确任务登记、完整树/HEAD/index/工作区/历史/制品证明；不改旧Native/shift/printing reader，不借旧授权 |
| 3项既有失败测试＋堂食／ORDER-SYNC／Native HTTP及支持helper | 仅在真实精确新登记成立时识别共享委托合同；旧分支与负向断言保留，不改Known Failures或制造绿色 |

业务修正14项＋fixture2项＋contract10项，共26项新差异，最终完整输入为23项产品/fixture＋10项contract=33项。原12项中6项内容变化需按新哈希签认，其余6项继续复用。原5个保护路径中的4项哈希不变，取消接口替换哈希，再增加`app/api/sales/route.ts`形成6路径Scope后继。

## CORE根因、基线与关联风险

| 测试 | 实际失败／风险关联 | 后继方式 |
|---|---|---|
| cashier-realtime-integration | 旧测试在route内寻找事务/提交后notify源码标记；共享adapter委托不再内联。该交易路径本任务直接修改，不能豁免 | 真实执行shared HTTP/service，断言提交后通知、无await、no-op/拒绝/回滚不通知，保留旧分支 |
| es-tray-device-print-contract | 历史shift/native后继不识别本任务，返回blocked=true；本任务改Cashier整文件 | 专属精确33输入校验，无旧reader放宽；原打印隔离/UNKNOWN负例保留 |
| v3-reprint-recovery | 同一旧冻结后继阻断；恢复链直接相关 | 同上，原V3核心及已封存RAW/物理边界断言保持 |
| dine-in-m1-contract | 完整接线后新增：旧断言寻找checkout内联堂食拒绝位置 | 真实共享验证在付款写入前拒绝堂食；不改堂食状态机 |

最新真实main3fd控制：105执行、102通过、3失败。最终33输入隔离树：105执行、101通过、4失败。无skip、漏收集、环境失败或失败豁免。额外桌面兼容失败已经用等价布尔守卫顺序修正，旧测试22/22，未放宽标准。原始日志、完整summary及差异归因均在evidence与CORE-COMPARISON.json。

新合同记录尚未进入main，专属reader在真实main上必须返回null；因此当前RAW CORE继续BLOCKED是门禁事实，不是正式准入PASS。

## 验证证据

隔离完整构建通过、双端浏览器/API/DB流程通过、8项合同负例测试通过、39项写入口负例通过、120个布尔组合与旧支付断言通过。14项实际PostgreSQL服务测试依据16个完全不变依赖哈希复用，范围不含完整库存触发器/旧包装器HTTP；这些另有真实源码VM与浏览器证据。输入33项测试前后完全相同。

完整INTEGRATION28、实际ACTIVE新记录后的正向准入、最终正式业务候选及FIELD未执行。Desktop现有foundation中的Payment/Scanner/business与继承startup/Prisma识别失败保留为未来发布债务，不修改其脚本、不声称发布PASS。V2原不变量、V3核心、schema/migration、Scope/Lineage实现及旧读取器保持原字节。

详细命令与逐项哈希见FINAL-VERIFICATION.json、AUTHOR-REPRODUCER.md及replay。Next3109与临时PG55479已停止；实体出纸/真实资金没有测试，所有测试订单均为loopback合成数据。

## 一次新增授权与执行顺序

1. 精确批准本包26项新增差异／33输入身份、6路径Scope、窄冻结合同及明确的旧成功语义替换：缺原币种或支付证明的旧单停止新收款/首次打印；错误PI/混合订单拒绝；不扩大员工权限。
2. 按METADATA-DERIVATIONS完成真实批准原文/登记时间、有效期、正式独审文件哈希、6路径scope交叉摘要、已创建的被动准备commit与逐文件artifact哈希。源码/路径/内容摘要不可改变。实际ACTIVE记录在档案之外，不递归改写已封存模板。
3. 取得这次新增明确授权后，仅将10项可执行合同/测试及Scope、Contract记录、正式review三份必要治理文件（13路径）进入可信main；不包含业务代码合并。届时再核验保护、checks和部署策略。
4. 在原获批feature分支本地整合已签准备commit和真实治理main，落地精确业务/fixture差异，重新实际运行Scope、catalog、Build、CORE、数据库/HTTP/业务回归及独审，形成正式本地业务候选。
5. 仅在适用门禁与真实设备条件满足后进入FIELD Gate。Production最小投影、Selective Release验证、部署、migration、正式发布、业务main合并仍需各自授权，不能用CONTENT_SUBSET替代STRICT。

本轮被动docs准备commit属于已授权取证/候选准备；模板中“批准后”指后续ACTIVE登记及填入准备commit/map，不要求重新生成这份档案。FINAL-VERIFICATION保留子代理尚未同步Vault的生产者快照；父代理同步状态以最终交接和真实Vault追加记录为准，不冒称业务完成。

## 保留的产品和现场边界

- 缺原始币种/PI证明的旧单继续可核对，不能猜测面额、自动收款或补发。新创建普通云DEFER在原事务内捕获证明；没有生产回填或migration。
- 新原始FRONT／单笔恢复的身份去重覆盖新共享入口；原有明确人工副本仍是独立意图，不声称全局副本去重。相同浏览器UNKNOWN也保护旧详情打印入口，H5/打印顺序与核心不改。排队或CROSSED不代替实体纸。
- 初始建挂单与既有PosSession购物车恢复保留source718行为；新原单结账不重建购物车，不将其证明扩大为所有创建销售的幂等保证。
- Diamond原单ID`cmx050wu1002508l5y304grfa`／`S-20261128-ST883DC00C-0363`，19:27:14柬埔寨时间只读仍PENDING_PAYMENT、PI=[]、云任务=[]。实收由Founder确认；方法、实际时间及实体纸仍未确认。禁止再次收款、重建订单或绕过打印。待现场核实后由WB从既有销售记录原单入口补记，实际实收与系统入账时间分开，打印单独核验。代理未操作真实交易。

## 停止点

本轮实际main合并只有获批两JSON（PR63），无部署/生产数据写入/migration/正式发布/FIELD。正式业务源718仍未改，当前33源只在隔离草案和本目录.txt中。新增精确授权、实际登记和完整回归尚未完成，因此不能正式接线为可发布候选。

## 集成环境依赖完整清单

INTEGRATION-DEPENDENCIES.json列出全部28项原manifest、来源哈希、依赖类型、环境变量名及当前实际执行状态。原有27项已经同时要求不同数据库URL命名（light_ops_test与native_inventory_test_*），新DEFER另限定55479/cross_device_defer_test；当前canonical runner给子进程传同一环境。不能靠削弱本地库守卫或伪造aggregate把这一既有fixture前提变为PASS。后继生效后的受影响SQL/HTTP/浏览器回归按明确的安全fixture分别实跑，所有原始结果与全局aggregate阻断状态保留。当前不扩大为全局runner重构或环境失败豁免；未来若进入要求aggregate全绿的发布门禁，须先满足其合法环境/编排条件。Native库存应分别验证实际source与Production-shaped既有迁移的本地fixture，绝不在生产执行迁移。
