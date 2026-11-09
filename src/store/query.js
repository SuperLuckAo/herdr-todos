// 查询：分组、排序（优先级 → 截止 → 更新时间）、编号、引用解析、到期状态。

import { KEEP_DONE_DAYS, PRIORITIES, dayNumber, isObject, today } from "./schema.js";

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

/** Ids of done items older than `days`: the sweep moves them to the archive. */
export function staleDoneIds(todos, nowMs = Date.now(), days = KEEP_DONE_DAYS) {
  const cutoff = nowMs - days * 86400000;
  return (Array.isArray(todos) ? todos : [])
    .filter((item) => isObject(item) && item.status === "done" && typeof item.done_at === "string")
    .filter((item) => {
      const ms = Date.parse(item.done_at);
      return Number.isFinite(ms) && ms < cutoff;
    })
    .map((item) => item.id);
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
