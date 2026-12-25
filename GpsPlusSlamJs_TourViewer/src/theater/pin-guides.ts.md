# pin-guides.ts

## Purpose

What is drawn on the stage around a figure that is put elsewhere by hand: a ring where it stands, rings under those it may look at, its way as dots, and the way as it was acted.

## Public API

- `createPinGuides(colours) -> { object, show }`
  - `object` - to be put on the stage.
  - `show(guides | null)` - draws these, or nothing.
- `Guides` - `selected` (feet, height, whether it has a pin there), `asked`, `way`, `acted`, all in the coordinates of the stage.
- `GuideColours` - as CSS writes them; `PLAIN` is all white, for a host that says none.
- `dotsOf(way) -> points` - the points that are 0.08 m apart along the way.
- None throws.

## Invariants & assumptions

- A way that is the same array as in the last frame is not drawn anew.
- The dots are equally far apart, however fast the person walked: someone who stands leaves one dot and not a heap. After 600 dots, 48 m, a way ends.
- The ring is as large as the shadow of its figure or larger, so that it is seen around it.

## Example

```ts
const guides = createPinGuides(colours);
stage.add(guides.object);
guides.show({ selected, asked: [], way, acted: [] });
```

## Tests

- `pin-guides.test.ts` - the distance of the dots, who stands, a very long way, the colours of the rings, nobody at hand.
