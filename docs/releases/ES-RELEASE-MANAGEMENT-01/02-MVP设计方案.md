# ES-RELEASE-MANAGEMENT-01 · 交付物 2：最小 MVP 设计方案（R2）

- 日期：2026-12-05　基线：`origin/main d2febddc2`
- 版本：**R2**（Founder + CTO 联合审查通过设计方向后的有限修订；R1 内容按审查决策 1–8 修正，证据链不变）
- 性质：设计提案，待最终审查后冻结；不授权实现、开发或发布
- 前置阅读：交付物 1（现状调查报告，含 R2 补录）；ES-INDUSTRY-ROUTING-01；ES-INDUSTRY-RELEASE-BASELINE-001

---

## 0. R2 修订摘要

| # | 审查决策 | R1 → R2 变化 | 落点 |
|---|---|---|---|
| 1 | 按需发布为主，批次为辅，不设固定周 / 月节律 | 删除"每周 1 次固定窗口 / Desktop 月级"；发布触发条件改为"内容就绪 + 风险判定"，批次只是把同期就绪的多个 Update 合并为一次放行 | §3.2 |
| 2 | 评估差量下载与统一更新器管理局部组件；区分完整安装包与日常更新包 | 新增 §4.3 可行性评估（electron-builder 已默认产出 `.blockmap`；`electron-updater` 未引入；Provider / Add-on 不自更新但可由统一更新器编排）；定义"完整安装包 vs 日常更新包"两种产物 | §4.2–4.4 |
| 3 | 版本上报采用 DesktopDevice 可空字段正式方案，复用心跳 | 删除审计 metadata 过渡方案；明确只在已有心跳 / token 刷新请求上附带版本，值变化才写库 | §5.1 |
| 4 | 不强制 N-1 窗口；最低版本阻断预留，非 MVP | 删除 N-1；兼容性改为"兼容矩阵 + 真实验证"；`min*` 字段保留但 MVP 不启用阻断 | §5.2 |
| 5 | 修正行业基线登记的 Desktop 版本读取来源；实际运行版本不得凭 provenance 推断 | 明确"运行版本 = 终端上报值"，provenance 只证明构建物 | §5.1、§7.4 |
| 6 | 不立即 reconciliation；先核查差异 | 已核查（交付物 1 §1.2 R2 补录）；reconciliation 从 MVP 前置条件中移除，改为"待发布内容逐项判定" | §3.3 |
| 7 | 更新安全：fail-closed ≠ 旧版可用；设计中断 / 卸载后失败 / 更新期间新交易 / 配置保留 / 恢复验证；未签名不等于商业安全 | 新增 §5.3 更新安全状态机与恢复路径；§4.5 签名定位改写 | §4.5、§5.3 |
| 8 | Updater 与差量选型由 spike 决定，优先成熟方案 | 不锁定实现；§4.3 给出 spike 必须回答的问题清单 | §4.3 |
| 蓝图 | 收敛为 P1 / P2 / P3 | §8 范围按三阶段重排 | §8、交付物 3 |

---

## 1. 总体架构与设计原则

### 1.1 一句话定义

> **一个产品底座、两个发布通道（云端 Web、门店终端）、多个行业形态。云端按需发布、不重做安装包；终端统一安装包、统一更新器、最小安全更新；版本号、变更记录、安装包、实际运行状态全部挂在已有的 release record 与设备记录上，不建新平台。**

### 1.2 目标架构

```
                 ┌────────────── 治理（不变）──────────────┐
                 │ Scope Guard · STRICT lineage · 独立审查 │
                 │ L1/L2/L3 · INDUSTRY SCOPE · RELEASE IMPACT │
                 └──────────────────┬──────────────────────┘
                                    │
【云端通道】codex/* ──PR──▶ main ──[按需：selective 单任务 / normal 合并多任务]──▶ release ──Vercel──▶ Production
                                                                                           │
                                                      GET /api/version ◀──────────────────┘
                                                      { webSha, releaseId, summary, components{...}, paused[] }
                                                                     ▲ 心跳附带版本（值变化才写库）
【终端通道】desktop/ ──CI──▶ 完整安装包 Setup.exe + .blockmap + latest.yml + SHA256SUMS + release-notes
                      ──[Founder 放行 stable]──▶ GitHub Release（渠道 stable | rc）
                                                      │
                                   Desktop 统一更新器：发现 → 展示变更 → 营业保护闸 → 下载（差量优先，回退完整包）
                                                      │
                                   校验 → 安装（状态机 §5.3）→ 首启自检 → 上报版本 → 失败则按恢复路径处理
【行业形态】Store.businessType + 能力开关在云端运行时分流；终端组件无行业属性
```

