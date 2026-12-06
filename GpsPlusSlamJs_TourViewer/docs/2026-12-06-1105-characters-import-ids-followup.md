# Characters panel: an imported character's ids: follow-up

The editor stores a character's pose sheet without its metadata, so the
same library character can sit in a tour under two picture ids: the one
of the stripped sheet, and the one of the sheet as it came, which a tour
saved by an earlier version holds (`tourPictureIds` in
`src/editor/tour-files.ts`). The characters panel
(`src/editor/characters-panel.ts`) learns both before it matches a
library character to the tour (`learnSheets`).

## An imported character is added before its ids are learnt

- **Status: open.**
- **What:** `importCharacter` saves the character to the library and
  calls `addToTour` at once, without `learnSheets([rec])` first, as the
  make path does (`await learnSheets([made])` before its add). The add
  then writes the one id it minted, and `learnSheets` skips an entry
  that already holds an array, so no later look re-reads that
  character: only a reload does.
- **Why it matters:** the panel matches a library character to the
  tour by these ids. If the open tour already holds that character under
  its other id (a tour saved by an earlier version), the panel does not
  know it for as long as the page is open: no relist repairs it, not
  even the import's own. Small: it needs the same character imported
  into a tour that already has it.
- **How to close it:** call `learnSheets([rec])` after the save, and add
  through `inTourAs(rec.libraryId) ?? addToTour(...)`, the same order as
  the make path.
- **Tests:** in `characters-panel.test.ts`, a tour holding a character
  under its raw sheet id, the same character imported: after the
  import's own relist has run, the panel knows both ids and the
  character was not declared a second time.
