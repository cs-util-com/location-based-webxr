# creator-draft.ts

## Purpose

The creator's on-device draft (second testing session, F13): the crash-safe
copy of a tour's authoring work and its offer when the tour is opened
again. (Until code book plan M6 it also kept the move prompt's answers; a
meta that still carries them restores, the answers unread.)
Split out of `creator-setup.ts` unchanged.

## Public API

- `wireCreatorDraft({ ctx, dom, openDraftStore, visitLog, codes, wizard, sessionLive, syncPreviews, render }): CreatorDraft`
  - `dom` (`CreatorDraftDom`): `sizeInput` (written to the meta, restored
    from it; its `input` event says that a size was typed), `draftOffer`, `draftOfferText` and the three answers
    `draftRestore` / `draftDismiss` / `draftDiscard`, whose clicks this
    module handles.
  - `visitLog` is `creator-setup.ts`'s page-side log: a restore fills it, a
    visit is recorded into it, and `notLive` keeps this page's visits out
    of any sweep.
- `CreatorDraft`:
  - The base (M6 E2p, its review and re-review): `present` compares with
    the tour AS OPENED, which the document keeps (`opened()`; a Finish
    later advances the document's written tour to what this page wrote,
    which is not hosted until the creator uploads it) - no copy of its own
    (the r880 milestone review LOW-5). Every
    draft write of an object adds the opened tour's version of it as seen,
    taken when the write is queued (a queued write can run after another
    open, whose tour is not the one edited); `finished(ids, written)` adds a
    Finish's versions as written, keyed as a reader of the written file (`manifestAsRead`, `authoring-draft.ts`)
    parses them; records the hosted zip carries unchanged
    are added as seen on open (`draftObjectsPublished`). An item that a file of
    this phone lacked once counts as deleted elsewhere again as soon as a newer
    file with it was opened (`withoutOlderAway`). Superseded
    records are not offered, one line says so (combined with the AR note
    when in AR, never overwritten by it), and their files are removed:
    the edits made meanwhile waited (`draft-edit-gate.ts`), so none of
    them is this page's.
  - `writeObject(object, blob?)` - the awaited record write, with its
    seen version: the tour document's listener writes every change through
    it (`creator-setup.ts` hands `draftObjectWrites(draft)` to
    `ctx.tourDocument.follow`).
  - `saveFiles(files)` - files brought into the tour, kept before an item
    names them, as one task of the folder.
    - One that found no room is said (false). It is written again before the
      next record that names it, in that record's task; while it finds none and
      the last written file lacks it too, the record is not written, and that
      write reads as not landed.
    - A tour that closes meanwhile: null, and what was written is removed in
      the same task, so not even the same tour opened again reads it. A file
      the draft held before stays, and so does each one when the folder
      cannot be listed.
    - At the next open the files the tour's zip lacks are part of the
      offer: those an offered item uses go with it, a poster goes with its
      video or with an item that shows it, and any other counts as "a file you
      chose". A draft holding one is not spent, a Finish that left it out
      included.
    - An item made of a file that neither the opened tour nor the draft holds
      is not offered (`offerableObject`): the opened file is an older one, and
      a newer one brings the item back. Its record stays, through a "Delete it"
      too, as one that did not read does, and the page says that a part was
      left out.
  - `saveSettings(record)` - writes the document's settings record (the
    tour's setting, details and moved stations; `SETTINGS_KEY`, the
    desktop's file name and shape, `tour-document-draft.ts`) whole; true
    before the namespace opens (nothing to write: no edit lands before the
    draft is read, `draft-edit-gate.ts`), false where the tour has no
    store.
  - `settingsUnsaved()` - true while the last `saveSettings` write of
    this open did not land, or when `follow` failed to bring the draft
    along within the same open (reset when the tour closes; a write or move
    of an earlier open sets nothing). A folder's writes settle in the order
    issued and a move holds the later ones, so the last to settle decides.
    `creator-setup.ts` hands it to `ctx.tourDocument.follow`, so
    `followDocument` writes the record again at the next edit. Kept in the
    draft, not the store: it says whether an imperative storage write
    landed, which no view shows and no action changes. Tests in
    `creator-draft-follow.test.ts`, "the phone draft's flag for a settings
    write that did not land".
  - `finished(ids, written)` - `creator-finish.ts` after a Finish wrote
    `written`, with the ids of every entry and deletion the page had as it
    landed: what the file has of them, of every object this open wrote a record
    of (a moved station carries one without an entry), and of the objects of this
    load's earlier Finishes, is this device's own work, an entry edited while the file was
    built among them. One the file lacks although a file had it was deleted or
    moved into a story here (`WRITTEN_AWAY`), so an undo that brings it back is
    offered. One that no file had yet (placed while this one was built) gets no
    such note: it did not leave the file, and the note would hide a deletion
    elsewhere later on.
    The ids (all of this load's Finishes) are kept for `uploaded`. When
    neither the version nor the removal of an older base lands
    (`noteDraftBuilt`), the "not saving a backup copy" note is given: the
    finished file would call an edit made during the Finish replaced.
  - `forgetRefused(tourUrl)` - `tourUrl` was refused as an older format
    (a bare content key, `isTourContentKey`, deletes nothing and reads
    false: it names the recording, which another tour may share; B2a
    review 4)
    (`archive-open.ts`): its namespace (`draftKeyForTour`) is emptied
    with `clear(META_KEY)`, the meta first so a reload midway finds no
    draft, in the folder's queue (after any write issued for it). True when
    a draft was there (its meta); false for none or no persistence; never
    rejects. The refused tour never presented its draft, so no open
    tour's state is touched. The emptied directory itself stays (the store
    empties in place). Only a draft PROVED to be an older version's is
    emptied (`isOlderVersionDraft`; a draft of an older format goes at open,
    `discardOlderFormatDraft` in `present`): a refused older copy and the current
    copy of the same tour share the tour id, so the draft under the key may
    be the current copy's unsaved work. A draft holding a record this
    version reads, or nothing that decides it (no object records, or one
    that does not read), is kept and reads false - it stays until its own
    tour opens; nothing deletes it. A draft this version opened is never
    such a draft (`present` stamps its meta). Tests:
    `creator-setup.test.ts` ("a refused older tour's draft", among them
    one this version opened that holds older records and a deletion).
  - `follow(tourUrl)` - the file a Finish delivered of a tour opened from
    a file opens under another key once its save wrote the tour's own id:
    the draft moves to that namespace.
    - It first waits for the open's own work (`present`), whose read and
      spent commit name the old folder. Then it switches synchronously:
      every write from then on goes to the new folder.
    - The copy runs in the queue's `exclusive` task: after every write
      already issued, before every one issued since, so the old copy of a
      file never lands over a newer write. A photo's bytes go as a blob.
      The meta is written last, with the new url and the printed size as
      the field held it at the switch, or the draft's own (`saveMeta`).
    - What the old meta rejects is not copied. While that meta cannot be
      read nothing moves, and it says false.
    - The new folder may hold a draft of its own (the saved file was opened
      before). An entry both have becomes the moved one once the moved one is
      there (`copyDraftEntry`), whatever the new folder's meta said about it.
      An entry is what a record names (`draftRecordOf`): a photo's bytes that
      a failed write left alone replace nothing.
      The codes are the exception, being one record for all of them: the new
      folder's own stay beside the moved ones (`moveCodes`), since nobody was
      offered them in this visit. Of a code both have, the moved version
      counts. The new folder's join `DraftOpen.codes`, so later writes keep
      them and a Restore does not take them for its own. When they cannot be
      read, the record stays as it is and the move says false.
      What stays in the new folder is the rest of that draft, its rejections,
      and every entry whose moved version could not be read or written. The
      whole records there (settings, codes) were never read by this open, so
      later writes treat them as unread (below) from the switch on, until the
      moved ones land over them - for good where the old folder has none or
      the copy breaks off, even before its first file.
      - "The moved version counts" assumes that it is the newer one. Nothing
        compares times. A code does carry one: `qr.mintQuality.mintedAtIso`
        in its stored level, the phone's clock when the code was measured or
        settled. The field is optional, the clock can be wrong or set back,
        and neither the draft nor `moveCodes` reads it.
      - So when the new folder's version was measured LATER, it is replaced
        by the older one and is lost: it is not offered, not re-stated, and
        the old folder never had it. The creator is not told. It takes a
        saved file that was opened and measured in, and then the first file
        opened again and finished into the same saved file. The objects and
        the settings of such a move have the same rule, and most of them
        carry no time to compare.
    - True once the draft is under `tourUrl` (or none is open), also when
      another move took it there while this one waited, and also when the
      tour closed after the switch: the copy is in the saved tour's folder.
      False when a listed file could not be read, a write did not land, or
      another tour opened or the draft went elsewhere before the switch.
    - The old namespace keeps what it holds: the file is not known to be put
      anywhere, so the opened file opened again offers what it did. Cost: a
      moved draft's files, a photo's bytes among them, are stored twice on
      the phone, each copy until it is cleared where its own file is opened
      ("Delete it", or the spent-draft sweep); the browser's storage quota
      bounds it.
    - `creator-setup.ts` calls it from the hand-off's `onDelivered` with
      `tourFileKeyOfFile` of the delivered file, for a file-opened tour
      only, and on a false or failed move (still the same tour) says no
      backup is kept (`warnNoBackup`): the saved file then opens under a key
      that does not hold all of the draft.
  - `uploaded(written)` (follow-up F19, owner decision 2026-10-14) - the
    creator answered yes to "did you upload it?" (`creator-handoff.ts`),
    and `written` is the tour.json of the file the question was asked
    about, never a later Finish's (F19 review #2): every object a Finish of
    this load wrote gets its version in `written` added as SEEN (`noteDraftHosted`), so a delete
    made elsewhere afterwards is honoured instead of offered back, also of an
    item that an older Finish of this phone left out. Which of the two files
    is newer is told by the number of the Finish that wrote it, so this holds
    also for an item brought back with its first text, which reads the same in
    both. Resolves
    whether every note landed (true with nothing to note - and true on a
    phone without a draft store or before the tour's namespace exists,
    where no later open could offer anything back, so a yes never says
    "could not note it" there, PR #626 bot finding 3); a note that did
    not land leaves no base, which is never superseded (the safe side).
  - **Not covered: an item this phone left out of a file and brought back**,
    until a newer file with it was opened here or its upload confirmed: a
    deletion elsewhere cannot be told from this phone's own older file, so the
    item is offered back.
  - **Not covered (E2p review #3, #7).** A desktop delete is honoured only
    once a version of the record was SEEN hosted. Nothing tells the phone an
    upload happened (a delivered save, `saves.newest().delivered`, is not proof of one), so since
    F19 the phone asks once after a delivered Finish; without a yes the usual
    walk (place, upload, delete on the desktop, with no phone open in
    between) still offers the pin back, as before - the offer is a question
    the creator can decline. A yes given for a file that was NOT uploaded
    makes the phone's own new objects read as "deleted elsewhere" at the
    next open of the old file, and they are not offered there: the question's
    words say to answer yes only once the file is replaced. And a
    Finish that completes before the draft namespace opens records no
    written versions, and its objects are not in the live set that guards
    the open's removals: the window is the OPFS open right after the
    manifest settles, which a Finish (an AR visit, a rebuild) cannot fit
    in.
  - `present(tourUrl)` - a tour opened and its manifest settled: open the
    namespace, then sweep a spent draft, offer what is not hosted yet, or
    start one. Every continuation re-checks `ctx.openGeneration`. Right
    after the read it writes the meta once (`recordMeta`, stamped with
    this version's format by `writeDraftMeta`), whether or not a draft was
    there: a deletion writes only its tombstone, and a restore or a code
    no meta, so without the stamp a draft of an older version's records
    plus such work read as older (`isOlderVersionDraft`) and refusing an
    older copy of the same tour cleared it, the deletion with it. That
    write drops the rejected ids the read saw no file of, which keeps the
    list from growing, and rejects nothing new; then the files of what is
    still rejected are swept. The whole draft is read in one task of the
    folder's queue, so every write issued before it has landed. A file the
    store fails to read costs itself, the creator is told
    (`DRAFT_PART_UNREAD`), and the draft never counts as spent: it stays for
    an open that reads it.
  - `reset()` - a tour closed: the offer and the namespace go. Writes
    already issued still run, into their own folder.
  - `saveMeta()` - rewrite the open tour's meta (tour, printed size from
    the FIELD, the stored rejections). The stored size stays while the draft
    holds work nobody decided on (offered, put off, or not read) and nobody
    stated a size since the open: the field then shows the page's default or
    another tour's size, and a Restore scales every pose by the draft's. The
    meta an open and a move write follow the same rule. A size typed since
    counts (`DraftOpen.sizeStated`), also the first one typed again, and so
    does a measured one the page set, seen as another than the first at a meta
    write. A field that holds no size (emptied, half typed) states none, so
    the stored size stays, whether or not the draft is decided: the restored
    one, or the last one recorded. Only where none is stored does the page's
    default (`AUTHOR_DEFAULT_SIZE_M`) stand in. A size typed and taken out
    again before any meta write is not remembered. Once the draft is deleted
    the field counts, and with no size in it the default. Resolves true with
    no tour open (nothing to write, nothing failed), false where the tour has
    no store or the write did not land; never rejects.
  - `saveCodes(codes)` (plan M3b) - write the codes record
    (`draft-persistence.ts`'s `CODES_KEY`: the code in hand and every
    code the hosted zip does not hold yet), the waiting draft's codes
    re-stated after the page's. The document's listener
    calls it (`creator-setup.ts` wires it into `follow`). True with no
    tour's draft open yet (`present` writes this page's codes then).
  - `recordVisit(entry)` - fire-and-forget; a visit
    made before the namespace opens is written when it does (`present`).
  - `write(id, write)` - one AWAITED write for the object list's actions.
  - `forgetObject(id)` - remove an id's files after any write issued
    before it.
    Its base goes with them, so the versions the opened draft had noted, this
    load's Finishes wrote and its uploads noted are kept in memory per id,
    and every record (`writeObject`) is written with them: without them a
    reopen would not offer this device's own saved work.
    The same holds after a note of a version that did not land, which takes
    the base away. Cleared by `reset`.
  - `warnNoBackup()` / `persists()` - the once-only "not saving a backup
    copy" note. It is added after the note already standing, never in
    its place (only the "being read" status gives way): a refused write
    often surfaces after the tap that caused it said its outcome, and a
    Restore's "make it again" for an edit it dropped must stay readable
    (`draft-shared-behaviour.test.ts` "a placement dropped by Restore
    whose settings write is refused: the drop is still said"). For an item
    made of a file it is said each time (`warnNoBackup(true)`): the first
    warning came with the file, maybe long before.
    `persists()` is true only once the open tour's draft took
    the page's earlier work (`present` queued it into that open's store,
    or ran to its end), no such note was said and no write or move is on
    its way, so it is false while unstored work waits in memory - no tour
    open, its manifest not settled, its draft still opening, a photo still
    being written or a write that never ends with everything queued behind
    it. The queue of every folder counts, a closed tour's too: closing the
    tab loses that write as well. A read that fails before the
    earlier work is queued leaves it false: that work is not stored. A
    slow hosted comparison after it does not hold it back. The leave
    guard reads it, with "a tour is open", as its one fact
    (`creator-setup.test.ts` "keeps asking before leaving while the
    settled tour's draft is still opening", "reports the draft as backing
    up once the earlier work is queued, before a slow hosted read ends").
  - Every `present` continuation is stale once the open generation moves
    OR `reset` ran: a late integrity failure tears the tour down inside
    the same open, so the generation alone would let the continuation
    attach the closed tour's store and report it as backing up
    (`creator-setup.test.ts` "keeps asking when the tour is torn down
    while its draft is still opening").
- `hostedLevelJson(session, levelId)` - what the HOSTED zip stores for a
  level (the content, not the id's presence), or null when unreadable.
  Exported because the measuring path asks it too.

## Invariants & assumptions

Everything measured and placed lives in page memory until Finish, and an AR
session on a phone can be killed by the OS at any moment. So each mint and
each placement is also written to an OPFS draft, keyed by the tour's url
after trimming (`draftKeyForTour`), which is the namespace name
(`authoring-draft.ts` holds the rules, `draft-persistence.ts` the on-disk
shape, and the framework's `opfs-draft-store.ts` the mechanics).

- **NOT the File System Access API.** F13 asked for write access to the
  hosted zip; the pickers do not exist on Chrome for Android, which is the
  only device the creator's AR session runs on. See the plan's §10.1.
- **The write is fire-and-forget.** The placement already happened in
  memory; a storage problem must never fail the tap that made it. A failed
  write says so ONCE, in the panel - a creator mid-walk cannot act on it
  more often than that.
- **Nothing but visits and codes is made before the draft opens**:
  placing waits for the tour's settle, which presents its draft in the
  same step (`archive-open.ts`), and an edit made while the draft is read
  waits for it (`draft-edit-gate.ts`; the placement note says
  `DRAFT_BEING_READ` meanwhile). With no tour open there is no
  namespace - that is not a storage failure and does not spend the one
  warning. When the store is assigned, the visits made meanwhile are
  written (after the read, so no branch deletes them), and a level
  measured before the open is recorded in the codes record (`writeCodes`,
  the offered draft's codes re-stated after it) even when an older draft
  is being offered.
- **A draft is OFFERED, never applied.** It can be days old and can be one
  the creator believes they discarded; restoring it silently would append
  content they did not ask for into a zip they are about to publish. Three
  answers: add it back, not now (kept), delete it (gone). "Not now" keeps
  it because a mis-tap must not become the loss this exists to prevent;
  "delete it" exists because a draft with no way out is offered forever.
- **"Not now" is for looking only; the first edit asks again.** From
  `present` on, every edit of the tour document waits in the store's
  draft gate (`draft-edit-gate.ts`, `ctx.store.draftGate`) until the
  draft is decided. The first edit that waits shows the offer again, its
  words saying so (`DRAFT_EDIT_WAITS`; in AR the placement note says
  `DRAFT_EDIT_WAITS_IN_AR`). Restore drops the edits that waited (each
  was built from the document before the draft came back, so replayed
  after it it would write its old values over the draft's), applies the
  draft and appends `DRAFT_EDIT_MAKE_AGAIN` to its note; a landed "Delete
  it" deletes the draft, then applies them in their order; "Not now"
  cancels them (nothing applied, the note says `DRAFT_EDIT_NOT_APPLIED`),
  and the next edit asks again. A draft with nothing to offer, or a read that
  failed, lets them through at once. A close or another open ends the
  question: what waited is dropped with the tour (`reset`, and the gate
  itself on the document's `opened` / `closed`). So no edit ever lands
  on an undecided draft, which is what keeps every write below free of
  "live work" rules. The offer's status lives here, not in the store: a
  deviation named in `draft-edit-gate.ts.md`, with a draft status slice
  as its follow-up. The codes are not gated (their record re-states the
  waiting draft's, below).
- **AR starts only once the draft is decided** (`readyForAr`, through the
  session's `creatorDraftDecided` hook, asked by `ar-entry.ts` before the
  author pipeline starts). In AR the offer is out of sight, and an edit
  there would wait for a question nobody sees. `readyForAr` answers at
  once and never waits (WebXR starts only inside the tap's own user
  activation): while the read runs (the store's `tourDraft` is
  `reading`) it says
  `DRAFT_BEING_READ`, while "Delete it" runs `DRAFT_DELETE_RUNS`, with an
  offer open it shows it again with `DRAFT_DECIDE_BEFORE_AR`; each keeps
  AR unstarted, and the next tap asks again. The read's end, a throw and
  a teardown each clear `DRAFT_BEING_READ`; a stale read's end clears it
  only when no newer read runs. A tour a scan opens in the middle of an
  AR session can still meet an undecided draft there, which is what
  `DRAFT_EDIT_WAITS_IN_AR` is for: it says that Restore drops what was
  made in AR. Restore's note uses `draftEditsMakeAgain(dropped)`.
- **"Delete it" shows its progress** (`async-ui-feedback`): the three
  answers are disabled and its label reads `DRAFT_DELETING` from the tap
  until the commit says how it went; a
  commit that did not land re-enables them, says so (its own note) and
  keeps the question, the waiting edits still waiting.
- **Restoring brings the LEVEL and the SIZE back too**, not just the
  objects. The level is what makes Finish reachable without walking to the
  poster again; the size is rewritten from the framework default on every
  load, so without it a re-entry would solve against that default for a
  poster printed at another size. A live measurement wins over a drafted one - it is newer.
- **One queue per draft folder** (`folders`, `inFolder`, a
  `gps-plus-slam-app-framework/utils/keyed-chain`). Every read, write,
  claim, rejection and sweep of a folder is one task there, keyed by
  `draftKeyForTour` (two urls that differ only in surrounding blanks share
  a directory and so a queue).
  - Each task sees the disk as the tasks issued before it left it, and none
    runs between another's steps. A placement's write and a quick delete of
    it land in the order they were made; a reopen reads what the closed page
    still had to write.
  - **What a folder rejects is read from its meta in the task that needs it
    and never kept in memory.** A copy in memory could be older than the
    disk, or belong to another folder after a move or a reopen, and so
    reject or free an id wrongly.
  - Every meta write reads the stored meta, changes it and writes it within
    its task (`recordMeta`, `claim`). A meta that cannot be read is left
    alone, and the write reads as not landed.
  - A task never waits for one issued after it, so the queue cannot lock
    itself. A move is the one task that waits for every folder
    (`exclusive`).
  - Costs, accepted: a stalled write holds back the later writes of its own
    folder and the read of that tour opened again (the edits made meanwhile
    wait at the gate); a stalled write of any folder holds a move, and a
    waiting move the later writes; photos of one tour are written one after
    another; each write reads the small meta once more.
  - Not covered: two tabs with the same tour OPEN. Each reads the disk
    before it writes, so an older memory never undoes the other tab's work,
    but one tab's write can still land between the other's read and write.
- **"Delete it" is committed by ONE meta write** (`rejectDraft`). It adds
  the ids the read saw on disk to the meta's rejections; only then are their
  files removed, unawaited. A tab closed before they went leaves them inert,
  because the next read refuses every rejected id, and the next open sweeps
  them (`draft-shared-behaviour.test.ts`, "discard: a tab closed right
  after the rejection landed ..."). A reload before it lands sees the draft
  as it was.
  - A commit that does not land changes nothing, on disk or in memory, so
    there is nothing to take back. The creator is told in its OWN words and
    every time: a discard that silently did not happen is met again at the
    next open with no explanation. Deliberately not the shared "not saving a
    backup copy" note, which is said once per wiring and says nothing about
    the draft just tapped.
  - What is made after the tap lands after the commit and claims what it
    needs, so the sweep leaves it alone.
  - It takes only what was offered. An object, a visit or a whole record
    (settings, codes) that did not read was only said to be unreadable, and
    after a move the whole records can hold the work of the draft that the
    saved file's folder had already. So an entry in `DraftOpen.unread` is not
    named, and codes that the offer did not name stay. Both are asked for when the commit runs:
    a move tapped before it is through by then.
  - After a move that did not bring the codes, the folder's own version of a
    deleted code stays too: only the offered version leaves
    `DraftOpen.carried`. A version the page measured again went along with the
    move and still outranks the folder's.
  - The stored poster size stays with what stays, unless somebody stated
    another one since the open: the next open offers that work with the size
    of the meta. A code's level can hold its own size
    (`qr.physicalSizeM`, always written by a measurement); objects and
    settings have only the meta's.
  - Cost: where such codes stay, the record is rewritten after the commit and
    not rejected in it, so a tab closed in between offers the deleted codes
    once more. After a move that broke off, settings or codes of that folder
    stay even if they are the ones that were deleted (an earlier move brought
    them): nobody can tell without reading them.
- **A change to an id the meta rejects CLAIMS the id first** (`writeEntry`,
  `claim`). The meta's rejected list outranks an object's files, so an edit
  of a thing a spent draft or "Delete it" had rejected would be hidden by the
  next read and swept by the next open. In one task, each step awaited:
  remove the rejected files, rewrite the meta without the id, write the
  change. A crash between two steps leaves the rejection or nothing for the
  id, never the rejected version.
  - A record file's entry (`SETTINGS_REJECTED`, `CODES_REJECTED`) is claimed
    the same way.
  - The meta is read again after the files went, and the sweep asks it again
    before each removal: another tab may have rejected or claimed something
    meanwhile.
  - The rewrite keeps the stored url and size. A folder without a meta is no
    draft, so the first write makes the missing one, with the size the field
    held when the write was ISSUED: it can run after the tour closed, when
    the field is another tour's.
  - A meta that cannot be read or written still lets the change be written,
    since it is newer than anything on disk, and the write reads as not
    saved.
- **What this open did not read is not written over**
  (`DraftOpen.unread`): its read failed, or a move switched to a folder
  that may hold a whole record and brought none of this open's over it.
  Codes are read and merged at the first write; while they cannot be read,
  nothing is written. After a move that did not bring the codes along, the
  folder's own version of a code the draft had when it moved is the older one
  and is not re-stated, as in a move that landed (`DraftOpen.carried`). Any
  other version found there was never offered, so it is re-stated and is
  offered again once the page no longer keeps that code. A settings record
  holds the whole of the settings and cannot be merged, so it stays, the
  write reads as not saved, and the older record is offered at the next open.
  - An object follows the settings' rule. The page shows the file's version
    of it, so an edit, a deletion or an undo of that one says nothing about
    the older change that did not read: it stays, and the write reads as not
    saved. When the draft's meta or its list did not read, nobody can say
    which objects it holds, so every object with a file this open did not
    write counts (`DraftOpen.written`).
  - An object whose files are gone, by another tab or a rejection, is
    written again. The base notes of a Finish and an upload are no change of
    the record and are always taken.
  - "Delete it" leaves the marks and what they name: a later edit of such an
    object and a later settings write still read as not saved, a later write
    of the codes reads them first, and the next open that reads the entry
    offers it.
  - Known limit: the mark is about this open's own draft. After a move that
    broke off, the saved file's folder can still hold its own version of an
    object that the offer named. "Delete it" names the object by its id, so
    that version, which nobody was offered, is deleted with it. After a move
    that landed it is gone already: the moved version took its place.
  - Known limit: a move that breaks off can offer an older note again.
    Stopped while it writes a note, it can leave the saved file's folder its
    older version of that note without the base it was made from, and the next
    open offers that one. Restoring it puts the old text over the newer one.
  - Known limit: while an unread entry survives, a visit's new work is stored
    under the print size the draft already had, unless the creator types one.
- **An older file of the tour deletes nothing** (`DraftOpen.kept`). Every file
  saved of a tour opens the same draft, and an older one lacks items, stations
  and files that came later. So an entry goes only with the creator's answer
  about it, or once a file shows it that this phone saved or saw last.
  - Kept, and told in one line for each kind (`leftOutLine`): changed items the
    file lacks, has in another version, or lacks the file of. Kept without a
    word: what `draftLeftOut` calls `quiet`. With each goes every file of the
    draft that it names, and a video's poster. A file that only kept entries
    name is not offered as one the creator chose.
  - Of the settings record the parts that `settings-record-kept.ts` names
    (`DraftOpen.keptSettings`): every settings write of this open carries them
    on.
  - "Delete it" and the sweep of a spent draft leave them. The settings record
    is then not rejected but written again with the kept parts alone, behind
    the commit: a tab closed in between offers its deleted part once more.
  - An item kept because the file has another version of it is given up once
    the creator changes the same item here: the draft holds one change for each
    item, and this is the later one. The page says so beforehand.
  - `deleteKept(kind)` deletes the kept items of one kind and nothing else, by
    a rejection in the meta as "Delete it" does; whether that landed. The
    creator starts it from the line that names them (`kept-changes-view.ts`,
    in the step that also holds the offer). An item changed here meanwhile is
    left out.
  - A Finish notes on the settings record that it is saved
    (`noteSettingsSaved`), as it notes the objects' versions: only such a record
    goes with a file that has it already.
- **A write of the codes before the offer is answered keeps the stored
  draft's codes** (`DraftOpen.codes`): the open reads them, and every later
  write re-states them as they stand when it runs - `level` falls back to
  the draft's, its `levels` come after the page's (a live code with the same
  id wins) - until Restore makes them the page's or a rejection of the draft
  LANDS; "Not now" keeps them. The offer and this field come from ONE read
  (`readDraft`'s): codes it failed to read are in neither, stay in
  `DraftOpen.unread`, and the next write reads and keeps them. Restore takes
  out only the codes the offer named, so ones a write or a move found later
  stay the draft's, and it does so in the folder's queue: a write of the codes issued
  before it still names the draft's. Each write names the `DraftOpen` it belongs
  to, so one still queued when the tour closes carries its own tour's codes.
- **Restore puts the whole draft back** (`restoreWork`): every edit
  waited for the answer, so the document holds nothing of this open's
  that the draft could outrank; the edits that waited are dropped, and
  the note says to make them again. A record of an item the draft also holds
  in a story is forgotten after it (`forgetStoryCopies`).
  Its note counts what it put back: the draft's code position is claimed
  only when `restoreInHand` took it (a code measured here keeps its
  place), and visits only those whose ids the log did not hold already.
  The sweep spares this page's visit ids (`notLive`); the restore puts
  back by object ids alone, so a draft object whose id equals a visit id
  is still put back.
- **A live record takes its id's tombstone away, after it, once it
  landed** (`writeDraftLiveRecord` in `draft-persistence.ts`, shared with
  the desktop editor's `saveObject`; for `writeObject`): an older
  draft's tombstone outranks a record in `readDraft`, so without it an
  edit made over an offered deletion (landing after the answer) was
  offered as deleted again at the next reload, and a crash after the edit
  brought it back deleted. Record first, then the
  tombstone, as an undo of a delete writes them: a crash between the two
  leaves the object deleted, never half restored.
- **A draft is deleted only on PROOF**: a re-opened tour whose `tour.json`
  already carries its ids. Not on the download tap - on Android that
  resolves true the moment a download starts, and the creator still has to
  upload the file by hand afterwards.

## The settings record (tour editor plan §19 #1)

The tour document's settings record (`tour-document-draft.ts`: the
setting, the details once set, every station's pose once one moved, the
whole frames of the stations this page created) is one file, `settings`
(`SETTINGS_KEY`), in the tour's namespace - the desktop's name and shape
(`editor/editor-draft.ts`), read by the same `parseSettingsRecord`, against
the opened tour, whose assets and characters a stored frame may name. What
did not read is told on the status line (`DRAFT_PART_UNREAD`), beside any
other note of the open, as is a captured photo whose bytes did not read
(`StoredDraft.bytesUnread`; `creator-draft-follow.test.ts`, seen red:
no word at all); a station that did not read is kept (`keptSettings`), since
the file that has its pictures reads it again. The
document's listener writes it whole on each change. The
phone offers and restores the WHOLE record, by the desktop's rule
(`settings-record-offer.ts`, one module for both pages):

- **Offered** when it changes anything the opened tour holds (the details,
  a station's pose, a station's own fields, the order, a deleted or an
  added station, the characters: `changesSettings`), or holds a station
  the draft's objects name that the tour lacks (`addsStations`). Such a
  record is work like any object: the draft is not spent while it waits.
  The offer counts it as the desktop does (`settingsChangeCount`) and
  names its parts after the objects' words ("Changed: the tour's details
  (name), and the order of the stations."); an item a recorded frame moves
  between a story and the free items counts with that frame
  (`movedIds`), never as a thing placed, a change or a deletion of its
  own (a new item's record left behind by a broken removal included). The
  offer's words and Restore's line read the same `counts`.
- **The "needs no GPS" setting is never the phone's**: the record's copy
  is read as the opened tour's, so an older copy written here never undoes
  a change of it made in the editor.
- **A recorded cover naming no image of the tour** (a photo deleted
  since) is no opinion about the cover (`heldAgainst`), as on the
  desktop.
- **Restored** through `restoreWithSettings`, as the desktop restores:
  the moved poses, the created and hand-made stations and the recorded
  frames before the objects (the slice's `restored` puts them first), so
  each item's record lands in its own station; then the order, the deleted
  stations, the characters, and the details as the details form checks
  them. A station moved while the offer stood waited, and Restore dropped
  it: made again, it lands on the restored pose.
- **Remaining risk, the desktop's too**: the record has no base, so its
  details or frames restored over a newer change of them made in the
  editor since (the tour file moved on) put the older values back; the
  offer names what it would change, so the creator sees it before saying
  Restore.
- **No pose rides along**: no edit lands while the stored record is
  undecided, so every record this page writes is the document's own,
  whole.
- **Removed** with a spent draft (after its meta commit), but for the parts
  that are kept, and by
  "Delete it", whose rejection names the record whether or not a file is
  there, unless this open never read it (`SETTINGS_REJECTED`, in the same
  meta write as the objects' ids; the
  next open prunes the entry once no file is left): a tab closed before
  the removal leaves it inert, never offered again, and the next open sweeps
  it. A record written afterwards claims the rejection first. A reopen's
  read waits for a commit still on its way, so the deleted record is never
  offered.
- **The codes record goes with the draft too**: while no other code is in
  it, the commit names `CODES_REJECTED` and the sweep removes the file.
  The page's codes, and codes a move found in the new folder, are in the
  same record beside the draft's, so with one of these the commit does not
  name it (a tab closed before the rewrite would lose them): once the commit
  landed, the record is rewritten with those alone. A tab closed in between
  offers the deleted draft's codes again, beside them.

## The question in the store

The draft question's status, the offer's words, "Delete it"'s progress and
the count of waiting edits are the store's `tourDraft` slice
(`tour-draft-slice.ts`), shared with the desktop editor. `present`
starts a question (`readStarted`) and keeps its `generation` (`asked`);
the read ends it as `found` or `noneFound` (also with no draft store, and
for a read that threw; the no-storage line is the placement note, never
store state); the answers
dispatch `restored`, `declined`, `deleteStarted` / `deleteEnded`, and
`reset` dispatches `questionEnded`. The offer's DOM is drawn from
`selectDraftOffer` by a store subscription (`drawOffer`), which draws
only when the slice changed. What stays in this module: `offered`, the
side table of the offer's records and photo bytes, and the guards
(`presentEpoch`, `ctx.openGeneration`).

## Every end of the wait draws what waited

An edit made while the draft is read or offered waits in the gate
(`draft-edit-gate.ts`), so its own preview sync and readout ran while it
was held and drew nothing. Every way the wait ends lets the waiting edits
through by one function (`released`), which then syncs the previews and
renders the readout: a read that found no draft or nothing to offer, a
read that threw, Restore and "Delete it" (`decided`). A landed pin with
no preview reads as a lost tap, and the creator places it again - a
duplicate at the same spot in the published tour
(`creator-setup.test.ts`, "draws a pin that waited ..."). "Not now" and
a tour change drop the waiting edits instead; a dropped placement gives
its "New station here" arm back (`creator-placement.ts.md`) and frees its
photo's bytes (`creator-document.ts.md`).

## Visits in the draft (authoring plan 2026-09-28-0953 M3b)

- Each entry is written to the draft as its own file (`writeDraftVisit`,
  fire-and-forget like a placement, `noteNoPersistence`
  on a refusal); entries made before the draft opened are written when it
  opens. A restored draft brings its visits back into the log; a dismissed
  one does not. A visit's id is a stored id, so a discard sweeps it with
  the objects; this page's own visit ids are never swept (`notLive`).
- **Visits keep a draft alive** (M3a/M3b review #5): the zip never carries
  them, so `draftIsSpent` gets the read's visit count and a draft holding
  one is never spent - it is offered ("N AR visits for the summary map")
  until the author restores or discards it. Before, a draft holding only
  re-scan visits of a hosted code counted as spent and the reload's sweep
  deleted the visit files. The cost: such a draft is offered on every
  reload of the tour until a discard.

## Tests

`draft-older-file.test.ts` (both pages: thirteen kinds of change made over the
newer file of a tour, the older one opened in between and left, changed and
saved, restored over or answered with "Delete it"; the files of kept items; what
the page says; what a save wrote leaves nothing behind; any mix of changes and
opens, `DRAFT_SAVE_RUNS` and `DRAFT_SAVE_SEED` for a sweep),
`draft-tour-files.test.ts` (items and their files: an older file opened, a
lost poster, a full disk, a tour closed during the write) and
`draft-tour-files.property.test.ts` (the files of a tour opened in any order,
items made of their files in between).

The codes record (plan M3b), through `wireCreatorSetup`: the
characterization tests of the waiting draft's codes and the spent rule,
moved from the meta to the codes record rule for rule, and a "Delete it"
whose commit is refused keeping the draft's codes (checked to fail with
them forgotten at the tap).

Composed, through `wireCreatorSetup` and unchanged by the split:
`creator-setup.test.ts` (the offer, its three answers after a Finish too,
the ordered writes, the claims and sweeps; "the draft keeps a moved
station's pose" for the settings record, a write queued across a close, a
"Delete it" that did not land and one that landed after another tour
opened among them, a rename made while "Delete it" runs landing after it,
one that waited going with the tour when it closes first while the
landed removal takes the record, and one leaving the record to a reopen
through the same url padded; edits, deletions, moves and placements made
while the draft is read waiting, dropped by Restore with its note and
landing after "Delete it"; "Not now" dropping a waiting edit with its
note; the note while the draft is read; the start of AR asking first; an edit over an offered deletion not offered as deleted again, and
one whose record did not land keeping the tombstone; Restore's note
counting the whole draft with the waiting edit dropped, beside a
code measured here and beside visits the log already held; a draft object
whose id equals a visit id restored; the waiting draft's codes re-stated
after the page's, the page's winning, kept through "Not now" and dropped
by "Delete it", and the spent rule judging each code by the hosted zip's
content - spent when it holds the same text, kept and offered when it holds
another, none, or cannot be read - pinned before the codes move into the
store, plan 2026-10-20-1159 M3a), `creator-finish.test.ts` and
`authoring-settle.test.ts` (the meta a mint or settle writes, the backup
notice), plus the draft e2e specs.

- `creator-draft-follow.test.ts`: `follow` in isolation (every file copied,
  a photo as a blob, the meta re-stated, later writes in the new namespace,
  the old one kept; a write issued during the copy never overwritten by it;
  an unreadable file reported; two moves at once; a tour closed during the
  move), a record written again after a forget keeping the versions a Finish
  wrote, what the page says it could not read, "Delete it"'s commit point
  holding the settings and codes records, the claim wherever its write runs
  (after a close, a move, a reopen), and the settings flag.
- `draft-other-device.test.ts`: files opened one after another in one browser,
  one of them changed on another device. An item deleted there stays deleted
  (its record too, which the page says is of an item not in this file)
  after this phone wrote it away and brought it back (seen in the uploaded file,
  or its upload confirmed), or placed it while a Finish was built (each seen
  red). One this phone wrote away and brought back is still offered when the
  file seen in between is older than the file without it.
- `creator-draft-claims.test.ts`: "Delete it" after a move beside another
  draft, and where a record did not read, leaving what was not offered;
  an edit after a Finish that could not be noted;
  every kind of edit made after "Delete it"
  against every close, reopen, other tour, second "Delete it", failed meta
  write and Finish between the edit and its write, read as the next open
  finds it; reads and writes that fail; another tab's deletion or edit; a
  move during a "Delete it", during the open's read, and into a folder that
  has a draft of its own; the codes of both folders after a move, and after
  the page's next write of them, and which version of a code counts when the
  codes of a move did not land or a read failed; which printed size a draft
  keeps: undecided, typed, typed back, set by the page, or an emptied field,
  that one also once the draft is decided.
  - Its bed, a page over the fake disk and the model of what the draft may
    hold, is `test-support/creator-draft-run.ts`.
- `creator-draft-claims.property.test.ts`: the same in any order.
  - A property over any order of opening, closing, answering, editing
    (written by hand and by the document's listener, as Restore does), moving and reopening the saved file, with reads and
    writes that fail once or for good, and with and without a draft in the
    saved file's folder. It compares what the next open finds with what the
    creator was told: work said to be saved is there, every code of it;
    deleted work stays deleted; a move said to have failed leaves each entry
    as the one or the other folder had it; neither a move nor a "Delete it"
    after it costs the saved file's folder a code or its settings.
  - It also watches the disk: no record goes, or is marked as deleted, that
    the open neither read nor wrote (the objects of a folder that a move leads
    to are not watched).
  - Its four seeds are named in the test with the defects each finds. After
    a change of the queue run other seeds too, a few hundred runs each; the
    committed count is kept small for speed.
- Composed, two Finishes and the reopen of the saved file:
  `tour-document-parity.test.ts`.
- The gate: `draft-edit-gate.test.ts` (rows and a property); the rule across
  both pages, with random view / "Not now" / edit / Restore / "Delete it" /
  reopen sequences: `draft-shared-behaviour.test.ts`.
- The pure rules: `authoring-draft.test.ts`; the on-disk shape:
  `draft-persistence.test.ts`.
- The sampled mutants of the region "draft"
  (`scripts/fixtures/creator-setup.mutants.json`) are killed.
