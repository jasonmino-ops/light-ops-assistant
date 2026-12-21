# 11 · P2 移交 Desktop 主线（2026-12-22）

依据：Founder 2026-12-22 裁决（原文 `docs/releases/evidence/ES-RELEASE-MANAGEMENT-01-P2-CLOUD/founder-handover-ruling.txt`）。

**状态**：P2-CLOUD 发布阶段已收口（Production `8cedd77cd`，`dpl_86oagGV8EMUNaAXHBtz99F5kNk6j`，见 09 §7）。整个 P2 为**待现场验收**；终端现场验收并入下一次 Desktop 里程碑，本专项不单独出安装包、不安排门店升级。自动更新保持关闭，P3 后置。

**接收方**：当前 Desktop 主线 Owner，即 RC5 线及其合法后继的负责专项（ES-DESKTOP-ACTIVATION-RESILIENCE-01 / M1 RC 线）。移交时引用的 RC5 为 `claude/es-m1-activation-rc5-01`（`513f22e4`）；据接收方 2026-12-22 回执，现行唯一后继已重切为 `claude/es-m1-activation-rc5-02`：产品 P5' `4a760ddbf`、治理 G5' `758016a93`，版本仍为 `0.4.0-rc.5`；`513f22e46` / `8d359cfb9` 已 SUPERSEDED。本专项已只读核对：P5' 是 G5' 的祖先，带 `desktopVersionHeaders.ts`，且 `/api/desktop/auth/verify` 请求上仍附带上报头。该分支未推送、未发布（`releaseAuthorized=false`）。原统一候选 `fd52d5b18` 只作历史参考，不再开发或打包。

接收方结合实际风险自主处理以下四项。本专项不进入 RC5 工作树，也不指定修复方式。

## 1. P2 版本上报能力（云端已上线）

| 项 | 内容 |
|---|---|
| 请求头 | `x-es-desktop-version`、`x-es-provider-version`、`x-es-addon-version` |
| 云端读取 | `lib/desktop-activation/auth.ts`：Desktop token 认证且 `updateLastSeen` 的现有请求（`POST /api/desktop/auth/verify`、`GET /api/desktop/device/status` 等）。不新增端点，不新增轮询 |
| 取值规则 | `^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$`；缺失或格式不合法视为"未上报"，不会清空已存值 |
| 写入语义 | 仅当上报值与库内值不同才写，同一条 UPDATE 写入变化列和 `versionReportedAt`；值不变只更新 `lastSeenAt` |
| 存储 | `DesktopDevice.desktopVersion / providerVersion / addonVersion / versionReportedAt`，均为可空列，已在 Production（migration `20261205120000_es_release_management_01_p2_desktop_device_version`，2026-12-21T17:18:11Z） |
| 展示 | `/ops/device-center` 与 `GET /api/ops/desktop-devices`（OPS_ADMIN 及以上，跨租户只读） |
| 终端实现 | `desktop/src/main/desktopVersionHeaders.ts`（M1 `5275324a0` 与 RC5 `513f22e4` 都有）；RC5 在 `activationApiClient.ts` 的 `/api/desktop/auth/verify` 请求上附带。来源：`app.getVersion()`、Provider `package.json`、Add-on manifest `version`；`0.0.0` 占位值不上报 |

## 2. 兼容性要求

1. **请求头可选**：不带请求头的旧 Desktop（pilot / rc.2 / 当前门店版本）必须照常工作。发布后已验证：现有 2 台设备无上报头，心跳正常。
2. **契约稳定**：请求头名称和取值规则改动属于云端变更，需走云端发布流程，不能只改终端。
3. **自动更新关闭**：`lib/release/current-release.json` 的 `components.desktop.rc` 保持 null；修改它是一次云端发布，需 Founder 单独授权。
4. **数据库**：4 个可空列已在 Production 与 main。M1 / RC5 自带的 Prisma migration 在合入 main 时必须以届时的 main 为基；不得重建或改写 `20261205120000` 迁移。
5. **心跳写入改动**：如 ES-LOCAL-FIRST-M2-0A 计划节流 `auth.ts` 的心跳写入，必须保留"版本变化即刻写入"，即节流只作用于 `lastSeenAt / tokenLastUsedAt`，不能延迟或丢失版本变化。
6. **云端回滚**：回滚目标 `d43e83f51` 会忽略这些请求头；回滚时保留可空列。终端无需任何配合。
7. **版本号**：`0.4.0-rc.1` 到 `0.4.0-rc.5` 已全部占用（rc.1、rc.2 为 GitHub pre-release tag；rc.3–rc.5 在 RC5 线 compat-matrix）。下一个版本号由 Desktop Owner 按实际发布记录确定，不得重复使用。

