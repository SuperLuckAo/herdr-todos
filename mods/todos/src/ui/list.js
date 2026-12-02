// 列表：分组头、徽章、行（状态标记、优先级、截止、标签）、新建按钮、多选条。

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea } from "gpui-base";
import { ICON, LABEL, SIDE, accent, danger, dueLabel, dueStateOf, onAccent, priorityTone, shortWho, statusTone, tint } from "./theme.js";
import { button, pill } from "./primitives.js";
import { detail } from "./detail.js";
import { tr } from "../i18n/index.js";

function groupHeader(view, group, collapsed, t, cx, first) {
  const count = group.items.length;
  return h_flex().id(`todos-group-${group.status}`).flex_none().h(34).px(10).gap(8).items_center().
    rounded(8).when(!first, (el) => el.mt(8))
    .cursor_pointer().hover((s) => s.bg(t.hover))
    .on_click((_event, cx) => view.toggleGroup(group.status, cx))
    .child(div().flex_none().w(8).h(8).rounded(4).bg(statusTone(group.status, t)))
    .child(div().flex_none().text_size(12).font_semibold().text_color(t.muted).child(group.label ? tr(group.label) : tr(LABEL[group.status] || group.status)))
    .child(pill(`todos-group-count-${group.status}`, String(count), t, t.dim, t.raised))
    .child(div().flex_1())
    .child(div().flex_none().text_size(10).text_color(t.dim).child(collapsed ? "▸" : "▾"));
}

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
  return badge(id, { icon: "blocked", label: tr("阻塞"), tone: danger(t),
    background: tint(danger(t), "1a") || t.selected });
}

function doneBadge(item, t) {
  const who = shortWho(item.done_by);
  if (!who) return null;
  const tone = t.done || t.muted;
  return badge(`todo-done-by-${item.id}`, { icon: "done", label: who, tone,
    background: tint(tone, "1a") || t.raised });
}

/**
 * Status column: an outline circle for `todo`, a Lucide outline for the rest.
 * A marker, never a control: the status changes from the detail's doing/done or
 * the CLI, so a mis-click on the row cannot move an item behind anyone's back.
 */
function statusMark(item, t) {
  const status = item.status;
  const name = status === "done" ? "done" : status === "blocked" ? "blocked" : status === "doing" ? "doing" : "";
  const tone = statusTone(status, t);
  return div().id(`todo-status-${item.id}`).flex_none().w(14).h(16).flex().items_center().justify_center()
    .text_color(tone)
    .child(name ? ICON(name).size(13) : div().flex_none().w(10).h(10).rounded(5).border_1().border_color(tone));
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
      { label: tr("待确认"), tone: accent(t), background: t.selected })))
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
    // Left marker: 8px red dot when blocked, otherwise the 3px priority bar.
    // A finished row has neither, so it renders no marker at all — an empty 8px
    // slot on both sides of the card reads as padding, not as alignment.
    .when(blocked, (el) => el.child(div().id(`todo-blocked-${item.id}`).flex_none().w(8).h(8).rounded(4).bg(danger(t))))
    .when(!blocked && !finished, (el) => el.child(div().flex_none().w(8).flex().items_center().justify_center()
      .child(div().w(3).h(16).rounded(2).bg(priorityTone(priority, t)))))
    .child(div().id(`todo-check-${item.id}`).flex_none().w(16).h(16).flex().items_center().justify_center()
      .rounded(4).border_1().border_color(selected ? accent(t) : t.muted)
      .when(selected, (el) => el.bg(accent(t))).cursor_pointer()
      .on_click((_event, cx) => { cx.stop_propagation(); view.toggleSelect(item.id, cx); })
      .child(div().text_size(10).text_color(onAccent(t)).child(selected ? "✓" : "")))
    .child(statusMark(item, t))
    // title line (#n hugging the title, nothing else) above the meta line, which
    // is the only line that hosts badges.
    .child(v_flex().flex_1().min_w(0).gap(0)
      .child(h_flex().flex_none().h(20).min_w(0).gap(6).items_center()
        .child(div().id(`todo-number-${item.id}`).flex_none().text_size(11).text_color(t.dim)
          .child(`#${entry.number}`))
        .child(div().id(`todo-title-${item.id}`).flex_1().min_w(0).truncate().text_size(13)
          .when(item.status === "done", (el) => el.text_color(t.muted))
          .child(item.title)))
      .when(!metaEmpty, (el) => el.child(meta)))
    // Status badges sit directly in the row flex, so `items_center` puts them on
    // the card's centre line — the same axis as the checkbox and the pencil slot.
    .child(statusBadges)
    // In the archive view the one action the view allows is 恢复; an unfinished
    // (editable) row carries the pencil. A row with neither action keeps no slot
    // either — a dead 16px box just eats title width and breaks the edges.
    .when(view.isArchiveView(), (el) => el.child(div().id(`todo-restore-${item.id}`).flex_none().h(20).px(6)
      .flex().items_center().justify_center()
      .rounded(5).text_size(11).text_color(accent(t)).cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_event, cx) => { cx.stop_propagation(); view.restoreOne(item.id, cx); })
      .child(tr("恢复"))))
    .when(!view.isArchiveView() && editable, (el) => el.child(div().id(`todo-edit-${item.id}`).flex_none().w(16).h(16)
      .flex().items_center().justify_center()
      .text_color(editing ? accent(t) : t.dim).cursor_pointer().hover((s) => s.text_color(accent(t)))
      .on_click((_event, cx) => { cx.stop_propagation(); view.beginEdit(item.id, cx); })
      .child(ICON("edit").size(13))));
}

