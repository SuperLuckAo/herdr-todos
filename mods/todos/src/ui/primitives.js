// 基础控件：按钮、图标按钮、chip、优先级 chip、pill、标签、输入框外框。

import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, Textarea, Editor } from "gpui-base";
import { accent, danger, onAccent } from "./theme.js";

/** A button: primary (accent fill), outline (default) or danger. */
export function button(id, label, t, on, options = {}) {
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
export function iconButton(id, label, t, on, options = {}) {
  const active = Boolean(options.active);
  return div().id(id).flex_none().w(28).h(28).flex().items_center().justify_center().rounded(8).text_size(15)
    .text_color(active ? t.foreground : t.muted)
    .when(active, (el) => el.bg(t.selected))
    .cursor_pointer().hover((s) => s.bg(t.hover)).on_click((event, cx) => on(event, cx))
    .child(label);
}

/** A filter / quick chip: 28 high, 12px, rounded 8. */
export function chip(id, label, active, t, on, options = {}) {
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
export function priorityChip(id, priority, active, t, on) {
  return chip(id, priority.toUpperCase(), active, t, on, { h: 30, px: 14, size: 13, solid: true });
}

/** A pill: 18 high, 10px, used for P0/P1 and the due date on a row. */
export function pill(id, label, t, tone, background) {
  return div().id(id).flex_none().h(18).px(6).flex().items_center().justify_center().rounded(5)
    .bg(background || t.raised).text_size(10).font_medium().text_color(tone).child(label);
}

/** A field label in front of a create/detail row. */
export function rowLabel(text, t, width = 44) {
  return div().flex_none().w(width).text_size(12).text_color(t.muted).child(text);
}

/** Text input frame: 32 high, rounded 8, accent border while focused. */
/**
 * The one single-line field: 标题 / 截止 / 标签 / 搜索 / 评论 (the last one is a
 * one-line box on purpose — Enter sends it). `id` names the box for the probes;
 * a multi-line draft belongs in `noteEditor` instead.
 */
export function inputFrame(state, t, options = {}) {
  const focused = Boolean(options.focused);
  return div().flex_1().min_w(0).h(options.h || 32).px(10).flex().items_center().rounded(8)
    .border_1().border_color(focused ? accent(t) : t.border).bg(t.raised).cursor_text()
    .when(Boolean(options.id), (el) => el.id(options.id))
    // The press belongs to the input: it must not take the keyboard back to the pane.
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .child(Input.new(state).h_full().text_size(options.size || 12).text_color(t.foreground));
}

export function isEnterKey(event) {
  return event?.key === "enter" || event?.key === "return";
}

/**
 * The comment box: one row at rest, growing to three rows when the text wraps
 * (a 回填 from the ⤢ window can be long). It is a `Textarea`, not an `Input`, so
 * the text is not squeezed into one scrolling line; Enter still sends it (the
 * state's `submit`), which is why it is not `noteEditor` either.
 */
export function commentField(state, t, options = {}) {
  const focused = Boolean(options.focused);
  return div().flex_1().min_w(0).min_h(32).px(10).py(6).rounded(8)
    .border_1().border_color(focused ? accent(t) : t.border).bg(t.raised)
    .when(Boolean(options.id), (el) => el.id(options.id))
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .child(Textarea.new(state).text_size(options.size || 12).text_color(t.foreground));
}

/**
 * The chord that submits a draft: ⌘ on macOS, Ctrl elsewhere. `secondary` is how
 * a submit event reports "a modifier was held" — `InputEvent` has no `modifiers`
 * (only a key event has), so a submit event must be read this way too.
 */
export function isSubmitChord(event) {
  const modifiers = event?.modifiers ?? {};
  return Boolean(modifiers.platform || modifiers.control || event?.secondary);
}

/**
 * Wires ⌘/Ctrl+Enter on a multi-line state. It belongs where the state is made,
 * not in render: `Editor` eats `cmd-enter` itself and reports it as a `submit`
 * event, so the container around it never sees that chord (Ctrl+Enter does
 * bubble, and the container keeps its own check — the commits are idempotent).
 */
export function bindSubmit(state, submit) {
  state.on("submit", (event, cx) => { if (isSubmitChord(event)) submit(cx); });
}

/**
 * The ⤢ corner of a note box: it hands the same draft to a window big enough to
 * write in. Its id is `<options.id>-expand`, so it sits next to the box it opens.
 */
function expandHandle(options, t) {
  return div().id(`${options.id}-expand`).absolute().top(4).right(4).w(20).h(20)
    .flex().items_center().justify_center().rounded(4).text_size(12).line_height(1)
    .text_color(t.dim).bg(t.raised).border_1().border_color(t.border).cursor_pointer()
    .hover((s) => s.text_color(t.foreground).border_color(accent(t)))
    .on_click((event, cx) => options.expand(event, cx))
    .child("⤢");
}

/**
 * The note editor: the one multi-line control the pane uses (新建备注 / 详情备注).
 * `Editor` is what makes Enter a newline — a `Textarea` submits on Enter — so
 * submitting is ⌘/Ctrl+Enter (`bindSubmit`), never Enter. (The 评论 box is a
 * one-line `inputFrame` instead: it sends on Enter.)
 * The editor cannot grow by itself: `min` is the height, and `grow` only lets the
 * box take the space left over. `expand` (a click handler, with `id`) adds the
 * ⤢ button floating over the top-right corner.
 */
export function noteEditor(state, t, options = {}) {
  const focused = Boolean(options.focused);
  const expandable = typeof options.expand === "function" && Boolean(options.id);
  return div().relative().min_w(0).h(options.min || 120).when(Boolean(options.grow), (el) => el.flex_1())
    .px(10).py(8).rounded(8).border_1().border_color(focused ? accent(t) : t.border).bg(t.raised)
    .when(Boolean(options.id), (el) => el.id(options.id))
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .when(expandable, (el) => el.child(expandHandle(options, t)))
    .child(Editor.new(state).h_full().text_size(options.size || 13).text_color(t.foreground));
}
