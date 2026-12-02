// 语言选择：面板只读偏好，弹窗用绑定到 props 的翻译器。两者互不覆盖
// （旧实现里 useLang 改的是模块级变量，开过一次弹窗面板就再也切不过去）。
import test from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => { store.set(key, String(value)); },
};

const { currentLang, langPref, makeTr, panelTitle, setLang, tr } = await import("../mods/todos/src/i18n/index.js");

test("切到 en 后面板整块走英文", () => {
  setLang("zh");
  assert.equal(langPref(), "zh");
  assert.equal(tr("归档"), "归档");
  assert.equal(panelTitle(), "待办");
  setLang("en");
  assert.equal(currentLang(), "en");
  assert.equal(tr("归档"), "Archive");
  assert.equal(panelTitle(), "TODO");
});

test("弹窗的翻译器不改变面板的渲染语言", () => {
  setLang("en");
  const zh = makeTr("zh");
  assert.equal(zh("归档"), "归档");
  assert.equal(tr("归档"), "Archive");
  const en = makeTr("en");
  assert.equal(en("已归档 {n} 项", { n: 2 }), "Archived 2 item(s)");
  setLang("zh");
  assert.equal(en("过滤"), "Filter");
  assert.equal(tr("归档"), "归档");
});

test("未知或缺失的语言偏好退回中文，不抛错", () => {
  assert.equal(makeTr(undefined)("归档"), "归档");
  assert.equal(makeTr("fr")("归档"), "归档");
});
