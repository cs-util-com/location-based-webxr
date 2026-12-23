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
- `touchingBoxes(boxes, raised)` - the neighbour search alone: per box the
  others within `CONTACT_PLAN_M`, each once, without the pairs in which neither
  is raised. Exported for its property spec only.
- `StandingVolume` - outer rings in METRES, `baseM` and `topM` over the
  building's base, `topIsGuess` (no `height` tag gives the top), `floorM` (the
  outline's own `min_height`, no new base lies below it), `anchored` (it
  stands wherever it starts and holds what touches it) and `gapMeant` (it
  stands wherever it starts, but the tower it may hang on does not hang on it).
- Module constants, not options: `CONTACT_HEIGHT_M` 3, `CONTACT_PLAN_M` 0.5,
  `GATE_M` 15, `SUPPORT_SHARE` 0.5, `SKYWAY_THICKNESS_M` 12.

## The rule

- **Held means touching.** A raised volume is held when a chain of touching
  volumes leads from it to one that needs no support. Two volumes touch when they come
  within `CONTACT_HEIGHT_M` in height and within `CONTACT_PLAN_M` in plan, side by side or one on
  another.
- **What needs no support:** every outline and tall structure (their own
  `min_height` speaks for the whole building) and a part that starts at or below
  `GATE_M`.
- **A part with a gap the map means keeps its base and only carries.** A roof on
  a tower top or a balcony on its side hangs on that top, so it is no reason to
  leave the top in the air. By itself it holds only volumes that start at its
  own base or above and are no thicker than `SKYWAY_THICKNESS_M`: the next
  piece of a deck, a kiosk on it. What it holds passes the hold on by the same
  terms, never downwards. A balcony at the foot of a tower top starts as high
  as the top, and the thickness tells the two apart. A thick volume on a bridge
  needs no hold, because it rests on the roof under it. When a chain from the
  ground reaches such a part, it is a link of that chain like any other.
- **A skyway between guessed towers is held too.** A volume no thicker than
  `SKYWAY_THICKNESS_M` with two held neighbours beside it (not under it) keeps
  its base when their tops are only guessed: 10 storeys or no tag at all say
  nothing against a skyway at 36 m. One such neighbour is not enough, or the
  thin top of a tower would hang on any house next door without a height. A part
  with a gap the map means is no skyway here: it keeps its base anyway, and held
  by the two neighbours it would hold the tower top under it as well.
- **What is not held is brought down.**
  - **To the highest roof under it,** when that reaches `SUPPORT_SHARE` of its
    base: a support that only ends too low, such as a shaft guessed from its
    storeys. The block keeps its overhang, so a pod does not become a drum and
    a ring roof does not wall in its pitch.
  - **Otherwise to the lowest,** or to the ground where any of it sees the
    ground. An entrance canopy or a podium beside the missing shaft is no
    support, and resting on it would leave the tower hanging over the street.
  - **Never below `floorM`,** so the passage under a raised building stays.
  - A part resting anywhere on another part of the same floating block stays
    on it.
- **The part is lengthened, the outline is not drawn.** The outline may enclose
  grounded wings that a box up to the block would swallow, it is absent for an
  orphan part, and the part's own walls and colour go on downwards.

## Gaps the map means

- `building:part` or `building` = `roof`, `canopy`, `carport`, `bridge`, `arch`,
  `balcony` or `corridor`; `bridge` with any value but `no`; `man_made=bridge`. On the
  part, or on the outline it belongs to.
- An outline with its own `min_height` or `building:min_level`: its parts may
  start as high as it does, and one that starts higher comes down to it.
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
- Neighbours are found by a sweep in bands of 64 m, so the work grows with the
  number of volumes and not with the pairs of the whole city.

## Known limits

- **A roof or a balcony still holds a thin tower top that starts no lower.** A
  top of `SKYWAY_THICKNESS_M` or less with a balcony at its foot stays in the
  air, and so does a top of any thickness that rests on a floating part tagged
  as a roof or a balcony.
