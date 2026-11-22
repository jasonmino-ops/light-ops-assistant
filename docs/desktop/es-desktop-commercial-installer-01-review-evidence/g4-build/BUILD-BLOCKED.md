# G4-BUILD RC1 — canonical TEST ONLY build refused

**未生成安装包。当前实际阻断：`ADDON_CANDIDATE_EXACT_AUTHORIZATION_REQUIRED`。**

从干净工作区、Product9895dc64c7c2db2ef837bc35b7cbe7777c68e20f / Build尝试源码HEADf13d1012b46b953880f5d20999270806e6ccdcb7，在原分支codex/es-desktop-commercial-installer-01执行现有合法TEST ONLY入口：

```sh
node e-shop-tray/scripts/build-network-addon.mjs --candidate
```

实际exit1，在打包和产物输出前终止。受信origin/main ce7df582dbbd3b8ac9d776b95c06011f8153dcec 的精确授权记录中，没有匹配本分支的授权项。构建器要求匹配分支、ACTIVE状态、固定candidateBuild规则和精确内容/可信来源。Founder本轮明确允许内部构建，但同时禁止绕过此守卫；对话授权不会自动成为构建器要求的受信机器记录。

首次尝试由执行器GIT_PAGER触发ADDON_UNSAFE_BUILD_ENVIRONMENT；仅移除该分页变量后，Git根目录/HEAD核验前后完全相同，工作区仍干净，原入口返回上述精确授权拒绝。未设置任何编译器/签名/源码重定向，没有改守卫或构造环境批准。两次原始结果全部保留，分页变量问题已经解决，不列作当前阻断。

**最小解决方式**：按现有精确授权流程，将本分支及实际Add-on源码哈希对应的ACTIVE TEST ONLY candidate授权登记到受信origin/main，然后重跑原命令。不要放宽守卫、改分支名冒用旧授权、套用旧签认或绕过入口。本轮禁止Push/Merge，因此没有自行登记该可信main变更。这里需要的是受信授权记录的正规登记，不是重复申请普通构建许可，也不是要求本内部包先获得商业签名。登记后仍以重跑流程的实际结果为准，不预先承诺后续检查PASS。

当前Add-on的managedPrintChildIdentity.ts与合同钉住的历史e4563bbf源码不同；不能靠旧Add-on/旧Desktop安装包改名为RC1来保留P3成果。没有从草稿JS-only输出私自封装来避开candidate Gate，没有使用仅含Desktop或缺组件的包冒充完整包。

已同步origin tags，未发现0.3.0-rc.1匹配Tag；建议归档目录尚不存在。未改写/占用版本，源码版本仍0.2.0-pilot.2。当前G4 source/source-config保持；不做无产物对应的版本提交，不创建空的成功版本目录。

本轮没有安装包路径/文件SHA、成功Build Commit或组件完整性PASS。未到后续编译、安装器完整性和SHA检查阶段；没有把既有G4测试或新签名状态当作本轮成功构建。既有P1–P3/V3源码和全部守卫不变，未新增测试或重复V727调查/清理。

当前Production/main元数据只读复核、fetch和实际clean Lineage PASS CONTENT_SUBSET完成；STRICT ancestry NO，不推导发布许可。Diamond/Production未改；未访问/安装V727，未打印；无Push/Merge/Deploy/Migration/GitHub Release/CommercialREADY/FIELD/CLOSED。仅归档此次构建拒绝证据。停止，等待Founder对正规授权登记的后续决定。
