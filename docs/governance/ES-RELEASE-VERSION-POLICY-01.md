# ES-RELEASE-VERSION-POLICY-01 版本真源与按需发布政策 V1

- 状态：P1 交付物（ES-RELEASE-MANAGEMENT-01，Design Freeze R2）；一页政策，不新增 Gate、审批或平台
- 上位依据：AGENTS.md §5/§10/§11；ES-RELEASE-SELECTIVE-LINEAGE-GOVERNANCE-01；ES-ENGINEERING-RISK-BASED-DELIVERY-01（交付分类 WEB / DESKTOP_SHELL / MIXED）；Business Continuity §1A/§1B；设计正本 `docs/releases/ES-RELEASE-MANAGEMENT-01/`
- 本文只固定"版本从哪里来、变更如何分类、何时可以发"，实施细节由各阶段任务按 Skill 决定

## 1. 版本真源（单一来源，禁止第二真源）

| 对象 | 真源 | 读取方式 | 禁止 |
|---|---|---|---|
| 云端 Web | Production 部署的 Git SHA（`release` 分支 head，Vercel `githubCommitSha`） | `GET /api/version.webSha`（来自 `VERCEL_GIT_COMMIT_SHA`）；`npm run vercel:current` | 不引入 Web SemVer；`package.json` 的 `1.0.0` 无语义 |
| 云端放行事实（releaseId / summary / 已放行终端版本 / min / paused） | `lib/release/current-release.json` | `GET /api/version` | 不从 release record 以外的来源手工改写；`min.desktop` / `min.addon` 在 P1/P2 保持 null；`min.tray` 仅记录已运行的 426 协商版本，`/api/version` 本身不执行阻断 |
| Desktop Shell | `desktop/package.json` `version`（SemVer；prerelease → 渠道：无 = stable，`rc.N` = rc，`pilot.N` = pilot） | 构建与 provenance | 脚本内硬编码版本常量（现存 `0.2.0-pilot.2` 常量在 P2 rc 构建线中清除，见 §5） |
| Provider / Add-on | 随 Desktop 安装包，由 `release-provenance-<version>.json` pin | provenance | 不单独自更新（ADR-003） |
| Tray | `x-es-tray-version` | 服务端 426 协商（已运行；legacy profile 为**精确匹配** `0.1.3`，network-v2 profile 另接受 `network-0.1.1` / `network-0.1.2`，见 `lib/es-tray-relay/auth.ts`） | — |
| **门店实际运行版本** | **终端心跳上报值**（P2 落地 `DesktopDevice` 可空字段） | ops 设备页 | **不得凭安装包 provenance、构建记录或 Vault 记录推断**；未上报 = UNKNOWN |

## 2. 变更分类（机器可判定）

| 类型 | 判定 | 云端路径 | 终端路径 | 授权 |
|---|---|---|---|---|
| Update | 无 migration；不改 `@eshop/hrt-contract` / Tray / Add-on 协议 `schemaVersion`；不要求终端先升级 | selective（单任务）或 normal（多任务就绪） | 日常更新包进入 rc / stable | 一次放行可覆盖同期多个 Update |
| Upgrade | 含 migration，或改协议 schemaVersion / hrt-contract，或云端与终端有先后依赖（MIXED） | 三步法：云端双支持 → 终端发布 → （预留）启用 min | 完整包或更新包 | Founder 逐项（既有 migration / release 授权） |
| Hotfix | 单 commit；无 migration；不改协议 | main-first 单 commit selective（既有） | rc → stable 快速放行 | Founder 一次 |

判定结果写入任务 Preflight 的 `RELEASE IMPACT` 块；`scripts/governance/release-candidates.mjs` 给出交付分类 / migration / 受保护路径 / 行业提示作为填写输入。

## 3. 按需发布规则（不设固定周 / 月节律）

1. 触发条件 = 内容就绪：SOURCE ACCEPTED + 独立审查 PASS + RELEASE IMPACT 已写 + 相关测试 / 构建真实通过。
2. 单任务可独立发布（selective，既有 `check-selective-release.sh`）。
3. 多个就绪 Update 同时存在且 main 上无未就绪代码夹杂时，可用 `--mode normal` 一次合并放行；批次是可选优化，不是要求。
4. 每次发布 Founder 操作目标 ≤ 1 次；同一候选不重复签认。
5. 发布后：`npm run test:smoke:prod`（含 `/api/version` 校验）+ 标杆门店只读核验；release record 回填 `deploymentId` / `productionSha`，并同步 `lib/release/current-release.json` 的 `releaseId` / `summary`。
6. 不执行 main → release reconciliation 作为任何阶段前置；待发布内容逐项判定（见 `docs/releases/ES-RELEASE-MANAGEMENT-01/05-*.md`）。

## 4. release record 可选字段

在既有 9 个必填字段之外，新记录可增加 `summary`（中文一句话）、`industryScope`（`COMMON` 或 `lib/business-type.ts` 的类别值数组）、`components`（涉及的终端组件与版本；WEB-only 为空对象）。`scripts/lib/release-provenance.mjs` 的 `validateRecord` 只校验必填字段，不拒绝附加字段（P1 核查）。历史记录不追溯改写。

## 5. 与后续阶段的接口

- P2：`DesktopDevice` 版本字段 + 心跳上报（schema 变更按 Skill 授权）；受控 workflow 发布到 GitHub Release；Desktop 版本常量去硬编码随 rc 构建线一并完成（该改动被 rc1–rc7 foundation policy 回放测试钉住，属 release 机制 L3，不在 P1 单独触碰）；`current-release.json.components` 改由放行脚本写入。
- P3：更新安全状态机、营业保护闸、恢复路径；`min.*` 仍为预留。

## 6. 不属于本政策

行业安装包 / 行业渠道；多版本长期维护线；自建更新服务器；审批层或管理平台；数据库自动回滚。
