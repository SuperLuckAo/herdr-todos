// 数据模型的常量与字段归一化：状态、优先级、身份、run 记账、评论、空文档、id、日期。
// 纯函数：不读文件、不碰 UI；与 cli/todo/schema.py 的同构实现保持字节一致。

export const STATUSES = ["todo", "doing", "blocked", "done"];

export const PRIORITIES = ["p0", "p1", "p2", "p3"];

export const DUE = /^\d{4}-\d{2}-\d{2}$/;

export const IDENTITY = /^(?:me|agent:[a-z0-9_-]{1,32})$/;

export const RUN_KEYS = ["agent", "address", "session", "model", "provider", "cost", "branch", "commit"];

export const COMMENT_LIMIT = 50;

// Done items older than this many days are swept into `archive.json`, so
// `todos.json` stays the size of the work that is still open.
export const KEEP_DONE_DAYS = 7;

export const text = (value, fallback = "") => (typeof value === "string" ? value : fallback);

export const isObject = (value) => Boolean(value) && typeof value === "object" && !Array.isArray(value);

export const messageOf = (error) => (error && error.message) || String(error);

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

export function dayNumber(date) {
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