### 1.3 设计原则

| 原则 | 含义 | 来源 |
|---|---|---|
| 一个底座 | 一条代码主线、一个 Production、一个 Desktop 安装包；Provider / Add-on / Tray 为 COMMON 组件 | 审查原则 1、2 |
| 两个通道 | 云端通道：WEB 分类，按需发布，不重做安装包；终端通道：DESKTOP_SHELL 分类，统一安装包 + 统一更新器 | register.json 交付分类 |
| 多个行业形态 | 行业差异只在云端由 `businessType` + 能力开关运行时决定；发布层只记录 `industryScope` 与跨类别回归 | ROUTING-01 §5/§7 |
| 按需发布、最小更新、安全交付 | 内容就绪即可发布；终端只下载必要字节；更新全过程有状态、可中断、可恢复 | 审查原则 3、决策 1/2/7 |
| 单一可信源码 | 版本只能来自一个地方（§2.1）；实际运行版本只能来自终端上报 | 决策 5 |
| 自动化先于审批 | 机器能证明的不要 Founder；Founder 只做放行与少数高风险决策（§6） | 任务书 §二.8 |
| 复用优先 | 不新增平台、审批层、Skill、版本体系 | 任务书 §四、审查禁止项 |

---

## 2. 版本与变更管理机制

### 2.1 版本标识（单一真源）

| 对象 | 版本真源 | 人类可读标识 | 规则 |
|---|---|---|---|
| 云端 Web | Production 部署的 Git SHA（Vercel `githubCommitSha`） | `releaseId`（已有） | 不引入 Web SemVer；`package.json 1.0.0` 不承载语义 |
| Desktop Shell | `desktop/package.json` `version`（SemVer） | 同 | 去掉 `single-installer-contract.mjs`、`release-foundation.mjs` 中的硬编码常量；渠道由 prerelease 推断：无 → `stable`，`rc.N` → `rc`，`pilot.N` → `pilot`（扩展既有 `inferReleaseChannel`，取消逐 RC policy 文件） |
| Provider / Add-on | 各自 package 版本 + pinned commit，由 `release-provenance-<version>.json` 固定 | 随 Desktop 版本 | 已有机制；**provenance 只证明"安装包里装了什么"，不证明"门店在跑什么"**（决策 5） |
| Tray | `x-es-tray-version` | 独立 | 保持现状（426 协商已落地） |
| 数据库 | Prisma migration 名 | 随 releaseId | release record `migrationCount` / `migrationAuthorized`（已有） |
| **实际运行版本** | **终端心跳上报值**（§5.1） | ops 设备页 | 唯一可用于兼容判断与行业基线登记的来源 |

### 2.2 变更分类：Update / Upgrade / Hotfix

| 类型 | 机器可判定定义 | 云端路径 | 终端路径 | 授权粒度 |
|---|---|---|---|---|
| **Update** | 无 migration；不改 `@eshop/hrt-contract` / Tray / Add-on 协议 `schemaVersion`；不要求终端先升级 | 按需：单任务 selective，或多任务就绪时 normal 合并 | 日常更新包（差量优先）进入 `stable`/`rc` | 一次放行可覆盖同期多个 Update |
| **Upgrade** | 满足任一：含 migration；改协议 `schemaVersion` / hrt-contract；云端与终端有先后依赖（MIXED） | 三步法：① 云端双支持 → ② 终端发布 → ③（可选）启用 `min*` | 完整安装包或日常更新包，按变更面决定 | Founder 逐项（既有 migration / release 授权） |
| **Hotfix** | 单 commit；无 migration；不改协议 | main-first 单 commit selective（既有） | 终端 Hotfix = 一次 `rc`→`stable` 快速放行 | Founder 一次 |

判定写入 Preflight 的 `RELEASE IMPACT` 块，不新增表或审批。

### 2.3 变更记录（changelog）

