# Changelog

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
