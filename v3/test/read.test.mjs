// The reading v3 builds from a small book: every passage once, in order; notes beside their markers; what needs
// fixing; the contents; and a printed contents entry linked to its section.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ops } from "../js/lib.js";
import { buildReading } from "../js/read.js";

const line = (text, box, extra = {}) => ({ ...(text === undefined ? {} : { text }), box, ...extra });
const book = {
  chaya: 1, title: "A small book",
  types: {
    section: { contains: ["heading", "paragraph", "verse", "contents_entry"] },
    heading: { heading: true, lines: true }, paragraph: {}, verse: { lines: true }, contents_entry: {},
    footnote: { flow: "notes" }, running_header: { ignored: true },
  },
  flows: { main: "Text", notes: "Footnotes" },
  rules: { contents_types: ["contents_entry"] },
  containers: { c0: { type: "section", label: "Contents" }, c1: { type: "section", label: "The first part" }, c2: { type: "section", label: "Made-up name" } },
  pages: [
    { pdf_page: 1, label: "1", regions: [
      { id: "r0", type: "contents_entry", box: [0.1, 0.02, 0.9, 0.04], in: ["c0"], lines: [line("The first part", [0.1, 0.02, 0.9, 0.04])] },
      { id: "r1", type: "running_header", box: [0.1, 0.05, 0.9, 0.08], lines: [line("HEADER", [0.1, 0.05, 0.9, 0.08])] },
      { id: "r2", type: "heading", box: [0.1, 0.1, 0.9, 0.15], in: ["c1"], lines: [line("THE FIRST PART", [0.1, 0.1, 0.9, 0.15])] },
      { id: "r3", type: "paragraph", box: [0.1, 0.2, 0.9, 0.4], in: ["c1"], continues: true, lines: [
        line("A first line that ends in a hyph-", [0.1, 0.2, 0.9, 0.25]),
        line("enated word and a marker", [0.1, 0.25, 0.9, 0.3], { spans: [{ start: 24, end: 24, kind: "note_marker", marker: "1", to: "1/r5" }] }),
        line(undefined, [0.1, 0.3, 0.9, 0.35]),
      ] },
      { id: "r4", type: "verse", box: [0.1, 0.45, 0.9, 0.6], in: ["c1"], number: "1", uncertain: true, note: "smudged", lines: [
        line("A verse line", [0.1, 0.45, 0.9, 0.5]), line("", [0.1, 0.5, 0.2, 0.52]), line("and its second line", [0.1, 0.52, 0.9, 0.6], { spans: [{ start: 4, end: 7, kind: "italic" }, { start: 19, end: 19, kind: "note_marker", marker: "2" }] }),
      ] },
      { id: "r5", type: "footnote", box: [0.1, 0.9, 0.9, 0.95], lines: [line("1 The note.", [0.1, 0.9, 0.9, 0.95])] },
    ] },
    { pdf_page: 2, label: "2", regions: [
      { id: "r1", type: "paragraph", box: [0.1, 0.1, 0.9, 0.2], in: ["c1"], lines: [line("goes on here.", [0.1, 0.1, 0.9, 0.2])] },
      { id: "r2", type: "paragraph", box: [0.1, 0.3, 0.9, 0.4], in: ["c2"], lines: [line("A section with no printed name.", [0.1, 0.3, 0.9, 0.4])] },
      { id: "r3", type: "footnote", box: [0.1, 0.9, 0.9, 0.95], lines: [line("A note nothing points to.", [0.1, 0.9, 0.9, 0.95])] },
    ] },
  ],
};

const R = buildReading(ops.assemble(book), book);
const text = R.html.replace(/<[^>]+>/g, "");

test("every passage once, in reading order, without the running header", () => {
  assert.deepEqual(R.order.filter(k => !R.info.get(k).note), ["1#r0", "1#r2", "1#r3", "2#r1", "1#r4", "2#r2"]);
  assert.equal(new Set(R.order).size, R.order.length);
  assert.ok(!R.info.has("1#r1"));
  assert.ok(!text.includes("HEADER"));
  for (const key of ["1#r5", "2#r3"]) assert.ok(R.info.get(key).note, `${key} is a note`);
});

test("lines join, hyphens rejoin, verses keep their lines, empty lines vanish", () => {
  assert.match(text, /hyphenated word and a marker/);
  assert.match(R.html, /A verse line<br>and <i>its<\/i> second line/);
});

test("a note stands beside its marker; a note nothing points to stands at the start of its page", () => {
  const marker = R.html.indexOf('href="#u:'), note = R.html.indexOf('data-p="1#r5"');
  assert.ok(marker > 0 && note > marker && note - marker < 400);
  assert.ok(R.html.indexOf('data-p="2#r3"') < R.html.indexOf('data-p="2#r1"'));
});

test("what needs fixing", () => {
  const kinds = R.problems.map(p => `${p.p} ${p.kind}`);
  assert.deepEqual(kinds.sort(), ["1#r3 unread", "1#r4 marker", "1#r4 uncertain"].sort());
  assert.match(R.problems.find(p => p.kind === "uncertain").text, /smudged/);
});

test("contents: printed and supplied names, and the printed contents linked", () => {
  const labels = R.toc.children.map(n => [n.label, n.supplied]);
  assert.deepEqual(labels, [["Contents", true], ["The first part", false], ["Made-up name", true]]);
  assert.equal(R.tocTargets.get([...R.tocTargets.keys()][0]), "1#r2");
});
