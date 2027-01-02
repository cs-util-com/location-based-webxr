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
- `PAVEMENT_GAP_M` (7): a footpath farther from the carriageway is another path.
- `PAVEMENT_WIDTH_M` (3), `pavementLiftM(rankStepM?)`: two rank steps under the
  lowest path.

## Invariants & assumptions

- **The map wins.** `sidewalk=no` draws none, a tagged side is drawn also outside
  a town, and a side whose middle lies on mapped grass, water, a field or a sports
  ground has none there. A running track is its band there, not the loop inside it.
- **Without a tag only a dense town has pavements** (`DENSE_TOWN_MIN_SHARE` at the
  street's middle), and only streets up to `primary`; motorways, trunk roads,
  service ways and tracks never.
- **As wide as the gap** to the far edge of the nearest footpath that runs along
  the street (within 25 degrees and 7 m of the carriageway), else 3 m. A mistyped
  `width` of the footpath is not believed (`mapped-width.ts`).
- **An area is filed only where streets run.** One water area at a river's mouth is
  hundreds of kilometres wide: filed whole, it threw and its map cell stayed empty.
- Every road, path and square lies over the bands, so junctions need no cut.
- A street on a bridge or its ramp gets none: a bridge has its own surface.
- **A band is cut every 12 m,** the spacing of the height grid, and draped there. **Where
  the ground rises over it, it gets more points** (`on-rises.ts`, as for streets);
  before, the ground showed through as brown holes.
  - Share of the pavement's area under the ground, before and after, and how many
    times the triangles: Porto 7.6 to 0.6 % (1.27), New York 3.3 to 0.4 (1.11), Cologne
    1.6 to 0.2 (1.05), San Francisco 1.3 to 0.2 (1.04), Lisbon 6.1 to 0.5 (1.21),
    Istanbul 4.7 to 0.6 (1.15), Tokyo 1.7 to 0.2 (1.06), Sydney 2.5 to 0.3 (1.08). A cell
    takes up to 0.15 s longer.
  - The allowed rise was swept from 4 to 16 cm. At 4 cm, the value for streets, Porto
    takes 1.7 times the triangles; at 12 cm 1.9 % of it is still under the ground.

## Tests

`pavements.test.ts`: the band on both sides and its width, town against country,
the sidewalk tags, the footpath beside, a footpath with a mistyped width, mapped grass,
the loop of a running track, motorways and bridges, the faces, the drape and the lift, the points on rises, and the city's option.
