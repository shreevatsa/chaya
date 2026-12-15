# Chaya v2 (prototype)

Reader-first: the book's clean text, with the scan of whatever you are reading always beside it.
Served at https://chaya.shreevatsa.net/v2/.

- The scan pane follows the passage under the pointer, or the one at the reading line as you scroll, and marks its
  box on the page. Click a box on the scan to go to its text. J / K step through passages, Z zooms to the passage.
- On a phone the scan is a sheet at the bottom: tap a passage or the Scan button.
- Read-only for now. It reuses v1's book model, reader and browser storage (`../v1/js/`), so books opened or edited
  in v1 show up here, and **Edit in v1** opens the same copy there.
