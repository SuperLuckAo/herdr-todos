# herdr-todos

A **Todos pane** (Herdr mod) + a **`todo` CLI** for each project: everything lives in `.herdr/todos.json` so people and
agents read and write the same file. The archive is a separate `.herdr/archive.json`, off the list's read path.

- Pane: `⌘⇧T` opens Todos — filters/search, multi-select bulk actions, inline editing, comments, sending to an agent,
  confirming the entries an agent claims it finished.
- CLI: `todo` (Python 3, standard library only), byte-identical to the pane's data layer.
- Archive: not deletion. Entries move into `archive.json` with who/when, stay read-only, and can be restored in one
  click; the header History button groups them by time.
- Auto-archive: entries done for more than 7 days move silently into history (CLI: `todo gc`), so `todos.json` only
  grows with open work.
- Ad-hoc tasks: one-off work such as a quick bug fix that never entered the backlog can go straight to history with
  `todo archive-add "title"`; agents ask first, per the protocol snippet.
- Bilingual: the pane and the CLI both speak Chinese and English (pane: gear → Language; CLI: `TODO_LANG=en` or
  `--lang en`).

## Requirements

- **macOS / Linux**: the CLI takes a write lock with `fcntl.flock` (`cli/todo/io.py`), so it does not run on Windows.
- **Python ≥ 3.9**: the `todo` CLI, standard library only — no third-party dependency.
- **Node ≥ 20**: the pane mod (the CLI does not need Node).

## Install

```bash
git clone https://github.com/SuperLuckAo/herdr-todos.git && cd herdr-todos
scripts/install.sh            # copy a real directory (Herdr does not follow symlinks for svg assets)
scripts/install.sh --name x   # install under another mod name (rewrites the mods/todos/ prefix)
```

Re-run the installer after changing code.

## First use

```bash
cd <your project>
todo init            # creates .herdr/todos.json + .herdr/README.md + .herdr/.gitignore
todo agents --write  # appends the "## Project todos" protocol block to the project AGENTS.md (idempotent)
```

Then open the Todos pane in Herdr.app (`⌘⇧T`); the pane and the CLI read the same file.

## Commands

```
todo init [--git]                            # initialize (idempotent); --git tracks it in git
todo list [--json] [--status doing] [--due today|overdue] [--tag x] [--search text]
todo add "title" [--p0|--p1|--p2|--p3] [--due 2026-11-10] [--tag x] [--note text]
todo start|done|block|todo <n|id>...
todo edit <n|id>... [--title title] [--p0|--p1|--p2|--p3] [--due YYYY-MM-DD|none] [--tag x] [--owner name]
todo done <n|id>... [--no-run] [--address/--session/--model/--provider/--cost/--branch/--commit]
todo due <n|id> <YYYY-MM-DD|none>
todo note <n|id> [text]
todo comment <n|id> "text" [--by me|agent:x]
todo comment <n|id> --rm --index N           # delete one comment by position (0-based)
todo archive <n|id>...                       # archive: move to .herdr/archive.json
todo archive-add "title" [--note text] [--by agent:x]   # ad-hoc task straight into the archive
todo restore <n|id>...                       # back to the backlog
todo archived [--json] [--prune N|--keep N]  # --prune drops entries older than N days, --keep keeps the newest N
todo gc [--days N]                           # archive items done more than N days ago (default 7)
todo rm <n|id>...                            # archives by default (restore undoes it); --hard deletes
todo send <n|id>... [--to <agent>]
todo agents [--write]                        # print / append the AGENTS.md protocol snippet
```

`--json` gives machine-readable output; numbers are the `#3` from `list`, full ids and unique prefixes work too; write
commands accept `--by me|agent:x`; `--lang en` / `TODO_LANG=en` / `LANG` switches the output language.

## How the archive is stored

- `todos.json` holds only **unarchived** entries: that is what the pane re-reads every 5 seconds, so history never
  slows the list.
- **Auto-archive**: entries done for more than 7 days (`KEEP_DONE_DAYS`) move silently when the pane sees a change;
  the CLI does the same with `todo gc [--days N]`.
- `archive.json` has the same shape (`schema: 1`) plus `archived_at` / `archived_by` / `archived_from`; it is read only
  for the History view and `todo archived/archive/archive-add/restore/gc`.
- Write order: atomically write the archive, then the list; a crash at worst duplicates a record (de-duplicated by id,
  retries idempotent), never loses one.
- Archived items are read-only for status/note/priority, but they can be sent to an agent as context and deleted from the archive (removing the entry from `archive.json`); restore brings them back to the backlog.
- Restore returns `status: todo`, clears the done and archive fields, and keeps id, created, comments and run history.

Data files:

| File | Contents |
|---|---|
| `.herdr/todos.json` | unarchived todos (schema v1) |
| `.herdr/archive.json` | archived entries (created on first archive) |
| `.herdr/README.md` | protocol/field cheat sheet (written by `todo init`) |
| `.herdr/.gitignore` | keeps the folder out of git by default; `todo git on` toggles |
| `.herdr/*.lock` | concurrency locks, never serialized |

## Layout

The runtime mod is the folder `mods/todos/` — that is what `scripts/install.sh` copies into
`~/.config/herdr-app/mods/todos`. See [docs/en/architecture.md](docs/en/architecture.md) for the full tree and the
single-write flow. `store/` never imports `ui/`, `ui/` never touches files, and `cli/todo/` is the isomorphic twin of
`mods/todos/src/store/`.

## Development

```bash
npm run check        # all gates: mod load + render + CLI + byte parity + i18n keys
npm test             # data-layer unit tests (node --test; Herdr need not be running)

herdr-app check mods/todos    # load the mod and render once
scripts/check-render # send dialog, expanded detail, archive view, selection bar
scripts/check-cli    # CLI: init/add/comment/archive/archive-add/archived/restore + field assertions
scripts/check-parity # the same fixture must serialize byte-identically in both implementations
scripts/check-i18n   # every Chinese source string of CLI and pane is in its table, placeholders match
scripts/check-wiring.sh  # whether local layouts still mount the todos pane
```

## Known limits

- Resource paths are the literal `mods/todos/...`, defined once in `mods/todos/src/paths.js`. Installing under another name is
  handled by `scripts/install.sh --name`.
- Projects on a remote space: the pane is read-only (`writeTextFile` has no remote argument); write from the local
  machine.
- Only schema `1` is accepted: anything else is read-only, never written back.

中文：[README.md](README.md) · [docs/](../docs/)。
