// Rendering for the Todos mod: header, toolbar, filter popups, the create view,
// groups, rows, inline detail, the send panel and the multi-select bar. No file
// IO here — every interaction calls a method on the view (`main.js`), which owns
// reading and writing.
//
// Look: one accent color, generous spacing, no per-row borders, and a single
// large "new" button pinned under the scrolling list. The create form replaces
// the pane body (it is not a popup and not an inline row).
import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea } from "gpui-base";

const LABEL = { todo: "待办", doing: "进行中", blocked: "阻塞", done: "完成", archived: "已归档" };
// Every mark is an official Lucide outline (ISC, https://lucide.dev) copied into
// `icons/` as a 24×24 `currentColor` stroke; no font glyphs are used as icons.
const ICON = (name) => svg(`mods/todos/icons/${name}.svg`);
const PRIORITY_CHOICES = ["p0", "p1", "p2", "p3"];
// Filter menus: `[value, label]`, `all` first everywhere.
const STATUS_OPTIONS = [["all", "全部"], ["todo", "待办"], ["doing", "进行中"], ["blocked", "阻塞"], ["done", "完成"], ["archived", "已归档"]];
const PRIORITY_OPTIONS = [["all", "全部"], ["p0", "P0"], ["p1", "P1"], ["p2", "P2"], ["p3", "P3"]];
const DUE_OPTIONS = [["all", "全部"], ["today", "今天"], ["overdue", "逾期"], ["week", "本周"], ["none", "无截止"]];
const FILTER_TITLE = { status: "状态", priority: "优先级", due: "截止", tag: "标签" };
const labelOf = (options, value) => (options.find(([key]) => key === value) || options[0])[1];

// Layout tokens: the panel is 368px wide by default, so side padding is 14.
const SIDE = 14;

const danger = (t) => t.destructive || t.ansi1 || t.foreground;
// A faint version of a theme colour: 6-digit hex gets an alpha suffix, anything
// else keeps the caller's fallback (no new literal colours anywhere).
const tint = (color, alpha) => (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? `${color}${alpha}` : null);
const accent = (t) => t.accent || t.foreground;
const onAccent = (t) => t.accent_foreground || t.background;
const statusTone = (status, t) =>
  status === "done" ? t.done || t.muted
    : status === "doing" ? accent(t)
      : status === "blocked" ? t.blocked || danger(t)
        : status === "archived" ? t.dim
          : t.muted;
export const priorityTone = (priority, t) =>
  priority === "p0" ? danger(t) : priority === "p1" ? accent(t) : priority === "p2" ? t.muted : t.dim;
const dueLabel = (due, state) =>
  state === "overdue" ? `逾期 ${due.slice(5)}` : state === "today" ? "今天" : due.slice(5);

// `created_by` / `done_by` as a short name: "me" → 我, "agent:pi" → pi.
const shortWho = (who) => {
  const value = typeof who === "string" ? who : "";
  if (!value) return "";
  return value.startsWith("agent:") ? value.slice(6) : value === "me" ? "我" : value;
};

export const relTime = (at) => {
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return "";
  const diff = Math.max(0, Date.now() - ms);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  return days < 30 ? `${days} 天前` : String(at).slice(0, 10);
};

// ---- primitives -----------------------------------------------------------

/** A button: primary (accent fill), outline (default) or danger. */
function button(id, label, t, on, options = {}) {
  const enabled = Boolean(on) && !options.disabled;
  const primary = Boolean(options.primary);
  const height = options.h || 34;
  if (!enabled) {
    const dead = div().id(id).flex_none().h(height).px(options.px || 16).flex().items_center().justify_center()
      .rounded(8).text_size(options.size || 13).bg(t.raised).text_color(t.dim).child(label);
    return primary ? dead : dead.border_1().border_color(t.border);
  }
  if (primary) {
    return div().id(id).flex_none().h(height).px(options.px || 18).flex().items_center().justify_center()
      .rounded(8).text_size(options.size || 13).font_semibold().bg(accent(t)).text_color(onAccent(t))
      .cursor_pointer().hover((s) => s.opacity(0.86))
      .on_click((event, cx) => on(event, cx)).child(label);
  }
  const tone = options.danger ? danger(t) : options.active ? t.foreground : t.muted;
  return div().id(id).flex_none().h(height).px(options.px || 16).flex().items_center().justify_center()
    .rounded(8).text_size(options.size || 13).text_color(tone).bg(t.raised)
    .border_1().border_color(options.danger ? danger(t) : options.active ? accent(t) : t.border)
    .cursor_pointer()
    .hover((s) => s.bg(t.hover).border_color(options.danger ? danger(t) : accent(t)))
    .on_click((event, cx) => on(event, cx)).child(label);
}

/** A 28x28 square icon button for the header. */
function iconButton(id, label, t, on, options = {}) {
  const active = Boolean(options.active);
  return div().id(id).flex_none().w(28).h(28).flex().items_center().justify_center().rounded(8).text_size(15)
    .text_color(active ? t.foreground : t.muted)
    .when(active, (el) => el.bg(t.selected))
    .cursor_pointer().hover((s) => s.bg(t.hover)).on_click((event, cx) => on(event, cx))
    .child(label);
}

/** A filter / quick chip: 28 high, 12px, rounded 8. */
function chip(id, label, active, t, on, options = {}) {
  const height = options.h || 28;
  return div().id(id).flex_none().h(height).px(options.px || 10).flex().items_center().justify_center().rounded(8)
    .text_size(options.size || 12)
    .bg(active ? (options.solid ? accent(t) : t.selected) : t.raised)
    .text_color(active ? (options.solid ? onAccent(t) : t.foreground) : t.muted)
    .when(active && !options.solid, (el) => el.font_semibold())
    .cursor_pointer().hover((s) => s.when(!active, (el) => el.bg(t.hover)))
    .on_click((event, cx) => on(event, cx))
    .child(label);
}

/** Priority chip for the create view: the picked one carries the accent fill. */
function priorityChip(id, priority, active, t, on) {
  return chip(id, priority.toUpperCase(), active, t, on, { h: 30, px: 14, size: 13, solid: true });
}

/** A pill: 18 high, 10px, used for P0/P1 and the due date on a row. */
function pill(id, label, t, tone, background) {
  return div().id(id).flex_none().h(18).px(6).flex().items_center().justify_center().rounded(5)
    .bg(background || t.raised).text_size(10).font_medium().text_color(tone).child(label);
}

/** A field label in front of a create/detail row. */
function rowLabel(text, t, width = 44) {
  return div().flex_none().w(width).text_size(12).text_color(t.muted).child(text);
}

