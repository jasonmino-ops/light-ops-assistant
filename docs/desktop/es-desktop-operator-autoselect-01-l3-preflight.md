# ES-DESKTOP-OPERATOR-AUTOSELECT-01 · L3 Preflight / Founder 决策包与实施记录

| 项 | 内容 |
| --- | --- |
| Task ID | `ES-DESKTOP-OPERATOR-AUTOSELECT-01`（Founder D1 批准，2026-12-22） |
| 性质 | ES-DESKTOP-UX-01 / P4-1 Minimal Operator Boundary（`P4-1 FINAL FROZEN = YES`）的 **L3 冻结后继** |
| 状态 | `CANDIDATE — V727 自动化真机验证已执行；首轮身份冲突一项未通过，修复后重测通过；合并 PR 已获 Founder 授权，等待 CODEOWNER 审批`（第 0.9.9 节、第 13 节）。**当前候选以第 0.9 节为准**；第 0.7 节是首版候选 `3555fa503` 的历史记录。主动切换已由 Founder 暂缓（第 0.8 节）。**第 0 节优先于后文**，后文中被替代的内容只作背景保留 |
| 起草日期 | 2026-12-22 |
| 调查基线 | `origin/main@3e14cf7dc368e93a59884f4bd37e43e16df63b47`。任务简报给出的 `3efc6f17a` 是它的祖先，两者之间下列相关文件没有差异 |
| 实施基线 | `origin/main@d2170932818ce52510830cf1797461cbd52e580f`。首版候选分支 `claude/es-desktop-operator-autoselect-01`（保留在 `3555fa503`，未改动）；当前候选分支 `claude/es-desktop-operator-autoselect-02` |
| Production | `8cedd77cd29b4ecffba6faaf0d549e15e13da4bd`。仓库记录 `docs/releases/ES-RELEASE-MANAGEMENT-01-P2-CLOUD.json`（`RELEASED`）；实施开线前另用公开只读接口 `GET https://elifekh.com/api/version` 读回 `webSha` 一致。Release Lineage `STRICT` PASS（Safe Development Base = YES） |
| 相关文件与 Production 的差异 | 无：`app/desktop/pos/**`、`app/api/operator-boundary/**`、`lib/desktop-pos-auth.ts`、`lib/desktop-pos-client.ts`、`lib/desktop-owner-web-session.ts` 和静态测试在 `8cedd77cd` 与 `origin/main` 上内容相同 |
| 产品代码改动 | 3 个产品文件、3 个测试文件，见第 0.9 节。没有修改 `desktop/src` |
| RC5 | 没有接触 RC5 候选分支、RC5 材料或 Diamond；Production 只做了一次公开版本接口的只读 GET |

---

## 0. Founder 决策收敛（2026-12-22，本节优先于后文）

### 0.1 Founder 已决定

1. 认可 R-1 结论；R-1′ 登记为潜在缺陷；服务端操作员身份绑定校验是未来员工 PIN 功能的硬性前置条件。
2. 批准产品方向：设备授权有效、身份明确时直接进入收银台；本机授权与账号属于同一人、同一门店且权限一致时，优先使用 DEVICE。
3. 必须等待当前会话授权初始化完成后再判断，避免旧凭据导致弹窗闪现或错误选择。
4. 保留身份冲突确认、主动切换操作员、合法离线收银，以及原有权限和审计机制；禁止自动提升权限或错误归属交易。
5. 本次不开发员工 PIN，不改变设备兑换机制，不扩大 RC5 范围。

### 0.2 Q1–Q8 收敛

| 原问题 | 状态 | 结论或去向 |
| --- | --- | --- |
| Q1 START / Task ID | **仍需决策** | → D1 |
| Q2 情形 (a) | 已决 | 会话初始化完成后自动选 DEVICE |
| Q3 情形 (b) | 已决 | B2-D：同人、同店、同权限时自动选 DEVICE；不采用 B1 / B2-A |
| Q4 主动切换 | 方向已决（保留） | 守卫语义需要确认 → D2 |
| Q5 FIELD 安排 | **仍需决策** | → D3 |
| Q6 时序 | 部分已决（不扩大 RC5） | 合入和部署时点 → D4 |
| Q7 分工 | **仍需决策** | → D5 |
| Q8 R-1 | 已决 | R-1′ 是 P4-1B（员工 PIN）的硬性前置条件；本任务不处理 |

### 0.3 当时提交的 5 项决策（已于 2026-12-22 决定，见第 0.6 节）

> 本节保留当时的决策请求原文作为记录。D1–D5 的正式决定见第 0.6 节，实施结果见第 0.7 节，仍需决定的事项见第 13 节。


- **D1 正式 START 与冻结例外签认。** 批准以 `ES-DESKTOP-OPERATOR-AUTOSELECT-01`（名称可改）按 0.4 的精确范围开工，并签认对 P4-1 冻结的两处例外：
  - (i) 启动时的「显式选择」改为「身份明确时自动选 DEVICE」；
  - (ii) 4-0 决定 #7「不提供运行中切换」改为「按 D2 的守卫允许主动切换」。

  依据 ES-ENG-001 Founder Approval「Exception to a frozen baseline」和 Workflow V2 §6。产品方向批准不等于这两项正式签认。
- **D2 主动切换守卫。** 推荐：
  - 只在在线时可切换；
  - 只在收银台当前购物车**已知为空**时可切换。以现有 `cashier:cart-total-changed` 事件的 `itemCount === 0` 为准；还没收到过信号视为不确定，不允许切换。
  - 确认选择的那一刻再校验一次；
  - 支付中、结账结果页、有未结账商品时一律拒绝并提示；
  - 已挂单和已开台的堂食订单不因切换改归属，沿用各自写入时的操作人，与今天「重启再选」相同。

  替代方案：允许购物车非空时切换，当前购物车整单转给新操作人。这正是 4-0 禁止的购物车转交，**不推荐**。
- **D3 FIELD 安排。** 推荐 RETAIL 和 FOOD 各一台 Desktop（Diamond / 大东北，或沿用 Mino ST169E7000）。需要指定验收人，并决定归属核对用自然营业交易还是指定小额 CASH 单。
- **D4 合入与部署时点。** 推荐：开发、审查、本地验证与 RC5 并行（不进入 RC5 候选，不碰 RC5 分支）；合入 main 和 Production 部署在 RC5 现场验收关闭后再单独授权。原因是 Web 发布会同时到达 RC5 验收机。
- **D5 分工。** 实施方（Codex / Claude）和 fresh-context 独立审查方各由谁担任。PR 按现有凭据分工由 eshop-engineer 建立和合并，所有者审批。

### 0.4 最小修改范围（获得 D1 后才执行）

5 个文件。Scope Guard 已在 `origin/main@d21709328` 上用 `evaluateFile` 逐个实测，全部 ALLOWED：

| 文件 | 改动 |
| --- | --- |
| `app/api/operator-boundary/route.ts` | 新增只读字段 `sameAsDevice: boolean`，条件见下；现有字段和三处现有调用原样保留；任何异常返回 false |
| `app/desktop/pos/operator-autoselect.ts`（新增） | 纯函数，无副作用：`resolveStartupAutoSelection(body)` 返回 `'DEVICE' \| null`，**永不返回 ACCOUNT**；`isSessionHandoffSettled(...)`；`canSwitchOperator({ online, cartItemCount })` |
| `app/desktop/pos/page.tsx` | 只改 `OperatorBoundary` 组件内部：会话初始化等待、自动选择、主动切换，见下 |
| `tests/desktop-operator-boundary-static.test.ts` | 扩展断言；不改测试清单 |
| `tests/desktop-operator-autoselect.spec.ts`（新增） | Playwright 场景；不进 root 清单 |

**`sameAsDevice` 为 true 的条件（全部满足）：**

- 有 Desktop 标记，且边界开关为启用（沿用现有判断）；
- 设备会话有效，并解析到本门店的 ACTIVE OWNER（复用已导出的 `authorizeDesktopPosDevice`，不改 `lib/desktop-pos-auth.ts`）；
- 账号经 `authorizeDesktopPosAccount` 判定为 OWNER，且 `operatorUserId` 与设备 OWNER 相同（**同一人**）；
- 账号会话的当前门店就是本门店：`getContext(req).storeId === store.id`，只调用、不修改 `lib/context.ts`（**同一门店**）；
- 双方角色都是 OWNER（**权限一致**）。

**`OperatorBoundary` 的行为：**

1. **等待会话初始化。** 只适用于 Desktop 员工窗口（`window.eshopDesktopRuntime.isDesktop === true && windowRole === 'employee'`）。
   - 本窗口首次加载时，在交接窗口内（建议不超过 10 秒，与 `DesktopOwnerWebSession` 的 token 等待一致）既不弹窗，也不自动选择。
   - preload 写入新 token 后整页 reload；reload 后的加载立即判断。判断依据：`performance` 的导航类型是 `reload`，或本窗口 sessionStorage 里已有交接标记。
   - 窗口期满仍没有 reload（交接失败、设备未激活、窗口重建）：按现有规则判断，fail closed。
   - 普通浏览器打开 `/desktop/pos` 不等待，与今天一致。
2. **自动选择。** 只在「没有仍然有效的旧选择」分支调用纯函数。命中时执行的副作用与点击「OWNER · 本机授权」完全相同。
3. **冲突照旧弹窗。** STAFF、另一个 OWNER、账号会话在其他门店、只有账号、字段缺失或为 false、请求失败，都走现有弹窗。
4. **主动切换。**
   - 操作人标签改为可点击，保留现有文字。
   - 点击后：离线时不可用；购物车不是已知为空时，提示「请先完成或取消当前交易，再切换操作人」，不改变任何状态。
   - 满足条件时重新查询 `/api/operator-boundary`，打开现有弹窗。弹窗在切换模式下新增「取消」按钮。
   - 确认前再校验一次购物车为空。
   - 选择后沿用现有的 `saveDesktopOperatorSelection` 和 `desktop-operator-selection-changed` 事件。
   - 重新查询会刷新账号角色，顺带缓解 R-1′ 里「标签显示陈旧角色」的问题（不替代服务端绑定）。
5. **只读监听购物车事件。** 监听现有的 `cashier:cart-total-changed`（`lib/customer-display-cart-event.ts`，`UsbCustomerDisplayBridge` 已在用）。该事件只要在 `/desktop/pos?mode=pos` 下就会发出（`app/cashier/page.tsx:1673`），不需要修改收银台：

- 购物车每次变化都会发出（`:3669-3700`）。空购物车在选品步骤发 `clear` / `itemCount=0`；进入支付时发 `final`，`itemCount` 大于 0（`:4513-4523`）。
- 结账结果页显示期间不发事件。最后一次已知的状态保持「非空」，直到结果页关闭、购物车清空后再发 `clear`。所以守卫会自然 fail closed。
6. **保持不变。** 弹窗标题和说明文案、离线说明、组件挂载顺序、`mode === 'pos'` 结构、熔断开关语义。

**明确不改。**

- `lib/desktop-pos-auth.ts`（Diamond 清单）、`lib/desktop-pos-client.ts`、`lib/context.ts`；
- `lib/desktop-owner-web-session.ts`、`DesktopOwnerWebSession.tsx`、`app/api/pos-session/**`（设备兑换机制）；
- `app/cashier/page.tsx`（FORBIDDEN）；
- `desktop/src/**`（Desktop 不发版）；
- `scripts/test/manifests/*.json`、`tests/tablet-order-document.test.ts`；
- schema、migration、环境变量；员工 PIN。

