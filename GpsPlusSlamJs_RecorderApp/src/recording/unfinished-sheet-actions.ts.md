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
    - an answer (a list, a failure or the time limit) from a load that started before the store's latest reset counts for nothing: `refresh` reads the recording counter before the load and drops the answer when the counter moved, so a load from the setup screen that answers after a new recording's reset neither lifts the Start block nor sets `loadFailed`. The load started after the reset decides.
    - of two overlapping loads (a refused Start reloads while the setup screen's load runs) only the newest decides: an older answer that comes after a newer load started is dropped the same way, so it cannot overwrite the newer list or bring back a card decided in between.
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
      - when refused, the card stays open with the reason;
      - when `interrupted` (cut short after the mark), the card is `done` with a warning: the write's own text about the zips on the phone (which to keep, also "Keep both" and "saved over the old zip"), then that part of the browser copy may already be removed and the rest is removed the next time the recorder checks for incomplete zips. The release is committed, so the card offers no action on a copy that is partly gone, and never says the copy "was kept";
      - when the release dep rejects, the card stays open with a warning: the write's own text about the zips on the phone (as above, with "Keep both" and "saved over the old zip"), then that the copy may be partly removed, to keep the written zip, and that Accept loss deletes the rest; never `ZIP_UNCHANGED`, since the zip was written and verified. `releaseUnfinished` never rejects, so this catch guards a dep that breaks that contract.
    - A recording that can no longer be opened (most often released by Stop a moment ago) is reported, and the list is loaded again, which drops its card.
    - Every other outcome keeps the card open with a notice that ends in `ZIP_UNCHANGED`. `unknown-identity` sets `noRetry: true` so the card points to saving a new file or accepting the loss. A write that did not read back says that the recording is still in browser storage.
    - It is called inside the click, so the picker keeps its user gesture.
  - `completeAll()`: queues the open cards, smallest browser copy first, and opens the guide of the first. After each `done` the next guide opens; a card that stays open stops the queue with a note.
  - `openGuide(key)`, `closeGuide()`: leaving the guide also stops "Complete all".
  - `askLoss(keys)`: opens the loss confirm; with an empty list it covers every open card the sheet lists (never a complete copy that waits to be freed).
  - `confirmLoss()`: marks the cards `deleting` (`lossStarted`, which also closes the dialog, so a second tap confirms nothing), then releases each with `accepted-loss`. A refused card stays open with the reason. An `interrupted` release is `lost`, saying part of the copy may already be removed and the rest goes at the next check. A release dep that rejects (a contract break, as above) opens its card again with a warning that the copy may be partly removed, and the loss goes on with the next card; no card stays `deleting`, and the action never rejects.
  - `matchFolder()`: opens `showDirectoryPicker({ mode: 'read' })`, collects read-only zip sources (`writableHandle: null`), and runs `matchPickedZips` with progress and cancel support. Never writes through a picked directory. A finished scan sets every compared card to this scan's best match, or `none`, also when an earlier scan found a better one (the zip may have been deleted or replaced by an older copy since); the kept handle and the summary follow that match.
  - `matchFiles()`: opens `showOpenFilePicker({ multiple: true })`, wraps the handles (preserving them in an in-memory map for "Complete" so `completeZip` asks `requestPermission({ mode: 'readwrite' })` on the matched file first), and runs the same matching.
  - A pick that fails or that the browser cannot offer shows its notice through `matchScanFinished` only when no scan is in flight (`reportPickProblem`); a scan in flight only takes the notice (`matchScanNoticed`) and keeps running, so no free starts until it ends. A cancelled scan still unwinding counts as not in flight; its late matches are dropped, so settling it changes no card.
  - A pick that resolves while a card is busy (a write, a loss, or the free after a scan) starts no scan (`refusedWhileBusy`, checked after the picker answered, since a picker opened before can resolve then): it dispatches `busyPickRefused`, and the sheet says why (`selectBusyPickNotice`) until no card is busy; the last scan's result stays as it was.
  - `cancelMatch()`: aborts an active zip matching scan, which settles at once also when a session open or zip read never answers (`matchPickedZips` races each against the signal); matches already found stay, and any late `onMatch`/`onProgress` callbacks from the aborted scan are ignored. A cancelled scan frees nothing, and a later free on these matches stays safe because it reads each zip again.
  - `stopFree()`: Stop on the free after a scan (`autoFreeStopped`): the free ends at once. The zip read of the card in progress is cut short at whichever step it is (opening the browser copy, reading the zip) (its deadline is kept in `activeRead`, and Stop aborts it); that card then frees nothing and gets no "not read in time" notice or cut-off mark: it waits with the others. The read is read-only and a card is freed only on a read that ran to its end, so this loses nothing. A release already started finishes, and the cards not freed wait for the next finished scan (`autoFreeEnded`, dispatched in a `finally` so no card stays `deleting` if anything else throws).
  - The zip each card's match came from (`ZipMatchOutcome.source`) is kept in memory with the match: the free after a scan reads it again, and its writable handle, when the pick had one, is used first by "Complete".
  - After a finished, not cancelled scan, and after its space check, every open card matched as `complete` is freed by itself, with no button and no confirm (`freeComplete`). The slice refuses it while a scan runs or another attempt is busy (`autoFreeStarted`), so no release starts while a scan runs, and a cancelled scan frees nothing (its matches may rest on zips a finished scan would overturn); those cards wait for the next finished scan. A free held off by a busy card is marked deferred by the slice and runs once that card settles: at the end of `complete`, `confirmLoss` and `closeGuide` (`freeIfDeferred`), once no card is busy and no "Complete all" waits for its next pick. The cards are marked `deleting`, one card at a time is read again and released, and the space check runs again at the end.
  - Each card's zip is read again first (`matchPickedZips` on that one recording and that one zip, so the matcher's rules and caps apply, the end-marker-only rule included: one zip directory read per card). The match may rest on a zip replaced by an older copy or deleted since the scan read it. Only a match that is still `complete` is released, through `release` with proof `{ kind: 'matched-zip', identity, filesChecked, filesFound, endMarkerOnly? }` from that fresh read. Otherwise nothing is deleted:
    - a read that answered sets the card open again with the new result as its match (`cardZipRechecked`), also a worse one, and one line that the zip changed and must be picked again, that the recording gained files after the zip was checked (more files to compare than at the match), or that the browser copy could not be read; a card without a kept zip ends the same way, as `none`;
    - a read that did not answer learned nothing new about the zip: the card is open again (`cardSettled`) with its match and kept zip as they were, and one line that the zip "was not read in time" (cut off by the deadline) or "could not be read" (thrown), and that it is read again after the next scan;
    - a refused release keeps the card open with the refusal and that it is tried again after the next scan;
    - a release that may have to compare the zip (`rewritten-zip.ts`) gets the zip with a deadline of its own, renewed after each file; Stop ends the comparison too, and the card then waits without a word;
    - a release cut short after its mark (`interrupted`) counts as freed (`done`): the card leaves the list like every freed copy and is counted in the sheet's "freed" line, and the rest of its browser copy is removed at the next check. Its notice (the zip is complete, the rest goes at the next check) stays in the store; the sheet does not list a freed card, so the user never sees it;
    - a release that throws may have deleted part of the browser copy already: the card stays open with its complete match and its own warning (the copy may be partly removed, the zip is complete: keep it; the rest is freed after the next scan or with Accept loss), and the free goes on with the next card. `releaseUnfinished` never rejects (a throw becomes a `storage-failed` refusal before the mark, `interrupted` after it), so this catch guards a release dep that breaks that contract; it does not fire in production. The scan's summary stays as it was: the scan finished, and its failure line ("No files were changed") would be false here.
  - The deadline is `RECHECK_TIMEOUT_MS` (20 s) without progress, one per card: it runs only while that card's read runs (a release, a folder walk and a recursive delete, may take longer), restarts at each progress step of the matcher (each indexing step, every 25 browser files and each zip), so it cuts off a stall and not a large recording read slowly. A card cut off does not cut off the others, and the next free reads it after the cards that answered, so one copy that always stalls costs 20 s per free and frees the rest. A read still refuses when one step takes longer than the deadline: 25 browser files read at more than about 0.8 s each, or one zip directory or folder listing slower than 20 s. Freed end-marker-only cards state that only the end marker was missing.
  - `closeDialog()`.
  - `close()`: "Continue to setup", once every card is decided.
