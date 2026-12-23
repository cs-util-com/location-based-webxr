# gesture.ts

## Purpose

One drag of the gizmo, or one hold of the keys, from its start to its
end: what it shows meanwhile (`preview`) and the one edit it writes
(`edit`). Pure: the scene hands it the world it reads (`GestureWorld`) and
draws the preview; nothing here dispatches, so a drag's frames write
nothing to the store. It knows neither what a pose is made of nor what
kind of thing it moves: the caller's `PoseSpace` reads and changes the
poses, and its `GestureTarget` says whether the object turns, lifts, bends
or has dots, and within which bounds. So it serves any editor whose
objects have a place and a heading; the tour's side is `tour-gesture.ts`.

## Public API

- `PoseSpace<Pose>` - what a gesture needs of a pose:
  - `headingOf(pose)`, `turned(pose, deg)`, `lifted(pose, m)`,
    `nudged(pose, eastM, northM)` (keeps the height above the ground),
    `same(a, b)` (such a gesture writes nothing);
  - `startMove(pose)` -> `(to: WorldPoint) => Pose | null`: one move. It
    remembers the ground under the start once that is known, so terrain
    that refines during the drag does not shift the height; null while the
    ground at the start or at the goal has not loaded.
  - It has no "where does this pose stand": the gizmo's centre depends on
    the object, not on its pose alone (a tour's block stands over its
    ground, a station on its own point), so the target carries `centre`.
- `startGesture(handle, target, pressedAt, world, space)` -> `Gesture | null`;
  null when there is nothing to grab (no ground and no level plane under
  the pointer) or the handle is not the target's: a dot on a placeable
  without dots (a pin, a sound), the knob on one that does not turn (a
  pin's label, a sound), the middle or the knob of a locked one.
  - `move`: the target follows the SAMPLED ground under the pointer
    (`world.groundUnder`), offset by where it was grabbed, keeping its
    height above the ground (`startMove`); Shift snaps to half metres. A
    `not-loaded` miss, or a null from the move, waits and is
    tried again by `retry()` each frame; any other miss is dropped and the
    last spot stays.
  - `turn`: the heading follows the pointer's bearing round the centre on
    the level plane, whole degrees (15 with Shift).
  - `dot`: a reach (a station's found radius, `draggedRadiusM`) or a size
    or a factor (`draggedSizeM`), within the bounds of the target's
    extent; a group's (a folder's) factor within `groupScaleBounds`
    (0.2-5 by a drag, a factor beyond them kept as it was; the format
    itself accepts 0.1-10).
  - Methods `move(pointer, fine)`, `retry()`, `waiting()`, `preview()`,
    `edit()` (null when nothing changed: no empty undo step).
- `startKeyGesture(target, space)` -> `KeyGesture`: `press(key)` applies a
  nudge, a turn (only on what turns) or a lift (only on what lifts - a
  station stands on the ground) to
  the pose reached so far; `preview()`, `edit()` (null when the presses
  cancel out, or changed nothing).
- `poseLocked(target)`: the target's `locked`.
- `gizmoSubjectOf(target, now, centre, space, spanM?)` -> `GizmoSubject`: what
  the gizmo is drawn for, the target as a preview (or its rest) shows it;
  a group's with its members' reach (0 before they are drawn), which the
  scene measures from their drawings.
- Types `GroundUnder` (a point, or a miss: `not-loaded`, `below-start`,
  `out-of-reach`, `above`), `GestureWorld` (`groundUnder`, `planeUnder`),
  `GestureTarget<Pose, Ref>` (`ref`: how the caller names the object,
  handed back in the edit and never read; `pose`, `turns`, `lifts`,
  `extent` with its bounds, `bend` with its largest value, `locked`, a
  group's `members`, and the gizmo's `centre`), `GesturePreview<Pose>`
  (`pose`, and the dots' `value` or null), `Gesture`, `KeyGesture` (its
  `press` takes a nudge, turn or lift of `gizmo-maths.ts`).
- `GestureEdit<Pose, Ref>`: `{ kind: "pose", ref, pose }`, `{ kind:
"extent", ref, value }`, `{ kind: "bend", ref, deg }` or `{ kind:
"point", ref, at }`. The tour turns it into its `PlaceEdit`
  (`placeEditOf`).

## Invariants & assumptions

- It imports `gizmo-maths.ts` alone, nothing that knows latitude and
  longitude (held by `drag-maths-plain-pose.test.ts`).
- One gesture, at most one edit, which the page writes as one undo step
  (`applyPlaceEdit`).
- The ground under the target at the start may load after the press: a
  `PoseSpace` reads it at the first try that needs it.
- Over random hills with patchy unloaded ground a dragged item keeps its
  height above the ground (`../placement/place-edits.property.test.ts`).
- A locked target starts no move and no turn (null); its dots still
  start a drag.

## Examples

```ts
const g = startGesture("move", target, pointer, world, space);
g?.move(next, false);
g?.edit(); // { kind: "pose", ref, pose } or null
```

## Tests

`drag-maths-plain-pose.test.ts`: a move, a turn, nudges and a lift over a
pose of plain metres against numbers worked out by hand, the ground
refining during a drag among them, and what these modules may import.
`gesture.test.ts`: a move follows the ground from the grab, snaps with
Shift, waits on `not-loaded` and retries until it loads, drops the other
misses; a turn by the knob, and none on a pin; a station's radius and a
model's size by a dot, each held to its row's bounds (a picture's width
and a model's size dragged alike end at their own bounds); a press that
moved nothing writes nothing; a key hold adds its presses up into one
edit, leaves a station's height and a pin's heading alone, and writes
nothing for presses that cancel out; a locked station: no move, no turn,
and its radius drag; a folder's scale drag held between 0.2 and 5 and
a factor beyond them kept. The property tests live with `place-edits.ts`.
`gizmo-equivalence.test.ts`: every row's gizmo, through
`gestureTargetOf`, `gizmoSubjectOf` and `gizmoLayout`, equals the
layout the editor drew before the placement rows (a frozen copy of it)
at camera distances of 5, 50 and 300 m, except the knob and stalk of
what does not turn; the dragged radius and size equal the frozen rules.

## A ground arrow's handles

- A dot on a `scale` extent sets it by `draggedScale` from the dot's
  distance (not by the ratio a `size` uses).
- `bend`: only on a target with `bend` (`deg`, and `maxDeg`, the largest
  either way), never on a locked one; grabbed
  on the level plane, it previews `bendDeg` and edits `{ kind: "bend" }` on
  release (nothing when unchanged). The drawing itself redraws the bend on
  release; while dragging, the knob shows it.

## A short text's point handle

`GestureTarget.point` (`{ at, local }`, a sign's or a ground arrow's `pointsTo` in the world, and how a world point reads in its station's frame) adds the handle "point". `startGesture` refuses it without a point or on a locked target; the drag runs on the horizontal plane at the point's height (the grab offset kept), so the point moves on its own level and its height is set in the y box. `edit()` gives a `PlaceEdit` "point" with `local(now)`, or null when nothing moved. `GesturePreview.pointAt` carries the point for the gizmo while it moves.