- `docs/releases/<releaseId>.json` 增加**可选**字段：`summary`（中文一句话）、`industryScope`（取值复用 `lib/business-type.ts` `BUSINESS_TYPES` + `COMMON`）、`components`（本次涉及的终端组件与版本，WEB-only 为空）。历史记录不追溯（与 RELEASE-BASELINE-001 §3 一致）。
- Desktop：`release-notes-<version>.md` 与 `latest.yml` 同源生成，更新器直接展示。
- 草稿由脚本从 PR 标题 / 任务 ID 生成，人工只改一句话。

---

## 3. 更新分类与发布路径

### 3.1 路径矩阵

| 场景 | 交付分类 | 行业范围 | 安装包 | 路径 | 到达门店 |
|---|---|---|---|---|---|
| 普通页面 / 云端功能修改 | WEB | COMMON 或某行业 | 否 | 按需 selective / normal | 下次加载页面即生效 |
| 行业专项更新 | WEB | 目标行业 | 否 | 同上；证据包含 §5 跨类别回归 | 非目标行业零请求零轮询 |
| 云端 Hotfix | WEB | 任意 | 否 | 单 commit selective | 即时 |
| 云端 Upgrade（migration） | WEB | COMMON | 否 | migrate:prod → deploy，兼容在营终端 | 即时 |
| Desktop 壳层 / Runtime / 打印 / Provider / Add-on | DESKTOP_SHELL | COMMON | **日常更新包** | CI → Founder 放行 → 更新器 | 门店空闲时一键更新 |
| 新门店首次安装 / 终端重装 | — | 运营后台选类别 | **完整安装包** | 下载当前 stable 完整包 → 激活 PIN | 人工 |
| 云端 + 终端耦合 | MIXED | COMMON | 视变更面 | Upgrade 三步法 | 先云后端 |
| Tray | 独立 | COMMON | 独立包 | 现状 | 人工 |

### 3.2 发布节奏（R2：按需为主，批次为辅）

| 规则 | 说明 |
|---|---|
| 触发 = 内容就绪 | 任务 SOURCE ACCEPTED + 独立审查 PASS + RELEASE IMPACT 已写 → 即可申请发布；不等固定日期 |
| 单任务独立发布 | 保留既有 selective 路径（Hotfix、单任务紧急、main 上有未就绪内容时） |
| 批次为辅 | 当 main 上同时有多个就绪 Update 且无未就绪代码夹杂时，用 `--mode normal` 一次放行，减少 Founder 签认次数；批次是**可选优化**，不是节律要求 |
| 终端发布按需 | Desktop 版本在 FIELD 通过后进入 `stable`；门店何时更新由营业保护闸与操作员决定，**不推送、不强迫** |
| 放行次数目标 | 每次发布 Founder 操作 ≤ 1 次；同一候选不重复签认 |

### 3.3 分支治理（R2：不立即 reconciliation）

- 核查结果（交付物 1 §1.2 R2 补录）：release 独有 2 个提交是 hotfix 的 cherry-pick 投影，与 main 内容等价；main 独有 46 个非 merge 提交中 30 个 docs-only、14 个待发布代码提交。分叉**可解释、无冲突风险**。
- 处理：待发布的 14 个代码提交按任务逐项判定就绪状态，就绪者按 §3.2 按需发布（selective 或 normal）；不以 reconciliation 合并作为任何阶段前置。
- reconciliation 只在治理文档 §7 定义的场景（历史归一、里程碑、修复）由 Founder 单独决定。

---

## 4. 安装包与客户端更新机制

### 4.1 一个安装包，不拆组件（维持 R1 结论）

| 方案 | 决定 | 理由 |
|---|---|---|
| 一个 Desktop 安装包携带 Provider + Add-on | **采用** | RC1–RC7 已验证；覆盖安装生命周期已修复 |
| 组件各自独立更新通道 | 不做 | Provider 自更新违反 ADR-003；版本组合排障成本 |
| 行业安装包 | 不做 | Desktop 零行业代码；ROUTING-01 §7 |

### 4.2 两种产物：完整安装包 vs 日常更新包（R2 决策 2）