**文案。** 新增的「切换提示」和「取消」与现有边界组件一样使用硬编码中文，不新增 `t()` key。边界组件不支持英文和柬埔寨语，这是 P4-1 遗留的既有 i18n 债务，本轮不扩大处理。

### 0.5 验收标准

**A. 行为（自动化加真机）**

| # | 标准 |
| --- | --- |
| AC-1 | (a) 设备有效、没有账号：会话初始化完成后直接进入收银，不弹窗；标签显示「当前操作人 · OWNER（本机授权）」；选择为 `DEVICE`；后续请求头 `x-pos-operator-source: DEVICE` |
| AC-2 | (b) 同人、同店、同权限：结果同 AC-1（DEVICE，不是 ACCOUNT） |
| AC-3 | 冲突（STAFF / 另一 OWNER / 账号会话在其他门店 / 只有账号 / `sameAsDevice` 缺失或 false / 接口失败）：出现现有弹窗，选项与今天一致 |
| AC-4 | 初始化等待：Desktop 首次加载期间（旧 token）**不写入任何选择**；reload 后再判断；交接失败时不超过 10 秒后按现有规则处理。**修订（第二轮审查 P2-B）：**旧 token 得到冲突答案时与 `origin/main` 一样立即弹窗；只有「会自动选 DEVICE」的答案在等待期不显示，见第 0.7 节 |
| AC-5 | 已有仍然有效的选择（包括 ACCOUNT）不被改写（`tablet-order-ui.spec.ts` 的预置场景） |
| AC-6 | 主动切换：购物车为空时可以打开弹窗并切换，取消不产生任何改变；有商品、支付中、结果页或信号未知时拒绝并提示，选择和请求头都不变；切换后新交易归属新操作人，切换前已完成的交易归属不变 |
| AC-7 | 离线：不请求、不弹窗、不自动选择、不能切换；离线 CASH 照常（沿用现有能力） |
| AC-8 | `DESKTOP_OPERATOR_BOUNDARY_ENABLED=0` 时整个边界关闭，语义不变 |
| AC-9 | Browser `/cashier`、手机 Mini App、顾客 H5、`/desktop/dine-in`、`/desktop/tablet` 管理的行为不变 |

**B. 安全与审计**

| # | 标准 |
| --- | --- |
| AC-10 | 自动选择的结果只可能是 DEVICE（纯函数断言加源码断言）；任何路径都不会自动写入 ACCOUNT |
| AC-11 | `sameAsDevice` 只返回布尔值，不暴露 userId。矩阵：同人同店为 true；另一 OWNER、STAFF、设备无效、门店没有 OWNER、会话在他店、他租户都为 false |
| AC-12 | 交易的 `operatorUserId`、`source` 以及审计字段（`*BySource`、OperationLog `actorSource`），与今天手动选同一选项的结果完全一致 |

**C. 工程证据**

| # | 标准 |
| --- | --- |
| AC-13 | `npm run test:core` 117/117；`npm run build` 通过；Scope Guard 对这 5 个文件 PASS；`git diff` 只包含这 5 个文件 |
| AC-14 | 新 Playwright spec 全绿；`cashier-retail-regression.spec.ts` 全绿；`tablet-order-ui.spec.ts` 全绿。需要 PostgreSQL 的用例缺环境时记为「未验证」，不得记 PASS |
| AC-15 | fresh-context 独立审查（ES-ENG-001 CLAUDE REVIEW 语义）没有未关闭的 P0 / P1 |

**D. 真机 FIELD（Founder 或指定验收人执行）**

| # | 标准 |
| --- | --- |
| AC-16 | 第 10.4 节 F1–F7 和 F4′：RETAIL 和 FOOD 各至少一台 Desktop，冷启动和 12 小时内重启都直接进入收银，不闪现弹窗；主动切换的守卫在真机上有效。证据包括画面和销售记录 / 审计终端记录；`FIELD VERIFIED` 只由验收人宣布 |

**E. 发布**

| # | 标准 |
| --- | --- |
| AC-17 | 合入和部署按 D4 执行；回滚目标是当时的 Production 部署；不用熔断开关替代回滚 |

### 0.6 Founder 正式决策 D1–D5（2026-12-22）

| 项 | 决定 |
| --- | --- |
| D1 | 批准 `ES-DESKTOP-OPERATOR-AUTOSELECT-01` 正式开工，签认两项冻结例外：① 身份明确时允许自动选择 DEVICE，取消每次强制手动选择；② 按 D2 规则允许运行中主动切换操作人。其他冻结语义不变 |
| D2 | 批准推荐守卫：只在在线、购物车确认为空、没有支付及结账流程、状态明确时允许切换，提交前重新校验；不得改变既有交易、挂单和堂食订单的归属 |
| D2 补充 | 不得仅凭一次可能过期的购物车广播判断安全状态，未收到可靠状态或状态不确定时禁止切换；启动初始化超时不得用未经确认的旧身份自动进入；只有同人、同店、同权限才能自动选 DEVICE；新增用户提示尽量复用既有多语言机制，支持中文、英文、高棉语 |
| D3 | 优先使用 V727 零售和独立餐饮测试设备，用隔离的 QA 交易验证身份归属；未经授权不操作营业门店、不生成生产交易；真机结果由实际验收人确认 |
| D4 | 与 RC5 并行开发、测试和审查，不干扰 RC5 工作树和现场验收；合并与生产发布另行提交 Founder Gate |
| D5 | 当前会话实施，独立上下文审查，eshop-engineer 按既有治理负责 PR |
| 范围 | 批准第 0.4 节的 5 个文件。如果在该范围内无法可靠实现安全切换，优先完成启动免选，主动切换另行提交决策，不得降低安全标准 |

### 0.7 首版候选 `3555fa503` 的实施结果（2026-12-22，历史记录）

> 本节的「会话初始化等待」（第 5 条）、残余风险 1–3 和 P1-2 小节已被第 0.9 节替代。`cashier:desktopOperatorHandoffSeen`、`pagehide` 锚点和 `resolveSessionHandoff` 在当前候选中已不存在。测试数字只对应当时的 commit。

**交付范围。** 只实施启动免选。主动切换按第 0.8 节未实施，所以第 0.4 节计划的 `canSwitchOperator`、标签点击切换、「取消」按钮都没有做。纯函数模块实际导出的是 `resolveStartupAutoSelection`、`isSameDesktopOperator`、`resolveSessionHandoff`、`parseSessionHandoffMarker`、`fingerprintToken`、`fingerprintHandoffCredential`。

**Commit**（分支 `claude/es-desktop-operator-autoselect-01`，基于 `origin/main@d21709328`，未推送）：

| Commit | 内容 |
| --- | --- |
| `9e747f5da` | feat：启动免选首版（5 个文件） |
| `222ebb693` | fix：关闭首轮独立审查的 P1-1、P1-3、P2-1、P2-3（同 5 个文件） |
| `eb520bb4d` | fix：关闭第二轮独立审查的 P2-B，并修正路由注释（同 5 个文件中的 4 个） |
| 文档 commit | 本文件（只新增 `docs/desktop/` 下这一个文件） |

**实现要点。**

1. 自动选择只会产出 DEVICE：返回类型限定为 `'DEVICE'`，页面只保存这个返回值。DEVICE 本来就是未选择时客户端默认发送的请求头（`lib/desktop-pos-client.ts`），所以自动选择不改变任何请求的归属，只是不再弹窗。
2. 只有两种情形自动选择，其余一律弹窗：
   - (a) 浏览器会话里**没有任何已登录身份**：`account === null` 且 `accountPresent === false`；
   - (b) 账号与设备是同一个 OWNER：`account.role === 'OWNER'`、`sameAsDevice === true`、`accountPresent === true`。
   - 有身份但在本店不可用（他店 STAFF、他租户、没有 ACTIVE 角色、Ops 会话）、字段缺失或不是布尔值，都弹窗。
3. `sameAsDevice`（服务端只读布尔值）为 true 的条件：账号会话、设备会话和本店**唯一**的 ACTIVE OWNER 是同一个 user；账号会话的当前门店就是本店；三方角色都是 OWNER。本店有两个及以上 ACTIVE OWNER 时为 false，因为此时设备主体不确定（R-1′）。任何异常返回 false。响应不含任何 userId。
4. `accountPresent`（服务端只读布尔值）：`getContext(req)` 是否得到身份。查询失败按「有身份」处理。路由只调用一次 `getContext`，并复用给 `sameAsDevice`。
5. 会话初始化等待，只在 Desktop 员工窗口生效：
   - 本窗口第一次加载时记下凭据指纹（`cashier:deviceId` 加 token 的不可逆短指纹），最多等 10 秒。等待期间照常立即请求边界（与 `origin/main` 相同）：答案**不会**自动选择时（冲突、不确定、旧服务端），立即按原规则弹窗；只有「会自动选 DEVICE」的答案被暂缓，也不据此保存选择，要等本次凭据确认后重新请求、重新判断（`eb520bb4d`，第二轮审查 P2-B）。
   - 只有两种情况算「本次交接已完成」：凭据变了；或者第一次加载时的凭据已经不同于本设备上次看到的凭据（preload 在页面挂载前就写入了）。
   - 「上次看到的凭据」存在 localStorage `cashier:desktopOperatorHandoffSeen:<storeCode>`，在交接结束和页面隐藏（`pagehide`）时更新。
   - 单纯的 reload，包括手动刷新和收银台的「重新检查」按钮，不算完成。
   - 超时、时钟回拨、交接标记写不进 sessionStorage：都不自动选择，按现有规则弹窗。
   - 超时后新凭据才到（preload 晚写入并 reload）：以新凭据为准，可以自动选择。
6. 只在启动时、每个窗口最多判断一次。用户手动选择过、保留了已有选择、或已经判断过一次之后，不再自动选择。
7. 没有新增任何用户可见文字，所以没有 i18n 改动。弹窗文案和选项、组件挂载顺序、熔断开关、离线 CASH 都不变。

**验证**（本地自动化，不构成 FIELD）：

