"""子命令实现：init/agents/git/list/add/status/rm/due/note/comment/archive/restore/archived/send。"""

import os
import subprocess
import sys

from .errors import TodoError
from .schema import ARCHIVE_KEYS, COMMENT_LIMIT, KEEP_DONE_DAYS, PRIORITIES, SENT_LIMIT, STATUSES, due_state, is_object, new_id, now_iso, text
from .doc import canonical
from .query import numbered_refs, ordered_with_refs, stale_archive_ids, stale_done_ids, surplus_archive_ids
from .paths import archive_path, find_todo_path, require_path
from .identity import collect_run, whoami
from .i18n import t
from .io import locked, locked_many, mutate, read_doc, write_doc
from .render import describe, emit_json, item_json, parse_due_arg, resolve_many
from . import i18n as _i18n
from .templates import protocol_heading, protocol_snippet, readme_template, write_gitignore

def cmd_agents(args):
    heading = protocol_heading(_i18n.LANG)
    snippet = protocol_snippet(_i18n.LANG)
    if not snippet:
        raise TodoError(t("协议片段缺失（README 模板里找不到「{heading}」）", heading=heading), 2)
    if not args.write:
        sys.stdout.write(snippet)
        return 0
    path = find_todo_path(os.getcwd(), include_missing=True)
    root = os.path.dirname(os.path.dirname(path))
    target = os.path.join(root, "AGENTS.md")
    existing = ""
    if os.path.isfile(target):
        try:
            with open(target, "r", encoding="utf-8") as stream:
                existing = stream.read()
        except OSError as error:
            raise TodoError(t("读取失败：{error}", error=error), 2)
    if heading in existing:
        print(t("{target} 已有「{heading}」段，未改动", target=target, heading=heading))
        return 0
    body = (existing.rstrip() + "\n\n" if existing.strip() else "") + snippet
    try:
        with open(target, "w", encoding="utf-8") as stream:
            stream.write(body)
    except OSError as error:
        raise TodoError(t("写入失败：{error}", error=error), 2)
    print(t("已追加协议片段：{target}", target=target))
    return 0

def cmd_init(args):
    path = find_todo_path(os.getcwd(), include_missing=True)
    root = os.path.dirname(os.path.dirname(path))
    with locked(path):
        if os.path.isfile(path):
            create = False
        else:
            doc = {"schema": 1, "project": os.path.basename(root.rstrip(os.sep)), "updated": now_iso(), "todos": []}
            write_doc(path, doc)
            create = True
    readme = os.path.join(os.path.dirname(path), "README.md")
    readme_created = False
    if not os.path.exists(readme):
        try:
            os.makedirs(os.path.dirname(readme), exist_ok=True)
            with open(readme, "w", encoding="utf-8") as stream:
                stream.write(readme_template(_i18n.LANG))
            readme_created = True
        except OSError as error:
            print(t("提示：README.md 写入失败（{error}）", error=error), file=sys.stderr)
    print((t("已创建 ") if create else t("已存在，未改动 ")) + path)
    if readme_created:
        print(t("已创建 {path}", path=readme))
    ignore = write_gitignore(path, bool(getattr(args, "git", False)))
    if ignore:
        print((t("已设为同步到 git（.herdr/ 可提交）：{path}", path=ignore) if getattr(args, "git", False)
           else t("默认不入库（.herdr/.gitignore 已写入）：{path}", path=ignore)))
    return 0

def cmd_git(args):
    path = require_path()
    ignore = write_gitignore(path, args.state == "on")
    if not ignore:
        return 2
    print(t("已设为同步到 git：{path}", path=ignore) if args.state == "on" else t("已设为不入库：{path}", path=ignore))
    return 0

