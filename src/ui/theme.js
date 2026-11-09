// 主题与格式化：状态/优先级的配色与文案、相对时间与绝对时间、谁是「谁」。
// 只做映射，不画组件。ICON 是唯一的图标路径出口（MOD_PREFIX）。

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea } from "gpui-base";
import { MOD_PREFIX } from "../paths.js";
import { tr } from "../i18n/index.js";

export const LABEL = { todo: "待办", doing: "进行中", blocked: "阻塞", done: "完成", today: "今天", yesterday: "昨天", week: "本周", earlier: "更早" };

// Every mark is an official Lucide outline (ISC, https://lucide.dev) copied into
// `icons/` as a 24×24 `currentColor` stroke; no font glyphs are used as icons.
export const ICON = (name) => svg(`${MOD_PREFIX}assets/icons/${name}.svg`);

export const PRIORITY_CHOICES = ["p0", "p1", "p2", "p3"];

// Filter menus: `[value, label]`, `all` first everywhere. 历史 (archive) is a
// separate view opened from the header, so it is not a status value.
export const STATUS_OPTIONS = [["all", "全部"], ["todo", "待办"], ["doing", "进行中"], ["blocked", "阻塞"], ["done", "完成"]];

export const PRIORITY_OPTIONS = [["all", "全部"], ["p0", "P0"], ["p1", "P1"], ["p2", "P2"], ["p3", "P3"]];

export const DUE_OPTIONS = [["all", "全部"], ["today", "今天"], ["overdue", "逾期"], ["week", "本周"], ["none", "无截止"]];

export const FILTER_TITLE = { status: "状态", priority: "优先级", due: "截止", tag: "标签" };

export const labelOf = (options, value) => (options.find(([key]) => key === value) || options[0])[1];

// Layout tokens: the panel is 368px wide by default, so side padding is 14.
export const SIDE = 14;

export const danger = (t) => t.destructive || t.ansi1 || t.foreground;

// A faint version of a theme colour: 6-digit hex gets an alpha suffix, anything
// else keeps the caller's fallback (no new literal colours anywhere).
export const tint = (color, alpha) => (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? `${color}${alpha}` : null);

export const accent = (t) => t.accent || t.foreground;

export const onAccent = (t) => t.accent_foreground || t.background;

export const statusTone = (status, t) =>
  status === "done" ? t.done || t.muted
    : status === "doing" ? accent(t)
      : status === "blocked" ? t.blocked || danger(t)
        : status === "today" ? accent(t)
          : status === "earlier" ? t.dim
            : t.muted;

export const priorityTone = (priority, t) =>
  priority === "p0" ? danger(t) : priority === "p1" ? accent(t) : priority === "p2" ? t.muted : t.dim;

export const dueLabel = (due, state) =>
  state === "overdue" ? tr("逾期 {date}", { date: due.slice(5) }) : state === "today" ? tr("今天") : due.slice(5);

// `created_by` / `done_by` as a short name: "me" → 我, "agent:pi" → pi.
export const shortWho = (who) => {
  const value = typeof who === "string" ? who : "";
  if (!value) return "";
  return value.startsWith("agent:") ? value.slice(6) : value === "me" ? tr("我") : value;
};

export const relTime = (at) => {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return "";
  const diff = Math.max(0, Date.now() - ms);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return tr("刚刚");
  if (minutes < 60) return tr("{n} 分钟前", { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return tr("{n} 小时前", { n: hours });
  const days = Math.floor(hours / 24);
  return days < 30 ? tr("{n} 天前", { n: days }) : String(at).slice(0, 10);
};

export function absoluteTime(iso) {
  const ms = Date.parse(String(iso || ""));
  if (!Number.isFinite(ms)) return String(iso || "");
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

export const dueStateOf = (item, view) => view.dueStateOf(item);
