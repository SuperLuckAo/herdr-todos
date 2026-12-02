# Todos

A project board for the folder you are working in. Every space gets its own `<root>/.herdr/todos.json`, and the pane
and the `todo` CLI read and write that one file: groups of open, doing and done work, filters and search, inline edit,
comments, multi-select, a send-to-agent dialog and an archive. `cmd-shift-t` opens it as a tab.

![Todos](preview.png)

## What you see

A 368px-wide pane, top to bottom.

- **Header**, 44px, 14px side padding: the `todo.svg` mark in the accent color, the title (`待办` / `TODO`), a small
  count of open items, the project folder as `#name`, then three icon buttons — history, refresh, settings.
- **Search bar**, a 32px input — then a row of 28px filter chips: status, priority, due, tag. A chip reads `状态`
  when off and `状态 · 完成` when on; the tag chip shows `#ui`. While a filter hides rows, a line above the list reads
  `已过滤 3 项` with a `清除过滤` link.
- **Bars** under the header, only when needed: the claimed bar (an agent says it finished — confirm or reject),
  the pending bar, a notice with `×` (send result, copy result, errors) and the write-conflict bar with `重试` /
  `放弃并重新加载`.
- **List**: groups `待办`, `进行中`, `完成` (a `blocked` item is listed under `待办`). Each group header has a status
  dot, its label and count, and folds on click. A row: status circle, `#n`, priority badge `P0`–`P3`, due date
  (overdue in the danger color), tags, the title, and comment count. A group renders 60 rows, then
  `显示更多（还有 n 条）`.
- **Selection bar** at the bottom while rows are picked: `已选 2 项`, `清除选择`, then `发送给 Agent`,
  `进行中` / `置为完成` / `重新打开`, `归档` (only when every pick is done) and `删除`.
- **Expanded detail** takes over the row's place: the facts block (status, priority, due, tags, who created / doing /
  done), the note rendered as markdown, comments as markdown with relative time, the edit form (title, note,
  priority, due, tags — draft only, `完成` writes it once), run history, and the comment box.
- **New form** replaces the whole body: title, note (markdown editor), due, tags, priority, `创建` / `取消`.
- **History** is a separate view over `.herdr/archive.json`: a back arrow replaces the mark in the header, no filter
  chips (just search and `只读 · 选一条后恢复为待办`), rows grouped by `今天` / `昨天` / `本周` / `更早`.
- **Settings menu** floats under the gear: `复制协议片段`, `同步到 git`, `在新标签页打开`, and the language choice
  (`中文` / `English` / `自动`).

All colors come from `theme()`; the only pictures are Lucide outline SVGs drawn with `currentColor`.

## How it behaves

- **Statuses**: `todo`, `doing`, `blocked`, `done`. The row's status mark is read-only: status moves from the
  selection bar (`进行中` / `置为完成` / `重新打开`) or the CLI. `done` stamps `done_at` and `done_by: "me"`, `doing`
  stamps `doing_by: "me"`, every other status clears all three. `blocked` (stored, or an open item whose due date is
  before today) still lists under `待办`.
- **Reading**: the pane reads the file on start, on every save, and on a 5s timer (plus `watchFolder`). The
  archive is only read while History is open.
- **Writing**: every change is one atomic `writeTextFile(path, next, raw)` CAS with rebase and up to 3 retries;
  a lost race shows the conflict bar, never a silent overwrite. A broken file or `schema != 1` is read-only.
- **Auto-archive**: done items older than `KEEP_DONE_DAYS` (7) move silently into `archive.json` when the pane sees
  the document change.
- **Clicks**: a row expands (a second click folds it); its status mark is read-only. Header icons toggle History,
  refresh, and the settings menu; a filter chip opens its popover; group headers fold. Pressing anywhere else in the
  pane closes a popover or menu.
- **Keys** (pane has focus): `cmd-f` search, `cmd-n` new item, `cmd-enter` open the send dialog for the selection,
  `enter` submits a comment, `cmd-enter` submits a note editor, `escape` peels back one layer in this order — popover,
  confirm, new form, selection, edit form, expanded detail, History.
- **Sending**: the send dialog lists the picked entries, lets you write text and choose agents; delivery goes through
  `hc send` (or `startAgent`) in `src/send/compose.js`, and the pane records the `sent` list only after the dialog
  reports success. The note/comment ⤢ handle opens the text in a draggable `NoteWindow`; it hands the draft back
  through `shared()` and never writes the file itself.
