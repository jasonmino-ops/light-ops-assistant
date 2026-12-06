# P2 Gate (c) Windows VM 实测原始结果（2026-12-06）

环境：Parallels "Windows 11" VM，Windows 11 ARM64 26H2（build 26300.9974），x64 进程走系统仿真；执行账户 `NT AUTHORITY\SYSTEM`（`prlctl exec`）。
被测模块：origin/main `f5b43037b` 的 `desktop/dist/main/update/desktopUpdater.js`（`npm run compile` 产物）+ `electron-updater@6.8.12` + Electron 33.4.x win32-x64 官方 zip；harness 每进程调用一次 `DesktopUpdater.check('manual')`，`NsisUpdater.forceDevUpdateConfig = true`，`dev-app-update.yml` 仅提供 `updaterCacheDirName: eshop-desktop-updater`。
已安装旧版本：公开 `desktop-v0.2.0-pilot.1` NSIS 静默安装（sha256 `e6906b894d56821b12a40cabcd9a40128348b19680b366ef21796e4a9012b498`），安装器自拷贝到 `%LOCALAPPDATA%\eshop-desktop-updater\installer.exe`（SYSTEM 账户下为 `C:\Windows\SysWOW64\config\systemprofile\AppData\Local`，harness 以同一 LOCALAPPDATA 运行）。
发现层：本机 mock `GET http://10.211.55.2:8787/api/version`（形状同 `lib/release/version.ts`）。下载层：**真实 GitHub Releases** `https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/`。未触碰 Production，未激活设备，未安装更新。
公开 `desktop-v0.2.0-pilot.2` 安装包 sha256（SHA256SUMS.txt）：`84219b0da0b80f925878c5b9b9542e8e07db0c55f790f616e653c1395938be19`。

| 场景 | 状态 | 耗时 | 落盘文件 sha256 | 引擎日志行 |
|---|---|---|---|---|
| A | DOWNLOADED | 14.5 s | 84219b0da0b80f925878c5b9b9542e8e07db0c55f790f616e653c1395938be19 | 0 |
| A2 | DOWNLOADED | 8.5 s | 84219b0da0b80f925878c5b9b9542e8e07db0c55f790f616e653c1395938be19 | 20 |
| B | DOWNLOADED | 22.0 s | 84219b0da0b80f925878c5b9b9542e8e07db0c55f790f616e653c1395938be19 | 10 |
| C | DOWNLOADED | 8.2 s | 84219b0da0b80f925878c5b9b9542e8e07db0c55f790f616e653c1395938be19 | 21 |
| D | PAUSED | 0.1 s | — | 0 |
| E | UP_TO_DATE | 0.1 s | — | 0 |
| F | PAUSED | 0.1 s | — | 0 |

## 场景 A — 首次运行（harness 尚未挂接引擎日志）：pilot.1 已安装，发现 pilot.2，差量路径

```json
{
  "elapsedMs": 14531,
  "appVersion": "0.2.0-pilot.1",
  "snapshot": {
    "state": "DOWNLOADED",
    "currentVersion": "0.2.0-pilot.1",
    "channel": "pilot",
    "targetVersion": "0.2.0-pilot.2",
    "targetSource": "rc",
    "feedUrl": "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/",
    "downloadedFile": "C:\\Windows\\SysWOW64\\config\\systemprofile\\AppData\\Local\\eshop-desktop-updater\\pending\\E-Shop-Desktop-Setup-0.2.0-pilot.2.exe",
    "belowMinimum": false,
    "lastError": null
  },
  "downloaded": {
    "size": 81808981,
    "sha256": "84219b0da0b80f925878c5b9b9542e8e07db0c55f790f616e653c1395938be19"
  }
}
```

## 场景 A2 — 差量下载：installer.exe 在更新器缓存，pending 清空，状态文件删除

```json
{
  "elapsedMs": 8458,
  "appVersion": "0.2.0-pilot.1",
  "snapshot": {
    "state": "DOWNLOADED",
    "currentVersion": "0.2.0-pilot.1",
    "channel": "pilot",
    "targetVersion": "0.2.0-pilot.2",
    "targetSource": "rc",
    "feedUrl": "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/",
    "downloadedFile": "C:\\Windows\\SysWOW64\\config\\systemprofile\\AppData\\Local\\eshop-desktop-updater\\pending\\E-Shop-Desktop-Setup-0.2.0-pilot.2.exe",
    "belowMinimum": false,
    "lastError": null
  },
  "downloaded": {
    "size": 81808981,
    "sha256": "84219b0da0b80f925878c5b9b9542e8e07db0c55f790f616e653c1395938be19"
  }
}
```

electron-updater 引擎日志（debug 级的 blockmap 操作数组已截断）：

