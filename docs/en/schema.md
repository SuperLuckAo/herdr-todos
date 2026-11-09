# `.herdr/todos.json` — schema v1

Directory layout and layers: [architecture.md](architecture.md).

Single source of truth: a project's **unarchived** todos live only in `todos.json`; archived entries live next to it in
`archive.json` (see “Archive”). Do **not** keep a second markdown copy in the repository.
Path = `<git rev-parse --show-toplevel, else cwd>/.herdr/todos.json`; the git top level keeps subfolder spaces on the
same list, non-git directories fall back to cwd.

## Document

| Field | Type | Required | Meaning |
|---|---|---|---|
| `schema` | `number` | yes | Always `1`. Missing or `> 1` is unreadable: the UI goes read-only with an error bar and **never writes back**. |
| `project` | `string` | yes | Project name, initialized from the repository directory name. Missing → `""`. |
| `updated` | `string` ISO 8601 | yes | Last write time. Missing → now. |
| `todos` | `Todo[]` | yes | Entries, serialized sorted by `id`. Invalid elements are dropped. |

## Entry `Todo`

| Field | Type | Optional | Meaning |
|---|---|---|---|
| `id` | `string` | required (auto-generated when missing) | `t-` + base36 ms timestamp + 2 random base36 chars, e.g. `t-m3k9x1a7`. No counter, so there is no uniqueness race; people refer to rows as `#3`. |
| `title` | `string` | required | One-line title. **Empty after trimming → the whole entry is dropped.** |
| `note` | `string` | optional, `""` | Notes / multi-line detail. |
| `status` | `"todo" \| "doing" \| "blocked" \| "done"` | required | See “Status set”. **Invalid values drop the entry.** |
| `priority` | `"p0" \| "p1" \| "p2" \| "p3"` | optional, `p2` | Used for sorting and the left color bar only. |
| `due` | `string` `YYYY-MM-DD` | optional, `null` | Local date, no time (no timezone ambiguity). Anything not matching `/^\d{4}-\d{2}-\d{2}$/` becomes `null`. |
| `tags` | `string[]` | optional, `[]` | Free tags; trimmed, empty strings dropped. |
| `owner` | `string \| null` | optional, `null` | Responsible agent / person. Display only. |
| `created` | ISO 8601 `string` | required (missing → now) | Creation time. |
| `updated` | ISO 8601 `string` | required (missing → `created`) | Last change to this entry. |
| `done_at` | `string \| null` | optional, `null` | When it became `done`; cleared when leaving `done`. |
| `sent` | `{at,to,text}[]` | optional, `[]` | Last 5 “sent to an agent” records; append-only, truncated. |
| `created_by` | `"me" \| "agent:<name>" \| null` | optional | Creator; `todo add` writes it. |
| `done_by` | `"me" \| "agent:<name>" \| null` | optional | Finisher; `todo done` writes it, cleared with `done_at`. |
| `doing_by` | `"me" \| "agent:<name>" \| null` | optional | Who is working on it; cleared when leaving `doing`. |
| `run` | `{agent,address,session,model,provider,cost,branch,commit} \| null` | optional | Run info at completion; `todo done` collects it — **never hand-write it**. |
| `comments` | `{at,by,text}[]` | optional | Comments in **insertion order**, empty texts dropped, newest 50 kept; `todo comment` appends. |
| `archived_at` | ISO 8601 `string` | archive only | Archive time; the archive view sorts by it. |
| `archived_by` | `"me" \| "agent:<name>" \| null` | archive only | Who archived it. |
| `archived_from` | `"todo" \| "doing" \| "blocked" \| "done" \| null` | archive only | Status before archiving, display only; restoring always returns to `todo`. |

Optional empty values (**null / empty array / empty object**) are never written, keeping files clean and diffs small;
schema stays `1` (old files simply omit them). The three archive keys appear only in `archive.json`; `todos.json`
drops them on write, and both implementations serialize byte for byte identically.

## Archive (`.herdr/archive.json`)