- **Settings menu**: copy the protocol snippet, toggle `.herdr/.gitignore` (`同步到 git`), open the pane in a new tab
  rooted at the same folder, switch language (`自动` follows the system). Preferences live in `localStorage` under the
  `todos.` prefix.
- **Nothing moves on its own** except the status dot of an agent claim and the 5s reload; no timers drive animation.

## Built from

`mods/todos/` is the mod. `mod.json` is `{"place":"none","title":"Todos","focusable":true}` — it docks only where a
layout or `cmd-shift-t` puts it, and takes keyboard focus for the keys above.

- `main.js` — one line, re-exports `./src/main.js` (the loader reads only `main.js` at the mod root).
- `src/main.js` — the view: project discovery, CAS writes with rebase, filter/search/selection/edit state, actions,
  keyboard ladder, render tree.
- `src/paths.js` — `MOD_PREFIX = "mods/todos/"`, the only resource literal.
- `src/store/` — pure data layer: `schema.js` (constants, identity, `EMPTY`), `doc.js` (parse / normalize /
  serialize), `paths.js` (`location`, `resolveRoot`, `todoPath`, `archivePath`, `gitignorePath`), `query.js`
  (`groupAndSort`, `isBlocked`, `dueState`, `numbered`, `resolveRef`, `staleDoneIds`), `archive.js`
  (`archivedCopy`, `restoredCopy`), `io.js` (read/write with CAS).
- `src/ui/` — render layer, no IO: `theme.js`, `primitives.js`, `chrome.js`, `filters.js`, `list.js`, `detail.js`,
  `shell.js`.
- `src/send/` — `compose.js` (message text), `dialog.js` (overlay), `prefs.js`; `src/note/window.js` is the ⤢ window;
  `src/confirmed.js` keeps the "agent claim confirmed" memory; `src/i18n/` holds the zh→en table.
- `todo.svg` and `assets/icons/*.svg` — Lucide outline icons, drawn from `<appHome>/mods/todos/`.
- `docs/schema.md` and `docs/en/schema.md` — field reference; the pane reads the one matching its language to write
  `.herdr/README.md` and to copy the protocol snippet.
- `herdr` APIs: `readTextFile`, `writeTextFile`, `watchFolder`, `theme`, `run` (`tab.new`), `appHome`, `props`,
  `shared` / `setShared`, `openOverlay`, `agents`; `gpui-kit` / `gpui-base` for views, inputs, editors and lists.
- Programs: `hc` for `send`, and `git` via `exec` only when `同步到 git` is toggled.

## Watch out

- The mod root must contain `main.js`; a folder is one mod, so `src/` is part of it and `mods/todos/` is what the
  installer copies.
- Resource paths are literal: `MOD_PREFIX` (in `src/paths.js`) is resolved from `<appHome>`, which is why the pane
  draws `mods/todos/todo.svg` and not a path relative to `src/`. Renaming the folder means rewriting that one
  literal (and any cloned tab bar that references the icon).
- Herdr does not follow symlinks for SVG assets — install a real copy (`scripts/install.sh`) if icons come out blank.
- The schema is `1` only; anything else is displayed read-only. Field order is fixed by `serialize`, and the CLI must
  produce byte-identical files (that is what `scripts/check-parity` guards).
- `writeTextFile` has no remote argument, so a project on a remote space is read-only in the pane; write on its own
  machine.
- No `setTimeout` / `setInterval` and no top-level `await`: use `cx.timer` and `cx.spawn`. Never keep a `cx` for later.
- One frame redraws the whole window: no timer-driven animation, and keep the 60-row window per group.
- Comments are append-only; deleting one is by index. Archived entries are read-only except restore and delete.

## Done when

- `herdr-app check mods/todos` loads and renders the pane with no error.
- `npm test` passes the data-layer tests; `scripts/check-parity` prints `PASS todos.json 字节一致` and
  `PASS archive.json 字节一致`.
- `scripts/check-render` prints its three PASS lines (send dialog, archive view / detail / selection bar, note window).
- `scripts/check-i18n` reports no missing key in either language.
- With the mod installed: `cmd-shift-t` opens the pane on the current project; adding an item writes
  `.herdr/todos.json` and the row appears under `待办`; filtering by status hides it and `清除过滤` brings it back;
  marking it done and pressing `归档` moves it to `.herdr/archive.json`, and History shows it with `恢复为待办`.
- **Settings → 语言 → English** switches the visible strings (header, filters, buttons, notices) to English.