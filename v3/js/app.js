// Chāyā v3: the library, and a book read beside its scan, fixed where it is read.
import { store, ops, writeBook, style, WRITTEN_BY, PREVIOUS_APP } from "./lib.js";
import { buildReading, pageIds } from "./read.js";
import { PageImages } from "./images.js";
import { ScanView } from "./scan.js";
import { Fixer } from "./fix.js";

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const $ = (sel, root = document) => root.querySelector(sel);
const root = $("#app");
const OPENED = "chaya-v2-opened";   // URL → stored book id, shared with /v2/
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

let session = null;   // the open book

// ---------------------------------------------------------------- addresses

function params() { return new URLSearchParams(location.search); }

function opened() {
  try { return JSON.parse(localStorage.getItem(OPENED) ?? "{}") ?? {}; } catch { return {}; }
}
function remember(url, id) {
  const map = opened();
  map[url] = id;
  localStorage.setItem(OPENED, JSON.stringify(map));
}

async function route() {
  const q = params();
  if (session) { await session.close(); session = null; }
  if (q.get("book")) return openFromUrl(q.get("book"), q.get("at"));
  if (q.get("local")) return openLocal(q.get("local"), q.get("at"));
  return showLibrary();
}

addEventListener("popstate", () => route());

function go(search) {
  history.pushState(null, "", search ? `?${search}` : location.pathname);
  route();
}

// ---------------------------------------------------------------- the library

let libraryError = null;

