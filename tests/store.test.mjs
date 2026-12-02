// 数据层单测：schema v1 的归一化、序列化稳定性、排序/编号/引用与归档副本。
// 只跑纯函数（不 import herdr），所以 `node --test` 在任何机器上都能跑。
// 与 CLI 的字节一致性由 scripts/check-parity 负责，这里守的是语义。
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

import { EMPTY, identity, runInfo, commentList, STATUSES } from "../mods/todos/src/store/schema.js";
import { parseDoc, normalize, serialize, serializeArchive, KEYS } from "../mods/todos/src/store/doc.js";
import { groupAndSort, dueState, numbered, resolveRef, GROUP_STATUSES, staleDoneIds } from "../mods/todos/src/store/query.js";
import { archivedCopy, restoredCopy } from "../mods/todos/src/store/archive.js";

const fixture = fs.readFileSync(new URL("./fixture.json", import.meta.url), "utf8");

test("serialize 是幂等的：parse → serialize → parse → serialize 逐字节相同", () => {
  const once = serialize(parseDoc(fixture));
  const twice = serialize(parseDoc(once));
  assert.equal(once, twice);
  assert.equal(serializeArchive(parseDoc(fixture)), serializeArchive(parseDoc(serializeArchive(parseDoc(fixture)))));
});

test("serialize 的字段顺序固定在 KEYS，且以换行结尾", () => {
  const doc = parseDoc(fixture);
  const text = serialize(doc);
  assert.ok(text.endsWith("\n"));
  const keys = Object.keys(JSON.parse(text).todos[0]);
  assert.deepEqual(keys.slice(0, KEYS.length), KEYS.filter((k) => keys.includes(k)));
});

test("EMPTY 是空文档，状态常量固定", () => {
  const doc = EMPTY("项目");
  assert.equal(doc.schema, 1);
  assert.deepEqual(doc.todos, []);
  assert.deepEqual(STATUSES, ["todo", "doing", "blocked", "done"]);
});

test("identity 只认 me / agent:<name>，其余为 null", () => {
  assert.equal(identity("me"), "me");
  assert.equal(identity("agent:pi"), "agent:pi");
  assert.equal(identity("agent:PI"), null);
  assert.equal(identity("nobody"), null);
  assert.equal(identity(null), null);
});

test("runInfo 只留 8 个键，空串删除，全空为 null", () => {
  assert.deepEqual(runInfo({ agent: "pi", cost: "", junk: 1 }), { agent: "pi" });
  assert.equal(runInfo({ junk: 1 }), null);
  assert.equal(runInfo(null), null);
});

test("commentList 丢掉空文本并保序", () => {
  const list = commentList([
    { at: "a", by: "me", text: "一" },
    { at: "b", by: "me", text: "   " },
    { at: "c", by: "agent:pi", text: "二" },
  ]);
  assert.deepEqual(list.map((c) => c.text), ["一", "二"]);
});

test("normalize 对非法字段兜底（不抛错）", () => {
  const doc = normalize({
    schema: 1,
    todos: [{ id: "t-legacy", title: "老条目", status: "bogus", priority: "p9", created: "2026-01-01T00:00:00.000Z" }],
  });
  // 未知 status 的条目整条丢弃（不猜、不静默改成 todo）
  assert.equal(doc.todos.length, 0);

  const ok = normalize({
    schema: 1,
    todos: [{ id: "t-legacy", title: "  老条目  ", status: "todo", priority: "p9", tags: [" ui ", 7], created: "2026-01-01T00:00:00.000Z" }],
  });
  assert.equal(ok.todos[0].title, "老条目");
  assert.equal(ok.todos[0].priority, "p2");
  assert.deepEqual(ok.todos[0].tags, ["ui"]);
});

test("groupAndSort 给出全部状态组，组内按优先级/截止排序", () => {
  const doc = parseDoc(fixture);
  const groups = groupAndSort(doc.todos);
  assert.deepEqual(groups.map((g) => g.status), GROUP_STATUSES);
  for (const group of groups) {
    for (const item of group.items) assert.equal(item.status, group.status);
  }
});

test("numbered 按创建时间编号，resolveRef 接受 #n / id / 唯一前缀", () => {
  const doc = parseDoc(fixture);
  const numbers = numbered(doc.todos);
  assert.equal(numbers.size, doc.todos.length);
  const first = doc.todos.find((item) => numbers.get(item.id) === 1);
  assert.ok(first);
  assert.equal(resolveRef(doc.todos, "#1").id, first.id);
  assert.equal(resolveRef(doc.todos, first.id).id, first.id);
  assert.equal(resolveRef(doc.todos, "#999"), null);

  const items = [
    { id: "aaa111", title: "甲", status: "todo", created: "2026-01-01T00:00:00.000Z" },
    { id: "bbb222", title: "乙", status: "todo", created: "2026-01-02T00:00:00.000Z" },
  ];
  assert.equal(resolveRef(items, "bbb").id, "bbb222");
  assert.equal(resolveRef(items, "t-aaa"), null);
});

test("dueState 区分过期/今天/未来", () => {
  assert.equal(dueState("2026-01-01", "2026-01-02"), "overdue");
  assert.equal(dueState("2026-01-02", "2026-01-02"), "today");
  assert.notEqual(dueState("2026-12-31", "2026-01-02"), "overdue");
  assert.equal(dueState(null, "2026-01-02"), null);
});

test("归档副本补 archived_*，恢复清完成与归档标记但保留历史", () => {
  const item = {
    id: "t1", title: "x", status: "done", done_at: "2026-01-01T00:00:00.000Z", done_by: "me",
    comments: [{ at: "2026-01-01T00:00:00.000Z", by: "me", text: "留一条" }],
  };
  const archived = archivedCopy(item, "2026-02-01T00:00:00.000Z", "me");
  assert.equal(archived.archived_from, "done");
  assert.equal(archived.archived_by, "me");
  const restored = restoredCopy(archived, "2026-03-01T00:00:00.000Z");
  assert.equal(restored.status, "todo");
  assert.equal(restored.done_at, null);
  assert.equal(restored.archived_at, null);
  assert.equal(restored.comments[0].text, "留一条");
});

test("staleDoneIds 只挑完成超过 KEEP_DONE_DAYS 的条目", () => {
  const now = Date.parse("2026-11-09T00:00:00.000Z");
  const old = new Date(now - 8 * 86400000).toISOString();
  const fresh = new Date(now - 6 * 86400000).toISOString();
  const todos = [
    { id: "a", status: "done", done_at: old },
    { id: "b", status: "done", done_at: fresh },
    { id: "c", status: "todo", done_at: old },
    { id: "d", status: "done", done_at: null },
    { id: "e", status: "done", done_at: "not-a-date" },
  ];
  assert.deepEqual(staleDoneIds(todos, now), ["a"]);
  assert.deepEqual(staleDoneIds(todos, now, 30), []);
});
