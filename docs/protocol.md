# 待办协议片段（粘进项目 `AGENTS.md`）

把下面整段（含 `## 项目待办` 标题，共 11 行）原样追加到项目 `AGENTS.md` 末尾。
如需可视面板，同时在 Herdr.app 打开 Todos 面板（`⌘⇧T`）；两者读同一个文件。也可以直接执行 `todo agents --write`。

```markdown
## 项目待办
- 待办在 `.herdr/todos.json`（单一真相，勿新建 md 副本）。
- 归档在 `.herdr/archive.json`：不在列表读取路径上，只在「已归档」里看；归档项只读，可恢复为待办。
- 读：`todo list --json`；改状态：`todo start|done|block <序号|id>`；新增：`todo add "..."`。
- 归档 / 恢复：`todo archive <序号|id>...` / `todo restore <序号|id>...` / `todo archived`。
- 临时任务（从未进待办）：完成后先问用户是否归档；确认后 `todo archive-add "标题" --note "一句话" --by agent:<名字>`。
- 没有该文件时执行 `todo init`；手改 JSON 时只改 `todos[]` 里自己的条目。
- 状态只有 todo/doing/blocked/done；`due` 是 `YYYY-MM-DD` 或省略。
- 完成后必须把对应条目 `status` 改为 done，并更新该条的 `updated`。
- 完成时用 `todo done <序号>`（自动采集分支/commit/会话，不要手填 `run` 字段）。
- 补充说明用 `todo comment <序号> "..."`（追加评论，不改标题/备注）。
```

CLI 速查：`todo init [--git]` · `todo list [--json] [--status doing] [--due today|overdue] [--tag x] [--search 文本]` · `todo add "标题" [--p0|--p1|--p2|--p3] [--due 2026-11-10] [--tag x] [--note 文本]` · `todo start|done|block|todo <序号|id>...` · `todo edit <序号|id>... [--title 标题] [--p0|--p1|--p2|--p3] [--due YYYY-MM-DD|none] [--tag x] [--owner 名字]` · `todo done <序号|id> [--no-run] [--address/--session/--model/--provider/--cost/--branch/--commit]` · `todo due <序号|id> <YYYY-MM-DD|none>` · `todo note <序号|id> [文本]` · `todo comment <序号|id> "文本"` · `todo comment <序号|id> --rm --index N` · `todo archive <序号|id>...` · `todo archive-add "标题" [--note 文本] [--by agent:x]` · `todo restore <序号|id>...` · `todo archived [--json] [--prune N|--keep N]` · `todo rm <序号|id>... [--hard]` · `todo send <序号|id>... [--to <agent>]` · `todo agents [--write]`（`--json` 输出机器可读结果；序号即 `list` 里的 `#3`，也接受完整 id 或唯一 id 前缀；写命令可用 `--by me|agent:x` 覆盖身份）。

## 归档与待办是两份文件
- `.herdr/todos.json` 只放**未归档**的待办；面板每 5 秒重读的就是它，所以它不会因为历史变长。
- `.herdr/archive.json` 只在打开「已归档」视图时读取，schema 与条目字段相同，另加 `archived_at` / `archived_by` / `archived_from`。
- `todo archive` 先写归档、再从未归档文件移除（写盘失败最坏是多一份副本，不会丢条目）；`todo restore` 把条目以 `status: todo` 放回待办并清掉归档标记。
- 归档项只读（不能改状态/优先级/备注）；但可以发送给 agent 当上下文，也可以从归档里删除；恢复为待办用 `todo restore`。

## 入库策略
- 默认**不入库**：初始化会写入 `.herdr/.gitignore`（内容 `*` / `!.gitignore`），整个文件夹被忽略，不动仓库根的 `.gitignore`。
- 要随项目共享：面板空态勾选「同步到 git」或 `⋯` 菜单里切换，CLI 用 `todo init --git` / `todo git on|off`（把该文件清空，而不是删除）。