async function showLibrary(message = libraryError) {
  libraryError = null;
  document.title = "Chāyā";
  document.body.className = "at-library";
  root.innerHTML = `
    <div class="library">
      <header class="lib-head">
        <h1 class="mark">chāyā <span class="mark-dev" lang="sa">छाया</span></h1>
        <p class="lede">Books read beside their scans. Every line of text keeps its place on the page it came from.</p>
      </header>
      <div class="lib-error" role="alert" ${message ? "" : "hidden"}>${message ?? ""}</div>
      <div class="lib-progress" hidden><div class="lib-progress-text"></div><div class="bar"><span></span></div></div>
      <section class="lib-sec shelf-sec">
        <h2>In this browser</h2>
        <ul class="shelf"><li class="quiet">Looking…</li></ul>
      </section>
      <section class="lib-sec">
        <h2>Open a file</h2>
        <label class="drop">
          <input type="file" accept=".pdf,application/pdf" hidden>
          <span class="drop-main">Choose a <b>.chaya.pdf</b></span>
          <span class="drop-sub">or drop one here. It stays in this browser.</span>
        </label>
      </section>
      <section class="lib-sec">
        <h2>Examples</h2>
        <ul class="examples"><li class="quiet">Loading the list…</li></ul>
      </section>
      <footer class="lib-foot">
        This is the new reader (v3). Turning a scanned PDF into a book, and editing its structure, are in
        <a href="../v1/">the v1 editor</a>, which shares these books.
      </footer>
    </div>`;
  const input = $(".drop input");
  input.addEventListener("change", () => input.files[0] && openFile(input.files[0]));
  const drop = $(".drop");
  drop.addEventListener("dragover", e => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", e => { e.preventDefault(); drop.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) openFile(f); });
  listShelf();
  listExamples();
}

async function listShelf() {
  const shelf = $(".shelf");
  let books;
  try { books = await store.browserBooks(); }
  catch (error) { shelf.innerHTML = `<li class="quiet">This browser’s storage could not be read: ${esc(error.message)}</li>`; return; }
  if (!shelf.isConnected) return;
  if (!books.length) { shelf.innerHTML = `<li class="quiet">No books yet. Open an example or a file.</li>`; return; }
  shelf.innerHTML = books.map(b => `
    <li class="book-card${b.error ? " broken" : ""}">
      <a class="book-open" href="?local=${encodeURIComponent(b.id)}">
        <span class="bc-title">${esc(b.title)}</span>
        <span class="bc-meta">${b.error ? `Cannot be read: ${esc(b.error)}` : `${b.pages} pages${b.saved ? ` · saved ${esc(when(b.saved))}` : ""}`}</span>
      </a>
      <button type="button" class="btn quiet-btn remove" data-id="${esc(b.id)}" data-title="${esc(b.title)}">Remove</button>
    </li>`).join("");
  shelf.addEventListener("click", async event => {
    const open = event.target.closest(".book-open");
    if (open) { event.preventDefault(); go(open.getAttribute("href").slice(1)); return; }
    const button = event.target.closest(".remove");
    if (!button) return;
    const card = button.closest(".book-card");
    if (card.querySelector(".confirm")) return;
    button.hidden = true;
    card.insertAdjacentHTML("beforeend", `<span class="confirm">Remove from this browser?
      <button type="button" class="btn danger yes">Remove</button><button type="button" class="btn no">Keep</button></span>`);
    card.querySelector(".no").onclick = () => { card.querySelector(".confirm").remove(); button.hidden = false; };
    card.querySelector(".yes").onclick = async () => {
      try {
        await store.removeBook(button.dataset.id);
        const map = opened();
        for (const [url, id] of Object.entries(map)) if (id === button.dataset.id) delete map[url];
        localStorage.setItem(OPENED, JSON.stringify(map));
        listShelf();
      } catch (error) { showError(`Could not remove the book: ${esc(error.message)}`); }
    };
  }, { once: true });
}

function when(ms) {
  const d = new Date(ms), now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : d.toLocaleDateString();
}

async function listExamples() {
  const list = $(".examples");
  try {
    const response = await fetch("../v1/examples.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const examples = await response.json();
    if (!list.isConnected) return;
    const have = opened();
    list.innerHTML = examples.map(e => `
      <li class="example">
        <a href="?book=${encodeURIComponent(e.url)}" data-url="${esc(e.url)}">
          <span class="ex-title">${esc(e.title)}</span>
          ${e.blurb ? `<span class="ex-blurb">${esc(e.blurb)}</span>` : ""}
          <span class="ex-meta">${e.pages ? `${e.pages} pages` : ""}${have[e.url] ? " · in this browser" : ""}</span>
        </a>
      </li>`).join("");
    list.addEventListener("click", event => {
      const a = event.target.closest("a[data-url]");
      if (!a) return;
      event.preventDefault();
      go(`book=${encodeURIComponent(a.dataset.url)}`);
    });
  } catch (error) {
    list.innerHTML = `<li class="quiet">The list of examples could not be loaded (${esc(error.message)}).</li>`;
  }
}

function showError(html) {
  const box = $(".lib-error");
  if (!box) { libraryError = html; return; }
  box.innerHTML = html;
  box.hidden = false;
}

function progress(text, done, total) {
  const box = $(".lib-progress");
  if (!box) return;
  box.hidden = !text;
  $(".lib-progress-text", box).textContent = text ?? "";
  const bar = $(".bar span", box);
  bar.style.width = total ? `${Math.round((done / total) * 100)}%` : "";
  box.classList.toggle("indeterminate", !total);
}

function explain(error) {
  if (error instanceof store.OldBookError)
    return `This book is in the earlier Chāyā format (0.4). It still opens in <a href="${PREVIOUS_APP}">the earlier app</a>.`;
  if (/no chaya|not contain|attachment|PDF/i.test(error.message) && !/HTTP/.test(error.message))
    return `This file could not be opened as a Chāyā book: ${esc(error.message)}`;
  return esc(error.message);
}

async function failed(error, what) {
  console.error(error);
  libraryError = `${esc(what)}: ${explain(error)}`;
  history.replaceState(null, "", location.pathname);
  await showLibrary();
}

async function openFile(file) {
  progress("Reading the file…");
  try {
    const stored = await store.importBook(file, progress);
    history.pushState(null, "", `?local=${encodeURIComponent(stored.id)}`);
    await openStored(stored, null);
  } catch (error) {
    progress(null);
    showError(`Could not open ${esc(file.name)}: ${explain(error)}`);
  }
}

async function openLocal(id, at) {
  if (!$(".library")) await showLibrary();
  progress("Opening the book…");
  try { await openStored(await store.openBook(id), at); }
  catch (error) { await failed(error, "Could not open that book from this browser"); }
}

async function openFromUrl(url, at) {
  if (!$(".library")) await showLibrary();
  const id = opened()[url];
  if (id) {
    try { progress("Opening the copy in this browser…"); return await openStored(await store.openBook(id), at); }
    catch { /* removed meanwhile: download it again */ }
  }
  try {
    progress("Downloading…");
    const file = await store.downloadInput(url, progress);
    const stored = await store.importBook(file, progress);
    remember(url, stored.id);
    await openStored(stored, at);
  } catch (error) { await failed(error, "Could not open the book at that address"); }
}

async function openStored(stored, at) {
  progress("Laying out the reading…");
  await new Promise(requestAnimationFrame);
  session = new Session(stored);
  await session.mount(at);
}

// ---------------------------------------------------------------- an open book

class Session {
  constructor(stored) {
    this.stored = stored;
    this.book = stored.book;
    this.images = new PageImages(stored, this.book);
    this.undo = [];
    this.saveState = "Saved in this browser";
    this.printed = false;
    this.current = null;
    this.fixer = new Fixer(this);
    this.listeners = [];
  }

  listen(target, type, fn, opts) { target.addEventListener(type, fn, opts); this.listeners.push([target, type, fn, opts]); }

  async close() {
    for (const [t, type, fn, opts] of this.listeners) t.removeEventListener(type, fn, opts);
    clearTimeout(this.saveTimer);
    if (this.dirty) await this.flush().catch(() => {});
    this.figures?.disconnect();
    this.images.dispose();
    await this.stored.close();
  }

  async mount(at) {
    document.title = `${this.book.title} · Chāyā`;
    document.body.className = "at-book";
    root.innerHTML = `
      <header class="bar">
        <button type="button" class="bar-btn contents-btn" aria-expanded="false" aria-controls="contents" title="Contents (C)">
          <span class="ico" aria-hidden="true">☰</span><span class="lbl">Contents</span></button>
        <nav class="crumbs" aria-label="Where you are"><a class="crumb-home" href="./" title="All books">chāyā</a><span class="crumb-book"></span><span class="crumb-path"></span></nav>
        <div class="bar-actions">
          <button type="button" class="bar-btn problems-btn" title="Next thing to fix (N)"></button>
          <button type="button" class="bar-btn fix-btn" title="Fix this passage (E, or double-click it)">Fix</button>
          <button type="button" class="bar-btn scan-btn" title="Show the scan (S)">Scan</button>
          <span class="save-state" aria-live="polite"></span>
          <div class="menu-wrap">
            <button type="button" class="bar-btn more-btn" aria-haspopup="menu" aria-expanded="false" title="More">⋯</button>
            <div class="menu" role="menu" hidden>
              <button type="button" role="menuitem" data-m="save">Save .chaya.pdf</button>
              <button type="button" role="menuitem" data-m="v1">Open in v1 (structure, processing, settings)</button>
              ${this.stored.book.stylesheet ? `<button type="button" role="menuitemcheckbox" aria-checked="false" data-m="printed">As printed</button>` : ""}
              <button type="button" role="menuitem" data-m="keys">Keyboard</button>
              <button type="button" role="menuitem" data-m="library">All books</button>
            </div>
          </div>
        </div>
      </header>
      <main class="desk">
        <aside class="scan-pane" aria-label="Scan"></aside>
        <article class="reading" tabindex="-1"><div class="text"></div></article>
      </main>
      <nav class="contents" id="contents" aria-label="Contents" hidden></nav>
      <div class="scrim" hidden></div>
      <div class="toast" role="status" hidden></div>
      <dialog class="keys-dlg">
        <h2>Keyboard</h2>
        <dl>
          <dt>J / K</dt><dd>Next / previous passage</dd>
          <dt>N</dt><dd>Next thing to fix</dd>
          <dt>E</dt><dd>Fix the current passage (or double-click it)</dd>
          <dt>Z</dt><dd>Zoom the scan to the passage</dd>
          <dt>C</dt><dd>Contents</dd>
          <dt>Escape</dt><dd>Done fixing; close what is open</dd>
          <dt>${isMac ? "⌘" : "Ctrl-"}Z</dt><dd>Undo</dd>
          <dt>${isMac ? "⌘" : "Ctrl-"}B, I, U, “.”, “,”</dt><dd>While fixing: bold, italic, underline, superscript, subscript</dd>
        </dl>
        <form method="dialog"><button class="btn primary">Close</button></form>
      </dialog>`;
    this.reading = $(".reading");
    this.text = $(".text");
    this.scan = new ScanView($(".scan-pane"), {
      images: this.images, book: this.book,
      inReading: (index, region) => this.R?.info.has(`${this.pageId(index)}#${region.id}`),
      onPick: (index, region) => this.picked(index, region),
    });
    $(".crumb-book").textContent = this.book.title;
    this.wire();
    this.render();
    this.showSave();
    progress(null);
    const start = at && this.els.has(at) ? at : null;
    if (start) this.goTo(start, { instant: true });
    else this.setCurrent(this.mainOrder[0] ?? this.R.order[0] ?? null);
  }

  pageId(index) { return this.book.pages[index]?.id ?? String(index + 1); }

  where(key) { const [pid, regionId] = key.split("#"); return { pageIndex: this.pageIndex.get(pid), regionId }; }

  // ---------------------------------------------------------------- building the reading

  render() {
    this.P = ops.assemble(this.book);
    this.R = buildReading(this.P, this.book, { printed: this.printed });
    this.pageIndex = pageIds(this.book);
    const sheet = this.printed ? this.P.sheet : null;
    this.text.setAttribute("style", sheet ? style.baseCss(sheet) : "");
    this.text.classList.toggle("printed", !!sheet);
    this.text.innerHTML = this.R.html;
    this.els = new Map();
    for (const el of this.text.querySelectorAll("[data-p]")) this.els.set(el.dataset.p, el);
    this.mainEls = [...this.els.values()].filter(el => !el.closest(".sn"));
    this.mainOrder = this.mainEls.map(el => el.dataset.p);
    this.mainIndex = new Map(this.mainOrder.map((k, i) => [k, i]));
    for (const [uid, target] of this.R.tocTargets) {
      const entry = this.text.querySelector(`[id="u-${CSS.escape(uid)}"]`);
      if (!entry) continue;
      entry.classList.add("linked");
      entry.dataset.target = target;
      const t = this.where(target), page = this.book.pages[t.pageIndex];
      entry.insertAdjacentHTML("beforeend", ` <a class="toc-go" href="#p:${esc(target)}" title="Go there">${page?.label != null ? `p. ${esc(page.label)} ` : ""}→</a>`);
    }
    this.figures?.disconnect();
    this.figures = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) { this.figures.unobserve(e.target); this.drawFigure(e.target); }
    }, { root: this.reading, rootMargin: "800px 0px" });
    for (const fig of this.text.querySelectorAll("figure[data-fig]")) this.figures.observe(fig);
    this.problemCount();
    this.buildContents();
    this.scan.setBook(this.book);
    if (this.current && this.els.has(this.current)) this.els.get(this.current).classList.add("cur");
  }

  async drawFigure(fig) {
    const { pageIndex, regionId } = this.where(fig.dataset.fig);
    const region = this.book.pages[pageIndex]?.regions?.find(r => r.id === regionId);
    if (!region) return;
    const width = Math.min(this.text.clientWidth, 900) * Math.min(1, (region.box[2] - region.box[0]) * 1.6);
    try { await this.images.crop(fig.querySelector("canvas"), pageIndex, region.box, width); }
    catch { fig.classList.add("failed"); }
  }

  problemCount() {
    const n = this.R.problems.length, button = $(".problems-btn");
    const places = new Set(this.R.problems.map(p => p.p)).size;
    button.innerHTML = places ? `<span class="dot" aria-hidden="true"></span>${places} to fix` : "Nothing to fix";
    button.classList.toggle("none", !n);
  }

  // Keep the passage `key` where it is on screen across a rebuild.
  rerender(key = this.current) {
    const before = key && this.els.get(key)?.getBoundingClientRect().top;
    this.render();
    const el = key && this.els.get(key);
    if (el && before != null) this.reading.scrollTop += el.getBoundingClientRect().top - before;
    if (key) this.setCurrent(key, { force: true });
  }

  // ---------------------------------------------------------------- contents

  buildContents() {
    const nav = $(".contents"), { toc } = this.R;
    const item = (node, depth) => {
      const name = node.untitled ? `<span class="untitled">Untitled ${depth ? "section" : "part"}</span>` :
        `${node.number && !String(node.label).includes(node.number) ? `<span class="c-num">${esc(node.number)}</span> ` : ""}${esc(node.label)}`;
      const cls = node.supplied ? " supplied" : "";
      const title = node.supplied ? ` title="Name supplied by an editor, not printed"` : "";
      return `<li data-first="${node.first}" data-last="${node.last}">${node.start ? `<a href="#p:${esc(node.start)}" class="c-link${cls}"${title}>${name}</a>` : `<span class="c-link${cls}">${name}</span>`}
        ${node.children.length ? `<ol>${node.children.map(c => item(c, depth + 1)).join("")}</ol>` : ""}</li>`;
    };
    nav.innerHTML = `
      <div class="c-head"><h2>Contents</h2><button type="button" class="btn quiet-btn c-close" title="Close (Escape)">Close</button></div>
      <p class="c-book">${esc(this.book.title)}</p>
      <ul class="c-extra">
        ${toc.front ? `<li><a class="c-link" href="#p:${esc(toc.front)}">Front matter</a></li>` : ""}
        ${toc.printed?.start ? `<li><a class="c-link" href="#p:${esc(toc.printed.start)}">The printed contents</a></li>` : ""}
      </ul>
      ${toc.children.length ? `<ol class="c-tree">${toc.children.map(n => item(n, 0)).join("")}</ol>` : `<p class="quiet">This book has no parts or sections yet.</p>`}
      ${toc.end ? `<ul class="c-extra"><li><a class="c-link" href="#p:${esc(toc.end)}">End matter</a></li></ul>` : ""}
      <p class="c-legend"><span class="supplied">Slanted</span> names were supplied by an editor.</p>`;
    $(".c-close", nav).addEventListener("click", () => this.contents(false));
  }

  contents(open = $(".contents").hidden) {
    const nav = $(".contents");
    nav.hidden = !open;
    $(".scrim").hidden = !open;
    $(".contents-btn").setAttribute("aria-expanded", String(open));
    if (open) { this.markContents(); ($(".c-tree .here > a:last-of-type", nav) ?? $(".c-link", nav))?.focus({ preventScroll: true }); $(".here", nav)?.scrollIntoView({ block: "center" }); }
    else $(".contents-btn").focus({ preventScroll: true });
  }

  // The parts and sections the current passage is in.
  path() {
    const i = this.R.info.get(this.current)?.i ?? -1, out = [];
    let level = this.R.toc.children;
    for (;;) {
      const node = level.find(n => n.first <= i && i <= n.last);
      if (!node) return out;
      out.push(node);
      level = node.children;
    }
  }

  markContents() {
    const path = new Set(this.path());
    const nav = $(".contents");
    for (const li of nav.querySelectorAll("li.here")) { li.classList.remove("here"); li.querySelector("a")?.removeAttribute("aria-current"); }
    const i = this.R.info.get(this.current)?.i ?? -1;
    for (const li of nav.querySelectorAll(".c-tree li")) {
      if (+li.dataset.first <= i && i <= +li.dataset.last) { li.classList.add("here"); }
    }
    const deepest = [...nav.querySelectorAll(".c-tree li.here")].at(-1);
    deepest?.querySelector("a")?.setAttribute("aria-current", "location");
    return path;
  }

  crumbs() {
    const path = this.path();
    $(".crumb-path").innerHTML = path.map(n => `<span class="crumb">${n.untitled ? "Untitled" : esc(n.label)}</span>`).join("");
  }

  // ---------------------------------------------------------------- the current passage

  setCurrent(key, { force = false } = {}) {
    if (!key || (key === this.current && !force)) return;
    const old = this.current && this.els.get(this.current);
    old?.classList.remove("cur");
    this.current = key;
    const el = this.els.get(key);
    el?.classList.add("cur");
    const { pageIndex, regionId } = this.where(key);
    const region = this.book.pages[pageIndex]?.regions?.find(r => r.id === regionId);
    this.scan.show(pageIndex, regionId, { type: region?.type, uncertain: !!region?.uncertain, note: region?.note });
    clearTimeout(this.crumbTimer);
    this.crumbTimer = setTimeout(() => {
      this.crumbs();
      if (!$(".contents").hidden) this.markContents();
      const q = params();
      q.set("at", key);
      history.replaceState(null, "", `?${q}`);
    }, 120);
  }

  // Go to passage `key`: it becomes current and is brought to the reading line.
  goTo(key, { instant = false } = {}) {
    let el = this.els.get(key);
    if (!el) return;
    const note = el.closest(".sn");
    if (note && this.reading.classList.contains("narrow")) note.classList.add("open");
    const view = this.reading.getBoundingClientRect(), r = el.getBoundingClientRect();
    const target = this.reading.scrollTop + r.top - view.top - this.reading.clientHeight * 0.3;
    this.scrolling = performance.now();
    if (Math.abs(target - this.reading.scrollTop) > 1) {
      this.jumping = true;
      clearTimeout(this.jumpTimer);
      const done = () => { this.jumping = false; clearTimeout(this.jumpTimer); };
      this.reading.addEventListener("scrollend", done, { once: true });
      this.jumpTimer = setTimeout(done, instant ? 200 : 1500);
    }
    this.reading.scrollTo({ top: Math.max(0, target), behavior: instant || reduced() ? "auto" : "smooth" });
    this.setCurrent(key);
    el.classList.remove("flash");
    void el.offsetWidth;
    el.classList.add("flash");
  }

  // The passage at the reading line, a third of the way down.
  atReadingLine() {
    const els = this.mainEls;
    if (!els.length) return null;
    const view = this.reading.getBoundingClientRect(), y = view.top + this.reading.clientHeight / 3;
    let lo = 0, hi = els.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (els[mid].getBoundingClientRect().top <= y) lo = mid; else hi = mid - 1;
    }
    return els[lo].dataset.p;
  }

  step(by) {
    const i = this.mainIndex.get(this.current);
    const next = this.mainOrder[(i ?? -1) + by] ?? (i == null ? this.mainOrder[0] : null);
    if (next) this.goTo(next);
  }

  nextProblem() {
    const problems = this.R.problems;
    if (!problems.length) { this.toast("Nothing left to fix in this book."); return; }
    const i = this.R.info.get(this.current)?.i ?? -1;
    const next = problems.find(p => p.i > i) ?? problems[0];
    this.goTo(next.p);
    this.toast(problems.filter(p => p.p === next.p).map(p => p.text).join(" · "));
  }

  // A box clicked on the scan.
  picked(index, region) {
    const key = `${this.pageId(index)}#${region.id}`;
    if (!this.els.has(key)) {
      const type = this.book.types[region.type];
      const why = region.ignored ? "it is marked to be left out" : type?.ignored ? `its type (${region.type.replace(/_/g, " ")}) is left out of reading` :
        !region.lines?.length && !type?.figure ? "it has no lines of text" : this.book.pages[index].skip ? "its page is skipped" : "it is not in the reading";
      this.toast(`This box has no text in the reading: ${why}.`);
      return;
    }
    if (this.fixer.open) { this.fix(key); return; }
    this.goTo(key);
  }

  // ---------------------------------------------------------------- fixing

  fix(key = this.current) {
    if (!key) return;
    const el = this.els.get(key);
    if (!el) return;
    if (this.fixer.open && this.fixer.key === key) return;
    if (this.fixer.open) { this.fixer.stop(false); this.text.querySelector(".fixing")?.classList.remove("fixing"); }
    this.setCurrent(key);
    const note = el.closest(".sn");
    const block = (note ? note.parentElement : el.parentElement)?.closest("[data-unit]:not(.part)") ?? el.closest("[data-unit]") ?? el;
    el.classList.add("fixing");
    document.body.classList.add("is-fixing");
    $(".fix-btn").textContent = "Done";
    this.fixer.start(key, block);
  }

  doneFixing(key) {
    document.body.classList.remove("is-fixing");
    $(".fix-btn").textContent = "Fix";
    this.rerender(key);
    this.reading.focus({ preventScroll: true });
  }

  // A new state of the book, from an edit. Typing in one line within a second is one undo step.
  change(book, { what = "Edit", coalesce = null } = {}) {
    if (book === this.book) return;
    const now = performance.now(), last = this.undo.at(-1);
    if (!(coalesce && last?.coalesce === coalesce && now - last.time < 1000))
      this.undo.push({ book: this.book, what, coalesce, key: this.current, time: now });
    else last.time = now;
    if (this.undo.length > 200) this.undo.shift();
    this.book = book;
    this.images.book = book;
    this.scan.setBook(book);
    this.queueSave();
  }

  undoLast() {
    const entry = this.undo.pop();
    if (!entry) { this.toast("Nothing to undo."); return; }
    this.book = entry.book;
    this.images.book = entry.book;
    this.queueSave();
    this.toast(`Undid: ${entry.what.toLowerCase()}`);
    if (this.fixer.open) { this.scan.setBook(this.book); this.fixer.render(); }
    else this.rerender(entry.key ?? this.current);
  }

  queueSave() {
    this.dirty = true;
    this.showSave("Saving…");
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush().catch(() => {}), 500);
  }

  async flush() {
    clearTimeout(this.saveTimer);
    const book = this.book;
    try {
      await this.stored.save(book);
      if (book === this.book) { this.dirty = false; this.showSave("Saved in this browser"); }
    } catch (error) {
      this.showSave(`Not saved: ${error.message}`, true);
      throw error;
    }
  }

  showSave(text = this.saveState, bad = false) {
    this.saveState = text;
    const el = $(".save-state");
    if (el) { el.textContent = text; el.classList.toggle("bad", bad); el.classList.toggle("busy", text === "Saving…"); }
    this.fixer.status(text);
  }

  async download() {
    try {
      this.toast("Preparing the file…");
      if (this.dirty) await this.flush();
      const original = new Uint8Array(await (await this.stored.original()).arrayBuffer());
      const bytes = await writeBook(original, { ...this.book, written_by: WRITTEN_BY });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      a.download = `${store.fileStem(this.book.title)}.chaya.pdf`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      this.toast("Saved the book as a .chaya.pdf file.");
    } catch (error) { this.toast(`The file could not be made: ${error.message}`); }
  }

  async openV1() {
    if (this.dirty) await this.flush().catch(() => {});
    location.href = `../v1/?local=${encodeURIComponent(this.stored.id)}`;
  }

  toast(text) {
    const el = $(".toast");
    if (!el || !text) return;
    el.textContent = text;
    el.hidden = false;
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  // ---------------------------------------------------------------- events

  wire() {
    const reading = this.reading, text = this.text;
    // Notes stand in the margin where there is room for one; otherwise a marker opens its note in the text.
    const fit = () => {
      reading.classList.toggle("narrow", reading.clientWidth < 700);
      reading.classList.toggle("mid", reading.clientWidth >= 700 && reading.clientWidth < 1040);
    };
    new ResizeObserver(fit).observe(reading);
    fit();

    // The reading line follows scrolling; the pointer, when it moves, wins.
    let ticking = false, lastPointer = [0, 0];
    reading.addEventListener("scroll", () => {
      if (ticking || this.fixer.open) return;
      ticking = true;
      requestAnimationFrame(() => {
        ticking = false;
        if (this.jumping) return;   // a jump is in progress
        const key = this.atReadingLine();
        if (key) this.setCurrent(key);
      });
    }, { passive: true });
    reading.addEventListener("pointermove", event => {
      if (event.pointerType !== "mouse") return;
      if (Math.abs(event.clientX - lastPointer[0]) + Math.abs(event.clientY - lastPointer[1]) < 3) return;
      lastPointer = [event.clientX, event.clientY];
      if (this.fixer.open || this.jumping) return;
      const el = event.target.closest?.(".psg");
      if (el && text.contains(el) && !el.closest(".fixcard")) this.setCurrent(el.dataset.p);
    });

    text.addEventListener("click", event => {
      if (event.target.closest(".fixcard")) return;
      const link = event.target.closest("a[href^='#']");
      if (link) { event.preventDefault(); this.follow(link); return; }
      const entry = event.target.closest(".toc-entry.linked");
      if (entry && !getSelection().toString()) { this.goTo(entry.dataset.target); return; }
      const psg = event.target.closest(".psg");
      if (!psg) return;
      if (this.fixer.open) { this.fix(psg.dataset.p); return; }
      this.setCurrent(psg.dataset.p);
      if (document.body.classList.contains("phone")) this.showScan(true);
    });
    text.addEventListener("dblclick", event => {
      const psg = event.target.closest(".psg");
      if (!psg || event.target.closest(".fixcard")) return;
      getSelection().removeAllRanges();
      this.fix(psg.dataset.p);
    });

    $(".contents-btn").addEventListener("click", () => this.contents());
    $(".crumbs").addEventListener("click", event => {
      if (event.target.closest(".crumb-home")) { event.preventDefault(); this.leave(); return; }
      this.contents(true);
    });
    $(".scrim").addEventListener("click", () => this.contents(false));
    $(".contents").addEventListener("click", event => {
      const a = event.target.closest("a[href^='#p:']");
      if (!a) return;
      event.preventDefault();
      this.contents(false);
      this.goTo(a.getAttribute("href").slice(3));
    });
    $(".problems-btn").addEventListener("click", () => this.nextProblem());
    $(".fix-btn").addEventListener("click", () => this.fixer.open ? this.fixer.stop() : this.fix());
    $(".scan-btn").addEventListener("click", () => this.showScan(!document.body.classList.contains("show-scan")));
    $(".close-scan").addEventListener("click", () => this.showScan(false));
    const more = $(".more-btn"), menu = $(".menu");
    more.addEventListener("click", () => { menu.hidden = !menu.hidden; more.setAttribute("aria-expanded", String(!menu.hidden)); if (!menu.hidden) menu.querySelector("button").focus(); });
    menu.addEventListener("click", event => {
      const m = event.target.closest("[data-m]")?.dataset.m;
      if (!m) return;
      menu.hidden = true;
      more.setAttribute("aria-expanded", "false");
      if (m === "save") this.download();
      if (m === "v1") this.openV1();
      if (m === "keys") $(".keys-dlg").showModal();
      if (m === "library") this.leave();
      if (m === "printed") {
        this.printed = !this.printed;
        event.target.setAttribute("aria-checked", String(this.printed));
        this.rerender();
      }
    });
    this.listen(document, "click", event => {
      if (!menu.hidden && !event.target.closest(".menu-wrap")) { menu.hidden = true; more.setAttribute("aria-expanded", "false"); }
    });
    this.listen(document, "keydown", event => this.key(event));
    const phone = matchMedia("(max-width: 760px)");
    const setPhone = () => document.body.classList.toggle("phone", phone.matches);
    setPhone();
    this.listen(phone, "change", setPhone);
    this.listen(window, "beforeunload", event => { if (this.dirty) { this.flush(); event.preventDefault(); } });
  }

  leave() { go(""); }

  showScan(on) {
    document.body.classList.toggle("show-scan", on);
    $(".scan-btn").setAttribute("aria-pressed", String(on));
    if (on) this.scan.layout(true);
  }

  // A link inside the book: to a note, a marker, a contents entry's target, a unit.
  follow(link) {
    const href = link.getAttribute("href");
    let key = null;
    if (href.startsWith("#p:")) key = href.slice(3);
    else if (href.startsWith("#u:")) {
      const uid = href.slice(3);
      const note = this.text.querySelector(`.sn[id="u-${CSS.escape(uid)}"]`);
      if (note && this.reading.classList.contains("narrow") && link.dataset.note) {
        // On a narrow screen a marker opens its note right there; tapping again closes it.
        const open = !note.classList.contains("open");
        note.classList.toggle("open", open);
        link.setAttribute("aria-expanded", String(open));
        if (open) this.setCurrent(note.querySelector(".psg")?.dataset.p);
        return;
      }
      key = this.R.unitStart.get(uid);
    } else {
      const target = this.text.querySelector(`[id="${CSS.escape(href.slice(1))}"]`);
      key = target?.closest(".psg")?.dataset.p ?? target?.querySelector(".psg")?.dataset.p ?? null;
    }
    if (key) this.goTo(key);
  }

  key(event) {
    if (event.defaultPrevented) return;
    const t = event.target, typing = t.closest?.("input, textarea, select, [contenteditable='true']");
    const mod = isMac ? event.metaKey : event.ctrlKey;
    if (mod && !event.shiftKey && event.key.toLowerCase() === "z" && !typing) { event.preventDefault(); this.undoLast(); return; }
    if (event.key === "Escape") {
      if ($(".keys-dlg").open) return;
      if (!$(".contents").hidden) { this.contents(false); return; }
      if (!$(".menu").hidden) { $(".menu").hidden = true; return; }
      if (this.fixer.open) { this.fixer.stop(); return; }
      if (document.body.classList.contains("show-scan")) { this.showScan(false); return; }
      return;
    }
    if (typing || mod || event.altKey) return;
    const k = event.key.toLowerCase();
    const act = { j: () => this.step(1), k: () => this.step(-1), n: () => this.nextProblem(), e: () => this.fix(),
      z: () => this.scan.setZoom(!this.scan.zoom), c: () => this.contents(), s: () => this.showScan(!document.body.classList.contains("show-scan")),
      "?": () => $(".keys-dlg").showModal() }[event.key === "?" ? "?" : k];
    if (act) { event.preventDefault(); act(); }
  }
}

route();
