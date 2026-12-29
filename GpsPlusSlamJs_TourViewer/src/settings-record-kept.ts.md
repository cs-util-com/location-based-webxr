# settings-record-kept.ts

## Purpose

One rule for both pages' drafts on what of a stored settings record
(`TourSettingsRecord`) stays on the disk whatever the opened file is and
whatever the creator answers. The record is one file for the whole tour, and
every file of the tour opens it, an older one too: that one lacks stations,
pictures and characters the record is about.

## Public API

- `settingsApart(text, record, file, images, named) -> { offered, kept, stations }` -
  the stored `text`, which reads as `record`, over the opened `file`. `images`:
  the ids of the assets the file and the draft hold. `named`: the stations in
  which items stand that are kept beside the record.
  - `offered`: the record without the stations' frames, and the characters,
    that are kept because the file lacks them. The pages ask their usual rule
    (`settings-record-offer.ts`) about it.
  - `kept`: the parts to carry on, as they were stored; null for none.
  - `stations`: how many stations with changes beyond their place are missing
    in the file, for `stationsLeftOutLine`.
- `settingsText(record, kept, file, written) -> string | undefined` - what a page
  stores for its `record` (null: none of its own) beside `kept`; undefined for
  neither. The page's own entry wins over a kept one with the same id.
- `markedSaved(text, record, written) -> string | undefined` - `text` marked as
  saved when `written` holds the whole record; undefined for no change.

None of them throws: a text that does not parse has no parts.

## Invariants & assumptions

- **Kept always:** the places, frames, "added by hand" marks and order of
  stations that the file lacks and this page did not create; a frame that did
  not read (it may name what a newer file holds); a created station in which a
  kept item stands; a cover, and characters, whose picture is nowhere here.
- **Kept until a save wrote the record** (`saved` in the text): deleted stations
  the file lacks, and parts the file has already. They are a change back to what
  an older file holds as well as a saved one, and nothing else tells the two
  apart. A record that a later change writes is not marked.
- The places and the details are lists of all, changed or not. Where one is
  offered the rest is not kept: it says nothing.
- A record of kept parts may have no `needsNoGps`: no opinion, and
  `parseSettingsRecord` reads the opened tour's.
- **Limits.** Places of absent stations are kept without a word, since the list
  does not say which of them moved. The order, and characters, that are offered
  in part and answered with "Delete it" come back with the newer file. The
  setting itself, turned back to the older file's value, is not kept once other
  parts of the record were answered.

## Examples

```ts
const { offered, kept } = settingsApart(text, record, tour, images, stations);
await store.put(SETTINGS_KEY, settingsText(mine, kept, tour, lastSaved));
```

## Tests

`settings-record-kept.test.ts` (each part, and the merge), and on both pages
`draft-older-file.test.ts`.
