# `measuring/target.ts`

## Purpose

Finds what of the measurements is at a place of the screen, for the crosshair and for a tap.

## Public API

- `targetAt(view, toScreen, at, radiusPx): Target | null`: the nearest point, else area, else length within reach. `toScreen` is a `screenPlacer`.

## Invariants and assumptions

- Points win over areas and areas over lengths, because a point is the end of two lengths.
- An area is hit at its middle, where its label is. A length is hit all along, within 80 % of the reach.
- Things behind the camera are never hit.

## Example

```ts
targetAt(view, screenPlacer(sight, size), { x: 195, y: 422 }, 24);
```

## Tests

`target.test.ts`.
