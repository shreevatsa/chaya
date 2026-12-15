import { test } from "node:test";
import assert from "node:assert/strict";
import { areaTitle, checksFor, existingProposedType, pageCaption, unboxedText, usableBox } from "../js/bookchecks.js";
import { unboxedSummary } from "../js/book-export.js";

const B = [0.1, 0.1, 0.9, 0.2];

test("checks resolve against the live book while skipped and ignored regions stay out", () => {
  const book = { types: { paragraph: {}, footnote: { flow: "notes" }, stamp: { ignored: true },
    figure: { figure: true } }, pages: [
    { regions: [
      { id: "a", box: B, type: "?", proposed: "caption" },
      { id: "b", box: B, type: "paragraph", uncertain: true, lines: [{}, { text: "", spans: [
        { kind: "note_marker", marker: "1", to: "2/n" },
        { kind: "note_marker", marker: "2", to: "3/n" },
      ] }] },
      { id: "c", box: B, type: "stamp", lines: [{}] },
      { id: "d", box: B, type: "?", ignored: true },
      { id: "e", box: B, type: "paragraph", lines: [] },
      { id: "f", box: B, type: "figure" },
    ] },
    { regions: [{ id: "n", box: B, type: "footnote", lines: [{ text: "A note" }] }, { id: "u", box: B, type: "footnote" }] },
    { skip: true, regions: [{ id: "n", box: B, type: "footnote" }] },
  ] };
  const results = checksFor(book);
  assert.deepEqual(results[0].map(({ kind, address, line }) => [kind, address, line]),
    [["type", "1/a", undefined], ["uncertain", "1/b", undefined], ["unread", "1/b", 0],
      ["unread", "1/e", undefined], ["marker", "1/b", 1]]);
  assert.deepEqual(results[1].map(({ kind, address }) => [kind, address]), [["unread", "2/u"], ["note", "2/u"]]);
  assert.deepEqual(results[2], []);
});

test("book view labels use printed page numbers and plain type decisions", () => {
  assert.equal(pageCaption({ label: "137", pdf_page: 139 }), "p. 137 · PDF page 139");
  assert.equal(pageCaption({ pdf_page: 8 }), "PDF page 8");
  assert.equal(areaTitle({}), "Needs a type");
  assert.equal(areaTitle({ proposed: "ownership_stamp" }), "May be a new type: ownership stamp");
});

test("a repeated proposal suggests the type as soon as it exists in the book", () => {
  const region = { id: "b", type: "?", proposed: "byline" };
  const pages = [{ regions: [region] }];
  assert.equal(checksFor({ types: {}, pages })[0][0].title, "May be a new type: byline");
  const types = { byline: {} };
  assert.equal(existingProposedType(region, types), "byline");
  assert.equal(checksFor({ types, pages })[0][0].title, "Suggested type: Byline");
  assert.equal(region.type, "?");
  assert.equal(existingProposedType({ proposed: "Byline" }, types), "byline");
  assert.equal(existingProposedType({ proposed: "BYLINE" }, { Byline: {}, byline: {} }), undefined);
});

test("text with no box on its scan is flagged; linked lines without their own box too", () => {
  const box = [0.1, 0.1, 0.9, 0.5];
  const book = { types: { verse: { lines: true }, apparatus_entry: { flow: "apparatus" }, stamp: { ignored: true },
    figure: { figure: true } }, pages: [
    { pdf_page: 3, label: "1", regions: [
      { id: "v", type: "verse", box, lines: [{ text: "A verse", box }] },
      { id: "a", type: "apparatus_entry", box, lines: [{ text: "1 a reading", box }, { text: "2 another" }, { text: "3 third" }],
        links: [{ type: "readings", line: 0, to: "1/v" }, { type: "readings", line: 1, to: "1/v" }, { type: "readings", to: "1/v" }] },
      { id: "n", type: "verse", lines: [{ text: "No box at all" }] },
      { id: "z", type: "verse", box: [0.5, 0.5, 0.5, 0.6], lines: [{ text: "A box of no width" }] },
      { id: "f", type: "figure" },
      { id: "s", type: "stamp", lines: [{ text: "Library" }] },
      { id: "i", type: "verse", ignored: true, lines: [{ text: "Left out" }] },
      { id: "q", type: "?" },
      { id: "e", type: "verse", lines: [] },
    ] },
    { skip: true, regions: [{ id: "n", type: "verse", lines: [{ text: "Skipped" }] }] },
  ] };
  const found = unboxedText(book).map(({ kind, address, lines }) => [kind, address, lines]);
  assert.deepEqual(found, [["linebox", "1/a", [1]], ["nobox", "1/n", undefined], ["nobox", "1/z", undefined], ["nobox", "1/f", undefined]]);
  const checks = checksFor(book)[0].filter(item => ["nobox", "linebox"].includes(item.kind));
  assert.deepEqual(checks.map(item => item.title), ["Line 2 has no box; its crop is the whole region",
    "This text has no box on the scan", "This text has no box on the scan", "This text has no box on the scan"]);
  assert.equal(unboxedSummary(book), "This book has 3 regions of text with no box on the scan and 1 linked line " +
    "with no box of its own, cropped as the whole region (1/a, 1/n, 1/z, 1/f).");
  assert.equal(unboxedSummary({ types: {}, pages: [] }), null);
});

test("a usable box is four fractions with some area", () => {
  assert.ok(usableBox([0, 0, 1, 1]));
  for (const box of [undefined, [], [0, 0, 1], [0, 0, 1, NaN], [0.2, 0, 0.1, 1], [0, 0.3, 1, 0.3], [-0.1, 0, 1, 1], [0, 0, 1, 1.2], [0, 0, 1, "1"]])
    assert.ok(!usableBox(box), JSON.stringify(box));
});
