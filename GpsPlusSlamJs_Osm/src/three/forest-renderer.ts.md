# `three/forest-renderer.ts`

## Purpose

Draws forest tiles (`mesh/forest-tiles.ts`) straight from their packed 16-byte trees, with no matrix per tree. The forest has two rings:

- **Near ring**: crowns as geometry, from the eye out to the hand-off (default `nearM` 1440 m).
- **Stand-ins**: camera-facing lit spheres and cones, from the hand-off out to `farM` metres from the eye (default 4800 m).

Each tree is drawn by at most one ring, decided per tree on the GPU by the shared decode of `forest-geometry.ts`.

The near ring wears one of two crown sets:

- **`plain`** (the default): today's crowns, 64 triangles a broadleaf, 14 a conifer.
- **`detail`**: a close ring inside the near ring. A tree within its dithered `detailM` hand-off (default 1200 m) wears a close-up crown (`detailCrown` 100 triangles, `detailFir` 72), every other near tree a mid one (`clusterCrown` 60, `tieredFir` 42). Each shape draws its own instance list, so a tree costs the vertex work of the shape it shows and no more.

## Public API

- `createForestRenderer({ parent, frame, nearM?, farM?, looks?, standInShadows?, crowns?, detailM? })` gives a `ForestRenderer`. Its group is added under `parent`, whose space is the frame's (x east, y up, z minus north).
  - It throws RangeError when `nearM`, `farM` or `detailM` is not finite and above 0, when `farM` is below a given `nearM` (the default near ring shrinks to a nearer `farM` instead), or when there are not 1..`MAX_CITY_LOOKS` looks.
  - `looks` defaults to the default scheme's forest tones. `standInShadows` defaults to true.
  - `crowns` (`ForestCrownSet`, `plain` or `detail`) defaults to `plain`; `detailM` to `FOREST_DETAIL_M`, and only the `detail` set reads it.
