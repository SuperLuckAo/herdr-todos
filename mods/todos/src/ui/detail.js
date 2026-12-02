// 行内详情：事实块、编辑面板、只读面板、run 记账、评论块。

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Popover, TextView } from "gpui-base";
import { ICON, PRIORITY_CHOICES, SIDE, absoluteTime, accent, danger, priorityTone, relTime, shortWho } from "./theme.js";
import { button, chip, commentField, iconButton, inputFrame, isEnterKey, isSubmitChord, noteEditor, rowLabel } from "./primitives.js";
import { tr } from "../i18n/index.js";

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

export function detail(view, item, t, cx) {
  const edit = view.edits.get(item.id);
  if (!edit) {
    return div().id(`todo-detail-${item.id}`).flex_none().px(14).py(6).text_size(12)
      .text_color(t.muted).child(tr("编辑状态已失效，重新点标题打开"));
  }
  const editing = view.editing === item.id && view.canEdit(item);
  return editing ? editPanel(view, item, edit, t, cx) : readOnlyPanel(view, item, edit, t, cx);
}

/** 编辑态: every field is a local draft; nothing reaches the file until 完成. */
function editPanel(view, item, edit, t, cx) {
  const focused = (name) => view.isFocused(`edit.${item.id}.${name}`);
  const priority = edit.priority || item.priority || "p2";
  const footer = footerBlock(view, item, t, cx);
  return v_flex().id(`todo-detail-${item.id}`).flex_none().mx(SIDE - 4).px(12).pt(10).pb(12).gap(10)
    .rounded(10).border_1().border_color(accent(t)).bg(t.raised)
    .on_key_down((event, cx) => {
      if (event.key === "escape") {
        cx.stop_propagation();
        view.cancelEdit(cx);
      } else if (isEnterKey(event) && isSubmitChord(event)) {
        cx.stop_propagation();
        view.commitEdit(cx);
      }
    })
    .child(inputFrame(edit.title, t, { focused: focused("title"), h: 34, size: 15 }))
    .child(rowLabel(tr("备注"), t))
    .child(noteEditor(edit.note, t, { id: `todo-edit-note-${item.id}`, focused: focused("note"), min: 100, size: 12,
      expand: (_event, cx) => view.expandNote("edit", item.id, edit.note.value(), cx) }))
    .child(h_flex().flex_none().gap(6).items_center()
      .child(rowLabel(tr("优先级"), t))
      .children(PRIORITY_CHOICES.map((choice) =>
        chip(`todo-priority-${item.id}-${choice}`, choice.toUpperCase(), priority === choice, t,
          (_event, cx) => view.setEditPriority(item.id, choice, cx), { h: 30, px: 10, size: 12, solid: true }))))
    .child(h_flex().flex_none().gap(6).items_center()
      .child(rowLabel(tr("截止"), t))
      .child(div().w(104).flex_none().child(inputFrame(edit.due, t, { focused: focused("due"), h: 30, size: 11 })))
      .child(chip(`todo-due-today-${item.id}`, tr("今天"), false, t,
        (_event, cx) => view.setEditDue(item.id, view.today(), cx), { h: 30, px: 9, size: 11 }))
      .child(chip(`todo-due-tomorrow-${item.id}`, tr("明天"), false, t,
        (_event, cx) => view.setEditDue(item.id, view.tomorrow(), cx), { h: 30, px: 9, size: 11 }))
      .child(chip(`todo-due-clear-${item.id}`, tr("清除"), false, t,
        (_event, cx) => view.setEditDue(item.id, null, cx), { h: 30, px: 9, size: 11 })))
    .child(h_flex().flex_none().gap(6).items_center()
      .child(rowLabel(tr("标签"), t))
      .child(inputFrame(edit.tags, t, { focused: focused("tags"), h: 30, size: 11 })))
    // 取消 throws the draft away, 完成 writes it once (comments are read-only side).
    .child(h_flex().flex_none().gap(8).items_center().pt(2)
      .child(div().flex_1().min_w_0().truncate().text_size(11).text_color(t.dim).child(tr("⌘Enter 保存 · Enter 换行 · Esc 取消")))
      .child(button(`todo-edit-cancel-${item.id}`, tr("取消"), t, (_event, cx) => view.cancelEdit(cx),
        { h: 30, px: 14, size: 12 }))
      .child(button(`todo-edit-done-${item.id}`, tr("完成"), t, (_event, cx) => view.commitEdit(cx),
        { primary: true, h: 30, px: 14, size: 12 })))
    .when(Boolean(footer), (el) => el.child(footer));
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

/** The one door for 备注/评论 bodies. The empty state belongs to the caller's
 *  `.when`, so this always renders. */
function markdownNote(id, text) {
  return TextView.markdown(id, String(text || "").trim()).selectable();
}

/** 只读态: title + note as markdown, run info, comments. Revision goes through comments. */
function readOnlyPanel(view, item, edit, t, cx) {
  const note = String(item.note || "").trim();
  const footer = footerBlock(view, item, t, cx);
  return v_flex().id(`todo-detail-${item.id}`).flex_none().mx(SIDE - 4).px(12).pt(10).pb(12).gap(8)
    .rounded(10).border_1().border_color(t.border).bg(t.raised)
    .on_key_down((event, cx) => {
      if (event.key === "escape") {
        cx.stop_propagation();
        view.closeDetail(cx);
      }
    })
    // Title first: the detail must not push the described thing downwards.
    .child(div().flex_none().min_w_0().text_size(14).font_medium().text_color(t.foreground).child(item.title))
    .when(Boolean(factsBlock(item, t)), (el) => el.child(factsBlock(item, t)))
    .when(Boolean(note), (el) => el.child(div().min_w_0().child(markdownNote(`todo-note-md-${item.id}`, note))))
    // Archived entries are read-only: comments stay readable, but nothing can be added.
    .child(commentsBlock(view, item, edit, t, cx, !item.archived_at))
    // 归档 is not 删除: the stamp stays on the entry and 恢复 undoes it. Archiving
    // is a bulk action (tick the rows), so no per-item 归档 button here.
    .when(Boolean(item.archived_at), (el) => el.child(h_flex().flex_none().gap(8).items_center().pt(2)
      .child(div().flex_1().min_w_0().text_size(11).text_color(t.dim)
        .child(tr("已归档 {at}{who}", { at: absoluteTime(item.archived_at), who: shortWho(item.archived_by) ? ` · ${shortWho(item.archived_by)}` : "" })))
      .child(button(`todo-restore-item-${item.id}`, tr("恢复为待办"), t,
        (_event, cx) => view.restoreOne(item.id, cx), { primary: true, h: 28, px: 12, size: 11 }))))
    // Who created / is doing / finished it: one compact footer line, with the
    // agent's run facts behind an info icon instead of inline clutter.
    .when(Boolean(footer), (el) => el.child(footer));
}

/** Who made it, who is on it, who finished it — one 24px line at the card's
 *  bottom. An agent finisher also gets an info icon whose popover holds the run
 *  facts, so they do not bloat the card itself. */
function footerBlock(view, item, t, cx) {
  const parts = [];
  const add = (icon, who) => { if (shortWho(who)) parts.push([icon, who]); };
  add("creator", item.created_by);
  if (item.status === "doing" || item.status === "blocked") add("doing", item.doing_by);
  if (item.status === "done" || item.archived_at) add("done", item.done_by);
  const agentFinished = typeof item.done_by === "string" && item.done_by.startsWith("agent:");
  if (!parts.length && !agentFinished) return null;
  const run = runBlock(view, item, t, cx);
  const info = agentFinished && run
    ? Popover.new(`todo-run-${item.id}`).open(view.runOpen === item.id)
      .on_open_change((open, cx) => { view.runOpen = open ? item.id : null; cx.notify(); })
      .trigger(div().id(`todo-run-toggle-${item.id}`).flex_none().w(16).h(16).flex().items_center().justify_center()
        .rounded(4).text_color(t.dim).cursor_pointer().hover((s) => s.bg(t.hover).text_color(t.foreground))
        .child(ICON("info").size(12).flex_none()))
      .content(v_flex().mt(4).w(280).p(8).gap(4).rounded(8).border_1().border_color(t.border)
        .bg(t.popover).shadow_md().child(run))
    : null;
  return h_flex().id(`todo-footer-${item.id}`).flex_none().h(24).mt(2).pt(6).gap(8).items_center()
    .border_t(1).border_color(t.border)
    .children(parts.flatMap(([icon, who], index) => {
      const row = h_flex().flex_none().gap(3).items_center()
        .child(ICON(icon).size(10).flex_none().text_color(t.dim))
        .child(div().flex_none().text_size(10).text_color(t.dim).child(shortWho(who)));
      return index ? [div().flex_none().text_size(10).text_color(t.dim).child("·"), row] : [row];
    }))
    .child(div().flex_1())
    .when(Boolean(info), (el) => el.child(info));
}

/** Read-only run facts: one 11px line per non-empty value, click to copy. */
function runBlock(view, item, t, cx) {
  const run = item.run;
  if (!run || typeof run !== "object") return null;
  const present = (value) => value !== null && value !== undefined && String(value).trim() !== "";
  const branchCommit = [run.branch, run.commit].filter(present).join("@");
  const fields = [
    ["agent", run.agent], [tr("模型"), run.model], [tr("供应商"), run.provider],
    [tr("消费"), run.cost], [tr("会话"), run.session], [tr("终端"), run.address],
    [tr("提交"), branchCommit],
  ].filter(([, value]) => present(value));
  if (!fields.length) {
    const by = typeof item.done_by === "string" ? item.done_by : "";
    if (!by.startsWith("agent:")) return null;
    return v_flex().id(`todo-run-${item.id}`).flex_none().gap(2).px(8).py(6).rounded(6).bg(t.background)
      .child(div().flex_none().text_size(10).text_color(t.dim).child(tr("运行信息")))
      .child(div().flex_none().text_size(11).text_color(t.dim)
        .child(tr("{name} 完成，但没有记录模型 / 会话 / 提交（该条是直接改 JSON 标记完成的）", { name: by.slice(6) })));
  }
  return v_flex().id(`todo-run-${item.id}`).flex_none().gap(3).px(8).py(6).rounded(6).bg(t.background)
    .child(div().flex_none().text_size(10).text_color(t.dim).child(tr("运行信息")))
    .children(fields.map(([label, value]) => h_flex().flex_none().gap(8).items_start()
      .child(div().flex_none().w(60).text_size(11).text_color(t.dim).child(label))
      .child(div().flex_1().min_w_0().text_size(11).text_color(t.muted).cursor_text()
        .on_click((_event, cx) => {
          cx.write_to_clipboard(String(value));
          view.say("已复制 {label}", { label });
          cx.notify();
        })
        .child(String(value)))));
}

/** Comments (newest first) plus the 发送 row: a one-line box, the ⤢ button that
 *  hands the draft to the big window, and 发送. Enter sends (the box fires
 *  `submit`), so no chord hint. Each comment can be removed one by one; archived
 *  entries are read-only, so no × and no input there. */
function commentsBlock(view, item, edit, t, cx, allowComment = true) {
  const comments = Array.isArray(item.comments) ? item.comments : [];
  const rows = [];
  if (comments.length) {
    for (let index = comments.length - 1; index >= 0; index -= 1) {
      const comment = comments[index];
      if (!comment) continue;
      rows.push(v_flex().id(`todo-comment-${item.id}-${index}`).flex_none().gap(2).px(8).py(6).rounded(6).bg(t.background)
        .child(h_flex().flex_none().gap(6).items_center()
          .child(div().text_size(10).text_color(t.muted).child(shortWho(comment.by)))
          .child(div().text_size(10).text_color(t.dim).child(relTime(comment.at)))
          .child(div().flex_1())
          .when(allowComment, (el) => el.child(div().id(`todo-comment-del-${item.id}-${index}`)
            .flex_none().w(14).h(14).flex().items_center().justify_center().rounded(4)
            .text_size(12).line_height(1).text_color(t.dim).cursor_pointer()
            .hover((s) => s.text_color(danger(t)).bg(t.hover))
            .on_click((_event, ecx) => { ecx.stop_propagation(); view.removeComment(item.id, index, ecx); })
            .child("×"))))
        // Same tier as 备注: the faint box and the 10px by/time header are what
        // separate one comment from another; the body is markdown.
        .child(div().min_w_0().child(markdownNote(`todo-comment-md-${item.id}-${index}`, comment.text))));
    }
  }
  if (allowComment) {
    // 评论 is a one-line box on purpose: Enter sends it (a 备注 needs the newline).
    // The ⤢ button next to 发送 hands the draft to the big window instead.
    rows.push(h_flex().flex_none().gap(6).items_center()
      .child(div().flex_1().min_w_0()
        .child(commentField(edit.comment, t, { id: `todo-comment-input-${item.id}`,
          focused: view.isFocused(`edit.${item.id}.comment`) })))
      .child(iconButton(`todo-comment-expand-${item.id}`, "⤢", t,
        (_event, cx) => view.expandNote("comment", item.id, edit.comment.value(), cx)))
      .child(button(`todo-comment-send-${item.id}`, tr("发送"), t, (_event, cx) => view.addComment(item.id, cx),
        { primary: true, h: 28, px: 12, size: 12 })));
  }
  return v_flex().id(`todo-comments-${item.id}`).flex_none().gap(6).pt(2)
    .child(h_flex().flex_none().gap(6).items_center().text_size(10).text_color(t.dim)
      .child(div().flex_none().child(comments.length ? tr("评论 {n}", { n: comments.length }) : tr("评论"))))
    .children(rows);
}
