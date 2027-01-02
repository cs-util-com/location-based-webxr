# `dry-plant-models.ts`

**Purpose:** the shapes `dry-plants.ts` stands on dry ground: bush, tuft, stone,
agave, prickly pear, barrel cactus and tall cactus.

## Public API

- `DRY_PLANT_KINDS`, `DryPlantKind`.
- `addDryPlantModels(models) -> Record<kind, ids>`: adds every shape to a
  `NearModelBuilder`, in two kinds of their own: the large ones seen from 260 m and
  casting a shadow, tufts, stones and barrels seen from 90 m.
- `DRY_PLANT_TONES`, `toneOf(kind, pick, t)`: a tone of a kind, `pick` and `t` in
  [0, 1).

## Invariants & assumptions

- Real sizes in metres at size 1, foot at 0, nothing below it, within 1.2 m of the
  foot.
- At most 64 triangles, so that all of them fit the two smallest draws of
  `near-model-layer.ts`. Leaves and pads are single sheets with a back.
- No writing of a species: a tall cactus stands for all of them.

## Tests

`dry-plants.test.ts` ("the models").