def cmd_list(args):
    path = require_path()
    _source, doc = read_doc(path)
    wanted = args.status or []
    for status in wanted:
        if status not in STATUSES:
            raise TodoError(t("status 只能是 {names}：{status}", names="/".join(STATUSES), status=status), 1)
    due_filter = args.due
    if due_filter not in (None, "today", "overdue", "soon", "none"):
        raise TodoError(t("--due 只能是 today / overdue / soon / none"), 1)
    tags = [tag.strip() for tag in (args.tag or []) if tag.strip()]
    query = (args.search or "").strip().lower()

    def keep(item):
        if wanted and item.get("status") not in wanted:
            return False
        if tags and not set(tags) & set(item.get("tags") or []):
            return False
        if query and query not in f"{item.get('title', '')} {item.get('note') or ''}".lower():
            return False
        if not due_filter:
            return True
        state = due_state(item.get("due"))
        if due_filter == "none":
            return state is None
        return state == due_filter

    rows = [(ref, item) for ref, item in ordered_with_refs(doc["todos"]) if keep(item)]
    if args.json:
        emit_json({
            "schema": 1,
            "project": doc["project"],
            "updated": doc["updated"],
            "todos": [item_json(item, ref) for ref, item in rows],
        })
        return 0

    print(t("项目 {project} · {shown}/{total} 条 · 更新 {updated}", project=doc["project"] or t("（未命名）"),
            shown=len(rows), total=len(doc["todos"]), updated=doc["updated"]))
    if not rows:
        print(t("（没有匹配的待办）"))
        return 0
    current = None
    for ref, item in rows:
        if item["status"] != current:
            current = item["status"]
            count = sum(1 for _ref, other in rows if other["status"] == current)
            print(f"\n{current} · {count}")
        print(describe(item, ref))
    return 0

def cmd_add(args):
    title = " ".join(args.title).strip()
    if not title:
        raise TodoError(t("标题不能为空"), 1)
    priority = "p2"
    for candidate in PRIORITIES:
        if getattr(args, candidate):
            priority = candidate
            break
    due = parse_due_arg(args.due) if args.due is not None else None
    tags = [tag.strip() for tag in (args.tag or []) if tag.strip()]
    stamp = now_iso()
    entry = canonical(
        {
            "priority": priority,
            "due": due,
            "tags": tags,
            "note": args.note or "",
            "owner": args.owner,
        },
        title,
        "todo",
        stamp,
    )
    entry["id"] = new_id()
    entry["created"] = stamp
    entry["updated"] = stamp
    entry["created_by"] = whoami(getattr(args, "by", None))
    path = require_path()
    doc, _ = mutate(path, lambda current: (current["todos"].append(entry), []))
    ref = next(ref for ref, item in ordered_with_refs(doc["todos"]) if item["id"] == entry["id"])
    if args.json:
        emit_json({"ok": True, "path": path, "items": [item_json(entry, ref)]})
    else:
        print(t("已新增 {ref}  {title}  ({priority})", ref=ref, title=entry["title"], priority=entry["priority"]))
    return 0

def _set_status(path, refs, status, as_json, by=None, run=None):
    def change(doc):
        resolved = resolve_many(doc["todos"], refs)
        stamp = now_iso()
        for _ref, item in resolved:
            item["status"] = status
            if status == "done":
                item["done_at"] = stamp
                item["done_by"] = by
                item["doing_by"] = None
                item["run"] = run
            else:
                item["done_at"] = None
                item["done_by"] = None
                item["doing_by"] = by if status == "doing" else None
                item["run"] = None
            item["updated"] = stamp
        return resolved

    doc, touched = mutate(path, change)
    if as_json:
        emit_json({"ok": True, "path": path, "items": [item_json(item, ref) for ref, item in touched]})
    else:
        for ref, item in touched:
            print(t("{ref} → {status}  {title}", ref=ref, status=status, title=item["title"]))
    return 0

def cmd_status(args, status):
    path = require_path()
    by = whoami(getattr(args, "by", None))
    if status != "done":
        return _set_status(path, args.refs, status, args.json, by=by)
    root = os.path.dirname(os.path.dirname(path))
    run = collect_run(by, args, root)
    return _set_status(path, args.refs, status, args.json, by=by, run=run)

def cmd_rm(args):
    """`--hard` deletes for real; the default archives (undo with `todo restore`)."""
    if not args.hard:
        return cmd_archive(args)

    def change(doc):
        resolved = resolve_many(doc["todos"], args.refs)
        doomed = {id(item) for _ref, item in resolved}
        doc["todos"] = [item for item in doc["todos"] if id(item) not in doomed]
        return resolved

    path = require_path()
    _doc, removed = mutate(path, change)
    if args.json:
        emit_json({"ok": True, "path": path, "items": [item_json(item, ref) for ref, item in removed]})
    else:
        for ref, item in removed:
            print(t("已删除 {ref}  {title}", ref=ref, title=item["title"]))
    return 0

