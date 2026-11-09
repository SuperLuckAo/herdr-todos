// 语言偏好与翻译：`todos.lang` ∈ auto|zh|en，默认 auto（跟随系统，兜底中文）。
// 词表以中文原文为键（见 en.js），英文缺条目时回落到原文，绝不显示空白。

import { pref, setPref } from "../prefs.js";
import { EN } from "./en.js";

/** The language preference key, stored through src/prefs.js. */
export const LANG_KEY = "lang";

/** The three menu choices, in display order: `[value, label]`. */
export const LANG_OPTIONS = [["auto", "自动"], ["zh", "中文"], ["en", "English"]];

function systemLang() {
  try {
    const raw = typeof navigator !== "undefined" ? String(navigator.language || "") : "";
    if (!raw) return "zh";
    return /^zh/i.test(raw) ? "zh" : "en";
  } catch {
    return "zh";
  }
}

/** The stored preference: `auto` / `zh` / `en` (unknown values read as auto). */
export function langPref() {
  const stored = pref(LANG_KEY, "auto");
  return stored === "zh" || stored === "en" ? stored : "auto";
}

// An overlay (the send dialog) is its own window and cannot rely on reading the
// same preference: the pane passes what it is showing, and this wins.
let forced = null;

/** Forces the language for this module instance (`null` clears the override). */
export function useLang(value) {
  forced = value === "zh" || value === "en" ? value : null;
  return forced;
}

/** The language actually rendered: the override, the stored choice, else system. */
export function currentLang() {
  if (forced) return forced;
  const stored = langPref();
  return stored === "auto" ? systemLang() : stored;
}

/** Persists the choice (`auto` clears the explicit override). */
export function setLang(value) {
  setPref(LANG_KEY, value === "zh" || value === "en" ? value : "auto");
}

/** The pane title: 待办 in Chinese, TODO in English (status labels stay "To do"). */
export function panelTitle() {
  return currentLang() === "en" ? "TODO" : "待办";
}

/** Replaces `{name}` placeholders; unknown names stay as written. */
export function format(source, params) {
  const body = typeof source === "string" ? source : String(source ?? "");
  if (!params) return body;
  return body.replace(/\{(\w+)\}/g, (whole, name) => (params[name] === undefined ? whole : String(params[name])));
}

/**
 * Translates one source string (Chinese by default). `tr("已归档 {n} 项", {n: 3})`
 * returns the English body with the placeholder filled when lang is `en`.
 */
export function tr(source, params) {
  const english = currentLang() === "en";
  return format(english ? (EN[source] ?? source) : source, params);
}
