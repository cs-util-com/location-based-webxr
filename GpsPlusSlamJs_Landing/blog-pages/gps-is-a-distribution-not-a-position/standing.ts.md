# `standing.ts`

**Purpose:** collects what stands in the park for a scene, so that it can be
painted from back to front.

## Public API

- `Standing.collect(story, field)`: fills `items` (depth and how to paint it)
  and `spots` (what they may cover).
- `TALL`: the height of the reported point's pin.

## Invariants & assumptions

- **`spots` must cover every item:** only trees that meet a spot are painted
  again, and nothing is painted outside of them.
- The lists are reused for the next picture.

## Example

```ts
standing.collect(story, field);
standing.items.sort((a, b) => a.depth - b.depth);
```

## Tests

None: drawing code, checked by eye.
