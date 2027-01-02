# `natural-ground.ts`

## Purpose

Natural ground as an option of the painted one: meadow, field, wood, garden,
sand and rock in place of one colour a class. Holds the textures, colours and
uniforms that `applyGroundTint({ natural })` adds to its shader.

## Public API

- `createNaturalGround(sun) -> NaturalGround`; `sun.value` is the direction to
  the sun in the scene, read at every frame.
  - `setOrigin({lat, lng})` - where the scene's metres count from; the pattern
    follows at once, the climate's colours with the next tint.
  - `setDatum(m)` - the height over the sea drawn at y = 0.
  - `neutral()` - the colour of open ground.
  - `palette(tint)`, `show(tint, palette)`, `clear()` - used by
    `applyGroundTint`.
  - `dispose()` - frees the noise too.
- `farGroundTexture`, `groundCellsTexture` - `RangeError` for a detail of
  another size.

## Invariants & assumptions

- One natural ground dresses one material at a time, tint after tint.
- Build the tint with `groundDetail`, `parcels` and `builtUpGround`. Without
  them it draws, with no wear, gardens, rows or mapped rock.
- The mesh should have `groundHollow` (`hollows.ts`) for lush and dry places.
- On the graphics card: 2 bytes a texel and a third of one for the far picture
  with its small pictures, less than half of the painted ground's.

## Example

```ts
const natural = createNaturalGround(sun);
natural.setOrigin(origin);
applyGroundTint(material, tint, { natural });
```

## Tests

`natural-ground.test.ts`.
