"""查询：排序比较器、分组、编号引用、引用解析。"""

from datetime import datetime, timezone
from functools import cmp_to_key

from .schema import KEEP_DONE_DAYS, NUMBERED_RE, PRIORITIES, STATUSES, day_number, is_object, today

def _sort_key(item, reference):
    day = day_number(item.get("due"))
    priority = PRIORITIES.index(item["priority"]) if item.get("priority") in PRIORITIES else -1
    return (
        0 if (day is not None and reference is not None and day < reference) else 1,
        day if day is not None else 2 ** 53,
        max(0, priority),
    )

def _compare(a, b, reference):
    ka, kb = _sort_key(a, reference), _sort_key(b, reference)
    if ka[0] != kb[0]:
        return ka[0] - kb[0]
    if ka[1] != kb[1]:
        return -1 if ka[1] < kb[1] else 1
    if ka[2] != kb[2]:
        return ka[2] - kb[2]
    left, right = str(b.get("created") or ""), str(a.get("created") or "")
    return (left > right) - (left < right)

def group_and_sort(todos):
    """`[(status, items)]` in status order; inner order: overdue, due, priority, newest."""
    items = [item for item in todos if is_object(item)]
    reference = day_number(today())
    return [
        (status, sorted(
            [item for item in items if item.get("status") == status],
            key=cmp_to_key(lambda a, b: _compare(a, b, reference)),
        ))
        for status in STATUSES
    ]

def numbered_refs(todos):
    """Stable `#n` per todo: creation order over the whole document, so a number
    keeps naming the same todo while statuses, filters and sorting move."""
    items = [item for item in todos if is_object(item)]
    ordered = sorted(items, key=lambda item: (str(item.get("created") or ""), str(item.get("id") or "")))
    return {item.get("id"): f"#{index}" for index, item in enumerate(ordered, 1)}

def ordered_with_refs(todos):
    """Display order (group_and_sort) plus the stable `#n` each row carries."""
    refs = numbered_refs(todos)
    out = []
    for _status, items in group_and_sort(todos):
        for item in items:
            out.append((refs.get(item.get("id"), "#?"), item))
    return out

def parse_stamp(item, key):
    """`item[key]` as epoch seconds (ISO 8601 with `Z` or an offset), or None."""
    value = item.get(key) if is_object(item) else None
    if not isinstance(value, str):
        return None
    try:
        at = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        return None
    if at.tzinfo is None:
        at = at.replace(tzinfo=timezone.utc)
    return at.timestamp()

def stale_done_ids(todos, now=None, days=KEEP_DONE_DAYS):
    """Ids of done items whose `done_at` is older than `days`."""
    cutoff = (now or datetime.now(timezone.utc)).timestamp() - days * 86400
    out = []
    for item in todos or []:
        if not is_object(item) or item.get("status") != "done":
            continue
        stamp = parse_stamp(item, "done_at")
        if stamp is not None and stamp < cutoff:
            out.append(item.get("id"))
    return out

def stale_archive_ids(todos, now=None, days=KEEP_DONE_DAYS):
    """Ids of archived items whose `archived_at` is older than `days`."""
    cutoff = (now or datetime.now(timezone.utc)).timestamp() - days * 86400
    out = []
    for item in todos or []:
        stamp = parse_stamp(item, "archived_at")
        if stamp is not None and stamp < cutoff:
            out.append(item.get("id"))
    return out

def surplus_archive_ids(todos, keep):
    """Ids outside the newest `keep` archived items (by `archived_at`)."""
    items = [item for item in todos or [] if is_object(item)]
    items.sort(key=lambda item: parse_stamp(item, "archived_at") or 0, reverse=True)
    return [item.get("id") for item in items[max(keep, 0):]]

def resolve_ref(todos, ref):
    """`#3` / `3` / full id / unambiguous id prefix -> item, else None."""
    items = [item for item in todos if is_object(item)]
    wanted = str(ref if ref is not None else "").strip()
    if not wanted or not items:
        return None
    numbered = NUMBERED_RE.match(wanted)
    if numbered:
        wanted_ref = f"#{int(numbered.group(1))}"
        refs = numbered_refs(items)
        for item in items:
            if refs.get(item.get("id")) == wanted_ref:
                return item
        return None
    for item in items:
        if item.get("id") == wanted:
            return item
    matches = [item for item in items if isinstance(item.get("id"), str) and item["id"].startswith(wanted)]
    return matches[0] if len(matches) == 1 else None
