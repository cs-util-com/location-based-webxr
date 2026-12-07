# `ui/unfinished-sheet.ts`

## Purpose

The setup screen's blocking sheet of recordings whose zip on the phone is incomplete, or whose status is unknown. It is ported from `public/prototypes/unfinished-zip-1-alert-sheet/`, with its styles in `styles/unfinished-sheet.css` under `.uz`. The sheet has these parts:

- two read-only matching controls ("Pick zips folder" and "Pick zip files"), live progress ("Reading recording M of N…" while indexing, then "Checked M of N zips" with files read) with Cancel that leaves the sheet usable while matching runs (a pick refused meanwhile shows its notice under the progress, without a live-region role, since the sheet is redrawn on every progress step and only the bar announces; the sentence is visible but not announced), a line "Freeing complete copies, N left…" with Stop while the complete copies a finished scan found are freed by themselves (Stop stays usable while the pick buttons are disabled; after a tap the line says "Stopping: a copy already being deleted finishes first…", since the free ends at once and only a delete already started runs on), then "N recordings were complete in their zip and were freed" (and how many wait for the next finished scan, after a cancelled or stopped one, or, when a busy card held the free off, "once the write or delete in progress ends" while a card is busy and `once "Complete all" ends` while only that holds it; not while a scan runs, since that scan frees them); complete copies are never listed as cards, being freed or freed. Undecided cards are grouped once matching completes: "Zip complete, copy kept" (only a complete card that was not freed, with the reason on its card: its zip was not read in time or could not be read, or the release was refused or threw; a release cut short after the copy was marked for deletion counts as freed), "Zip misses files" (showing the matched filename and missing image/file count), "No zip found" (only for sessions that were actually compared), and "Could not compare" (for sessions skipped because their folder could not be opened, their first action cannot be read, or more than one session shares the same first action, with one line saying why); while a scan runs and after Cancel, a card it has not settled stays in the group of its earlier match, or under "Not checked yet" when it has none, and decided cards sit under "Decided" without their stale match line;
- before matching runs, two groups of cards: "Zip incomplete" (recordings the list knows) and the calmer "Status unknown, maybe complete" (folders without a list entry, whose zip may well be complete);
- a card per recording, each with "Complete zip", "Save as a new file" and "Accept loss" (except matched complete cards without a refusal notice);
- a foot with "Complete all" (omitted while idle with only complete matched cards left) and "Accept loss for all" ("Accept loss…" for the one open listed card left, and no link while no listed card is open), counting only the listed cards;
- two dialogs: the guide, which names the file to pick, and the loss confirm, which needs a tick.

The sheet is drawn from the store's `unfinishedSheet` slice with `textContent` only. Recording data never reaches `innerHTML`; the icons are SVG built from constant paths.

## Public API

