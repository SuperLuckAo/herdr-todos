// Todos: the project board for `<root>/.herdr/todos.json`. This file owns the
// data flow: locating the file, CAS writes with rebase retries, the UI state
// (filter, search, selection, folding, inline edits) and the actions that
// `src/ui/` renders and `src/send/` delivers.
import { View } from "gpui-kit";
import { v_flex, InputState, TextareaState } from "gpui-base";
import { readTextFile, writeTextFile, watchFolder, theme, run, appHome, agents, props, shared, openOverlay } from "herdr";
import { location, resolveRoot, todoPath, archivePath, gitignorePath, GITIGNORE_OFF, GITIGNORE_ON, parseDoc, serialize, serializeArchive, archivedCopy, restoredCopy, EMPTY, newId, today, groupAndSort, groupKey, isBlocked, dueState, numbered } from "./store/index.js";
import { pref, setPref } from "./send/index.js";
import { SendDialog } from "./send/dialog.js";
import { MOD_PREFIX } from "./paths.js";
import * as ui from "./ui/index.js";

// The shared key the send dialog (src/send/dialog.js) writes once a message went
// out; this pane reads it and does the bookkeeping (status, `sent`, the pick).
const SENT = "todos.sent";

// The circle cycles todo → doing → done → todo; `blocked` is set from the detail.
const NEXT = { todo: "doing", doing: "done", done: "todo", blocked: "doing" };
const key = () => JSON.stringify(location());
const messageOf = (error) => (error && error.message) || String(error);
const dirName = (path) => String(path || "").split(/[\\/]/).filter(Boolean).pop() || "";
const now = () => new Date().toISOString();
// `"me"` → 我, `"agent:pi"` → pi (the short name the row badges show).
const shortWho = (who) => {
  const value = typeof who === "string" ? who : "";
  if (!value) return "";
  return value.startsWith("agent:") ? value.slice(6) : value === "me" ? "我" : value;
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
  return at < 0 ? "" : `${text.slice(at).trim()}\n`;
}

