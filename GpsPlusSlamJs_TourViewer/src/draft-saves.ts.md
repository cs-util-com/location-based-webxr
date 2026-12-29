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

## One settings record per file

- The settings record holds the tour's name, details and stations' changes
  whole, and every file of a tour opens the same draft. An edit over an older
  copy must not replace the unsaved settings of a newer one. So a record names
  its `base`: the newest save of the file it was made over, absent when that
  file named none.
- **An open** puts one record in front, in `SETTINGS_KEY`: the one with the
  newest base among those made over this file or over one it came from. A record
  without a base (also one of an older version of the app) is older than all
  others and belongs to every file: files name their saves only since they were
  saved with an id.
- Every other record stands aside, in `settings:<base>`. It is not offered,
  merged or named, and comes in front at the open of its own file or a later one.
- The pages read, write, mark and reject `SETTINGS_KEY` alone. An edit over the
  opened file, or a Restore, replaces the record in front with one of this file.
- A record that an earlier file left behind comes up once the newer one is saved
  or deleted. It is work that nobody answered yet.
- A brought file that any record names is kept, also when a save has it. "Delete
  it" on the desktop leaves the files a record set aside names, but for those the
  opened file has itself. On the phone no such record names a brought file: a
  story takes an item only once the opened file has it.
- Known limits:
  - A record made over a file is offered only over that file and those that came
    from it. Where that file is given up, its record waits unseen.
  - Files that name no save share one record.
  - A change typed again over a newer file and saved there does not end the
    record of the older file. That one is offered once the other device changed
    the same thing since.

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
- `dropSaved(store, saves?)` - the open's part, before the draft is read: what
  the named saves have goes, and the settings record of this file comes in front.
  Gives the records' texts (`SettingsTexts`: `front` and `waiting`), or undefined
  when a record could not be read or moved: the one in front may then be another
  file's, and the page must neither offer nor replace it. Rejects when the folder
  cannot be listed.
- `namesId(texts, id)` - whether a record in such a text names an id.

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

- **A crash while the records change places loses none.** One is written to its
  new place before it leaves the old one. Where both are left, the one in front
  counts.
- **A rejection is of the record in front.** When another one takes its place,
  the rejected record goes first, then its entry in the meta.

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
