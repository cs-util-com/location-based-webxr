# unoffered-settings.ts

## Purpose

What of a stored settings record (`tour-document-draft.ts`) the opened file
cannot show, and how the next write of the record keeps it. One rule for the
phone (`creator-draft.ts`) and the desktop editor (`editor/editor-draft.ts`).

The record holds the tour's name and details and every station's changes in one
piece, and every file of a tour opens the same draft. Without this module an
edit made over an older file wrote the record without the changes only the newer
file can show, and they were gone.

## The rule

- A part the opened file cannot show goes into every later write of the record,
  unless that write names the same part:
  - a station's frame that does not read against the file (a story with a sound
    it lacks), as it was stored;
  - the frame, the position, the deletion or the new place in the order of a
    station the file does not have;
  - a cover without a picture there, while the page's own cover is the one it
    showed instead;
  - a character whose picture is not there.
- Details and characters the write says nothing about stay as they are stored.
- A station that a Restore adds to the tour is the page's from then on: taken
  out again, it does not come back. Its stored position stays, since a frame is
  put back without its pose.
- While there is such a part (`unseen`), no save over that file marks the record
  (`draft-saves.ts`): the saved file has it as little as the opened one.

## Public API

- `unofferedSettings(text, record, offered, file)` -> `UnofferedSettings`, asked
  once per open. `text` is the stored record and `record` the same as read,
  `offered` what this open offers of it (undefined: nothing), `file` the opened
  tour with the files the draft holds. Undefined without a record that reads.
- `withUnoffered(next, unoffered)` - the record to write.
- `UnofferedSettings` - `rest`, `coverShown`, `unseen`.

## Invariants & assumptions

- Pure. `text` is one that `parseSettingsRecord` read, so it parses.
- A page forgets it once "Delete it" landed, and at the next open.
- Known limits:
  - "Delete it" over the older file removes the whole record, also the part that
    file could not show.
  - A part named anew over the older file replaces the stored one: a station
    renamed there loses the change of its story made over the newer file.
  - The details are one part. Changed over the older file, all four are that
    file's, and the newer one offers each that differs, by its name.
  - A record that was marked as saved loses its mark with the write, so the kept
    part is offered again where another device changed it since.

## Example

```ts
const unoffered = unofferedSettings(text, record, offered, file);
await store.put(
  SETTINGS_KEY,
  settingsRecordText(withUnoffered(now, unoffered)),
);
```

## Tests

`unoffered-settings.test.ts`: the borders of the rule. `draft-saves.test.ts`,
"the settings changed over an older file of the tour": both pages, every way
they save.
