"""CLI 输出语言：`--lang` > `TODO_LANG` > `LC_ALL`/`LANG`；`zh*` → 中文，其余英文，兜底中文。

词表与面板（src/i18n/en.js）同思路：以中文原文为键，英文为值，缺条目回落中文。
只翻译给人看的文案；`--json` 字段、文件序列化与 schema 常量一律不经过这里。
"""

import os

CHOICES = ("zh", "en")

LANG = "zh"

EN = {
    # cli.py: 帮助
    "机器可读输出": "machine-readable output",
    "操作人：me / agent:<名字>（默认按环境自动识别）": "actor: me / agent:<name> (auto-detected by default)",
    "不采集 run（分支/commit/会话等）": "do not collect run info (branch/commit/session…)",
    "本次花费，只能显式传，无环境变量来源": "cost of this run; explicit only, no env source",
    "分支名（默认取 git 当前分支）": "branch name (defaults to the git branch)",
    "提交（默认取 git 最近一次短哈希）": "commit (defaults to the latest short hash)",
    "覆盖 run.{name}（{hint}）": "override run.{name} ({hint})",
    "项目待办 CLI（.herdr/todos.json, schema v1）": "project todo CLI (.herdr/todos.json, schema v1)",
    "输出语言（zh / en）": "output language (zh / en)",
    "创建 .herdr/todos.json（幂等）": "create .herdr/todos.json (idempotent)",
    "同步到 git（默认写入 .herdr/.gitignore 不入库）": "sync to git (by default .herdr/.gitignore keeps it out)",
    "切换是否入库（on / off）": "toggle git tracking (on / off)",
    "列出待办": "list todos",
    "todo/doing/blocked/done，可重复": "todo/doing/blocked/done, repeatable",
    "新增待办": "add a todo",
    "优先级 {priority}": "priority {priority}",
    "截止日期": "due date",
    "标签，可重复": "tag, repeatable",
    "备注": "note",
    "负责人/agent": "owner/agent",
    "置为 doing": "set to doing",
    "置为 done（写 done_at / done_by / run）": "set to done (writes done_at / done_by / run)",
    "置为 blocked": "set to blocked",
    "退回 todo（清 done_at）": "back to todo (clears done_at)",
    "删除待办": "delete todos",
    "设置/清除截止日期": "set/clear a due date",
    "设置备注（省略文本即清空）": "set the note (omit text to clear)",
    "追加一条评论": "append a comment",
    "拼出/发送给 agent 的 markdown": "compose/send the markdown for an agent",
    "交给 hc send <agent> <text>": "hand off via hc send <agent> <text>",
    "归档（移到 .herdr/archive.json，从列表移出）": "archive (move to .herdr/archive.json)",
    "把已归档条目恢复为待办": "restore archived items to the backlog",
    "列出已归档条目（新归档在前）": "list archived items (newest first)",
    "把完成超过 N 天的条目归档（默认 7 天）": "archive items done more than N days ago (default 7)",
    "完成超过 N 天即归档（默认 7）": "archive once done more than N days (default 7)",
    "打印协议片段，--write 追加到项目 AGENTS.md": "print the protocol snippet; --write appends it to AGENTS.md",
    "追加到项目根 AGENTS.md（已有该段则不改）": "append to the project AGENTS.md (skipped when present)",

    # cli.py: main
    "项目待办": "Project todos",
    "提示：": "note: ",
    "（没有匹配的待办）": "(no matching todos)",
    "（还没有归档的待办）": "(nothing archived yet)",
    "（未命名）": "(unnamed)",
    "条": "items",
    "更新": "updated",
    "已归档": "archived",
    "已发送": "sent",

    # commands.py
    "协议片段缺失（README 模板里找不到「## 项目待办」）": "protocol snippet missing (no \"## 项目待办\" in the README template)",
    "读取失败：{error}": "read failed: {error}",
    "{target} 已有「## 项目待办」段，未改动": "{target} already has a \"## 项目待办\" section; left as is",
    "写入失败：{error}": "write failed: {error}",
    "已追加协议片段：{target}": "protocol snippet appended: {target}",
    "提示：README.md 写入失败（{error}）": "note: could not write README.md ({error})",
    "已创建 ": "created ",
    "已存在，未改动 ": "already exists, unchanged ",
    "已创建 {path}": "created {path}",
    "已设为同步到 git（.herdr/ 可提交）：{path}": "now tracked in git (.herdr/ is committable): {path}",
    "默认不入库（.herdr/.gitignore 已写入）：{path}": "ignored by default (.herdr/.gitignore written): {path}",
    "已设为同步到 git：{path}": "now tracked in git: {path}",
    "已设为不入库：{path}": "now ignored by git: {path}",
    "status 只能是 {names}：{status}": "status must be one of {names}: {status}",
    "--due 只能是 today / overdue / soon / none": "--due must be today / overdue / soon / none",
    "项目 {project} · {shown}/{total} 条 · 更新 {updated}": "project {project} · {shown}/{total} items · updated {updated}",
    "标题不能为空": "title cannot be empty",
    "已新增 {ref}  {title}  ({priority})": "added {ref}  {title}  ({priority})",
    "{ref} → {status}  {title}": "{ref} → {status}  {title}",
    "已删除 {ref}  {title}": "removed {ref}  {title}",
    "{ref} due → {value}  {title}": "{ref} due → {value}  {title}",
    "{ref} note 已更新（{count} 字）  {title}": "{ref} note updated ({count} chars)  {title}",
    "评论内容不能为空": "comment cannot be empty",
    "{ref} 已追加评论（{count} 条）  {title}": "{ref} comment appended ({count} total)  {title}",
    "没有可归档的条目": "nothing to archive",
    "归档里没有这些条目": "no such archived items",
    "已归档 {ref}  {title}": "archived {ref}  {title}",
    "还没有归档文件（.herdr/archive.json）": "no archive file yet (.herdr/archive.json)",
    "已恢复 {ref}  {title}  → todo": "restored {ref}  {title}  → todo",
    "项目 {project} · 已归档 {count} 条": "project {project} · {count} archived",
    "没有完成超过 {days} 天的条目": "nothing was done more than {days} days ago",
    "已归档 {count} 条完成超过 {days} 天的条目": "archived {count} items done more than {days} days ago",
    "找不到 hc 命令（herdr-core），消息未发送": "hc not found (herdr-core); message not sent",
    "hc send 失败（退出码 {code}）：{detail}": "hc send failed (exit {code}): {detail}",
    "已发送给 {to}（{count} 条）": "sent to {to} ({count} items)",

    "把临时任务直接写入归档（从未进待办）": "add an ad-hoc task straight to the archive (never in the backlog)",
    "同名记录已存在时仍再存一条": "add another even when the same title is archived today",

    "先执行 todo init（还没有 .herdr/todos.json）": "run `todo init` first (no .herdr/todos.json yet)",
    "已归档临时任务 {ref}  {title}": "archived ad-hoc task {ref}  {title}",
    "归档里已有同名记录（{ref}）；加 --force 可再存一条": "the archive already has that title ({ref}); use --force to add another",

    # render.py
    "{who} 完成": "done by {who}",
    "已归档 {at}{who}": "archived {at}{who}",
    "找不到条目：{ref}（可用序号 #3、完整 id 或唯一的 id 前缀）": "item not found: {ref} (use #3, a full id, or a unique id prefix)",
    "日期必须是 YYYY-MM-DD 或 none：{value}": "date must be YYYY-MM-DD or none: {value}",

    # io.py / paths.py / doc.py / identity.py
    "没有待办文件：{path}\n先执行：todo init": "no todo file: {path}\nrun: todo init",
    "待写入内容不是合法 JSON，已放弃：{error}": "refusing to write invalid JSON: {error}",
    "找不到待办文件（已从当前目录向上查找，并尝试 git 顶层）\n先执行：todo init":
        "todo file not found (searched upward from the current directory and the git root)\nrun: todo init",
    "JSON 非法：{error}": "invalid JSON: {error}",
    "顶层不是 JSON 对象": "top level is not a JSON object",
    "缺失": "missing",
    "schema 为 {found}，本 CLI 只认 schema 1（拒绝写回）": "schema is {found}; this CLI only accepts schema 1 (refusing to write)",
    "--by 只能是 me 或 agent:<名字>（名字限 [a-z0-9_-]{1,32}）":
        "--by must be me or agent:<name> (name limited to [a-z0-9_-]{1,32})",
}


def resolve(value=None):
    """The language for this call: first non-empty of value / env vars wins."""
    for candidate in (value, os.environ.get("TODO_LANG"), os.environ.get("LC_ALL"), os.environ.get("LANG")):
        if candidate:
            return "zh" if str(candidate).lower().startswith("zh") else "en"
    return "zh"


def set_lang(value=None):
    global LANG
    LANG = resolve(value)
    return LANG


def prescan(argv):
    """`--lang en` / `--lang=en` from argv, so help texts are already translated."""
    for index, arg in enumerate(argv):
        if arg == "--lang" and index + 1 < len(argv):
            return argv[index + 1]
        if arg.startswith("--lang="):
            return arg.split("=", 1)[1]
    return None


def t(source, **params):
    body = EN.get(source, source) if LANG == "en" else source
    return body.format(**params) if params else body