| 检查 | 结果 |
| --- | --- |
| 静态契约 `tests/desktop-operator-boundary-static.test.ts`（CORE 清单内） | PASS，含纯函数穷举矩阵 |
| 新 Playwright spec：真实页面、真实路由处理函数、真实鉴权和会话签名；Prisma 为内存夹具，越界查询即判失败；记录写入选择时窗口里的凭据 | `eb520bb4d`：39/39 PASS |
| 变异：同一 spec（`222ebb693` 版）跑 `origin/main` 的页面和路由 | 32 个失败，5 个通过。通过的 5 个都是守护不变行为的用例 |
| 变异：把 P1-1 规则改回「任意 reload 即完成」 | 「等待期手动刷新」「首次运行无历史凭据」两个用例失败 |
| 变异：`eb520bb4d` 的 spec 跑 `222ebb693` 的页面（等待期什么都不做） | 4 个失败，含「等待期冲突立即弹窗」 |
| 变异：去掉「暂缓会自动选择的答案」这一行（等待期什么都不暂缓） | 7 个失败：等待期按旧凭据弹窗、首次运行和超时路径的断言失败 |
| `cashier-retail-regression.spec.ts` + `tablet-order-ui.spec.ts` | `eb520bb4d`：47 passed，6 skipped。skipped 的用例需要 `TABLET_RUNTIME_FIXTURE`，记为未验证，不记 PASS |
| `tests/tablet-order-document.test.ts` | `eb520bb4d`：PASS |
| `tsc --noEmit`（全项目） | `eb520bb4d`：0 error |
| `npm run build`（dummy env） | `eb520bb4d`：exit 0，`/api/operator-boundary`、`/desktop/pos` 正常构建 |
| Scope Guard（5 个代码文件加本文件，不带 task-id） | 全部 ALLOWED，PASS |
| `npm run test:core`（干净 worktree，`eb520bb4d`） | Expected / Collected / Executed 117；Passed 117；Failed 0；New Failures NONE；Recovered 1（`KTF-20260912-07`）；TEST ENVIRONMENT HEALTH PASS；OVERALL STATUS PASS。证据：干净 worktree 的 `test-results/test-evidence/root-lanes/20261221T195450Z-eb520bb4dc05/core/`（副本见 Vault 附件） |
| `npm run test:core`（干净 worktree，`222ebb693`） | Expected / Collected / Executed 117；Passed 117；Failed 0；New Failures NONE；Recovered 1（`KTF-20260912-07`）；TEST ENVIRONMENT HEALTH PASS；OVERALL STATUS PASS。下文所述第一次因环境失败的 4 个测试，在这里都通过。证据：干净 worktree 的 `test-results/test-evidence/root-lanes/20261221T193019Z-222ebb6934c7/core/`（副本见 Vault 附件） |
| 第二轮 fresh-context 独立审查（`222ebb693`） | 无 P0，无运行时 P1；P1-2 仍待决；3 个 P2，处理见下 |

**第一次 CORE 的 4 个失败是环境问题。** 在本 worktree 跑 CORE 时，`browser-print-readiness`、`es-tray-desktop-pos-entry`、`es-tray-device-print-contract`、`v3-reprint-recovery` 失败，报「freeze successor does not match the checkout」。原因：冻结后继读取器在 `GIT_CONFIG_GLOBAL=/dev/null` 下执行 `git status`，会看到 Claude 桌面应用写入的未跟踪文件 `.claude/settings.local.json`，于是 fail closed。同一 commit 在干净的 scratch worktree 中这 4 个测试全部通过。所以正式 CORE 证据改在干净 worktree 中产生。

**独立审查（D5）。** 首轮（fresh context）提出 3 个 P1、3 个 P2，处理如下：

| 发现 | 处理 |
| --- | --- |
| P1-1 等待期手动刷新被当成交接完成 | 已修复（`222ebb693`），有专门的 e2e 和变异证据 |
| P1-2 `tests/native-inventory-electron.test.ts` 会失败 | **未关闭，需要 Founder 决策**，见下 |
| P1-3 本店不可用的账号被当作「无账号」 | 已修复（`accountPresent`） |
| P2-1 等待期无防护、时钟回拨、标记写入失败 | 时钟回拨和写入失败已修复（`222ebb693`）；等待期防护由第二轮 P2-B 的修复解决（`eb520bb4d`），见残余风险 1 |
| P2-2 窗口重建或无 storeCode 时多等 10 秒 | 记为已知限制（残余风险 3）；没有 storeCode 时边界什么都不渲染，与旧版相同 |
| P2-3 缺路由级测试，mock 自己计算 `sameAsDevice` | 已修复：spec 改为执行真实路由，并新增路由矩阵 |

第二轮（另一个 fresh context，审 `222ebb693`）的结论：没有 P0，没有运行时 P1；首轮的 P1-1、P1-3、P2-3 确认关闭，P1-1 收窄为下面的 P2-A。审查人的依据：自动选择只会产出 DEVICE，只在 (a)(b) 两种情形发生，这两种情形下旧弹窗能选出的结果归属同一个 operatorUserId。

| 发现 | 处理 |
| --- | --- |
| P2-A 「首次凭据不同于上次看到的」不一定是本次 preload 写入的（崩溃后锚点滞后、上一轮在边界未挂载时写入 token），之后手动刷新会被当成交接完成 | **未修改，需要 Founder 知悉**，见残余风险 2 |
| P2-B 等待期没有任何边界：冲突身份最多 10 秒内可在默认 DEVICE 头下操作 | **已修复（`eb520bb4d`）**。核实 `lib/desktop-pos-auth.ts:271-329`：边界开启时，默认 DEVICE 头的请求一律归属本店 ACTIVE OWNER（设备 token 或 STORE_CODE fallback），所以这确实是归属风险窗口。现在等待期立即请求，只暂缓「会自动选 DEVICE」的答案，其余立即弹窗 |
| P2-C 窗口重建每次 10 秒空白后弹窗 | 在 P2-B 修复后只剩「会自动选 DEVICE」的情形还会空白等待；记为已知限制（残余风险 3） |
| nit：路由注释与 `getContext` 行为不一致 | 已修正注释（`eb520bb4d`），行为不变 |
| nit：Ops 代运营且被代理用户恰为本店唯一 OWNER 时自动选 DEVICE；(b) 证明的是「没有冲突身份」而非「店主本人在场」 | 记录，不改：userId 与 ACCOUNT 相同，只是审计 source 为 DEVICE；与「同人、同店、同权限」的身份层规则一致 |

**P1-2：`tests/native-inventory-electron.test.ts`（不在批准范围内，需要 Founder 决策）。**

- 这个 INTEGRATION 测试（`scripts/test/manifests/root-integration-tests.json:126`）在激活后无条件等待「选择 Desktop 操作人」弹窗，再点「OWNER · 本机授权」（`:73-74`）。
- 改动后，夹具是一台新设备，门店有一个 OWNER 和一个 STAFF：
  - preload 晚于页面挂载：交接完成后自动选 DEVICE，弹窗不出现，点击超时，测试失败；
  - preload 早于页面挂载：新设备没有历史凭据，等 10 秒后弹窗，点击成功。
  - 结果取决于时序，不稳定。本地没有 Electron 编译产物和隔离 PostgreSQL，**未实际运行，以上是代码推断**。
- 这个文件的 sha256 绑定在 `scripts/governance/es-native-inventory-m1-manifest.json` 的 `exactCandidatePaths` 中（ES-NATIVE-INVENTORY-M1 冻结后继），改它需要同时更新该治理清单。
- 建议的改法只动测试：把 `:73-74` 改成「弹窗出现就点『OWNER · 本机授权』，否则断言胶囊显示『当前操作人 · OWNER（本机授权）』」。

**残余风险与已知限制。**

1. **等待期（正常 1–2 秒，交接失败时最多 10 秒）只剩一种情形不弹窗**：用旧凭据得到的答案是「会自动选 DEVICE」，即 (a) 没有任何身份，或 (b) 同一个 OWNER。这两种情形下，默认 DEVICE 头的归属、旧弹窗能选出的归属都是本店 OWNER，所以这段时间不会出现与旧版不同的归属。其余答案与 `origin/main` 一样立即弹窗。代价：如果旧凭据恰好在本次交接写入前一刻被吊销，等待期会先按旧凭据弹出一次窗，交接 reload 后消失。这与 `origin/main` 每次启动的表现相同，只影响界面观感。
2. **P2-A：「本次交接已完成」的证据可能不是本次 preload 写入的。** 下面两种情况下，本次 preload 没有交接（`take()` 为空），而操作员在等待期内手动刷新，页面会把旧凭据当作已确认，自动选 DEVICE：
   - 上一轮运行中凭据被换过（例如收银端「授权本机」），之后断电，`pagehide` 没有记录；
   - 上一轮 token 是在边界未挂载时写入的。

   影响：形式上触碰了 D2 补充规则「启动初始化超时不得使用未经确认的旧身份自动进入」。但自动选择只产出 DEVICE，(a)(b) 情形下旧弹窗的结果归属同一人，服务端仍按当前凭据校验，所以不会提权或错误归属。触发条件也少见：崩溃或边界未挂载、本次 `take()` 为空、等待期内手动刷新，三者同时发生。
   - 根治需要 preload 给每次运行的交接写入一次性标记，页面据此核对。这要改 `desktop/src`，不在批准范围内。
   - 页面单方面能做的只有缩小窗口（例如定时记录锚点），无法消除，因此没有改。
   - 请 Founder 决定是接受这项形式残余，还是另立 `desktop/src` 后继任务，并决定是否以此作为发布前提（第 13 节）。
3. **窗口重建**（从 Tray 重开员工窗口，本次运行的 `take()` 已经交付过）、**每台设备第一次运行此版本**且 preload 早于页面挂载：如果答案是「会自动选 DEVICE」，等 10 秒后弹窗，以前是立即弹窗；冲突答案立即弹窗。这是 fail closed，但这些路径上「身份明确时不弹窗」的目标没有达成。根治同样需要 `desktop/src` 的交接标记。
4. 情形 (a) 不检查「本店唯一 ACTIVE OWNER」。本店有多个 OWNER 时，DEVICE 归属到谁由现有的 `findFirst` 决定（R-1′）。旧弹窗在这种情况下也只提供 DEVICE，所以没有增加风险。
5. 静态测试在 CORE 清单中的说明仍是「Repository source inspection only」，但它现在还包含纯函数断言。路由级和页面级行为测试在 Playwright spec 中，不在任何 CI lane。要进入 CI，需要另行登记测试清单，不在本次范围。
6. 自动选择后会派发现有的 `desktop-operator-selection-changed` 事件，收银台据此重置平板接单资格状态并重新读取堂食入口（`app/cashier/page.tsx:2084-2090`），不涉及购物车。离线启动后上线时，这个判断可能发生在会话中途；请求头前后都是 DEVICE，归属不变。
7. 第二轮审查指出一个范围外的既有问题：`take()` 尚未返回时页面被刷新，交付结果会丢给已销毁的上下文，而服务端已经吊销了旧会话（`desktop/src/main/posSessionBridge.ts:73-79` 加 preload）。新逻辑在这种情况下 fail closed，但等待期可能诱使操作员按刷新。FIELD 验收时应留意。

### 0.8 主动切换：Founder 已决定暂缓（本候选不含）

> Founder 2026-12-22 第二批决策第 3 条：暂缓运行中主动切换操作员，未来与员工 PIN 及交易身份绑定统一设计（即下表路线 S2）。以下保留当时的调查依据，供后续设计使用。

**结论：在批准的 5 个文件内，无法可靠地确认「没有支付及结账流程」，所以按 Founder 的备用条款，本候选只交付启动免选。**

证据（`origin/main@d21709328`）：

- 收银台对外唯一的购物车信号是 `cashier:cart-total-changed`（`app/cashier/page.tsx:3669-3700`、`:4513-4523`）。它只反映 `cart` 和「是否在选品步骤」，结账结果页、恢复本地状态期间都不发。
- 下列支付或结账流程不经过 `cart`，事件完全看不到：
  - 顾客 H5 订单完成并收款（`h5Order` / `h5PaymentOpen`，`:1504-1508`、`:5829`）；
  - 云端挂单结账（`viewPendingOrder` → `CloudDeferredSalesPanel`，`:1509-1511`、`:5844-5873`）；
  - 会员余额支付弹窗（`memberPayOpen`，`:1526-1531`、`:3829`、`:5658`）；
  - 挂单备注、交班报表、日结等弹窗状态。
- 在这些流程进行时，购物车可能是空的，最后一次事件是 `clear`。只凭这个事件判断「可以切换」，正是 Founder 禁止的「凭一次可能过期的广播判断安全状态」。
- 这个事件也没有请求-应答机制，`OperatorBoundary` 无法在提交前向收银台重新确认。
- 收银台 `app/cashier/page.tsx` 是 Scope Guard FORBIDDEN 路径，不在批准范围内。

