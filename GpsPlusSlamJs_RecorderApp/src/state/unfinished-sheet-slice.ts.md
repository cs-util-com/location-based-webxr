# `state/unfinished-sheet-slice.ts`

## Purpose

The state of the setup screen's sheet of recordings whose zip on the phone
is not known to be complete. It holds one card per recording, what happened
to each card in this page, the "Complete all" queue, the open dialog and the
space warning. It is mounted as `unfinishedSheet` in the recorder store and
never persisted: the list file and the OPFS folders are the source, loaded
again after each store reset.

## Public API

- `UnfinishedCard`: a `SessionFolderRef` plus these fields:
  - `key`: the `sessionLockKey`, unique across scenarios;
  - `listed`: false for a folder without a list entry, shown as "Status unknown";
  - `recordedAt`: the list entry's time, or the start the folder name carries, or null;
  - `fileName`: the zip picked at Start, or null;
  - `stats`: `{ images, bytes }` once counted, else null;
  - `zipMatch`: `CardZipMatch | null` (`complete` with optional `endMarkerOnly`, `incomplete` with `missingImages`/`missingOther`/`zipBytes`/`allExistingSizesMatch`, `none`, or `uncomparable` with `reason`); preserved across reloads;
  - `phase`: one of `open`, `writing`, `deleting`, `done` or `lost` (`writing` and `deleting` are an attempt in progress);
  - `autoFree`: true when the card's `deleting` or `done` is the free after a finished scan; set by `autoFreeStarted`, cleared when a loss or a write starts;
  - `notice`: `{ kind: warn | err | ok | gone, text, noRetry? }` or null (`noRetry` hides the same-file retry when picking a zip again cannot succeed);
  - `progress`: `{ filesDone, filesTotal }`, only while `writing`.
- `UnfinishedSheetState`: `{ loaded, loadFailed, checking, failedAgain, cards, queue, queueStop, dialog, freeBytes, matchScan, autoFreeStatus }`.
  - `checking`: a load runs; `failedAgain`: the last load failed after a failed one.
  - `queueStop`: `{ at }`, the card "Complete all" stopped at (null when its guide was left); the view words it.
  - `matchScan`: `{ running, phase, checked, total, sessionFilesRead, unreadable, cancelled, notice } | null`.
  - `autoFreeStatus`: `'stopping'` once Stop was tapped during the free after a scan (the free ends at once; a release already started finishes), `'deferred'` when a busy card held a free off (it runs once that card settles), else `null`; reset when the sheet closes.
  - `pickRefusedBusy`: a zip pick resolved while a card was busy and started no scan; cleared once no card is busy (`cardSettled`, `autoFreeEnded`) and when the sheet closes.
- `SheetDialog`: one of these two:
  - `{ kind: 'guide', key }` names the file to pick;
  - `{ kind: 'loss', keys }` confirms a loss.