| 产物 | 内容 | 用途 | 大小量级（待 spike 实测） |
|---|---|---|---|
| **完整安装包** `E-Shop-Desktop-Setup-<v>.exe` | Electron 壳 + Desktop 代码 + Provider + Add-on exe + NSIS 升级逻辑 | 首次安装、重装、差量失败回退、大版本 Upgrade | 现有产物，百 MB 级 |
| **日常更新包** `Setup-<v>.exe.blockmap` + 差量块 | electron-builder NSIS 目标**默认**生成 `.blockmap`（现配置未关闭 `differentialPackage`）；更新器只下载与本机版本不同的块，最终在本地重组出完整 Setup.exe 再执行 | 日常 Update；Shell 小修 | 取决于变更面：仅 Desktop 代码变化时为 MB 级；Electron 二进制或 Add-on exe 变化时接近完整包 |

两种产物**同一次构建、同一份 SHA256SUMS、同一个 latest.yml**；不新造补丁格式（审查禁止"自行建设复杂补丁系统"）。

### 4.3 差量下载与统一更新器管理局部组件：可行性评估（R2 决策 2、8）

| 问题 | 现有事实 | 评估 | spike 必须回答 |
|---|---|---|---|
| 差量下载是否可用 | electron-builder 25 NSIS 默认产出 `.blockmap`；`latest.yml` 由 release-foundation 自生成，字段与 electron-updater 兼容；`electron-updater` 未引入 | **可行**：成熟方案是引入 `electron-updater`，由其读取 blockmap 做差量；自研则需实现 blockmap 解析与重组（不建议） | ① 未签名应用下 `electron-updater` 在 Windows 的下载 / 差量 / 校验 / `quitAndInstall` 实际行为；② 现有 `release-foundation` 生成的 `latest.yml` 能否被 electron-updater 原样消费（`sha512`、`blockMapSize` 字段）；③ 差量命中率：在 Add-on exe 不变的两次构建间实测下载字节数 |
| 局部组件更新是否可由统一更新器管理 | Provider、Add-on 以 extraResources 打入 Setup.exe；Provider 不得自更新（ADR-003）；Add-on 本身是独立 exe | **部分可行且不违反 ADR-003**：更新所有权仍在"安装器 / 发布机制"；统一更新器只是把"下载 + 校验 + 触发安装器"编排起来。差量机制天然只下载变化的块，组件未变则几乎零成本，**无需拆包即达到"局部更新"效果** | ④ 覆盖安装时 Provider 进程的关闭与重启顺序（07A §13 "Provider shutdown before update"）；⑤ Add-on exe 变化时是否需要同一事务内重新运行 Add-on 安装器，还是只替换资源文件 |
| 安装器可见性 | NSIS 安装器会弹出 UI（`oneClick: false`） | 日常更新建议静默参数（`/S`）仅在**已签名且营业闸通过**后考虑；MVP 允许可见安装器，由操作员确认 | ⑥ 可见安装器与更新器状态机的衔接点（§5.3） |
| 成熟方案优先 | — | 选型顺序：`electron-updater`（成熟、与 electron-builder 同源）→ 自研最小实现（仅当 ① 结论为不可用） | 由 spike 记录给出结论，Founder 不需要为此单独决策 |

### 4.4 更新器行为（MVP）

1. **发现**：启动后 + 定时（间隔可配，默认数小时）拉取当前渠道 `latest.yml`；对比 `app.getVersion()`；离线或失败静默重试，不打扰营业。
2. **展示**：托盘与设置页显示"x.y.z 可更新：<release-notes 一句话>"；不弹阻断窗。
3. **营业保护闸**（§5.3 状态 `READY_TO_INSTALL` 的进入条件）。
4. **下载**：差量优先；blockmap 不可用或校验失败则回退完整包；下载在后台进行，不占用营业闸（下载与安装分离）。
5. **校验**：SHA256SUMS（既有）+ electron-updater sha512（若采用）。
6. **安装**：按 §5.3 状态机执行；首启自检与版本上报。
7. **回退**：保留上一版本完整安装包于本地缓存；"回退上一版本"走同一状态机。

### 4.5 签名定位（R2 决策 7）

- 现状 `unsigned-internal`：**不满足正式商业更新的安全条件**。未签名时更新物的真实性只靠 HTTPS + GitHub Release 来源 + SHA256，缺少发布者身份证明，且 SmartScreen 会拦截。
- MVP 定位：未签名更新器只用于**内部 / 试点门店（rc 渠道）与 Founder 可控的门店**；进入"正式商业更新"（无人值守门店、规模分发）前必须通过既有 Signed Distribution Gate。
- 签名不作为独立开发阶段，而是 P3 退出条件中"商业更新安全"一项的**安全依赖**（交付物 3）。

