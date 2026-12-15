// Scan checks are derived from the visible reading and never written into the book.
import { UNCLASSIFIED, hasReadingContent } from "./chaya-book.js?v=20261128-note-lines";

export const typeLabel = type => type === "?" ? "Needs a type" : type[0].toUpperCase() + type.slice(1).replaceAll("_", " ");

export const compareScanBoxes = (a, b) => a[1] - b[1] || a[0] - b[0];

export function existingProposedType(region, types) {
  const name = region.proposed;
  if (!name || !types) return;
  if (Object.hasOwn(types, name)) return name;
  const fold = value => value.normalize("NFC").toLowerCase();
  const key = fold(name);
  const matches = Object.keys(types).filter(type => fold(type) === key);
  if (matches.length === 1) return matches[0];
}

export function areaTitle(region, types) {
  const existing = existingProposedType(region, types);
  if (existing) return `Suggested type: ${typeLabel(existing)}`;
  return region.proposed ? `May be a new type: ${region.proposed.replaceAll("_", " ")}` : "Needs a type";
}

export function pageCaption(page) {
  const scan = `PDF page ${page.pdf_page}`;
  return page.label == null || page.label === "" ? scan : `p. ${page.label} · ${scan}`;
}
// A box is [left, top, right, bottom] in fractions of the scan, with some area.
export const usableBox = box => Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) &&
  box.every(value => value >= 0 && value <= 1) && box[0] < box[2] && box[1] < box[3];

// Text that cannot be shown on its scan: a region with a reading but no usable box, and a line that a link
// names by itself (an apparatus reading for a verse) with no box of its own, whose crop is then the whole region.
export function boxChecksFor(index, page, region, type) {
  if (region.type === "?" || region.ignored || type.ignored || !hasReadingContent(region, type)) return [];
  const address = `${index + 1}/${region.id}`;
  if (!usableBox(region.box)) return [{ kind: "nobox", address, title: "This text has no box on the scan" }];
  const named = new Set((region.links ?? []).map(link => link.line).filter(Number.isInteger));
  const missing = [...named].sort((a, b) => a - b).filter(line => region.lines?.[line] && !usableBox(region.lines[line].box));
  if (!missing.length) return [];
  const which = missing.length === 1 ? `Line ${missing[0] + 1} has` : `${missing.length} linked lines have`;
  return [{ kind: "linebox", address, lines: missing, title: `${which} no box; its crop is the whole region` }];
}

// The places in a book whose text has no box, for the export dialog and for tools.
export function unboxedText(book) {
  return book.pages.flatMap((page, index) => page.skip ? [] : (page.regions ?? []).flatMap(region =>
    boxChecksFor(index, page, region, book.types[region.type] ?? {})));
}

export function checksFor(book) {
  const available = new Map(), notes = [], sources = [], checks = book.pages.map(() => []);
  for (const [index, page] of book.pages.entries()) {
    if (page.skip) continue;
    for (const region of page.regions ?? []) {
      const address = `${index + 1}/${region.id}`, type = book.types[region.type] ?? {};
      if (region.ignored || type.ignored) continue;
      if (region.type === UNCLASSIFIED || region.type === "?" || region.proposed) checks[index].push({ kind: "type", address, title: areaTitle(region, book.types) });
      available.set(address, type);
      if (type.flow === "notes") notes.push({ index, address });
      checks[index].push(...boxChecksFor(index, page, region, type));
      if (region.uncertain) checks[index].push({ kind: "uncertain", address, title: "The reading is uncertain" });
      if (region.type !== "?" && !type.figure && !region.lines?.length)
        checks[index].push({ kind: "unread", address, title: "This region has no reading yet" });
      for (const [line, piece] of (region.lines ?? []).entries()) {
        if (piece.text == null) checks[index].push({ kind: "unread", address, line, title: `Line ${line + 1} has no reading yet` });
        for (const [span, marker] of (piece.spans ?? []).entries()) if (marker.kind === "note_marker")
          sources.push({ index, address, line, span, marker });
      }
    }
  }
  const linked = new Set();
  for (const { index, address, line, span, marker } of sources) {
    if (available.has(marker.to) || (marker.to && Object.hasOwn(book.containers ?? {}, marker.to))) linked.add(marker.to);
    else checks[index].push({ kind: "marker", address, line, span, title: `Note marker ${marker.marker} has no note` });
  }
  for (const { index, address } of notes) if (!linked.has(address))
    checks[index].push({ kind: "note", address, title: "No marker points to this note" });
  return checks;
}
