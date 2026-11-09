// 位置解析：当前项目根（herdr space/pane 的 cwd）、.herdr 下三条路径、gitignore 内容。

import { spaces, panes, focused, exec } from "herdr";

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
