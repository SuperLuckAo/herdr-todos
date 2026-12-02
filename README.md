# herdr-todos

Herdr 的**待办面板**（mod）+ **`todo` CLI**：每个项目一份 `.herdr/todos.json`，
人和 agent 读写同一份文件；归档单独存 `.herdr/archive.json`，不进入列表的读取路径。

- 面板：`⌘⇧T` 打开 Todos；工具栏过滤/搜索、多选批量、内联编辑、评论、
  发送给 agent、确认 agent 声称完成的条目。
- CLI：`todo`（Python 3，仅标准库），与面板的数据层逐字节一致。
- 归档：不是删除。条目搬进 `archive.json`，记归档人与时间，只读，可一键恢复为待办；头部的「历史」按钮按时间分组查看。
- 自动归档：完成超过 7 天的条目由面板静默移入历史（CLI 用 `todo gc`），`todos.json` 只跟未完成的工作一起增长。
- 临时任务归档：一次性的 BUG 修改等从未进待办的活，可用 `todo archive-add "标题"` 直接写进历史；agent 会按协议先问你要不要归档。
- 双语：面板与 CLI 都支持中文/English（面板：齿轮 → 语言；CLI：`TODO_LANG=en` 或 `--lang en`）。

English: [README.en.md](README.en.md) · [docs/en/](docs/en/)。

## 要求

- **macOS / Linux**：CLI 用 `fcntl.flock` 给写操作加锁（`cli/todo/io.py`），Windows 上跑不了。
- **Python ≥ 3.9**：`todo` CLI，只用标准库，没有第三方依赖。
- **Node ≥ 20**：面板 mod（CLI 不需要 Node）。

## 安装

```bash
git clone https://github.com/SuperLuckAo/herdr-todos.git && cd herdr-todos

# 默认：复制一份真实目录（Herdr 不跟随软链加载 svg 资源，图标会全空白）
./scripts/install.sh --cli

# 改代码后重新跑一次，把新代码复制进去
./scripts/install.sh --force

# 仅为了热重载用软链（当前 Herdr 版本下 svg 图标不显示）
./scripts/install.sh --link --cli

# 改名安装（会改写代码里的 mods/todos/ 资源前缀）
./scripts/install.sh --name todos2 --cli
```

`scripts/install.sh` 只动 `~/.config/herdr-app/mods/<name>` 和（可选）`~/.local/bin/todo`，
**从不写任何项目的 `.herdr/`**。升级就是再跑一次 `scripts/install.sh --force`（或 `git pull`），
数据（`todos.json` / `archive.json`）和面板偏好（localStorage）都不在 mod 目录里，不会被覆盖。

卸载：`./scripts/uninstall.sh --cli`（只删 mod 目录与 CLI 软链，项目数据原样保留）。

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
todo list [--json] [--status doing] [--due today|overdue] [--tag x] [--search 文本]
todo add "标题" [--p0|--p1|--p2|--p3] [--due 2026-11-10] [--tag x] [--note 文本]
todo start|done|block|todo <序号|id>...
todo edit <序号|id>... [--title 标题] [--p0|--p1|--p2|--p3] [--due YYYY-MM-DD|none] [--tag x] [--owner 名字]
todo done <序号|id>... [--no-run] [--address/--session/--model/--provider/--cost/--branch/--commit]
todo due <序号|id> <YYYY-MM-DD|none>
todo note <序号|id> [文本]
todo comment <序号|id> "文本" [--by me|agent:x]
todo comment <序号|id> --rm --index N        # 按位置删一条评论（从 0 开始）
todo archive <序号|id>...                    # 归档：移到 .herdr/archive.json
todo archive-add "标题" [--note 文本] [--by agent:x]   # 临时任务（从未进待办）直接写进归档
todo restore <序号|id>...                    # 恢复为 todo
todo archived [--json] [--prune N|--keep N]  # 列出已归档；--prune 删超过 N 天的，--keep 只留最近 N 条
todo gc [--days N]                           # 把完成超过 N 天（默认 7）的条目归档
todo rm <序号|id>...                         # 默认归档（可 restore），加 --hard 才真删
todo send <序号|id>... [--to <agent>]
todo agents [--write]                        # 打印 / 追加 AGENTS.md 协议片段
```

`--json` 输出机器可读结果；序号即 `list` 里的 `#3`，也接受完整 id 或唯一 id 前缀；
写命令可用 `--by me|agent:x` 覆盖身份（默认按环境自动识别）。

