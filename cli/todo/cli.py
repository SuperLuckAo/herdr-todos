"""命令行入口：argparse 定义、退出码、把 `main()` 交给 bin/todo。"""

import argparse
import sys

from .errors import TodoError
from .i18n import CHOICES as LANG_CHOICES, prescan, set_lang, t
from .schema import PRIORITIES
from .commands import cmd_add, cmd_agents, cmd_archive, cmd_archive_add, cmd_archived, cmd_comment, cmd_due, cmd_edit, cmd_gc, cmd_git, cmd_init, cmd_list, cmd_note, cmd_restore, cmd_rm, cmd_send, cmd_status

def add_json_flag(parser):
    parser.add_argument("--json", action="store_true", help=t("机器可读输出"))

def add_by_flag(parser):
    parser.add_argument("--by", metavar="IDENTITY", help=t("操作人：me / agent:<名字>（默认按环境自动识别）"))

def add_run_flags(parser):
    parser.add_argument("--no-run", action="store_true", help=t("不采集 run（分支/commit/会话等）"))
    for name, help_text in (
        ("address", "$HC_TERMINAL_ID"),
        ("session", "$PI_SESSION_ID"),
        ("model", "$PI_MODEL"),
        ("provider", "$PI_PROVIDER"),
        ("cost", t("本次花费，只能显式传，无环境变量来源")),
        ("branch", t("分支名（默认取 git 当前分支）")),
        ("commit", t("提交（默认取 git 最近一次短哈希）")),
    ):
        parser.add_argument(f"--{name}", metavar="TEXT", help=t("覆盖 run.{name}（{hint}）", name=name, hint=help_text))

