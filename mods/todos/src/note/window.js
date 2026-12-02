// The 备注 / 评论 window: the ⤢ button of a note box opens the same draft in a
// draggable window (`kind: "window"`, key "todos-note") big enough to write in.
//   openOverlay({ mod: "todos", kind: "window", key: "todos-note", width: 620, height: 460,
//                 props: { dialog: "note", root, mode, id, text, lang } })
// The window owns the text, never the file: 回填 posts the draft on `NOTE_DRAFT`
// and closes, the pane's own box takes it back, and the write happens there when
// the person clicks 完成 / 发送 (same path as without the window). Esc cancels,
// cmd-enter 回填.
import { div } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { props, closeOverlay, theme, setShared } from "herdr";
import { button, bindSubmit, isEnterKey, isSubmitChord } from "../ui/primitives.js";
import { makeTr } from "../i18n/index.js";

/** The draft the window hands back; the pane fills its own box from it. */
export const NOTE_DRAFT = "todos.note.draft";

export class NoteWindow {
  init(_props, cx) {
    const p = props() ?? {};
    // 新建 (draft only) / 编辑 (the item's note) / 评论 (the comment box).
    this.mode = p.mode === "edit" || p.mode === "comment" ? p.mode : "create";
    this.id = typeof p.id === "string" ? p.id : "";
    this.root = typeof p.root === "string" ? p.root : "";
    // The overlay window has its own storage: the pane hands over its language.
    this.tr = makeTr(p.lang);
    this.input = EditorState.new({
      value: typeof p.text === "string" ? p.text : "", language: "markdown",
      font_size: 13, line_numbers: false, folding: false, soft_wrap: true,
    });
    bindSubmit(this.input, () => this.save());
    this.closed = false;
    this.handle = cx.focus_handle();
    // A window does not take the keyboard when it opens; the editor needs it.
    cx.timer.after(300, () => { if (!this.closed) this.handle.focus(); });
  }

  /** Esc / 取消: the window holds a draft, nothing was written yet. */
  close() {
    this.closed = true;
    closeOverlay(props().overlay);
  }

  /** 回填: hand the text back to the pane's box and close. This window writes nothing. */
  save() {
    setShared(NOTE_DRAFT, { at: Date.now(), root: this.root, mode: this.mode, id: this.id, text: this.input.value() });
    this.close();
  }

  render(cx) {
    const t = theme();
    const label = this.mode === "comment" ? this.tr("评论") : this.tr("备注");
    return v_flex().id("todos-note-window").size_full().p(12).gap(8).rounded(10)
      .border_1().border_color(t.border).bg(t.background).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_key_down((event, cx) => {
        if (event.key === "escape") {
          cx.stop_propagation();
          this.close();
        } else if (isEnterKey(event) && isSubmitChord(event)) {
          // The editor eats cmd-enter and reports it as `submit` (bindSubmit);
          // Ctrl-enter bubbles, so the same hand-back is checked here too.
          cx.stop_propagation();
          this.save();
        }
      })
      .child(h_flex().flex_none().gap(8).items_center()
        .child(div().flex_1().min_w_0().text_size(13).font_medium().child(label))
        .child(div().flex_none().text_size(11).text_color(t.dim).child(this.tr("⌘Enter 回填 · Esc 取消"))))
      .child(div().flex_1().min_h(0).px(10).py(8).rounded(8).border_1().border_color(t.border).bg(t.raised)
        .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        .child(Editor.new(this.input).size_full().text_size(13).text_color(t.foreground)))
      .child(h_flex().flex_none().gap(8).items_center().justify_end()
        .child(button("todos-note-cancel", this.tr("取消"), t, () => this.close(), { h: 30, px: 14, size: 12 }))
        .child(button("todos-note-save", this.tr("回填"), t, () => this.save(),
          { primary: true, h: 30, px: 14, size: 12 })));
  }
}
