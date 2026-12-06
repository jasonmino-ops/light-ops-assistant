# P2 · 0.4.0-rc.1 真实 RC 资产在开发 Windows VM 上的安装与更新发现/下载验证（2026-12-06）

状态：**更新发现 + 下载 PASS；安装 FAIL（安装器不落任何文件即以 0 退出）→ G2 在"安装验证"处 BLOCKED**。本文件只记录事实；准入结论见 09 §6.9。本会话不是验收人，不产生 `FIELD VERIFIED`。

## 1. 验证环境

| 项 | 值 |
|---|---|
| 宿主 | macOS（Founder 机），Parallels VM "Windows 11" |
| VM | Windows 11 专业版 10.0.26300（`PROCESSOR_ARCHITECTURE=ARM64`，x64 安装器经 WOW 运行） |
| 驱动方式 | `prlctl exec`：默认 SYSTEM / session 0；`--current-user` = 交互用户 `jason` / session 1（`quser` 可见 console 登录） |
| 被测资产 | GitHub pre-release `desktop-v0.4.0-rc.1`（target `7600d627c`，run 47621476789）六个资产，在 VM 内直接从 GitHub 下载并与 `SHA256SUMS.txt` / provenance 逐一比对一致 |
| 对照资产 | `desktop-v0.2.0-pilot.1` 安装器 `E-Shop-Desktop-Setup-0.2.0-pilot.1.exe`（SHA-256 `e6906b894d56821b12a40cabcd9a40128348b19680b366ef21796e4a9012b498`，与其 provenance 一致；同为 electron-builder 25.1.8 / electron 33.4.11；其源码 `ba3160b72` 尚无 `desktop/build/installer.nsh`） |
| 云端 | 本机 mock `/api/version`（:8787）仅用于更新发现，不接触 Production |

## 2. 更新发现与下载（PASS）

harness：Electron 33.4.11 + 合入内容编译出的 `dist/main/update/desktopUpdater.js`（即 RC 自身的 updater 代码），`NsisUpdater.forceDevUpdateConfig=true`，feed 指向 GitHub release `desktop-v0.4.0-rc.1`。

| 场景 | 结果 |
|---|---|
| `rc1_download_from_pilot1`：appVersion `0.2.0-pilot.1` → 发现 `0.4.0-rc.1` → 下载 | 状态 `DOWNLOADED`，target `0.4.0-rc.1`，15.6 s；下载文件 SHA-256 = `2797264d6dbead25184b08a26ac430f6c3a2ef681583f81e31f0104ba1c6ac3d`（= 发布资产 / provenance / `latest.yml` sha512 对应文件） |

发布前的 harness 冒烟（发布前 feed 404 于 `latest.yml`）与本结果一致，说明发现/下载链路使用的是真实 RC 资产而非 pilot 资产。

## 3. 安装（FAIL）

### 3.1 现象（三种启动方式、两种会话、有/无前任，全部相同）

| # | 会话 | 前任状态 | 启动方式 | 退出码 | 耗时 | 结果 |
|---|---|---|---|---|---|---|
| 1 | SYSTEM（session 0） | 已有 `0.2.0-pilot.1`（harness 早先安装于 SYSTEM profile） | `Start-Process … /S`，以及 `/S /D=C:\rc\installed` | 0 | 1–4 s | 无任何文件写入；HKU\S-1-5-18 Uninstall 仍为 pilot.1；`C:\rc\installed` 空 |
| 2 | 用户 `jason`（session 1） | **无任何 E-Shop 安装**（`%LOCALAPPDATA%\Programs` 无目录、HKCU 无 Uninstall 项、无进程） | `Start-Process -Wait … /S` | 0 | 1 s | before/after 快照完全相同（`C:\rc\install_user_report.json`） |
| 3 | 用户 `jason` | 同上 | PowerShell 调用运算符 `& installer /S`（CreateProcess，非 ShellExecute） | 0 | 0 s | 同上；`%TEMP%` 出现 `ns*.tmp` 目录 → NSIS 确已启动并运行后退出 |
| 4 | 用户 `jason` | 先以对照安装器装好 pilot.1（见 3.2） | **UI 模式**（无 `/S`，SendKeys 逐页 Enter） | 进程在"安装"页后数秒内退出 | — | 页面顺序：欢迎 → 安装选项（默认"仅为我安装"，并显示"已经存在一个安装到当前用户的安装…即将重新安装/升级"，版本行 `E-Shop Desktop 0.4.0-rc.1`）→ 安装 → 进程退出；`E-Shop Desktop.exe` 仍为 0.2.0.0（2026-07-18），HKCU 仍为 pilot.1 |