/** Text input frame: 32 high, rounded 8, accent border while focused. */
function inputFrame(state, t, options = {}) {
  const focused = Boolean(options.focused);
  return div().flex_1().min_w(0).h(options.h || 32).px(10).flex().items_center().rounded(8)
    .border_1().border_color(focused ? accent(t) : t.border).bg(t.raised).cursor_text()
    // The press belongs to the input: it must not take the keyboard back to the pane.
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .child(Input.new(state).h_full().text_size(options.size || 12).text_color(t.foreground));
}

/** Textarea frame: at least `min` high, rounded 8, accent border while focused. */
function textareaFrame(state, t, options = {}) {
  const focused = Boolean(options.focused);
  return div().min_w(0).min_h(options.min || 120).when(Boolean(options.grow), (el) => el.flex_1()).px(10).py(8).rounded(8)
    .border_1().border_color(focused ? accent(t) : t.border).bg(t.raised)
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .child(Textarea.new(state).h_full().text_size(options.size || 13).line_height(1.4).text_color(t.foreground));
}

// ---- header ---------------------------------------------------------------

export function header(view, t, cx) {
  return h_flex().id("todos-header").flex_none().h(44).px(SIDE).gap(8).items_center()
    .child(svg("mods/todos/todo.svg").size(15).flex_none().text_color(accent(t)))
    .child(div().flex_none().font_semibold().text_size(15).child("待办"))
    .child(div().flex_none().h(20).px(7).flex().items_center().rounded(6).bg(t.raised)
      .text_size(12).text_color(t.muted).child(String(view.openCount())))
    .child(div().flex_1().min_w_0().truncate().text_size(11).text_color(t.dim)
      .child(view.root ? `#${view.projectName()}` : ""))
    // Refresh sits beside the gear as its own button (no menu digging); the icon
    // is only tinted on hover, never accent-on.
    .child(div().id("todos-refresh").flex_none().w(28).h(28).flex().items_center().justify_center().rounded(8)
      .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
      .on_click((_event, cx) => view.reload(cx))
      .child(ICON("reload").size(14).flex_none()))
    .child(iconButton("todos-menu", ICON("settings").size(14).flex_none(), t,
      (_event, cx) => view.togglePanel("menu", cx), { active: view.panel === "menu" })
      // The pane closes the menu on any press; the gear must not: the click that
      // follows its own press is what toggles it.
      .on_mouse_down("left", (_event, cx) => cx.stop_propagation()));
}

// Notice (send result, copy result, errors) and the CAS conflict bar.
export function bars(view, t, cx) {
  const rows = [];
  const claimed = claimedBar(view, t, cx);
  if (claimed) rows.push(claimed);
  const pending = pendingBar(view, t, cx);
  if (pending) rows.push(pending);
  if (view.notice) {
    rows.push(h_flex().id("todos-notice").flex_none().mx(SIDE).mb(4).px(12).py(9).gap(8).items_center().rounded(8)
      .bg(view.notice.tone === "ok" ? t.raised : t.selected)
      .child(div().flex_1().min_w_0().text_size(12)
        .text_color(view.notice.tone === "ok" ? t.muted : danger(t)).child(view.notice.text))
      .child(div().flex_none().w(18).h(18).flex().items_center().justify_center().rounded(6)
        .text_size(12).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_event, cx) => { view.notice = null; cx.notify(); }).child("×")));
  }
  if (view.conflict) {
    rows.push(v_flex().id("todos-conflict").flex_none().mx(SIDE).mb(4).px(12).py(10).gap(6).rounded(8)
      .bg(t.selected).border_l(3).border_color(danger(t))
      .child(div().text_size(12).font_medium().text_color(danger(t)).child("写入冲突，本次修改没有落盘"))
      .child(div().min_w_0().text_size(11).text_color(t.muted).child(view.conflict.text))
      .child(h_flex().gap(8).items_center().pt(2)
        .child(button("todos-conflict-retry", "重试", t, (_event, cx) => view.retryConflict(cx), { h: 30, px: 12, size: 12 }))
        .child(button("todos-conflict-drop", "放弃并重新加载", t, (_event, cx) => view.dropConflict(cx), { h: 30, px: 12, size: 12 }))));
  }
  return rows;
}

/**
 * The main confirmation bar: every entry an agent set to `done` that this
 * machine has not accepted yet. Lists up to three titles (click to see them
 * all); 确认 writes nothing — it only records the acceptance in localStorage.
 */
function claimedBar(view, t, cx) {
  const entries = typeof view.claimedEntries === "function" ? view.claimedEntries() : [];
  if (!entries.length) return null;
  const list = entries.map((entry) => entry.item);
  const name = view.claimedName(list) || "agent";
  const open = Boolean(view.claimedOpen);
  const shown = open ? entries : entries.slice(0, 3);
  const rows = shown.map(({ item, number }) => h_flex().id(`todos-claimed-item-${item.id}`).flex_none()
    .min_w(0).gap(6).items_center()
    .child(div().flex_none().text_size(11).text_color(t.dim).child(`#${number}`))
    .child(div().flex_1().min_w_0().truncate().text_size(12).text_color(t.muted).child(item.title)));
  return v_flex().id("todos-claimed").flex_none().mx(SIDE).mb(6).px(12).py(10).gap(6).rounded(8)
    .bg(t.selected).border_l(3).border_color(accent(t))
    .child(h_flex().id("todos-claimed-toggle").flex_none().gap(8).items_center().cursor_pointer()
      .hover((s) => s.opacity(0.85))
      .on_click((_event, cx) => view.toggleClaimed(cx))
      .child(div().flex_none().text_size(12).text_color(accent(t)).child("✓"))
      .child(div().flex_1().min_w_0().text_size(12).font_medium().text_color(t.foreground)
        .child(`${name} 声称已完成 ${list.length} 项`))
      .child(div().flex_none().text_size(9).text_color(t.dim).child(open ? "▾" : "▸")))
    .child(v_flex().flex_none().gap(2).px(2).children(rows))
    .when(!open && entries.length > shown.length, (el) => el.child(div().flex_none().px(2)
      .text_size(11).text_color(t.dim).child(`…等 ${entries.length} 项`)))
    .child(h_flex().flex_none().gap(8).items_center().pt(2)
      .child(button("todos-claimed-confirm", "确认", t, (_event, cx) => view.confirmClaimed(cx),
        { primary: true, h: 30, px: 12, size: 12 }))
      .child(button("todos-claimed-reject", "退回", t, (_event, cx) => view.rejectClaimed(cx),
        { h: 30, px: 12, size: 12 }))
      .child(div().flex_1()));
}

