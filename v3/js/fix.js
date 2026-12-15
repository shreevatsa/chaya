// Fixing a passage where it is read: its lines one by one, each under its own strip of the scan, with formatting,
// note markers, its type and its uncertain mark. Every change goes through the app, which saves it and keeps undo.
import { inline, noteLinks, ops } from "./lib.js";

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const TAG = { bold: "b", italic: "i", underline: "u", superscript: "sup", subscript: "sub" };
const KIND_OF_TAG = { B: "bold", STRONG: "bold", I: "italic", EM: "italic", U: "underline", SUP: "superscript", SUB: "subscript" };
const FORMATS = ["bold", "italic", "underline", "superscript", "subscript", "small_caps", "spaced"];
const KEYS = { b: "bold", i: "italic", u: "underline", ".": "superscript", ",": "subscript" };
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

export class Fixer {
  constructor(app) {
    this.app = app;
    this.card = null;
    this.key = null;
  }

  get open() { return !!this.card; }

  // Start fixing passage `key` (pageId#regionId), with its card after `block` in the reading.
  start(key, block) {
    this.stop(false);
    this.key = key;
    const { pageIndex, regionId } = this.app.where(key);
    this.pageIndex = pageIndex;
    this.regionId = regionId;
    this.address = `${pageIndex + 1}/${regionId}`;
    this.card = document.createElement("div");
    this.card.className = "fixcard";
    this.card.setAttribute("role", "region");
    this.card.setAttribute("aria-label", "Fix this passage");
    block.after(this.card);
    this.render(true);
    this.card.addEventListener("keydown", event => this.keydown(event));
  }

  stop(rebuild = true) {
    if (!this.card) return;
    this.closeChooser();
    this.card.remove();
    this.card = null;
    this.app.scan.showLine(null);
    const key = this.key;
    this.key = null;
    if (rebuild) this.app.doneFixing(key);
  }

  region() { return ops.regionAt(this.app.book, this.address); }

