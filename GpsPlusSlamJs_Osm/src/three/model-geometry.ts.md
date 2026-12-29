# model-geometry.ts

## Purpose

Geometry and material for the models placed at mapped nodes (POI markers,
benches, lamps), so that each face shows the colour the model chose for it.

## Public API

- `modelGeometry(mesh, colour) -> BufferGeometry` - `mesh` with a `color`
  attribute: a painted face keeps its paint, an unpainted one takes `colour`
  (packed sRGB); both are stored linear, as three reads a vertex attribute.
- `modelMaterial() -> MeshStandardMaterial` - white, `vertexColors`, flat,
  roughness 0.75, `userData.neutralSurface` (the target of the noon
  brightening, as for buildings and roads).

## Invariants & assumptions

- **The colour is applied once.** The material is white; putting the model's
  colour there as well multiplies the two and turns stone nearly black.
- White (1, 1, 1) is `MeshBuilder`'s mark for an unpainted vertex, so a model
  cannot paint a face pure white.
- The mesh is not changed. One new colour buffer per call; callers cache.

## Example

```ts
const model = poiModelFor("historic=memorial")!;
const mesh = new THREE.InstancedMesh(
  modelGeometry(model.mesh, model.colour),
  modelMaterial(),
  count,
);
```

## Tests

`model-geometry.test.ts` - a painted face keeps its paint, an unpainted one
takes the model's colour, the material adds no colour of its own.
