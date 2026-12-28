# content-placement.ts

## Purpose

Placed content (guided-setup plan M4, DEC-N7/N9): the pure half that turns
what the creator did in AR into `tour.json` records, and the rendering that
the creator's live preview and the visitor's session share.

## Public API

- `drawnKindOf(block, view)` - what `block` is drawn as in `view`: a long
  text's `reading` and a visitor's `captions` both give `reading` (the
  reading sign), `lectern` gives `lectern`, a picture's `plane` and its
  viewpoint views without a viewpoint give `plane` (the format reads
  those as a plane); any other view is its own
  name. What `viewer-placement.ts` compares to tell whether a changed
  view changes anything drawn.
- `newObjectId(random?)` - 12 base-36 characters; the manifest id and the
  content file's stem.
- `standingGeo(worldNuePosition, zero): QrGeoPose | null` - the pose of an
  item standing at a spot of the GPS world without a turn; null without a
  zero or where it cannot be minted. What an item of any kind placed at the
  ring starts from, a pin (`mintPin`) among them.
- `mintPin({ id, label, description?, worldNuePosition, zero, nowIso }): TourPin | null` -
  a short text in its `pin` view, `label` its caption and `description`
  its description (left out when absent or empty: the reader refuses a
  blank optional text), from the reticle's GPS-world NUE position
  (identity rotation). Null without a zero. The caller checks both texts'
  caps (`pin-text.ts`).