def build_parser():
    parser = argparse.ArgumentParser(
        prog="todo",
        description=t("项目待办 CLI（.herdr/todos.json, schema v1）"),
    )
    parser.add_argument("--lang", choices=list(LANG_CHOICES), help=t("输出语言（zh / en）"))
    sub = parser.add_subparsers(dest="command", metavar="<command>")

    init = sub.add_parser("init", help=t("创建 .herdr/todos.json（幂等）"))
    init.add_argument("--git", action="store_true", help=t("同步到 git（默认写入 .herdr/.gitignore 不入库）"))
    add_by_flag(init)
    init.set_defaults(func=cmd_init)

    git_cmd = sub.add_parser("git", help=t("切换是否入库（on / off）"))
    git_cmd.add_argument("state", choices=["on", "off"])
    git_cmd.set_defaults(func=cmd_git)

    listing = sub.add_parser("list", help=t("列出待办"))
    listing.add_argument("--status", action="append", metavar="STATUS", help=t("todo/doing/blocked/done，可重复"))
    listing.add_argument("--due", metavar="WHEN", help=t("today / overdue / soon / none"))
    listing.add_argument("--tag", action="append", metavar="TAG", help=t("标签，可重复（多标签命中任意一个即显示）"))
    listing.add_argument("--search", metavar="TEXT", help=t("在标题与备注里搜索（不分大小写）"))
    add_json_flag(listing)
    listing.set_defaults(func=cmd_list)

    add = sub.add_parser("add", help=t("新增待办"))
    add.add_argument("title", nargs="+", metavar=t("标题"))
    for priority in PRIORITIES:
        add.add_argument(f"--{priority}", action="store_true", help=t("优先级 {priority}", priority=priority))
    add.add_argument("--due", metavar="YYYY-MM-DD", help=t("截止日期"))
    add.add_argument("--tag", action="append", metavar="TAG", help=t("标签，可重复"))
    add.add_argument("--note", metavar="TEXT", help=t("备注"))
    add.add_argument("--owner", metavar="NAME", help=t("负责人/agent"))
    add_by_flag(add)
    add_json_flag(add)
    add.set_defaults(func=cmd_add)

    for name, status, text_help in (
        ("start", "doing", t("置为 doing")),
        ("done", "done", t("置为 done（写 done_at / done_by / run）")),
        ("block", "blocked", t("置为 blocked")),
        ("todo", "todo", t("退回 todo（清 done_at）")),
    ):
        status_parser = sub.add_parser(name, help=text_help)
        status_parser.add_argument("refs", nargs="+", metavar=t("序号|id"))
        add_by_flag(status_parser)
        if status == "done":
            add_run_flags(status_parser)
        add_json_flag(status_parser)
        status_parser.set_defaults(func=lambda args, s=status: cmd_status(args, s))

    remove = sub.add_parser("rm", help=t("删除待办（默认归档，加 --hard 才真删）"))
    remove.add_argument("refs", nargs="+", metavar=t("序号|id"))
    remove.add_argument("--hard", action="store_true", help=t("物理删除，不进归档"))
    add_by_flag(remove)
    add_json_flag(remove)
    remove.set_defaults(func=cmd_rm)

    due = sub.add_parser("due", help=t("设置/清除截止日期"))
    due.add_argument("refs", nargs="+", metavar=t("序号|id"))
    due.add_argument("value", metavar="YYYY-MM-DD|none")
    add_by_flag(due)
    add_json_flag(due)
    due.set_defaults(func=cmd_due)

    edit = sub.add_parser("edit", help=t("改标题 / 优先级 / 截止 / 标签 / 负责人"))
    edit.add_argument("refs", nargs="+", metavar=t("序号|id"))
    edit.add_argument("--title", metavar=t("标题"), help=t("新标题（含空格要加引号）"))
    priority_group = edit.add_mutually_exclusive_group()
    for priority in PRIORITIES:
        priority_group.add_argument(f"--{priority}", action="store_true", help=t("置为 {priority}", priority=priority))
    edit.add_argument("--due", metavar="YYYY-MM-DD|none", help=t("截止日期（none 清空）"))
    edit.add_argument("--tag", action="append", metavar="TAG",
                      help=t("标签：整组替换，可重复；--tag 空串清空"))
    edit.add_argument("--owner", metavar="NAME", help=t("负责人/agent（空串清空）"))
    add_by_flag(edit)
    add_json_flag(edit)
    edit.set_defaults(func=cmd_edit)

    note = sub.add_parser("note", help=t("设置备注（省略文本即清空）"))
    note.add_argument("ref", metavar=t("序号|id"))
    note.add_argument("text", nargs="*", metavar=t("文本"))
    add_by_flag(note)
    add_json_flag(note)
    note.set_defaults(func=cmd_note)

    comment = sub.add_parser("comment", help=t("追加一条评论（--rm 删一条）"))
    comment.add_argument("ref", metavar=t("序号|id"))
    comment.add_argument("text", nargs="*", metavar=t("文本"))
    comment.add_argument("--rm", action="store_true", help=t("按位置删除一条评论（需 --index）"))
    comment.add_argument("--index", type=int, metavar="N", help=t("评论位置，从 0 开始（配合 --rm）"))
    add_by_flag(comment)
    add_json_flag(comment)
    comment.set_defaults(func=cmd_comment)

    send = sub.add_parser("send", help=t("拼出/发送给 agent 的 markdown"))
    send.add_argument("refs", nargs="+", metavar=t("序号|id"))
    send.add_argument("--to", metavar="AGENT", help=t("交给 hc send <agent> <text>"))
    send.set_defaults(func=cmd_send)

    archive = sub.add_parser("archive", help=t("归档（移到 .herdr/archive.json，从列表移出）"))
    archive.add_argument("refs", nargs="+", metavar=t("序号|id"))
    add_by_flag(archive)
    add_json_flag(archive)
    archive.set_defaults(func=cmd_archive)

    archive_add = sub.add_parser("archive-add", help=t("把临时任务直接写入归档（从未进待办）"))
    archive_add.add_argument("title", nargs="+", metavar=t("标题"))
    for priority in PRIORITIES:
        archive_add.add_argument(f"--{priority}", action="store_true", help=t("优先级 {priority}", priority=priority))
    archive_add.add_argument("--note", metavar="TEXT", help=t("备注"))
    archive_add.add_argument("--tag", action="append", metavar="TAG", help=t("标签，可重复"))
    archive_add.add_argument("--force", action="store_true", help=t("同名记录已存在时仍再存一条"))
    add_by_flag(archive_add)
    add_json_flag(archive_add)
    archive_add.set_defaults(func=cmd_archive_add)

    restore = sub.add_parser("restore", help=t("把已归档条目恢复为待办"))
    restore.add_argument("refs", nargs="+", metavar=t("序号|id"))
    add_by_flag(restore)
    add_json_flag(restore)
    restore.set_defaults(func=cmd_restore)

    archived = sub.add_parser("archived", help=t("列出已归档条目（新归档在前）"))
    narrowing = archived.add_mutually_exclusive_group()
    narrowing.add_argument("--prune", type=int, metavar="N", help=t("删掉归档超过 N 天的条目"))
    narrowing.add_argument("--keep", type=int, metavar="N", help=t("只保留最近归档的 N 条，其余删除"))
    add_json_flag(archived)
    archived.set_defaults(func=cmd_archived)

    gc = sub.add_parser("gc", help=t("把完成超过 N 天的条目归档（默认 7 天）"))
    gc.add_argument("--days", type=int, metavar="N", help=t("完成超过 N 天即归档（默认 7）"))
    add_by_flag(gc)
    add_json_flag(gc)
    gc.set_defaults(func=cmd_gc)

    agents = sub.add_parser("agents", help=t("打印协议片段，--write 追加到项目 AGENTS.md"))
    agents.add_argument("--write", action="store_true", help=t("追加到项目根 AGENTS.md（已有该段则不改）"))
    agents.set_defaults(func=cmd_agents)

    return parser

def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    # Language first: even `--help` must come out in the requested language.
    set_lang(prescan(argv))
    parser = build_parser()
    args = parser.parse_args(argv)
    if not getattr(args, "func", None):
        parser.print_help(sys.stderr)
        return 1
    try:
        return args.func(args)
    except TodoError as error:
        print(f"todo: {error}", file=sys.stderr)
        return error.code
    except BrokenPipeError:
        return 0
    except KeyboardInterrupt:
        return 130
