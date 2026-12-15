Scan companion.

Serving at https://chaya.shreevatsa.net/

`make` builds the original OCR application at `/`, the archived split-chunk
experiment, and both Bookchop interfaces. All snapshots and experiments are
listed at [versions/index.html](versions/index.html).

See [versions/README.md](versions/README.md) for the application paths, file
formats, build instructions, and browser checks. The former `/bookchop/` listing
and root-level prototypes have moved under `/versions/`.

After building, serve the repository with `python3 -m http.server` and open
http://localhost:8000/versions/. The Bookchop pages require an internet connection
for PDF.js, JSZip, and optional AI services.

The original OCR application before this integration is preserved on branch
`v2024.04`, alongside the earlier stable versions listed at `/versions/`.

An experimental successor, Chāyā v1, is served at https://chaya.shreevatsa.net/v1/ from [v1/](v1/README.md).
It needs no build. Its history was imported from `webapp/` in
[shreevatsa/scan-test](https://github.com/shreevatsa/scan-test), which keeps the OCR experiments and the format spec.

A reader-first prototype, v2, is at https://chaya.shreevatsa.net/v2/ (see [v2/README.md](v2/README.md)).
v3, at https://chaya.shreevatsa.net/v3/, is a fresh build of the reader from its written description,
[docs/reader-spec.md](docs/reader-spec.md) (see [v3/README.md](v3/README.md)).

## Frozen versions: books keep opening

Each release of the app is copied to `app/<version>/` and served at `https://chaya.shreevatsa.net/app/<version>/`.
A frozen folder never changes, and `node tools/frozen.mjs --check` (run in CI) fails if any of its files do. A book saved
by an app records that app's address in `chaya.json` as `written_by`, so every `.chaya.pdf` names a copy of the app
known to open it. Shared libraries live in version-named folders under `vendor/`.

- Freeze the current v1: `tools/freeze.sh 2026.12.15`, then commit `app/<version>/` and `app/FROZEN.json`.
- Check books against the current app: `node tools/check-books.mjs FOLDER …`. Each book must open, every piece of
  text must have a box, and its plain text and reading must match what the version that wrote it produces (for books
  without `written_by`, the earliest frozen version). Run it locally on any folder of books, including private ones.
  Nothing is uploaded or written.
