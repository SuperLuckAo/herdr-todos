# Architecture

In two sentences: **the pane (a Herdr mod) and the CLI are two isomorphic implementations of one schema**, and the only
truth is the project's `.herdr/todos.json` (plus `.herdr/archive.json`); **writes only go through CAS / flock with an
atomic replace**, and anything unparseable or with `schema != 1` stays read-only.

## Layers

```
mods/todos/                  Herdr mod root (what install.sh copies or symlinks)
  mod.json                   Herdr manifest (place/title/focusable)
  main.js                    mod entry → src/main.js (the mod root must have main.js)
  todo.svg                   pane icon (public path: cloned tab bars reference it; do not move)
  assets/                    icons/ (Lucide 24×24, currentColor)
  docs/                      schema.md (the pane reads it at run time)
    en/                      English mirror of schema.md
  src/
    main.js                  view + data flow: load, CAS writes + rebase, filter/select/edit state, actions
    paths.js                 MOD_PREFIX = "mods/todos/" (the only place resource literals live)
    prefs.js                 localStorage helpers (`todos.` prefix), shared by UI/i18n/send
    i18n/                    zh source strings → en dictionary (`tr(source, params)`)
    store/                   data layer (pure, never imports ui)
      schema.js              constants + identity/runInfo/commentList + EMPTY/newId/today
      doc.js                 parseDoc / normalize / serialize / serializeArchive (field order)
      paths.js               location / resolveRoot / todoPath / archivePath / gitignore
      query.js               groupAndSort / dueState / numbered / resolveRef
      archive.js             archivedCopy / restoredCopy (archive stamp and restore)
      io.js                  readDoc / readArchive / writeDoc (CAS, expected raw text)
    ui/                      render layer (no IO; every action calls back into the view)
      theme.js               colors/text/time formatting + ICON paths
      primitives.js          buttons, chips, pills, input frames
      chrome.js              header and the claimed/pending bars
      filters.js             search bar, filter popovers, settings menu (+ language switch)
      list.js                groups, rows, new button, selection bar
      detail.js              expanded detail: facts, edit form, run info, comments
      shell.js               body container: create view, empty state, error bars
    send/
      prefs.js               re-export of src/prefs.js (kept for existing imports)
      compose.js             message assembly + delivery via `hc send` / startAgent
      dialog.js              the send dialog (overlay)
bin/todo                     CLI launcher: realpath → cli.todo.cli.main
cli/todo/                    CLI implementation (Python 3 stdlib, isomorphic to src/store)
  errors/schema/doc/query/paths/identity/io/render/templates/i18n/commands/cli
docs/                        protocol.md · architecture.md (this file); schema.md lives in mods/todos/docs/
keys.json                    default keys (global cmd-shift-t → tab.new mod todos)
RECIPE.md                    brief to rebuild this mod from scratch (Gallery)
scripts/                     install · uninstall · check-render · check-cli · check-parity · check-wiring
tests/                       fixture.json (byte baseline) · store.test.mjs (data-layer tests)
```

Dependencies point one way: `cli/todo` and `mods/todos/src/store` never import each other;
`mods/todos/src/ui` only depends on `src/paths` and `src/i18n`; `mods/todos/src/main.js` is the only module that
depends on store + ui + send.

## One write

```
user action → an action in mods/todos/src/main.js
  readTextFile(path)                 raw text
  → parseDoc(raw)                    unparseable / wrong schema: error bar only, writes disabled
  → apply just this one change
  → serialize(doc)                   fixed field order, byte-reproducible
  → writeTextFile(path, next, raw)   CAS: fails when the raw text moved
     failure → re-read → rebase → retry (≤3) → still failing: conflict bar, never silently overwrite
```

The CLI has the same semantics with `fcntl.flock(<file>.lock)` serialization and an atomic `os.replace`; both
implementations are asserted byte-identical by `scripts/check-parity` on the same `tests/fixture.json`.

## Checks

`npm run check` runs `herdr-app check mods/todos`, `scripts/check-render` (dialog, expanded detail, archive view, selection bar
without the GUI), `scripts/check-cli` (init/add/comment/archive/archive-add/archived/restore plus field assertions) and
`scripts/check-parity`. `npm test` runs the data-layer unit tests; `scripts/check-wiring.sh` verifies the local Herdr
layouts still mount the todos pane.