---

## 5. 兼容性、营业保护与恢复机制

### 5.1 版本可见（R2 决策 3、5）

**终端上报：正式方案**

- `DesktopDevice` 新增可空字段：`desktopVersion`、`providerVersion`、`addonVersion`、`versionReportedAt`（具体字段按实施时 Skill 授权与 schema 变更流程决定；此处只定语义）。
- **复用现有请求**：版本随既有心跳 / token 刷新请求的请求体或请求头（`x-es-desktop-version` 等）一并发送，**不新增轮询**；服务端仅在上报值与库中值不同时写库（避免每次心跳 UPDATE）。
- 旧版本终端不上报 → 字段为 null，ops 页显示 UNKNOWN，不报错、不阻断。
- ops `device-center` 展示四个字段与 `lastSeenAt`；RELEASE-BASELINE-001 §2 的"Desktop 版本"改引此处，**不再以安装记录或 provenance 推断**（决策 5）。
- 类别变更与版本上报无关：上报不读不写 `businessType`。

**云端 `GET /api/version`（公开只读）**

```json
{
  "webSha": "<production sha>",
  "releaseId": "ES-...",
  "summary": "一句话",
  "components": { "desktop": { "stable": "0.3.0", "rc": "0.3.1-rc.1" }, "tray": { "stable": "0.1.3" } },
  "min": { "desktop": null, "tray": "0.1.3", "addon": null },
  "paused": []
}
```

- `components`：当前已放行的终端版本，供更新器与 ops 核对。
- `min`：**MVP 全部为 null（不阻断）**，字段预留（决策 4）；Tray 维持已落地的 426。
- `paused`：按渠道暂停更新发现（异常暂停能力）。

### 5.2 兼容性（R2 决策 4：以真实兼容性为准）

- **不设 N-1 窗口**。兼容性由两件事决定：① `desktop/compat-matrix.json` 声明每个 Desktop 版本所需的云端 API schema / Provider / Add-on / hrt-contract 范围，由 `release:foundation:policy` 校验；② 云端变更的 RELEASE IMPACT 必须写明"对当前在营终端版本（来自 §5.1 上报）是否兼容"，并以跨类别回归 / 终端回归证明。
- 云端 API 对在营终端保持兼容是默认义务；需要破坏兼容时走 Upgrade 三步法，第三步"启用 `min` 阻断"为**预留能力**，仅当安全性要求（如协议漏洞）时由 Founder 决定启用，不作为 MVP 必做。
- 行业专项不得以行业需求要求启用 `min`；行业能力依赖新终端协议时走 Upgrade 三步法。

### 5.3 更新安全状态机与恢复路径（R2 决策 7）

**原则**：安装器 fail-closed 只保证"不会留下半个新版本"，**不保证旧版本可用**（卸载 handoff 已执行而新安装失败 = 无可用版本）。因此更新器必须有显式状态、本地持久化与每一步的恢复路径。

```
IDLE ─发现新版本─▶ AVAILABLE ─后台下载完成+校验PASS─▶ DOWNLOADED
DOWNLOADED ─营业保护闸全部PASS且操作员确认─▶ READY_TO_INSTALL
READY_TO_INSTALL ─写入更新日志+备份config─▶ INSTALLING（Desktop 退出，安装器接管）
INSTALLING ─新版本首启自检PASS+上报版本─▶ VERIFIED ─▶ IDLE
任一步失败 ─▶ RECOVERY（按下表）
```

