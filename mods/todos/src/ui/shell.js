// 面板主体容器：新建视图、空态、错误条与滚动列表的外框。

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input } from "gpui-base";
import { PRIORITY_CHOICES, SIDE, accent, danger, onAccent } from "./theme.js";
import { button, chip, inputFrame, isEnterKey, isSubmitChord, noteEditor, priorityChip, rowLabel } from "./primitives.js";
import { list } from "./list.js";
import { tr } from "../i18n/index.js";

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
      } else if (isEnterKey(event) && isSubmitChord(event)) {
        cx.stop_propagation();
        view.commitCreate(cx);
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
      .child(noteEditor(form.note, t, { id: "todos-create-note", focused: view.isFocused("create.note"), min: 140, size: 13, grow: true, expand: (_event, cx) => view.expandNote("create", "", form.note.value(), cx) }))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(tr("备注：详细需求、验收标准…")))
      // priority
      .child(props(tr("优先级"), PRIORITY_CHOICES.map((priority) =>
        priorityChip(`todos-create-priority-${priority}`, priority, form.priority === priority, t,
          (_event, cx) => view.setCreatePriority(priority, cx)))))
      // due: the date field, then the quick picks one line below (they do not fit beside it)
      .child(v_flex().flex_none().gap(8)
        .child(props(tr("截止"), [
          div().w(132).flex_none().child(inputFrame(form.due, t, { focused: view.isFocused("create.due"), h: 32, size: 12 })),
        ]))
        .child(h_flex().flex_none().gap(6).items_center().ml(52)
          .children(quick.map(([label, value]) =>
            chip(`todos-create-due-${label}`, tr(label), Boolean(value) && due === value, t,
              (_event, cx) => view.setCreateDue(value, cx), { h: 30, px: 12, size: 12 })))))
      // tags
      .child(props(tr("标签"), [
        inputFrame(form.tags, t, { focused: view.isFocused("create.tags"), h: 32, size: 12 }),
      ]))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(tr("标签用空格分隔，例如 ui api"))))
    // fixed footer
    .child(h_flex().flex_none().gap(8).items_center().px(SIDE + 2).pt(12).pb(12)
      .border_t(1).border_color(t.border)
      .child(div().flex_1().min_w_0().text_size(11).text_color(t.dim).child(tr("⌘Enter 创建 · Enter 换行 · Esc 取消")))
      .child(button("todos-create-cancel", tr("取消"), t, (_event, cx) => view.cancelCreate(cx), { h: 34, px: 18 }))
      .child(button("todos-create-submit", tr("创建"), t, (_event, cx) => view.commitCreate(cx),
        { primary: true, h: 34, px: 22, disabled: !canSubmit })));
}

function emptyState(view, t, cx) {
  return v_flex().flex_1().min_h(0).items_center().justify_center().p(24).gap(10)
    .child(div().text_size(15).font_semibold().text_color(t.foreground).child(tr("这个项目还没有待办")))
    .child(div().text_size(12).text_color(t.muted).child(tr("初始化会在 .herdr/todos.json 建一个空清单")))
    .child(div().id("todos-init").mt(6).h(36).px(20).flex().items_center().justify_center().rounded(8)
      .bg(view.busy ? t.raised : accent(t)).text_color(view.busy ? t.muted : onAccent(t)).text_size(13).font_semibold()
      .when(!view.busy, (el) => el.cursor_pointer().hover((s) => s.opacity(0.86))
        .on_click((_event, cx) => view.initialize(cx)))
      .child(view.busy ? tr("初始化中…") : tr("初始化待办清单")))
    .child(h_flex().id("todos-sync-git").flex_none().mt(2).h(28).px(10).gap(6).items_center().rounded(8)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click((_event, cx) => view.toggleSyncGit(cx))
      .child(div().flex_none().text_size(12).text_color(view.syncGit ? accent(t) : t.muted).child(view.syncGit ? "☑" : "☐"))
      .child(div().flex_none().text_size(12).text_color(t.muted).child(tr("同步到 git（默认不入库）")))
    .child(div().text_size(11).text_color(t.dim).child(tr("agent 也可以执行 `todo init`"))));
}

function errorBar(view, t) {
  const first = String(view.raw || "").split("\n").find((line) => line.trim()) || "";
  return v_flex().id("todos-error").flex_1().min_h(0).px(SIDE).py(12).gap(6)
    .child(div().text_size(13).font_medium().text_color(danger(t)).child(view.raw === null ? tr("待办文件读取失败") : tr("待办文件无法解析，编辑已禁用")))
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
        .child(div().text_size(13).font_medium().text_color(danger(t)).child(tr("归档文件无法解析，已归档视图只读")))
        .child(div().min_w_0().text_size(11).text_color(t.muted).child(view.archiveError));
    }
    if (!view.archiveLoaded) {
      return v_flex().flex_1().items_center().justify_center()
        .child(div().text_size(12).text_color(t.muted).child(tr("正在读取归档…")));
    }
  }
  if (view.raw === null) {
    if (!view.root) return v_flex().flex_1().items_center().justify_center()
      .child(div().text_size(12).text_color(t.muted).child(tr("正在定位项目…")));
    return emptyState(view, t, cx);
  }
  if (!view.doc) return errorBar(view, t);
  return list(view, t, cx);
}
