// 搜索栏与筛选弹层：状态/优先级/截止/标签筛选，以及 ⋯ 菜单里的同款选项。

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea } from "gpui-base";
import { DUE_OPTIONS, FILTER_TITLE, PRIORITY_OPTIONS, SIDE, STATUS_OPTIONS, accent, labelOf } from "./theme.js";
import { inputFrame } from "./primitives.js";
import { LANG_OPTIONS, currentLang, langPref, setLang, tr } from "../i18n/index.js";

export function toolbar(view, t, cx) {
  const filters = view.filters();
  const menu = (name, options) => {
    const value = filters[name];
    const off = !value || value === "all";
    const label = name === "tag"
      ? (off ? tr("标签") : `#${value}`)
      : `${tr(FILTER_TITLE[name])}${off ? "" : ` · ${tr(labelOf(options, value))}`}`;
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
      // 历史 is a separate document: the list filters would not apply to it, so
      // only the search box and the read-only hint stay.
      .when(!view.isArchiveView(), (el) => el.child(menu("status", STATUS_OPTIONS)))
      .when(view.isArchiveView(), (el) => el.child(div().flex_none().text_size(11).text_color(t.dim)
        .child(tr("只读 · 选一条后恢复为待办"))))
      .when(!view.isArchiveView(), (el) => el.child(menu("priority", PRIORITY_OPTIONS))
        .child(menu("due", DUE_OPTIONS)).child(menu("tag", [])))
      .child(div().flex_1()));
}

/** "已过滤 N 项" + one-click clear, only while a real filter is on. */
export function filterSummary(view, t, cx) {
  const hidden = view.hiddenByFilters();
  if (!hidden) return null;
  return h_flex().id("todos-filter-summary").flex_none().h(30).px(SIDE).gap(8).items_center()
    .child(div().flex_none().text_size(11).text_color(t.muted).child(tr("已过滤 {n} 项", { n: hidden })))
    .child(div().flex_1())
    .child(div().id("todos-filter-clear").flex_none().h(24).px(8).flex().items_center().rounded(6)
      .text_size(11).text_color(accent(t)).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_event, cx) => view.clearFilters(cx)).child(tr("清除过滤")));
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
  return v_flex().id("todos-menu-panel").absolute().top(40).right(10).w(196).px(6).py(6).gap(1).rounded(8)
    .bg(t.popover).border_1().border_color(t.border).shadow_md()
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .child(item("todos-menu-copy", tr("复制协议片段"), (_event, cx) => { view.panel = null; view.copyProtocol(cx); cx.notify(); }))
    .child(item("todos-menu-git", view.syncGit ? tr("改为不入库") : tr("同步到 git"), (_event, cx) => { view.panel = null; view.toggleSyncGit(cx); cx.notify(); }))
    .child(item("todos-menu-tab", tr("在新标签页打开"), (_event, cx) => { view.panel = null; view.openInTab(cx); cx.notify(); }))
    // 语言: the three choices stay in the menu so the switch needs no dialog.
    .child(div().flex_none().px(10).pt(6).pb(2).text_size(10).text_color(t.dim).child(tr("语言")))
    .children(LANG_OPTIONS.map(([value, label]) => optionRow(`todos-menu-lang-${value}`, tr(label),
      langPref() === value, t, (_event, cx) => {
        setLang(value);
        // Placeholders were fixed when the input states were created: rebuild them.
        if (typeof view.relocalize === "function") view.relocalize(cx);
        cx.notify();
      })));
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
    if (!tags.length) rows.push(div().px(10).py(6).text_size(12).text_color(t.dim).child(tr("还没有标签")));
    rows.push(optionRow("todos-filter-tag-all", tr("全部"), !value, t, pick("all")));
    for (const entry of tags) {
      rows.push(optionRow(`todos-filter-tag-${entry.tag}`, `#${entry.tag}  ${entry.count}`, value === entry.tag, t, pick(entry.tag)));
    }
  } else {
    const options = name === "status" ? STATUS_OPTIONS : name === "priority" ? PRIORITY_OPTIONS : DUE_OPTIONS;
    for (const [key, option] of options) {
      rows.push(optionRow(`todos-filter-option-${name}-${key}`, tr(option), value === key, t, pick(key)));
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