/** The turn-end bar: shows while `localStorage["todos.pending"]` has entries. */
function pendingBar(view, t, cx) {
  const list = view.pendingList();
  if (!list.length) return null;
  const address = (view.pending[list[0].id] || {}).address || "";
  const name = view.agentNameOf(address) || "agent";
  // The address is only worth showing when it differs from the name.
  const where = address && address !== name ? ` (${address})` : "";
  return v_flex().id("todos-pending").flex_none().mx(SIDE).mb(6).px(12).py(10).gap(8).rounded(8)
    .bg(t.selected).border_l(3).border_color(accent(t))
    .child(h_flex().flex_none().gap(8).items_center()
      .child(div().flex_none().text_size(12).text_color(accent(t)).child("◐"))
      .child(div().flex_1().min_w_0().text_size(12).font_medium().text_color(t.foreground)
        .child(`来自 ${name}${where}：${list.length} 项可能已完成`)))
    .child(h_flex().flex_none().gap(8).items_center()
      .child(button("todos-pending-all", "全部完成", t, (_event, cx) => view.confirmPending(cx),
        { primary: true, h: 30, px: 12, size: 12 }))
      .child(button("todos-pending-review", "逐条看", t, (_event, cx) => view.reviewPending(cx),
        { h: 30, px: 12, size: 12 }))
      .child(div().flex_1())
      .child(button("todos-pending-ignore", "忽略", t, (_event, cx) => view.ignorePending(cx),
        { h: 30, px: 12, size: 12 })));
}

// ---- search + filters -----------------------------------------------------

export function toolbar(view, t, cx) {
  const filters = view.filters();
  const menu = (name, options) => {
    const value = filters[name];
    const off = !value || value === "all";
    const label = name === "tag"
      ? (off ? "标签" : `#${value}`)
      : `${FILTER_TITLE[name]}${off ? "" : ` · ${labelOf(options, value)}`}`;
    return h_flex().id(`todos-filter-${name}`).flex_none().h(28).px(10).gap(4).items_center().rounded(8)
      .text_size(12).bg(!off ? t.selected : t.raised).text_color(!off ? t.foreground : t.muted)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_event, cx) => view.togglePanel(`filter:${name}`, cx))
      .child(label)
      .child(div().flex_none().text_size(9).text_color(t.dim).child("▾"));
  };
  return v_flex().id("todos-toolbar").flex_none().gap(8).px(SIDE).pb(10)
    .child(h_flex().flex_none().h(32).items_center()
      .child(inputFrame(view.search, t, { focused: view.isFocused("search"), h: 32, size: 12 })))
    .child(h_flex().flex_none().h(28).gap(6).items_center().overflow_hidden()
      .child(menu("status", STATUS_OPTIONS))
      // 已归档 is a view over another file: the list filters would not apply to it.
      .when(view.isArchiveView(), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim)
        .child("只读 · 选一条后恢复为待办")))
      .when(!view.isArchiveView(), (el) => el.child(menu("priority", PRIORITY_OPTIONS))
        .child(menu("due", DUE_OPTIONS)).child(menu("tag", [])))
      .child(div().flex_1()));
}

/** "已过滤 N 项" + one-click clear, only while a real filter is on. */
export function filterSummary(view, t, cx) {
  const hidden = view.hiddenByFilters();
  if (!hidden) return null;
  return h_flex().id("todos-filter-summary").flex_none().h(30).px(SIDE).gap(8).items_center()
    .child(div().flex_none().text_size(11).text_color(t.muted).child(`已过滤 ${hidden} 项`))
    .child(div().flex_1())
    .child(div().id("todos-filter-clear").flex_none().h(24).px(8).flex().items_center().rounded(6)
      .text_size(11).text_color(accent(t)).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_event, cx) => view.clearFilters(cx)).child("清除过滤"));
}

export function panels(view, t, cx) {
  if (!view.panel) return null;
  if (String(view.panel).startsWith("filter:")) return filterPanel(view, t, cx);
  return null;
}

/**
 * The settings menu: a floating layer pinned under the gear (absolute, so it
 * covers the list instead of pushing it down). Closed by Esc (main.js keys),
 * by a press anywhere else in the pane, and by its own items.
 */
export function menuOverlay(view, t, cx) {
  if (view.panel !== "menu") return null;
  const item = (id, label, on) => h_flex().id(id).flex_none().h(30).px(10).gap(8).items_center().rounded(8)
    .cursor_pointer().hover((s) => s.bg(t.hover)).on_click(on).text_size(12.5).text_color(t.foreground).child(label);
  return v_flex().id("todos-menu-panel").absolute().top(40).right(10).w(172).px(6).py(6).gap(1).rounded(8)
    .bg(t.popover).border_1().border_color(t.border).shadow_md()
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .child(item("todos-menu-copy", "复制协议片段", (_event, cx) => { view.panel = null; view.copyProtocol(cx); cx.notify(); }))
    .child(item("todos-menu-git", view.syncGit ? "改为不入库" : "同步到 git", (_event, cx) => { view.panel = null; view.toggleSyncGit(cx); cx.notify(); }))
    .child(item("todos-menu-tab", "在新标签页打开", (_event, cx) => { view.panel = null; view.openInTab(cx); cx.notify(); }));
}

function optionRow(id, label, active, t, on) {
  return h_flex().id(id).flex_none().h(34).px(10).gap(8).items_center().rounded(8).text_size(13)
    .when(active, (el) => el.bg(t.selected).text_color(t.foreground))
    .when(!active, (el) => el.text_color(t.muted))
    .cursor_pointer().hover((s) => s.bg(active ? t.selected : t.hover))
    .on_click((event, cx) => on(event, cx))
    .child(div().flex_1().min_w_0().truncate().child(label))
    .when(active, (el) => el.child(div().flex_none().text_size(12).text_color(accent(t)).child("✓")));
}

function filterPanel(view, t, cx) {
  const name = String(view.panel).slice("filter:".length);
  const value = view.filters()[name];
  const rows = [];
  const pick = (next) => (_event, cx) => view.setFilterField(name, next, cx);
  if (name === "tag") {
    const tags = view.tagList();
    if (!tags.length) rows.push(div().px(10).py(6).text_size(12).text_color(t.dim).child("还没有标签"));
    rows.push(optionRow("todos-filter-tag-all", "全部", !value, t, pick("all")));
    for (const entry of tags) {
      rows.push(optionRow(`todos-filter-tag-${entry.tag}`, `#${entry.tag}  ${entry.count}`, value === entry.tag, t, pick(entry.tag)));
    }
  } else {
    const options = name === "status" ? STATUS_OPTIONS : name === "priority" ? PRIORITY_OPTIONS : DUE_OPTIONS;
    for (const [key, label] of options) {
      rows.push(optionRow(`todos-filter-option-${name}-${key}`, label, value === key, t, pick(key)));
    }
  }
  return v_flex().id("todos-filter-panel").flex_none().mx(SIDE).mb(10).px(6).py(6).gap(1).rounded(10)
    .bg(t.raised).border_1().border_color(t.border)
    .child(h_flex().flex_none().h(24).px(10).items_center().gap(8)
      .child(div().flex_1().text_size(11).text_color(t.dim).child(FILTER_TITLE[name] || "过滤"))
      .child(div().flex_none().w(20).h(20).flex().items_center().justify_center().rounded(6).text_size(12)
        .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_event, cx) => view.closePanel(cx)).child("×")))
    .children(rows);
}


