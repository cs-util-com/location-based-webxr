# `rest.ts`

**Purpose:** tells when balls lie still, so that drawing can stop.

## Public API

- `Rest(reach, seconds)`: still means that nothing went further than `reach`
  for `seconds`.
- `after(dt, spots)`: true once the things at `spots` lie still. A different
  number of spots starts anew.
- `wake()`: they have to lie still anew.

## Invariants & assumptions

- **Distance, not speed.** In a heap gravity and the push of the neighbours
  leave a ball a speed of up to 60 pixels a second, although it moves less than
  one pixel.
- The furthest way within the time counts, not where a thing is at its end: a
  ball that bounced and came back was not still.

## Example

```ts
const rest = new Rest(1, 0.5);
while (!rest.after(1 / 60, balls)) {
  step();
}
```

## Tests

`rest.test.ts`; with real heaps in `heap.test.ts`.
