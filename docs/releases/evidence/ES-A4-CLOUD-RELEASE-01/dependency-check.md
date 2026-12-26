# 依赖核对：Production 字节 = 各 PR 合并前的 main 字节

Production = `origin/release` `8cedd77cd`；main = `85e321837`。对候选改动的 13 个产品路径，比较 Production 的 blob 与该路径所属第一个 PR 合并时 main 上的 blob（`<merge>^1:<path>`）。两者相等即说明：自 Production 以来该路径上唯一未发布的改动就是这几个 PR 本身；其它在 `release..main` 区间出现、但内容已随此前投影进入 Production 的提交（如 ES-FNB-SETTLEMENT-01 `e5c9210c5`）不会被重复带入。

| 路径 | 所属 PR | Production blob | 合并前 main blob | 判定 | 候选 blob（= main 现值） |
|---|---|---|---|---|---|
| `app/api/operator-boundary/route.ts` | #238 | `531166d82` | `531166d82` | 一致 | `939e226a3` |
| `app/desktop/pos/operator-autoselect.ts` | #238 | `(absent)` | `(absent)` | 一致 | `9451198e4` |
| `app/desktop/pos/page.tsx` | #238 | `fb38054a1` | `fb38054a1` | 一致 | `35aa0b7d7` |
| `app/cashier/page.tsx` | #239/#245 | `88d1a4314` | `88d1a4314` | 一致 | `331464c1b` |
| `lib/desktop-activation/auth.ts` | #242 | `e927917ce` | `e927917ce` | 一致 | `2c020ea4c` |
| `lib/v3-print-job-adapter.ts` | #242 | `da43d6422` | `da43d6422` | 一致 | `52eae3994` |
| `app/api/desktop/display-config/route.ts` | #245 | `(absent)` | `(absent)` | 一致 | `d44a453b7` |
| `app/api/pos/session/current/route.ts` | #245 | `6b3ce73b9` | `6b3ce73b9` | 一致 | `af4d9caeb` |
| `app/components/CloudDeferredSalesPanel.tsx` | #245 | `6d05e8450` | `6d05e8450` | 一致 | `ec7a2aafb` |
| `app/desktop/display/page.tsx` | #245 | `c744f9d4d` | `c744f9d4d` | 一致 | `4d57f8a08` |
| `lib/customer-display-products.ts` | #245 | `(absent)` | `(absent)` | 一致 | `b439eefd9` |
| `lib/customer-display-realtime-channel.ts` | #245 | `802bc50b5` | `802bc50b5` | 一致 | `0164be11d` |
| `lib/merchant-config.ts` | #245 | `e005cb8e2` | `e005cb8e2` | 一致 | `f75582d4e` |

结论：13/13 一致。核对命令：`git rev-parse origin/release:<path>` 与 `git rev-parse <merge>^1:<path>`。生成时间 2026-12-25T01:24:24Z。

## 2026-12-26 复核（Production = `00089637e`）

Production 经两次 SELECTIVE 发布推进到 `00089637ecc2349ed250d6f7b19fa792e3fdd1ba`（release..8cedd77cd 之间 11 个文件：dine-in、records 与其记录）。对 A4 的 13 个产品路径比较新旧 Production 的 blob：

| 路径 | Production 00089637e | Production 8cedd77cd | 判定 | main 3b1ac44b9（候选值） |
|---|---|---|---|---|
| `app/api/desktop/display-config/route.ts` | `absent` | `absent` | 一致 | `d44a453b7` |
| `app/api/operator-boundary/route.ts` | `531166d82` | `531166d82` | 一致 | `939e226a3` |
| `app/api/pos/session/current/route.ts` | `6b3ce73b9` | `6b3ce73b9` | 一致 | `af4d9caeb` |
| `app/cashier/page.tsx` | `88d1a4314` | `88d1a4314` | 一致 | `331464c1b` |
| `app/components/CloudDeferredSalesPanel.tsx` | `6d05e8450` | `6d05e8450` | 一致 | `ec7a2aafb` |
| `app/desktop/display/page.tsx` | `c744f9d4d` | `c744f9d4d` | 一致 | `4d57f8a08` |
| `app/desktop/pos/operator-autoselect.ts` | `absent` | `absent` | 一致 | `9451198e4` |
| `app/desktop/pos/page.tsx` | `fb38054a1` | `fb38054a1` | 一致 | `35aa0b7d7` |
| `lib/customer-display-products.ts` | `absent` | `absent` | 一致 | `b439eefd9` |
| `lib/customer-display-realtime-channel.ts` | `802bc50b5` | `802bc50b5` | 一致 | `0164be11d` |
| `lib/desktop-activation/auth.ts` | `e927917ce` | `e927917ce` | 一致 | `2c020ea4c` |
| `lib/merchant-config.ts` | `e005cb8e2` | `e005cb8e2` | 一致 | `f75582d4e` |
| `lib/v3-print-job-adapter.ts` | `da43d6422` | `da43d6422` | 一致 | `52eae3994` |

结论：13/13 一致，原表（Production blob = 各 PR 合并前 main blob）的结论对新基线继续成立；无需重新做隐藏依赖评审。生成时间 。