## 3. R1–R8 风险移交单

来源：ES-LOCAL-FIRST-M2 独立审查，Founder F7 裁决移交。全文在 Vault `05-开发记录/开发日志/2026-12-22 M2→RC5 Desktop 发布管理 已知风险移交单.md`（行号基于 RC5 `513f22e4`，只读证据，未在真实 Windows 上验证）。

| # | 摘要 |
|---|---|
| R1 | 只有 `NETWORK_ERROR` 才进离线窗口；云端 5xx、强制门户会卡在激活页 |
| R2 | 营业授权隔夜过期，早上断网无法开店 |
| R3 | 校验期间断电会使 `offlineBlocked` 永久为 true |
| R4 | 复网时离线窗口在购物车未结时自动关闭；旧 IndexedDB 离线队列仍运行，形成第二写入者 |
| R5 | `front_fence` 首次签发后锁死 V3→V2 回退与计划交接，只能撤销设备解除 |
| R6 | 撤权后旧主机的现金事实被受理拒收 |
| R7 | 回滚检测缺口；PENDING 原票无重驱 |
| R8 | 二次启动聚焦缺口（本专项 10 §5 第 2 项） |

是否影响试点准入、是否修复、在哪个后继中修复或写入试点 SOP，由 Desktop Owner 判断。

## 4. P2 终端现场验收条件（并入下一次 Desktop 里程碑）

在里程碑的真实门店设备上一并取证，不单独安排：

1. 至少一台真实门店 Desktop 运行里程碑版本：`/ops/device-center` 显示的 `desktopVersion / providerVersion / addonVersion` 与该机实际安装版本一致，`versionReportedAt` 已写入。
2. 只在变化时写入：同版本重启后 `versionReportedAt` 不变；升级后变化一次。
3. 门店若仍有旧版本设备，该设备显示为空，且无错误、心跳正常。
4. 收银、支付、打印、Desktop 心跳无回归。物理输出证据与系统证据都要有。
5. 全程 `components.desktop.rc` 为 null，更新发现返回 UP_TO_DATE（另有授权的除外）。
6. 证据：门店与设备标识、各组件版本、设备中心截图或只读库查询、Desktop 日志中实际发出的请求头、时间。结果回传 ES-RELEASE-MANAGEMENT-01（本专项会话或 Founder），用于 P2 最终收口；`FIELD VERIFIED` 不由 agent 宣布。

## 5. 回执

接收方确认收到并复述剩余验收要求后，回执登记在 Vault 发布记录与本文件下方。

| 时间 | 接收方 | 回执要点 |
|---|---|---|
| 2026-12-22 | ES-DESKTOP-ACTIVATION-RESILIENCE-01（RC5 Desktop 主线） | 确认接收。§4 六条验收条件复述一致。7 条兼容性要求无异议；补充：RC5 产品提交只改版本元数据和 5 项测试校准，无 Prisma migration；M1 迁移合入 main 时以届时 main 为基。取证时间：当前 V727 的 RC5 FIELD 是隔离 QA 签发方加测试台架，不是真实门店设备，不满足 §4；§4 计划在 M1 里程碑版本首次进入真实门店时取证，版本号与时间待 Founder 在 RC5 Gate 后决定。R1–R8 在 RC5 Gate 报告中逐项给出处置。其提出的"10 仍建议 rc.3"已由 PR #235（`89db79ade`）修正。 |