def cmd_due(args):
    value = parse_due_arg(args.value)

    def change(doc):
        resolved = resolve_many(doc["todos"], args.refs)
        stamp = now_iso()
        for _ref, item in resolved:
            item["due"] = value
            item["updated"] = stamp
        return resolved

    path = require_path()
    _doc, touched = mutate(path, change)
    if args.json:
        emit_json({"ok": True, "path": path, "items": [item_json(item, ref) for ref, item in touched]})
    else:
        for ref, item in touched:
            print(t("{ref} due → {value}  {title}", ref=ref, value=value or "none", title=item["title"]))
    return 0

def edited_fields(args):
    """Only the fields the caller passed; `--tag` replaces the whole tag set."""
    fields = {}
    if args.title is not None:
        title = args.title.strip()
        if not title:
            raise TodoError(t("标题不能为空"), 1)
        fields["title"] = title
    for priority in PRIORITIES:
        if getattr(args, priority):
            fields["priority"] = priority
            break
    if args.due is not None:
        fields["due"] = parse_due_arg(args.due)
    if args.tag is not None:
        fields["tags"] = [tag.strip() for tag in args.tag if tag.strip()]
    if args.owner is not None:
        fields["owner"] = args.owner.strip() or None
    return fields

def cmd_edit(args):
    """Rewrites the given fields only: `created`, `run`, `done_*` and comments stay."""
    fields = edited_fields(args)
    if not fields:
        raise TodoError(t("至少要改一个字段（--title / --p0..--p3 / --due / --tag / --owner）"), 1)

    def change(doc):
        resolved = resolve_many(doc["todos"], args.refs)
        stamp = now_iso()
        for _ref, item in resolved:
            item.update(fields)
            item["updated"] = stamp
        return resolved

    path = require_path()
    _doc, touched = mutate(path, change)
    if args.json:
        emit_json({"ok": True, "path": path, "items": [item_json(item, ref) for ref, item in touched]})
    else:
        for ref, item in touched:
            print(t("{ref} 已修改  {title}", ref=ref, title=item["title"]))
    return 0

def cmd_note(args):
    note = " ".join(args.text or [])

    def change(doc):
        resolved = resolve_many(doc["todos"], [args.ref])
        stamp = now_iso()
        for _ref, item in resolved:
            item["note"] = note
            item["updated"] = stamp
        return resolved

    path = require_path()
    _doc, touched = mutate(path, change)
    if args.json:
        emit_json({"ok": True, "path": path, "items": [item_json(item, ref) for ref, item in touched]})
    else:
        for ref, item in touched:
            print(t("{ref} note 已更新（{count} 字）  {title}", ref=ref, count=len(note), title=item["title"]))
    return 0

def cmd_comment(args):
    """Appends a comment; `--rm --index N` deletes the one at that position.

    An out-of-range index is a hard error here on purpose: the panel's deleteComment
    returns null and ignores it, the CLI must not report a deletion that never happened.
    """
    if args.rm or args.index is not None:
        if any(text.strip() for text in args.text or []):
            raise TodoError(t("--rm 不能再给评论文本"), 1)
        if not args.rm:
            raise TodoError(t("--index 只能配合 --rm 使用"), 1)
        if args.index is None:
            raise TodoError(t("--rm 需要 --index N（评论位置从 0 开始）"), 1)
        return remove_comment(args)
    body = " ".join(args.text or []).strip()
    if not body:
        raise TodoError(t("评论内容不能为空"), 1)
    by = whoami(getattr(args, "by", None))

    def change(doc):
        resolved = resolve_many(doc["todos"], [args.ref])
        stamp = now_iso()
        for _ref, item in resolved:
            records = [entry for entry in item.get("comments") or [] if is_object(entry)]
            records.append({"at": stamp, "by": by, "text": body})
            item["comments"] = records[-COMMENT_LIMIT:]
            item["updated"] = stamp
        return resolved

    path = require_path()
    _doc, touched = mutate(path, change)
    if args.json:
        emit_json({"ok": True, "path": path, "items": [item_json(item, ref) for ref, item in touched]})
    else:
        for ref, item in touched:
            print(t("{ref} 已追加评论（{count} 条）  {title}", ref=ref, count=len(item.get("comments") or []), title=item["title"]))
    return 0

