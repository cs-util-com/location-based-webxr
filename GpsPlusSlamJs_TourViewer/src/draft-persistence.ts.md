# draft-persistence.ts

## Purpose

The on-disk shape of an authoring draft: reading and writing it through a
`DraftFileStore`. The RULES are in `authoring-draft.ts`; the OPFS mechanics
are the framework's.

## Public API

- `writeDraftMeta(store, { tourUrl, sizeM, rejected? })` - the tour, the
  printed size and the ids the creator has thrown away. (Metas written
  before code book plan M6 also carry the move prompt's answers; they are
  read as if absent.) **This write is the commit point for a rejection** -
  see the invariant below. `rejected` is optional and absent from every
  meta file written before 2026-09-10. The stored meta also carries
  `format: TOUR_OBJECT_RECORD_FORMAT` (4), the version that wrote it, which
  `isOlderVersionDraft` reads; `readDraft` ignores it.
- `CODES_KEY` (`"codes"`), `DraftCodes` `{ level, levels }`,
  `writeDraftCodes(store, codes)`, `readDraftCodes(store)` (plan M3b) -
  the draft's codes in a file of their own: the code in hand (`level`)
  and every code the hosted zip does not hold yet (`levels`, code book
  plan M4c-1, `level` among them), written whole by the tour document's
  listener whenever they change (`tour-document-draft.ts`'s
  `codesRecord`). Not in the meta: the meta is a rejection's commit
  point, and the codes change with every measurement and settle. Read
  field by field: a `level` that does not read costs the measurement,
  never the walk (`null`); an entry of `levels` that does not read costs
  itself; a value without `levels` keeps its one `level` as the list.
  With no codes file there are no codes: the code fields a meta written
  before M3b carried are not read (plan M3b, D5: no old drafts to carry
  over), so the codes have one source.
- `writeDraftEdit(store, object, blob, seen, known?)` - a placement
  or an edit, and, when `seen` is given, that version added to the object's
  base as seen hosted (`creator-draft.ts` passes the tour as opened).
  `known`: every other version the page knows of, added with it in one write.
  Both pages pass it with every edit: a note of a Finish or a build that did
  not land took the base away, and one built from `seen` alone would call the
  edit replaced by the very file this device wrote. Both
  writes run at once; the result is the record's write: a
  base that did not land is removed and costs nothing. One that does not go
  either makes it false, since an older base beside the new record calls it
  replaced. The page's object writes go through it.
- `writeDraftLiveRecord(store, object, blob, seen, known?) -> Promise<boolean>` -
  a live record (`writeDraftEdit`), THEN, only once it landed, the id's
  tombstone removed (`removeDraftDeletion`): an older draft's tombstone
  outranks a record in `readDraft`, so an edit made over an offered
  deletion was offered as deleted again. Record first, as an undo of a
  delete writes them: a crash between the two leaves the object deleted,
  never half restored; a record that did not land leaves the tombstone.
  "Landed" is `writeDraftEdit`'s result, which is false also when the JSON
  record landed but the photo's put failed: the tombstone then stays, so
  the next read offers the edited object as deleted. Deliberate - never a
  photo object restored without its photo - and the failed write is
  reported where it happened (the backup notice).
  The one implementation for the phone's draft (`creator-draft.ts`) and
  the desktop editor's (`editor/editor-draft.ts`: `saveObject` and a key
  move's carried records).
- `writeDraftBase(store, id, base)` - a whole `base:<id>`
  written at once: the desktop editor's draft moving a deletion to a new
  namespace with the versions it knows (`editor/editor-draft.ts`).
- `addDraftBaseKey(store, id, list, key)` - one key added to `base:<id>`
  (JSON `{ seen, written }`), read and written in place, nothing written
  for a key already there; a base that cannot be read, or whose update does
  not land, is removed (an older base beside a newer record could call it
  replaced; no base is never superseded) and reads false. Callers run it in
  the folder's queue, so the read and the write are not raced.
