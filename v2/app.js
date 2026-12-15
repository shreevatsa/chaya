// Chaya v2 prototype: read a book, with the scan of whatever you are reading always beside it.
//
// Read is the home screen. The scan pane follows the passage under the pointer, or the one at the reading line as you
// scroll, and marks its box on the page. Clicking a box on the scan takes the text there. For now this reads the
// books v1 stores in this browser (same storage) and reuses v1's book model and reader.

import { h, cropInto } from "../v1/js/render.js?v=20261128-note-lines";
import * as B from "../v1/js/book.js?v=20261128-note-lines";
import { pageCaption } from "../v1/js/bookchecks.js?v=20261128-note-lines";
import { browserBooks, openBook, importBook, downloadInput, removeBook, fileStem } from "../v1/js/store.js?v=20261128-note-lines";
import { lineHtml } from "../v1/js/render.js?v=20261128-note-lines";
import { cpLength, normalizeSpans } from "../v1/js/inline.js?v=20261128-note-lines";
import { normal, NOTE_NUMBER } from "../v1/js/note-links.js?v=20261128-note-lines";
import { bookHtml, bookToc, BOOK_CSS, wireBookView } from "../v1/js/reader.js?v=20261128-note-lines";
import { baseCss } from "../v1/js/style.js?v=20261128-note-lines";

const app = document.querySelector("#app");
const button = (text, click, attrs) => h("button", { type: "button", onclick: click, ...attrs }, text);
document.head.append(h("style", {}, BOOK_CSS));

// Opening an example link again reuses the copy already in this browser instead of downloading another.
const OPENED = "chaya-v2-opened";
const openedMap = () => { try { return JSON.parse(localStorage.getItem(OPENED)) || {}; } catch { return {}; } };
const remember = (url, id) => localStorage.setItem(OPENED, JSON.stringify({ ...openedMap(), [url]: id }));

const TEXT_REFS = ".reader [data-ref]:not(.r-fig)";

// A note marker inside an editable line: kept as an atom, so editing the text around it keeps it.
function markerNode(marker) {
  return h("span", { class: "v2-marker" + (marker.to ? "" : " unlinked"), contenteditable: "false",
    dataset: { sign: marker.marker, to: marker.to ?? "", id: marker.id ?? "" },
    title: marker.to ? "Note marker: click to change its note" : "Note marker with no note: click to link it" });
}

