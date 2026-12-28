# tour-document-save.ts

## Purpose

The tour document's save (the follow-up of D30, root rule "App state lives
in the Redux store"): a page's Save of the open tour as thunks against the
store. The snapshot is the document's, the file is rebuilt by the Finish's
rules (`finish-rebuild.ts`) from the newest bytes, and what it wrote lands
in the document (`saved`). The slice's save status (`tour-document.ts`,
`save.rebuilds` / `save.status` / `save.error`) is the one place that says
a save runs, landed or failed; an undo waits for it (`canStep`).

Both pages save through it: the desktop editor's Save
(`editor/editor-session.ts`, `save`) and the phone's Finish
(`creator-finish.ts`, `queued` with its own steps, the code levels, a
progress line and a stop check).

## Public API

- `createTourSaves({ tour, generation, fileOf, picturesRead, maxFileBytes?, fileNameOf?, refuses? }): TourSaves`
  - `maxFileBytes` (default the archive's entry cap) - a file the save
    would write that is larger, or a picture whose record is over
    `TOUR_MAX_IMAGE_PIXELS`, refuses every save of the handle (`rebuild`
    throws, so the slice says it): "<name> is still too large to save -
    it is being made smaller. Save again once it is ready, or remove
    it." `fileNameOf(id)` gives the name; without one the kind is named.
    Derived from the bytes held, never a flag, so a reload that brings
    the original back from the draft is refused the same way; a zip
    never carries an entry its readers would refuse, nor a manifest
    naming an entry the zip lacks.
  - one handle per open; it keeps the imperative resources only - the
    newest bytes (a Blob), the queue's tail.
  - `tour` - the open `TourSession` (the rebuild's reads, the file's
    name).
  - `generation` - the open the saves belong to
    (`TourDocumentState.generation`).
  - `fileOf(id)` - the bytes the session's files table holds for an asset
    id: a photo's picture (an undo brought the photo back after a save
    took it out of the file), carried for a photo the written file has no
    picture for, and each file brought in (`addedAssets`) the written
    tour does not list, written as a new entry at its path.
  - `picturesRead()` - settles once the pictures being read are read: a
    save waits for it, so a picture is read before a rebuild replaces the
    bytes it may be read from.
  - `refuses()` (optional) - why the document may not be written now, or
    null. Asked in the one place where a snapshot is taken (`snapshotOf`),
    so `save`, `snapshot()` and every run waiting in the queue throw these
    words; a run whose snapshot was taken before goes on. The desktop
    refuses after a Restore that broke off (`editor/editor-session.ts`).
