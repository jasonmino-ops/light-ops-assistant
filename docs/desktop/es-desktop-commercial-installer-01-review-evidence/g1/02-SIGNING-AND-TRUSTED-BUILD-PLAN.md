# G1 · 合法签名与可信构建最小闭环

状态：PLAN ONLY / 未接入签名 / 未构建安装器。未修改依赖、构建配方、守卫或发布标志。

## 已核验事实

- `e-shop-tray/scripts/build-network-addon.mjs:95–103` 的 `releaseBlockers()` 无条件保留 `LEGITIMATE_SIGNING_ROUTE_NOT_CONFIGURED`、`TRUSTED_EXACT_RELEASE_MANIFEST_NOT_CONFIGURED`。这不是只差环境变量，真实签名集成及可信清单校验尚未实现。上轮从干净提交执行 `--release` 实际失败；本轮读回源码未变。
- Add-on 正式 profile `e-shop-tray/network-addon/electron-builder.cjs` 要求 `forceCodeSigning:true`、`signAndEditExecutable:true`、`verifyUpdateCodeSignature:true`，x64/NSIS/no auto-update/publish:null。保留这些要求。
- 外层 `desktop/scripts/single-installer-contract.mjs:5–29` 只接受 RC10 TEST ONLY、精确旧源码与 `releaseReady:false`，Desktop builder 也显式嵌入 TEST 文件。**签名完成仍不足以生成合规完整包**；需要新商业配方/合同的窄范围后继，保留原 TEST 路径语义，不把 true/false 或文件名改成商业批准。
- 锁定 electron-builder/app-builder-lib 均为 25.1.8，Desktop Electron 实际 lock 为 33.4.11；Add-on 独立配方声明 44.3.0。不得套用新版 v27 配置或升级依赖；本地 25.1.8 类型和实现已确认支持 `win.signtoolOptions` / `win.azureSignOptions`。
- 本轮进程没有 CSC_/WIN_CSC_/SIGNTOOL_/WIN_SIGN_/AZURE_ 变量名；未读取凭据值。组织实际可用签名者、证书、私钥权限仍 UNKNOWN，不能由本机缺少变量推断组织没有证书。
- Provider workflow 固定仓库 `jasonmino-ops/eshop-windows-provider` 的 `7785be145d5259991038d17839d322e2694e338c`。本地独立仓库对象存在、工作区干净，当前 HEAD 为 `c5cc86b35fa185aac795d0e141de549858b81f8b`，不能直接用其 HEAD 代替固定源。固定 package 为 Provider 0.1.0，依赖 vendored Contract tgz。GitHub connector 读固定 Provider commit 返回404：远程可见性/权限 UNKNOWN，不据此断言 commit 不存在。本轮未构建 Provider。
- 主仓 live main 重新读回 `ce7df582dbbd3b8ac9d776b95c06011f8153dcec`。现有 Candidate 尚未 push；历史 CI 成功不能用于该候选。已有工作流生成 unsigned pilot，不等于商业配方。

## 最小方案（待批准后实施；不是当前已完成能力）

1. **责任与来源**：Founder 指定合法发布主体、既有 Windows 签名责任方及可用方式。优先复用现有受控证书/硬件签名端；记录非秘密发布者、证书指纹、Code Signing EKU、有效期、信任链、TSA 与权限负责人。没有既有签名端才另行提出服务/采购，G1 不创建资源或索取私钥。签名工作机与安装测试机可分离。
2. **精确授权清单**：准备独立受治理 Release Manifest，绑定新 Product SHA/tree、治理 SHA、trusted main、全路径内容/完整 diff SHA、唯一候选版本+buildId、Provider 固定 SHA及Contract归档 SHA、root/Desktop/Add-on locks及工具链、Electron/NSIS/7zip/编译器来源和下载校验、生成命令、签名主体、候选有效期和用途。G1 不激活该清单。所选正式路径要求从可信 `origin/main` 读取清单，不能接受工作树自填 JSON、环境 approval 布尔值、历史一次性 RC10 授权或仅包名相符。将来将清单/校验器进入可信来源需要另一次精确远程治理授权；本轮不 push/merge。
3. **最小工程后继**：在 P1–P3 字节不变前提下，仅接入真实 signer、精确清单及失败负例；演进单安装器合同/嵌入资源与必要独立版本字段，使其只接受已签名且来源匹配的新 Add-on。原 TEST route 保持测试用途。涉及冻结配方/NSIS的新字节要重新绑定，不能预签空白后继；本轮仅准备方案，不实施。
4. **干净构建**：经批准的隔离工作机、干净精确 checkout、按原 lock 安装；在受控构建出口校验运行时下载及可执行工具来源，构建 fixed Provider→Add-on→Desktop。每步比较输入前后快照，禁止临时源码/配置覆盖；打包前后验证 app.asar、Provider、完整 Add-on、清单映射与 x64 架构。核验payload内Desktop/Provider运行时与Add-on目标为x64；NSIS外层32位引导PE不能单独当作payload架构失败。不打入测试业务配置或任何商户身份。构建日志留来源，不留凭据。
5. **签名与封存**：按真实发布者签应用可执行文件、Add-on 安装器、外层 Desktop 安装器及实际包内需签的可执行/卸载器；最终包逐项验证 Authenticode、发布者、SHA256时间戳及 NSIS/内嵌卸载器 CRC。`signtool verify /pa /all /v` 与 Windows签名读回只作验证，不把一项工具成功当作完整发布验收。Manifest区分构建前输入授权与签名后最终输出SHA，不能用最终输出自我授权。签名/时间戳改变包字节后才计算交付SHA；不可要求签名构建逐字重现时间戳。
6. **验证唯一产物**：封存一个完整候选 filename/version/buildId/SHA，后续生命周期、回滚及设备 FIELD 针对它进行；包字节改变则重新计算绑定并重验受影响项。`--publish never`/publish:null 全程保留。生成候选不等于允许商业交付，正式 Release 需单独 Founder 决策。

Microsoft 文档支持指定 SHA256签名/时间戳及验证信任链/撤销状态：[SignTool](https://learn.microsoft.com/en-us/windows/win32/seccrypto/signtool)。电子打包签名概念参考 [electron-builder Windows signing](https://www.electron.build/docs/features/code-signing/code-signing-win/)；具体配置以本地锁定25.1.8类型和实现为准，未采用文档新版 API。
