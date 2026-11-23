# RC3 精确冻结后继签认请求

状态：独立技术/治理审查 PASS；真实 receipt PENDING_FOUNDER_SIGNATURE / formalApproval null。未生成完整 Desktop RC3 安装包，未执行 V727 更新。既有 RC2 文件与证据保留。

- Task: ES-DESKTOP-COMMERCIAL-INSTALLER-01
- Product: 11b268d436da12015c97390dc38ab97230db3607
- Exact frozen successor source: dbe1eef7ead383607c3415d678ac00880a984e1a
- Source tree: 361b4f7e848977ac91c643833afa0d3c320f4dec
- Payload SHA-256: 54d69f43f026365dc269e36686e4a70a45b8316a401fb6e4bf4e225679fe476d
- Frozen snapshot SHA-256: 14b434860ab36968ef6935b0d07e48c1dbab897b3cddabf8ab08cd5a1448a462
- Input manifest SHA-256: d8b8816bba3b2b76a8c34a96c7d9befd765dc6ecac7a7641411eb1faee8bb87d
- Scope: exact 0.3.0-rc.3 / Windows x64 / current-user / unelevated / INTERNAL TEST ONLY. Not commercial release, not generic RC channel.

## 请求的最小动作

请 Founder 本人正式签认上述精确新 L3 冻结后继，并批准按既有流程受控登记下列8路径到可信 main。Codex 随后仅补记真实签认 receipt、复审 receipt、重验干净 main/lineage/platform/部署触发、登记这些精确规则并读回；再运行原 Desktop 构建命令，校验及归档唯一 RC3 TEST ONLY 安装包。不得合入 Product 分支或扩大规则范围。

1. desktop/scripts/build-single-installer.mjs
2. desktop/scripts/release-foundation.mjs
3. desktop/scripts/rc3-foundation-policy.mjs
4. desktop/tests/rc2-foundation-policy.test.ts
5. desktop/tests/rc3-foundation-policy.test.ts
6. docs/desktop/es-desktop-commercial-installer-01-rc3-foundation.json
7. docs/desktop/es-desktop-commercial-installer-01-rc3-foundation-approval.json
8. docs/desktop/es-desktop-commercial-installer-01-rc3-foundation-build-inputs.json

## 证据与适用边界

独立 Codex 治理/源码审查 PASS，执行者原始回归204/204PASS（RC3 73、RC2 72、RC1 59，零SKIP），结果SHA bfcdefcab1c4019ad328bc4215e5f2721d63170a0afb222cd084ab4c48e190af。初始新测试夹具旧目录导致199PASS/4FAIL，原始失败保留，仅修正夹具目录并增加旧RC2receipt拒绝覆盖；未删除测试或放宽断言。5项规则源码、33项 Product/封装文件、12个冻结组、3个锁文件均精确封印。原 Phase1/write/verify/signature/Release Manifest/Scope Guard 保留。原生 DPAPI 仅合成身份源码验证，不是商户恢复或 FIELD。

正式签名及商业 Release 仍未配置/未获批准。授权记录仅使原 unsigned TEST ONLY 路径可执行；无正式商业资格。

## 组件绑定

- Provider source7785be145d5259991038d17839d322e2694e338c，源码33项及产物79项完整 SHA 映射在输入清单中，未修改。
- Add-on rc12 buildb692180349b60bf595aeaa6fd6e2fd757762690e；installerSHA bf8f36baac4290a75045fdd91136cf74b5566af8f1b650107d79a48fab9f365f；manifestSHA b0616410b2f91ecf8ebb2fee883da8000defd02ce546fed0dade87be9f408504。
- Add-on exact44项 mapping83e8bd9b7027269231f38e9fd4a9e1234974176c93aa52e311dfb04b0eb358cc，已依法登记到可信main3a0d97ad；仅该授权记录入main，产品源码未合入。

## 实际门店验证的另一个边界

最新用户指令禁止 Production 数据库写入。当前 V727 的正常认证、POS Session 及 Print Child 准备会写设备运行状态/会话/审计；现有会话还曾被旧设置入口替换。因此本签认只解决构建准入，不授权真实身份刷新或商户数据操作。构建后先制定只覆盖 V727 当前设备、无订单/打印/商户配置写入的正常认证验证方案，经适用授权后才执行；不得制造 handoff、重绑定或绕过服务器授权。Diamond、其他营业设备与 Production 部署不变。

依据：E_SHOP_FOUNDER_GATED_AGENT_DEVELOPMENT_WORKFLOW_V2.md §6 要求“新 L3 冻结后继须取得绑定该候选的本人正式签认，旧签认不可承继”。本材料不能代替本人签认。
