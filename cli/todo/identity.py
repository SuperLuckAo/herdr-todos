"""身份与 run 记账：谁是 me/agent、git 分支与提交、成本字段。"""

import os
import re
import subprocess

from .errors import TodoError
from .i18n import t
from .schema import identity, run_info, text

AGENT_MARKERS = ("PI_SESSION_ID", "PI_CODING_AGENT", "CLAUDECODE", "CODEX_SANDBOX", "CURSOR_TRACE_ID", "OPENCODE")

def agent_name():
    """A short name for the agent running this command. `PI_CODING_AGENT` is only a
    flag in some installs (it reads `true`), so fall back to the program name."""
    raw = re.sub(r"[^a-z0-9_-]", "", text(os.environ.get("PI_CODING_AGENT")).strip().lower())[:32]
    if raw in ("", "true", "false", "1", "0", "yes", "no"):
        raw = ""
    if not raw:
        raw = "pi" if os.environ.get("PI_SESSION_ID") else "agent"
    return raw

def whoami(override=None):
    """`me` when a person runs it, `agent:<name>` inside an agent; `--by` always wins.

    `HC_TERMINAL_ID` alone is not evidence of an agent: a person typing in a Herdr
    pane has it too. Only an agent-owned marker counts.
    """
    if override is not None:
        value = identity(override)
        if value is None:
            raise TodoError(t("--by 只能是 me 或 agent:<名字>（名字限 [a-z0-9_-]{1,32}）"), 1)
        return value
    if any(os.environ.get(marker) for marker in AGENT_MARKERS):
        return f"agent:{agent_name()}"
    return "me"

def identity_short(value):
    """`me` / `agent:pi` -> `me` / `pi`, for the one-line list marker."""
    if value == "me":
        return "me"
    if isinstance(value, str) and value.startswith("agent:"):
        return value[len("agent:"):]
    return ""

def git_value(cwd, arguments):
    """`git ...` stdout, or `""` when git is missing / not a repo (never raises)."""
    try:
        result = subprocess.run(
            ["git", *arguments], cwd=cwd, capture_output=True, text=True, timeout=10,
        )
    except (OSError, subprocess.SubprocessError):
        return ""
    if result.returncode != 0:
        return ""
    return result.stdout.strip()

def collect_run(by, args, root):
    """Run info for `done`: agent from `done_by`, the rest from env/git/flags.

    `--no-run` skips it; `--address/--session/--model/--provider/--cost/--branch/
    --commit` override each part. `cost` has no env source, only `--cost`.
    """
    if getattr(args, "no_run", False):
        return None
    values = {"agent": ""}
    if isinstance(by, str) and by.startswith("agent:"):
        values["agent"] = by[len("agent:"):]
    values["address"] = os.environ.get("HC_TERMINAL_ID", "")
    values["session"] = os.environ.get("PI_SESSION_ID", "")
    values["model"] = os.environ.get("PI_MODEL", "")
    values["provider"] = os.environ.get("PI_PROVIDER", "")
    values["cost"] = ""
    for name in ("address", "session", "model", "provider", "cost"):
        override = getattr(args, name, None)
        if override is not None:
            values[name] = override
    branch = getattr(args, "branch", None)
    values["branch"] = branch if branch is not None else git_value(root, ["rev-parse", "--abbrev-ref", "HEAD"])
    commit = getattr(args, "commit", None)
    values["commit"] = commit if commit is not None else git_value(root, ["log", "-1", "--format=%h"])
    return run_info(values)
