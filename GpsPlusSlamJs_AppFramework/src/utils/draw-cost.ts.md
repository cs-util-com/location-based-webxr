# `draw-cost.ts`

## Purpose

Formats a renderer's per-frame draw-call and triangle counts for status lines and perf reports, separating what was actually drawn (after frustum culling) from what was built in the scene graph.

## Public API

- `DrawCost`: `{ calls: number; triangles: number }`, narrowed from `THREE.WebGLRenderer.info.render`.
- `describeDrawCost(cost: DrawCost | undefined): string`: returns `"<calls> draws / <triangles> tri"` with `en-US` thousands separators, or `""` when `cost` is `undefined` or `cost.calls === 0`.

## Invariants & assumptions

- **`""` for "not measured", never `"0 draws"`.** Before the first render, "the renderer has drawn nothing" and "the renderer drew a frame containing nothing" are different claims and only the second is a defect. Returning `""` lets callers omit an unmeasured cost rather than printing a false zero.
- **Read after the render.** Three.js resets `renderer.info.render` at the start of each render, so callers must read it immediately after rendering.
- **Thousands separators** (`en-US`) keep six-figure triangle counts readable at a glance.

## Examples

```ts
describeDrawCost({ calls: 7, triangles: 1234 }); // "7 draws / 1,234 tri"
describeDrawCost(undefined); // ""
```

## Tests

- `draw-cost.test.ts`: happy path, six-figure thousands separation, and the two "nothing to report" cases (`undefined` and zero draw calls) that keep "not measured" distinguishable from "measured as nothing".
