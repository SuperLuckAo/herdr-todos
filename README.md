# herdr-todos

Herdr 的**待办面板**（mod）+ **`todo` CLI**：每个项目一份 `.herdr/todos.json`，
人和 agent 读写同一份文件；归档单独存 `.herdr/archive.json`，不进入列表的读取路径。

- 面板：`⌘⇧T` 打开 Todos；工具栏过滤/搜索、多选批量、内联编辑、评论、
  发送给 agent、确认 agent 声称完成的条目。
- CLI：`todo`（Python 3，仅标准库），与面板的数据层逐字节一致。
- 归档：不是删除。条目搬进 `archive.json`，记归档人与时间，只读，可一键恢复为待办。

## 安装

```bash
git clone <repo> herdr-todos && cd herdr-todos

# 开发模式（默认）：把本仓库软链成 Herdr 的 mod，改代码即热重载
./install.sh --cli

# 装一份快照（给别人/别的机器），可选改名
./install.sh --copy --name todos --cli
```

`install.sh` 只动 `~/.config/herdr-app/mods/<name>` 和（可选）`~/.local/bin/todo`，
**从不写任何项目的 `.herdr/`**。升级就是再跑一次 `install.sh --force`（或 `git pull`），
数据（`todos.json` / `archive.json`）和面板偏好（localStorage）都不在 mod 目录里，不会被覆盖。

卸载：`./uninstall.sh --cli`（只删 mod 目录与 CLI 软链，项目数据原样保留）。

## 首次使用

```bash
cd <你的项目>
todo init            # 建 .herdr/todos.json + .herdr/README.md + .herdr/.gitignore
todo agents --write  # 把「## 项目待办」协议片段追加到项目 AGENTS.md（幂等）
```

然后在 Herdr.app 打开 Todos 面板（`⌘⇧T`）；面板和 CLI 读同一个文件。

## 命令

```
todo init [--git]                            # 初始化（幂等）；--git 表示随项目入库
todo list [--json] [--status doing] [--due today|overdue]
todo add "标题" [--p0|--p1|--p2|--p3] [--due 2026-11-10] [--tag x] [--note 文本]
todo start|done|block|todo <序号|id>...
todo done <序号|id>... [--no-run] [--address/--session/--model/--provider/--cost/--branch/--commit]
todo due <序号|id> <YYYY-MM-DD|none>
todo note <序号|id> [文本]
todo comment <序号|id> "文本" [--by me|agent:x]
todo archive <序号|id>...                    # 归档：移到 .herdr/archive.json
todo restore <序号|id>...                    # 恢复为 todo
todo archived [--json]                       # 列出已归档（新归档在前）
todo rm <序号|id>...
todo send <序号|id>... [--to <agent>]
todo agents [--write]                        # 打印 / 追加 AGENTS.md 协议片段
```

`--json` 输出机器可读结果；序号即 `list` 里的 `#3`，也接受完整 id 或唯一 id 前缀；
写命令可用 `--by me|agent:x` 覆盖身份（默认按环境自动识别）。

## 归档是怎么存的

- `todos.json` 只放**未归档**条目：面板每 5 秒重读的就是它，历史再长也不拖慢列表。
- `archive.json` 形状完全相同（`schema: 1`），每个条目多
  `archived_at` / `archived_by` / `archived_from`；只在打开「已归档」视图或执行
  `todo archived / archive / restore` 时读取。
- 写入顺序：先原子写归档、再原子写列表；两边各自 CAS / flock。中途失败最坏是多一份副本，
  按 id 去重，重试幂等，不会丢条目。
- 归档项只读：不能改状态/备注/优先级，不能删，也不能发送；唯一操作是恢复。
- 恢复：`status` 回到 `todo`，清空 `done_at` / `done_by` / `doing_by` 与归档字段，
  保留 id、创建时间、评论、run 历史。
- 归档条目的 `#n` 按归档文件自身的创建顺序编号（和列表各自的编号空间，互不影响）。

数据文件：

| 文件 | 内容 |
|---|---|
| `.herdr/todos.json` | 未归档待办（schema v1） |
| `.herdr/archive.json` | 已归档条目（首次归档时创建） |
| `.herdr/README.md` | 协议/字段速查（`todo init` 生成） |
| `.herdr/.gitignore` | 默认整个文件夹不入库；`todo git on` 切换 |
| `.herdr/*.lock` | 并发锁，不参与序列化 |

## 目录

```
mod.json          Herdr 的面板清单（place/title/focusable）
main.js           视图：数据流、CAS 写入、筛选/选择/编辑状态、动作
store.js          数据层：路径、schema v1 归一化/序列化、排序、归档文档
ui.js             渲染层：头部/工具栏/列表/行/详情/多选条（无 IO）
send.js           发送的偏好与消息拼装
send-dialog.js    发送对话框（overlay）
schema.md         字段、状态、并发、归档、AGENTS 协议片段
protocol.md       给项目 AGENTS.md 的片段与 CLI 速查
bin/todo          CLI（Python 3，stdlib）
bin/check-render  无 GUI 渲染自检（发送对话框 + 展开详情 + 归档视图/多选条）
bin/check-cli     CLI 全链路自检（归档/恢复/字段形状）
bin/check-parity  面板数据层与 CLI 的序列化字节一致性（tests/fixture.json）
bin/check-wiring  布局接线自检（面板是否真的在 layout 里）
install.sh        本地安装（软链 / 复制，可改名，可装 CLI）
uninstall.sh      卸载（不碰数据）
```

## 开发

```bash
herdr-app check .   # 必须通过：加载 mod 并渲染一次
bin/check-render    # 发送对话框、展开详情、归档视图与多选条
bin/check-cli       # CLI：init/add/comment/archive/archived/restore + 字段断言
bin/check-parity    # 同一 fixture 经两套实现序列化后必须逐字节一致
bin/check-wiring    # layout 里是否还挂着 todos 面板
```

`gpui-kit.d.ts` / `herdr.d.ts` 由 Herdr 每次启动重写，已 gitignore。

## 已知限制

- 资源路径是字面量 `mods/todos/...`（Herdr 的 mod.clone 也靠改写它）；用别的目录名安装时
  `install.sh --name` 会自动改写。
- 远程 space 上的项目：面板只读（`writeTextFile` 没有远端参数），写请在本机。
- schema 只认 `1`：读到别的版本一律只读，绝不写回。
