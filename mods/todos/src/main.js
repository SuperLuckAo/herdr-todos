// Todos: the project board for `<root>/.herdr/todos.json`. This file owns the
// data flow: locating the file, CAS writes with rebase retries, the UI state
// (filter, search, selection, folding, inline edits) and the actions that
// `src/ui/` renders and `src/send/` delivers.
import { View } from "gpui-kit";
import { v_flex, InputState, TextareaState, EditorState } from "gpui-base";
import { readTextFile, writeTextFile, watchFolder, theme, run, appHome, agents, props, shared, setShared, openOverlay } from "herdr";
import { location, resolveRoot, todoPath, archivePath, gitignorePath, GITIGNORE_OFF, GITIGNORE_ON, parseDoc, serialize, serializeArchive, archivedCopy, restoredCopy, EMPTY, newId, today, groupAndSort, groupKey, isBlocked, dueState, numbered, staleDoneIds } from "./store/index.js";
import { pref, setPref } from "./send/index.js";
import { confirmedFor, confirmedWith, forgetClaim, isAccepted, pruneClaims, rememberClaim } from "./confirmed.js";
import { SendDialog } from "./send/dialog.js";
import { NoteWindow, NOTE_DRAFT } from "./note/window.js";
import { MOD_PREFIX } from "./paths.js";
import * as ui from "./ui/index.js";
import { bindSubmit } from "./ui/primitives.js";
import { currentLang, tr } from "./i18n/index.js";

// The shared key the send dialog (src/send/dialog.js) writes once a message went
// out; this pane reads it and does the bookkeeping (status, `sent`, the pick).
const SENT = "todos.sent";
// Rows are widgets, and a widget tree is built on every frame: render a window
// of each group instead of the whole document. 显示更多 raises it by one batch.
const REVEAL_PAGE = 60;

const key = () => JSON.stringify(location());
const messageOf = (error) => (error && error.message) || String(error);
const dirName = (path) => String(path || "").split(/[\\/]/).filter(Boolean).pop() || "";
const now = () => new Date().toISOString();
// `"me"` → 我, `"agent:pi"` → pi (the short name the row badges show).
const shortWho = (who) => {
  const value = typeof who === "string" ? who : "";
  if (!value) return "";
  return value.startsWith("agent:") ? value.slice(6) : value === "me" ? tr("我") : value;
};
const tomorrow = () => {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return today(date);
};

/**
 * The one rule for every place that changes `status` (row circle, detail chips,
 * bulk bar): `done` stamps `done_at` and a `done_by` (my own, never an agent's
 * value already there); `doing` claims it for me; every other status clears all
 * three identity/time fields.
 */
function applyStatus(item, status, at = now()) {
  item.status = status;
  if (status === "done") {
    item.done_at = at;
    if (!item.done_by) item.done_by = "me";
    item.doing_by = null;
  } else if (status === "doing") {
    item.done_at = null;
    item.done_by = null;
    item.doing_by = "me";
  } else {
    item.done_at = null;
    item.done_by = null;
    item.doing_by = null;
  }
  item.updated = at;
}

// The "## 项目待办" section of schema.md: what goes into `.herdr/README.md` and
// onto the clipboard.
function protocolSection(source) {
  const text = typeof source === "string" ? source : "";
  const at = text.indexOf("## 项目待办");
  if (at >= 0) return `${text.slice(at).trim()}\n`;
  // The English docs use the translated heading.
  const english = text.indexOf("## Project todos");
  return english < 0 ? "" : `${text.slice(english).trim()}\n`;
}

/** The docs file matching the panel language (`docs/en/` mirrors `docs/`). */
function docsPath(name) {
  return `${appHome()}/${MOD_PREFIX}docs/${currentLang() === "en" ? "en/" : ""}${name}`;
}

export default class Todos extends View {
  init(_props, cx) {
    // Opened as a dialog/window (src/send/dialog.js, src/note/window.js): this
    // copy is that surface, nothing else.
    if (props()?.dialog === "note") { this.dialog = Object.create(NoteWindow.prototype); this.dialog.init(_props, cx); return; }
    if (props()?.dialog === "send") { this.dialog = Object.create(SendDialog.prototype); this.dialog.init(_props, cx); return; }
    // The file.
    this.context = null;
    this.error = null;
    this.raw = null;
    this.doc = null;
    this.root = null;
    this.on = null;
    this.watched = null;
    this.loading = false;
    this.busy = false;
    this.syncGit = false;
    // Archived todos live in `.herdr/archive.json`: read only while the 已归档
    // view is open, so the list's hot path stays one small file.
    this.archiveRaw = null;
    this.archiveDoc = null;
    this.archiveError = null;
    this.archiveLoaded = false;
    this.archiveLoading = false;
    // Derived views are pure functions of (document, filters, query). Cached by
    // object identity so a refresh that changed nothing costs no rebuild, and a
    // single render pass does not re-sort the same list for every reader.
    this.groupCache = null;
    this.numberCache = null;
    this.countCache = null;
    this.hiddenCache = null;

    // What the person is doing with it. Kept across reloads on purpose.
    // Filters (structure) and search (text) are separate things.
    const storedFilter = pref("filter", "all");
    this.filterState = {
      status: "all",
      priority: "all",
      due: ["today", "overdue"].includes(storedFilter) ? storedFilter : "all",
      tag: "all",
    };
    this.query = "";
    // 历史 (archive) is a whole view, not a status filter; reset per project below.
    this.history = false;
    this.selected = new Set();
    this.expanded = null;
    // `editing` is the id whose inline edit panel is open. Only an open, not yet
    // done item (todo / doing / blocked) may be edited; done is read-only.
    this.editing = null;
    this.edits = new Map();
    // Which item's agent-run popover is open (the info icon in the footer).
    this.runOpen = null;
    // The claimed bar lists three entries; the rest lives behind a click.
    this.claimedOpen = false;
    // One section is open at a time (accordion); "" means "first non-empty"
    // until the person picks one, "-" means every section is folded.
    this.openGroup = pref("openGroup", "");
    // Per-group rendered-row budget: 0 means the first REVEAL_PAGE rows.
    this.reveal = {};
    // The last sweep attempt's token, so a failed/again-unchanged document does
    // not try to archive the same old done items on every 5s reload.
    this.autoSwept = null;
    this.creating = false;
    this.confirm = null;
    this.panel = null;
    this.notice = null;
    this.conflict = null;
    // The last `todos.sent` value this pane already handled; a value older than
    // the moment this pane started is somebody's past send, not news.
    this.sentAt = Number(shared(SENT)?.at) || 0;
    // The last note-window draft this pane already took back.
    this.noteAt = Number(shared(NOTE_DRAFT)?.at) || 0;
    // The last 快速收集 window create / jump this pane took.

    // Turn-end confirmation: per-address working→idle tracking, plus the items
    // the last turn might have finished (`localStorage["todos.pending"]`).
    this.track = {};
    const storedPending = pref("pending", {});
    this.pending = storedPending && typeof storedPending === "object" && !Array.isArray(storedPending) ? storedPending : {};
    // `localStorage["todos.confirmed"]`: accepted agent claims per project root
    // (src/confirmed.js). Every write re-reads it, so a second pane's
    // confirmations merge instead of being overwritten.
    this.confirmed = pref("confirmed", {});

    this.handle = cx.focus_handle();
    // Which field owns the keyboard, for the accent focus border. Set from
    // input events (init / callbacks), never from render.
    this.focusName = null;
    const trackFocus = (name, state) => {
      state.on("focus", (_event, cx) => { this.focusName = name; cx.notify(); });
      state.on("blur", (_event, cx) => {
        if (this.focusName !== name) return;
        this.focusName = null;
        cx.notify();
      });
    };
    this.trackFocus = trackFocus;
    this.search = this.makeSearch();
    this.createForm = this.makeCreateForm();

    this.reload(cx);
    cx.timer.every(5000, (cx) => {
      this.trackAgents(cx);
      this.reload(cx, true);
    });
  }

  /** The search box: one state, wired once. Rebuilt on a language switch. */
  makeSearch() {
    const state = InputState.new({ placeholder: tr("搜索标题与备注") });
    state.on("change", (_event, cx) => this.setQuery(state.value(), cx));
    if (this.trackFocus) this.trackFocus("search", state);
    return state;
  }