- `wireUnfinishedSheet(store, roots, actions, onBlocking, blockOf)`:
  - `store` is an `UnfinishedSheetStore` (`recording/unfinished-sheet-actions.ts`), the one store type the actions take too, whose state also holds `routing` (the sheet shows and loads only on the setup screen): a store without the `unfinishedSheet` slice, the recording counter or `routing` fails to compile here;
  - draws from the live store and follows every new recording (the store reset, through `followRecordings`);
  - each recording calls `actions.refresh()` once, when the store first shows the setup screen: the list may have changed since the last load (the sheet's slice is kept across the reset, so its cards stay until the reload answers), and a recording that starts away from the setup screen does not pay for counting every folder;
  - one delegated click maps `data-act` and `data-key` to the actions;
  - Escape leaves a dialog, never the sheet;
  - `onBlocking(blockOf(state))` runs on each change, and `main.ts` passes `selectStartBlock` to `setUnfinishedBlock`;
  - it returns a disposer that also removes the listeners.
- `sheetShown(state, screen)`: true on the setup screen while there is a card or the load failed.
- `cardHeading(card)`: the title (start date, else list time, else the folder name) and the duration, when both ends are known.
- `formatBytes(bytes)`.

## Internals

- `renderSheet` draws the sheet and keeps the body's scroll position; `renderDialog` draws the open dialog and returns its identity, so a redraw with the same identity keeps the tick and the focus. The dialog is drawn only over the cards the list still holds: a dialog whose cards a load dropped draws nothing and is closed by the wiring while the screen is setup, also when that load hid the sheet by dropping every card.
- `handleSheetClick` is the delegated click.
- `spaceLine` is the one-line space warning, shown on the sheet and in `#setup-space-line`. It reads `selectSpaceShortfall(state)` so the needed figure and the sentence (whether a zip rewrite is included) come from the same state.
- The title counts only the listed recordings the list knows to be incomplete; with only status-unknown ones it says "N recordings need a decision"; complete copies being freed or waiting are never counted, and while only those block the next recording it says "Freeing complete copies" while they are freed, else "Complete copies wait to be freed". The "Complete all" stop note counts only the cards to decide. Over an empty list (every copy freed by itself) the intro says "Nothing left to decide" and the foot shows only "Continue to setup", with no count. While only complete copies are left to free (waiting or being freed) the list is empty too, and the foot builds no count and no button row, only the lock line (and a "Complete all" stop note when there is one). The button row is left out whenever no button applies, also over a list of decided cards only while hidden copies are freed. The intro fits each case: incomplete only, a mix, or status unknown only (without the "Why can this happen?" note).
- `busyPickLine` shows why a pick started no scan (`selectBusyPickNotice`) under the free's line, without a live-region role, so the redraw as each card settles does not announce it again.

## Roots (`index.html`)

- `#unfinished-sheet-backdrop`
- `#unfinished-sheet` (`.uz`, `role="alertdialog"`)
- `#unfinished-scrim`
- `#unfinished-dialog` (`.uz`)
- `#setup-space-line`

## Invariants

- Every button is disabled while a zip is written, an accepted loss is deleted or complete copies are freed; a deleting card says "Deleting the browser copy…". With several listed cards deleting at once, the foot counts them ("Deleting, N left…").
- The retry after a failed load reads "Checking…" while the load runs, and a second failure says "Checking failed again".
- A stopped "Complete all" names its card by the card's title.
- A failure notice comes from the actions and keeps the card's three ways out, except when `notice.noRetry` is true (cannot verify any zip against the browser copy), where the card offers only "Save as a new file" and "Accept loss".
- Cards without a known zip filename show `zipNameHintForSession(card.sessionName)` (UTC date and hour covering the 15 minutes before Start) with `ZIP_NAME_HINT_REASON`, falling back to "Zip name not known" only when the folder name holds no start time.
- Focus moves to the sheet title when the sheet first shows, and to the dialog title when a dialog opens.

## Tests

- `unfinished-sheet.test.ts` (jsdom) covers:
  - when the sheet shows;
  - the load on attach and at a new recording, and only once the store shows the setup screen;
  - a store without the sheet's slice, and one without `routing`, refused by the test typecheck (a `@ts-expect-error` line each);
  - cards (names first, "Status unknown") and click mapping;
  - the wording of status-unknown recordings, mixed and alone;
  - the deleting cards, the count while several are deleted, and the "Complete all" stop note;
  - progress and the disabled buttons;
  - no "Zip complete" group and no Free button, the line counting the copies being freed, the summary of the freed ones (one and several), the copies waiting after a cancelled scan (and no such line while the scan runs), and a complete card that was not freed listed with its reason while the title counts only cards to decide;
  - the actions after a failure;
  - the guide and Escape;
  - a dialog whose cards a load dropped, closed also when the sheet hides;
  - the foot loss link's label by the open cards left;
  - the loss tick;
  - unblocking;
  - Stop next to the free's line, usable while the picks are disabled, the stopping text, and the buttons back after; the waiting line of a held-off free naming a busy card or "Complete all"; the title of copies that only wait; the stop note counting only cards to decide; "Nothing left to decide" and no decided count over an empty list, also while copies wait or are freed, when the foot holds no button row either, nor over decided cards only while copies are freed; a pick refused during the free shown only while it runs, without a second live region;
  - the space line, and its wording once no zip is left to complete;
  - the retry, "Checking…" and "Checking failed again".
- `playwright-tests/session-packaging.spec.js` covers it in the browser.
