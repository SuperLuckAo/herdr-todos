// 行内详情：事实块、编辑面板、只读面板、run 记账、评论块。

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea } from "gpui-base";
import { ICON, PRIORITY_CHOICES, SIDE, absoluteTime, accent, priorityTone, relTime, shortWho } from "./theme.js";
import { button, chip, inputFrame, rowLabel, textareaFrame } from "./primitives.js";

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