  /** The create form's fields: created once, reset on open, never in render. */
  makeCreateForm() {
    const form = {
      title: InputState.new({ placeholder: tr("要做什么？") }),
      note: EditorState.new({ value: "", language: "markdown", font_size: 13, line_numbers: false, folding: false, soft_wrap: true }),
      due: InputState.new({ placeholder: "YYYY-MM-DD" }),
      tags: InputState.new({ placeholder: tr("用空格分隔，例如 ui api") }),
      priority: "p2",
    };
    bindSubmit(form.note, (cx) => this.commitCreate(cx));
    form.title.on("submit", (_event, cx) => this.commitCreate(cx));
    form.due.on("submit", (_event, cx) => this.commitCreate(cx));
    // Re-render while typing so the 创建 button reflects an empty title.
    form.title.on("change", (_event, cx) => cx.notify());
    if (this.trackFocus) {
      this.trackFocus("create.title", form.title);
      this.trackFocus("create.note", form.note);
      this.trackFocus("create.due", form.due);
      this.trackFocus("create.tags", form.tags);
    }
    return form;
  }

  /**
   * A language switch must rebuild the retained input states: a placeholder is
   * fixed when the state is created, so it would otherwise stay in the old
   * language. Values (drafts included) carry over.
   */
  relocalize(cx) {
    const value = (state) => (state && typeof state.value === "function" ? state.value() : "");
    const query = value(this.search);
    this.search = this.makeSearch();
    this.search.set_value(query);
    if (this.createForm) {
      const old = this.createForm;
      const draft = {
        title: value(old.title), note: value(old.note), due: value(old.due),
        tags: value(old.tags), priority: old.priority,
      };
      this.createForm = this.makeCreateForm();
      this.createForm.title.set_value(draft.title);
      this.createForm.note.set_value(draft.note);
      this.createForm.due.set_value(draft.due);
      this.createForm.tags.set_value(draft.tags);
      this.createForm.priority = draft.priority;
    }
    for (const [id, edit] of this.edits) {
      const item = this.find(id);
      if (!item) continue;
      const draft = {
        title: value(edit.title), note: value(edit.note), due: value(edit.due),
        tags: value(edit.tags), comment: value(edit.comment), priority: edit.priority,
      };
      const next = this.makeEdit(item, cx);
      for (const key of ["title", "note", "due", "tags", "comment"]) {
        if (next[key]) next[key].set_value(draft[key]);
      }
      next.priority = draft.priority;
      this.edits.set(id, next);
    }
    cx.notify();
  }