可选路线（需要 Founder 决定）：

| 路线 | 做法 | 代价 |
| --- | --- | --- |
| S1（推荐） | 单独立项：在 `app/cashier/page.tsx` 内新增一个只读的「可切换」权威状态，覆盖 `cart`、`checkoutStep`、`saleResult`、`submitting`、H5 收款、挂单结账、会员支付、KHQR 待支付、本地恢复等状态，并提供请求-应答式的即时确认；`OperatorBoundary` 只在收到明确的「空闲」应答时才允许切换，确认前再问一次 | 要为 FORBIDDEN 路径申请 task-scoped Path Exception；属于 L3，需要独立审查和真机验收 |
| S2 | 与 P4-1B（员工 PIN）合并：切换操作人和员工登录一起设计，同时落实 R-1′ 的服务端身份绑定 | 时间更晚，但切换语义和身份绑定一次到位 |
| S3 | 暂不提供运行中切换；需要换人时重启 Desktop（即当前行为） | 无新增风险；体验不变 |

新增提示的多语言：本候选没有新增任何用户可见文字（切换未实施），所以没有改动 i18n。将来的切换任务应复用收银台现有的 `lang === 'en' ? … : lang === 'km' ? … : …` 写法或 `lib/i18n` 键，覆盖中文、英文、高棉语。

### 0.9 当前候选（`-02`，2026-12-22）

**Founder 第二批决策（原文）：**

1. 批准 P1-2 测试文件精确冻结后继，仅适配启动免选行为，保留原测试覆盖目的及安全断言。
2. P2-A 不作为永久接受风险。要求可靠确认本次启动会话，避免旧会话或手动刷新被误判为初始化完成，同时解决托盘重新打开等待10秒的问题。优先评估最小解决方案。如必须修改 desktop/src，先提交精确范围和影响评估，纳入下一次统一 Desktop 交付，不单独发布安装包。
3. 暂缓运行中主动切换操作员，未来与员工 PIN 及交易身份绑定统一设计。
4. 完成剩余自动化测试及隔离真机验收，零售与餐饮分别验证。
5. 保留当前候选 3555fa503 及有效证据，不干扰 RC5、M2 和其他并行任务。

未经授权不得合并、部署或操作生产环境。

#### 0.9.1 P2-A 评估结论：不需要修改 `desktop/src`

依据是 Desktop 已有的三个事实（静态契约测试锁定，任一改变都会失败）：

- 本次启动的 POS 会话由员工窗口 preload 请求时才签发，不会早于本次启动的首个页面。
- 每次运行只交接一次，只交给第一个窗口；失败也不重试。
- 写入凭据后立即 `location.reload()`。

所以服务端只要告诉页面「这个会话是多久以前签发的」，页面就能判断它是不是本次启动的会话。没有新安装包，也没有版本依赖：已安装的 Desktop 直接适用。

#### 0.9.2 规则

| 情形 | 行为 |
| --- | --- |
| 本次运行已确认过这个凭据（托盘重开、刷新） | 立即可用，不等待 |
| 第一个窗口的重载页面，且服务端确认会话在该页面开始前 5 秒内签发 | 确认为本次会话 |
| 会话在本次运行的首页开始前就已存在，或已等满 10 秒仍未确认 | 本次运行内永远不再确认，包括手动刷新、断网重连 |
| 重新打开的窗口，且会话未确认过 | 立即弹窗，不等待 |
| 收银台「授权本机」写入的浏览器授权、旧版服务端响应 | 永不确认，由弹窗决定 |

- **等待期只暂缓不影响归属的答案：** 会自动选 DEVICE 的答案；或首页上旧凭据刚被本次签发吊销，且账号是本店唯一 ACTIVE OWNER。STAFF、多 OWNER 及其他冲突立即弹窗。
- **等待的结束不依赖服务器。** 页面自己的单调时钟到 10 秒就用暂缓的答案弹窗。请求失败（400、404 除外）每 2 秒重试。
- **不读设备时钟。** 会话年龄由服务端计算，页面只用 `performance.now()`。
- **运行记录**是无过期时间的 Cookie `eshop-desktop-run-session`（`path=/desktop/pos; SameSite=Strict`，HTTPS 下 Secure），只存短指纹，不含 token；应用结束即消失。
- 边界接口新增两个只读字段：`desktopSessionAgeMs`、`accountIsSoleOwner`。响应仍不含任何 userId。
- 自动选择仍然只会产出 DEVICE；ACCOUNT 永远需要点击。

#### 0.9.3 提交与文件

| Commit | 内容 |
| --- | --- |
| `8d9206c77` | 确认本次运行的会话；托盘重开不再等待 |
| `a4687ddeb` | 对应测试 |
| `43a8c9590` | P1-2 测试冻结后继 |
| `37f483560` | 关闭第三轮独立复审的 1 个 P1、2 个 P2 |
| `5505b5f6f` | 关闭复核提出的 P3 |
| `2c5cc3f41` | 身份冲突修复：操作人选择之前，不用店主登录替换已登录的其他账号；含 15 个新用例和静态契约 |

相对 `origin/main`：`app/api/operator-boundary/route.ts`、`app/desktop/pos/operator-autoselect.ts`（新）、`app/desktop/pos/page.tsx`、`tests/desktop-operator-boundary-static.test.ts`、`tests/desktop-operator-autoselect.spec.ts`（新）、`tests/native-inventory-electron.test.ts`，以及 `docs/desktop/` 下两个文档。

#### 0.9.4 P1-2 精确冻结后继记录

- 文件：`tests/native-inventory-electron.test.ts`。
- SHA-256：`cf2ced213539499ebcc4ef57f30e23405754af67c0e2767c62e57a314f5b4294` → `ec4c725b10684bdda7f71cbf45a879bd187f54b6007d157a3b7e19aef2eaef18`。
- 差异：−2 / +4 行，只改启动时的操作员步骤。原来等弹窗并点击「OWNER · 本机授权」；现在断言标签为「当前操作人 · OWNER（本机授权）」且没有弹窗。配对、过期、吊销的断言一字未动。
- 实证：原测试在 `-02` 构建上超时失败，在 `origin/main` 构建上通过；后继测试相反。P1-2 因此是真实问题，不再只是推断。
- **更正：** 第 0.7 节和首版汇报称要同步更新 `scripts/governance/es-native-inventory-m1-manifest.json` 中的哈希，这是错的。该清单由 `es-native-inventory-m1-successor.cjs` 中的 `MANIFEST_SHA` 整体锁定，不得修改；它记录的本文件哈希（`260e6a77…`）自 `f59042d92` 起就与 `main` 不一致，属于历史封存。本次没有修改治理清单。

#### 0.9.5 独立复审

第三轮（fresh context，审 `43a8c9590`）无 P0，提出 1 个 P1、2 个 P2；同一审查人复核 `37f483560`，确认全部关闭，另提 1 个 P3。

| 发现 | 处理 |
| --- | --- |
| P1-1 交接失败后，若第二次查询也失败，永远不弹窗，页面继续使用未确认的旧凭据 | 已修复：到时必定弹窗，不依赖后续请求 |
| P2-1 当天重启时，旧凭据刚被吊销，会闪出只有账号的弹窗；此时误点会被保存 | 已修复（本店唯一 OWNER）。多 OWNER 门店仍立即弹窗，与 `main` 相同 |
| P2-2 交接失败且先答过冲突弹窗后，托盘重开仍等 10 秒 | 已修复：重新打开的窗口一律不等待 |
| N2 弹窗打开期间身份变化，选项不更新 | 已修复 |
| P3-1 交接在最后时刻到达且重载很慢时，本次会话被误记为「已等过」 | 已修复（`5505b5f6f`） |

修复 P1 时，自测又发现一个问题并一并关闭：等待结束后再次查询，可能把几秒前上一轮运行的会话误认为本次会话。

**`5505b5f6f` 增量独立复审（2026-12-22，fresh context，只审 `37f483560..5505b5f6f`）：** P3-1 确认关闭，无 P0 / P1 / P2，结论为可以进入真机验收。审查人重跑 70/70、静态契约、`tsc`，另做 12 个探针和 3 个变异；没有跑 CORE、构建、Electron 或 Windows。新增 3 个 P3；P3-3 已随 `2c5cc3f41` 关闭，其余未修改：

| 发现 | 说明 |
| --- | --- |
| P3-2 | 交接很快、但重载后的页面超过约 9–10 秒才加载完时，重启后会多弹一次窗。不会错误进入；`37f483560` 就有 |
| P3-3 | CORE 抓不到 P3-1 的回退，只有 Playwright 用例能抓到。**已在 `2c5cc3f41` 的静态契约中锁定 `firstAskedWith.current ??= askedWith`** |
| P3-4 | P3-1 的新用例判定余量较小，机器很慢时可能漏判 |

**`2c5cc3f41` 独立复审（2026-12-22，fresh context，审 `f14df2b5a..2c5cc3f41`）：** 无 P0 / P1；1 个 P2、5 个 P3。审查人重跑 85/85、静态契约、`tsc`，另做 6 个变异、StrictMode、真实 Next 路由和收银组件的探针；没有跑 CORE、生产构建、Electron 或 Windows（由实施方另行执行）。结论：在所有试过的时序下，没有其他身份在操作人选择之前被替换。下列各项均未改代码：

| 发现 | 处理 |
| --- | --- |
| P2-1 选「STAFF」后必定被换成 OWNER | 结果与 `main` 相同（R-1′），已登记为员工 PIN 的前置条件。审查人试过只在选 DEVICE 时放行，用例全过；代价是双店主门店选「当前登录账号」后，12 小时登录不再续期，营业中可能失效。属于产品决定，不在本次修复内 |
| P3-1 身份检查先失败、恢复后才换登录；若恰好此时页面刷新请求也失败，整页会重载，购物车丢失 | 接受。需要两次失败紧挨着发生；原有的 11 小时续期也有同样风险 |
| P3-2 身份检查一直没有应答时，不换取店主登录，管理中心按店员显示 | 接受。身份未知时不替换登录，是本次修复的本意；重新打开或刷新即可恢复 |
| P3-3 无人登录时启动，会换取两次、多一条审计 | 接受。第二个来源是收银页的 `h5Fetch`，只在 401（完全没人登录）时触发，不会跳过其他身份 |
| P3-4 「正常使用不会遇到」不适用于多门店店主 | 已核实并更正文档，V727 补测了该场景 |
| P3-5 用例没有覆盖选 ACCOUNT、真实路由刷新、换取失败 | 接受；真实路由和收银组件由 Electron 端到端与 V727 覆盖，选 ACCOUNT 随 R-1′ 处理 |

#### 0.9.6 验证（本地自动化，不构成 FIELD）

**`2c5cc3f41`（当前产品代码）：**

| 检查 | 结果 |
| --- | --- |
| CORE（干净 worktree） | 117/117 PASS，OVERALL PASS |
| `tests/desktop-operator-autoselect.spec.ts` | 85/85 PASS（原 70 + 新 15） |
| 真实 Electron + 真实 Next + PostgreSQL 端到端，零售、餐饮；P1-2 后继测试 | 全部 PASS |
| `cashier-retail-regression` + `tablet-order-ui` | 53 个用例，0 skipped。整轮 52 个通过，1 个因测试连接被重置（`ECONNRESET`）中断，单独重跑 3 次均通过 |
| `tablet-order-document`、静态契约、`tsc --noEmit`、`next build`、Scope Guard | 全部 PASS |
| 变异 10 个：立即换取 / 读到身份就换（两种）/ 定时换取 / 任何 OWNER 都放行 / 去掉各个放行条件 | 全部被新用例抓住（1–12 个用例失败） |

