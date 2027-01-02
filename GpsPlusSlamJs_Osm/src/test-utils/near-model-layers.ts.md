# `test-utils/near-model-layers.ts`

## Purpose

Small cities of models in a row, and what the layer draws of them. Shared by the unit and the
property tests of `three/near-model-layer.ts`; not part of the package.

## Public API

- `at(x, z?)`: an eye on the ground.
- `city(kinds) -> NearModels`: for each kind a fan of `triangles` triangles at every place of
  `east`, metres. The tint of a copy is the index of its kind plus 1. `options` changes the
  reach of 100 m and the limit of 1000.
- `shown(models)`: a layer that was given them.
- `meshes(layer)`: its draws. `copiesOf(layer)`: each copy of the visible ones, with place,
  run, reach, kind and whether it casts.

## Invariants & assumptions

- At least one place in all, or there is nothing to build. Inputs are not checked.

## Tests

Used by `near-model-layer.test.ts` and `near-model-layer.property.test.ts`.
