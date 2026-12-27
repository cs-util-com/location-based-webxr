# `heap.ts`

**Purpose:** a heap of balls in an open box, seen from the side.

## Public API

- `Heap(w, h)` in pixels: `fill(n, atOnce)`, `kick(x, y)`, `advance(dt)` (false
  once all have hardly moved for half a second), `balls`, `r`.

## Invariants & assumptions

- At most 60 balls. `fill` adds the missing ones only.

## Example

```ts
const heap = new Heap(360, 230);
heap.fill(3, true);
```

## Tests

`heap.test.ts`.
