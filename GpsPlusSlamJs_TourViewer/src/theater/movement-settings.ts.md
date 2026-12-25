# movement-settings.ts

## Purpose

How the movement of a character is corrected, as values, and what is read from a file.

## Public API

- `MovementSettings` - `upright` (the tilt the phone was held with is taken out) and `smooth` (0 as acted, to 1).
- `USUAL_MOVEMENT` - upright and not smoothed: that of a character nobody has changed.
- `movesAlike(a, b) -> boolean`.
- `movementSettingsIn(value, leftOut) -> MovementSettings` - never throws; `leftOut` hears `movement`, `upright` or `smooth` for what is broken or beyond its range, and that part is as usual.

## Invariants & assumptions

- What the settings do says `movement.ts`.

## Example

```ts
movementSettingsIn({ smooth: 0.3 }, log); // { upright: true, smooth: 0.3 }
```

## Tests

- `movement-settings.test.ts` - whole, missing and broken values.
