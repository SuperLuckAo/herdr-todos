// Data layer for the Todos mod: where the file is, what schema v1 means,
// how it serializes back, how rows order, how refs resolve. No UI here.
import { spaces, panes, focused, exec, readTextFile, writeTextFile } from "herdr";

export const STATUSES = ["todo", "doing", "blocked", "done"];
export const PRIORITIES = ["p0", "p1", "p2", "p3"];

const DUE = /^\d{4}-\d{2}-\d{2}$/;
const IDENTITY = /^(?:me|agent:[a-z0-9_-]{1,32})$/;
const RUN_KEYS = ["agent", "address", "session", "model", "provider", "cost", "branch", "commit"];
const COMMENT_LIMIT = 50;
const text = (value, fallback = "") => (typeof value === "string" ? value : fallback);
const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const messageOf = (error) => (error && error.message) || String(error);

/** `"me"` / `"agent:<name>"`, anything else `null` (same regex in `bin/todo`). */
export const identity = (value) => (typeof value === "string" && IDENTITY.test(value) ? value : null);

/** Only the 8 known run keys, strings, trimmed; empty dropped; all-empty -> null. */
export function runInfo(value) {
  if (!isObject(value)) return null;
  const out = {};
  for (const name of RUN_KEYS) {
    const entry = text(value[name]).trim();
    if (entry) out[name] = entry;
  }
  return Object.keys(out).length ? out : null;
}

/** Keeps non-empty-text comments in insertion order, newest 50 (drops oldest). */
export function commentList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (!isObject(item)) continue;
    const body = text(item.text);
    if (!body.trim()) continue;
    out.push({ at: text(item.at), by: identity(item.by), text: body });
  }
  return out.length > COMMENT_LIMIT ? out.slice(-COMMENT_LIMIT) : out;
}

/** `{ cwd, on }` for the pane the person is looking at, same rules as `changes`. */
export function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on: space?.machine ?? null };
}

/** The git top level of `cwd` (so a subfolder shares one list), else `cwd`. */
export async function resolveRoot(cwd, on = null) {
  if (!cwd) return null;
  try {
    const result = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
    const top = result.code === 0 ? result.stdout.trim() : "";
    return top || cwd;
  } catch {
    return cwd;
  }
}

/** `<root>/.herdr/todos.json`. */
export function todoPath(root) {
  return `${String(root || "").replace(/[\\/]+$/, "")}/.herdr/todos.json`;
}

/**
 * `<root>/.herdr/archive.json` — archived todos live in their own file so the
 * list the panel reads on every refresh never grows with history. Nothing reads
 * this file until the 已归档 view is opened.
 */
export function archivePath(root) {
  return `${String(root || "").replace(/[\\/]+$/, "")}/.herdr/archive.json`;
}

/** `.herdr/.gitignore`: `*` keeps the folder out of git, empty lets it in. */
export function gitignorePath(root) {
  return `${String(root || "").replace(/[\\/]+$/, "")}/.herdr/.gitignore`;
}

/** What `.herdr/.gitignore` holds while the todos stay out of git. */
export const GITIGNORE_OFF = "# Herdr 待办默认不入库：在面板里勾选「同步到 git」或删掉本文件即可入库\n*\n!.gitignore\n";
/** Nothing is tracked once the todos go into git, except the lock file. */
export const GITIGNORE_ON = "# Herdr 待办：随项目入库（锁文件不入库）\n*.lock\n";

/** A fresh, empty schema 1 document. */
export function EMPTY(project) {
  return { schema: 1, project: text(project), updated: new Date().toISOString(), todos: [] };
}

/** `t-` + base36 milliseconds + 2 random base36 digits: unique without a counter. */
export function newId() {
  const random = Math.floor(Math.random() * 36 * 36).toString(36).padStart(2, "0");
  return `t-${Date.now().toString(36)}${random}`;
}

/** Today on this machine, `YYYY-MM-DD`. */
export function today(now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function dayNumber(date) {
  if (typeof date !== "string" || !DUE.test(date)) return null;
  const [y, m, d] = date.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d);
  if (!Number.isFinite(ms)) return null;
  // Date.UTC rolls over out-of-range days (2026-13-40 -> 2027-02-09); the CLI
  // drops such dates, so the panel must too — same bytes, same meaning.
  const check = new Date(ms);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) return null;
  return Math.floor(ms / 86400000);
}

/**
 * Parses a document. Throws on invalid JSON, on a non-object top level and on
 * any other schema than 1 — the caller must go read-only and never write back.
 */
export function parseDoc(source) {
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch (error) {
    throw new Error(`JSON 非法：${messageOf(error)}`);
  }
  if (!isObject(parsed)) throw new Error("顶层不是 JSON 对象");
  if (parsed.schema !== 1) {
    const found = parsed.schema === undefined ? "缺失" : String(parsed.schema);
    throw new Error(`schema 为 ${found}，本 mod 只认 schema 1`);
  }
  return normalize(parsed);
}

