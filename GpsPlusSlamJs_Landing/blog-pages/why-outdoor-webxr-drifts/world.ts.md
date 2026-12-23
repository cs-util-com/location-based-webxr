# `world.ts`

**Purpose:** the small sunlit square and the virtual things in it, as meshes.

## Public API

- `buildWorld()`: the meshes `near`, `far`, `sky`, `crown`, `sculpture`,
  `dropped`, `line`, `ring` and `dot`. It takes no input and does not throw.
- `PLINTH_WIDTH`, `BENCHES`, `TREES`: also used by the shaders and the renderer.

## Invariants & assumptions

- The square is invented and shows no real place or brand.
- **Real and virtual things are in different meshes:** only `sculpture`,
  `dropped` and the marks are drawn on the phone's screen alone.
- `near` casts the shadow that is drawn once; `far` and `sky` cast none.
- `line` is one metre long along x, `ring` and `dot` lie around 0,0; the
  renderer scales them.

## Example

```ts
const { sculpture } = buildWorld();
```

## Tests

None: drawing code, checked by looking at the page.
