// schema v1 文档：解析、归一化（裁剪空值、限制评论条数）、按固定字段顺序序列化。

import { STATUSES, PRIORITIES, DUE, identity, runInfo, commentList, newId, dayNumber, isObject, messageOf, text } from "./schema.js";
import { tr } from "../i18n/index.js";

export const KEYS = ["id", "title", "note", "status", "priority", "due", "tags", "owner", "created", "updated", "done_at", "sent"];

/** Archive documents: the same keys plus the archive stamp, so both writers agree byte for byte. */
export const ARCHIVE_KEYS = [...KEYS, "archived_at", "archived_by", "archived_from"];

export function parseDoc(source) {
  let parsed;
  try {
    parsed = JSON.parse(source);
  } catch (error) {
    throw new Error(tr("JSON 非法：{error}", { error: messageOf(error) }));
  }
  if (!isObject(parsed)) throw new Error(tr("顶层不是 JSON 对象"));
  if (parsed.schema !== 1) {
    const found = parsed.schema === undefined ? tr("缺失") : String(parsed.schema);
    throw new Error(tr("schema 为 {found}，本 mod 只认 schema 1", { found }));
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
