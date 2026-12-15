# Chaya v2 (prototype)

Reader-first: the book's clean text, with the scan of whatever you are reading always beside it.
Served at https://chaya.shreevatsa.net/v2/.

- The scan pane follows the passage under the pointer, or the one at the reading line as you scroll, and marks its
  box on the page. Click a box on the scan to go to its text. J / K step through passages, Z zooms to the passage.
- On a phone the scan is a sheet at the bottom: tap a passage or the Scan button.
- **Fix in place**: double-click a passage (or press E, or Fix). Its lines appear in the scan pane, each under its
  own image from the scan; edit the text (note markers and formatting are kept), change the type, or clear an
  "uncertain" mark. Enter or ↑ ↓ move between lines; Escape or Done goes back to reading. Edits save in the browser
  as you type; Ctrl/⌘-Z (outside a line) undoes; **Save .chaya.pdf** downloads the book.
- Select text in a line for a toolbar: bold, italic, superscript, subscript, small caps, plain, or **Marker** (turns
  the selected number or sign into a note marker). ⌘B, ⌘I, ⌘U, ⌘. and ⌘, work too. Click a marker to link it to a note:
  the notes on its page and the next are listed, the one with the marker's number first; or unlink or remove it.
- The reading marks what needs fixing: lines not read yet (wavy underline), passages marked uncertain (dotted), and
  note markers with no note (red). N goes to the next one.
- It reuses v1's book model, reader and browser storage (`../v1/js/`), so books opened or edited
  in v1 show up here, and **Edit in v1** opens the same copy there.