- `mintPhoto({ id, cameraPose, alignmentMatrix, zero, imageWidth,
imageHeight, nowIso }): TourPicture | null` - the camera's RAW odometry pose
  composed through `alignment · WEBXR_TO_NUE · pose` (`qrWorldPoseFromOdom`)
  then minted: a picture in its `plane` view, `CAPTURED_PICTURE_WIDTH_M` (module-internal)
  (1 m, the photo plane's own width) wide, whose `image` is its own id and
  whose inline `imageAsset` is the new file, `content/<id>.jpg` at the
  frame's pixel size. Null without an alignment or a zero.
- `objectPoseNue(geo, zero)` - an object's position and rotation in a
  session's NUE frame; a heading-only pose (hand-edited `tour.json`) keeps
  its facing through `rotationFromHeading` (the framework's -heading about
  Up convention) instead of facing East.
- `rotationFromHeading(headingDeg)` - that quaternion.
- `uprightTurn(rotation, out?)` - a reading stand's turn from its pose's
  `[x, y, z, w]`: the turn about up only (YXZ yaw), pitch and roll
  dropped, written into `out` (a new `Quaternion` when absent). The one
  rule every page that turns a stand uses: the renderer here and the 3D
  editor's drag preview (`editor3d-stations.ts`), so a drag or a
  cancelled one never tilts a stand.
- `renderTourObjects(objects, { scene, zero, poseOf?, makeLabel, loadPhotoTexture, makeLectern?, makeReadingSign?, worldPart? })`
  builds ONE `Group` and adds it to the scene only after the last photo
  decoded (photos decode one at a time - memory), so a session ending
  mid-run owns no stray labels; `dispose` removes the group.
  Details:
  Promise<RenderedTourObjects>` - by the same view rules as a station's blocks (`drawnByView`): a short text in its `pin`view as a label object (a sign, an edge hint or a ground arrow is the world door's: without a door it is left out quietly). With a door (`worldPart`, one field the station renderer shares) an object goes to it exactly as its block (`tourObjectBlock`at the local origin) would at a station: a pin as its head on a stem and every view no drawing here has, placed at the object's pose with its id in`userData.objectId`; the creator's AR previews (`creator-previews.ts`) pass the door in the edit mode for an item placed in this visit or held by no station (a hosted item goes through `renderStationBlocks` in its station's frame, as the visitor draws it), the visitor's other callers pass none and keep pins as labels;
a picture in its`plane` view, or in a viewpoint view without its viewpoint, as a capture plane (`placeCapturedImagePlanes`, from each
picture's inline `imageAsset`; a framed print, a cut-out or a picture lined up from its viewpoint is the world door's, so it is left out quietly), all under the given parent in the session's NUE; a picture whose
texture fails is skipped and named in `skipped`; a placed 3D model
here (a world-view object, the creator's previews) is not drawn - it never
reaches the photo loader and
is left out quietly, NOT named in `skipped`("could not load" would claim a
download failed; a lenient read leaves out what it cannot show the same
way). The visitor's models are drawn by `renderTourStation` (below);`dispose()`removes and
frees everything.`root` is the one group every rendered object hangs
under - what a tap in AR is cast against to name the object
(`object-pick.ts`, authoring plan 2026-09-28-0953 M4).
- `renderTourStation(station, { scene, zero, assets, makeLabel, loadPhotoTexture, alive?, makeLectern?, makeReadingSign?, worldPart? })
-> Promise<RenderedTourObjects>` - the visitor's playback of ONE station
  (one call per station, so each station is drawn and freed on its own,
  `station-content.ts`): a `Group` at the station's geo pose in the
  session's NUE (`objectPoseNue`), its free blocks (`tourFreeBlocks`: the
  blocks outside its stories) as children at their LOCAL poses
  (`[north, up, east]` and a rotation relative to the station), added to
  `scene` once every picture decoded; `root` is that group. A `pin` short
  text is the world door's (its head on a stem, `kinds/short-text/pin.ts`)
  where the page passes one, and the plain label where not, so it never
  vanishes; a `plane` picture (and one in a viewpoint view without a
  viewpoint) a photo plane (as wide as its
  `widthM`; a 1 m picture is drawn as it always was) whose file is the
  tour's asset of its `image` (from `assets`; a picture whose asset the
  tour lacks is named in `skipped`, as one whose file fails). A placed
  model is a world part like any other kind's (below): its row's
  `kinds/model/world.ts` `modelWorld` loads its file through the env,
  scales it to its `sizeM` and mounts its view. The renderer places the
  part at once and never awaits its `ready`, so a model file holds back
  none of the station's other blocks; a rejection (an asset the tour lacks,
  a file that fails) later disposes and unmounts the part, takes it out
  of the group and the `count`, and names the block in `skipped` (the
  result's array, read again by `station-content.ts` `shown()`). A
  station freed first frees the part with it, and the late rejection
  changes nothing. The rejection is handled from the moment the part is
  placed (`dropFailed`), so one that arrives while later blocks still
  decode, or after a construction that threw, is never unhandled; a part
  whose free throws there still leaves the station, quietly. A long text in the `reading` view is drawn the same
  way by the page's optional `makeReadingSign(block)` (`reading-sign.ts`
  `mountReadingSign`), and left out quietly without it. A long text in
  the `lectern` view is drawn by the
  page's optional `makeLectern(block)` (`lectern-view.ts` `mountLectern`,
  the visitor's), at the block's local position and its turn about up
  only (`uprightTurn`: a pitch or roll is dropped, as the prototype's
  stand keeps only its turn), added after the pictures and
  disposed with them (the 3D editor passes it too); without the builder
  (the creator's previews, the unit tests) it is left out. The station's group is added to `scene` once every picture decoded. A station's story blocks are the
  story's, never drawn here. Any other block (a free video or sound, a kind with no drawing here) is asked of the page's world door, `worldPart` (the visitor's: its kind's row, `play-kinds.ts` `worldPartOf`), and the `WorldPart` it gives (`world-part.ts`) is placed at the block's pose, mounted in the one world-part set, and disposed and then unmounted with the station (in that order: a part that frees itself only while still mounted, as the stand and the sign do, still frees everything; a free that throws - a part, a stand, a view, a label - still leaves everything else freed and every part unmounted, and the first throw then reaches the caller); without the door, or when it answers null, nothing stands there (no look exists yet, and a stand-in would be a marker nobody chose). The part takes the block's pose rotation as it stands, pitch and roll included (only the stand and the sign are set upright); where its front, local +Z, then points depends on which convention wrote that rotation (`world-part.ts.md`, Axes). In play a free character is the page's free host's (`free-items.ts`), never this renderer's (his row answers null); in the editor his row's part stands his look (`kinds/character/world.ts`). A station without free blocks gives an empty
  one. The
  same rendering (`renderContent`) as `renderTourObjects`, so labels,
  photo planes, `skipped` and `dispose` behave the same. `alive()`
  turning false stops the decode loop: no further photo is decoded, and the
  caller disposes what came back. A throw part-way (a label or plane
  constructor) frees everything made so far, then goes on (the caller gets
  the rejection and nothing to dispose); a free that throws there is not
  what the caller is told - the construction error is.
- Every rendered pin (its label or its part) and photo's plane carries its object's id in
  `userData.objectId`, so a pointer over the 3D editor can say which item
  it is over (`editor3d-stations.ts`, `pick`).

## Invariants & assumptions

- **Frames.** The reticle's world position under the aligned world group is
  already GPS-world NUE (the framework's `startHitTestReticle` contract).
  The camera pose is raw WebXR/odometry, so it takes the LEADING basis
  form; the trailing form is for replayed state, and mixing them is the 90°
  yaw bug the geo-join review caught. Pinned by bearing in the tests.
- GPS-world `y` IS absolute altitude (the stack's convention); the records
  carry it as `geo.alt`.
- Rendering is in the session's NUE into the `scene` handed in, like the
  photo planes: the scene root, or a station's group, which in an AR visit
  is a deferred anchor under the AR world group whose matrix cancels the
  alignment, so NUE stays right inside it (`station-content.ts`) - unless the caller passes `poseOf`, a pose per object in the
  frame of the `scene` it hands in. The creator's previews of the running
  AR visit use it to sit under the AR world group at their odometry pose,
  so they stay rigid while GPS re-solves (authoring plan 2026-09-28-0953
  §3.2, M2c); a geo-derived pose under the world group would apply the
  alignment twice; `makeLabel` and `loadPhotoTexture` are injected because node has
  no canvas and the photo bytes live in different places for the creator
  (a Blob in memory) and the visitor (an archive entry).

- **A station's frame against the session's.** A station's group stands
  in the session's tangent plane, its free blocks in the station's own. The two
  differ by the Earth's curvature between the session's zero and the
  station. Measured: 0 at the zero, 0.7 mm at 100 m, 6.9 mm at 1 km,
  3.4 cm at 5 km, growing linearly. The test asserts 1 mm + 12 mm per km
  of the zero's distance and the turn within 0.001 degrees. A visitor's
  zero is their first GPS fix, normally within a few hundred metres of a
  station.

## Examples

```ts
const pin = mintPin({
  id: newObjectId(),
  label,
  worldNuePosition,
  zero,
  nowIso,
});
const preview = await renderTourObjects(objects, {
  scene,
  zero,
  makeLabel,
  loadPhotoTexture,
});
```

## Tests

`viewer-content-alignment.test.ts` (authoring plan M2d, decision D10a) -
through the real call site (`viewer-placement.ts`) and the real QR
controller: the pin is rendered on the first voted lock, at the scene root
(not under the odometry group or an anchor), with that lock's votes already
in the store, and is never re-placed while the scan's votes move it in the
visitor's view. At B = 8 m the hard trim makes the result exact (the case
pins that the whole correction arrives, not an accuracy); at B = 3 m over a
longer walk the pin shows the alignment's GPS/vote compromise (between 5 mm
and 0.1 m, measured 24 mm).

`content-placement.test.ts` "renderTourObjects with a world door" - which items the door is asked for, at the object's pose under its id, mounted and unmounted; every kind in every free view (and `captions`), with and without a viewpoint, drawn by the format's rule written in the test (property over `TOUR_FREE_BLOCK_VIEWS`); without a door only labels and planes.

`content-placement.test.ts` - the pin round trip (mint → NUE) as a property
over positions; the photo's frame direction pinned by bearing against the
framework's basis constant; refusals without zero/alignment; the id shape
(property); rendering with a fake scene: counts, a skipped photo, a placed
model left out quietly (the photo loader never asked, no "could not
load" in the status segment), a station's placed model drawn through the world door at its
`sizeM` by `modelScale`, its part at its local pose, a failed one in
`skipped`, its geometry freed with the station, none drawn without a
door, the other blocks shown while a model still loads and a model that
fails later taken away once (and not at all after the station went), an early rejection handled while a later photo decodes, after a throw part-way and when its free throws, a model in every world view at the same shared scale with its
view's handle and its own material back and freed on disposal, disposal, what a throw part-way frees (the
decoded photo and the label made so far), a throwing stand leaving no
part mounted, the construction error kept over a throwing part dispose,
and a
caller's own pose and frame (`poseOf`) for pins and photos. For
`renderTourStation`: the group structure (the station's group, its free
blocks as its children, each tagged with its block's id; its story blocks
not drawn; a picture's file read from the tour's assets), no further decode once `alive()` is false, and the
property that the local poses
taken from the settled geo reproduce each object's direct AR pose within
the stated bound, swept over zero distances of 0, 100, 1000 and 5000 m.

## Given blocks (B2b)

- `renderStationBlocks(station, blocks, deps)`: `blocks` of the station
  drawn as `renderTourStation` draws its free blocks (a group at the
  station's geo pose, each block at its local pose). `renderTourStation`
  is `renderStationBlocks(station, tourFreeBlocks(station), deps)`. The
  visitor draws each reached story world block this way, one part per
  block.
- Tests: `content-placement.test.ts` "draws exactly the given blocks of a
  station, in its frame".

## A station's frame somewhere else (`frameAt`)

`TourStationRendererDeps.frameAt`, optional: where the station's group
stands in `scene`'s own frame, in place of its geo's. The creator's preview
of an item moved in this visit hangs it under the AR world group, where the
item lands on its placement (`creator-previews.ts`, which holds its tests).

## A visitor's view (`viewOf`)

- `TourStationRendererDeps.viewOf(block)`, optional: the view a block is
  drawn in, in place of its own. The visitor's page passes `shownView`
  (`visitor-prefs.ts`), so a long text the creator stands as a reading
  sign draws as a lectern for a visitor who chose it. The pose, the id and
  everything else stay the block's; without `viewOf` (the creator, the 3D
  editor) every block draws in its own view.
- A long text stands in the world in `lectern`, `reading` and `captions`
  (`LONG_TEXT_WORLD_VIEWS`). `captions` is a visitor's view only (by
  `viewOf`): its world part is the reading sign, and the box itself is
  the page's (`narration-box.ts`). Any other view draws nothing.
- Tests: `content-placement.test.ts` "draws a block in the view viewOf
  names, at the same pose".