function canonical(entry, title, status, now) {
  const created = text(entry.created) || now;
  return {
    id: text(entry.id) || newId(),
    title,
    note: text(entry.note),
    status,
    priority: PRIORITIES.includes(entry.priority) ? entry.priority : "p2",
    due: dayNumber(entry.due) === null ? null : entry.due,
    tags: Array.isArray(entry.tags)
      ? entry.tags.filter((tag) => typeof tag === "string" && tag.trim()).map((tag) => tag.trim())
      : [],
    owner: typeof entry.owner === "string" ? entry.owner : null,
    created,
    updated: text(entry.updated) || created,
    done_at: typeof entry.done_at === "string" ? entry.done_at : null,
    sent: Array.isArray(entry.sent)
      ? entry.sent.filter(isObject).slice(-5).map((s) => ({ at: text(s.at), to: text(s.to), text: text(s.text) }))
      : [],
    created_by: identity(entry.created_by),
    done_by: identity(entry.done_by),
    doing_by: identity(entry.doing_by),
    // Only archive documents carry these; the list document drops them on write.
    archived_at: typeof entry.archived_at === "string" ? entry.archived_at : null,
    archived_by: identity(entry.archived_by),
    archived_from: STATUSES.includes(entry.archived_from) ? entry.archived_from : null,
    run: runInfo(entry.run),
    comments: commentList(entry.comments),
  };
}

/** Fills defaults, drops entries without a title or with an unknown status. */
export function normalize(doc) {
  const source = isObject(doc) ? doc : {};
  const now = text(source.updated) || new Date().toISOString();
  const todos = [];
  for (const entry of Array.isArray(source.todos) ? source.todos : []) {
    if (!isObject(entry)) continue;
    const title = text(entry.title).trim();
    if (!title) continue;
    if (!STATUSES.includes(entry.status)) continue;
    todos.push(canonical(entry, title, entry.status, now));
  }
  return { schema: 1, project: text(source.project), updated: now, todos };
}

export const KEYS = ["id", "title", "note", "status", "priority", "due", "tags", "owner", "created", "updated", "done_at", "sent"];
/** Archive documents: the same keys plus the archive stamp, so both writers agree byte for byte. */
export const ARCHIVE_KEYS = [...KEYS, "archived_at", "archived_by", "archived_from"];

// A fixed key order is what makes two documents comparable as strings.
function pick(item, keys = KEYS) {
  const out = {};
  for (const name of keys) out[name] = item[name] === undefined ? null : item[name];
  out.note = text(out.note);
  out.tags = Array.isArray(out.tags) ? out.tags.filter((tag) => typeof tag === "string") : [];
  out.sent = Array.isArray(out.sent) ? out.sent.filter(isObject) : [];
  out.due = dayNumber(out.due) === null ? null : out.due;
  out.owner = typeof out.owner === "string" ? out.owner : null;
  out.done_at = typeof out.done_at === "string" ? out.done_at : null;
  out.status = STATUSES.includes(out.status) ? out.status : "todo";
  out.priority = PRIORITIES.includes(out.priority) ? out.priority : "p2";
  for (const name of ["id", "title", "created", "updated"]) out[name] = text(out[name]);
  const createdBy = identity(item.created_by);
  if (createdBy) out.created_by = createdBy;
  const doneBy = identity(item.done_by);
  if (doneBy) out.done_by = doneBy;
  const doingBy = identity(item.doing_by);
  if (doingBy) out.doing_by = doingBy;
  const run = runInfo(item.run);
  if (run) out.run = run;
  const comments = commentList(item.comments);
  if (comments.length) out.comments = comments;
  return out;
}