def remove_comment(args):
    """Drops the comment at `args.index` (0-based) by its position in `comments`."""
    def change(doc):
        resolved = resolve_many(doc["todos"], [args.ref])
        stamp = now_iso()
        for _ref, item in resolved:
            comments = item.get("comments") or []
            if not 0 <= args.index < len(comments):
                raise TodoError(t("评论位置越界：{index}（当前 {count} 条，从 0 开始）",
                                  index=args.index, count=len(comments)), 1)
            item["comments"] = [entry for position, entry in enumerate(comments) if position != args.index]
            item["updated"] = stamp
        return resolved

    path = require_path()
    _doc, touched = mutate(path, change)
    if args.json:
        emit_json({"ok": True, "path": path, "items": [item_json(item, ref) for ref, item in touched]})
    else:
        for ref, item in touched:
            print(t("{ref} 已删除评论 {index}（剩 {count} 条）  {title}", ref=ref, index=args.index,
                    count=len(item.get("comments") or []), title=item["title"]))
    return 0

def move_items(todo_file, ids, direction, by):
    """Moves entries between `todos.json` and `archive.json`.

    The archive is written first, so a crash leaves a copy, never a lost entry;
    both locks are held in path order (no deadlock). Returns `[(ref, item)]`.
    """
    arch_file = archive_path(todo_file)
    stamp = now_iso()
    wanted = {item_id for item_id in ids if item_id}
    with locked_many([todo_file, arch_file]):
        _list_source, list_doc = read_doc(todo_file)
        if os.path.isfile(arch_file):
            _arch_source, arch_doc = read_doc(arch_file)
        else:
            arch_doc = {"schema": 1, "project": text(list_doc.get("project")), "updated": stamp, "todos": []}
        if direction == "archive":
            refs = numbered_refs(list_doc["todos"])
            moved = [(refs.get(item.get("id"), "#?"), item)
                     for item in list_doc["todos"] if item.get("id") in wanted]
            if not moved:
                raise TodoError(t("没有可归档的条目"), 1)
            present = {item.get("id") for item in arch_doc["todos"]}
            for _ref, item in moved:
                if item.get("id") in present:
                    continue
                copy = canonical(item, text(item.get("title")), item.get("status"), stamp)
                copy["updated"] = stamp
                copy["archived_at"] = stamp
                copy["archived_by"] = by
                copy["archived_from"] = item.get("status")
                arch_doc["todos"].append(copy)
            list_doc["todos"] = [item for item in list_doc["todos"] if item.get("id") not in wanted]
        else:
            refs = numbered_refs(arch_doc["todos"])
            moved = [(refs.get(item.get("id"), "#?"), item)
                     for item in arch_doc["todos"] if item.get("id") in wanted]
            if not moved:
                raise TodoError(t("归档里没有这些条目"), 1)
            present = {item.get("id") for item in list_doc["todos"]}
            for _ref, item in moved:
                if item.get("id") in present:
                    continue
                copy = canonical(item, text(item.get("title")), "todo", stamp)
                copy["updated"] = stamp
                copy["done_at"] = None
                copy["done_by"] = None
                copy["doing_by"] = None
                copy["archived_at"] = None
                copy["archived_by"] = None
                copy["archived_from"] = None
                list_doc["todos"].append(copy)
            arch_doc["todos"] = [item for item in arch_doc["todos"] if item.get("id") not in wanted]
        arch_doc["updated"] = stamp
        list_doc["updated"] = stamp
        write_doc(arch_file, arch_doc, ARCHIVE_KEYS)
        write_doc(todo_file, list_doc)
    return moved

