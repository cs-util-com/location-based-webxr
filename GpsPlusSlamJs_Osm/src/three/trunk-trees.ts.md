# `three/trunk-trees.ts`

## Purpose

The trunk-and-crown trees, an option beside the crown-only default: the woodland prototype's crown lifted onto a trunk, drawn in two levels by distance from the eye.

## Public API

- `TREE_LOD_NEAR_M` (120): trees nearer than this to the eye take the near level.
- `TREE_LOD_REPACK_M` (2): the eye must move this far before the levels are re-sorted.
- `trunkRadiusM(heightM)` (module-private): the woodland prototype's girth fallback, `0.012 x height + 0.06` within 0.1-0.35 m (OSM rarely tags `circumference`, and placements carry none).
- `trunkTreeObjects(placements)`: four `InstancedMesh`es per form present (crown and trunk, near and far), each with `count` 0 until its first sort, `frustumCulled` off, and `userData` `{ sharedResources: true, treeForm: "trunk", treePart, treeLevel }`. Reached through `treeObjects(placements, { form: "trunk" })` and `cityObjects(city, { treeForm: "trunk" })`.
- `repackTreeLod(mesh, eye)`: sorts the mesh's form, all four of its meshes in one distance pass, into the levels `eye` (the mesh's own frame, metres, 3D) gives its trees, unless the eye is within `TREE_LOD_REPACK_M` of the form's last sort. True when it sorted; false when the form was already sorted for that eye (so the three meshes rendered after the first return false) and for a mesh this module did not make. `repackTreeLodForCamera(mesh, camera)` is the same with the camera converted into the mesh's frame. It runs before the render through `before-render.ts`; each mesh's own `onBeforeRender` calls it too, but three has uploaded the buffers by then, so a sort there shows a frame late.
- `setTrunkTreeSight(mesh, sightM)`: the furthest from the eye, measured level, that the mesh's form draws a tree (`Infinity`: all of them, as built). The form's next sort applies it, and one call reaches all four meshes. True when it changed the form's sight, false when it already had it, undefined for a mesh this module did not make. Called by `limitInstanceSight` and `liftInstanceSight` (`instance-sight.ts`).
- `setTrunkTreeLookWeights(mesh, lookWeights)`: for a form baked in looks, mixes its crown colours (`tree-looks.ts`) into the layout and rewrites the crown slots the last sort filled, through the sort's kept slot list (`FormLod.slots`: the near slot, or `~slot` in the far level, `taken` entries valid), so the change shows without a sort and the next sort copies the mix; only the written prefixes are marked for upload. Returns the trees recoloured, once per form (on the near crown mesh, 0 on the other three); undefined for a foreign mesh or a form without looks. Called by `setTreeLookWeights`.
- Each form is a shadow source (`small-shadows.ts`): every tree in the near shadow map, crown and
  trunk, whichever level it is drawn in. In maps wider than 240 m to each side the far level casts.

## Invariants & assumptions

- Per tree, near / far: 52 / 26 triangles for a broad or untagged crown (7- and 5-sided crowns of three and two rings, 5- and 3-sided open trunks), 38 / 16 for a needle crown. The far crowns are the crown-only profiles.
- Profiles are the woodland prototype's at a unit diameter (the prototype drew them at a unit radius; halved here, since the crown is scaled by its diameter).
- The crown starts at 35 % (broad), 33 % (untagged) or 18 % (needle) of the tree's height, so crown base plus crown height is the true height; the trunk runs a quarter of the way into the crown so no gap shows.
- The distance is measured to the tree's mid-height, in 3D.
- Every tree is in exactly one level after a sort, or in neither when it stands beyond the form's sight (its slot is then `BEYOND_SIGHT`, which a look mix skips); a still camera costs nothing.
- The sort runs about every frame while the camera pans, so it allocates nothing: one squared-distance pass per form writes all four meshes, each tree's 16 floats (and a crown's 3 colour floats) copied by a loop rather than through a typed-array view, the last sort's eye reused. Only the written prefix of each instance buffer is marked for upload (`addUpdateRange`); a level left empty uploads nothing. The four meshes of a form are made together for one parent, so the eye in one is the eye in all.
- Crown meshes carry an instance colour from construction (trunks none).
- The geometry and the two materials are shared by every city (`sharedResources`, never disposed). The crown material is the crown form's (white, vertex colours, flat, roughness 0.9); the trunks are a bark grey-brown 0x5e564d, roughness 0.95.
- The eye is taken in the mesh's own frame (a consumer may move the city under a parent), as `street-furniture.ts` does.

## Examples

```ts
import { cityObjects, repackBeforeRender } from "osm-h3/three";

for (const object of cityObjects(city, { treeForm: "trunk" })) root.add(object);
repackBeforeRender(scene); // once: sorts before each render
```

## Tests

`trunk-trees.test.ts`: the woodland prototype's triangles per tree near and far; four meshes per form on shared resources, culling off, nothing before the first sort; the crown on the trunk with the true height and the girth fallback; near within 120 m and far beyond, each tree once; re-sorting only after a 2 m move, a foreign mesh untouched; one pass sorting all four meshes of a form; no per-tree `subarray` views and only the written prefix marked for upload; the sort before render with the camera in the mesh's frame; the crown colour from the placement, the trunks one colour. `before-render.test.ts`: the first frame after a rebuild. `instance-sight.test.ts` covers the sight. `tree-looks.test.ts` covers the look mix through the sorted slots and across a sort. `city-objects.test.ts` and `city-objects.property.test.ts` cover the form through `cityObjects` and the woods share.
