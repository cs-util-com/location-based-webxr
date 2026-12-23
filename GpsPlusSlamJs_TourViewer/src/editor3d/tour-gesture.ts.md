# tour-gesture.ts

## Purpose

The tour's side of the 3D view's gestures. The drag maths
(`gizmo-maths.ts`, `gesture.ts`, `editor3d-input.ts`) knows no latitude
and longitude, no store and no tour; this module gives it the tour's poses,
targets and page, and turns what comes back into the tour's own edits.

## Public API

- `geoPoseSpace(ground)` -> `PoseSpace<QrGeoPose>`: the rules of
  `pose-edits.ts` over the scene's ground. Its `startMove` keeps the height
  above the ground as first read; null while either ground has not loaded.
  RangeError for a turn, a nudge or a lift that is not finite (the pose
  rules' own).
- `gestureTargetOf(placeable, centre)` -> `TourTarget`: a placeable as a
  gesture reads it, with every dot its row gives (a station's reach, a
  model's size, a picture's width) and, for what bends, its bend with the
  format's bound (`TOUR_GROUND_MAX_BEND_DEG`); a group's (a folder's)
  carries its `members` (their bodies are its grips, and a click on one
  picks it alone, `editor3d-input.ts`).
- `placeEditOf(edit)` -> `PlaceEdit`: a gesture's edit as the session
  writes it (`../placement/place-edits.ts`); the pose is named `geo` there.
- `inputPageOf(page, ground)` -> the input's `InputPage`: a gesture's start
  and end dispatched to `editorView`, the refusal of a locked station
  worded (`STATION_LOCKED`), a plain folder edited as a whole, and the
  ground menu's point turned into a ground place (null where its height
  has not loaded). `commit` answers what the page answers (false: refused),
  and `mayEdit` whether a gesture may start.
  `page` is read at each call, never copied.
- Types `GeoGround` (`placeOf(at)` in degrees, `groundAt(place)` in
  ellipsoidal metres or null), `TourTarget`, `TourInputPage` (what the
  page gives the 3D view).

## Invariants & assumptions

- The world's frame may move between frames, so `ground` is read at each
  use and nothing of the world is kept but the start's height.
- A pose is validated where the tour file is read; nothing is validated
  again here.

## Examples

```ts
const space = geoPoseSpace({ placeOf, groundAt });
startGesture("move", gestureTargetOf(p, centre), pointer, world, space);
```

## Tests

`tour-gesture.test.ts`: the start's ground remembered while the terrain
refines, the bend's bound handed on, and the poses `same` tells apart.
`gesture.test.ts`, `editor3d-input.test.ts`, `gizmo-equivalence.test.ts`
and `../placement/place-edits.property.test.ts` run the drags, the keys,
the menus and the gizmo through this module.
