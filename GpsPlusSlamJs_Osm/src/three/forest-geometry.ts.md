# `three/forest-geometry.ts`

## Purpose

What the forest renderer's two rings share, in one place: the crown and stand-in geometry, the GLSL that decodes a packed tree (`mesh/forest-tile-pack.ts`) into the frame and decides which ring draws it, the CPU mirror of that GLSL, and the CPU mix of the forest tones over the colour looks. The near crowns and the stand-ins read the same record through the same code, so they cannot disagree about where a tree stands or where its hand-off lies.

## Public API

- Crown sizing, in shares of the tree height (the record's height is the whole tree):
  - `FOREST_BROAD_LIFT` 0.28 and `FOREST_BROAD_CROWN` 0.78: a broadleaf crown's foot and height;
  - `FOREST_NEEDLE_LIFT_M` 0.5: a conifer crown's foot in metres; its height is the tree's.
  - The width is the record's crown width.
- `FOREST_TONE_SLOTS` (16, `FOREST_MAX_TONES`): palette slots per leaf form.
- Types:
  - `ForestPlacement`: `{ offsetX, offsetY, xScale }` (`forestTileTransform`);
  - `ForestLook`: the two forest tone lists of a colour scheme;
  - `ForestRing`: `"none" | "near" | "far"`;
  - `ForestRingLimits`: `{ nearM, farM, farRankLimit }`;
  - `ForestTileExtent`.
- `ForestCrownShape`: `plain`, `mid` or `close`, a near crown's shape.
- `forestCrownGeometry(needle, shape = "plain")`: the shared unit crown of a leaf form and shape. It is made on first use, flagged `userData.sharedResources` and never disposed.
  - `plain`: today's crowns, `FOREST_BROADLEAF_CROWN` (64 triangles) and `FOREST_NEEDLE_CROWN` (14).
  - `mid`: the `detail` set's crowns out to the near ring's edge, `clusterCrown` (60) and `tieredFir` (42) of `crown-shapes.ts`.
  - `close`: the `detail` set's crowns close to the eye, `detailCrown` (100) and `detailFir` (72).
- `forestStandInQuad()`: the shared stand-in quad, 6 positions over -1..1, never disposed.
- `forestPlacementUniform(p, out?)`: the `forestTile` vec4, `(offsetX, 0, -offsetY, xScale)`.
- `forestTileExtent(tile)`: the tile's trees in its own coordinates:
  - the box of the feet, the lowest ground, the highest crown top and the widest half width;
  - `undefined` for an empty tile.
- `forestExtentSphere(extent)`: the sphere holding every crown of an extent, in the tile's coordinates (x east, y up, z minus north).
- `forestTreeInFrame(words, index, uniform)`: a tree's foot in the frame, in the GLSL's float32 steps.
- `forestCrownMatrix(words, index, uniform, out)`: the matrix that places a unit crown as the near
  ring draws it, `forestYaw`, lift and height included. For what has no such shader: the shadows.
- `forestHandOffM(nearM, dither)`: `nearM * (0.8 + 0.4 * dither / 255)`.
- `partitionForestRun(run, uniform, eye, detailM, closeWords, midWords)`: copies each packed tree of `run` into `closeWords` when its foot (decoded by the float32 steps of `forestTreeInFrame`) is within `forestHandOffM(detailM, dither)` of `eye`, else into `midWords`, keeping the run's order; returns `{ close, mid }`, each a `ForestSortedList`: its `count`, and the span `from <= i < to` of the records that now differ from what the list held before (both 0 when none does), so a caller uploads no more than that. It runs over tens of thousands of trees at a step of the eye, so it compares squared distances and copies word by word. The detail crown set's sort (`forest-renderer.ts`), so the close ring and the near hand-off share one decode.
- `forestTreeRing(words, index, uniform, eye, ring, inNearPrefix)`: the CPU mirror of the ring decision.
- `FOREST_TREE_GLSL` (GLSL ES 3.00): the `uvec4 forestTree` attribute and the shared uniforms (`forestEye`, `forestRing`, `forestTones[32]`). It also defines:
  - `forestDecode(w, tile)`: foot in the tile and in the frame, size, form, seed, yaw, rank, dither;
  - `forestCrownLift` and `forestCrownHeight`;
  - `forestYaw`, `forestToneOf`, `forestHandOff`, `forestNearDraws` and `forestFarDraws`.
- `mixForestTones(looks, weights, out)`: writes the palette uniform, broadleaf slots then conifer slots, as linear RGB triples. It throws RangeError when:
  - there are no looks;
  - the weight count is not the look count;
  - a weight is negative or not finite;
  - a look's broadleaf or conifer tone list is empty or longer than the 16 slots (it would paint black or drop its tail).

## Invariants & assumptions

- **One decode, both rings.** The frame position is `(x*xScale + offsetX, ground, -y + offsetZ)` in both shaders. The hand-off distance is measured from it to `forestEye`, in 3D:
  - the near ring draws a tree when `d <= handOff`;
  - the stand-ins draw it when `handOff < d <= farM` and `rank < farRankLimit`;
  - no distance is drawn by both.
- **Collapsed, not discarded.** A tree its ring does not draw has its vertices moved outside the clip volume (`vec4(2, 2, 2, 1)`), so it costs the vertex work and no fragments.
- **The mirror follows the GLSL's float32 steps** (the uniforms are float32). The tests check the placement arithmetic on the mirror, and pin the GLSL text of `forestSigned16`, `forestDecode`, `forestHandOff`, `forestNearDraws` and `forestFarDraws` word for word, so a change to either side fails a test. No test runs the GLSL on a GPU.
- **Signed 16-bit offsets** are decoded by arithmetic (`v >= 32768 ? v - 65536 : v`), not by a signed right shift, so they do not depend on how a driver shifts a negative int.
- **The palette has 16 slots per form**:
  - slot `j` of a list of `n` tones holds tone `j mod n`, so a tree with colour seed `s` shows tone `(s mod 16) mod n` of each look;
  - a list of 6 tones gives its first four tones 3 slots each and the last two 2 slots each;
  - the mix is in linear light (three's `setHex(rgb, SRGBColorSpace)`), as the city's other look mixes are.
- **Unit crowns**: foot at y 0, top at y 1, radius at most 0.5. The shaders scale them by the width and the crown height, and yaw them by the record's yaw.

## Examples

```ts
const u = forestPlacementUniform(forestTileTransform(tile.key, frame));
const foot = forestTreeInFrame(tile.words, 0, u); // THREE.Vector3 in the frame
const ring = forestTreeRing(
  tile.words,
  0,
  u,
  eye,
  { nearM: 400, farM: 2500, farRankLimit: 256 },
  true,
);
```

## Tests

`forest-geometry.test.ts`:

- the crowns' 64 and 14 triangles and their unit box;
- the detail set's shapes: mid 60 and 42, close 100 and 72 triangles, each made once and flagged shared;
- the crowns are made once and flagged shared;
- the frame placement of a tree;
- the dithered hand-off between 0.8 and 1.2 `nearM`;
- each distance goes to exactly one ring;
- no near draw outside the prefix, and the far rank cap;
- the extent sphere holds every crown;
- the palette mix in linear light and its slot rule, and its RangeErrors (weights, and a tone list empty or past 16);
- the GLSL carries the crown constants and the palette size.

`forest-geometry.property.test.ts`: the hand-off inside 0.8-1.2 `nearM` and growing with the dither byte; a tree drawn near inside the low hand-off, drawn by some ring within the far edge under the rank cap, and none past the edge; the culling sphere holding every crown of a random tile; each palette slot inside the mixed looks' tones; `partitionForestRun` putting every tree of a random run in exactly one list, in order, close exactly when `forestTreeInFrame`'s foot is within its dithered hand-off, and reporting exactly the span of records a second sort changed.

The renderer's tests (`forest-renderer.test.ts`) cover the mirror over whole tiles.
