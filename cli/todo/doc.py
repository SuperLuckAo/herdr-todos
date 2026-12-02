"""文档：canonical/normalize/parse_doc 与固定字段顺序的序列化（与 store.js 逐字节一致）。"""

import json

from .errors import TodoError
from .i18n import t
from .schema import ARCHIVE_KEYS, KEYS, PRIORITIES, SENT_LIMIT, STATUSES, comment_list, identity, is_object, new_id, now_iso, run_info, text, valid_due

def canonical(entry, title, status, now):
    created = text(entry.get("created")) or now
    tags = []
    if isinstance(entry.get("tags"), list):
        tags = [tag.strip() for tag in entry["tags"] if isinstance(tag, str) and tag.strip()]
    sent = []
    if isinstance(entry.get("sent"), list):
        kept = [item for item in entry["sent"] if is_object(item)][-SENT_LIMIT:]
        sent = [{"at": text(s.get("at")), "to": text(s.get("to")), "text": text(s.get("text"))} for s in kept]
    priority = entry.get("priority")
    return {
        "id": text(entry.get("id")) or new_id(),
        "title": title,
        "note": text(entry.get("note")),
        "status": status,
        "priority": priority if priority in PRIORITIES else "p2",
        "due": entry.get("due") if valid_due(entry.get("due")) else None,
        "tags": tags,
        "owner": entry.get("owner") if isinstance(entry.get("owner"), str) else None,
        "created": created,
        "updated": text(entry.get("updated")) or created,
        "done_at": entry.get("done_at") if isinstance(entry.get("done_at"), str) else None,
        "sent": sent,
        "created_by": identity(entry.get("created_by")),
        "done_by": identity(entry.get("done_by")),
        "doing_by": identity(entry.get("doing_by")),
        "run": run_info(entry.get("run")),
        "comments": comment_list(entry.get("comments")),
        # Only archive documents carry these; the list document drops them.
        "archived_at": entry.get("archived_at") if isinstance(entry.get("archived_at"), str) else None,
        "archived_by": identity(entry.get("archived_by")),
        "archived_from": entry.get("archived_from") if entry.get("archived_from") in STATUSES else None,
    }

def normalize(doc):
    """Fills defaults, drops entries without a title or with an unknown status."""
    source = doc if is_object(doc) else {}
    now = text(source.get("updated")) or now_iso()
    todos = []
    for entry in source.get("todos") or []:
        if not is_object(entry):
            continue
        title = text(entry.get("title")).strip()
        if not title:
            continue
        if entry.get("status") not in STATUSES:
            continue
        todos.append(canonical(entry, title, entry["status"], now))
    return {"schema": 1, "project": text(source.get("project")), "updated": now, "todos": todos}

def parse_doc(source):
    """Raises TodoError(code=2) on bad JSON, non-object top level, schema != 1."""
    try:
        parsed = json.loads(source)
    except json.JSONDecodeError as error:
        raise TodoError(t("JSON 非法：{error}", error=error), 2)
    if not is_object(parsed):
        raise TodoError(t("顶层不是 JSON 对象"), 2)
    if parsed.get("schema") != 1:
        found = t("缺失") if "schema" not in parsed else str(parsed.get("schema"))
        raise TodoError(t("schema 为 {found}，本 CLI 只认 schema 1（拒绝写回）", found=found), 2)
    return normalize(parsed)

def _pick(item, keys=None):
    out = {}
    for name in keys or KEYS:
        out[name] = item.get(name)
    out["note"] = text(out["note"])
    out["tags"] = [tag for tag in out["tags"] if isinstance(tag, str)] if isinstance(out["tags"], list) else []
    out["sent"] = [entry for entry in out["sent"] if is_object(entry)] if isinstance(out["sent"], list) else []
    out["due"] = out["due"] if valid_due(out["due"]) else None
    out["owner"] = out["owner"] if isinstance(out["owner"], str) else None
    out["done_at"] = out["done_at"] if isinstance(out["done_at"], str) else None
    if "archived_at" in out:
        out["archived_at"] = out["archived_at"] if isinstance(out["archived_at"], str) else None
        out["archived_by"] = identity(out["archived_by"])
        out["archived_from"] = out["archived_from"] if out["archived_from"] in STATUSES else None
    out["status"] = out["status"] if out["status"] in STATUSES else "todo"
    out["priority"] = out["priority"] if out["priority"] in PRIORITIES else "p2"
    for name in ("id", "title", "created", "updated"):
        out[name] = text(out[name])
    created_by = identity(item.get("created_by"))
    if created_by:
        out["created_by"] = created_by
    done_by = identity(item.get("done_by"))
    if done_by:
        out["done_by"] = done_by
    doing_by = identity(item.get("doing_by"))
    if doing_by:
        out["doing_by"] = doing_by
    run = run_info(item.get("run"))
    if run:
        out["run"] = run
    comments = comment_list(item.get("comments"))
    if comments:
        out["comments"] = comments
    return out

def serialize(doc, keys=None):
    """2-space indent, trailing newline, `todos` sorted by id — JS-identical."""
    source = doc if is_object(doc) else {}
    raw = source.get("todos")
    todos = [item for item in raw if is_object(item)] if isinstance(raw, list) else []
    todos.sort(key=lambda item: str(item.get("id") if item.get("id") is not None else ""))
    out = {
        "schema": 1,
        "project": text(source.get("project")),
        "updated": text(source.get("updated")) or now_iso(),
        "todos": [_pick(item, keys) for item in todos],
    }
    return json.dumps(out, ensure_ascii=False, indent=2) + "\n"

def serialize_archive(doc):
    """The `.herdr/archive.json` layout — same keys as `store.js` serializeArchive."""
    return serialize(doc, ARCHIVE_KEYS)
