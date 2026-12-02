# 架构

两句话：**面板（Herdr mod）与 CLI 是同一份 schema 的两套同构实现**，唯一的事实是项目里的
`.herdr/todos.json`（+ 归档 `.herdr/archive.json`）；**写只能通过 CAS / flock 的原子替换**，
解析失败或 `schema != 1` 一律只读。

## 分层

```
mods/todos/                  Herdr mod 根（install.sh 复制/软链的就是这一层）
  mod.json                   Herdr 清单（place/title/focusable）
  main.js                    mod 入口 → src/main.js（mod 根必须有 main.js）
  todo.svg                   面板图标（公开路径：也被 tabs 克隆引用，勿移入 assets/）
  assets/                    icons/（Lucide 24×24，currentColor）
  docs/                      schema.md（面板运行时按语言读取）
    en/                      English mirror of schema.md
  src/
    main.js                  视图与数据流：加载、CAS 写入 + rebase、筛选/选择/编辑状态、动作
    paths.js                 MOD_PREFIX = "mods/todos/"（资源字面量的唯一来源）
    prefs.js                 localStorage 里 `todos.` 前缀的偏好
    i18n/                    中文源串 → 英文词表（`tr(source, params)`）
    store/                   数据层（纯逻辑，不 import ui）
      schema.js              常量 + identity/runInfo/commentList + EMPTY/newId/today
      doc.js                 parseDoc / normalize / serialize / serializeArchive（字段顺序）
      paths.js               location / resolveRoot / todoPath / archivePath / gitignore
      query.js               groupAndSort / dueState / numbered / resolveRef
      archive.js             archivedCopy / restoredCopy（归档快照与恢复）
      io.js                  readDoc / readArchive / writeDoc（CAS，expected 原文）
    ui/                      渲染层（零 IO，所有动作回调到 view）
      theme.js               配色/文案/时间格式化 + ICON 路径
      primitives.js          按钮、chip、pill、输入框外框
      chrome.js              头部与 claimed/pending 条
      filters.js             搜索栏与筛选弹层
      list.js                分组、行、新建按钮、多选条
      detail.js              展开详情：事实块、编辑面板、run 记账、评论
      shell.js               主体容器：新建视图、空态、错误条、body
    send/
      prefs.js               转出 src/prefs.js（保留原路径）
      compose.js             消息拼装 + 经 `hc send` / startAgent 投递
      dialog.js              发送对话框（overlay）
bin/todo                     CLI 启动器：realpath → cli.todo.cli.main
cli/todo/                    CLI 实现（Python 3 stdlib，与 src/store 同构）
  errors/schema/doc/query/paths/identity/io/render/templates/commands/cli
docs/                        protocol.md · architecture.md（本文）；schema.md 在 mods/todos/docs/
keys.json                    默认按键（global cmd-shift-t → tab.new mod todos）
RECIPE.md                    从零重建这个 mod 的任务书（Gallery 用）
scripts/                     install · uninstall · check-render · check-cli · check-parity · check-wiring
tests/                       fixture.json（字节基准）+ store.test.mjs（数据层单测）
```

依赖方向单向：`cli/todo` 与 `mods/todos/src/store` 互不引用；`mods/todos/src/ui` 只依赖 `src/paths`；
`mods/todos/src/main.js` 是唯一同时依赖 store + ui + send 的地方。

## 一次写入

```
用户动作 → mods/todos/src/main.js 的 action
  readTextFile(path)                 拿原文
  → parseDoc(原文)                   解析失败/版本不对：只显示错误条，禁写
  → 只应用自己那一处变更
  → serialize(doc)                  固定字段顺序，逐字节可复现
  → writeTextFile(path, next, 原文)  CAS：原文变了就失败
    失败 → 重读 → rebase → 重试（≤3 次）→ 仍失败显示冲突条，绝不静默覆盖
```

CLI 侧同样的语义，用 `fcntl.flock(<file>.lock)` 串行化，再 `os.replace` 原子替换；
两套实现由 `scripts/check-parity` 用同一份 `tests/fixture.json` 断言序列化逐字节一致。

## Herdr 的三条硬约束

1. **入口位置**：`mod.json` 没有 main 字段，加载器只读 mod 根的 `main.js`（所以它是薄转发）。
2. **资源路径是字面量**：`mods/todos/...` 会被 mod.clone / `install.sh --name` 改写；
   全仓只有 `mods/todos/src/paths.js` 里出现，改写一处即可。
3. **写只能在本机**：`writeTextFile` 没有远端参数，远程 space 上的面板只读。

## 门禁

| 命令 | 守什么 |
|---|---|
| `herdr-app check mods/todos` | mod 能被真实加载器加载并渲染 |
| `scripts/check-render` | 用 stub 的 herdr/gpui 跑：发送对话框 + 展开详情 + 历史视图/多选条 |
| `scripts/check-cli` | CLI 全链路：init/add/comment/archive/archived/restore/gc + 字段形状 |
| `scripts/check-parity` | 面板数据层与 CLI 序列化逐字节一致（唯一硬保证「两个写者不会互相改乱」） |
| `npm test` | 数据层语义单测（归一化、排序、编号、归档副本） |