```text
[info] Checking for update
[info] Found version 0.2.0-pilot.2 (url: E-Shop-Desktop-Setup-0.2.0-pilot.2.exe)
[info] Downloading update from E-Shop-Desktop-Setup-0.2.0-pilot.2.exe
[debug] updater cache dir: C:\Windows\SysWOW64\config\systemprofile\AppData\Local\eshop-desktop-updater
[warn] disableWebInstaller is set to false, you should set it to true if you do not plan on using a web installer. This will default to true in a future version.
[info] Download block maps (old: "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.1/E-Shop-Desktop-Setup-0.2.0-pilot.1.exe.blockmap", new: https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/E-Shop-Desktop-Setup-0.2.0-pilot.2.exe.blockmap)
[info] Cached blockmap does not describe the cached "installer.exe" (malformed, or its blocks do not end at the file size): ignoring it
[info] No cached blockmap for the old installer, downloading it from "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.1/E-Shop-Desktop-Setup-0.2.0-pilot.1.exe.blockmap"
[info] File has 30 changed blocks
[debug] [ …blockmap operations array omitted… ]
[info] Full: 79,891.58 KB, To download: 525.65 KB (1%)
[info] Differential download: https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/E-Shop-Desktop-Setup-0.2.0-pilot.2.exe
[debug] download range: bytes=44218-113022
[info] Redirect to https://release-assets.githubusercontent.com/github-production-release-asset/1197578750/1bd90a69-28f7-49f0-bb47-061cfdb0c42b
[debug] download range: bytes=167531-190485
[debug] download range: bytes=11796655-11912892
[debug] download range: bytes=71668297-71792053
[debug] download range: bytes=81388318-81445918
[debug] download range: bytes=81660069-81808980
[info] New version 0.2.0-pilot.2 has been downloaded to C:\Windows\SysWOW64\config\systemprofile\AppData\Local\eshop-desktop-updater\pending\E-Shop-Desktop-Setup-0.2.0-pilot.2.exe
```

## 场景 B — 完整包回退：installer.exe 改名移走，pending 清空

```json
{
  "elapsedMs": 21998,
  "appVersion": "0.2.0-pilot.1",
  "snapshot": {
    "state": "DOWNLOADED",
    "currentVersion": "0.2.0-pilot.1",
    "channel": "pilot",
    "targetVersion": "0.2.0-pilot.2",
    "targetSource": "rc",
    "feedUrl": "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/",
    "downloadedFile": "C:\\Windows\\SysWOW64\\config\\systemprofile\\AppData\\Local\\eshop-desktop-updater\\pending\\E-Shop-Desktop-Setup-0.2.0-pilot.2.exe",
    "belowMinimum": false,
    "lastError": null
  },
  "downloaded": {
    "size": 81808981,
    "sha256": "84219b0da0b80f925878c5b9b9542e8e07db0c55f790f616e653c1395938be19"
  }
}
```

electron-updater 引擎日志（debug 级的 blockmap 操作数组已截断）：

```text
[info] Checking for update
[info] Found version 0.2.0-pilot.2 (url: E-Shop-Desktop-Setup-0.2.0-pilot.2.exe)
[info] Downloading update from E-Shop-Desktop-Setup-0.2.0-pilot.2.exe
[debug] updater cache dir: C:\Windows\SysWOW64\config\systemprofile\AppData\Local\eshop-desktop-updater
[warn] disableWebInstaller is set to false, you should set it to true if you do not plan on using a web installer. This will default to true in a future version.
[info] Download block maps (old: "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.1/E-Shop-Desktop-Setup-0.2.0-pilot.1.exe.blockmap", new: https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/E-Shop-Desktop-Setup-0.2.0-pilot.2.exe.blockmap)
[debug] [ …blockmap operations array omitted… ]
[info] Full: 79,891.58 KB, To download: 0 KB (0%)
[error] Cannot download differentially, fallback to full download: Error: ENOENT: no such file or directory, open 'C:\Windows\SysWOW64\config\systemprofile\AppData\Local\eshop-desktop-updater\installer.exe'
[info] New version 0.2.0-pilot.2 has been downloaded to C:\Windows\SysWOW64\config\systemprofile\AppData\Local\eshop-desktop-updater\pending\E-Shop-Desktop-Setup-0.2.0-pilot.2.exe
```

## 场景 C — sha512 强制：缓存中已下载的安装包被追加字节篡改，状态文件删除

```json
{
  "elapsedMs": 8167,
  "appVersion": "0.2.0-pilot.1",
  "snapshot": {
    "state": "DOWNLOADED",
    "currentVersion": "0.2.0-pilot.1",
    "channel": "pilot",
    "targetVersion": "0.2.0-pilot.2",
    "targetSource": "rc",
    "feedUrl": "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/",
    "downloadedFile": "C:\\Windows\\SysWOW64\\config\\systemprofile\\AppData\\Local\\eshop-desktop-updater\\pending\\E-Shop-Desktop-Setup-0.2.0-pilot.2.exe",
    "belowMinimum": false,
    "lastError": null
  },
  "downloaded": {
    "size": 81808981,
    "sha256": "84219b0da0b80f925878c5b9b9542e8e07db0c55f790f616e653c1395938be19"
  }
}
```

electron-updater 引擎日志（debug 级的 blockmap 操作数组已截断）：