## 归档是怎么存的

- `todos.json` 只放**未归档**条目：面板每 5 秒重读的就是它，历史再长也不拖慢列表。
- **自动归档**：完成超过 7 天（`KEEP_DONE_DAYS`）的条目，面板在文档变更时静默移入历史；CLI 用 `todo gc [--days N]`。工作集因此保持恒定。
- `archive.json` 形状完全相同（`schema: 1`），每个条目多
  `archived_at` / `archived_by` / `archived_from`；只在打开头部「历史」视图或执行
  `todo archived / archive / restore / gc` 时读取。
- 历史视图按 `archived_at` 分桶（今天 / 昨天 / 本周 / 更早），行与详情复用完成项 UI，只读，唯一操作是恢复。
- 写入顺序：先原子写归档、再原子写列表；两边各自 CAS / flock。中途失败最坏是多一份副本，
  按 id 去重，重试幂等，不会丢条目。
- 归档项只读：不能改状态/备注/优先级；但可以「发送给 Agent」当上下文，也可以从归档里删除（删的是 archive.json 的条目），恢复为待办用 `restore`。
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
mods/todos/       Herdr mod 根（install.sh 复制/软链的就是这一层）
  mod.json        Herdr 的面板清单（place/title/focusable）
  main.js         mod 入口：唯一职责是转发给 src/main.js
  src/
    main.js       视图 + 数据流：CAS 写入、筛选/选择/编辑状态、动作
    paths.js      资源前缀 MOD_PREFIX（`mods/todos/` 在全仓只出现这一次）
    store/        数据层：schema、doc（归一化/序列化）、paths、query、archive、io
    ui/           渲染层（无 IO）：theme、primitives、chrome、filters、list、detail、shell
    send/         发送：prefs（偏好）、compose（消息拼装）、dialog（overlay）
  todo.svg        面板图标（公开路径：tabs 克隆也引用 `mods/todos/todo.svg`，勿移走）
  assets/icons/   Lucide 24×24，currentColor
  docs/           schema.md（运行时按语言读取）；en/ 英文镜像
keys.json         默认按键：global cmd-shift-t → tab.new mod todos
RECIPE.md         从零重建这个 mod 的任务书（Gallery）
bin/todo          CLI 启动器（Python 3，仅标准库）
cli/todo/         CLI 实现：schema、doc、query、paths、identity、io、render、templates、commands、cli
docs/             protocol.md（AGENTS 片段）、architecture.md
scripts/          install.sh、uninstall.sh、check-render、check-cli、check-parity、check-wiring.sh
docs/en/          English mirrors of protocol.md / architecture.md
tests/            fixture.json（两套实现的字节基准）+ store.test.mjs（数据层单测）
```

分层约束：`store/` 不 import `ui/`，`ui/` 不碰文件 IO（所有读写都在 `src/main.js`），
`cli/todo/` 与 `src/store/` 是同一份 schema 的两套同构实现。详见
[docs/architecture.md](docs/architecture.md)。

## 开发

```bash
npm run check        # 全部门禁：mod 加载 + 渲染 + CLI + 字节一致 + 词条对齐
npm test             # 数据层单测（node --test，不需要 Herdr 在跑）

herdr-app check mods/todos    # 加载 mod 并渲染一次
scripts/check-render # 发送对话框、展开详情、归档视图与多选条
scripts/check-cli    # CLI：init/add/comment/archive/archived/restore + 字段断言
scripts/check-parity # 同一 fixture 经两套实现序列化后必须逐字节一致
scripts/check-i18n   # CLI 与面板的中文源串都在词表里，占位符对得上
scripts/check-wiring.sh  # layout 里是否还挂着 todos 面板（本机环境相关）
```

`gpui-kit.d.ts` / `herdr.d.ts` 由 Herdr 每次启动重写，已 gitignore。

## 已知限制

- 资源路径是字面量 `mods/todos/...`，只在 `mods/todos/src/paths.js` 定义一次（Herdr 的 mod.clone 也靠改写它）；
  用别的目录名安装时 `scripts/install.sh --name` 会自动改写。
- 远程 space 上的项目：面板只读（`writeTextFile` 没有远端参数），写请在本机。
- schema 只认 `1`：读到别的版本一律只读，绝不写回。