def cmd_archive_add(args):
    """Writes a task that never entered `todos.json` straight into the archive."""
    title = " ".join(args.title).strip()
    if not title:
        raise TodoError(t("标题不能为空"), 1)
    priority = "p2"
    for candidate in PRIORITIES:
        if getattr(args, candidate):
            priority = candidate
            break
    tags = [tag.strip() for tag in (args.tag or []) if tag.strip()]
    by = whoami(getattr(args, "by", None))
    stamp = now_iso()
    todo_file = require_path()
    arch_file = archive_path(todo_file)
    day = stamp[:10]
    with locked(arch_file):
        if os.path.isfile(arch_file):
            _source, arch_doc = read_doc(arch_file)
        else:
            root = os.path.dirname(os.path.dirname(todo_file))
            arch_doc = {"schema": 1, "project": os.path.basename(root.rstrip(os.sep)), "updated": stamp, "todos": []}
        if not getattr(args, "force", False):
            for existing in arch_doc["todos"]:
                if existing.get("title") == title and text(existing.get("archived_at"))[:10] == day:
                    ref = numbered_refs(arch_doc["todos"]).get(existing.get("id"), "#?")
                    raise TodoError(t("归档里已有同名记录（{ref}）；加 --force 可再存一条", ref=ref), 1)
        entry = canonical(
            {"priority": priority, "tags": tags, "note": args.note or ""},
            title,
            "done",
            stamp,
        )
        entry["id"] = new_id()
        entry["created"] = stamp
        entry["updated"] = stamp
        entry["done_at"] = stamp
        entry["done_by"] = by
        entry["created_by"] = by
        entry["archived_at"] = stamp
        entry["archived_by"] = by
        entry["archived_from"] = "done"
        arch_doc["todos"].append(entry)
        arch_doc["updated"] = stamp
        write_doc(arch_file, arch_doc, ARCHIVE_KEYS)
        ref = numbered_refs(arch_doc["todos"]).get(entry["id"], "#?")
    if args.json:
        emit_json({"ok": True, "path": arch_file, "items": [item_json(entry, ref)]})
    else:
        print(t("已归档临时任务 {ref}  {title}", ref=ref, title=entry["title"]))
    return 0

def cmd_archive(args):
    path = require_path()
    _source, doc = read_doc(path)
    resolved = resolve_many(doc["todos"], args.refs)
    ids = [item.get("id") for _ref, item in resolved]
    touched = move_items(path, ids, "archive", whoami(getattr(args, "by", None)))
    if args.json:
        emit_json({"ok": True, "path": archive_path(path),
                   "items": [item_json(item, ref) for ref, item in touched]})
    else:
        for ref, item in touched:
            print(t("已归档 {ref}  {title}", ref=ref, title=item.get("title")))
    return 0

def cmd_restore(args):
    path = require_path()
    arch = archive_path(path)
    if not os.path.isfile(arch):
        raise TodoError(t("还没有归档文件（.herdr/archive.json）"), 1)
    _source, doc = read_doc(arch)
    resolved = resolve_many(doc["todos"], args.refs)
    ids = [item.get("id") for _ref, item in resolved]
    touched = move_items(path, ids, "restore", whoami(getattr(args, "by", None)))
    if args.json:
        emit_json({"ok": True, "path": path,
                   "items": [item_json(item, ref) for ref, item in touched]})
    else:
        for ref, item in touched:
            print(t("已恢复 {ref}  {title}  → todo", ref=ref, title=item.get("title")))
    return 0

def cmd_archived(args):
    path = require_path()
    arch = archive_path(path)
    reject_negative_pruning(args)
    wants_prune = args.prune is not None or args.keep is not None
    if wants_prune and not os.path.isfile(arch):
        raise TodoError(t("还没有归档文件（.herdr/archive.json）"), 1)
    removed = prune_archive(arch, args) if wants_prune else 0
    doc, refs, items = read_archive(arch)
    rows = [(refs.get(item.get("id"), "#?"), item) for item in items]
    if args.json:
        payload = {
            "schema": 1,
            "project": text(doc.get("project")),
            "updated": text(doc.get("updated")),
            "todos": [item_json(item, ref) for ref, item in rows],
        }
        if wants_prune:
            payload["removed"] = removed
        emit_json(payload)
        return 0
    if wants_prune:
        print(t("已从归档删除 {removed} 条", removed=removed))
    print(t("项目 {project} · 已归档 {count} 条", project=text(doc.get("project")) or t("（未命名）"), count=len(rows))
          + (f" · {t('更新')} {text(doc.get('updated'))}" if text(doc.get("updated")) else ""))
    if not rows:
        print(t("（还没有归档的待办）"))
        return 0
    for ref, item in rows:
        print(describe(item, ref))
    return 0

def read_archive(arch_file):
    """`(doc, refs, items)`: the archive newest-first, or an empty shell if absent."""
    if not os.path.isfile(arch_file):
        return {"project": "", "updated": "", "todos": []}, {}, []
    _source, doc = read_doc(arch_file)
    refs = numbered_refs(doc["todos"])
    items = sorted((item for item in doc["todos"] if is_object(item)),
                   key=lambda item: text(item.get("archived_at")), reverse=True)
    return doc, refs, items

