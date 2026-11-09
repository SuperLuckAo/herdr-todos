"""子命令实现：init/agents/git/list/add/status/rm/due/note/comment/archive/restore/archived/send。"""

import os
import subprocess
import sys

from .errors import TodoError
from .schema import ARCHIVE_KEYS, COMMENT_LIMIT, PRIORITIES, SENT_LIMIT, STATUSES, due_state, is_object, new_id, now_iso, text
from .doc import canonical
from .query import numbered_refs, ordered_with_refs
from .paths import archive_path, find_todo_path, require_path
from .identity import collect_run, whoami
from .io import locked, locked_many, mutate, read_doc, write_doc
from .render import describe, emit_json, item_json, parse_due_arg, resolve_many
from .templates import README_TEMPLATE, protocol_snippet, write_gitignore

def cmd_agents(args):
    snippet = protocol_snippet()
    if not snippet:
        raise TodoError("协议片段缺失（README 模板里找不到「## 项目待办」）", 2)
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
            raise TodoError(f"读取失败：{error}", 2)
    if "## 项目待办" in existing:
        print(f"{target} 已有「## 项目待办」段，未改动")
        return 0
    body = (existing.rstrip() + "\n\n" if existing.strip() else "") + snippet
    try:
        with open(target, "w", encoding="utf-8") as stream:
            stream.write(body)
    except OSError as error:
        raise TodoError(f"写入失败：{error}", 2)
    print(f"已追加协议片段：{target}")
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
                stream.write(README_TEMPLATE)
            readme_created = True
        except OSError as error:
            print(f"提示：README.md 写入失败（{error}）", file=sys.stderr)
    print(("已创建 " if create else "已存在，未改动 ") + path)
    if readme_created:
        print(f"已创建 {readme}")
    ignore = write_gitignore(path, bool(getattr(args, "git", False)))
    if ignore:
        print(("已设为同步到 git（.herdr/ 可提交）：" if getattr(args, "git", False) else "默认不入库（.herdr/.gitignore 已写入）：") + ignore)
    return 0

def cmd_git(args):
    path = require_path()
    ignore = write_gitignore(path, args.state == "on")
    if not ignore:
        return 2
    print(("已设为同步到 git：" if args.state == "on" else "已设为不入库：") + ignore)
    return 0

def cmd_list(args):
    path = require_path()
    _source, doc = read_doc(path)
    wanted = args.status or []
    for status in wanted:
        if status not in STATUSES:
            raise TodoError(f"status 只能是 {'/'.join(STATUSES)}：{status}", 1)
    due_filter = args.due
    if due_filter not in (None, "today", "overdue", "soon", "none"):
        raise TodoError("--due 只能是 today / overdue / soon / none", 1)

    def keep(item):
        if wanted and item.get("status") not in wanted:
            return False
        if due_filter:
            state = due_state(item.get("due"))
            if due_filter == "none":
                return state is None
            return state == due_filter
        return True

    rows = [(ref, item) for ref, item in ordered_with_refs(doc["todos"]) if keep(item)]
    if args.json:
        emit_json({
            "schema": 1,
            "project": doc["project"],
            "updated": doc["updated"],
            "todos": [item_json(item, ref) for ref, item in rows],
        })
        return 0

    print(f"项目 {doc['project'] or '(未命名)'} · {len(rows)}/{len(doc['todos'])} 条 · 更新 {doc['updated']}")
    if not rows:
        print("（没有匹配的待办）")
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
        raise TodoError("标题不能为空", 1)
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
        print(f"已新增 {ref}  {entry['title']}  ({entry['priority']})")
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
            print(f"{ref} → {status}  {item['title']}")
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
            print(f"已删除 {ref}  {item['title']}")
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
            print(f"{ref} due → {value or 'none'}  {item['title']}")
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
            print(f"{ref} note 已更新（{len(note)} 字）  {item['title']}")
    return 0

def cmd_comment(args):
    body = " ".join(args.text or []).strip()
    if not body:
        raise TodoError("评论内容不能为空", 1)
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
            print(f"{ref} 已追加评论（{len(item.get('comments') or [])} 条）  {item['title']}")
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
                raise TodoError("没有可归档的条目", 1)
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
                raise TodoError("归档里没有这些条目", 1)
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
            print(f"已归档 {ref}  {item.get('title')}")
    return 0

def cmd_restore(args):
    path = require_path()
    arch = archive_path(path)
    if not os.path.isfile(arch):
        raise TodoError("还没有归档文件（.herdr/archive.json）", 1)
    _source, doc = read_doc(arch)
    resolved = resolve_many(doc["todos"], args.refs)
    ids = [item.get("id") for _ref, item in resolved]
    touched = move_items(path, ids, "restore", whoami(getattr(args, "by", None)))
    if args.json:
        emit_json({"ok": True, "path": path,
                   "items": [item_json(item, ref) for ref, item in touched]})
    else:
        for ref, item in touched:
            print(f"已恢复 {ref}  {item.get('title')}  → todo")
    return 0

def cmd_archived(args):
    path = require_path()
    arch = archive_path(path)
    if os.path.isfile(arch):
        _source, doc = read_doc(arch)
        refs = numbered_refs(doc["todos"])
        items = sorted((item for item in doc["todos"] if is_object(item)),
                      key=lambda item: text(item.get("archived_at")), reverse=True)
    else:
        doc, refs, items = {"project": "", "updated": "", "todos": []}, {}, []
    rows = [(refs.get(item.get("id"), "#?"), item) for item in items]
    if args.json:
        emit_json({
            "schema": 1,
            "project": text(doc.get("project")),
            "updated": text(doc.get("updated")),
            "todos": [item_json(item, ref) for ref, item in rows],
        })
        return 0
    print(f"项目 {text(doc.get('project')) or '(未命名)'} · 已归档 {len(rows)} 条" + (
        f" · 更新 {text(doc.get('updated'))}" if text(doc.get("updated")) else ""))
    if not rows:
        print("（还没有归档的待办）")
        return 0
    for ref, item in rows:
        print(describe(item, ref))
    return 0

def build_message(doc, rows):
    lines = [f"项目 {doc['project'] or '(未命名)'} 的待办，请逐条处理或先给方案："]
    for ref, item in rows:
        suffix = f"（{item['priority'] or 'p2'}，截止 {item['due']}）" if item.get("due") else f"（{item['priority'] or 'p2'}）"
        lines.append(f"- [ ] {ref} {item['title']}{suffix}")
    lines.append("待办文件：.herdr/todos.json（也可用 `todo` 命令：list/start/done/block）。")
    lines.append("完成后请把对应条目 status 改为 done。")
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
        raise TodoError("找不到 hc 命令（herdr-core），消息未发送", 1)
    if result.returncode != 0:
        detail = (result.stderr or result.stdout or "").strip()
        raise TodoError(f"hc send 失败（退出码 {result.returncode}）：{detail}", 1)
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
    print(f"已发送给 {args.to}（{len(rows)} 条）", file=sys.stderr)
    return 0