**`5505b5f6f`（除注明外）：**

| 检查 | 结果 |
| --- | --- |
| CORE（干净 worktree） | 117/117 PASS，OVERALL PASS |
| `tests/desktop-operator-autoselect.spec.ts` | 70/70 PASS |
| 真实 Electron + 真实 Next + PostgreSQL 端到端，零售、餐饮分别执行 | 各一遍 PASS（步骤见下） |
| P1-2 后继测试（真实 Electron） | PASS |
| `cashier-retail-regression` + `tablet-order-ui` | 53/53 PASS，**0 skipped**。首版记为未验证的 6 项需要运行时夹具，这次用本地合成门店补跑 |
| `tablet-order-document`、静态契约、`tsc --noEmit`、`next build`、Scope Guard | 全部 PASS |
| 变异：首版代码 / 取消「早于本次启动」记录 / 任何凭据都报告年龄 / 不记运行记录 / 去掉暂缓（`43a8c9590`） | 13 / 1 / 3 / 5 / 20 个用例失败 |
| 变异：到时不弹窗 / 已等过仍可确认 / 旧凭据不暂缓 / 重开窗口仍等待（`37f483560`） | 3 / 1 / 2 / 2 个用例失败 |
| 变异：P3-1 修复还原（`5505b5f6f`） | 1 个用例失败 |

端到端实测（macOS，本机延迟）：

| 场景 | 结果 |
| --- | --- |
| 首次激活 / 重启 / 结束进程后重启 | 不弹窗，约 1.7–2.2 秒 / 0.4 秒 / 0.4 秒 |
| 托盘重开两次、手动刷新 | 不弹窗，约 0.2 秒 / 0.1 秒 |
| 重启时会话应答慢 2.5 秒（旧凭据已吊销） | 不弹窗，没有闪现 |
| 交接失败 + 手动刷新；交接失败 + 服务端持续 503；结束进程 + 交接失败 | 均不自动进入，到时弹窗 |
| 交接失败后托盘重开；等待期关窗后托盘重开 | 约 0.2 秒弹窗 |
| 登录账号为 STAFF | 立即弹窗，两个选项；选择 STAFF 后保留 |
| 归属 | 零售现金销售、餐饮开台与下单批次均为 OWNER |

餐饮的开台和下单使用窗口自身的请求头经接口完成，没有点击界面。

#### 0.9.7 残余风险

1. **极端时序（理论残余）：** 上一轮会话签发、应用退出重启、手动刷新都在约 5 秒内，首页的第一个应答在刷新前没有返回，且本次交接失败。此时可能把上一轮会话当作本次会话。归属不变，仍是同一门店的 DEVICE。彻底消除需要 `desktop/src` 的 preload 写入每次运行的标记；如要做，建议并入下一次统一 Desktop 交付。
2. **选了员工仍会记为店主（R-1′，`main` 相同，未修复）：** 弹窗后选「STAFF · 当前登录账号」，换取店主登录随后仍会完成，标签显示员工、交易记为店主。`2c5cc3f41` 之后，这个换取由点击触发，每次都会发生。正式版 Desktop 没有员工登录入口，目前遇不到。需要服务端绑定操作人，是员工 PIN 的前置条件。首轮验收发现的「冲突可能不弹窗」已由 `2c5cc3f41` 修复，见验收记录第 8.3 节。
   - Windows 的退出和结束进程已在 V727 确认，上一轮的会话记录不会被沿用。断电没有测试。
3. 设备会话在使用中被服务端真正吊销、且账号是唯一 OWNER 时，重启后最多 10 秒才弹窗（以前立即弹窗）。
4. 边界请求既不成功也不失败（一直挂起）且此前没有任何应答时不弹窗，与 `main` 相同。
5. 新 Playwright spec 不在任何 CI lane；CORE 只包含静态契约。
6. 重载后的页面超过约 9–10 秒才加载完时，重启后会多弹一次窗（P3-2）。

#### 0.9.8 范围外的既有问题（未修改）

- `app/cashier/page.tsx:1887-1895`：访问检查收到 401 / 403 时，清除的是当时存储的凭据，不一定是用来检查的那个。旧凭据的检查结果若在新会话写入之后才返回，可能把新会话清掉，表现为重启后「本机尚未授权为收银机」。**已复现**：V727 上模拟往返约 40 ms、签发约 250 ms 时，`main` 正常退出再启动 8 次有 7 次发生；是否发生取决于延迟组合。候选没有改这段代码，表现相同。没有写入错单，再重启一次可恢复。该文件是 FORBIDDEN 路径，已另出 Founder 决策包（`ES-DESKTOP-POS-SESSION-CLEAR-01`，建议编号），不并入本候选。
- 打开网络打印设置会调用 `PosSessionBridge.issue()`，它会吊销收银页正在使用的会话。
- `take()` 未返回时刷新页面，会丢失本次会话，随后由弹窗处理。

#### 0.9.9 真机验收

方案与结果见 [es-desktop-operator-autoselect-02-device-acceptance.md](es-desktop-operator-autoselect-02-device-acceptance.md)。2026-12-22 经 Founder 批准，在 V727 上用两个隔离合成门店分别执行零售与餐饮。候选没有部署，用已安装的 Desktop 连接隔离服务。**在近零网络延迟下，已执行的项目均符合预期；其中身份冲突首轮间歇不弹窗，`2c5cc3f41` 修复后重测通过。加上网络延迟后，`main` 既有的会话误删问题会让部分重启停在「本机尚未授权」，候选同样受影响（验收记录第 8.4 节）。** 出纸、断电、拔网线和人工观察没有做。 这是自动化结果，不构成 FIELD。

---

## 1. 一页摘要（给 Founder）

**诉求。** 已激活、身份明确的收银机启动后直接进入收银界面。设备授权、操作员权限、交易归属和审计都保持不变。只有身份冲突、权限不明或用户主动切换时才弹窗确认。不允许自动提权，不允许交易归属错误。

**为什么现在每次启动都弹窗（代码核实）。**

1. 选择保存在 `sessionStorage`（`lib/desktop-pos-client.ts:44-61`）。Desktop 每次重启都是新窗口，选择随之丢失。
2. 每次启动时，`DesktopOwnerWebSession` 都会把设备会话换成**设备所属门店 OWNER 的 `auth-session` cookie**（`app/desktop/pos/DesktopOwnerWebSession.tsx:43-91`、`lib/desktop-owner-web-session.ts:142-160`），cookie 有效期 12 小时；按 Electron 默认 session 的行为推断，它会跨重启保留（未在真机上确认）。结果是绝大多数启动只会落入两种状态：
   - **(a)** 有设备授权，cookie 已过期，没有账号：弹窗里只有一个「OWNER · 本机授权」按钮；
   - **(b)** 有设备授权，账号是 OWNER，并且**就是设备 OWNER 本人**（cookie 本来就是从设备换来的）：弹窗里有两个按钮，指向同一个人。
3. 这两种状态都不存在身份冲突，弹窗只是重复确认。

**推荐方案（需 Founder 选择，见第 8 节）。**

- (a) 自动选 DEVICE，不弹窗。
- (b) 采用 **B2-D**：服务端只读返回 `sameAsDevice`，确认是同一人后，**自动选 DEVICE**（不是 ACCOUNT）。
- STAFF、另一个 OWNER、只有账号没有设备、任何判断不确定的情况：**照旧弹窗**。
- 运行中「点标签主动切换」：**本轮不做**，归入 P4-1B 单独立项。

**与任务简报的一处差异。** 简报推荐的 B2 在同人时自动选 **ACCOUNT**（本文称 B2-A）。核实后我建议改为自动选 **DEVICE**（B2-D），原因是：

1. B2-A 直接推翻 4-0 的冻结决定 #3：「ACCOUNT cookie 不得静默覆盖 Desktop 设备身份」（`docs/desktop/es-desktop-ux-01-4-0-closure-evidence.md` Final 4-0 decisions #3）。B2-D 不改这条原则。
2. 在 Desktop 上，这个「账号」本身就是从设备换来的 cookie，没有额外的人工身份验证。自动升级成 ACCOUNT 后，审计字段 `*BySource` 会写成 `ACCOUNT`，但实际上没有任何人登录或选择过。
3. ACCOUNT 依赖 12 小时 cookie；DEVICE 依赖 180 天的设备 token。续期逻辑在离线时会直接返回、不再重排（`DesktopOwnerWebSession.tsx:59`），营业超过 12 小时的门店可能在班中遇到 ACCOUNT 请求失败（fail closed，表现为 403）。
4. 同人时两条路径写入的 `operatorUserId` 相同，归属没有差别。

两种方案都写在第 8 节，由 Founder 决定。

---

## 2. 证据来源（全部只读）

| 来源 | 位置 |
| --- | --- |
| 启动边界组件 | `app/desktop/pos/page.tsx:35-209`（`OperatorBoundary`），`:224-231`（只在 `mode=pos` 挂载） |
| 选择存储与请求头 | `lib/desktop-pos-client.ts:44-61`、`:78-93`（未选择时请求头默认 `DEVICE`） |
| 边界查询接口 | `app/api/operator-boundary/route.ts:11-49` |
| 授权核心（Diamond 清单内，不改） | `lib/desktop-pos-auth.ts:219-223`（默认 DEVICE）、`:225-269`（ACCOUNT；OWNER 只校验租户）、`:271-305`、`:307-329`（DEVICE → 门店第一个 ACTIVE OWNER，`findFirst` 没有 `orderBy`）、`:342-351`（`authorizeDesktopPosDevice`，已导出） |
| 设备换 OWNER cookie | `app/desktop/pos/DesktopOwnerWebSession.tsx`、`lib/desktop-owner-web-session.ts`、`app/api/pos-session/owner-web-session/route.ts` |
| P4-1 冻结 | `docs/desktop/es-desktop-ux-01-p4-1-field-closure-record.md`（`P4-1 FINAL FROZEN = YES`、`CLOSED = YES`）、`docs/desktop/es-desktop-ux-01-p4-1-minimal-boundary-decision.md`、`docs/desktop/es-desktop-ux-01-4-0-closure-evidence.md`、`docs/desktop/es-desktop-ux-01-p4-1-source-acceptance.md` |
| 治理 | Workflow V1 §3.4、§6.1、§6.2、§7.2、§11；Workflow V2 §2.1、§6；ES-ENG-001「Claude Review is mandatory」「Founder Approval is mandatory」「Readiness is mandatory before work」；AGENTS §8、§11 |
| Scope Guard | `scripts/guards/check-change-scope.js` 导出的 `evaluateFile`，配合 `origin/main` 上的 `docs/change-gates/gate-config.json`，对计划文件逐个实测（第 4 节） |
| Diamond 清单 | `lib/diamond-recovery/package-manifest.json` 收录 `lib/desktop-pos-auth.ts`；`page.tsx`、`operator-boundary/route.ts`、`desktop-pos-client.ts` 不在清单内 |

### 2.1 `source`（DEVICE / ACCOUNT）不只是展示，它的实际影响

这一点决定了 B2 应该自动选哪一个：

