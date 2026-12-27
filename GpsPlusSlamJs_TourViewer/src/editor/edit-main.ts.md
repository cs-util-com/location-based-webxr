# editor/edit-main.ts

## Purpose

The composition root of the desktop editor (`edit.html`): opens a
tour (chosen, dropped, from a link, new, or the example), builds its model, shows it
in the 3D view on the globe with the studio shell around it, and edits it;
where the browser allows it, it saves the opened file in place
(`save-target.ts`) - by itself too, a few seconds after a change
(`gps-plus-slam-app-framework/storage/autosave`); and it keeps every edit since
the opened file in this
browser, offered back by the next open (`editor-draft.ts`).

## Behaviour

- Leaving a file (`leaveFile`) closes the session's model import and asset shelf first, so no optimization job of the old tour lands in the next one.
- Every slider of the page takes the framework's scroll guard at load, so a
  vertical swipe on the radius slider scrolls its panel on a phone.

- The open dialog's "Choose…" is a button, so the chooser can be reached
  and opened from the keyboard (the label and its hidden input are not in
  the tab order).
- Toasts last the Undo's 8 s, except the save's result, which says where
  to put the file and stays until it is closed.
- A file dropped anywhere on the page is held: only the open dialog's
  drop box opens it, so a stray drop never takes the open tour away.

