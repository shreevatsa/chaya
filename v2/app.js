// Chaya v2 prototype: read a book, with the scan of whatever you are reading always beside it.
//
// Read is the home screen. The scan pane follows the passage under the pointer, or the one at the reading line as you
// scroll, and marks its box on the page. Clicking a box on the scan takes the text there. For now this reads the
// books v1 stores in this browser (same storage) and reuses v1's book model and reader.

import { h, cropInto } from "../v1/js/render.js?v=20261128-note-lines";
import * as B from "../v1/js/book.js?v=20261128-note-lines";
import { pageCaption } from "../v1/js/bookchecks.js?v=20261128-note-lines";
import { browserBooks, openBook, importBook, downloadInput, removeBook } from "../v1/js/store.js?v=20261128-note-lines";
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
      h("div", { class: "v2-scan-bar" }, this.caption, this.kind, h("span", { class: "v2-grow" }), this.zoomButton,
        button("×", () => app.classList.remove("scan-open"), { class: "v2-scan-close", "aria-label": "Hide scan" })),
      this.status, this.scanView);
    const header = h("header", { class: "v2-head" },
      h("a", { href: "./", class: "v2-home", "aria-label": "Library", onclick: event => {
        event.preventDefault(); history.pushState({}, "", "./"); this.library();
      } }, "⌂"),
      button("Contents", () => this.text.querySelector(".bv-open")?.click()),
      h("strong", { class: "v2-title" }, this.book.title),
      h("span", { class: "v2-grow" }),
      h("span", { class: "meta v2-hint" }, "J / K: next / previous passage · Z: zoom"),
      button("Scan", () => app.classList.toggle("scan-open"), { class: "v2-scan-toggle" }),
      h("a", { href: `../v1/?local=${encodeURIComponent(session.id)}`, class: "v2-edit" }, "Edit in v1"));
    app.replaceChildren(header, h("div", { class: "v2-body" }, this.text, this.scan));

    const view = B.assemble(this.book);
    const printed = !!view.sheet;
    const root = h("div", { class: "bookview" });
    root.innerHTML = `${bookToc(view)}<article class="reader plain${printed ? " printed" : ""}">${bookHtml(view, { plain: true, printed })}</article>`;
    if (printed) root.querySelector("article").style.cssText = baseCss(view.sheet);
    this.text.append(root);
    wireBookView(root, this.text, { signal });
    this.figures(root, signal);

    // The scan follows the pointer over a passage, and the reading line while scrolling.
    root.addEventListener("mouseover", event => {
      const el = event.target.closest("[data-ref]");
      if (el && !el.classList.contains("r-fig")) this.select(el.dataset.ref, "hover");
    }, { signal });
    root.addEventListener("click", event => {
      if (event.target.closest("a, button")) return;
      const el = event.target.closest("[data-ref]");
      if (!el) return;
      this.select(el.dataset.ref, "click");
      if (matchMedia("(max-width: 820px)").matches) app.classList.add("scan-open");
    }, { signal });
    let pending = false;
    this.text.addEventListener("scroll", () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; if (!signal.aborted) this.follow(); });
    }, { passive: true, signal });
    this.svg.addEventListener("click", event => {
      const ref = event.target.closest("[data-ref]")?.dataset.ref;
      if (ref) this.jumpTo(ref);
    }, { signal });
    new ResizeObserver(() => { if (this.shown) this.placeBox(false); }).observe(this.scanView);

    const start = at && root.querySelector(`[data-ref="${CSS.escape(at)}"]`);
    if (start) { start.scrollIntoView({ block: "center" }); this.select(at, "jump"); }
    else this.follow();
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
    if (how === "hover") this.hovering = Date.now();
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
    this.hovering = Date.now() + 600;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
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
    if (!this.session || event.metaKey || event.ctrlKey || event.altKey || event.target.closest?.("input, textarea, [contenteditable]")) return;
    if (event.key === "j") this.step(1);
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
