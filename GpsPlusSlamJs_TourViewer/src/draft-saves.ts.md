# draft-saves.ts

## Purpose

Which save has a draft's record: the mark both pages' drafts put on it, and
what an open does with a marked one. Shared by the phone (`creator-draft.ts`)
and the desktop editor (`editor/editor-draft.ts`).

## The rule

- Every tour file names the saves that led to it (`TourManifest.saves`): each
  save writes the list of the file it started from and one new id
  (`finish-rebuild.ts`).
- A save that was handed over marks the records its file carries with its id.
  It clears nothing: the download may never arrive.
- An open of a file whose list holds the mark removes the record: its work is in
  that file, or was changed after it. A mark the list lacks means that the file
  is from before the save, or of another branch: the record is offered like
  unsaved work. So is an unmarked one.
- Of a marked settings record its `waits` stay: what the file that was open could
  not show is not in the save (`unoffered-settings.ts`).

## Public API

- `SaveMark` - `savedIn?`, the field of a record that holds the mark.
- `markedIn(record, saves)` - the record with the newest of `saves` as its mark.
  The same record when one of them has it already (so the mark stays the
  oldest save of this branch), or when there is none.
- `isSavedIn(record, saves)` - whether its mark is among them. False for
  anything that is no marked record.
- `markDraftEntry(store, id, saves)` - marks the record of an entry
  (`draftEntryOf`) that the file of `saves` carries; which ones, the page says.
  Nothing for an entry without a record, or with one that does not read.
- `holdsUnsavedFile(store, id)` - whether the draft keeps a brought file that no
  save has.
- `mapCodes(codes, change)` - the codes of the one codes record, each changed or
  (null) left out.
- `dropSaved(store, saves?)` - the open's part, before the draft is read. Rejects
  when the folder cannot be listed.

## Where the mark stands

- An item, a brought file and the settings: a field of the record's JSON. A
  tombstone: its whole content. The readers of the records ignore the field.
- The codes share one record: a mark per code.
- The desktop's files share one list (`assets`): a mark per entry, which
  `editor-draft.ts` writes and reads itself.
- An AR visit has none: no file has it.

## Invariants & assumptions

- **A new version has no mark.** A write replaces the record and its mark in one
  file, so no crash leaves a new version marked as saved.
- **A failure only offers too often.** A mark that did not land leaves an
  unmarked record; one that cannot be read stays for the draft's own read to
  report.
- **At most 2000 saves are named** (`ar/tour-manifest`). A record whose save has
  left the list is offered again where the file changed it since.

## Example

```ts
// a save was handed over, `file` as a reader sees it
await markDraftEntry(store, "a", file.saves ?? []);
// the next open
await dropSaved(store, opened.saves);
```

## Tests

`draft-saves.test.ts`: the module, and the rule on both pages.
`draft-while-saving.property.test.ts`: any steps around a save, then any of the
tour's files.