// An edited line's text and formatting (as v1's editor reads it).
function readEditable(host) {
  let text = "";
  const spans = [];
  const kinds = { B: "bold", STRONG: "bold", I: "italic", EM: "italic", U: "underline", SUP: "superscript", SUB: "subscript" };
  function walk(node) {
    if (node.nodeType === Node.TEXT_NODE) { text += node.data.replaceAll("\u00a0", " "); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const start = cpLength(text);
    if (node.classList.contains("v2-marker")) {
      spans.push({ kind: "note_marker", start, end: start, ...(node.dataset.id ? { id: node.dataset.id } : {}), marker: node.dataset.sign,
        ...(node.dataset.to ? { to: node.dataset.to } : {}) });
      return;
    }
    if (node.tagName === "BR") return;
    for (const child of node.childNodes) walk(child);
    const end = cpLength(text);
    const kind = kinds[node.tagName] ?? node.dataset.kind ?? (node.classList.contains("sc") ? "small_caps" :
      node.classList.contains("spc") ? "spaced" : undefined);
    if (kind && end > start) spans.push({ kind, start, end });
  }
  for (const child of host.childNodes) walk(child);
  return { text, spans: normalizeSpans(spans) };
}

// Whether the caret is on the first (or last) line of an editable box, so ↑ (or ↓) should leave it.
function atEdge(host, top) {
  const selection = getSelection();
  if (!selection.rangeCount) return true;
  const caret = selection.getRangeAt(0).getBoundingClientRect(), box = host.getBoundingClientRect();
  if (!caret.height) return true;
  return top ? caret.top - box.top < caret.height * 0.9 : box.bottom - caret.bottom < caret.height * 0.9;
}

class Reader {
  constructor() {
    window.addEventListener("popstate", () => this.route());
    window.addEventListener("keydown", event => this.key(event));
  }

  async route() {
    const params = new URLSearchParams(location.search);
    if (params.has("book")) {
      const url = params.get("book"), known = openedMap()[url];
      if (known) {
        try { return await this.show(await openBook(known), params.get("at")); } catch { /* removed since: download it again */ }
      }
      return this.load(progress => downloadInput(url, progress), url);
    }
    if (params.has("local")) {
      try { return await this.show(await openBook(params.get("local")), params.get("at")); }
      catch (error) { return this.library(error); }
    }
    return this.library();
  }

  // ---- Library -------------------------------------------------------------------------------------------------------

  async library(error) {
    this.leave();
    app.className = "v2-library";
    const file = h("input", { type: "file", accept: ".pdf,application/pdf", hidden: true,
      onchange: () => { if (file.files[0]) this.load(async () => file.files[0]); } });
    const list = h("div", { class: "v2-books" }, h("p", { class: "meta" }, "Looking in this browser…"));
    const examples = h("div", { class: "v2-books" });
    app.replaceChildren(h("div", { class: "v2-library-inner" },
      h("h1", {}, "Chaya ", h("small", {}, "v2 prototype")),
      h("p", { class: "v2-lede" }, "Read a digitized book with its scan always beside the text. ",
        "This prototype only reads; to fix text, use the ", h("a", { href: "../v1/" }, "v1 editor"),
        ", which keeps its books in the same place, so they show up here too."),
      error ? h("p", { class: "bad" }, error.message) : "",
      h("div", { class: "v2-open" }, button("Open a .chaya.pdf…", () => file.click(), { class: "primary" }), file),
      h("h2", {}, "In this browser"), list, h("h2", {}, "Examples"), examples));
    try {
      const books = await browserBooks();
      list.replaceChildren(...books.filter(book => !book.error).map(book => h("div", { class: "v2-book" },
        h("a", { href: `?local=${encodeURIComponent(book.id)}` }, book.title),
        h("span", { class: "meta" }, `${book.pages} pages`),
        button("Remove", async () => {
          if (!confirm(`Remove “${book.title}” from this browser?`)) return;
          await removeBook(book.id);
          this.library();
        }, { class: "v2-quiet" }))));
      if (!list.children.length) list.replaceChildren(h("p", { class: "meta" }, "Nothing yet. Open one of the examples."));
    } catch (err) { list.replaceChildren(h("p", { class: "bad" }, err.message)); }
    try {
      const books = await (await fetch("../v1/examples.json?v=20261128-note-lines")).json();
      examples.replaceChildren(...books.map(book => h("div", { class: "v2-book" },
        h("a", { href: `?book=${encodeURIComponent(book.url)}` }, book.title), h("span", { class: "meta" }, book.blurb))));
    } catch { examples.replaceChildren(h("p", { class: "meta" }, "Examples are unavailable.")); }
  }

  async load(input, url) {
    if (this.loading) return;
    this.loading = true;
    this.leave();
    const message = h("p", {}, "Opening…"), gauge = h("progress");
    app.className = "v2-library";
    app.replaceChildren(h("div", { class: "v2-library-inner" }, h("h1", {}, "Opening book"), message, gauge));
    const progress = (text, value, total) => {
      message.textContent = text;
      if (total) { gauge.max = total; gauge.value = value; } else gauge.removeAttribute("value");
    };
    try {
      const session = await importBook(await input(progress), progress);
      if (url) remember(url, session.id);
      await this.show(session);
    } catch (error) { this.library(error); }
    finally { this.loading = false; }
  }

  leave() {
    this.job?.abort();
    this.job = null;
    for (const entry of this.pageCache?.values() ?? []) URL.revokeObjectURL(entry.url);
    this.pageCache = null;
    this.session?.close().catch(() => {});
    this.session = null;
  }

  // ---- The book ------------------------------------------------------------------------------------------------------

  async show(session, at) {
    this.leave();
    this.session = session;
    this.book = session.book;
    this.job = new AbortController();
    this.pageCache = new Map();
    this.current = null;
    const { signal } = this.job;
    const params = new URLSearchParams(location.search);
    if (!params.has("book")) history.replaceState({}, "", `?local=${encodeURIComponent(session.id)}${at ? `&at=${encodeURIComponent(at)}` : ""}`);

    app.className = "v2-app";
    this.text = h("main", { class: "v2-text", "aria-label": "Text" });
    this.caption = h("span", { class: "v2-caption" });
    this.kind = h("span", { class: "v2-kind" });
    this.zoomButton = button("Zoom", () => this.toggleZoom(), { "aria-pressed": "false", title: "Zoom to the passage (Z)" });
    this.img = h("img", { alt: "" });
    this.svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    this.svg.setAttribute("viewBox", "0 0 1000 1000");
    this.svg.setAttribute("preserveAspectRatio", "none");
    this.pageBox = h("div", { class: "v2-page" }, this.img, this.svg);
    this.scanView = h("div", { class: "v2-scan-view" }, this.pageBox);
    this.status = h("p", { class: "v2-scan-status meta" }, "Point at a passage to see its scan.");
    this.scan = h("aside", { class: "v2-scan", "aria-label": "Scan" },
      h("div", { class: "v2-scan-bar" }, this.caption, this.kind, h("span", { class: "v2-grow" }),
        this.fixButton = button("Fix", () => this.editing ? this.closeEditor() : this.openEditor(this.current), { title: "Fix this passage (E, or double-click it)" }),
        this.zoomButton,
        button("×", () => app.classList.remove("scan-open"), { class: "v2-scan-close", "aria-label": "Hide scan" })),
      this.status, this.editorBox = h("div", { class: "v2-editor", hidden: true }), this.scanView);
    const header = h("header", { class: "v2-head" },
      h("a", { href: "./", class: "v2-home", "aria-label": "Library", onclick: event => {
        event.preventDefault(); history.pushState({}, "", "./"); this.library();
      } }, "⌂"),
      button("Contents", () => this.text.querySelector(".bv-open")?.click()),
      h("strong", { class: "v2-title" }, this.book.title),
      h("span", { class: "v2-grow" }),
      h("span", { class: "meta v2-hint" }, "J / K: next / previous · N: next problem · E: fix · Z: zoom"),
      this.saved = h("span", { class: "meta v2-saved" }, ""),
      button("Save .chaya.pdf", () => this.download(), { title: "Download the book with your fixes" }),
      button("Scan", () => app.classList.toggle("scan-open"), { class: "v2-scan-toggle" }),
      h("a", { href: `../v1/?local=${encodeURIComponent(session.id)}`, class: "v2-edit", title: "Structure, processing and settings are still in v1" }, "Open in v1"));
    this.undo = [];
    app.replaceChildren(header, h("div", { class: "v2-body" }, this.text, this.scan));

    this.renderReader();

    // The scan follows the pointer over a passage, and the reading line while scrolling.
    this.text.addEventListener("mouseover", event => {
      const el = event.target.closest?.(".reader [data-ref], .sidenote [data-ref]");
      if (el && !el.classList.contains("r-fig")) this.select(el.dataset.ref, "hover");
    }, { signal });
    this.text.addEventListener("click", event => {
      // A link within the book (a verse's translation, a note, a contents entry): the scan follows to where it goes.
      const link = event.target.closest('a[href^="#"]');
      if (link) {
        const target = this.text.querySelector(`[id="${CSS.escape(link.getAttribute("href").slice(1))}"]`);
        const ref = target && this.refAt(target);
        if (ref) setTimeout(() => { this.lockUntil = Date.now() + 1000; this.select(ref, "jump"); }, 0);
        return;
      }
      if (event.target.closest("a, button")) return;
      const el = event.target.closest("[data-ref]");
      if (!el) return;
      this.select(el.dataset.ref, "click");
      if (matchMedia("(max-width: 820px)").matches) app.classList.add("scan-open");
    }, { signal });
    this.text.addEventListener("dblclick", event => {
      const el = event.target.closest("[data-ref]");
      if (!el || el.classList.contains("r-fig")) return;
      getSelection()?.removeAllRanges();
      this.openEditor(el.dataset.ref);
    }, { signal });
    let pending = false;
    this.text.addEventListener("scroll", () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; if (!signal.aborted) this.follow(); });
    }, { passive: true, signal });
    this.svg.addEventListener("click", event => {
      const ref = event.target.closest("[data-ref]")?.dataset.ref;
      if (ref && !this.editing) this.jumpTo(ref);
    }, { signal });
    new ResizeObserver(() => { if (this.shown) this.placeBox(false); }).observe(this.scanView);

    const start = at && this.text.querySelector(`[data-ref="${CSS.escape(at)}"]`);
    if (start) { start.scrollIntoView({ block: "center" }); this.select(at, "jump"); }
    else this.follow();
  }

  // (Re)build the reading from the book, keeping `anchor` (a reference) where it was on screen.
  renderReader(anchor) {
    const before = anchor && this.text.querySelector(`[data-ref="${CSS.escape(anchor)}"]`)?.getBoundingClientRect().top;
    this.readerJob?.abort();
    const job = this.readerJob = new AbortController();
    this.job.signal.addEventListener("abort", () => job.abort());
    const view = B.assemble(this.book);
    const printed = !!view.sheet;
    const root = h("div", { class: "bookview" });
    root.innerHTML = `${bookToc(view)}<article class="reader plain${printed ? " printed" : ""}">${bookHtml(view, { plain: true, printed })}</article>`;
    if (printed) root.querySelector("article").style.cssText = baseCss(view.sheet);
    // A verse's key and its links (translation, notes) stand at the start of the verse, with its lead-in, not after
    // its commentary, where they read as belonging to what follows.
    for (const links of root.querySelectorAll(".r-vlinks:has(.r-vkey)")) {
      const start = root.querySelector(`[id="v-${CSS.escape(links.querySelector(".r-vkey").textContent)}"]`);
      if (start) { start.after(links); links.classList.add("v2-vhead"); }
    }
    this.markProblems(root);
    this.text.replaceChildren(root);
    wireBookView(root, this.text, { signal: job.signal });
    this.figures(root, job.signal);
    if (anchor) {
      const el = this.text.querySelector(`[data-ref="${CSS.escape(anchor)}"]`);
      if (el && before != null) this.text.scrollTop += el.getBoundingClientRect().top - before;
      for (const item of this.text.querySelectorAll(`[data-ref="${CSS.escape(anchor)}"]`)) item.classList.add("v2-cur");
    }
  }

  figures(root, signal) {
    const seen = new IntersectionObserver(entries => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        seen.unobserve(target);
        const where = this.place(target.dataset.ref);
        if (!where) continue;
        this.pageImage(where.index, signal).then(image => {
          if (signal.aborted) return;
          const { width: w, height: hgt } = image;
          cropInto(target, image.url, { width: w, height: hgt }, where.region.box.map((n, i) => n * (i % 2 ? hgt : w)), 560, 460);
        }).catch(() => {});
      }
    }, { root: this.text });
    root.querySelectorAll(".r-fig[data-ref]").forEach(el => seen.observe(el));
    signal.addEventListener("abort", () => seen.disconnect());
  }

  // The page index and region of a reader reference ("pageId#regionId").
  place(ref) {
    if (!ref) return null;
    const [pageId, id] = ref.split("#");
    const index = this.book.pages.findIndex((page, i) => (page.id ?? String(i + 1)) === pageId);
    const region = index >= 0 ? this.book.pages[index].regions?.find(item => item.id === id) : null;
    return region ? { index, page: this.book.pages[index], region, pageId } : null;
  }

  // Passages with unread lines or marked uncertain, so they can be seen (and fixed) while reading. N goes to the next.
  markProblems(root) {
    const flags = new Map();
    this.book.pages.forEach((page, i) => {
      for (const region of page.regions ?? []) {
        const unread = (region.lines ?? []).filter(line => line.text == null).length;
        if (unread || region.uncertain) flags.set(`${page.id ?? String(i + 1)}#${region.id}`, { unread, uncertain: region.uncertain, note: region.note });
      }
    });
    for (const el of root.querySelectorAll(".reader [data-ref], .sidenote [data-ref]")) {
      const flag = flags.get(el.dataset.ref);
      if (!flag) continue;
      if (flag.unread) el.classList.add("v2-unread");
      if (flag.uncertain) el.classList.add("v2-doubt");
      el.title = [flag.unread ? `${flag.unread} line${flag.unread === 1 ? "" : "s"} not read yet` : "",
        flag.uncertain ? `uncertain${flag.note ? `: ${flag.note}` : ""}` : "", "double-click to fix"].filter(Boolean).join(" · ");
    }
  }

  nextProblem() {
    const all = [...this.text.querySelectorAll(".reader .v2-unread, .reader .v2-doubt, .reader .r-mk.none, .sidenote .v2-unread")]
      .filter(el => el.getClientRects().length);
    const here = this.text.querySelector(`[data-ref="${CSS.escape(this.current ?? "")}"]`);
    const next = all.find(el => !here || (here.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) && !here.contains(el)) ?? all[0];
    if (!next) { this.saved.textContent = "Nothing flagged in this book."; return; }
    const ref = next.dataset.ref ?? next.closest("[data-ref]")?.dataset.ref;
    if (ref) this.jumpTo(ref);
  }

  // The first passage at or after an element (an anchor before a verse, a unit, a note).
  refAt(el) {
    if (el.matches("[data-ref]")) return el.dataset.ref;
    const inside = el.querySelector("[data-ref]:not(.r-fig)");
    if (inside) return inside.dataset.ref;
    const all = [...this.text.querySelectorAll(TEXT_REFS)];
    return all.find(item => el.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING)?.dataset.ref;
  }

  // The passage at the reading line, a third of the way down the text.
  follow() {
    if (this.hovering && Date.now() - this.hovering < 400) return;
    const bounds = this.text.getBoundingClientRect(), article = this.text.querySelector(".reader");
    if (!article) return;
    const a = article.getBoundingClientRect(), x = a.left + Math.min(a.width / 2, 200);
    for (const dy of [0, 20, -20, 45, -45, 80, 120]) {
      const el = document.elementFromPoint(x, bounds.top + bounds.height / 3 + dy)?.closest("[data-ref]");
      if (el && !el.classList.contains("r-fig")) { this.select(el.dataset.ref, "scroll"); return; }
    }
  }

  select(ref, how) {
    if ((how === "hover" || how === "scroll") && Date.now() < (this.lockUntil ?? 0)) return;
    if (how === "hover") this.hovering = Date.now();
    if (this.editing) {
      if ((how === "click" || how === "jump") && ref !== this.editing) this.openEditor(ref);
      return;
    }
    if (ref === this.current) return;
    const where = this.place(ref);
    if (!where) return;
    this.current = ref;
    for (const el of this.text.querySelectorAll(".v2-cur")) el.classList.remove("v2-cur");
    for (const el of this.text.querySelectorAll(`[data-ref="${CSS.escape(ref)}"]`)) el.classList.add("v2-cur");
    this.showScan(where);
  }

  jumpTo(ref) {
    const el = [...this.text.querySelectorAll(`[data-ref="${CSS.escape(ref)}"]`)].find(item => item.getClientRects().length);
    if (!el) { this.status.textContent = "That box has no text in the reading (it may be left out)."; this.status.hidden = false; return; }
    this.lockUntil = Date.now() + 1000;
    const far = Math.abs(el.getBoundingClientRect().top - this.text.getBoundingClientRect().top) > this.text.clientHeight * 1.5;
    el.scrollIntoView({ block: "center", behavior: far ? "instant" : "smooth" });
    this.select(ref, "jump");
    el.classList.add("v2-flash");
    setTimeout(() => el.classList.remove("v2-flash"), 900);
  }

  step(delta) {
    const els = [...this.text.querySelectorAll(TEXT_REFS)].filter(el => el.getClientRects().length);
    const refs = [...new Set(els.map(el => el.dataset.ref))];
    const next = refs[Math.max(0, Math.min(refs.length - 1, refs.indexOf(this.current) + delta))];
    if (next) this.jumpTo(next);
  }

  key(event) {
    if (!this.session) return;
    if ((event.key === "z" || event.key === "Z") && (event.metaKey || event.ctrlKey) && !event.shiftKey) {
      if (event.target.closest?.("[contenteditable]")) return;
      event.preventDefault();
      this.undoLast();
      return;
    }
    if (event.key === "Escape" && this.editing) { event.preventDefault(); this.closeEditor(); return; }
    if (!this.session || event.metaKey || event.ctrlKey || event.altKey || event.target.closest?.("input, textarea, select, [contenteditable]")) return;
    if (event.key === "e") this.openEditor(this.current);
    else if (event.key === "n") this.nextProblem();
    else if (event.key === "j") this.step(1);
    else if (event.key === "k") this.step(-1);
    else if (event.key === "z") this.toggleZoom();
    else return;
    event.preventDefault();
  }

  toggleZoom() {
    this.zoom = !this.zoom;
    this.zoomButton.setAttribute("aria-pressed", String(this.zoom));
    if (this.shown) this.placeBox(true);
  }

  // ---- Fixing a passage in place ------------------------------------------------------------------------------------
  // The scan pane shows the passage's lines, each under its own image from the scan. Edits save as you type; the
  // reading is rebuilt when you close the editor (Done, Escape, or by fixing another passage).

  addressOf(where) { return `${where.index + 1}/${where.region.id}`; }

  async openEditor(ref) {
    const where = this.place(ref);
    if (!where) return;
    if (this.editing && this.editing !== ref) this.finishEditing();
    this.select(ref, "edit-open");
    this.editing = ref;
    this.current = ref;
    this.showScan(where);
    for (const el of this.text.querySelectorAll(".v2-cur")) el.classList.remove("v2-cur");
    for (const el of this.text.querySelectorAll(`[data-ref="${CSS.escape(ref)}"]`)) el.classList.add("v2-cur");
    app.classList.add("editing", "scan-open");
    this.fixButton.textContent = "Done";
    this.buildEditor(where);
  }

  buildEditor(where) {
    const { region } = where, address = this.addressOf(where);
    const types = Object.keys(this.book.types ?? {});
    const select = h("select", { "aria-label": "Type", onchange: () => this.change(book => B.retypeRegion(book, address, select.value)) },
      ...[...types, ...(types.includes(region.type) ? [] : [region.type])].map(type => h("option", { value: type }, type.replaceAll("_", " "))));
    select.value = region.type;
    const rows = (region.lines ?? []).map((line, index) => {
      const crop = h("div", { class: "v2-line-crop" });
      const text = h("div", { class: "v2-line-text", contenteditable: "true",
        spellcheck: "false", lang: this.book.types?.[region.type]?.lang ?? "", dataset: { line: index },
        "data-placeholder": "not read yet",
        onfocus: () => this.markLine(where, index),
        oninput: event => { if (!event.isComposing) this.commitLine(text, address, index); },
        oncompositionend: () => this.commitLine(text, address, index),
        onpaste: event => {
          event.preventDefault();
          document.execCommand("insertText", false, event.clipboardData.getData("text/plain").replace(/[\r\n]+/g, " "));
        },
        onkeydown: event => {
          if (event.isComposing) return;
          if ((event.metaKey || event.ctrlKey) && !event.altKey) {
            const command = { b: "bold", i: "italic", u: "underline", ".": "superscript", ",": "subscript" }[event.key.toLowerCase()];
            if (command) { event.preventDefault(); this.format(command); return; }
          }
          const go = delta => { event.preventDefault(); this.editorBox.querySelector(`[data-line="${index + delta}"]`)?.focus(); };
          if (event.key === "Enter" || (event.key === "ArrowDown" && atEdge(text, false))) go(1);
          else if (event.key === "ArrowUp" && atEdge(text, true)) go(-1);
        } });
      text.innerHTML = line.text == null ? "" : lineHtml(line.text, line.spans ?? [], marker => markerNode(marker).outerHTML);
      if (line.box) this.pageImage(where.index, this.job.signal).then(image => {
        const box = line.box.map((n, i) => n * (i % 2 ? image.height : image.width));
        const pad = image.height * 0.004;
        cropInto(crop, image.url, image, [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad], this.editorBox.clientWidth - 24, 90);
      }).catch(() => {});
      text.addEventListener("click", event => {
        const mark = event.target.closest(".v2-marker");
        if (mark) this.openLinker(mark, where, index);
      });
      return h("div", { class: "v2-line" + (line.text == null ? " unread" : "") }, crop, text);
    });
    const uncertain = region.uncertain ? h("div", { class: "v2-uncertain" },
      h("span", {}, "Marked uncertain", region.note ? `: ${region.note}` : "", "."),
      button("It's right now", () => { this.change(book => B.clearUncertainty(book, address)); uncertain.remove(); })) : "";
    this.editorBox.replaceChildren(
      h("div", { class: "v2-editor-head" }, h("label", {}, "Type ", select), h("span", { class: "v2-grow" }),
        h("span", { class: "meta" }, "Select text to format it · click a marker to link it · Esc: done")),
      uncertain,
      rows.length ? h("div", { class: "v2-lines" }, ...rows) : h("p", { class: "meta" }, "This passage has no lines."));
    this.editorBox.append(this.toolbar());
    this.editorBox.hidden = false;
    this.editorBox.querySelector(".v2-line.unread .v2-line-text, .v2-line-text")?.focus({ preventScroll: true });
  }

  // A small toolbar over selected text in a line: formatting, and turning the selection into a note marker.
  toolbar() {
    const bar = h("div", { class: "v2-toolbar", hidden: true, role: "toolbar", "aria-label": "Format" });
    const tool = (label, title, command, cls = "") => h("button", { type: "button", title, class: cls,
      onmousedown: event => { event.preventDefault(); this.format(command); } }, label);
    bar.append(tool("B", "Bold (⌘B)", "bold", "b"), tool("I", "Italic (⌘I)", "italic", "i"),
      tool("x²", "Superscript (⌘.)", "superscript"), tool("x₂", "Subscript (⌘,)", "subscript"),
      tool("Sᴄ", "Small capitals", "small_caps"), tool("Marker", "Make the selected number a note marker", "marker"),
      tool("Plain", "Remove formatting", "removeFormat"));
    const place = () => {
      const selection = getSelection();
      const host = selection.rangeCount && selection.anchorNode?.parentElement?.closest?.(".v2-line-text");
      if (!host || selection.isCollapsed || !this.editorBox.contains(host)) { bar.hidden = true; return; }
      const rect = selection.getRangeAt(0).getBoundingClientRect(), box = this.editorBox.getBoundingClientRect();
      bar.hidden = false;
      bar.style.left = `${Math.max(4, Math.min(box.width - bar.offsetWidth - 4, rect.left - box.left + rect.width / 2 - bar.offsetWidth / 2))}px`;
      bar.style.top = `${rect.top - box.top + this.editorBox.scrollTop - bar.offsetHeight - 6}px`;
    };
    this.editorJob?.abort();
    this.editorJob = new AbortController();
    document.addEventListener("selectionchange", place, { signal: this.editorJob.signal });
    return bar;
  }

  format(command) {
    const selection = getSelection();
    const host = selection.rangeCount && selection.anchorNode?.parentElement?.closest?.(".v2-line-text");
    if (!host) return;
    if (["bold", "italic", "underline", "superscript", "subscript", "removeFormat"].includes(command)) {
      document.execCommand("styleWithCSS", false, false);
      document.execCommand(command);
      return;   // execCommand fires the line's input event, which saves it
    }
    if (selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (command === "small_caps") {
      const wrap = h("span", { class: "sc" });
      wrap.append(range.extractContents());
      range.insertNode(wrap);
    } else if (command === "marker") {
      const sign = range.toString().trim();
      if (!sign || [...sign].length > 4) { this.saved.textContent = "Select just the marker's number or sign."; return; }
      range.deleteContents();
      range.insertNode(markerNode({ marker: sign }));
    }
    selection.removeAllRanges();
    host.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // Link a note marker to its note: the notes on this page and the next, the one with the marker's number first.
  openLinker(mark, where, index) {
    this.editorBox.querySelector(".v2-linker")?.remove();
    const sign = mark.dataset.sign, address = this.addressOf(where);
    const notes = [];
    for (const pageIndex of [where.index, where.index + 1]) {
      const page = this.book.pages[pageIndex];
      for (const region of page?.regions ?? []) {
        const flow = this.book.types?.[region.type]?.flow;
        if (!flow || flow === "main" || region === where.region) continue;
        const first = region.lines?.find(line => line.text)?.text ?? "";
        const number = NOTE_NUMBER.exec(first)?.[1];
        notes.push({ to: `${pageIndex + 1}/${region.id}`, region, pageIndex, first,
          match: number != null && normal(number) === normal(sign), here: pageIndex === where.index });
      }
    }
    notes.sort((a, b) => (b.match - a.match) || (b.here - a.here));
    const choose = to => {
      mark.dataset.to = to ?? "";
      mark.classList.toggle("unlinked", !to);
      mark.closest(".v2-line-text").dispatchEvent(new Event("input", { bubbles: true }));
      panel.remove();
      this.svg.querySelectorAll(".cand").forEach(el => el.classList.remove("cand"));
    };
    const panel = h("div", { class: "v2-linker" },
      h("div", { class: "v2-linker-head" }, h("strong", {}, `Marker ${sign}`), h("span", { class: "meta" }, mark.dataset.to ? `linked to ${mark.dataset.to}` : "not linked"),
        h("span", { class: "v2-grow" }),
        mark.dataset.to ? button("Unlink", () => choose(null)) : "",
        button("Remove marker", () => {
          const host = mark.closest(".v2-line-text");
          mark.replaceWith(document.createTextNode(sign));
          host.dispatchEvent(new Event("input", { bubbles: true }));
          panel.remove();
        }),
        button("×", () => panel.remove(), { "aria-label": "Close" })),
      notes.length ? h("div", { class: "v2-linker-list" }, ...notes.map(note => h("button", {
        type: "button", class: "v2-note-choice" + (note.match ? " match" : "") + (note.to === mark.dataset.to ? " current" : ""),
        onclick: () => choose(note.to),
        onmouseenter: () => this.svg.querySelector(`[data-ref$="#${CSS.escape(note.region.id)}"]`)?.classList.add("cand"),
        onmouseleave: () => this.svg.querySelectorAll(".cand").forEach(el => el.classList.remove("cand")),
      }, h("span", { class: "meta" }, note.here ? "this page" : "next page"), " ", note.first.slice(0, 90) || h("em", {}, "(no text)"))))
        : h("p", { class: "meta" }, "No notes on this page or the next. Notes are passages whose type is in a notes flow."));
    mark.closest(".v2-line").after(panel);
    void address;
  }

  markLine(where, index) {
    const box = where.region.lines?.[index]?.box;
    this.svg.querySelector(".line-mark")?.remove();
    if (!box) return;
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    const [x0, y0, x1, y1] = box;
    for (const [k, v] of Object.entries({ x: x0 * 1000, y: y0 * 1000, width: (x1 - x0) * 1000, height: (y1 - y0) * 1000 })) rect.setAttribute(k, v);
    rect.setAttribute("class", "line-mark");
    this.svg.append(rect);
  }

  commitLine(host, address, index) {
    const { text, spans } = readEditable(host);
    const line = B.regionAt(this.book, address)?.lines?.[index];
    if (!line || (line.text === text && JSON.stringify(normalizeSpans(line.spans ?? [])) === JSON.stringify(spans))) return;
    host.closest(".v2-line")?.classList.remove("unread");
    this.change(book => B.setLine(book, address, index, text, spans), `${address}:${index}`);
  }

  // Apply an edit to the book and save it. Typing in one line within a second is one step for Undo.
  change(edit, typing) {
    let next;
    try { next = edit(this.book); } catch (error) { this.saved.textContent = error.message; return; }
    if (next === this.book) return;
    const grouped = typing && this.lastTyping?.key === typing && Date.now() - this.lastTyping.time < 1000;
    if (!grouped) { this.undo.push(this.book); if (this.undo.length > 200) this.undo.shift(); }
    this.lastTyping = typing ? { key: typing, time: Date.now() } : null;
    this.book = next;
    this.changed = true;
    this.persist();
  }

  persist() {
    this.saved.textContent = "Saving…";
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      const book = this.book;
      this.session.save(book).then(() => { if (this.book === book) this.saved.textContent = "Saved in this browser"; },
        error => { this.saved.textContent = `Not saved: ${error.message}`; });
    }, 300);
  }

  undoLast() {
    const previous = this.undo.pop();
    if (!previous) return;
    this.book = previous;
    this.lastTyping = null;
    this.persist();
    if (this.editing) { const where = this.place(this.editing); if (where) { this.shown = where; this.buildEditor(where); } }
    this.renderReader(this.editing ?? this.current);
    this.changed = false;
  }

  finishEditing() {
    if (this.changed) { this.renderReader(this.editing); this.changed = false; }
    this.svg.querySelector(".line-mark")?.remove();
  }

  closeEditor() {
    if (!this.editing) return;
    const ref = this.editing;
    this.finishEditing();
    this.editing = null;
    this.editorJob?.abort();
    this.editorBox.hidden = true;
    this.editorBox.replaceChildren();
    app.classList.remove("editing");
    this.fixButton.textContent = "Fix";
    const where = this.place(ref);
    if (where) this.showScan(where);
  }

  async download() {
    try {
      clearTimeout(this.saveTimer);
      await this.session.save(this.book);
      const blob = await this.session.export(this.book);
      const url = URL.createObjectURL(blob), link = h("a", { href: url, download: fileStem(this.book.title) + ".chaya.pdf" });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (error) { this.saved.textContent = `Could not save the file: ${error.message}`; }
  }

  // ---- The scan pane -------------------------------------------------------------------------------------------------

  async pageImage(index, signal) {
    const cached = this.pageCache.get(index);
    if (cached) return cached;
    const width = Math.min(1800, Math.round(Math.max(700, this.scanView.clientWidth) * Math.min(2, devicePixelRatio || 1) * 1.4));
    const promise = this.session.scan(this.book.pages[index], width, signal).then(async blob => {
      const bitmap = await createImageBitmap(blob);
      const entry = { url: URL.createObjectURL(blob), width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return entry;
    });
    this.pageCache.set(index, promise);
    promise.then(entry => {
      this.pageCache.set(index, entry);
      if (this.pageCache.size > 10) {
        const [oldest, old] = this.pageCache.entries().next().value;
        if (oldest !== index && old.url) { URL.revokeObjectURL(old.url); this.pageCache.delete(oldest); }
      }
    }, () => this.pageCache.delete(index));
    return promise;
  }

  async showScan(where) {
    const { index, page, region, pageId } = where;
    this.caption.textContent = pageCaption(page);
    const type = this.book.types?.[region.type];
    this.kind.textContent = [region.type?.replaceAll("_", " "), region.uncertain ? "uncertain" : ""].filter(Boolean).join(" · ");
    this.kind.className = "v2-kind" + (region.uncertain ? " warn" : "");
    this.kind.title = type?.description ?? "";
    this.shown = where;
    if (this.shownIndex !== index) {
      this.status.textContent = "Loading the scan…";
      this.status.hidden = false;
      this.pageBox.classList.add("loading");
      let image;
      try { image = await this.pageImage(index, this.job.signal); }
      catch (error) { if (this.shown === where) { this.status.textContent = `Could not load the scan. ${error.message}`; } return; }
      if (this.shown !== where) return;
      this.img.src = image.url;
      this.pageBox.style.aspectRatio = `${image.width} / ${image.height}`;
      this.shownIndex = index;
      this.drawBoxes(page, pageId);
      this.pageBox.classList.remove("loading");
      this.status.hidden = true;
      this.placeBox(false);
    } else {
      this.status.hidden = true;
      this.placeBox(true);
    }
    for (const rect of this.svg.querySelectorAll(".cur")) rect.classList.remove("cur");
    this.svg.querySelector(`[data-ref="${CSS.escape(`${pageId}#${region.id}`)}"]`)?.classList.add("cur");
  }

  drawBoxes(page, pageId) {
    const ns = "http://www.w3.org/2000/svg";
    this.svg.replaceChildren(...(page.regions ?? []).filter(region => region.box).map(region => {
      const [x0, y0, x1, y1] = region.box;
      const rect = document.createElementNS(ns, "rect");
      for (const [k, v] of Object.entries({ x: x0 * 1000, y: y0 * 1000, width: (x1 - x0) * 1000, height: (y1 - y0) * 1000 })) rect.setAttribute(k, v);
      rect.dataset.ref = `${pageId}#${region.id}`;
      const type = this.book.types?.[region.type];
      rect.setAttribute("class", ["box", region.ignored || type?.ignored ? "ignored" : "", region.uncertain ? "uncertain" : ""].join(" "));
      const title = document.createElementNS(ns, "title");
      title.textContent = region.type ?? "";
      rect.append(title);
      return rect;
    }));
  }

  // Size the page (fit width, or zoomed to the passage) and scroll the pane to put the box in the middle.
  placeBox(smooth) {
    const { region } = this.shown, view = this.scanView;
    const [x0, y0, x1, y1] = region.box;
    const fit = view.clientWidth - 16;
    const scale = this.zoom ? Math.max(1, Math.min(3, 0.94 / Math.max(0.05, x1 - x0))) : 1;
    this.pageBox.style.width = `${fit * scale}px`;
    const w = fit * scale, hgt = this.pageBox.getBoundingClientRect().height || w * 1.5;
    const top = (y0 + y1) / 2 * hgt - view.clientHeight / 2 + 8, left = (x0 + x1) / 2 * w - view.clientWidth / 2 + 8;
    view.scrollTo({ top: Math.max(0, top), left: Math.max(0, left), behavior: smooth ? "smooth" : "instant" });
  }
}

new Reader().route();