| 位置 | 影响 |
| --- | --- |
| `lib/tablet/pairing.ts:13,137,170`、`lib/tablet/acceptance.ts:110,149,166`、`lib/tablet/policy.ts:29,66` | 审计字段 `createdBySource` / `approvedBySource` / `processedBySource` / `updatedBySource` 和 OperationLog 里的 `actorSource` |
| `app/api/tablet-staff/policy/route.ts:24` | `restoreDefaultHandoff` 要求 `ACCOUNT` + FOOD |
| `lib/tablet/pairing.ts:134` | 批准由 STORE_CODE 创建的平板要求 `ACCOUNT` |
| `app/api/dine-in/sessions/[id]/void-notice-resolution/route.ts:24`、`app/api/records/route.ts:97` | ACCOUNT + STAFF 的专属能力 |
| `app/api/cashier/offline-sync/route.ts:447` | ACCOUNT 时会覆盖离线批次的 `operatorUserId` |
| `app/api/cashier-realtime/ticket/route.ts:84` | 实时通道的 subject 是 `device` 还是 `user` |

说明：Desktop 平板**管理**界面用的是 `transport = 'account'`，不带 POS 头（`app/desktop/tablet/staff-ledger.ts:57`、`TabletDeviceManager.tsx:81`），不受启动选择影响。因此在 (b) 同人场景下自动选 DEVICE，我在代码里没有找到 OWNER 失去任何功能的情况。这个结论需要独立审查复核。

---

## 3. 现状行为矩阵（`origin/main`，代码核实）

| 启动状态 | 接口返回 | 现状 UI | 落库归属（用户选择后） |
| --- | --- | --- | --- |
| 离线 | 不请求 | 不弹窗，走既有离线 CASH | 不变 |
| `enabled=false`（没有 Desktop 标记或熔断开关 `DESKTOP_OPERATOR_BOUNDARY_ENABLED=0`） | `{enabled:false}` | 不弹窗 | 按 P4-1 之前的顺序 |
| 没有设备也没有账号 | `deviceAvailable=false, account=null` | 不弹窗，每 2 秒重试 | — |
| **(a)** 有设备、没有账号 | `deviceAvailable=true, account=null` | 弹窗，只有 DEVICE 一个按钮 | DEVICE → 门店第一个 ACTIVE OWNER |
| **(b)** 有设备，OWNER 账号是同一人 | `account.role=OWNER` | 弹窗，两个按钮 | 两个选项的 `operatorUserId` 相同，`source` 不同 |
| 有设备，OWNER 账号是另一人 | `account.role=OWNER` | 弹窗，两个按钮 | DEVICE → 设备 OWNER；ACCOUNT → 当前账号 |
| 有设备，STAFF 账号 | `account.role=STAFF` | 弹窗，两个按钮 | ACCOUNT 需要 UserStoreRole 校验 |
| 只有账号、没有设备 | `deviceAvailable=false` | 弹窗，只有 ACCOUNT | ACCOUNT |
| 已有有效选择（同一窗口刷新） | — | 不弹窗，显示操作人标签 | 不变 |

其他事实：

- 没有选择时，请求头已经默认发 `DEVICE`（`desktop-pos-client.ts:89`），服务端也默认按 DEVICE 处理（`desktop-pos-auth.ts:222`）。所以弹窗出现前的后台请求本来就按 DEVICE 授权。弹窗只是挡住了操作。
- 接口的 `active` 字段等于「按当前请求头授权的结果」。没有选择时，`active.source === 'DEVICE'` 当且仅当设备 token 有效**并且**门店有 ACTIVE OWNER。前端不改接口就能利用这个字段。

---

## 4. ROUTE

```text
ROUTE
Task Level = L3
UI Fast Path = EXITED
Protected Path = NO
Frozen Surface = YES
Path Exception = NOT_REQUIRED
Readiness Gate = REQUIRED
Review = ES-ENG-001 CLAUDE REVIEW
  (candidate interpretation: tool-neutral independent review)
Real-World Validation = FORMAL_FIELD
FIELD Aggregation = STANDALONE
Founder Gates Expected =
  START: [L3 冻结后继立项 + Readiness 开工授权（本包）; 方案选择 (a)/(b)/主动切换; Task ID]
  IMPLEMENTATION: [tripwires only — 需要改 lib/desktop-pos-auth.ts（Diamond 清单）;
                   需要改 app/cashier/page.tsx（Scope Guard FORBIDDEN）;
                   需要新环境变量 / schema / migration;
                   需要改 scripts/test/manifests/*.json 或 tests/tablet-order-document.test.ts;
                   独立审查发现无法在范围内修复的问题]
  RELEASE: [合并 main（建议在 RC5 现场验收结束后）; Production 部署（selective release）]
  ACCEPTANCE / CLOSURE: [Founder 真机 FIELD; 新冻结后继绑定精确候选的本人正式签认; FINAL FROZEN / CLOSED]
OVER-GOVERNANCE? = NO
UNDER-GOVERNANCE? = NO
Fresh Evidence Requirements = [CORE 117/117; npm run build; Scope Guard 精确文件清单;
  cashier-retail-regression.spec.ts + tablet-order-ui.spec.ts（BCP §5 对 app/desktop/pos/** 必选）;
  新增 operator-autoselect Playwright 场景; 接口 sameAsDevice 矩阵;
  INDUSTRY SCOPE / RELEASE IMPACT 声明; Desktop 真机启动 FIELD（RETAIL + FOOD 各一）]
```

**依据。**

- **L3。** 命中 Workflow V1 §3.4 的三项：修改 FINAL / Freeze 资产（P4-1 FINAL FROZEN 的启动边界与 4-0 决定）；身份权限模型（Desktop 操作主体的选择方式）；公共合同（B2 给 `GET /api/operator-boundary` 加字段，V1 §3.4 规定「兼容与否都按 L3」）。
- **UI Fast Path = EXITED。** UI-FAST-PATH-01 §9 的「authorization or security」出口。
- **Protected Path = NO。** 用 `evaluateFile` 对计划文件逐个实测：`app/desktop/pos/page.tsx`、`app/api/operator-boundary/route.ts`、`tests/desktop-operator-boundary-static.test.ts`、拟新增的 `app/desktop/pos/operator-autoselect.ts` 和 `tests/desktop-operator-autoselect.spec.ts` 都是 ALLOWED。对照：`app/cashier/page.tsx` 是 **FORBIDDEN**（这正是「运行中切换」本轮不做的原因之一）。
- **Frozen Surface = YES。**
  1. P4-1 FINAL FROZEN：边界的产品语义（启动时明确选择；ACCOUNT 只能显式选择；不提供运行中切换）。
  2. `app/desktop/pos/page.tsx` 被 `docs/freezes/ES-TABLET-ORDER-01-EXACT-SUCCESSOR.json` 和 `ES-TABLET-ORDER-01-FIELD-UX-EXACT-SUCCESSOR.json` 按哈希绑定。当前哈希 `bff0f9d3…` 等于 FIELD-UX 记录中的 `after`，状态 `EXACT_TEST_INPUT_SUCCESSOR_FIELD_PENDING`。读取器 `scripts/governance/es-tablet-order-01-field-ux-successor.cjs` 的 `verifyProduct` 校验的是历史提交里的 blob，不校验当前工作树（第 204-212 行）。所以修改 page.tsx 不会推翻这份记录，但必须保持平板提醒和 `<UsbCustomerDisplayBridge />` 紧跟 `<DesktopOwnerWebSession />` 的结构，并且 CORE 要全部通过。
  3. `lib/desktop-pos-auth.ts` 在 Diamond 清单里：**不改**，只复用已导出的 `authorizeDesktopPosDevice`。
  4. Obsidian `03-冻结文档/` 按路径和关键词检索，没有命中。
- **Readiness = REQUIRED。** ES-ENG-001「Readiness is mandatory」中的 Permissions change 和 Production paths are affected。**Founder Approval** 中的 Exception to a frozen baseline 和 Permission system change。Workflow V2 §6 规定「新 L3 冻结后继须取得绑定该候选的本人正式签认，旧签认不可承继」。
- **Review。** ES-ENG-001「Claude Review is mandatory」中的 Permission, security, or isolation model 和 Freeze candidate。
- **FORMAL_FIELD。** 前身 P4-1 是以真机 FIELD VERIFIED 关闭的，后继改变的是真机启动行为；AGENTS §11。

**推断而非核实的部分。**

- Production 运行版本以仓库记录为准，没有平台读回。
- Electron 默认 session 会持久化带 Max-Age 的 cookie：`desktop/src/main` 里没有自定义 partition，这是按 Electron 默认行为推断的，没有在真机上确认。
- 「(a)/(b) 覆盖了绝大多数启动」是由代码路径推出的结论，没有现场统计。

**张力。** 无 FR 张力。唯一的张力在简报的 B2-A 与 4-0 决定 #3 之间，见第 8 节。

---

## 5. INDUSTRY SCOPE

```text
INDUSTRY SCOPE
目标类别 = COMMON（公共核心：Desktop /desktop/pos 启动操作人边界，FOOD / RETAIL / SERVICE / GENERAL 共用）
标杆门店 = 大东北（FOOD，STD9E5497D）/ Diamond（RETAIL，ST883DC00C）；P4-1 原 FIELD 门店 Mino Pet Shop（ST169E7000）可作参照
能力归属 = 公共共享：app/desktop/pos/page.tsx（OperatorBoundary）+ app/api/operator-boundary/route.ts；
          各类别的 Desktop 收银启动都经过同一个边界，因此是 COMMON
非目标保护 = Browser /cashier（无 Desktop 标记，行为不变）；手机 Telegram Mini App；顾客 H5 /menu 与 /m/[storeCode]；
          /desktop/dine-in 与 /desktop/tablet 管理（account transport，不经启动选择）；平板待处理提醒；
          FOOD 的 ACCOUNT 专属能力（STAFF 的作废通知 / 堂食历史；OWNER 的 restoreDefaultHandoff 走 account transport）；
          RETAIL 收银、扫码、挂单、离线 CASH
跨类别回归 = BCP §5「app/desktop/pos/**」行必选：tests/cashier-retail-regression.spec.ts + tests/tablet-order-ui.spec.ts；
          另加新的 operator-autoselect Playwright 场景（第 10 节）
```

不读写 `Store.businessType`，不新增任何按类别的判断，不硬编码商户 ID 或 storeCode。

---

## 6. RELEASE IMPACT

```text
RELEASE IMPACT
目标行业稳定基线 = Production 8cedd77cd（仓库记录 ES-RELEASE-MANAGEMENT-01-P2-CLOUD，RELEASED，未做平台读回）；
                标杆门店 Desktop / Runtime / Add-on 版本 = UNKNOWN（ES-INDUSTRY-RELEASE-BASELINE-001 登记为终端上报为空）
受影响类别及现有运行版本 = 所有使用 Desktop /desktop/pos 的类别；Desktop 版本 = UNKNOWN（Web 改动与 Desktop 版本无关）
是否需要升级 = 不需要。纯 Web；不改 desktop/src/**、Runtime、Add-on、安装包；Desktop 不发版
兼容性 = 只给接口增加一个可选字段 sameAsDevice；前端缺字段按 false 处理（fail closed，弹窗）。
        新前端 + 旧服务端 → 弹窗；旧前端 + 新服务端 → 忽略字段 → 弹窗。两种版本错位都回到现状行为，不会自动选择
回归与回滚 = 第 10 节回归；可信回滚目标 = 当前 Production 部署（仓库记录 dpl_86oagGV8EMUNaAXHBtz99F5kNk6j / 8cedd77cd），
          回滚本身需要当次授权
```

