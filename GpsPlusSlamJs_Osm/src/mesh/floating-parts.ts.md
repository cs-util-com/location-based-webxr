# `mesh/floating-parts.ts`

## Purpose

Says which raised `building:part`s would be drawn with nothing below them, and
how far down each has to reach, so a tower is never its top alone in the air.

## Public API

- `basesOfFloating(volumes): Map<number, number>` - the new base
  of every volume that has to be brought down, by index; a volume not in the map
  keeps its base. Never throws. Does not depend on the input's order.
- `gapIsMeant(tags): boolean` - true when the tags say that the air under a
  volume is meant (the list is below).
- `StandingVolume` - outer rings in METRES, `baseM` and `topM` over the
  building's base, and `anchored` (it stands wherever it starts).
- Module constants, not options: `CONTACT_HEIGHT_M` 3, `CONTACT_PLAN_M` 0.5,
  `GATE_M` 15.

## The rule

- **Held means touching.** A raised volume is held when a chain of touching
  volumes leads from it to one that stands. Two volumes touch when they come
  within `CONTACT_HEIGHT_M` in height and within `CONTACT_PLAN_M` in plan, side by side or one on
  another.
- **What stands by itself:** every outline and tall structure (their own
  `min_height` speaks for the whole building), a part that starts at or below
  `GATE_M`, and a part with a gap the map means.
- **What is not held is brought down** to the lowest roof seen from its
  underside, or to the ground where any of it sees the ground. A part resting
  anywhere on another part of the same floating block stays on it, so a crown
  wider than its shaft does not become a box around it.
- **The part is lengthened, the outline is not drawn.** The outline may enclose
  grounded wings that a box up to the block would swallow, it is absent for an
  orphan part, and the part's own walls and colour go on downwards.

## Gaps the map means

- `building:part` or `building` = `roof`, `canopy`, `carport`, `bridge`, `arch`
  or `balcony`; `bridge` with any value but `no`; `man_made=bridge`. On the
  part, or on the outline it belongs to.
- An outline with its own `min_height` or `building:min_level`: its parts may
  start as high as it does.
- A base at or below `GATE_M`: a gate, an arcade, a house on stilts whose
  supports nobody mapped. `nav/obstacles.ts` lets an agent walk under one.

## Where a floating top can come from

- **An outline hidden by raised parts: yes.** Coverage is measured in plan only
  (`part-coverage.ts`). An outline whose parts all start at 150 m is hidden by
  them, and nothing else draws the shaft.
- **A missing lower part: yes.** Absent from the data, refused as geometry, or
  too short because its height is guessed: `building:levels=40` is 120 m at 3 m
  a storey, under a block tagged `min_height=160`. An outline drawn at the 6 m
  default under raised parts is the same case.
- **A lower part in another map cell: only at the loaded edge,** and only for
  supports that miss the cell's box altogether. A cell holds every way that
  touches its box, whole, so a shaft under the whole block comes with it. Such
  a block is drawn to the ground, and stays so when the neighbour cell arrives.
- **Chunks and culling: no.** A tower on a chunk border is two objects, but
  nothing culls by distance, and three.js keeps an object while any of its
  vertices is in view.

## Invariants & assumptions

- A volume held by any chain keeps its tagged base exactly.
- **Holes are ignored:** a tower in the hole of a ring-shaped podium counts as
  standing on it. The gap is then inside the courtyard.
- Heights are measured over each building's own base, so two buildings on a
  slope are compared as if on level ground.
- Plans are compared by corners and a 16 x 16 grid: a crossing narrower than a
  grid step, with no corner near, can be missed.

## The count and the sweep

Over the 21 saved map files of this package and the six of the city-look lab
(some places occur in both):

- **No building changes.** Each raised part in them is held.
- `CONTACT_HEIGHT_M` 0 to 0.5: parts of two buildings would come down by 1 to 2 m (a sign
  on a hotel roof in Berlin, two roof structures on one house in New York); at
  1 m only the Berlin one; from 2 m none. 3 m, one storey, leaves room above
  the turning point.
- `CONTACT_PLAN_M` 0 to 5 m and `GATE_M` 0 to 50 m: none at any value. The files cannot
  settle `GATE_M`; what bounds it from below is the 12 m gap that
  `buildings.test.ts` keeps for a part mapped so. A lower value would fill
  gates; a higher one would leave a missing podium of that height open.
- Cutting every file at nine places, as a cell's edge would: none.
- With every part on the ground taken out of the buildings that have parts
  above 15 m, 28 of 45 have parts to bring down. The others are held by
  an outline that is drawn, a neighbour or a part that starts low.
- Cost: about 13 ms more on an 80 ms build of the densest site
  (1 100 volumes), nothing measurable where no part starts above `GATE_M`.

## Examples

```ts
const lowered = basesOfFloating([
  { outers: [ring], baseM: 150, topM: 200, anchored: false },
]);
lowered.get(0); // 0: nothing below it, so it reaches the ground
```

## Tests

- `floating-parts.test.ts` - each source of a floating top above, each tag that
  makes a gap legitimate, what holds a volume (bridge, arch, pod, chain), where
  contact ends, the agreement with `solidBuildingFootprints`, a property that a
  building standing on the ground keeps every base in any input order, the
  chunk border, and the count over the captured cities.
