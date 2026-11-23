# RC5 精确冻结后继签认请求

状态：SOURCE/POLICY INDEPENDENT REVIEW PASS；正式批准PENDING、formalApproval=null；**完整Desktop安装包未生成**。本材料不是签认，不继承RC4。

| 精确绑定 | 值 |
|---|---|
| Task | ES-DESKTOP-FNB-HYBRID-PRINT-01 |
| USB Product | b3a9520d31ba761301f45ce743afc320c7c7b666 |
| Packaging Product | acad1e8675864efdd7495ea2a22e5a0691860361 |
| Frozen successor source | 9bd9b4719c16467efd1f458f4291d15b9a49cddc |
| Source Base / actual Add-on implementation | 366d67bd04bcfd71e9914a930d707c212f991915 |
| Payload SHA-256 | 7d510be8791a1b0ac81af583d46cb2ce972c39cd748190a4f8b6afc869ce2a85 |
| Frozen snapshot SHA-256 | 14b434860ab36968ef6935b0d07e48c1dbab897b3cddabf8ab08cd5a1448a462 |
| Trusted main after separate component grant | a425ddff032aeb3c18d4cda4ea6e7d423e16b923 |

仅0.3.0-rc.5 / Windows x64 / current-user / 非提权 / INTERNAL TEST ONLY / publishnever。不得成为商业Release、产品分支合入或Production部署/真实打印许可。

## 需要Founder本人精确签认的最小动作

Workflow V2 §6：“新 L3 冻结后继须取得绑定该候选的本人正式签认，旧签认不可承继。”最新任务批准工程/构建，但尚未对上述新source/payload本人精确签认。请本人签认该精确tuple，并批准按正式流程仅受控登记以下9个规则/记录路径到可信main；formal receipt仅在真实人类确认后填写，产品源码不合入。登记后重新读回并执行原Desktop单安装器构建命令，归档完整新RC5/SHA/BuildManifest；本轮仍不安装/打印/改Owner/厨房/历史任务。

1. desktop/scripts/build-single-installer.mjs
2. desktop/scripts/release-foundation.mjs
3. desktop/scripts/rc5-foundation-policy.mjs
4. desktop/tests/rc3-foundation-policy.test.ts
5. desktop/tests/rc4-foundation-policy.test.ts
6. desktop/tests/rc5-foundation-policy.test.ts
7. docs/desktop/es-desktop-fnb-hybrid-print-01-rc5-foundation.json
8. docs/desktop/es-desktop-fnb-hybrid-print-01-rc5-foundation-approval.json
9. docs/desktop/es-desktop-fnb-hybrid-print-01-rc5-foundation-build-inputs.json

## 精确最小差异及验证

继承b3USB兼容修复，三runtime文件字节不变，Ledger/Outbox/Owner/Lease/Fence/UNKNOWN/P1/P3不改。rc13实际只接受Desktoprc4，所以最小rc14后继精确接受rc5，rc4仅可读已闭合历史，live旧版本仍拒绝，不嵌套0.4.7。NSIS只3个组件版本/文件引用变化，生命周期不变。仅精确RC5dispatch，不开放通用RC；Phase1/stable/pilot/RC1–RC4/writeverify拒绝原语义保留。六源码、51Product、三lock及12冻结组全哈希封存。

Foundation356/356PASS；Add-on753PASS/0FAIL/1真实ElectronSKIP；Desktop针对性309PASS/0FAIL/2WindowsSKIP；typecheck/compilePASS。完整Desktop977PASS/12FAIL/3SKIP，12失败ID与原记录完全一致，未删除/放宽/waiver。CORE只读清单审计仍ADDED_UNASSIGNED_TEST(cashier-large-cart-query)，BLOCKED，未执行数据库测试。原首次Foundation环境失败、组件Scope血统失败及修复结果均保留。所有这些PASS不是Commercial/FIELD批准。

## 实际可信组件

Add-on0.1.0-commercial-rc.14 INTERNAL TEST ONLY，原builder实际构建source366；manifest兼容sourceCommit e456不是实际实现。InstallerSHA b007668e8e9a4b57c9bd64c0e2b83cdfebd96aa0d266e795ecac0843f7940f0f；ManifestSHA80097ca5c2a7254ea2a215dd5e6a49ff91ec12432a53acbf09c384921d515176。归档/Users/jason/E-Shop-Releases/desktop/0.3.0/rc.5/partial-add-on/。Electron runtime version native verification仍false，不冒充实机验证。

新单条44输入grant独立复审后已受控登记main；初始base ancestry错误经原guard拒绝，唯一新grant字段纠正ce7共同祖先后再审查/登记a425，真实44taskScope和原--candidatePASS。旧31条字节保留，无guard变更；不是继承旧grant。

Provider7785be145d5259991038d17839d322e2694e338c/0.1.0；预期目录缺失后以新独立可信克隆恢复，33源码/79产物全匹配原清单，原npmci/typecheck/test/package通过；21PASS5WindowsSKIP，未使用旧c5二进制。

RC4安装器保留原SHA6ecccf96cfceb01d59c7cd8ad6054f0771750f65cd168b87fd2a7cf14e134ee9。原封存builder实际输出名E-Shop-Desktop-Setup-0.3.0-rc.5.exe。通过原守卫后，仅以相同字节副本归档为目标名E-Shop-Desktop-Setup-0.3.0-rc.5-win-x64.exe，并在Manifest同时记录原名、归档名及相同SHA，不修改artifactName或绕过校验。当前无完整包/SHA/BuildCommit；归档已建仅partialAdd-on，不覆盖任何原制品。

## 独立的Owner与现场阻断

七PENDING全FRONT/claims0/attempts0/physicalUNKNOWN，不能推断无出纸；oldOwnerACTIVE/未撤销/凭据未到期/无近期云活动，真实主机隔离UNKNOWN。当前validbatch0不是永久隔离；Ops不按TTL忽略PENDING。当前不能安全交接激活。FRONT实体USB003已证，现两USB001/offline队列仍不能唯一安全绑定，未改；Kitchen.229:9100零字节PASS/MAC009D858E7EE1，未打印。双角色配置已独立审查为准备PASS、未应用。Owner/厨房/历史任务仍单独决策，签认本后继不授权这些变更。
