# `ground-detail.ts`

## Purpose

One byte beside each texel of the class raster, for what the class does not
say: how the rows of a field run, which garden a house has, how worn the grass
beside a path is. `three/natural-ground` draws from both.

## Public API

- `naturalGroundDetail(input)` - what `buildGroundTint`'s `detail` option
  takes: paints the bare ground (`bare-ground.ts`) and gives the detail.
- `buildGroundDetail(input)` - the detail alone; `classes` stays as it is.
- `groundDetailMeaning(byte)` - how the detail of a class byte is read:
  - `rows` (farmland and its parcels): 1 to 255 is the direction of the
    field's longest edge over 180 degrees; 0 is no direction.
  - `garden` (residential, farmyard): 1 to 254 names the house's garden,
    `GARDEN_PAVED` (255) is the paving at its walls, 0 is no house near.
  - `worn` (all else): 0 untouched to 255 bare.

## Invariants & assumptions

- **No wear within 5 m of a building.** Paths run round a large one on all its
  sides; the wear between them and the wall was a brown ring that reads as a
  fault of the drawing. Beside paths in the open it reads as trodden grass.
- Ways in a tunnel or on a bridge wear nothing.
- A garden reaches 13 m from its house. A house over 450 m2 has none. Where
  two reach one place, the later key wins, so the order of the data is no
  matter.
- Cost: one byte a texel, so 5.8 MB for 4.8 km at 2 m, and about 0.11 s in the
  worker for 12,000 houses and 2,750 ways in such a window. Houses are painted
  as bands, not polygons, for that.

## Example

```ts
buildCity(features, context, { groundTint: true, groundDetail: true });
```

## Tests

`ground-detail.test.ts` (wear, gardens, rows, absent without the option) and
`ground-detail.property.test.ts` (any shapes, any order).