- **A part with a meant gap holds nothing that starts below it, not even by a
  little.** An untagged walkway under a canopy, or an untagged deck piece that
  starts 0.5 m (or 0.1 m) below the tagged bridge piece beside it, is drawn down
  to the street when it starts above `GATE_M` and nothing else holds it. Two
  untagged houses at the ends of the tagged piece do not change that.
- **Contact beside a block that is itself brought down does not count.** A fin
  on the side of a lowered crown sees only the ground under it and becomes a
  long blade down to the street. A pod mapped as several pieces around a shaft
  that ends too low is the same case: a piece over the shaft rests on it, and
  the pieces that touch only its side go to the ground, as a drum around it.
- **A side part on a block that stands on a bridge loses its hold.** The block
  keeps its base because it rests on the bridge, but it is not held itself when
  it is thicker than `SKYWAY_THICKNESS_M`. With a bridge part from 20 to 24 m and
  an untagged block from 24 to 70 m on it, an oriel from 30 to 34 m on the
  block's side becomes a blade down to the street, or down to the bridge where
  that lies under it.
- **A pod over a shaft of unknown height becomes a drum.** A shaft with
  neither a height nor storeys is drawn at the 6 m default, too low to be a
  support. A `man_made=tower` area without a height, and a tower mapped as a
  node even with one, are no volumes here at all. The pod goes down to the
  ground.
- **One sample over a high enough roof counts as the support.** With the
  outline hidden and the shaft missing, a block from 150 to 200 m on a plot of
  40 x 40 m rests at 80 m on a mapped stair tower of 4 x 4 m and 80 m in its
  corner, and hangs over the street everywhere else. A neighbour of that
  height does the same when it overlaps the block by about 1.5 m: from 1/32 of
  the block's width, the first sample's distance from the edge (1.25 m here).
- **A floating balcony or roof part counts as the rest of a support too.** With
  no shaft, a balcony from 100 to 101 m that reaches 2 m under a top from 150 to
  200 m brings that top down to 101 m only, where it hangs. The same two bounds
  hold: from `SUPPORT_SHARE` of the top's base on, and from 1/32 of its width.
- **Drawing and navigation can differ at a cell's edge.** Drawing works on one
  map cell at a time and navigation on all loaded features, so a part whose
  support lies in the neighbour cell is brought down in the picture and stays
  up for an agent.
- **`CONTACT_PLAN_M`, `GATE_M` and `SAMPLES_PER_AXIS` rest on few buildings:**
  no saved map file holds a building that turns on them over the ranges swept
  below.
- **`SUPPORT_SHARE` and `SKYWAY_THICKNESS_M` rest on made-up buildings** and on
  the size of a storey and of a skyway. The sweep below does not settle them.
- **A skyway ends as a wall** when a neighbour's height is mapped and ends more
  than a storey below it, unless the deck reaches over that neighbour's roof and
  the roof is at `SUPPORT_SHARE` of its base or more: then it comes down to that
  roof only and rests on it, thicker than mapped. It also ends as a wall when
  it reaches into a building without a height by more than about 1.1 m. That is not `CONTACT_PLAN_M`: every shared sample
  has to lie within 0.5 m of an edge of either plan, and the one nearest the
  middle of an overlap `w` is 7.5/16 of `w` from the nearer edge, so it turns
  at `w` = 0.5 x 16 / 7.5 = 1.07 m. A skyway no wider than that is near its
  own long edges and never turns.
- **Any two untagged neighbours hold a thin part without a tag for its gap, and
  whatever stands on it or hangs below it.**
  They may be two different houses or two parts of one. A tower top of
  `SKYWAY_THICKNESS_M` or less between them stays in the air. The limit does
  not protect a thick top that starts with a thin part either: a slab from 150
  to 155 m is held by the houses on both sides, the crown from 155 to 200 m by
  the slab, and the whole top floats. An untagged plate from 200 to 210 m on a
  top from 150 to 200 m does the same from above. The plate has to be no thicker
  than `SKYWAY_THICKNESS_M`: at 13 m the top comes down.