export function list(view, t, cx) {
  const groups = view.groups();
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  if (!total) {
    return v_flex().id("todos-list").flex_1().min_h(0).px(SIDE - 4).pt(2)
      .child(div().px(12).py(16).text_size(12).text_color(t.muted)
        .child(view.isArchiveView() ? tr("还没有归档的待办") : view.query.trim() ? tr("没有匹配的待办") : tr("过滤后没有待办")));
  }
  // One section open at a time; the others stay folded and pinned to the
  // bottom, so the open section takes the height it is given and the folded
  // buttons always sit just above 新建待办.
  // Accordion in fixed order: the open section grows in place, so sections
  // above it stay put and sections below it are pushed to the bottom. "" opens
  // the first non-empty one; "-" folds everything.
  const open = view.openGroup === "-" ? null
    : view.openGroup
      ? (groups.find((group) => group.status === view.openGroup) || null)
      : (groups.find((group) => group.items.length) || null);
  const blocks = groups.map((group) => {
    if (group !== open) {
      return v_flex().id(`todos-fold-${group.status}`).flex_none()
        .child(groupHeader(view, group, true, t, cx, true));
    }
    const rows = [];
    const limit = view.revealCount(group.status);
    const visible = group.items.length > limit ? group.items.slice(0, limit) : group.items;
    for (const entry of visible) {
      rows.push(row(view, entry, t, cx));
      if (view.expanded === entry.item.id) rows.push(detail(view, entry.item, t, cx));
    }
    if (group.items.length > limit) rows.push(moreRow(view, group, limit, t, cx));
    return v_flex().id(`todos-open-${group.status}`).flex_1().min_h(0).gap(6)
      .child(groupHeader(view, group, false, t, cx, true))
      .child(v_flex().id("todos-open-rows").flex_1().min_h(0).overflow_y_scroll().gap(6)
        .children(rows));
  });
  return v_flex().id("todos-list").flex_1().min_h(0).px(SIDE - 4).pt(2).pb(2).gap(6)
    .children(blocks);
}

/** "显示更多": one more batch of this group's rows, rendered in place. */
function moreRow(view, group, limit, t, cx) {
  return h_flex().id(`todos-more-${group.status}`).flex_none().h(32).mx(10).items_center().justify_center()
    .rounded(8).text_size(11).text_color(accent(t)).cursor_pointer().hover((s) => s.bg(t.hover))
    .on_click((_event, ecx) => view.revealMore(group.status, ecx))
    .child(tr("显示更多（还有 {n} 条）", { n: group.items.length - limit }));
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
      .child(tr("新建待办")));
}

export function selectionBar(view, t, cx) {
  const count = view.selected.size;
  if (!count) return null;
  const confirming = view.confirm && view.confirm.kind === "selected";
  return v_flex().id("todos-selection").flex_none().px(SIDE).pt(10).pb(12).gap(10)
    .bg(t.raised).border_t(1).border_color(t.border)
    .child(h_flex().flex_none().h(22).gap(8).items_center()
      .child(div().flex_none().text_size(13).font_medium().text_color(t.foreground).child(tr("已选 {n} 项", { n: count })))
      .child(div().flex_1())
      .child(div().id("todos-bulk-clear").flex_none().h(22).px(8).flex().items_center().rounded(6)
        .text_size(11).text_color(t.muted).cursor_pointer().hover((s) => s.text_color(t.foreground))
        .on_click((_event, cx) => view.clearSelection(cx)).child(tr("清除选择"))))
    .child(h_flex().flex_none().gap(8).items_center()
      // 已归档 is read-only: the only action there is 恢复.
      .when(view.isArchiveView(), (el) => el.child(button("todos-bulk-restore", tr("恢复为待办"), t,
        (_event, cx) => view.restoreSelected(cx), { primary: true, h: 32, px: 14, size: 12 })))
      // Sending works in 历史 too: an archived entry is read-only, but it can still
      // be handed to an agent as context.
      .child(button("todos-send", tr("发送给 Agent"), t, (_event, cx) => view.openSend(cx), { primary: !view.isArchiveView(), h: 32, px: 14, size: 12 }))
      .child(div().flex_1())
      // Any picked done item can go back to doing; unfinished ones can be finished.
      .when(!view.isArchiveView() && view.selectedHas("done"), (el) => el.child(button("todos-bulk-reopen", tr("重新打开"), t,
        (_event, cx) => view.reopenSelected(cx), { h: 32, px: 12, size: 12 })))
      .when(!view.isArchiveView() && !view.selectedHas("done") && view.canBulk("doing"), (el) => el.child(button("todos-bulk-doing", tr("进行中"), t,
        (_event, cx) => view.bulk("doing", cx), { h: 32, px: 12, size: 12 })))
      .when(!view.isArchiveView() && view.selectedItems().some((item) => item.status !== "done"), (el) => el.child(button("todos-bulk-done", tr("置为完成"), t,
        (_event, cx) => view.bulk("done", cx), { h: 32, px: 12, size: 12 })))
      // 归档 is for finished work only: the button exists only when every pick is
      // done (archiveSelected re-checks, so this is the visible half of one rule).
      .when(!view.isArchiveView() && view.selectedAll("done"), (el) => el.child(button("todos-bulk-archive", tr("归档"), t,
        (_event, cx) => view.archiveSelected(cx), { h: 32, px: 12, size: 12 })))
      // Deletion works in 历史 too: it removes the entry from archive.json.
      .child(button("todos-bulk-delete", confirming ? tr("确认删除") : tr("删除"), t,
        (_event, cx) => (confirming ? view.bulkRemove(cx) : view.askDeleteSelected(cx)), { danger: true, h: 32, px: 12, size: 12 })));
}
