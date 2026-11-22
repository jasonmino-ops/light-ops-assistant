# G1 · CORE / Foundation 最小根因分类

状态：RAW BLOCKED；归因不是豁免。未删除测试、放宽断言、修改守卫/清单，未修复本范围外问题。

| 阻断 | 分类 | 可复核根因 | 候选影响 |
|---|---|---|---|
| Desktop `keeps desktop/package.json as the unique Desktop version source` | baseline_reproduced；历史治理准入适用性 | 测试先执行 `release-foundation.mjs policy`；policy 在输出版本事实前因5个冻结组不被接纳抛错，因此标题不是实际根因 | 同一 main 与候选均 exit1、同一完整首行；未证明版本号缺陷 |
| Desktop `accepts only the exact authorized frozen-boundary successor bytes` | baseline_reproduced；同一 policy 前置失败 | main startup gate、Prisma、Payment、Scanner、cashier/customer/mobile business 的旧后继不再被当前精确 graph 准入 | 不是第二个独立产品缺陷；新NSIS签认不能自动消除此失败 |
| Root CORE | baseline_reproduced；测试清单覆盖缺项 | runner audit发现129文件；CORE104+INTEGRATION24，union128；唯一未分配 `tests/cashier-large-cart-query.test.cjs` | 尚未执行CORE测试，不是一个CORE断言失败，更不是PASS |

## 最小复现与证据

2026-11-22 本轮，未改动的 candidate head `46cd44f4` 与已有独立干净 baseline clone `/private/tmp/es-desktop-commercial-baseline-20261122`（HEAD `ce7df582`）分别运行：

- `node desktop/scripts/release-foundation.mjs policy`：双方 exit1，同样五组失败。已复用上轮完整 Desktop 对照结果：candidate456/2/1、baseline404/2/1；失败全集两项一致。本轮未无意义地再跑全量。
- 从原 runner 导入 `parseLaneManifest` / `discoverRootTests` / `auditLaneManifests` 对双方只读审计：`ADDED_UNASSIGNED_TEST`，同一个未分配文件，exact:false。本轮未冒充执行CORE；上轮原runner已在收集前阻断。
- 独立读取三条原后继入口：USB、Unified、DirectShift 对双方均返回 `NO_APPLICABLE_ADMISSION`。USB/Unified 需要规定第二父、可信main/first-parent和精确治理图；当前main已是后续工作流merge，当前候选为单父local commit。DirectShift要求限定first-parent序列和可信ref；当前main从旧统一源已前进35条first-parent，候选37条，超过旧精确形状。因此旧签认不能在新图上继承。这不是删 guard 的理由，也不是本轮无权限、Node版本或缺包造成的诊断。
- policy/测试/runner/两清单/未分配测试及 `main.ts`、schema、cashier当前字节均与可信main相同，已记录每路径SHA。P1–P3没有改动这些路径。未分配测试最后变更来自既有 `f6f0804b15115daf6e1295d922ca77603c075363`。

首次手动调用 audit helper 曾误传小写 lane，得到 schema错误；按源码要求改为 CORE/INTEGRATION后完成上述审计。该诊断调用错误不列作仓库失败，不遮盖原始阻断。

## 环境问题与未确定项

本轮 Parallels/Tailscale 初次受sandbox限制，使用经批准的只读权限后取得清单；非代码缺陷。Claude P2超时是审查可用性问题，不是FAIL/PASS。既有网络mock测试曾因sandbox端口权限失败，上轮允许本机绑定后最终Add-on671通过；本轮不将其列为当前新失败。

在这些已定位阻断中，未发现 candidate_triggered 项；这不证明全产品无缺陷。未来合规闭环需分别：给遗漏测试合法分类并保持所有断言/计数/完整执行；给5个历史冻结组准备当前精确候选的正式治理处置，完整保留旧图与拒绝未来未知字节的检查。两项属于后续精确受控修复，不在G1进行。即使获得处置记录，也必须执行原必需检查并报告真实结果。
