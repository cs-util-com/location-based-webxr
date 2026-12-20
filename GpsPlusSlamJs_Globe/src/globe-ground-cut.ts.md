# `globe-ground-cut.ts`

## Purpose

The piece of the satellite picture under a small box (a city's ground), cut out
of the globe's own finest tiles, as one small texture. The city's ground can
then show the very texels the globe draws beside it.

## Public API

- `planGroundCut(box, level, tilePx?) -> GroundCutPlan`: which texels of which
  tiles cover the box, with one more on each side for the bilinear sample.
  `RangeError` for an empty or non-finite box and for one larger than a tile
  (a few kilometres beside a pole span many degrees).
- `loadGroundCut(box, read?) -> Promise<GroundCut>`: the texture and the box it
  covers. It rejects only for such a box: a tile that fails or has another size leaves its
  texels marked as unknown and warns once.
- `createGroundCutFollower(onCut, load?) -> GroundCutFollower`: `follow(box)`
  loads the cut of a box unless it is the one held or on its way; a box that
  another overtook is dropped; one that fails gives the held cut up. `dispose()` frees the texture and calls `onCut`
  with undefined.

Only the follower is exported from `./view`.

## Invariants & assumptions

- The texture is linear half floats, the south row first (north is up in
  texture space). Alpha: 1 land, 0 water, -1 unknown.
- A texel is about 2.4 km, so a box of 11 km spans a few texels and at most
  four tiles.
- The box's longitudes may pass 180 degrees; tiles wrap there.
- The water's colour lies under an alpha of 0, which a 2D canvas would lose.
  So the bytes are read through a framebuffer of a short-lived WebGL2 context
  of its own.

## Examples

```ts
const cut = createGroundCutFollower((c) => {
  if (c !== undefined) ground.setPicture(c.texture, c.box);
});
cut.follow({ west: 7.7, south: 46.9, east: 7.85, north: 47.03 });
cut.dispose();
```

## Tests

- `globe-ground-cut.test.ts`: the cut at two places, north up, across a tile's
  edge and the date line, a refused box; the missing tile; the follower's
  order, its one load per box, a failed one and what it frees.
- `globe-ground-cut.property.test.ts`: for any box and level each texel of the
  cut once, from inside its tiles, with one to spare on each side.

Test data: tiles made in the test. The real reader needs a browser.
