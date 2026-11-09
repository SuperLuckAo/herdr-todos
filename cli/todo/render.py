"""输出：`--json` 形状与人类可读的一行描述。"""

import json

from .errors import TodoError
from .schema import KEYS, due_state, text, valid_due
from .query import ordered_with_refs, resolve_ref
from .identity import identity_short
from .i18n import t

def emit_json(payload):
    print(json.dumps(payload, ensure_ascii=False, indent=2))

def item_json(item, ref=None):
    out = {key: item.get(key) for key in KEYS}
    for key in ("created_by", "done_by", "doing_by", "run", "comments"):
        out[key] = item.get(key)
    for key in ("archived_at", "archived_by", "archived_from"):
        if item.get(key) is not None:
            out[key] = item[key]
    if ref is not None:
        out["ref"] = ref
    return out

def describe(item, ref):
    bits = [f"  {ref}  {item.get('title')}", f" ({item.get('priority') or 'p2'}"]
    if item.get("due"):
        bits.append(f"，{item['due']}")
    bits.append(")")
    tail = []
    state = due_state(item.get("due"))
    if state:
        tail.append(state)
    if item.get("tags"):
        tail.append(" ".join("#" + str(tag) for tag in item["tags"]))
    creator = identity_short(item.get("created_by"))
    if creator:
        tail.append(creator)
    finisher = identity_short(item.get("done_by"))
    if finisher:
        tail.append(t("{who} 完成", who=finisher))
    run = item.get("run") or {}
    branch, commit = text(run.get("branch")), text(run.get("commit"))
    if branch or commit:
        tail.append(f"{branch}@{commit}" if branch and commit else (branch or commit))
    archived = text(item.get("archived_at"))
    if archived:
        who = identity_short(item.get("archived_by"))
        tail.append(t("已归档 {at}{who}", at=archived[:16].replace("T", " "), who=f" · {who}" if who else ""))
    line = "".join(bits)
    if tail:
        line += "  " + " · ".join(tail)
    return line

def resolve_many(todos, refs):
    """Resolve all refs up front (numbers are captured before any mutation)."""
    refmap = {id(item): ref for ref, item in ordered_with_refs(todos)}
    resolved = []
    for ref in refs:
        item = resolve_ref(todos, ref)
        if item is None:
            raise TodoError(
                t("找不到条目：{ref}（可用序号 #3、完整 id 或唯一的 id 前缀）", ref=ref),
                1,
            )
        resolved.append((refmap.get(id(item), ref), item))
    return resolved

def parse_due_arg(value):
    """`YYYY-MM-DD` -> that date; none/clear/- -> None. Raises on garbage."""
    lowered = str(value).strip().lower()
    if lowered in ("none", "null", "clear", "-", ""):
        return None
    if not valid_due(lowered):
        raise TodoError(t("日期必须是 YYYY-MM-DD 或 none：{value}", value=value), 1)
    return lowered