**与 RC5 的关系（重要）。** Desktop 员工窗口从云端加载 `/desktop/pos`（`desktop/src/main/config.ts:106`）。所以本改动一旦发布到 Production，会**同时到达所有 Desktop，包括正在做 RC5 现场验收的机器**。要做到「不打断 RC5」，就不能在 RC5 现场验收期间合入 main 或部署 Production。开发、审查和本地验证可以与 RC5 并行（见 Q6）。

**熔断开关不是本改动的回滚手段。** `DESKTOP_OPERATOR_BOUNDARY_ENABLED=0` 会关闭整个 P4-1 边界，回到 P4-1 之前「账号 cookie 优先」的顺序。在 Desktop 上，这等于让设备换来的 OWNER cookie 以 ACCOUNT 身份生效，比现状改得更多，不推荐用来撤销本改动。本改动应通过回滚 Production 部署来撤销。

---

## 7. 与 P4-1 冻结的关系

| P4-1 / 4-0 冻结内容 | 本后继的处理 |
| --- | --- |
| 「Desktop 启动 → 明确选择 OWNER 或当前账号 → Cashier」（minimal-boundary-decision §Decision） | **改变**：在 (a)/(b) 中由程序代替用户执行同一个 `choose('DEVICE')`。这是需要 Founder 批准的冻结后继 |
| #3「ACCOUNT cookie 不得静默覆盖 Desktop 设备身份；账号只能在显式选择后成为操作人」 | **B1 / B2-D 保持**。B2-A 会**推翻**这一条 |
| #5「离线不阻断，不做离线凭据缓存」 | 保持：离线时不请求、不弹窗、不自动选择 |
| #6 `transactionActorType` / `transactionActorId` 不改 | 保持 |
| #7「MVP 不提供运行中切换，避免未完成购物车被转交」 | **推荐保持**：本轮不做主动切换（Q4） |
| 熔断开关 `DESKTOP_OPERATOR_BOUNDARY_ENABLED=0` | 保持，语义不变 |
| Browser `/cashier` 不变 | 保持 |
| 不改 Activation / POS Authorization 架构、schema、打印 | 保持：不改 `lib/desktop-pos-auth.ts`，不改 schema |
| `P4-1B Started = NO` | 保持：本任务**不是** P4-1B，不引入员工 PIN 或员工目录 |

结论：这是 P4-1 的**冻结后继**，不是 P4-1B。立项需要 Founder 批准；收口时需要 Founder 对精确候选本人签认（Workflow V2 §6）。

---

## 8. 最小方案（请 Founder 选择）

### 8.1 情形 (a)：有设备授权、没有账号 cookie → 自动选 DEVICE

- **条件**（全部满足才自动选）：`online`；`enabled === true`；`deviceAvailable === true`；`account === null`；`active?.source === 'DEVICE'`（设备 token 有效且门店有 ACTIVE OWNER）；当前窗口没有仍然有效的旧选择。
- **动作**：与用户点击「OWNER · 本机授权」完全相同：保存 `DEVICE`，派发 `desktop-operator-selection-changed`，关闭弹窗，显示「当前操作人 · OWNER（本机授权）」标签。
- **不满足任一条件**：维持现状（弹窗或不弹窗）。
- **归属**：与现状用户选 DEVICE 完全一致（`operatorUserId` = 门店第一个 ACTIVE OWNER）。
- **是否需要改接口**：不需要。

### 8.2 情形 (b)：账号是 OWNER，并且与设备 OWNER 是同一个 userId

| 方案 | 做法 | 能否识别「另一个 OWNER」 | 是否保持 4-0 #3 | 改接口（公共合同） | 依赖 12h cookie | 审计 `source` |
| --- | --- | --- | --- | --- | --- | --- |
| **B1** 纯前端 | `account.role === 'OWNER'` 就自动选 DEVICE | **不能**：前端拿不到 userId。另一个 OWNER 登录时也会静默选 DEVICE，违反「身份冲突才确认」 | 保持 | 否 | 否 | DEVICE |
| **B2-D（推荐）** | 服务端只读返回 `sameAsDevice`；为 `true` 才自动选 **DEVICE**；否则弹窗 | 能 | **保持** | 加一个可选字段 | 否 | DEVICE（与现状用户选 DEVICE 相同） |
| **B2-A**（简报原推荐） | 同上，但为 `true` 时自动选 **ACCOUNT** | 能 | **推翻**；弹窗文案「浏览器账号不会自动覆盖本机授权身份」也要改 | 加一个可选字段 | **是**：cookie 过期且离线时续期中断，班中会出现 403（fail closed） | 自动写成 ACCOUNT，但没有任何人登录或选择过 |

**`sameAsDevice` 的计算（B2-D 和 B2-A 相同）。** 只改 `app/api/operator-boundary/route.ts`，不改 `lib/desktop-pos-auth.ts`：

```ts
// 伪代码，仅用于评估规模；不是提交内容
let sameAsDevice = false
if (accountAuth?.role === 'OWNER' && deviceAuth) {
  const device = await authorizeDesktopPosDevice(req, expected)   // 已导出，复用现有设备 → OWNER 授权
  sameAsDevice = device.ok && device.authorization.operatorUserId === accountAuth.operatorUserId
}
// 响应中增加 sameAsDevice；其余字段和现有三处调用保持不变
```

- 只有同时持有有效设备 token 和本租户有效 cookie 的调用者才能拿到这个布尔值，不暴露任何 userId。
- 额外开销：只在启动和重试时多两次只读查询（BrowserPosDevice 和 UserStoreRole）。
- 已知残余（既有问题，本改动不引入也不放大）：DEVICE 解析使用没有 `orderBy` 的 `findFirst`。如果门店有多个 ACTIVE OWNER，理论上每次请求解析到的人可能不同。B2-D 判定同人后，后续 DEVICE 请求仍走这个既有解析；B2-A 则把归属固定为 cookie 用户。这一点由 Founder 在 Q3 中权衡；我仍推荐 B2-D，因为多 OWNER 门店的 DEVICE 归属问题在今天的手动 DEVICE 选择里同样存在。

### 8.3 冲突与不明情形：照旧弹窗（三个方案相同）

- 有设备 + STAFF 账号；
- 有设备 + 另一个 OWNER（`sameAsDevice === false`，B1 无法识别）；
- 只有账号、没有设备；
- 字段缺失、请求失败或任何异常：fail closed，维持现状。
- 已有仍然有效的选择（例如 `tests/tablet-order-ui.spec.ts` 预置的 `ACCOUNT`）：**不做任何改动**。

### 8.4 可选：「点操作人标签主动切换」→ 推荐本轮不做

> **已被 Founder 决策替代（2026-12-22）**：保留主动切换。采用第 0.4 节「购物车已知为空才可切换」的守卫；守卫语义待 D2 确认。下列原分析作为背景保留。其中「购物车状态只在 `app/cashier/page.tsx` 里」这一判断不完整：现有的 `cashier:cart-total-changed` 事件可以只读复用，不需要修改收银台。

- 与 4-0 决定 #7 冲突（不提供运行中切换，避免未完成的购物车被转交）。
- 要安全实现，必须知道「购物车是否为空」。这个状态在 `app/cashier/page.tsx` 里，而它是 **Scope Guard FORBIDDEN**，也是 CLAUDE.md 列出的稳定模块。实现需要 Path Exception 并扩大范围。
- 「切换时刷新页面并清空购物车」不需要购物车状态，但会让未结账商品无提示丢失，体验和风险都不可接受。
- 后果：采用自动选择后，(b) 场景下同一个人在 Desktop 上不再有机会选 ACCOUNT。第 2.1 节没有发现由此带来的功能损失（平板管理走 account transport）。STAFF 和冲突场景仍然弹窗，可以选 ACCOUNT。
- 建议：主动切换并入 P4-1B（已预留的员工级验证切片），单独立项，带购物车为空的保护。

---

## 9. 实施草图（获批后才执行）

> **以第 0.4 节为准。** 本节的文件清单和「必须保持不变」的列表仍然有效；0.4 在此基础上增加了会话初始化等待、同店校验和主动切换。

**精确文件清单（推荐方案 a + B2-D，不做切换）。**

| 文件 | 改动 | Scope Guard |
| --- | --- | --- |
| `app/api/operator-boundary/route.ts` | 增加 `sameAsDevice`（约 6 行）；保留现有三处调用原文（静态测试依赖） | ALLOWED |
| `app/desktop/pos/operator-autoselect.ts`（新增） | 纯函数 `resolveDesktopOperatorAutoSelection(body): 'DEVICE' \| null`，只返回 DEVICE 或 null | ALLOWED |
| `app/desktop/pos/page.tsx` | 在 `!existingStillAvailable` 分支调用纯函数；命中时执行与 `choose('DEVICE')` 相同的副作用，否则保持 `setOpen(...)` 原逻辑；弹窗文案、标签、离线说明、组件挂载顺序不变 | ALLOWED |
| `tests/desktop-operator-boundary-static.test.ts` | 保留现有 12 条断言；增加纯函数决策矩阵、接口字段和「永不自动返回 ACCOUNT」的断言 | ALLOWED |
| `tests/desktop-operator-autoselect.spec.ts`（新增） | 浏览器场景，见第 10 节 | ALLOWED |

**必须保持不变的字符串和结构**（现有测试依赖）：

- `OperatorBoundary`、`选择本次操作人`、`离线 CASH 继续沿用现有能力`；
- 接口中的 `authorizeDesktopPosAccount(req, expected, { ignoreOperatorBoundary: true })`、`verifyPosDeviceRequest(req, expected, { ignoreOperatorBoundary: true })` 和 `isDesktopOperatorBoundaryEnabled()`；
- `<UsbCustomerDisplayBridge />` 紧跟 `<DesktopOwnerWebSession />`（`tests/tablet-order-document.test.ts:135`、`tests/desktop-owner-web-session-static.test.ts:49`）；
- `import CashierPage from '@/app/cashier/page'` 和 `mode === 'pos' … <CashierPage />`（`tests/es-tray-desktop-pos-entry.test.ts:32-33`、`tests/es-tray-desktop-launch-route.test.ts:234-235`）；
- `params.get('mode') === 'pos'`。

**明确不改的文件。**

- `lib/desktop-pos-auth.ts`（Diamond 清单）、`lib/desktop-pos-client.ts`、`lib/desktop-owner-web-session.ts`、`app/cashier/page.tsx`。
- `scripts/test/manifests/*.json`：`tests/tablet-order-document.test.ts:98-112` 把 CORE 清单钉死为 117 条，并与已签认基线逐条 `deepEqual`。所以**不能新增 CORE 测试文件，也不能改清单条目原文**；新增的单元断言只能放进现有的 `desktop-operator-boundary-static.test.ts`。Playwright `*.spec.ts` 不进 root 清单，可以新增。
- 已知小瑕疵：清单中该文件的 `evidence: …:1-22` 行号范围在加断言后会不精确。因为条目被冻结断言钉住，本轮不改，记为已知项。
- 不引入新依赖、新环境变量、schema 或 migration。

**i18n。** 推荐方案不增加任何文案。现有边界文案是硬编码中文，不走 `t()`，属于 P4-1 既有状态，本轮不动。只有选择主动切换（Q4）时才需要同时更新 `lib/i18n/zh.ts` 和 `km.ts`。

---

## 10. 测试与验收清单

### 10.1 静态 / CORE（`tests/desktop-operator-boundary-static.test.ts`，lane CORE，不改清单）

