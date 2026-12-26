# 发布前真机取证方案（ES-A4-CLOUD-RELEASE-01）

## 为什么不能用 Vercel Preview
`vercel.json` 的 `git.deploymentEnabled` 为 `**: false / main: false / release: true`，所有 PR 分支都没有 Preview（`tests/network-release-deployment-policy.test.cjs` 钉死该策略，控制器也校验）。开启 Preview 属 Founder 授权动作且要改产品路径，不建议为取证改动。

## 替代：本地候选服务 + 台架 Desktop（与 #238 真机验收先例一致）
1. Mac 上检出候选树（SELECTIVE 为来源提交树，NORMAL 为 main 树），`npm ci`、`npm run build`，以构建产物启动：
   `VERCEL_GIT_COMMIT_SHA=<候选 SHA> VERCEL_ENV=preview VERCEL_GIT_COMMIT_REF=release npx next start -p 55480`
   数据库指向**隔离测试库**（种子数据或测试租户），严禁指向生产库；不加载仓库 `.env`。
2. Windows 台架（V727）：`netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=55480 connectaddress=<Mac 局域网地址> connectport=55480`，必须经 `127.0.0.1` 访问（Secure Cookie）。
3. 启动已安装 Desktop，独立数据目录，禁用更新器：
   `$env:ESHOP_DESKTOP_BASE_URL='http://127.0.0.1:55480'; $env:ESHOP_DESKTOP_DISABLE_UPDATER='1'; & "<安装目录>\E-Shop Desktop.exe" "--user-data-dir=$env:TEMP\eshop-qa-a4"`
   首次启动应出现激活窗口；若直接进入收银台说明用了正式数据目录，立即退出。
4. 取证时 `GET http://127.0.0.1:55480/api/version` 的 webSha 必须等于候选 SHA。

## 场景清单（对应四个 PR）
| PR | 场景 | 通过判据 |
|---|---|---|
| #238 | 单操作员门店启动 | 不再弹操作员选择，直接进入收银台，身份为该操作员 |
| #238 | 多操作员门店启动 | 仍弹选择；**已知缺口 R-1′**：选 STAFF 后交易仍记在老板名下（未修，Founder 决定是否接受） |
| #239 | 两个收银页 / 刷新 | 较新的 POS 会话不被旧会话覆盖，挂单与购物车状态正确 |
| #242 | 心跳节流 | 服务端 `DesktopDevice` 心跳写入频率下降；激活、续期、`/api/version` 不受影响 |
| #245 | 同机客显休眠 / 唤醒 | 客显窗口唤醒后仍同步购物车与 KHQR；`display-config` 返回门店配置；无重复实时通道 |
| 全部 | 退出 / 重进 / 断网重连 | 不出现白屏、无身份错位、离线账本不受影响 |

## 证据要求
- 截图 / 录屏、`/api/version` 输出、服务端日志摘录，存入 Vault 附件目录；不含 PIN、令牌、密码、内网地址。
- 结论只写“台架复验通过 / 失败”，不写 FIELD VERIFIED（FIELD 只能由 Founder 现场判定）。

## 已知缺口（需 Founder 裁决）
1. 合并后 #238 + #239 组合在 Windows 真机上没有证据，只有 macOS Electron 运行记录。
2. R-1′ 未修：启动时选 STAFF 仍以老板身份记账。