## The count and the sweep

Over the 21 saved map files of this package and the six of the city-look lab
(some places occur in both):

- **No building changes.** Each raised part in them is held: 819 volumes above
  15 m, 37 of them roofs, balconies and the like. None needs the hold of a part
  with a meant gap.
- `CONTACT_HEIGHT_M` 0 to 0.5: parts of two buildings would come down by 1 to 2 m (a sign
  on a hotel roof in Berlin, two roof structures on one house in New York); at
  1 m only the Berlin one; from 2 m none. 3 m, one storey, leaves room above
  the turning point.
- `CONTACT_PLAN_M` 0 to 5 m and `GATE_M` 0 to 50 m: none at any value. The files cannot
  settle `GATE_M`; what bounds it from below is the 12 m gap that
  `buildings.test.ts` keeps for a part mapped so. A lower value would fill
  gates; a higher one would leave a missing podium of that height open.
- `SAMPLES_PER_AXIS` 4, 8, 12, 16, 24, 32 and 48: none at any value, and every
  example in the two specs keeps its answer. With the low parts taken out as
  below, 126 parts come down from 8 to 48 and 127 at 4, where the grid misses a
  contact. What still turns on the value is the overlap from which a roof counts
  as seen, half a grid step (Known limits).
- Cutting every file at nine places, as a cell's edge would: none.
- `SUPPORT_SHARE` 0.2 to 0.8 and `SKYWAY_THICKNESS_M` 0 to 50 m: none at any
  value. With every part that starts at or below 15 m taken out of the
  eight city sites, 126 of 295 raised parts come down: the same number at every
  share, 128 at a thickness of 0 or 6 m and 124 at 50 m. If roofs and balconies
  held what they hang on, it would be 120: the six more are pieces of one clock
  tower that only its roof parts would hold up.
- With every part on the ground taken out of the buildings that have parts
  above 15 m, 24 of 47 have parts to bring down. The others are held by
  an outline that is drawn, a neighbour or a part that starts low.
- Cost, as medians on a 2.1 GHz Xeon with Node 26: about 9 ms of an 80 ms build
  of the densest site (1 100 volumes), nothing measurable where no part starts
  above `GATE_M`. Finding the neighbours takes 2 ms at 4 400 volumes, 11 ms at
  17 600 and 24 to 32 ms at 39 600 (copies of that site side by side). A sweep
  without bands takes 5, 26 and 83 ms: it grows with the city's extent as well.
  Parts with a meant gap are searched as raised too; there they are 2 of 191
  raised parts, and leaving them out changes no time beyond the noise.

## Examples

```ts
const lowered = basesOfFloating([
  {
    outers: [ring],
    baseM: 150,
    topM: 200,
    topIsGuess: false,
    floorM: 0,
    anchored: false,
    gapMeant: false,
  },
]);
lowered.get(0); // 0: nothing below it, so it reaches the ground
```

## Tests

- `floating-parts.test.ts` - each source of a floating top above, a roof or a
  balcony on one, also between two houses without a height, what a part with a
  meant gap carries, a support
  that ends too low (pod, mast, ring roof, podium), each tag that makes a gap
  legitimate, the outline's floor, what holds a volume (bridge, skyway between
  guessed towers, arch, pod, chain), where contact ends, neighbours at a band's
  edge, the agreement with `solidBuildingFootprints`, the chunk border, and the
  count over the captured cities.
- `floating-parts.property.test.ts` - a building standing on the ground keeps
  every base, over gaps, offsets and input orders, with and without its
  outline; a new base is a roof, the floor or the ground; the answer depends
  neither on order nor on place; the neighbour search finds the pairs that a
  loop over all of them finds; no view culls half of a tower.