- `noteDraftHosted(store, id, key, newer = false)` - version `key` was seen in a hosted file:
  added to `seen`, and the mark `WRITTEN_AWAY` goes when that file is newer than
  this device's own one without the object (`withoutOlderAway`, which gets `newer`), in one write.
  Written, and failing, as `addDraftBaseKey`.
- `removeDraftBase(store, id) -> Promise<boolean>` - the base alone removed;
  whether it is gone, asked for afterwards (`removeAndCheck`). For a record
  nobody has a base for: an older one beside it could call it replaced.
- `noteDraftBuilt(store, id, key) -> Promise<boolean>` - `key` added to the
  base's `written` list; true also when it did not land but no base is left.
  False only when an older one stays, which would call the record replaced
  once the built file is the hosted one: both drafts then say that no backup
  is kept.
- `parseDraftBase(text)` - a stored base, or `undefined` for anything
  that does not read as two string lists with at least one key: such a
  base behaves as none (never superseded - a damaged file can only offer
  too much, never drop work). `readDraft` reads the bases into
  `draft.bases` (each `base:<id>`; absent when there are none).
- `removeDraftObject` removes the base with the object's other files (up
  to five: object, photo, deletion, visit, base). A deletion
  (`writeDraftDeletion`) leaves it: a base is read only beside a record,
  so it is inert there (re-review #4).
- `writeDraftObject(store, object, blob?)` - one placement. Returns false
  if either file failed, so a half-written photo is reported rather than
  believed.
- `removeDraftObject(store, id)` - deletes every file of one id: the
  record, its photo AND a tombstone (and, for a visit id, the visit's log), because a caller rejecting a list of
  ids should not have to know which of them ever reached disk. None
  missing is a failure: a pin has no photo, a placement no tombstone.
- `draftEntryOf(key)` - the entry of a meta's `rejected` list that covers a
  file: the id after the prefix that matched (`ENTRY_PREFIXES`: `object:`,
  `photo:`, `deleted:`, `visit:`, `base:`), `SETTINGS_REJECTED` or
  `CODES_REJECTED` for the two whole records, undefined for the meta.
  `removeDraftEntry(store, entry)` deletes the files of one entry: the
  record's one, or `removeDraftObject`'s. The two are each other's inverse
  (tested), so what a rejection covers and what its sweep deletes cannot
  drift apart.
- `draftRecordOf(key)` - `draftEntryOf` for a file that is a version of its
  entry by itself; undefined for a photo's bytes and a base, which say
  nothing without a record. A move takes its entries from it.
- `copyDraftEntry(from, to, id, listed) -> Promise<boolean>` - make entry
  `id` of the folder `to` the one `from` holds in its files `listed` (a
  draft that moves into a folder with a draft of its own); whether it landed.
  Everything is read before `to` changes, and `to`'s other files of the
  entry go only once the copied ones are there, so an unreadable file, a full
  disk or a tab closed in between leaves one of the two versions. `to`'s base
  goes first and the copied one comes last: no base is never superseded, a
  wrong one could be. A store's `remove` does not say that it failed, so every
  file that should be gone is asked for afterwards (`removeAndCheck`): a base
  that is still there leaves `to` as it was, and any other such file, or one
  that cannot be asked for, makes the copy read as not landed - a deletion left
  beside the copied record would hide it at the next open. The codes come this way only into a folder that has
  none (`moveCodes` in `creator-draft.ts`).
- `writeDraftDeletion(store, id) -> Promise<boolean>` (authoring plan
  2026-09-28-0953 §3.4, M4) - records that `id` was deleted (a tombstone,
  `deleted:<id>`), THEN removes its record and bytes. The tombstone is the
  commit point: `readDraft` lets it outrank a record a crash left behind.
  A refused tombstone returns false and leaves the record alone.
- `removeDraftDeletion(store, id) -> Promise<true>` (M4 review #5) - takes
  a deletion back (an Undo): removes the tombstone. A record written for
  the id BEFORE it (an edited object's) counts again; until then the
  tombstone outranks it, so an Undo cut short leaves the object deleted.
- `writeDraftVisit(store, entry) -> Promise<boolean>` (authoring plan
  2026-09-28-0953 M3b) - one AR visit's log (`visit-log.ts`: the visit's
  walk and the codes it measured, for the summary after Finish), one file
  per visit (`visit:<visitId>`), written at the visit's settle; a visit
  settled again replaces its file.
- `StoredDraft.visits` (M3b) - the visits' logs, oldest first, read back
  through `parseVisitLogEntry` (a corrupt file costs that visit only).
  NOT part of `draft`: a visit is nothing to offer and nothing for the zip.
  A visit id the meta rejects is skipped like an object's; its file is in
  `storedIds`, so a discard or a spent draft sweeps it with the objects,
  through the same commit point.
- `StoredDraft.storedIds` - EVERY id the read saw on disk (objects,
  photos, tombstones and visits), not just the ones that parsed.
  - **It exists because cleanup must cover what the reader refused.** A
    record written by an older version, or a photo whose bytes never landed
    (`writeDraftObject` returns false when the photo write hits a quota
    wall, and the record it already wrote stays), is skipped by `readDraft`
    and leaves files behind. `clear` used to sweep those; since its last
    caller went, deleting only the parsed ids would leak them for the life
    of the origin.
  - Captured at READ time, like the objects, so nothing written afterwards
    can be in the list - which is what keeps a rejection from touching this
    session's work.
  - **Cleanup is now PREFIX-SCOPED, where `clear` was not.** `clear` removed
    every file in the namespace whatever its name; this list covers only
    the prefixes of `draftEntryOf`. Any other key that ever lands in a draft
    namespace - a future file kind, a stray write - therefore has no
    collector at all. There is no such key today, which is why this is a
    note rather than a fix (PR #455 review); a new kind of draft file must
    get an entry in `draftEntryOf` and `removeDraftEntry`.
  - The id is sliced by the prefix that MATCHED, not by the first colon.
    The colon version was coupled to "every prefix contains exactly one
    colon" rather than to the constants, so renaming `PHOTO_PREFIX` to
    something colon-free would have turned every delete into a no-op and
    leaked silently - no test could have caught it, because they all build
    their keys with `objectKey`/`photoKey` on both sides.
- **A file brought into the tour** (`BroughtFile`) is two files of the
  namespace: `file:<asset id>` (its asset, name and poster, as JSON) and
  `file-bytes:<asset id>`. Their entry is the asset's id, so a rejection, a
  sweep and a copy into another namespace treat them as an object's.
  - `writeDraftFile(store, file)` writes the bytes before the record: a
    crash in between leaves bytes nobody names, never a record without them.
  - A record that does not read as an asset the format takes
    (`readsAsAsset`, shared with the desktop's draft), one of another id, or
    one without bytes costs itself.
  - They are kept as long as the draft: an older copy of the tour opened
    later still needs them for the items made of them.
- `StoredDraft.rejectedIds` - the ids the meta rejects that STILL have
  files. Two jobs, both needing exactly this set:
  - **the prune** - it is what the next meta write stores, so an id whose
    files are gone drops out and the list cannot grow for the life of a
    tour;
  - **the sweep** - those are deletes that did not finish, and with
    `clear` uncalled nothing else would ever reclaim them.
- `SETTINGS_KEY` (`"settings"`) - the settings record's file
  (`tour-document-draft.ts` writes and parses it), and
  `SETTINGS_REJECTED` (`":settings"`) - its entry in a meta's
  `rejected` list: "Delete it" throws the record away with the objects,
  so the commit point names it too. Not a valid object id (ids never hold
  a colon, `TOUR_ID_PATTERN`), so no object can share it. Pruned like an
  id: `rejectedIds` keeps it while the record's file is on disk.
- `readSettingsText(store)` - the record's text, or undefined when there
  is none or the meta rejects it; both pages read the record through it.
  The record is read first and the meta after it (as in `readDraftCodes`),
  so a rejection that lands meanwhile counts. Rejects when a read fails.
  A meta that does not read, or does not read as one (`isMeta`,
  `readDraft`'s rule), rejects nothing.
- `CODES_REJECTED` (`":codes"`) - the codes record's entry, by the same
  rule: the phone's "Delete it" names it in its commit while the record
  holds no code but the ones it offered, `readDraftCodes` (and so
  `readDraft`'s `level` and `levels`) reads no codes the meta rejects,
  and `rejectedIds` keeps it while `CODES_KEY` is on disk.
- The phone's discard (`creator-draft.ts`) names `SETTINGS_REJECTED`, and
  `CODES_REJECTED` while the record holds no code but the ones it offered,
  whether or not a record is on disk, but neither for a record that its open
  did not read; the desktop's (`editor/editor-draft.ts`) names
  `SETTINGS_REJECTED` only when a settings record was offered, and never
  `CODES_REJECTED`. `readDraft` keeps an entry in `rejectedIds` only
  while its record's file is there, so the next meta write prunes it.
- `metaRejectedIds(store)` - every id the store's meta rejects (none for
  a missing meta or one that does not read as one). Rejects when the read
  itself fails, like `storedMeta`.
- `rejectedIdsOf(value)` - the same list out of a meta already read
  (`storedMeta(store)`'s `rejected`).
- `storedMeta(store)` - the store's meta (tour, printed size, rejected ids
  as stored), or undefined for a missing meta or one that does not read as
  one. REJECTS when the read itself fails (the store's `getText` can: the
  file is there and its bytes do not read), which is not the same as "no
  meta": a caller must not take it for an empty list. The phone's claim of a
  rejected id keeps the tour and the size it holds (`creator-draft.ts`'s
  `claim`).
- `StoredDraft.rejectedOnDisk` (M6 E2c review #3) - EVERY id the meta on
  disk rejects, files or not. Until the next meta write lands, the pruned
  ids are still rejected on disk, so a change of one must be claimed
  against this list, or the next read hides it.
- `readDraft(store, { photoBytesRequired? }) -> Promise<StoredDraft | undefined>` -
  (`photoBytesRequired: false`, M6 E2c review #1: the desktop editor keeps a
  photo record without its bytes - they are in the file it opened; the
  phone's default drops one) -
  `{ draft, photos, rejectedIds, rejectedOnDisk, visits, storedIds,
files, bytesUnread, unread }` (`files`: the files brought in here, with
  their bytes copied into memory; `bytesUnread`: the photo records the phone
  rule and the brought files dropped for bytes that did not read, so the caller tells the creator;
  `unread`: the entries (`draftEntryOf`) with a file the store FAILED to
  read, each costing only itself. A missing file or one that does not parse
  is not named. Such a file may hold work, so the caller must not take the
  draft for spent, nor write over the entry as if it had been offered; an
  unreadable base is not named, it reads as no base), or
  `undefined` when there
  is no meta file. Objects the meta rejects are absent from `draft.objects`
  and `photos` whether or not their files are still on disk.
  `photos` are copies in memory, never the store's blobs: the OPFS store
  hands out a snapshot of the entry (`handle.getFile()`), whose reads fail
  once the entry is written again or removed - and a restore writes a
  copied photo's entry again. A photo whose file does not read costs its
  record where bytes are required, as absent ones do, but is not a missing
  one: its entry is named in `unread`. The editor then leaves the whole draft alone for that visit, also
  where its records need no bytes (`photoBytesRequired: false`): the bytes may
  be the only copy of a picture that was duplicated there.
- `readDraft` also returns `draft.deleted` - the tombstoned ids (sorted),
  minus rejected ones; a tombstoned id's record and bytes are skipped.
  `storedIds` includes tombstone ids, so a discard or a spent draft sweeps
  them too.
- `isOlderVersionDraft(store)` - true only when the draft is PROVED to be
  written by an older version of this app: a meta without this version's
  `format` stamp (`writeDraftMeta`; work on a draft that placed no new
  object leaves only older records, and the stamp keeps it - not every
  such write writes the meta (a deletion writes its tombstone only), so
  the phone's draft stamps it once per open, `creator-draft.ts`
  `present`, and the desktop editor's writes it at every open), at least one
  object record, and every one reads as a JSON object whose `format` is
  absent or lower than `TOUR_OBJECT_RECORD_FORMAT` (the field came with
  format 4.0, so a 3.x record has none). Anything else - a stamped meta, a
  record of this format or a newer one, no object records, a record that
  does not read - is not decidable and reads false. The refusal of an
  older-format tour deletes a draft only on true (`creator-draft.ts`
  `forgetRefused`, `editor/editor-draft.ts` `forget`).
- `discardOlderFormatDraft(store): Promise<boolean>` - a draft's meta holds
  whole station frames, so a meta stamped with an older format describes the
  old shape: it goes, and true says so. Frame records of the
  older shape are dropped on read as well (`parseFrame` reads through the
  format's reader). An unstamped meta, no meta, an unreadable meta or a failing store: false,
  and nothing goes. Called when a draft opens (`creator-draft.ts` `present`,
  `editor/editor-draft.ts` `makeSpace`), so a refused 4.x tour's draft
  cannot come back through a later open.
  Tests: `creator-setup.test.ts` and `editor/editor-draft.test.ts` ("a refused
  older ... draft"), `draft-persistence.test.ts` ("a meta this version
  wrote").
- `parseDraftObject(text)`, `objectKey(id)`, `photoKey(id)`,
  `deletedKey(id)`, `visitKey(visitId)`.
- **Why a deletion is a FILE and not a list in the meta**: the meta is
  rewritten from memory on every mint and finish, so a list kept there
  would be dropped by any meta write that happens before the creator
  restores the draft that held it - and the deleted object would come
  back. One file per deletion, for the reason there is one per object.

## Invariants & assumptions

- **ONE FILE PER OBJECT, append-only.** Rewriting the whole draft on every
  placement is O(n squared) bytes on the main thread during a live XR
  session, and the full-resolution placed photo (its own round) is about to
  make each object an order of magnitude bigger. Per object it is O(1) -
  and a file that fails to write, or reads back corrupt, costs exactly that
  one object rather than the walk.
- **Validation is the manifest's own.** An object is checked by
  round-tripping it through `parseTourManifest`, the same function the
  finish serialises through, so a draft can never hold something the finish
  would later reject. A second validator here is how the two would come to
  disagree about what a tour object is.
- **The META half validates its own fields**, since no parser owns them.
  `level` in particular must be `null` or carry a string `id` AND a string
  `json`: it is the field that travels furthest, reaching
  `qrLevelEntryName(id)`, which throws on an unsafe id and leaves the
  creator an opaque finish failure with no way forward but to re-measure.
  A meta file written by an older version of the app is the case this
  closes (PR #438 review); the current writer cannot produce one.
- **No meta file means no draft.** A directory of objects cannot say which
  tour it belongs to, and guessing is how a draft is appended to the wrong
  zip.
- **THE META WRITE IS THE COMMIT POINT FOR A REJECTION.** Writing the file
  with an id in `rejected` is the single moment a discard becomes true. The
  object deletes that follow are housekeeping: they may fail, be
  interrupted by the tab closing, or never run, and the next read still
  refuses the draft. Nothing is deleted before that write lands, so the
  window costs nothing in the other direction either.
  - **Two earlier shapes were each unsafe in one direction.** Deleting the
    meta FIRST (up to r679) made a racing reload find no draft - but it
    meant emptying the whole namespace, which deleted pins placed seconds
    before the tap. Rewriting the meta and deleting afterwards (r680)
    stopped losing work but let a reload inside the window be offered the
    draft it had just rejected. One authoritative write does neither.
  - **A malformed `rejected` list reads as NO rejection, never a total
    one.** Hiding objects the creator never discarded is silent data loss -
    the failure this feature produced four times - while offering a
    discarded draft again costs a prompt with a "Delete it" button on it.
    Non-string entries are dropped individually; the rest of the list
    stands.
  - **Every meta write re-states the list.** One that omitted it would
    un-reject a draft whose files are still there, which is the same
    failure one step later. So `creator-draft.ts` reads the stored list in
    the same queued task that writes the meta. It writes this file on each
    mint, each finish and each tour open, not on each placement, which
    writes only the object file (unless it claims a rejected id).
- **A photo record without its bytes is dropped with them.** It would name
  a `content/<id>.jpg` the rebuilt zip does not contain - the shape of the
  PR #435 bug, and worse here because the safety net would be introducing
  it.
- **The order is stable**, sorted by `createdAtIso` then id: the store
  lists in whatever order the directory yields, and a tour whose objects
  shuffle between restores would produce a different `tour.json` each time
  for no reason a reader could see.
- **A draft holds world poses, never a tour file** (tour kit plan K1, §8
  D7; tour editor plan W3). A draft object is the framework's `format: 4`
  record (`tourObjectRecord`: the block without its local pose, a
  picture's image asset entry, the geo pose and the station), validated by
  the framework's world-view reader (`parseTourObject`). A record an
  earlier app wrote (a pin with a `label`, a photo with its image path)
  reads as nothing: its tour is in an older format, which the app refuses,
  deleting that tour's draft with it. The Finish writes version 5, with
  every object in a station (`draft-persistence.test.ts`).

## Examples

```ts
const store = await openDraftNamespace(root, draftKeyForTour(tourUrl));
if (store !== undefined) {
  await writeDraftMeta(store, { tourUrl, sizeM, level });
  await writeDraftObject(store, pin);
  const found = await readDraft(store);
}
```

## Tests

`draft-persistence.test.ts`, against an in-memory store with the same
contract. The codes (plan M3b moved their seeding from the meta to the
codes record, each rule unchanged): an unreadable level costing the
measurement and not the walk, the two shapes a level has, several codes
kept, an unreadable entry costing itself, none without codes, and an
older meta's code fields not read (D5; it still reads for its size). The ones that carry it: a corrupt record costing only itself, a
photo record dropped with its missing bytes, no meta yielding nothing, and
a property that the order is stable and is the order things were placed in.
Plus the rejection set: an object the meta rejects is refused though its
file is on disk, its photo bytes with it, the list is pruned to ids that
still have files, and a missing or malformed `rejected` reads as no
rejection. And the tombstones: a deletion hides the record and bytes
though they were on disk, the tombstone is written before they are
removed, a tombstone is a stored id and `removeDraftObject` takes it, a
refused tombstone write keeps the record, and the claim protocol from
both sides: a tombstone written after the meta stopped rejecting its id
counts, one whose id a LATER meta write rejects does not. Which of the
two was written last is the writer's job (`creator-draft.ts`
`writeEntry`); a test that expected a tombstone written
after a rejection to be ignored pinned the defect it caused. And
`storedMeta`: the stored tour, size and rejections come back, and a file
that is no meta gives nothing. And a file that cannot be read: a record, a
photo or the codes cost only themselves and are named in `unread`, an
unreadable base is removed at its next update, and a missing or damaged file
names nothing. And `copyDraftEntry`: each kind of entry copied over each
other kind, ended after every possible number of changes, leaves one of the two
versions and never a mixture; an unreadable file leaves the target alone; a
file of the target that cannot be removed is never beside a copy that says it
landed; and a photo record without bytes keeps the target's. And the entries: for every entry, `removeDraftEntry` takes
exactly the files `draftEntryOf` gives it.
And the visits (M3b): they come back on a new read (a reload), a corrupt
visit file costs itself and stays a stored id, a rejected visit is hidden
and `removeDraftObject` takes its file, and an object id never reads as a
visit. And a meta from before M6 that still carries the move prompt's
answers restores, the answers unread.

`removeDraftObject` and `storedIds` are exercised from
`creator-setup.test.ts`, not from here - the contract they carry is
"cleanup covers what the reader refused", which only has meaning at the
call site that does the rejecting.
