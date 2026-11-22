# G2-R · Claude Desktop / Claude Code 直接审查入口

审查目标固定为 Product `03491093338d69d13dec694f51f9839e7f60ac30`，不是工作区证据HEAD，也不是最新远程main。

在**全新 Claude 会话**中，只读附加/打开这一份独立 Markdown：

`/Users/jason/.codex/worktrees/99a3/light-ops-assistant/docs/desktop/es-desktop-commercial-installer-01-review-evidence/g2-r/P2-SOURCE-REVIEW-PACK.md`

无需原聊天记录。包内包含完整P2 NSIS、精确差异、必要builder/子安装器上下文、全部64项测试源与原始结果清单、真实编译夹具证据及其限制。BINDING.json提供Product、文件与包SHA校验。新测试文件的完整新增内容只展示一次，避免与diff重复。

可直接使用的提示词：

> 请以全新上下文独立审查上述Markdown中绑定的P2源码。仅只读，不运行任何程序、不修改文件、不调用Windows、不构建或部署。给出唯一最终源码结论 PASS / FAIL / UNKNOWN、Reviewer Declaration、阻断/非阻断风险的文件与行号和代码证据、最小纠正范围、冻结边界、缺失证据及建议。不要把测试质量PASS或编译成功当作源码PASS，更不能当作FIELD或商业批准。FAIL时仅报告，不实施修复；缺关键事实则明确UNKNOWN及精确缺项。

自动审查及人工渠道复审是不同证据。自动超时保留UNKNOWN，不得覆盖成手工PASS。任何复审结论必须继续绑定此Product和包SHA。最终实况见本目录REVIEW-RESULT.md（完成后生成）。
