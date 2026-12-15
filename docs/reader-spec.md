# Chāyā reader: what it does

This describes what the reader at `/v2/` lets a person do, so that a new version can be built from it from scratch.
It says nothing on purpose about how anything looks or is laid out, or how the current code is organised. Those are
the new version's to decide.

## Why it exists

Chāyā digitizes books so that every piece of text stays linked to its place on the page scan. The person using it
wants two things, in one app:

1. **Read** a digitized book as clean text, with the scan of whatever they are reading always at hand. Reading comes
   first; the scan is a constant companion, never a separate mode they have to go and find.
2. **Fix** the text while reading. OCR mistakes, unread lines and unlinked footnote markers are noticed while
   reading, so fixing must happen right there, and going back to reading must be instant.

Turning a new scanned PDF into a book (finding regions, OCR), editing structure (sections, joins), and book settings
are not part of this app yet. They stay in the older editor at `/v1/`, and the reader links to it for the same copy
of the book.

## The book file

A book is a `.chaya.pdf`: the unchanged scan PDF with one attachment, `chaya.json`. The format is documented in
[scan-test `schema/FORMAT.md`](https://github.com/shreevatsa/scan-test/blob/main/schema/FORMAT.md). The parts that
matter here:

- `pages`: one entry per scan page (or half of a split spread, via `crop`). A page has an optional printed `label`
  (page number), may be `skip`ped, and has `regions` in reading order.
- A **region** has an `id` (unique on its page), a `type`, a `box` on the scan (`[left, top, right, bottom]` as
  fractions of the page image), optional `uncertain: true` with a `note`, and `lines`.
- A **line** has its own `box` on the scan, and `text`. Missing `text` means "not read yet"; an empty string means
  read and empty. Lines carry formatting `spans` (bold, italic, small caps, superscript, subscript, underline,
  spaced) with Unicode code-point offsets, and zero-width `note_marker` spans with the printed `marker` and an
  optional `to` address of the note.
- A region's address is `"<1-based page entry>/<region id>"`, e.g. `"12/r4"`. Inside the reading, a passage is
  identified as `"<page id>#<region id>"` (page id is the page's `id`, or its 1-based position).
- `types` defines each type: `flow` (`main`, `notes`, `apparatus`, …), `lang`, and flags like `heading`, `figure`,
  `lines` (keep printed line breaks), `ignored` (on the scan, left out of reading).
- `written_by`: the address of the app version that last saved the file.

### Old files must always open

This is a hard requirement. Every `.chaya.pdf` ever written must open, and read the same, in the new app.

- Never change the meaning of existing fields. Anything new must be optional and ignorable by older apps.
- Saved files carry `written_by`. Frozen app versions under `/app/<version>/` never change, so the app that wrote a
  file always remains available. `tools/check-books.mjs FOLDER` opens books with the current app and with the frozen
  version that wrote them and compares the text; the new app should pass it (run it over `v1/` examples in CI; the
  owner runs it privately on their own books).
- The safest way to meet this is to keep using the existing book library for reading and writing files, browser
  storage, edit operations and assembling the reading order (`v1/js/chayapdf.js`, `store.js`, `book.js`,
  `assemble.js`, `inline.js`, `note-links.js`). Treat those as a library with a fixed contract. The user interface,
  and how the reading is turned into something on screen, are free.

## Where books come from: the library

The home screen lists:

- **Books in this browser.** Books are stored in the browser (Origin Private File System, the same store as `/v1/`
  and `/v2/`, so a book opened or fixed in one appears in all of them). Each shows its title and page count, opens
  on click, and can be removed after a confirmation.
- **Examples.** From `v1/examples.json` (title, blurb, URL). On the owner's private server this file is replaced by a
  longer list of private books, so the app must read the list from that path and not hard-code it.
- **Open a file.** Pick a `.chaya.pdf` from disk.

Opening a book from a URL downloads it with a progress indicator, stores it in the browser, and opens it. Opening the
same example URL again reuses the stored copy instead of downloading again (unless it has been removed).
`/v2/` remembers this in `localStorage` under the key `chaya-v2-opened`: a JSON object mapping each opened URL to the
stored book's id (the id `?local=` takes), e.g. `{"https://…/kale-1913.chaya.pdf": "<id>"}`. A new reader should read
and write that same key, so it and v2 share copies. If the id no longer opens (the book was removed), download again
and overwrite the entry. `/v1/` keeps no such map and downloads a fresh copy each time.

Errors (not a Chāyā file, an old pre-v1 file, a failed download) are shown plainly on the library screen.

### Addresses

- `?book=<URL>` opens a book from a URL (reusing the stored copy if this browser has one).
- `?local=<id>` opens a book already in this browser.
- `&at=<passage>` opens at that passage and shows its scan.
- Back/forward between the library and a book work.

Links of these shapes are already shared and bookmarked, so they must keep working.

## Reading

The book is shown as continuous, clean text in reading order, not page by page:

- Headings, paragraphs, verses (with their numbers), tables of contents, captions, and figures (shown as their crop of
  the scan) follow the book's types. Printed line breaks are kept where the type says so; elsewhere lines join,
  with end-of-line hyphens rejoined.
- Formatting from spans is shown.
- Other flows (notes, apparatus, translations) appear alongside the main text: a note marker links to its note, and
  a note links back. Notes no marker points to appear near the start of their page. On a narrow screen a marker
  opens its note right there, and tapping again closes it.
- A verse's links to its translation and notes sit at the start of the verse, not after its commentary.
- A printed table of contents links each entry to the section it names, or to the printed page.
- Where the book has a stylesheet, its printed appearance (e.g. indents, centring) can be honoured.
- Skipped pages and ignored regions are left out.

**Contents.** A list of the book's parts and their sections (by label and number), with links to the front matter, to
the printed contents if there is one, and to the end matter. Parts the book does not name are marked as untitled;
names supplied by an editor rather than printed are distinguished. The contents mark where the reader currently is.
Where there is no room, the contents are opened on demand and closed with Escape or a tap outside.

## The scan, always at hand

This is the heart of the app.

- There is always a **current passage**. It is the passage under the pointer, or, while scrolling, the one at a
  reading line about a third of the way down the text, or the one clicked, or the one a link led to.
- The current passage's **scan** is shown: the whole page image with every region's box drawn, the current one
  highlighted, and the view scrolled so the current box is in view. Its page label and its type (and "uncertain" if
  marked) are shown with it.
- **Zoom** fits the view to the width of the current passage instead of the whole page.
- **Clicking a box on the scan** goes to that passage's text. A box with no text in the reading (left out) says so.
- Following a link inside the book (to a note, a translation, a contents entry) makes its target the current
  passage, so the scan follows it.
- Moving to the **next / previous passage** is a single key (currently J / K).
- On a phone the scan is not always on screen: tapping a passage, or a Scan button, brings it up, and it can be
  dismissed.
- Page images are rendered from the PDF at a size suited to the screen and cached for nearby pages.

## What needs fixing is visible while reading

- Passages with lines not read yet, passages marked uncertain (with the note, if any), and note markers with no note
  are each marked in the reading, with a short explanation on hover.
- **Next problem** (currently N) goes to the next such place after the current passage, wrapping around; if there are
  none it says so.

## Fixing in place

Fixing is entered from the passage being read: double-click it, press E, or a Fix button. Leaving is Escape or Done.
While fixing, the reading stays where it was.

- The passage's **lines are listed one by one, each directly under its own image cut from the scan** (its line box,
  slightly padded). The page scan also highlights the line being edited.
- Each line's text is editable. Unread lines are empty with a "not read yet" hint, and the first unread line is
  focused first.
- Enter, or ↓ at the last visual line, moves to the next line; ↑ at the first moves to the previous one.
- Pasting inserts plain text with newlines turned into spaces. Input-method composition (for Indic scripts) must work
  without saving half-composed text.
- **Formatting**: select text for bold, italic, superscript, subscript, small caps, or plain (remove formatting).
  Keyboard: ⌘/Ctrl-B, I, U, `.` (superscript), `,` (subscript).
- **Note markers** are kept intact as single units while editing the text around them. Selected text of at most four
  characters can be turned into a marker. Clicking a marker opens a chooser listing the notes (passages in a non-main
  flow) on this page and the next, with the note whose number matches the marker first; hovering a choice highlights
  that note on the scan. The chooser can link, unlink, or remove the marker (it turns back into plain text).
- The passage's **type** can be changed from the book's types.
- An **uncertain** mark is shown with its note and can be cleared ("It's right now").
- Choosing another passage while fixing (clicking it, or clicking its box on the scan) switches to fixing that one.
- On leaving, the reading is rebuilt with the changes, keeping the passage where it was on screen.

### Saving and undo

- Every edit is saved in the browser as you type (debounced), with a visible "Saving…" / "Saved in this browser" /
  error status.
- Undo (⌘/Ctrl-Z outside a text field) steps back through edits; typing in one line within a second counts as one
  step. Up to about 200 steps.
- **Save .chaya.pdf** downloads the book with the fixes, as the original PDF plus updated `chaya.json`, with
  `written_by` set to this app's address. The file name is made from the title.
- **Open in v1** opens the same stored copy in the older editor, for structure, processing and settings.

## Keyboard summary (current choices, may be changed)

J / K next / previous passage · N next problem · E fix · Z zoom · Escape done · ⌘Z undo.

## Known wishes not yet built

These are not required for the rebuild, but the design should leave room for them:

- Processing inside this app: upload a scanned PDF, find regions, read text with OCR, review.
- Structure editing while reading (sections, joining a passage that continues on the next page).
- A "save with this version" action that rewrites an old file with the current `written_by`.
- Separating printed layout from interpretation in the format (later).

## Deployment

Plain static files, no build step, served by Cloudflare Pages from this repository at `chaya.shreevatsa.net`. The
owner's private server also serves this repository's folders, so paths must be relative (e.g. `../v1/examples.json`).
Never put private book names in this repository.
