# ar-pose-write.ts

## Purpose

The one writer of an item's pose from AR. Everything that moves, turns or
lifts an item in a visit, and the first placement of a pin, asks it for the
pose to write, so the geo the tour stores and the odometry placement the
visit's settle rebuilds that geo from are always two views of one pose.

## Public API

- `ArPoseChange` - `{ to: { position } }` (a move, odometry-NUE),
  `{ turnDeg }` (about up, clockwise seen from above, as a heading counts)
  or `{ liftM, groundM? }`. `groundM`: how high over its new pose the ground
  stands that the item is in from now on, null or absent for none. A move and a turn keep the
  item's own.
- `writeArPose(input): ArPoseWrite | null` - pure. `input` is what the
  settle knows now (`SettleAlignmentInput`, `visit-settle.ts`), the `object`,
  its `placement` (of any visit, or none), `drawnThrough` (the code's frame
  it hangs in, `visit-drawn-pose.ts`), `odometryFrame` (the count of the
  odometry's origin moves) and the `change`.
  - `object` - the item with its new geo, else unchanged.
  - `placement` - the item's placement from now on; null when the change is
    one of the geo alone, and the item keeps the placement it has, if any.
  - `unplaced` - true when that placement goes instead: its heading is no
    longer the item's.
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
  the code's frame it hung in (`drawnThrough`), so its drawn heading does not
  jump as the finger lets go; else through the choice's alignment.
  The view does not matter: an item whose turn does not show keeps its
  heading too, for the view it may be switched to, and its placement is
  drawn with that heading, so the station's frame hung from it
  (`creator-previews.ts`) is turned as the station is.
- **An item once drawn in a code's frame keeps that drawn heading through
  every later Move of the visit** (`hungTurnIn` on its placement). Two codes
  disagree by some degrees, so taken anew beside another code the turn would
  jump under the finger, and back on the way back. The stored heading is the
  same either way. It ends with the odometry frame: after a tracking reset a
  turn drawn before it says nothing, and the next Move takes it anew.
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
  - It is decided as the edit is made, not when it lands. A Move that waits
    for the draft question lands later, and the answer still holds then: every
    edit that could give the item a viewpoint is refused while that question
    is open (`refusedByDraft`, `draft-edit-gate.ts`). A finger's edit never
    waits.
- **An item that this visit gave no spot stands at its geo, and neither a
  turn nor a lift moves it.** Only a Move gives it a spot in the odometry.
  - **A turn is settled by its heading only.** It is made by eye against the
    room, and early in a visit the alignment can be off by tens of degrees:
    written as a difference of the geo's heading, a sign turned flush with
    its wall would stand crooked by that error for every visitor. So the item
    gets a placement with `facing: "room"` and `place: "geo"`: the settle
    takes the heading from it and leaves the place and the height, to the
    bit. From then on the item faces the room, as one turned after a Move.
    A Move after it keeps the heading and gives it a spot like any other.
  - **Except in a code's frame** (`drawnThrough`): what is drawn there is
    in the tour's own coordinates, corrected already. A turn there changes
    the geo by that much (`geo-pose-rules.ts`), and the settle leaves it
    alone: the item keeps the heading the creator saw as the finger let go,
    whichever code the visit is settled through. An item turned plainly
    before the code was seen is drawn in the code's frame with that heading;
    a later turn there writes the heading seen to the geo, and the placement
    goes (`unplaced`), so no settle turns it once more.
  - **A lift is a difference of the height, and is not corrected by the
    visit's height error.** That error, which can be metres, is in the drawn
    height before the lift and in the one after it, so it is not in the
    difference; what is left is the odometry's own drift over the seconds of
    the gesture. The stored height keeps the error it had. A settle of the
    height would put today's error in its place.
- **An item that faces by its compass and was never drawn in a code's frame
  keeps that heading when it is moved again**, even where the alignment turned meanwhile and it then turns
  against the room: a compass heading says nothing about the room, so
  nothing in the room can say how far to turn it, and the turn handle is the
  way to change it.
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
if (written === null) return;
if (written.placement === null && written.unplaced !== true) {
  doc.edit(written.object, what);
} else doc.move(written.object, what, written.placement);
```

## Tests

- `ar-pose-write.property.test.ts` - over every kind and view, alignments 0
  to 180 degrees apart, items 0.5 to 50 m out, with and without a stored
  code: the written geo equals the settle's of the written placement bit for
  bit; a move lands where the code says and faces as before; a turn turns
  what the creator sees by exactly that much; a lift changes the height
  only; a turn in a code's frame is the heading seen there, turned, and
  leaves no placement; an item at its geo stays there to the bit through a turn and through
  any alignment the visit ends with, its turn then the room's; the
  refusals. It catches the session's own alignment used in the
  place of the settle's.
- `authoring-settle.test.ts` - a placed pin and a moved sign keep their
  heading through a code seen later or out of reach, a photo turns with the
  room; an item turned in one code's frame keeps that heading through
  another, 2 to 30 degrees apart; an item drawn in one code's frame is drawn
  with the same heading through Moves beside another and back, over the same
  angles, and takes its turn anew after a tracking reset.
