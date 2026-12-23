# `signs.ts`

**Purpose:** the things that stand in the park only for a scene: the placed
label, its possible places, the pegs of mean and median, the satellite and the
printed code.

## Public API

- `paintSign`, `paintGhost`, `paintPeg`, `paintSatellite`, `paintCode`.

## Invariants & assumptions

- The printed code is a drawing and cannot be read by a scanner.

## Example

```ts
paintSign(brush, story.label, "Bench", 1);
```

## Tests

None: drawing code, checked by eye.
