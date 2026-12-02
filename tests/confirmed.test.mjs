// Agent 完成确认（claimed 条）的存储：按项目 root 分键、按 (id, done_by) 匹配、
// 兼容旧的扁平数组、只在文档真加载后裁剪。只跑纯函数，不 import herdr。
import test from "node:test";
import assert from "node:assert/strict";

import {
  confirmedFor, confirmedWith, forgetClaim, isAccepted, pruneClaims, rememberClaim,
} from "../mods/todos/src/confirmed.js";

const claim = (id, who = "agent:pi") => ({ id, done_by: who });

test("旧的扁平数组视为当前项目的条目（不含 done_at）", () => {
  const legacy = [{ id: "t1", done_at: "2026-11-11T00:00:00Z" }, { nope: 1 }, null];
  assert.deepEqual(confirmedFor(legacy, "/a"), [{ id: "t1", done_by: "" }]);
  assert.deepEqual(confirmedFor("garbage", "/a"), []);
  assert.deepEqual(confirmedFor({ "/a": "garbage" }, "/a"), []);
});

test("按 root 隔离：读到本项目的，写回只换本项目", () => {
  const stored = { "/a": [claim("t1")], "/b": [claim("t2", "agent:codex")] };
  assert.deepEqual(confirmedFor(stored, "/a"), [claim("t1")]);
  assert.deepEqual(confirmedFor(stored, "/b"), [claim("t2", "agent:codex")]);
  assert.deepEqual(confirmedFor(stored, "/c"), []);
  const next = confirmedWith(stored, "/a", [claim("t3")]);
  assert.deepEqual(confirmedFor(next, "/b"), [claim("t2", "agent:codex")]);
  assert.deepEqual(confirmedFor(next, "/a"), [claim("t3")]);
});

test("(id, done_by) 命中即已确认：done_at 再变也不重开", () => {
  const entries = [claim("t1")];
  assert.equal(isAccepted(entries, { id: "t1", done_by: "agent:pi", done_at: "2026-11-12T00:00:00Z" }), true);
  assert.equal(isAccepted(entries, { id: "t1", done_by: "agent:other" }), false);
  assert.equal(isAccepted(entries, { id: "t2", done_by: "agent:pi" }), false);
});

test("升级前的记录没有 done_by：同 id 仍算已确认", () => {
  assert.equal(isAccepted([{ id: "t1", done_by: "" }], { id: "t1", done_by: "agent:pi" }), true);
});

test("rememberClaim 一 id 一条并保留顺序；forgetClaim 是退回收回", () => {
  const entries = rememberClaim([claim("t1"), claim("t2", "agent:codex")], claim("t1"));
  assert.deepEqual(entries, [claim("t1"), claim("t2", "agent:codex")]);
  assert.deepEqual(rememberClaim([], claim("t3")), [claim("t3")]);
  assert.deepEqual(forgetClaim(entries, "t1"), [claim("t2", "agent:codex")]);
});

test("pruneClaims 只留文档仍在的 agent 完成项，换 agent 也重开", () => {
  const entries = [claim("t1"), claim("t2"), claim("t3")];
  const live = new Map([["t1", "agent:pi"], ["t2", "agent:other"]]);
  assert.deepEqual(pruneClaims(entries, live), [claim("t1")]);
  assert.deepEqual(pruneClaims([{ id: "t4", done_by: "" }], new Map([["t4", "agent:pi"]])), [claim("t4")]);
  assert.deepEqual(pruneClaims(entries, new Map()), []);
});
