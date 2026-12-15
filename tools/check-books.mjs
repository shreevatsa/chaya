// Check that Chaya books still open, and read the same, in the current app.
//
//   node tools/check-books.mjs FOLDER_OR_FILE … [--app v1]
//
// Every .chaya.pdf found (folders are searched recursively) is opened with the current app (--app, default v1) and
// with the frozen version that wrote it: its "written_by" (https://chaya.shreevatsa.net/app/<version>/), or for a book
// written before versions were frozen, or by an unfrozen app, the earliest frozen version. The two apps' plain text
// and reading HTML must match, and every piece of text must have a box on its scan.
//
// The books never leave this machine and nothing is written. Run it on private books locally; only the public
// examples belong in the repository or CI.
import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2);
const appIndex = args.indexOf("--app");
const current = appIndex >= 0 ? args.splice(appIndex, 2)[1] : "v1";
if (!args.length) { console.error("Usage: node tools/check-books.mjs FOLDER_OR_FILE … [--app v1]"); process.exit(2); }

const frozen = Object.keys(JSON.parse(await readFile(join(root, "app/FROZEN.json"), "utf8")))
  .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
const apps = new Map();
async function app(dir) {
  if (!apps.has(dir)) {
    const base = new URL(`../${dir}/js/`, import.meta.url);
    const [pdf, book, reader, checks] = await Promise.all(["chayapdf.js", "book.js", "reader.js", "bookchecks.js"]
      .map(file => import(new URL(file, base))));
    apps.set(dir, { name: dir, readBook: pdf.readBook, assemble: book.assemble, bookText: reader.bookText,
      bookHtml: reader.bookHtml, unboxedText: checks.unboxedText });
  }
  return apps.get(dir);
}

function baselineOf(book) {
  const version = /\/app\/([0-9.]+)\/?$/.exec(book.written_by ?? "")?.[1];
  if (version && frozen.includes(version)) return { dir: `app/${version}`, why: "written_by" };
  if (version) return { dir: null, why: `written by app ${version}, which is not frozen here` };
  return { dir: `app/${frozen[0]}`, why: book.written_by ? `unfrozen writer ${book.written_by}` : "no written_by" };
}

async function* books(path) {
  const info = await stat(path);
  if (info.isFile()) { yield path; return; }
  for (const entry of (await readdir(path, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = join(path, entry.name);
    if (entry.isDirectory()) yield* books(full);
    else if (entry.name.endsWith(".chaya.pdf")) yield full;
  }
}

function firstDifference(a, b) {
  const x = a.split("\n"), y = b.split("\n");
  for (let i = 0; i < Math.max(x.length, y.length); i++)
    if (x[i] !== y[i]) return `line ${i + 1}:\n      was: ${(x[i] ?? "(none)").slice(0, 160)}\n      now: ${(y[i] ?? "(none)").slice(0, 160)}`;
  return "";
}

async function reading(appMod, bytes) {
  const { data: book } = await appMod.readBook(bytes);
  if (!book) throw new Error("no Chaya book inside this PDF");
  const P = appMod.assemble(book);
  return { book, text: appMod.bookText(P), html: appMod.bookHtml(P, { plain: true }) };
}

const now = await app(current);
let checked = 0, failed = 0;
for (const arg of args) for await (const path of books(arg)) {
  checked++;
  const name = relative(process.cwd(), path), problems = [];
  let summary = "";
  try {
    const bytes = new Uint8Array(await readFile(path));
    const after = await reading(now, bytes);
    const { book } = after;
    const regions = book.pages.reduce((n, page) => n + (page.regions?.length ?? 0), 0);
    summary = `${book.pages.length} pages, ${regions} regions`;
    if (book.chaya !== 1 || typeof book.title !== "string" || !Array.isArray(book.pages)) problems.push("not a valid Chaya 1 book");
    const unboxed = now.unboxedText?.(book) ?? [];
    if (unboxed.length) problems.push(`${unboxed.length} pieces of text with no box (node v1/tools/unboxed.mjs lists them)`);
    // Text on the scans that never reaches the reading (regions in no flow, say): compare letters, ignoring spacing.
    const letters = text => (text.match(/[\p{L}\p{M}\p{N}]/gu) ?? []).length;
    const onScans = book.pages.reduce((n, page) => page.skip ? n : n + (page.regions ?? []).reduce((m, region) =>
      region.ignored || book.types[region.type]?.ignored ? m : m + letters((region.lines ?? []).map(line => line.text ?? "").join(" ")), 0), 0);
    const read = letters(after.text);
    if (onScans > 1000 && read < 0.5 * onScans)
      problems.push(`the reading shows only ${Math.round(100 * read / onScans)}% of the text on the scans (regions in no flow?)`);
    // Lines on the scans with no transcription yet (a layout-only book reads as nearly empty).
    let lines = 0, unread = 0;
    for (const page of book.pages) if (!page.skip) for (const region of page.regions ?? []) {
      const type = book.types[region.type] ?? {};
      if (region.ignored || type.ignored || type.figure) continue;
      for (const line of region.lines ?? []) { lines++; if (line.text == null) unread++; }
    }
    if (lines && unread > 0.2 * lines) problems.push(`${unread} of ${lines} lines (${Math.round(100 * unread / lines)}%) have no text yet`);
    const base = baselineOf(book);
    summary += `; compared with ${base.dir ?? "nothing"} (${base.why})`;
    if (!base.dir) problems.push(base.why);
    else if (base.dir !== current) {
      const before = await reading(await app(base.dir), bytes);
      if (before.text !== after.text) problems.push(`plain text differs at ${firstDifference(before.text, after.text)}`);
      if (before.html !== after.html) problems.push(`reading HTML differs at ${firstDifference(before.html.replaceAll("><", ">\n<"), after.html.replaceAll("><", ">\n<"))}`);
    }
  } catch (error) { problems.push(`could not open: ${error.message}`); }
  if (problems.length) failed++;
  console.log(`${problems.length ? "FAIL" : "ok  "} ${name}${summary ? ` (${summary})` : ""}`);
  for (const problem of problems) console.log(`     ${problem}`);
}
console.log(`\n${checked} books checked with ${current}: ${checked - failed} ok, ${failed} failed.`);
process.exit(failed || !checked ? 1 : 0);