- 现有 12 条断言原样保留并通过。
- 纯函数决策矩阵：

| 输入 | 期望 |
| --- | --- |
| `enabled=false` | null |
| (a) `device=true, account=null, active.source='DEVICE'` | `DEVICE` |
| (a′) `device=true, account=null, active=null`（门店没有 OWNER） | null |
| (b) `account.role='OWNER', sameAsDevice=true, device=true` | `DEVICE` |
| `account.role='OWNER', sameAsDevice=false` 或字段缺失 | null |
| `account.role='STAFF'`（任何 sameAsDevice 值） | null |
| `device=false, account≠null` | null |
| 任何输入 | 永不返回 `ACCOUNT` |

- 源码断言：`page.tsx` 只在没有有效旧选择的分支调用自动选择；接口包含 `authorizeDesktopPosDevice(req, expected)` 和 `sameAsDevice`。
- 接口行为矩阵：真实执行接口处理函数，Prisma 用内存夹具（与 `tests/desktop-owner-web-session.test.ts` 同一模式，不连数据库），放在同一个文件中：

| 场景 | 期望 `sameAsDevice` |
| --- | --- |
| 设备有效 + 同一 OWNER | true |
| 设备有效 + 同租户另一 OWNER | false |
| 设备有效 + STAFF | false |
| 设备无效 + OWNER | false |
| 门店没有 ACTIVE OWNER | false |
| 其他租户的 cookie | false（`account=null`） |

  另外两条：没有 Desktop 标记时返回 `{enabled:false}`；`DESKTOP_OPERATOR_BOUNDARY_ENABLED=0` 时返回 `{enabled:false}`。
- `npm run test:core`：117/117 PASS，包括 `tablet-order-document`、`desktop-owner-web-session-static`、`es-tray-desktop-pos-entry`。
- `npm run build`：PASS。
- Scope Guard：对精确文件清单 PASS，确认没有命中 forbidden。

### 10.2 浏览器（新增 `tests/desktop-operator-autoselect.spec.ts`）

沿用 `cashier-retail-regression.spec.ts` 的打包加路由模拟方式，`/api/operator-boundary` 返回各场景：

- (a) 和 (b-同人)：不出现 `role=dialog[name=选择 Desktop 操作人]`；出现「当前操作人 · OWNER（本机授权）」；`sessionStorage` 写入 `DEVICE`；后续请求头 `x-pos-operator-source: DEVICE`。
- STAFF、另一 OWNER、只有账号、`sameAsDevice` 缺失：弹窗出现，按钮与现状一致。
- 预置 `ACCOUNT` 且仍然有效：不弹窗，不被改写。
- 离线：不请求，不弹窗。
- 接口返回 503：不自动选择，维持重试。

### 10.3 跨类别回归（BCP §5 必选）

- `tests/cashier-retail-regression.spec.ts`：80 分类，1024×600、1366×768、1920×1080。它的模拟接口返回 `enabled:false`，用来证明收银外壳不受影响。
- `tests/tablet-order-ui.spec.ts`：预置 `ACCOUNT` 选择，证明已有选择不被改写，FOOD 平板链路不变。部分用例需要一次性 loopback PostgreSQL；缺环境时记为「未验证」，不记 PASS。
- 不要求全量 FIELD；不制造虚假生产交易。

### 10.4 Desktop 真机启动验证（FORMAL_FIELD，由 Founder 或指定验收人执行，代理只整理证据）

| # | 场景 | 期望 |
| --- | --- | --- |
| F1 | RETAIL 门店，Desktop 冷启动，cookie 已过期（超过 12 小时没开） | 直接进入收银，标签「OWNER（本机授权）」，没有弹窗 |
| F2 | 同一台机器 12 小时内重启（cookie 是同一 OWNER） | 直接进入收银，没有弹窗 |
| F3 | FOOD 门店重复 F1 / F2，并打开平板待处理和堂食 | 同上；平板提醒和堂食入口正常 |
| F4 | 冲突场景（STAFF 账号，或另一 OWNER 账号） | 照旧弹窗。**注意**：R-1 核实（第 12 节）表明，生产 Electron 里没有任何产品入口能产生 STAFF cookie。冲突场景在真机上基本无法构造，主要由 10.1 / 10.2 的自动化覆盖，真机只观察「不误弹也不误选」 |
| F4′ | 启动二次加载（每次启动新建 POS session，preload 写入 token 后 reload 一次） | reload 前的第一次加载不应闪现「只有账号」弹窗；如果闪现，记为实施缺陷（见第 12 节附注） |
| F5 | 断网冷启动 | 不弹窗，离线 CASH 可用（沿用现有能力） |
| F6 | 归属核对 | F1 / F2 中真实交易的 `operatorUserId` = 设备 OWNER，`source` 按 DEVICE 路径；只用 Founder 批准的真实营业交易或指定小额单（Q5） |
| F7 | Browser `/cashier`、手机 Mini App、顾客 H5 冒烟 | 行为不变 |

- 证据要求：画面（截图或录屏）加系统终端证据（销售记录 / 审计查询）。只有自动化、HTTP 200 或部署 READY 不构成 FIELD VERIFIED。

---

## 11. 风险评估

| 风险 | 等级 | 控制 |
| --- | --- | --- |
| 错误自动选择导致归属错误 | 中 → 控制后低 | 只在 (a) 和服务端确认同人时自动选择；永不自动选 ACCOUNT；字段缺失时 fail closed |
| 自动提权 | 低 | 自动选择的结果只有 DEVICE，与现状默认相同，不解锁任何 ACCOUNT 专属能力 |
| Web 发布打断 RC5 | 中 | RC5 现场验收结束前不合入 main、不部署（Q6） |
| 冻结测试断裂 | 低 | 保持第 9 节列出的字符串和结构；不改清单；CORE 117/117 |
| 版本错位 | 低 | 缺字段即弹窗 |
| 回滚 | 低 | 回滚 Production 部署（需要当次授权）；不使用熔断开关替代 |

**总体风险：中**（身份边界 L3；改动本身很小，影响面是所有 Desktop 的启动）。

---

## 12. 范围外的既有疑似风险（不在本任务修复，建议另行只读核实）

**R-1：P4-1 与 ES-DESKTOP-OWNER-WEB-SESSION-01 叠加后，STAFF 选 ACCOUNT 可能被静默换成 OWNER。**（最初的代码推断如下；只读核实结论见本节末尾：按原描述不成立，残余为 P3 潜在）

推断链：

1. Desktop 每次启动时 `DesktopOwnerWebSession` 都会重新兑换，并覆盖 `auth-session` cookie 为设备 OWNER（sessionStorage 中的 issuedAt 随重启清空；`lib/desktop-owner-web-session.ts` 明确不看已有 cookie）。
2. 如果启动前 cookie 是 STAFF，并且 `OperatorBoundary` 的查询先于兑换完成，弹窗会提供「STAFF · 当前登录账号」。
3. 用户选 ACCOUNT 后，兑换完成，cookie 变成 OWNER。之后的 ACCOUNT 请求经 `authorizeDesktopPosAccount` 读到的是 OWNER（`desktop-pos-auth.ts:233-245`），交易归属和权限都变成 OWNER，而标签仍显示 STAFF（`page.tsx:142-145` 使用的是启动时读到的角色）。
4. 如果兑换先完成，STAFF 根本看不到 ACCOUNT 选项，Desktop 上 STAFF 的 ACCOUNT 路径实际上不可达。

P4-1 FIELD（生产版本 `7615a233`）早于 OWNER-WEB-SESSION-01（`393b2f657`），这种叠加没有经过 FIELD 验证。本后继（推荐方案）不放大也不修复 R-1：冲突场景仍然照旧弹窗。

**只读核实结果（2026-12-22，同一会话完成；正式报告见真实 Vault `05-开发记录/开发日志/2026-12-22 Desktop R-1 STAFF→OWNER 静默换身份只读核实.md`）。**

- **R-1 按原描述不成立。** 能签出 STAFF 会话的入口全部要求 Telegram WebApp initData；Electron 只允许同源导航且禁止新窗口；生产环境关闭了 `x-*` 开发身份头。所以生产 Electron 里不会出现 STAFF cookie。
- **底层机制已复现（R-1′，P3 潜在）。** 在内存夹具上执行真实接口：ACCOUNT 选择会随当时的 cookie 变化，启动兑换会把 cookie 无条件覆盖成设备 OWNER，前端不会复核。只要 Desktop 出现任何不依赖 Telegram 的 STAFF 登录（例如 P4-1B），就立即升为 P1。所以这必须作为 P4-1B 的硬约束：ACCOUNT 选择要绑定账号指纹，并由服务端校验。
- **产品事实（R-1″）。** 生产 Electron 中 STAFF 无法成为 Desktop 操作人，Desktop 交易归属实际上都是 OWNER。这也意味着第 8.3 节「STAFF 照旧弹窗」在真机上基本不会出现。
- **对本方案的附注。** 每次启动都会新建 POS session，并在 preload 写入 token 后 reload 一次，第一次加载可能看到 `deviceAvailable=false`。实施时要确认「只有账号」分支不会在 reload 前闪现弹窗（F4′）；如果会，就要在 Desktop runtime 下等 token 交接完成后再判断。这个处理也在本后继范围内（只改 `page.tsx`）。

---

## 13. 待 Founder 处理（2026-12-22，当前候选）

首版的三项问题（P1-2、P2-A、主动切换）已由第二批决策解决，见第 0.9 节。

**已决定：** 身份冲突间歇不弹窗，「先修再合并」。已在 `2c5cc3f41` 修复，经独立复审，并在 V727 零售、餐饮重测通过。

**Founder 决定（2026-12-22）：** 启动免选独立推进，不等待会话误删修复；全部满足既定验收标准后，允许按既有治理流程创建合并 PR，提交 CODEOWNER 审批；**暂不授权生产部署，不扩大修改范围。**

剩余：

1. **CODEOWNER 审批并合并。** 只需要 Web 发布，不需要新的 Desktop 安装包。生产发布另行批准。
2. **会话误删（`main` 既有）** 由 `ES-DESKTOP-POS-SESSION-CLEAR-01` 单独处理。修好之前，有网络延迟时重启仍可能停在授权页。
3. **人工补验** 出纸、断电、拔网线，需要有人在 V727 旁操作，没有执行。候选没有改动打印代码。

---

## 14. STOP POINT

```text
STOP POINT
Task Level = L3
Business Code Changed = YES（3 个产品文件，候选，未合入）
Database Changed = NO
desktop/src Changed = NO
Commit = 8d9206c77, a4687ddeb, 43a8c9590, 37f483560, 5505b5f6f, 2c5cc3f41，及文档 commit
Preserved Candidate = 3555fa503（分支 -01，未改动）
Push / PR = Founder 已授权（2026-12-22），实际状态以 GitHub 为准
Merge Main = NO
Deployment = NO（未授权）
Migration = NO（只在一次性本地测试库执行过现有 migration）
Production = 无访问
Device Acceptance = EXECUTED（V727 自动化，零售 + 餐饮；全部场景已在最终产品代码 2c5cc3f41 上通过；出纸、断电、拔网线未验）
FIELD VERIFIED = NO
CLOSED = NO
RC5 / M2 / Diamond = 未接触（V727 上只使用独立数据目录，结束后已清理并核对基线）
Worktree = /Users/jason/light-ops-assistant/.claude/worktrees/dreamy-babbage-be010c（分支 claude/es-desktop-operator-autoselect-02，未设上游）
```
