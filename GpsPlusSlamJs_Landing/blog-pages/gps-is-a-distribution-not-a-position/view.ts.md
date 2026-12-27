# `view.ts`

**Purpose:** which part of the park is seen, and where on the stage.

## Public API

- `resize(size, textEnd)`: the size of the stage and the part of it that no text
  covers (`free`).
- `pointAt(camera)`: aims the lens. `at(p, z)` and `planAt(x, y)` go to pixels
  and back.
- `inside(p)`: the nearest place that is not covered.
- `big`, `enlarged`: the size in which people and signs are drawn.

## Invariants & assumptions

- **People and signs never shrink below a readable size,** also when the camera
  shows the whole park.
- Call `pointAt` before anything else after the camera has moved.

## Example

```ts
view.pointAt(story.camera);
const [x, y] = view.at(story.me);
```

## Tests

`view.test.ts`: phone and wide stage, the way back from a pixel, the edges.