// ---- create view (replaces the pane body) --------------------------------

export function createView(view, t, cx) {
  const form = view.createForm;
  const quick = [["今天", view.today()], ["明天", view.tomorrow()], ["下周", view.nextWeek()], ["清除", ""]];
  const due = form.due.value();
  const canSubmit = Boolean(form.title.value().trim());
  const props = (label, children) => h_flex().flex_none().min_h(32).gap(8).items_center()
    .child(rowLabel(label, t))
    .children(children);

  return v_flex().id("todos-create").flex_1().min_h(0)
    .on_key_down((event, cx) => {
      if (event.key === "escape") {
        cx.stop_propagation();
        view.cancelCreate(cx);
      }
    })
    // scrolling part
    .child(v_flex().flex_1().min_h(0).overflow_y_scroll().px(SIDE + 2).pt(10).pb(12).gap(16)
      // title: borderless, one hairline under it
      .child(div().flex_none().pt(4).px(1).pb(8)
        .border_b(1).border_color(view.isFocused("create.title") ? accent(t) : t.border)
        .on_mouse_down("left", (_event, cx) => { cx.stop_propagation(); form.title.focus(); })
        .child(Input.new(form.title).h(34).text_size(15).text_color(t.foreground)))
      // details
      .child(textareaFrame(form.note, t, { focused: view.isFocused("create.note"), min: 140, size: 13, grow: true }))
      // priority
      .child(props("优先级", PRIORITY_CHOICES.map((priority) =>
        priorityChip(`todos-create-priority-${priority}`, priority, form.priority === priority, t,
          (_event, cx) => view.setCreatePriority(priority, cx)))))
      // due: the date field, then the quick picks one line below (they do not fit beside it)
      .child(v_flex().flex_none().gap(8)
        .child(props("截止", [
          div().w(132).flex_none().child(inputFrame(form.due, t, { focused: view.isFocused("create.due"), h: 32, size: 12 })),
        ]))
        .child(h_flex().flex_none().gap(6).items_center().ml(52)
          .children(quick.map(([label, value]) =>
            chip(`todos-create-due-${label}`, label, Boolean(value) && due === value, t,
              (_event, cx) => view.setCreateDue(value, cx), { h: 30, px: 12, size: 12 })))))
      // tags
      .child(props("标签", [
        inputFrame(form.tags, t, { focused: view.isFocused("create.tags"), h: 32, size: 12 }),
      ]))
      .child(div().flex_none().text_size(11).text_color(t.dim).child("标签用空格分隔，例如 ui api")))
    // fixed footer
    .child(h_flex().flex_none().gap(8).items_center().px(SIDE + 2).pt(12).pb(12)
      .border_t(1).border_color(t.border)
      .child(div().flex_1().min_w_0().text_size(11).text_color(t.dim).child("⌘Enter 创建 · Esc 取消"))
      .child(button("todos-create-cancel", "取消", t, (_event, cx) => view.cancelCreate(cx), { h: 34, px: 18 }))
      .child(button("todos-create-submit", "创建", t, (_event, cx) => view.commitCreate(cx),
        { primary: true, h: 34, px: 22, disabled: !canSubmit })));
}

// ---- empty / error --------------------------------------------------------

function emptyState(view, t, cx) {
  return v_flex().flex_1().min_h(0).items_center().justify_center().p(24).gap(10)
    .child(div().text_size(15).font_semibold().text_color(t.foreground).child("这个项目还没有待办"))
    .child(div().text_size(12).text_color(t.muted).child("初始化会在 .herdr/todos.json 建一个空清单"))
    .child(div().id("todos-init").mt(6).h(36).px(20).flex().items_center().justify_center().rounded(8)
      .bg(view.busy ? t.raised : accent(t)).text_color(view.busy ? t.muted : onAccent(t)).text_size(13).font_semibold()
      .when(!view.busy, (el) => el.cursor_pointer().hover((s) => s.opacity(0.86))
        .on_click((_event, cx) => view.initialize(cx)))
      .child(view.busy ? "初始化中…" : "初始化待办清单"))
    .child(h_flex().id("todos-sync-git").flex_none().mt(2).h(28).px(10).gap(6).items_center().rounded(8)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_event, cx) => view.toggleSyncGit(cx))
      .child(div().flex_none().text_size(12).text_color(view.syncGit ? accent(t) : t.muted).child(view.syncGit ? "☑" : "☐"))
      .child(div().flex_none().text_size(12).text_color(t.muted).child("同步到 git（默认不入库）")))
    .child(div().text_size(11).text_color(t.dim).child("agent 也可以执行 `todo init`"));
}

function errorBar(view, t) {
  const first = String(view.raw || "").split("\n").find((line) => line.trim()) || "";
  return v_flex().id("todos-error").flex_1().min_h(0).px(SIDE).py(12).gap(6)
    .child(div().text_size(13).font_medium().text_color(danger(t)).child(view.raw === null ? "待办文件读取失败" : "待办文件无法解析，编辑已禁用"))
    .when(Boolean(first), (el) => el.child(div().min_w_0().truncate().text_size(11).text_color(t.muted).child(first.slice(0, 200))))
    .child(div().min_w_0().text_size(11).text_color(t.muted).child(view.error || ""));
}

export function body(view, t, cx) {
  if (view.error) return errorBar(view, t);
  if (view.isArchiveView()) {
    // The archive is a second file: say so instead of pretending the list is
    // empty while it is unread or unreadable.
    if (view.archiveError) {
      return v_flex().id("todos-archive-error").flex_1().min_h(0).px(SIDE).py(12).gap(6)
        .child(div().text_size(13).font_medium().text_color(danger(t)).child("归档文件无法解析，已归档视图只读"))
        .child(div().min_w_0().text_size(11).text_color(t.muted).child(view.archiveError));
    }
    if (!view.archiveLoaded) {
      return v_flex().flex_1().items_center().justify_center()
        .child(div().text_size(12).text_color(t.muted).child("正在读取归档…"));
    }
  }
  if (view.raw === null) {
    if (!view.root) return v_flex().flex_1().items_center().justify_center()
      .child(div().text_size(12).text_color(t.muted).child("正在定位项目…"));
    return emptyState(view, t, cx);
  }
  if (!view.doc) return errorBar(view, t);
  return list(view, t, cx);
}

// ---- list -----------------------------------------------------------------

