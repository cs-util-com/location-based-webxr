# ar-pose-write.ts

## Purpose

The one writer of an item's pose from AR. Everything that moves, turns or
lifts an item in a visit, and the first placement of a pin, asks it for the
pose to write, so the geo the tour stores and the odometry placement the
visit's settle rebuilds that geo from are always two views of one pose.

## Public API

- `ArPoseChange` - `{ to: { position } }` (a move, odometry-NUE),
  `{ turnDeg }` (about up, clockwise seen from above, as a heading counts)
  or `{ liftM }`.
- `writeArPose(input): ArPoseWrite | null` - pure. `input` is what the
  settle knows now (`SettleAlignmentInput`, `visit-settle.ts`), the `object`,
  its `placement` (of any visit, or none) and the `change`.
  - `object` - the item with its new geo, else unchanged.
  - `placement` - the item's placement from now on; null when it has none
    in this visit and the change gave it none.
  - `choice` - the settle's choice the geo went through (its basis, the
    alignment, a refused correction); null when the geo was changed
    directly.
  - Null, nothing to write: a view the world does not show, a turn of an item
    whose turn does not show (`placement-rows.ts` decides both: `posed` and
    `turnsWithPose`), a turn
    or lift by no finite number, and no alignment or zero for a pose that
    needs one.

## Invariants & assumptions

- **What is written is what the settle would make of it.** The geo comes
  from `planMove`, the settle of one object, through the settle's own
  choice of alignment: with a stored code in view that is the corrected one,
  not the session's. Composed through the session's alignment the item would
  jump by the correction when the visit ends.
- **A move gives the item a placement of this visit** and keeps its facing.
  One that faces the room of this visit keeps its odometry rotation; any
  other keeps its geo's heading (`facing: "geo"`), drawn meanwhile through
  the choice's alignment.
  The view does not matter: an item whose turn does not show keeps its
  heading too, for the view it may be switched to, and its placement is
  drawn with that heading, so the station's frame hung from it
  (`creator-previews.ts`) is turned as the station is.
- **A turn makes the facing the room's**: the creator set it against what
  stands around it, so a later correction turns it with the room.
- **A Move leaves a viewpoint and an aim point where they are**
  (`station-points.ts`), a stand-here video's footprints too: the format
  makes them a property of the place, the desktop's move leaves them, and
  AR has no way to set one again, so one taken along would overwrite a spot
  somebody measured. The first placement in a visit notes whether the item
  had one (`pointsStay`), for the settle.
- **Known limit: `pointsStay` is decided once per visit**, so a viewpoint
  made after an item's first Move of a visit can get the wrong correction.
  An item that had one before keeps the first Move's answer, and its new
  viewpoint is left uncorrected. One made between two Moves is corrected
  from the later Move's moment, not from its own. Nothing reaches this
  today: the AR inspector edits can make a first viewpoint
  (`ar-edit/ar-edit-commands.ts`), but no page has them yet. One that
  gets them has to decide it anew.
- **An item with no placement in this visit stands at its geo**, so a turn
  or a lift changes that geo (`geo-pose-rules.ts`) and it still has none:
  the settle leaves it alone.
- No kind or view is named here. Whether one turns or stands in the world is
  a placement row's to say.

## Examples

```ts
const written = writeArPose({
  ...settleInputs(),
  object,
  placement,
  change: { to: { position: reticle } },
});
if (written !== null) doc.move(written.object, what, written.placement);
```

## Tests

- `ar-pose-write.property.test.ts` - over every kind and view, alignments 0
  to 180 degrees apart, items 0.5 to 50 m out, with and without a stored
  code: the written geo equals the settle's of the written placement bit for
  bit; a move lands where the code says and faces as before; a turn turns
  what the creator sees by exactly that much; a lift changes the height
  only; the refusals. It catches the session's own alignment used in the
  place of the settle's.
- `authoring-settle.test.ts` - a placed pin and a moved sign keep their
  heading through a code seen later or out of reach, a photo turns with the
  room.
