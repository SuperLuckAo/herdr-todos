// 发送：把待办拼成 markdown，选 agent，经 `hc send` / startAgent 投递。

import { agents, spaces, run, hc, knownAgents } from "herdr";

import { text, PREFIX } from "./prefs.js";
import { tr } from "../i18n/index.js";

/**
 * The message from the plan: one line per todo with its inline `#number`,
 * priority and due date, plus where the file is and what to do when done.
 * `items` is `{ item, number }[]` (or todo objects, numbered by position).
 */
export function composeMessage(root, project, items) {
  const list = (Array.isArray(items) ? items : [])
    .filter((entry) => entry && (entry.item || entry.title))
    .map((entry, index) =>
      entry.item
        ? { item: entry.item, number: entry.number || index + 1 }
        : { item: entry, number: index + 1 });
  const who = text(project) || text(root).split(/[\\/]/).filter(Boolean).pop() || tr("这个项目");
  const lines = [tr("项目 {name} 的待办，请逐条处理或先给方案：", { name: who })];
  for (const { item, number } of list) {
    const facts = [item.priority || "p2"];
    if (item.due) facts.push(tr("截止 {date}", { date: item.due }));
    lines.push(`- [ ] #${number} ${text(item.title)}（${facts.join("，")}）`);
  }
  lines.push(tr("待办文件：.herdr/todos.json（也可用 `todo` 命令：list/start/done/block）。"));
  lines.push(tr("完成后请把对应条目 status 改为 done。"));
  return `${lines.join("\n")}\n`;
}

/**
 * The person's own words after the list: a trailing `## 补充说明` section. An
 * empty note leaves the message untouched (no empty heading).
 */
export function appendNote(message, note) {
  const body = text(message), extra = text(note).trim();
  return extra ? `${body}\n## ${tr("补充说明")}\n${extra}\n` : body;
}

export function activeSpace() {
  return spaces().find((space) => space.active) || null;
}

/** The agent the current space has focused, if any. */
export function focusedAgent(space = activeSpace()) {
  const id = space ? space.id : null;
  const list = agents();
  return list.find((agent) => agent.focused && (!id || agent.space === id)) || null;
}

/** Agents running in the current space, most recent last. */
export function spaceAgents(space = activeSpace()) {
  const id = space ? space.id : null;
  return agents().filter((agent) => !id || agent.space === id).slice(0, 24);
}

/** Agents people can start: those with `agent: true` and installed here. */
export async function installedAgents(on = null) {
  try {
    const list = await knownAgents({ on });
    return list.filter((entry) => entry.agent && entry.installed);
  } catch {
    return [];
  }
}

/**
 * Starts a fresh agent with `message` as its first task: a split first, then a
 * new tab when the tab is full. Resolves with `"split"` or `"tab"`.
 */
export async function startAgent(program, message) {
  const argv = program && Array.isArray(program.run) ? program.run : null;
  if (!argv) throw new Error(tr("这个 agent 没有启动命令"));
  try {
    run("pane.split", { direction: "right", argv, task: message });
    return "split";
  } catch {
    run("tab.new", { argv, task: message });
    return "tab";
  }
}

/** `hc send <address> <text>`, no `--wait`: the send must not block the pane. */
export async function sendTo(address, message) {
  if (!address) throw new Error(tr("没有目标 agent"));
  const result = await hc(["send", address, message]);
  if (result && result.code !== 0) {
    throw new Error(text(result.stderr) || text(result.stdout) || tr("hc send 退出码 {code}", { code: result.code }));
  }
  return address;
}

/** The agent line in a picker: name + status, no colors (the UI picks them). */
export function describeAgent(agent) {
  const app = text(agent.app) || (agent.program && agent.program.name) || "agent";
  return `${app} · ${text(agent.tab_name) || text(agent.address)}`;
}
