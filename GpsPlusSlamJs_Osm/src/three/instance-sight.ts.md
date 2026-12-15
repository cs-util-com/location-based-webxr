# `three/instance-sight.ts`

## Purpose

A sight limit for instanced meshes: only the instances within a distance of the user are submitted. An instanced mesh is one draw over the whole city, so three's frustum test submits all of it as soon as one instance is in view; where the far plane is near and the city is wide, most of those triangles can never be seen.

## Public API

- `limitInstanceSight(mesh, eye, sightM)`: has `mesh` draw only the instances whose origin lies within `sightM` metres of `eye` (`SightEye`: `x` and `z` in the mesh's own frame), measured level. Held until lifted.
  - Meant for every frame: it repacks on the first call, after the eye has moved `INSTANCE_SIGHT_REPACK_M` (10 m), and for another `sightM`. True when it did; for a trunk-form mesh, true when the sight changed, which its form's next sort applies.
  - `RangeError` for a `sightM` that is not positive (NaN included). An eye that is not finite changes nothing and returns false.
- `liftInstanceSight(mesh)`: puts back the buffers, count and bounds the mesh was built with. True when there was a limit to lift.
- `builtInstanceColour(mesh)`, `repackInstanceSight(mesh)` (package-internal): the colours of every instance in built order, limited or not, and the packing to run after they were rewritten. `setTreeLookWeights` uses both.

## Invariants & assumptions

- **No draw call is added.** The mesh keeps its one draw with fewer instances. Splitting the mesh by area would also drop what is behind the user, at the cost of more draws wherever the mesh is shown, limited or not.
- **The built buffers are never written.** The packed instances have buffers of their own, so lifting restores every byte and the order (an instance's index can be an identity, as for a marker) and uploads nothing again.
- While limited, an instance's index is its place in the packing: do not pick by it.
- Distances are measured to an instance's origin, and the eye may be up to 10 m from the last packing. The caller adds a margin for both.
- The mesh's bounds are cleared on each packing, so three works them out over the instances left. A mesh whose instances left are all out of view is then not drawn at all.
- The limit is held per mesh, so a city that gains or loses meshes needs nothing else: a new mesh is limited by its first call, and a dropped one is forgotten with its mesh (`WeakMap`).
- The packed buffers' GPU memory is freed when they are garbage collected, as for the other instanced meshes here, which are not disposed explicitly either.
- The trunk form packs its own two levels per eye, so it takes the limit there (`setTrunkTreeSight`), at its next sort.
- Both buffers must hold plain floats with one item per instance: no `normalized` bytes and no `meshPerAttribute` above 1. Every instanced mesh of this package is built so.
- Only matrices and instance colours are packed. A mesh with other per-instance attributes must not be limited.

## Examples

```ts
import { liftInstanceSight, limitInstanceSight } from "osm-h3/three";

// each frame, `eye` in the mesh's frame:
limitInstanceSight(trees, eye, 1100);
// when the near far plane is gone:
liftInstanceSight(trees);
```

## Tests

- `instance-sight.test.ts`: what is drawn and its colours; the repack distance and a changed sight; the bounds three tests; a non-finite eye and a non-positive sight; lifting gives back the very buffers; both tree forms; a look mix under a limit.
- `instance-sight.property.test.ts`: along any walk nothing within the sight is missing and nothing far beyond is drawn, and lifting restores the mesh.
