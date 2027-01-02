# `grass-cover.ts`

## Purpose

Says where grass grows round a place, what kind it is and how far its nearest edge is:
one byte a square metre, from which `../three/grass-field.ts` grows blades on the GPU.

## Public API

- `buildGrassCover(features, { frame, box, middle?, openCountry, parcels? }) -> GrassCover`
  - A square of at most 768 m inside `box`, as near round `middle` (default: the middle
    of `box`) as the box allows.
  - `openCountry`: whether ground without any land use is grass (a look whose plain ground
    is green), or bare.
  - `parcels`: whether the ground's meadows have tones, as the ground tint was built.
  - No error modes: a box without room, or no grass at all, gives `side: 0`.
- `GrassCover { data, side, originX, originY }`: row by row from the south-west. Low four
  bits: 0 for none, else the slot plus one. High four bits: the room, in steps of
  `GRASS_CLEARANCE_STEP_M` (0.15 m, so at most 2.25 m).
- `GRASS_SLOTS`: kind, palette entry of the ground tint and usual height of each slot.
  Lawn 9 cm, park 12 cm, open country and orchards 27 cm, meadow 42 cm, scrub 50 cm,
  wetland 70 cm.
- `grassAt(cover, place)`: the same lookup as the shader's.

## Invariants & assumptions

- **The ground's own classes decide** (`buildGroundTint`), so the blades never stand on
  another colour than their own: water, woods, fields, sand, pitches, squares and dense
  town blocks have none.
- **Never on what is drawn over the ground:** houses, flower beds, shrubberies, bare rock,
  platforms and bunkers are cleared; streets with their pavements, railways and walls
  take away room. Things under the surface take nothing.
- **The room is a distance from a texel's middle.** To streets and walls it is exact; to
  other ground it is added up in steps, up to a twelfth too far on a slant.
- A pitch has no blades: they would hide its lines.
- The same map gives the same bytes.
- **Cost:** 0.6 MB, and 0.07 to 0.1 s in a dense city cell (server CPU, Prague, New York,
  Tokyo). A side of 512 m takes 0.05 to 0.07 s, one of 1024 m 0.13 to 0.18 s.
  Only features near the square are looked at, which saved about half in a dense city.
- **Each result has a buffer of its own,** also an empty one: a worker gives it away.

## Example

```ts
const cover = buildGrassCover(features, { frame, box, openCountry: false });
grassAt(cover, { x: 3, y: 8 })?.slot.kind; // "lawn"
```

## Tests

- `grass-cover.test.ts`: kinds, what keeps it clear, tunnels, walls, the room, its place
  at the edge of the map, no grass.
- `grass-cover.property.test.ts`: for any street and house, no tuft reaches either; the
  same bytes twice.
