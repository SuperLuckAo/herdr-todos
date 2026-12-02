# Changelog

## 0.6.0（未发布）

- 详情里的备注与评论按 Markdown 渲染（内置 `TextView.markdown`，可选中复制）；列表卡片仍是单行纯文本，
  归档视图只读语义不变。
- 备注/评论可展开成浮层编辑器：`noteEditor` 右上角「⤢」打开 620×460 的可拖动窗口（`kind: "window"`，
  位置记忆），Esc 取消、⌘/Ctrl+Enter 保存；写盘仍由面板走 CAS（窗口自己不写文件），窗口比面板活得久时
  会在窗口内提示失败。
- 去掉未发布的「独立窗口」收集功能：它靠面板代写，面板没开就存不进去，做不到真正独立。菜单项、
  `src/collect/`、相关词条与探针一并删除，`props().standalone` 分支也不再有。
- 状态圆点不再切换状态：`src/ui/list.js` 的 `statusMark` 去掉了 `cursor_pointer`/`on_click` 绑定，
  `src/main.js` 的 `cycle()` 与 `NEXT` 表一并删除。圆点现在是纯状态标记（历史/归档视图本来就只读），
  改状态走详情里的 doing/done 与 CLI，误点卡片不再把条目挪到别的分组。
- 备注/评论支持换行：新建备注、详情备注、评论统一「Enter 换行、⌘/Ctrl+Enter 提交、Esc 取消」。
  根因是 `form.note.on("submit")` / `edit.comment.on("submit")` 把 Enter 当提交键（`Textarea` 的 Enter
  就是 submit）；提交键改为挂在容器 `on_key_down`（与发送对话框同法），且 `noteEditor` 换用 `Editor`，
  Enter 才能真正插换行。评论输入由单行 `InputState` 改为多行编辑器（2 行高），承载行改为贴底对齐。
- 修 ⌘Enter 在备注/评论里不提交：`Editor` 自己吃掉 `cmd-enter`（Ctrl+Enter 才会冒泡到容器），
  现在 `bindSubmit()` 在创建 state 时同时挂 `submit` 事件（`InputEvent` 只有 `secondary`/`shift`，
  没有 `modifiers`），发送对话框的同类判断一并改成 `isSubmitChord()`。
- 编辑控件收口到 `src/ui/primitives.js` 的 `noteEditor()`（原 `textareaFrame`），新建/编辑/评论三处共用，
  再换控件只改这一处；`scripts/check-render` 补 `todos-create-note` / `todo-edit-note-*` /
  `todo-comment-input-*` 断言，三处漏走 seam 会直接红。
- 归档只限完成项（面板）：多选条里的「归档」按钮只在选中的全是完成项时出现（`selectedAll("done")`），
  `archiveSelected` 仍二次校验；CLI 的 `todo archive` / `archive-add` 不变（agent 的临时任务归档照旧）。
  同时删掉没人调用的 `archiveOne`，避免以后误以为它是一条生效路径。
- 语言切换失效：`src/i18n` 去掉了模块级 `forced`（`useLang`），它被发送对话框写过一次就永久压过用户的
  语言偏好，菜单打勾在 English 而界面一直中文。弹窗改用绑定自己语言的 `makeTr(props.lang)` 渲染，
  面板永远只读 `todos.lang`；顺手补上缺键「过滤」。
- 提示消息（notice）也随语言切换：notice 不再存已经翻译好的文本，改为存原文 + 参数、渲染时翻译
  （`say` / `noticeText`），切语言后屏幕上已显示的那条也立即换语言。
- 「Agent 已完成」条确认后又冒出来：确认记录改为按项目 root 分键、按 `(id, done_by)` 匹配
  （`todo done` 每次都重写 `done_at`，不再让确认失效），读取失败/文件缺失时不再把记录整表清空，
  写入前重读 Storage 合并，多面板/多项目不再互相覆盖。
