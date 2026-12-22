# station-points.ts

## Purpose

What an item keeps in its STATION's frame beside its own pose: a picture's
or a video's `viewpoint` and a short text's `pointsTo`. The format puts
them there so that moving the item moves neither. This file rewrites their
numbers in the three cases where leaving the numbers alone would put the point
somewhere else. Pure.

## Public API

- `hasStationPoints(object): boolean` - whether it keeps one.
- `withPointsInWorld(object, from, to): TourObject` - the station's frame
  goes from `from` to `to` (another station's, or the same one corrected)
  and the point stays at its spot in the world.
- `withPointsAlong(object, was, station): TourObject` - `object` was
  corrected from `was` to its `geo`; its points get the same rigid
  correction (shift and turn), so seen from the item they are where they
  were.
- `withPointsAtCentre(block, was): TourBlock` - `block`, which stood at
  `was` in its old station's frame, now stands at another station's
  centre, its turn kept: its points are shifted by the offset it lost, so
  seen from the item they are where they were.
- `stationPointsOf(item)` - the points it has, as fields to put on another
  record of the item.

## Who uses which

- A change of station (`tour-document.ts` `seatedIn`): in the world.
- The visit's settle (`creator-settle.ts`): along with the item for a point
  made in the visit, in the world for one from before it. Which one it is,
  the item's placement says (`VisitPlacement.pointsStay`,
  `visit-settle.ts.md`).
- An item dragged onto another station on the desktop
  (`station-children-moves.ts` `movedToStation`): along with the item. It
  is stood anew at that station's centre, so the old spot, around the old
  station, says nothing there.
- A Move, a turn or a lift in AR rewrites neither: the point belongs to the
  place, not to the item.

## Invariants & assumptions

- The object itself comes back (same reference) when it has no such point
  or nothing moved, so a settle that is repeated rounds nothing and makes no
  step.
- The other fields of a viewpoint (its lens and depth) never change.
- The result stays within the format's bounds. A viewpoint past
  `TOUR_ITEM_MAX_OFFSET_M` on an axis is held at it (a file past it is
  refused). An aim point past `TOUR_SHORT_TEXT_POINT_MAX_M` (the reader
  would drop it) is brought nearer along the line from the item, so the
  arrow still points the right way.
- Two station frames each measure a degree of longitude at their own
  latitude. Between frames 100 m apart (north) a point 60 m to the side is
  off by about 1 mm.

## Examples

```ts
// The item joins another station: its viewpoint stays at the place.
const joined = withPointsInWorld({ ...item, station: to.id }, from.geo, to.geo);
// The settle corrects a photo whose viewpoint was made in the visit.
const settled = withPointsAlong({ ...photo, geo }, photo.geo, station.geo);
```

## Tests

- `station-points.property.test.ts` - both rules over random stations,
  items and points, to 1 mm and 0.01 degrees; nothing touched when nothing
  moved; the bounds.
- `station-children-moves-across.test.ts`,
  `tour-document-child-move-across.test.ts` - both points of an item
  dragged onto another station: their numbers, the bound, and where they
  are in the world seen from the item, by two stations that face different
  ways.
- `tour-document-move.test.ts` - a viewpoint and an aim point through both
  changes of station.
- `authoring-settle.test.ts` ("a viewpoint through the visit's settle") -
  the composed settle.