- `ZIP_UNCHANGED`: the sentence every cancel and failure ends with.
- `UnfinishedSheetStore<S>`: the store these actions and the view (`ui/unfinished-sheet.ts`) share: `dispatch`, `subscribe`, and a `getState()` that returns `S`, by default `UnfinishedSheetStoreState` (the `unfinishedSheet` slice and the `recordingCounter`); the view widens `S` with `routing`. A store without the slice or the counter fails to compile where it is handed over, not at the first load or draw.

## Dependencies

All IO is injected (`UnfinishedSheetDeps`):

- the store (`getStore`, an `UnfinishedSheetStore`);
- `load` and `release` (`unfinished-recordings-app.ts`);
- `complete` (`complete-zip.ts`);
- `openRecording` and `countFolder` (`measureFolder`);
- `prepare` (`repairSessionFolder`), passed to the completion so the folder is made whole before the zip is built;
- `contributors` (`createRefPointsZipContributor` and `createColmapZipContributorFromSessionFolder`, so a new file includes `refPoints/`, and `sparse/` when the replay can derive it: a derivation failure is logged and leaves `sparse/` out);
- `recallZipOnly` (`storage/zip-only-entries.ts`: what only the recording's zip had, when the browser kept it before that zip was written to again);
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
- Each finished scan replaces the matches of every recording it compared, also a scan that found no zips at all, so the zips of one sheet are matched in one scan: a later scan of another folder that holds none of a recording's zips sets that card to `none`. Pick zips from several folders with "Pick zip files" in one go; the complete copies a scan found are freed before the next scan can start.
- A new file gets `refPoints/` from the browser copy, and `sparse/` when it can be derived from it (a failed derivation leaves `sparse/` out and the zip is still written), and gets the old zip's carry-over only when the kept handle still reads without a new permission (after a reload Android asks again, and the save dialog has used the click); without a carry-over, a new file can still lack `qr/` and the in-memory session log (`diagnostics/`), so its notice says to keep both zips.

## Tests

`unfinished-sheet-actions.test.ts` covers:

- load and count, and failing closed; a load from before a reset that answers after it (with a list, with an error, or at its time limit) leaves the Start block `checking`, and the load after the reset lifts it; an older overlapping load that answers after the newer one (with a list or an error) changes nothing;
- the space check over the undecided cards only;
- the release proof with the zip it shows and its deadline, a refused release, the text for each way a zip written to twice is refused, and the pointer to Accept loss when `session.json` can never be rebuilt;
- a release that fails, over the real `loadUnfinished` and `releaseUnfinished` on a fake browser storage: a delete that fails partway after the mark settles the card `done` with the true text (never "was kept"), and the next load removes the rest; a failed mark keeps the "was kept" text and the folder; a new file's advice on which zips to keep stays in that text; a free and a loss cut short after the mark settle as freed and as lost with the true text; a free over the real storage whose delete fails partway after the mark leaves the list as freed, and the next load removes the rest;
- a release dep that rejects: after a verified write the card says the zip is complete (no `ZIP_UNCHANGED`), and a new file keeps its "Keep both" or "saved over the old zip" advice; during a loss the card opens again, the next card is released, and the action resolves;
- each outcome that writes nothing, an unverified write and a thrown error;
- a new file: its suggested name, the keep-both notices, and the notice when it was saved over the old zip;
- the kept handle recalled when the guide opens and reused while still being read, a rejecting recall handled without an unhandled rejection, and a completion that goes on without a handle that does not come;
- the order and stop of "Complete all", and the loss confirm;
- read-only folder and multi-file matching, summary not-found counts on the first scan, handle synchronization across repeated scans, a rescan that replaces a complete match with a worse one, a finished scan that found no zips dropping the kept writable handle, no free while a rescan runs on an earlier complete match, folder enumeration failures, superseded scans, and the `matched-zip` release after a finished scan;
- the free after a finished scan: 96 complete copies of 2000 files each, read at 15 ms per file (so each read outlasts the deadline) with a 3 s release, are all freed; each copy is freed on a fresh read; a zip replaced by an older copy or deleted after the scan frees nothing and leaves the card listed with the new match and the reason while the other card is freed; a cancelled scan frees nothing; an unchanged end-marker-only zip is freed; a card without a kept zip frees nothing; a refused release lists the card with the reason; a release that throws after a partial delete lists its card with its own warning, frees the next card and leaves the scan summary as it was; of four complete copies one always stalls, the other three are freed, its notice says it was not read in time, and the next free reads it last; a read that never answers opens each card again within its own deadline with its match kept; a read that outlasts the deadline while it makes progress is freed (swept over 100 to 700 ms per file read; at 900 ms per file it refuses and keeps the match); a release slower than the deadline does not cut off the next card; a card cut off keeps its match and is freed after the next scan while a card whose read answered takes the worse result; the release proof comes from the fresh read when its counts differ from the scan; and a browser copy that grew says so;
- the free stopped and never left waiting: Stop swept over the first, a middle and the last card releases no further card and gives the buttons back; a release already started finishes, but its comparison ends; Stop during a read that never answers ends the free at once, releases nothing and leaves both cards waiting without a notice, at the step that opens the browser copy and at the step that reads the zip (`getFile`), and the next free reads that card in its place, not last; a pick that resolves during a free (folder and files) or during a write starts no scan, says why, and the sentence goes once nothing is busy; a free held off by a write, by a loss, or by an open "Complete all" guide runs once the write or loss settles or the guide is left, and not before;
- Cancel settling a scan whose session open never answers, and one whose folder listing never answers.
