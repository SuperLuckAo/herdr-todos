# `.herdr/todos.json` — schema v1

目录与分层见 [architecture.md](architecture.md)。

单一真相：一个项目的**未归档**待办只存在 `todos.json` 里；归档条目存在旁边的 `archive.json`（见「归档」）。
（**不要**在仓库里再建一份 md 副本。）
路径 = `<git rev-parse --show-toplevel 优先，否则 cwd>/.herdr/todos.json`，
用 git 顶层保证在子目录里打开 space 时仍是同一个列表；非 git 目录退化为 cwd。

## 文档

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `schema` | `number` | 是 | 固定 `1`。缺失或 `> 1` 一律视为不可读：UI 进入只读 + 错误条，**绝不写回**（避免降级覆盖）。 |
| `project` | `string` | 是 | 项目名，初始化时取仓库目录名。缺失补 `""`。 |
| `updated` | `string` ISO 8601 | 是 | 文档最后写入时间。缺失补当前时间。 |
| `todos` | `Todo[]` | 是 | 条目数组，序列化时按 `id` 稳定排序。非法元素直接丢弃。 |

## 条目 `Todo`

| 字段 | 类型 | 可选性 | 含义 |
|---|---|---|---|
| `id` | `string` | 必填（缺失自动生成） | `t-` + base36 毫秒时间戳 + 2 位随机 base36，如 `t-m3k9x1a7`。不用计数器，消除唯一必然竞态。人可读引用用行内序号 `#3`。 |
| `title` | `string` | 必填 | 一行标题。**去空白后为空则整条丢弃**。 |
| `note` | `string` | 可选，默认 `""` | 备注/多行说明。需要精确时刻时写这里。 |
| `status` | `"todo" \| "doing" \| "blocked" \| "done"` | 必填 | 见「状态集合」。**非法值整条丢弃**（不猜测）。 |
| `priority` | `"p0" \| "p1" \| "p2" \| "p3"` | 可选，默认 `p2` | 只用于排序与左侧色点。 |
| `due` | `string` `YYYY-MM-DD` | 可选，默认 `null` | 本地日期，不含时分（避免时区/跨机器歧义）。不匹配 `/^\d{4}-\d{2}-\d{2}$/` 则置 `null`。 |
| `tags` | `string[]` | 可选，默认 `[]` | 自由标签，去空白、丢弃空串。 |
| `owner` | `string \| null` | 可选，默认 `null` | 负责的 agent / 人。仅展示用。 |
| `created` | ISO 8601 `string` | 必填（缺失补当前时间） | 创建时间。组内「created 倒序」用它。 |
| `updated` | ISO 8601 `string` | 必填（缺失沿用 `created`） | 该条最后改动时间。 |
| `done_at` | `string \| null` | 可选，默认 `null` | 置为 `done` 的时刻；从 `done` 改回别的状态时清空。 |
| `sent` | `{at,to,text}[]` | 可选，默认 `[]` | 最近 5 条「发给 agent」的记录，只增不改，超出截断。 |
| `created_by` | `"me" \| "agent:<名字>" \| null` | 可选，默认不写 | 创建人。`todo add` 按当前身份写（见下「身份与 run」）。 |
| `done_by` | `"me" \| "agent:<名字>" \| null` | 可选，默认不写 | 完成人。`todo done` 按当前身份写；改回非 done 时与 `done_at` 一起清空。 |
| `doing_by` | `"me" \| "agent:<名字>" \| null` | 可选，默认不写 | 正在做的人。`todo start` 按当前身份写；状态离开 doing（含 done）时清空。 |
| `run` | `{agent,address,session,model,provider,cost,branch,commit} \| null` | 可选，默认不写 | 完成时的运行信息。`todo done` 自动采集；**不要手填**，也仅 8 个键、值均为字符串、空串删除、全空则整段省略。 |
| `comments` | `{at,by,text}[]` | 可选，默认不写 | 评论，**按插入顺序**（不排序），`text` 去空白后为空则该项丢弃，最多 50 条（超出丢最旧）。`todo comment` 追加。 |
| `archived_at` | ISO 8601 `string` | 仅归档文档，写入时必填 | 归档时刻。面板「已归档」按它倒序。 |
| `archived_by` | `"me" \| "agent:<名字>" \| null` | 仅归档文档 | 归档人，`todo archive` 写 `whoami()` / `--by`。 |
| `archived_from` | `"todo" \| "doing" \| "blocked" \| "done" \| null` | 仅归档文档 | 归档前的状态，仅供展示；恢复一律回到 `todo`。 |

