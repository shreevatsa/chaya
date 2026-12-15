# Chāyā v3

The reader built from scratch from [docs/reader-spec.md](../docs/reader-spec.md): the scan on the left, the reading on
the right, as in a facing-page edition, with notes in the margin and fixing done in place.

Plain static files, no build step. It uses the v1 book library as a fixed data layer (`../v1/js/chayapdf.js`,
`store.js`, `book.js`, `inline.js`, `note-links.js`, `style.js`, through `js/lib.js`), so it opens every v1 book and shares
browser storage with v1 and v2 (and v2's record of which URL was stored as which book). Books it saves carry
`written_by: https://chaya.shreevatsa.net/v3/`.

- `js/app.js`: the library, addresses (`?book=`, `?local=`, `&at=`), and the open book: current passage, keys, saving, undo.
- `js/read.js`: the reading built from the assembled book: passages, notes, links, problems, contents.
- `js/scan.js`: the scan view. `js/images.js`: page images rendered from the PDF and cached.
- `js/fix.js`: fixing a passage in place.

Tests: `node --test v3/test/*.test.mjs`. To try it locally, serve the repository root (`python3 -m http.server`) and open
`/v3/`.
