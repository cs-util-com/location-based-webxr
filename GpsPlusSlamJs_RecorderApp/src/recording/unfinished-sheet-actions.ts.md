# `recording/unfinished-sheet-actions.ts`

## Purpose

What the buttons of the unfinished-zips sheet do:

- load the cards;
- complete a recording's zip into the file on the phone or into a new file;
- run "Complete all" as a queue of single picks;
- accept a loss.

Every attempt ends in the store (`state/unfinished-sheet-slice.ts`) in one of two ways:

- a decided card;
- an open card with one sentence that says what happened.

A cancel or a failure never changes the zip on the phone, and its notice says so (`ZIP_UNCHANGED`).

## Public API

- `createUnfinishedSheetActions(deps)` returns these actions:
  - `refresh()`:
    - loads the list (repaired by `loadUnfinished`) and logs how many recordings have status unknown;
    - then counts each card's browser copy, names first and sizes later;
    - then reads free space from `estimate` into `spaceChecked` (the slice's `selectSpaceShortfall` computes the shortfall from the undecided cards); a completion and an accepted loss refresh the free-space reading;
    - a failed load sets `loadFailed`, and so does a load that has not answered after `LOAD_TIMEOUT_MS` (15 s: the load lists folders and reads one small file, so this long means it hangs; without the limit Enter AR would wait with no way on). Never rejects.
  - `complete(key, target)`:
    - calls `completeZip` with the recording's folder, the handle kept at Start (the target for `same-file`, the carry-over source for `new-file`), the zip's name, the refPoints contributor and `prepare`;
    - the folder and the kept handle are read at once, and the handle is already recalled when the guide opened, so the picker opens while the click's user activation lasts;
    - the kept handle is waited for at most `RECALL_TIMEOUT_MS` (1.5 s; it comes from IndexedDB, which can stall, and the dialog must open while the tap still counts); after that the completion goes on without it, for "Save as a new file" too. Only a recall that answered is kept; a read still running is reused, and each attempt waits on it at most its own `RECALL_TIMEOUT_MS`, so a read that never settles cannot hold a later attempt;
    - a release refused for a missing `session.json` on a folder whose name holds no start time (so the repair can never rebuild it) points to Accept loss instead of "Try again";
    - the save dialog for a new file suggests `<old name>-complete.zip`, never the old zip's own name: a dialog that allows overwriting would truncate the old zip before the carry-over reads it;
    - a new file written without a carry-over says to keep both zips: the old one also holds the QR, point and log files; for a recording without a known zip name it says to keep the old zip too, if there still is one;
    - a new file the user saved over the old zip itself (same name, nothing carried over: the write truncated the old zip first) says the old zip was replaced and its QR, point and log files are gone, with no "Keep both";
    - progress is throttled into `writeProgressed`.
    - A verified write is released with its proof `{ bytes, sizeReadBack, filesInZip }`. Then:
      - when released, the card is `done`;
      - when refused, the card stays open with the reason.
    - A recording that can no longer be opened (most often released by Stop a moment ago) is reported, and the list is loaded again, which drops its card.
    - Every other outcome keeps the card open with a notice that ends in `ZIP_UNCHANGED`. `unknown-identity` sets `noRetry: true` so the card points to saving a new file or accepting the loss. A write that did not read back says that the recording is still in browser storage.
    - It is called inside the click, so the picker keeps its user gesture.
  - `completeAll()`: queues the open cards, smallest browser copy first, and opens the guide of the first. After each `done` the next guide opens; a card that stays open stops the queue with a note.
  - `openGuide(key)`, `closeGuide()`: leaving the guide also stops "Complete all".
  - `askLoss(keys)`: opens the loss confirm; with an empty list it covers every open card.
  - `confirmLoss()`: marks the cards `deleting` (`lossStarted`, which also closes the dialog, so a second tap confirms nothing), then releases each with `accepted-loss`. A refused card stays open with the reason.
  - `matchFolder()`: opens `showDirectoryPicker({ mode: 'read' })`, collects read-only zip sources (`writableHandle: null`), and runs `matchPickedZips` with progress and cancel support. Never writes through a picked directory. A finished scan sets every compared card to this scan's best match, or `none`, also when an earlier scan found a better one (the zip may have been deleted or replaced by an older copy since); the kept handle and the summary follow that match.
  - `matchFiles()`: opens `showOpenFilePicker({ multiple: true })`, wraps the handles (preserving them in an in-memory map for "Complete" so `completeZip` asks `requestPermission({ mode: 'readwrite' })` on the matched file first), and runs the same matching.
  - A pick that fails or that the browser cannot offer shows its notice through `matchScanFinished` only when no scan is in flight (`reportPickProblem`); a scan in flight only takes the notice (`matchScanNoticed`) and keeps running, so its guard on Free holds until it ends. A cancelled scan still unwinding counts as not in flight; its late matches are dropped, so settling it changes no card.
  - `cancelMatch()`: aborts an active zip matching scan, which settles at once also when a session open or zip read never answers (`matchPickedZips` races each against the signal); matches already found stay, and any late `onMatch`/`onProgress` callbacks from the aborted scan are ignored. Free on them stays safe because it reads each zip again.
  - The zip each card's match came from (`ZipMatchOutcome.source`) is kept in memory with the match: Free reads it again, and its writable handle, when the pick had one, is used first by "Complete".
  - `askFreeComplete()`: opens the single confirm dialog for all open cards matched as `complete`. The slice refuses it while a zip scan runs (a running scan never downgrades a match, so a card's `complete` may rest on a zip replaced by an older copy since), and closes it when a scan starts.
  - `confirmFreeComplete()`: needs that dialog, so no scan runs while it frees: the slice opens it only between scans, a failed pick never settles a running scan, and the pick buttons stay disabled while cards are `deleting`. Marks those cards `deleting` (`freeCompleteStarted`), then for each reads the zip its match came from again (`matchPickedZips` on that one recording and that one zip, so the matcher's rules and caps apply, the end-marker-only rule included: one zip directory read per card). The match may be days old, and the zip replaced by an older copy or deleted since. Only a match that is still `complete` is released, through `release` with proof `{ kind: 'matched-zip', identity, filesChecked, filesFound, endMarkerOnly? }` from that fresh read. Otherwise nothing is deleted. A read that answered sets the card open again with the new result as its match (`cardZipRechecked`), also a worse one, and one line that the zip changed and must be picked again, that the recording gained files after the zip was checked (more files to compare than at the match), or that the browser copy could not be read; a card without a kept zip ends the same way, as `none`. A read that did not answer (cut off by the deadline, or thrown) learned nothing new about the zip: the card is open again (`cardSettled`) with its match and kept zip as they were and one line to tap Free again, which reads the zip again without a new pick. The deadline is `RECHECK_TIMEOUT_MS` (20 s) without progress: it runs only while a read runs (a release, a folder walk and a recursive delete, may take longer), restarts at each read and at each progress step of the matcher (each indexing step, every 25 browser files and each zip), so it cuts off a stall and not a large recording read slowly, and it is shared by the reads of one Free: once passed, the later cards end unread at once, since a stalled folder stalls every zip of it. So a stalled file cannot keep the cards `deleting` with every button off. A read still refuses when one step takes longer than the deadline: 25 browser files read at more than about 0.8 s each, or one zip directory or folder listing slower than 20 s. Refused cards stay open with their refusal notice; freed end-marker-only cards state that only the end marker was missing.
  - `closeDialog()`.
  - `close()`: "Continue to setup", once every card is decided.
- `ZIP_UNCHANGED`: the sentence every cancel and failure ends with.

## Dependencies

All IO is injected (`UnfinishedSheetDeps`):

- the store;
- `load` and `release` (`unfinished-recordings-app.ts`);
- `complete` (`complete-zip.ts`);
- `openRecording` and `countFolder` (`measureFolder`);
- `prepare` (`repairSessionFolder`), passed to the completion so the folder is made whole before the zip is built;
- `contributors` (`createRefPointsZipContributor` and `createColmapZipContributorFromSessionFolder`, so a new file includes `refPoints/`, and `sparse/` when the replay can derive it: a derivation failure is logged and leaves `sparse/` out);
- `recallHandle` (`picked-zip-handles.ts`, by the card's key);
- `estimate`;
- the picker window.

`main.ts` binds them.

## Invariants and defensive measures

- Nothing is deleted without a proof that `releaseUnfinished` accepts; this module never deletes by itself.
- One write at a time (the slice refuses a second `writeStarted`).
- A thrown error is caught and becomes an open card with a notice.

## Known limits

- A recording whose folder cannot be read during a scan is not settled by it: its card keeps an earlier match, also a `complete` one. The summary counts such a card by the match it still shows (complete or missing files), not as "could not be compared"; only a card with no match at all is counted there. The same holds when a complete zip of it was skipped for that reason and a later zip read the folder but was incomplete: the card then shows the better of its earlier match and the incomplete one.
- Each finished scan replaces the matches of every recording it compared, also a scan that found no zips at all, so the zips of one sheet are matched in one scan: a later scan of another folder that holds none of a recording's zips sets that card to `none`. Pick zips from several folders with "Pick zip files" in one go, or free the complete cards before scanning the next folder.
- A new file gets `refPoints/` from the browser copy, and `sparse/` when it can be derived from it (a failed derivation leaves `sparse/` out and the zip is still written), and gets the old zip's carry-over only when the kept handle still reads without a new permission (after a reload Android asks again, and the save dialog has used the click); without a carry-over, a new file can still lack `qr/` and the in-memory session log (`diagnostics/`), so its notice says to keep both zips.

## Tests

`unfinished-sheet-actions.test.ts` covers:

- load and count, and failing closed;
- the space check over the undecided cards only;
- the release proof, a refused release, and the pointer to Accept loss when `session.json` can never be rebuilt;
- each outcome that writes nothing, an unverified write and a thrown error;
- a new file: its suggested name, the keep-both notices, and the notice when it was saved over the old zip;
- the kept handle recalled when the guide opens and reused while still being read, a rejecting recall handled without an unhandled rejection, and a completion that goes on without a handle that does not come;
- the order and stop of "Complete all", and the loss confirm;
- read-only folder and multi-file matching, summary not-found counts on the first scan, handle synchronization across repeated scans, a rescan that replaces a complete match with a worse one, a finished scan that found no zips dropping the kept writable handle, no free while a rescan runs on an earlier complete match, folder enumeration failures, superseded scans, and confirmed `matched-zip` release;
- Free reading the matched zip again: a zip replaced by an older copy or deleted frees nothing and leaves the card open with the new match, an unchanged zip and an unchanged end-marker-only zip are freed, a multi-select with one changed zip frees only the others, a card without a kept zip frees nothing, a read that never answers opens the cards again within one deadline with their matches kept, reads that each answer free every card even when the run outlasts one deadline, a read that outlasts the deadline while it makes progress is freed (swept over 100 to 700 ms per file read; at 900 ms per file it refuses and keeps the match), a release slower than the deadline does not cut off the next card, a card cut off keeps its match and is freed by a second Free without a new pick while a card whose read answered takes the worse result, the release proof comes from the fresh read when its counts differ from the scan, and a browser copy that grew says so;
- Cancel settling a scan whose session open never answers, and one whose folder listing never answers.
