// 面板骨架：头部（标题、计数、菜单）、顶部的 claimed / pending 条。

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea } from "gpui-base";
import { MOD_PREFIX } from "../paths.js";
import { ICON, SIDE, accent, danger } from "./theme.js";
import { button, iconButton } from "./primitives.js";
import { panelTitle, tr } from "../i18n/index.js";

export function header(view, t, cx) {
  const history = view.isArchiveView();
  return h_flex().id("todos-header").flex_none().h(44).px(SIDE).gap(8).items_center()
    // 历史 is its own view over archive.json: a back arrow replaces the logo so
    // the way out is where the eye already is.
    .when(history, (el) => el
      .child(div().id("todos-back").flex_none().w(24).h(24).flex().items_center().justify_center().rounded(6)
        .text_color(t.muted).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_event, cx) => view.closeHistory(cx))
        .child(ICON("back").size(15).flex_none())))
    // `todo.svg` stays at the mod root: it is also the public path other mods
    // (the cloned tab bars) draw for this panel's button, so it must not move.
    .when(!history, (el) => el
      .child(svg(`${MOD_PREFIX}todo.svg`).size(15).flex_none().text_color(accent(t))))
    .child(div().flex_none().font_semibold().text_size(15).child(history ? tr("历史") : panelTitle()))
    .child(div().flex_none().h(20).px(7).flex().items_center().rounded(6).bg(t.raised)
      .text_size(12).text_color(t.muted).child(String(history ? view.archiveItems().length : view.openCount())))
    .child(div().flex_1().min_w_0().truncate().text_size(11).text_color(t.dim)
      .child(!history && view.root ? `#${view.projectName()}` : ""))
    // 历史 / 刷新 / 设置: the history entry sits first, then the two utilities.
    .child(iconButton("todos-history", ICON("history").size(14).flex_none(), t,
      (_event, cx) => view.toggleHistory(cx), { active: history }))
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
        .text_color(view.notice.tone === "ok" ? t.muted : danger(t)).child(view.noticeText()))
      .child(div().flex_none().w(18).h(18).flex().items_center().justify_center().rounded(6)
        .text_size(12).text_color(t.muted).cursor_pointer()
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .on_click((_event, cx) => { view.notice = null; cx.notify(); }).child("×")));
  }
  if (view.conflict) {
    rows.push(v_flex().id("todos-conflict").flex_none().mx(SIDE).mb(4).px(12).py(10).gap(6).rounded(8)
      .bg(t.selected).border_l(3).border_color(danger(t))
      .child(div().text_size(12).font_medium().text_color(danger(t)).child(tr("写入冲突，本次修改没有落盘")))
      .child(div().min_w_0().text_size(11).text_color(t.muted).child(view.conflict.text))
      .child(h_flex().gap(8).items_center().pt(2)
        .child(button("todos-conflict-retry", tr("重试"), t, (_event, cx) => view.retryConflict(cx), { h: 30, px: 12, size: 12 }))
        .child(button("todos-conflict-drop", tr("放弃并重新加载"), t, (_event, cx) => view.dropConflict(cx), { h: 30, px: 12, size: 12 }))));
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
        .child(`${name} ${tr("声称已完成 {n} 项", { n: list.length })}`))
      .child(div().flex_none().text_size(9).text_color(t.dim).child(open ? "▾" : "▸")))
    .child(v_flex().flex_none().gap(2).px(2).children(rows))
    .when(!open && entries.length > shown.length, (el) => el.child(div().flex_none().px(2)
      .text_size(11).text_color(t.dim).child(tr("…等 {n} 项", { n: entries.length }))))
    .child(h_flex().flex_none().gap(8).items_center().pt(2)
      .child(button("todos-claimed-confirm", tr("确认"), t, (_event, cx) => view.confirmClaimed(cx),
        { primary: true, h: 30, px: 12, size: 12 }))
      .child(button("todos-claimed-reject", tr("退回"), t, (_event, cx) => view.rejectClaimed(cx),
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
        .child(tr("来自 {name}{where}：{n} 项可能已完成", { name, where, n: list.length }))))
    .child(h_flex().flex_none().gap(8).items_center()
      .child(button("todos-pending-all", tr("全部完成"), t, (_event, cx) => view.confirmPending(cx),
        { primary: true, h: 30, px: 12, size: 12 }))
      .child(button("todos-pending-review", tr("逐条看"), t, (_event, cx) => view.reviewPending(cx),
        { h: 30, px: 12, size: 12 }))
      .child(div().flex_1())
      .child(button("todos-pending-ignore", tr("忽略"), t, (_event, cx) => view.ignorePending(cx),
        { h: 30, px: 12, size: 12 })));
}
