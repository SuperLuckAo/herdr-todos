# Project todo protocol (paste into a project `AGENTS.md`)

Append the whole block below (including the `## Project todos` heading) to the end of the project
`AGENTS.md`. For the visual pane, open the Todos panel in Herdr.app (`⌘⇧T`); both read one file.
You can also just run `todo agents --write` (add `TODO_LANG=en` for this English block).

```markdown
## Project todos
- Todos live in `.herdr/todos.json` (single source; never create a markdown copy).
- The archive lives in `.herdr/archive.json`: it is not on the list read path and only shows in the Archive view; archived items are read-only and can be restored.
- Read: `todo list --json`; change status: `todo start|done|block <n|id>`; add: `todo add "..."`.
- Archive / restore: `todo archive <n|id>...` / `todo restore <n|id>...` / `todo archived`.
- Ad-hoc task (never in the backlog): ask the user first; once confirmed run `todo archive-add "title" --note "one line" --by agent:<name>`.
- When the file is missing run `todo init`; when editing by hand touch only your own entry under `todos[]`.
- The only statuses are todo/doing/blocked/done; `due` is `YYYY-MM-DD` or omitted.
- When it is done you must set `status` to done and refresh that entry's `updated`.
- Finish with `todo done <n>` (it collects branch/commit/session; never hand-write `run`).
- Add context with `todo comment <n> "..."` (append-only; it never touches title or note).
```

CLI cheat sheet: `todo init [--git]` · `todo list [--json] [--status doing] [--due today|overdue] [--tag x] [--search text]` · `todo add "title" [--p0|--p1|--p2|--p3] [--due 2026-11-10] [--tag x] [--note text]` · `todo start|done|block|todo <n|id>...` · `todo edit <n|id>... [--title title] [--p0|--p1|--p2|--p3] [--due YYYY-MM-DD|none] [--tag x] [--owner name]` · `todo done <n|id> [--no-run] [--address/--session/--model/--provider/--cost/--branch/--commit]` · `todo due <n|id> <YYYY-MM-DD|none>` · `todo note <n|id> [text]` · `todo comment <n|id> "text"` · `todo comment <n|id> --rm --index N` · `todo archive <n|id>...` · `todo archive-add "title" [--note text] [--by agent:x]` · `todo restore <n|id>...` · `todo archived [--json] [--prune N|--keep N]` · `todo rm <n|id>... [--hard]` · `todo send <n|id>... [--to <agent>]` · `todo agents [--write]` (`--json` gives machine-readable output; numbers are the `#3` from `list`, full ids and unique prefixes work too; write commands accept `--by me|agent:x`; `--lang en` or `TODO_LANG=en` switches the output language).

## Archive and backlog are two files
- `.herdr/todos.json` holds **unarchived** todos only; it is what the panel re-reads every 5 seconds, so history never slows the list.
- `.herdr/archive.json` is read only when the Archive view opens; same schema and fields plus `archived_at` / `archived_by` / `archived_from`.
- `todo archive` writes the archive first, then removes from the backlog (a crash at worst leaves a copy, never loses an entry); `todo restore` puts the entry back as `status: todo` and clears the archive stamp.
- `todo archive-add` creates a record that never existed in the backlog: useful for one-off work such as an ad-hoc bug fix. It writes `status: done` plus the archive stamp, never touches `todos.json`, and refuses a same-title entry archived today unless `--force` is given.
- Archived items are read-only for status/priority/note, but they can be sent to an agent as context and deleted from the archive; `todo restore` brings them back.

## Git strategy
- Not tracked by default: `init` writes `.herdr/.gitignore` (`*` / `!.gitignore`), so the whole folder stays out of git without touching the repository root.
- To share it with the project: in the panel's empty state or `⋯` menu enable "Sync to git", or use `todo init --git` / `todo git on|off` (it empties that file instead of deleting it).