| 失败场景 | 检测方式 | 恢复路径 | 验证 |
|---|---|---|---|
| 下载中断 / 校验失败 | SHA 不符、大小不符 | 丢弃，状态回 `AVAILABLE`，下次重试；差量失败回退完整包 | 单测 + spike |
| 安装中断（断电、用户关机） | 下次开机 Desktop 不存在或版本未变；更新日志停留在 `INSTALLING` | 安装器为 NSIS 事务：未完成则注册表仍指向旧版本 → 旧版本可启动则回 `AVAILABLE`；旧版本不可启动 → 见下行 | FIELD 必验：安装过程中强制断电一次 |
| 卸载后新安装失败（无可用版本） | 开机无 Desktop 可执行文件 | **本地缓存的上一版本完整安装包** + 桌面 / 开始菜单保留的"E-Shop Desktop 修复"快捷方式（指向缓存安装包）；操作员双击即恢复旧版本；config.json / 激活凭据 / HKCU 自启动在 AppData 与注册表中未被删除（`deleteAppDataOnUninstall:false`，已验证） | FIELD 必验：模拟新安装失败 |
| 更新期间新交易进入 | 闸门在 `READY_TO_INSTALL` 前检查；但从确认到 Desktop 退出之间仍可能有操作 | 进入 `INSTALLING` 前**再次**检查闸门（二次校验），并在 Desktop 主窗口显示"正在更新，请勿操作"遮罩；离线队列非空则中止回 `DOWNLOADED` | 单测 + Browser 回归 |
| 配置 / 绑定丢失 | 首启自检比对 `installationIdHash`、`config.json` 备份 | 自动从带版本号的备份恢复 `config.json`；`installationIdHash` 不变由安装器保证（既有测试） | FIELD 必验 |
| 新版本首启自检失败 | runtimeHealth FAIL / 无法到云端 | 提示"回退上一版本"（走同一状态机，用缓存完整包） | FIELD 必验 |
| 云端发布后终端异常 | 上报版本 + 错误率 | `paused` 暂停该渠道发现；Web 用 Vercel rollback | 既有 |

**营业保护闸（`READY_TO_INSTALL` 进入条件，全部满足；任一 UNKNOWN 即不满足）**：无进行中 POS 交易 / 挂单；本地离线销售队列为 0；打印队列空且无打印子进程；FOOD 门店无未完成餐桌；非营业时段或操作员二次确认。

**更新前自动动作**：备份 `%APPDATA%/eshop-desktop/config.json` 为带版本号副本；写本地更新日志（状态、目标版本、时间）；确认上一版本完整安装包已在缓存。

### 5.4 验证、暂停与恢复（汇总）

| 环节 | 机制 | 已有 / 新增 |
|---|---|---|
| Web 发布后验证 | `test:smoke:prod` + 标杆门店只读核验 | 已有 |
| 终端更新后验证 | 首启 runtimeHealth 自检 + 版本上报 → ops 可见 | 自检已有；上报新增 |
| 异常暂停 | `/api/version.paused` | 新增 |
| Web 回滚 | Vercel rollback / tag rollback SOP | 已有 |
| 终端回退 | 缓存完整包 + 状态机 | 新增 |
| 数据库 | 不回滚；expand/contract；migration 前备份 | 已有 |

---

## 6. 自动化与 Founder 授权边界

| 事项 | 谁做 |
|---|---|
| 构建完整包 / blockmap / latest.yml / SHA256SUMS / release-notes 草稿 / provenance | CI 自动 |
| 版本号与渠道推断、兼容矩阵校验 | 脚本自动 |
| 发布候选清单与 `summary` / `industryScope` 草稿 | 脚本自动 |
| normal / selective 验证、血统、树一致性 | 脚本自动（已有） |
| 发布后 smoke、版本上报展示、暂停开关生效 | 自动 |
| **Founder 决策点** | ① 一次云端发布放行（单任务或批次）；② 终端版本进入 `stable`；③ Hotfix 放行；④ migration / Upgrade；⑤ 启用 `min` 阻断（预留，极少）；⑥ 暂停 / 恢复渠道 |
| 门店操作员 | 空闲时点"立即更新"；首次安装；必要时双击"修复"恢复 |
| 独立审查 | fresh-context reviewer（不变） |
| **不再需要 Founder 的普通工程决策** | updater 选型、差量参数、心跳字段名、闸门阈值、缓存位置 —— 由 spike 与实施任务按 Skill 决定 |

---

## 7. 行业产品专项与发布机制的协同

### 7.1 职责边界（不变）

行业专项负责"门店属于哪个行业、开放哪些能力、一次变更影响哪些行业"；发布机制负责"版本、渠道、安装包、更新时机、兼容、恢复"；类别变更不属于任何 Release。

### 7.2 三种更新在发布层的表现

| 更新 | 发布层 | 行业影响控制 |
|---|---|---|
| 公共更新 | 云端按需 / 终端 stable | 跨类别回归按触及路径选 |
| 行业专项更新 | 仍是云端发布，`industryScope` 标目标行业 | 非目标行业零请求零轮询；必选回归；发布后只读核验非目标标杆门店 |
| 组件更新 | 终端通道，无行业维度 | 行业专项不得要求启用 `min`；门店按自身节奏更新 |

