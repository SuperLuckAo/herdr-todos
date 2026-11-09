// 读写：列表与归档两份文件的读取与 CAS 写入（写前拿原文，交给调用方 rebase）。

import { readTextFile, writeTextFile } from "herdr";

import { messageOf } from "./schema.js";
import { archivePath, todoPath } from "./paths.js";
import { parseDoc, serialize } from "./doc.js";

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