function groupHeader(view, group, collapsed, t, cx, first) {
  const count = group.items.length;
  return h_flex().id(`todos-group-${group.status}`).flex_none().h(34).px(10).gap(8).items_center().
    rounded(8).when(!first, (el) => el.mt(8))
    .cursor_pointer().hover((s) => s.bg(t.hover))
    .on_click((_event, cx) => view.toggleGroup(group.status, cx))
    .child(div().flex_none().w(8).h(8).rounded(4).bg(statusTone(group.status, t)))
    .child(div().flex_none().text_size(12).font_semibold().text_color(t.muted).child(LABEL[group.status]))
    .child(pill(`todos-group-count-${group.status}`, String(count), t, t.dim, t.raised))
    .child(div().flex_1())
    .child(div().flex_none().text_size(10).text_color(t.dim).child(collapsed ? "▸" : "▾"));
}

const dueStateOf = (item, view) => view.dueStateOf(item);

/**
 * One pill badge — 18 high, rounded 5, 11px — shared by the derived 阻塞 marker,
 * the finisher badge and the 待确认 pill. The badge itself centres its 11px icon
 * and its 11px label. A row has exactly one badge line (the meta line,
 * `h(18).items_center()`), so every badge in it shares one centre line.
 */
export function badge(id, spec) {
  return h_flex().id(id).flex_none().h(16).px(6).gap(4).items_center().justify_center().rounded(5)
    .bg(spec.background).text_size(11).line_height(1).text_color(spec.tone)
    .when(Boolean(spec.icon), (el) => el.child(ICON(spec.icon).size(11).flex_none()))
    .child(div().flex_none().text_size(11).line_height(1).child(spec.label));
}

const TAG_MAX = 84;
const TAG_SHOWN = 3;

/**
 * Tags, one step below the title but still recognisable as tags: a faint
 * `raised` wash, no border, muted 11px text, no icon — three at most, then a
 * dim `+N`. The strip is the leftover of the meta line, so it truncates instead
 * of widening the row; the date keeps its fixed column either way.
 */
function tagBadges(item, tags, t) {
  const shown = tags.slice(0, TAG_SHOWN), rest = tags.length - shown.length;
  const text = (id, label, tone) => h_flex().id(id).flex_none().h(18).min_w(0).max_w(TAG_MAX).px(5).items_center()
    .rounded(4).bg(t.hover).text_size(11).text_color(tone)
    .child(div().min_w(0).truncate().text_size(11).child(label));
  return h_flex().flex_1().min_w(0).h(18).gap(4).items_center().overflow_hidden()
    .children(shown.map((tag, index) => text(`todo-tag-${item.id}-${index}`, tag, t.muted)))
    .when(rest > 0, (el) => el.child(text(`todo-tag-more-${item.id}`, `+${rest}`, t.dim)));
}

/** The derived 阻塞 badge: same pill, red ink on a faint red wash. */
function blockedPill(id, t) {
  return badge(id, { icon: "blocked", label: "阻塞", tone: danger(t),
    background: tint(danger(t), "1a") || t.selected });
}

