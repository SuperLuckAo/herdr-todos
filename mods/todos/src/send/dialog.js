// The 发送给 Agent dialog of Todos, opened as an overlay of the same mod:
//   openOverlay({ mod: "todos", kind: "dialog", width: 640, height: 560,
//                 props: { dialog: "send", ids, items, root, project, sent } })
// src/main.js hands this class the copy when props().dialog === "send". `items` is
// the read-only `{number, title}[]` of the picked todos (already gathered by
// src/main.js, which also passes what composeMessage needs); `sent` is the shared key
// the dialog sets once the message went out, so the panel can clear its pick.
// The message is the existing markdown list from compose.js plus the person's note
// as a trailing "## 补充说明" section; delivery is still compose.js `hc send` /
// `startAgent`, nothing here talks to `hc` directly.
// Esc closes, cmd-enter sends.
import { div } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextareaState, Popover } from "gpui-base";
import { props, closeOverlay, theme, setShared, notify } from "herdr";
import { appendNote, composeMessage, focusedAgent, installedAgents, sendTo, spaceAgents, activeSpace, startAgent, pref, setPref } from "./index.js";
import { badge, priorityTone, relTime, factsBlock, identityBlock, isSubmitChord } from "../ui/index.js";
import { makeTr } from "../i18n/index.js";

const MAX_ROWS = 5;
// 5 cards of 34 + 4 gaps of 6; taller picks scroll instead of growing the dialog.
const ITEMS_H = 5 * 34 + 4 * 6;
const NEW = "__new__";
const STATUS_WORD = { todo: "待办", doing: "进行中", blocked: "阻塞", done: "已完成" };
const nameOf = (agent) => `${agent.program?.name ?? agent.app ?? agent.address}`;

export class SendDialog {
  init(_props, cx) {
    this.openCard = null;
    const p = props() ?? {};
    // The overlay window has its own storage: the pane hands over its language.
    // A translator bound to it keeps the pane's own rendering untouched.
    this.tr = makeTr(p.lang);
    this.items = Array.isArray(p.items) ? p.items : [];
    this.root = typeof p.root === "string" ? p.root : "";
    this.project = typeof p.project === "string" ? p.project : "";
    this.sentKey = typeof p.sent === "string" ? p.sent : "";
    this.mark = pref("send.mark", true);
    this.error = null;
    this.sending = false;
    this.closed = false;
    this.choosing = false;
    // Default target: the space's focused agent, else "start a new one".
    const list = spaceAgents(activeSpace());
    const pick = focusedAgent(activeSpace()) ?? list[0] ?? null;
    this.pick = pick ? pick.address : NEW;
    this.programs = [];
    this.program = pref("send.program", "");
    this.loadingPrograms = false;
    // Kept in init, never in render.
    this.input = TextareaState.new({ placeholder: this.tr("给 agent 的补充说明（可选）…"), rows: 3 });
    this.input.set_auto_grow(3, 5);
    this.input.on("change", (_event, cx) => { this.error = null; cx.notify(); });
    this.input.on("submit", (event, cx) => { if (isSubmitChord(event)) this.send(cx); });
    this.input.focus();
    this.handle = cx.focus_handle();
    cx.timer.after(400, () => { if (!this.closed) this.input.focus(); });
    // Preload the installed-agent list: the dropdown must not open on "读取…".
    this.loadPrograms(cx);
  }

  close() {
    this.closed = true;
    closeOverlay(props().overlay);
  }

  agents() { return spaceAgents(activeSpace()); }

  target() {
    const list = this.agents();
    if (this.pick === NEW) return null;
    return list.find((agent) => agent.address === this.pick) ?? null;
  }

  programOf() {
    return this.programs.find((entry) => entry.key === this.program) || this.programs[0] || null;
  }

  loadPrograms(cx) {
    if (this.loadingPrograms || this.programs.length) return;
    this.loadingPrograms = true;
    cx.spawn(async (cx) => {
      try { this.programs = await installedAgents(); } catch { this.programs = []; }
      this.loadingPrograms = false;
      if (!this.closed) cx.notify();
    });
  }

  pickTarget(value, cx) {
    this.pick = value;
    this.error = null;
    if (value === NEW) this.loadPrograms(cx);
    cx.notify();
  }

  toggleMark(cx) {
    this.mark = !this.mark;
    setPref("send.mark", this.mark);
    cx.notify();
  }

