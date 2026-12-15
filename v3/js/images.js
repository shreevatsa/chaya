// Page images rendered from the book's PDF, one at a time, cached for nearby pages.
export class PageImages {
  constructor(stored, book) {
    this.stored = stored;
    this.book = book;
    this.cache = new Map();   // key → { promise, url }
    this.queue = Promise.resolve();
    this.limit = 14;
  }

  // A width for rendering, in steps so that nearby sizes share one image.
  static width(px) { return Math.min(4000, Math.max(400, Math.ceil(px / 300) * 300)); }

  // A blob URL of page `index` rendered `width` pixels wide.
  url(index, width) {
    width = PageImages.width(width);
    // A larger image already made will do.
    for (const [key, entry] of this.cache) {
      const [i, w] = key.split("@").map(Number);
      if (i === index && w >= width && entry.url) { this.touch(key); return Promise.resolve(entry.url); }
    }
    const key = `${index}@${width}`;
    if (this.cache.has(key)) { this.touch(key); return this.cache.get(key).promise; }
    const entry = {};
    entry.promise = this.queue = this.queue.catch(() => {}).then(async () => {
      const blob = await this.stored.scan(this.book.pages[index], width, new AbortController().signal);
      entry.url = URL.createObjectURL(blob);
      return entry.url;
    });
    entry.promise.catch(() => this.cache.delete(key));
    this.cache.set(key, entry);
    this.trim();
    return entry.promise;
  }

  touch(key) { const v = this.cache.get(key); this.cache.delete(key); this.cache.set(key, v); }

  trim() {
    while (this.cache.size > this.limit) {
      const [key, entry] = this.cache.entries().next().value;
      this.cache.delete(key);
      if (entry.url) URL.revokeObjectURL(entry.url);
      else entry.promise.then(url => URL.revokeObjectURL(url), () => {});
    }
  }

  async image(index, width) {
    const url = await this.url(index, width);
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  }

  // Draw the part `box` (fractions of the page, padded by `pad` of the page width/height) onto `canvas`, `cssWidth`
  // pixels wide on screen.
  async crop(canvas, index, box, cssWidth, pad = [0, 0]) {
    const dpr = window.devicePixelRatio || 1;
    const [x0, y0, x1, y1] = [Math.max(0, box[0] - pad[0]), Math.max(0, box[1] - pad[1]), Math.min(1, box[2] + pad[0]), Math.min(1, box[3] + pad[1])];
    const img = await this.image(index, (cssWidth * dpr) / Math.max(0.05, x1 - x0));
    const sx = x0 * img.naturalWidth, sy = y0 * img.naturalHeight, sw = (x1 - x0) * img.naturalWidth, sh = (y1 - y0) * img.naturalHeight;
    canvas.width = Math.round(sw);
    canvas.height = Math.round(sh);
    canvas.getContext("2d").drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    canvas.style.aspectRatio = `${sw} / ${sh}`;
  }

  dispose() {
    for (const entry of this.cache.values()) if (entry.url) URL.revokeObjectURL(entry.url);
    this.cache.clear();
  }
}
