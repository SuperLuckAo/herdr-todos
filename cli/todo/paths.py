"""位置：git 顶层、`.herdr` 三条路径、找文件、拒绝写不可信文档。"""

import os
import subprocess

from .errors import TodoError
from .i18n import t

TODOS_REL = os.path.join(".herdr", "todos.json")

ARCHIVE_REL = os.path.join(".herdr", "archive.json")

README_REL = os.path.join(".herdr", "README.md")

def git_toplevel(cwd):
    try:
        result = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"],
            cwd=cwd, capture_output=True, text=True, timeout=10,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return None
    top = result.stdout.strip()
    return top or None

def find_todo_path(cwd, include_missing=False):
    """The project's `.herdr/todos.json`, resolved the same way the panel does.

    The git top level wins, so a subdirectory and the panel never disagree; outside
    a repository the nearest `.herdr` wins, searching no higher than `$HOME` (a
    stray `~/.herdr` must not swallow every project's todos).

    With `include_missing` the candidate is returned even when the file does not
    exist yet (used by `init`); otherwise None when nothing exists.
    """
    start = os.path.abspath(cwd)
    top = git_toplevel(start)
    if top:
        candidate = os.path.join(top, TODOS_REL)
        if os.path.isfile(candidate) or include_missing:
            return candidate
    home = os.path.abspath(os.path.expanduser("~"))
    current = start
    while True:
        candidate = os.path.join(current, TODOS_REL)
        if os.path.isfile(candidate):
            return candidate
        parent = os.path.dirname(current)
        if parent == current or current == home:
            break
        current = parent
    if top:
        return None
    return os.path.join(start, TODOS_REL) if include_missing else None

def require_path(cwd=None):
    path = find_todo_path(cwd or os.getcwd())
    if path is None:
        raise TodoError(
            t("找不到待办文件（已从当前目录向上查找，并尝试 git 顶层）\n"
              "先执行：todo init"),
            2,
        )
    return path

def archive_path(todo_file):
    """`.herdr/archive.json` beside the list: archived entries never grow the
    file the panel reads on every refresh."""
    return os.path.join(os.path.dirname(todo_file), "archive.json")