  // Reads the file. `quiet` only notifies when the text actually changed, which
  // is what the 5s fallback timer wants; a folder event is a real change.
  reload(cx, quiet = false) {
    const { cwd, on } = location(), context = key();
    if (context !== this.context) {
      this.context = context;
      this.root = null;
      this.on = null;
      this.raw = null;
      this.doc = null;
      this.error = null;
      this.watched = null;
      this.loading = false;
      this.busy = false;
      this.selected.clear();
      this.expanded = null;
      this.runOpen = null;
      this.edits.clear();
      this.creating = false;
      this.confirm = null;
      this.panel = null;
      this.conflict = null;
      this.notice = null;
      this.archiveRaw = null;
      this.archiveDoc = null;
      this.archiveError = null;
      this.archiveLoaded = false;
      this.archiveLoading = false;
      this.history = false;
      this.reveal = {};
      this.autoSwept = null;
      this.groupCache = null;
      this.numberCache = null;
      this.countCache = null;
      this.hiddenCache = null;
    }
    if (!cwd || this.loading) return;
    // A write is in flight: its CAS already re-reads the truth, so let it finish.
    if (quiet && this.busy) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const root = await resolveRoot(cwd, on);
        if (!root || key() !== context) return;
        const source = await readTextFile(todoPath(root), { on });
        if (key() !== context) return;
        const changed = source !== this.raw || root !== this.root;
        this.root = root;
        this.on = on;
        this.raw = source;
        // The 5s fallback timer reads the file even when nobody touched it. Same
        // bytes and same root mean the parsed document is still the truth: keep
        // it instead of re-parsing and rebuilding every todo object.
        if (changed) {
          this.error = null;
          this.doc = null;
          if (source !== null) {
            try {
              this.doc = parseDoc(source);
            } catch (error) {
              this.error = messageOf(error);
            }
          }
          // Finished work older than KEEP_DONE_DAYS leaves the hot file: the
          // archive is where history belongs, and `todos.json` stays small.
          this.maybeAutoArchive(cx);
        }
        // A refresh must not keep selected or edited items that are gone. In
        // 历史 the visible document is the archive: pruning against
        // `todos.json` folded every opened card five seconds after it opened.
        const present = new Set(this.doc ? this.doc.todos.map((item) => item.id) : []);
        const visible = this.isArchiveView()
          ? new Set(this.archiveDoc ? this.archiveDoc.todos.map((item) => item.id) : [])
          : present;
        for (const id of [...this.selected]) if (!visible.has(id)) this.selected.delete(id);
        let pruned = false;
        for (const id of Object.keys(this.pending)) {
          if (!present.has(id)) {
            delete this.pending[id];
            pruned = true;
          }
        }
        if (pruned) setPref("pending", this.pending);
        // Claims are pruned against a document that actually loaded, and only
        // for this project: an unreadable file must not forget what was accepted.
        if (this.doc !== null) {
          if (this.pruneConfirmed(this.liveClaims())) setPref("confirmed", this.confirmed);
        } else {
          this.confirmed = pref("confirmed", {});
        }
        if (this.expanded && !visible.has(this.expanded)) this.closeDetail();
        this.watch(root, cx);
        if (this.isArchiveView()) this.ensureArchive(cx, true);
        if (!quiet || changed) cx.notify();
      } catch (error) {
        if (key() === context) {
          this.error = messageOf(error);
          this.doc = null;
          cx.notify();
        }
      } finally {
        this.loading = false;
      }
    });
  }

  // Instant refreshes while the folder is shown; one loop per root, local only.
  watch(root, cx) {
    if (this.on || this.watched === root) return;
    this.watched = root;
    cx.spawn(async (cx) => {
      try {
        while (this.watched === root) {
          await watchFolder(root);
          if (this.watched !== root) break;
          this.reload(cx, true);
        }
      } catch {
        this.watched = null;
      }
    });
  }

  /** Shows a notice. It keeps the source string and params, not the rendered
   *  text, so a language switch re-renders a notice that is already on screen. */
  say(source, params, tone = "ok") {
    this.notice = { source, params, tone };
  }

  noticeText() {
    return this.notice ? tr(this.notice.source, this.notice.params) : "";
  }

  /**
   * The only write path: read the current text, let `change` apply exactly one
   * edit to a fresh document, then write with that text as the expected value.
   * A mismatch re-reads and rebases on the newer document, at most three times;
   * after that the conflict bar says so instead of overwriting.
   */
  mutate(change, cx, onFailure = null, onSuccess = null) {
    const root = this.root, on = this.on, context = this.context;
    // Never swallow a person's edit: say why nothing was written.
    const refuse = (source, params) => {
      if (onFailure) onFailure(tr(source, params));
      else {
        this.say(source, params, "danger");
        cx.notify();
      }
    };
    if (!root || !this.doc || this.error || this.busy) {
      refuse(this.error ? "无法写入：{error}" : this.busy ? "正在写入，请稍后再试" : "清单还没准备好，请稍后再试",
        { error: this.error });
      return;
    }
    const path = todoPath(root);
    this.busy = true;
    cx.spawn(async (cx) => {
      let failure = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        let snapshot = null;
        try {
          const source = await readTextFile(path, { on });
          if (source === null) throw new Error(tr("待办文件不见了"));
          snapshot = parseDoc(source);
          const next = change(snapshot);
          if (!next) { failure = null; break; }
          next.updated = now();
          const text = serialize(next);
          await writeTextFile(path, text, source);
          failure = null;
          if (key() === context) {
            this.raw = text;
            this.doc = next;
            this.error = null;
            this.conflict = null;
          }
          break;
        } catch (error) {
          failure = messageOf(error);
          // Unreadable or unparseable: retrying cannot help and writing must not happen.
          if (snapshot === null) break;
        }
      }
      if (key() === context) {
        this.busy = false;
        if (failure) this.conflict = { text: failure, pending: change };
        if (failure && onFailure) onFailure(failure);
        if (!failure && onSuccess) onSuccess();
        cx.notify();
      }
    });
  }

  /** The same CAS + rebase loop as `mutate`, against `archive.json`. */
  mutateArchive(change, cx) {
    const root = this.root, on = this.on, context = this.context;
    if (!root || this.busy) return;
    const path = archivePath(root);
    this.busy = true;
    cx.spawn(async (cx) => {
      let failure = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        let snapshot = null;
        try {
          const source = await readTextFile(path, { on });
          if (source === null) throw new Error(tr("归档文件不见了"));
          snapshot = parseDoc(source);
          const next = change(snapshot);
          if (!next) { failure = null; break; }
          next.updated = now();
          const text = serializeArchive(next);
          await writeTextFile(path, text, source);
          failure = null;
          if (key() === context) {
            this.archiveRaw = text;
            this.archiveDoc = next;
            this.archiveError = null;
          }
          break;
        } catch (error) {
          failure = messageOf(error);
          if (snapshot === null) break;
        }
      }
      if (key() === context) {
        this.busy = false;
        if (failure) this.say("归档写盘失败：{error}", { error: failure }, "danger");
        cx.notify();
      }
    });
  }

  retryConflict(cx) {
    const pending = this.conflict ? this.conflict.pending : null;
    this.conflict = null;
    if (pending) this.mutate(pending, cx);
    cx.notify();
  }

  dropConflict(cx) {
    this.conflict = null;
    this.reload(cx);
    cx.notify();
  }

  initialize(cx) {
    const root = this.root, context = this.context;
    if (!root || this.busy || this.error) return;
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        await writeTextFile(todoPath(root), serialize(EMPTY(dirName(root))), null);
        await this.writeReadme(root);
        await this.writeGitignore(root).catch(() => {});
      } catch (error) {
        if (key() === context) this.say("初始化失败：{error}", { error: messageOf(error) }, "danger");
      } finally {
        if (key() === context) {
          this.busy = false;
          this.loading = false;
          this.reload(cx);
        }
      }
      cx.notify();
    });
    cx.notify();
  }

  // `.herdr/README.md` = the protocol section of schema.md; skipped when it
  // cannot be read or the README is already there.
  async writeReadme(root) {
    let source = null;
    try {
      source = await readTextFile(docsPath("schema.md"));
    } catch {
      return;
    }
    const section = protocolSection(source);
    if (!section) return;
    const path = `${String(root).replace(/[\\/]+$/, "")}/.herdr/README.md`;
    let existing = null;
    try {
      existing = await readTextFile(path);
    } catch {
      return;
    }
    if (existing !== null) return;
    await writeTextFile(path, section, null);
  }

  // ---- what the UI reads --------------------------------------------------

  projectName() {
    return (this.doc && this.doc.project) || dirName(this.root);
  }

  openCount() {
    if (this.countCache && this.countCache.doc === this.doc) return this.countCache.value;
    const value = this.doc ? this.doc.todos.filter((item) => item.status !== "done").length : 0;
    this.countCache = { doc: this.doc, value };
    return value;
  }

  find(id) {
    const item = this.doc ? this.doc.todos.find((entry) => entry.id === id) || null : null;
    if (item) return item;
    return this.archiveDoc ? this.archiveDoc.todos.find((entry) => entry.id === id) || null : null;
  }

  dueStateOf(item) {
    return dueState(item.due);
  }

  /** Derived 阻塞 marker: stored `blocked` status or an open item past its due date. */
  isBlocked(item) {
    return isBlocked(item);
  }

  /** Any unfinished item (todo / doing / blocked, overdue included) may be edited; done and archived are read-only. */
  canEdit(item) {
    if (!item || typeof item.archived_at === "string") return false;
    return item.status === "todo" || item.status === "blocked";
  }

  today() {
    return today();
  }

  tomorrow() {
    return tomorrow();
  }

  isCollapsed(status) {
    return this.openGroup !== status;
  }

  /** How many rows of a group are built into the view (the rest wait behind 显示更多). */
  revealCount(status) {
    return REVEAL_PAGE + (this.reveal[status] || 0);
  }

  revealMore(status, cx) {
    this.reveal = { ...this.reveal, [status]: (this.reveal[status] || 0) + REVEAL_PAGE };
    cx.notify();
  }

  // `[{ status, items: [{ item, number }] }]`, filtered, numbered by creation
  // order over the whole document (a number never moves between refreshes).
  // ---- filters (structure) vs search (text) -------------------------------

  filters() {
    return this.filterState;
  }

  filterCount() {
    const state = this.filterState;
    return [state.status, state.priority, state.due, state.tag]
      .filter((value) => value && value !== "all").length;
  }

  // The end of this week (Sunday), as `YYYY-MM-DD`, for the `本周` filter.
  weekEnd() {
    const date = new Date();
    const offset = (date.getDay() + 6) % 7;
    date.setDate(date.getDate() - offset + 6);
    return today(date);
  }

  nextWeek() {
    const date = new Date();
    date.setDate(date.getDate() + 7);
    return today(date);
  }

  matchesFilters(item) {
    const state = this.filterState;
    // 已归档 is a view, not a filter: the archive file holds nothing else.
    if (this.isArchiveView()) return true;
    if (state.status !== "all") {
      // 待办 is the group (blocked items live there); 阻塞 is the derived marker.
      if (state.status === "todo") { if (groupKey(item) !== "todo") return false; }
      else if (state.status === "blocked") { if (!this.isBlocked(item)) return false; }
      else if (item.status !== state.status) return false;
    }
    if (state.priority !== "all" && (item.priority || "p2") !== state.priority) return false;
    if (state.tag !== "all" && !(item.tags || []).includes(state.tag)) return false;
    if (state.due !== "all") {
      const due = typeof item.due === "string" ? item.due : null;
      if (state.due === "none") return !due;
      if (!due) return false;
      if (state.due === "today") return dueState(due) === "today";
      if (state.due === "overdue") return dueState(due) === "overdue";
      if (state.due === "week") return due >= today() && due <= this.weekEnd();
    }
    return true;
  }

  // How many items the filters (not the search box) are hiding.
  hiddenByFilters() {
    if (this.isArchiveView()) return 0;
    const cache = this.hiddenCache;
    if (cache && cache.doc === this.doc && cache.filter === this.filterState) return cache.value;
    const todos = this.doc ? this.doc.todos : [];
    const value = todos.filter((item) => !this.matchesFilters(item)).length;
    this.hiddenCache = { doc: this.doc, filter: this.filterState, value };
    return value;
  }

  // Distinct tags with their counts, for the tag filter.
  tagList() {
    const counts = new Map();
    for (const item of this.doc ? this.doc.todos : []) {
      for (const tag of item.tags || []) counts.set(tag, (counts.get(tag) || 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
      .map(([tag, count]) => ({ tag, count }));
  }

  setFilterField(name, value, cx) {
    if (name === "status" && value !== this.filterState.status) {
      // The filters act on the open list; the archive is a separate view, so a
      // status change also drops the pick and the open card.
      this.selected.clear();
      this.editing = null;
      this.closeDetail();
      this.expanded = null;
    }
    this.filterState = { ...this.filterState, [name]: value };
    if (name === "due") setPref("filter", value);
    this.panel = null;
    cx.notify();
  }

  clearFilters(cx) {
    this.filterState = { status: "all", priority: "all", due: "all", tag: "all" };
    setPref("filter", "all");
    cx.notify();
  }

  groups() {
    const source = this.sourceItems();
    const cache = this.groupCache;
    if (cache && cache.source === source && cache.filter === this.filterState && cache.query === this.query) {
      return cache.value;
    }
    const numbers = this.numbersOf(source);
    const query = this.query.trim().toLowerCase();
    const visible = source.filter((item) => {
      if (query && !`${item.title} ${item.note || ""}`.toLowerCase().includes(query)) return false;
      return this.isArchiveView() ? true : this.matchesFilters(item);
    });
    if (this.isArchiveView()) {
      // 历史 is one read-only document, bucketed by when it was archived: the
      // status an archived item reached is a fact, not a section.
      const day = today();
      const yesterday = today(new Date(Date.now() - 86400000));
      const weekStart = (() => {
        const date = new Date();
        const offset = (date.getDay() + 6) % 7;
        date.setDate(date.getDate() - offset);
        return today(date);
      })();
      const buckets = new Map([["today", []], ["yesterday", []], ["week", []], ["earlier", []]]);
      for (const item of visible) {
        const stamp = String(item.archived_at || "").slice(0, 10);
        const key = !stamp ? "earlier"
          : stamp === day ? "today"
            : stamp === yesterday ? "yesterday"
              : stamp >= weekStart ? "week" : "earlier";
        buckets.get(key).push(item);
      }
      const labels = { today: tr("今天"), yesterday: tr("昨天"), week: tr("本周"), earlier: tr("更早") };
      const value = ["today", "yesterday", "week", "earlier"]
        .filter((key) => buckets.get(key).length)
        .map((key) => ({
          status: key,
          label: labels[key],
          items: buckets.get(key)
            .sort((a, b) => String(b.archived_at || "").localeCompare(String(a.archived_at || "")))
            .map((item) => ({ item, number: numbers.get(item.id) || 0 })),
        }));
      this.groupCache = { source, filter: this.filterState, query: this.query, value };
      return value;
    }
    const groups = groupAndSort(visible).map((group) => ({
      status: group.status,
      items: group.items.map((item) => ({ item, number: numbers.get(item.id) || 0 })),
    }));
    // While looking for something, an empty group is just noise.
    const value = this.filterCount() || query ? groups.filter((group) => group.items.length) : groups;
    this.groupCache = { source, filter: this.filterState, query: this.query, value };
    return value;
  }

  /** `numbered()` memoised by the todo array it was derived from. */
  numbersOf(source) {
    const cache = this.numberCache;
    if (cache && cache.source === source) return cache.value;
    const value = numbered(source);
    this.numberCache = { source, value };
    return value;
  }

  // The selected todos, with their inline numbers.
  picked() {
    const source = this.sourceItems();
    const numbers = this.numbersOf(source);
    return source
      .filter((item) => this.selected.has(item.id))
      .map((item) => ({ item, number: numbers.get(item.id) || 0 }))
      .sort((a, b) => a.number - b.number);
  }

  // ---- view actions (called from src/ui/) -----------------------------------

  isFocused(name) {
    return this.focusName === name;
  }

  setQuery(value, cx) {
    this.query = value;
    cx.notify();
  }

  toggleGroup(status, cx) {
    // Accordion: opening one folds the rest; pressing the open one folds it too
    // ("-" = everything folded). A pick from the old section is dropped.
    this.openGroup = this.openGroup === status ? "-" : status;
    this.selected.clear();
    this.confirm = null;
    setPref("openGroup", this.openGroup);
    cx.notify();
  }

  togglePanel(name, cx) {
    this.panel = this.panel === name ? null : name;
    this.confirm = null;
    cx.notify();
  }

  closePanel(cx) {
    this.panel = null;
    cx.notify();
  }

  startCreate(cx) {
    this.creating = true;
    this.panel = null;
    const form = this.createForm;
    form.title.set_value("");
    form.note.set_value("");
    form.due.set_value("");
    form.tags.set_value("");
    form.priority = "p2";
    this.notice = null;
    form.title.focus();
    cx.notify();
  }

  setCreatePriority(priority, cx) {
    this.createForm.priority = priority;
    cx.notify();
  }

  setCreateDue(value, cx) {
    this.createForm.due.set_value(value || "");
    cx.notify();
  }

  cancelCreate(cx) {
    this.creating = false;
    this.notice = null;
    cx.notify();
  }

  commitCreate(cx) {
    if (!this.creating) return;
    const form = this.createForm;
    const title = form.title.value().trim();
    if (!title) {
      this.say("标题不能为空", null, "danger");
      cx.notify();
      return;
    }
    const due = form.due.value().trim();
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) {
      this.say("截止日期写成 YYYY-MM-DD", null, "danger");
      cx.notify();
      return;
    }
    const tags = form.tags.value().split(/[\s,]+/).map((tag) => tag.replace(/^#/, "").trim()).filter(Boolean);
    const entry = { title, note: form.note.value().trim(), priority: form.priority, due: due || null, tags };
    this.creating = false;
    this.notice = null;
    this.add(entry, cx);
  }

  // `onFailure` / `onSuccess` let the 快速收集 window hear the outcome.
  add(entry, cx, onFailure = null, onSuccess = null) {
    this.mutate((doc) => {
      const at = now();
      doc.todos.push({
        id: newId(),
        title: entry.title,
        note: entry.note || "",
        status: "todo",
        priority: entry.priority || "p2",
        due: entry.due || null,
        tags: entry.tags || [],
        owner: null,
        created: at,
        updated: at,
        done_at: null,
        sent: [],
        // Created from the panel = by the person; `todo add` records its own.
        created_by: "me",
      });
      return doc;
    }, cx, onFailure, onSuccess);
  }

  // One field change: read, patch that field, write, retry on a stale snapshot.
  // `onFailure` lets a caller keep a draft alive when the write is refused.
  patch(id, fields, cx, onFailure = null, onSuccess = null) {
    this.mutate((doc) => {
      const item = doc.todos.find((entry) => entry.id === id);
      if (!item) return null;
      let touched = false;
      for (const [name, value] of Object.entries(fields)) {
        if (item[name] !== value) {
          item[name] = value;
          touched = true;
        }
      }
      if (!touched) return null;
      if (fields.status !== undefined) {
        // One shared rule: done stamps done_at/done_by, doing claims it for me,
        // anything else clears both. Never overwrite an agent's done_by.
        applyStatus(item, fields.status);
      }
      item.updated = now();
      return doc;
    }, cx, onFailure, onSuccess);
  }

  setStatus(id, status, cx) {
    this.patch(id, { status }, cx);
  }

  setPriority(id, priority, cx) {
    const item = this.find(id);
    if (!item || !this.canEdit(item)) return;
    this.patch(id, { priority }, cx);
  }

  // ---- edit draft (nothing is written until 完成) -------------------------

  /** Priority in the draft only: the row's `priority` stays untouched until 完成. */
  setEditPriority(id, priority, cx) {
    const edit = this.edits.get(id);
    if (!edit) return;
    edit.priority = priority;
    cx.notify();
  }

  /** Due in the draft only (the quick 今天/明天/清除 chips use this too). */
  setEditDue(id, due, cx) {
    const edit = this.edits.get(id);
    if (!edit) return;
    edit.due.set_value(due || "");
    cx.notify();
  }

  /**
   * 完成: validate the draft, write every changed field in one CAS attempt, and
   * leave edit mode. A refused write puts the panel back with the same draft
   * (the input states are the draft), so nothing typed is lost.
   */
  commitEdit(cx) {
    const id = this.editing;
    if (!id) return;
    const edit = this.edits.get(id), item = this.find(id);
    if (!edit || !item) return;
    // Write-layer guard for the read-only rule (the UI already hides the pencil).
    if (!this.canEdit(item)) {
      this.say("这一条现在不可编辑", null, "danger");
      cx.notify();
      return;
    }
    const title = edit.title.value().trim();
    if (!title) {
      this.say("标题不能为空", null, "danger");
      cx.notify();
      return;
    }
    const due = edit.due.value().trim();
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) {
      this.say("截止日期写成 YYYY-MM-DD", null, "danger");
      cx.notify();
      return;
    }
    const fields = {
      title,
      note: edit.note.value(),
      due: due || null,
      tags: [...new Set(edit.tags.value().split(/\s+/).map((tag) => tag.trim().replace(/^#/, "")).filter(Boolean))],
      priority: edit.priority || "p2",
    };
    const changed = {};
    for (const [name, value] of Object.entries(fields)) {
      if (JSON.stringify(item[name] === undefined ? null : item[name]) !== JSON.stringify(value)) changed[name] = value;
    }
    this.editing = null;
    this.notice = null;
    if (!Object.keys(changed).length) {
      // Nothing changed: leave edit mode and fold the panel away.
      this.closeDetail(cx);
      return;
    }
    this.patch(id, changed, cx, (failure) => {
      // The draft lives in the input states, which closeDetail has not released.
      if (!this.edits.has(id)) return;
      this.expanded = id;
      this.editing = id;
      this.say("保存失败：{error}（草稿还在）", { error: failure }, "danger");
      cx.notify();
    }, () => {
      // Written: collapse back to the read-only row (no detail fold-out).
      this.closeDetail(cx);
    });
    cx.notify();
  }

  /** 取消 / Esc: throw the draft away and fold the panel away. */
  cancelEdit(cx) {
    if (!this.editing) return;
    this.closeDetail(cx);
  }

  // Kept as the keyboard path's name for the same action.
  finishEdit(cx) {
    this.cancelEdit(cx);
  }

  // Inline detail: the input states are created here (a callback), never in render.
  // The card body only ever toggles the read-only panel; the pencil owns editing.
  open(id, cx) {
    // Never fold the panel of the row being edited: use 完成/取消/the pencil.
    if (this.editing === id) return;
    if (this.expanded === id) {
      this.closeDetail(cx);
      return;
    }
    if (this.expanded) this.closeDetail();
    const item = this.find(id);
    if (!item) return;
    this.expanded = id;
    this.editing = null;
    this.edits.set(id, this.makeEdit(item, cx));
    cx.notify();
  }

  /**
   * The pencil: open the inline edit panel only (never the read-only detail), and
   * a second press acts as 完成 — it commits the draft, it does not drop it.
   */
  beginEdit(id, cx) {
    if (this.editing === id) {
      this.commitEdit(cx);
      return;
    }
    const item = this.find(id);
    if (!item) return;
    if (!this.canEdit(item)) {
      this.say("这一条现在不可编辑", null, "danger");
      cx.notify();
      return;
    }
    if (this.expanded !== id) {
      if (this.expanded) this.closeDetail();
      this.expanded = id;
      this.edits.set(id, this.makeEdit(item, cx));
    }
    this.editing = id;
    cx.notify();
  }

  makeEdit(item, cx) {
    const edit = {
      title: InputState.new({ value: item.title }),
      note: EditorState.new({ value: item.note || "", language: "markdown", font_size: 12, line_numbers: false, folding: false, soft_wrap: true }),
      due: InputState.new({ value: item.due || "", placeholder: "YYYY-MM-DD" }),
      tags: InputState.new({ value: (item.tags || []).join(" "), placeholder: tr("用空格分隔，例如 ui api") }),
      // One line on purpose: the comment box sends on Enter (a 备注 needs the newline).
      comment: TextareaState.new({ value: "", placeholder: tr("添加评论…"), rows: 1 }),
      // Draft-only fields: the item is not touched until 完成.
      priority: item.priority || "p2",
    };
    // 1 row at rest, up to 3 when a 回填 wrapped; Enter still sends it.
    edit.comment.set_auto_grow(1, 3);
    bindSubmit(edit.note, (cx) => this.commitEdit(cx));
    edit.comment.on("submit", (_event, cx) => this.addComment(item.id, cx));
    // No change/blur listeners on the draft fields: typing writes nothing.
    for (const [name, state] of [["title", edit.title], ["note", edit.note], ["due", edit.due], ["tags", edit.tags], ["comment", edit.comment]]) {
      if (this.trackFocus) this.trackFocus(`edit.${item.id}.${name}`, state);
    }
    return edit;
  }

  closeDetail(cx) {
    const id = this.expanded;
    this.expanded = null;
    this.runOpen = null;
    if (this.editing === id) this.editing = null;
    const edit = id ? this.edits.get(id) : null;
    if (edit) {
      for (const timer of [edit.titleTimer, edit.noteTimer, edit.tagsTimer]) {
        if (timer) {
          try { timer.cancel(); } catch { /* already done */ }
        }
      }
      for (const state of [edit.title, edit.note, edit.due, edit.tags, edit.comment].filter(Boolean)) {
        try {
          state.release();
        } catch {
          // A released state is fine; the next open makes a new one.
        }
      }
      this.edits.delete(id);
    }
    if (cx) cx.notify();
  }

  askDelete(id, cx) {
    this.confirm = { kind: "one", id };
    cx.notify();
  }

  askDeleteSelected(cx) {
    this.confirm = { kind: "selected" };
    cx.notify();
  }

  deleteItem(id, cx) {
    this.confirm = null;
    if (this.expanded === id) this.closeDetail();
    this.mutate((doc) => {
      const before = doc.todos.length;
      doc.todos = doc.todos.filter((item) => item.id !== id);
      return doc.todos.length === before ? null : doc;
    }, cx);
    cx.notify();
  }

  /** One status at a time: a pick that mixes statuses would offer actions that
   *  only half apply, and the bar grew past the pane. Picking a different status
   *  starts a new pick. */
  toggleSelect(id, cx) {
    if (this.selected.has(id)) {
      this.selected.delete(id);
      this.confirm = null;
      cx.notify();
      return;
    }
    const item = this.find(id);
    const status = item ? item.status : null;
    const mixed = [...this.selected].some((other) => {
      const entry = this.find(other);
      return !entry || entry.status !== status;
    });
    if (mixed) this.selected.clear();
    this.selected.add(id);
    this.confirm = null;
    cx.notify();
  }

  clearSelection(cx) {
    this.selected.clear();
    this.confirm = null;
    cx.notify();
  }

  // Bulk actions only when they would change something: no "done → done".
  canBulk(status) {
    const picked = this.picked();
    if (!picked.length) return false;
    return picked.some((entry) => entry.item.status !== status);
  }

  selectedItems() {
    return [...this.selected].map((id) => this.find(id)).filter(Boolean);
  }

  selectedHas(status) {
    return this.selectedItems().some((item) => item.status === status);
  }

  /** Every pick is in `status` (and there is at least one). */
  selectedAll(status) {
    const items = this.selectedItems();
    return items.length > 0 && items.every((item) => item.status === status);
  }

  bulk(status, cx) {
    const ids = [...this.selected];
    if (!ids.length || !this.canBulk(status)) return;
    this.mutate((doc) => {
      const at = now();
      let touched = false;
      for (const item of doc.todos) {
        if (!ids.includes(item.id) || item.status === status) continue;
        applyStatus(item, status, at);
        touched = true;
      }
      return touched ? doc : null;
    }, cx);
    this.selected.clear();
    cx.notify();
  }

  // 「重新打开」: only the picked items that are done go back to doing.
  reopenSelected(cx) {
    const ids = [...this.selected];
    if (!ids.length) return;
    this.mutate((doc) => {
      const at = now();
      let touched = false;
      for (const item of doc.todos) {
        if (!ids.includes(item.id) || item.status !== "done") continue;
        applyStatus(item, "doing", at);
        touched = true;
      }
      return touched ? doc : null;
    }, cx);
    this.selected.clear();
    cx.notify();
  }

  bulkRemove(cx) {
    const ids = [...this.selected];
    if (!ids.length || !this.confirm || this.confirm.kind !== "selected") return;
    this.confirm = null;
    this.selected.clear();
    this.closeDetail();
    // 历史 deletes from the archive document; the list deletes from todos.json.
    if (this.isArchiveView()) {
      this.mutateArchive((doc) => {
        const before = doc.todos.length;
        doc.todos = doc.todos.filter((item) => !ids.includes(item.id));
        return doc.todos.length === before ? null : doc;
      }, cx);
      cx.notify();
      return;
    }
    this.mutate((doc) => {
      const before = doc.todos.length;
      doc.todos = doc.todos.filter((item) => !ids.includes(item.id));
      return doc.todos.length === before ? null : doc;
    }, cx);
    cx.notify();
  }

  // ---- archive ------------------------------------------------------------
  // Archived todos live in `.herdr/archive.json`, a document with the same
  // schema: the list stays small, and history is only read when 历史 is open.

  isArchiveView() {
    return this.history === true;
  }

  /** 历史 is a view over another file, not a status filter: it has its own entry
   *  in the header and its own way back. */
  toggleHistory(cx) {
    if (this.isArchiveView()) { this.closeHistory(cx); return; }
    // 历史 owns the body: a half-filled create form must not stay behind it.
    if (this.creating) this.cancelCreate(cx);
    this.history = true;
    this.panel = null;
    this.selected.clear();
    this.editing = null;
    this.closeDetail();
    this.expanded = null;
    this.ensureArchive(cx);
    cx.notify();
  }

  closeHistory(cx) {
    if (!this.isArchiveView()) return;
    this.history = false;
    this.panel = null;
    this.selected.clear();
    this.editing = null;
    this.closeDetail();
    this.expanded = null;
    cx.notify();
  }

  // The list the panel is showing: the open todos, or the archive view.
  sourceItems() {
    if (this.isArchiveView()) return this.archiveDoc ? this.archiveDoc.todos : [];
    return this.doc ? this.doc.todos : [];
  }

  archiveItems() {
    return this.archiveDoc ? this.archiveDoc.todos : [];
  }

  /** Moves done items older than KEEP_DONE_DAYS out of the hot file. Runs on a
   *  real document change only, and is silent: nobody asked for it. */
  maybeAutoArchive(cx) {
    if (this.busy || !this.doc || this.error) return;
    const ids = staleDoneIds(this.doc.todos);
    if (!ids.length) return;
    const token = `${this.raw ? this.raw.length : 0}:${ids.length}:${ids[0]}`;
    if (this.autoSwept === token) return;
    this.autoSwept = token;
    this.moveItems(ids, "archive", cx, { auto: true });
  }

  /** Reads the archive file (once per project, again on a real change). */
  ensureArchive(cx, force = false) {
    const root = this.root, on = this.on, context = this.context;
    if (!root || this.archiveLoading) return;
    if (this.archiveLoaded && !force) return;
    this.archiveLoading = true;
    cx.spawn(async (cx) => {
      try {
        const source = await readTextFile(archivePath(root), { on });
        if (key() !== context) return;
        this.archiveRaw = source;
        this.archiveDoc = null;
        this.archiveError = null;
        this.archiveLoaded = true;
        if (source !== null) {
          try {
            this.archiveDoc = parseDoc(source);
          } catch (error) {
            this.archiveError = messageOf(error);
          }
        }
      } catch (error) {
        if (key() === context) this.archiveError = messageOf(error);
      } finally {
        if (key() === context) {
          this.archiveLoading = false;
          cx.notify();
        }
      }
    });
  }

  archiveSelected(cx) {
    if (this.isArchiveView()) return;
    // 只有完成的条目可以归档: unfinished work stays in the list.
    const items = this.selectedItems();
    if (!items.length) return;
    if (!items.every((item) => item.status === "done")) {
      this.say("只有完成的条目可以归档", null, "danger");
      cx.notify();
      return;
    }
    this.moveItems([...this.selected], "archive", cx);
  }

  restoreSelected(cx) {
    if (!this.isArchiveView()) return;
    this.moveItems([...this.selected], "restore", cx);
  }

  restoreOne(id, cx) {
    this.moveItems([id], "restore", cx);
  }

  /**
   * 归档 / 恢复: moves entries between the two documents with a compare-and-swap
   * on each (archive written first, so a crashed move leaves a copy, never a
   * lost entry), retried on a stale snapshot like every other write.
   */
  moveItems(ids, direction, cx, options = {}) {
    const wanted = new Set(Array.isArray(ids) ? ids : []);
    if (!wanted.size) return;
    const auto = options.auto === true;
    const root = this.root, on = this.on, context = this.context;
    const toArchive = direction === "archive";
    const refuse = (source, params) => {
      if (auto) return;
      this.say(source, params, "danger");
      cx.notify();
    };
    if (!root || !this.doc || this.error || this.busy) {
      refuse(this.error ? "无法写入：{error}" : this.busy ? "正在写入，请稍后再试" : "清单还没准备好，请稍后再试",
        { error: this.error });
      return;
    }
    const listPath = todoPath(root), archPath = archivePath(root);
    this.busy = true;
    cx.spawn(async (cx) => {
      let failure = null, moved = 0;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        let listSource = null, archSource = null;
        try {
          listSource = await readTextFile(listPath, { on });
          if (listSource === null) throw new Error(tr("待办文件不见了"));
          archSource = await readTextFile(archPath, { on });
          const listDoc = parseDoc(listSource);
          const archDoc = archSource === null ? EMPTY(dirName(root)) : parseDoc(archSource);
          const at = now();
          moved = 0;
          if (toArchive) {
            const keep = [];
            for (const item of listDoc.todos) {
              if (!wanted.has(item.id)) { keep.push(item); continue; }
              if (!archDoc.todos.some((entry) => entry.id === item.id)) archDoc.todos.push(archivedCopy(item, at, "me"));
              moved += 1;
            }
            listDoc.todos = keep;
          } else {
            const keep = [];
            for (const item of archDoc.todos) {
              if (!wanted.has(item.id)) { keep.push(item); continue; }
              if (!listDoc.todos.some((entry) => entry.id === item.id)) listDoc.todos.push(restoredCopy(item, at));
              moved += 1;
            }
            archDoc.todos = keep;
          }
          if (!moved) { failure = null; break; }
          archDoc.updated = at;
          listDoc.updated = at;
          const archText = serializeArchive(archDoc);
          await writeTextFile(archPath, archText, archSource);
          const listText = serialize(listDoc);
          await writeTextFile(listPath, listText, listSource);
          if (key() === context) {
            this.raw = listText;
            this.doc = listDoc;
            this.archiveRaw = archText;
            this.archiveDoc = archDoc;
            this.archiveLoaded = true;
            this.archiveError = null;
            this.conflict = null;
          }
          failure = null;
          break;
        } catch (error) {
          failure = messageOf(error);
          // Unreadable list or archive: retrying cannot help, and writing must not happen.
          if (listSource === null) break;
        }
      }
      if (key() === context) {
        this.busy = false;
        if (auto) {
          // Only the swept ids leave the pick; the rest of the selection stands.
          for (const id of wanted) this.selected.delete(id);
        } else {
          this.selected.clear();
        }
        if (this.expanded && !this.sourceItems().some((item) => item.id === this.expanded)) this.closeDetail();
        if (failure) this.say("归档写盘失败：{error}", { error: failure }, "danger");
        else if (moved && !auto && toArchive) this.say("已归档 {n} 项", { n: moved });
        else if (moved && !auto) this.say("已恢复 {n} 项", { n: moved });
        cx.notify();
      }
    });
  }

  // ---- sending ------------------------------------------------------------

  /** Opens the send dialog as an overlay: the pane keeps its scroll, its pick and
   *  its list (no in-pane page swap), and the dialog owns the note and the target. */
  openSend(cx) {
    if (!this.selected.size) return;
    const picked = this.picked();
    if (!picked.length) return;
    this.panel = null;
    try {
      openOverlay({
        mod: "todos", kind: "dialog", width: 640, height: 560,
        props: {
          dialog: "send",
          // The overlay has its own storage; hand it the language to render in.
          lang: currentLang(),
          ids: picked.map((entry) => entry.item.id),
          items: picked.map((entry) => ({
            id: entry.item.id, number: entry.number, title: entry.item.title,
            priority: entry.item.priority || "p2", due: entry.item.due ? String(entry.item.due) : "",
            status: entry.item.status, note: entry.item.note ? String(entry.item.note) : "",
            tags: Array.isArray(entry.item.tags) ? entry.item.tags : [],
            created_by: entry.item.created_by || "", doing_by: entry.item.doing_by || "",
            done_by: entry.item.done_by || "",
            done_at: entry.item.done_at || "",
            comments: Array.isArray(entry.item.comments) ? entry.item.comments : [],
          })),
          root: this.root, project: this.projectName(), sent: SENT,
        },
      });
    } catch (error) {
      this.say("对话框没能打开：{error}", { error: messageOf(error) }, "danger");
    }
    cx.notify();
  }

  /** The dialog reported a send: clear the pick, toast, and write the optional
   *  bookkeeping (status → doing plus a `sent` record) once per send. */
  handleSent(sent, cx) {
    const ids = Array.isArray(sent.ids) ? sent.ids : [];
    this.selected = new Set([...this.selected].filter((id) => !ids.includes(id)));
    if (sent.to) this.say("已发送给 {to}", { to: sent.to });
    else this.say("已发送");
    this.markSent(ids, String(sent.to || ""), String(sent.text || ""), cx);
    cx.notify();
  }

  // Optional bookkeeping after a send: status → doing, a `sent` record (cap 5).
  // The pref is re-read here, so a toggle inside the dialog applies right away.
  markSent(ids, to, message, cx) {
    if (!pref("send.mark", true) || ids.length === 0) return;
    // 历史 is a separate document: the record belongs in `archive.json`, and the
    // status of an archived entry stays as it is.
    if (this.isArchiveView()) {
      this.mutateArchive((doc) => {
        const at = now();
        let touched = false;
        for (const item of doc.todos) {
          if (!ids.includes(item.id)) continue;
          touched = true;
          item.sent = [...(item.sent || []), { at, to, text: message.slice(0, 400) }].slice(-5);
          item.updated = at;
        }
        return touched ? doc : null;
      }, cx);
      return;
    }
    this.mutate((doc) => {
      const at = now();
      let touched = false;
      for (const item of doc.todos) {
        if (!ids.includes(item.id)) continue;
        touched = true;
        if (item.status === "todo") {
          applyStatus(item, "doing", at);
        }
        item.sent = [...(item.sent || []), { at, to, text: message.slice(0, 400) }].slice(-5);
        item.updated = at;
      }
      return touched ? doc : null;
    }, cx);
  }

  // ---- the note window ----------------------------------------------------

  /** The ⤢ handle of a note box: the same draft in a window big enough to write
   *  in (src/note/window.js). `mode` decides which box takes the text back. */
  expandNote(mode, id, text, cx) {
    try {
      openOverlay({
        mod: "todos", kind: "window", key: "todos-note", width: 620, height: 460,
        props: { dialog: "note", root: this.root, mode, id: id || "", text: text || "", lang: currentLang() },
      });
    } catch (error) {
      this.say("窗口没能打开：{error}", { error: messageOf(error) }, "danger");
    }
    cx.notify();
  }

  /** The box a ⤢ window hands its text back to; null once that panel is gone. */
  noteBox(mode, id) {
    if (mode === "create") return this.createForm ? this.createForm.note : null;
    const edit = this.edits.get(id);
    if (!edit) return null;
    return mode === "edit" ? edit.note : edit.comment;
  }

  /** A note window (src/note/window.js) handed its draft back: put it in the box
   *  that opened it. Nothing is written here — the pane's own 完成 / 发送 does
   *  that, so a 回填 is as undoable as typing into the box by hand. */
  applyNoteDraft(draft, cx) {
    // A window belongs to the pane that opened it: another project's draft is
    // not this pane's to fill.
    if (!this.root || draft.root !== this.root) return;
    const box = this.noteBox(draft.mode, draft.id);
    if (!box) {
      this.say("那个编辑框已经关掉了", null, "danger");
      cx.notify();
      return;
    }
    box.set_value(typeof draft.text === "string" ? draft.text : "");
    cx.notify();
  }

  // ---- comments -----------------------------------------------------------
  // Enter in the detail's comment box: append, keep the last 50, report failure.
  addComment(id, cx) {
    const edit = this.edits.get(id), state = edit ? edit.comment : null;
    const text = state ? state.value().trim() : "";
    if (!state || !text) return;
    state.set_value("");
    this.appendComment(id, text, cx, (failure) => {
      state.set_value(text);
      this.say("评论保存失败：{error}", { error: failure }, "danger");
      cx.notify();
    });
  }

  /** One comment, appended and capped: the write both comment boxes share. */
  appendComment(id, text, cx, onFailure = null, onSuccess = null) {
    this.mutate((doc) => {
      const item = doc.todos.find((entry) => entry.id === id);
      if (!item) return null;
      const at = now();
      item.comments = [...(item.comments || []), { at, by: "me", text }].slice(-50);
      item.updated = at;
      return doc;
    }, cx, onFailure, onSuccess);
  }

  // × on one comment: drop it by position. Archived entries are read-only, so
  // the × is never rendered there and this never runs on the archive document.
  removeComment(id, index, cx) {
    this.mutate((doc) => {
      const item = doc.todos.find((entry) => entry.id === id);
      const comments = item && Array.isArray(item.comments) ? item.comments : null;
      if (!comments || index < 0 || index >= comments.length) return null;
      item.comments = comments.filter((_entry, position) => position !== index);
      item.updated = now();
      return doc;
    }, cx, (failure) => {
      this.say("评论删除失败：{error}", { error: failure }, "danger");
      cx.notify();
    });
  }

  // ---- agent claims → confirm / reject ------------------------------------

  // Entries an agent wrote `done` for that this machine has not accepted yet.
  // Independent of turn tracking: a hand-edited JSON counts too.
  claimedList() {
    if (!this.doc) return [];
    const accepted = confirmedFor(this.confirmed, this.root);
    return this.doc.todos.filter((item) => item.status === "done"
      && typeof item.done_by === "string" && item.done_by.startsWith("agent:")
      && !isAccepted(accepted, item));
  }

  /** Every write re-reads Storage: it feeds every pane and every project, so a
   *  stale in-memory copy would drop another pane's confirmation. */
  saveConfirmed(edit) {
    const stored = pref("confirmed", {});
    const entries = edit(confirmedFor(stored, this.root));
    this.confirmed = confirmedWith(stored, this.root, entries);
    setPref("confirmed", this.confirmed);
  }

  rememberConfirmed(item) {
    if (!this.root) return;
    this.saveConfirmed((entries) => rememberClaim(entries, item));
  }

  forgetConfirmed(id) {
    if (!this.root) return;
    this.saveConfirmed((entries) => forgetClaim(entries, id));
  }

  /** `{ id → done_by }` for the claims the document still shows. */
  liveClaims() {
    const live = new Map();
    for (const item of this.doc ? this.doc.todos : []) {
      if (item.status === "done" && typeof item.done_by === "string" && item.done_by.startsWith("agent:")) {
        live.set(item.id, item.done_by);
      }
    }
    return live;
  }

  /** Drops this project's claims the document no longer shows; `live` maps item
   *  id → `done_by`. Returns whether anything changed. */
  pruneConfirmed(live) {
    const stored = pref("confirmed", {});
    if (!this.root) {
      this.confirmed = stored;
      return false;
    }
    const current = confirmedFor(stored, this.root);
    const kept = pruneClaims(current, live);
    const changed = kept.length !== current.length;
    this.confirmed = changed ? confirmedWith(stored, this.root, kept) : stored;
    return changed;
  }

  // The name(s) behind the claims, for the bar: "pi" or "agent".
  claimedName(list) {
    const names = [...new Set(list
      .map((item) => shortWho(item.done_by))
      .filter(Boolean))];
    return names.length === 1 ? names[0] : "agent";
  }

  /** `[{ item, number }]` for the bar's list, numbered like the rows. */
  claimedEntries() {
    const numbers = this.numbersOf(this.doc ? this.doc.todos : []);
    return this.claimedList().map((item) => ({ item, number: numbers.get(item.id) || 0 }));
  }

  toggleClaimed(cx) {
    this.claimedOpen = !this.claimedOpen;
    cx.notify();
  }

  // 确认: the item is already done — record the acceptance locally and write
  // nothing (no comment, no status change, no file write at all).
  confirmClaimed(cx) {
    const list = this.claimedList();
    if (!list.length) return;
    for (const item of list) this.rememberConfirmed(item);
    this.claimedOpen = false;
    this.say("已确认完成 {n} 项", { n: list.length }, "ok");
    cx.notify();
  }

  // 退回: back to 待办 with all three identity/time fields cleared and no
  // comment — a rejected claim must not look like someone is doing it.
  rejectClaimed(cx) {
    const list = this.claimedList();
    if (!list.length) return;
    const ids = list.map((item) => item.id);
    for (const id of ids) {
      this.forgetConfirmed(id);
      if (this.pending[id]) delete this.pending[id];
    }
    setPref("pending", this.pending);
    this.claimedOpen = false;
    this.mutate((doc) => {
      const at = now();
      let touched = false;
      for (const item of doc.todos) {
        if (!ids.includes(item.id)) continue;
        applyStatus(item, "todo", at);
        item.updated = at;
        touched = true;
      }
      return touched ? doc : null;
    }, cx);
    this.say("已退回 {n} 项，状态改为待办", { n: list.length }, "ok");
    cx.notify();
  }

  // ---- turn end → pending confirmation ------------------------------------

  // Called from the existing 5s reload timer. One "turn ended" event per
  // address per working→idle|done transition; nothing without a working sighting.
  trackAgents(cx) {
    if (!this.doc) return;
    const list = agents();
    const present = new Set(list.map((entry) => entry.address));
    for (const address of Object.keys(this.track)) if (!present.has(address)) delete this.track[address];
    let added = false;
    for (const agent of list) {
      const state = this.track[agent.address] || (this.track[agent.address] = { seenWorking: false, since: 0 });
      if (agent.status === "working") {
        if (!state.seenWorking) {
          state.seenWorking = true;
          state.since = Date.now();
        }
        continue;
      }
      if (!state.seenWorking || (agent.status !== "idle" && agent.status !== "done")) continue;
      const since = state.since;
      state.seenWorking = false;
      state.since = 0;
      if (this.collectFinished(agent.address, since)) added = true;
    }
    if (added) cx.notify();
  }

  // Items sent to `address` before that turn began, at least 10s old.
  collectFinished(address, since) {
    const at = Date.now();
    let touched = false;
    for (const item of this.doc ? this.doc.todos : []) {
      if (item.status !== "doing" || this.pending[item.id]) continue;
      const sent = (item.sent || []).slice(-1)[0];
      if (!sent || sent.to !== address) continue;
      const when = Date.parse(sent.at);
      if (!Number.isFinite(when) || when > since || at - when < 10000) continue;
      this.pending[item.id] = { at: now(), address };
      touched = true;
    }
    if (touched) setPref("pending", this.pending);
    return touched;
  }

  pendingList() {
    return Object.keys(this.pending).map((id) => this.find(id)).filter(Boolean);
  }

  // The program name behind an address, for `done_by` and the bar's text.
  agentNameOf(address) {
    const agent = agents().find((entry) => entry.address === address);
    return (agent && agent.program && (agent.program.name || agent.program.key)) || address || "";
  }

  identityFor(address) {
    const slug = String(this.agentNameOf(address)).toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32);
    return `agent:${slug || "agent"}`;
  }

  clearPending() {
    this.pending = {};
    setPref("pending", this.pending);
  }

  resetTracking(addresses) {
    for (const address of addresses) {
      const state = this.track[address];
      if (!state) continue;
      state.seenWorking = false;
      state.since = 0;
    }
  }

  // 全部完成: the one path that writes `done_by: agent:<name>`.
  confirmPending(cx) {
    const entries = Object.keys(this.pending).map((id) => ({ id, address: this.pending[id].address }));
    if (!entries.length) return;
    this.resetTracking(entries.map((entry) => entry.address));
    this.clearPending();
    this.mutate((doc) => {
      const at = now();
      let touched = false;
      for (const entry of entries) {
        const item = doc.todos.find((todo) => todo.id === entry.id);
        if (!item) continue;
        const name = this.agentNameOf(entry.address);
        item.status = "done";
        item.done_at = at;
        item.done_by = this.identityFor(entry.address);
        item.comments = [...(item.comments || []), {
          at, by: "me", text: tr("经人工确认完成（agent {name} 回合结束）", { name }),
        }].slice(-50);
        item.updated = at;
        touched = true;
      }
      return touched ? doc : null;
    }, cx, null, () => {
      // The person accepted it: it must not come back as an unconfirmed claim.
      for (const entry of entries) {
        const item = this.find(entry.id);
        if (item) this.rememberConfirmed(item);
      }
    });
    this.say("已确认完成 {n} 项", { n: entries.length }, "ok");
    cx.notify();
  }

  // 逐条看: select them, close the bar, let the person decide one by one.
  reviewPending(cx) {
    const ids = Object.keys(this.pending);
    if (!ids.length) return;
    this.resetTracking(ids.map((id) => this.pending[id].address));
    for (const id of ids) if (this.find(id)) this.selected.add(id);
    this.clearPending();
    cx.notify();
  }

  // 忽略: forget the signal without writing; the next send can raise it again.
  ignorePending(cx) {
    this.resetTracking(Object.keys(this.pending).map((id) => this.pending[id].address));
    this.clearPending();
    cx.notify();
  }

  // ---- menu ---------------------------------------------------------------

  // `.herdr/.gitignore` is what keeps the folder out of git by default. Going
  // the other way empties it instead of deleting, so both directions work on
  // every machine herdr runs on.
  async writeGitignore(root) {
    const path = gitignorePath(root), body = this.syncGit ? GITIGNORE_ON : GITIGNORE_OFF;
    const current = await readTextFile(path, { on: this.on }).catch(() => null);
    if (current === body) return;
    try {
      await writeTextFile(path, body, current);
    } catch {
      const again = await readTextFile(path, { on: this.on }).catch(() => null);
      if (again !== body) await writeTextFile(path, body, again);
    }
  }

  toggleSyncGit(cx) {
    this.syncGit = !this.syncGit;
    const root = this.root, next = this.syncGit;
    this.panel = null;
    if (!root) { cx.notify(); return; }
    cx.spawn(async (cx) => {
      try {
        await this.writeGitignore(root);
        if (this.syncGit === next) {
          this.say(next ? "已设为同步到 git：.herdr/ 可以提交了" : "已设为不入库：.herdr/.gitignore 会忽略整个文件夹");
        }
      } catch (error) {
        if (this.syncGit === next) this.say("切换 git 同步失败：{error}", { error: messageOf(error) }, "danger");
      }
      cx.notify();
    });
    cx.notify();
  }

  copyProtocol(cx) {
    cx.spawn(async (cx) => {
      try {
        const source = await readTextFile(docsPath("schema.md"));
        const section = protocolSection(source);
        if (!section) throw new Error(tr("schema.md 里没有协议段"));
        cx.write_to_clipboard(section);
        this.say("协议片段已复制", null, "ok");
      } catch (error) {
        this.say("复制失败：{error}", { error: messageOf(error) }, "danger");
      }
      this.panel = null;
      cx.notify();
    });
    cx.notify();
  }

  /** Opens this panel again in a new tab, rooted at the same project folder so
   *  the new tab lands on the todo file it was copied from (not on home). */
  openInTab(cx) {
    try {
      const args = { mod: "todos" };
      if (typeof this.root === "string" && this.root) args.folder = this.root;
      run("tab.new", args);
      this.panel = null;
    } catch (error) {
      this.say("打开失败：{error}", { error: messageOf(error) }, "danger");
    }
    cx.notify();
  }

  // ---- keyboard -----------------------------------------------------------

  keys(event, cx) {
    const modifiers = event.modifiers || {};
    if (event.key === "escape") {
      if (this.panel) { this.panel = null; cx.stop_propagation(); cx.notify(); return; }
      if (this.confirm) { this.confirm = null; cx.stop_propagation(); cx.notify(); return; }
      if (this.creating) { this.cancelCreate(cx); cx.stop_propagation(); return; }
      if (this.selected.size) { this.selected.clear(); cx.stop_propagation(); cx.notify(); return; }
      if (this.editing) { this.finishEdit(cx); cx.stop_propagation(); return; }
      if (this.expanded) { this.closeDetail(cx); cx.stop_propagation(); return; }
      if (this.isArchiveView()) { this.closeHistory(cx); cx.stop_propagation(); return; }
      return;
    }
    if (event.key === "f" && modifiers.platform) {
      cx.stop_propagation();
      this.search.focus();
      return;
    }
    if (event.key === "n" && modifiers.platform) {
      cx.stop_propagation();
      this.startCreate(cx);
      return;
    }
    if ((event.key === "enter" || event.key === "return") && modifiers.platform && this.selected.size) {
      cx.stop_propagation();
      this.openSend(cx);
    }
  }

  render(cx) {
    // This copy is the send dialog: it draws itself, this pane does not exist here.
    if (this.dialog) return this.dialog.render(cx);
    if (key() !== this.context) this.reload(cx);
    const t = theme();
    // A send finished in the dialog (src/send/dialog.js): read it once here, not in init,
    // because this pane is the one that owns the pick and the bookkeeping.
    const sent = shared(SENT);
    if (sent && typeof sent.at === "number" && sent.at > this.sentAt) {
      // Claim it in this render (so a second render cannot replay it), do the
      // writing from a timer: mutate() spawns.
      this.sentAt = sent.at;
      const payload = sent;
      cx.timer.after(1, (cx) => this.handleSent(payload, cx));
    }
    // A note window (src/note/window.js) handed a draft back: fill this pane's
    // own box from a timer, so the render stays a read.
    const draft = shared(NOTE_DRAFT);
    if (draft && typeof draft.at === "number" && draft.at > this.noteAt) {
      this.noteAt = draft.at;
      cx.timer.after(1, (cx) => this.applyNoteDraft(draft, cx));
    }
    const rows = [ui.header(this, t, cx), ...ui.bars(this, t, cx)];
    if (this.creating) {
      // The create form takes over the pane body: no search, no filters, no list.
      rows.push(ui.createView(this, t, cx));
    } else {
      rows.push(ui.toolbar(this, t, cx), ui.filterSummary(this, t, cx));
      const panel = ui.panels(this, t, cx);
      if (panel) rows.push(panel);
      rows.push(ui.body(this, t, cx));
      // Without a file (or with a broken one) creating cannot be saved: the
      // empty / error state already offers the right action.
      // The archive view is read-only: no new todos, only 恢复.
      // The selection bar owns the bottom edge while something is picked.
      if (this.doc && !this.selected.size && !this.isArchiveView()) rows.push(ui.newButton(this, t, cx));
      const selection = ui.selectionBar(this, t, cx);
      if (selection) rows.push(selection);
    }
    // The settings menu floats over whatever is below it (absolute, so it never
    // pushes the list) and is the last child, so it paints on top.
    const menu = ui.menuOverlay(this, t, cx);
    return v_flex().id("todos").size_full().min_h(0).rounded(10).overflow_hidden().relative()
      .bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_key_down((event, cx) => this.keys(event, cx))
      // A press anywhere outside the menu closes it (the menu stops its own).
      .on_mouse_down("left", (_event, cx) => {
        if (this.panel === "menu") { this.panel = null; cx.notify(); }
        this.handle.focus();
      })
      .children([...rows, menu].filter(Boolean));
  }
}
