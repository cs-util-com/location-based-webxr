# `front-rules.ts`

## Purpose

What the front of a building looks like: a table of front types, and the choice
of one for a building from its tags, size and neighbours. The map knows no
windows; this file invents plausible ones, the same at every visit.

## Public API

- `chooseFront(subject) -> FrontChoice | undefined`: the front type with its seeded
  sizes in metres. `undefined` means no windows, which is an answer: garages,
  sheds, roofs on posts, lattice towers, substations, monuments, buildings under
  construction. Never throws.
- `frontUseOf(subject) -> FrontUse`: what the building is used for. Its own tags
  win over its outline's; without either it is guessed from area, height and
  whether it touches a neighbour.
- `FrontSubject`: key, tags, the outline's tags, wall height, tagged floors, area,
  attached or not, warm climate or not.
- `FRONT_PATTERN`, `FRONT_GROUND`, `FRONT_LIGHT`: the packed codes the shader reads.
- `FRONT_TYPE_COUNT`: the number of rows, 42.

## The table

One row per front type: the uses and periods it stands for, its range of floors,
in a row or free, a climate it is likelier in, a weight, and the sizes (floor
height, taller ground floor, bay, window, sill, pattern). `shops` is the chance of
a shop front below, `bareEnds` that of narrow ends without windows. **A new kind of
house is a new row**, no new code.

## How a front is chosen

- **Use:** mapped, else guessed. Six of ten buildings in 51 stored city tiles
  (337 001 buildings) say only `building=yes`, and one in 25 of those carries a
  second tag that tells the use.
- **Period:** the mapped year (14 % have one, most of them in four cities), else a
  weighted pick: attached houses are mostly old, large free blocks mostly post-war,
  towers never old.
- **Type:** by weight among the rows that fit use, period, floors and standing.
  Mapped floors count before metres: nine floors in 27 m are no hall.
- **What gives way, in this order:** the period, then the use. A tower over a mall
  or a factory of twelve floors becomes an office, a tall house a block of flats,
  and flats on one floor a house. So no mapped height leaves a dwelling, an office or
  a shop blank.

## Invariants and assumptions

- **Seeded by the building's key** (`mixedUnit`), its outline's for a part, so a
  podium and its tower share a front. No randomness per load.
- Warm means within 38 degrees of the equator: a coarse stand-in for region. A
  Mediterranean town north of it gets the cool weights.
- The thresholds of the guess (30 and 60 m2 for a hut, 1 200 m2 for a hall) are
  judgement by eye on a contact sheet of 56 places, not fitted. A hut limit of 60 m2
  in closed rows left half of an old Japanese town blank, so a row needs only 30 m2.

## Example

```ts
chooseFront({
  key: "way/1",
  tags: { building: "apartments", start_date: "1895" },
  heightM: 18,
  areaM2: 300,
  attached: true,
  warm: false,
}); // e.g. { id: "tenement", pattern: 1, floorM: 3.4, ... }
```

## Tests

`front-rules.test.ts`: what never gets a window, the same front twice, different
neighbours, the mapped year, every height of six uses, mapped floors, who lights
the windows, windows that fit their bay and floor, taller shops.
