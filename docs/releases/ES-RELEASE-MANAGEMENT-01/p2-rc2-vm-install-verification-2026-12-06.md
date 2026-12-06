# P2 · 0.4.0-rc.2 安装器纠正后的 VM 验证原始记录（2026-12-06）

环境：Parallels "Windows 11"（ARM64，build 26300），交互用户会话 `jason`，全部静默 `/S`；脚本 `rc2_scenarios.ps1`（安装前后快照：exe/版本、`app.asar`、Provider、HKCU 卸载登记、Add-on 卸载登记、Add-on 标记 `HKCU\Software\E-Shop\Desktop\NetworkPrintAddon`、Add-on exe 时间戳、自启动、`%APPDATA%\E-Shop Desktop\config.json` SHA-256、探针文件）。Add-on 统一包仅在 Founder 机本地暂存构建，未提交仓库。

## 1. 本地构建（分支 `codex/es-release-management-01-p2-rc2-installer-fix`，方案 A）

| 包 | 内容 | SHA-256 | 字节 |
|---|---|---|---|
| Desktop-only | `resources/` = `app.asar`、`eshop-windows-provider` | `8822dacda6e132fb0459973f2c12654dfc08d83046029ebe85adb39c44571803` | 82356191 |
| 统一包（本地暂存 Add-on `0ffe545b…`） | 另含 `resources/network-print-addon/` | `f0ef35c501e143cc63dd7b1b7e56fc209e2624da358a643dc79c901c2cb0144d` | 196696739 |

| # | 场景 | 结果 |
|---|---|---|
| A | 干净机首次安装 Desktop-only | exit 0（9 s）；exe 0.4.0.0、`app.asar`、Provider 落盘；HKCU 登记 `E-Shop Desktop 0.4.0-rc.2`；自启动写入；无 Add-on 标记、无 `resources/network-print-addon` |
| A-启动 | `ESHOP_DESKTOP_BASE_URL` 指向 mock 云端 | 35 s 后 4 进程存活；日志 `app.start`/`app.ready 0.4.0-rc.2`/`config.loaded`（沿用既有 config.json）/`activation-window.created` |
| B | 静默卸载 rc.2 → 安装 0.2.0-pilot.1 → 写探针 → Desktop-only rc.2 覆盖升级 | 升级 exit 0（5 s）；登记 0.4.0-rc.2；`config.json` SHA-256 `1e430d5c…` 前后一致；探针保留；自启动写入；无标记 |
| C1 | 统一包覆盖 rc.2 | 载荷存在路径按原逻辑执行：Add-on 自身 `/S` 安装器运行 227 s 后返回非零 → Desktop 安装器 fail-closed **exit 20**（设计行为）；Add-on 文件与其卸载登记已存在，未写标记。属 TEST ONLY Add-on 在本 VM 的行为，P2 范围外（08 §⑤） |
| C2 | 机器上有独立 Add-on（无标记）时 Desktop-only 覆盖安装 | exit 0；Add-on exe 时间戳、卸载登记不变；标记仍无；自启动写入 |
| C3 | 手工写入 `Managed=true`/`Version=0.1.0-commercial-rc.10` 标记后 Desktop-only 覆盖安装 | exit 0（6 s）；标记、Add-on exe、卸载登记不变；启动 `app.ready 0.4.0-rc.2` |
| D | 静默卸载 Desktop（标记已移除） | exit 0；Desktop exe/登记/自启动移除；独立 Add-on 保留；`config.json` 与探针保留 |

未在 VM 覆盖：标记 `Managed=true` 存在时的非升级卸载（origin/main 既有逻辑会运行受管 Add-on 自身卸载器，本次未改动；见后继审查）。

## 2. 已发布资产（pre-release `desktop-v0.4.0-rc.2`，target `868ccafe3`）

- 本机：`gh release download` 六资产，`shasum -a 256 -c SHA256SUMS.txt` 全 OK；`release-foundation.mjs verify --release-dir` PASS（shaEntries 5）。安装器 `095987e0c686ad47d111a75e13b9dd889347e58aa46732d676f4bc55941d5f19`（82285675 B）。
- VM 安装（机器上有独立 Add-on）：VM 内哈希一致；exit 0（10 s）；登记 0.4.0-rc.2；自启动写入；Add-on 不变；配置与探针保留。
- VM 启动：`app.ready 0.4.0-rc.2`、`activation-window.created`，激活窗口可见（截图保存在 Founder 机 `/Users/jason/E-Shop-Releases/desktop/0.4.0-rc.2/vm-released-rc2-launch-activation-window.png`）。
- 更新发现 + 下载（既有 SYSTEM 会话 harness `run_rc_check.cmd`，mock `/api/version` rc=0.4.0-rc.2）：pilot.1 → `update-available 0.4.0-rc.2` → `DOWNLOADED`，13.8 s，feed `releases/download/desktop-v0.4.0-rc.2/`，下载文件 82285675 B，SHA-256 = 发布资产。
- 说明：安装版 Desktop 的启动更新检查只在已激活运行时的 tray stage 触发（`desktopUpdaterRuntime.ts`），VM 未激活，故与 rc.1 一样用 harness 验证 updater 代码路径。

## 3. CI 冒烟（新增步骤 "Silent install smoke"）

| run | 触发 | 冒烟 |
|---|---|---|
| 47638252976 | PR 分支 dispatch，`windows-provider-build-reviewed`（Founder 批准） | `silent install exit code: 0 (6s)`、`package type: Desktop-only`、`quiet uninstall exit code: 0`、`RESULT=PASS` |
| 47646853931 | main push，`windows-provider-build-main` | 同上（10 s）；Unit tests 52 passed / 6 skipped（rc1–rc6，SKIP ≠ PASS） |
| 47646913153 | `desktop-release-pilot` dispatch（version 0.4.0-rc.2，provider `7785be145`） | build 作业 `RESULT=PASS`；publish-prerelease（`pilot-release`，Founder 批准）success，远端资产回验 success |

## 4. 清理
VM：Desktop 0.4.0-rc.2（已发布版）保持安装、应用已停止；独立 Add-on（TEST ONLY rc.10）保留；手工标记已移除。本机 mock :8787 与 http :8788 已停止。
