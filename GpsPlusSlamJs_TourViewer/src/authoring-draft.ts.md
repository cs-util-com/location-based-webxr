# authoring-draft.ts

## Purpose

The RULES about a crash-safe authoring draft (second testing session,
F13): what restoring one adds, and what the creator is asked. Pure - the OPFS mechanics are the framework's
(`opfs-draft-store.ts`) and the on-disk shape is `draft-persistence.ts`.

## Public API

- `AuthoringDraft` - `{ tourUrl, sizeM, level, levels, objects, deleted }`;
  `levels` holds every code the draft keeps, `level` among them;
  `deleted` holds the ids deleted on this device (tombstones, authoring
  plan 2026-09-28-0953 §3.4, M4).
- `draftKeyForTour(tourUrl) -> string`.
- `draftObjectsNotYetHosted(draft, manifest) -> readonly TourObject[]` -
  what restoring adds; see the invariants. Compares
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
- `HostedLevelText` - `(levelId) -> string | null`: what the hosted zip stores
  for a level; null where it stores nothing.
- `draftHasUnhostedLevel(draft, hosted)` - ANY of the draft's codes is not
  in the hosted zip (M4c-1: a draft with two codes was judged by one).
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
  [0, 360)), or the manifest itself when the round trip fails; both pages'
  drafts measure what a save marks against it.

## Invariants & assumptions

- **A save that handed its file over marks what the file carries; opening a
  file that names the save clears it** (`draft-saves.ts`). Each page's draft
  finds what to mark (`creator-draft.ts` `saved`, `editor/editor-draft.ts`
  `landed`) by the comparisons here. A save that built a file and handed over
  none marks nothing: its bytes die with the page.
- **Nothing the manifest already carries - with the same content - is ever
  restored.** `serializeTourManifest` rejects duplicate ids, so
  re-appending one does not corrupt `tour.json`: it makes every finish
  THROW, for as long as the draft is restored, and the app's only escape
  would be clearing the site's storage. `applyObjectChanges` is the second
  line of that defence: it replaces by id and never writes an id twice.
- **Content, not ids** (plan §3.4, cold review #8): an edit or a move of a
  hosted object keeps its id, so an id comparison called it "already in
  the zip" and never offered it. `objectContentKey` sorts
  keys because a record read from disk and one minted in memory carry
  their fields in different orders.
- **A deletion is work until the hosted zip lacks the id**, and restoring it
  brings back the tombstone, never the object.
- **The Finish replaces and filters** (`applyObjectChanges`): hosted order
  is kept, a deleted id never comes back whatever the changes hold, and no
  id is written twice (property tests).
- **Nothing tells which version of an object is the newer one.** A draft's
  version the file does not hold is offered as a change, also when the file
  was changed elsewhere since: the creator decides.
- **The settle rewrites records in place, and changes no shape**
  (authoring plan 2026-09-28-0953 §3.2, M2c): at a visit's end (and at
  Finish for a running visit) `creator-setup.ts` writes each settled object's
  record again under its id and the meta with the re-minted level. The same
  ids, the same fields - only the geo is newer - so `applyObjectChanges` sees nothing new, and a page reload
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
another station at the same spot counted as not hosted, pending deletions,
`applyObjectChanges` (replace, append, filter) with a
property that no deleted id comes back and no id is written twice,
the guard that deleting one of two models sharing an asset keeps it and
the rebuilt tour still validates (the per-photo removal it once guarded
went in B2b step 0: a file goes only with its dropped asset), the key's identity, and the counts in the copy
(changes and deletions named).