- 列表对齐：完成项 / 历史项没有优先级色条与编辑按钮时不再保留两端空槽（原来左侧 8px、右侧 16px 的死占位会让
  卡片两端看起来「缺一块」），标题与元信息按卡片内边距齐边。
- 详情字号：评论正文由 13px 改为 12px，与备注同级；评论头部的作者/时间仍为 10px。
- 评论可单条删除：详情里每条评论右侧的 `×` 删掉那一条（`removeComment`，走与其他写入相同的 CAS 重试）；
  历史（归档）视图仍只读，不出现 `×`。
- npm 包修复：`files` 补上 `cli/`（此前装完包 `bin/todo` 直接 `ModuleNotFoundError`），并排除 `*.d.ts`
  生成物；`engines` 去掉非 npm 标准的 `python` 键，平台与 Python 版本要求改由 README「要求」声明。
- `todo edit <序号|id>... [--title 标题] [--p0..--p3] [--due YYYY-MM-DD|none] [--tag x] [--owner 名字]`：只改传入的
  字段，`--tag` 整组替换（`--tag ""` 清空），评论与运行信息不动。
- `todo list --tag x --search 文本`：标签可重复、命中任意一个即显示（单标签时与面板的标签选择器等价）；搜索按
  「标题 + 备注」不分大小写，与面板同式。
- `todo rm` 默认改为归档（`--hard` 才物理删除）：误删可用 `todo restore` 恢复，归档条目的字段与 `todo archive` 一致。
- `todo archived --prune N | --keep N`：按归档时间删掉超过 N 天的、或只保留最近 N 条；`--json` 多一个 `removed` 计数。
- `todo comment <序号|id> --rm --index N`：按位置删一条评论（面板 `×` 的 CLI 版本）；位置越界直接报错退出 1。
- `todo agents --write` 幂等修复：判重与提示改用当前语言的标题，`TODO_LANG=en` 连跑两次不再重复追加协议片段。
- `todo send` 的正文本地化：`TODO_LANG=en` 下不再混中文；`--json` 结构不变。
- 词条自检：新增 `scripts/check-i18n`（CLI 的 `t()` 与面板的 `tr("...")` 都必须在词表里，且占位符必须与中文源串
  一致），挂进 `npm run check` 与 CI；补上面板缺键「这个项目还没有待办」与 CLI 缺键「提示：.gitignore 写入失败」。
- `scripts/check-cli` 补错误路径断言：缺文件、坏 JSON、`schema` 非 1 均退出 2，越界引用退出 1，英文提示同样断言。

## 0.5.0 — 中英双语与临时任务归档

- 面板国际化：全部可见文案（头部、筛选、列表、详情、新建、空态/错误、菜单、notice、发送对话框）走统一词表
  `src/i18n/`，以中文原文为键、英文为值，缺条目回落中文；相对时间、计数等支持 `{name}` 插值。
- 语言偏好 `todos.lang`（`auto|zh|en`，默认跟随系统语言、兜底中文），齿轮菜单新增「语言」三选一，切换即时生效、
  重启后保持；偏好读写上移到 `src/prefs.js`，`src/send/prefs.js` 保留为转出口。
- CLI 双语：新增 `cli/todo/i18n.py`，语言优先级 `--lang` > `TODO_LANG` > `LC_ALL`/`LANG`；帮助、输出与错误
  全部走词表，`--json` 字段与文件序列化保持不变（`scripts/check-parity` 仍逐字节一致）。
- 新增 `todo archive-add "标题" [--note 文本] [--tag x] [--by agent:x] [--p2] [--force]`：把从未进入待办的
  临时任务直接写入 `.herdr/archive.json`（`status: done` + `archived_*` 快照，`todos.json` 不动），同名同日的
  记录默认拒绝、`--force` 可再存一条。
- 协议片段（`todo agents` / `--write`、`docs/protocol.md`、`docs/schema.md`）新增「临时任务完成后先询问用户，
  确认后 `todo archive-add`」一条；`todo init` 按语言写中文/英文 `.herdr/README.md`。