export default class Todos extends View {
  init(_props, cx) {
    // Opened as the send dialog (src/send/dialog.js): this copy is the dialog, nothing else.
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
    this.selected = new Set();
    this.expanded = null;
    // `editing` is the id whose inline edit panel is open. Only an open, not yet
    // done item (todo / doing / blocked) may be edited; done is read-only.
    this.editing = null;
    this.edits = new Map();
    // The claimed bar lists three entries; the rest lives behind a click.
    this.claimedOpen = false;
    this.collapsed = pref("collapsed", { done: true });
    this.creating = false;
    this.confirm = null;
    this.panel = null;
    this.notice = null;
    this.conflict = null;
    // The last `todos.sent` value this pane already handled; a value older than
    // the moment this pane started is somebody's past send, not news.
    this.sentAt = Number(shared(SENT)?.at) || 0;

    // Turn-end confirmation: per-address working→idle tracking, plus the items
    // the last turn might have finished (`localStorage["todos.pending"]`).
    this.track = {};
    const storedPending = pref("pending", {});
    this.pending = storedPending && typeof storedPending === "object" && !Array.isArray(storedPending) ? storedPending : {};
    // `localStorage["todos.confirmed"]`: `[{id, done_at}]` for agent-claimed
    // items this machine has already accepted. A new `done_at` reopens it.
    const storedConfirmed = pref("confirmed", []);
    this.confirmed = Array.isArray(storedConfirmed)
      ? storedConfirmed
        .filter((entry) => entry && typeof entry === "object" && typeof entry.id === "string")
        .map((entry) => ({ id: entry.id, done_at: typeof entry.done_at === "string" ? entry.done_at : "" }))
      : [];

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
    this.search = InputState.new({ placeholder: "搜索标题与备注" });
    this.search.on("change", (_event, cx) => this.setQuery(this.search.value(), cx));
    // The create panel's fields: created once, reset on open, never in render.
    this.createForm = {
      title: InputState.new({ placeholder: "要做什么？" }),
      note: TextareaState.new({ placeholder: "详细需求、验收标准…", rows: 4 }),
      due: InputState.new({ placeholder: "YYYY-MM-DD" }),
      tags: InputState.new({ placeholder: "用空格分隔，例如 ui api" }),
      priority: "p2",
    };
    this.createForm.title.on("submit", (_event, cx) => this.commitCreate(cx));
    this.createForm.note.on("submit", (_event, cx) => this.commitCreate(cx));
    this.createForm.due.on("submit", (_event, cx) => this.commitCreate(cx));
    // Re-render while typing so the 创建 button reflects an empty title.
    this.createForm.title.on("change", (_event, cx) => cx.notify());
    trackFocus("search", this.search);
    trackFocus("create.title", this.createForm.title);
    trackFocus("create.note", this.createForm.note);
    trackFocus("create.due", this.createForm.due);
    trackFocus("create.tags", this.createForm.tags);

    this.reload(cx);
    cx.timer.every(5000, (cx) => {
      this.trackAgents(cx);
      this.reload(cx, true);
    });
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
        const changed = source !== this.raw;
        this.root = root;
        this.on = on;
        this.raw = source;
        this.error = null;
        this.doc = null;
        if (source !== null) {
          try {
            this.doc = parseDoc(source);
          } catch (error) {
            this.error = messageOf(error);
          }
        }
        // A refresh must not keep selected or edited items that are gone.
        const present = new Set(this.doc ? this.doc.todos.map((item) => item.id) : []);
        for (const id of [...this.selected]) if (!present.has(id)) this.selected.delete(id);
        let pruned = false;
        for (const id of Object.keys(this.pending)) {
          if (!present.has(id)) {
            delete this.pending[id];
            pruned = true;
          }
        }
        if (pruned) setPref("pending", this.pending);
        if (this.pruneConfirmed(present)) setPref("confirmed", this.confirmed);
        if (this.expanded && !present.has(this.expanded)) this.closeDetail();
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

  /**
   * The only write path: read the current text, let `change` apply exactly one
   * edit to a fresh document, then write with that text as the expected value.
   * A mismatch re-reads and rebases on the newer document, at most three times;
   * after that the conflict bar says so instead of overwriting.
   */
  mutate(change, cx, onFailure = null, onSuccess = null) {
    const root = this.root, on = this.on, context = this.context;
    // Never swallow a person's edit: say why nothing was written.
    const refuse = (text) => {
      if (onFailure) onFailure(text);
      else {
        this.notice = { text, tone: "danger" };
        cx.notify();
      }
    };
    if (!root || !this.doc || this.error || this.busy) {
      refuse(this.error ? `无法写入：${this.error}`
        : this.busy ? "正在写入，请稍后再试"
          : "清单还没准备好，请稍后再试");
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
          if (source === null) throw new Error("待办文件不见了");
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
        if (key() === context) this.notice = { text: `初始化失败：${messageOf(error)}`, tone: "danger" };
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
      source = await readTextFile(`${appHome()}/${MOD_PREFIX}docs/schema.md`);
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
    return this.doc ? this.doc.todos.filter((item) => item.status !== "done").length : 0;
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
    return this.collapsed[status] === true;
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
    const todos = this.doc ? this.doc.todos : [];
    return todos.filter((item) => !this.matchesFilters(item)).length;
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
      // The two documents do not share ids: the pick and the open card must go.
      this.selected.clear();
      this.editing = null;
      this.closeDetail();
      this.expanded = null;
      if (value === "archived") this.ensureArchive(cx);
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
    const numbers = numbered(source);
    const query = this.query.trim().toLowerCase();
    const visible = source.filter((item) => {
      if (query && !`${item.title} ${item.note || ""}`.toLowerCase().includes(query)) return false;
      return this.isArchiveView() ? true : this.matchesFilters(item);
    });
    if (this.isArchiveView()) {
      // One read-only bucket, newest archive first: history is read by time, not
      // by status (the status of an archived item is only a fact).
      const items = [...visible].sort((a, b) => String(b.archived_at || "").localeCompare(String(a.archived_at || "")));
      if (!items.length) return [];
      return [{ status: "archived", items: items.map((item) => ({ item, number: numbers.get(item.id) || 0 })) }];
    }
    const groups = groupAndSort(visible).map((group) => ({
      status: group.status,
      items: group.items.map((item) => ({ item, number: numbers.get(item.id) || 0 })),
    }));
    // While looking for something, an empty group is just noise.
    return this.filterCount() || query ? groups.filter((group) => group.items.length) : groups;
  }

  // The selected todos, with their inline numbers.
  picked() {
    const source = this.sourceItems();
    const numbers = numbered(source);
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
    this.collapsed = { ...this.collapsed, [status]: !this.isCollapsed(status) };
    setPref("collapsed", this.collapsed);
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
      this.notice = { text: "标题不能为空", tone: "danger" };
      cx.notify();
      return;
    }
    const due = form.due.value().trim();
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) {
      this.notice = { text: "截止日期写成 YYYY-MM-DD", tone: "danger" };
      cx.notify();
      return;
    }
    const tags = form.tags.value().split(/[\s,]+/).map((tag) => tag.replace(/^#/, "").trim()).filter(Boolean);
    const entry = { title, note: form.note.value().trim(), priority: form.priority, due: due || null, tags };
    this.creating = false;
    this.notice = null;
    this.add(entry, cx);
  }

  add(entry, cx) {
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
      });
      return doc;
    }, cx);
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

  cycle(id, cx) {
    if (this.isArchiveView()) return;
    const item = this.find(id);
    if (item) this.setStatus(id, NEXT[item.status] || "todo", cx);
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
      this.notice = { text: "这一条现在不可编辑", tone: "danger" };
      cx.notify();
      return;
    }
    const title = edit.title.value().trim();
    if (!title) {
      this.notice = { text: "标题不能为空", tone: "danger" };
      cx.notify();
      return;
    }
    const due = edit.due.value().trim();
    if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) {
      this.notice = { text: "截止日期写成 YYYY-MM-DD", tone: "danger" };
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
      this.notice = { text: `保存失败：${failure}（草稿还在）`, tone: "danger" };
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
      this.notice = { text: "这一条现在不可编辑", tone: "danger" };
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
      note: TextareaState.new({ value: item.note || "", placeholder: "备注", rows: 3 }),
      due: InputState.new({ value: item.due || "", placeholder: "YYYY-MM-DD" }),
      tags: InputState.new({ value: (item.tags || []).join(" "), placeholder: "用空格分隔，例如 ui api" }),
      comment: InputState.new({ placeholder: "添加评论…" }),
      // Draft-only fields: the item is not touched until 完成.
      priority: item.priority || "p2",
    };
    // No change/blur listeners on the draft fields: typing writes nothing.
    edit.comment.on("submit", (_event, cx) => this.addComment(item.id, cx));
    for (const [name, state] of [["title", edit.title], ["note", edit.note], ["due", edit.due], ["tags", edit.tags], ["comment", edit.comment]]) {
      if (this.trackFocus) this.trackFocus(`edit.${item.id}.${name}`, state);
    }
    return edit;
  }

  closeDetail(cx) {
    const id = this.expanded;
    this.expanded = null;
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

  toggleSelect(id, cx) {
    if (this.selected.has(id)) this.selected.delete(id);
    else this.selected.add(id);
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
    this.mutate((doc) => {
      const before = doc.todos.length;
      doc.todos = doc.todos.filter((item) => !ids.includes(item.id));
      return doc.todos.length === before ? null : doc;
    }, cx);
    cx.notify();
  }

  // ---- archive ------------------------------------------------------------
  // Archived todos live in `.herdr/archive.json`, a document with the same
  // schema: the list stays small, and history is only read when 已归档 is open.

  isArchiveView() {
    return this.filterState.status === "archived";
  }

  // The list the panel is showing: the open todos, or the archive view.
  sourceItems() {
    if (this.isArchiveView()) return this.archiveDoc ? this.archiveDoc.todos : [];
    return this.doc ? this.doc.todos : [];
  }

  archiveItems() {
    return this.archiveDoc ? this.archiveDoc.todos : [];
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
    this.moveItems([...this.selected], "archive", cx);
  }

  restoreSelected(cx) {
    if (!this.isArchiveView()) return;
    this.moveItems([...this.selected], "restore", cx);
  }

  archiveOne(id, cx) {
    this.moveItems([id], "archive", cx);
  }

  restoreOne(id, cx) {
    this.moveItems([id], "restore", cx);
  }

  /**
   * 归档 / 恢复: moves entries between the two documents with a compare-and-swap
   * on each (archive written first, so a crashed move leaves a copy, never a
   * lost entry), retried on a stale snapshot like every other write.
   */
  moveItems(ids, direction, cx) {
    const wanted = new Set(Array.isArray(ids) ? ids : []);
    if (!wanted.size) return;
    const root = this.root, on = this.on, context = this.context;
    const toArchive = direction === "archive";
    const refuse = (text) => {
      this.notice = { text, tone: "danger" };
      cx.notify();
    };
    if (!root || !this.doc || this.error || this.busy) {
      refuse(this.error ? `无法写入：${this.error}`
        : this.busy ? "正在写入，请稍后再试"
          : "清单还没准备好，请稍后再试");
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
          if (listSource === null) throw new Error("待办文件不见了");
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
        this.selected.clear();
        if (this.expanded && !this.sourceItems().some((item) => item.id === this.expanded)) this.closeDetail();
        if (failure) this.notice = { text: `归档写盘失败：${failure}`, tone: "danger" };
        else if (moved) this.notice = { text: `${toArchive ? "已归档" : "已恢复"} ${moved} 项`, tone: "ok" };
        cx.notify();
      }
    });
  }

  // ---- sending ------------------------------------------------------------

  /** Opens the send dialog as an overlay: the pane keeps its scroll, its pick and
   *  its list (no in-pane page swap), and the dialog owns the note and the target. */
  openSend(cx) {
    if (this.isArchiveView()) return;
    if (!this.selected.size) return;
    const picked = this.picked();
    if (!picked.length) return;
    this.panel = null;
    try {
      openOverlay({
        mod: "todos", kind: "dialog", width: 640, height: 560,
        props: {
          dialog: "send",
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
      this.notice = { text: `对话框没能打开：${messageOf(error)}`, tone: "danger" };
    }
    cx.notify();
  }

  /** The dialog reported a send: clear the pick, toast, and write the optional
   *  bookkeeping (status → doing plus a `sent` record) once per send. */
  handleSent(sent, cx) {
    const ids = Array.isArray(sent.ids) ? sent.ids : [];
    this.selected = new Set([...this.selected].filter((id) => !ids.includes(id)));
    this.notice = { text: sent.to ? `已发送给 ${sent.to}` : "已发送", tone: "ok" };
    this.markSent(ids, String(sent.to || ""), String(sent.text || ""), cx);
    cx.notify();
  }

  // Optional bookkeeping after a send: status → doing, a `sent` record (cap 5).
  // The pref is re-read here, so a toggle inside the dialog applies right away.
  markSent(ids, to, message, cx) {
    if (!pref("send.mark", true) || ids.length === 0) return;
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

  // ---- comments -----------------------------------------------------------
  // Enter in the detail's comment box: append, keep the last 50, report failure.
  addComment(id, cx) {
    const edit = this.edits.get(id), state = edit ? edit.comment : null;
    const text = state ? state.value().trim() : "";
    if (!state || !text) return;
    state.set_value("");
    this.mutate((doc) => {
      const item = doc.todos.find((entry) => entry.id === id);
      if (!item) return null;
      const at = now();
      item.comments = [...(item.comments || []), { at, by: "me", text }].slice(-50);
      item.updated = at;
      return doc;
    }, cx, (failure) => {
      state.set_value(text);
      this.notice = { text: `评论保存失败：${failure}`, tone: "danger" };
      cx.notify();
    });
  }

  // ---- agent claims → confirm / reject ------------------------------------

  // Entries an agent wrote `done` for that this machine has not accepted yet.
  // Independent of turn tracking: a hand-edited JSON counts too.
  claimedList() {
    if (!this.doc) return [];
    return this.doc.todos.filter((item) => item.status === "done"
      && typeof item.done_by === "string" && item.done_by.startsWith("agent:")
      && !this.isConfirmed(item.id, item.done_at));
  }

  isConfirmed(id, doneAt) {
    const stamp = typeof doneAt === "string" ? doneAt : "";
    return this.confirmed.some((entry) => entry.id === id && entry.done_at === stamp);
  }

  rememberConfirmed(id, doneAt) {
    const stamp = typeof doneAt === "string" ? doneAt : "";
    this.confirmed = [...this.confirmed.filter((entry) => entry.id !== id), { id, done_at: stamp }];
    setPref("confirmed", this.confirmed);
  }

  forgetConfirmed(id) {
    const next = this.confirmed.filter((entry) => entry.id !== id);
    if (next.length === this.confirmed.length) return;
    this.confirmed = next;
    setPref("confirmed", this.confirmed);
  }

  // Drops ids that left the document (nothing else prunes the array).
  pruneConfirmed(present) {
    const next = this.confirmed.filter((entry) => present.has(entry.id));
    if (next.length === this.confirmed.length) return false;
    this.confirmed = next;
    return true;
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
    const numbers = numbered(this.doc ? this.doc.todos : []);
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
    for (const item of list) this.rememberConfirmed(item.id, item.done_at);
    this.claimedOpen = false;
    this.notice = { text: `已确认完成 ${list.length} 项`, tone: "ok" };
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
    this.notice = { text: `已退回 ${list.length} 项，状态改为待办`, tone: "ok" };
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
          at, by: "me", text: `经人工确认完成（agent ${name} 回合结束）`,
        }].slice(-50);
        item.updated = at;
        // The person just confirmed it: it must not come back as an unconfirmed claim.
        this.rememberConfirmed(item.id, item.done_at);
        touched = true;
      }
      return touched ? doc : null;
    }, cx);
    this.notice = { text: `已确认完成 ${entries.length} 项`, tone: "ok" };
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
          this.notice = {
            text: next ? "已设为同步到 git：.herdr/ 可以提交了" : "已设为不入库：.herdr/.gitignore 会忽略整个文件夹",
            tone: "ok",
          };
        }
      } catch (error) {
        if (this.syncGit === next) this.notice = { text: `切换 git 同步失败：${messageOf(error)}`, tone: "danger" };
      }
      cx.notify();
    });
    cx.notify();
  }

  copyProtocol(cx) {
    cx.spawn(async (cx) => {
      try {
        const source = await readTextFile(`${appHome()}/${MOD_PREFIX}docs/schema.md`);
        const section = protocolSection(source);
        if (!section) throw new Error("schema.md 里没有协议段");
        cx.write_to_clipboard(section);
        this.notice = { text: "协议片段已复制", tone: "ok" };
      } catch (error) {
        this.notice = { text: `复制失败：${messageOf(error)}`, tone: "danger" };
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
      this.notice = { text: `打开失败：${messageOf(error)}`, tone: "danger" };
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
