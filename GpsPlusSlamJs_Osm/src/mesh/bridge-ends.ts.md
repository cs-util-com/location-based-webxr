# `src/mesh/bridge-ends.ts`

## Purpose

The ends of one bridge, level from side to side. A map draws a carriageway, the
tram in it and the pavements as separate ways, and each finds its own height
where it meets the land. A tram loses 8 % at most, so the ground 20 m before the
bridge holds it up more than the road it lies in. The tram then ended up to
1.3 m over that road, and the bridge's mapped outline, whose surface takes the
height of the nearest way, stood up between them as a spike.

## Public API

Inside `mesh/` only.

- `levelEnds(lines, outlines?) -> LevelEnds[]` - the pairs of nodes at which two
  ways of one bridge meet the land side by side. `rampsAt`
  ([`bridge-ramps.ts`](bridge-ramps.ts.md)) gives both the higher of their two
  heights, and brings the ways behind them down by their own slopes.
  - `lines`: each bridge way with its points; `joint` is the position of a point
    that meets the land, undefined for any other.
- `BridgeLine` - the type of one such line.

No error modes: a way without a joint gives no pair.

## The rule

Two ends are level when all of these hold:

- they are of two ways: a footbridge that turns back on itself keeps both heights;
- a road or path is at least one of the two;
- both have the same `layer` (1 without the tag);
- the gap between their edges is at most 3 m;
- seen from at least one of them the other lies beside it (up to 30 degrees off
  square), and they run the same way (up to 30 degrees apart). One look is
  enough because the last piece of a pavement is often short and bent;
- they are not in two mapped outlines with open ground between them.

## Invariants & assumptions

- **Never lower:** an end only rises, to a height another way needs.
- **Two tracks are not joined:** each has its own bed, and one high track would
  raise a whole station throat.
- A monorail is no part of the bridge beside it, and a funicular or a rack railway
  has no slope that would bring it down behind a raised end; the caller leaves
  them out.
- The result does not depend on the order of the ways.

## How the numbers were chosen

Measured on stored map data of Prague, Hamburg, Cologne, Budapest, Melbourne,
Portland, Zurich and Tokyo.

- **The gap, 3 m.** Without the rule, with 0, 2, 3, 4 and 6 m:
  - ends within 9 m of each other that differ by more than 1 m: Prague 27, 17,
    17, 10, 10, 11; Cologne 32, 32, 28, 22, 22, 22; Portland 22, 20, 18, 15, 13,
    11;
  - metres of path raised by more than 0.3 m: Prague 110, 110, 112, 140, 140,
    152; Hamburg 154, 154, 154, 171, 230, 303.
  - So 3 m reaches the pavement beside the carriageway, and more mostly raises
    paths. Trams in a road are right at every value from 0 on.
- **A road in the pair:** Hamburg keeps its 9,083 m of raised track at every gap;
  with pairs of tracks it was 9,352 m at 2 m and 9,793 m at 6 m.
- The highest ramp of each city stays as it was.

## Examples

```ts
levelEnds([
  {
    way: road,
    line: [
      { p: a, joint: positionA },
      { p: b, joint: undefined },
    ],
  },
  {
    way: tram,
    line: [
      { p: c, joint: positionC },
      { p: d, joint: undefined },
    ],
  },
]); // [[positionA, positionC]] where a and c lie side by side
```

## Tests

`bridge-ends.test.ts`, through `withBridgeDecks`: a tram in a carriageway with a
pavement beside it, another layer, a wide gap, two tracks, a funicular, a rack railway, two mapped outlines,
a cell of the map that has only the road behind the bridge, two
ways at an angle in both orders, a pavement whose last piece is bent, and a way that
turns back on itself. `bridge-ends.property.test.ts`: the same pairs in
any order of the ways, and no end that sinks when a way lies beside it.