```text
[info] Checking for update
[info] Found version 0.2.0-pilot.2 (url: E-Shop-Desktop-Setup-0.2.0-pilot.2.exe)
[info] Downloading update from E-Shop-Desktop-Setup-0.2.0-pilot.2.exe
[debug] updater cache dir: C:\Windows\SysWOW64\config\systemprofile\AppData\Local\eshop-desktop-updater
[warn] Sha512 checksum doesn't match the latest available update. New update must be downloaded. Cached: u6/Ct+A8k01aIUhzLf0XxUyApigcZ6zLnmfVLRuTXB5YNBAJgNLIRwxEG2C4D9IFPb9eUgCm82pWJ9PMx/HwQQ==, expected: ZS5FQ530yL/xeUHiN0w8nxV2UY1OFy2CL7Imt58Z6OHc8SLV51TGPFhmpKzHuNNOQI8vum7ogsijhiN+tS3nxw==
[warn] disableWebInstaller is set to false, you should set it to true if you do not plan on using a web installer. This will default to true in a future version.
[info] Download block maps (old: "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.1/E-Shop-Desktop-Setup-0.2.0-pilot.1.exe.blockmap", new: https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/E-Shop-Desktop-Setup-0.2.0-pilot.2.exe.blockmap)
[info] Cached blockmap does not describe the cached "installer.exe" (malformed, or its blocks do not end at the file size): ignoring it
[info] No cached blockmap for the old installer, downloading it from "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.1/E-Shop-Desktop-Setup-0.2.0-pilot.1.exe.blockmap"
[info] File has 30 changed blocks
[debug] [ …blockmap operations array omitted… ]
[info] Full: 79,891.58 KB, To download: 525.65 KB (1%)
[info] Differential download: https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/E-Shop-Desktop-Setup-0.2.0-pilot.2.exe
[debug] download range: bytes=44218-113022
[info] Redirect to https://release-assets.githubusercontent.com/github-production-release-asset/1197578750/1bd90a69-28f7-49f0-bb47-061cfdb0c42b
[debug] download range: bytes=167531-190485
[debug] download range: bytes=11796655-11912892
[debug] download range: bytes=71668297-71792053
[debug] download range: bytes=81388318-81445918
[debug] download range: bytes=81660069-81808980
[info] New version 0.2.0-pilot.2 has been downloaded to C:\Windows\SysWOW64\config\systemprofile\AppData\Local\eshop-desktop-updater\pending\E-Shop-Desktop-Setup-0.2.0-pilot.2.exe
```

## 场景 D — paused 渠道：mock paused = ["desktop:rc"]

```json
{
  "elapsedMs": 97,
  "appVersion": "0.2.0-pilot.1",
  "snapshot": {
    "state": "PAUSED",
    "currentVersion": "0.2.0-pilot.1",
    "channel": "pilot",
    "targetVersion": "0.2.0-pilot.2",
    "targetSource": "rc",
    "feedUrl": "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/",
    "downloadedFile": null,
    "belowMinimum": false,
    "lastError": null
  },
  "downloaded": null
}
```

## 场景 E — 无更新：mock components.desktop.rc = null

```json
{
  "elapsedMs": 81,
  "appVersion": "0.2.0-pilot.1",
  "snapshot": {
    "state": "UP_TO_DATE",
    "currentVersion": "0.2.0-pilot.1",
    "channel": "pilot",
    "targetVersion": null,
    "targetSource": null,
    "feedUrl": null,
    "downloadedFile": null,
    "belowMinimum": false,
    "lastError": null
  },
  "downloaded": null
}
```

## 场景 F — paused 精确版本：mock paused = ["desktop@0.2.0-pilot.2"]

```json
{
  "elapsedMs": 78,
  "appVersion": "0.2.0-pilot.1",
  "snapshot": {
    "state": "PAUSED",
    "currentVersion": "0.2.0-pilot.1",
    "channel": "pilot",
    "targetVersion": "0.2.0-pilot.2",
    "targetSource": "rc",
    "feedUrl": "https://github.com/jasonmino-ops/light-ops-assistant/releases/download/desktop-v0.2.0-pilot.2/",
    "downloadedFile": null,
    "belowMinimum": false,
    "lastError": null
  },
  "downloaded": null
}
```

## 读法

- A2/C 的 "Full: 79,891.58 KB, To download: 525.65 KB (1%)" 与六条 `download range: bytes=…` 即差量下载实际体积与分段请求；302 跳转到 `release-assets.githubusercontent.com` 由 electron-updater 处理。
- B 的 `Cannot download differentially, fallback to full download` 为旧安装包缺失时的回退路径，仍完成 81,808,981 字节完整下载且 sha256 一致。
- C 的 `Sha512 checksum doesn't match … New update must be downloaded` 证明缓存复用前强制校验 sha512。
- D/E/F 均未创建下载引擎（0 行引擎日志），对应 paused / 无更新语义在真实运行时成立。
- 这是开发 VM 上的 spike 证据，用于 RELEASE Readiness；不是门店 FIELD VERIFIED，不是 rc 安装包本身的验证。
