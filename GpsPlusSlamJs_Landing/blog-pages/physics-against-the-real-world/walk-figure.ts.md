# `walk-figure.ts`

**Purpose:** the scene with one and many viewpoints.

## Public API

- `Walk(root)`: **throws** when the figure lacks a part.
- `use(recording)`: from then on the walk can be shown.

## Invariants & assumptions

- The phone walks by itself once, until the reader takes the slider or the
  picture.
- The slider says how much of the walk is done (`aria-valuetext`).

## Example

```ts
new Walk(root).use(await recordWalk(0.16, pause));
```

## Tests

None: drawing code over `walk.ts`.