四个新字段全部可选，**null / 空数组 / 空对象一律不写进 JSON**，保持文件干净、diff 最小；
schema 仍为 `1`（读取旧文件时缺省，不补 null）。
归档三字段只在 `archive.json` 里出现；`todos.json` 即使内存里带着它们，序列化时也会被丢掉（键序固定，两份实现逐字节一致）。

## 归档（`.herdr/archive.json`）

- 文档形状与 `todos.json` 完全相同（`schema: 1` / `project` / `updated` / `todos[]`），只是每个条目多 `archived_at` / `archived_by` / `archived_from`。
- **为什么分文件**：面板每 5 秒重读的只是 `todos.json`；归档历史不进入这条热路径。归档文件只在打开「历史」视图（或执行 `todo archived/restore/archive/gc`）时读取。
- **自动归档**：完成（`status: done`）超过 `KEEP_DONE_DAYS`（默认 7 天，`src/store/schema.js` / `cli/todo/schema.py`）的条目，面板在读到文档变更时静默移入归档；CLI 用 `todo gc [--days N]` 执行同一条路径。这样 `todos.json` 的大小只跟「还在做的工作」有关，不随历史增长。
- **历史视图**：头部的「历史」按钮打开 `archive.json`，按 `archived_at` 分桶（今天 / 昨天 / 本周 / 更早），行与详情复用完成项 UI，只读，唯一操作是恢复。
- **写入顺序**：先原子写 `archive.json`，再原子写 `todos.json`（两边各自 CAS / 锁）。中途失败最坏是多一份副本，不会丢条目；按 `id` 去重，重试幂等。
- **只读**：归档条目不能改状态/备注/优先级；但允许「发送给 Agent」（`sent` 记录写回 `archive.json`）和删除（面板多选条删除，移除 `archive.json` 里的条目）。恢复用 `restore`。
- **恢复**：条目回到 `todos.json`，`status` 置 `todo`，清空 `done_at` / `done_by` / `doing_by` 与三个归档字段，保留 `id`、`created`、`comments`、`run` 历史。
- 归档文件缺失 = 没有归档；文件损坏 = 「已归档」视图显示错误条，不影响未归档列表。

## 身份与 run 采集规则

- 身份只有两种：`me`（人在终端里操作）与 `agent:<名字>`（名字限 `[a-z0-9_-]{1,32}`）；
  其它值一律当作非法 → `null`（不写）。
- `todo`（`cli/todo/`）自动识别 `whoami()`：
  - 环境变量有 `HC_TERMINAL_ID` 或 `PI_SESSION_ID` → `agent:<PI_CODING_AGENT 小写化，缺失则 agent>`；
  - 否则 → `me`；
  - 所有写入命令都可用 `--by me|agent:<名字>` 覆盖。
- `created_by`：`todo add` 写 `whoami()`（或 `--by`）。面板新建的条目由 UI 写入（可选）。
- `done_by`：`todo done <序号|id>` 写 `whoami()`（或 `--by`）。
- `doing_by`：`todo start <序号|id>` 写 `whoami()`（或 `--by`）；条目离开 `doing` 时清空。
- `run`：`todo done` 在置为 done 时自动采集——
  `agent` = `done_by` 冒号后部分（仅当是 agent）；`address` = `$HC_TERMINAL_ID`；
  `session` = `$PI_SESSION_ID`；`model` = `$PI_MODEL`；`provider` = `$PI_PROVIDER`；
  `branch` = 项目根 `git rev-parse --abbrev-ref HEAD`；`commit` = 项目根 `git log -1 --format=%h`
  （git 不可用就留空，不报错）；`cost` 无环境变量来源，只能用 `--cost` 显式传。
  以上都能用 `--address/--session/--model/--provider/--cost/--branch/--commit` 覆盖，`--no-run` 整段跳过。
