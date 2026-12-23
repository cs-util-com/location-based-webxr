# `mesh.ts`

**Purpose:** simple shapes as lists of triangles, for a renderer without a
library.

## Public API

- `Mesh` with `quad`, `box`, `sheet`, `bar`, `ball` and `disc`; each adds to
  `vertices`. None of them throws.
- `STRIDE`: numbers per vertex. `MATERIAL`: what the shader draws on a surface.
- `TAU`, `map3`, `unit`, `cross`: the little vector arithmetic it needs.

## Invariants & assumptions

- One vertex is position 3, normal 3, colour 3, material 1, surface place 2. The
  renderer binds it as four attributes of three numbers.
- The shader tells materials apart by the numbers in `MATERIAL`; a change here
  needs the same change in `shaders.ts`.
- `unit` of a zero vector is not a number: callers pass real directions.

## Example

```ts
const mesh = new Mesh();
mesh.box([0, 0, 0], [1, 1, 0.5], [0.8, 0.8, 0.8]);
```

## Tests

None: drawing code, checked by looking at the page.
