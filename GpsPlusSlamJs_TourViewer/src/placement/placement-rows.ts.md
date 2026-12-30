# `placement/placement-rows.ts` - what placing means per kind and view

## Purpose

One table that says, for every view of every block kind (and for a plain
folder and a station), what the 3D editor's handles do with it:

- `posed` - the drawing reads the pose. False for `card`: the file keeps
  the pose, but nothing in the world shows it, so the block gets no
  handles.
- `turns` - turning it shows. False for what faces the camera or the
  viewer (a sound's icon and circle, a reading sign's
  plate): no turn knob, and turning keys do nothing.
- `lifts` - its height is its own. False for a station, whose height is
  the ground's.
- `linedUp` - with a viewpoint, what shows stands where the viewpoint says,
  not at the pose (the viewpoint pictures); without one the view draws as a
  plane at its pose, turn included. A stand-here video is none: its
  projection hangs at its pose.
- `extent` - what its dots change (absent: no dots). Three meanings,
  never mixed: `size` (a real size of the drawing, which scales with it:
  a model's `sizeM`, a picture's `widthM`), `reach` (a distance that is
  no scale of the drawing: a station's `foundRadiusM`) and `factor` (a
  uniform scale of a whole frame: a folder's `scale`). Its optional
  `slider` is the inspector's track beside the typed value (a video's
  width: 0.3-6 m, step 0.05 m; `extent-slider.ts`).

The rows are per VIEW, not per kind, because a block may stand in the
world in one view and be a card in another (a video: a screen, a cutout,
a porthole, a window or a stand-here projection free, a card in a story).

## Public API

- `ExtentSpec` - `{ kind: "size" | "reach" | "factor", field, label, meaning, min, max }`,
  or `{ kind: "scale", ..., ring: { baseM, perM } }` (`LinearRing`): the one
  scale a drawing's parts follow along their own curves, whose ring is
  linear in it (a ground arrow's `readAtM`; its drawing does not double at
  twice the value, so it is no `size`)
  (`meaning`: what the value is in the creator's words, the inspector's
  note under a size field).
  `min` and `max` are inclusive; metres for `size` and `reach`, a ratio for
  `factor`.
- `ViewPlacement` - `{ posed, turns, lifts, onGround?, middle?, leastTopM?, linedUp?, extent?, bends? }`;
  `onGround`: what shows lies or stands on the ground wherever the pose is (a
  sound, an edge hint, a ground arrow, a cut-out video), so a finger in AR
  does not push it in; `middle`: its pose is the middle of what shows (a
  picture that turns, a video), so it stands on the ground lifted by its lower
  part; `leastTopM`: how high over its pose it reaches at
  least, so that an item in the ground is raised when it is switched to a lower
  view (a stand 1.78 m, a sign 0.99 m: its board's lower edge, for how high the
  board is depends on its text); `bends`: a
  knob behind the start sets the block's `bendDeg` (a ground arrow).
- `writesBlockNumber(spec)` - whether the dots write a number on the block
  itself (`size` or `scale`): the one test the session's `setExtent` and the
  document's `blockNumberSet` share.
- `BLOCK_PLACEMENT` - the block table, `satisfies` one row for every view in
  `TOUR_KINDS[kind].views`: a view joining the format is a compile error
  until it gets a row.
- `CONTAINER_PLACEMENT` - every plain folder: posed, turning, lifting, a
  `factor` extent on `scale` from 0.1 to 10.
- `STATION_PLACEMENT` - a station: posed, turning, not lifting, a `reach`
  extent on `foundRadiusM` from 2 to 300 m.
- `blockPlacement(kind, view)` - the row, or null for a kind or view the
  table does not know (an own property check: `toString` is no view).
- `extentOf(row, holder)` - the row's dots with the value `holder` (a block, a
  station) carries (`PlaceExtent`); null with no dots, or for a value that is
  missing or no finite number.
- `movesWithPose(item)` - a new place of the item shows: its row is `posed`,
  and it is not lined up from a viewpoint it has. AR offers a Move only then
  (`object-list.ts`, `object-editing.ts`).
- `turnsWithPose(item)` - the item's own turn shows: its row `turns`, or it
  is a `linedUp` view without a viewpoint. What writes a pose
  (`ar-pose-write.ts`, `visit-settle.ts`) asks this and not `turns`, or a
  Move would lose the heading of such a picture. The editor's turn knob
  follows the row alone.

## The rows

- `shortText`: `pin` posed and turning (like a sign it keeps its pose's turn unless its `orientation` turns it to the visitor); `card` poseless.
- `longText`: `lectern` posed, turning (the stand keeps its turn about up);
  `reading` posed, facing (the plate turns to the viewer); `card` poseless.
- `picture`: `plane`, `framed` and `cutout` posed, turning, `size` on `widthM`
  (`TOUR_PICTURE_MIN_WIDTH_M` to `TOUR_PICTURE_MAX_WIDTH_M`); the viewpoint
  views (`thenNow`, `sharpen`, `viewer`, `finder`, `window`) posed, not
  turning, no dots: their look stands in the station's frame, lined up from
  the viewpoint and sized by its lens and depth, so the pose's turn and the
  width change nothing on screen (the handle stays at the pose; the
  viewpoint is typed in the inspector, `editor/kind-panels/picture-panel.ts`);
  `card` poseless.
- `video`: `screen`, `cutout`, `porthole`, `window` and `standHere`
  posed, turning, `size` on `widthM` (the picture's bounds); a
  stand-here's handle is its projection's pose, its viewpoint typed in
  the inspector; `card` poseless.
- `audio`: `spot` and `zone` posed, facing, no dots (a sound's reach is
  set in the inspector); `card` poseless.
- `model`: every world view posed, turning, `size` on `sizeM`
  (`TOUR_MODEL_MIN_SIZE_M` to `TOUR_MODEL_MAX_SIZE_M`); `card` poseless.
- `character`: every figure view posed; the flat-figure views (bubble,
  speak, two-stations, portrait) facing (he faces the camera fully, so a
  turn shows nothing: no knob, no Heading field), the pop-up turning (the
  stage set keeps his facing);
  `card` poseless.
- Every posed block lifts.

## Invariants

- A row is a fact about the editor's drawing, and the contract test
  holds it there: a posed view is drawn; a turning view's drawing changes
  with its heading and a facing one's does not; a `size` doubles the
  drawing when doubled.
- A placeable has at most one extent.
- No behaviour lives here: no hooks, no per-kind preview.

## Tests

- `placement.contract.test.ts` - the rows against the format (every
  view, a literal table of every row, `card` exactly poseless, the
  bounds equal to the format's constants) and against the editor's
  drawing through the stations layer and the page's world door (drawn,
  turning at 45, 90 and 135 degrees, a size doubled over its range, set
  through the row's own `extent.field`).
- `placement-consumers.contract.test.ts` - the inspector against `turns`:
  every posed (kind, view) shows a Heading field and writes a typed
  heading as a turn exactly when its row turns.
- `list-rows.contract.test.ts` - every item of a document holding every
  (kind, view), free, in nested plain folders and in a story, has exactly
  one row in the tree, and every free one exactly one in the object list.

## Short text views

`sign` and `pin` turn (their heading is the creator's, a turning gizmo); `edgeHint` faces the camera.
`ground` turns, bends, and its dots set `readAtM` as a `scale` (1 to 40,
the format's bounds) on the ring `GROUND.ringA` + `GROUND.ringB` per unit
(0.75 m at 6), the drawing's own constants. A ground arrow with no
`readAtM` written has no dots (its scale then comes from its target's
distance, which the row cannot read); the dock's number field sets one.
