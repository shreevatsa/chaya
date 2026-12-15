// List the text in Chaya books that has no box on its scan.
//
//   node webapp/tools/unboxed.mjs BOOK.chaya.pdf … [BOOK.migration.json …]
//
// For a .chaya.pdf (or a chaya.json): each region with a reading and no usable box, and each line that a link names
// on its own (an apparatus reading) with no box of its own. For a migration report: the areas the migration could
// not place (its "unplaceable" list), which stay only in the book's .work.zip sidecar.
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { readBook } from "../js/chayapdf.js";
import { unboxedText } from "../js/bookchecks.js";

const describe = (book, item) => {
  const [index, id] = item.address.split("/"), page = book.pages[index - 1], region = page.regions.find(r => r.id === id);
  const where = `PDF page ${page.pdf_page}${page.label != null ? `, p. ${page.label}` : ""}`;
  const lines = item.lines ? ` lines ${item.lines.map(n => n + 1).join(",")}` : "";
  const text = (item.lines ? item.lines.map(n => region.lines[n]?.text) : (region.lines ?? []).map(l => l.text))
    .filter(Boolean).join(" / ").slice(0, 70);
  return `${item.address}\t${item.kind}\t${region.type}${lines}\t${where}\t${text}`;
};

let total = 0;
for (const path of process.argv.slice(2)) {
  const bytes = new Uint8Array(await readFile(path));
  if (path.endsWith(".migration.json")) {
    const report = JSON.parse(new TextDecoder().decode(bytes));
    for (const area of report.unplaceable ?? [])
      console.log(`${basename(path)}\tpage ${area.page}\t${area.kind}\t${typeof area.id === "string" ? area.id : JSON.stringify(area.id)}`);
    total += report.unplaceable?.length ?? 0;
    continue;
  }
  const book = path.endsWith(".json") ? JSON.parse(new TextDecoder().decode(bytes)) : (await readBook(bytes)).data;
  if (!book) { console.error(`${path}: no Chaya book inside`); continue; }
  const found = unboxedText(book);
  for (const item of found) console.log(`${basename(path)}\t${describe(book, item)}`);
  total += found.length;
}
console.error(`${total} place(s) without a box.`);