  // Draw the card from the stored region. `fresh` focuses the first unread line (else the first).
  render(fresh = false) {
    const region = this.region();
    if (!region) { this.stop(); return; }
    const book = this.app.book, page = book.pages[this.pageIndex];
    const used = name => book.pages.some(p => p.regions?.some(r => r.type === name));
    const types = Object.entries(book.types).filter(([name, t]) => !t.contains || used(name));
    const label = page.label != null ? `p. ${page.label}` : `scan ${this.pageIndex + 1}`;
    const lang = book.types[region.type]?.lang;
    this.card.innerHTML = `
      <div class="fx-head">
        <span class="fx-title">Fixing <span class="fx-where">${esc(label)}</span></span>
        <label class="fx-type">Type <select>${types.map(([name]) =>
          `<option value="${esc(name)}"${name === region.type ? " selected" : ""}>${esc(name.replace(/_/g, " "))}</option>`).join("")}</select></label>
        <span class="fx-status" aria-live="polite"></span>
        <button type="button" class="btn primary fx-done" title="Back to reading (Escape)">Done</button>
      </div>
      ${region.uncertain ? `<div class="fx-uncertain"><span><b>Marked uncertain.</b> ${esc(region.note ?? "")}</span>
        <button type="button" class="btn fx-clear">It’s right now</button></div>` : ""}
      <div class="fx-tools" role="toolbar" aria-label="Formatting">
        <button type="button" data-k="bold" title="Bold (${isMac ? "⌘" : "Ctrl-"}B)"><b>B</b></button>
        <button type="button" data-k="italic" title="Italic (${isMac ? "⌘" : "Ctrl-"}I)"><i>I</i></button>
        <button type="button" data-k="underline" title="Underline (${isMac ? "⌘" : "Ctrl-"}U)"><u>U</u></button>
        <button type="button" data-k="superscript" title="Superscript (${isMac ? "⌘" : "Ctrl-"}.)">x<sup>2</sup></button>
        <button type="button" data-k="subscript" title="Subscript (${isMac ? "⌘" : "Ctrl-"},)">x<sub>2</sub></button>
        <button type="button" data-k="small_caps" title="Small caps"><span class="sc">Sc</span></button>
        <button type="button" data-k="plain" title="Remove formatting">Plain</button>
        <span class="sep"></span>
        <button type="button" data-k="marker" title="Turn the selected text (up to four characters) into a note marker">Make note marker</button>
      </div>
      <ol class="fx-lines"${lang ? ` lang="${esc(lang)}"` : ""}>${(region.lines ?? []).map((line, i) => `
        <li class="fx-line" data-i="${i}">
          ${line.box ? `<canvas class="fx-img" aria-hidden="true"></canvas>` : `<div class="fx-nobox">This line has no box on the scan.</div>`}
          <div class="fx-text${line.text === undefined ? " unread" : ""}" contenteditable="true" spellcheck="false"
            data-placeholder="not read yet" aria-label="Line ${i + 1}"></div>
        </li>`).join("")}</ol>
      ${region.lines?.length ? "" : `<p class="fx-empty">This passage has no lines of text.</p>`}`;
    this.lines = [...this.card.querySelectorAll(".fx-text")];
    this.lines.forEach((el, i) => this.fill(el, region.lines[i]));
    this.drawImages(region);
    this.wire();
    this.status(this.app.saveState);
    if (fresh) {
      const first = region.lines?.findIndex(l => l.text === undefined) ?? -1;
      const target = this.lines[first >= 0 ? first : 0];
      if (target) { target.focus({ preventScroll: true }); caretTo(target, first >= 0 ? 0 : Infinity); }
      this.card.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }

  async drawImages(region) {
    const width = this.card.querySelector(".fx-lines")?.clientWidth || 600;
    const canvases = this.card.querySelectorAll(".fx-line");
    for (const li of canvases) {
      const line = region.lines[li.dataset.i], canvas = li.querySelector("canvas");
      if (!canvas || !line.box) continue;
      // Scale every line alike: the passage's width fills the card.
      const scale = width / Math.max(0.05, region.box[2] - region.box[0]);
      const cssWidth = Math.max(40, (line.box[2] - line.box[0] + 0.012) * scale);
      try {
        await this.app.images.crop(canvas, this.pageIndex, line.box, cssWidth, [0.006, 0.0025]);
        canvas.style.width = `${Math.min(width, cssWidth)}px`;
      } catch { canvas.replaceWith(Object.assign(document.createElement("div"), { className: "fx-nobox", textContent: "The scan could not be drawn." })); }
      if (!this.card) return;
    }
  }

  wire() {
    const card = this.card;
    card.querySelector(".fx-done").addEventListener("click", () => this.stop());
    card.querySelector(".fx-clear")?.addEventListener("click", () => {
      this.app.change(ops.clearUncertainty(this.app.book, this.address), { what: "Cleared the uncertain mark" });
      this.render();
    });
    card.querySelector(".fx-type select").addEventListener("change", event => {
      try { this.app.change(ops.retypeRegion(this.app.book, this.address, event.target.value), { what: "Changed the type" }); }
      catch (error) { this.app.toast(error.message); }
    });
    card.querySelector(".fx-tools").addEventListener("mousedown", event => event.preventDefault());
    card.querySelector(".fx-tools").addEventListener("click", event => {
      const k = event.target.closest("button")?.dataset.k;
      if (!k) return;
      if (k === "marker") this.makeMarker();
      else this.format(k);
    });
    this.lines.forEach((el, i) => {
      el.addEventListener("focus", () => { this.current = i; this.app.scan.showLine(this.region()?.lines?.[i]?.box ?? null); });
      el.addEventListener("compositionstart", () => { this.composing = true; });
      el.addEventListener("compositionend", () => { this.composing = false; this.commit(i); });
      el.addEventListener("input", event => { if (!this.composing && !event.isComposing) this.commit(i); });
      el.addEventListener("paste", event => {
        event.preventDefault();
        const text = event.clipboardData.getData("text/plain").replace(/\s*[\r\n]+\s*/g, " ");
        document.execCommand("insertText", false, text);
      });
      el.addEventListener("click", event => {
        const mk = event.target.closest(".mk-ed");
        if (mk) { event.preventDefault(); this.chooser(i, Number(mk.dataset.k), mk); }
      });
    });
  }

  fill(el, line) {
    el.markers = [];
    const text = line?.text ?? "";
    let html = "";
    for (const seg of inline.segments(text, line?.spans ?? [])) {
      if (seg.marker) {
        const k = el.markers.push(seg.marker) - 1;
        const linked = !!seg.marker.to;
        html += `<span class="mk-ed${linked ? "" : " orphan"}" contenteditable="false" data-k="${k}" title="${linked ? "Note marker: click to change its note" : "Note marker with no note: click to link it"}">${esc(seg.marker.marker)}</span>`;
        continue;
      }
      let t = esc(seg.text);
      for (const kind of seg.kinds) t = TAG[kind] ? `<${TAG[kind]}>${t}</${TAG[kind]}>` : `<span class="${kind === "small_caps" ? "sc" : kind === "spaced" ? "spaced" : esc(kind)}" data-kind="${esc(kind)}">${t}</span>`;
      html += t;
    }
    el.innerHTML = html;
    el.classList.toggle("unread", line?.text === undefined);
  }

  // The line's text and spans as the editor now shows them.
  read(el) {
    let text = "";
    const spans = [];
    const walk = (node, kinds) => {
      for (const child of node.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) {
          const piece = child.data.replace(/ /g, " ").replace(/[\r\n]/g, "");
          const n = inline.cpLength(piece), at = inline.cpLength(text);
          for (const kind of kinds) spans.push({ start: at, end: at + n, kind });
          text += piece;
        } else if (child.nodeType === Node.ELEMENT_NODE) {
          if (child.classList.contains("mk-ed")) {
            const { start, end, ...marker } = el.markers[Number(child.dataset.k)] ?? {};
            const at = inline.cpLength(text);
            spans.push({ ...marker, start: at, end: at });
            continue;
          }
          if (child.tagName === "BR") continue;
          const kind = KIND_OF_TAG[child.tagName] ?? child.dataset?.kind ?? (child.classList.contains("sc") ? "small_caps" : null);
          walk(child, kind ? [...kinds, kind] : kinds);
        }
      }
    };
    walk(el, []);
    return { text, spans: inline.normalizeSpans(spans.filter(s => s.kind !== "note_marker" || s.marker)) };
  }