/** Absolute local time for a stored ISO stamp: "2026-11-06 14:32". */
function absoluteTime(iso) {
  const ms = Date.parse(String(iso || ""));
  if (!Number.isFinite(ms)) return String(iso || "");
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** The read-only facts every expanded row shows: priority, due, tags, finish time. */
export function factsBlock(item, t) {
  const present = (value) => value !== null && value !== undefined && String(value).trim() !== "";
  const parts = [];
  if (present(item.priority)) {
    parts.push(div().id(`todo-fact-priority-${item.id}`).flex_none().text_size(11)
      .text_color(priorityTone(item.priority, t)).child(String(item.priority).toUpperCase()));
  }
  if (present(item.due)) {
    parts.push(h_flex().flex_none().gap(3).items_center().text_color(t.muted)
      .child(ICON("due").size(11).flex_none())
      .child(div().flex_none().text_size(11).child(String(item.due))));
  }
  if (Array.isArray(item.tags) && item.tags.length) {
    parts.push(div().id(`todo-fact-tags-${item.id}`).flex_none().min_w(0).truncate().text_size(11)
      .text_color(t.muted).child(item.tags.join(" · ")));
  }
  if (item.status === "done" && present(item.done_at)) {
    parts.push(h_flex().flex_none().gap(3).items_center().text_color(t.dim)
      .child(ICON("done").size(11).flex_none())
      .child(div().flex_none().text_size(11).child(absoluteTime(item.done_at))));
  }
  if (!parts.length) return null;
  const children = [];
  parts.forEach((part, index) => {
    if (index) children.push(div().flex_none().text_size(11).text_color(t.dim).child("·"));
    children.push(part);
  });
  return h_flex().id(`todo-facts-${item.id}`).flex_none().min_w(0).h(18).gap(6).items_center().children(children);
}

/** The only row-level identity badge: the finisher of a `done` row. */
function doneBadge(item, t) {
  const who = shortWho(item.done_by);
  if (!who) return null;
  const tone = t.done || t.muted;
  return badge(`todo-done-by-${item.id}`, { icon: "done", label: who, tone,
    background: tint(tone, "1a") || t.raised });
}

/** Status column: an outline circle for `todo`, a Lucide outline for the rest. */
function statusMark(item, t, view) {
  const status = item.status;
  const name = status === "done" ? "done" : status === "blocked" ? "blocked" : status === "doing" ? "doing" : "";
  const tone = statusTone(status, t);
  const mark = div().id(`todo-status-${item.id}`).flex_none().w(14).h(16).flex().items_center().justify_center()
    .text_color(tone)
    .child(name ? ICON(name).size(13) : div().flex_none().w(10).h(10).rounded(5).border_1().border_color(tone));
  // Archived entries are read-only: the circle is a marker there, not a control.
  if (view.isArchiveView()) return mark;
  return mark.cursor_pointer()
    .on_click((_event, ecx) => { ecx.stop_propagation(); view.cycle(item.id, ecx); });
}

/**
 * One row card, always 52 high: title line (20) + meta line (18) + padding, so
 * a title with a date, a tag or neither still lines up with its neighbours.
 * Pressing the card toggles the read-only detail; the pencil only opens/closes
 * the inline edit panel and never unfolds the detail. Controls inside the card
 * stop the event so a checkbox or a pencil never folds the row by accident.
 */
function row(view, entry, t, cx) {
  const item = entry.item, selected = view.selected.has(item.id), state = dueStateOf(item, view);
  const priority = item.priority || "p2";
  const blocked = view.isBlocked(item);
  const editable = view.canEdit(item);
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const hint = view.expanded === item.id && !editable;
  const editing = view.editing === item.id;
  const due = item.due ? dueLabel(String(item.due), state) : "";
  // The date has to win the first glance: today in accent, late (or blocked)
  // in red, everything else one step brighter than before (muted, not dim).
  const dueInk = state === "overdue" || blocked ? danger(t) : state === "today" ? accent(t) : t.muted;
  const finisher = doneBadge(item, t);
  // The single badge row: 阻塞 / 待确认 / ✓ finisher all live here — never on the
  // title line — inside one `h(18).items_center()` flex with `gap(4)`. Same
  // parent, same height, same `line_height(1)`, no per-badge margin: their
  // centre lines are equal by construction, not by tuning.
  const statusBadges = h_flex().id(`todo-badges-${item.id}`).flex_none().h(16).gap(4).items_center()
    .when(Boolean(view.pending[item.id]), (el) => el.child(badge(`todo-pending-${item.id}`,
      { label: "待确认", tone: accent(t), background: t.selected })))
    .when(Boolean(item.archived_at), (el) => el.child(badge(`todo-archived-${item.id}`,
      { label: `归档 ${absoluteTime(item.archived_at).slice(5)}`, tone: t.dim, background: t.hover })))
    .when(blocked, (el) => el.child(blockedPill(`todo-blocked-pill-${item.id}`, t)))
    .when(Boolean(finisher), (el) => el.child(finisher));
  // [priority][due][tags …][spacer-or-tags][badges]: the tags are the flexible
  // middle, so with no due/tags the spacer still pushes the badges right.
  // A finished item carries no schedule pressure any more: no priority column and
  // no due date (which would only ever read as 逾期). Its details keep both.
  const finished = item.status === "done";
  const meta = h_flex().flex_none().min_w(0).h(18).gap(4).items_center()
    .when(!finished, (el) => el.child(div().id(`todo-priority-${item.id}`).flex_none().w(34).text_size(11)
      .text_color(priorityTone(priority, t)).child(priority.toUpperCase())))
    .when(!finished, (el) => el.child(h_flex().id(`todo-due-${item.id}`).flex_none().w(74).gap(3).items_center()
      .text_color(dueInk)
      .when(Boolean(due), (inner) => inner.child(ICON("due").size(11).flex_none()))
      .child(div().min_w(0).truncate().text_size(11).child(due))))
    .when(tags.length > 0, (el) => el.child(tagBadges(item, tags, t)))
    .when(!tags.length, (el) => el.child(div().flex_1()));
  // A finished row with no tags has nothing for the meta line: drop it and use a
  // single-line height instead of padding an empty row underneath the title.
  const metaEmpty = finished && !tags.length;
  return h_flex().id(`todo-${item.id}`).flex_none().h(metaEmpty ? 40 : 52).px(10).gap(8).items_center().rounded(8)
    .bg(selected ? t.selected : t.raised)
    .hover((s) => s.bg(selected ? t.selected : t.hover))
    .cursor_pointer()
    .on_click((_event, cx) => view.open(item.id, cx))
    // left marker: 8px red dot when blocked, otherwise the 3px priority bar
    .child(blocked
      ? div().id(`todo-blocked-${item.id}`).flex_none().w(8).h(8).rounded(4).bg(danger(t))
      : div().flex_none().w(8).flex().items_center().justify_center()
        .when(!finished, (el) => el.child(div().w(3).h(16).rounded(2).bg(priorityTone(priority, t)))))
    .child(div().id(`todo-check-${item.id}`).flex_none().w(16).h(16).flex().items_center().justify_center()
      .rounded(4).border_1().border_color(selected ? accent(t) : t.muted)
      .when(selected, (el) => el.bg(accent(t))).cursor_pointer()
      .on_click((_event, cx) => { cx.stop_propagation(); view.toggleSelect(item.id, cx); })
      .child(div().text_size(10).text_color(onAccent(t)).child(selected ? "✓" : "")))
    .child(statusMark(item, t, view))
    // title line (#n hugging the title, nothing else) above the meta line, which
    // is the only line that hosts badges.
    .child(v_flex().flex_1().min_w(0).gap(0)
      .child(h_flex().flex_none().h(20).min_w(0).gap(6).items_center()
        .child(div().id(`todo-number-${item.id}`).flex_none().text_size(11).text_color(t.dim)
          .child(`#${entry.number}`))
        .child(div().id(`todo-title-${item.id}`).flex_1().min_w(0).truncate().text_size(13)
          .when(item.status === "done", (el) => el.text_color(t.muted))
          .child(item.title))
        .when(hint, (el) => el.child(div().flex_none().text_size(11).text_color(t.dim)
          .child("只读（改动请用评论）"))))
      .when(!metaEmpty, (el) => el.child(meta)))
    // Status badges sit directly in the row flex, so `items_center` puts them on
    // the card's centre line — the same axis as the checkbox and the pencil slot.
    .child(statusBadges)
    // The action slot is always there, so the title never jumps between rows.
    // In the archive view it is the one action the view allows: 恢复.
    .child(view.isArchiveView()
      ? div().id(`todo-restore-${item.id}`).flex_none().h(20).px(6).flex().items_center().justify_center()
        .rounded(5).text_size(11).text_color(accent(t)).cursor_pointer().hover((s) => s.bg(t.hover))
        .on_click((_event, cx) => { cx.stop_propagation(); view.restoreOne(item.id, cx); })
        .child("恢复")
      : editable
        ? div().id(`todo-edit-${item.id}`).flex_none().w(16).h(16).flex().items_center().justify_center()
          .text_color(editing ? accent(t) : t.dim).cursor_pointer().hover((s) => s.text_color(accent(t)))
          .on_click((_event, cx) => { cx.stop_propagation(); view.beginEdit(item.id, cx); })
          .child(ICON("edit").size(13))
        : div().flex_none().w(16).h(16));
}

/** The expanded row: edit panel for an editable todo, plain text for everyone else. */
function detail(view, item, t, cx) {
  const edit = view.edits.get(item.id);
  if (!edit) {
    return div().id(`todo-detail-${item.id}`).flex_none().px(14).py(6).text_size(12)
      .text_color(t.muted).child("编辑状态已失效，重新点标题打开");
  }
  const editing = view.editing === item.id && view.canEdit(item);
  return editing ? editPanel(view, item, edit, t, cx) : readOnlyPanel(view, item, edit, t, cx);
}

/** 编辑态: every field is a local draft; nothing reaches the file until 完成. */
function editPanel(view, item, edit, t, cx) {
  const focused = (name) => view.isFocused(`edit.${item.id}.${name}`);
  const priority = edit.priority || item.priority || "p2";
  return v_flex().id(`todo-detail-${item.id}`).flex_none().mx(SIDE - 4).px(12).pt(10).pb(12).gap(10)
    .rounded(10).border_1().border_color(accent(t)).bg(t.raised)
    .on_key_down((event, cx) => {
      if (event.key === "escape") {
        cx.stop_propagation();
        view.cancelEdit(cx);
      }
    })
    .child(inputFrame(edit.title, t, { focused: focused("title"), h: 34, size: 15 }))
    .child(textareaFrame(edit.note, t, { focused: focused("note"), min: 100, size: 12 }))
    .child(h_flex().flex_none().gap(6).items_center()
      .child(rowLabel("优先级", t))
      .children(PRIORITY_CHOICES.map((choice) =>
        chip(`todo-priority-${item.id}-${choice}`, choice.toUpperCase(), priority === choice, t,
          (_event, cx) => view.setEditPriority(item.id, choice, cx), { h: 30, px: 10, size: 12, solid: true }))))
    .child(h_flex().flex_none().gap(6).items_center()
      .child(rowLabel("截止", t))
      .child(div().w(104).flex_none().child(inputFrame(edit.due, t, { focused: focused("due"), h: 30, size: 11 })))
      .child(chip(`todo-due-today-${item.id}`, "今天", false, t,
        (_event, cx) => view.setEditDue(item.id, view.today(), cx), { h: 30, px: 9, size: 11 }))
      .child(chip(`todo-due-tomorrow-${item.id}`, "明天", false, t,
        (_event, cx) => view.setEditDue(item.id, view.tomorrow(), cx), { h: 30, px: 9, size: 11 }))
      .child(chip(`todo-due-clear-${item.id}`, "清除", false, t,
        (_event, cx) => view.setEditDue(item.id, null, cx), { h: 30, px: 9, size: 11 })))
    .child(h_flex().flex_none().gap(6).items_center()
      .child(rowLabel("标签", t))
      .child(inputFrame(edit.tags, t, { focused: focused("tags"), h: 30, size: 11 })))
    // 取消 throws the draft away, 完成 writes it once (comments are read-only side).
    .child(h_flex().flex_none().gap(8).items_center().pt(2)
      .child(div().flex_1().min_w_0().truncate().text_size(11).text_color(t.dim).child("点「完成」保存 · Esc 取消"))
      .child(button(`todo-edit-cancel-${item.id}`, "取消", t, (_event, cx) => view.cancelEdit(cx),
        { h: 30, px: 14, size: 12 }))
      .child(button(`todo-edit-done-${item.id}`, "完成", t, (_event, cx) => view.commitEdit(cx),
        { primary: true, h: 30, px: 14, size: 12 })));
}

/**
 * The identity block at the top of the read-only detail: 创建 / 处理 / 完成 as one
 * 11px dim line with a Lucide mark each; a missing value drops its segment and
 * a row with none of them renders nothing.
 */
export function identityBlock(item, t) {
  // Icon + name only: the icon reads as creator / worker / finisher by itself.
  const parts = [["creator", item.created_by], ["doing", item.doing_by], ["done", item.done_by]]
    .filter(([, who]) => Boolean(shortWho(who)));
  if (!parts.length) return null;
  const children = [];
  parts.forEach(([icon, who], index) => {
    if (index) children.push(div().flex_none().text_size(11).text_color(t.dim).child("·"));
    children.push(h_flex().flex_none().gap(3).items_center()
      .child(ICON(icon).size(11).flex_none().text_color(t.dim))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(shortWho(who))));
  });
  return h_flex().id(`todo-identity-${item.id}`).flex_none().h(18).gap(6).items_center().children(children);
}