/** 2-space indent, trailing newline, `todos` sorted by id. */
function serializeDoc(doc, keys) {
  const source = isObject(doc) ? doc : {};
  const todos = (Array.isArray(source.todos) ? source.todos : [])
    .filter(isObject)
    .sort((a, b) => String(a.id ?? "").localeCompare(String(b.id ?? "")))
    .map((item) => pick(item, keys));
  const out = {
    schema: 1,
    project: text(source.project),
    updated: text(source.updated) || new Date().toISOString(),
    todos,
  };
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** The `.herdr/todos.json` layout (no archive keys). */
export function serialize(doc) {
  return serializeDoc(doc, KEYS);
}

/** The `.herdr/archive.json` layout (`bin/todo` writes the same bytes). */
export function serializeArchive(doc) {
  return serializeDoc(doc, ARCHIVE_KEYS);
}

/** The archived copy of `item`: stamps who/when and keeps the original status. */
export function archivedCopy(item, at, by) {
  return { ...item, archived_at: at, archived_by: by, archived_from: item.status, updated: at };
}

/** The todo a restored item becomes: back to 待办, archive stamp dropped. */
export function restoredCopy(item, at) {
  return {
    ...item,
    status: "todo",
    archived_at: null,
    archived_by: null,
    archived_from: null,
    done_at: null,
    done_by: null,
    doing_by: null,
    updated: at,
  };
}

function sortKey(item, reference) {
  const day = dayNumber(item.due);
  const ref = dayNumber(reference);
  return {
    late: day !== null && ref !== null && day < ref ? 0 : 1,
    due: day === null ? Number.MAX_SAFE_INTEGER : day,
    priority: Math.max(0, PRIORITIES.indexOf(item.priority)),
  };
}

function compare(a, b, reference) {
  const ka = sortKey(a, reference), kb = sortKey(b, reference);
  if (ka.late !== kb.late) return ka.late - kb.late;
  if (ka.due !== kb.due) return ka.due - kb.due;
  if (ka.priority !== kb.priority) return ka.priority - kb.priority;
  return String(b.created ?? "").localeCompare(String(a.created ?? ""));
}

/**
 * The three groups the panel draws: `blocked` is a marker, not a bucket — a
 * blocked todo is shown under 待办.
 */
export const GROUP_STATUSES = ["todo", "doing", "done"];

/** The group an item is listed in: `blocked` folds into `todo`. */
export function groupKey(item) {
  const status = isObject(item) ? item.status : null;
  return status === "blocked" ? "todo" : status;
}

/**
 * Derived 阻塞: the stored `blocked` status, or an open item (`todo`/`doing`)
 * whose due date is before today.
 */
export function isBlocked(item, reference) {
  if (!isObject(item)) return false;
  if (item.status === "blocked") return true;
  if (item.status !== "todo" && item.status !== "doing") return false;
  const day = dayNumber(item.due);
  const ref = dayNumber(reference) ?? dayNumber(today());
  return day !== null && ref !== null && day < ref;
}

/** `[{ status, items }]` in group order, each group: overdue, due, priority, newest. */
export function groupAndSort(todos) {
  const list = Array.isArray(todos) ? todos.filter((item) => isObject(item)) : [];
  const reference = today();
  return GROUP_STATUSES.map((status) => ({
    status,
    items: list.filter((item) => groupKey(item) === status).sort((a, b) => compare(a, b, reference)),
  }));
}

/**
 * `"overdue"` before today, `"today"`, `"soon"` within three days, else null.
 * `todayArg` is `YYYY-MM-DD`; omitted it means this machine's today.
 */
export function dueState(due, todayArg) {
  const day = dayNumber(due);
  if (day === null) return null;
  const reference = dayNumber(todayArg) ?? dayNumber(today());
  if (reference === null) return null;
  if (day < reference) return "overdue";
  if (day === reference) return "today";
  if (day - reference <= 3) return "soon";
  return null;
}

/**
 * The number each todo shows as `#n`: creation order over the whole document, so
 * a number keeps naming the same todo while statuses, filters and sorting move.
 */
export function numbered(todos) {
  const list = Array.isArray(todos) ? todos.filter(isObject) : [];
  const ordered = [...list].sort((a, b) => {
    const left = String(a.created || ""), right = String(b.created || "");
    if (left !== right) return left < right ? -1 : 1;
    return String(a.id || "") < String(b.id || "") ? -1 : 1;
  });
  return new Map(ordered.map((item, index) => [item.id, index + 1]));
}

/**
 * A todo by inline number (`#3`, `3` — creation order, see `numbered`), by full
 * id, or by an unambiguous id prefix. Null when absent or ambiguous.
 */
export function resolveRef(todos, ref) {
  const list = Array.isArray(todos) ? todos.filter(isObject) : [];
  const wanted = String(ref ?? "").trim();
  if (!wanted || !list.length) return null;
  const match = /^#?(\d+)$/.exec(wanted);
  if (match) {
    const wanted_number = Number(match[1]);
    const numbers = numbered(list);
    return list.find((item) => numbers.get(item.id) === wanted_number) || null;
  }
  const exact = list.find((item) => item.id === wanted);
  if (exact) return exact;
  const matches = list.filter((item) => typeof item.id === "string" && item.id.startsWith(wanted));
  return matches.length === 1 ? matches[0] : null;
}

/** Reads the file: `{ path, text, doc, error }`; `text` null when it does not exist. */
export async function readDoc(root, on = null) {
  const path = todoPath(root);
  const source = await readTextFile(path, { on });
  if (source === null) return { path, text: null, doc: null, error: null };
  try {
    return { path, text: source, doc: parseDoc(source), error: null };
  } catch (error) {
    return { path, text: source, doc: null, error: messageOf(error) };
  }
}

/** Reads `.herdr/archive.json`; same shape as `readDoc`, `text` null when absent. */
export async function readArchive(root, on = null) {
  const path = archivePath(root);
  const source = await readTextFile(path, { on });
  if (source === null) return { path, text: null, doc: null, error: null };
  try {
    return { path, text: source, doc: parseDoc(source), error: null };
  } catch (error) {
    return { path, text: source, doc: null, error: messageOf(error) };
  }
}

/**
 * Compare-and-swap write; `expected` must equal what is there (null: new file).
 * `writeTextFile` has no `on`, so writes are local to this machine.
 */
export async function writeDoc(root, doc, expected) {
  return writeTextFile(todoPath(root), serialize(doc), expected === undefined ? null : expected);
}
