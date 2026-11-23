# ST04C05602 精确 Owner 安全交接方案 — PREPARED / NOT AUTHORIZED / NOT EXECUTED

## 当前判断

**完整受控交接并恢复打印：NO，不具备条件。** 旧Owner实际进程停机/隔离、有效既有OWNER操作会话与完整现场快照未证明；原7条PENDING物理结果UNKNOWN仍保留。至少1条尚未过期。新USB源码候选未安装、活动Windows队列仍错口/离线。不能把无心跳、租约过期、claimAttempt0或physicalCompletionKnown=false解释为没有物理执行。

可信目标：V727100.108.88.51/PC-20260119FZUI，门店ST04C05602/storeIdcmqjgcn05000204jo83w65tja；当前oldOwnercmv7pcvbz000206lat4q50o87，拟newOwnercmwsu4zip001s08l4a3464hkt。最近受限SELECT见CLOUD-PREFLIGHT：V3_ACTIVE/epoch1/state4744，leaseExpired2026-10-20T16:05:41.901Z，activeBatch0。精确步骤执行前必须重读，不能使用此文档缓存作为CAS输入。

## 历史任务原样保全

七条原ID：cmwsu69ep000f08jzuf976ydq、cmvbx2kkg002g06l3kfxiofo2、cmvb2vz9r001706l0enukk5ka、cmvb2tzu6000u06l0ipxlj18v、cmv9uhgyk000806l8ai460t0e、cmv9u906e000606l3ymf89zx2、cmv9u1fsf000u06jkc2lkghtj。全部schema3/PENDING/FRONT/LOCAL_DESKTOP，claims0、attempts0、claim reservation不存在、executingAt/completedAt空。物理结果仍UNKNOWN，不领取/回报/删除/清空/标成功/人工改状态，不延长或缩短TTL，不借新票重放旧票。

未过期cmwsu69ep000f08jzuf976ydq expires2026-11-24T05:39:31.396Z；其余6条已过期。Ops服务readV3QueueState按statusPENDING/completedAt空/非HELD计数，**没有expiresAt过滤**，因此等待自然过期也不能使当前7条通过FINALIZE准入。当前OwnerAPI受控交接不清这些任务，Ops FINALIZE不能通过；若前序版本/handoff/V2门均满足，则因7票返回V3_EXECUTION_AMBIGUOUS。不得直接调用内部transitionV3PrintMode绕过Ops队列守卫，也不得使用已退休RAW SET_MODE。

## 可供Founder独立审批的非执行态交接草案

这不是现在可执行的批准请求；先完成旧Owner隔离、真实操作者身份及稳定独占窗口核验。若Founder未来仅批准归属交接，严格限定两个POST，保持BLOCKED_UNKNOWN，不激活或发行新batch；没有完整恢复打印含义。

现有认证路径：POST /api/owner/v3-print-control-plane，已有同门店OWNER会话；不创建/借用凭据，不伪造actorUserId/tenantId。Productionb36的路由、控制面服务及Ops准入源码与当前检查字节一致。服务端以当前ctx记录actor/audit，客户端不传自称的权限。

第一阶段拟议body：
```json
{"action":"CONTROLLED_HANDOFF","expectedStateVersion":4744,"intendedOwnerDeviceId":"cmwsu4zip001s08l4a3464hkt","confirmationId":"ES-DESKTOP-FNB-HYBRID-PRINT-01:V727:4744:20261123"}
```

仅在上述状态仍精确匹配且新device同tenant/store/ACTIVE才可另行批准。预期CAS后state4745/modeBLOCKED_UNKNOWN/newOwner，epoch仍1；lease为服务端绑定的handoff marker，quarantine至少覆盖所有未过期旧batch（当前没有）。写入仅controlplane和一条QUARANTINE_STARTED操作审计。所有PENDING、订单、付款、库存、Ledger/Outbox保持原样。

第二阶段必须先真实读回第一阶段结果，等待服务端quarantine结束并再次核对；同confirmationId、expectedStateVersion必须读取为4745才可另行执行。预期CAS后state4746/epoch2/newOwner，正常随机lease默认2分钟，**mode仍BLOCKED_UNKNOWN**；服务端撤销旧未撤销batch元数据并记录HANDOFF_CONFIRMED审计。执行前需封存实际将撤销的旧batch集合/数量，不用该步骤改任何历史任务。没有源数据证据不得预先声称只会撤销某一个batch。

任一步FAIL/UNKNOWN/版本漂移即停止；不自动重发、不换confirmationId。阻断态Owner变更没有自动回滚为旧执行权的承诺，不直接SQL还原epoch/lease。后续对旧Owner的恢复也必须新的正式受控交接与新审计。

## 当前不包含的激活

既有Ops路径的FINALIZE_V3_ACTIVE是独立授权动作，不属于上述两个POST；当前7PENDING按现有守卫阻断。需要Founder就历史任务的独立核验/处置范围另作决定，或另选经过授权且没有这些历史任务的隔离身份/环境。当前任务明确禁止修改历史PENDING，所以本方案不提供清理/强制终结快捷操作，也不替Founder判断纸票真相。

厨房开关PATCH、Windows队列写入、候选安装和实体TEST均独立于Owner归属，未执行。打印设备已确认隔离/有人观察，不重复索要该确认；但这不能消除旧票、权限、安装及队列准入缺口。
