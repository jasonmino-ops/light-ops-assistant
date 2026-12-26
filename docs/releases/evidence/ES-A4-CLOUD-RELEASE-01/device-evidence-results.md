# V727 台架取证结果（ES-A4-CLOUD-RELEASE-01，2026-12-25）

> 台架复验，不是 FIELD VERIFIED。候选 R `901aede6170cdbf997320494e024814e39a06973` 的构建产物由本机 `next start` 提供（`/api/version` webSha = R，releaseId = ES-A4-CLOUD-RELEASE-01），数据库为本机一次性 PostgreSQL 18（全部 85 个迁移应用），Desktop 为 V727 上已安装的 0.4.0-rc.2，独立数据目录、更新器关闭，经 SSH 隧道走 127.0.0.1。零售合成门店一家。未触碰 Production、Diamond 或 V727 正式数据目录。

| PR | 场景 | 结果 |
|---|---|---|
| — | 候选身份 | 台架经代理访问的服务 webSha = R |
| #238 | 首次激活 | DEVICE 免选进入，无弹窗，858 ms |
| #238 | 首笔现金销售 | 1 笔，operator OWNER，COMPLETED |
| #238 | 退出后重启 ×3、运行中重复启动 ×2 | 均免选进入，同一应用同一窗口 |
| #238 | 员工账号已登录：托盘重开 / 重启 | 均弹窗（2 按钮），不自动进入；选 STAFF 交易记 STAFF；STAFF 做店主操作 403 OWNER_REQUIRED；选 OWNER 交易记 OWNER |
| #239 | 带延迟重启（往返 40 ms、签发 250 ms）×5 | 5 次都发出旧会话并被 403 拒绝，新会话删除 0 次，停在未授权页 0 次（12-22 的 main 同条件 8 次中 7 次停在未授权页） |
| #239 | 无延迟重启 ×3 | 新会话删除 0 次 |
| #242 | 驱动器虚拟设备每 2 s 请求 `/api/desktop/device/status`，95 s | 47 次全部 200；设备行只写 4 次（0 / 30 / 60 / 90 s） |
| #242 | V727 自身设备空闲 95 s | 控制面 30 s 轮询 3 次，写入不超过节流上限；激活、续期、回收虚拟设备（200）正常 |
| #245 | `/api/desktop/display-config` | 无令牌 401、伪令牌 401 |
| #245 | 单屏强制客显窗口（休眠态，无本地接口） | 加购后 17 ms 客显出现商品行，完成销售后清空；渲染器无本地客显接口；客显“已连接 · 0.8 秒同步” |
| R-1′ | 冷启动弹窗选 STAFF 后现金销售（登记用，不断言） | 胶囊显示 STAFF、selection = ACCOUNT，**销售 operator = OWNER** —— R-1′ 在真机复现，按 Founder 决定随 A4 发布并登记为已知限制 |

未出现白屏；除 R-1′ 外无身份错位。驱动器为 12-22 V727 验收脚本的副本加 A4 四步（`version` / `assert239` / `heartbeat` / `display`）与 `r1prime`；完整副本、results.jsonl、12 张截图与日志在 Vault《2026-12-25 ES-A4 云端发布准备包》附件 `v727-device-evidence/`（含本机路径与局域网地址，不进仓库）。

台架方法要点：代理必须在 Windows 交互会话运行（一次性 `schtasks /IT`），单屏需 `ESHOP_DESKTOP_FORCE_CUSTOMER=1` 才有客显窗口，候选服务需配置 Desktop 激活密钥；详见 Vault 记录。


## 2026-12-26 说明：候选重建后证据的适用性

证据采集于候选 R `901aede6170cdbf997320494e024814e39a06973`。Production 推进后重建的候选 R2 `f8002badfb03699a5719b22d9c03a609cf406f18` 中，A4 的 13 个产品文件与 R 逐字节相同，`lib/release/current-release.json` 仅 supersedes 文本不同；两者的差异只是基线本身（Production 已上线的 ES-RECORDS-VOIDED-LINES-01 与 ES-DINE-IN-TABLE-TRANSFER-01 共 11 个文件，与 A4 文件零重叠，且这些内容在台架取证时已在 main 上、同样被 Desktop 所加载的 main 构建覆盖）。本记录因此按“同内容、新基线”登记沿用；是否在 R2 上重跑台架由 Founder 在重签授权时决定。
