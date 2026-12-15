// The book library shared with /v1/ and /v2/: reading and writing .chaya.pdf files, browser storage, edit operations
// and assembling the reading order. v3 treats these as a fixed contract and only builds its interface on top.
// The query string matches the one the library uses between its own modules, so each module loads once.
const Q = "?v=20261128-note-lines";
const L = "../../v1/js/";

export const { readBook, writeBook } = await import(`${L}chayapdf.js${Q}`);
export const store = await import(`${L}store.js${Q}`);
export const ops = await import(`${L}book.js${Q}`);
export const inline = await import(`${L}inline.js${Q}`);
export const noteLinks = await import(`${L}note-links.js${Q}`);
export const style = await import(`${L}style.js${Q}`);

export const SITE = "https://chaya.shreevatsa.net";
// The address saved into books written here.
export const WRITTEN_BY = `${SITE}/v3/`;
// Where books in the older, pre-v1 format still open.
export const PREVIOUS_APP = "https://shreevatsa.github.io/scan-test/versions/0.4/";
