# authoring-draft.ts

## Purpose

The RULES about a crash-safe authoring draft (second testing session,
F13): what restoring one adds, when it is spent, and what the creator is
asked. Pure - the OPFS mechanics are the framework's
(`opfs-draft-store.ts`) and the on-disk shape is `draft-persistence.ts`.

## Public API

- `AuthoringDraft` - `{ tourUrl, sizeM, level, objects, deleted }`;
  `deleted` holds the ids deleted on this device (tombstones, authoring
  plan 2026-09-28-0953 §3.4, M4).
- `draftKeyForTour(tourUrl) -> string`.
- **A newer edit elsewhere wins (M6 E2p, the E2 plan review #1, its
  milestone review and re-review).** A draft may carry `bases`: per object
  id a `DraftBase`, the versions this device knows as its own line, as
  content keys - `seen` (versions it saw hosted: the tour as a page opened
  it, a record found published) and `written` (versions its own Finishes
  wrote, which the creator may upload from the same tab). Only facts, so
  they only accumulate (`withBaseKey`, `mergeBases` for a whole base, newest last, at most
  `DRAFT_BASE_MAX_KEYS` = 32 per list), but for the mark `WRITTEN_AWAY` below. A record is SUPERSEDED when the
  hosted version is in neither list, or the object is gone though a
  version of it was SEEN hosted (a written-only placement may simply not
  be uploaded) and no file of this device was written without it
  (`WRITTEN_AWAY` in `written`, added by both drafts): not offered
  (`draftObjectsSuperseded`), but kept (`draftLeftOut` below), since an older
  file of the tour looks the same; the page says so (`leftOutLine`). `draftObjectsPublished` names the records
  the hosted zip carries with the same content not yet in `seen` - the page
  adds them, so a later delete elsewhere is not undone. A draft without
  bases (every draft before E2p) behaves as before. No hosted manifest
  (`null`: no readable `tour.json`) supersedes nothing - it is no evidence
  about any object (PR #612 review). Not covered: a phone deletion against
  a newer edit elsewhere (the tombstone still deletes); and a hosted copy
  OLDER than this device has seen but never seen by it (a rolled-back
  upload) reads as made elsewhere and wins - telling older from newer
  needs the signed series version, and whether to ask instead is owner
  question Q-E2-2.
- `withoutOlderAway(base, key, newer = false) -> DraftBase` - `WRITTEN_AWAY` says that a
  file without the object may be this device's own. It goes once a hosted file
  holds the object in version `key` and is newer than that file: this device
  wrote `key` after it (the list's order) and had not seen `key` hosted before.
  A file that lacks the object is then a deletion elsewhere again. In every
  other case the mark stays, which can only offer too much: the file with the
  object may be an older one opened again, and the one without it may still be
  uploaded. So an object brought back in a version that was hosted before (its
  first text) keeps the mark, and a later deletion elsewhere is offered back,
  unless the caller knows that the file is the newer one (`newer`: a confirmed
  upload names one file, `creator-draft.ts` `uploaded`).
  `mergeBases` therefore keeps the mark behind every version that it was noted
  behind; noted again, it moves to the end.
- `draftLeftOut(draft, manifest) -> { gone, changed, quiet }` - the ids whose
  entries stay on the disk over a file that neither has them nor lets the page
  offer them. Every file of a tour opens the same draft, and an older one lacks
  what came later, so what a file lacks is no proof of anything:
  - `gone`: a changed item that the file lacks. An item deleted elsewhere
    leaves its record behind too; that harms less than a lost change.
  - `changed`: one whose version in the file this browser neither saw nor
    wrote. It may be older, or made elsewhere.
  - `quiet`: a change back to what this file has, unless it is the version this
    browser saved or saw last; and the deletion of an item that the file has
    nowhere, unless a save wrote it (`WRITTEN_AWAY`).
  - Nothing without a manifest, which proves nothing about any item.
- `LeftOut` - the ids a page tells of, by `LEFT_OUT_KINDS`: `gone`, `changed`,
  `fileless` (an item whose own file is missing) and `stations`.
  `leftOutCounts` counts them, `withoutLeftOut` takes out an item changed here,
  and `leftOutLine(kind, count)` says why they do not show, and that they come
  back.
- `draftObjectsNotYetHosted(draft, manifest) -> readonly TourObject[]` -
  the whole state machine in one function; see the invariants. Compares
  CONTENT (`objectContentKey`), not ids, through `hostedObjects`.
- `hostedObjects(manifest | null) -> HostedObjects` - the hosted tour's
  pins and photos in the world (`tourObjects`) with
  `key(id)` (the hosted content key) and `holds(object)`: the hosted
  copy has this object's content, either exactly or as its station
  stores it (`asStored` of `tour-content.ts`). A placement saved into a
  station reads back a few micrometres off, and comparing it raw would
  offer it again in every later draft and save. An object that names
  another station of the hosted file is never held, however close it
  stands: that is a re-assignment, compared before the round trip (which
  writes the hosted station in). Nor is an object whose
  plain folders (`folder`) differ from the hosted copy's, though it did
  not move: grouped into a new folder or taken out of one, it is an edit
  the draft must keep (the round trip knows only the file's folders and
  would drop a new one). A station the file does
  not have is no move, as the writer (`withTourContent`) reads it. Every module that asks
  "does the hosted file already have this?" goes through it
  (`creator-draft.ts`, `editor/editor-draft.ts`,
  `editor/editor-session.ts`, `finish-rebuild.ts`).
- `draftDeletionsNotYetHosted(draft, manifest) -> readonly string[]` - the
  tombstones whose id the hosted manifest still carries.
- `objectContentKey(object) -> string` - an object's JSON with every key
  sorted: one comparable string whatever order its fields were written in.
- `draftLevels(draft)` - every code a draft keeps: its `levels` (M4c-1),
  else its one `level`.
- `HostedLevelText` - what the hosted zip stores for a level: the text for
  the draft's one `level` (the form before M4c-1), or a function per level
  id; null where it stores nothing.
- `draftHasUnhostedLevel(draft, hosted)` - ANY of the draft's codes is not
  in the hosted zip (M4c-1: a draft with two codes was judged by one).
- `draftIsSpent(draft, manifest, hostedLevelJson, visitCount = 0) -> boolean`
  - never spent while it holds an AR visit's log (`visitCount > 0`).
- `applyObjectChanges(existing, changes, deleted) -> TourObject[]` - what
  the Finish writes: `existing` with each change REPLACING the record with
  its id, the rest of `changes` appended, every deleted id filtered out.
- `restoreOfferText(count, hasLevel, { changed, deleted, visits, files })`,
  `restoredText(count, hasLevel, { changed, deleted, visits, files })` - the
  creator's words; changes, deletions and AR visits are named apart from
  new placements, and visits are never said to go into the zip, nor are
  `files` (chosen here, used by no item yet): they wait in the list behind
  "Add".
  `restoredText` is given what a restore PUT BACK (live work left out),
  claims the code's measured position only with `hasLevel`, and says
  "Nothing was restored" when live work outranked everything.

- `manifestAsRead(manifest)` - the manifest as a reader of the written
  file parses it (serialize, then parse: a heading normalised into
  [0, 360)), or the manifest itself when the round trip fails; the phone's
  and the editor's `written` versions are keyed by it (E2p third review #5,
  lifted from `creator-draft.ts` for the editor, M6 E2c).

## Invariants & assumptions

- **A draft is "everything placed since the HOSTED zip last had it", not
  "since the last finish".** This is the rule the milestone's cold review
  turned on. Finishing is not terminal: it merges the placed objects into
  the in-memory manifest, empties the list, and leaves that batch alive
  only inside the save handle's newest bytes (`ctx.saves`), a Blob that dies with the page. A draft
  reset by each finish would hold only what was placed AFTER the last
  download, while the finish rebuilds from the hosted zip, which never had
  the earlier ones - two downloads, each missing the other's content, and
  nothing on screen saying so.
- **Nothing the manifest already carries - with the same content - is ever
  restored.** `serializeTourManifest` rejects duplicate ids, so
  re-appending one does not corrupt `tour.json`: it makes every finish
  THROW, for as long as the draft is restored, and the app's only escape
  would be clearing the site's storage. `applyObjectChanges` is the second
  line of that defence: it replaces by id and never writes an id twice.
- **Content, not ids** (plan §3.4, cold review #8): an edit or a move of a
  hosted object keeps its id, so an id comparison called it "already in
  the zip" - never offered, and deleted as spent. `objectContentKey` sorts
  keys because a record read from disk and one minted in memory carry
  their fields in different orders.
- **A deletion is work until the hosted zip lacks the id**: a draft holding
  only a pending deletion is not spent, and restoring it brings back the
  tombstone, never the object.
- **An AR visit's log keeps a draft alive until a discard** (M3a/M3b
  review #5): the zip never carries visits, so no hosted zip can prove them
  published. A visit that only re-scanned a hosted code leaves nothing
  else, and judging that draft spent deleted the summary's only evidence
  for that code. The cost is an offer on every reload of the tour until
  the author restores or discards it. Reverses if the visits ever go into
  the zip (M3a results, open question 4): then "the zip carries them" is
  the proof, as for objects.
- **The Finish replaces and filters** (`applyObjectChanges`): hosted order
  is kept, a deleted id never comes back whatever the changes hold, and no
  id is written twice (property tests).
- **"Spent" is the only staleness this design acts on**: the hosted
  manifest already carries every object the draft holds. That is proof the
  content reached the file the world sees. A download tap is NOT proof - on
  Android the save resolves true the moment a download starts, and the
  creator still has to upload it by hand afterwards.
  - A draft made against a hosted zip that changed underneath is a real
    hazard this does not detect. Carried knowingly rather than guessed at.
- **The settle rewrites records in place, and changes no shape**
  (authoring plan 2026-09-28-0953 §3.2, M2c): at a visit's end (and at
  Finish for a running visit) `creator-setup.ts` writes each settled object's
  record again under its id and the meta with the re-minted level. The same
  ids, the same fields - only the geo is newer - so neither the spent rule
  nor `applyObjectChanges` sees anything new, and a page reload
  restores the SETTLED geo. A tab killed before the settle keeps the
  tap-time geo (accepted in the plan); the odometry pose behind it is not
  stored, because another visit's odometry is meaningless.
- **`sizeM` is part of the draft** because a crash loses it:
  `creator-setup.ts` rewrites the printed-size field from the framework
  default on every load, so a creator who printed at 20 cm would re-enter
  AR solving against 16 - silently, because the restored level's own copy
  of the size still looks right.
- **The key is the CREATOR-FACING url**, the same string `wizardStepKey`
  uses - never `session.archive.url`, which is normalised: a Drive tour's
  proxy route is a relative path on a deployment and an absolute one on a
  dev host, so one tour would key two ways.

## Tests

`authoring-draft.test.ts`. The property that carries it is "never returns
anything the manifest already has", because that failure is permanent and
silent. Plus: an absent manifest restoring everything, an edit of a hosted
object counted as not hosted and field order ignored, a re-assignment to
another station at the same spot counted as not hosted (L2), pending deletions
and the spent rule, `applyObjectChanges` (replace, append, filter) with a
property that no deleted id comes back and no id is written twice,
the guard that deleting one of two models sharing an asset keeps it and
the rebuilt tour still validates (the per-photo removal it once guarded
went in B2b step 0: a file goes only with its dropped asset), the key's identity, and the counts in the copy
(changes and deletions named).
