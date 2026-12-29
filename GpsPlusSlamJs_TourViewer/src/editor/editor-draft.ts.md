# editor/editor-draft.ts

## Purpose

The desktop editor's draft: every edit since the opened file,
kept in this browser so a closed tab, a crash or a file that no longer
reads does not lose it, and offered back by the next open of the same
tour. The phone's records and rules (`draft-persistence.ts`,
`authoring-draft.ts`) and its per-id queue (`gps-plus-slam-app-framework/utils/keyed-chain`), under the
editor's own namespace, one tab at a time.

## Public API

- `createEditorDraft({ openStore, holdLock, noBackup, unreadDraft?, leftOutCounted?, onWriting? }): EditorDraft`
  - `openStore(key)` - a draft namespace's store (`draft-store-root.ts`),
    undefined without persistence; `holdLock(key)` - this tab's hold on the
    draft key (`holdEditorDraftLock`); `noBackup(reason)` - said once per
    opened tour (`"storage"`: no storage or a write that did not land;
    `"other-tab"`: another tab holds the draft); `onWriting(true|false)` -
    writes started / all settled (the page's `data-draft` mark).
- `EditorDraft` - the four `DraftObjectWrites` (`draft-actions.ts`), plus:
  - `saveObject` writes through `writeDraftLiveRecord`
    (`draft-persistence.ts`, shared with the phone's draft): a record that
    landed takes its id's tombstone away, so a note edited over an offered
    deletion (whose tombstone stays until "Delete it") is offered as the
    edit at the next open, never as deleted again. A key move's carried
    records go through it too: the new key's namespace may hold an older
    session's tombstone for an id it carries. It writes every version
    the remembered base of its id carries, in one write: a forget (an undo back
    to what a running save writes) took the stored base with it, and so did a
    note of a build that did not land. Without the built versions a reload
    after that save lands would not offer the record. A key move's records
    carry them the same way, so an older session's base in the new key's
    namespace is added to, or goes, and never stays alone beside the record.
    A record whose base is lost (its write failed at an earlier visit) has
    none to carry: the new key's base for its id goes first
    (`removeDraftBase`), and when it stays the record is not written there,
    counts as not landed, and the old namespace keeps it.
  - `settingsUnsaved()` - true while the latest settings write issued
    for the open tour did not land (reset by a close; a write of an
    earlier open sets nothing; a count of the writes keeps an older write
    from deciding, since a key move writes the record in a new queue that
    can land before the old one; a `writes()` handle of a closed tour
    reads false). Kept in the draft, not the store: it says whether an
    imperative storage write landed, which no view shows and no action
    changes. `followDocument` then writes the record again at the next
    edit
    (`draft-shared-behaviour.test.ts`, "a refused settings write is
    written again by the next change ...").
  - `saveSettings(settings, after?)` - the tour's settings
    (`EditorTourSettings`: `{ needsNoGps, details?, stations? }`, including
    the tour's details and the station poses) as they
    stand now: the
    `settings` record is written while it differs from the file on disk
    (or from a build's value), removed once it does not; whether it landed.
    The record may also hold `handMadeStations` (compared like the other
    fields) and `createdStations`: a station the page created
    (whole frames at their current poses: one made by "Move to a new
    station", for one) that the compared file does not carry counts as a
    difference, so a record holding nothing else is kept: the draft's
    notes name it, and without it a reload would seat them again by the
    station rule under a new id. Such a record is offered only beside a
    note it can seat, names nothing in the offer's words (it is not a
    change of its own; `settingsWhat` is then absent, and `restoredLine`
    speaks of the notes alone), and goes at an open with no note to offer.
    Once a station was edited, added, deleted, reordered or copied here,
    the record also holds `frames` (the stations edited beyond their pose
    or added here, whole), `order` (when a restore needs one) and
    `deletedStations`: the stations' differences from the compared file
    (`changedFrames`: a frame edited beyond its pose - `sameBeyondPose`,
    by data whatever its key order, so a frame the file carries alike is
    no change and the record goes once an in-place save wrote it - added,
    deleted, or the shared stations in another `order`) count as changes,
    offered and named - "the
    details of a station" / "of N stations", "a station added" / "N
    stations added", "a station deleted" / "N stations deleted", "the order of the stations",
    and `settingsWhat` "this tour's stations".
  - `writes(): EditorTourDraft` - those five, and `built` and `landed`
    below, bound to the tour open NOW, which the page gives the editor
    session and its saves: once another tour opens they are dropped
    (resolve without writing), so a late write of the old editor never
    lands in the new tour's namespace with the new tour's `seen`, and a save of
    the old tour that lands while the next one
    opens moves nothing of the new tour's draft.
  - `open(fileKey, manifest, entryInFile?)` - closes the last tour's hold, holds
    `editor:<fileKey>`, reads it, clears what the file carries, and
    resolves `{ offer, leftOut, backedUp }`: `offer` (`objects`,
    `deleted`, `made?` - the ids among `objects` that are copies made here
    (below), `pictures?` - those copies' photo bytes by id, `settings?` -
    the record when the file does not carry it,
    `text` from `restoreOfferText`, changes and deletions named apart (an
    item moved between a story and the free items is its station's
    changed frame alone: its object record or tombstone is neither a
    change nor a deletion of its own), a
    changed setting counted as a change and NAMED with its value - "It is
    "This tour needs no GPS" turned on." alone, "One of the changes is
    ..." beside notes; changed details counted
    one per field and named by field - "Changed: the tour's details (name,
    contact)." - W2; moved stations counted one each and named "the
    position of a station" / "the positions of N stations"; changes and
    deletions are counted by id, so one a moved station carries is not
    counted twice, and each smaller file for an asset of the opened file
    counts as one change of its own),
    `settingsWhat` (how `restoredLine` names the settings part: the
    setting, "this tour's details", "this tour's station positions", or
    "this tour's settings" for more than one kind), or null; `leftOut` - the
    lines on what the draft keeps without offering it (`leftOutLine`), none
    for nothing. Awaited before the
    tour shows.
  - `restored()` - the session applied the offer (its writes rewrote what
    it applied).
  - `discard()` - "Delete it": every id of the offer (none is this page's
    own: no edit is taken while the question is open, and a Restore writes
    here only once all of it came through), and an offered settings record
    (`SETTINGS_REJECTED`), rejected in the meta (the commit point), then the
    record and the ids' files removed; false when the meta write did not
    land - the meta is put back in every place that had taken it, before the
    answer; when that fails for an earlier place, which then goes on hiding
    the draft, the page says that no backup is kept. The offer stands until the rejection
    landed, so a save that lands meanwhile keeps the draft's files, and one
    into another file carries the offer along: the deletion then runs in
    every place the draft was carried to (`Space.next`), after the carried
    records landed there, also when the tour closed meanwhile, and it is done
    only when it landed in all of them. Each place stays locked until then.
    Only the settings record's removal is awaited, and that is safe: once the
    meta rejects them, the next read refuses the record and the files
    whether or not they were removed (the next open removes what is left),
    and a removal that throws is caught (pinned in
    `draft-shared-behaviour.test.ts`, "discard: a tab closed right after
    the rejection landed ..."). A setting saved afterwards claims the
    record first (`settingsIn`: removed, the meta rewritten without the
    entry, then written), as an edit claims a rejected object id. The
    open reads the record through `readSettingsText`, which honours the
    rejection only in a meta that passes `isMeta`: a meta that parses
    but fails it rejects nothing, so the open would read a rejected
    record. Acceptable, since every meta this code writes passes `isMeta`.
  - `writes().built(written)` - a save was built: each pending record's version in
    the written manifest (as a reader parses it, `manifestAsRead`) joins its
    base's `written` list; the setting's keep is decided again against the
    build's value. An item that the written manifest lacks (deleted, or in a
    story there, also when it came back while the save built) adds
    `WRITTEN_AWAY`: it is then not read as deleted elsewhere in the downloaded
    file. When neither the version nor the removal of an older base
    lands (`noteDraftBuilt`), the backup notice is given: the built file
    would call an edit made during the build replaced.
  - `writes().landed(written, fileKey)` - an in-place write landed: pending changes
    the file now carries clear, the file's versions become the `seen`
    source, the setting's keep is decided again; when `fileKey` is another
    key, the draft moves to it synchronously and the old namespace is
    emptied.
  - `writes().moved(fileKey)` - a download
    landed whose bytes have `fileKey` (the first save of a tour without an
    id writes one): the draft follows the key as above, carrying
    everything - nothing is spent - and the old namespace keeps what it
    holds (a download clears nothing). A no-op for the
    key it has.
  - `backsUp()`, `idle()`.
  - `close()` - lets the hold go after the queued writes. An offer still
    undecided stays stored as it is.
  - `letGo()` - after a `close()`: a promise that ends once the browser has
    let the lock go, and never rejects.
  - `forget(fileKey)` - the file was refused as an older format (a bare
    content key, `isTourContentKey`, deletes nothing and reads false: it
    names the recording, which another tour may share): its
    namespace (`editorDraftKey`) is emptied with `clear(META_KEY)` (the
    meta first: a reload midway finds no draft) under the draft's lock,
    released after; a tab holding the lock keeps its draft. True when a
    draft was there (its meta); false for none, a held lock, or no
    persistence; never rejects. The emptied directory itself stays.
    Only a draft PROVED to be an older version's is
    emptied (`isOlderVersionDraft`; a draft of an older format goes at open,
    `discardOlderFormatDraft` in `makeSpace`): a refused older copy and the current
    copy of the same tour share the tour id, so the draft under the key may
    be the current copy's unsaved work. A draft holding a record this
    version reads, or nothing that decides it (no object records, or one
    that does not read), is kept and reads false - it stays until its own
    tour opens; nothing deletes it.
- `restoredLine(count, offer)` - the line said once an offer was restored:
  "N earlier change(s) is/are back - not saved yet.", or, when nothing came
  back, why in the offer's own terms: the notes, this
  tour's "needs no GPS" setting, or both.
- `editorDraftKey(fileKey)` - `editor:<fileKey>`; `NoBackupReason`,
  `EditorDraftDeps`, `EditorDraftOffer`, `EditorTourSettings` (`open`'s result type stays
  module-private). How a settings record is compared, counted, named and
  restored is `../settings-record-offer.ts`, shared with the phone's
  draft (`creator-draft.ts`), so the two pages offer one record by one
  rule.

## Invariants & assumptions

- **A recorded cover is measured against the file**: a
  settings record whose cover names no image of the file it is compared
  with (a deleted photo) has no opinion about the cover - the file's own
  stands (`heldAgainst`) - at the open's offer, and when a build or a
  landed write decides the keep. Before, the record kept the deleted
  photo's cover, so the file written without it never spent the record and
  every later open offered "the tour's details (cover)", whose Restore then
  restored nothing.

- **Scope: since the OPENED FILE, not since the last save**.
  Only an in-place write that landed clears a record (and only one whose
  content it wrote: an edit made while the save ran stays), or a later
  open that finds the content in the file. A download clears nothing:
  "delivered" only means the browser started it.
- **Two base lists**: `seen` (each edit's
  write adds the file's version as it is on disk now - the opened file,
  then each in-place write that landed) and `written` (each build's
  version). A record is offered back only when the file's version is in
  one of them (a record written again after a forget restores both,
  `saveObject`); otherwise it gave way to a newer edit elsewhere and goes,
  said once. A file object put into a station this page created
  ("Move to a new station", where it stands) is offered too, though its
  content matches the file's: to the phone's writer a station the file
  lacks is no move, but the record carries that station whole
  (`createdStations`), and without the offer the reload put the object
  back into the station it had left. **A deletion has no base**: a restored deletion deletes a
  newer edit made elsewhere since (named, not covered).
- **The editor places and copies**: a record of an id
  the file does not carry is offered back as a copy made here (`made`)
  when no file this browser opened showed the id (no `seen` base), or when
  this browser itself wrote the file without it (`WRITTEN_AWAY`), and,
  for a photo, the draft holds its bytes (a copy's picture is in no file
  yet: it is written with the record and offered in `pictures`). When
  the station it names is not in the file or the settings record (a tab
  closed or a settings write refused before the record landed), restore
  seats it by the station rule as the phone does, rather than dropping
  it (`draft-shared-behaviour.test.ts`: "a placement whose object record
  landed before a crash dropped the settings record still comes back",
  "a placement whose settings write was refused and the tab closed at
  once still comes back"). What this gives up: a note made here that
  this browser never saw in an opened file, later deleted elsewhere with
  its station, is now offered back with a new station; an offer the user can decline ("Delete it") is worth more
  than a silent irreversible delete, and the phone already does this. A
  picture record offered so without its bytes (including one whose
  station is unknown) is reported as part of the draft that did not read
  (`unreadDraft`), and goes - unless a file had it once (it has a base): then
  the bytes are in that file, and the record waits for it (`fileless`). The same rule also lets an object an undo re-added after an
  in-place save wrote its delete through, when its record carries no
  `seen` base (pinned in `editor-session.test.ts`).
- **An older file of the tour deletes nothing**: the phone's rule
  (`creator-draft.ts.md`), here in `kept`, `leftOut`, `filesAside` and
  `keptSettings`. An open removes only what the file has or what does not
  read.
  - `filesAside`: the entries of the file list that kept records or the kept
    part of the settings name, and a smaller file made for an asset the opened
    file lacks. They stay in the list with their bytes, are offered only when
    the offer needs them too, and neither "Delete it" nor a landed save spends
    them.
  - A key move does not carry what is kept: it belongs to files that open the
    old namespace, which is then not emptied.
  - `deleteKept(kind)` deletes the kept items of one kind and nothing else;
    `leftOutCounted` (a dependency) hears how many there are of each, for the
    lines on the page (`../kept-changes-view.ts`).
  - A build writes the settings record again when it holds it whole, marked as
    saved (`settings-record-kept.ts`).
- **A photo note's record has no bytes**: they are
  in the file the editor opened, and the rebuild keeps that entry, so the
  draft is read with `readDraft(store, { photoBytesRequired: false })` - the
  phone's rule dropped a moved photo note's record.
- **Its own namespace**: `editor:<fileKey>`, never the phone's
  (`draftKeyForTour` of a link or a bare file key); the two drafts meet
  only through their bases.
- **The key moves only after an in-place write that landed**, to the key of the
  bytes written (`tourFileKeyOfFile`, computed by
  the page before the write) - **or after a download whose bytes have
  another key** (`moved`, Q-I: only the first save of a tour without an
  id, since every later one carries the same id), which carries the same
  way and leaves the old namespace whole. The switch is synchronous: later writes go to
  the new namespace; pending changes and an unanswered (or put-off)
  offer are written there with their bases. The old namespace is emptied
  (behind its own queued writes, its meta last) ONLY once every carried
  record and the new meta landed - a tab closed right
  after "Saved to" finds both, or the old one alone; when anything did not
  land the old one stays. A carried record never claims an id: one "Delete
  it" rejected since the move is skipped.
  A tour built on a walk recording keeps its key through a save; a tour of
  notes alone changes it with every save; a lean download (the walk left
  out) has another key, which a download never follows.
- **One writer**: only the tab holding the draft key's Web Lock
  writes; any other tab writes nothing and says it keeps no backup, and how
  to get one (close the other tab, open the tour again here: the lock is
  asked once, `ifAvailable`, at the open). The hold goes when the tour
  closes, after that tour's queued writes landed -
  the meta writes and "Delete it"'s removals among them, so a close right
  after "Delete it" keeps the hold until the rejection landed. A key move lets
  the old key's hold go once its carried
  records landed, and the next open in this tab waits for that too (the
  close's let-go is chained on it): the pre-save file reopened here never
  finds this tab's own hold and says "another tab".
- **The no-backup line is about the tour open now**: a closed tour's late
  failure does not use it up. **Every meta write of an open is said when
  it does not land**, the first one too: the
  shared reader reads nothing without a meta, so a refused first meta
  leaves the namespace unreadable, and `backsUp()` turns false with the
  line.
- **Writes per (namespace, id)** through one keyed chain, the meta's under
  its own key; a write to an id the meta rejects claims it first (files
  removed, meta rewritten without it), the phone's `creator-draft.ts` rule.
  At each open the meta is rewritten with the read's pruned rejection list,
  so an id whose files are gone is never left rejected (a later edit of it
  would be hidden). Until a meta write lands, the claim is also made
  against the meta ON DISK (`rejectedOnDisk`, every id it rejects, as the
  phone does): a pruning write that did not land - said, like any write
  that did not land - no longer hides the next edit of such an id.
- **A write can wait for a write in another queue** (`after`, given by
  `followDocument` for one step's item and settings). What it waits for is
  given when it is issued, never looked up when it runs, and is always older,
  so no two queues can wait for each other.
- **What a key move lets wait** (`moveTo`): a record or the settings wait for
  the carried files only when they name one that the saved file does not list,
  or a reopen would drop them. The rest is the order of a step, read over the saved file (the last build):
  - the settings wait for the record of an item that stands in a story of that
    file: they take the story's copy away;
  - a deletion waits for the settings: the item may stand in a story there, and
    the deletion alone would take it out of the saved file. One that was
    left out before, because the settings write it needed was refused
    (`saveDeletion`'s `needs`), stays left out.
  - A refused write ends each wait. Everything else lands at once.
  - Known limit: while settings that name such a file wait for its copy, the
    settings of later steps wait behind them, and with them the items these
    steps moved into a story. What a tab closed then leaves is listed in
    `../tour-document-draft.ts.md`.
- **A file that is there and cannot be read leaves the draft alone.** Every
  file an open reads and does not offer is removed, so an unread one must not
  pass for a missing one. `open` reads everything before it writes or
  removes anything (`readSpace`); when a read fails, nothing is offered, the
  creator is told (`unreadDraft`, and `noBackup("storage")`), and this visit
  writes no backup, which would land over what was not read. The next open
  of this file that reads offers the draft whole. The price: while one file
  stays unreadable, that tour has no backup in this browser.
  - Known limit: the draft stays under the key of the file as it was opened.
    A tour without an id has a key made from its bytes, so a save in place
    changes it. The unread draft does not go along (this visit holds nothing
    of it), and the saved file offers nothing. A copy of the file as it was
    before the save still offers it.
- **Known limit: a move that breaks off can offer an older note again.** The
  saved file's namespace may hold its own older version of a carried note. A
  move that stops while it writes that note can leave the older one there with
  nothing that calls it replaced (its base gone, or with the moved versions
  added), so the next open offers it. Restoring it puts the old text over the
  newer one. The phone's move has the same limit.
- **The settings record.** One file,
  `settings`, in the editor's namespace (`SETTINGS_KEY` and its reader
  `parseSettingsRecord` are `tour-document-draft.ts`'s, shared with the
  phone's draft; not a prefix `readDraft` reads), in its own queue. The
  objects' rules, for a boolean: kept while the file on disk differs, or a
  build wrote the other value (a build never put in place); offered by a
  later open whose file does not carry it - read whether or not a meta
  landed, since the namespace names the tour; spent or unreadable, it goes,
  and an unreadable one is told (`unreadDraft`). It is read after the
  files' list, against the opened file and the files the draft holds: a
  new station's story may name a file brought in. A station in it that no
  longer reads (its story names what the file no longer declares) is told
  too, and stays with every later write (`keptSettings`), as a file with that
  asset reads it again; a landed write that carries it clears it; a key move carries it (and an
  unanswered offer's), and the old namespace's goes with it; "Delete it"
  rejects an offered one in the meta's commit point and removes it after:
  a rejected record is never offered again, and a setting
  saved later claims it.
  **The value last set here is kept** (`settingsWanted`), whether or not
  its record is, and the keep is decided again by each build and each
  landed write: turned on, a save started, and
  turned off before the build was known, "off" first equals the opened
  file and its record goes - the build's "on" then brings it back, so the
  file says on, the draft says off, and a closed tab keeps "off" (in place,
  on a key move, and as a download alike).
  **The details (W2)** join the record by the same rules: `details` holds
  the manifest's `title`, `description`, `cover` and `contact` as they
  stand (each present only when set); a record WITHOUT `details` (written
  before they existed, or before any was changed) has no opinion about
  them, so it never offers to change or blank them. "Differs from the
  file" compares the setting and, when the record has details, each of
  them (`differs`); the builds' values are kept whole (`built`). A record
  whose details do not read (a field that is not a string) is unreadable
  and goes, like any.
  **The station poses** join it
  the same way: `stations` holds every station's `{ id, geo }` once a
  station was moved here; a record without them has no opinion about the
  frames; "differs" compares each named station's pose with the file's
  (`changedStations`, ids the file does not carry ignored); a pose that does
  not read (`parseGeoPose`) makes the record unreadable, and it goes.
  **No pose rides along**: no edit is taken while the offer is
  undecided (`draft-edit-gate.ts`), so no record is written over an
  undecided one; Restore and a landed "Delete it" come first, and the
  record written after them is the page's own, whole.
  **No base, and what that costs** (a first version of
  this bullet claimed the other value was always one "this browser saw or
  wrote", which does not hold): a file that differs from the record holds
  the other value, but this browser cannot tell whether it saw it, wrote
  it, or a colleague made it since - a file F' carrying "on" need not be
  this browser's build. The offer therefore NAMES the setting and its
  value, and the creator decides. Named, not covered: Restore of an offered
  setting can undo a colleague's newer change when the creator does not
  notice the named value; an ABA made elsewhere (on, then off again) cannot
  be told apart and is offered. A version base for one boolean was
  declined as heavier than that risk.
- **Never throws to the page**; a write that did not land is `false` and
  the page hears it once (`noBackup`); the leave guard stays on.
- **Not covered, named:** a carried record that did not land leaves the
  old namespace in place - its key is the overwritten file's, so only a
  copy of that file reaches it - and the page says it keeps no backup; an
  empty directory stays behind each moved namespace; a hold whose queued
  write never settles keeps the next open of the same tour in this tab
  waiting; storage in a private
  window may go with the window; a restored delete has no Undo toast of
  its own (the whole restore is one Ctrl+Z step, W2); an object an undo
  re-adds after a save wrote its delete is backed up, but offered after a
  closed tab only when its record carries no `seen` base (above).

## The files

- **A file listed while the offer stands, whose item Restore drops**: the
  listing (`assetsAdded`) passes the draft question and its bytes are
  saved at once, so the file stays listed and on the shelf as an unused
  file; the dropped item is made again or the file deleted from the shelf
  by hand. It offers nothing at the next open of its own
  (`draft-shared-behaviour.test.ts`, "a photo dropped by Restore ...").
  Kept rather than removed: removing it would need a second path back
  through the shelf, the draft and the document for a file the creator
  just brought in and may still want.

- A file brought in is kept as `asset:<id>` (its bytes) beside `assets` (the list of their `TourAsset`s), in that order, before the record naming it (`saveAsset(asset, blob)`, whether both landed; a write that did not land is said as any other: `noBackup("storage")`).
- `open` reads the list and the bytes, skipping a file the opened manifest lists (its own now). A list that does not read, or a file it names that is missing, is told (`unreadDraft`, once), and an offered record naming a file held nowhere is left out (`objectAssetsHeld`), except a long text whose voice is gone: it is offered with the opened file's narration (`withFiledNarration`), its words kept. `holdsFile(id)` is false for a file whose last write did not land in this open: a key move that carries the file counts as its write, and a close forgets it (the same bytes kept by another tour's draft are held there). The offer carries `files`; with nothing offered they go, and every `asset:` entry the list does not name is removed.
- `open` copies each file's bytes into memory. The store hands out a snapshot of the entry (`handle.getFile()`), whose reads fail once the entry is removed; a landed save or a key move removes it while the session may still need the bytes (a preview, a save after an undo brings the file back). An entry that is there and does not read ends the draft for this visit (see the invariant on files that cannot be read). The restored photos' pictures are copied the same way (`readDraft`, `draft-persistence.ts`): a restore writes a copied photo's record and picture into the very entry its snapshot read from.
- A landed save drops the files its manifest lists; a discard drops the offered files this visit did not bring in again; a key move carries them, and its carried records and settings (a station's story may name a file) that name one the saved file does not list wait for the carried files (each still queued at the move, in its own chain): a tab closed mid-move never leaves the new key a record naming a file that both it and the saved file lack. The other records are written at once, so a tab closed while a large file is still being written does not keep them only in the old key.
- Tests: `editor-draft.test.ts` ("the files a draft keeps").

## Examples

```ts
const draft = createEditorDraft({
  // Without the browser's `persist`: the page asks at its own moments.
  openStore: (key) =>
    openDraftStore(
      { storage: { getDirectory: () => navigator.storage.getDirectory() } },
      key,
    ),
  holdLock: (key) => holdEditorDraftLock(navigator.locks, key),
  noBackup: (reason) => say(NO_BACKUP[reason]),
});
const { offer, leftOut } = await draft.open(session.archive.url, manifest);
const editor = createEditorSession({ session, manifest, levels, draft });
```

## Tests

`editor-draft.test.ts` (in-memory stores, one per namespace, and a lock
stand-in): the editor's own namespace and the `seen` base; the offer's
changes and deletions; a deletion without a base; a download clearing
nothing (the original offers, the copy put in place does not); an in-place
save then an edit; a build never put in place; a record given way to an
edit elsewhere; a landed write clearing what it wrote and keeping an edit
made meanwhile; the key move (the later edit under the new key, the old
namespace emptied); a key move carrying a during-save edit and an
unanswered offer; "Delete it" sparing a live edit and a later edit of a
rejected id; the pruned rejection list; the undo of a delete of an edited
note; a note edited over an offered deletion offered as the edit, and one
carried by a key move onto an old deletion of it; a second tab; no storage and a failed write said once; the settings
record (offered as a change, counted with the notes', spent when put back
or when the file carries it, a build never put in place, a landed write
clearing it and one made during it kept, key moves, "Delete it", a closed
tour's write dropped, an unreadable record, a failed write said); the
settings record's edge walks (a setting turned back
while a save builds, in place, on a key move and as a download; the offer
naming the setting and its value, alone and beside notes; the details
(W2: offered and named by field, put back to the file's leaving nothing,
spent by a file that carries them, an old record offering only its
setting, both named together, an unreadable details part, a cover naming
a photo the file lacks spent and never offered); "Delete it"
done only once the record went, failing when its removal does not land,
and leaving the offer standing so a key move still carries it); `restoredLine`'s
words for notes, the setting, and both; the same tour
reopened in the same tab; a moved photo note and the undo of a delete of
one (no bytes); the old namespace kept until the carried records landed,
and kept when they did not; "Delete it" right after a key move; a save that lands while "Delete it"
waits for its meta write, in place and into another file, when the write
then fails (the draft is offered whole at the next open) and when it lands
(nothing is offered, in the old file or the new one); a closed
tour's late write dropped; the hold kept until the queued writes landed; `letGo()` ending only once they
landed and the lock was let go, after a key move those of both files, and also for a draft that could not be read; a file of the tour opened before never offered with the next one's draft; a close leaving an undecided offer whole;
the stations through the real draft (`editor-session-stations.test.ts`:
renamed, added, copied, deleted and reordered stations, and a copied
photo's picture, back after a reload as the save had them; an added
station and a photo card saved in place, then nothing offered after a
reload - seen red, the record outlived the save; a record restored over
a file moved and renamed elsewhere bringing back only the station edited
here, at the file's pose - seen red, "the details of 2 stations"; a copy
made here, saved in place, deleted, saved in place and undone, offered
after a reload; a copied photo whose picture does not read told as
unread, not as an item the file lacks - seen red);
a draft with one unreadable file (settings, file list, a file brought in,
meta, a note, a picture) left as it is and offered by the next open that reads;
an edit claimed against the meta on disk when the pruning write was refused;
a close right after "Delete it" holding until its meta write
landed; a chain of steps into and out of a story with an undo, a key move, a
refused write and "Delete it" that ends and lets the lock go; an edit that
lands while a key move still copies a large file; an item moved into or out of
a story around a key move, with a crash (seen red: the item gone, or its old
text back); an item deleted or moved into a story, downloaded and brought back
(seen red: gone without any crash); in `../draft-shared-behaviour.test.ts`
every kind of story step around a key move (seen red: an item taken out of a
story while the save built gone, and texts missing until the large file was
copied); an edit of the deleted id
before "Delete it" is done; a refused first meta write said, and the backup no
longer claimed; the pre-save file reopened in this tab right
after a key move, not "another tab". A
scoped mutation pass (12 mutants of the rules above) killed all 12. The page's walks are in
`playwright-tests/editor.spec.js` (the draft's block).

## Smaller files (`swapAsset`, `holdsOriginal`)

A smaller file replaces an asset's bytes under the same id. The key lifecycle:

- `asset:<id>` holds a plain file's bytes (a file brought in).
- A swapped entry keeps its own bytes under `asset:<id>.<ext>` (the new path's extension). The `assets` list names it as `{ ...asset, original, originalKept }`.
  - For a file brought in, the original's bytes stay under `asset:<id>` (`originalKept: true`), and "use the original" is offered (`holdsOriginal`).
  - For an asset of the file on disk, the original is in that file; nothing is kept (`originalKept: false`).
- Write order of a swap: the new bytes, then the list (taken when the write is queued, never when it runs), then the keys only the previous entry used. A crash between any two writes leaves every listed record with the bytes of its own path (`editor-draft-swap.test.ts`).
- `swapAsset(asset, blob)`: `blob` undefined goes back to the plain entry, or, with no bytes kept, the entry goes. The very Blob the entry holds as its original at the same path brings the plain entry back (no put). Any other bytes - also the original of an asset of the file on disk, read back from that file - are kept as the entry's own, because a save still running may write the smaller file over the file on disk.
- `landed(written, fileKey, wrote?)` spends an entry only when the written tour lists the id AT the entry's path AND the write carried the entry's own bytes: `wrote` (the save's `wrote`, id to the Blob it wrote) holds that very Blob, or, without an entry in `wrote`, the entry has no original (the file on disk already held it). Listed at the other path, or written with other bytes (a save already running when the swap or "use the original" came), everything is kept. A file of a draft that still waits for its answer is never spent: the write knew nothing of it (the desktop writes in place then too, when the recording is moved out), and the draft may hold its only copy.
- `open` skips a listed entry only when the opened file lists the same id and path AND, given `entryInFile` (path to the size and CRC-32 of the opened file's entry there; the page passes the archive's entries), that entry holds the draft's bytes at that path - the same size and the same CRC-32 - the smaller file's for a smaller entry, the file's own for a plain one. A save that ran while the creator swapped or chose the original can land other bytes at the same path, and the path alone would drop the draft's file, or offer a smaller file the downloaded file already holds on every reload. The size alone is no proof either: two smaller files of one original (one saved, then "use the original" and the file made smaller again) or two WAVs of one length share a size, and a size match dropped the newer file for the older bytes on disk. An entry without a CRC-32 keeps the draft's file. Without `entryInFile` only a plain entry without an original is skipped by its path. A plain entry for which the creator chose "use the original" carries `originalChosen` (`swapAsset(asset, blob, true)`), offered back with the file so the shelf does not queue it again; a smaller entry carries a made model's `detail` (`swapAsset(asset, blob, originalChosen, detail)`), written into the list and read back through `shelfDetailOf` (a detail that does not check is dropped, the file kept); an entry whose smaller bytes are gone falls back to its kept original (told: `unreadDraft`). A plain entry whose bytes are gone while the opened file holds an entry at its path (an open's `tidyFiles` removes the bytes before it rewrites the list, and a reload came between) is not told: the file on disk carries it. A swap of an asset the opened file carries makes the offer non-null and counts as a change in its words. `tidyFiles` and `dropFiles` use every key of each entry; a key move carries the original's bytes too.
- Tests: `editor-draft-swap.test.ts`.

## Characters

`EditorTourSettings.characters` is part of the settings a draft records
and restores; `settingsOf(manifest)` reads them, `settingsChanges` counts
them (`characters`), the restore offer names "the tour's characters,
replacing the current ones" (Restore puts the recorded list in place of
the document's) and the restored line "the characters". Compared per declaration
(`changedCharacters`), so an unchanged list writes nothing.
