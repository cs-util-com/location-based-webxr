# `pavements.ts`

## Purpose

A paved band along both sides of a city street, so that no bare ground shows
between the carriageway and the houses.

## Public API

Internal to the library: `buildCity` builds them with `roads: { pavements: true }`
(default false), in the scheme's `sidewalk` colour, in the road chunks.

- `buildPavements(features, { frame, groundHeightM?, window, isCarried?, liftM? })
-> Pavement[]`: one mesh per street that has a band, in input order. No error
  modes; a ground that is not a number reads as 0.
- `pavementSides(tags) -> [left, right]`: `"yes"`, `"no"` or undefined per side,
  from `sidewalk`, `sidewalk:both`, `sidewalk:left` and `sidewalk:right`.
- `PAVEMENT_WIDTH_M` (3), `pavementLiftM(rankStepM?)`: two rank steps under the
  lowest path.

## Invariants & assumptions

- **The map wins.** `sidewalk=no` draws none, a tagged side is drawn also outside
  a town, and a side whose middle lies on mapped grass, water, a field or a sports
  ground has none there.
- **Without a tag only a dense town has pavements** (`DENSE_TOWN_MIN_SHARE` at the
  street's middle), and only streets up to `primary`; motorways, trunk roads,
  service ways and tracks never.
- **As wide as the gap** to the far edge of the nearest footpath that runs along
  the street (within 25 degrees and 7 m of the carriageway), else 3 m.
- Every road, path and square lies over the bands, so junctions need no cut.
- A street on a bridge or its ramp gets none: a bridge has its own surface.
- A band is cut every 12 m, the spacing of the height grid, and draped there.

## Tests

`pavements.test.ts`: the band on both sides and its width, town against country,
the sidewalk tags, the footpath beside, mapped grass, motorways and bridges, the
faces, the drape and the lift, and the city's option.