/** 只读态: title + note as text, run info, comments. Revision goes through comments. */
function readOnlyPanel(view, item, edit, t, cx) {
  const note = String(item.note || "").trim();
  const identity = identityBlock(item, t);
  return v_flex().id(`todo-detail-${item.id}`).flex_none().mx(SIDE - 4).px(12).pt(10).pb(12).gap(8)
    .rounded(10).border_1().border_color(t.border).bg(t.raised)
    .on_key_down((event, cx) => {
      if (event.key === "escape") {
        cx.stop_propagation();
        view.closeDetail(cx);
      }
    })
    // The read-only hint lives on the row's title line (only while expanded), so
    // the panel does not repeat it.
    // Title first: the detail must not push the described thing downwards.
    .child(div().flex_none().min_w_0().text_size(14).font_medium().text_color(t.foreground).child(item.title))
    .when(Boolean(factsBlock(item, t)), (el) => el.child(factsBlock(item, t)))
    .when(Boolean(identity), (el) => el.child(identity))
    .when(Boolean(note), (el) => el.child(div().min_w_0().text_size(12).text_color(t.muted).child(note)))
    .when(Boolean(runBlock(view, item, t, cx)), (el) => el.child(runBlock(view, item, t, cx)))
    // Archived entries are read-only: comments stay readable, but nothing can be added.
    .child(commentsBlock(view, item, edit, t, cx, !item.archived_at))
    // 归档 is not 删除: the stamp stays on the entry and 恢复 undoes it.
    .child(h_flex().flex_none().gap(8).items_center().pt(2)
      .when(Boolean(item.archived_at), (el) => el.child(div().flex_1().min_w_0().text_size(11).text_color(t.dim)
        .child(`已归档 ${absoluteTime(item.archived_at)}${shortWho(item.archived_by) ? ` · ${shortWho(item.archived_by)}` : ""}（只读）`)))
      .when(!item.archived_at, (el) => el.child(div().flex_1()))
      .when(Boolean(item.archived_at), (el) => el.child(button(`todo-restore-item-${item.id}`, "恢复为待办", t,
        (_event, cx) => view.restoreOne(item.id, cx), { primary: true, h: 28, px: 12, size: 11 })))
      .when(!item.archived_at, (el) => el.child(button(`todo-archive-item-${item.id}`, "归档", t,
        (_event, cx) => view.archiveOne(item.id, cx), { h: 28, px: 12, size: 11 }))));
}

/** Read-only run facts: one 11px line per non-empty value, click to copy. */
function runBlock(view, item, t, cx) {
  const run = item.run;
  if (!run || typeof run !== "object") return null;
  const present = (value) => value !== null && value !== undefined && String(value).trim() !== "";
  const branchCommit = [run.branch, run.commit].filter(present).join("@");
  const fields = [
    ["agent", run.agent], ["模型", run.model], ["供应商", run.provider],
    ["消费", run.cost], ["会话", run.session], ["终端", run.address],
    ["提交", branchCommit],
  ].filter(([, value]) => present(value));
  if (!fields.length) {
    const by = typeof item.done_by === "string" ? item.done_by : "";
    if (!by.startsWith("agent:")) return null;
    return v_flex().id(`todo-run-${item.id}`).flex_none().gap(2).px(8).py(6).rounded(6).bg(t.background)
      .child(div().flex_none().text_size(10).text_color(t.dim).child("运行信息"))
      .child(div().flex_none().text_size(11).text_color(t.dim)
        .child(`${by.slice(6)} 完成，但没有记录模型 / 会话 / 提交（该条是直接改 JSON 标记完成的）`));
  }
  return v_flex().id(`todo-run-${item.id}`).flex_none().gap(3).px(8).py(6).rounded(6).bg(t.background)
    .child(div().flex_none().text_size(10).text_color(t.dim).child("运行信息"))
    .children(fields.map(([label, value]) => h_flex().flex_none().gap(8).items_start()
      .child(div().flex_none().w(60).text_size(11).text_color(t.dim).child(label))
      .child(div().flex_1().min_w_0().text_size(11).text_color(t.muted).cursor_text()
        .on_click((_event, cx) => {
          cx.write_to_clipboard(String(value));
          view.notice = { text: `已复制 ${label}`, tone: "ok" };
          cx.notify();
        })
        .child(String(value)))));
}

