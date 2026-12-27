# `desk-figure.ts`

**Purpose:** replays the recorded walk and throws the same ball again.

## Public API

- `Desk(root)`: **throws** when the figure lacks a part.
- `use(recording)`: from then on it can be replayed.

## Invariants & assumptions

- "Every bead hit again" is compared in every run, number by number, and said
  only when it is true.
- The paths of the last three bounciness values stay on show.

## Example

```ts
new Desk(root).use(recording);
```

## Tests

`physics.test.ts` covers the repeatable path.
