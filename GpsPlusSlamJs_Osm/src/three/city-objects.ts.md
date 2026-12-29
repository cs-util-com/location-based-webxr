# `three/city-objects.ts`

## Purpose

The city as three.js objects, behind the package's opt-in entry point
`osm-h3/three`: building chunks as meshes, trees as instanced
meshes, and a disposal that never frees shared resources. Moved from
OsmDemo's `mesh-layers.ts` (its buildings and trees rows and its geometry
wrapper) when the globe lab became the package's second consumer. The package's core stays
three-free; three.js is an optional peer, loaded only by this entry.

## Public API

- `geometryFrom(data, colors?, shell?)` → `BufferGeometry` with `position`,
  `normal`, the index, and, when given, `color` (per-vertex RGB),
  `aHeight01` and `aFeatureRand` (the AR shell shader's inputs).
- `buildingObjects(chunks)` → one `Mesh` per `MeshChunk`, each with its own
  `MeshStandardMaterial` (white, `vertexColors`, `FrontSide`, `flatShading`,
  roughness 0.55, metalness 0, `userData.neutralSurface`) and
  `userData.solid` and `userData.cityLayer = "buildings"` on the mesh.
  `buildingObjects(chunks, { looks })` (`LookObjectOptions`): with a
  shared `LookMix`, a chunk carrying `lookColours` draws their mix in
  place of `colors` (`look-colours.ts`, the linear decode row); without a
  mix, or for a chunk without looks, `colors` as before.
  `buildingObjects(chunks, { windows })` (`BuildingObjectOptions`): with a
  `WallWindows`, a chunk carrying `wallFronts` draws them as windows
  (`wall-windows.ts`), over the wall's final colour.
- `treeObjects(placements, { form? })` → one `InstancedMesh` per tree variant present
  (`packInstances` groups and reflects ENU to scene), on shared geometry and
  material, each flagged `userData.sharedResources`, each instance coloured
  through `instanceColor` from the placement sRGB colour (converted with
  `SRGBColorSpace`). Empty in, empty out. `form: "trunk"` draws the
  trunk-and-crown option instead (`trunk-trees.ts`: four meshes per variant,
  two levels by distance); an unknown form is a RangeError. Type `TreeForm`
  (`crown` | `trunk`), `TreeObjectOptions`.
- `roadObjects(chunks)` → one mesh per road chunk (`buildCity` with
  `roads`), OsmDemo's look moved here: white plus vertex colours, opaque (a vertex disc overlaps its
  quads; translucent, junctions double-blend), single-sided, flat,
  roughness 0.9, `userData.neutralSurface`; each carries
  `userData.cityLayer = "roads"` and lies at its ground (the lift off a
  drawn ground is each app's: OsmDemo's ladder, the globe's relief).
  A chunk's `glow` (one value per vertex, else RangeError) becomes the attribute `ROAD_GLOW_ATTRIBUTE` (0 to 1), which
  this material does not read: an app's own patch does.
  `roadObjects(chunks, { looks })` as `buildingObjects`', on the raw
  decode row.
- `setTreeLookWeights(objects, lookWeights)` → mixes the crown colours of
  every tree mesh among `objects` baked in looks (both forms) by the normalised look weights, in linear space, on the CPU
  (`tree-looks.ts`; the trunk form through its last sort's slots,
  `trunk-trees.ts`). A mesh under a sight limit (`instance-sight.ts`) has
  its built colours mixed, then its drawn ones packed again. Returns the trees recoloured; meshes without looks
  are left alone; `RangeError` for weights that are not one finite value
  at or above 0 per look.
- `cityObjects(city, { furnitureCutM?, treeForm? })` → buildings, then trees, then roads (when the city has
  them), then the street furniture (when the city has it;
  `streetFurnitureObjects` in `street-furniture.ts`, drawn within
  `furnitureCutM` of the eye, default 80 m), for a `buildCity` result.
  `treeForm` draws the mapped trees in that form (default `crown`). The
  invented trees of woods, orchards and rows are not here: the forest
  renderer (`forest-renderer.ts`) draws them from forest tiles.
- `disposeCityObjects(objects)` → disposes each mesh's geometry and
  materials, skipping any object flagged `sharedResources`.

## Invariants & assumptions

- **A material per building chunk.** Identical materials share one compiled
  program, so the cost is a small object, never a draw call; a hoisted
  shared material is either disposed on the first refresh or leaks a chunk's
  own geometry.
- **The building look**, as OsmDemo settled it over several rounds: white
  plus vertex colours (the palette arrives per vertex; a tinted base would
  tint it), single-sided (the winding is proved by `mesh-orientation.test.ts`,
  so double-siding would only hide a missing floor at twice the fragment
  work), flat-shaded, roughness 0.55 (a highlight on facades, and clear of
  the ground's 0.42; a guard keeps buildings above 0.5 so they never read as
  glass).
- **`userData.solid`** marks a mesh as a picking blocker; per chunk, so it
  cannot tell which building in it is passable (a canopy still swallows a
  click; filed in OsmDemo).
- **`userData.cityLayer`** names the layer: `"buildings"` on a building
  chunk, `"roads"` on a road. A consumer keys a layer-only treatment on it,
  never on `solid` (the globe's building light, `globe-city.ts`): the picking
  marker may change for picking's sake.
- **Tree resources are shared and made on first use**, not at import, so
  importing the entry costs nothing. Three.js does not throw for a disposed
  geometry, it silently draws nothing, which is why they are flagged and
  never disposed. Unit-sized with the base at y = 0: the instance matrix is
  composed straight from `packInstances` (position, a rotation about the
  vertical, a (crown, height, crown) scale). Low segment counts on purpose
  (an AR overlay before a desktop scene; the flat low-polygon look is the
  house style).
- **Crown-only forms**: a hull of revolution, 5 sides, poles at y 0 and y 1,
  the crown tapering to the ground (no trunk, the default). Broad and neutral
  are 20 triangles, needle (a cone) 10. An `unknown` leaf type is the NEUTRAL
  form, a narrower plain egg, rather than a fir cone so an untagged tree never
  claims a specific shape. The unit crown has unit diameter (the instance scale
  is `crownDiameterM`).
- **The tree material is white, vertex-coloured, flat, roughness 0.9.** The
  instance colour carries the class; the per-vertex grey (0.86 at the foot to
  1.04 at the top) darkens the underside and is raw, as in the lab. The
  colour is converted from sRGB through `THREE.Color`, the colour-space rule
  of section 7 of that plan for trees.
- One three.js copy: the package's three is a dev dependency at the
  consumers' version and external in the build, so `instanceof` checks in a
  consumer still hold.

## Examples

```ts
import { buildCity, cityGround, enuFrameAt } from "osm-h3";
import { cityObjects, disposeCityObjects } from "osm-h3/three";

const city = buildCity(features, cityGround(enuFrameAt(origin), field));
const objects = cityObjects(city);
for (const o of objects) root.add(o);
// later
disposeCityObjects(objects);
```

## Tests

`city-objects.test.ts` - the geometry's attributes with and without the
optional ones; one mesh per chunk with the settled material and flags, a
material per chunk; one instanced mesh per variant present on shared
resources, none for no trees; the instance colour converted from sRGB; the
three forms (triangle counts, vertex shade, unit bounds, the material); disposal freeing a building's own geometry and
material and never the trees' shared geometry; the road row's material,
layer flag and zero lift, and roads in `cityObjects` only when built; the
crown form unless the trunk form is asked for. The crown geometry lives in `crown-hull.ts`. `street-furniture.test.ts` covers
the furniture in `cityObjects` (its cut, and never freed). OsmDemo's
`mesh-layers.test.ts` covers the rows that delegate here. The looks
option and the tree mix: `look-colours.test.ts`, `tree-looks.test.ts`.