/** Comments (newest first) plus the always-available 32px input. */
function commentsBlock(view, item, edit, t, cx, allowComment = true) {
  const comments = Array.isArray(item.comments) ? item.comments : [];
  const rows = [];
  if (comments.length) {
    for (let index = comments.length - 1; index >= 0; index -= 1) {
      const comment = comments[index];
      if (!comment) continue;
      rows.push(v_flex().flex_none().gap(2).px(8).py(6).rounded(6).bg(t.background)
        .child(h_flex().flex_none().gap(6).items_center()
          .child(div().text_size(10).text_color(t.muted).child(shortWho(comment.by)))
          .child(div().text_size(10).text_color(t.dim).child(relTime(comment.at))))
        .child(div().min_w_0().text_size(13).text_color(t.foreground).child(String(comment.text || ""))));
    }
  }
  if (allowComment) {
    rows.push(h_flex().flex_none().gap(6).items_center()
      .child(div().flex_1().min_w_0()
        .child(inputFrame(edit.comment, t, { focused: view.isFocused(`edit.${item.id}.comment`), h: 32, size: 12 })))
      .child(button(`todo-comment-send-${item.id}`, "发送", t, (_event, cx) => view.addComment(item.id, cx),
        { primary: true, h: 28, px: 12, size: 12 })));
  }
  return v_flex().id(`todo-comments-${item.id}`).flex_none().gap(6).pt(2)
    .child(div().flex_none().text_size(10).text_color(t.dim)
      .child(comments.length ? `评论 ${comments.length}` : "评论"))
    .children(rows);
}

function list(view, t, cx) {
  const groups = view.groups();
  const rows = [];
  let shown = 0;
  let first = true;
  for (const group of groups) {
    const collapsed = view.isCollapsed(group.status);
    rows.push(groupHeader(view, group, collapsed, t, cx, first));
    first = false;
    if (collapsed) continue;
    for (const entry of group.items) {
      shown += 1;
      rows.push(row(view, entry, t, cx));
      if (view.expanded === entry.item.id) rows.push(detail(view, entry.item, t, cx));
    }
  }
  // No per-group empty hint: an empty 已完成 group keeps its header and stays quiet.
  if (!shown && !rows.length) {
    rows.push(div().px(12).py(16).text_size(12).text_color(t.muted)
      .child(view.isArchiveView() ? "还没有归档的待办" : view.query.trim() ? "没有匹配的待办" : "过滤后没有待办"));
  }
  return v_flex().id("todos-list").flex_1().min_h(0).overflow_y_scroll().px(SIDE - 4).pt(2).pb(8).gap(6)
    .children(rows);
}

/** The list footer: an outline button that opens the create view. */
export function newButton(view, t, cx) {
  return v_flex().id("todos-new-bar").flex_none().px(SIDE).pt(8).pb(12)
    .child(div().id("todos-new").flex_none().h(40).flex().items_center().justify_center().gap(6).rounded(10)
      .bg(t.background).border_1().border_color(accent(t))
      .text_color(accent(t)).text_size(13)
      .cursor_pointer().hover((s) => s.bg(tint(accent(t), "1a") || t.raised))
      .on_click((_event, cx) => view.startCreate(cx))
      .child(ICON("creator").size(14).flex_none())
      .child("新建待办"));
}

export function selectionBar(view, t, cx) {
  const count = view.selected.size;
  if (!count) return null;
  const confirming = view.confirm && view.confirm.kind === "selected";
  return v_flex().id("todos-selection").flex_none().px(SIDE).pt(10).pb(12).gap(10)
    .bg(t.raised).border_t(1).border_color(t.border)
    .child(h_flex().flex_none().h(22).gap(8).items_center()
      .child(div().flex_none().text_size(13).font_medium().text_color(t.foreground).child(`已选 ${count} 项`))
      .child(div().flex_1())
      .child(div().id("todos-bulk-clear").flex_none().h(22).px(8).flex().items_center().rounded(6)
        .text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_event, cx) => view.clearSelection(cx)).child("清除选择")))
    .child(h_flex().flex_none().gap(8).items_center()
      // 已归档 is read-only: the only action there is 恢复.
      .when(view.isArchiveView(), (el) => el.child(button("todos-bulk-restore", "恢复为待办", t,
        (_event, cx) => view.restoreSelected(cx), { primary: true, h: 32, px: 14, size: 12 })))
      .when(!view.isArchiveView(), (el) => el.child(button("todos-send", "发送给 Agent", t, (_event, cx) => view.openSend(cx), { primary: true, h: 32, px: 14, size: 12 })))
      .child(div().flex_1())
      // Any picked done item can go back to doing; unfinished ones can be finished.
      .when(!view.isArchiveView() && view.selectedHas("done"), (el) => el.child(button("todos-bulk-reopen", "重新打开", t,
        (_event, cx) => view.reopenSelected(cx), { h: 32, px: 12, size: 12 })))
      .when(!view.isArchiveView() && !view.selectedHas("done") && view.canBulk("doing"), (el) => el.child(button("todos-bulk-doing", "进行中", t,
        (_event, cx) => view.bulk("doing", cx), { h: 32, px: 12, size: 12 })))
      .when(!view.isArchiveView() && view.selectedItems().some((item) => item.status !== "done"), (el) => el.child(button("todos-bulk-done", "置为完成", t,
        (_event, cx) => view.bulk("done", cx), { h: 32, px: 12, size: 12 })))
      .when(!view.isArchiveView(), (el) => el.child(button("todos-bulk-archive", "归档", t,
        (_event, cx) => view.archiveSelected(cx), { h: 32, px: 12, size: 12 })))
      .when(!view.isArchiveView(), (el) => el.child(button("todos-bulk-delete", confirming ? "确认删除" : "删除", t,
        (_event, cx) => (confirming ? view.bulkRemove(cx) : view.askDeleteSelected(cx)), { danger: true, h: 32, px: 12, size: 12 }))));
}