  commit(i, { what = "Typing" } = {}) {
    const el = this.lines[i];
    const { text, spans } = this.read(el);
    const before = this.region()?.lines?.[i];
    if (before?.text === undefined && text === "" && !spans.length) return;
    if (before && before.text === text && JSON.stringify(before.spans ?? []) === JSON.stringify(spans)) return;
    el.classList.remove("unread");
    this.app.change(ops.setLine(this.app.book, this.address, i, text, spans), { what, coalesce: what === "Typing" ? `${this.address}:${i}` : null });
  }

  // Selection within one line, in code points: [line index, start, end].
  selection() {
    const sel = getSelection();
    if (!sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const i = this.lines.findIndex(el => el.contains(range.startContainer));
    if (i < 0 || !this.lines[i].contains(range.endContainer)) return null;
    const el = this.lines[i];
    return [i, offsetIn(el, range.startContainer, range.startOffset), offsetIn(el, range.endContainer, range.endOffset)];
  }

  format(kind) {
    const at = this.selection();
    if (!at) { this.app.toast("Select some text in a line first."); return; }
    const [i, a, b] = at;
    if (a === b) return;
    const el = this.lines[i];
    let { text, spans } = this.read(el);
    if (kind === "plain") for (const k of FORMATS) spans = inline.removeKind(spans, k, a, b);
    else {
      if (kind === "superscript") spans = inline.removeKind(spans, "subscript", a, b);
      if (kind === "subscript") spans = inline.removeKind(spans, "superscript", a, b);
      spans = inline.toggleKind(spans, kind, a, b);
    }
    this.fill(el, { text, spans: [...spans] });
    selectIn(el, a, b);
    this.app.change(ops.setLine(this.app.book, this.address, i, text, spans), { what: "Formatting" });
  }

  makeMarker() {
    const at = this.selection();
    if (!at) { this.app.toast("Select the marker’s characters in a line first."); return; }
    const [i, a, b] = at;
    const el = this.lines[i];
    const { text, spans } = this.read(el);
    const chars = inline.cp(text), sign = chars.slice(a, b).join("").trim();
    if (!sign || b - a > 4 || /\s/.test(sign)) { this.app.toast("Select one to four characters (the printed marker) to make a note marker."); return; }
    const after = [...chars.slice(0, a), ...chars.slice(b)];
    const moved = inline.shiftSpans(spans, chars, after);
    const next = inline.normalizeSpans([...moved, { start: a, end: a, kind: "note_marker", marker: sign }]);
    const newText = after.join("");
    this.fill(el, { text: newText, spans: next });
    this.app.change(ops.setLine(this.app.book, this.address, i, newText, next), { what: "Made a note marker" });
    const mk = el.querySelector(`.mk-ed[data-k="${el.markers.findIndex(m => m.start === a && m.marker === sign && !m.to)}"]`);
    if (mk) this.chooser(i, Number(mk.dataset.k), mk);
  }

  // The notes a marker on this page could point to: notes on this page and the next.
  candidates(marker) {
    const book = this.app.book, out = [];
    for (const index of [this.pageIndex, this.pageIndex + 1]) {
      const page = book.pages[index];
      if (!page || page.skip) continue;
      for (const region of page.regions ?? []) {
        const type = book.types[region.type] ?? {};
        if (region.ignored || type.ignored || !type.flow || type.flow === "main" || !region.lines?.length) continue;
        const first = region.lines.map(l => l.text ?? "").join(" ").trim();
        const number = region.number ?? noteLinks.NOTE_NUMBER.exec(first)?.[1] ?? null;
        out.push({ index, region, address: `${index + 1}/${region.id}`, number, first,
          page: page.label != null ? `p. ${page.label}` : `scan ${index + 1}`,
          match: number != null && noteLinks.normal(number) === noteLinks.normal(marker.marker) });
      }
    }
    return out.sort((x, y) => (y.match - x.match));
  }

  chooser(i, k, anchor) {
    this.closeChooser();
    const el = this.lines[i], marker = el.markers[k];
    if (!marker) return;
    const list = this.candidates(marker);
    const pop = document.createElement("div");
    pop.className = "chooser";
    pop.setAttribute("role", "dialog");
    pop.setAttribute("aria-label", `Note marker ${marker.marker}`);
    pop.innerHTML = `
      <div class="ch-head">Marker <b>${esc(marker.marker)}</b> ${marker.to ? `links to ${esc(marker.to)}` : "has no note"}</div>
      <ul class="ch-list">${list.map((c, n) => `
        <li><button type="button" data-n="${n}" class="${c.address === marker.to ? "on" : ""}${c.match ? " match" : ""}">
          <span class="ch-where">${esc(c.page)}${c.number ? ` · ${esc(c.number)}` : ""}</span>
          <span class="ch-text">${esc(c.first.slice(0, 90))}${c.first.length > 90 ? "…" : ""}</span></button></li>`).join("") ||
        `<li class="ch-none">No notes on this page or the next.</li>`}</ul>
      <div class="ch-actions">
        ${marker.to ? `<button type="button" class="btn" data-a="unlink">Unlink</button>` : ""}
        <button type="button" class="btn" data-a="remove" title="Turn the marker back into plain text">Remove marker</button>
        <button type="button" class="btn" data-a="close">Close</button>
      </div>`;
    this.card.append(pop);
    const r = anchor.getBoundingClientRect(), c = this.card.getBoundingClientRect();
    pop.style.top = `${r.bottom - c.top + 6}px`;
    pop.style.left = `${Math.max(0, Math.min(r.left - c.left - 20, c.width - 340))}px`;
    this.chooserEl = pop;
    const setMarker = change => {
      const { text, spans } = this.read(el);
      const at = el.markers[k];
      const index = spans.findIndex(s => s.kind === "note_marker" && s.marker === at.marker && (s.to ?? null) === (at.to ?? null) &&
        (s.id ?? null) === (at.id ?? null));
      if (index < 0) return;
      const result = change(text, spans, index);
      this.fill(el, result);
      this.app.change(ops.setLine(this.app.book, this.address, i, result.text, result.spans), { what: "Changed a note marker" });
      this.closeChooser();
    };
    pop.addEventListener("mouseover", event => {
      const n = event.target.closest("[data-n]")?.dataset.n;
      if (n != null) { const c = list[n]; this.app.scan.hint(c.region.id, c.index); }
    });
    pop.addEventListener("mouseleave", () => this.app.scan.hint(null));
    pop.addEventListener("click", event => {
      const n = event.target.closest("[data-n]")?.dataset.n;
      const a = event.target.closest("[data-a]")?.dataset.a;
      if (n != null) setMarker((text, spans, index) => ({ text, spans: spans.with(index, { ...spans[index], to: list[n].address }) }));
      else if (a === "unlink") setMarker((text, spans, index) => { const { to, ...rest } = spans[index]; return { text, spans: spans.with(index, rest) }; });
      else if (a === "remove") setMarker((text, spans, index) => {
        const chars = inline.cp(text), at = spans[index].start, sign = inline.cp(spans[index].marker);
        const others = spans.filter((_, j) => j !== index);
        const after = [...chars.slice(0, at), ...sign, ...chars.slice(at)];
        return { text: after.join(""), spans: inline.shiftSpans(others, chars, after) };
      });
      else if (a === "close") this.closeChooser();
    });
    pop.querySelector("button")?.focus();
  }

  closeChooser() {
    this.chooserEl?.remove();
    this.chooserEl = null;
    this.app.scan.hint(null);
  }

  status(text) {
    const el = this.card?.querySelector(".fx-status");
    if (el) el.textContent = text ?? "";
  }

  keydown(event) {
    const el = event.target.closest?.(".fx-text");
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (this.chooserEl) this.closeChooser(); else this.stop();
      return;
    }
    if (!el || this.composing || event.isComposing) return;
    const i = this.lines.indexOf(el);
    const mod = isMac ? event.metaKey : event.ctrlKey;
    if (mod && !event.altKey && KEYS[event.key.toLowerCase()]) {
      event.preventDefault();
      this.format(KEYS[event.key.toLowerCase()]);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      this.focusLine(i + 1, 0);
    } else if (event.key === "ArrowDown" && !event.shiftKey && atEdge(el, "bottom")) {
      if (this.focusLine(i + 1, 0)) event.preventDefault();
    } else if (event.key === "ArrowUp" && !event.shiftKey && atEdge(el, "top")) {
      if (this.focusLine(i - 1, Infinity)) event.preventDefault();
    }
  }

