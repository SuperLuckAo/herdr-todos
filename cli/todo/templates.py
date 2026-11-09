"""随插件走的两份脚手架：`.herdr/README.md` 模板与 `.herdr/.gitignore` 两种内容。"""

import os
import sys

README_TEMPLATE = """# .herdr/ — 项目待办

单一真相是 `todos.json`（schema v1），归档在旁边的 `archive.json`。**不要**在仓库里再建一份 md 副本。

## 项目待办
- 待办在 `.herdr/todos.json`（单一真相，勿新建 md 副本）。
- 归档在 `.herdr/archive.json`：不在列表读取路径上，只在「已归档」里看；归档项只读，可恢复为待办。
- 读：`todo list --json`；改状态：`todo start|done|block <序号|id>`；新增：`todo add "..."`。
- 归档 / 恢复：`todo archive <序号|id>...` / `todo restore <序号|id>...` / `todo archived`。
- 没有该文件时执行 `todo init`；手改 JSON 时只改 `todos[]` 里自己的条目。
- 状态只有 todo/doing/blocked/done；`due` 是 `YYYY-MM-DD` 或省略。
- 完成后必须把对应条目 `status` 改为 done，并更新该条的 `updated`。
- 完成时用 `todo done <序号|id>`（自动采集分支/commit/会话，不用手填 `run`）。
- 补充说明用 `todo comment <序号|id> "..."`（追加评论，不改标题/备注）。

## 字段（schema v1）

| 字段 | 类型 | 说明 |
|---|---|---|
| `schema` | number | 固定 `1`；缺失或 `> 1` 一律视为不可读，禁止写回。 |
| `project` | string | 项目名。 |
| `updated` | ISO 8601 | 文档最后写入时间。 |
| `todos[]` | Todo[] | 序列化时按 `id` 排序。 |
| `id` | string | `t-` + base36 毫秒时间戳 + 2 位随机，如 `t-m3k9x1a7`。 |
| `title` | string | 一行标题；去空白后为空则整条丢弃。 |
| `note` | string | 备注/多行说明，默认 `""`。 |
| `status` | string | `todo` / `doing` / `blocked` / `done`，非法值整条丢弃。 |
| `priority` | string | `p0`..`p3`，默认 `p2`。 |
| `due` | string\\|null | 本地日期 `YYYY-MM-DD`，不含时分。 |
| `tags` | string[] | 自由标签，默认 `[]`。 |
| `owner` | string\\|null | 负责的 agent/人，仅展示。 |
| `created` / `updated` | ISO 8601 | 创建 / 最后改动时间。 |
| `done_at` | string\\|null | 置为 done 的时刻；改回别的状态时清空。 |
| `sent` | `{at,to,text}[]` | 最近 5 条发给 agent 的记录。 |
| `created_by` | `me` \| `agent:<名字>` \| null | 创建人，可选；`todo add` 自动写。 |
| `done_by` | `me` \| `agent:<名字>` \| null | 完成人，可选；`todo done` 自动写；改回非 done 时清空。 |
| `doing_by` | `me` \| `agent:<名字>` \| null | 正在做的人，可选；`todo start` 自动写；离开 doing（含 done）时清空。 |
| `run` | `{agent,address,session,model,provider,cost,branch,commit}` \| null | 完成时的运行信息，可选；`todo done` 自动采集，勿手填。 |
| `comments` | `{at,by,text}[]` | 评论，按插入顺序，最多 50 条；`todo comment` 追加。 |
| `archived_at` | string | **仅归档文档**：归档时刻。 |
| `archived_by` | `me` \| `agent:<名字>` \| null | **仅归档文档**：归档人。 |
| `archived_from` | string | **仅归档文档**：归档前的状态，仅供展示；恢复一律回 `todo`。 |

## CLI

```
todo init                                   # 创建 .herdr/todos.json（幂等）
todo list [--json] [--status doing] [--due today|overdue]
todo add "标题" [--p1] [--due 2026-11-10] [--tag x]
todo start|done|block|todo <序号|id> [...]
todo done <序号|id>... [--no-run] [--address/--session/--model/--provider/--cost/--branch/--commit]
todo comment <序号|id> "文本" [--by me|agent:x]
todo rm <序号|id>...
todo archive <序号|id>...                    # 归档：移到 .herdr/archive.json
todo restore <序号|id>...                    # 恢复为 todo
todo archived [--json]                       # 列出已归档（新归档在前）
todo agents [--write]                        # 打印 / 追加协议片段到项目 AGENTS.md
todo due <序号|id> <YYYY-MM-DD|none>
todo note <序号|id> "文本"
todo comment <序号|id> "文本" [--by me|agent:x]
todo send <序号|id>... [--to <agent>]
```

并发：写前对目标文件的 `.lock` 加 `flock` 独占锁（归档/恢复同时锁两个文件，按路径排序防死锁），
读-改-写 + 同目录临时文件 `os.replace`；归档先写 `archive.json` 再写 `todos.json`。
JSON 不可解析或 `schema != 1` 时退出码 2 且绝不写盘。
"""

GITIGNORE_OFF = "# Herdr 待办默认不入库：勾选「同步到 git」或删掉本文件即可入库\n*\n!.gitignore\n"

GITIGNORE_ON = "# Herdr 待办：随项目入库（锁文件不入库）\n*.lock\n"

def write_gitignore(todo_file, sync):
    """`.herdr/.gitignore` keeps the folder out of git; syncing empties it instead
    of deleting, so both directions work everywhere the CLI runs."""
    target = os.path.join(os.path.dirname(todo_file), ".gitignore")
    body = GITIGNORE_ON if sync else GITIGNORE_OFF
    try:
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, "w", encoding="utf-8") as stream:
            stream.write(body)
        return target
    except OSError as error:
        print(f"提示：.gitignore 写入失败（{error}）", file=sys.stderr)
        return None

def protocol_snippet():
    """The `## 项目待办` block of README_TEMPLATE: what a project's AGENTS.md gets."""
    at = README_TEMPLATE.find("## 项目待办")
    end = README_TEMPLATE.find("## 字段（schema v1）")
    return README_TEMPLATE[at:end].rstrip() + "\n" if at >= 0 and end > at else ""