- 文档双语：新增 `README.en.md` 与 `docs/en/{schema,protocol,architecture}.md`；面板「复制协议片段」按当前语言读
  对应文档。
- 自检：`scripts/check-cli` 增加 `archive-add` 全链路与字段顺序断言（含拒绝重复、`--force`）。

## 0.4.0 — 历史视图与性能

- 头部新增「历史」入口：归档改为独立视图（不再是状态筛选），按 `archived_at`
  分桶为 今天 / 昨天 / 本周 / 更早，行与详情复用完成项 UI，只读，可恢复。
- 头部按钮顺序统一为 历史 / 刷新 / 设置。
- 完成超过 `KEEP_DONE_DAYS`（7 天）的条目自动归档；CLI 新增 `todo gc [--days N]`。
- 性能：未变化的轮询跳过重解析；`groups()` / `numbered()` / 计数按文档身份记忆化；
  列表按组只渲染前 60 行（`显示更多` 追加）。
- 交互：完成项不再有单独的「归档」按钮；**只有完成（done）的条目可以归档**，未完成项的批量条不出现归档；去掉行内「只读（改动请用评论）」提示。
- 勾选按状态互斥（同时只能选同一状态），切换分组时自动清空勾选；多选条自动换行，不再撑出面板。
- 历史：卡片不再显示归档时间（详情里看）；修复详情打开后 5 秒自动折叠（刷新时用归档文档校验展开项）。
- 历史条目也可以「发送给 Agent」（`sent` 记录写回 `archive.json`）。
- 分组改为固定顺序的手风琴：展开的一组原地撑开，上方分组不动、下方分组被推到底部（新建按钮之上）；再点展开的组可单独折叠，空分组也切得回去。
- 多选条：发送左对齐，其余按钮右对齐并自动换行；历史里也可以删除归档项。
- 详情卡片底部新增 footer：待办显示创建者，进行中加进行者，完成加完成者；agent 完成时旁边一个信息图标，run 信息收在浮窗里。
- 修复 Todos 图标丢失：真因是 **Herdr 不跟随软链加载 svg 资源**，`mods/todos` 软链时整个 mod 的所有图标（面板 logo、历史/刷新/设置、状态、编辑）都不显示。`scripts/install.sh` 默认改为复制真实目录，软链改为 `--link`（仅显式要求热重载时）。
- `todo.svg` 回到 mod 根目录：它同时是 tab 栏按钮（`mods/todos/todo.svg`）的公开路径。

## 0.3.0 — 目录重构（无行为变更）

标准化项目结构，数据格式、CLI 语义与面板行为保持不变。

- 面板侧拆成四层：`src/main.js`（视图/数据流）、`src/store/`（schema、doc、paths、
  query、archive、io）、`src/ui/`（theme、primitives、chrome、filters、list、detail、shell）、
  `src/send/`（prefs、compose、dialog）；根 `main.js` 只剩一层转发给 `src/main.js`。
- `mods/todos/` 资源前缀收敛到 `src/paths.js` 的 `MOD_PREFIX` 唯一常量。
- CLI 从 1379 行单文件拆成 `cli/todo/` 包（errors、schema、doc、query、paths、identity、
  io、render、templates、commands、cli），`bin/todo` 变成只做路径解析的启动器。
- 资产归 `assets/`、文档归 `docs/`、自检与安装脚本归 `scripts/`、测试 fixture 归 `tests/`。
- 新增 `npm run check` 聚合门禁、`node --test` 单测、GitHub Actions CI、LICENSE、CHANGELOG。
- 安装：`./scripts/install.sh`、`./scripts/uninstall.sh`（旧路径已废弃）。

## 0.2.0

- 归档独立成 `.herdr/archive.json`；插件化：`mod.json` + 数据层/渲染层分离。