- `comments`：`todo comment <序号|id> "文本"` 追加一条 `{at: 当前时刻, by: whoami(), text}`。


## 状态集合

`todo`（待办）→ `doing`（进行中）→ `done`（完成），另有 `blocked`（阻塞）。
这就是 UI 的四组，不再扩张。组顺序固定 `todo, doing, blocked, done`。
**归档不是第五种状态**：它是条目离开列表（搬到 `archive.json`）的动作，原状态记在 `archived_from`。

## `due` 规则

- 只有日期，没有时刻；`YYYY-MM-DD`，本地日历。
- `null` = 无截止。
- `dueState(due, today)`：`due < today` → `overdue`；`= today` → `today`；`today + 1..3` → `soon`；其余 `null`。
- 组内排序：**逾期优先 → `due` 升序（空值靠后）→ `priority`（p0 先）→ `created` 倒序**。

## 并发与写入规则

- 唯一写入口是两个消费者：pane UI 与 `todo` CLI（另有 agent 直接编辑 JSON 的兜底）。
- 写前 `readTextFile` 拿原文，只应用自己那一处变更，再 `writeTextFile(path, next, 原文)`（CAS）。
  失败（`expected` 不匹配）→ 重读 → rebase → 重试，最多 3 次；仍失败显示冲突条，不静默覆盖。
- 解析失败 / `schema > 1` / 文件不可读：**禁止写盘**，只显示错误条 + 原文首行。
- 热更新靠「读原文 + 字符串比对」，不用 `mtime`（跨机器时序不可靠）。
- `writeTextFile` 没有 `on` 参数：**写只能在 run mod 的那台机器上做**；远程 space 目前只读。

## 内部接口（`src/store/` 导出，供 `src/ui/` / `src/main.js` / CLI 用）

```js
location() -> { cwd, on }
resolveRoot(cwd, on = null) -> Promise<string|null>
todoPath(root) -> string
archivePath(root) -> string             // <root>/.herdr/archive.json
EMPTY(project) -> doc
newId() -> string
today(now = new Date()) -> "YYYY-MM-DD"
parseDoc(text) -> doc | throws
normalize(doc) -> doc
serialize(doc) -> string            // 2 空格缩进 + 结尾换行 + todos 按 id 排序
serializeArchive(doc) -> string     // 同上，但额外包含 archived_at/archived_by/archived_from
archivedCopy(item, at, by) -> item  // 归档用的副本（记 archived_from = 原 status）
restoredCopy(item, at) -> item      // 恢复用的条目（status: todo，清归档与完成标记）
groupAndSort(todos) -> [{ status, items }]   // 四个组全给，空组 items: []
dueState(due, todayArg?) -> "overdue"|"today"|"soon"|null
resolveRef(todos, ref) -> item|null  // "#3" / "3" / 完整 id / 唯一 id 前缀
readDoc(root, on = null) -> Promise<{ path, text, doc, error }>
readArchive(root, on = null) -> Promise<{ path, text, doc, error }>   // archive.json，懒加载
writeDoc(root, doc, expected) -> Promise<null>   // CAS；expected 为 null 表示新建
```

常量：`STATUSES = ["todo","doing","blocked","done"]`、`PRIORITIES = ["p0","p1","p2","p3"]`。
新增字段用 `identity(value)`（非法 → null）、`runInfo(value)`（只留 8 键、空串删除、全空 → null）、
`commentList(value)`（丢弃空 text、保持插入顺序、只留最近 50 条）归一化；`cli/todo/`（Python）有同构实现，序列化逐字节一致。

## 项目待办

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

## 入库策略（默认不入库）
`init` 同时写入 `.herdr/.gitignore`（`*` + `!.gitignore`），默认不把待办提交进 git；要入库用面板空态/`⋯` 菜单勾选「同步到 git」，或 `todo init --git`、`todo git on|off`。