  // The markdown list from compose.js, the note last; a mark-only list still sends.
  text() {
    return appendNote(composeMessage(this.root, this.project, this.items), this.input.value().trim());
  }

  send(cx) {
    if (this.sending) return;
    if (!this.items.length) { this.error = this.tr("没有选中的待办"); cx.notify(); return; }
    const text = this.text();
    const newAgent = this.pick === NEW;
    const agent = this.target();
    if (!newAgent && !agent) { this.error = this.tr("这个 space 里没有这个 agent 了，改选一个或新开一个"); cx.notify(); return; }
    if (newAgent && this.loadingPrograms) { this.loadPrograms(cx); cx.notify(); return; }
    this.sending = true;
    this.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        let to = "";
        if (newAgent) {
          const program = this.programOf();
          if (!program) throw new Error(this.tr("没有已安装的 agent，请先在 programs.json 里配置"));
          const where = await startAgent(program, text);
          to = where === "tab" ? this.tr("{name}（新标签页）", { name: program.name }) : this.tr("{name}（右侧分栏）", { name: program.name });
        } else {
          to = await sendTo(agent.address, text);
        }
        // The panel writes the bookkeeping (status, `sent`, clearing the pick).
        if (this.sentKey) setShared(this.sentKey, { at: Date.now(), ids: this.items.map((item) => item.id), to, text });
        this.sending = false;
        notify({ title: newAgent ? this.tr("已在新 agent 里发出") : this.tr("已发送给 {to}", { to }), body: this.tr("{n} 项待办", { n: this.items.length }), level: "success" });
        this.close();
      } catch (error) {
        this.sending = false;
        this.error = String((error && error.message) || error).slice(0, 300) || this.tr("发送失败");
        cx.notify();
      }
    });
  }

  render(cx) {
    const t = theme();
    const list = this.agents(), agent = this.target(), newAgent = this.pick === NEW;
    const shown = this.items.slice(0, MAX_ROWS), rest = this.items.length - shown.length;
    const button = (id, label, primary, action, disabled) => h_flex().id(id).h(32).px(14).items_center().rounded(8).border_1()
      .border_color(primary ? t.solid : t.input).bg(primary ? t.solid : t.raised)
      .text_color(primary ? t.solid_foreground : t.foreground).text_size(12.5).font_medium()
      .when(disabled, (el) => el.opacity(0.5))
      .when(!disabled, (el) => el.cursor_pointer().hover((s) => s.opacity(0.88)).on_click(action))
      .child(label);
    const targetLabel = newAgent ? this.tr("新开一个 agent") : agent ? `${nameOf(agent)} (${agent.address})` : this.tr("选一个 agent");
    // A picked todo is one card: a single raised surface with a hairline divider
    // between the face and the expanded detail, so the detail never reads as a
    // separate box floating under it.
    const whoOf = (value) => !value ? "" : value === "me" ? this.tr("我") : String(value).replace(/^agent:/, "");
    // Comments sit on one text column, aligned with 备注: the label column (30)
    // A comment is a bubble (round 8, one step off the card, hairline border) with
    // no avatar: the label column (30) shows 评论 once and keeps the indent, so the
    // bubbles line up with the 备注 text.
    const commentBlock = (item) => {
      const list = Array.isArray(item.comments) ? item.comments : [];
      if (!list.length) return [];
      return list.map((entry, i) => h_flex().id(`todos-send-comment-${item.id}-${i}`).flex_none()
        .gap(6).items_start().pt(5)
        .child(div().flex_none().w(30).pt(5).text_size(11).line_height(1.45).text_color(t.dim).child(i === 0 ? this.tr("评论") : ""))
        .child(div().flex_1().min_w(0).px(8).py(5).rounded(8)
          .bg(t.background).border_1().border_color(t.border)
          .child(h_flex().flex_none().gap(6).items_center()
            .child(div().flex_none().text_size(11).line_height(1.45).font_medium().text_color(t.foreground).child(whoOf(entry.by) || "?"))
            .child(div().flex_none().text_size(10).line_height(1.45).text_color(t.dim).child(relTime(entry.at))))
          .child(div().flex_none().text_size(11).line_height(1.45).text_color(t.muted)
            .child(String(entry.text || "")))));
    };
    const expanded = (item, index) => {
      const facts = factsBlock(item, t);
      const identity = identityBlock(item, t);
      const status = STATUS_WORD[item.status] ? this.tr(STATUS_WORD[item.status]) : String(item.status || "");
      return v_flex().id(`todos-send-detail-${index}`).flex_none().px(10).pt(7).pb(8).gap(5)
        .border_t(1).border_color(t.border)
        // Primary first: what the person wrote. Note and comments share one left
        // edge (label column 30 + gap 6), so the text blocks line up.
        .when(Boolean(item.note), (el) => el.child(h_flex().flex_none().gap(6).items_start()
          .child(div().flex_none().w(30).text_size(11).line_height(1.45).text_color(t.dim).child(this.tr("备注")))
          .child(div().flex_1().min_w(0).text_size(11).line_height(1.45).text_color(t.muted).child(item.note))))
        .children(commentBlock(item))
        // Secondary last, on the card's bottom edge: one quiet line, no rows.
        .child(h_flex().flex_none().min_w(0).gap(6).items_center().pt(3)
          .when(Boolean(status), (el) => el.child(div().id(`todos-send-status-${index}`).flex_none()
            .h(16).px(5).flex().items_center().rounded(4).bg(t.hover).text_size(10)
            .text_color(t.muted).child(status)))
          .when(Boolean(facts), (el) => el.child(facts))
          .child(div().flex_1().min_w(0))
          .when(Boolean(identity), (el) => el.child(identity)));
    };
    const cardFace = (item, index, open) => h_flex().id(`todos-send-item-${index}`).flex_none().h(34).px(10).gap(8)
      .items_center().cursor_pointer()
      .on_click((_event, cx) => { this.openCard = open ? null : item.id; cx.notify(); })
      .child(div().flex_none().text_size(11).text_color(t.dim).child(`#${item.number}`))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(item.title))
      .child(badge(`todos-send-item-priority-${index}`, {
        label: String(item.priority || "p2").toUpperCase(), tone: priorityTone(item.priority || "p2", t), background: t.hover }))
      .when(Boolean(item.due), (el) => el.child(badge(`todos-send-item-due-${index}`,
        { label: String(item.due).slice(5), tone: t.muted, background: t.hover })))
      .child(div().flex_none().text_size(9).text_color(t.dim).child(open ? "▴" : "▾"));
    const card = (item, index) => {
      const open = this.openCard === item.id;
      return v_flex().id(`todos-send-card-${index}`).flex_none().min_w(0).rounded(10).bg(t.raised)
        .border_1().border_color(t.border).overflow_hidden()
        .child(cardFace(item, index, open))
        .when(open, (el) => el.child(expanded(item, index)));
    };
    const row = (id, label, active, on) => h_flex().id(id).h(28).px(8).gap(7).items_center().rounded(6).cursor_pointer()
      .hover((s) => s.bg(t.hover)).on_click(on)
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(active ? t.foreground : t.muted).child(label))
      .when(active, (el) => el.child(div().flex_none().text_size(11).text_color(t.accent).child("✓")));
    return v_flex().id("todos-send-dialog").track_focus(this.handle).size_full().min_h(0).p(16).gap(10)
      .bg(t.popover).text_color(t.foreground).text_size(13)
      .on_key_down((event, cx) => {
        if (event.key === "escape") { this.close(); cx.stop_propagation(); }
        else if (event.key === "enter" && (event.modifiers?.platform || event.modifiers?.control)) { this.send(cx); cx.stop_propagation(); }
      })
      // title + how many
      .child(h_flex().flex_none().items_center().gap(8)
        .child(div().flex_none().text_size(15).font_semibold().child(this.tr("发送给 Agent")))
        .child(div().flex_none().h(18).px(6).flex().items_center().rounded(5).bg(t.raised)
          .text_size(11).text_color(t.muted).child(this.tr("已选 {n} 项", { n: this.items.length })))
        .child(div().flex_1())
        .child(div().flex_none().text_size(11).text_color(t.dim).child("Esc")))
      // the picked todos: read-only cards, same language as the panel rows
      // The picked todos own the space: they are what the dialog is about.
      .child(v_flex().id("todos-send-items").flex_1().min_h(0).gap(6).overflow_y_scroll()
        .children(shown.map((item, index) => card(item, index)))
        .when(rest > 0, (el) => el.child(div().flex_none().h(16).text_size(11).text_color(t.dim).child(this.tr("…等 {n} 项", { n: this.items.length })))))
      // The note: no label, a plain textarea — the same shape as reviewer's
      // Ask about. It stays secondary by being short, not by being labelled.
      .child(div().flex_none().on_mouse_down("left", (_event, cx) => cx.stop_propagation())
        .child(Textarea.new(this.input).w_full().px(10).py(8).rounded(9).border_1().border_color(t.input)
          .bg(t.background).text_size(12.5).text_color(t.foreground)))
      // target
      .child(h_flex().flex_none().items_center().gap(8)
        .child(div().flex_none().text_size(11.5).text_color(t.dim).child(this.tr("发给")))
        .child(Popover.new("todos-send-to").open(this.choosing).on_open_change((open, cx) => { this.choosing = open; cx.notify(); })
          .trigger(h_flex().id("todos-send-to-box").h(26).min_w(180).max_w(300).px(8).gap(6).items_center().rounded(7)
            .border_1().border_color(this.choosing ? t.accent : t.border).bg(t.background)
            .cursor_pointer().hover((s) => s.bg(t.hover))
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted).child(targetLabel))
            .child(div().flex_none().text_size(9).text_color(t.dim).child("▾")))
          .content(v_flex().mt(4).min_w(280).p(4).rounded(8).border_1().border_color(t.border).bg(t.popover).shadow_md()
            .children(list.map((a) => row(`todos-send-to-${a.address}`, `${nameOf(a)} (${a.address})`, a.address === this.pick,
              (_event, cx) => { this.choosing = false; this.pickTarget(a.address, cx); })))
            .child(row("todos-send-to-new", this.tr("新开一个 agent"), newAgent, (_event, cx) => { this.choosing = false; this.pickTarget(NEW, cx); }))))
        .when(newAgent, (el) => el.child(h_flex().flex_none().gap(4).items_center()
          .children((this.loadingPrograms || !this.programs.length ? [] : this.programs).map((program) =>
            h_flex().id(`todos-send-program-${program.key}`).h(26).px(8).items_center().rounded(6).text_size(11)
              .bg(this.programOf()?.key === program.key ? t.selected : t.raised)
              .text_color(this.programOf()?.key === program.key ? t.foreground : t.muted)
              .cursor_pointer().hover((s) => s.bg(t.hover))
              .on_click((_event, cx) => { this.program = program.key; setPref("send.program", program.key); cx.notify(); })
              .child(program.name || program.key)))
          .when(this.loadingPrograms, (inner) => inner.child(div().text_size(11).text_color(t.dim).child(this.tr("读取 agent 列表…"))))
          .when(!this.loadingPrograms && !this.programs.length, (inner) => inner.child(div().text_size(11).text_color(t.dim).child(this.tr("没有已安装的 agent"))))))
        .child(div().flex_1()))
      // mark + actions
      .child(h_flex().flex_none().items_center().gap(8).pt(2)
        // A neutral checkbox, not a highlighted block: 14px box + 12px muted
        // label, no row fill; only the hover adds a faint wash.
        .child(h_flex().id("todos-send-mark").flex_none().h(24).px(4).gap(7).items_center().rounded(6)
          .cursor_pointer().hover((s) => s.bg(t.hover))
          .on_click((_event, cx) => this.toggleMark(cx))
          .child(div().flex_none().w(14).h(14).flex().items_center().justify_center().rounded(4)
            .border_1().border_color(this.mark ? t.accent : t.border)
            .when(this.mark, (el) => el.bg(t.accent))
            .child(div().text_size(9).line_height(1)
              .text_color(this.mark ? (t.accent_foreground || t.background) : t.muted)
              .child(this.mark ? "✓" : "")))
          .child(div().flex_none().text_size(12).text_color(t.muted).child(this.tr("发送后置为进行中"))))
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(this.tr("⌘Enter 发送"))))
      .when(Boolean(this.error), (el) => el.child(div().id("todos-send-error").flex_none().min_w(0).text_size(11.5).text_color(t.ansi1).child(this.error)))
      .child(h_flex().flex_none().items_center().gap(8).justify_end()
        .child(button("todos-send-cancel", this.tr("取消"), false, () => this.close(), this.sending))
        .child(button("todos-send-go", this.sending ? this.tr("发送中…") : this.tr("发送"), true, (_event, cx) => this.send(cx), this.sending)));
  }
}
