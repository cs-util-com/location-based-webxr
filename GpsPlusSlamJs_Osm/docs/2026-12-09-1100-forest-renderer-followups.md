# Forest renderer: what the app integration still owes (follow-ups)

**Status: items 1 and 2 filed, NOT done; items 3 and 4 done.** These items belong to the step that wires
`createForestRenderer` into an app and checks it on a phone. They need a WebGL
context, a phone, or a decision that the library step could not make.

**Related docs**

- [`../src/three/forest-renderer.ts.md`](../src/three/forest-renderer.ts.md):
  the renderer.
- [`../src/three/forest-geometry.ts.md`](../src/three/forest-geometry.ts.md):
  the GLSL decode and its CPU mirror.

## 1. Check the GLSL decode on a real GPU

The unit tests run without WebGL.

- They pin the exact text of the GLSL decode and ring tests
  (`forestSigned16`, `forestDecode`, `forestHandOff`, `forestNearDraws`,
  `forestFarDraws`, and the stand-ins' slot index). Any edit to that text
  fails them, so the CPU mirror gets revisited.
- They cannot show that the GPU computes what the mirror computes.

A WebGL2 test tier should decode a packed tile on the GPU, by read-back or
transform feedback, and compare every field with `decodeForestTree`.

## 2. Indexed crowns with flat shading

The near crowns are non-indexed (64 and 14 triangles, 3 vertices each).
Indexed crowns drawn with `flatShading` would share their vertices and cut
the near ring's vertex work by about 5.6x. Measure it on the phone first.
Flat shading changes how the crowns look, so the change needs a side-by-side
look before it lands.

## 3. A batch is re-uploaded on every add (done)

Done: the renderer keeps a dirty set of batches and rebuilds each once at the
next `setEye`, `stats`, `rings` or `setFrame`; the renderer test "rebuilds a
batch once for a run of adds, at the next setEye" pins it. The upload cost on
the phone is still unmeasured.

`addTile` and `removeTile` rebuild the tile's stand-in batch at once, so
streaming in 16 tiles of one parent uploads that batch 16 times.

- The fix: collect a dirty set of batches and flush it once, in `setEye`, or
  just before the first render after a change.
- `stats()`, `rings()` and `setFrame` would have to flush it too.
- Do it when the streaming order is known, and measure the upload cost on
  the phone.

## 4. The README lists neither API (done)

Done: `README.md` has "Forests: tiles and their renderer".

`README.md`, "Using it", should list `createForestRenderer` and the tile
API it draws:

- `buildForestTile`, `forestTileKey`, `forestTilesAround`;
- the pack: `packForestTrees`, `decodeForestTree`.

Write it together with the app wiring, so the example is the one the app
uses.
