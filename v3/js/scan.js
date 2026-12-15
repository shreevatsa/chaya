// The scan beside the reading: the page of the current passage, every region's box drawn, the current one lit, and
// the view kept on it. Clicking a box goes to that passage.
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

export class ScanView {
  constructor(root, { images, book, inReading, onPick }) {
    Object.assign(this, { root, images, book, inReading, onPick });
    this.zoom = false;
    this.page = -1;
    this.region = null;
    root.innerHTML = `
      <div class="scan-head">
        <div class="scan-where" aria-live="polite"></div>
        <div class="scan-tools">
          <button class="tool zoom" type="button" title="Fit the view to the passage (Z)" aria-pressed="false">Zoom</button>
          <button class="tool close-scan" type="button" title="Hide the scan">Close</button>
        </div>
      </div>
      <div class="scan-scroll"><div class="sheet"><img alt="" draggable="false"><div class="boxes"></div></div><div class="scan-wait">Rendering the page…</div></div>`;
    this.where = root.querySelector(".scan-where");
    this.scroller = root.querySelector(".scan-scroll");
    this.sheet = root.querySelector(".sheet");
    this.img = root.querySelector("img");
    this.boxes = root.querySelector(".boxes");
    root.querySelector(".zoom").addEventListener("click", () => this.setZoom(!this.zoom));
    this.boxes.addEventListener("click", event => {
      const box = event.target.closest(".box");
      if (!box) return;
      const page = this.book.pages[this.page], region = page.regions.find(r => r.id === box.dataset.r);
      this.onPick(this.page, region);
    });
    new ResizeObserver(() => this.layout()).observe(this.scroller);
  }

  setBook(book) { this.book = book; if (this.page >= 0) this.drawBoxes(); }

  setZoom(on) {
    this.zoom = on;
    this.root.querySelector(".zoom").setAttribute("aria-pressed", String(on));
    this.root.classList.toggle("zoomed", on);
    this.layout(true);
  }

  // Show region `regionId` of page `index` (or just the page).
  async show(index, regionId, { type = null, uncertain = false, note = null } = {}) {
    const page = this.book.pages[index];
    if (!page) return;
    const samePage = index === this.page;
    this.page = index;
    this.region = regionId;
    this.line = null;
    const label = page.label != null ? `p. ${esc(page.label)}` : `scan ${index + 1}`;
    this.where.innerHTML = `<span class="pg">${label}</span>` +
      (type ? `<span class="ty">${esc(type.replace(/_/g, " "))}</span>` : "") +
      (uncertain ? `<span class="unc" title="${esc(note ?? "")}">uncertain${note ? `: ${esc(note)}` : ""}</span>` : "");
    if (!samePage) {
      this.drawBoxes();
      this.img.removeAttribute("src");
      const [w, h] = page.size ?? [1000, 1400];
      this.sheet.style.aspectRatio = `${w} / ${h}`;
    } else this.markCurrent();
    this.layout(!samePage);
    await this.load();
  }

  async load() {
    const index = this.page, width = this.sheetWidth() * (window.devicePixelRatio || 1);
    this.root.classList.add("waiting");
    try {
      const url = await this.images.url(index, width);
      if (index !== this.page) return;
      if (this.img.getAttribute("src") !== url) this.img.src = url;
    } catch (error) {
      if (index === this.page) this.where.insertAdjacentHTML("beforeend", `<span class="unc">The page could not be drawn: ${esc(error.message)}</span>`);
    } finally {
      if (index === this.page) this.root.classList.remove("waiting");
    }
    // The pages around it, while idle.
    for (const near of [index + 1, index - 1]) if (this.book.pages[near] && !this.book.pages[near].skip)
      requestIdleCallback?.(() => this.images.url(near, width).catch(() => {}));
  }

  drawBoxes() {
    const page = this.book.pages[this.page];
    this.boxes.innerHTML = (page?.regions ?? []).map(r => {
      const [x0, y0, x1, y1] = r.box;
      const out = !this.inReading(this.page, r);
      const tip = out ? `${r.type.replace(/_/g, " ")}: not in the reading` : r.type.replace(/_/g, " ");
      return `<div class="box${out ? " out" : ""}${r.uncertain ? " uncertain" : ""}" data-r="${esc(r.id)}" title="${esc(tip)}" style="left:${x0 * 100}%;top:${y0 * 100}%;width:${(x1 - x0) * 100}%;height:${(y1 - y0) * 100}%"></div>`;
    }).join("") + `<div class="linebox" hidden></div>`;
    this.markCurrent();
  }

  markCurrent() {
    for (const el of this.boxes.querySelectorAll(".box")) {
      el.classList.toggle("cur", el.dataset.r === this.region);
      el.classList.remove("hint");
    }
  }

  // Light another region for a moment (a note offered in the marker chooser).
  hint(regionId, pageIndex = this.page) {
    for (const el of this.boxes.querySelectorAll(".box")) el.classList.toggle("hint", pageIndex === this.page && el.dataset.r === regionId);
  }

  // Outline one line while it is being fixed.
  showLine(box) {
    const el = this.boxes.querySelector(".linebox");
    if (!el) return;
    el.hidden = !box;
    if (!box) return;
    const [x0, y0, x1, y1] = box;
    Object.assign(el.style, { left: `${x0 * 100}%`, top: `${y0 * 100}%`, width: `${(x1 - x0) * 100}%`, height: `${(y1 - y0) * 100}%` });
    this.line = box;
    this.reveal(box, true);
  }

  currentBox() {
    return this.book.pages[this.page]?.regions?.find(r => r.id === this.region)?.box ?? null;
  }

  sheetWidth() {
    const view = this.scroller.clientWidth || 400;
    const box = this.currentBox();
    if (!this.zoom || !box) return view;
    return Math.min(view * 6, view / Math.max(0.12, box[2] - box[0] + 0.04));
  }

  layout(jump = false) {
    if (this.page < 0) return;
    const width = this.sheetWidth();
    const changed = Math.abs((parseFloat(this.sheet.style.width) || 0) - width) > 1;
    this.sheet.style.width = `${width}px`;
    if (changed && this.img.getAttribute("src")) this.load();
    this.reveal(this.line ?? this.currentBox(), !jump);
  }

  // Scroll so that `box` is in view: its top a quarter of the way down, or centred if it fits.
  reveal(box, smooth = true) {
    if (!box) return;
    const W = this.sheet.offsetWidth, H = this.sheet.offsetHeight, view = this.scroller;
    const top = box[1] * H, bottom = box[3] * H, left = box[0] * W, right = box[2] * W;
    const visible = top >= view.scrollTop && bottom <= view.scrollTop + view.clientHeight &&
      left >= view.scrollLeft && right <= view.scrollLeft + view.clientWidth;
    if (visible && smooth) return;
    const height = bottom - top;
    const y = height < view.clientHeight * 0.7 ? top - (view.clientHeight - height) / 2.6 : top - view.clientHeight * 0.08;
    const x = this.zoom ? left - (view.clientWidth - (right - left)) / 2 : 0;
    view.scrollTo({ top: Math.max(0, y), left: Math.max(0, x), behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "auto" });
  }
}