### 7.3 行业安装包 vs 统一安装包

不存在行业安装包（理由见 R1，不变）。预留：行业专属本地硬件以可选 Add-on 独立 exe 分发，不拆 Desktop 主包。

### 7.4 依赖与对齐（R2 更新）

- 两专项并行，无硬依赖。
- 发布机制 P2 完成后，RELEASE-BASELINE-001 §2 的 Desktop 版本改引 `DesktopDevice` 上报字段（**已批准**，决策 5）。
- "受支持版本窗口 N-1"**不再写入** RELEASE IMPACT 模板（决策 4）；模板改写为"对当前在营终端上报版本是否兼容"。

---

## 8. 最终 MVP 范围、非目标与预留（R2）

| 阶段 | MVP 必做 |
|---|---|
| **P1 统一版本、变更记录、云端发布路径** | Desktop 版本单一真源（去硬编码、渠道推断含 rc）；release record `summary` / `industryScope` / `components` 可选字段 + 候选清单与 changelog 草稿脚本；`GET /api/version`（`min` 全 null）；按需发布 SOP（selective / normal 选择规则、Hotfix、Upgrade 三步法）；待发布 14 个代码提交逐项就绪判定 |
| **P2 统一终端安装包、版本上报、更新发现与下载** | `DesktopDevice` 版本字段 + 复用心跳上报 + ops 展示；RELEASE-BASELINE-001 读取来源修正；受控 workflow 发布 Setup + blockmap + latest.yml + SHA256SUMS + release-notes 到 GitHub Release；更新器 spike（§4.3 六问）；更新器"发现 + 展示 + 后台下载 + 校验"（不安装） |
| **P3 最小安全更新、营业保护、安装与恢复闭环** | 状态机 §5.3；营业保护闸；安装编排（含 Provider 关闭顺序）；上一版本缓存与"修复"入口；回退；首启自检与上报；FIELD（含断电、新安装失败两场景）；兼容矩阵校验接入 policy |

| 非目标（本期） | 预留（已留接口） |
|---|---|
| 代码签名作为独立阶段（改为 P3 商业更新安全依赖） | signed-commercial 后的静默安装（`/S`）与无人值守更新 |
| 最低版本强制阻断（字段预留，不启用） | `min` 启用流程 = Upgrade 三步法第三步 |
| 固定周 / 月发布节律 | 批次作为可选优化 |
| 行业安装包 / 行业渠道 / 多版本长期维护 | 可选 Add-on 独立分发 |
| 大规模灰度 | `rc` 渠道 + 指定门店即最小灰度 |
| Provider / Add-on 独立 updater | 差量下载已实现"组件未变则不下载" |
| main → release reconciliation | 治理文档 §7 场景下 Founder 单独决定 |
| 自建更新服务器 / Release Center / 新 Skill | `publish.url` 可切换 |

---

## 9. 关键取舍依据（R2 更新）

| 取舍 | 选择 | 依据 |
|---|---|---|
| 按需 vs 固定节律 | 按需为主，批次为辅 | 决策 1；单 Founder + AI 团队快速迭代，固定节律制造等待 |
| 差量 vs 完整包 vs 自建补丁 | 差量（electron-builder 默认 blockmap）优先，失败回退完整包，不自建补丁 | 决策 2；构建侧已具备；成熟方案优先 |
| 拆组件 vs 统一更新器编排 | 统一更新器 + 差量，不拆包 | ADR-003；差量天然局部 |
| 上报方式 | DesktopDevice 正式字段，复用心跳，值变才写 | 决策 3；避免临时方案二次迁移 |
| N-1 vs 真实兼容 | 兼容矩阵 + 上报版本 + RELEASE IMPACT 声明 | 决策 4 |
| 运行版本来源 | 终端上报，不凭 provenance | 决策 5 |
| reconciliation | 不做前置；逐项判定待发布内容 | 决策 6；核查显示分叉可解释 |
| fail-closed 语义 | 状态机 + 缓存完整包 + 修复入口 | 决策 7 |
| 签名 | 安全依赖而非阶段；未签名 ≠ 商业安全 | 决策 7 |
| 选型 | spike 决定，electron-updater 优先 | 决策 8 |
