"""schema v1 常量与纯函数：状态、优先级、字段顺序、身份、run 记账、评论、到期。"""

from datetime import date, datetime, timezone
import random
import re
import time

STATUSES = ["todo", "doing", "blocked", "done"]

PRIORITIES = ["p0", "p1", "p2", "p3"]

# Fixed key order — this is what makes two documents comparable as strings.
KEYS = [
    "id", "title", "note", "status", "priority", "due", "tags", "owner",
    "created", "updated", "done_at", "sent",
]

# Archive documents carry the same keys plus the archive stamp (`store.js` agrees).
ARCHIVE_KEYS = KEYS + ["archived_at", "archived_by", "archived_from"]

DUE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

IDENTITY_RE = re.compile(r"^(?:me|agent:[a-z0-9_-]{1,32})$")

RUN_KEYS = ["agent", "address", "session", "model", "provider", "cost", "branch", "commit"]

COMMENT_LIMIT = 50

# Done items older than this many days are swept into `archive.json`, so
# `todos.json` stays the size of the work that is still open.
KEEP_DONE_DAYS = 7

NUMBERED_RE = re.compile(r"^#?(\d+)$")

SENT_LIMIT = 5

def text(value, fallback=""):
    return value if isinstance(value, str) else fallback

def is_object(value):
    return isinstance(value, dict)

def now_iso():
    """Same shape as JS `new Date().toISOString()`: UTC, ms, `Z`."""
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")

def today():
    return date.today().isoformat()

def _base36(number):
    digits = "0123456789abcdefghijklmnopqrstuvwxyz"
    number = int(number)
    if number <= 0:
        return "0"
    out = ""
    while number:
        out = digits[number % 36] + out
        number //= 36
    return out

def new_id():
    """`t-` + base36 milliseconds + 2 random base36 digits."""
    stamp = _base36(int(time.time() * 1000))
    suffix = _base36(random.randrange(36 * 36)).rjust(2, "0")
    return f"t-{stamp}{suffix}"

def day_number(value):
    """`YYYY-MM-DD` -> days since epoch (local calendar, no timezone math)."""
    if not isinstance(value, str) or not DUE_RE.match(value):
        return None
    try:
        year, month, day = (int(part) for part in value.split("-"))
        return (date(year, month, day) - date(1970, 1, 1)).days
    except ValueError:
        return None

def valid_due(value):
    return day_number(value) is not None

def identity(value):
    """`me` / `agent:<name>`, anything else None (same regex as store.js)."""
    return value if isinstance(value, str) and IDENTITY_RE.match(value) else None

def run_info(value):
    """Only the 8 known run keys, strings, trimmed; empty dropped; all-empty -> None."""
    if not is_object(value):
        return None
    out = {}
    for name in RUN_KEYS:
        entry = text(value.get(name)).strip()
        if entry:
            out[name] = entry
    return out or None

def comment_list(value):
    """Non-empty-text comments in insertion order, newest 50 (drops oldest)."""
    if not isinstance(value, list):
        return []
    out = []
    for item in value:
        if not is_object(item):
            continue
        body = text(item.get("text"))
        if not body.strip():
            continue
        out.append({"at": text(item.get("at")), "by": identity(item.get("by")), "text": body})
    return out[-COMMENT_LIMIT:] if len(out) > COMMENT_LIMIT else out

def due_state(due, today_arg=None):
    """`overdue` | `today` | `soon` | None, like store.js `dueState`."""
    day = day_number(due)
    if day is None:
        return None
    reference = day_number(today_arg)
    if reference is None:
        reference = day_number(today())
    if reference is None:
        return None
    if day < reference:
        return "overdue"
    if day == reference:
        return "today"
    if day - reference <= 3:
        return "soon"
    return None