- `ForestRenderer`:
  - `object`: the group.
  - `addTile(tile)`: adds a tile. It throws RangeError when the tile's counts do not match its records (whole, non-negative, `broadleafCount + needleCount` equal to the word count / 4).
    - A tile with a key already held replaces it in place: the placement, a near tile's material and the batch's object stay, the tile's attributes are swapped and its batch is marked dirty.
  - `removeTile(key)` returns false when no tile has the key.
  - `setRung({ nearM, farDensity, share, detailM? })`:
    - each near run draws its prefix `max(ceil(n * share), trees with rank < farRankLimit)`;
    - the stand-ins draw only ranks below `farRankLimit = min(256, ceil(256 * share * farDensity))`;
    - it caps the close ring at the new `nearM`, and at the rung's own `detailM` when it names one (see the invariants), and splits, joins and sorts the near tiles at that radius;
    - it throws RangeError for a `nearM` that is not finite, not above 0 or above `farM`, for a `detailM` that is not finite or not above 0, and for a `farDensity` or `share` outside 0..1.
  - `setLookWeights(weights)`: one CPU mix into the shared palette uniform. RangeError as for `mixForestTones`.
  - `setVisible(on)`.
  - `setEye(eye)`: the eye in the frame, every frame. It moves the eye uniform and picks the near tiles. It returns true while tiles still wait to be sorted for that eye; a page that draws on demand then draws one more frame.
  - `setFrame(frame)`: re-anchors. It sets new placements, near object transforms and batch bounds, and touches no buffer. Call `setEye` with the eye in the new frame after it.
  - `stats(camera?)`: `{ tiles, nearTiles, nearTreesDrawn, standInsDrawn, draws, gpuBytes, nearVertices, nearCloseTrees, detailM }`.
    - The tree counts come from the CPU mirror.
    - `draws` counts the visible draws with trees, after culling against `camera` when one is given.
    - `gpuBytes` is the tree records on the GPU.
    - `nearVertices` is the near draws' vertex work, instances x crown vertices over the draws `draws` counts. A tree beyond its hand-off is collapsed but still costs its vertices.
    - `nearCloseTrees` is the instances those draws submit in close-up crowns (0 for `plain`). Like `nearVertices` it counts what the GPU is given. The close ring is capped at the near ring, so a close tree lies within its near hand-off, give or take the `FOREST_DETAIL_STEP_M` the close eye may lag the eye: a tree in that band at a capped rung is submitted and drawn by no ring.
    - `detailM` is the close ring in force (the asked radius, capped at the rung's own close ring and the near ring).
  - `rings()`: the CPU mirror of which ring draws each tree of each tile.
  - `stats()` and `rings()` are diagnostics for tests and a debug readout. They must never run per frame: they decode every resident tree and allocate per tree.
  - `dispose()`: frees the renderer's own buffers and materials and leaves `parent`. After it, `addTile` and `setFrame` throw an Error naming the call; the other methods are not guarded.
- `FOREST_NEAR_M` (1440), `FOREST_DRAW_M` (4800, `farM`) and `FOREST_DETAIL_M` (1200) are the defaults. At 300 m the change from detailed to simple crowns was plainly visible; of 300, 800 and 1200 m, compared on a phone, 1200 m looked best. The near ring is 1.2 times that, so the widest close hand-off ends where the near ring does. A device that cannot hold them steps down to 400 and 300 m (`forest-rungs.ts`).
- `FOREST_FAR_M` (3500): how far around the camera's target a page asks for tiles (`createForestLayer`'s `farM`). The renderer itself does not read it.
- `FOREST_DETAIL_STEP_M` (4): how far the eye moves before the `detail` set sorts its near trees into close and mid lists again.
- `FOREST_SORT_TREES` (8000): how many trees one `setEye` sorts between close and mid before it leaves the rest to the next ones (see "The sort while the eye moves").
- `FOREST_NEAR_PICK` (1.25): a tile becomes near when its box comes within `1.25 * nearM` of the eye, measured in 3D (the box spans the tile's lowest ground to its highest crown top).
- `FOREST_NEAR_DROP` (1.35): a near tile stops being near when its box is more than `1.35 * nearM` away.
- `batchOf(key)` gives `{ batch, slot }`: the zoom-14 parent `14/(x>>2)/(y>>2)` and `slot = (x & 3) + 4 * (y & 3)`.
- `FOREST_NEAR_PROGRAM`, `FOREST_STAND_IN_PROGRAM` and `FOREST_STAND_IN_SHADOW_PROGRAM` are the program cache keys.

## Invariants & assumptions

- **Near tiles.** A near tile is an object of its own, made when the tile becomes near and disposed when it stops being near.
  - The pick and drop radii differ (1.25 and 1.35 `nearM`). The eye is an AR pose that jitters by centimetres every frame, so one edge would rebuild a tile's geometry, material and buffer on alternating frames, and recompile the near program when the last near tile went.
  - It has two draws, broadleaf and conifer, and only when the run has trees.
  - Its geometry borrows the shared crown's attributes and adds its own `forestTree` attribute over the tile's words, so a near tile costs its 16 B per tree a second time.
  - Its object is placed by the tile's placement (position `(offsetX, 0, -offsetY)`, `scale.x` = `xScale`), with the tile's own bounding sphere, so three culls it per tile.
  - The shader divides a crown's x by `xScale` and multiplies the normal's x by it, so the crowns stay round and lit right under the object's scale.
- **The pick is wide enough.** A tree drawn near is within its hand-off, at most 1.2 `nearM`, measured in 3D from the eye to the tree's foot. The foot lies in the tile's box, so the box is at most that far, and picking every tile whose box is within 1.25 `nearM` in 3D holds every tree the near ring may draw. An eye more than 1.25 `nearM` above the woods (1800 m with the defaults) picks none.
- **The `detail` set.**
  - A near tile whose box is within 1.25 `detailM` of the close eye (held out to 1.35 `detailM`, the near tiles' pick and drop factors) is **split**: each run draws two meshes, close and mid, each over an owned copy of the run's capacity. The CPU writes each tree of the run's drawn prefix into exactly one of them (`forest-geometry.ts` `partitionForestRun`).
  - Every other near tile draws each run as one mid mesh over the tile's own words, with no copy, like the `plain` set.
  - **The switch.** A tree is close when its foot is within `forestHandOffM(detailM, dither)` of the close eye in 3D: the same dithered 0.8-1.2 spread as the near hand-off, so the close and mid crowns mix over a band and no ring line sweeps through a wood. The close eye moves only when the eye has moved `FOREST_DETAIL_STEP_M` from it, so an AR pose's jitter never flips a tree or re-uploads a list. The shapes share the unit box and the tone, so a switch changes the facets, not the size or the colour.
  - Every tree within its close hand-off lies in a split tile (its box is at most as far as its foot, at most 1.2 `detailM`), so a tile not split holds mid trees only.
  - **The default close ring sits inside the default near ring.** Every tile the close ring may split (held out to 1.35 `detailM`, 1620 m) is a near tile (picked within 1.25 `nearM`, 1800 m). Both hand-offs scale the same dither byte of a tree, so with `detailM` below `nearM` each tree's close hand-off (960-1440 m) lies inside its near hand-off (1152-1728 m), and no close crown is submitted only to be collapsed.
  - **The close ring in force is the smallest of three**: the asked radius (`FOREST_DETAIL_M` or the `detailM` option), the rung's own `detailM` if it names one, and the near ring. On a rung whose `nearM` lies inside the asked radius (the governor's 250 m rungs) an uncapped close crown beyond a tree's near hand-off would be built only to be collapsed to a stand-in, and a rung exists to save work. A rung names a close ring when it wants one smaller than its near ring (the 400 m rung: 300 m), and then draws what a forest asked for with those two rings draws. Going back to rung 0 restores the asked radius.
  - A sort rewrites the lists in place and uploads only the records that changed (`addUpdateRange`); three's first, whole upload of a buffer clears its waiting range, so the next step does not send the whole list again; a list that did not change uploads nothing, since WebGL2 reads an update range of length 0 as "to the end". A tile that crosses the split pick or drop radius is rebuilt whole with the same material; `setRung`, `addTile` (replace) and a new near tile sort from the close eye; `setFrame` makes the next `setEye` sort again from the eye in the new frame.
  - **The sort while the eye moves.** Every step of `FOREST_DETAIL_STEP_M` changes the lists, and in a solid wood a wide close ring has some 30 000 trees in the tiles its edge crosses. Three things keep that out of one frame:
    - a split tile whose box lies wholly inside the closest hand-off (0.8 `detailM`) or wholly beyond the farthest (1.2) wears one crown throughout; while that and its drawn prefix hold, it is not read at all;
    - only the changed records are uploaded, joined with a range three has not sent yet (a tile out of view keeps its range until it is drawn);
    - one `setEye` reads tiles until `FOREST_SORT_TREES` trees are done (so at most that many plus one tile) and the rest wait for the next ones, the longest waiting first. Meanwhile each tree is still in exactly one list, in the crown it wore a few metres ago.
    - A tile that becomes a near tile within the split radius is sorted at once and outside that limit, as it has no lists yet. With the default rings none does: the near ring picks a tile (1.25 `nearM`, 1800 m) before the close ring splits it (1.25 `detailM`, 1500 m).
    - A jump of more than 0.4 `detailM` (the width of the hand-off band), the first eye and the first eye after a re-anchor are sorted whole: whole tiles could wear the wrong crown, and a page that draws on demand may draw no second frame.
    - Measured in Node on a solid wood (60 trees/ha) with `detailM` 1200 and `nearM` 1440, a step of 4.5 m a frame: median 12.6-15.4 ms and 0.98 MB uploaded a step before, 0.5-0.7 ms (p95 1.5-3.0) and 0.1 MB a frame now.
  - Both shapes use the tile's one near material, so the near program stays one, and the near hand-off collapses close and mid crowns alike.
  - A split tile's lists cost 16 B a tree twice more; `gpuBytes` counts them.
- **Stand-in batches.** One draw per zoom-14 parent (16 slots) holds the trees of up to 16 resident tiles, concatenated in key order, with each tree's slot byte rewritten to its tile's slot.
  - The slot indexes a `vec4 forestSlots[16]` uniform holding each tile's placement.
  - An add, replace or remove marks the tile's batch dirty. The dirty batches are rebuilt whole, each once, at the next `setEye`, `stats`, `rings` or `setFrame`, so 16 tiles of one parent streamed in a row upload that batch once. The app calls `setEye` before each render.
  - Its bounding sphere is in the frame and is recomputed by `setFrame`.
- **GPU bytes** are 16 B x (resident trees + near-resident trees), the byte lengths of the `forestTree` attributes. The crowns and the quad are shared and counted nowhere.
- **Exactly one ring.** Both shaders decide from the same frame position and the same dithered hand-off. Within `farM`, every tree with `rank < farRankLimit` is drawn by exactly one ring:
  - the near prefix holds every such tree;
  - near tiles hold every tree within 1.2 `nearM`.
    A tree above the rank cap is drawn near only.
- **The drawing edge is longer than the tile radius.** Tiles are held around the camera's target, the edge is measured from the eye, and the eye stands its whole camera distance away from the target. With one length for both, the woods would end in a hard line across the ground as the camera zooms out, with every tile still held. The edge is the uniform `forestRing.y`, read by the shader and by the CPU counts alike; no other step culls stand-ins by distance.
- **Shadows.**
  - The near crowns are Lambert: they receive the scene's shadows through three's lighting, so under the two-map shadow they take the near map inside its square and the far map outside it.
  - The stand-ins shade the sun (directional light 0) by the far map only (directional shadow 1), behind `FOREST_FAR_SHADOW && USE_SHADOWMAP && NUM_DIR_LIGHT_SHADOWS >= 2`.
  - With one shadow map (`NUM_DIR_LIGHT_SHADOWS == 1`, the low shadow tier) they read that map, directional shadow 0, with its own settings.
  - The far map is read with the sun's shadow intensity (directional shadow 0), as the framework's two-map chunk does for the near crowns, so a low sun weakens both rings alike.
  - The stand-in vertex shader declares its quad's facing normal as `transformedNormal` before `shadowmap_vertex`, which older three (the 0.170 peer floor) reads with no `HAS_NORMAL` guard.
  - `standInShadows: false` gives a program without the lookup, under its own cache key.
  - No forest object casts by itself. The root is a shadow source (`small-shadows.ts`): the near
    trees within a map of up to 240 m to each side cast their plain crown, at the rung in force.
- **Distance haze.** The stand-ins' material carries `userData.atmosphereHaze = true`: its shader has three's fog and tone mapping chunks, so a haze that patches them (the app framework's `AtmosphereHaze.applyToObject`) may take it, as it takes the near crowns' Lambert unasked. Without the flag the far trees keep three's plain fog on ground that fades into the haze, and the two rings part in colour at the hand-off. An app with no such haze draws them in the plain fog. A patch extends the material's cache key, so the shadowed and the shadowless program stay two.
- **Cloud shadows.** The stand-ins' material carries `userData.cloudShadow = true`: each directional light comes through three's `getDirectionalLightInfo`, which an app's cloud shadows (the app framework's `CloudShadow.applyToObject`) wrap, and under that patch's `ATM_CLOUD_SHADOW` both stages carry `vViewPosition`. Without the flag the far trees would stand sunlit in a shadow that covers the ground and the near crowns. An app without cloud shadows draws them as before.
- **The fit with the two-map shadow**, recorded:
  - The near map's half width follows the camera distance (`k` = 1) through the steps 120, 170, 240, 340, 480 and 600 m (`shadow-fit.ts`, app framework).
  - The hand-off lies at 1440 m at rung 0 and at 400 or 250 m on the lower rungs (`nearM`) and spreads over 0.8-1.2 of it.
  - The near map is centred on the camera's target and not on the eye, so behind the target it can reach as far as the camera distance plus its half width from the eye.
  - The first stand-ins begin at 0.8 of the hand-off: 1152, 320 and 200 m from the eye for rings of 1440, 400 and 250 m. Near map and stand-ins can therefore overlap from a half width of 600, 170 and 120 m on.
  - A stand-in inside the near map still reads only the far map: coarser than the near crowns beside it, but the same map the far crowns use. No stand-in is cut off from shade, as the far map covers the whole loaded city.
- **Recorded draw counts** (the test "draws N near meshes"), with the plain crowns, `nearM` 400, 12 trees/ha woods and the eye 1.7 m up looking north and a little down (60 deg, 16:9):
  - at 50 deg N: 24 near meshes (12 tiles), 14 after culling;
  - at 60 deg N: 38 near meshes (19 tiles), 18 after culling.
- **Re-anchor**: `setFrame` changes uniforms, object transforms and bounding spheres only. The tree buffers are not re-uploaded (their attributes and versions are unchanged).
- **Disposal** removes the borrowed shared attributes from a geometry before disposing it, because three frees every attribute still on a disposed geometry. The shared crowns and quad are never freed.
- Every object carries `userData.cosmetic` and `userData.forest` (`{ kind: "near", tile, needle, shape }`, `shape` a `ForestCrownShape`, or `{ kind: "stand-in", batch }`).
- Every object, the root included, carries `userData.aoNormals = false`: an override material (an ambient occlusion's normal pass) does not decode the packed trees and would draw each mesh's base crown stacked at its origin, so such a pass leaves the forest out.
- `scale.x` also stretches a near tile's bounding sphere by `xScale`. That is under 0.2 % within 5 km of the frame, and it is what three's culling reads.

## Examples

```ts
import { createForestRenderer } from "osm-h3/three";

const forest = createForestRenderer({ parent: worldGroup, frame });
for (const tile of tiles) forest.addTile(tile);
renderer.setAnimationLoop(() => {
  forest.setEye(eyeInFrame);
  renderer.render(scene, camera);
});
forest.setRung({ nearM: 300, farDensity: 0.5, share: 0.8 });
```

## Tests

`forest-renderer.test.ts` (node; three without WebGL):

- option RangeErrors, and the default near ring shrunk to a nearer `farM`;
- the cosmetic and shadow flags;
- every object asking to be left out of a normal pass;
- the crowns each run draws (64 and 14 triangles);
- the crown sets:
  - today's crowns at today's cost: two draws a near tile, 192 and 42 vertices, each prefix over the tile's own words, `nearVertices` equal to their sum, the same with `crowns: "plain"` given;
  - `detail`: each near tree in exactly one shape, close within its dithered hand-off, the same prefixes as `plain`, `nearVertices` and `nearCloseTrees` from the draws;
  - the default rings at 1440 and 1200 m, the close one's split drop radius inside the near pick radius and each tree's close hand-off inside its near hand-off;
  - the close ring capped at a lower rung's 250 m near ring (a 300 m and a 350 m `detailM`), each tree close exactly within its hand-off at the cap, and the full radius back at rung 0;
  - a near tile built whole from the lagging close eye at a 250 m rung, split by `setRung` back to rung 0;
  - the switch spread over 0.8 to 1.2 `detailM`;
  - no sort until the eye has moved `FOREST_DETAIL_STEP_M`, a correct sort after;
  - a rung that names its close ring drawing what a forest asked for with those two rings draws, never a wider close ring than the asked one, and a RangeError for a close ring of 0;
  - only the tiles within 1.25 `detailM` split, the others mid over their own words;
  - a tile split as the eye walks up to it in steps, held split out to 1.35 `detailM` on the way back, each tree close exactly within its hand-off at every step, also after a re-anchor that leaves the eye's numbers where they were;
  - an empty list sorted again uploads nothing (its version unchanged), and a step of the eye uploads only the lists it changed;
  - `setEye` true while tiles wait, false once the lists are exact;
  - no tile waiting for ever while the eye keeps moving: its lag behind the eye stays bounded;
  - a tile of one crown sorted again when a rung draws fewer of its trees;
  - only the changed records sent after a buffer's first, whole upload, run through three's own upload code;
  - a large sort spread over several `setEye` calls, none reading more than `FOREST_SORT_TREES` trees and one tile, no tree missing meanwhile, the exact lists at the end, and a jump sorted whole at once;
  - the same trees close after a re-anchor;
  - `dispose` freeing the owned lists and never the shared detail crowns;
- GPU bytes equal to 16 B x (resident + near-resident) and to the buffers, and a rebuilt batch holding exactly the remaining tiles with their slots;
- the decode within 1 cm against a frame 5 km away at 0, 50 and 65 deg N, stand-in and near, also after `setFrame`, with the same attributes at the same versions;
- exactly one ring per kept tree, also after a re-anchor;
- a thinner rung keeping the far subset inside the near prefix, and the prefix counts of `setRung`;
- culling:
  - near exactly the tiles within 1.25 `nearM`, and a near tile kept out to 1.35 `nearM`;
  - a near tile behind the camera, and a camera looking away from a batch;
  - the recorded culled near draw counts at 50 and 60 deg N;
- every held tree drawn for an eye 2.8 km from the target, a given `farM` cutting at exactly that distance, and the default edge beyond the tile radius;
- `setVisible(false)` leaving no visible object;
- the shared palette mix;
- `dispose` freeing only its own buffers, with the shared attributes (position, normal, color) removed first, and `addTile` and `setFrame` throwing after it;
- a replaced tile keeping its near material and batch object, with its new trees drawn;
- a batch freeing its old buffer when rebuilt;
- a run of adds to one batch rebuilding it once, at the next `setEye`, and not before;
- no near tile for an eye 600 m above the woods (`nearM` 400);
- the batches culled by their new bounds after a 5 km re-anchor, as a fresh renderer in that frame culls them;
- a RangeError for a tile whose counts do not match its records;
- the near patch strings, its one cache key, the per-tile placement, and the error for a missing include;
- the stand-ins' far-map lookup with the sun's intensity, the one-map branch, the slot index, the declared normal before the shadow include, and the shadowless twin under another cache key, both asking for the distance haze.

`forest-renderer.property.test.ts`: any sequence of adds, removes and eye moves keeps exactly the live tiles, GPU bytes between one and two copies of their records, and removing them all leaves no object and no byte; after any walk the GPU's copy of each list (the ranges replayed as three sends them) holds what a fresh sort from the same eye gives.