- `TourSaves` (exported, with `NewestBytes`)
  - `generation` - the open the handle belongs to: a page keeps one
    handle per open by this (`creator-finish.ts` makes a new one for a
    tour opened since).
  - `fileName` - the name every save of this open is written under
    (`finishedFileName`: the opened file's, made safe).
  - `newest()` - the newest bytes this open's saves wrote (`NewestBytes`:
    the Blob, the `manifest.json` list it carries, the tour.json it
    carries as `written`, and `delivered` once a save delivered it); null
    before one landed (a rebuild then reads the opened file, under its
    budget).
  - `markDelivered(blob)` - a save delivered `blob`: when it is still the
    newest bytes they carry `delivered: true` (the phone's leave guard);
    an older Blob changes nothing.
  - `save({ keepScan, inPlace? })` - thunk; resolves with the
    `FinishedTour` it built. Queued behind the saves before it; when it starts,
    the snapshot (`TourSaveSnapshot`: the entries with their kept
    pictures, the deletions, `manifestNow`, the frames, the history
    `position`) is taken before
    any await, then the pictures' reads, the rebuild, the landing. Rejects
    with `TOUR_REPLACED` when another open replaced this one before it
    started, and with the rebuild's own error; either way the slice says
    it (`saveEnded`'s `error`, status `error`). `inPlace`: the page writes
    the file over the opened one; the landing then names the snapshot's
    history `position` (`saved`'s `inPlaceAt`, D33 in `tour-document.ts.md`).
  - `queued(start)` - thunk; runs `start` after the saves queued before it
    (at once, inside the dispatch, when none of this open runs), counted
    by the document: `saveStarted` at the call, `saveEnded` (with the
    error message on a failure) BEFORE the caller hears the end, so an
    undo asked for right after an awaited save is not refused. The
    desktop's move of the walk out runs in the same queue.
  - `snapshot()` - thunk; the document as a save reads it now.
  - `addedBytes(state)` - the bytes a save of `state` adds to the written file, by the snapshot's own rule: the pictures of the captured photos it does not host, the timing texts and the files brought in it lacks; with `keptOnly`, only the files the write keeps (`visitorEntryNames` of `manifestToWrite`, the rebuild's own filter; every file when no manifest can be built). Less the sizes of the old entries a smaller file replaces (`replacedOf`), from the newest bytes' entry sizes the handle keeps: the opened file's entries, then each landed save's written files and removed entries. An entry not known there counts 0, so the count errs high, never low.
  - `picturesRead()` - settles after the input's `picturesRead()`
    (before a rebuild replaces the bytes a picture may be read from; the
    desktop's move of the walk waits for it too).
  - `rebuild(snap, keepScan, whole?, options?)` - thunk; `rebuildFinishedTour`
    from the newest bytes, or from `whole` (the opened file as the caller
    already read it, so it is not read twice). `options`
    (`TourRebuildOptions`): `levels` (the code files to write; none by
    default), `onProgress(done, total)` and `shouldContinue()` (the
    phone's progress line and stop check). Throws what the rebuild throws,
    and "the save was stopped" for a stopped one. It reads the document again
    once the file is built: see "A file used while the save builds".
  - `leftOut(state, written)` - the ids of the files that the tour's newest
    bytes hold, `written` lacks, and a save of `state` would write (an item, a
    story, a card, the cover, a character or a step of the history names
    them). Empty for another open. `rebuild` asks it, and so does the
    desktop's move of the walk, whose file waits for a second click before it
    lands.
  - `land(finished, snap, inPlace = false)` - thunk; `finished` becomes the newest bytes
    and the document's written file (`saved` with the snapshot's
    deletions and frames, and `inPlaceAt: snap.position` when `inPlace`;
    nowhere for a tour opened since).
- `dispatchThunk(store, thunk)` - dispatches a document thunk into the
  store, through its middleware. The framework's store runs Redux
  Toolkit's default middleware (the thunk middleware among it) but its
  type names only plain actions; this is the one cast that says
  otherwise. A store without the middleware refuses the function (Redux:
  "Actions must be plain objects").
- `TOUR_REPLACED` - "Another tour was opened since: this one is no longer
  open here." (also the desktop's refusal of a move of the walk).
- Types: the module-private `TourDocumentThunk<R>` and `TourSaveSnapshot`
  are read through the handle. (`TourSaveBuilt`, the
  file built with what the open's bake decided, went with the bake.)

## Invariants & assumptions

- **The status is the slice's.** The handle keeps no flag of its own: the
  queue's "a save of this open runs" is the slice's `save.rebuilds` for
  this generation.
- **One handle per open.** The queue waits on the handle's own tail, so
  two handles for the same open would run their saves in parallel, each
  from its own newest bytes. A page creates one when it opens a tour
  (`editor-session.ts` does, per session; `creator-finish.ts` at the
  open's first Finish) and never a second.
- **The snapshot is taken when the save STARTS** - after the saves queued
  before it (at the dispatch only when none runs) - and before its first
  await: an edit made from then on stays pending for the next save
  (`pendingAfterRebuild`, by content).
- **Saves run one after another**; the second starts from the first one's
  bytes (`newest()`), so a deleted photo's file stays gone.
- A save of an open another replaced, begun before, keeps its own
  snapshot and lands nowhere (`saved` checks the generation); one asked
  for after builds nothing (`TOUR_REPLACED`).
- Blobs are never state: the newest bytes and the pictures stay outside
  the store.

## A file used while the save builds

- A write leaves out every file that nothing uses, since a visitor downloads
  each file a tour lists. Its snapshot is the document at the start, so a step
  made since may use such a file. Landed so, the document would name a file no
  save has: each later save throws, and a closed tab loses the item.
- `rebuild` therefore asks `leftOut` before it hands the file over, and builds
  again from the same bytes (`source`, read once) with those files kept. It
  repeats while steps made meanwhile use another one, at most once per file.
- The written file holds the bytes then, so the draft, which keeps no bytes of
  a file the opened tour had, needs nothing of its own on either page.
- The price: such a save takes twice as long. A save during which no step uses
  a left-out file is built once, as before.
- Between that check and the landing no step can come in: only promise
  callbacks run there. A caller that waits in between asks `leftOut` itself.

## What the snapshot keeps for an undo

The snapshot carries what the undo history still names, kept by the rebuild: `keepAssets` (`historyAssetIds`), `keepStoryAssets` (`historyStoryAssetIds`, a captured photo's image an undo step shows in a story) and `keepEntries` (`historyTimingEntries`, the read-along entries; a timing nothing names is removed).

## Examples

```ts
const saves = createTourSaves({
  tour: session,
  generation: selectTourDocument(store.getState()).generation,
  fileOf: (id) => files.get(id),
  picturesRead: () => Promise.all(pictureReads),
});
const { finished, photos } = await dispatchThunk(
  store,
  saves.save({ keepScan: false }),
);
```

## Tests

`tour-document-save.test.ts` on real zips: an in-place save naming the
snapshot's position (an edit made while it ran is not in it) and a download
naming none (D33), a save that lands (saving while
it runs, then the written file, nothing pending, idle), one that fails
(the reason in the slice, nothing written, the edit still pending), a save
asked for while another runs (the first's read held on a promise: the
second starts only once the first landed - its snapshot then, so an edit
made after it was asked for is in it - and from the first's bytes, so the
opened file is read once; confirmed red with the queue removed), an undo
asked for while a
save runs (refused, then taken once it ended), and a save of a replaced
open (one begun before lands nowhere, one asked for after rejects). The
desktop's whole save and walk move are covered through the session
(`editor/editor-session.test.ts`), and both pages' writes by the parity
contract (`tour-document-parity.test.ts`, and as a property over
sequences of edits, deletes, new pins and names,
`tour-document-parity.property.test.ts`). The phone's Finish through the
handle (the snapshot at the tap, undo refused until its completion step,
the progress line, a stop by a tour switch, a second Finish from the
first's bytes) in `creator-finish.test.ts`, its delivered save in
`creator-handoff.test.ts`.

`draft-dropped-file.test.ts` holds "A file used while the save builds" on both
pages: each way a step can use such a file, the bytes in that save and the next,
a tab closed after it, an undo and redo, a second save at once, a failed build
(either of the two), and that no second build runs without need.

## Narration files

The snapshot carries `timings` and `files`: each read-along text set here that the written file does not hold, and each file brought in here that it does not list at that path, with the bytes the page keeps (`fileOf`). The rule is derived, never a flag (`assetBytesPending`): a smaller file that replaced an asset the written file lists (`assetOptimized`) is written, and its old path goes into the snapshot's `replaced`, which the rebuild removes; one at the same path (a WebP made smaller as WebP) is written while the snapshot's swap count is not the written file's, its old entry replaced in place and its size subtracted in `addedBytes` (`rewrittenOf`). The snapshot carries `swaps`, which `saved` records as `swapsWritten`. A save already running when the swap lands snapshotted the old record, so it writes the original and the next save writes the new file. After the write, `timingsWritten` follows what the written tour names (`visitorEntryNames`); an entry nothing names is written nowhere.