def reject_negative_pruning(args):
    """`--prune -1` / `--keep -5` would compute a cutoff in the future and wipe the
    whole archive, so a negative count is an argument error rather than a no-op.
    """
    for flag in ("prune", "keep"):
        value = getattr(args, flag, None)
        if value is not None and value < 0:
            raise TodoError(t("--{flag} 不能是负数：{value}", flag=flag, value=value), 1)


def prune_archive(arch_file, args):
    """Removes archived entries by age (`--prune N` days) or count (`--keep N`).

    Reads once first: a `--prune 30` that has nothing to drop must not rewrite the
    file (a new `updated` alone would make the panel reload for nothing).
    """
    if not doomed_archive_ids(read_archive(arch_file)[0], args):
        return 0

    def change(doc):
        doomed = doomed_archive_ids(doc, args)
        doc["todos"] = [item for item in doc["todos"] if item.get("id") not in doomed]
        return len(doomed)

    _doc, removed = mutate(arch_file, change, ARCHIVE_KEYS)
    return removed

def doomed_archive_ids(doc, args):
    """Ids the caller asked to drop (`--prune` and `--keep` are exclusive)."""
    if args.prune is not None:
        return set(stale_archive_ids(doc["todos"], days=args.prune))
    return set(surplus_archive_ids(doc["todos"], args.keep))

def cmd_gc(args):
    """Moves done items older than `--days` (default KEEP_DONE_DAYS) to the archive."""
    path = require_path()
    days = getattr(args, "days", None) or KEEP_DONE_DAYS
    _source, doc = read_doc(path)
    ids = stale_done_ids(doc["todos"], days=days)
    if not ids:
        if args.json:
            emit_json({"ok": True, "path": path, "items": []})
        else:
            print(t("没有完成超过 {days} 天的条目", days=days))
        return 0
    touched = move_items(path, ids, "archive", whoami(getattr(args, "by", None)))
    if args.json:
        emit_json({"ok": True, "path": archive_path(path),
                   "items": [item_json(item, ref) for ref, item in touched]})
    else:
        print(t("已归档 {count} 条完成超过 {days} 天的条目", count=len(touched), days=days))
        for ref, item in touched:
            print(f"  {ref}  {item.get('title')}")
    return 0

def build_message(doc, rows):
    lines = [t("项目 {project} 的待办，请逐条处理或先给方案：", project=doc["project"] or t("（未命名）"))]
    for ref, item in rows:
        priority = item["priority"] or "p2"
        suffix = (t("（{priority}，截止 {due}）", priority=priority, due=item["due"]) if item.get("due")
                  else t("（{priority}）", priority=priority))
        lines.append(f"- [ ] {ref} {item['title']}{suffix}")
    lines.append(t("待办文件：.herdr/todos.json（也可用 `todo` 命令：list/start/done/block）。"))
    lines.append(t("完成后请把对应条目 status 改为 done。"))
    return "\n".join(lines) + "\n"

def cmd_send(args):
    path = require_path()
    _source, doc = read_doc(path)
    rows = resolve_many(doc["todos"], args.refs)
    message = build_message(doc, rows)
    if not args.to:
        sys.stdout.write(message)
        return 0
    try:
        result = subprocess.run(["hc", "send", args.to, message], capture_output=True, text=True)
    except FileNotFoundError:
        raise TodoError(t("找不到 hc 命令（herdr-core），消息未发送"), 1)
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip()
        raise TodoError(t("hc send 失败（退出码 {code}）：{detail}", code=result.returncode, detail=detail), 1)
    stamp = now_iso()

    def change(current):
        # Re-resolve inside the lock: the items mutated must be the ones written.
        resolved = resolve_many(current["todos"], args.refs)
        for _ref, item in resolved:
            records = [entry for entry in item.get("sent") or [] if is_object(entry)]
            records.append({"at": stamp, "to": args.to, "text": message})
            item["sent"] = records[-SENT_LIMIT:]
            item["updated"] = stamp
        return resolved

    mutate(path, change)
    print(t("已发送给 {to}（{count} 条）", to=args.to, count=len(rows)), file=sys.stderr)
    return 0
