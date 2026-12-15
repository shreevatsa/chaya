// Turns an assembled book into the reading: continuous HTML in reading order, with every passage (one region of the
// scan) wrapped so that it can be found, followed and fixed; notes beside their markers; and the contents tree, the
// problems still to fix, and the links between passages.
import { inline, noteLinks, style } from "./lib.js";

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const TAG = { bold: "b", italic: "i", underline: "u", superscript: "sup", subscript: "sub" };
const CLASS = { small_caps: "sc", spaced: "spaced" };
export const norm = s => String(s ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

// pageId → index in book.pages, as the library names pages: the page's id, or its 1-based position.
export function pageIds(book) {
  const ids = new Map();
  book.pages.forEach((page, i) => ids.set(page.id ?? String(i + 1), i));
  return ids;
}

export function buildReading(P, book, { printed = false } = {}) {
  const { units, regions, noteOf, tl } = P;
  const sheet = printed ? P.sheet : null;
  const pageIndex = pageIds(book);
  const typeOf = u => tl.types[u.type] ?? {};
  const isContainer = u => !!typeOf(u).contains && !u.children.some(c => c.region);
  const flowOfUnit = new Map();
  for (const [flow, ids] of Object.entries(P.book.flows)) for (const id of ids) {
    const walk = uid => { flowOfUnit.set(uid, flow); for (const c of units[uid]?.children ?? []) if (c.unit) walk(c.unit); };
    walk(id);
  }
  // Which unit holds each region, and the parent of each unit.
  const unitOfRegion = new Map(), parentOf = new Map();
  for (const u of Object.values(units)) for (const c of u.children) {
    if (c.region) unitOfRegion.set(c.region, u.id);
    if (c.unit) parentOf.set(c.unit, u.id);
  }
  const topOf = uid => { while (parentOf.has(uid)) uid = parentOf.get(uid); return uid; };
  const firstRegion = uid => {
    for (const c of units[uid]?.children ?? []) {
      if (c.region) return c.region;
      const r = firstRegion(c.unit); if (r) return r;
    }
    return null;
  };
  const pageOfUnit = uid => firstRegion(uid)?.split("#")[0];
  const inMain = uid => flowOfUnit.get(uid) === "main";

  // Links between units other than note markers (readings, comments, notes linked from a whole region): the host
  // shows a link at its start; the attached unit, if it is in another flow, stands beside the host as a note.
  const attachedTo = new Map(), hostLinks = new Map(), afterPassage = new Map();
  for (const rel of P.book.relations ?? []) {
    if (rel.from.anchor) continue;
    const fromUnit = unitOfRegion.get(rel.from.region), toUnit = rel.to.unit;
    if (!fromUnit || !units[toUnit]) continue;
    if (rel.type === "note") {
      // A note linked from a whole region (or one of its lines): beside that passage.
      (afterPassage.get(rel.from.region) ?? afterPassage.set(rel.from.region, []).get(rel.from.region)).push(toUnit);
      if (!attachedTo.has(toUnit)) attachedTo.set(toUnit, { host: fromUnit, passage: rel.from.region, type: rel.type });
      continue;
    }
    (hostLinks.get(toUnit) ?? hostLinks.set(toUnit, []).get(toUnit)).push({ type: rel.type, unit: fromUnit });
    if (!attachedTo.has(fromUnit)) attachedTo.set(fromUnit, { host: toUnit, type: rel.type });
  }
  const markerTargets = new Set(Object.values(noteOf));
  // Notes nothing points to: beside the start of their page.
  const loose = [];
  for (const [flow, ids] of Object.entries(P.book.flows)) {
    if (flow === "main") continue;
    for (const id of ids) if (!markerTargets.has(id) && !attachedTo.has(id)) {
      const pid = pageOfUnit(id);
      loose.push({ uid: id, page: pageIndex.get(pid) ?? Infinity });
    }
  }
  loose.sort((a, b) => a.page - b.page);

  const order = [];                // passage ids in reading order
  const info = new Map();          // passage id → { pageIndex, regionId, unit, note: bool }
  const problems = [];             // { p, kind, text }
  const placed = new Set();        // non-main units already shown
  const tocLinks = [];             // { p (entry's passage), target passage } filled after
  const unitStart = new Map();     // unit id → its first passage
  let html = "", noteDepth = 0, pendingNotes = [];
  let mainSeen = false;

  const addPassage = (key, uid) => {
    const [pid, rid] = key.split("#");
    order.push(key);
    info.set(key, { pageIndex: pageIndex.get(pid), regionId: rid, unit: uid, note: noteDepth > 0, i: order.length - 1 });
    for (let u = uid; u; u = parentOf.get(u)) if (!unitStart.has(u)) unitStart.set(u, key); else break;
    return order.length - 1;
  };

  function segmentsHtml(pid, text, spans) {
    let out = "";
    for (const seg of inline.segments(text, spans)) {
      if (seg.marker) { out += markerHtml(pid, seg.marker); continue; }
      let t = esc(seg.text);
      for (const kind of seg.kinds) {
        if (TAG[kind]) t = `<${TAG[kind]}>${t}</${TAG[kind]}>`;
        else t = `<span class="${CLASS[kind] ?? esc(kind)}">${t}</span>`;
      }
      out += t;
    }
    return out;
  }

  function markerHtml(pid, sp) {
    const anchor = `${pid}#${sp.id}`, note = noteOf[anchor];
    if (!note) {
      problemHere.push({ kind: "marker", text: `Note marker “${sp.marker}” is not linked to a note` });
      return `<sup class="mk orphan" title="Note marker “${esc(sp.marker)}” is not linked to any note">${esc(sp.marker)}</sup>`;
    }
    const target = units[note];
    const link = `<sup class="mk" id="mk-${esc(anchor)}"><a href="#u:${esc(note)}" data-note="${esc(note)}" title="Note ${esc(sp.marker)}">${esc(sp.marker)}</a></sup>`;
    if (placed.has(note) || !target) return link;
    if (noteDepth > 0) { pendingNotes.push({ uid: note, back: anchor }); return link; }
    return link + noteHtml(note, `mk-${anchor}`);
  }

  let problemHere = [];
  // One region's text, wrapped as a passage.
  function passageHtml(key, uid, { joinNext = true, last = false } = {}) {
    const hit = regions[key];
    if (!hit) return "";
    const [pid] = key.split("#");
    const region = hit.region, type = book.types[region.type] ?? {};
    problemHere = [];
    const i = addPassage(key, uid);
    let body = "";
    const lines = region.lines ?? [];
    lines.forEach((line, n) => {
      if (line.text === "") return;   // read, and nothing there (a speck on the scan)
      if (line.text === undefined) {
        problemHere.push({ kind: "unread", text: "A line not read yet" });
        body += `<span class="unread" title="This line has not been read yet">not read yet</span>`;
      } else {
        let text = line.text, spans = line.spans;
        if (line.end === "hyphen" && (n < lines.length - 1 || joinNext)) text = text.replace(/[-‐]$/u, "");
        const own = sheet && line.style ? style.css(sheet, line.style, { block: false }) : "";
        const h = segmentsHtml(pid, text, spans);
        body += own ? `<span style="${esc(own)}">${h}</span>` : h;
      }
      if (n === lines.length - 1 && last) return;
      body += line.end === "line" ? "<br>" : line.end === "hyphen" || line.end === "join" ? "" : " ";
    });
    const stored = book.pages[pageIndex.get(pid)]?.regions?.find(r => r.id === region.id);
    if (stored?.uncertain) problemHere.push({ kind: "uncertain", text: stored.note ? `Uncertain: ${stored.note}` : "Marked uncertain" });
    for (const p of problemHere) problems.push({ p: key, i, ...p });
    const flags = [...new Set(problemHere.map(p => p.kind))];
    const title = problemHere.map(p => p.text).join("\n");
    const cls = ["psg", ...flags.map(f => `has-${f}`)].join(" ");
    let out = `<span class="${cls}" data-p="${esc(key)}"${title ? ` title="${esc(title)}"` : ""}>${body}</span>`;
    if (type.figure) out = figureHtml(key, uid, region) + (lines.length ? out : "");
    for (const note of afterPassage.get(key) ?? []) {
      out += `<sup class="mk"><a href="#u:${esc(note)}" data-note="${esc(note)}" title="Note">${esc(units[note]?.number ?? "*")}</a></sup>`;
      if (noteDepth === 0) out += noteHtml(note, `u-${uid}`);
      else pendingNotes.push({ uid: note, back: null });
    }
    return out;
  }

  function figureHtml(key, uid, region) {
    if (!region.lines?.length) {
      addPassage(key, uid);
      return `<figure class="fig psg" data-p="${esc(key)}" data-fig="${esc(key)}"><canvas></canvas></figure>`;
    }
    return `<figure class="fig" data-fig="${esc(key)}"><canvas></canvas></figure>`;
  }

  // The regions of a unit, joined across pages.
  function regionsHtml(u) {
    const keys = u.children.filter(c => c.region).map(c => c.region);
    let out = "";
    keys.forEach((key, n) => {
      const [pid] = key.split("#");
      if (noteDepth === 0 && inMain(u.id)) out += loosenotes(pid);
      out += passageHtml(key, u.id, { joinNext: n < keys.length - 1, last: n === keys.length - 1 });
    });
    return out;
  }

  function loosenotes(pid) {
    const here = pageIndex.get(pid) ?? -1;
    mainSeen = true;
    let out = "";
    while (loose.length && loose[0].page <= here) {
      const { uid } = loose.shift();
      if (!placed.has(uid)) out += noteHtml(uid, null, " loose");
    }
    return out;
  }

  function chipsHtml(uid) {
    const links = hostLinks.get(uid);
    if (!links) return "";
    let out = `<span class="chips">${links.map(l =>
      `<a class="chip" href="#u:${esc(l.unit)}" data-note="${esc(l.unit)}">${esc(relName(l.type))}</a>`).join("")}</span>`;
    if (noteDepth === 0) for (const l of links) if (!inMain(l.unit)) out += noteHtml(l.unit, `u-${uid}`);
    return out;
  }

  function noteHtml(uid, back, extra = "") {
    if (placed.has(uid)) return "";
    placed.add(uid);
    const u = units[uid];
    noteDepth++;
    const body = unitInlineHtml(u);
    noteDepth--;
    const host = attachedTo.get(uid);
    const backLink = back ? `<a class="back" href="#${esc(back)}" title="Back to the text">↩</a>` :
      host ? `<a class="back" href="#u:${esc(host.host)}" title="Back to the text">↩</a>` : "";
    const kind = typeOf(u).flow ?? flowOfUnit.get(uid) ?? "notes";
    let out = `<span class="sn flow-${esc(kind)}${extra}" data-unit="${esc(uid)}" id="u-${esc(uid)}">` +
      `${kind === "notes" ? "" : `<span class="sn-head">${esc(flowLabel(kind, u))}</span>`}${body}${backLink}</span>`;
    const queued = pendingNotes; pendingNotes = [];
    for (const q of queued) out += noteHtml(q.uid, q.back ? `mk-${q.back}` : null);
    return out;
  }

  // A unit's text as one run (for notes): its regions and those of any units inside it.
  function unitInlineHtml(u) {
    let out = "";
    for (const c of u.children) {
      if (c.region) out += passageHtml(c.region, u.id, { last: true }) + " ";
      else if (units[c.unit]) out += unitInlineHtml(units[c.unit]);
    }
    return out;
  }

  // ---------------------------------------------------------------- the main flow
  const toc = { children: [], front: null, end: null, printed: null };
  let depthStack = [toc];

  function unitHtml(uid, depth) {
    const u = units[uid];
    if (!u) return "";
    const t = typeOf(u);
    const own = sheet ? style.css(sheet, style.unitStyle(sheet, u.type, u.style)) : "";
    const styleAttr = own ? ` style="${esc(own)}"` : "";
    const lang = u.lang ? ` lang="${esc(u.lang)}"` : "";
    if (isContainer(u) || (t.contains && u.children.some(c => c.unit))) {
      const node = { uid, label: u.label ?? null, number: u.number ?? null, type: u.type, children: [], start: null, first: order.length };
      depthStack.at(-1).children.push(node);
      depthStack.push(node);
      let inner = chipsHtml(uid);
      for (const c of u.children) inner += c.unit ? unitHtml(c.unit, depth + 1) : passageHtml(c.region, uid, { last: true });
      depthStack.pop();
      node.last = order.length - 1;
      node.start = unitStart.get(uid) ?? null;
      const headings = u.children.filter(c => c.unit && typeOf(units[c.unit]).region === "heading").map(c => textOf(units[c.unit]));
      if (!node.label && headings.length) node.label = headings.join(" ");
      node.supplied = !!u.label && !headings.some(h => norm(h).includes(norm(u.label)) || (norm(h).length > 2 && norm(u.label).includes(norm(h))));
      node.untitled = !node.label;
      // In the contents: every part, and the sections inside it that have a name or sections of their own.
      // A verse group named only by its number is not a section.
      const holdsVerses = u.children.some(c => c.unit && typeOf(units[c.unit]).region === "verse");
      node.listed = depth === 0 || headings.length > 0 || node.children.some(c => c.listed) || (!!node.label && !holdsVerses);
      if (!node.listed) { const parent = depthStack.at(-1); parent.children.splice(parent.children.indexOf(node), 1, ...node.children); }
      if (!toc.printed && (/content/i.test(u.type) || /^(contents|विषयानुक्रम|अनुक्रमणि|सूची)/i.test(norm(node.label))) &&
          u.children.some(c => c.unit && contentsTypes.has(units[c.unit]?.type)))
        toc.printed = node;
      return `<section class="part d${Math.min(depth, 4)} t-${esc(u.type)}" data-unit="${esc(uid)}" id="u-${esc(uid)}"${lang}${styleAttr}>${inner}</section>`;
    }
    const cls = t.region ?? "paragraph";
    const chips = chipsHtml(uid);
    const num = u.number && cls !== "heading" ? `<span class="num">${esc(u.number)}</span>` : "";
    const body = u.children.map(c => c.unit ? unitHtml(c.unit, depth + 1) : "").join("") + regionsHtml(u);
    const attrs = `data-unit="${esc(uid)}" id="u-${esc(uid)}"${lang}${styleAttr}`;
    if (cls === "heading") return `<h${Math.min(depth + 2, 6)} class="hd t-${esc(u.type)}" ${attrs}>${chips}${body}</h${Math.min(depth + 2, 6)}>`;
    if (cls === "figure") return `<div class="figure t-${esc(u.type)}" ${attrs}>${chips}${body}</div>`;
    if (cls === "list_item" && contentsTypes.has(u.type)) {
      tocLinks.push({ uid, label: u.label, number: u.number, text: textOf(u) });
      return `<p class="toc-entry t-${esc(u.type)}" ${attrs}>${chips}${body}</p>`;
    }
    const tag = cls === "verse" || cls === "table" ? "div" : "p";
    return `<${tag} class="${esc(cls)} t-${esc(u.type)}${num ? " numbered" : ""}" ${attrs}>${chips}${num}${body}</${tag}>`;
  }

  const contentsTypes = new Set(book.rules?.contents_types ?? []);
  for (const [name, def] of Object.entries(tl.types)) if (def.region === "list_item" && /content/i.test(name)) contentsTypes.add(name);

  function textOf(u) {
    const parts = [];
    for (const c of u.children) {
      if (c.unit && units[c.unit]) parts.push(textOf(units[c.unit]));
      else if (c.region) for (const line of regions[c.region]?.region.lines ?? []) if (line.text) parts.push(line.text);
    }
    return parts.join(" ").replace(/\s+/g, " ").trim();
  }

  const main = P.book.flows.main ?? [];
  const topIsContainer = main.map(id => units[id] && (isContainer(units[id]) || !!typeOf(units[id]).contains));
  const firstC = topIsContainer.indexOf(true), lastC = topIsContainer.lastIndexOf(true);
  let body = "";
  main.forEach((id, n) => {
    const startAt = order.length;
    body += unitHtml(id, 0);
    if (firstC < 0 || n < firstC) toc.front ??= order[startAt] ?? null;
    if (firstC >= 0 && n > lastC) toc.end ??= order[startAt] ?? null;
  });
  // Notes that are still not shown: those attached to a unit that was never drawn, and loose ones after the end.
  let rest = "";
  for (const { uid } of loose) rest += noteHtml(uid, null, " loose");
  for (const [flow, ids] of Object.entries(P.book.flows)) if (flow !== "main") for (const id of ids) rest += noteHtml(id, null, " loose");
  if (rest) body += `<section class="part leftover"><h2 class="hd">Notes not placed in the text</h2><p class="paragraph">${rest}</p></section>`;
  html = body;

  // A printed contents entry goes to the section it names, or to the page it gives.
  const nodes = [];
  const flat = list => { for (const n of list) { nodes.push(n); flat(n.children); } };
  flat(toc.children);
  const firstOnPage = new Map();
  for (const key of order) {
    const { pageIndex: pi, note } = info.get(key);
    if (!note && !firstOnPage.has(pi)) firstOnPage.set(pi, key);
  }
  const byLabel = new Map();
  for (const page of book.pages.keys()) {
    const label = book.pages[page].label;
    if (label != null && !byLabel.has(norm(noteLinks.normal(label)))) byLabel.set(norm(noteLinks.normal(label)), page);
  }
  const tocTargets = new Map();
  for (const entry of tocLinks) {
    const name = norm(entry.label ?? entry.text.replace(/[\s.…·_-]*(\p{Nd}+|[ivxlcdm]+)\s*\.?$/iu, ""));
    let target = null;
    if (name.length >= 3) {
      const hit = nodes.find(n => n.label && n.start && !n.supplied && norm(n.label) === name) ??
        nodes.find(n => n.label && n.start && (norm(n.label).startsWith(name) || name.startsWith(norm(n.label))) && norm(n.label).length >= 3);
      if (hit && hit.start !== unitStart.get(entry.uid)) target = hit.start;
    }
    if (!target) {
      // A page number at the end, after leaders or a space (not the end of a range such as 1—25).
      const page = /(?:^|[^\p{L}\p{N}—–-])\s*(?:[.·…_]{2,}\s*)?(\p{Nd}+|[ivxlcdm]+)\s*\.?$/iu.exec(entry.text)?.[1];
      if (page) {
        let pi = byLabel.get(norm(noteLinks.normal(page))) ?? byLabel.get(norm(page));
        while (pi != null && pi < book.pages.length && !firstOnPage.has(pi)) pi++;
        if (pi != null) target = firstOnPage.get(pi) ?? null;
      }
    }
    if (target) tocTargets.set(entry.uid, target);
  }

  return { html, order, info, problems, toc, tocTargets, unitStart, units, unitOfRegion, parentOf, flowOfUnit };
}

function relName(type) {
  return { readings: "readings", comments_on: "note", note: "note", translation: "translation" }[type] ?? type.replace(/_/g, " ");
}

function flowLabel(flow, u) {
  const n = u.number ? ` ${u.number}` : "";
  return ({ notes: "Note", apparatus: "Readings", translation: "Translation" }[flow] ?? flow.replace(/_/g, " ")) + n;
}