排除项：安装器无 Mark-of-the-Web（无 `Zone.Identifier` 流）；SmartScreen / CodeIntegrity / AppLocker 事件日志近 60 分钟为空；Defender 实时保护开启但无检出；HKLM / `Program Files` 无 E-Shop 条目（未发生 per-machine 安装）；VM 内无残留安装器进程；UI 能正常显示（同路径启动的 Notepad 可见）。

### 3.2 对照（环境无问题）

同一用户会话、同一方式（`Start-Process -Wait … /S`）运行 pilot.1 安装器：退出码 0，8 s，`%LOCALAPPDATA%\Programs\E-Shop Desktop\E-Shop Desktop.exe` 产品版本 0.2.0.0，HKCU Uninstall 登记 `E-Shop Desktop 0.2.0-pilot.1`。随后用其 `QuietUninstallString`（`/currentuser /S`）卸载，退出码 0，目录与登记均清除，VM 用户 profile 恢复到测试前状态。

### 3.3 根因（静态分析，高度可信；未经修复构建验证）

`desktop/build/installer.nsh` 的 `eshopRequestManagedAddonExit` 宏在 `nsProcess::_FindProcess "E-Shop-Network-Print-Addon.exe"` 返回 603（Add-on 未运行，即任何新机器 / 普通升级的常态）时执行 **`Return`**（当前 main 第 129 行；等待循环内第 157 行同样）。该宏经 `eshopCheckNetworkAddonProcess` → `eshopCheckNetworkAddonInstallState` → `customCheckAppRunning`（`$eshopDesktopInstallerPhase == "install"`）展开到 electron-builder 的 **`Section "install"`** 内（`installSection.nsh` 第 33/36 行 `!insertmacro CHECK_APP_RUNNING`，位于文件释放与 `uninstallOldVersion` 之前）。NSIS 的 `Return` 在 Section 内的语义是**结束整个 Section**，于是安装 Section 在释放任何文件、执行任何前任 handoff 之前"正常"结束，安装器以 0 退出——与 3.1 的四种现象（含 UI 模式"安装"页瞬间完成、前任不被卸载）逐一吻合。

同一 `Return` 也出现在 `customInstall` 内（Add-on 安装后的 `eshopCheckNetworkAddonProcess`）：即使第一处修复，这里仍会跳过 `eshopVerifyManagedAddonLifecycle` 与 `Managed` 标记 / HKCU 自启动写入。

引入路径：`0739165ab`（2026-10-15，"fix: safely replace resident network add-on during upgrade"）把该逻辑写成 `Function eshopRequestManagedAddonExit`（`Return` 合法）并 `Call`；同日 `1a6fe160a`（"fix(m4): namespace NSIS addon exit labels"）改为 `!macro eshopRequestManagedAddonExit id` + `!insertmacro … ${__LINE__}`，`Return` 随之变成 Section 级。pilot.1（`ba3160b72`）没有 `installer.nsh`，不受影响。

为何既有门禁没有拦住：`desktop/tests/windows-installer-upgrade-lifecycle.test.ts` 的 `expect(body).not.toMatch(/\bReturn\b/)` 只覆盖 `eshopUninstallPriorVersion` 宏体；其余断言均为文本结构断言；两条 workflow 都不对构建出的安装器做静默安装冒烟；`docs/desktop/es-desktop-installer-upgrade-lifecycle-fix-01-candidate-evidence.md` 记录 "V727 installation / FIELD = NOT PERFORMED"。仓库内未找到 `0739165ab` 之后构建的任何安装器在真实 Windows 机上成功安装的记录（RC7 installer.1 是否曾实机安装：`UNKNOWN`）。

### 3.4 影响

- `0.4.0-rc.1` **既不能全新安装也不能升级**；已发布的 pre-release 资产本身完整、哈希与来源一致，但不可用于任何门店或试点机。
- 云端 `lib/release/current-release.json` 的 `components.desktop.rc` **不得**指向 `0.4.0-rc.1`；本会话未改该文件。
- P3 的"更新 → 安装 → 验证"闭环在修复前无法开始。

## 4. 原始产物位置（Founder 机，仓库外）

`/Users/jason/E-Shop-Releases/desktop/0.4.0-rc.1/github-release/`（六个资产 + 本地 `shasum -c`）；`/Users/jason/E-Shop-Releases/desktop/0.4.0-rc.1/vm-harness/`（harness、`install_rc_user.ps1`、`drive_ui_install.ps1`、`verify_rc_install.ps1`、`run_rc_app.ps1`）；VM `C:\rc\`（`install_report.json`、`install_user_report.json`、harness 输出）。`run_rc_app.ps1`（已安装 RC 的真实启动 + 更新检查）因安装失败**未执行**。
