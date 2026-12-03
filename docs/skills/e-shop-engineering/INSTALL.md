# 安装与版本核对

`docs/skills/e-shop-engineering/` 是唯一 Git 规范来源。正式启用人员从获批、已进入可信 main 的完整 commit 导出，不从 Downloads、已安装目录或旧插件反向同步。先核对精确提交、独审、Founder 登记与 Git tree，再用 `manifest.sha256` 检查全部列名文件和完整文件集合。暂存目录须为空。保留上一批准版本的包与摘要，以便回退。

```sh
git archive --format=tar "$APPROVED_COMMIT:docs/skills/e-shop-engineering" | tar -xf - -C "$SKILL_STAGING_DIR"
(cd "$SKILL_STAGING_DIR" && shasum -a 256 -c manifest.sha256)
```

## Codex

从已核验暂存目录同步到 `~/.agents/skills/e-shop-engineering`，将历史份移出发现路径。重新启动会话，核对发现路径、`VERSION`、manifest 摘要及仓库 V2.1 工作流。回退时恢复上一批准包。

## Claude Desktop / Cowork

Claude 独审核实，Desktop 会话曾从租户插件快照 `local-agent-mode-sessions/.../rpm/plugin_*` 实际加载同名 **V0.1 RC2**。账户插件来源与 Claude Code 个人 Skill 路径须分别处理。

1. 在 Claude Desktop **Plugins**（旧版菜单为 **Customize**）检查已启用插件、它提供的同名 Skill、来源和版本。确认拥有该副本的是自定义插件、组织分发还是账号同步。
2. 用同一个已校验目录作为自定义插件唯一 Skill，包布局为 `.claude-plugin/plugin.json` 加 `skills/e-shop-engineering/`。插件版本取 Git 包的 `VERSION`。上传或更新由已获准账号操作。同一账户先停用旧 RC2 所在插件，再启用已批准包。如果组织分发的旧插件无法停用，阶段保持 BLOCKED，由该插件管理员替换。运行时快照由 Claude 管理。
3. 在实际使用的账户与工作模式开启新会话，使用插件详情和 Skill 列表核对唯一发现项、真实路径、`VERSION`、manifest 摘要、`SKILL.md` 及 V2.1 入口。截图或只读输出只记录版本与摘要，绝不提交会话数据。两端须与已批准 Git 包一致。
4. Claude Code 已从账户同步发现该插件的会话使用同一份；仅在未使用账户插件的独立 CLI 环境，从同一暂存路径安装个人 Skill。仓库 `CLAUDE.md` 通过 `@AGENTS.md` 导入规则。

回退时停用新包并恢复上一批准包后，用新会话复验唯一发现项。隔离候选阶段只创建和核验交付包。正式安装能够依赖账号策略，旧 RC2 退役和真实加载均在批准后读回。

[Claude 插件启用](https://support.claude.com/en/articles/13837440-use-plugins-in-claude) · [Claude 插件管理](https://support.claude.com/en/articles/17740565-manage-plugins-skills-and-connectors-from-one-plugins-page)
