# `life-models.ts`

**Purpose:** the models of `life-view.ts`, built in code from flat faces (84 to
936 triangles each), and the cells of the flags. Nothing is downloaded.

- `lifeGeometry(model)`: an instanced geometry without instances. The model
  looks along -z with its foot at the origin, in metres; `flag` and `turbine`
  have height 1 and are scaled.
- `flagTexture()`: one row per country; `flagRow(code)` its row, 0 for a plain
  flag where the country is not in the list.
- Each vertex carries whose colour it has (`TINT`), what of it glows at night
  (`GLOW`) and how it moves (`MOVE`); `life-shader.ts` reads the same numbers.

No unit test covers it yet.
