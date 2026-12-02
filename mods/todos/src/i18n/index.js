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

/** The stored choice, the system language, or the explicit override: the panel
 *  always renders from this, never from another window's wish. */
export function currentLang() {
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
 * Translates one source string into `lang` (`zh` renders the source itself).
 * Pure: a window that must render another language calls this instead of
 * changing something global, so it cannot leak into the pane behind it.
 */
export function translate(lang, source, params) {
  return format(lang === "en" ? (EN[source] ?? source) : source, params);
}

/** A translator bound to one language: `makeTr("en")("归档")` → `"Archive"`.
 *  The send dialog gets its language from the pane that opened it, because the
 *  overlay must not rely on reading the same preference. */
export function makeTr(lang) {
  const fixed = lang === "en" ? "en" : "zh";
  return (source, params) => translate(fixed, source, params);
}

/**
 * Translates one source string (Chinese by default). `tr("已归档 {n} 项", {n: 3})`
 * returns the English body with the placeholder filled when lang is `en`.
 */
export function tr(source, params) {
  return translate(currentLang(), source, params);
}
