# unoffered-settings.ts

## Purpose

What of a stored settings record (`tour-document-draft.ts`) the opened file
cannot show, kept in a field of its own. One rule for the phone
(`creator-draft.ts`) and the desktop editor (`editor/editor-draft.ts`).

The record holds the tour's name and details and every station's changes in one
piece, and every file of a tour opens the same draft. An edit made over an older
file must not take away the changes only the newer file can show, and these must
not keep the rest of the record from being marked as saved.

## The stored record

- The page's own part: a `TourSettingsRecord`, with the mark of its save
  (`savedIn`, `draft-saves.ts`) and `since`, the newest save of the file it was
  made over.
- `waits`: what that file could not show, with a `since` of its own (the saves
  of all files its stations were changed over). It carries no mark: no save over
  that file has it.
- Either part may be missing. A record without the own part is what an open
  leaves of a marked one (`dropSaved`), and what "Delete it" leaves.

## The rule

- These wait:
  - a station's frame that does not read against the file (a story with a sound
    it lacks), as it was stored;
  - the untitled frame, the position or the deletion of a station the file does
    not have, and an order that names one (it is offered as well where it moves
    stations the file has, unless it only waited before);
  - a station the page created, while nothing that is offered needs it;
  - a cover without a picture there;
  - a character whose picture is not there. An offer names the recorded
    characters whole, so its "Delete it" ends that one.
- What waits joins the own part again at the open of a file that can show it,
  and is offered like it.
- A write replaces what waits only where the page names the same part itself.
- A waiting cover ends with the creator's choice of another cover than the one
  the page showed, also when the first one is chosen again after it.
- A change of a station ends once a file is opened that names every save in
  `since` and lacks the station: that file came later, so the station was taken
  out of the tour. This holds for the own part too. It does not end:
  - for a station the page created: no file had it;
  - for a frame with a story or a folder: it may hold items the creator made, so
    it is offered as "a station added";
  - when `since` is missing, because the file named no save (made before files
    did): nothing tells then which file came first.
- A station that a Restore adds to the tour is the page's from then on, with its
  position: taken out again, nothing of it is left.

## Public API

- `openSettings(text, file, offersCreated, onLost?)` -> `OpenedSettings`: the
  stored text for the opened tour with the files the draft holds. A page asks
  once with `offersCreated`, and again without when it then offers nothing.
  Never throws: a text that does not read gives neither part, and `onLost` hears
  it (`parseSettingsRecord`).
- `OpenedSettings` - `text` as read, `shown` (the own part), `waits`,
  `coverShown`.
- `withShown(own, opened)` - the page's record, with the stored details and
  characters where the page says nothing about them.
- `coverChosen(opened, own)` - `opened` after a write of `own`: without the
  waiting cover once another one was chosen.
- `offerDeleted(opened, file)` - `opened` after "Delete it": what the offer did
  not name.
- `settingsText(own, waits, file)` - the text to store; undefined for nothing.
  `file` is the newest file the page's document was made over; null when nobody
  can say, and then nothing ends.

## Invariants & assumptions

- Pure. The stored text is not trusted: the own part and what joins it go
  through `parseSettingsRecord`.
- An id stands in one of the two parts of a list, never in both.
- Known limits:
  - A part named anew over the older file replaces the stored one: a station
    renamed there loses the change of its story made over the newer file.
  - The details are one part but for the cover: changed over the older file, all
    are that file's.
  - An undo of the choice of another cover does not bring the waiting one back.
  - What waits of a record that was marked as saved has no mark, so it is offered
    again where another device changed it since.
  - A cover or a character whose picture was deleted elsewhere stays in `waits`.
    It is never offered.

## Example

```ts
const opened = openSettings(text, file, true);
// a write of the page's record `now`
const next = coverChosen(opened, now);
const stored = settingsText(withShown(now, next), next.waits, file);
```

## Tests

- `unoffered-settings.test.ts`: the borders of the rule.
- `unoffered-settings.property.test.ts`: any record and any write.
- `draft-waiting-settings.test.ts` and `draft-saves.test.ts` ("the settings
  changed over an older file of the tour"): both pages, every way they save.
