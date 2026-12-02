// 面板偏好的唯一入口：localStorage 里 `todos.` 前缀下的小键值，坏值一律回落默认。
// 放在 src/ 根（不依赖 store/ui/send），让 UI、发送弹窗和 i18n 共用一份读写。

export const text = (value, fallback = "") => (typeof value === "string" ? value : fallback);

/** Everything the mod remembers between restarts lives under this prefix. */
export const PREFIX = "todos.";

export function pref(key, fallback) {
  try {
    const stored = localStorage.getItem(PREFIX + key);
    return stored === null ? fallback : JSON.parse(stored);
  } catch {
    return fallback;
  }
}

export function setPref(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // A full or disabled store must not break the pane.
  }
}