- **Open: the start card** (`start-card.ts`, the store's `editorStart`
  slice). The open dialog asks two questions and opens with one button,
  `#start-open` ("Open the editor"): question 1 (`#start-from`) is where
  the creator starts from - a tour they made, a new empty tour, or the
  example; question 2 (`#start-scan-step`, for the first two only) is an
  optional scan, shown while editing and never part of the tour. Nothing
  opens before the button: a file chosen (`#choose-btn`, the file input)
  or dropped on `#drop` is classified (`classify-editor-file.ts`) and
  held (`holdTourFiles`, `sortTourPick`): at most one tour and one scan,
  a scan never held as the tour (alone it is kept as the card's scan and
  `#open-status` says so), files left out named in a toast, several tours
  or scans refused in `#open-error`. The scan button holds a scan
  (`chooseScan`: the browser's read-only picker, `pickScanFile`, else
  `#start-scan-input`; then `holdScanFile`, `sortScanPick`; a tour there is
  refused with where it goes). The Files themselves sit in the page's `startFiles` side table
  (a Blob is never store state); the slice holds their names, and
  `renderStartCard` draws the card from it (`startCardView`'s steps,
  button and summary line, `#start-summary`). Every show of the dialog
  (`showModal(true)`, after the unsaved-work guard of "Open…") starts the
  card afresh (`resetStartCard`), so an earlier answer or file never
  carries into the next open. `openFromStart` then runs the answer:
  - **A tour I made**: a held file opens through `openTourWithScan`
    (`openWithScan`: the tour first, then its scan, as one busy state, the
    store's `editorView.entryStep`, a held line naming both files; a scan
    that fails keeps the tour and says so in a toast that stays; one added
    under a tour that changed meanwhile says nothing; an open that threw
    says its error in `#open-error`); a link typed in `#link-input`
    (Enter or the button) is fetched (`editor-link.ts`, the viewer's
    transport and Drive proxy), saying "Fetching the tour from its link…"
    meanwhile and the refusal in `#open-error` (`linkOpenErrorText`), then
    opened with the held scan. A file chosen replaces a link typed, and a
    link typed lets a held file go.
  - **A new, empty tour**: `startNewTour` (`new-tour.ts`) asks where it is
    saved in the click (`askOpenSaveFile`, `new-tour.zip` dated), with a
    held toast saying "Where should your new tour be saved?" until the pick
    settles (the browser's dialog takes no title); every new tour mints its
    own tour id, so it is never offered another's draft. It opens with the
    held scan, and a held toast says how to begin: "Right-click the ground
    to place your first station."
  - **The example**: `samples/marienplatz-tour.zip` beside the page,
    fetched with no save question ("Fetching the example tour…", a failure
    in `#open-error`), then opened through `openTourWithScan` as every
    tour is; it is saved only when the creator chooses Save, whose first
    press asks for a file.
  - **The link that opens the example** (`/tour/edit?start=example`,
    `start-link.ts`): the page runs the same `openExample` once it is wired
    (`openFromLink`), with no click. The card is held back from the first
    paint (`editorStart.byLink`, drawn as `body[data-start]`; the page's own
    script marks it before this code is there) and `#start-loading` says the
    open's steps instead: "Fetching the example tour…", "Opening
    <name>…", "Loading 3D view…", until the 3D view shows or its
    cannot-open page does. Where the example does not open, the card shows
    with the reason in `#open-error` and the example chosen; a fetch
    without an answer gives up after a minute (`EXAMPLE_LIMIT_MS`, for the
    card's button too). Nothing is
    asked: the browser's persistent storage only with the visitor's first
    change (`tourChanged`) or file added, since Firefox asks the person. An
    earlier visit's draft is still offered (`offerDraft`), and the tour
    then opens without the flight. Neither the address nor the history
    changes, so a reload opens the example again.
  - **The remembered scan** (`scan-memory.ts`): a scan added with a file
    handle - picked through `chooseScan` or the tour picker, kept in the
    `scanHandles` side table keyed by the File - is remembered by the
    tour's id (`rememberScan`, from `EditorSession.debugTour().tourId`) in
    IndexedDB: the handle, never its bytes, never in the tour. A scan added
    without one (dropped, a file input) forgets the earlier one. A tour
    that opens with no scan (`openTourWithScan`, the example included)
    offers a remembered one in a held toast, "Show the scan again"
    (`offerRememberedScan`, `runShowScanAgain`): read permission asked in
    the click, the button busy meanwhile, the scan added as any add is; a
    refusal or failed read said in a toast with the offer kept, a file gone
    since said, forgotten and the offer withdrawn. The offer is a file
    toast, so it goes when another tour opens. It is held in one slot
    (`scanOffer`, `createScanOfferSlot`): any scan added for the tour
    (`addDebugData`'s success, through "Add debug data…", a drop or the
    offer itself) withdraws it, since it then names an older scan than the
    last one shown; and a click while an add is still running
    (`debugAdd.busy()`, passed as `busy`) reads nothing and says to wait,
    the offer kept, because the older scan could land after the newer one;
    a click already reading when a newer scan is added adds, forgets and says nothing
    (`current`: `scanOffer.holds(offer)`). `editor.spec.js` "remembers a
    scan picked in the picker" pins the withdraw and that the scan
    remembered is then the newer one.
    The store is IndexedDB (`scanStore`), except in the dev server an
    e2e may set `window.__tourEditorScanStore` (an init script, a
    `HandleStore`): a real handle read back from IndexedDB crashes the
    headless test browsers. Inert in a production build.
    Every entry starts only while `isEntryIdle` (`editor-view.ts`), and
    every control of the card (answers, pickers, link field, "Open the
    editor") is off while it is not - `renderStartCard` draws that from
    the store, so the card is off too while a tour's scan is being added
    after its open; while a file is read the modal says "Opening <name>…"; then the tour is drawn and a toast names what opened, or the
    reason shows in `#open-error` and the card stays (root `CLAUDE.md`,
    async feedback).
- **The top bar's menus** (`menu-button.ts`): File (Open…, Save, Save a
  copy…, Tour details…, Add debug data…, the keep-the-walk checkbox,
  Share and publish…), Edit (Undo, Redo; the 3D view's, at a phone's
  width) and View (Top view, Frame, Show debug data, Real time, Clouds).
  Beside File the unsaved mark (`#unsaved-mark`): shown while the status
  is pending or an error, its `title` the status's words, which are in
  the bottom bar (`#shell-bar`, shown with the top bar).
  Checkbox items keep their state in `aria-checked` (`isChecked`,
  `setChecked`).
- **The 3D view on the whole globe is the editor's only view:** the
  opener (`view3d-opener.ts`) opens `openGlobeEditor` (`editor3d-globe.ts`, its own lazy chunk, with
  the link's knobs, `readGlobeSwitch` in `globe-switch.ts`); it is the
  only 3D view, and an old `globe=0` or `globe=1` in the address changes
  nothing.
- **Every open shows the 3D view:** an open that shows a tour ends with
  `view3d.open()`. A tour with nothing positioned opens on the globe
  too (`editor3d-globe.ts`, `empty-tour-view.ts`).
- **Where the 3D view cannot open** (no WebGL, its code not loaded, its
  graphics lost, an error) `#view3d-failed` says so
  (`view3d-failed-page.ts`, driven by the store): the reason in plain
  words and the File actions - Try again (`view3d.open()`), Open
  another tour… (`openAnotherTour`, File's Open… with its unsaved-work
  guard), Save, Save a copy…, Tour details…; no toast says the failure.
  The debug panel stands in `#view3d` (`edit.html`), so it is hidden
  with the view.
- **The approach on opening (globe view):** a tour opened without a
  draft to restore, straight into the 3D view, flies in on the globe
  view (`approachNext`, taken by the next 3D open: `globeOpening()`,
  which also hands the view the recorded walk: the tour's own captures
  as its debug layer last drew them, one array per drawing so the view
  sees a change by identity. Debug data added from elsewhere never
  becomes the 3D walk (it may be another tour's); the tour's own walk is
  kept while it shows. The 3D walk follows the view's own walk layer
  chip, not the debug switch, which hides the debug layer's captures).
  While the approach flies (`approachHolds`) the shell is shown with
  `{ approach: true }`, its tree a folded tab; the view's
  `approach.ended` calls `shell.approachEnded(how)`, which unfolds it
  after a landing and leaves it a tab after a takeover.
  The page's filter is `tour-walk-kept.ts` (its own unit test); the view's side is in
  `editor3d-globe.test.ts`. A restored draft and a later try after a
  failure go straight to the tour. In the dev server only, `window.__tourEditorApproach`
  (`{ off?, durationMs? }`, an init script) turns it off or sets its
  length, for the specs.
- **File > Open…** shows the dialog with Cancel (and Esc) back to
  the open tour; the open tour stays until the new file has opened, so a
  refused file costs nothing. A tour of an older format is
  refused in `#open-error` (`olderFormatRefusal`), and the draft this
  browser kept for its file is deleted (`EditorDraft.forget`); once one
  was, and the box still shows that refusal, it adds that its unsaved
  changes cannot be restored (`playwright-tests/older-format.spec.js`).
- **Toasts in a short window** stand at the 3D view's bottom-left
  corner beside the map controls, the newest alone, so they never cover
  the selection's gizmo (`toast-spot.ts`; `toast()` places them each
  time one shows).
- **Part of a draft that did not read** (`unreadDraft`) is said in a toast
  that stays until closed, once the tour shows, as the no-backup line is.
- **Details the reader dropped** (a hand-edited description, contact or
  cover) are said in a toast that stays until closed
  (`droppedDetailsLine`): which ones, and that the next save writes the
  tour without them; station descriptions and card images the reader
  left out (format minor 2: a picture gone, or a value a hand edit broke)
  in a toast of their own, naming each station by its name
  (`droppedStationFieldsLine`); a block's text over its cap in a
  third, naming each block (`droppedBlockFieldsLine`); plain folders'
  sizes a newer editor wrote (`droppedFolderScalesLine`) and whole items
  the reader could not read (`droppedChildrenLine`) in a fourth and a
  fifth. All come from `openedNoticeLines` and are shown by
  `showOpenedNotices`, so a test can see them without the page. The
  plain folders themselves take no toast: the editor keeps them and the
  next save writes them back.
- **A failure latched during the open** (`integrityFailure()` right after
  it) refuses the tour.
- **A late integrity failure** (`onIntegrityFailure`, the background
  whole-file check) closes the tour, hides it and shows
  `describeIntegrityError` in the modal.
- **Select:** the 3D view and the shell's tree select (`select`, the
  store's `editorView.selected`); Esc clears the selection.
  A `refresh()` keeps a selection that is still in the tour (`stillInTour`):
  an item of the editor model, or any block of the tour the model never
  lists (a 3D model, a free long text), so an edit of a selected block
  keeps it selected (only models were kept before, and the long text's
  first saved pause deselected it, closing its writer).
- **Editing** through `editor-session.ts`: the inspector's
  fields, the 3D view's gestures (below), Delete with an
  Undo toast for 8 s (the phone's hold, which holds autosave too). The toast names
  the item by its name, else by its own text, else by its kind's word
  (`itemCalled`: "Deleted Video", never "Deleted the note" for a free video). Codes and stations
  stay read-only; the walk's debug camera captures are not items.
  The toast's Undo is the edit stack's (below): it runs while its delete
  is still the newest step (`editor.revision()` unchanged), also after a
  save wrote the delete, and a newer edit ends the toast. A delete of a note the tour no longer carries
  is refused in the session's words (`NOT_IN_TOUR`) in a toast, with no
  "Deleted" toast and no Undo.
- **Station pose lock:** the session gets `stationLocked` from the page's
  view state (`isStationLocked`), so every station opens locked and its
  move, turn and lift are refused (`STATION_LOCKED`) whichever control
  asked, until the inspector's lock beside Position unlocks it. The lock
  is per open tour and never saved; the radius, the name, a delete and a
  copy stay open while locked.
  A station made in this session - added by "+" or "New station here",
  split off by "Move to a new station", copied, or started by the station
  rule for an item moved out of every circle - starts UNLOCKED
  (`unlockMade`): it was placed nowhere on site yet, so placing it is the
  next thing its creator does. Undoing and redoing its add keeps it
  unlocked; the lock is still view state only.
- **In place.** "Choose…" and the drop box open the browser's
  file picker where it exists (else the file input), asking for write
  permission on that gesture. A granted file, held by this tab
  (`holdEditorLock`), is saved by writing it: the status reads "Saved to
  <name>". A tour opened to be written keeps its walk in EVERY save, from
  the open on - a download before "Edit here anyway" too, or that walk-less
  build would later be written over the original - and the walk switch is
  hidden. The file is checked before
  the build and again before the write; a changed, moved or unwritable file
  is refused in a toast that keeps the changes and offers "Download
  instead", which turns the tour's saves into downloads (still keeping the
  walk) - unless no save of the tour was built yet (delivered or not):
  the rebuild then reads
  the opened file, which no longer reads, so the toast says the edits
  cannot be saved here. A save checks against the target
  it started with, even if one was attached while it was built. A refused permission, a dropped or input-chosen file, and a second
  tab on a file of the same name (told, with "Edit here anyway") save as
  downloads. A second click while the picker is open opens nothing. The
  same file opened again in this tab waits for its old hold to let go.
  Ctrl+S / Cmd+S saves (matched by the key's letter, by its position only
  for a non-Latin layout), and the browser's own "Save page as" never opens
  on this page. Toasts about the file go when another tour is opened.
- After any save the tour's photos read from the page's copy of what was
  written (a read-only session over it), never from the opened file, whose
  bytes may have been replaced. The page does not
  read the file back from disk: once something else rewrites it, a `File`
  read from it no longer reads. It is the editor session's own copy of the
  last build (`previous`) that lets "Download instead" still build; the
  photos' copy shares those bytes, so it costs no second copy in memory.
  **Not covered:** a file changed on disk BEFORE the first save - even only
  touched, a new modified time with the same bytes, which Chromium's
  snapshot check on the opened `File` refuses - cannot be rebuilt: those
  edits cannot be saved, and the status says to open the file again; the
  desktop's draft keeps them: the toast says this browser keeps a
  copy, offered back when the file is opened again - if the change on disk
  kept the tour's key (a tour built on a walk recording, or a listed tour)
  and the edited notes; until it is reopened the
  status line says "N changes not saved - it cannot be saved here: open
  the file again". Each save opens a session
  over the written copy, whose whole-archive check hashes a listed tour
  again in the background; `photo-copy.ts` opens one
  copy at a time, so those checks never overlap: while one runs, the
  newest copy waits and replaces any copy waiting before it.
- **The debug layer** (`debug-capture-layer.ts`): once the tour is on screen,
  the camera captures
  of `debugSource()` are placed (`debugCapturesOf`) and drawn as
  thumbnails, with "Reading the debug data..." and then how many it shows
  or why none (`#debug-status`). View's "Show debug data" (`#view-debug`,
  a checkbox item) shows only while there is a source,
  starts ticked and shows or hides them: view state, never in the tour
  document, a save or the draft. Leaving the tour stops it.
  - What the layer drew (each capture's picture name and place), its
    source (`"walk"` or `"added"`), the switch and the panel's status
    line are the store's `debugLayer` slice (`debug-layer-slice.ts`):
    the layer's view dispatches `started`, `drawn` and `cleared`, its
    status `statusSaid`, the switch `shownChanged`, and one store
    subscriber writes `#debug-status` and ticks the item. The decoded
    thumbnails are kept beside it in `debugThumbs` (`debug-thumbs.ts`,
    cleared with each drawing and clear, which frees each thumbnail's
    object URL). The 3D view on the globe reads
    both (`globeOpening()` hands it `debugThumbs`) and draws the
    captures and, for added debug data, a line through them
    (`globe-debug-layer.ts`).
- View's "Real time" (`#view-realtime`, a checkbox item): the globe
  view's clock, unticked by
  default (the sky held in daylight over the tour), ticked the real time
  now (`Editor3dView.setRealTime`). View state only; a view opened again
  takes the item's state.
- View's "Clouds" (`#view-clouds`, a checkbox item): the globe view's
  heavy 3D clouds, ticked
  by default, unticked only the flat cloud layer
  (`Editor3dView.setClouds`). View state only, as Real time. In the
  dev server only, `window.__tourEditorClouds = { off: true }` (an init
  script) starts it unticked, for the specs: in the software renderer the
  heavy clouds hold the globe near 1.4 frames a second against about 6
  without, and every click waits on those frames.
  - `debugSource()` is the one seam the layer reads (and a point cloud
    will): debug data added beside the tour wins - the creator chose it -
    else the opened file when it carries a walk (`tourWalk`, its
    pictures from the copy the page reads now), else none.
- **Add debug data…** (`addDebugData`; File's for every open tour, the
  debug card's button while the card shows; the browser's read-only
  picker through `chooseScan`, else its file input, or a file dropped on
  the panel): a debug bundle or a plain Recorder zip, opened
  as any zip is (`openTourFile`: the archive caps; the picture cap for
  its thumbnails) and read for whose it is (`readDebugBundle`, given the
  entries' declared sizes so an oversized identity is never read;
  `bundleMatchesTour` against `EditorSession.debugTour()`). Shown, also
  when it is another tour's (Q-C), with `addedDebugLine`
  (`added-debug-data.ts`) ahead of the layer's line; a file that is no
  debug data is refused in a toast (`notAddedLine`, from
  `addDebugDataSaying`; `addDebugData` itself returns the outcome, so the
  start card's scan path says it its own way), the layer kept. Every add
  goes through `addScan`: refused in words while another add runs (a file
  dropped on the panel then is said, never dropped silently), and a throw
  said as a refusal (`addScanSafely`), never an unhandled rejection. An
  add that lands while the 3D view does not show (it loads, or cannot
  open: the panel and its status line stand in the view and are hidden)
  is said in a toast, "Added <file> as debug data: it shows once the 3D
  view opens.", so the creator gets an answer on the cannot-open page too.
  The button reads "Adding the debug data…" and is disabled meanwhile,
  and is idle and enabled again however the add ends
  (`createAddDebugButton`). File's "Add debug data…" (`#file-debug-add`)
  is the same entry (the panel stands in the view box, `edit.html`, where
  the docking takes it into the view's pane with the map controls, at its
  foot on the left and never wider than the pane; hidden in a window at
  most 700 px wide, where the view is too narrow for it): both run the one
  `chooseScan` (else `#debug-add-input`) and `createAddDebugButton` drives
  both. The card shows while the layer has a source and is switched on,
  or while an add runs (`selectDebugCardShown`): a tour without debug data
  has none over its 3D view. The panel in the 3D view is an interim place, until the 3D view's
  bottom panel takes it.
  Never saved, never drafted, closed with the tour and not shown again
  by itself after a reload (Q-H; only its handle may be remembered, see
  the remembered scan above); a newer add replaces it; an add that ends after another
  tour opened is closed unseen.
- **Save** builds the tour (`keepScan` from File's "Keep the debug data
  in the tour file" checkbox item, shown only for a tour that carries a walk and
  unticked at the open (the walk is
  saved apart); a file opened for writing keeps its walk in every save,
  a download included - `keepsWalk`, the switch hidden) and downloads it
  through the framework's `downloadZip` under the session's `savedName()`
  (the page imports none of the Finish's rules; the debug data's file is
  named after it too, `debugBundleFileName`); the
  status reads "N changes not saved" / "Saving…" / "Saved as <name>" /
  the error, with the Finish's result sentences (the walk left out,
  photos not placed) in the toast (`savedToastWords`, `save-toast.ts`). A
  download that left the walk out puts the debug-data step FIRST and
  offers "Save the debug data" as the toast's action
  (`saveDebugFromToast`: the same `saveDebugData`, "Saving the debug
  data…" on its button meanwhile, the result in a toast): the save reads
  the opened file, so the copy must not be put in its place first. Save is on
  whenever a tour is open
  and commits the inspector's typing (`shell.flush()`: a field or a long text typed in, not yet paused on) first ("Nothing to save" when there is
  none - in the status line and in a toast:
  the status line already read "No changes", so the swap alone looked like
  nothing happened); a save belongs to its tour and ends quietly if another was
  opened meanwhile; the walk switch hides once a save is built (a later
  save rebuilds from it and could not bring the walk back). A dismissed
  save picker - the one undelivered case the page can see, since an
  `<a download>` always reports started - keeps the built file, and
  Save offers it again ("Not saved yet - tap Save again").
- **The first Save of a tour without a file** (from a link, the sample,
  a drop or the file input) asks where to save it where the browser
  adopts the chosen file (`adoptsSavedFile`: both file dialogs, Android
  included since a check on a phone): `askSaveFile` opens the save dialog IN
  the click - File's Save's, Ctrl+S's and Share and publish's - before any await
  (Chromium refuses a dialog asked for after a long build; the walk's
  move's rule), and the pick rides through `runSave`, `saveTour` and
  `buildAndDeliver` to `deliver`. A picked file is written
  (`writeChosen`: the draft follows the written bytes as an in-place
  write's does), the status reads "Saved to <name>", and the file is
  ADOPTED (`adoptChosen`): `openedFile` and the top bar's file name
  become it and `attachTarget` makes it the save target, so later saves
  write it in place and autosave runs, exactly as for a file opened with
  "Choose…". A save that asked for a file is built as an in-place one
  (`keepScan` and `inPlace` both true whenever a pick rides along): the
  chosen file becomes the tour's own, so it keeps the walk (in place the
  walk always stays), and its write is the in-place save an undo crosses
  (D33, `stepCrossesInPlaceSave`), so an undo across it writes the file
  again. A pick the browser refused after all (`unavailable`) still
  downloads that build, walk included. Share and publish then says the changes are in
  "the file you chose when you first saved" (`DoneSaved.chosenAtSave`,
  set by the delivery into a chosen file and reset by every open), never
  "the file you opened". A chosen file that cannot be read back after its
  write (`adoptChosen`'s `getFile` fails) is not adopted: the tour is
  saved, a toast says the editor could not keep saving into that file and
  that the next Save asks again. A dismissed dialog keeps the built file
  for "Save again"; a refused dialog (no click, an iframe) downloads as
  before; a failed write says why and keeps the save. Not asked: a tour opened from a file
  the page may not write (a refused permission, another tab's name), which
  still downloads, and "Download instead" after an in-place refusal (no
  pick: a download). The fine print says which the browser does.
- **A tour opened from a link, and a new tour, ask where to save it as it
  opens** (the example does not: it is only looked at), where the browser adopts a chosen file (`adoptsSavedFile`, the
  first Save's rule: both file dialogs, Android included):
  `askOpenSaveFile` opens the save dialog IN the start card's click or the
  link's submit, before the fetch, suggesting the name the fetched file
  will carry (`linkFileName`, or `new-tour.zip`; a Drive link without
  a `.zip` name gives `tour-<start of its file id>.zip`, so a second Drive
  tour does not offer the first one's file), dated to the second
  (`datedFileName`, local time: `<name>-YYYY-MM-DD-HHMMSS.zip`), so the
  same link reopened, or a second new tour, does not offer the file holding its
  edited tour, where Enter plus Replace would write the original over it. Asking
  before the fetch is kept on purpose: Chromium opens the dialog only
  within a few seconds of the click, and the fetch can take longer. The fetch runs
  meanwhile and the tour opens as before; only once it opened does
  `keepInChosenFile` take the pick: a picked file is written with the
  fetched bytes unchanged (the status line says "Saving into <name>…"
  while it writes, and the write holds the page's save slot as an
  `"open"` claim until the file is adopted, so Save is unavailable
  meanwhile, Ctrl+S is queued as behind an autosave and runs once the
  write ends, and Share and publish waits for it through `savesSettled`;
  the claim is taken with no await after the wait's last `saving()`
  check, a save started during the last await waited for first, and a
  claim stuck on an ended save stops the wait - `waitForSaveSlot` from
  `gps-plus-slam-app-framework/storage/save-slot-wait`) and ADOPTED (`adoptChosen`, so saves go there in
  place and by themselves from the first edit), a toast says "Saved to
  <name>. Your changes are saved into it by themselves." - or only
  "Saved to <name>." when no in-place save got attached (another tab
  holds the name, the file cannot be saved in place: their own toasts
  say so) or the tour is too large to be saved after every change
  (`adoptChosen` / `attachTarget` resolve to whether it attached), and Share and
  publish names it as "the file you chose when you opened the tour"
  (`DoneSaved.chosenAtOpen`, reset by every open and by `dropTour`).
  Nothing is written into the picked file before the tour opened: a
  failed fetch, or a file the open refuses, writes nothing, and the
  picked file is released (`settleUnusedPick` over `save-target.ts`'s
  `releaseUnusedPick`): the browser made it, or emptied it if it existed,
  as it was picked, so it is never deleted (an empty file may be a tour
  the creator chose to replace), and a toast that stays says, beside the
  open's error that says what went wrong, that nothing of the tour was
  written into it and not to rely on it if it was an existing file (a
  toast, so a later change of the open's error cannot drop it). A
  dismissed dialog writes nothing and the tour
  stays in the browser's draft until Save, which asks again, suggesting
  the name dated to the second as the open's dialog did (`datedSave`, set
  by an open from a link or the sample, reset by every open); a write that
  fails says so in a toast that stays (`chosenFileUnwritten`, with what
  became of the file; it no longer says Save asks again, since Save asks
  only once there is a change) and leaves the tour the same way. A pick
  that lands after another tour opened, or after a Save already gave the
  tour a file, is not written (`stillToChoose`) and is released the same
  way, said in a toast that stays.
- **Where unsaved changes are, without a file saved into by itself:**
  while no in-place target exists (a browser without the save dialog, a
  dismissed dialog, a refused permission) and the draft backs
  the tour up (`draft.backsUp()`), the status line says "N changes not
  saved - kept in this browser until you save": on such a browser it is
  the one warning against losing work.
- **Storage kept (at the first open; where a link opened the example, at
  the first change, `tourChanged`, or file added to the shelf).** The page asks the browser once
  (`keepStorage`, `askToKeepStorage` of `draft-store-root.ts`, once per
  page) to keep this site's storage - the drafts of unsaved work - from being cleared
  to make room; a refusal changes nothing and is not shown. The draft
  store is opened without the browser's `persist`, so its own ask at the
  first write stays out: an open already writes a record of its own.
- **Autosave.** While the tour is written in place
  (a target attached: `autosave.enable(true)`; off after "Download instead"
  and for every download-only tour), the page saves by itself
  `AUTOSAVE_DELAY_MS` (3 s) after the last committed change, at the latest
  `AUTOSAVE_MAX_WAIT_MS` (30 s) after the first unsaved one - unless the
  opened file is larger than `AUTOSAVE_MAX_BYTES` (200 MiB, a judgement,
  not a measurement: every save rebuilds and rewrites the whole file).
  Such a tour is saved when Save is pressed, and the status line says
  "large tour: saved when you press Save", adding "your changes are kept in
  this browser meanwhile" only when the draft backs up.
  - **Held** while a delete's Undo is offered, a 3D gesture runs, an
    inspector field is being typed in, a save runs, or the open dialog
    shows or an open is busy (`editing()`, `saving`, `!modal.hidden`,
    `busy`: an autosave landing in the middle of an open moved the NEW
    tour's draft); the hold's end pokes it
    (the Undo offer's end, a gesture's end, an autosave's end, the
    dialog closing), and a hold that ends without a poke is looked at again
    once per delay (`gps-plus-slam-app-framework/storage/autosave`). An explicit save's end does not poke: its
    outcome reaches the autosave first, so a failed Save pauses it rather
    than starting a second write at once. An autosave commits nothing;
    an edit begun while it checked the file (an await before the session's
    snapshot) gives it back as `held`. A delete's Undo toast holds it for
    its 8 s again: W2 had dropped the hold, but a note an
    undo brings back after the save that wrote its delete is not offered by
    a later open's draft, so that undo did not survive a closed tab; the
    delete now reaches the file only once its Undo lapsed. Ctrl+Z still
    undoes it after that, in the live tab.
  - **Quiet:** the status line says "Saving…" and then "Saved to <name>",
    with no toast (it also said, once per tour, that the recorded photos
    could not be placed; nothing places them since the walk's camera
    captures are debug data); a refusal or a failed write shows the in-place refusal
    toast (one at a time: a new one replaces the last) and PAUSES autosave -
    the status adds "not saved by itself until you Save" - until an
    explicit Save or a download lands (no write loop).
  - **Ctrl+S during an autosave** commits the inspector's typing and runs right after
    it, and so does Ctrl+S during the write at a link's or the sample's
    open (the `"open"` claim), during a copy being saved (`"copy"`) and
    during a move of the debug data (`"walk"`): every claim but an
    explicit Save of the tour that shows queues it (a Save of a tour
    closed since does queue: an open keeps the slot's holder, so the page
    keeps whose Save runs, `explicitSaveOf`), and the claim's end runs it
    (`runQueuedSave`); the Save button is disabled while any save
    runs, so only the key queues. A queued
    Ctrl+S on a tour with unsaved work and no file to save into (no
    target, no opened handle) in a browser that asks where to save does
    not run (the browser allows that question only within the key press)
    but says "Press Save to choose where to save the tour." instead of
    downloading; with nothing to save it runs and says so, as Save does.
    The open's write and a copy let the slot go by their own claim
    (`saveEnd` still theirs), also when another tour opened meanwhile, so
    a claim never outlives its write; their end runs the Save queued for
    the tour that shows then (every open drops one queued before it), so
    a Ctrl+S in a tour opened meanwhile is not lost. A save's end does
    the same: a save whose tour closed meanwhile (`abandon`) runs the
    Save queued in the tour that shows, never one pressed before it opened;
    so does a move of the debug data whose tour was dropped meanwhile
    (`holdForMove`). A Ctrl+S pressed in a tour from a link or the sample
    while its write into the file its open asked for still waits for the
    slot (`openWriteOf`) stays queued when the previous save ends, and runs
    into that file once it is adopted, instead of finding no file and
    being dropped. A restored draft's work is saved by
    itself like any edit.
  - `body[data-autosave]` is the scheduler's state (`off`, `idle`,
    `waiting`, `held`, `saving`, `paused`), the e2e's readiness mark. In
    the dev server only, `window.__tourEditorAutosave` (an init script) sets
    the delays and the size cap (`maxBytes`), so a walk that times its own in-place saves can move
    autosave out of its way; a production build strips the read
    (`import.meta.env.DEV`).
  - Each autosave is an in-place write like Save's: the tour's
    `writes().built` and `writes().landed` run as for Save (an edit made while it ran stays in the
    draft, carried along when a tour of notes alone moves its key), and each
    opens a session over the written copy (a listed tour is hashed again in
    the background) - the delay and the max wait bound how
    often.
- **The draft.** Read inside the open, before the tour shows
  (`draft.open` over the session's file key, with the opened archive's
  entries by path (size and CRC-32), so a file the draft holds that the
  file on disk already carries at its path with its bytes is let go, and bytes an open's
  tidy removed for such a file are not said lost). What an earlier visit left is
  asked about in a dialog over the editor (`draft-dialog.ts`,
  `#draft-modal`): Restore
  (`session.restore`, the whole draft; `editor-draft.ts` `restoredLine`:
  "N earlier changes are back - not saved yet", or why nothing came back in
  the offer's own terms - notes, the setting, or both), Just look (asked
  again at the first try to change something, and by the next open),
  Delete it (`draft.discard`; the answers disabled and its label
  `DRAFT_DELETING` while it runs; a failure re-enables them and is said in
  the dialog). The answers' logic is `createDraftOffer`
  (`editor/draft-offer.ts`).
  After a Restore that broke off (`restoreBroken`, the store's `broken`) the
  dialog offers only a reload. The page then claims no unsaved work
  (`openWork`, the status line), so leaving asks nothing unless a save still
  runs, and starts no save (`saveTour`; the session refuses it too). The
  reload waits for a save that runs, for the draft's move to the file it
  wrote, and then for the draft's lock to be let go (`draft.close()`, `draft.letGo()`), 10
  seconds at most in all: a page loaded while the lock is held would offer
  nothing. While a save still runs at the limit the draft is not closed, since
  that save moves it, and the browser asks before the page goes: a creator who
  stays can press the reload again (`broken-restore-reload.ts`). Not covered:
  the draft's move to the file that save wrote may outlast the save, and then
  nothing asks. The dialog's words do not promise an unchanged
  file: such a save may still write it, with the tour as it was before the
  Restore. Test: `playwright-tests/editor-files.spec.js`, "a Restore that
  breaks off leaves only a reload ...".
  It starts the store's draft question (`tourDraftActions.readStarted`)
  before the read and ends it as `noneFound` when nothing is offered
  (`tour-draft-slice.ts`). A backup that cannot be kept is the no-backup
  toast and `data-draft="off"`, never store state: reported while the
  draft is read, it must not turn the found draft away.
  **The question is answered before anything is edited.** From the offer
  on, the store's draft gate refuses every edit (`draft-edit-gate.ts`), and
  every entrance asks first (`mayEdit`): the commands of the shell and of
  the 3D view (`edit-entrances.ts`), the page's fields, pickers and drops
  (`guardPageControls`, `edit-lock.ts`), and what opens over the dialog or
  works before it writes: Tour details, the characters panel, the assets'
  actions. "Just look" leaves the tour to be seen, moved around in, saved
  and shared as its file has it. Leaving the tour ends the question (the document's
  `closed`). Records an edit elsewhere replaced
  are said once. Every edit goes to the draft through the session, whose
  writes are bound to its tour (`draft.writes()`: a closed tour's late
  write is dropped); a build
  adds its versions (`built`), and an in-place write that landed
  clears what it wrote and moves the draft to the written bytes' key
  (`tourFileKeyOfFile`, worked out before the write, `landed`), and a
  download that arrived whose bytes have another key (the first save of a
  tour without an id, Q-I) takes the draft there (`moved`, the old
  namespace kept) - all
  through the tour's own `draft.writes()`, taken when the save started, so
  a save of a closed tour moves nothing of the next. A tab
  that keeps no backup (no storage, a failed write, another tab holding the
  tour) says so once, after the tour shows; for another tab it says how to
  get a backup (close that tab, open the tour again here). `body[data-draft]` is
  `writing` / `saved` / `off`: the e2e waits for `saved` before it closes a
  page (`page.close()` skips `beforeunload`).
- **"This tour needs no GPS", in Tour details:**
  `#details-no-gps` and its warnings' region `#details-no-gps-warnings`
  (`details-dialog.ts`'s `noGps`, lines drawn by `status-lines.ts`).
  The box opens as the session holds it, the warnings preview while
  ticked (`no-gps-check.ts`'s lines: the stations without a printed
  code, and the stations on a code the viewer cannot use, by name and
  count - or, when no code can place the tour, that visitors are asked
  for their location anyway), and Apply writes it with the details
  (`session.setNeedsNoGps`): one change, one toast, autosave told; it is
  pending in the status line, backed up by the draft and saved like any
  change. A tour opened with `needsNoGps` shows it on.
- **A scan beside an empty tour, and the tree's search.** When the tour
  has nothing positioned to frame, the 3D view flies to the debug layer's
  captures (the centre of their bounds, `editor3d/editor3d-globe.ts`'s
  `stats().globe.scanCentre`). The tree's head holds a search over the
  tour's items (`#tree-search`, `editor-shell/editor-shell.ts`).
- **Tour details.** The
  tour's name in the top bar (`#tour-name`, a button) opens the details
  dialog (`details-dialog.ts`, `#details-modal`): name, description, cover
  and contact. The cover picker is drawn here: "None" and the session's
  `coverChoices()` as radios, each with its picture read from the zip,
  or from the session for a file brought in (`readContent`), as
  an object URL (released when the dialog closes). Apply goes through
  `session.setDetails`; a change refreshes, says "Tour details changed -
  not saved yet." and tells autosave (an edit like any other); no change
  says so too; a refusal stays in the dialog. Esc closes it; focus goes
  back to the name. The dialog sits above the toasts (a save's result toast
  stays until closed and covered its buttons). While it shows, the rest of
  the page is `inert` (`page-inert.ts`): Tab stays in the
  dialog. Opening another tour or losing this one closes it.
- **Save a copy…** (File): the tour as it is now, written to a new file
  while the tour's own file and its unsaved state stay as they were
  (`EditorSession.saveCopy`, named by `copyFileName`, "<name> copy.zip").
  The file is asked for IN the click (`pickSaveFile`), the copy holds the
  save slot as a `"copy"` (which leaves a due resave and the last save
  error as they were), a pick of the opened file or of the save target is
  refused before anything is written, and the copy keeps the walk only
  when the keep-the-walk item is ticked. While it runs the status says
  "Saving a copy…" and keeps the unsaved mark for what the tour's own
  file still lacks; once it ends, a resave that fell due runs
  (`resaveIfDue`). It is written into the picked file, or downloaded
  where there is no save dialog; a toast says where ("Saved a copy as
  <name>…"), or why it was not saved.
- **The File menu's items** follow the open tour and the save slot
  (`renderFileItems`): Save and Save a copy off while no tour is open or a
  save runs, Tour details off without a tour, Share and publish off
  without a tour or while the walk moves out. They are disabled the menu
  pattern's way (`setItemDisabled`, `aria-disabled`: reachable, a click
  ignored); the debug data add drives its item through
  `menuItemControl`.
- **Share and publish… (W2, D18, D19; once "Done").** File's
  `#file-publish` commits the inspector's typing, waits for a running save and saves
  what is pending ("Saving…" on the item, disabled, while it runs - the
  async-UI rule); a save that did not land keeps the dialog shut and says
  so in a toast ("Not ready to share yet: ..."). Then `done-dialog.ts` opens with the facts: where the last
  save arrived (`delivered`: in place under the target's name, or
  downloaded; "unchanged" when nothing was saved), the host (the link's the
  tour was fetched from - "own" for a link to no cloud host - else the
  setup's stored choice, else Google Drive; a picker of `TOUR_HOSTS`),
  the name its file has at the tour's link (`editor-link.ts`
  `doneHostedName`): in the session the tour was opened from its link, the
  link's own name (`linkHostedName`; null for a link that names no zip,
  such as a Drive file id - never the made-up name the save carries),
  else, for a save under a dated name (also reopened, or restored from a
  draft), that name without its date, null when that is a made-up link
  name or the sample's, so the update steps say to
  rename the saved, dated file to it before uploading it over that file
  (the draft keeps no hosted name of its own), whether the newest bytes carry the
  walk (`walkEntries()`; a check that fails is `unknown`, said as "may
  carry", never as "carries none"), and the
  Drive-mount tip's switch (`DRIVE_MOUNT_TIP_SHOWN`, off). The rest of the
  page is `inert` while it shows; Esc and Close close it - but not while a
  move runs - and focus goes back to the File menu's button. It waits for saves with
  `savesSettled()`, which can never spin: a claim still set on an ended
  `saveEnd` stops the wait.
- **Save the debug data** (`saveDebugData`): offered by Share and publish after
  a save as a new file left the walk out
  (`debugLeftOut`: the opened file carried a walk - `openedWalk`, cleared
  by a move that landed and at a close -, it is not opened for writing,
  and the newest bytes carry none). The file is asked for IN the click
  (`pickSaveFile`), the bundle built from the opened file
  (`EditorSession.debugData`) and written there, or downloaded where
  there is no save dialog. It holds no save: nothing of the tour changes.
  The opened tour file itself chosen as its target is refused before
  anything is written (`isSameFile` against `openedFile`, the name and the
  handle it was picked through): the bundle would land
  over the file it is read from. The file a first Save adopted is refused
  the same way (`target.isSame`): it is the tour's file then.
  The opened file is read when the save runs, not when the tour opened:
  the page keeps a reference to it (a `File`), valid only while the file
  on disk is unchanged, so a copy put in its place first leaves nothing
  to read (`EditorSession.debugData`).
- **Move the debug data out (D19)** (`moveWalk`; the walk written as the
  debug bundle, `debug-bundle.ts`,
  and the dialog's and the refusals' words name it as debug data): each
  step holds the page's
  one save slot (`claimSave("walk")`, which a save takes too, as
  `"explicit"` or `"auto"`: the save status names the holder and a new
  `saveEnd` is made for Share and publish to wait on; `walkMoving()` - the
  holder is the walk - keeps it disabled), and
  the dialog cannot be closed meanwhile.
  **The walk's file is asked for IN the click** (`pickSaveFile`, before
  any await: Chromium opens its save dialog only within a few seconds of a
  click, and the build takes longer). Then it checks the
  in-place file is unchanged, builds the move (`moveWalkOut`), and:
  - the opened tour file itself chosen for the walk: refused before
    anything is written (`SaveTarget.isSame`:
    the walk's zip over the tour left the tour nowhere);
  - with a chosen file: writes the walk's zip into it
    (`writeFileOrAbort`), then the tour - in place; a tour with no file
    to write into (a sample, a link, a file it may not write) returns
    `walk-saved`, and its download waits for a second click (after the walk's
    write the click's window has passed);
  - a refusal after the dialog gave a file says nothing was written into
    it and to delete it if the dialog created it empty;
  - dismissed: nothing moved;
  - without a save dialog (or one the browser refused): downloads the
    walk and returns `downloaded` - the tour is rewritten only on a
    SECOND click ("Take the debug data out of the tour"), since a started
    download is not one that landed;
  - the tour (`deliver` with `offerDownload: false`, in place or
    downloaded) is written only while the move is `current()` (no save
    landed between the clicks), and the move is committed only once both
    landed - so a failed write of either leaves the tour file, and the
    session's next save, carrying the walk. A failed tour write offers no
    "Download instead": the refusal is said in the dialog.
    `deliver` counts a write that landed as arrived, whatever follows it
    (the photos' copy).
    The outcome carries where the changes are now (`doneSaved()`), so the
    dialog's first line and steps follow.
- **Undo and redo.** Ctrl+Z
  undoes, Ctrl+Shift+Z and Ctrl+Y redo (Cmd on a Mac; by the key's letter,
  as Ctrl+S): one step of the session's edit stack (`editor.undo()` /
  `redo()`), over every edit kind - a text, a move, a delete, the "needs
  no GPS" setting, the details, a restore. `runStep` cancels a 3D
  gesture, commits the inspector's typing, ends the delete toast, takes the step and says it in a
  toast ("Undone: the delete of "Fountain".", "Nothing to undo.", or the
  session's refusal while a save runs); a step that took the selected row
  away (an undone paste's copy) selects the station that held it, so a
  Paste after it still has a target; a step is an edit, so it tells
  autosave. In a field (the inspector's, a dialog's input) and
  while a dialog shows, the keys are left to the browser: the field's own
  undo. A photo brought back after a save wrote its delete is drawn from
  the picture the session kept (`pictureOf`).
  - **A step across an in-place save writes the file again once the steps
    pause.** The open
    drops every draft record of an id the file on disk lacks, so a delete
    saved in place, then undone and the page reloaded before the next save,
    lost the note. `resaveIfDue` runs `RESAVE_QUIET_MS` after the last step
    (every step restarts the timer), at each save's end, and when the open
    dialog closes; it waits - the resave staying due - while the quiet time
    runs, while a save runs, while an edit is being made (`editing()`: the
    delete's Undo offer, a 3D gesture; their end asks again - the Undo
    offer's end, a finished or cancelled gesture), and while another tour is being chosen or opened
    (`busy`, the open dialog showing). Started during an edit, a resave
    would be claimed - which takes it on - and then held as an autosave
    is, and nothing would write the file until Save. One small window
    remains (filed as a follow-up): a resave already claimed, and still
    checking the file, when an edit starts is held the same way, and since
    its claim took the resave on, nothing raises it again until Save. A
    step restarts the
    quiet time before it ends the Undo offer, so that end finds the timer
    running. When
    the slice says a resave is due (`save.resave`; the rule, "crosses", is
    `tour-document.ts.md`'s "A step across an in-place save") and the tour
    is written in place (`target`), it saves through `saveTour("auto")` -
    quiet like an autosave: "Saving…" in the status line (Save disabled),
    then "Saved to <name>". Its outcome tells autosave as an explicit
    Save's does (a landed one ends a pause, a failed one pauses it).
    - **A failure** is said after the undo's own toast, through the
      existing channels: the in-place refusal toast (the file changed or
      moved, the permission lapsed, the write failed - with "Download
      instead") or the status line's "Not saved: ..." for a build that
      failed; the status line leaves "Saving…" and counts the change as
      not saved.
    - **Coalesced**: autosave writes about 3 s after each change, so nearly
      every undo starts at the file and crosses it. Written at once, a run
      of five undos was five rebuilds and five whole-file writes, and each
      undo that came while one rebuilt was refused. Now a run of steps is
      one write of where it ended.
      - **The quiet time is 700 ms**, a judgement for steps at a person's
        pace (a few hundred ms apart), not a measurement.
        - Shorter (towards 0) brings the refusals back for a slower hand:
          a step that comes once a resave has started is refused while it
          rebuilds.
        - Longer widens the window in which the disk still lacks the
          restored note. The draft does NOT cover that window: the open
          drops a record of an id the file lacks, which is the loss D33
          fixes. A reload in it asks first (`beforeunload`: the change is
          pending), so only a crash or a forced close loses it.
    - **A second undo** after the resave started is refused while it
      rebuilds, as during any save: the toast "A save is running - undo or
      redo once it has finished." (the delete toast stays). Once the
      rebuild ended (the file being written), a step is taken; when it
      crosses again, it is written when that save ends - so resaves never
      overlap a write, and the last step's view is what the disk keeps.
    - **Not for a download**: a tour opened from the file input, a link or
      the sample, a file the browser may not write, or one whose saves
      "Download instead" turned into downloads. `target` is null, the
      slice's `inPlaceAt` is null after a download, and a download cannot
      be rewritten silently. The earlier in-place file then stays as it was
      written.
    - **Also for a large tour** (autosave off): one full write per run of
      steps that crosses - the cost of the disk matching the editor.
    - **Held**: a resave that finds an edit begun (a gesture) gives
      itself back as an autosave would; the autosave writes it once the
      hold ends (a large tour's waits for Save).
- **Titles:** the top bar and the tab say the tour's name (`model.title`,
  the file's name when it has none): `<name> - Tour editor`.
- **The open dialog's fine print** is `save-target.ts`'s
  `saveFinePrint(window)`: Save writes the chosen file where
  the file picker exists, a tour from a link asks for its file as it
  opens (or at its first Save) where the browser adopts it, else gives a
  new copy
  (W2: it said "a new copy" in every browser).
- **Leaving** with unsaved work asks first (`beforeunload`), and so does
  File's Open… (`window.confirm`). Unsaved work counts an inspector field
  being typed in (`shell.dirty()`: focused, its text not the tour's),
  which is in no tour and no draft until it is left; the same typing
  holds the autosave (`editing()`). A text the tour did not take
  (`shell.unsaved()`) makes the page ask too, but holds no save and does
  not keep Share waiting (`unsaved-work.ts`).
- **Closing** a tour (another open) closes its session and its 3D view.
- **The page's store** (`createTourViewerStore()`, built first: the
  library's geo maths - the distance lines - runs only once one exists)
  holds the tour document (`../tour-document.ts`, D29-D31): the session
  is created on it (`createEditorSession({ store })`), and the page's save
  workflow state is its `save` status, not module variables - who holds
  the one save slot (`saveClaimed` / `saveReleased`; `saving()`,
  `walkMoving()`, the autosave's `by === "auto"`), a Save queued behind
  any other claim (`saveQueued`), a save built (`saveBuilt`), where the last
  one arrived (`saveDelivered`, read by Share and publish and by the status line's
  "Saved to …" / "Saved as …", `savedLine()`; `#save-status[data-saved]`
  is only a view of it, for the e2e, never read back; every write of the
  line goes through `showSaveStatus`, which sets its state, its words and
  its `title` together, so a line the 3D view's bar cuts short still
  shows whole on hover), the save's own
  rebuilds (the session's thunks, `../tour-document-save.ts`), and what the opened file
  allows (`saveLimited`: `largeTour`, `cannotSave`). An open resets them
  (`opened`), and so does a tour dropped for a late integrity failure
  (`closed`); the slot itself is kept across both, since the save holding
  it lets it go once it sees its tour gone. What stays in this module is
  imperative: DOM nodes, the file target and its lock, the draft handle,
  timers and toasts, and the built file a browser did not deliver
  (`undelivered`, a Blob; the store holds only that one waits).
- **The page's chrome state is the store's too** (`editorView`,
  `editor-view.ts`, mounted only here: `createTourViewerStore(undefined,
{ editorView, ...EDITOR_SESSION_SLICES })`, the session's own slices -
  the asset shelf - beside it): the selection, `busy`, `keepsWalk`,
  `openedWalk`, `doneBusy`, whether a save waits to be delivered, the
  file picker's `picking` and the 3D view's load. The page reads them
  through `ui()` and changes them only by `editorViewActions`
  (`setUndelivered(save)` for the waiting save), so another view of the
  page reads the same copy. Kept here on purpose: everything imperative
  above.
- **The 3D view** (`view3d-opener.ts`): every open of a tour opens it by
  a dynamic `import()` of `../editor3d/editor3d-globe.js`, so the page's
  own code holds none of it. While it loads the bottom bar's
  `#view-loading` says so; once it shows, `#view3d` is unhidden. A
  failure (its code, no WebGL, a lost context, an error) is said on a
  page of its own (`view3d-failed-page.ts`, `#view3d-failed`) with the
  File actions, until a later try shows the view. An import that does not arrive is tagged `chunk` here: the
  browser keeps that failure for the page's life, so its page offers a
  reload (after the unsaved-work guard) instead of trying again in place.
  A tour with nothing placed is no failure: the globe opens on it.
  Opening another tour
  or closing this one closes the 3D view (`view3d.close()`). The 3D
  view reads the tour from the store and the codes the open read
  (`openedLevels`), and edits through the page's `edits`:
  - `commit` (`commitSceneEdit`) writes a finished gesture as one undo
    step (`applyPlaceEdit` of `../placement/place-edits.ts`): it ends a delete's Undo
    offer, refreshes the views and tells autosave, or toasts a refusal.
    A block's pose that crosses into another station's circle asks first,
    in the blocking `confirmPausingFrames` (`askMove`, `move-question.ts`),
    so no drag is ever half applied; the drop stays drawn behind the
    question. What the write did to the item's station is said in a toast
    (`moveNote`);
  - `remove` (`deleteSelection`) deletes an item
    with the toast's Undo, a station (`deleteStation`), or a plain folder
    with everything in it (`deleteFolderSelection`: asked first with
    `folderDeleteQuestion`'s count, one step, "Deleted the folder
    "<name>" and its <n> items" with the Undo);
  - `duplicate` (`duplicateSelection`, Ctrl+D) copies a story right after
    itself (`duplicateStorySelection`: the copy selected, its folder open,
    "Duplicated "<title> copy"", for one held by the draft question
    once it lands, through `sayLanded`), a plain folder beside itself with
    everything in it (`duplicateFolderSelection`: the copy selected in
    its station's rows, "Duplicated the folder as "<name> copy""), or an
    item or a station beside itself,
    ends a running search and unfolds the station
    the copy is in (`showRowsOf`: the copy's name matches what was typed
    no better), selects the copy and says "Duplicated ..."; while a
    folder, an item or a station reads its pictures a held "Duplicating..."
    toast shows (`aria-busy`) and the store's `duplicating` makes another
    Duplicate do nothing but say so (`EDIT_STILL_RUNNING`), so a second
    Ctrl+D makes no second copy; each runs through `runReadingEdit`; a
    story's entry has no Duplicate (the bar offers none), so its Ctrl+D
    does nothing;
  - `copySelection` (Ctrl+C, the Edit menu's Copy) puts the selected note
    or plain folder, or every picked row, on the store's clipboard
    (`clipboard.ts`'s `copyOf`, then `copied`) and says "Copied ..."; a
    refusal is said (`NOT_COPYABLE`, `COPY_ONE_KIND`);
  - `pasteSelection` (Ctrl+V, the Edit menu's Paste) pastes the
    clipboard into the station the selection names (`pasteOf`, then the
    session's `paste`): one undo step, the station's rows unfolded, the
    copy selected, several copies picked (`picked`, as their sources
    were; a second Ctrl+V pastes again into the same
    station; a first copy pasted into another station stands where its
    original stands in its own, and each further paste of the same
    clipboard into the same station half a metre further east, counted by
    `clipboardPastedInto` once the paste lands and only while the
    clipboard is still the one pasted, `clipboard.ts`),
    "Pasted a copy" or "Pasted <n> copies"; while the pictures are read a
    held "Pasting..." toast shows (`aria-busy`) and the store's
    `duplicating` makes another paste or Duplicate do nothing but say so
    (`EDIT_STILL_RUNNING`; the Edit menu shows both disabled meanwhile); the toast goes either way, and a
    refusal is said with the tour unchanged. The run is
    `reading-edit-flow.ts`'s `runReadingEdit` (with `readingEditOnPage`). A folder's Duplicate (`duplicateFolderSelection`) runs
    the same way;
  - `cutSelection` (Ctrl+X, the Edit menu's Cut) puts the selection on
    the clipboard as a cut (`cutOf`, then `copied({ mode: "cut" })`) and
    says where to go next; nothing moves yet, the tree dims what is cut;
    Escape cancels it (`escapeAction`'s `clearCut`, "Cut cancelled"), and
    `refresh` empties a cut whose source an edit or an undo removed
    (`cutGone`);
  - a Paste of copied stations (the session's `pasteStations`, through
    `runReadingEdit`) shows and selects the first copy (`showNewStation`);
    one of copied stories (`pasteStories`) unfolds the target station and
    selects the first copy; either says "Pasted a copy" or "Pasted <n>
    copies", one undo step; any Paste, of whatever the clipboard holds,
    does nothing but say `EDIT_STILL_RUNNING` while a paste or a
    Duplicate still runs;
  - a Paste of a cut (`pasteCut`) moves the items onto the target
    station (the session's `moveChildren`) or reorders the stations, ONE
    undo step that keeps ids, with no station-move question first (the
    Cut was the decision); the clipboard emptied, the first cut row
    selected, and the toast says the items stand at the station's centre,
    answers that now go on and a view floored to the kind's usual one;
  - `clipboardKeys` takes Ctrl/Cmd+C, Ctrl/Cmd+X and Ctrl/Cmd+V (without Shift)
    only where `editKeysFree` holds and the page has no text selected,
    so a field, a dialog, a menu and selected text keep the browser's
    own copy and paste; a held key's repeats do nothing (one press, one
    copy or paste, one toast); the 3D view's `sceneKey` leaves both alone;
  - `groundMenu` and `objectMenu` hand a right click's (a long press's)
    ground menu and object menu to the shell (`shell.groundMenu`,
    `shell.objectMenu`);
  - `keysFree` (`editKeysFree`, shared with `clipboardKeys`) is false in a field, in a menu, for the pattern's keys on a menu's button,
    or for the arrows, Home and End inside a toolbar or a radio group
    (`key-target.ts`: the menu's arrows, Home and End must not nudge the
    selection behind it), while a dialog or the modal shows and while the
    page is busy, so the 3D view's keys leave those alone.
    A gesture under way counts as an edit being made (`editing()`, the
    `gesture` field of the view slice), and an undo or a redo cancels it
    first (`runStep`).
- **The clipboard**, given to the shell as `clipboard`: `copy`, `cut`
  and `paste`, which the Edit menu's Copy, Cut and Paste call
  (`copySelection`, `cutSelection`, `pasteSelection`).
- **The tree's station commands**, given to the shell as
  `stations` with a `say` (a toast), each one undo step that ends a
  delete's Undo offer, refreshes the views and tells autosave:
  - `add` (`addStationAt`) - a station under the camera ("+") or
    where the ground menu was opened: selected, its row unfolded, said
    (`Added "Station 4" under the camera` / `... here`); a
    refusal is said;
  - `reorder` (`reorderStations`) - the stations in a new order (the
    tree's drag, the inspector's Earlier and Later);
  - `split` (`splitItem`) - "Move to a new station"
    (`editor.moveToNewStation`): the new station selected, unfolded and
    said (`New station "..." with the pin in it`);
  - `duplicate` and `remove` - `duplicateSelection` and
    `deleteSelection`, as the 3D view's Ctrl+D and Del.
- **The inspector's edits**, given to the shell as `edits`, each one
  undo step that ends a delete's Undo offer, refreshes the views and
  tells autosave unless nothing changed; a refusal is said
  (`writeInspectorEdit`):
  - `station`, `text` and `block` - `editor.editStation` (name, description,
    radius, card picture), `editor.editText` (a pin's text) and `editor.editBlockField` (a block's other text fields, B2c);
  - `view` - `editor.editBlockView`, a free block's view (a long text's
    sign, from its writer's view picker);
  - `scene` - `commitSceneEdit`, as a gesture's (a typed place, a size,
    a station put on the ground); it returns the edit's
    `TypedEditOutcome` (`"refused"`: its toast said why), so a refused
    number stays in its field;
  - `groundItems` - `editor.groundItems`, items' heights in one step
    (the ground under each, or a typed Height: their places untouched);
  - `addItem` (`addItemTo`) - a new pin or long text in the station
    (`new-pin.ts`: clear of its items, inside its circle, on the ground
    the 3D view has loaded; `addNewItem`), placed by `editor.place`,
    selected and said (`Added a pin to "..."`, `Added a long text to
"..."`) only when it was placed; a refusal, a gone station's too, is
    toasted.
- **The 3D view's studio shell** (`editor-shell/editor-shell.ts`): made
  once at start; the opener's `onShown` sets `body[data-view="3d"]`
  while the view shows (which the shell's stylesheet follows; removed
  otherwise), and shows the shell over the shown view or hides it. Its
  selection is the page's `select`, Undo and Redo (the bar's and Edit's) are
  `runStep` (the tour's details open from the tour's name and its pen,
  `openDetails`, not from the shell), its pictures
  and the scene's content are read through `readContent` (the copy the
  page reads now), and its codes come from `shellCodes` (the model's
  codes with their stored position and print size as opened).
- **The dev server's test hook** `window.__tourEditor` (`{ editor(),
edit(write), edited(), view3d(), view3dTilt(deg), view3dDistance(m), view3dHeading(deg), view3dBuildings(on),
view3dPointOf(selection), view3dScreenOf(selection), view3dHandle(part), view3dUnder(x, y),
view3dGizmoSizes(), view3dFolderOutlines(), manifest(), selected(), dropTour(reason), deleteSelection(id) }`): an e2e reaches the editor session's edits no control of
  this page offers yet: `edit(write)` runs one through the inspector's
  commit path (`writeInspectorEdit`: a delete's Undo offer ended, the
  refresh, a refusal toasted, the autosave told) and answers the session's
  outcome kind; `edited()` only follows edits the e2e made itself (async
  ones, or several at once) with the refresh and the autosave told, and
  ends no Undo offer, so it is for setup with no delete toast up (with
  one up it throws rather than diverge from the page);
  `view3d()` is the shown 3D view's
  `stats()` (null while it does not show), `view3dTilt(deg)` tilts its camera,
  `view3dDistance(m)` moves it in or out, `view3dHeading(deg)` turns it
  round the point it looks at, `view3dBuildings(on)` shows or
  hides the globe view's buildings (the view's `setBuildings`; no chip yet), `view3dPointOf(selection)` says
  where a selection stands in its world; `view3dScreenOf`, `view3dHandle`
  and `view3dGizmoSizes` say where a selection and the gizmo's handles are
  on the canvas and how large, `view3dUnder(x, y)` what a press at a
  canvas point picks and whether it meets the move disc; `view3dFolderOutlines()` how many teal
  boxes show around a selected folder's items, and its dashed outline and name tag (null while the view does not show); `manifest()` is what a save would write
  now and `selected()` the selection; `dropTour(reason)` drops the open
  tour as a late integrity failure does, at the moment the e2e chooses;
  `deleteSelection(id)` is the page's own Delete of `id` (the edit, then
  the "Deleted ..." toast with Undo), for an e2e with no view to select
  from.
  Guarded by `import.meta.env.DEV &&
!import.meta.env.VITEST`, so a production build strips it.

- Once everything is wired the page sets `body[data-editor="ready"]`;
  the keyboard e2e waits for it (a press before the module ran went
  nowhere - a flaky run under load).

### A model's own parts

The shell's and the 3D view's `model` edits go through
`writeInspectorEdit` to the session's `editModel` (a refusal toasted).
The dev hook adds `view3dModelParts()` and
`view3dModelScreen(id, at)` for `editor3d-model.spec.js`;
`view3dSoundIcons(on)` for `editor3d-world-marks.spec.js` (the same
pixels with the sounds' icons and without them).

### Stories in the tree

A move of a station's item or story (`stations.moveChild`, from the
tree's drag or the inspector's buttons) is one step; one onto another
station asks first (`confirmPausingFrames` with `stationMoveQuestion`:
an item will stand at that station's centre, a story's entries keep
their layout around it, and either needs placing again), writes nothing
on no, says `Moved to "<station>"` in its toast with the same rule for
an item or a whole story, and answers
whether it moved (the shell then flies the view there); its toast names the
answers that now go on to the next entry and an item now standing in the
world in its kind's usual view, and a refusal is said in a toast.

The tree's add makes a story (`addStoryTo`) or an entry (`addToStoryEntry`),
selects it, says it in a toast, one step each. A kind made from a file
(picture, video, sound, 3D model) goes through `addFromFile`
(`add-file-item.ts`): the page's one file picker (`file-picker.ts`, a
cancel adds and says nothing), a held toast `Adding "<file>"...`
(`data-testid="add-file-busy"`) while the file is read onto the shelf,
then the item at the station's free spot or the story's end as one step,
selected and named in a toast (`Added the sound "<title>" to "<station>"`),
or the refusal in a toast; a file the draft could not keep adds the
usual warning. Deleting a story asks first
(`confirmPausingFrames`, naming what goes with it: its entries, and its
untitled automatic station by name when that goes too, `delete-questions.ts`
`storyDeleteQuestion`), and its toast says when the station went with it;
deleting a station asks the same way (`stationDeleteQuestion`: its stories
by name, its free items by count), except when the tour refuses it (its last station), which
is said instead; an entry goes without a
question, the toast's Undo taking it back and saying how many answers no
longer lead to it. Every delete shares `deleted`, the toast and its Undo.

### The asset shelf's panel

Once a tour is open, `openShelfPanel` builds the shelf's panel
(`asset-shelf/shelf-panel.ts`) in `#shell-shelf`, with the bar's
`#shelf-toggle` and the phone's `#shelf-pill`, on that session's shelf; it
is destroyed when the tour goes (`dropTour`). It reads
`selectShelfRows(store.getState())` and redraws on the store's changes; its
places come from `assetPlaces` over the manifest to write and the row's
uses (`shelfRowUses`: a character's entry lists where his files are used), and a place's
button selects it with a pan (`select(selection, true)`). It is the docked
Files panel: opening it asks the shell to `reveal` it, its toggle pressed
again to `conceal` it, and the shell's `onFilesShown` redraws the toggle.
On a phone, `(width <= 700px)`, its pill shows while there is work; a
change of that width redraws the panel. "Add files..." opens the picker for
several files of every kind (`filePicker.pickMany`) and the shelf page
actions' `addToShelf` (`asset-shelf/shelf-page-actions.ts`) read each one onto the shelf through the session's `addFile`, used
nowhere yet (a save leaves out what nothing uses): a busy toast
(`data-testid="shelf-add-busy"`) while they are read, a refusal or a
throw said per file, a picker that fails said, the last file added
revealed and a toast saying how many arrived. A place with no selection
(a character) is plain text; the tour's cover place (`TOUR_COVER_SELECTION`)
opens the tour details.

## Error reporting

The first statement after the imports is `startErrorReporting({ app: "tour-viewer", prod: import.meta.env.PROD })` (the framework's `utils/sentry-options.ts`): in a production build it starts the error service with the strict profile of the apps visitors use (errors only, no traces, an `app` tag, every report scrubbed of coordinates, map cells, long ids, quoted text and link paths). A dev server and the unit tests send nothing. The page flag `?sentry-test` sends one harmless test report. It runs after the imported modules have been evaluated, so an error thrown while a module loads is not reported.

## Tests

The modules it wires have their own unit tests; the page is pinned by
`playwright-tests/editor3d-globe-default.spec.js` (the plain link opening
the globe, an empty tour on the globe and its first station, the
cannot-open page for no WebGL and a failed load with its File actions,
"needs no GPS" through Tour details, save and open),
`playwright-tests/editor.spec.js` (the details dialog, the fine print,
the undo keys, a delete's Undo after its autosave - written again at once,
since that undo crosses the in-place save - an undo across an in-place save
written at once ("Saving…" while it writes, then a reload keeping the note),
its failed write said after the undo, an undo of an edit made after the save
writing nothing once the quiet time passed, three undos at a person's pace
making one write with no refusal, an undo while a write runs written at that
save's end, a large tour's undo written, no download by itself after
"Download instead", and a resave waiting while another tour is being chosen
(D33), and Share and publish with the
walk's move - the save dialog asked for on the click and the walk in the
chosen file, the dialog held open and its item disabled while it runs, the
download's second click, the tour file itself refused as the walk's, a
tour with no file downloaded on a second click, a dismissed walk save and
a failed tour write
each followed by a save that still carries the walk - among them; the
debug layer and "Add debug data…": an added file's captures and line,
another tour's and a plain recording's lines, a refusal, no save carrying
it, a reload forgetting it, a drop on the panel shown in place of the
tour's walk, a picked scan remembered across a reload and shown again,
then said gone) and `editor-entry.spec.js` (the
"Nothing to save" toast, the open from a link); `way-in.spec.js` checks its first paint.

`editor.spec.js` also renames a station through the test hook, closes the
tab, and sees the draft offer the change and Restore bring it back (seen
red with the settings record's stations left out). The chrome state's
slice: `editor-view.test.ts`. The 3D view's loading and failure states
and its WebGL contexts over many opens: `editor3d.spec.js`; the studio
shell's layout, its fold steps, the menus by keyboard and touch and the
unsaved mark, and its tree clicks: `editor3d-shell.spec.js`; Save a copy
and the menus inside the window: `editor.spec.js`; editing in
the 3D view (a drag saved and undone, every key, Ctrl+D and Del, a second
finger's cancel): `editor3d-edit.spec.js`.

The first Save of a tour without a file (`editor.spec.js`, all with the
click-bound stand-in save dialog, which a call outside the gesture finds
refused): adopted and then saved by itself; the walk kept in the chosen
file and Share and publish naming it as the walk's; an undo across that first save
writing the file again; a dismissed dialog keeping the save (the stand-in
dismisses only inside the click, so a dialog asked for after the build
would download and fail it); Ctrl+S and Share and publish each asking
inside their own gesture, its line naming "the file you chose when you first saved";
and a chosen file that cannot be read back saying so, the next Save
asking again. A tour opened from its link or the sample (`editor.spec.js`):
asked for in the click under the link's file name, "Saving into" while
the held write runs, then the toast, the file holding the tour and the
first edit saved into it by itself, the written file's size and SHA-256
the link's own, and Share and publish's line; a link that fails after a
pick writing nothing, the file kept and the sentence said in a toast that
outlasts the usual toast time, and an existing
(seeded) file picked neither written nor deleted; a write refused at the open (a
lasting toast, the status line back, the name the open's, the file
kept, the first Save of a change asking again); the save slot held
while the write at the open runs, Save unavailable then and a Ctrl+S
pressed then saving the edit made meanwhile once the write landed (the
page's clock paused, so no autosave could); a file another tab is
editing not said to save by itself; a dismissed dialog
leaving the tour in the browser (the status line says so) and the first
Save asking again, under the dated name; a Ctrl+S pressed while a copy
is being saved saving the tour once the copy is done; and on Android (its client hints) the same dialog as
on a desktop.

## Narration

`writeNarrationEdit` runs a section's change through the session (`editNarration`), redraws, and says a refusal through the page's toast, and a voice whose file the draft could not keep (`notBackedUp`) with `FILE_NOT_KEPT`; its outcome, and the poster's (`writeVideoPoster`), is `"waits"` while the draft question is open (`takenOutcome`), so the section says nothing as made; it then judges the autosave again (`judgeAutosave`: off once `nextSaveBytes()` is over the cap, on again once it is back under (an undo alone keeps the file in the save, since its redo names it; the edit that drops that redo frees it); asked by every edit through `tourChanged` (the test hook's `edited()` too), by an unchanged narration answer and after every save; never for a tour not written in place or one that `cannotSave`. `nextSaveBytes()` counts the opened file by its entries' sizes until a save, so a tour opened just over the cap by its zip overhead alone may turn autosave on at its first judged edit). The session's `fileReaders` are three's loader with `largestSide` (imported on first use) and `videoPosterOf`; `readContent` reads a file brought in from the session (`contentOf`) before the opened file; the shell's `narration` command reads `EditorSession.narration`, and `voiceMaxBytes` hands the section the configured autosave cap (`autosaveMaxBytes`) as its voice file limit.

## Files dropped anywhere, and an item's file replaced

- A file dragged over the open editor marks the page (`body.file-drag`)
  and the row or file field it would be used in (`.file-over`); the
  opening page's drop box and the debug panel keep their own drops.
- `dropFiles` (`file-drop.ts`): a file a tour does not take is said by
  name; dropped on a station's or a story's row it is added there
  (`addFromFile`, one step each); on an item's file field it becomes that
  item's file (`useAsItemFile`); anywhere else it goes onto the shelf only
  (`addToShelf`). Every file lands on the shelf either way. A model to
  convert (`model-convert/import-plan.ts`: a glTF with its parts, a zip
  of its folder) starts `open.imports`; once converted it goes the same
  way (`model-convert/import-delivery.ts`, through `useFileAt`), and
  the pictures dropped with it wait for it; the ones it did not use are
  let go after it to where the drop was made, as a plain drop's would be
  (`placeDropped`, the same path the files a tour takes as they are go:
  a row or the shelf; from an item's file field, which took the model,
  the shelf, `leftoverTarget`). Once converted onto the
  shelf, its toast counts the notes its card carries ("with 2 notes on
  its card"). A part dropped alone (.bin,
  .mtl, .tga, .bmp) is refused in words. "Add files..." goes through the
  same drop, on no row. Only
  the loose files (the shelf's add, a drop on the page) show the Files
  tab; an add that makes or changes an item keeps its Details in sight
  (the shelf toggle's badge carries the processing).
- `useAsItemFile` / `replaceItemFile` (the inspector's "Replace...", a
  picker of the block's own file kind): a busy toast
  (`data-testid="replace-file-busy"`) while the file is read, then "The
  item now shows ..." or the refusal; one step (`setItemFile`).
- The shell's `fileNameOf` reads the shelf's names, so the inspector shows
  a file by the name it came in under.
- The shelf's thumbnails (`thumbOf`) are the session's own bytes
  (`addedFileOf`): a picture's, or a video's minted poster's; an opened
  tour's files keep the kind's icon. The page reads a video once through
  `videoLookOf` (`video-poster.ts`) for its poster and its length.
- The shelf's delete of a file in use (`removeUsed`): its confirm reads
  the session's `deletePlan`; the delete is the shelf page actions' `deleteInUse` over
  `deleteFileAndUses`, said through `deleted` like any delete ("Deleted
  <name>.", the page's Undo toast, held against the autosave by
  `undoOffer`); a refusal is said. A delete that made no step (nothing
  used it after all) is said without an Undo.
- The shelf's "Replace everywhere" (`replace`): the shelf page actions'
  `replaceEverywhere` picks
  a file of the old one's kind, shows a busy toast
  (`data-testid="replace-everywhere-busy"`) while it is read, then
  `replaceFile`'s one step said with the page's Undo (`offerUndo`:
  '"<name>" is used in N places now.'), or the refusal.
- `offerUndo(said)` is the Undo toast every delete and the replace share
  (its tap is `undoTap`, `undo-offer.ts`): its Undo is the stack's while the step is the newest; tapped after a
  newer change it says so instead of doing nothing.
- The shelf's "Use in..." (`useIn`): its choices are `useInChoices` over
  the manifest to write for the file `assetOf` finds; `useShelfFileIn`
  takes the chosen key - a station or a story adds an item made from the
  file there (`placeFrom`, as a drop does; selected, then "Added the ..."),
  an item takes the file (`setItemAsset`; "The item now shows ..."). One
  step either way; a refusal is said.

## Characters

- File, "Characters…" (`#file-characters`, disabled when no tour is open)
  opens the Characters list (`characters-panel.ts`).
  - Its tour adapter (`charactersTour`) wraps the session's character
    methods, and refreshes and tells the autosave after each change; each
    change (the Undo's restore too) ends a pending delete Undo first.
    `fileIds` names a picture as the tour does (`tourPictureIds`: the hash
    of its bytes without their metadata, then the hash of the bytes as
    they came, which a tour saved before the strip holds).
  - The library is opened once (`characterLibraryNow`).
- `dialogOpen()` counts the list and the maker, and the page's Escape
  handler leaves them to their own dialog.
- While the maker shows, the 3D view does not draw (`makerShown` to
  `setPaused`).
- The add menu's Character (`addCharacterTo`) calls `makeForTour({ hold })`.
  From the maker's close until the outcome a held toast says "Adding the
  character to the tour..." (`aria-busy`), with a Close as the page's
  other held toasts have, so an add that never settles cannot leave it up
  for good; `makeForTour` takes it down once the add settled, before the
  outcome's toast, and says a failure after the close itself; one before
  it is said here ("The character was not added: ..."). In a
  station the character then stands free (`addNewCharacter`, selected,
  toast `Added X to "Station"`); in a story it becomes the story's last
  entry, standing at the station's free spot on the ground
  (`addCharacterToStory` with the 3D view's `groundAt`).

## Escape and "Pick in 3D"

Escape disarms an armed "Pick in 3D" (`editorView.pointPickAsked({ on: false })`) and keeps the selection; it comes after closing a dialog, before deselecting. The order of what Escape closes is `escapeAction` (`editor-modals.ts`), which also holds the backdrop dialogs' hold on the page (`holdOutside`); the inspector's typed edits run through `writeTypedEdit` and `inspectorWriteCommands` (`after-edit.ts`).
