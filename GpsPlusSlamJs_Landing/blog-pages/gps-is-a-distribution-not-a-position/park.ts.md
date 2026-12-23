# `park.ts`

**Purpose:** the invented park: its plan, everything that stands in it, and the
painting of all of it.

## Public API

- `HALL`, `BENCH`, `CODE`: places the scenes use, in metres of the plan.
- `isBlocked(p)`: walls and water, which nobody walks through.
- `THINGS`: what stands in the park, from back to front, each with the area it
  covers.
- `paintPark(c, lens, w, h)`: paints it all. `SPAN` is its extent in the picture
  plane.

## Invariants & assumptions

- **The park is the same on every visit:** trees are planted with a fixed seed
  when the module loads, never on a path, in the pond or where a scene plays.
- `paintPark` is slow; `backdrop.ts` calls it once for each scene.

## Example

```ts
paintPark(c, new Lens(15, 930, 810), 2340, 1860);
```

## Tests

`story.test.ts` checks that no scene ends inside a wall. The look is checked by
eye.