- Reducers:
  - `unfinishedLoaded({ entries, unlisted })`:
    - the found recordings become the cards, and released entries are dropped;
    - a known card keeps its counts and notice;
    - a writing or deleting card is kept as it is;
    - a decided, writing or deleting card the load no longer finds stays; an open one goes;
    - sets `loaded` and clears `loadFailed`, `checking` and `failedAgain`.
  - `unfinishedLoadStarted()`: sets `checking`.
  - `resetSlamAppState()` (the framework's store reset; the slice is on the recorder's keep-list): keeps the cards and clears `loaded`, so `selectStartBlock` is `'checking'` again until the next `unfinishedLoaded`, as in a new store (`'undecided'` while a kept card still waits for a decision). A recording since the last load may have left an unfinished zip. It also clears `checking`: a load still running is dropped at the reset, so none counts as running and Retry is not left showing "Checking…".
  - `unfinishedLoadFailed()`: sets `loadFailed`, clears `checking`, and sets `failedAgain` when the load before had failed too.
  - `cardStatsFound({ key, images, bytes })`.
  - `writeStarted(key)`: an open card becomes `writing`, one attempt at a time; clears `zipMatch` (a write attempt can change the folder, so a card freed by a match must be matched again after any write attempt) and closes the dialog.
  - `lossStarted(keys)`: the open ones become `deleting`, while no other attempt runs; this closes the dialog, so a confirm cannot be given twice.
  - `autoFreeStarted(keys)`: the free after a finished scan marks the open ones whose `zipMatch.status === 'complete'` `deleting` and clears their notice; does nothing while a zip scan runs or another attempt is busy. A free held off by a busy card while some key is an open complete card sets `autoFreeStatus` to `'deferred'`; one held off by a running scan does not (the scan frees them when it finishes), and a free that starts, or one held off with no open complete card among its keys, clears it. It closes a guide or loss dialog only when that dialog names a card now being freed.
  - `autoFreeStopped()`: Stop was tapped: `autoFreeStatus` becomes `'stopping'` while a card is `deleting` with `autoFree`.
  - `busyPickRefused()`: a zip pick resolved while a card is busy: sets `pickRefusedBusy` (nothing when no card is busy).
  - `autoFreeEnded()`: the free ended, done or stopped: every card still `deleting` with `autoFree` (not reached, or its read cut short by Stop) is open again with no notice, so it waits for the next finished scan; a `'stopping'` status is cleared.
  - `matchScanStarted(total)`, `matchScanProgressed({ phase?, checked, total, sessionFilesRead? })`, `matchScanNoticed(notice)` (a pick failed while a scan runs: sets the notice and keeps the scan running; without a running scan it does nothing), `cardZipMatched({ key, match })` (shown while a scan runs; upgrades only: never downgrades `complete`), `matchScanFinished({ checked, total, unreadable, cancelled, notice, comparedKeys?, uncomparable?, matches? })` (when finished uncancelled, also a scan that found no zips at all, clears any earlier match on cards found `'ambiguous'`; with `matches`, the scan's best match per recording, every compared open card takes that match or `none`, also when an earlier scan found a better one, since the zip it found may have been deleted or replaced by an older copy and a kept `complete` would let the free act on stale evidence (a scan of the folder the zips were deleted from finds no zips, and settles the cards to `none` all the same); without `matches` it marks compared unmatched open cards `none`; and marks skipped cards `uncomparable` with their reason; a card a later scan could not compare moves from `none` to `uncomparable`).
  - `cardZipRechecked({ key, match, notice })`: the free read a `deleting` card's zip again and it no longer holds every file, the browser copy could not be compared, or the card had no kept zip: the card is open again with that result as its match (`incomplete`, `none` or `uncomparable`, never `complete`) and the notice. Nothing was deleted. A match it cannot take becomes `none` and a missing notice a plain one, so the card never stays busy. A read that did not answer goes through `cardSettled` instead, which keeps the match.
  - `writeProgressed({ key, filesDone, filesTotal })`: for the writing card only, never backwards and never past the total.
  - `cardSettled({ key, phase, notice })`:
    - `done` and `lost` decide the card, and the queue moves on;
    - `open` keeps the card, and stops the queue at it (`queueStop`).
  - `queueStarted(keys)`: takes the open ones, in the given order.
  - `queueStopped()`.
  - `dialogOpened(dialog)`: for open cards only, and never over a running attempt.
  - `dialogClosed()`.
  - `spaceChecked(freeBytes | null)`.
  - `sheetClosed()`: only once every card is decided; the cards then leave.
- `selectUnfinishedSheet(state)`: the slice from a state that carries `unfinishedSheet`.
- `selectStartBlock(sheet)`: why the next recording waits: `checking` until a load answers after the store is built or reset, `undecided` while the last load failed or a card is undecided, null when it may start.
- `selectSpaceShortfall(sheet)`: computes `{ freeBytes, neededBytes, includesRewrite }` (or null) from `sheet.freeBytes` and the undecided cards via `spaceBeforeStart`, so the needed figure and whether a rewrite is included always come from one state.
- `isUndecided(card)`: whether the card is `open`, `writing` or `deleting`. `isBusy(card)`: whether it is `writing` or `deleting`.
- Internally, `isMatchScanRunning(sheet)` (whether a zip scan runs) guards the free: none starts meanwhile.
- A card is freed by itself (internal `isFreedByItself`) when the free after a scan is taking or took it (`autoFree` while `deleting` or `done`), or when it is open, matched `complete` and without a warning or error notice (it waits for the next finished scan). The sheet never lists it. A confirmed loss of a kept complete card is not one: it stays listed while it runs and once lost, and the free's counts leave it out.
- `selectShownCards(sheet)`: the cards the sheet lists (all but those freed by themselves). `selectCardsToDecide(sheet)`: the listed cards that still need a decision, which the title counts.
- `selectAutoFree(sheet)`: `{ left, freed, waiting }` over the cards freed by themselves: being freed, freed, and waiting for the next finished scan.
- `selectBusyPickNotice(sheet)`: why a pick started no scan, worded by what runs now (copies being freed, with "or tap Stop" until Stop was tapped, or a write or delete), or `null` when no pick was refused or no card is busy.

## Invariants and defensive measures

- Fails closed: not knowing blocks the next recording.
- A decided card never returns to open; its notice stays until the sheet closes.
- Every payload is validated (counts are non-negative integers, folder names pass `isFolderName`); junk changes nothing.

## Tests

`unfinished-sheet-slice.test.ts`: covers the blocking rule, one card per folder across scenarios, reload survival, one attempt at a time, clearing `zipMatch` on `writeStarted`, a finished rescan replacing an earlier match with a worse one or `none` (and a cancelled one keeping it), the running and failed-again load, the deleting phase, a rechecked card opened also with a match it cannot take, the queue stop, no automatic free while a zip scan runs, a dialog about a freed card closed, the listed cards and the count of cards to decide, the count of copies being freed, freed and waiting, a confirmed loss of a kept complete card listed and left out of those counts, Stop putting the cards not reached back to waiting, a free refused by a busy card remembered (not one refused by a running scan) and its mark cleared once nothing complete is held off, a pick refused while busy worded by what runs now and dropped once nothing is busy (and not shown again by a later write), closing, and the space shortfall.