  focusLine(i, at) {
    const el = this.lines[i];
    if (!el) return false;
    el.focus();
    caretTo(el, at);
    return true;
  }
}

// ---------------------------------------------------------------- caret and selection in code points

function textNodes(root) {
  const out = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: n => n.nodeType === Node.ELEMENT_NODE ? (n.classList.contains("mk-ed") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP) : NodeFilter.FILTER_ACCEPT,
  });
  while (walker.nextNode()) out.push(walker.currentNode);
  return out;
}

function offsetIn(root, node, offset) {
  const range = document.createRange();
  range.setStart(root, 0);
  range.setEnd(node, offset);
  const frag = range.cloneContents();
  frag.querySelectorAll?.(".mk-ed").forEach(e => e.remove());
  return inline.cpLength(frag.textContent);
}

function pointAt(root, cp) {
  const nodes = textNodes(root);
  for (const node of nodes) {
    const chars = inline.cp(node.data);
    if (cp <= chars.length) return [node, chars.slice(0, cp).join("").length];
    cp -= chars.length;
  }
  const last = nodes.at(-1);
  return last ? [last, last.data.length] : [root, root.childNodes.length];
}

function caretTo(el, cp) {
  const [node, offset] = pointAt(el, cp);
  const sel = getSelection(), range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
}

function selectIn(el, a, b) {
  const [n0, o0] = pointAt(el, a), [n1, o1] = pointAt(el, b);
  const sel = getSelection(), range = document.createRange();
  range.setStart(n0, o0);
  range.setEnd(n1, o1);
  sel.removeAllRanges();
  sel.addRange(range);
}

// Whether the caret is on the first (top) or last (bottom) visual line of `el`.
function atEdge(el, side) {
  const sel = getSelection();
  if (!sel.rangeCount || !el.textContent) return true;
  const range = sel.getRangeAt(0).cloneRange();
  range.collapse(side === "top");
  let rect = range.getClientRects()[0];
  if (!rect) return true;
  const box = el.getBoundingClientRect(), lh = parseFloat(getComputedStyle(el).lineHeight) || 24;
  return side === "top" ? rect.top - box.top < lh * 0.8 : box.bottom - rect.bottom < lh * 0.8;
}
