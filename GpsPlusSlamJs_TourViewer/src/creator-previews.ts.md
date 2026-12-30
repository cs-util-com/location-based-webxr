# creator-previews.ts

## Purpose

The creator's previews of the tour's objects in AR: each object rendered by
id, rigid when placed or moved in the running visit and from geo otherwise, inside
the earlier visits' frame that a sighting of the code moves; and the bytes
of photos a Finish took out of the placed list. The photo decoder is
injectable so a node test can see which bytes a photo is decoded from.

## Public API

- `wireCreatorPreviews({ ctx, arStore, seams, creator, objects, selected?, viewHeightPx?, decodePhoto?, drawings?, notShown? }): CreatorPreviews`
  - `seams`: `getScene`, `getArWorldGroup`, `createLabel`, `getViewerCamera`
    (what `tick` frames from), `loadGlbModel` (the door's model reader),
    `enableClipping` (a cutaway model).
  - `objects()` - the objects to draw (`object-editing.ts`'s
    `shownObjects`: the tour's now, but an item whose move waits for an
    answer at its new place).
  - `selected()` - the selected item's id (`object-editing.ts`), handed to
    each part's frame (a character shows his bubble while selected).
  - `viewHeightPx()` - the view's height in CSS px for the camera's lens;
    the window's unless a test injects one.
  - `decodePhoto` - `decodeFrameTexture` unless a test injects one.
  - `drawings` (`CreatorPreviewDrawings`: `worldPart(block, env)`,
    `makeLectern`, `makeReadingSign`) - the page's own (`worldPartOf` of
    `play-kinds.ts`, `mountLectern`, `mountReadingSign` without a tap)
    unless a node test injects them (node has no canvas).
  - `notShown()` - an item's preview failed; `notShownNow()` lists
    every item missing from the AR scene now (`NotShown`: the object and
    `why`), newest last: a photo whose
    texture did not load ("its picture did not load", the render's
    `skipped`), a world part whose `ready` rejects ("its file did not
    load", the part the renderer takes away), a drawing that threw ("it
    could not be drawn"). Called once per new failure, only while the
    visit still wants that render (its generation and key). Said already
    is judged by the item and its cause, not the render key, which holds
    the item's place: a throw each sync retries, and a settle, move or
    undo that renders a broken item again, are not reported again, so
    they never overwrite the note of what the creator just did. An item
    leaves the list when it shows, which is once every part's `ready`
    resolved (a render lands before a model's file did, so one whose file
    fails late stays listed all along; whether a render failed is kept per
    render), when it is gone, and with the previews. `creator-setup.ts` says it in
    the object list's note.
  - `notShownNow()` (on `CreatorPreviews`) - the same list as it stands
    now: what a report that waited for a held Undo words its note from,
    so an item gone in the meantime is not named.
- `readTourFileBytes(ctx, path)` - a file of the open tour: this page's own
  bytes first, since a file brought in here is in no zip yet. Every reader of
  the creator's page goes through it (the previews, the sheet, the list).
- `notShownNote(missing)` - that note, bounded for the AR view: the
  newest failure named with its cause, the rest counted
  ("\"Gate\" is not shown in AR: <why>." for one; "\"Tower\" and 2 more
  items are not shown in AR: <why of the newest>." for several). A list
  of names would be the station's items in the HUD, and "Photo",
  "Photo", ... tells nothing apart.
- `CreatorPreviews`:
  - `sync()` - bring `ctx.placedPreviews` in line with `objects()`. A
    no-op for a visitor or before the scene exists.
  - `waitingForZero()` - the last sync found no zero; the store
    subscription in `creator-setup.ts` syncs again once it lands.
  - `beginVisit(scene)` / `endVisit()` - a fresh earlier-visits frame at
    the scene root and every preview rendered afresh; at the end, what the
    previews were made from and the frame go (the previews themselves are
    disposed by the entry's teardown, `placedPreviews`).
  - `inVisit()` - the frame exists (the refusal re-judge reads it).
  - `placeEarlier(frames)` (code book plan M5b) - one frame per code this
    visit sighted with an accepted correction (`EarlierCodeFrame`: its
    corrected alignment and stored geo), under the world group with the
    alignment's inverse. Each earlier object is drawn in the frame of the
    code nearest it horizontally (`horizontalM`, no reach limit: with one
    code every object stays in its frame, as before); with none, from geo
    in the plain frame at the scene root. A code MEASURED in this visit is
    a plain anchor: its nearest objects are drawn from geo (M5b review #2).
    A changed assignment MOVES the rendered object into its new frame -
    never a new render (M5b review #3: a re-render blinked every object
    and decoded every hosted photo again); a preview still rendering is
    attached to its frame when it lands. A code no longer listed loses its
    frame, after its objects moved out; frames are removed through the
    node they were added to.
  - `drawnThrough(geo)` - the alignment an item standing at `geo` is drawn
    through now: that of the code whose frame it hangs in; null in the plain
    frame. The plain frame is the visit's own alignment and not the settle's
    choice: that one may correct through a code whose frame the item does not
    hang in (yet). What a finger's edit of the item starts from
    (`ar-edit/ar-item.ts`), so that nothing jumps when it is taken.
  - `tick(nowMs)` - an item turned in this visit follows its stored place;
    then one frame of every drawn world part that takes one,
    through `tickEachWorldPart` (`world-part.ts`, the visitor's own frame
    builder): the viewer camera, its lens over `viewHeightPx()`, the
    selection. Called from `creator-setup.ts`'s `tickStations`, which the
    page runs from its camera frame (`onFrame`) only. No camera, a
    visitor, or no part: nothing. A part with no parent (a failed load took
    it out) is skipped.
  - `keepFinishedPhoto(id, blob)`, `reset()` - a finished photo's bytes,
    kept until the tour closes; `reset` disposes every preview and forgets
    them.

## Invariants & assumptions

- **Every free kind is drawn, as the desktop editor draws it.** A preview
  draws one authoring object (`TourObject`) through `renderTourObjects`
  with the world door in the edit mode (`worldEnv("edit", ...)`): a pin
  as the visitor's head on a stem, a sign, an edge hint, a ground arrow,
  a model (read by `seams.loadGlbModel`), a framed, cut-out or viewpoint
  picture, a video (still and silent), a sound (its icon and range ring,
  silent) and a character (his figure; the bubble while selected). A
  plane picture stays the photo plane (this device's bytes first); a long
  text gets its reading stand or reading sign. A tap selects any of them
  by the unchanged pick on the preview's root; a delete in the AR list
  disposes the preview and so its parts. Stories and quizzes are not free
  items and are not drawn here.
- **The door's files:** the tour's assets (`tourDocument.manifest()`) plus
  the object's own picture asset; the object's own picture is read from
  this device's bytes first (a picture placed here is in no zip yet),
  every other file through the session (`loadContentEntry`). A file the
  tour lacks rejects, and the part takes itself out (`ready`).
- **The parts that take a frame** are kept in a side table by object id
  (three.js objects, outside the store), dropped with their preview (a
  stale key, a delete, a clear, a visit's end, a tour's close). `tick`
  walks one live set, no copy per frame; the visitor's per-frame tick
  (`tickWorldParts`) frames only parts under a station's content group,
  so a preview is never framed twice.
- **Where a preview goes:** an object placed or moved
  in THIS visit is rigid in AR, under the world group at its odometry pose;
  anything else has only its geo and is placed from it in the earlier
  visits' frame (the scene root outside a visit).
- **An item this visit only turned is drawn with the room's turn at its
  geo's place** (`visit-drawn-pose.ts`): what its placement says, and what
  the visit's end makes of it. No one frame has both, so it hangs under the
  world group with its turn, and its root is shifted there to where its geo
  lies now (`followPlaces`): at each `sync`, `placeEarlier` and `tick`, a
  shift and never a new render. So a code seen after the turn still puts the
  item where the code says. Rejected: held rigid at the spot of the turn it
  would ignore that code, and drawn from its geo alone it would turn away
  from the wall with every new fix. Whoever moves such a root (a drag that
  shows the item under the finger) has to hold it against `tick`.
- **An item of a station is drawn in its station's frame** (`stationOf`):
  an item whose station the open tour holds goes through
  `renderStationBlocks`, as the visitor draws it: the station's group at
  its geo pose, the item at its pose in it (`localPoseOf`), its folders'
  scale (`tourFreeEntries`). A world part reads its parent as its
  station's frame (a viewpoint, the point an arrow or pin aims at, the
  ground under a framed picture or a video); drawn at its own pose in the
  GPS-world frame, where up is the altitude, a viewpoint picture of a
  station at 400 m hung 400 m underground. The station's group is the
  root `attach` moves into a code's frame, as the plain root was: both
  stand in the same GPS-world frame, so no frame is applied twice. The
  document seats every item in a station as it takes it, so an item whose
  station the open tour does not hold is only a fallback: it is drawn at its
  own pose (`renderTourObjects`).
- **A rigid item brings its station's frame along** (`frameUnder`): the
  station's group hangs under the AR world group where the item lands
  exactly on its placement, which is the placement after the inverse of the
  item's pose in its station (`frameAt` of `renderStationBlocks`). So a
  Move changes the item's place and nothing else: its folders' scale, the
  point a sign or an arrow aims at and a stand-here video's viewpoint stay.
  Two limits, both of the display only (the first holds for an item this
  visit only turned as well: its station's frame turns with it). After a failed Finish the frame of
  an item that keeps its compass heading stays turned as it was drawn
  through the alignment of the tap, until the visit ends. And the frame of a
  Move that waits for the draft question hangs at the old pose until the
  Move lands.
- **The preview key** adds the station's place and the folders' scale: for
  an item drawn from geo the station's geo, for a rigid one its own pose in
  the station, so a settle that corrects its geo hangs the frame anew.
- **Incremental, by id** (`previewKey`: the whole object - any field may
  be part of its look now that every kind is drawn, a view, a size, a
  clip - and the local pose when rigid): a preview whose object changed
  look or pose is replaced or moved (see below), one
  whose object is gone is disposed, the rest are left alone, so each
  placement decodes only its own photo and two placements cannot race each
  other's disposal. A render that lands after its visit ended, or after its
  object changed, is disposed; a throwing label or plane forgets its key so
  a later sync retries.
- **A model of which only the pose changed is moved, not drawn anew**
  (`moveDrawing`): its place, height, heading or its station's place. No file
  is read, which for a model of 10 MB holds the main thread for a noticeable
  moment, and which fails where the connection is gone. The same drawing is put
  where a new one would stand, in the frame it belongs to, whatever a finger
  did to its root.
  - Everything else draws it anew (`lookOf`: any other field, how deep it stands in
    the ground, its folders' scale, another station), and so does a pose that
    changes while a drawing of it is still on its way.
  - Models only: their files are the large ones, and in the edit mode they read
    nothing from their station's frame. Every other kind is drawn anew.
- **An edit does not make an item blink:** the old drawing stays, alive and
  tappable, until the new one's files are read; the new one waits hidden and
  belongs to this module until then (`arriving`), which frees it when the
  item changes again or goes, and when the visit or the tour ends. A drawing
  a finger left at its new place (`ar-edit/ar-held-item.ts`) thus stands
  there until it is replaced. A new drawing that fails takes the old one
  away: the item is said to be missing, so it must not stand there as it
  was.
- **A photo's bytes:** this device's first (the placement's blob, or the
  bytes a Finish kept), else the hosted zip's through the session
  (`loadContentEntry`), decoded under the tour pixel cap
  (`TOUR_MAX_IMAGE_PIXELS`, tour kit K4 review R2). A Finish takes a photo
  out of the page's entries while the hosted zip lacks its bytes until the
  upload, which is why it hands them here.
- **A preview from geo waits for the zero** (M2c review #4): on the
  first visit of a page load (a restored draft) the zero arrives with the
  first GPS fix, after `beginAuthorVisit` ran. `sync` notes that it
  found no zero, and the store subscription syncs again once the zero is
  there; the note is cleared at the visit's end.

## Tests

- `creator-previews.test.ts` - which bytes a photo preview is decoded
  from (the kept ones, else the zip's; forgotten on a tour close), with the
  decoder injected.
- `creator-previews.test.ts` "an item drawn anew": the old drawing stays
  and ticks until the new one has loaded, never both visible; a drawing
  that still loads is freed at a second edit, a delete, the visit's end and
  the tour's close; a delete and a failure take the old one away.
- `creator-previews.test.ts` "a model of which only the pose changed": no
  file is read for another place, height or heading, and it stays when its
  file can no longer be read; another file, size, view, depth, folder scale or
  a drawing on its way draws it anew; a matrix a finger left is let go; and as
  a property over edits between earlier, placed and turned, with and without
  a code or a station: it stands where a new drawing would.
- `creator-previews.test.ts` "every kind through the world door" (the door
  mocked at its boundary): every free kind drawn under its root by id;
  the edit mode, the page's model reader and this device's bytes first; a
  delete disposes and unmounts; `tick` hands the camera, lens, viewer and
  selection, skips a detached or deleted part, and ticks nothing without
  a camera or after the visit.
- `creator-previews.test.ts` "an item that cannot be shown is said": a
  photo that did not decode, a part whose `ready` rejects (said once) and
  a drawing that throws each reach `notShown` with their reason; a
  drawing that keeps throwing is said once over two syncs, and once
  though its place changes between them; one whose retry draws it leaves
  the list; two failed photos are both listed; `notShownNow` lists the
  item and forgets it once it is gone; a shown item, a render of
  an ended visit and a drawing that threw after the visit ended say
  nothing; `notShownNote` for one item and for two and three (the newest
  named, the rest counted). Composed: `authoring-settle.test.ts` "an item
  whose preview fails is said in the object list's note" (the page's
  wiring, a pin that cannot be drawn).
- `creator-previews.test.ts` "a hosted item is drawn in its station's
  frame": each part gets the visitor's block and parent frame
  (`renderTourStation` as the oracle), a viewpoint 1.6 m above the
  station's ground at 400 m, a folder's scale of 2; a real ray
  (`pickObject`) hits a drawn model's preview and misses an empty root.
- `creator-previews.test.ts` "a hosted item moved in this visit": the size
  in a folder of scale 2, the point a moved sign, ground arrow and pin aims
  at, a moved stand-here video's viewpoint, the frame hung anew after a
  settle; and as a property over every view the world shows, station and
  alignment turns, folder scales and spots: a Move changes the drawn place
  only.
- e2e `object-editing.spec.js` "in AR the creator sees the pin, pictures,
  model and characters drawn...": the blocks tour's free items (a pin, two
  plane pictures, a model, two characters) in the AR scene, a tap selects
  the model, Delete takes it out, the strip's Undo brings it back. The
  other kinds and views are covered by the unit tests above.
- Composed: `creator-finish.test.ts` "a finished photo keeps its bytes for
  its preview" (the Finish's hand-over), `authoring-settle.test.ts` (rigid
  previews, the earlier visits' frame, an item turned at its geo through
  changing alignments and a code seen later, the wait for the zero), and the
  e2e authoring specs.
- The sampled mutants of the region "previews"
  (`scripts/fixtures/creator-setup.mutants.json`) are killed.