- Same document shape as `todos.json` (`schema: 1` / `project` / `updated` / `todos[]`), each entry additionally
  carrying `archived_at` / `archived_by` / `archived_from`.
- **Why a second file**: the panel re-reads `todos.json` every 5 seconds; history stays off that hot path and is read
  only for the Archive view or `todo archived/restore/archive/gc`.
- **Auto-archive**: items `done` for more than `KEEP_DONE_DAYS` (7 by default) move silently when the panel sees a
  document change; the CLI does the same via `todo gc [--days N]`.
- **Archive view**: the header History button buckets by `archived_at` (today / yesterday / this week / earlier);
  rows reuse the done-item UI; the entry itself is read-only, but it can be sent to an agent and deleted.
- **Write order**: archive first, then the backlog (CAS / lock per file). A crash leaves at most a duplicate copy,
  never a lost entry; de-duplicated by `id`, retries are idempotent.
- **Ad-hoc tasks**: `todo archive-add "title"` records work that never entered the backlog (`status: done` plus the
  archive stamp, `todos.json` untouched).
- **Read-only fields**: archived items cannot change status/note/priority; sending to an agent and deleting the archive entry are allowed; `restore` brings it back.
- **Restore**: back to `todos.json` as `status: todo`, clearing `done_at` / `done_by` / `doing_by` and the archive
  keys while keeping `id`, `created`, `comments` and `run` history.
- Missing archive file = nothing archived; a corrupt one shows an error bar in the archive view only.

## Identity and run collection

- Only two identities: `me` (a person in a terminal) and `agent:<name>` (`[a-z0-9_-]{1,32}`); anything else is `null`.
- `todo` resolves `whoami()`: `HC_TERMINAL_ID` or `PI_SESSION_ID` set → `agent:<PI_CODING_AGENT or agent>`; else `me`.
  Every write command accepts `--by me|agent:<name>`.
- `run` is collected on `todo done`: `agent` (from `done_by`), `address` = `$HC_TERMINAL_ID`, `session` =
  `$PI_SESSION_ID`, `model` = `$PI_MODEL`, `provider` = `$PI_PROVIDER`, `branch`/`commit` from git (silently empty when
  unavailable); `cost` has no env source and must be passed explicitly. All can be overridden with
  `--address/--session/--model/--provider/--cost/--branch/--commit`; `--no-run` skips the block.

## Status set

`todo` → `doing` → `done`, plus `blocked`; that is the four UI groups, in the fixed order `todo, doing, blocked, done`.
**Archive is not a fifth status** — it is the act of an entry leaving the list, with the previous status kept in
`archived_from`.

## `due` rules

- Date only, `YYYY-MM-DD`, local calendar; `null` = no due date.
- `dueState`: `< today` → `overdue`; `= today` → `today`; `+1..3` days → `soon`; else `null`.
- Order inside a group: **overdue first → `due` ascending (empty last) → `priority` (p0 first) → `created` descending**.

## Concurrency and writes

- Two writers: the pane UI and the `todo` CLI (agents editing JSON by hand are the fallback).
- The UI reads the raw text, applies its one change, then writes with compare-and-swap; on mismatch it re-reads,
  rebases and retries up to 3 times, then shows a conflict bar instead of overwriting silently.
- Unparseable / `schema > 1` / unreadable ⇒ **no writes**, only an error bar with the first raw line.
- Change detection compares text, never `mtime` (unreliable across machines).
- `writeTextFile` has no `on` argument: writes only happen on the machine running the mod; remote spaces are read-only.
- The CLI serializes with `flock` on `<file>.lock` and an atomic `os.replace`; archive/restore locks both files in
  path order to avoid deadlocks.

## Constants

`STATUSES = ["todo","doing","blocked","done"]`, `PRIORITIES = ["p0","p1","p2","p3"]`; new fields are normalized by
`identity()`, `runInfo()` and `commentList()`, mirrored exactly in `cli/todo/` (Python).
