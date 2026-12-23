# `brush.ts`

**Purpose:** the strokes the scenes are drawn with.

## Public API

- `faded(alpha, paint)`: paints with an opacity; below 0.02 not at all.
- `stroke` and `disc` take pixels, `line` and `hoop` places of the plan.
- `name(words, p, by, plate, alpha, size)`: a word on a plate with a short
  leader. `GPS`, `DARK` and `LIGHT` are the plates.
- `FONT`.

## Invariants & assumptions

- **A name never leaves the free part of the stage,** so text does not cover it.
- The canvas is opaque after `faded`, so an opacity set outside of it is lost.

## Example

```ts
brush.name("mean", view.at(mean), [-8, -22], DARK, 1);
```

## Tests

None: drawing code, checked by eye.
